// 配置文件的唯一权威读写层。
//
// 以前有三处写者各写各的（lib/index.js 的 writeCfgFile、tools/commands/focus.mjs 的裸
// writeFileSync、tools/lib/config.mjs 的 saveEsp32Config），两处「读-改-写」又都不加锁：
// 面板保存与 focus 切换撞在一起时，后写的那份会整份覆盖前一份，丢更新且不报错。
//
// 这里统一三件事：
//   1. 严格读：坏 JSON / 读盘失败**抛错**，绝不当成 {}（宽松读 + 写回 = 清空主人的全部配置）
//   2. 短临界区锁：只护住「读-改-写」这一小段，不跨请求持有
//      —— 不能复用 tools/lib/lock.mjs：那是进程单实例锁（进程存活期间一直持有、失败返回
//      null、绑 process.on('exit') 释放），拿它做临界区会让第二写者静默放弃、丢更新。
//   3. 原子写 + 写前快照：临时文件 + rename；改盘前把**上一份合法配置**留成 .bak
//      （坏文件不覆盖 .bak —— 那样「从备份恢复」就没有可恢复的东西了）
//
// 依赖注入 fs 是为了测试能换成「必定失败 / 必定丢更新」的假 fs。
import fsDefault from 'node:fs'
import path from 'node:path'
import { configPath as defaultConfigPath, dataPath } from '../runtime/lib/paths.mjs'
import { secretPaths } from './esp32/providers/registry.js'

/** 外发总闸三态枚举：dryRun（演练）/ staging（审稿队列）/ live（实发）。 */
export const GUARD_MODES = Object.freeze(['dryRun', 'staging', 'live'])

/**
 * 外发总闸三态归一化（工程红线 #2：保守优先，绝不静默降级为 live）。
 * - guard.mode 与 guard.dryRun 冲突（mode='live' 但 dryRun===true）→ 降级为 'staging'
 * - 仅旧配置 dryRun===false 且未设 mode → 兼容映射为 'live'
 * - 缺失/非法/损坏 → 回落 'dryRun'
 */
export function normalizeGuardMode(cfg) {
  const g = cfg?.guard
  if (!g || typeof g !== 'object') return 'dryRun'
  const rawMode = typeof g.mode === 'string' ? g.mode.trim() : ''
  if (rawMode === 'live' && g.dryRun === true) return 'staging'
  if (GUARD_MODES.includes(rawMode)) return rawMode
  if (g.dryRun === false) return 'live'
  return 'dryRun'
}

/**
 * 解析语音参考模型目录（优先级：config.voice.modelsDir → FEIYU_VOICE_MODELS_DIR → ~/.feiyu-ai/voice-models）。
 */
export function resolveVoiceModelsDir(cfg) {
  const fromCfg = typeof cfg?.voice?.modelsDir === 'string' ? cfg.voice.modelsDir.trim() : ''
  if (fromCfg) return fromCfg
  const fromEnv = typeof process.env.FEIYU_VOICE_MODELS_DIR === 'string' ? process.env.FEIYU_VOICE_MODELS_DIR.trim() : ''
  if (fromEnv) return fromEnv
  return dataPath('voice-models')
}

/** 锁的过期时间：持锁进程崩了也不会把配置永久锁死。 */
const LOCK_STALE_MS = 10_000
/** 抢锁总时长：面板点一下最多等 2 秒，等不到就如实报错（不静默丢更新）。 */
const LOCK_TIMEOUT_MS = 2_000

/** 错误码：面板据此渲染不同的修复入口，而不是一句「保存失败」。 */
export const E_CONFIG_CORRUPT = 'E_CONFIG_CORRUPT'
export const E_CONFIG_READ = 'E_CONFIG_READ'
export const E_CONFIG_LOCK = 'E_CONFIG_LOCK'
export const E_CONFIG_SCHEMA = 'E_CONFIG_SCHEMA'

