#!/usr/bin/env node
// connectors/qq/index.mjs —— QQ 薄协议翻译器（N42，硬红线 <= 350 行）
//
// 仅负责 NapCat OneBot v11 ↔ Local Connector Protocol 双向翻译：
//   入站：POST /onebot → POST /dsh-feiyu/api/connector/inbound（透传 at_me / reply_id / marks）
//   出站：GET /dsh-feiyu/api/connector/outbox?platform=qq → NapCat HTTP API → POST /ack
//         （未改稿按 voiceParts -> bubbles -> sticker 分段发送；人工 editedText 优先覆盖）
//   心跳：每 30s POST /dsh-feiyu/api/connector/heartbeat；403 自动重读 Token 文件重试一次
// 严禁 import core/ / lib/ / tools/，严禁出现 spawnSync / execSync。
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const PORT = Number(process.env.FEIYU_QQ_PORT || process.argv[2] || 8080)
const NAPCAT_HTTP = String(process.env.FEIYU_NAPCAT_HTTP || 'http://127.0.0.1:3000').replace(/\/+$/, '')
const CONNECTOR_URL = String(process.env.FEIYU_CONNECTOR_URL || 'http://127.0.0.1:3080').replace(/\/+$/, '')
const TOKEN_FILE = String(
  process.env.FEIYU_CONNECTOR_TOKEN_FILE
  || (process.env.FEIYU_DATA_DIR ? path.join(path.resolve(process.env.FEIYU_DATA_DIR), '.connector-token') : ''),
)
let connectorToken = String(process.env.FEIYU_CONNECTOR_TOKEN || '')
const POLL_MS = Math.max(1500, Number(process.env.FEIYU_QQ_OUTBOX_POLL_MS || 3000))
const HEARTBEAT_MS = 30_000
const stats = { inbound: 0, outboundOk: 0, outboundFail: 0, lastError: '' }

function log(msg) {
  console.log(`${new Date().toISOString()} [qq-connector] ${msg}`)
}

export function reloadTokenFromFile(tokenFile = TOKEN_FILE, currentToken = connectorToken) {
  if (!tokenFile) return null
  try {
    const fresh = fs.readFileSync(tokenFile, 'utf8').trim()
    return fresh && fresh !== currentToken ? fresh : null
  } catch { return null }
}

export async function connectorRequest(method, pathname, body, opts = {}) {
  const baseUrl = String(opts.baseUrl || CONNECTOR_URL).replace(/\/+$/, '')
  const tokenFile = opts.tokenFile ?? TOKEN_FILE
  let tok = opts.getToken ? opts.getToken() : connectorToken
  if (!tok) return null
  const fetchFn = opts.fetchFn || fetch
  const payload = body !== undefined ? JSON.stringify(body) : undefined
  const attempt = async (t) => {
    const headers = { 'X-Feiyu-Connector-Token': t }
    if (payload !== undefined) headers['Content-Type'] = 'application/json; charset=utf-8'
    return fetchFn(`${baseUrl}${pathname}`, { method, headers, body: payload, signal: AbortSignal.timeout(8000) })
  }
  let res = await attempt(tok)
  if (res.status === 403) {
    const fresh = reloadTokenFromFile(tokenFile, tok)
    if (fresh) {
      if (opts.setToken) opts.setToken(fresh)
      else connectorToken = fresh
      tok = fresh
      res = await attempt(tok)
    }
  }
  const text = await res.text()
  const json = text ? JSON.parse(text) : {}
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${json?.error || text.slice(0, 120)}`)
  return json
}

async function napcatCall(action, payload) {
  const res = await fetch(`${NAPCAT_HTTP}/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) return { ok: false, error: `napcat_http_${res.status}` }
  if (data.status && data.status !== 'ok') {
    return { ok: false, error: String(data.message || data.wording || data.retcode || 'napcat_error') }
  }
  return { ok: true, external_msg_id: String(data?.data?.message_id ?? data?.message_id ?? '') }
}

