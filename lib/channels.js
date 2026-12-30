// 通道生命周期注册表 —— 「开关一改，进程跟着走」的唯一实现。
//
// 以前每个平台各写一套：startQQ 里判 platforms.qq、看门狗里再判 qq.enabled、
// 开机自启里又判 qq.startWithDsh，三处判断各写各的，改一个忘两个就出现
// 「开关关了进程还在」「开关开了没反应」。现在所有平台共用这一张表：
//
//   readCfg()            每次重新读盘（面板改完立刻生效，不缓存）
//   platformOn(cfg,key)  唯一权威（tools/lib/platforms.mjs）
//   channel.start/stop/running/probe
//
// 三条不变量：
//   ① 平台关着 → 一定 stop；开关写盘失败就什么都不动
//   ② 平台开着但没活 → start；失败退避 3 分钟（和旧 svcWatch 一致），别把电脑挤爆
//   ③ 端口上已经有活的服务（probe 为真）→ 不抢，认它
import { spawn } from 'node:child_process'
import { PLATFORM_KEYS, PLATFORM_LABELS, platformOn } from '../core/lib/platforms.mjs'
import { swallow } from '../core/infra/swallow.js'
import { validateConnectorManifest, buildConnectorEnv } from './connector-manifest.js'

const DEFAULT_BACKOFF_MS = 3 * 60_000

/**
 * @param {object} opts
 * @param {() => object} opts.readCfg      读当前配置（每次都读盘）
 * @param {(cfg:object) => void} opts.writeCfg 原子写配置；抛错表示写失败
 * @param {(mutator:Function) => object} [opts.updateCfg] 锁内读-改-写（优先；store.update）
 * @param {Record<string, Channel>} opts.channels
 * @param {(msg:string) => void} [opts.log]
 * @param {number} [opts.backoffMs]
 * @param {() => number} [opts.now]
 *
 * @typedef {object} Channel
 * @property {() => ({ok:boolean, pid?:number, error?:string, already?:boolean}|Promise<any>)} start
 * @property {() => ({ok:boolean}|Promise<any>)} stop
 * @property {() => boolean} [running]   进程还在不在（默认 false）
 * @property {() => (boolean|Promise<boolean>)} [probe] 端口上是不是已经有活的实例
 */
