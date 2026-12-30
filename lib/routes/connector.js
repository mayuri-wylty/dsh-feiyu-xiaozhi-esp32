// Local Connector Protocol 4 个标准 HTTP 端点（N21）
//
// 所有平台 Connector（WeChat / Douyin / QQ）统一只走这 4 条协议端点，
// 严禁直接 import core/ 或轮询跨语言 JSONL 文件。
import {
  insertBrainEventIdempotent,
  claimApprovedOutbox,
  ackOutboxItem,
} from '../../core/infra/state-db.js'
import { verifyConnectorToken } from '../connector-auth.js'
import { swallow } from '../../core/infra/swallow.js'

const HEARTBEAT_TTL_MS = 90_000
const connectorHeartbeats = new Map()

export function clearConnectorHeartbeats() {
  connectorHeartbeats.clear()
}

export function getConnectorHealthSummary(now = Date.now(), { timeoutMs = HEARTBEAT_TTL_MS } = {}) {
  const platforms = {}
  let online = 0
  for (const [platform, info] of connectorHeartbeats.entries()) {
    const ageMs = Math.max(0, now - Number(info.updatedAt || 0))
    const healthy = ageMs <= timeoutMs && info.state !== 'error' && info.state !== 'stopped'
    if (healthy) online += 1
    platforms[platform] = {
      platform,
      pid: info.pid ?? null,
      state: info.state || 'unknown',
      account: info.account || '',
      last_error: info.last_error || '',
      updatedAt: info.updatedAt,
      ageMs,
      healthy,
    }
  }
  return { total: connectorHeartbeats.size, online, platforms }
}

function defaultJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(obj))
}

function defaultReadBody(req, limit = 128 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > limit) { reject(new Error('body too large')); req.destroy?.(); return }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

async function parseJsonBody(req, readBody) {
  const raw = await readBody(req)
  if (!raw || !String(raw).trim()) return {}
  return JSON.parse(String(raw))
}

function queryOf(req) {
  try {
    return new URL(req?.url || '/', 'http://127.0.0.1').searchParams
  } catch (e) {
    swallow('connector:parse-url', e)
    return new URLSearchParams()
  }
}

/**
 * 注册 4 条 Local Connector Protocol 路由。
 * @param {(pathname:string, handler:Function)=>void} registerRoute
 * @param {object} [deps]
 */
export function registerConnectorRoutes(registerRoute, deps = {}) {
  const json = deps.json || defaultJson
  const readBody = deps.readBody || defaultReadBody
  const dbPath = deps.dbPath || null
  const onInbound = typeof deps.onInbound === 'function' ? deps.onInbound : null
  const verifyAuth = typeof deps.verifyAuth === 'function' ? deps.verifyAuth : verifyConnectorToken

  function guard(req, res, expectedMethod) {
    if (String(req?.method || 'GET').toUpperCase() !== expectedMethod) {
      json(res, 405, { ok: false, error: `method not allowed, expected ${expectedMethod}` })
      return false
    }
    const auth = verifyAuth(req)
    if (!auth.ok) {
      json(res, auth.status || 401, { ok: false, error: auth.error || 'unauthorized' })
      return false
    }
    return true
  }

  registerRoute('/dsh-feiyu/api/connector/inbound', async (req, res) => {
    if (!guard(req, res, 'POST')) return
    let body
    try {
      body = await parseJsonBody(req, readBody)
    } catch {
      json(res, 400, { ok: false, error: '请求体不是合法 JSON' })
      return
    }
    const platform = String(body?.platform || '').trim()
    const eventId = String(body?.event_id ?? body?.eventId ?? '').trim()
    if (!platform || !eventId) {
      json(res, 400, { ok: false, error: 'platform 与 event_id 均为必填项' })
      return
    }
    const ev = {
      platform,
      event_id: eventId,
      kind: String(body?.kind || 'message'),
      sender: body?.sender ?? '',
      content: body?.content ?? '',
      media: Array.isArray(body?.media) ? body.media : [],
      ts: body?.ts ?? Date.now(),
      raw_ref: body?.raw_ref ?? null,
    }
    const resDb = insertBrainEventIdempotent(ev, { dbPath, stream: 'inbox' })
    if (!resDb.deduplicated && onInbound) {
      try {
        Promise.resolve(onInbound({ ...ev, id: resDb.id, ts: resDb.ts }))
          .catch((e) => swallow('connector:onInbound', e))
      } catch (e) {
        swallow('connector:onInbound', e)
      }
    }
    json(res, 200, { ok: true, deduplicated: resDb.deduplicated, id: resDb.id, event_id: resDb.event_id })
  })

  registerRoute('/dsh-feiyu/api/connector/outbox', async (req, res) => {
    if (!guard(req, res, 'GET')) return
    const qs = queryOf(req)
    const platform = String(qs.get('platform') || '').trim()
    const rawLimit = Number(qs.get('limit') || 5)
    const limit = Math.max(1, Math.min(20, Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : 5))
    const items = claimApprovedOutbox(platform, limit, { dbPath })
    json(res, 200, { ok: true, items })
  })

  registerRoute('/dsh-feiyu/api/connector/outbox/ack', async (req, res) => {
    if (!guard(req, res, 'POST')) return
    let body
    try {
      body = await parseJsonBody(req, readBody)
    } catch {
      json(res, 400, { ok: false, error: '请求体不是合法 JSON' })
      return
    }
    const id = String(body?.id || '').trim()
    if (!id) {
      json(res, 400, { ok: false, error: 'id 不能为空' })
      return
    }
    const out = ackOutboxItem(id, {
      ok: Boolean(body?.ok),
      external_msg_id: body?.external_msg_id ?? '',
      error: body?.error ?? '',
    }, { dbPath })
    if (!out.ok) {
      json(res, out.error === 'not_found' ? 404 : 400, out)
      return
    }
    json(res, 200, out)
  })

  registerRoute('/dsh-feiyu/api/connector/heartbeat', async (req, res) => {
    if (!guard(req, res, 'POST')) return
    let body
    try {
      body = await parseJsonBody(req, readBody)
    } catch {
      json(res, 400, { ok: false, error: '请求体不是合法 JSON' })
      return
    }
    const platform = String(body?.platform || '').trim()
    if (!platform) {
      json(res, 400, { ok: false, error: 'platform 不能为空' })
      return
    }
    const updatedAt = Date.now()
    connectorHeartbeats.set(platform, {
      platform,
      pid: body?.pid ?? null,
      state: String(body?.state || 'running'),
      account: String(body?.account || ''),
      last_error: String(body?.last_error || '').slice(0, 300),
      updatedAt,
    })
    json(res, 200, { ok: true, platform, updatedAt })
  })
}
