// Staging Outbox 外发审稿队列 HTTP 路由（M2，4 条 exact 路由，全部受 loopback 信任栅栏保护）：
//   GET/POST /dsh-feiyu/api/outbox
//   POST     /dsh-feiyu/api/outbox/approve
//   POST     /dsh-feiyu/api/outbox/reject
//   POST     /dsh-feiyu/api/outbox/batch
import { normalizeGuardMode } from '../config-store.js'

/**
 * @param {object} d
 * @param {(p:string,h:Function)=>void} d.route
 * @param {(res:any,code:number,obj:any)=>void} d.json
 * @param {(req:any)=>Promise<string>} d.readBody
 * @param {object} d.outbox
 * @param {() => object} d.readCfgFile
 */
async function parseJsonBody(req, res, readBody, json) {
  try {
    return JSON.parse((await readBody(req)) || '{}')
  } catch {
    json(res, 400, { ok: false, error: '请求体不是合法 JSON' })
    return null
  }
}

export function registerOutboxRoutes({ route, json, readBody, outbox, readCfgFile }) {
  route('/dsh-feiyu/api/outbox', async (req, res) => {
    if (req.method === 'GET') {
      const u = new URL(req.url || '/dsh-feiyu/api/outbox', 'http://127.0.0.1')
      const status = u.searchParams.get('status') || 'pending'
      const platform = u.searchParams.get('platform') || ''
      const limit = Number(u.searchParams.get('limit') || 50)
      const data = outbox.list({ status, platform, limit })
      const mode = normalizeGuardMode(readCfgFile?.() || {})
      json(res, 200, { ok: true, mode, ...data })
      return
    }
    if (req.method === 'POST') {
      const body = await parseJsonBody(req, res, readBody, json)
      if (!body) return
      if (!String(body.draftText ?? body.text ?? '').trim()) {
        json(res, 400, { ok: false, error: 'draftText 不能为空' })
        return
      }
      const item = outbox.enqueue(body)
      json(res, 200, { ok: true, item, pendingCount: outbox.pendingCount() })
      return
    }
    json(res, 405, { ok: false })
  })

  route('/dsh-feiyu/api/outbox/approve', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const body = await parseJsonBody(req, res, readBody, json)
    if (!body) return
    const out = await outbox.approve(body.id, { editedText: body.editedText })
    const status = out.ok ? 200 : (out.code === 'E_NOT_FOUND' ? 404 : (out.code === 'E_BAD_REQUEST' ? 400 : 409))
    json(res, status, out)
  })

  route('/dsh-feiyu/api/outbox/reject', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const body = await parseJsonBody(req, res, readBody, json)
    if (!body) return
    const out = outbox.reject(body.id, { reason: body.reason })
    const status = out.ok ? 200 : (out.code === 'E_NOT_FOUND' ? 404 : (out.code === 'E_BAD_REQUEST' ? 400 : 409))
    json(res, status, out)
  })

  route('/dsh-feiyu/api/outbox/batch', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const body = await parseJsonBody(req, res, readBody, json)
    if (!body) return
    const out = outbox.batch(body)
    json(res, out.ok ? 200 : 400, out)
  })
}