/**
 * 敏感字段：GET /api/config 一律只回 hasKey，不回原值。
 * 这是唯一的清单 —— 以前 llm 在路由里脱敏、imageGen/vision 漏了，key 明文进了浏览器。
 * esp32 的密钥路径从 provider 注册表推导，避免手抄第二份。
 */
export const SECRET_PATHS = [
  ['llm', 'api_key'],
  ['imageGen', 'api_key'],
  ['vision', 'api_key'],
  ['ledger', 'apiKey'],
  ['esp32', 'token'],
  ...secretPaths().map((p) => ['esp32', ...p]),
]

/** 顶层区段里必须是对象的那些（写坏成字符串会让所有读取方静默降级）。 */
const OBJECT_SECTIONS = [
  'identity', 'owner', 'night', 'quota', 'preferences', 'share', 'voice', 'qq', 'wechat',
  'douyin', 'bilibili', 'llm', 'imageGen', 'vision', 'rvc', 'sing', 'web', 'personality',
  'freedom', 'guard', 'esp32', 'platforms', 'brain', 'migrations', 'ledger',
]

const BOM = String.fromCharCode(0xfeff)

class ConfigError extends Error {
  constructor(code, message, extra = {}) {
    super(message)
    this.code = code
    Object.assign(this, extra)
  }
}

/** 去 BOM；空白文件按「没有配置」处理。 */
function normalizeText(raw) {
  const s = String(raw ?? '')
  return (s.startsWith(BOM) ? s.slice(1) : s).trim()
}

/** 同步睡一小会儿，不烧 CPU（抢锁退避用）。 */
function sleepSync(ms) {
  if (ms <= 0) return
  const sab = new SharedArrayBuffer(4)
  Atomics.wait(new Int32Array(sab), 0, 0, ms)
}

/**
 * 创建配置存储。所有方法都可注入 fs / 路径，方便测试。
 * @param {object} [opts]
 * @param {string} [opts.configPath]
 * @param {object} [opts.fs]            node:fs 兼容对象
 * @param {number} [opts.lockTimeoutMs]
 * @param {number} [opts.lockStaleMs]
 */