function extractOneBotMessage(message, selfId) {
  let text = ''
  let atMe = false
  let replyId = ''
  const media = []
  const marks = []
  const selfStr = String(selfId ?? '')
  if (Array.isArray(message)) {
    for (const seg of message) {
      const t = seg?.type
      if (t === 'text') text += String(seg.data?.text ?? '')
      else if (t === 'at' && selfStr && String(seg.data?.qq) === selfStr) atMe = true
      else if (t === 'reply') {
        replyId = String(seg.data?.id ?? seg.data?.message_id ?? '').trim()
        marks.push('【引用回复了一条消息】')
      } else if (t === 'image') {
        const u = String(seg.data?.url || seg.data?.file || '')
        if (u) media.push({ type: 'image', url: u })
        marks.push('【发了一张图片】')
      } else if (t === 'record') {
        media.push({ type: 'audio', url: String(seg.data?.url || seg.data?.file || '') })
        marks.push('【发了一条语音】')
      } else if (t === 'video') {
        media.push({ type: 'video', url: String(seg.data?.url || seg.data?.file || '') })
        marks.push('【发了一段视频】')
      } else if (t === 'face') marks.push('【QQ表情】')
    }
  } else if (typeof message === 'string') {
    text = message.replace(/\[CQ:[^\]]*\]/g, '')
    if (selfStr) atMe = message.includes(`[CQ:at,qq=${selfStr}]`)
    const m = /\[CQ:reply,id=(-?\d+)/.exec(message)
    if (m) replyId = m[1]
  }
  return { text: text.trim(), media, atMe, replyId, marks }
}

export function translateInbound(ev) {
  if (!ev || ev.post_type !== 'message') return null
  const isGroup = ev.message_type === 'group'
  const senderId = String(ev.user_id ?? ev.sender?.user_id ?? '')
  const groupId = isGroup ? String(ev.group_id ?? '') : ''
  const selfId = String(ev.self_id ?? '')
  const msgId = String(ev.message_id ?? crypto.createHash('sha1').update(JSON.stringify(ev)).digest('hex').slice(0, 12))
  const { text, media, atMe, replyId, marks } = extractOneBotMessage(ev.message, selfId)
  const rawRef = {
    message_type: ev.message_type || 'private',
    group_id: groupId,
    user_id: senderId,
    self_id: selfId,
    message_id: msgId,
    at_me: atMe,
    reply_id: replyId,
  }
  if (marks.length) rawRef.marks = marks
  return {
    platform: 'qq',
    event_id: `qq:${isGroup ? 'g' : 'p'}:${msgId}`,
    kind: isGroup ? 'group_message' : 'private_message',
    sender: senderId,
    content: text,
    media,
    ts: ev.time ? Number(ev.time) * 1000 : Date.now(),
    raw_ref: rawRef,
  }
}

