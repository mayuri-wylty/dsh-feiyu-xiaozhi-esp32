// 平台开关闸门测试（A6，契约 §9）：平台关着 = 彻底静默 ——
// record.write / event.emit / memory.remember 三条写路径都不落盘（脑、inbox、旧文件），
// 微信 tail 关着时跳过本轮且不动游标；平台开着（或来源不受管）时行为与改动前一致。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-platform-gate-'))
process.env.FEIYU_DATA_DIR = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp
process.env.DSH_HOME = path.join(tmp, '.dsh')
process.env.FEIYU_CONFIG = path.join(tmp, 'feiyu.config.json')
process.env.FEIYU_BRAIN_MIRROR = '0'

const CFG = process.env.FEIYU_CONFIG
/** 五个平台键全部显式写死：闸门只认 platforms.<key>，缺项按「开」处理。 */
const writeConfig = (platforms) => {
  fs.mkdirSync(path.dirname(CFG), { recursive: true })
  fs.writeFileSync(CFG, JSON.stringify({
    platforms,
    brain: {
      ownerIds: ['owner_uid'],
      mode: 'shadow',
      wechat: { mode: 'audience', source: 'tail' },
    },
  }), 'utf8')
}

let bad = 0
const ok = (name, pass, detail = '') => {
  if (!pass) bad++
  console.log(`${pass ? '  ✓' : '  ✗'} ${name}${detail ? ' —— ' + detail : ''}`)
}

// 先 memory 再 record：record → owner-facts → memory 是一条既有循环，
// 反过来 import 会在 record 模块求值完成前触发 setLegacyProjector（_project TDZ）。
const memory = await import('../core/lib/memory.mjs')
const record = await import('../core/brain/record.mjs')
const event = await import('../core/brain/event.mjs')
const tail = await import('../core/brain/wechat-tail.mjs')
const paths = await import('../core/brain/paths.mjs')
const { dataPath } = await import('../core/lib/paths.mjs')
const { closeAllStateDbs } = await import('../core/infra/state-db.js')

/** 目录下所有文件（相对路径 → 字节数），用来断言"一个字节都没写"。 */
function walk(dir, base = dir, out = {}) {
  let ents = []
  try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const e of ents) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, base, out)
    else out[path.relative(base, p)] = fs.statSync(p).size
  }
  return out
}
const snap = (dir) => JSON.stringify(walk(dir))

/** inbox 目录的文件名 + 大小 + 全文（目录不存在时与"空"等价）。 */
function inboxSnapshot() {
  const dir = paths.inboxDir()
  let names = []
  try { names = fs.readdirSync(dir).sort() } catch { return '[]' }
  return JSON.stringify(names.map((f) => {
    const p = path.join(dir, f)
    let st = null
    try { st = fs.statSync(p) } catch { /* 并发消失也算空 */ }
    const body = st?.isFile() ? fs.readFileSync(p, 'utf8') : ''
    return [f, st?.isFile() ? st.size : 'dir', body]
  }))
}

const brainDir = dataPath('brain')
const qqFile = dataPath('qq', 'episodes.jsonl')
const mainFile = dataPath('episodes.jsonl')

/* ① platforms.qq=false：record.write / memory.remember 都零写盘 ------------- */
writeConfig({ bilibili: true, qq: false, wechat: true, douyin: true, esp32: true })
const brainBefore = snap(brainDir)

const r1 = record.write({ platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: 'QQ 关着时不该写' })
ok('record.write：platforms.qq=false → platform-off', r1.ok === false && r1.reason === 'platform-off', JSON.stringify(r1))

const r1b = record.write({ chatId: 'qq:2', userId: '2', role: 'user', text: '只给 chatId 也该认出 QQ' })
ok('record.write：只给 chatId 也能认出 QQ 并拦下', r1b.ok === false && r1b.reason === 'platform-off', JSON.stringify(r1b))

ok('record.write：brain 目录下没产生任何文件',
  snap(brainDir) === brainBefore && Object.keys(walk(brainDir)).length === 0,
  `${Object.keys(walk(brainDir)).length} 个文件`)

memory.remember('qq', 'qq:3082864371', '3082864371', 'user', 'QQ 关着时旧文件也不该写')
ok('memory.remember：主 episodes.jsonl 没出现', !fs.existsSync(mainFile))
ok('memory.remember：qq/episodes.jsonl 没出现', !fs.existsSync(qqFile))
ok('memory.remember：没有回退写脑', snap(brainDir) === brainBefore)

/* ② platforms.wechat=false：event.emit 不写 inbox，文件数与内容不变 ------------- */
writeConfig({ bilibili: true, qq: true, wechat: false, douyin: true, esp32: true })
const inboxBefore = inboxSnapshot()

const e1 = event.emit({
  proc: 'gate', where: { platform: 'wechat', chat: 'wechat:wxid_A' }, text: '微信关着时不进 inbox',
})
ok('event.emit：where.platform=wechat 且开关关着 → platform-off',
  e1.ok === false && e1.reason === 'platform-off', JSON.stringify(e1))

const e2 = event.emit({
  proc: 'gate', platform: 'wechat', chatId: 'wechat:wxid_A', userId: 'wxid_A', role: 'user', text: '扁平写法同样拦',
})
ok('event.emit：扁平 platform/chatId 同样被拦',
  e2.ok === false && e2.reason === 'platform-off', JSON.stringify(e2))

