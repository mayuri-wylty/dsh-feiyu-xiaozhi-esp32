// brain/visibility —— 隐私标签与受众判定（v4 §3.2）：写时定标签，读时按受众。
//
// 三条硬约束（11-26 拍板）：
//   1. 微信全部纳入统一脑，但**跨联系人永不可见**；
//   2. 群聊永远看不到主人私聊；
//   3. 身份不确定时**默认拒绝**（fail-closed）：宁可少说，不可说错人。
//
// 标签形状：vis = { v, cls, aud }
//   cls = owner | contact | group | public
//   aud = 能看见它的受众令牌数组：
//     owner                  主人（跨通道、跨平台）
//     public                 公开（B站评论等）
//     chat:<platform>:<id>   某个具体会话（联系人 / 陌生人私聊）
//     group:<platform>:<id>  某个具体群
//
// 判定：**交集非空即可见**。每条记忆的 aud 都含 owner —— 所以主人永远能回忆全部；
// 联系人 B 的上下文只带 chat:wechat:B，交集为空就永远看不到联系人 A 的任何东西。
// 这是结构保证，不依赖调用方记得加过滤条件。
import { shortHash } from './json.mjs'

export const VIS_VERSION = 2

export const OWNER = 'owner'
export const PUBLIC = 'public'
/** 旧路径专用：只知道"在群聊里"，不知道是哪个群；新代码不许用。 */
export const GROUP_ANY = 'group:*'

export const PUBLIC_PLATFORMS = new Set(['bili', 'bilibili', 'web'])
export const WECHAT_PLATFORMS = new Set(['wechat', 'wx'])

export const isWechat = (platform) => WECHAT_PLATFORMS.has(String(platform || ''))
export const isPublicPlatform = (platform) => PUBLIC_PLATFORMS.has(String(platform || ''))

export const chatToken = (platform, chatId) => `chat:${String(platform || 'misc')}:${String(chatId ?? '')}`
export const groupToken = (platform, groupId) => `group:${String(platform || 'misc')}:${String(groupId ?? '')}`

/**
 * 读侧上下文：谁在看。
 * @returns {{cls:string, ids:string[], id:string, platform:string}}
 */
export function contextOf({
  platform = 'qq', chatId = '', groupId = '', isGroup = false,
  isOwner = false, userId = '', ownerIds = [],
} = {}) {
  const p = String(platform || 'qq')
  const cid = String(chatId ?? '')
  const group = String(groupId || (isGroup ? cid : '') || '')

  if (isGroup || group) {
    const tok = groupToken(p, group || cid)
    return { cls: 'group', ids: [tok], id: tok, platform: p }
  }
  if (isPublicPlatform(p)) return { cls: 'public', ids: [PUBLIC], id: PUBLIC, platform: p }

  const owners = (Array.isArray(ownerIds) ? ownerIds : []).map(String).filter(Boolean)
  // 个人设备 / 主人专用会话：ESP32 是放在家里的身体，douyin-dm:owner 只陪主人。
  const personal = p === 'esp32' || /(^|:)owner($|:)/i.test(cid)
  // 旧行为：主人名单为空时，非微信私聊一律当主人（QQ/抖音私信本来只陪他一个人）。
  // 微信不许走这条默认 —— 微信私聊的对方是联系人，不是主人。
  const defaultOwner = personal || (!owners.length && !isWechat(p))
  const owner = isOwner === true || (userId !== '' && owners.includes(String(userId))) || defaultOwner
  if (owner) return { cls: 'owner', ids: [OWNER], id: OWNER, platform: p }
  const tok = chatToken(p, cid)
  return { cls: 'contact', ids: [tok], id: tok, platform: p }
}

