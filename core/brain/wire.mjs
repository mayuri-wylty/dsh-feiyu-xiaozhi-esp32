// brain/wire —— 线上格式与归一化（v4 §3.1/§5）：事件版本、确定性 id、旧行兼容。
//
// 为什么要有这一层：
//   1. 旧事件 id 是随机的（event.mjs 原 :70）—— 崩溃重放没法按 id 去重，只能靠 msgId 碰运气。
//      确定性 id 让"同一行重放 = 同一个事件"成为结构事实，而不是补丁。
//   2. 旧 episodes.jsonl（ts/platform/chatId/role/text）要能单向搬进来，字段名与语义都不同；
//      迁移入口只许有一个。
//   3. 隐私标签在**归一化时**就打上（visibility.audienceOfEvent），读取时不再猜。
//
// 约定：本文件是纯函数，不读写磁盘；event.mjs 负责落盘。
import { shortHash } from './json.mjs'
import { isoOf } from './clock.mjs'
import {
  audienceOfEvent, VIS_VERSION, WECHAT_PLATFORMS, PUBLIC_PLATFORMS, isWechat,
} from './visibility.mjs'

export { VIS_VERSION }

/** 事件版本：v2 起带确定性 id + vis 标签。 */
export const EVENT_VERSION = 2

export const ACTS = ['say', 'action', 'observe', 'promise', 'feel', 'push']
export const SCOPES = ['private', 'group', 'public']

/** chatId 形如 qq:123456 / wechat:wxid_x → 平台名。 */
export function platformOf(chatId) {
  return String(chatId || '').split(':')[0] || 'misc'
}

/**
 * 确定性事件 id。
 * 有 msgId：同一会话 + 同一消息 = 同一个 id（重连/重放天然去重）。
 * 无 msgId：用 时间 + 文本 兜底（迁移/动作事件用）。
 * **proc 不进哈希**：微信历史可能先被 migrate 搬一次、再被 wechat-tail 读一次，
 * 两条路径必须收敛到同一个 ep id，否则同一句话会记两遍。
 */
export function makeEventId({ proc = 'misc', platform = '', chatId = '', msgId = '', at = 0, text = '' } = {}) {
  void proc
  if (msgId) return `e2_${shortHash(`${platform}|${chatId}|${msgId}`, 18)}`
  return `e2_${shortHash(`${platform}|${chatId}|${Number(at) || 0}|${String(text ?? '').slice(0, 300)}`, 18)}`
}

/**
 * 归一化一条事件（纯函数）。
 * @param {object} input
 * @param {{ownerIds?:string[], now?:number, wechat?:string|boolean}} opts
 *   wechat: 'audience'（默认，纳入并打标签）| 'off'（拒收，回滚用）
 * @returns {{ok:true, event:object}|{ok:false, reason:string}}
 */
