// 微信 tail 测试（T2）：per-contact JSONL → inbox → L1，跨联系人隔离、重读不重复、off 零写盘。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-wechat-tail-'))
process.env.FEIYU_DATA_DIR = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp
process.env.DSH_HOME = path.join(tmp, '.dsh')
process.env.FEIYU_CONFIG = path.join(tmp, 'feiyu.config.json')
process.env.FEIYU_BRAIN_MIRROR = '0'

const writeConfig = (brain) => {
  fs.mkdirSync(path.dirname(process.env.FEIYU_CONFIG), { recursive: true })
  fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({ brain }), 'utf8')
}
writeConfig({ ownerIds: ['owner_uid'], wechat: { mode: 'audience', source: 'tail' } })

let bad = 0
const ok = (name, pass, detail = '') => {
  if (!pass) bad++
  console.log(`${pass ? '  ✓' : '  ✗'} ${name}${detail ? ' —— ' + detail : ''}`)
}

const tail = await import('../tools/brain/wechat-tail.mjs')
const episode = await import('../tools/brain/episode.mjs')
const visibility = await import('../tools/brain/visibility.mjs')
const paths = await import('../tools/brain/paths.mjs')

const WX = path.join(tmp, 'wechat')
const wxFile = (wxid) => path.join(WX, wxid, 'episodes.jsonl')
const row = (wxid, role, text, ts) => ({
  ts, chatId: `wechat:${wxid}`, wxid, role, content: text, text, platform: 'wechat',
})
const appendRow = (wxid, r) => {
  fs.mkdirSync(path.join(WX, wxid), { recursive: true })
  fs.appendFileSync(wxFile(wxid), JSON.stringify(r) + '\n')
}
const readAllInbox = () => {
  const dir = paths.inboxDir()
  let files = []
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')) } catch { return { files: [], text: '' } }
  return {
    files,
    text: files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join(''),
  }
}
function snapshotBrain() {
  const out = {}
  const walk = (dir) => {
    let ents = []
    try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of ents) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else out[path.relative(path.join(tmp, 'brain'), p)] = fs.statSync(p).size
    }
  }
  walk(path.join(tmp, 'brain'))
  return out
}

const T0 = Date.now() - 10 * 60_000
appendRow('wxid_A', row('wxid_A', 'user', 'A的暗号是蓝鲸', T0))
appendRow('wxid_A', row('wxid_A', 'assistant', 'A记住了蓝鲸', T0 + 1000))
appendRow('wxid_B', row('wxid_B', 'user', 'B的暗号是海豚', T0 + 2000))
appendRow('wxid_B', row('wxid_B', 'assistant', 'B记住了海豚', T0 + 3000))

/* ① 首轮：两条联系人文件 → 4 个事件，按联系人分文件写 ------------------ */
const p1 = tail.poll({ now: Date.now(), limit: 100 })
ok('首轮扫到 2 个联系人', p1.contacts === 2, String(p1.contacts))
ok('首轮发出 4 个事件', p1.emitted === 4 && !p1.skipped, JSON.stringify(p1))
const inbox1 = readAllInbox()
ok('inbox 按写者分开（2 个文件）', inbox1.files.length === 2, inbox1.files.join(','))
const fileA = inbox1.files.find((f) => f.includes('wxid_A'))
const fileB = inbox1.files.find((f) => f.includes('wxid_B'))
const textA = fileA ? fs.readFileSync(path.join(paths.inboxDir(), fileA), 'utf8') : ''
const textB = fileB ? fs.readFileSync(path.join(paths.inboxDir(), fileB), 'utf8') : ''
ok('A 的 inbox 文件只有 A 的内容', textA.includes('蓝鲸') && !textA.includes('海豚'))
ok('B 的 inbox 文件只有 B 的内容', textB.includes('海豚') && !textB.includes('蓝鲸'))

const ing1 = episode.ingest({ limit: 100 })
ok('ingest 落 4 条情景', ing1.ingested === 4, JSON.stringify(ing1))
const wxEps = episode.allEpisodes().filter((e) => e.where?.platform === 'wechat')
const epA = wxEps.filter((e) => e.where.chat === 'wechat:wxid_A')
const epB = wxEps.filter((e) => e.where.chat === 'wechat:wxid_B')
ok('A/B 各 2 条情景', epA.length === 2 && epB.length === 2, `${epA.length}/${epB.length}`)
ok('A 的 vis.aud 带自己的 chat token', epA.every((e) => e.vis?.aud?.includes('chat:wechat:wechat:wxid_A')))
ok('A 的 vis.aud 不带 B 的 token', epA.every((e) => !e.vis?.aud?.includes('chat:wechat:wechat:wxid_B')))
ok('微信情景都是 contact 类', wxEps.every((e) => e.vis?.cls === 'contact'))

