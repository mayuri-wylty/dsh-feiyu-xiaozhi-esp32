// 通道生命周期注册表（lib/channels.js）回归测试
//
// 要防的回归：
//   ① 开关写盘失败时进程被误杀/误拉（必须先写盘、写成功才动进程）
//   ② 平台关着但进程还在（「彻底静默」没做到）
//   ③ 端口上已经有活的服务，却被重复拉起第二个
//   ④ 启动失败后每 60 秒重试一次，把电脑挤爆（要有 3 分钟退避）
//   ⑤ 一个通道抛错拖垮另外四个
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const REPO = path.dirname(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const { createChannelRegistry } = await import(pathToFileURL(path.join(REPO, 'lib', 'channels.js')).href)
const { PLATFORM_KEYS } = await import(pathToFileURL(path.join(REPO, 'tools', 'lib', 'platforms.mjs')).href)

let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`) }
}

/** 一个可观测的假通道：记录每次 start/stop，running 自己维护。 */
function fakeChannel(name, opts = {}) {
  const ch = {
    calls: [],
    live: !!opts.live,
    startResult: opts.startResult ?? { ok: true, pid: 100 },
    probeResult: opts.probeResult ?? false,
    running: () => ch.live,
    start() {
      ch.calls.push('start')
      if (opts.throwOnStart) throw new Error('boom')
      if (ch.startResult.ok) ch.live = true
      return { ...ch.startResult, pid: ch.startResult.pid ?? 100, name }
    },
    stop() {
      ch.calls.push('stop')
      ch.live = false
      return { ok: true }
    },
  }
  if (opts.probe !== false) ch.probe = () => ch.probeResult
  return ch
}

function makeRig({ platforms = {}, writeThrows = false, readThrows = false, channels = {}, now } = {}) {
  const disk = { platforms: { ...platforms } }
  const rig = {
    disk,
    writes: 0,
    clock: 1_000_000,
    channels,
    registry: null,
  }
  rig.registry = createChannelRegistry({
    readCfg: () => {
      if (readThrows) throw new Error('配置坏了')
      return { platforms: { ...disk.platforms } }
    },
    writeCfg: (cfg) => {
      if (writeThrows) throw new Error('磁盘满了')
      rig.writes++
      disk.platforms = { ...cfg.platforms }
    },
    channels,
    log: () => {},
    now: now ?? (() => rig.clock),
  })
  return rig
}

function fiveFakes(opts = {}) {
  const out = {}
  for (const key of PLATFORM_KEYS) out[key] = fakeChannel(key, opts[key] ?? opts)
  return out
}

// ① set(true)：先写盘，再拉起
{
  const chans = fiveFakes()
  const rig = makeRig({ platforms: { qq: false }, channels: chans })
  const r = await rig.registry.set('qq', true)
  ok('set(true) 成功', r.ok === true && r.on === true)
  ok('set(true) 写了盘', rig.disk.platforms.qq === true && rig.writes === 1)
  ok('set(true) 拉起了进程', chans.qq.live === true && chans.qq.calls.join(',') === 'start')
  ok('set(true) 返回 running', r.result?.running === true)
}

// ② set(false)：先写盘，再停
{
  const chans = fiveFakes({ live: true })
  const rig = makeRig({ platforms: { qq: true }, channels: chans })
  const r = await rig.registry.set('qq', false)
  ok('set(false) 写了盘', rig.disk.platforms.qq === false)
  ok('set(false) 停了进程', chans.qq.live === false && chans.qq.calls.join(',') === 'stop')
  ok('set(false) 返回 enabled:false', r.result?.enabled === false)
}

// ③ 写盘失败：进程一动不动，返回 ok:false
{
  const chans = fiveFakes({ live: true })
  const rig = makeRig({ platforms: { qq: true }, channels: chans, writeThrows: true })
  const r = await rig.registry.set('qq', false)
  ok('写盘失败 → ok:false', r.ok === false && r.code === 'E_INTERNAL')
  ok('写盘失败 → 没动进程', chans.qq.calls.length === 0 && chans.qq.live === true)
  ok('写盘失败 → 盘上还是旧值', rig.disk.platforms.qq === true)
}

// ③b 读盘失败：绝不写盘（坏配置不能被 {} 覆盖成只剩 platforms）
{
  const chans = fiveFakes({ live: true })
  const rig = makeRig({ platforms: { qq: true }, channels: chans, readThrows: true })
  const r = await rig.registry.set('qq', false)
  ok('读盘失败 → ok:false 且 E_INTERNAL', r.ok === false && r.code === 'E_INTERNAL', JSON.stringify(r))
  ok('读盘失败 → 一次都没写', rig.writes === 0)
  ok('读盘失败 → 没动进程', chans.qq.calls.length === 0 && chans.qq.live === true)
}

// ④ 参数校验
{
  const rig = makeRig({ channels: fiveFakes() })
  const bad = await rig.registry.set('qqq', true)
  ok('未知平台 → E_UNKNOWN_PLATFORM', bad.ok === false && bad.code === 'E_UNKNOWN_PLATFORM')
  const notBool = await rig.registry.set('qq', 'true')
  ok('on 非布尔 → E_BAD_REQUEST', notBool.ok === false && notBool.code === 'E_BAD_REQUEST')
  ok('参数错不写盘', rig.writes === 0)
}

// ⑤ probe 为真：端口上已有活实例 → 不抢，不 start
{
  const chans = fiveFakes({ probeResult: true })
  const rig = makeRig({ platforms: { esp32: true }, channels: chans })
  const r = await rig.registry.reconcile('esp32', { force: true })
  ok('probe 为真 → action:external', r.action === 'external' && r.running === true)
  ok('probe 为真 → 没 start', chans.esp32.calls.length === 0)
  ok('probe 为真 → status 也报 running（医生与面板同一口径）', rig.registry.status().esp32.running === true)
}

// ⑤b set 走 updateCfg：锁内读-改-写（不再自己 read + 整份 write 覆盖）
{
  const chans = fiveFakes()
  let updates = 0, writes = 0
  const registry = createChannelRegistry({
    readCfg: () => ({ platforms: { qq: true } }),
    writeCfg: () => { writes++ },
    updateCfg: (fn) => { updates++; const cfg = { platforms: {} }; fn(cfg); return { changed: true, cfg } },
    channels: chans,
    log: () => {},
  })
  const r = await registry.set('qq', true)
  ok('set 优先走 updateCfg', r.ok === true && updates === 1 && writes === 0)
}

// ⑥ 启动失败 → 3 分钟退避，退避期内不再重试
{
  const chans = fiveFakes({ startResult: { ok: false, error: '端口占用' } })
  const rig = makeRig({ platforms: { qq: true }, channels: chans })
  const first = await rig.registry.reconcile('qq', { force: true })
  ok('首次失败 → 有 error', first.running === false && first.error === '端口占用')
  const second = await rig.registry.reconcile('qq')
  ok('退避期内不重试', chans.qq.calls.length === 1 && second.action === 'backoff')
  rig.clock += 3 * 60_000 + 1
  chans.qq.startResult = { ok: true, pid: 7 }
  const third = await rig.registry.reconcile('qq')
  ok('退避过后重试并成功', third.running === true && chans.qq.calls.length === 2)
  ok('成功后 status 里 error 清空', rig.registry.status().qq.error === null)
}

// ⑦ start 抛错被兜住，不当成成功
{
  const chans = fiveFakes({ throwOnStart: true })
  const rig = makeRig({ platforms: { qq: true }, channels: chans })
  const r = await rig.registry.reconcile('qq', { force: true })
  ok('start 抛错 → running:false', r.running === false && /boom/.test(r.error || ''))
}

// ⑧ reconcileAll：五个都对齐，一个抛错不影响其它
{
  const chans = fiveFakes()
  chans.douyin.start = () => { throw new Error('douyin 炸了') }
  const rig = makeRig({
    platforms: { bilibili: true, qq: false, wechat: false, douyin: true, esp32: false },
    channels: chans,
  })
  const all = await rig.registry.reconcileAll()
  ok('reconcileAll 覆盖五个键', PLATFORM_KEYS.every((k) => all[k] && typeof all[k].running === 'boolean'))
  ok('开着的起来了', all.bilibili.running === true && all.bilibili.action === 'started')
  // 第一次看到它是关的：不拉起，也不做破坏性清理（否则会杀主人自己开的 QQ）
  ok('关着的不拉起', all.qq.running === false && !chans.qq.calls.includes('start'))
  ok('首次观察关着 → 不动进程', chans.qq.calls.length === 0, chans.qq.calls.join(','))
  ok('炸掉的那个有 error', typeof all.douyin.error === 'string' && all.douyin.error.length > 0)
  ok('其它没被拖垮', all.esp32.running === false && all.wechat.running === false)
}

// ⑨ 开→关的那一刻必须无条件 stop：进程可能已经自己崩了，
//   但它拉起的网关 / 语音服务还挂着（QQ 的 NapCat + SoVITS 就是这样）。
{
  const chans = fiveFakes()
  const rig = makeRig({ platforms: { qq: true }, channels: chans })
  await rig.registry.reconcile('qq', { force: true })
  ok('开着时拉起', chans.qq.live === true && chans.qq.calls.join(',') === 'start')
  // 模拟进程自己死了（running 为 false），开关随之被关掉
  chans.qq.live = false
  rig.disk.platforms.qq = false
  const r = await rig.registry.reconcile('qq')
  ok('开→关：即使进程已死也跑一次 stop', r.action === 'stopped' && chans.qq.calls.join(',') === 'start,stop')
  const r2 = await rig.registry.reconcile('qq')
  ok('之后不再重复 stop', r2.action === 'none' && chans.qq.calls.join(',') === 'start,stop')
}

// ⑩ 首次观察就是关的：不动进程。那时本插件还没起过任何东西，
//    无条件 stop 会去杀主人自己开的 QQ / 手动起的机器人（见 #1 审查发现）。
{
  const chans = fiveFakes()
  const rig = makeRig({ platforms: { qq: false }, channels: chans })
  const r1 = await rig.registry.reconcile('qq')
  const r2 = await rig.registry.reconcile('qq')
  ok('首次就关着 → 不 stop', r1.action === 'none' && chans.qq.calls.length === 0, chans.qq.calls.join(','))
  ok('再对齐一次也不 stop', r2.action === 'none' && chans.qq.calls.length === 0)
}

// ⑨ 关着但进程还活着 → reconcile 必须停掉（彻底静默）
{
  const chans = fiveFakes({ live: true })
  const rig = makeRig({ platforms: { qq: false }, channels: chans })
  const r = await rig.registry.reconcile('qq')
  ok('关着但活着 → 停掉', r.action === 'stopped' && chans.qq.live === false)
  ok('关着且已停 → 再 reconcile 是 none', (await rig.registry.reconcile('qq')).action === 'none')
}

// ⑩ status() 只读，形状固定
{
  const chans = fiveFakes({ live: true })
  const rig = makeRig({ platforms: { bilibili: true, qq: false, wechat: false, douyin: false, esp32: false }, channels: chans })
  const s = rig.registry.status()
  ok('status 五个键齐全', PLATFORM_KEYS.every((k) => s[k] && 'enabled' in s[k] && 'running' in s[k]))
  ok('status.enabled 来自 config', s.bilibili.enabled === true && s.qq.enabled === false)
  ok('status 不写盘', rig.writes === 0)
  ok('status 不动进程', chans.bilibili.calls.length === 0)
}

// ⑪ 配置读不到也不炸（fail-open，别把服务停了）
{
  const chans = fiveFakes()
  const registry = createChannelRegistry({
    readCfg: () => { throw new Error('配置坏了') },
    writeCfg: () => {},
    channels: chans,
    log: () => {},
  })
  const s = registry.status()
  ok('读配置炸了 → status 不抛', !!s.bilibili)
  const r = await registry.reconcile('qq').catch((e) => ({ crash: String(e) }))
  ok('读配置炸了 → reconcile 不抛', !r.crash, JSON.stringify(r))
}

// ⑫ resetBackoff：登录成功后想立刻重试
{
  const chans = fiveFakes({ startResult: { ok: false, error: '网关没起' } })
  const rig = makeRig({ platforms: { qq: true }, channels: chans })
  await rig.registry.reconcile('qq', { force: true })
  await rig.registry.reconcile('qq')
  ok('退避中', chans.qq.calls.length === 1)
  rig.registry.resetBackoff('qq')
  chans.qq.startResult = { ok: true }
  const r = await rig.registry.reconcile('qq')
  ok('reset 之后立刻重试', r.running === true && chans.qq.calls.length === 2)
}

// ⑬ 读配置失败 ≠ 全关：上一轮开着，这一轮读盘抛错 → 不能 stop 任何东西
{
  const chans = fiveFakes()
  let clock = 1_000_000
  let broken = false
  const registry = createChannelRegistry({
    readCfg: () => { if (broken) throw new Error('配置坏了'); return { platforms: { qq: true } } },
    writeCfg: () => {},
    channels: chans,
    log: () => {},
    now: () => clock,
  })
  await registry.reconcile('qq', { force: true }) // wasOn = true，并拉起
  ok('先让 wasOn=true 并拉起', chans.qq.live === true && chans.qq.calls.join(',') === 'start')
  broken = true
  const r = await registry.reconcile('qq')
  ok('读配置失败 → action:read-error', r.action === 'read-error' && /配置坏了/.test(r.error || ''), JSON.stringify(r))
  ok('读配置失败 → running 如实反映', r.running === true)
  ok('读配置失败 → 没有 stop', !chans.qq.calls.includes('stop') && chans.qq.live === true, chans.qq.calls.join(','))
  const all = await registry.reconcileAll()
  ok('reconcileAll 读配置失败 → 全部没 stop', PLATFORM_KEYS.every((k) => !chans[k].calls.includes('stop')))
  ok('reconcileAll 读配置失败 → 都是 read-error', PLATFORM_KEYS.every((k) => all[k].action === 'read-error'))
  // 恢复读盘后，wasOn 没被污染：真正关掉时仍会跑一次 stop
  broken = false
  ok('恢复读盘后正常对齐', (await registry.reconcile('qq')).action === 'none')
}

// ⑭ start 返回 ok 但进程没活（秒退）→ 下一轮必须退避，而不是立刻再拉
{
  const chans = fiveFakes()
  // spawn 成功但进程立刻死了：live 始终为 false
  chans.qq.start = () => { chans.qq.calls.push('start'); return { ok: true, pid: 9 } }
  const rig = makeRig({ platforms: { qq: true }, channels: chans })
  const first = await rig.registry.reconcile('qq')
  ok('spawn ok 但没活 → 首轮 action:started', first.action === 'started', JSON.stringify(first))
  rig.clock += 60_000
  const second = await rig.registry.reconcile('qq')
  ok('秒退 → 下一轮 backoff', second.action === 'backoff' && chans.qq.calls.length === 1, JSON.stringify(second))
  rig.clock += 3 * 60_000
  const third = await rig.registry.reconcile('qq')
  ok('退避期满才再拉', chans.qq.calls.length === 2 && third.action === 'started')
}

// ⑮ 进程真的活着后，下一轮才清零退避
{
  const chans = fiveFakes()
  const rig = makeRig({ platforms: { qq: true }, channels: chans })
  await rig.registry.reconcile('qq')             // start 成功，live=true
  const second = await rig.registry.reconcile('qq')
  ok('活着 → action:none', second.action === 'none' && second.running === true)
  chans.qq.live = false                           // 之后才死
  const third = await rig.registry.reconcile('qq')
  ok('活过一轮后再死 → 不在退避，立刻重拉', third.action === 'started' && chans.qq.calls.length === 2, JSON.stringify(third))
}

// ⑯ start 返回 ok+skipped：不算成功、不显示 running、不清退避
{
  const chans = fiveFakes()
  chans.douyin.start = () => { chans.douyin.calls.push('start'); return { ok: true, already: true, skipped: 'dm-disabled' } }
  const rig = makeRig({ platforms: { douyin: true }, channels: chans })
  const r = await rig.registry.reconcile('douyin')
  ok('skipped → running:false, action:none', r.running === false && r.action === 'none' && r.enabled === true, JSON.stringify(r))
  ok('skipped → 带回 skipped 原因', r.skipped === 'dm-disabled')
  ok('skipped → 不清退避（下一轮 backoff）', (await rig.registry.reconcile('douyin')).action === 'backoff' && chans.douyin.calls.length === 1)
}

console.log(`\nchannels-test: ${pass} 通过, ${fail} 失败`)
process.exit(fail ? 1 : 0)
