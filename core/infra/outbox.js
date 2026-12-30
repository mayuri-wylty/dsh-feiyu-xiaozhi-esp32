// Staging Outbox 外发审稿队列后端（M2 + V3 T10 改稿自学习闭环）：
// 统一收编至 node:sqlite 状态库（feiyu-state.sqlite，受 FEIYU_DATA_DIR 隔离，首次读取自动迁移历史 queue.jsonl），
// 支持 ACID 事务写盘、TTL 自动过期、审批幂等投递、在线编辑覆写草稿、驳回负反馈记录、批量清理与改稿/驳回社交分寸自动提炼。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dataPath } from '../lib/paths.mjs'
import { learnFromApproval, learnFromRejection } from './outbox-learner.js'
import { listOutboxDb, replaceOutboxDb } from './state-db.js'

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000
const MAX_ITEMS = 500

function dbPathFor(customFile) {
  const def = dataPath('outbox', 'queue.jsonl')
  if (!customFile || path.resolve(customFile) === path.resolve(def)) return null
  return path.join(path.dirname(path.resolve(customFile)), 'feiyu-state.sqlite')
}

function safeReadJsonl(file) {
  return listOutboxDb({ legacyFile: file, dbPath: dbPathFor(file) })
}

function writeJsonlAtomic(file, items) {
  replaceOutboxDb(items, { dbPath: dbPathFor(file) })
}

function appendJsonl(file, obj) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.appendFileSync(file, JSON.stringify(obj) + '\n', 'utf8')
  } catch {}
}

/**
 * 创建 Staging Outbox 管理器。
 */
export function createOutbox(opts = {}) {
  const file = opts.filePath ?? dataPath('outbox', 'queue.jsonl')
  const rejectionsFile = opts.rejectionsPath ?? dataPath('outbox', 'rejections.jsonl')
  const learnedRulesFile = opts.learnedRulesPath ?? path.join(path.dirname(file), 'learned-rules.jsonl')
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

  async function approve(id, { editedText } = {}) {
    const targetId = String(id || '').trim()
    if (!targetId) return { ok: false, code: 'E_BAD_REQUEST', error: '缺少 outbox id' }
    const items = loadAndExpire()
    const item = items.find((x) => x.id === targetId)
    if (!item) return { ok: false, code: 'E_NOT_FOUND', error: `未找到审稿条目：${targetId}` }
    if (item.status === 'sent' || item.status === 'approved') {
      return { ok: true, idempotent: true, delivered: item.status === 'sent', item, learnedRules: [], pendingCount: countPending(items) }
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
    let queued = false
    let deliverError = ''
    if (deliverFn) {
      try {
        const res = await deliverFn({ ...item, finalText })
        if (res?.ok !== false && res?.queued === true) {
          queued = true
          delivered = false
        } else {
          delivered = Boolean(res?.ok !== false && (res?.delivered ?? res?.ok ?? true))
          if (!delivered) deliverError = String(res?.reason || res?.error || '投递失败')
        }
      } catch (e) {
        delivered = false
        deliverError = String(e?.message ?? e).slice(0, 200)
      }
    } else {
      delivered = true
    }

    const latestItems = loadAndExpire()
    const latestItem = latestItems.find((x) => x.id === targetId) || item
    if (typeof editedText === 'string' && editedText.trim()) {
      latestItem.editedText = editedText.trim().slice(0, 4000)
    }

    if (queued) {
      latestItem.status = 'approved'
      writeJsonlAtomic(file, latestItems)
      const learnRes = learnFromApproval(latestItem, { rulesPath: learnedRulesFile, now })
      notify('approved', latestItem, latestItems)
      return {
        ok: true,
        idempotent: false,
        delivered: false,
        queued: true,
        item: latestItem,
        learnedRules: learnRes.learned || [],
        pendingCount: countPending(latestItems),
      }
    }

    if (delivered) {
      latestItem.status = 'sent'
      latestItem.sentAt = now()
      writeJsonlAtomic(file, latestItems)
      const learnRes = learnFromApproval(latestItem, { rulesPath: learnedRulesFile, now })
      notify('approved', latestItem, latestItems)
      return {
        ok: true,
        idempotent: false,
        delivered: true,
        item: latestItem,
        learnedRules: learnRes.learned || [],
        pendingCount: countPending(latestItems),
      }
    }
    latestItem.status = 'pending'
    writeJsonlAtomic(file, latestItems)
    return { ok: false, code: 'E_DELIVER_FAILED', error: deliverError || '投递失败', delivered: false, item: latestItem, pendingCount: countPending(latestItems) }
  }

  function reject(id, { reason = '', tag = '' } = {}) {
    const targetId = String(id || '').trim()
    if (!targetId) return { ok: false, code: 'E_BAD_REQUEST', error: '缺少 outbox id' }
    const items = loadAndExpire()
    const item = items.find((x) => x.id === targetId)
    if (!item) return { ok: false, code: 'E_NOT_FOUND', error: `未找到审稿条目：${targetId}` }
    if (item.status === 'rejected') {
      return { ok: true, idempotent: true, item, learnedRules: [], pendingCount: countPending(items) }
    }
    if (item.status !== 'pending') {
      return { ok: false, code: 'E_OUTBOX_STATE', error: `当前状态为 ${item.status}，无法驳回` }
    }
    item.status = 'rejected'
    item.rejectReason = String(reason || tag || '').slice(0, 300)
    writeJsonlAtomic(file, items)
    appendJsonl(rejectionsFile, {
      id: item.id,
      at: now(),
      platform: item.platform,
      targetId: item.targetId,
      triggerSummary: item.triggerSummary,
      draftText: item.draftText.slice(0, 300),
      reason: item.rejectReason,
      tag: String(tag || '').slice(0, 64),
    })
    const learnRes = learnFromRejection(item, { tag, reason: item.rejectReason, rulesPath: learnedRulesFile, now })
    notify('rejected', item, items)
    return {
      ok: true,
      idempotent: false,
      item,
      learnedRules: learnRes.learned || [],
      pendingCount: countPending(items),
    }
  }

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
    learnedRulesFile,
    enqueue,
    list,
    get,
    approve,
    reject,
    batch,
    pendingCount,
  }
}
