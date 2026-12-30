// core/brain/qq-decision.mjs —— QQ 对话决策、分条气泡、群聊冷却与 Outbox 入队内核（N42）。
//
// 纯内核模块：严禁 import lib/ / tools/ / connectors/；
// 消费 brain_events，决策结果写入 outbox_items 审稿队列（遵守外发安全铁律）。
import * as guard from '../lib/guard.mjs'
import * as memory from '../lib/memory.mjs'
import * as llm from '../lib/llm.mjs'
import { buildMessages } from '../lib/persona.mjs'
import { parseEmotionTag, emotionProfile } from '../lib/emotion.mjs'
import { splitSticker, pickSticker } from '../lib/stickers.mjs'
import { mentionsDays, sanitizeDayClaims } from '../lib/timefix.mjs'
import * as brain from './index.mjs'
import { createOutbox } from '../infra/outbox.js'
import { listBrainEventsDb } from '../infra/state-db.js'

const groupCooldowns = new Map()

/** 把一段话拆成 1~3 条短消息 —— 真人不会一次甩一大段。 */
export function splitBubbles(text, max = 3, perMax = 42) {
  const src = String(text || '').trim()
  if (!src) return []
  if (src.length <= 20) return [src]
  const parts = src.split(/(?<=[。！？!?…~～])/).map((s) => s.trim()).filter(Boolean)
  const out = []
  for (const p of parts) {
    const last = out[out.length - 1]
    if (last !== undefined && (p.length <= 6 || last.length < 8)) out[out.length - 1] = last + p
    else out.push(p)
  }
  const fit = []
  for (const p of out) {
    if (p.length <= perMax) { fit.push(p); continue }
    const chunks = p.split(/(?<=[，,；;])/).map((x) => x.trim()).filter(Boolean)
    let buf = ''
    for (const c of chunks) {
      if (buf && buf.length + c.length > perMax) { fit.push(buf); buf = c }
      else buf += c
    }
    if (buf) fit.push(buf)
  }
  if (fit.length <= max) return fit
  const head = fit.slice(0, max - 1)
  return [...head, fit.slice(max - 1).join('')]
}