function toOneBotFile(f) {
  const s = String(f || '').trim()
  if (!s) return ''
  if (/^(https?:\/\/|file:\/\/|base64:\/\/)/i.test(s)) return s
  const norm = s.replace(/\\/g, '/')
  return norm.startsWith('/') ? `file://${norm}` : `file:///${norm}`
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function sendOutboxItem(item, { callApi = napcatCall, bubbleDelayMs } = {}) {
  const target = String(item?.targetId || '')
  let api = 'send_private_msg'
  let dest = null
  if (target.startsWith('qq-group:') || target.startsWith('group:')) {
    const gid = Number(target.split(':').slice(1).join(':'))
    if (!Number.isFinite(gid)) return { ok: false, error: 'invalid_group_id' }
    api = 'send_group_msg'
    dest = { group_id: gid }
  } else {
    const uid = Number(target.replace(/^qq:/, ''))
    if (!Number.isFinite(uid)) return { ok: false, error: 'invalid_user_id' }
    dest = { user_id: uid }
  }

  const edited = typeof item?.editedText === 'string' && item.editedText.trim() ? item.editedText.trim() : ''
  const meta = item?.meta && typeof item.meta === 'object' ? item.meta : null
  const jobs = []
  if (edited) {
    jobs.push([{ type: 'text', data: { text: edited } }])
  } else {
    for (const vp of Array.isArray(meta?.voiceParts) ? meta.voiceParts : []) {
      const f = toOneBotFile(vp)
      if (f) jobs.push([{ type: 'record', data: { file: f } }])
    }
    const rawBubbles = Array.isArray(meta?.bubbles) ? meta.bubbles.map((b) => String(b || '').trim()).filter(Boolean) : []
    const fallbackText = String(item?.draftText || item?.finalText || '').trim()
    for (const b of rawBubbles.length ? rawBubbles : (fallbackText ? [fallbackText] : [])) {
      jobs.push([{ type: 'text', data: { text: b } }])
    }
    if (meta?.sticker) {
      const f = toOneBotFile(meta.sticker)
      if (f) jobs.push([{ type: 'image', data: { file: f } }])
    }
  }
  if (!jobs.length) return { ok: false, error: 'empty_outbox_text' }

  const envDelay = process.env.FEIYU_QQ_BUBBLE_DELAY_MS
  const fixedDelay = bubbleDelayMs !== undefined ? Number(bubbleDelayMs) : (envDelay !== undefined ? Number(envDelay) : NaN)
  const ids = []
  for (let i = 0; i < jobs.length; i++) {
    if (i > 0) {
      const delay = Number.isFinite(fixedDelay) ? Math.max(0, fixedDelay) : 600 + Math.floor(Math.random() * 800)
      if (delay > 0) await wait(delay)
    }
    const res = await callApi(api, { ...dest, message: jobs[i] })
    if (!res?.ok) return { ok: false, error: String(res?.error || 'napcat_error'), external_msg_id: ids.join(',') }
    if (res.external_msg_id) ids.push(String(res.external_msg_id))
  }
  return { ok: true, external_msg_id: ids[ids.length - 1] || ids.join(',') }
}

let polling = false
async function pollOutboxOnce() {
  if (polling || !connectorToken) return
  polling = true
  try {
    const res = await connectorRequest('GET', '/dsh-feiyu/api/connector/outbox?platform=qq&limit=5')
    for (const item of Array.isArray(res?.items) ? res.items : []) {
      if (!item?.id) continue
      const sent = await sendOutboxItem(item)
      if (sent.ok) stats.outboundOk += 1
      else { stats.outboundFail += 1; stats.lastError = String(sent.error || '') }
      await connectorRequest('POST', '/dsh-feiyu/api/connector/outbox/ack', {
        id: item.id, ok: sent.ok, external_msg_id: sent.external_msg_id || '', error: sent.error || '',
      })
    }
  } catch (err) {
    stats.lastError = String(err?.message || err).slice(0, 200)
  } finally { polling = false }
}

async function sendHeartbeat(state = 'running') {
  if (!connectorToken) return
  try {
    await connectorRequest('POST', '/dsh-feiyu/api/connector/heartbeat', {
      platform: 'qq', pid: process.pid, state, account: '', last_error: stats.lastError,
    })
  } catch (err) { stats.lastError = String(err?.message || err).slice(0, 200) }
}

function readJsonBody(req, limit = 512 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => {
      try { const raw = Buffer.concat(chunks).toString('utf8'); resolve(raw.trim() ? JSON.parse(raw) : {}) }
      catch (e) { reject(e) }
    })
    req.on('error', reject)
  })
}

function startServer() {
  const server = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname
    if (req.method === 'GET' && pathname === '/health') {
      res.end(JSON.stringify({ ok: true, platform: 'qq', stats, connectorConfigured: Boolean(connectorToken) }))
      return
    }
    if (req.method === 'POST' && pathname === '/onebot') {
      try {
        const inbound = translateInbound(await readJsonBody(req))
        if (inbound) {
          stats.inbound += 1
          if (connectorToken) await connectorRequest('POST', '/dsh-feiyu/api/connector/inbound', inbound)
        }
        res.end(JSON.stringify({ ok: true, forwarded: Boolean(inbound) }))
      } catch (err) {
        stats.lastError = String(err?.message || err).slice(0, 200)
        res.statusCode = 400
        res.end(JSON.stringify({ ok: false, error: stats.lastError }))
      }
      return
    }
    res.statusCode = 404
    res.end(JSON.stringify({ ok: false, error: 'not_found' }))
  })
  server.on('error', (err) => {
    if (err?.code === 'EADDRINUSE') { log(`port ${PORT} already in use, exiting`); process.exit(0) }
    stats.lastError = String(err?.message || err).slice(0, 200)
    log(`server error: ${stats.lastError}`)
  })
  const outboxTimer = setInterval(() => { void pollOutboxOnce() }, POLL_MS)
  const hbTimer = setInterval(() => { void sendHeartbeat('running') }, HEARTBEAT_MS)
  outboxTimer.unref?.()
  hbTimer.unref?.()
  server.listen(PORT, '127.0.0.1', () => {
    log(`listening on http://127.0.0.1:${PORT} (napcat=${NAPCAT_HTTP})`)
    void sendHeartbeat('running')
    void pollOutboxOnce()
  })
  const shutdown = () => {
    clearInterval(outboxTimer)
    clearInterval(hbTimer)
    void sendHeartbeat('stopped').finally(() => { server.close(() => process.exit(0)) })
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

const isMain = Boolean(process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
if (isMain) startServer()
