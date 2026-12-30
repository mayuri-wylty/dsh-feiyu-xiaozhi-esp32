// 平台开关 —— 五个平台各自的唯一权威：`platforms.<key>`。
//
// 为什么要单独一层：历史上每个平台有 2~3 个互相覆盖的旗标
// （`platforms.qq` + `qq.enabled` + `qq.startWithDsh`；抖音还有 `douyin.dm.enabled`），
// 面板写一个、服务读另一个，开关就"点了没反应"。从这次起只认 `platforms.<key>`，
// 旧旗标在迁移时折算成一个布尔值写进去，之后全部忽略。
//
// 约定：**缺省即开**（除 qq / wechat 这两个默认不随 DSH 起的），
// 所以任何 `platformOn()` 的调用点只需要写 `if (!platformOn(cfg,'qq')) …`，
// 不用再散着写 `=== false` 的三重判断。
import { config } from './config.mjs'

/** 面板顺序 = 这里的顺序（前端 PLATFORMS 与它保持一致）。 */
export const PLATFORM_KEYS = Object.freeze(['bilibili', 'qq', 'wechat', 'douyin', 'esp32'])

/** key → 面板显示名（命令行的报错文本也用它）。 */
export const PLATFORM_LABELS = Object.freeze({
  bilibili: 'B站',
  qq: 'QQ',
  wechat: '微信',
  douyin: '抖音',
  esp32: '小智 ESP32',
})

/** 记忆/事件里的 platform 字段 → 平台 key；null = 不受任何平台开关约束。 */
const PLATFORM_ALIASES = Object.freeze({
  bilibili: 'bilibili', bili: 'bilibili', 'b站': 'bilibili', bzhan: 'bilibili',
  qq: 'qq', qzone: 'qq', 'qq-owner': 'qq', napcat: 'qq',
  wechat: 'wechat', wx: 'wechat', weixin: 'wechat',
  douyin: 'douyin', 'douyin-dm': 'douyin', dy: 'douyin', tiktok: 'douyin',
  esp32: 'esp32', xiaozhi: 'esp32', '小智': 'esp32',
})
/** 明确「不属于任何平台」的来源：工具自身、自省、杂项 —— 永远放行。 */
const UNOWNED = new Set(['', 'tools', 'self', 'misc', 'system', 'cli', 'alarm', 'unknown', 'work', 'diary'])

/**
 * platform / chatId / platform 前缀 → 平台 key。
 * @returns {'bilibili'|'qq'|'wechat'|'douyin'|'esp32'|null}
 */
export function platformKeyOf(platformStr) {
  const raw = String(platformStr ?? '').trim().toLowerCase()
  const head = raw.split(':')[0]
  if (UNOWNED.has(head)) return null
  return PLATFORM_ALIASES[head] ?? PLATFORM_ALIASES[raw] ?? null
}

/** 未迁移配置的推导式（迁移后不会被调用，但读的是同一张表）。 */
export function legacyDerived(cfg, key) {
  const c = cfg && typeof cfg === 'object' ? cfg : {}
  const p = c.platforms ?? {}
  switch (key) {
    case 'bilibili':
      return p.bilibili !== false && c.bilibili?.enabled !== false
    case 'qq':
      return p.qq !== false && (c.qq?.startWithDsh === true || p.qq === true)
    case 'wechat':
      return p.wechat !== false && c.wechat?.enabled !== false
        && (c.wechat?.startWithDsh === true || p.wechat === true)
    case 'douyin':
      return p.douyin !== false && c.douyin?.enabled !== false
    case 'esp32':
      return c.esp32?.enabled !== false
    default:
      return false
  }
}

/**
 * 平台现在开没开。
 * 显式布尔值优先；没有就按旧旗标推导（兼容没跑过迁移的配置）。
 */
export function platformOn(cfg, key) {
  const v = cfg?.platforms?.[key]
  if (typeof v === 'boolean') return v
  return legacyDerived(cfg, key)
}

/**
 * 一次性迁移：旧旗标 → `platforms.<key>`，删掉 `startWithDsh`，盖戳。
 * 纯函数，不碰磁盘；调用方负责备份与写盘。
 * @returns {{cfg:object, changed:boolean, already:boolean, changes:Array<{key:string,from:boolean,to:boolean}>, removed:string[]}}
 */
export function migratePlatforms(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const changes = []
  const removed = []
  if (src.migrations?.platforms2 === true) {
    return { cfg: src, changed: false, already: true, changes, removed }
  }

  // 深拷贝一层够用：下面只动 platforms / migrations / 各平台段的 startWithDsh
  const cfg = { ...src }
  cfg.platforms = { ...(src.platforms ?? {}) }
  cfg.migrations = { ...(src.migrations ?? {}) }

  for (const key of PLATFORM_KEYS) {
    const from = platformOn(src, key)
    const cur = cfg.platforms[key]
    const to = typeof cur === 'boolean' ? cur : from
    if (cur !== to) changes.push({ key, from, to })
    cfg.platforms[key] = to
  }

  // 旧的自启旗标并入平台开关后退役；freedom.startWithDsh 不属于平台开关，保留
  for (const [section, pathLabel] of [['qq', 'qq.startWithDsh'], ['wechat', 'wechat.startWithDsh']]) {
    if (cfg[section] && typeof cfg[section] === 'object' && 'startWithDsh' in cfg[section]) {
      const next = { ...cfg[section] }
      delete next.startWithDsh
      cfg[section] = next
      removed.push(pathLabel)
    }
  }
  if (cfg.douyin?.dm && typeof cfg.douyin.dm === 'object' && 'startWithDsh' in cfg.douyin.dm) {
    cfg.douyin = { ...cfg.douyin, dm: { ...cfg.douyin.dm } }
    delete cfg.douyin.dm.startWithDsh
    removed.push('douyin.dm.startWithDsh')
  }

  cfg.migrations.platforms2 = true
  return { cfg, changed: changes.length > 0 || removed.length > 0 || src.migrations?.platforms2 !== true, already: false, changes, removed }
}

/** 当前进程读到的配置（每次重新读盘：面板改完立刻生效）。 */
export function liveConfig() {
  try { return config() } catch { return {} }
}

/** 便捷版：当前配置里这个平台开没开。 */
export function isPlatformOn(key) {
  return platformOn(liveConfig(), key)
}

/** 平台关着时的统一返回值（闸门用）。 */
export const PLATFORM_OFF = Object.freeze({ ok: false, reason: 'platform-off' })
