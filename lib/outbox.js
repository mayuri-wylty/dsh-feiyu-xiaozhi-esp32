// Staging Outbox 外发审稿队列后端（M2）：
// 落盘至 ~/.feiyu-ai/outbox/queue.jsonl（受 FEIYU_DATA_DIR 隔离），支持原子写盘、TTL 自动过期、
// 审批幂等投递、在线编辑覆写草稿、驳回负反馈记录与批量清理。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dataPath } from '../tools/lib/paths.mjs'

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000
const MAX_ITEMS = 500

function safeReadJsonl(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8')
    const out = []
    for (const line of raw.split('\n')) {
      const s = line.trim()
      if (!s) continue
      try {
        const obj = JSON.parse(s)
        if (obj && typeof obj === 'object' && obj.id) out.push(obj)
      } catch {}
    }
    return out
  } catch {
    return []
  }
}

function writeJsonlAtomic(file, items) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const body = items.map((x) => JSON.stringify(x)).join('\n') + (items.length ? '\n' : '')
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`
  try {
    fs.writeFileSync(tmp, body, 'utf8')
    fs.renameSync(tmp, file)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch {}
    throw e
  }
}

function appendJsonl(file, obj) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.appendFileSync(file, JSON.stringify(obj) + '\n', 'utf8')
  } catch {}
}

/**
 * 创建 Staging Outbox 管理器。
 * @param {object} [opts]
 * @param {string} [opts.filePath]
 * @param {string} [opts.rejectionsPath]
 * @param {number} [opts.ttlMs]
 * @param {(item:object) => Promise<{ok:boolean, delivered?:boolean, reason?:string, msgId?:string}>} [opts.deliver]
 * @param {(ev:object) => void} [opts.onUpdate]
 * @param {() => number} [opts.now]
 */
export function createOutbox(opts = {}) {
  const file = opts.filePath ?? dataPath('outbox', 'queue.jsonl')
  const rejectionsFile = opts.rejectionsPath ?? dataPath('outbox', 'rejections.jsonl')
  const defaultTtlMs = Number(opts.ttlMs ?? DEFAULT_TTL_MS)
  const deliverFn = typeof opts.deliver === 'function' ? opts.deliver : null
  const onUpdate = typeof opts.onUpdate === 'function' ? opts.onUpdate : () => {}
  const now = typeof opts.now === 'function' ? opts.now : Date.now

  function loadAndExpire() {
    const items = safeReadJsonl(file)
    const t = now()
    let expiredChanged = false
    for (const item of items) {
      if (item.status === 'pending' && Number(item.expiresAt || 0) > 0 && t >= Number(item.expiresAt)) {
        item.status = 'expired'
        expiredChanged = true
      }
    }
    if (expiredChanged) writeJsonlAtomic(file, items)
    return items
  }

  function countPending(items) {
    let n = 0
    for (const x of items) if (x.status === 'pending') n++
    return n
  }

  function notify(action, latest, items) {
    try {
      onUpdate({
        action,
        pendingCount: countPending(items),
        latest: latest ? { id: latest.id, platform: latest.platform, status: latest.status, targetLabel: latest.targetLabel } : null,
        at: now(),
      })
    } catch {}
  }

  /** 将待审草稿入队 */
  function enqueue(input = {}) {
    const draftText = String(input.draftText ?? input.text ?? '').trim()
    if (!draftText) throw new Error('draftText 不能为空')
    const items = loadAndExpire()
    const t = now()
    const ttl = Number(input.ttlMs) > 0 ? Number(input.ttlMs) : defaultTtlMs
    const id = `obx_${t.toString(36)}_${crypto.randomBytes(3).toString('hex')}`
    const item = {
      id,
      createdAt: t,
      platform: String(input.platform || 'qq').trim(),
      targetId: String(input.targetId || '').trim(),
      targetLabel: String(input.targetLabel || input.targetId || input.platform || '未知目标').trim(),
      triggerSummary: String(input.triggerSummary || '').slice(0, 240),
      draftText: draftText.slice(0, 4000),
      editedText: null,
      status: 'pending',
      expiresAt: t + ttl,
      recallTraceId: input.recallTraceId ? String(input.recallTraceId) : null,
      rejectReason: '',
      sentAt: null,
    }
    items.push(item)
    const trimmed = items.length > MAX_ITEMS ? items.slice(-MAX_ITEMS) : items
    writeJsonlAtomic(file, trimmed)
    notify('enqueued', item, trimmed)
    return item
  }

  /** 查询队列（默认按最新倒序） */
  function list({ status = 'pending', platform = '', limit = 50 } = {}) {
    const items = loadAndExpire()
    const pendingCount = countPending(items)
    const st = String(status || 'pending').trim().toLowerCase()
    const plat = String(platform || '').trim().toLowerCase()
    const lim = Math.max(1, Math.min(200, Math.trunc(Number(limit) || 50)))
    const filtered = items.filter((x) => {
      if (st && st !== 'all' && x.status !== st) return false
      if (plat && String(x.platform || '').toLowerCase() !== plat) return false
      return true
    })
    filtered.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    return { items: filtered.slice(0, lim), total: filtered.length, pendingCount }
  }

  function get(id) {
    const items = loadAndExpire()
    return items.find((x) => x.id === String(id || '')) || null
  }

  /**
   * 审批放行（幂等）：
   * - pending → 覆写 editedText（若提供）→ 调 deliver → 标为 sent
   * - 已 sent/approved → 幂等返回 { ok: true, idempotent: true }，绝不重复外发
   */
  async function approve(id, { editedText } = {}) {
    const targetId = String(id || '').trim()
    if (!targetId) return { ok: false, code: 'E_BAD_REQUEST', error: '缺少 outbox id' }
    const items = loadAndExpire()
    const item = items.find((x) => x.id === targetId)
    if (!item) return { ok: false, code: 'E_NOT_FOUND', error: `未找到审稿条目：${targetId}` }
    if (item.status === 'sent' || item.status === 'approved') {
      return { ok: true, idempotent: true, delivered: item.status === 'sent', item, pendingCount: countPending(items) }
    }
    if (item.status !== 'pending') {
      return { ok: false, code: 'E_OUTBOX_STATE', error: `当前状态为 ${item.status}，无法审批放行` }
    }

    if (typeof editedText === 'string' && editedText.trim()) {
      item.editedText = editedText.trim().slice(0, 4000)
    }
    const finalText = item.editedText || item.draftText
    item.status = 'approved'
    writeJsonlAtomic(file, items)

    let delivered = false
    let deliverError = ''
    if (deliverFn) {
      try {
        const res = await deliverFn({ ...item, finalText })
        delivered = Boolean(res?.ok !== false && (res?.delivered ?? res?.ok ?? true))
        if (!delivered) deliverError = String(res?.reason || res?.error || '投递失败')
      } catch (e) {
        delivered = false
        deliverError = String(e?.message ?? e).slice(0, 200)
      }
    } else {
      delivered = true
    }

    // 重新读取磁盘最新状态，避免在 await deliverFn 期间并发 enqueue/reject 被旧快照覆盖丢失
    const latestItems = loadAndExpire()
    const latestItem = latestItems.find((x) => x.id === targetId) || item
    if (typeof editedText === 'string' && editedText.trim()) {
      latestItem.editedText = editedText.trim().slice(0, 4000)
    }

    if (delivered) {
      latestItem.status = 'sent'
      latestItem.sentAt = now()
      writeJsonlAtomic(file, latestItems)
      notify('approved', latestItem, latestItems)
      return { ok: true, idempotent: false, delivered: true, item: latestItem, pendingCount: countPending(latestItems) }
    }
    // 投递失败回退为 pending，允许用户重试或驳回
    latestItem.status = 'pending'
    writeJsonlAtomic(file, latestItems)
    return { ok: false, code: 'E_DELIVER_FAILED', error: deliverError || '投递失败', delivered: false, item: latestItem, pendingCount: countPending(latestItems) }
  }

  /** 驳回草稿并写入负反馈日志 */
  function reject(id, { reason = '' } = {}) {
    const targetId = String(id || '').trim()
    if (!targetId) return { ok: false, code: 'E_BAD_REQUEST', error: '缺少 outbox id' }
    const items = loadAndExpire()
    const item = items.find((x) => x.id === targetId)
    if (!item) return { ok: false, code: 'E_NOT_FOUND', error: `未找到审稿条目：${targetId}` }
    if (item.status === 'rejected') {
      return { ok: true, idempotent: true, item, pendingCount: countPending(items) }
    }
    if (item.status !== 'pending') {
      return { ok: false, code: 'E_OUTBOX_STATE', error: `当前状态为 ${item.status}，无法驳回` }
    }
    item.status = 'rejected'
    item.rejectReason = String(reason || '').slice(0, 300)
    writeJsonlAtomic(file, items)
    appendJsonl(rejectionsFile, {
      id: item.id,
      at: now(),
      platform: item.platform,
      targetId: item.targetId,
      triggerSummary: item.triggerSummary,
      draftText: item.draftText.slice(0, 300),
      reason: item.rejectReason,
    })
    notify('rejected', item, items)
    return { ok: true, idempotent: false, item, pendingCount: countPending(items) }
  }

  /** 批量驳回 / 过期 / 清理历史记录 */
  function batch({ action = 'reject', ids = null, platform = '', reason = '' } = {}) {
    const act = String(action || '').trim().toLowerCase()
    if (!['reject', 'expire', 'clear'].includes(act)) {
      return { ok: false, code: 'E_BAD_REQUEST', error: 'action 仅支持 reject / expire / clear' }
    }
    const items = loadAndExpire()
    const idSet = Array.isArray(ids) && ids.length ? new Set(ids.map(String)) : null
    const plat = String(platform || '').trim().toLowerCase()
    const match = (x) => {
      if (idSet && !idSet.has(x.id)) return false
      if (plat && String(x.platform || '').toLowerCase() !== plat) return false
      return true
    }

    let affected = 0
    let nextItems = items
    if (act === 'clear') {
      nextItems = items.filter((x) => {
        if (x.status === 'pending') return true
        if (!match(x)) return true
        affected++
        return false
      })
    } else {
      for (const x of items) {
        if (x.status !== 'pending' || !match(x)) continue
        x.status = act === 'reject' ? 'rejected' : 'expired'
        if (act === 'reject') {
          x.rejectReason = String(reason || '批量驳回').slice(0, 300)
          appendJsonl(rejectionsFile, {
            id: x.id, at: now(), platform: x.platform, targetId: x.targetId,
            draftText: x.draftText.slice(0, 300), reason: x.rejectReason,
          })
        }
        affected++
      }
    }
    if (affected > 0) {
      writeJsonlAtomic(file, nextItems)
      notify(`batch:${act}`, null, nextItems)
    }
    return { ok: true, action: act, affected, pendingCount: countPending(nextItems) }
  }

  function pendingCount() {
    return countPending(loadAndExpire())
  }

  return {
    file,
    rejectionsFile,
    enqueue,
    list,
    get,
    approve,
    reject,
    batch,
    pendingCount,
  }
}
