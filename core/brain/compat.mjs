// brain/compat —— 旧 memory.mjs 的读路径适配（v4 §3.1）。
//
// 目标：`tools/lib/memory.mjs` 的**导出名与返回形状一个都不变**，内部改读 brain。
// 旧行形状：{ ts, platform, chatId, userId, role, text, summary, isGroup?, kind? }
// brain 情景：{ at, where, who, act, scope, gist, quote, vis, rawId }
//
// 两条规矩：
//   · 有 vis 的行按受众过滤（主人能看全部；联系人与群按令牌）；
//   · brain 一条都没有（新装机 / 还没迁移）时返回空，让 memory.mjs 落回旧文件。
import { config } from '../lib/config.mjs'
import * as store from './episode-store.mjs'
import * as visibility from './visibility.mjs'
import * as rawlog from './rawlog.mjs'
import { platformOf } from './wire.mjs'
import { dayName } from './paths.mjs'

function brainCfg() {
  try { return config().brain || {} } catch { return {} }
}

export function mode() {
  try { return String(config().brain?.compat?.mode || 'dual') } catch { return 'dual' }
}

/** 旧调用默认是"主人视角"（QQ/ESP32/抖音私信、CLI 回顾）。 */
const OWNER_CTX = { cls: 'owner', ids: [visibility.OWNER], id: visibility.OWNER }

function ctxOf(platform, chatId, { isGroup = false, groupId = '', audience = 'owner' } = {}) {
  if (audience && typeof audience === 'object') return audience
  if (audience === 'public') return visibility.contextOf({ platform, chatId })
  if (audience === 'group' || isGroup) {
    return visibility.contextOf({ platform, chatId, groupId: groupId || chatId, isGroup: true })
  }
  return OWNER_CTX
}

/* ── 原文：ep 只留 120 字，旧接口要全文 ───────────────────────────── */

const rawCache = new Map()   // day -> Map(rawId -> row)
function rawRows(day) {
  if (!rawCache.has(day)) {
    const m = new Map()
    for (const r of rawlog.readDay(day)) if (r?.id) m.set(String(r.id), r)
    rawCache.set(day, m)
  }
  return rawCache.get(day)
}
function textOf(ep) {
  const quote = String(ep?.quote || '')
  if (!ep?.rawId) return quote
  const day = dayName(ep.at)
  let row = rawRows(day).get(String(ep.rawId))
  if (!row) {
    // 缓存早于 raw 写入：重读这一天一次
    rawCache.delete(day)
    row = rawRows(day).get(String(ep.rawId))
  }
  return String(row?.text || quote)
}

export function toLegacyRow(ep) {
  const who = ep?.who?.others?.[0] || null
  const self = !who
  // 动作/观察/推送是"事件"，不是对话：旧接口靠 role 区分，recent() 会挡掉
  const role = (ep.act === 'action' || ep.act === 'push' || ep.act === 'observe') ? 'event'
    : self ? 'assistant' : 'user'
  const text = textOf(ep)
  return {
    ts: Number(ep.at) || 0,
    platform: String(ep.where?.platform || ''),
    chatId: String(ep.where?.chat || ''),
    userId: String(who?.id || ''),
    role,
    text,
    summary: String(ep.gist || text).slice(0, 120),
    ...(ep.scope === 'group' ? { isGroup: true } : {}),
    ...(ep.act && ep.act !== 'say' ? { kind: String(ep.act) } : {}),
    vis: ep.vis,
  }
}

/* ── 读 ───────────────────────────────────────────────────────────── */

/** 某个会话的历史（时间正序）。 */
export function rowsForChat(chatId, { n = 0, audience = 'owner' } = {}) {
  const eps = store.byChat(chatId)
  const first = eps[0]
  const platform = String(first?.where?.platform || platformOf(chatId))
  const isGroup = eps.some((e) => e.scope === 'group')
  const groupId = String(first?.where?.group || (isGroup ? chatId : ''))
  let ctx = ctxOf(platform, chatId, { isGroup, groupId, audience })
  // 兼容早期写坏的群标签：group:qq:qq:<gid> 与 group:qq:<gid> 都认，否则群消息会在 brain 读路径里消失。
  if (isGroup && ctx?.ids) {
    const alt = groupId.startsWith(`${platform}:`) ? groupId.slice(platform.length + 1) : `${platform}:${groupId}`
    if (alt && alt !== groupId) {
      const extra = visibility.groupToken(platform, alt)
      if (!ctx.ids.includes(extra)) ctx = { ...ctx, ids: [...ctx.ids, extra] }
    }
  }
  const rows = eps.filter((e) => visibility.allowed(e, ctx)).map(toLegacyRow)
  return n > 0 ? rows.slice(-n) : rows
}

/** 全量（时间正序）；hours>0 只取最近。 */
export function rowsAll({ hours = 0, audience = 'owner' } = {}) {
  const eps = hours > 0 ? store.recent({ hours }) : store.all()
  const ctx = audience && typeof audience === 'object' ? audience
    : audience === 'public' ? { cls: 'public', ids: [visibility.PUBLIC] }
      : audience === 'group' ? { cls: 'group', ids: [visibility.GROUP_ANY] }
        : OWNER_CTX
  return eps.filter((e) => visibility.allowed(e, ctx)).map(toLegacyRow)
}

/** 旧 `grepEpisodes` 的后端：按原话找（全文来自 raw）。 */
export function grep(pattern, { days = 0, limit = 30, role = '', audience = 'owner' } = {}) {
  const re = pattern instanceof RegExp ? pattern : new RegExp(String(pattern || ''), 'i')
  const rows = rowsAll({ hours: days > 0 ? days * 24 : 0, audience })
    .filter((r) => (!role || r.role === role) && (re.test(String(r.text || '')) || re.test(String(r.summary || ''))))
  return rows.slice(-limit)
}

export function lastByRole(chatId) {
  const rows = rowsForChat(chatId)
  let lastUser = 0, lastAssistant = 0
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i]
    if (!lastUser && r.role === 'user') lastUser = Number(r.ts) || 0
    if (!lastAssistant && r.role === 'assistant') lastAssistant = Number(r.ts) || 0
    if (lastUser && lastAssistant) break
  }
  return { lastUser, lastAssistant }
}

export function stats() {
  const rows = store.all()
  const platforms = {}
  const chats = new Set()
  for (const e of rows) {
    const p = String(e.where?.platform || 'misc')
    platforms[p] = (platforms[p] || 0) + 1
    chats.add(String(e.where?.chat || ''))
  }
  return {
    rows: rows.length,
    chats: chats.size,
    platforms,
    lastAt: rows.length ? Number(rows[rows.length - 1].at) || 0 : 0,
    ...store.stats(),
  }
}

/** 测试/诊断用：清掉原文缓存。 */
export function reset() {
  rawCache.clear()
}