export function normalize(input = {}, { ownerIds = [], now = Date.now(), wechat = 'audience' } = {}) {
  const platform = String(input.platform || platformOf(input.chatId) || 'qq')
  const wxOff = wechat === 'off' || wechat === false
  if (isWechat(platform) && wxOff) return { ok: false, reason: 'wechat-isolated' }

  const text = String(input.text ?? '').trim()
  if (!text && !input.vision && !input.kind) return { ok: false, reason: 'empty' }

  const isGroup = input.isGroup === true || input.scope === 'group'
  const role = String(input.role || 'user')
  const uid = String(input.userId ?? '')
  const owners = (Array.isArray(ownerIds) ? ownerIds : []).map(String).filter(Boolean)

  const personal = platform === 'esp32' || /(^|:)owner($|:)/i.test(String(input.chatId ?? ''))
  let whoKind
  if (role === 'assistant' || role === 'self') whoKind = 'self'
  // role=event 是"她刷到/看到/做了什么"：私聊里算她自己的经历，公开平台算外部内容
  else if (role === 'event') whoKind = isGroup ? 'group_member' : (PUBLIC_PLATFORMS.has(platform) ? 'external' : 'self')
  else if (isGroup) whoKind = 'group_member'
  else if (PUBLIC_PLATFORMS.has(platform)) whoKind = 'external'
  // 个人设备 / 主人专用会话：ESP32 是放在家里的身体，douyin-dm:owner 只陪主人
  else if (personal) whoKind = 'owner'
  // 微信：发言的人默认是联系人，不是主人 —— 绝不许落进"私聊一律主人"的默认分支
  else if (WECHAT_PLATFORMS.has(platform)) whoKind = owners.includes(uid) ? 'owner' : 'stranger'
  else if (owners.length) whoKind = owners.includes(uid) ? 'owner' : 'stranger'
  else whoKind = 'owner'          // 旧行为：QQ/抖音私信本来只陪他一个人
  // 显式 isOwner 只用来纠正"谁说的"；assistant/self 的发言永远是她自己 ——
  // 否则 ESP32 的回复会被写成「主人：我在呢」（日故事/投影全跟着错）。
  if (input.isOwner === true && whoKind !== 'self') whoKind = 'owner'

  const act = (() => {
    const k = String(input.kind || '')
    if (ACTS.includes(k)) return k
    if (role === 'assistant') return 'say'
    if (k === 'push' || k === 'share') return 'push'
    if (role === 'event' || k === 'action' || k === 'self') return 'action'
    return 'say'
  })()

  const scope = SCOPES.includes(input.scope) ? input.scope
    : isGroup ? 'group'
      : (PUBLIC_PLATFORMS.has(platform) ? 'public' : 'private')

  const at = Number(input.at) || now
  const where = { platform, chat: String(input.chatId ?? ''), group: isGroup ? String(input.groupId ?? input.chatId ?? '') : null }
  const who = {
    kind: whoKind, id: uid,
    name: String(input.name || (whoKind === 'self' ? '我' : whoKind === 'owner' ? '主人' : uid || '某人')).slice(0, 24),
  }

  const event = {
    v: EVENT_VERSION,
    ev: String(input.ev || makeEventId({ proc: input.proc || platform, platform, chatId: where.chat, msgId: input.msgId, at, text })),
    at,
    atIso: isoOf(at),
    src: { proc: String(input.proc || platform), platform, msgId: input.msgId ? String(input.msgId) : '' },
    where,
    who,
    act, text: text.slice(0, 2000),
    quote: input.quote ? String(input.quote).slice(0, 500) : '',
    scope,
    vis: audienceOfEvent({ where, who, scope }),
    meta: {
      isGroup,
      atMe: input.atMe === true,
      emotion: input.emotion ? String(input.emotion).slice(0, 20) : '',
      vision: input.vision ? String(input.vision).slice(0, 300) : '',
      replyTo: input.replyTo ? String(input.replyTo) : '',
    },
  }
  return { ok: true, event }
}

/**
 * 旧行 → 归一化输入。只做字段搬运，不判合法性（交给 normalize）。
 * 支持两种旧形状：
 *   · 旧 legacy episodes.jsonl：{ ts, platform, chatId, userId, role, text, kind? }
 *   · 旧 brain 情景行：{ at, where, who, scope, act, gist/quote }
 */
export function normalizeLoose(row = {}, { proc = 'migrate', now = Date.now() } = {}) {
  const at = Number(row.at ?? row.ts ?? row.time) || now
  const platform = String(
    row.platform || row.where?.platform || platformOf(row.chatId || row.where?.chat) || 'misc',
  )
  const chatId = String(row.chatId ?? row.where?.chat ?? '')
  const isGroup = row.isGroup === true || row.scope === 'group' || Boolean(row.where?.group)
  const role = row.role === 'assistant' ? 'assistant'
    : row.role === 'event' ? 'event'
      : row.who?.kind === 'self' ? 'assistant'
        : 'user'
  const text = String(row.text ?? row.gist ?? row.quote ?? '')
  const kind = String(row.kind || row.act || '')
  return {
    proc,
    platform,
    chatId,
    groupId: String(row.groupId ?? row.where?.group ?? ''),
    userId: String(row.userId ?? row.who?.id ?? ''),
    role,
    text,
    at,
    scope: row.scope,
    isGroup,
    // 旧微信行永远不标 isOwner：主人对联系人的话也属于那个联系人的会话
    isOwner: isWechat(platform) ? false : (row.isOwner === true || row.who?.kind === 'owner'),
    name: String(row.name ?? row.who?.name ?? ''),
    msgId: String(row.msgId ?? row.meta?.msgId ?? row.src?.msgId ?? ''),
    kind: ACTS.includes(kind) ? kind : '',
    emotion: String(row.emotion ?? row.meta?.emotion ?? row.feel?.label ?? ''),
    vision: String(row.vision ?? row.meta?.vision ?? ''),
    quote: String(row.quote ?? ''),
    ev: row.ev ? String(row.ev) : '',
  }
}