const ctxA = visibility.contextOf({ platform: 'wechat', chatId: 'wechat:wxid_A', ownerIds: [] })
const ctxB = visibility.contextOf({ platform: 'wechat', chatId: 'wechat:wxid_B', ownerIds: [] })
const ctxOwner = visibility.contextOf({ platform: 'qq', chatId: 'qq:1', userId: 'owner_uid', ownerIds: ['owner_uid'] })
ok('A 的上下文看得到 A 自己的', epA.every((e) => visibility.allowed(e, ctxA)))
ok('A 的上下文看不到 B（结构隔离）', epB.every((e) => !visibility.allowed(e, ctxA)))
ok('B 的上下文看不到 A', epA.every((e) => !visibility.allowed(e, ctxB)))
ok('主人跨联系人全见', [...epA, ...epB].every((e) => visibility.allowed(e, ctxOwner)))

/* ② 再 poll 不重复 ------------------------------------------------------ */
const total1 = episode.allEpisodes().length
const p2 = tail.poll({ now: Date.now() + 5000 })
ok('第二轮没有新行', p2.processed === 0 && p2.emitted === 0, JSON.stringify(p2))
episode.ingest({ limit: 100 })
ok('第二轮没有新增情景', episode.allEpisodes().length === total1)

/* ③ 追加一行只读新增段 -------------------------------------------------- */
appendRow('wxid_A', row('wxid_A', 'user', 'A又说了一句新话', T0 + 60_000))
const p3 = tail.poll({ now: Date.now() + 10_000 })
ok('追加一行只发 1 个事件', p3.emitted === 1, JSON.stringify(p3))
episode.ingest({ limit: 100 })
const epA2 = episode.allEpisodes().filter((e) => e.where.chat === 'wechat:wxid_A')
ok('新行落成第 3 条 A 情景', epA2.length === 3 && epA2.some((e) => /新话/.test(e.quote)))

/* ④ 根目录混合流：按 chatId 分流，已有联系人目录的跳过 ------------------ */
fs.mkdirSync(WX, { recursive: true })
fs.appendFileSync(path.join(WX, 'episodes.jsonl'), [
  JSON.stringify({ ts: T0 + 2, platform: 'wechat', chatId: 'wechat:wxid_A', userId: 'owner', role: 'user', text: 'A的暗号是蓝鲸' }),
  JSON.stringify({ ts: T0 + 4000, platform: 'wechat', chatId: 'wechat:wxid_C', userId: 'owner', role: 'user', text: 'C的暗号是企鹅' }),
].join('\n') + '\n')
const p4 = tail.poll({ now: Date.now() + 20_000 })
ok('根目录只补没有联系人目录的 C', p4.emitted === 1 && p4.duplicates >= 1, JSON.stringify(p4))
episode.ingest({ limit: 100 })
const epC = episode.allEpisodes().filter((e) => e.where.chat === 'wechat:wxid_C')
ok('C 落成自己的情景', epC.length === 1 && epC[0].vis.aud.includes('chat:wechat:wechat:wxid_C'))
ok('A 的上下文看不到 C', !visibility.allowed(epC[0], ctxA))
ok('根目录里 A 的重复行没有新增 A 情景',
  episode.allEpisodes().filter((e) => e.where.chat === 'wechat:wxid_A').length === 3)

/* ⑤ 文件变短（轮转/重写）→ 从 0 重读 ----------------------------------- */
const aBefore = fs.statSync(wxFile('wxid_A')).size
fs.writeFileSync(wxFile('wxid_A'), JSON.stringify(row('wxid_A', 'user', 'A换文件后的第一句', T0 + 120_000)) + '\n')
ok('A 文件确实变短了', fs.statSync(wxFile('wxid_A')).size < aBefore)
const p5 = tail.poll({ now: Date.now() + 30_000 })
ok('轮转后从 0 重读并发 1 个事件', p5.emitted === 1, JSON.stringify(p5))
episode.ingest({ limit: 100 })
ok('轮转后的新行落成情景',
  episode.allEpisodes().some((e) => e.where.chat === 'wechat:wxid_A' && /换文件/.test(e.quote)))