/** 解析 OneBot v11 消息（array 或 CQ 码字符串）→ 纯文本 + 是否 @ 了机器人。 */
export function parseMessage(message, selfId) {
  let text = ''
  let atMe = false
  const images = []
  const marks = []
  let replyId = ''
  if (Array.isArray(message)) {
    for (const seg of message) {
      const t = seg?.type
      if (t === 'text') text += seg.data?.text ?? ''
      else if (t === 'at' && String(seg.data?.qq) === String(selfId)) atMe = true
      else if (t === 'image') {
        const u = String(seg.data?.url || seg.data?.file || '')
        if (/^https?:\/\//.test(u)) images.push(u)
        marks.push('【发了一张图片】')
      } else if (t === 'face') marks.push('【QQ表情】')
      else if (t === 'video') marks.push('【发了一段视频】')
      else if (t === 'record') marks.push('【发了一条语音】')
      else if (t === 'reply') {
        replyId = String(seg.data?.id ?? seg.data?.message_id ?? '').trim()
        marks.push('【引用回复了一条消息】')
      } else if (t === 'forward' || t === 'node') marks.push('【合并转发消息】')
      else if (t === 'json' || t === 'miniapp') {
        let card = { title: '', desc: '', url: '' }
        try {
          const j = JSON.parse(seg.data?.data || seg.data?.json || '{}')
          const dig = (o, depth = 0) => {
            if (!o || typeof o !== 'object' || depth > 3) return null
            if ((o.title || o.desc) && (o.url || o.jumpUrl || o.qqdocurl)) return o
            for (const v of Object.values(o)) { const hit = dig(v, depth + 1); if (hit) return hit }
            return null
          }
          const hit = dig(j)
          card = {
            title: String(hit?.title || j.prompt || '').slice(0, 60),
            desc: String(hit?.desc || '').slice(0, 60),
            url: String(hit?.url || hit?.jumpUrl || hit?.qqdocurl || '').slice(0, 120),
          }
        } catch {
          card.title = String(seg.data?.data || '').slice(0, 40)
        }
        marks.push(`【分享卡片：${card.title || '未知内容'}${card.desc ? ' · ' + card.desc : ''}】`)
      } else if (t) marks.push(`【${t}】`)
    }
  } else if (typeof message === 'string') {
    text = message.replace(/\[CQ:[^\]]*\]/g, '')
    atMe = message.includes(`[CQ:at,qq=${selfId}]`)
    const m = /\[CQ:reply,id=(-?\d+)/.exec(message)
    if (m) replyId = m[1]
  }
  return { text: text.trim(), atMe, images, marks, replyId }
}

/** 群聊冷却策略：防止高频刷屏接话。 */
export function evaluateGroupCooldown(groupId, { now = Date.now(), cooldownMs = 25_000, atMe = false } = {}) {
  const key = String(groupId || '').trim()
  if (!key || atMe) {
    if (key) groupCooldowns.set(key, now)
    return { allowed: true, waitMs: 0 }
  }
  const last = Number(groupCooldowns.get(key) || 0)
  const elapsed = now - last
  if (elapsed < cooldownMs) {
    return { allowed: false, waitMs: cooldownMs - elapsed }
  }
  groupCooldowns.set(key, now)
  return { allowed: true, waitMs: 0 }
}

/** 生成 QQ 回复决策（情绪解析、表情挑选、气泡拆分与天数护栏）。 */
export async function decideQqReply({
  platform = 'qq',
  chatId,
  userId,
  userText,
  isGroup = false,
  atMe = false,
  lastMsgTs = 0,
  turnsToday = 0,
  cooldownMs = 25_000,
  chatFn = (m, opts) => llm.chat(m, opts),
} = {}) {
  const text = String(userText || '').trim()
  if (!text) return { skip: true, reason: 'empty', bubbles: [], emotion: null, sticker: null }
  if (isGroup && !evaluateGroupCooldown(chatId, { atMe, cooldownMs }).allowed) {
    return { skip: true, reason: 'group_cooldown', bubbles: [], emotion: null, sticker: null }
  }
  memory.remember('qq', chatId, userId, 'user', text, { at: Date.now(), proc: 'qq-decision' })
  const brained = brain.assembleFor({ platform, userText: text, chatId, userId, isGroup, turnsToday })
  const msgs = brained?.messages ?? buildMessages({ platform, userText: text, chatId, userId, isGroup, turnsToday })
  const resp = await chatFn(msgs, { temperature: 0.85 })
  const raw = String(resp?.content ?? resp ?? '')
  const { emotion, text: withoutEmo } = parseEmotionTag(raw)
  const { text: bodyRaw, tag } = splitSticker(withoutEmo)
  let cleanText = guard.clean(bodyRaw)
  if (cleanText && mentionsDays(cleanText) && lastMsgTs > 0) {
    cleanText = sanitizeDayClaims(cleanText, Math.max(0, Date.now() - lastMsgTs))
  }
  if (!cleanText || cleanText.toUpperCase() === 'SKIP') {
    return { skip: true, reason: 'model_skip', bubbles: [], emotion: null, sticker: null }
  }
  const bubbles = splitBubbles(cleanText, 3, 42)
  const sticker = tag ? pickSticker(tag) : null
  const profile = emotion ? emotionProfile(emotion) : null
  return { skip: false, text: cleanText, bubbles, emotion, emotionProfile: profile, sticker }
}

/** 消费 brain_events 入站 QQ 事件，决策后写入 outbox_items 队列。 */
export async function processQqEvent(event, { outbox = createOutbox(), chatFn } = {}) {
  const rawRef = event?.raw_ref || {}
  const isGroup = event?.kind === 'group_message' || Boolean(rawRef.group_id)
  const targetId = isGroup ? `qq-group:${rawRef.group_id}` : `qq:${rawRef.user_id || event?.sender || ''}`
  const decided = await decideQqReply({
    chatId: targetId,
    userId: String(event?.sender || rawRef.user_id || ''),
    userText: String(event?.content || ''),
    isGroup,
    atMe: Boolean(rawRef.at_me),
    chatFn,
  })
  if (decided.skip) return { ok: true, skipped: true, reason: decided.reason }
  const item = outbox.enqueue({
    platform: 'qq',
    targetId,
    targetLabel: isGroup ? `QQ群 ${rawRef.group_id}` : `QQ ${rawRef.user_id || event?.sender || ''}`,
    triggerSummary: String(event?.content || '').slice(0, 120),
    draftText: decided.text,
  })
  return { ok: true, skipped: false, outboxId: item.id, decision: decided }
}

/** 扫描近期 QQ 入站脑事件（供调度器或手动触发）。 */
export function listRecentQqInboundEvents({ limit = 20, sinceTs = 0, dbPath = null } = {}) {
  return listBrainEventsDb('inbox', { platform: 'qq', limit, sinceTs, dbPath })
}