export function createConfigStore(opts = {}) {
  const fs = opts.fs ?? fsDefault
  const file = opts.configPath ?? defaultConfigPath
  const lockFile = file + '.lock'
  const bakFile = file + '.bak'
  const lockTimeoutMs = opts.lockTimeoutMs ?? LOCK_TIMEOUT_MS
  const lockStaleMs = opts.lockStaleMs ?? LOCK_STALE_MS

  /**
   * 严格读：文件不存在 / 空文件 → {}（合法的「还没配置」）。
   * 坏 JSON、权限错误 → 抛 ConfigError，调用方必须拒绝写入，绝不能拿 {} 去覆盖。
   * @returns {{ cfg: object, raw: string }}
   */
  function readRaw() {
    let raw
    try {
      raw = fs.readFileSync(file, 'utf8')
    } catch (e) {
      if (e?.code === 'ENOENT') return { cfg: {}, raw: '' }
      throw new ConfigError(E_CONFIG_READ, `配置文件读取失败：${file}（${e?.message ?? e}）`, { cause: e })
    }
    const text = normalizeText(raw)
    if (!text) return { cfg: {}, raw }
    try {
      const cfg = JSON.parse(text)
      if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error('顶层不是对象')
      return { cfg, raw }
    } catch (e) {
      throw new ConfigError(E_CONFIG_CORRUPT, `配置文件不是合法 JSON：${file}（${e?.message ?? e}）`, { cause: e })
    }
  }

  /** 宽松读：只给「能渲染就先渲染」的只读路径用。坏配置退化成 {}，但带标记。 */
  function readLenient() {
    try {
      return { cfg: readRaw().cfg, corrupt: false, code: null, error: null }
    } catch (e) {
      return { cfg: {}, corrupt: true, code: e?.code || E_CONFIG_READ, error: String(e?.message ?? e) }
    }
  }

  /** 只留「上一份合法配置」当 .bak；当前文件坏着就不动它，免得把可恢复的备份冲掉。 */
  function snapshotPrevious() {
    let prev
    try {
      prev = fs.readFileSync(file, 'utf8')
    } catch (e) {
      if (e?.code === 'ENOENT') return
      throw new ConfigError(E_CONFIG_READ, `写前快照失败：${file}（${e?.message ?? e}）`, { cause: e })
    }
    if (!prev.trim()) return
    try {
      JSON.parse(normalizeText(prev))
    } catch {
      return   // 坏文件不覆盖 .bak
    }
    try { fs.writeFileSync(bakFile, prev) } catch { /* 快照失败不该挡住写入本身 */ }
  }

  /** 原子写：临时文件 + rename。 */
  function writeAtomic(cfg) {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const body = JSON.stringify(cfg, null, 2) + '\n'
    snapshotPrevious()
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
    try {
      fs.writeFileSync(tmp, body)
      fs.renameSync(tmp, file)
    } catch (e) {
      try { fs.unlinkSync(tmp) } catch { /* 清理失败不掩盖原错误 */ }
      throw e
    }
    return cfg
  }

  /** 抢锁：wx 独占创建；过期锁直接接管（持锁进程已崩）。 */
  function acquireLock() {
    fs.mkdirSync(path.dirname(lockFile), { recursive: true })
    const deadline = Date.now() + lockTimeoutMs
    const token = `${process.pid}:${Date.now()}:${Math.random().toString(36).slice(2)}`
    for (;;) {
      try {
        const fd = fs.openSync(lockFile, 'wx')
        try { fs.writeSync(fd, JSON.stringify({ token, pid: process.pid, at: Date.now() })) } finally { fs.closeSync(fd) }
        return token
      } catch (e) {
        if (e?.code !== 'EEXIST') throw new ConfigError(E_CONFIG_LOCK, `配置锁创建失败：${e?.message ?? e}`, { cause: e })
      }
      // 过期锁：持锁进程崩了就接管，否则等待
      try {
        const st = fs.statSync(lockFile)
        if (Date.now() - st.mtimeMs > lockStaleMs) {
          try {
            fs.unlinkSync(lockFile)
            continue            // 删掉了，下一轮直接抢
          } catch {
            // 删不掉（Windows 上可能被 AV/备份软件以非共享方式打开）：
            // 落到下面的 deadline/sleep，绝不能在这里无休止自旋。
          }
        }
      } catch {
        // stat 失败（锁刚好消失 / 权限问题）：也走 deadline/sleep，别空转
      }
      if (Date.now() >= deadline) {
        throw new ConfigError(E_CONFIG_LOCK, '配置文件正被另一个进程写入，请稍后重试', { retryable: true })
      }
      // 有界退避：5~20ms 抖动，避免两个进程同步重试
      sleepSync(5 + Math.floor(Math.random() * 15))
    }
  }

  function releaseLock(token) {
    let held
    try {
      held = JSON.parse(fs.readFileSync(lockFile, 'utf8'))
    } catch {
      // 读不到 / 空文件 / 半截 JSON：无法证明锁是我们的，绝不删 ——
      // 另一个进程可能刚 openSync('wx') 创建了空文件，删了会让第三个进程同时进来。
      return
    }
    if (held?.token !== token) return   // 锁已被过期接管，别删别人的
    try { fs.unlinkSync(lockFile) } catch {}
  }

  /** 校验：只拦「类型错到会让读取方静默降级」的，不做严格 schema 框架。 */
  function validate(cfg) {
    const problems = []
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) problems.push('顶层必须是对象')
    for (const k of OBJECT_SECTIONS) {
      const v = cfg?.[k]
      if (v !== undefined && v !== null && (typeof v !== 'object' || Array.isArray(v))) {
        problems.push(`${k} 必须是对象，收到 ${Array.isArray(v) ? 'array' : typeof v}`)
      }
    }
    const plats = cfg?.platforms
    if (plats && typeof plats === 'object') {
      for (const [k, v] of Object.entries(plats)) {
        if (typeof v !== 'boolean') problems.push(`platforms.${k} 必须是布尔值，收到 ${typeof v}`)
      }
    }
    if (cfg?.guard?.mode !== undefined && !GUARD_MODES.includes(cfg.guard.mode)) {
      problems.push(`guard.mode 必须是 ${GUARD_MODES.join('/')} 之一，收到 ${String(cfg.guard.mode)}`)
    }
    if (problems.length) {
      throw new ConfigError(E_CONFIG_SCHEMA, '配置校验未通过：' + problems.join('；'), { problems })
    }
    return cfg
  }

  /**
   * 读-改-写（短临界区）。mutator 收到**盘上的原始配置**（不合并默认值）。
   * mutator 返回 false → 判定「无需改动」，不写盘；返回对象 → 写该对象；返回 undefined → 就地改。
   * 读在锁内完成 —— 这正是「并发写不丢更新」的关键。
   * @param {(cfg: object) => (object|false|void)} mutator
   * @returns {{ changed: boolean, cfg: object }}
   */
  function update(mutator) {
    const token = acquireLock()
    try {
      const { cfg } = readRaw()
      const out = mutator(cfg)
      if (out === false) return { changed: false, cfg }
      const next = out ?? cfg
      validate(next)
      writeAtomic(next)
      return { changed: true, cfg: next }
    } finally {
      releaseLock(token)
    }
  }

  /** 整份写入（调用方已经自己做过读-改；通常应当用 update()）。 */
  function write(cfg) {
    validate(cfg)
    return writeAtomic(cfg)
  }

  /**
   * 从 .bak 恢复。先把坏文件留档（.corrupt.<ts>），再把备份原子写回，
   * 全程不覆盖 .bak 本身 —— 否则恢复一次就把唯一的备份吃掉了。
   */
  function repairFromBackup() {
    const token = acquireLock()
    try {
      let raw
      try { raw = fs.readFileSync(bakFile, 'utf8') } catch (e) {
        throw new ConfigError(E_CONFIG_READ, `没有可用的备份：${bakFile}`, { cause: e })
      }
      let cfg
      try { cfg = JSON.parse(normalizeText(raw)) } catch (e) {
        throw new ConfigError(E_CONFIG_CORRUPT, `备份也不是合法 JSON：${bakFile}`, { cause: e })
      }
      validate(cfg)
      try {
        const bad = fs.readFileSync(file, 'utf8')
        if (bad.trim()) fs.writeFileSync(`${file}.corrupt.${Date.now()}`, bad)
      } catch { /* 坏文件读不到就算了，恢复优先 */ }
      const tmp = `${file}.repair.${process.pid}.tmp`
      try {
        fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n')
        fs.renameSync(tmp, file)
      } catch (e) {
        try { fs.unlinkSync(tmp) } catch {}
        throw e
      }
      return cfg
    } finally {
      releaseLock(token)
    }
  }

  return {
    configPath: file,
    lockFile,
    bakFile,
    readRaw,
    readLenient,
    read: () => readRaw().cfg,
    write,
    update,
    validate,
    repairFromBackup,
    ConfigError,
  }
}

/**
 * 脱敏：按 SECRET_PATHS 把值换成 hasKey / tokenSet 布尔。
 * 返回深拷贝，绝不改原对象。
 */
export function maskSecrets(cfg) {
  const safe = JSON.parse(JSON.stringify(cfg ?? {}))
  for (const p of SECRET_PATHS) {
    let node = safe
    for (let i = 0; i < p.length - 1; i++) {
      node = node?.[p[i]]
      if (!node || typeof node !== 'object') { node = null; break }
    }
    if (!node || typeof node !== 'object') continue
    const leaf = p[p.length - 1]
    if (!(leaf in node)) continue
    const had = typeof node[leaf] === 'string' ? node[leaf].length > 0 : !!node[leaf]
    delete node[leaf]
    // esp32.token → tokenSet（既有面板契约），其余 → hasKey
    if (p.length === 2 && p[0] === 'esp32' && leaf === 'token') node.tokenSet = had
    else node.hasKey = had
  }
  return safe
}

export { ConfigError }
