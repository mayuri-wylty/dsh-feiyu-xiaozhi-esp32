// 配置服务回归测试（T04）
//
// 计划里 T04 的完成标准只有两句，但都是「坏了不报错、悄悄丢数据」那一类：
//   ① 损坏 JSON 有结构化返回，且前端能渲染修复入口
//   ② 并发写不丢更新
// 所以这里全部用真实文件（临时目录）+ 真实子进程来验，不拿假 fs 自证：
//   · 坏 JSON：严格读必须抛 E_CONFIG_CORRUPT，绝不能退化成 {}（宽松读 + 写回 = 清空全部配置）
//   · .bak：只留「上一份合法配置」；当前文件坏着时不许覆盖 .bak，否则没有可恢复的东西
//   · repairFromBackup：恢复后坏文件留档、.bak 原样保留（恢复一次不能把备份吃掉）
//   · 并发：6 个进程各 +1，最终必须恰好是 6 —— 这就是「丢更新」的直接反例
//   · 锁：短临界区，抢不到要如实报错（retryable），崩溃留下的过期锁要能接管
//   · maskSecrets：GET /api/config 的脱敏契约（tokenSet / hasKey）
//
// 所有文件都在 mkdtemp 出来的临时目录里，不碰真实的 ~/.dsh/feiyu.config.json。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const REPO = path.dirname(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const STORE_URL = pathToFileURL(path.join(REPO, 'lib', 'config-store.js')).href
const {
  createConfigStore, maskSecrets, SECRET_PATHS,
  E_CONFIG_CORRUPT, E_CONFIG_READ, E_CONFIG_LOCK, E_CONFIG_SCHEMA,
} = await import(STORE_URL)

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-cfgstore-'))
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {} })

