#!/usr/bin/env node
// connectors/qq/index.mjs —— QQ 薄协议翻译器（N42，硬红线 <= 350 行）
//
// 仅负责 NapCat OneBot v11 ↔ Local Connector Protocol 双向翻译：
//   入站：POST /onebot → POST /dsh-feiyu/api/connector/inbound
//   出站：GET /dsh-feiyu/api/connector/outbox?platform=qq → NapCat HTTP API → POST /ack
//   心跳：每 30s POST /dsh-feiyu/api/connector/heartbeat
// 严禁 import core/ / lib/ / tools/，严禁出现 spawnSync / execSync。
import http from 'node:http'
import crypto from 'node:crypto'

const PORT = Number(process.env.FEIYU_QQ_PORT || process.argv[2] || 8080)
const NAPCAT_HTTP = String(process.env.FEIYU_NAPCAT_HTTP || 'http://127.0.0.1:3000').replace(/\/+$/, '')
const CONNECTOR_URL = String(process.env.FEIYU_CONNECTOR_URL || 'http://127.0.0.1:3080').replace(/\/+$/, '')
const CONNECTOR_TOKEN = String(process.env.FEIYU_CONNECTOR_TOKEN || '')
const POLL_MS = Math.max(1500, Number(process.env.FEIYU_QQ_OUTBOX_POLL_MS || 3000))
const HEARTBEAT_MS = 30_000

const stats = { inbound: 0, outboundOk: 0, outboundFail: 0, lastError: '' }

function log(msg) {
  console.log(`${new Date().toISOString()} [qq-connector] ${msg}`)
}

async function connectorRequest(method, pathname, body) {
  if (!CONNECTOR_TOKEN) return null
  const headers = { 'X-Feiyu-Connector-Token': CONNECTOR_TOKEN }
  let payload
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json; charset=utf-8'
    payload = JSON.stringify(body)
  }
  const res = await fetch(`${CONNECTOR_URL}${pathname}`, {
    method,
    headers,
    body: payload,
    signal: AbortSignal.timeout(8000),
  })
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
  const extId = data?.data?.message_id ?? data?.message_id ?? ''
  return { ok: true, external_msg_id: String(extId) }
}

function extractOneBotTextAndMedia(message) {
  let text = ''
  const media = []
  if (Array.isArray(message)) {
    for (const seg of message) {
      if (seg?.type === 'text') text += String(seg.data?.text ?? '')
      else if (seg?.type === 'image') {
        const u = String(seg.data?.url || seg.data?.file || '')
        if (u) media.push({ type: 'image', url: u })
      } else if (seg?.type === 'record') {
        media.push({ type: 'audio', url: String(seg.data?.url || seg.data?.file || '') })
      } else if (seg?.type === 'video') {
        media.push({ type: 'video', url: String(seg.data?.url || seg.data?.file || '') })
      }
    }
  } else if (typeof message === 'string') {
    text = message.replace(/\[CQ:[^\]]*\]/g, '')
  }
  return { text: text.trim(), media }
}

function translateInbound(ev) {
  if (!ev || ev.post_type !== 'message') return null
  const isGroup = ev.message_type === 'group'
  const senderId = String(ev.user_id ?? ev.sender?.user_id ?? '')
  const groupId = isGroup ? String(ev.group_id ?? '') : ''
  const msgId = String(ev.message_id ?? crypto.createHash('sha1').update(JSON.stringify(ev)).digest('hex').slice(0, 12))
  const { text, media } = extractOneBotTextAndMedia(ev.message)
  return {
    platform: 'qq',
    event_id: `qq:${isGroup ? 'g' : 'p'}:${msgId}`,
    kind: isGroup ? 'group_message' : 'private_message',
    sender: senderId,
    content: text,
    media,
    ts: ev.time ? Number(ev.time) * 1000 : Date.now(),
    raw_ref: {
      message_type: ev.message_type || 'private',
      group_id: groupId,
      user_id: senderId,
      self_id: String(ev.self_id ?? ''),
      message_id: msgId,
    },
  }
}

async function sendOutboxItem(item) {
  const target = String(item.targetId || '')
  const text = String(item.editedText || item.draftText || item.finalText || '').trim()
  if (!text) return { ok: false, error: 'empty_outbox_text' }
  if (target.startsWith('qq-group:') || target.startsWith('group:')) {
    const gid = Number(target.split(':').slice(1).join(':'))
    if (!Number.isFinite(gid)) return { ok: false, error: 'invalid_group_id' }
    return napcatCall('send_group_msg', { group_id: gid, message: [{ type: 'text', data: { text } }] })
  }
  const uidStr = target.replace(/^qq:/, '')
  const uid = Number(uidStr)
  if (!Number.isFinite(uid)) return { ok: false, error: 'invalid_user_id' }
  return napcatCall('send_private_msg', { user_id: uid, message: [{ type: 'text', data: { text } }] })
}

let polling = false
async function pollOutboxOnce() {
  if (polling || !CONNECTOR_TOKEN) return
  polling = true
  try {
    const res = await connectorRequest('GET', '/dsh-feiyu/api/connector/outbox?platform=qq&limit=5')
    const items = Array.isArray(res?.items) ? res.items : []
    for (const item of items) {
      if (!item?.id) continue
      const sent = await sendOutboxItem(item)
      if (sent.ok) stats.outboundOk += 1
      else {
        stats.outboundFail += 1
        stats.lastError = String(sent.error || '')
      }
      await connectorRequest('POST', '/dsh-feiyu/api/connector/outbox/ack', {
        id: item.id,
        ok: sent.ok,
        external_msg_id: sent.external_msg_id || '',
        error: sent.error || '',
      })
    }
  } catch (err) {
    stats.lastError = String(err?.message || err).slice(0, 200)
  } finally {
    polling = false
  }
}

async function sendHeartbeat(state = 'running') {
  if (!CONNECTOR_TOKEN) return
  try {
    await connectorRequest('POST', '/dsh-feiyu/api/connector/heartbeat', {
      platform: 'qq',
      pid: process.pid,
      state,
      account: '',
      last_error: stats.lastError,
    })
  } catch (err) {
    stats.lastError = String(err?.message || err).slice(0, 200)
  }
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
      try {
        const raw = Buffer.concat(chunks).toString('utf8')
        resolve(raw.trim() ? JSON.parse(raw) : {})
      } catch (e) { reject(e) }
    })
    req.on('error', reject)
  })
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname
  if (req.method === 'GET' && pathname === '/health') {
    res.end(JSON.stringify({ ok: true, platform: 'qq', stats, connectorConfigured: Boolean(CONNECTOR_TOKEN) }))
    return
  }
  if (req.method === 'POST' && pathname === '/onebot') {
    try {
      const payload = await readJsonBody(req)
      const inbound = translateInbound(payload)
      if (inbound) {
        stats.inbound += 1
        if (CONNECTOR_TOKEN) {
          await connectorRequest('POST', '/dsh-feiyu/api/connector/inbound', inbound)
        }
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
  if (err?.code === 'EADDRINUSE') {
    log(`port ${PORT} already in use, exiting`)
    process.exit(0)
  }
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