ok('event.emit：inbox 文件数与内容不变', inboxSnapshot() === inboxBefore)

/* ③ platforms.bilibili=false：'bili' 与 'bilibili' 两个写法都拦 ---------------- */
writeConfig({ bilibili: false, qq: true, wechat: true, douyin: true, esp32: true })
for (const alias of ['bili', 'bilibili']) {
  const r = record.write({ platform: alias, chatId: `${alias}:BV1`, userId: 'up', role: 'event', text: `${alias} 关着` })
  ok(`record.write：platforms.bilibili=false 拦 ${alias}`,
    r.ok === false && r.reason === 'platform-off', JSON.stringify(r))
}
const eb = event.emit({ proc: 'gate', platform: 'bili', chatId: 'bili:BV2', userId: 'up', role: 'event', text: '别名事件' })
ok('event.emit：bili 别名也被拦', eb.ok === false && eb.reason === 'platform-off', JSON.stringify(eb))

/* ④ 平台开着 / key 为 null：三条路径照常写 ----------------------------------- */
writeConfig({ bilibili: true, qq: true, wechat: true, douyin: true, esp32: true })

const r2 = record.write({ platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '开着就该正常写', msgId: 'gate-on-1' })
ok('record.write：平台开着 → ok 且有 epId', r2.ok === true && Boolean(r2.epId),
  JSON.stringify({ ok: r2.ok, epId: r2.epId }))
ok('record.write：dual 投影照常写旧 QQ 文件',
  fs.existsSync(qqFile) && fs.readFileSync(qqFile, 'utf8').includes('开着就该正常写'))

const e3 = event.emit({ proc: 'gate-on', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '开着的事件', msgId: 'gate-on-2' })
ok('event.emit：平台开着 → ok', e3.ok === true, JSON.stringify({ ok: e3.ok, reason: e3.reason }))

memory.remember('qq', 'qq:2', '2', 'user', '记忆入口开着也要写')
ok('memory.remember：平台开着 → 旧文件出现新行',
  fs.readFileSync(qqFile, 'utf8').includes('记忆入口开着也要写'))
ok('memory.remember：脑里也有新情景', Object.keys(walk(brainDir)).length > 0)

const r3 = record.write({ platform: 'tools', chatId: 'tools:1', userId: 'tools', role: 'event', text: '工具自身不受平台开关约束' })
ok('record.write：key=null（tools）一律放行', r3.ok === true, JSON.stringify({ ok: r3.ok, reason: r3.reason }))
const e4 = event.emit({ proc: 'gate-self', platform: 'self', chatId: 'self:1', userId: 'self', role: 'event', text: '自省事件放行' })
ok('event.emit：key=null（self）一律放行', e4.ok === true, JSON.stringify({ ok: e4.ok, reason: e4.reason }))

/* ⑤⑥ V5 N40：wechat-tail 已迁移至 Local Connector Protocol，保持 no-op 且零写盘 ---- */
writeConfig({ bilibili: true, qq: true, wechat: false, douyin: true, esp32: true })
const wxid = 'wxid_GATE'
const wxDir = path.join(tmp, 'wechat', wxid)
fs.mkdirSync(wxDir, { recursive: true })
fs.writeFileSync(path.join(wxDir, 'episodes.jsonl'), JSON.stringify({
  ts: Date.now() - 60_000,
  chatId: `wechat:${wxid}`, wxid, role: 'user',
  content: '平台关着时的微信新行', text: '平台关着时的微信新行', platform: 'wechat',
}) + '\n')

const cursorFile = path.join(paths.inboxDir(), `.tail-${wxid}.json`)
const brainBeforeTail = snap(brainDir)
ok('前置：tail 游标还不存在', !fs.existsSync(cursorFile))

const pOff = tail.poll({ now: Date.now() })
ok('poll：微信平台关着 → skipped=migrated-to-connector-protocol',
  pOff.skipped === true && pOff.reason === 'migrated-to-connector-protocol', JSON.stringify(pOff))
ok('poll：关着时游标不创建（不推进）', !fs.existsSync(cursorFile))
ok('poll：关着时 brain 目录一字未动', snap(brainDir) === brainBeforeTail)
ok('poll：关着时一条事件都没发', pOff.emitted === 0)

const aOff = tail.autoStart({})
ok('autoStart：已迁移为 Connector 协议 → 不启动文件轮询', aOff.started === false && aOff.reason === 'migrated-to-connector-protocol', JSON.stringify(aOff))
ok('autoStart：没有留下定时器', tail.autoStatus().running === false)

writeConfig({ bilibili: true, qq: true, wechat: true, douyin: true, esp32: true })
const pOn = tail.poll({ now: Date.now() })
ok('poll：平台打开时文件轮询仍保持退役 no-op', pOn.skipped === true && pOn.reason === 'migrated-to-connector-protocol' && pOn.emitted === 0, JSON.stringify(pOn))
ok('poll：不再创建或推进 .tail-* 游标文件', !fs.existsSync(cursorFile))

closeAllStateDbs()
fs.rmSync(tmp, { recursive: true, force: true })
console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