let pass = 0
let fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`) }
}
const codeOf = (fn) => {
  try { fn() } catch (e) { return e?.code ?? `(no code: ${e?.message ?? e})` }
  return '(no throw)'
}
let seq = 0
const freshFile = () => path.join(TMP, `cfg-${++seq}.json`)
const mk = (file, extra = {}) => createConfigStore({ configPath: file, ...extra })
const writeFile = (f, s) => fs.writeFileSync(f, s)
const readText = (f) => fs.readFileSync(f, 'utf8')

// ── ① 缺失 / 空文件 = 还没配置，不算坏 ────────────────────────────────────
{
  const f = freshFile()
  const s = mk(f)
  ok('缺文件 → {}', JSON.stringify(s.read()) === '{}')
  ok('缺文件不算损坏', s.readLenient().corrupt === false)
  writeFile(f, '   \n\t ')
  ok('空文件 → {}', JSON.stringify(s.read()) === '{}')
}

// ── ② 坏 JSON：严格读抛错、宽松读带标记、更新拒绝且不动盘 ──────────────────
{
  const f = freshFile()
  const broken = '{ "llm": { "api_key": "sk-x" ,, }'
  writeFile(f, broken)
  const s = mk(f)
  ok('坏 JSON → E_CONFIG_CORRUPT', codeOf(() => s.readRaw()) === E_CONFIG_CORRUPT, codeOf(() => s.readRaw()))
  ok('顶层是数组也算坏', (() => {
    const g = freshFile(); writeFile(g, '[1,2]'); return codeOf(() => mk(g).readRaw()) === E_CONFIG_CORRUPT
  })())
  const lenient = s.readLenient()
  ok('宽松读不抛、标 corrupt', lenient.corrupt === true && lenient.code === E_CONFIG_CORRUPT, JSON.stringify(lenient))
  ok('宽松读仍给出 {} 供渲染', JSON.stringify(lenient.cfg) === '{}')
  ok('坏文件上 update 拒绝', codeOf(() => s.update((c) => { c.x = 1 })) === E_CONFIG_CORRUPT)
  ok('拒绝后文件原样（没被 {} 覆盖）', readText(f) === broken)
  ok('拒绝后没留下 .bak', !fs.existsSync(f + '.bak'))
  ok('拒绝后没留下锁', !fs.existsSync(f + '.lock'))
}

// ── ③ 读盘错误（非 ENOENT）→ E_CONFIG_READ ────────────────────────────────
{
  const f = freshFile()
  const fakeFs = {
    readFileSync() { const e = new Error('EACCES: permission denied'); e.code = 'EACCES'; throw e },
    mkdirSync() {}, writeFileSync() {}, renameSync() {}, unlinkSync() {}, openSync() {}, writeSync() {}, closeSync() {}, statSync() {},
  }
  const s = createConfigStore({ fs: fakeFs, configPath: f })
  ok('权限错误 → E_CONFIG_READ', codeOf(() => s.readRaw()) === E_CONFIG_READ, codeOf(() => s.readRaw()))
  ok('宽松读把权限错误也标出来', s.readLenient().corrupt === true)
}

// ── ④ BOM 与空白：带 BOM 的合法配置要读得出来 ─────────────────────────────
{
  const f = freshFile()
  writeFile(f, String.fromCharCode(0xfeff) + '{"llm":{"model":"m"}}\n')
  ok('BOM 不挡读', mk(f).read()?.llm?.model === 'm')
}

// ── ⑤ 原子写 + .bak：上一份合法配置留档 ───────────────────────────────────
{
  const f = freshFile()
  const s = mk(f)
  s.write({ llm: { model: 'v1' } })
  ok('首次写没有 .bak（前面没有合法配置）', !fs.existsSync(f + '.bak'))
  s.write({ llm: { model: 'v2' } })
  ok('第二次写留下 .bak', fs.existsSync(f + '.bak'))
  ok('.bak 是上一份', JSON.parse(readText(f + '.bak')).llm.model === 'v1')
  ok('当前文件是这一份', JSON.parse(readText(f)).llm.model === 'v2')
  ok('写完没有残留临时文件', fs.readdirSync(TMP).every((n) => !n.endsWith('.tmp')))

  // 当前文件坏着 → 不许拿坏文件冲掉可恢复的 .bak
  writeFile(f, 'not json at all')
  s.write({ llm: { model: 'v3' } })
  ok('坏文件出现时不覆盖 .bak', JSON.parse(readText(f + '.bak')).llm.model === 'v1')
}

// ── ⑥ repairFromBackup：恢复 + 坏文件留档 + .bak 保留 ─────────────────────
{
  const f = freshFile()
  const s = mk(f)
  s.write({ llm: { model: 'good' } })
  s.write({ llm: { model: 'newer' } })          // .bak = good
  writeFile(f, '{ broken')
  ok('坏着的时候 read 抛错', codeOf(() => s.read()) === E_CONFIG_CORRUPT)
  const restored = s.repairFromBackup()
  ok('从 .bak 恢复成功', restored.llm.model === 'good')
  ok('恢复后当前文件合法', JSON.parse(readText(f)).llm.model === 'good')
  ok('坏文件留档 .corrupt.<ts>', fs.readdirSync(TMP).some((n) => n.startsWith(path.basename(f) + '.corrupt.')))
  ok('恢复不消耗 .bak', fs.existsSync(f + '.bak') && JSON.parse(readText(f + '.bak')).llm.model === 'good')
  ok('恢复后没有残留锁', !fs.existsSync(f + '.lock'))

  const empty = freshFile()
  ok('没有 .bak 时恢复如实报错', codeOf(() => mk(empty).repairFromBackup()) === E_CONFIG_READ)
  const badBak = freshFile()
  writeFile(badBak + '.bak', 'also broken')
  ok('坏 .bak 不能拿来恢复', codeOf(() => mk(badBak).repairFromBackup()) === E_CONFIG_CORRUPT)
}

// ── ⑦ update：mutator 返回 false 不算改动 ────────────────────────────────
{
  const f = freshFile()
  const s = mk(f)
  s.write({ a: 1 })
  const before = fs.statSync(f).mtimeMs
  const r = s.update(() => false)
  ok('返回 false → changed:false', r.changed === false)
  ok('返回 false 不写盘', fs.statSync(f).mtimeMs === before)
  const r2 = s.update((c) => { c.b = 2 })
  ok('就地改 → changed:true', r2.changed === true && r2.cfg.b === 2)
  ok('就地改落盘了', JSON.parse(readText(f)).b === 2)
}

// ── ⑧ schema 校验：类型错到会让读取方静默降级的才拦 ───────────────────────
{
  const f = freshFile()
  const s = mk(f)
  ok('platforms.qq 非布尔 → E_CONFIG_SCHEMA',
    codeOf(() => s.write({ platforms: { qq: 'yes' } })) === E_CONFIG_SCHEMA)
  ok('llm 写成字符串 → E_CONFIG_SCHEMA',
    codeOf(() => s.write({ llm: 'oops' })) === E_CONFIG_SCHEMA)
  ok('platforms 全布尔通过', (() => { try { s.write({ platforms: { qq: true, wechat: false } }); return true } catch { return false } })())
  ok('未知顶层键不拦（向前兼容）', (() => { try { s.write({ someFutureSection: { x: 1 } }); return true } catch { return false } })())
  const err = (() => { try { s.write({ llm: 1 }) } catch (e) { return e } })()
  ok('schema 错误带 problems[]', Array.isArray(err?.problems) && err.problems.length > 0)
}

// ── ⑨ 锁：抢不到如实报错；过期锁可接管 ───────────────────────────────────
{
  const f = freshFile()
  writeFile(f, '{"a":1}')
  const lockFile = f + '.lock'
  writeFile(lockFile, JSON.stringify({ token: 'other', pid: 1, at: Date.now() }))
  const s = mk(f, { lockTimeoutMs: 150, lockStaleMs: 60_000 })
  const err = (() => { try { s.update((c) => { c.a = 2 }) } catch (e) { return e } })()
  ok('抢不到锁 → E_CONFIG_LOCK', err?.code === E_CONFIG_LOCK, String(err?.code))
  ok('锁错误标 retryable（面板可提示重试）', err?.retryable === true)
  ok('抢不到锁时配置没变', JSON.parse(readText(f)).a === 1)
  ok('抢不到锁时不删别人的锁', fs.existsSync(lockFile))

  // 过期锁（持锁进程崩了）：超过 lockStaleMs 直接接管
  const old = new Date(Date.now() - 120_000)
  fs.utimesSync(lockFile, old, old)
  const s2 = mk(f, { lockTimeoutMs: 500, lockStaleMs: 10_000 })
  const r = s2.update((c) => { c.a = 3 })
  ok('过期锁被接管', r.changed === true && JSON.parse(readText(f)).a === 3)
  ok('接管后锁已释放', !fs.existsSync(lockFile))
}

// ── ⑨b 释放时锁文件解析失败：不能误删别人的锁 ─────────────────────────────
{
  const f = freshFile()
  writeFile(f, '{"a":1}')
  const lockFile = f + '.lock'
  const s = mk(f, { lockTimeoutMs: 500 })
  // 模拟另一个进程刚 openSync('wx')、还没 writeSync 的空锁窗口：
  // 持锁进程在 update 的 finally 里读到空文件，解析失败也不能 unlink。
  s.update((c) => { c.a = 2; fs.writeFileSync(lockFile, '') })
  ok('锁文件被写坏 → release 不误删', fs.existsSync(lockFile))
  ok('配置本身仍然写入成功', JSON.parse(readText(f)).a === 2)
  try { fs.unlinkSync(lockFile) } catch {}
}

// ── ⑩ 并发写不丢更新：真子进程，各 +1，最终必须恰好 N ────────────────────
{
  const f = freshFile()
  writeFile(f, '{}\n')
  const child = path.join(TMP, 'bump.mjs')
  writeFile(child, [
    `import { createConfigStore } from ${JSON.stringify(STORE_URL)}`,
    `const store = createConfigStore({ configPath: process.argv[2], lockTimeoutMs: 20000 })`,
    `const r = store.update((cfg) => { cfg.count = (Number(cfg.count) || 0) + 1 })`,
    `process.exit(r.changed ? 0 : 2)`,
    '',
  ].join('\n'))

  const N = 6
  const runs = Array.from({ length: N }, () => new Promise((resolve) => {
    const p = spawn(process.execPath, [child, f], { windowsHide: true, stdio: 'ignore' })
    p.on('exit', (code) => resolve(code))
    p.on('error', () => resolve(-1))
  }))
  const codes = await Promise.all(runs)
  ok(`${N} 个子进程全部写成功`, codes.every((c) => c === 0), JSON.stringify(codes))
  const final = JSON.parse(readText(f))
  ok(`并发 ${N} 次 +1 一次不丢（count=${final.count}）`, final.count === N, String(final.count))
  ok('并发结束后没有残留锁', !fs.existsSync(f + '.lock'))
  ok('并发结束后没有残留临时文件', fs.readdirSync(TMP).every((n) => !n.endsWith('.tmp')))
  ok('并发过程中 .bak 是合法 JSON', !fs.existsSync(f + '.bak') || (() => {
    try { JSON.parse(readText(f + '.bak')); return true } catch { return false }
  })())
}

// ── ⑪ maskSecrets：GET /api/config 的脱敏契约 ────────────────────────────
{
  const cfg = {
    llm: { api_key: 'sk-llm', model: 'm' },
    imageGen: { api_key: 'sk-img' },
    vision: { api_key: 'sk-vis' },
    ledger: { apiKey: 'led-1', enabled: true },
    esp32: {
      token: 'dev-token',
      asr: { openai: { apiKey: 'a1' }, volcengine: { apiKey: '' } },
      tts: { cloud: { apiKey: 't1' }, volcengine: { apiKey: 't2' } },
    },
    qq: { port: 8080 },
  }
  const safe = maskSecrets(cfg)
  const dump = JSON.stringify(safe)
  for (const leak of ['sk-llm', 'sk-img', 'sk-vis', 'led-1', 'dev-token', 'a1', 't1', 't2']) {
    ok(`响应里没有明文 ${leak}`, !dump.includes(leak))
  }
  ok('llm → hasKey:true', safe.llm.hasKey === true && safe.llm.model === 'm')
  ok('imageGen → hasKey:true', safe.imageGen.hasKey === true)
  ok('vision → hasKey:true', safe.vision.hasKey === true)
  ok('ledger → hasKey:true 且保留 enabled', safe.ledger.hasKey === true && safe.ledger.enabled === true)
  ok('esp32.token → tokenSet:true', safe.esp32.tokenSet === true && !('token' in safe.esp32))
  ok('esp32 空密钥 → hasKey:false', safe.esp32.asr.volcengine.hasKey === false)
  ok('esp32 有密钥 → hasKey:true', safe.esp32.tts.cloud.hasKey === true)
  ok('普通字段原样', safe.qq.port === 8080)
  ok('不改原对象', cfg.llm.api_key === 'sk-llm' && cfg.esp32.token === 'dev-token')
  ok('空配置也能脱敏', JSON.stringify(maskSecrets({})) === '{}')
  ok('undefined 也能脱敏', JSON.stringify(maskSecrets(undefined)) === '{}')
  ok('SECRET_PATHS 覆盖 esp32 provider 密钥', SECRET_PATHS.some((p) => p[0] === 'esp32' && p[1] === 'asr'))
}

// ── ⑫ 模块自检 ───────────────────────────────────────────────────────────
{
  ok('createConfigStore 是函数', typeof createConfigStore === 'function')
  ok('maskSecrets 是函数', typeof maskSecrets === 'function')
  const s = mk(freshFile())
  ok('返回值带 configPath / bakFile / lockFile', s.configPath && s.bakFile === s.configPath + '.bak' && s.lockFile === s.configPath + '.lock')
  ok('四个错误码齐全', [E_CONFIG_CORRUPT, E_CONFIG_READ, E_CONFIG_LOCK, E_CONFIG_SCHEMA].every((c) => typeof c === 'string'))
}

console.log(fail ? `\n✗ ${fail} 条没过（通过 ${pass}）` : `\n✓ 全部 ${pass} 条通过`)
process.exit(fail ? 1 : 0)
