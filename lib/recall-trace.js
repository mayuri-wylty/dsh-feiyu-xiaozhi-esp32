// 大脑神经追踪器（Recall Trace）环形缓存（M4）：
// 保留最近 100 次对话的记忆命中节点、权重分、过滤掉的跨平台隐私条目及所用情景预设。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dataPath } from '../runtime/lib/paths.mjs'

const DEFAULT_CAPACITY = 100

/**
 * @param {object} [opts]
 * @param {number} [opts.capacity]
 * @param {string} [opts.filePath]
 * @param {(trace:object) => void} [opts.onTrace]
 */
export function createRecallTracer(opts = {}) {
  const capacity = Math.max(10, Math.min(500, Number(opts.capacity ?? DEFAULT_CAPACITY)))
  const file = opts.filePath ?? dataPath('brain', 'recall-traces.json')
  const onTrace = typeof opts.onTrace === 'function' ? opts.onTrace : () => {}

  let ring = []
  try {
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    const parsed = raw.trim() ? JSON.parse(raw) : []
    if (Array.isArray(parsed)) ring = parsed.slice(0, capacity)
  } catch {}

  function persist() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(ring, null, 2) + '\n', 'utf8')
      fs.renameSync(tmp, file)
    } catch {}
  }

  function record(entry = {}) {
    const at = Number(entry.at) || Date.now()
    const id = String(entry.id || `trc_${at.toString(36)}_${crypto.randomBytes(3).toString('hex')}`)
    const trace = {
      id,
      at,
      platform: String(entry.platform || 'desktop'),
      sessionId: String(entry.sessionId || ''),
      query: String(entry.query || '').slice(0, 240),
      replyPreview: String(entry.replyPreview || '').slice(0, 240),
      presetId: entry.presetId ? String(entry.presetId) : null,
      guardMode: String(entry.guardMode || 'dryRun'),
      hits: Array.isArray(entry.hits)
        ? entry.hits.slice(0, 20).map((h) => ({
            id: String(h.id || ''),
            text: String(h.text || h.summary || '').slice(0, 200),
            score: Number.isFinite(Number(h.score)) ? Math.round(Number(h.score) * 1000) / 1000 : 1,
            scope: String(h.scope || h.cls || 'owner'),
            source: String(h.source || h.platform || 'brain'),
          }))
        : [],
      blocked: Array.isArray(entry.blocked)
        ? entry.blocked.slice(0, 20).map((b) => ({
            id: String(b.id || ''),
            scope: String(b.scope || b.cls || 'contact'),
            reason: String(b.reason || 'privacy-isolated').slice(0, 120),
          }))
        : [],
      totalCandidates: Number(entry.totalCandidates) || 0,
      durationMs: Math.max(0, Math.round(Number(entry.durationMs) || 0)),
    }
    ring.unshift(trace)
    if (ring.length > capacity) ring.length = capacity
    persist()
    try { onTrace(trace) } catch {}
    return trace
  }

  function get(id) {
    const key = String(id || '').trim()
    if (!key) return null
    return ring.find((t) => t.id === key) || null
  }

  function list(limit = 20) {
    const lim = Math.max(1, Math.min(capacity, Math.trunc(Number(limit) || 20)))
    return ring.slice(0, lim)
  }

  return { record, get, list, capacity, file }
}