/* ⑥ status -------------------------------------------------------------- */
const st = tail.status({ now: Date.now() })
ok('status 标为启用', st.enabled === true && st.mode === 'audience')
ok('status 列出 2 个联系人', st.contacts.length === 2, st.contacts.map((c) => c.wxid).join(','))
const stA = st.contacts.find((c) => c.wxid === 'wxid_A')
ok('status 有 offset/待读/最后时间', stA && stA.offset > 0 && stA.pending === 0 && stA.lastAt > 0, JSON.stringify(stA))
ok('status 根目录混合流在', st.root.exists === true && st.root.offset > 0, JSON.stringify(st.root))

/* ⑧ pump：跟读后立刻落 L1，不等 60s 心跳 ------------------------------- */
appendRow('wxid_B', row('wxid_B', 'user', 'B刚说的新话', T0 + 240_000))
const epsBeforePump = episode.allEpisodes().length
const pu = tail.pump({ now: Date.now() + 50_000 })
ok('pump 发出 1 个事件', pu.emitted === 1, JSON.stringify(pu))
ok('pump 已顺手 ingest（不等心跳）',
  episode.allEpisodes().length === epsBeforePump + 1
  && episode.allEpisodes().some((e) => e.where?.chat === 'wechat:wxid_B' && /B刚说的新话/.test(e.quote)),
  String(episode.allEpisodes().length))

/* ⑨ autoStart：启动即跑、幂等、定时跟读、可停、配置门 ------------------- */
const logs = []
const s1 = tail.autoStart({ log: (m) => logs.push(m), intervalMs: 60, now: Date.now() })
ok('autoStart 启动并给出周期', s1.started === true && s1.every === 60, JSON.stringify(s1))
const s2 = tail.autoStart({ intervalMs: 60 })
ok('重复 autoStart 不叠加定时器', s2.started === false && s2.reason === 'already', JSON.stringify(s2))
appendRow('wxid_B', row('wxid_B', 'user', '定时器自己读到的', T0 + 300_000))
await new Promise((r) => setTimeout(r, 250))
const autoSt = tail.autoStatus()
ok('定时器跑了多轮', autoSt.running === true && autoSt.polls >= 2, JSON.stringify(autoSt))
ok('定时器把新行读进 L1', episode.allEpisodes().some((e) => /定时器自己读到的/.test(e.quote)))
ok('自动跟读可停', tail.autoStop().stopped === true && tail.autoStatus().running === false)

writeConfig({ ownerIds: ['owner_uid'], wechat: { mode: 'audience', source: 'tail', autoTail: false } })
const s3 = tail.autoStart({})
ok('autoTail=false 不启动', s3.started === false && s3.reason === 'auto-tail-off', JSON.stringify(s3))
writeConfig({ ownerIds: ['owner_uid'], wechat: { mode: 'audience', source: 'migrate' } })
const s4 = tail.autoStart({})
ok('source≠tail 不启动', s4.started === false && s4.reason === 'source-not-tail', JSON.stringify(s4))

/* ⑩ mode=off：零写盘 ---------------------------------------------------- */
writeConfig({ ownerIds: ['owner_uid'], wechat: { mode: 'off', source: 'tail' } })
appendRow('wxid_A', row('wxid_A', 'user', 'off 之后不该进脑的一句', T0 + 180_000))
const snap1 = snapshotBrain()
const epsBefore = episode.allEpisodes().length
const pOff = tail.poll({ now: Date.now() + 40_000 })
ok('mode=off 时 poll 是 no-op', pOff.skipped === true && pOff.reason === 'wechat-off', JSON.stringify(pOff))
const snap2 = snapshotBrain()
ok('mode=off 时一个字节都没写', JSON.stringify(snap1) === JSON.stringify(snap2),
  `${Object.keys(snap1).length} → ${Object.keys(snap2).length}`)
ok('mode=off 时情景数不变', episode.allEpisodes().length === epsBefore)
const stOff = tail.status({})
ok('mode=off 时 status 标为停用', stOff.enabled === false)
const sOff = tail.autoStart({})
ok('mode=off 时 autoStart 不启动', sOff.started === false && sOff.reason === 'wechat-off', JSON.stringify(sOff))

/* ⑪ brain.enabled=false：总开关关掉时跟读也不许写 ---------------------- */
writeConfig({ enabled: false, ownerIds: ['owner_uid'], wechat: { mode: 'audience', source: 'tail' } })
const pBrainOff = tail.poll({})
ok('brain.enabled=false 时 poll 不跟读', pBrainOff.skipped === true && pBrainOff.reason === 'brain-off', JSON.stringify(pBrainOff))
const sBrainOff = tail.autoStart({})
ok('brain.enabled=false 时 autoStart 不启动', sBrainOff.started === false && sBrainOff.reason === 'brain-off', JSON.stringify(sBrainOff))
ok('brain.enabled=false 时 status 标为停用', tail.status({}).enabled === false)

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
