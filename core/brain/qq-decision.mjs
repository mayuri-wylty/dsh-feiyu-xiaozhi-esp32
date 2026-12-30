// core/brain/qq-decision.mjs —— QQ 对话决策、分条气泡、群聊冷却与 Outbox 入队内核（N42）。
//
// 纯内核模块：严禁 import lib/ / tools/ / connectors/；
// 消费 brain_events，决策结果写入 outbox_items 审稿队列（遵守外发安全铁律）。
import fs from 'node:fs'
import * as guard from '../lib/guard.mjs'
import * as memory from '../lib/memory.mjs'
import * as llm from '../lib/llm.mjs'
import { dataPath } from '../lib/paths.mjs'
import * as quoteIndex from '../lib/quote.mjs'
import { buildMessages } from '../lib/persona.mjs'
import { parseEmotionTag, emotionProfile, splitVoiceParts } from '../lib/emotion.mjs'
import { synth } from '../lib/tts.mjs'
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

/** 读取当天网志段落顶部若干条（避免误读文件末尾旧记录）。 */
export function todayWebLines(max = 3) {
  try {
    const file = dataPath('web-log.md')
    if (!fs.existsSync(file)) return []
    const today = new Date().toLocaleDateString('sv-SE')
    const raw = fs.readFileSync(file, 'utf8')
    const marker = `## ${today}`
    const start = raw.indexOf(marker)
    if (start < 0) return []
    const after = raw.slice(start + marker.length)
    const nextIdx = after.indexOf('\n## ')
    const section = nextIdx >= 0 ? after.slice(0, nextIdx) : after
    return section.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('- ')).slice(0, Math.max(1, max))
  } catch (e) {
    void e
    return []
  }
}

/** 解析被引用消息 ID 为可读提示行。 */
export function resolveQuote(replyId) {
  const id = String(replyId || '').trim()
  if (!id) return ''
  return quoteIndex.describe(quoteIndex.get(id))
}

/** 预热历史消息到引用索引，确保老消息被引用时可取回原文。 */
export function warmQuoteIndex(messages = []) {
  let count = 0
  for (const m of Array.isArray(messages) ? messages : []) {
    const id = m?.message_id ?? m?.id
    if (!id) continue
    quoteIndex.remember(id, { text: String(m?.text ?? m?.content ?? ''), who: m?.who || 'other', name: m?.name || '' })
    count += 1
  }
  return count
}

/** 登记 QQ 主动搭话推送（显式标记 kind: 'push'，防止淹没对话回忆窗口）。 */
export function recordQqProactivePush({ chatId, userId, text }) {
  return memory.remember('qq', chatId, userId, 'assistant', text, { kind: 'push' })
}

/** 生成 QQ 回复决策（情绪解析、表情挑选、气泡拆分、语音段规划与天数护栏）。 */
export async function decideQqReply({
  platform = 'qq',
  chatId,
  userId,
  userText,
  replyId = '',
  isGroup = false,
  atMe = false,
  lastMsgTs = 0,
  turnsToday = 0,
  cooldownMs = 25_000,
  wantVoice = false,
  chatFn = (m, opts) => llm.chat(m, opts),
} = {}) {
  const text = String(userText || '').trim()
  if (!text) return { skip: true, reason: 'empty', bubbles: [], emotion: null, sticker: null }
  if (isGroup && !evaluateGroupCooldown(chatId, { atMe, cooldownMs }).allowed) {
    return { skip: true, reason: 'group_cooldown', bubbles: [], emotion: null, sticker: null }
  }
  const quoteLine = replyId ? resolveQuote(replyId) : ''
  const memText = quoteLine ? `${quoteLine}\n${text}` : text
  memory.remember('qq', chatId, userId, 'user', memText, { at: Date.now(), proc: 'qq-decision' })
  const brained = brain.assembleFor({ platform, userText: text, chatId, userId, isGroup, turnsToday })
  const msgs = brained?.messages ?? buildMessages({ platform, userText: text, chatId, userId, isGroup, turnsToday, quote: quoteLine })
  const resp = await chatFn(msgs, { temperature: 0.85 })
  const out = String(resp?.content ?? resp ?? '')
  const { emotion, text: withoutEmo } = parseEmotionTag(out)
  const { text: bodyRaw, tag } = splitSticker(withoutEmo)
  let plain = guard.clean(bodyRaw)
  if (plain && mentionsDays(plain) && lastMsgTs > 0) {
    plain = sanitizeDayClaims(plain, Math.max(0, Date.now() - lastMsgTs))
  }
  if (!plain || plain.toUpperCase() === 'SKIP') {
    return { skip: true, reason: 'model_skip', bubbles: [], emotion: null, sticker: null }
  }
  let voiceParts = []
  let restText = plain
  if (wantVoice) {
    const parts = splitVoiceParts(plain)
    let spokeParts = 0
    for (const line of parts.voice || []) {
      const audio = await synth(line, undefined, { emotion })
      if (audio) { voiceParts.push(audio); spokeParts += 1 }
    }
    if (!spokeParts) restText = plain
    else restText = parts.rest || ''
  }
  const bubbles = splitBubbles(restText || plain, 3, 42)
  const sticker = tag ? pickSticker(tag) : null
  const profile = emotion ? emotionProfile(emotion) : null
  return { skip: false, text: plain, restText, bubbles, voiceParts, emotion, emotionProfile: profile, sticker }
}

/** 消费 brain_events 入站 QQ 事件，决策后写入 outbox_items 队列（保留富媒体与分条元数据）。 */
export async function processQqEvent(event, { outbox = createOutbox(), chatFn, wantVoice = false } = {}) {
  const rawRef = event?.raw_ref || {}
  const isGroup = event?.kind === 'group_message' || Boolean(rawRef.group_id)
  const targetId = isGroup ? `qq-group:${rawRef.group_id}` : `qq:${rawRef.user_id || event?.sender || ''}`
  const decided = await decideQqReply({
    chatId: targetId,
    userId: String(event?.sender || rawRef.user_id || ''),
    userText: String(event?.content || ''),
    replyId: String(rawRef.reply_id || ''),
    isGroup,
    atMe: Boolean(rawRef.at_me),
    wantVoice: Boolean(wantVoice),
    chatFn,
  })
  if (decided.skip) return { ok: true, skipped: true, reason: decided.reason }
  const item = outbox.enqueue({
    platform: 'qq',
    targetId,
    targetLabel: isGroup ? `QQ群 ${rawRef.group_id}` : `QQ ${rawRef.user_id || event?.sender || ''}`,
    triggerSummary: String(event?.content || '').slice(0, 120),
    draftText: decided.text,
    meta: {
      bubbles: Array.isArray(decided.bubbles) ? decided.bubbles : [],
      voiceParts: Array.isArray(decided.voiceParts) ? decided.voiceParts : [],
      sticker: decided.sticker || null,
      emotion: decided.emotion || null,
    },
  })
  return { ok: true, skipped: false, outboxId: item.id, decision: decided }
}

/** 扫描近期 QQ 入站脑事件（供调度器或手动触发）。 */
export function listRecentQqInboundEvents({ limit = 20, sinceTs = 0, dbPath = null } = {}) {
  return listBrainEventsDb('inbox', { platform: 'qq', limit, sinceTs, dbPath })
}
