// Staging Outbox 外发审稿队列后端（M2 + V3 T10 改稿自学习闭环 + V5 单行原子写入）：
// 统一收编至 node:sqlite 状态库（feiyu-state.sqlite，受 FEIYU_DATA_DIR 隔离，首次读取自动迁移历史 queue.jsonl），
// 全面采用单行原子 INSERT / CAS UPDATE，彻底消除全表 DELETE 覆写与 Connector ack 之间的丢失更新竞态。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dataPath } from '../lib/paths.mjs'
import { learnFromApproval, learnFromRejection } from './outbox-learner.js'
import {
  listOutboxDb,
  insertOutboxItemDb,
  getOutboxItemDb,
  updateOutboxItemDb,
  expirePendingOutboxDb,
  deleteOutboxItemsDb,
  trimOutboxItemsDb,
} from './state-db.js'

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000
const MAX_ITEMS = 500

function dbPathFor(customFile) {
  const def = dataPath('outbox', 'queue.jsonl')
  if (!customFile || path.resolve(customFile) === path.resolve(def)) return null
  return path.join(path.dirname(path.resolve(customFile)), 'feiyu-state.sqlite')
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
  const resolvedDbPath = () => dbPathFor(file)

  function loadAndExpire() {
    const dbPath = resolvedDbPath()
    const items = listOutboxDb({ legacyFile: file, dbPath })
    const expiredCount = expirePendingOutboxDb(now(), { dbPath })
    return expiredCount > 0 ? listOutboxDb({ dbPath }) : items
  }

  function countPending(items) {
    let n = 0
    for (const x of items) if (x.status === 'pending') n++
    return n
  }

  function notify(action, latest, items) {
    try {
      const list = items ?? loadAndExpire()
      onUpdate({
        action,
        pendingCount: countPending(list),
        latest: latest ? { id: latest.id, platform: latest.platform, status: latest.status, targetLabel: latest.targetLabel } : null,
        at: now(),
      })
    } catch {}
  }

  function enqueue(input = {}) {
    const draftText = String(input.draftText ?? input.text ?? '').trim()
    if (!draftText) throw new Error('draftText 不能为空')
    const dbPath = resolvedDbPath()
    loadAndExpire()
    const t = now()
    const ttl = Number(input.ttlMs) > 0 ? Number(input.ttlMs) : defaultTtlMs
    const id = `obx_${t.toString(36)}_${crypto.randomBytes(3).toString('hex')}`
    const item = {
      id,
      createdAt: t,
      updatedAt: t,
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
    if (input.meta && typeof input.meta === 'object' && !Array.isArray(input.meta)) {
      item.meta = input.meta
    }
    insertOutboxItemDb(item, { dbPath })
    trimOutboxItemsDb(MAX_ITEMS, { dbPath })
    const latestItems = listOutboxDb({ dbPath })
    notify('enqueued', item, latestItems)
    return item
  }

  function list({ status = 'pending', platform = '', limit = 50 } = {}) {
    const items = loadAndExpire()
    const pending = countPending(items)
    const st = String(status || 'pending').trim().toLowerCase()
    const plat = String(platform || '').trim().toLowerCase()
    const lim = Math.max(1, Math.min(200, Math.trunc(Number(limit) || 50)))
    const filtered = items.filter((x) => {
      if (st && st !== 'all' && x.status !== st) return false
      if (plat && String(x.platform || '').toLowerCase() !== plat) return false
      return true
    })
    filtered.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
    return { items: filtered.slice(0, lim), total: filtered.length, pendingCount: pending }
  }

  function get(id) {
    const dbPath = resolvedDbPath()
    loadAndExpire()
    return getOutboxItemDb(String(id || ''), { dbPath })
  }

  async function approve(id, { editedText } = {}) {
    const targetId = String(id || '').trim()
    if (!targetId) return { ok: false, code: 'E_BAD_REQUEST', error: '缺少 outbox id' }
    const dbPath = resolvedDbPath()
    listOutboxDb({ legacyFile: file, dbPath })
    expirePendingOutboxDb(now(), { dbPath })

    const trimmedEdit = typeof editedText === 'string' && editedText.trim()
      ? editedText.trim().slice(0, 4000)
      : null

    const claimRes = updateOutboxItemDb(
      targetId,
      (cur) => ({
        ...cur,
        ...(trimmedEdit ? { editedText: trimmedEdit } : {}),
        status: 'approved',
        updatedAt: now(),
      }),
      { expectedStatuses: ['pending'], dbPath },
    )
    if (!claimRes.ok) {
      if (claimRes.reason === 'not_found') {
        return { ok: false, code: 'E_NOT_FOUND', error: `未找到审稿条目：${targetId}` }
      }
      const cur = claimRes.item
      if (cur && (cur.status === 'sent' || cur.status === 'approved')) {
        return {
          ok: true,
          idempotent: true,
          delivered: cur.status === 'sent',
          item: cur,
          learnedRules: [],
          pendingCount: countPending(listOutboxDb({ dbPath })),
        }
      }
      return {
        ok: false,
        code: 'E_OUTBOX_STATE',
        error: `当前状态为 ${cur?.status || 'unknown'}，无法审批放行`,
      }
    }

    const approvedItem = claimRes.item
    const finalText = approvedItem.editedText || approvedItem.draftText
    let delivered = false
    let queued = false
    let deliverError = ''
    if (deliverFn) {
      try {
        const res = await deliverFn({ ...approvedItem, finalText })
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

    if (queued) {
      // 严禁将状态覆写回 approved：若 deliverFn 期间 Connector 已 ack 成 sent/failed，必须原样保留。
      const latestItem = getOutboxItemDb(targetId, { dbPath }) || approvedItem
      const learnRes = learnFromApproval(latestItem, { rulesPath: learnedRulesFile, now })
      const latestItems = listOutboxDb({ dbPath })
      notify('approved', latestItem, latestItems)
      return {
        ok: true,
        idempotent: false,
        delivered: latestItem.status === 'sent',
        queued: true,
        item: latestItem,
        learnedRules: learnRes.learned || [],
        pendingCount: countPending(latestItems),
      }
    }

    if (delivered) {
      const sentRes = updateOutboxItemDb(
        targetId,
        (cur) => ({ ...cur, status: 'sent', sentAt: now(), updatedAt: now() }),
        { expectedStatuses: ['approved'], dbPath },
      )
      const latestItem = sentRes.item || getOutboxItemDb(targetId, { dbPath }) || approvedItem
      const learnRes = learnFromApproval(latestItem, { rulesPath: learnedRulesFile, now })
      const latestItems = listOutboxDb({ dbPath })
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

    // 仅在仍为 approved 时回退 pending，绝不覆盖已被 Connector ack 的 sent/failed 行。
    const revertRes = updateOutboxItemDb(
      targetId,
      (cur) => ({ ...cur, status: 'pending', updatedAt: now() }),
      { expectedStatuses: ['approved'], dbPath },
    )
    const latestItem = revertRes.item || getOutboxItemDb(targetId, { dbPath }) || approvedItem
    return {
      ok: false,
      code: 'E_DELIVER_FAILED',
      error: deliverError || '投递失败',
      delivered: false,
      item: latestItem,
      pendingCount: countPending(listOutboxDb({ dbPath })),
    }
  }

  function reject(id, { reason = '', tag = '' } = {}) {
    const targetId = String(id || '').trim()
    if (!targetId) return { ok: false, code: 'E_BAD_REQUEST', error: '缺少 outbox id' }
    const dbPath = resolvedDbPath()
    listOutboxDb({ legacyFile: file, dbPath })
    expirePendingOutboxDb(now(), { dbPath })
    const rejectReason = String(reason || tag || '').slice(0, 300)
    const res = updateOutboxItemDb(
      targetId,
      (cur) => ({ ...cur, status: 'rejected', rejectReason, updatedAt: now() }),
      { expectedStatuses: ['pending'], dbPath },
    )
    if (!res.ok) {
      if (res.reason === 'not_found') {
        return { ok: false, code: 'E_NOT_FOUND', error: `未找到审稿条目：${targetId}` }
      }
      if (res.item?.status === 'rejected') {
        return {
          ok: true,
          idempotent: true,
          item: res.item,
          learnedRules: [],
          pendingCount: countPending(listOutboxDb({ dbPath })),
        }
      }
      return {
        ok: false,
        code: 'E_OUTBOX_STATE',
        error: `当前状态为 ${res.item?.status || 'unknown'}，无法驳回`,
      }
    }
    const item = res.item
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
    const latestItems = listOutboxDb({ dbPath })
    notify('rejected', item, latestItems)
    return {
      ok: true,
      idempotent: false,
      item,
      learnedRules: learnRes.learned || [],
      pendingCount: countPending(latestItems),
    }
  }

  function batch({ action = 'reject', ids = null, platform = '', reason = '' } = {}) {
    const act = String(action || '').trim().toLowerCase()
    if (!['reject', 'expire', 'clear'].includes(act)) {
      return { ok: false, code: 'E_BAD_REQUEST', error: 'action 仅支持 reject / expire / clear' }
    }
    const dbPath = resolvedDbPath()
    const items = loadAndExpire()
    const idSet = Array.isArray(ids) && ids.length ? new Set(ids.map(String)) : null
    const plat = String(platform || '').trim().toLowerCase()
    let affected = 0

    if (act === 'clear') {
      // 保护 pending 与 approved（正在等待 Connector 拉取的外发任务绝不能被误删）
      affected = deleteOutboxItemsDb({ ids, platform, protectStatuses: ['pending', 'approved'], dbPath })
    } else {
      for (const x of items) {
        if (x.status !== 'pending') continue
        if (idSet && !idSet.has(x.id)) continue
        if (plat && String(x.platform || '').toLowerCase() !== plat) continue
        const rejectReason = act === 'reject' ? String(reason || '批量驳回').slice(0, 300) : x.rejectReason
        const upd = updateOutboxItemDb(
          x.id,
          (cur) => ({
            ...cur,
            status: act === 'reject' ? 'rejected' : 'expired',
            ...(act === 'reject' ? { rejectReason } : {}),
            updatedAt: now(),
          }),
          { expectedStatuses: ['pending'], dbPath },
        )
        if (!upd.ok) continue
        if (act === 'reject') {
          appendJsonl(rejectionsFile, {
            id: upd.item.id, at: now(), platform: upd.item.platform, targetId: upd.item.targetId,
            draftText: upd.item.draftText.slice(0, 300), reason: rejectReason,
          })
        }
        affected++
      }
    }
    const latestItems = listOutboxDb({ dbPath })
    if (affected > 0) notify(`batch:${act}`, null, latestItems)
    return { ok: true, action: act, affected, pendingCount: countPending(latestItems) }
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