export function createChannelRegistry(opts = {}) {
  const readCfg = opts.readCfg
  const writeCfg = opts.writeCfg
  const updateCfg = opts.updateCfg
  const channels = { ...(opts.channels ?? {}) }
  const manifestProcs = new Map()
  const loadedManifests = new Map()
  const log = typeof opts.log === 'function' ? opts.log : () => {}
  const backoffMs = Number(opts.backoffMs ?? DEFAULT_BACKOFF_MS)
  const now = typeof opts.now === 'function' ? opts.now : Date.now

  /** key → { lastAttemptAt, lastError } */
  const state = new Map()
  const stOf = (key) => {
    if (!state.has(key)) state.set(key, { lastAttemptAt: 0, lastError: null, wasOn: undefined, external: false })
    return state.get(key)
  }

  const isRunning = (key) => {
    try { return !!channels[key]?.running?.() } catch (e) { swallow('channels:isRunning', e); return false }
  }
  const await1 = (v) => (v && typeof v.then === 'function' ? v : Promise.resolve(v))
  const errText = (e) => String(e?.message ?? e ?? '').slice(0, 300)
  // 配置读不到时用空对象（= 平台默认值）：与 status() 同一条口径，
  // 否则「读盘偶发失败」会把 reconcileAll 整个炸掉，五个通道全都不动。
  const safeReadCfg = () => { try { return readCfg() || {} } catch (e) { swallow('channels:safeReadCfg', e); return {} } }

  /** 把通道停掉；stop 抛错也认（下次 tick 还会再来）。 */
  async function stopChannel(key) {
    const ch = channels[key]
    if (!ch) return { ok: false, error: '没有这个通道', code: 'E_UNKNOWN_PLATFORM' }
    try {
      const r = await await1(ch.stop())
      stOf(key).lastError = null
      return r ?? { ok: true }
    } catch (e) {
      const msg = errText(e)
      stOf(key).lastError = msg
      log(`[通道] ${PLATFORM_LABELS[key] ?? key} 停止失败：${msg}`)
      return { ok: false, error: msg }
    }
  }

  /**
   * 让一个通道对齐开关状态。
   * @returns {Promise<{key:string, enabled:boolean, running:boolean, action:string, error?:string}>}
   */
  async function reconcile(key, { force = false } = {}) {
    const ch = channels[key]
    if (!ch) {
      return { key, enabled: false, running: false, action: 'none', error: '没有这个通道', code: 'E_UNKNOWN_PLATFORM' }
    }
    // 读配置失败 ≠ 全关：此时什么都不动（不更新 wasOn、不 stop、不 start），
    // 否则 {} 会让 platformOn 判成关，上一轮开着的 QQ / NapCat / SoVITS / 微信会被一并停掉。
    let cfg
    try { cfg = readCfg() || {} } catch (e) {
      const msg = errText(e)
      log(`[通道] ${PLATFORM_LABELS[key] ?? key} 读配置失败，本轮不动进程：${msg}`)
      return { key, enabled: false, running: isRunning(key), action: 'read-error', error: msg }
    }
    const want = platformOn(cfg, key)
    const st0 = stOf(key)
    // 记住"上一轮是不是开着"：从开到关那一刻必须**无条件**跑一次 stop()。
    // 只看 running() 是不够的 —— 进程可能已经自己崩了，可它拉起来的网关/语音服务
    // 还挂在那儿（QQ 的 NapCat 和 SoVITS 就是这样），不显式收就永远收不掉。
    // 但"第一次观察"（st0.wasOn === undefined）不算开→关：那时本插件还没起过任何进程，
    // 无条件 stop 会去杀主人自己开着的 QQ 客户端 / 手动起的机器人。
    // 上次 DSH 崩溃留下的残骸就让它留着 —— 代价远小于每次启动都强杀本机 QQ。
    const flippedOff = want === false && st0.wasOn === true
    st0.wasOn = want

    if (!want) {
      st0.external = false
      if (!isRunning(key) && !flippedOff) return { key, enabled: false, running: false, action: 'none' }
      await stopChannel(key)
      log(`[通道] ${PLATFORM_LABELS[key] ?? key} 开关关着 → 已停止`)
      return { key, enabled: false, running: isRunning(key), action: 'stopped' }
    }

    const st = stOf(key)
    if (isRunning(key)) {
      // 进程确实活着才清退避：start() 返回 ok 只代表 spawn 成功，秒退的进程要按 3 分钟退避
      st.lastAttemptAt = 0
      st.external = false
      return { key, enabled: true, running: true, action: 'none' }
    }

    if (!force && st.lastAttemptAt && now() - st.lastAttemptAt < backoffMs) {
      return { key, enabled: true, running: false, action: 'backoff', error: st.lastError ?? undefined }
    }

    // 端口上已经有活的实例（手动起的 / 上次没杀干净 / 计划任务拉起来的）→ 不抢
    if (typeof ch.probe === 'function') {
      try {
        if (await await1(ch.probe())) {
          st.lastAttemptAt = 0
          st.lastError = null
          // status() 要能看见它：否则医生会一直报「开关开着但进程没跑」，
          // 修复调 reconcile 又只得到 external，重探永远不翻转。
          st.external = true
          return { key, enabled: true, running: true, action: 'external' }
        }
      } catch (e) { swallow('channels:probe', e) }
    }
    st.external = false

    st.lastAttemptAt = now()
    try {
      const r = await await1(ch.start())
      if (r?.ok && r.skipped) {
        // 宿主主动跳过（如抖音私信子功能关闭）：不算成功，不报 running，也不清退避
        return { key, enabled: true, running: false, action: 'none', skipped: r.skipped }
      }
      if (r?.ok) {
        // 不清 lastAttemptAt：等后续某一轮 isRunning 为 true 再清（见上）
        st.lastError = null
        return { key, enabled: true, running: true, action: r.already ? 'none' : 'started' }
      }
      const msg = r?.error ? String(r.error).slice(0, 300) : '启动失败'
      st.lastError = msg
      log(`[通道] ${PLATFORM_LABELS[key] ?? key} 拉起失败：${msg}`)
      return { key, enabled: true, running: false, action: 'started', error: msg }
    } catch (e) {
      const msg = errText(e)
      st.lastError = msg
      log(`[通道] ${PLATFORM_LABELS[key] ?? key} 拉起异常：${msg}`)
      return { key, enabled: true, running: false, action: 'error', error: msg }
    }
  }

  /** 五个通道全对齐（开机自启 + 每分钟看门狗都走它）。 */
  async function reconcileAll() {
    const out = {}
    for (const key of PLATFORM_KEYS) {
      // 一个通道抛错不能拖垮其它四个
      try { out[key] = await reconcile(key) }
      catch (e) { out[key] = { key, enabled: platformOn(safeReadCfg(), key), running: false, action: 'error', error: errText(e) } }
    }
    return out
  }

  /**
   * 面板开关：先写盘，再动作。写盘失败 → 进程不动，返回 ok:false。
   * @returns {Promise<{ok:boolean, key:string, on:boolean, code?:string, error?:string, result?:object}>}
   */
  async function set(key, on) {
    if (!PLATFORM_KEYS.includes(key)) return { ok: false, key, on: !!on, code: 'E_UNKNOWN_PLATFORM', error: `未知平台：${key}` }
    if (typeof on !== 'boolean') return { ok: false, key, on: !!on, code: 'E_BAD_REQUEST', error: 'on 必须是布尔值' }
    // 优先走 updateCfg（store.update 的锁内读-改-写）：否则与 focus/voice 等
    // 跨进程写入并发时，后写的旧快照会把对方的更新整份覆盖。
    if (typeof updateCfg === 'function') {
      try {
        updateCfg((cfg) => {
          cfg.platforms = { ...(cfg.platforms ?? {}), [key]: on }
        })
      } catch (e) {
        return { ok: false, key, on, code: 'E_INTERNAL', error: '写配置失败：' + errText(e) }
      }
    } else {
      // 读配置失败（坏 JSON / 被占用）时**绝不写盘**：以前这里拿到的是 readCfgFile()
      // 吞掉错误后的 {}，再整份写回，会把主人的全部设置覆盖成只剩 platforms。
      let cfg
      try { cfg = readCfg() } catch (e) { return { ok: false, key, on, code: 'E_INTERNAL', error: '读配置失败：' + errText(e) } }
      const next = { ...cfg, platforms: { ...(cfg.platforms ?? {}), [key]: on } }
      try { writeCfg(next) } catch (e) { return { ok: false, key, on, code: 'E_INTERNAL', error: '写配置失败：' + errText(e) } }
    }
    const result = await reconcile(key, { force: true })
    return { ok: true, key, on, result }
  }

  /** 只读快照：面板与 /services 用。 */
  function status() {
    const cfg = safeReadCfg()
    const out = {}
    for (const key of PLATFORM_KEYS) {
      out[key] = {
        enabled: platformOn(cfg, key),
        // 外部实例（probe 认领的端口）也算 running：医生与面板看到的是同一件事
        running: isRunning(key) || stOf(key).external === true,
        error: stOf(key).lastError,
      }
    }
    return out
  }

  /** 登录了新的平台账号之类，把退避清零，让下一轮立刻重试。 */
  function resetBackoff(key) {
    // 保留 wasOn：清退避不能把「上一轮开/关」的记忆也清掉，否则下一轮会多跑一次清理 stop
    const reset = (k) => { const st = stOf(k); st.lastAttemptAt = 0; st.lastError = null }
    if (key) reset(key)
    else for (const k of PLATFORM_KEYS) reset(k)
  }

  /** 将外部 Connector manifest 注册为受管 Channel（复用退避/开关/probe 三不变量）。 */
  function registerManifestChannel(rawManifest, runtimeOpts = {}) {
    const valid = rawManifest?.entryPath ? { ok: true, manifest: rawManifest } : validateConnectorManifest(rawManifest, runtimeOpts.dir || '')
    if (!valid.ok) return { ok: false, error: valid.error }
    const m = valid.manifest
    loadedManifests.set(m.platform, m)
    const spawnFn = runtimeOpts.spawn || spawn
    const resolveBin = runtimeOpts.resolveBin || ((rt) => rt === 'python' ? (process.env.FEIYU_PYTHON || 'python') : process.execPath)
    channels[m.platform] = {
      manifest: m,
      running: () => {
        const proc = manifestProcs.get(m.platform)
        return Boolean(proc && proc.exitCode === null && proc.signalCode === null)
      },
      probe: typeof runtimeOpts.probe === 'function' ? runtimeOpts.probe : undefined,
      start: async () => {
        const prev = manifestProcs.get(m.platform)
        if (prev && prev.exitCode === null && prev.signalCode === null) return { ok: true, already: true, pid: prev.pid }
        const env = buildConnectorEnv(m, runtimeOpts)
        const child = spawnFn(resolveBin(m.runtime), [m.entryPath, ...m.args], {
          cwd: m.dir || undefined,
          env,
          windowsHide: true,
          stdio: runtimeOpts.stdio || 'ignore',
        })
        manifestProcs.set(m.platform, child)
        child?.on?.('exit', () => { if (manifestProcs.get(m.platform) === child) manifestProcs.delete(m.platform) })
        child?.on?.('error', (e) => {
          swallow(`channels:manifest:${m.platform}`, e)
          if (manifestProcs.get(m.platform) === child) manifestProcs.delete(m.platform)
        })
        return { ok: true, pid: child?.pid ?? null }
      },
      stop: async () => {
        const proc = manifestProcs.get(m.platform)
        manifestProcs.delete(m.platform)
        if (proc && typeof proc.kill === 'function') {
          try { proc.kill() } catch (e) { swallow(`channels:manifest-stop:${m.platform}`, e) }
        }
        return { ok: true }
      },
    }
    return { ok: true, platform: m.platform, manifest: m }
  }

  if (Array.isArray(opts.connectorManifests)) {
    for (const m of opts.connectorManifests) {
      if (m?.platform && channels[m.platform]) {
        channels[m.platform].manifest = m
        loadedManifests.set(m.platform, m)
      } else {
        registerManifestChannel(m, opts.connectorRuntimeOpts || {})
      }
    }
  }

  /** 停止并清理所有由 manifest 拉起的子进程。 */
  async function dispose() {
    const procs = Array.from(manifestProcs.entries())
    manifestProcs.clear()
    for (const [platform, proc] of procs) {
      if (proc && typeof proc.kill === 'function') {
        try { proc.kill() } catch (e) { swallow(`channels:dispose:${platform}`, e) }
      }
    }
    return { ok: true, stopped: procs.length }
  }

  return {
    set, reconcile, reconcileAll, status, stopChannel, resetBackoff,
    registerManifestChannel,
    listManifests: () => Array.from(loadedManifests.values()),
    dispose,
  }
}