/** 这条事件该带什么标签（写入时调用，之后不再改）。 */
export function audienceOfEvent(ev = {}) {
  const platform = String(ev.where?.platform || ev.platform || 'qq')
  const scope = String(ev.scope || 'private')
  const chat = String(ev.where?.chat ?? ev.chatId ?? '')
  const group = String(ev.where?.group ?? ev.groupId ?? (scope === 'group' ? chat : ''))

  if (scope === 'public' || isPublicPlatform(platform)) {
    return { v: VIS_VERSION, cls: 'public', aud: [OWNER, PUBLIC] }
  }
  if (scope === 'group') {
    return { v: VIS_VERSION, cls: 'group', aud: [OWNER, groupToken(platform, group || chat)] }
  }
  if (isWechat(platform)) {
    // 微信私聊一律是"某个联系人的会话"，主人自己说的话也一样：
    // 把主人对 A 说的话放进全局，等于把 A 的处境说给 B 听。
    return { v: VIS_VERSION, cls: 'contact', aud: [OWNER, chatToken(platform, chat)] }
  }
  const kind = String(ev.who?.kind || '')
  if (kind === 'owner' || kind === 'self') return { v: VIS_VERSION, cls: 'owner', aud: [OWNER] }
  return { v: VIS_VERSION, cls: 'contact', aud: [OWNER, chatToken(platform, chat)] }
}

/** 旧数据兜底：没有 vis 的行按 scope + 会话位置判。 */
function allowedLegacy(item, ids) {
  const scope = String(item.scope || 'private')
  if (ids.has(PUBLIC)) return scope === 'public'
  if (ids.has(OWNER)) return true
  const platform = String(item.where?.platform ?? item.platform ?? '')
  const chat = String(item.where?.chat ?? item.chatId ?? '')
  const group = String(item.where?.group || (scope === 'group' ? chat : ''))
  for (const tok of ids) {
    if (tok === GROUP_ANY) return scope === 'group'
    if (tok.startsWith('group:')) return scope === 'group' && tok === groupToken(platform, group)
    if (tok.startsWith('chat:')) return scope !== 'public' && tok === chatToken(platform, chat)
  }
  return false
}

function ctxIds(ctx) {
  if (ctx && Array.isArray(ctx.ids) && ctx.ids.length) return new Set(ctx.ids.map(String))
  if (typeof ctx === 'string') {
    const s = String(ctx || '')
    if (s === 'public') return new Set([PUBLIC])
    if (s === 'group') return new Set([GROUP_ANY])
    return new Set([OWNER])          // 'private' / 'owner' / 缺省
  }
  if (ctx && typeof ctx === 'object') {
    // 只给了 {platform, chatId, isGroup} 的裸上下文：按同一套规则补全
    if (!ctx.cls && (ctx.chatId !== undefined || ctx.platform !== undefined)) {
      return ctxIds(contextOf(ctx))
    }
    if (ctx.cls === 'public') return new Set([PUBLIC])
    if (ctx.cls === 'group') return new Set([GROUP_ANY])
  }
  return new Set([OWNER])
}

/** 一条记忆能不能给这个受众看。 */
export function allowed(item, ctx = 'owner') {
  if (!item) return false
  const ids = ctxIds(ctx)
  const aud = Array.isArray(item.vis?.aud) ? item.vis.aud.map(String) : null
  if (!aud || !aud.length) return allowedLegacy(item, ids)
  for (const tok of aud) if (ids.has(tok)) return true
  return false
}

export function filter(items, ctx = 'owner') {
  return (Array.isArray(items) ? items : []).filter((x) => allowed(x, ctx))
}

/** 诊断用：这条记忆属于谁。 */
export function describe(item) {
  const vis = item?.vis
  if (!vis) return { v: 0, cls: 'legacy', aud: [] }
  return { v: Number(vis.v) || 0, cls: String(vis.cls || ''), aud: Array.isArray(vis.aud) ? vis.aud.map(String) : [] }
}

/** 审计用：标签是否完整（缺 aud 的行只可能是旧数据）。 */
export function visComplete(item) {
  return Boolean(item?.vis && Array.isArray(item.vis.aud) && item.vis.aud.length && item.vis.aud.includes(OWNER))
}

/** 稳定短键（面板/测试里给受众起名用）。 */
export function ctxKey(ctx) {
  if (typeof ctx === 'string') return ctx
  const ids = [...ctxIds(ctx)].sort().join(',')
  return shortHash(ids, 8) + ':' + ids
}
