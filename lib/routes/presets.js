// 情景预设与 Config Diff 审批 HTTP 路由（M3，4 条 exact 路由，全部受 loopback 信任栅栏保护）：
//   GET/POST /dsh-feiyu/api/presets
//   POST     /dsh-feiyu/api/presets/preview
//   POST     /dsh-feiyu/api/presets/apply
//   POST     /dsh-feiyu/api/config/diff/apply
async function parseJsonBody(req, res, readBody, json) {
  try {
    return JSON.parse((await readBody(req)) || '{}')
  } catch {
    json(res, 400, { ok: false, error: '请求体不是合法 JSON' })
    return null
  }
}

export function registerPresetRoutes({ route, json, readBody, presets }) {
  route('/dsh-feiyu/api/presets', async (req, res) => {
    if (req.method === 'GET') {
      json(res, 200, presets.list())
      return
    }
    if (req.method === 'POST') {
      const body = await parseJsonBody(req, res, readBody, json)
      if (!body) return
      const out = presets.saveCustom(body)
      json(res, out.ok ? 200 : (out.code === 'E_CONFLICT' ? 409 : 400), out)
      return
    }
    json(res, 405, { ok: false })
  })

  route('/dsh-feiyu/api/presets/preview', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const body = await parseJsonBody(req, res, readBody, json)
    if (!body) return
    const out = presets.preview(body)
    json(res, out.ok ? 200 : (out.code === 'E_NOT_FOUND' ? 404 : 400), out)
  })

  route('/dsh-feiyu/api/presets/apply', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const body = await parseJsonBody(req, res, readBody, json)
    if (!body) return
    const out = body.action === 'rollback'
      ? presets.rollback(body.snapshotId)
      : presets.apply({ id: body.id, reason: body.reason })
    const code = out.ok ? 200 : (out.code === 'E_NOT_FOUND' ? 404 : 400)
    json(res, code, out)
  })

  route('/dsh-feiyu/api/config/diff/apply', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const body = await parseJsonBody(req, res, readBody, json)
    if (!body) return
    if (body.previewOnly === true) {
      const out = presets.preview({ patch: body.patch })
      json(res, out.ok ? 200 : 400, { ...out, applied: false })
      return
    }
    const out = presets.apply({ patch: body.patch, reason: body.reason || 'config-diff' })
    json(res, out.ok ? 200 : 400, { ...out, applied: out.ok })
  })
}
