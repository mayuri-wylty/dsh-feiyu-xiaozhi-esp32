// core/infra/state-db-outbox.js —— outbox_items 单行原子队列原语、租约锁与毒丸熔断（Schema v3）
//
// 从 state-db.js 拆分出来，保证单文件远低于 500 行门禁且 0 空 catch。
// 写入语义：
//   - 业务操作一律走单行原子 INSERT / UPDATE（带状态前置条件），严禁全表 DELETE 覆写。
//   - claimApprovedOutbox 在 BEGIN IMMEDIATE 事务内原子写入 leased_until 租约。
//   - ackOutboxItem 失败按指数退避设置 next_retry_at，retry_count >= maxRetries 自动熔断为 failed。
import {
  getStateDb,
  resolveStateDbPath,
  hasMigratedKey,
  markMigratedKey,
  readLegacyJsonl,
  parseEventTs,
  parseJsonRows,
} from './state-db.js'
import { swallow } from './swallow.js'

export const DEFAULT_LEASE_MS = 30_000
export const DEFAULT_MAX_RETRIES = 3
export const DEFAULT_RETRY_BACKOFF_MS = Object.freeze([30_000, 120_000, 600_000])

const OUTBOX_COLS = 'id, status, platform, created_at, updated_at, external_msg_id, retry_count, last_error, leased_until, next_retry_at, payload'

function rollbackQuietly(db, scope) {
  try { db.exec('ROLLBACK') } catch (rbErr) { swallow(scope, rbErr) }
}

/** 解析 payload 并以 SQL 列为权威合并（防止旧快照覆盖 Connector ack 回写列）。 */
function hydrateOutboxRow(row) {
  let payload = {}
  try { payload = JSON.parse(row.payload) || {} } catch (e) { swallow('state-db:outbox-parse', e) }
  const status = String(row.status)
  const extMsgId = String(row.external_msg_id || '')
  const retryCount = Number(row.retry_count || 0)
  const lastError = String(row.last_error || '')
  const leasedUntil = Number(row.leased_until || 0)
  const nextRetryAt = Number(row.next_retry_at || 0)
  return {
    ...payload,
    id: String(row.id),
    status,
    platform: String(row.platform),
    external_msg_id: extMsgId,
    externalMsgId: extMsgId,
    retry_count: retryCount,
    retryCount,
    last_error: lastError,
    lastError,
    leased_until: leasedUntil,
    leasedUntil,
    next_retry_at: nextRetryAt,
    nextRetryAt,
    updatedAt: Number(row.updated_at || payload.updatedAt || 0),
  }
}

function outboxColumnsFromItem(it) {
  const createdAt = parseEventTs({ ts: it.createdAt }, 0)
  const updatedAt = parseEventTs({ ts: it.updatedAt }, createdAt)
  const extMsgId = String(it.external_msg_id ?? it.externalMsgId ?? '')
  const retryCount = Math.max(0, Number(it.retry_count ?? it.retryCount ?? 0) || 0)
  const lastError = String(it.last_error ?? it.lastError ?? '')
  const leasedUntil = Math.max(0, Number(it.leased_until ?? it.leasedUntil ?? 0) || 0)
  const nextRetryAt = Math.max(0, Number(it.next_retry_at ?? it.nextRetryAt ?? 0) || 0)
  return {
    id: String(it.id),
    status: String(it.status || 'pending'),
    platform: String(it.platform || ''),
    createdAt,
    updatedAt,
    extMsgId,
    retryCount,
    lastError,
    leasedUntil,
    nextRetryAt,
  }
}

/** 外发审稿队列（outbox_items）列表查询（含一次性历史 JSONL 迁移）。 */
export function listOutboxDb({ legacyFile = null, dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  let rows = db.prepare(`SELECT ${OUTBOX_COLS} FROM outbox_items ORDER BY created_at ASC`).all()
  const migKey = `${resolveStateDbPath(dbPath)}::outbox`
  if (!rows.length && legacyFile && !hasMigratedKey(migKey)) {
    markMigratedKey(migKey)
    const legacy = readLegacyJsonl(legacyFile).filter((x) => x && x.id)
    if (legacy.length) {
      replaceOutboxDb(legacy, { dbPath })
      rows = db.prepare(`SELECT ${OUTBOX_COLS} FROM outbox_items ORDER BY created_at ASC`).all()
    }
  }
  const out = []
  for (const r of rows) out.push(hydrateOutboxRow(r))
  return out
}

/** 全量替换（仅限历史 JSONL 首次迁移与测试种子构造；业务运行期严禁调用）。 */
export function replaceOutboxDb(items, { dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec('DELETE FROM outbox_items')
    const ins = db.prepare(`
      INSERT OR REPLACE INTO outbox_items (
        id, status, platform, created_at, updated_at,
        external_msg_id, retry_count, last_error, leased_until, next_retry_at, payload
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    for (const it of items) {
      if (!it || !it.id) continue
      const c = outboxColumnsFromItem(it)
      ins.run(c.id, c.status, c.platform, c.createdAt, c.updatedAt, c.extMsgId, c.retryCount, c.lastError, c.leasedUntil, c.nextRetryAt, JSON.stringify(it))
    }
    db.exec('COMMIT')
  } catch (e) {
    rollbackQuietly(db, 'state-db:rollback-outbox')
    throw e
  }
}

/** 单行原子插入新草稿。 */
export function insertOutboxItemDb(item, { dbPath = null } = {}) {
  if (!item || !item.id) throw new Error('outbox item 缺少 id')
  const db = getStateDb(dbPath)
  const c = outboxColumnsFromItem(item)
  db.prepare(`
    INSERT OR REPLACE INTO outbox_items (
      id, status, platform, created_at, updated_at,
      external_msg_id, retry_count, last_error, leased_until, next_retry_at, payload
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(c.id, c.status, c.platform, c.createdAt, c.updatedAt, c.extMsgId, c.retryCount, c.lastError, 0, 0, JSON.stringify(item))
  return item
}

/** 按 id 单行查询（SQL 列权威合并）。 */
export function getOutboxItemDb(id, { dbPath = null } = {}) {
  const targetId = String(id || '').trim()
  if (!targetId) return null
  const db = getStateDb(dbPath)
  const row = db.prepare(`SELECT ${OUTBOX_COLS} FROM outbox_items WHERE id = ?`).get(targetId)
  return row ? hydrateOutboxRow(row) : null
}

/** 在 BEGIN IMMEDIATE 事务内执行单行 CAS 原子更新。 */
export function updateOutboxItemDb(id, mutator, { expectedStatuses = null, dbPath = null } = {}) {
  const targetId = String(id || '').trim()
  if (!targetId) return { ok: false, reason: 'missing_id' }
  const db = getStateDb(dbPath)
  db.exec('BEGIN IMMEDIATE')
  try {
    const row = db.prepare(`SELECT ${OUTBOX_COLS} FROM outbox_items WHERE id = ?`).get(targetId)
    if (!row) {
      db.exec('COMMIT')
      return { ok: false, reason: 'not_found' }
    }
    const cur = hydrateOutboxRow(row)
    if (Array.isArray(expectedStatuses) && !expectedStatuses.includes(cur.status)) {
      db.exec('COMMIT')
      return { ok: false, reason: 'status_mismatch', item: cur }
    }
    const next = mutator(cur)
    if (!next || typeof next !== 'object') {
      db.exec('COMMIT')
      return { ok: true, unchanged: true, item: cur }
    }
    const merged = { ...cur, ...next, id: targetId }
    const c = outboxColumnsFromItem(merged)
    db.prepare(`
      UPDATE outbox_items
      SET status = ?, platform = ?, updated_at = ?, external_msg_id = ?, retry_count = ?, last_error = ?, leased_until = ?, next_retry_at = ?, payload = ?
      WHERE id = ?
    `).run(c.status, c.platform, c.updatedAt, c.extMsgId, c.retryCount, c.lastError, c.leasedUntil, c.nextRetryAt, JSON.stringify(merged), targetId)
    db.exec('COMMIT')
    return { ok: true, item: hydrateOutboxRow({
      id: targetId,
      status: c.status,
      platform: c.platform,
      created_at: c.createdAt,
      updated_at: c.updatedAt,
      external_msg_id: c.extMsgId,
      retry_count: c.retryCount,
      last_error: c.lastError,
      leased_until: c.leasedUntil,
      next_retry_at: c.nextRetryAt,
      payload: JSON.stringify(merged),
    }) }
  } catch (e) {
    rollbackQuietly(db, 'state-db:rollback-update-outbox')
    throw e
  }
}

/** 仅扫描并过期 status='pending' 且已过 expiresAt 的行，绝不触碰其他状态。 */
export function expirePendingOutboxDb(nowMs = Date.now(), { dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  const t = Number(nowMs) || Date.now()
  let expired = 0
  db.exec('BEGIN IMMEDIATE')
  try {
    const rows = db.prepare(`SELECT ${OUTBOX_COLS} FROM outbox_items WHERE status = 'pending'`).all()
    const upd = db.prepare(`UPDATE outbox_items SET status = 'expired', updated_at = ?, payload = ? WHERE id = ? AND status = 'pending'`)
    for (const r of rows) {
      const cur = hydrateOutboxRow(r)
      const exp = Number(cur.expiresAt || 0)
      if (exp > 0 && t >= exp) {
        const next = { ...cur, status: 'expired', updatedAt: t }
        const res = upd.run(t, JSON.stringify(next), cur.id)
        expired += Number(res?.changes || 0)
      }
    }
    db.exec('COMMIT')
    return expired
  } catch (e) {
    rollbackQuietly(db, 'state-db:rollback-expire-outbox')
    throw e
  }
}

/** 按条件清理非受保护终态行（默认保护 pending 与 approved 待派发队列项）。 */
export function deleteOutboxItemsDb({ ids = null, platform = '', protectStatuses = ['pending', 'approved'], dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  const prot = Array.isArray(protectStatuses) ? protectStatuses.map(String) : ['pending', 'approved']
  const idList = Array.isArray(ids) && ids.length ? ids.map(String) : null
  const plat = String(platform || '').trim().toLowerCase()
  const where = []
  const params = []
  if (prot.length) {
    where.push(`status NOT IN (${prot.map(() => '?').join(', ')})`)
    params.push(...prot)
  }
  if (idList) {
    where.push(`id IN (${idList.map(() => '?').join(', ')})`)
    params.push(...idList)
  }
  if (plat) {
    where.push('LOWER(platform) = ?')
    params.push(plat)
  }
  const sql = `DELETE FROM outbox_items${where.length ? ' WHERE ' + where.join(' AND ') : ''}`
  db.exec('BEGIN IMMEDIATE')
  try {
    const res = db.prepare(sql).run(...params)
    db.exec('COMMIT')
    return Number(res?.changes || 0)
  } catch (e) {
    rollbackQuietly(db, 'state-db:rollback-delete-outbox')
    throw e
  }
}

/** 队列上限裁剪：仅优先删除最旧的非 pending/approved 终态行，绝不全表 DELETE。 */
export function trimOutboxItemsDb(maxItems = 500, { dbPath = null } = {}) {
  const max = Math.max(1, Math.trunc(Number(maxItems) || 500))
  const db = getStateDb(dbPath)
  db.exec('BEGIN IMMEDIATE')
  try {
    const row = db.prepare('SELECT COUNT(1) AS cnt FROM outbox_items').get()
    const overflow = Number(row?.cnt || 0) - max
    if (overflow <= 0) {
      db.exec('COMMIT')
      return 0
    }
    const victims = db.prepare(`
      SELECT id FROM outbox_items
      WHERE status NOT IN ('pending', 'approved')
      ORDER BY created_at ASC
      LIMIT ?
    `).all(overflow)
    const del = db.prepare('DELETE FROM outbox_items WHERE id = ?')
    let deleted = 0
    for (const v of victims) {
      deleted += Number(del.run(String(v.id))?.changes || 0)
    }
    db.exec('COMMIT')
    return deleted
  } catch (e) {
    rollbackQuietly(db, 'state-db:rollback-trim-outbox')
    throw e
  }
}

/** 仅认领已审批（approved）、未在租约中且已过退避期的外发任务，并原子加租约。 */
export function claimApprovedOutbox(platform, limit = 5, { dbPath = null, now = Date.now(), leaseMs = DEFAULT_LEASE_MS } = {}) {
  const db = getStateDb(dbPath)
  const lim = Math.max(1, Math.min(20, Math.trunc(Number(limit) || 5)))
  const plat = String(platform || '').trim()
  const nowMs = Number(now) || Date.now()
  const leasedUntil = nowMs + Math.max(1000, Number(leaseMs) || DEFAULT_LEASE_MS)
  db.exec('BEGIN IMMEDIATE')
  try {
    const rows = plat
      ? db.prepare(`
          SELECT ${OUTBOX_COLS} FROM outbox_items
          WHERE status = 'approved' AND platform = ? AND leased_until <= ? AND next_retry_at <= ?
          ORDER BY created_at ASC LIMIT ?
        `).all(plat, nowMs, nowMs, lim)
      : db.prepare(`
          SELECT ${OUTBOX_COLS} FROM outbox_items
          WHERE status = 'approved' AND leased_until <= ? AND next_retry_at <= ?
          ORDER BY created_at ASC LIMIT ?
        `).all(nowMs, nowMs, lim)
    const upd = db.prepare(`
      UPDATE outbox_items
      SET leased_until = ?, updated_at = ?, payload = ?
      WHERE id = ? AND status = 'approved'
    `)
    const out = []
    for (const r of rows) {
      const cur = hydrateOutboxRow(r)
      const next = { ...cur, leased_until: leasedUntil, leasedUntil, updatedAt: nowMs }
      const res = upd.run(leasedUntil, nowMs, JSON.stringify(next), cur.id)
      if (Number(res?.changes || 0) > 0) out.push(next)
    }
    db.exec('COMMIT')
    return out
  } catch (e) {
    rollbackQuietly(db, 'state-db:rollback-claim-outbox')
    throw e
  }
}

/** Connector 回执：成功置 sent；失败按指数退避延后，达 maxRetries 自动熔断为 failed。 */
export function ackOutboxItem(id, result = {}, {
  dbPath = null,
  now = Date.now(),
  maxRetries = DEFAULT_MAX_RETRIES,
  backoffMs = DEFAULT_RETRY_BACKOFF_MS,
} = {}) {
  const targetId = String(id || '').trim()
  if (!targetId) return { ok: false, error: 'missing_id' }
  const db = getStateDb(dbPath)
  const nowMs = Number(now) || Date.now()
  const maxR = Math.max(1, Math.trunc(Number(maxRetries) || DEFAULT_MAX_RETRIES))
  const schedule = Array.isArray(backoffMs) && backoffMs.length ? backoffMs : DEFAULT_RETRY_BACKOFF_MS
  db.exec('BEGIN IMMEDIATE')
  try {
    const row = db.prepare(`SELECT ${OUTBOX_COLS} FROM outbox_items WHERE id = ?`).get(targetId)
    if (!row) {
      db.exec('COMMIT')
      return { ok: false, error: 'not_found' }
    }
    const cur = hydrateOutboxRow(row)
    if (result.ok) {
      const extMsgId = String(result.external_msg_id ?? result.externalMsgId ?? row.external_msg_id ?? '')
      const nextPayload = {
        ...cur,
        status: 'sent',
        sentAt: nowMs,
        updatedAt: nowMs,
        external_msg_id: extMsgId,
        externalMsgId: extMsgId,
        last_error: '',
        lastError: '',
        leased_until: 0,
        leasedUntil: 0,
        next_retry_at: 0,
        nextRetryAt: 0,
      }
      db.prepare(`
        UPDATE outbox_items
        SET status = 'sent', external_msg_id = ?, last_error = '', leased_until = 0, next_retry_at = 0, updated_at = ?, payload = ?
        WHERE id = ?
      `).run(extMsgId, nowMs, JSON.stringify(nextPayload), targetId)
      db.exec('COMMIT')
      return {
        ok: true,
        id: targetId,
        status: 'sent',
        external_msg_id: extMsgId,
        retry_count: Number(row.retry_count || 0),
        last_error: '',
        next_retry_at: 0,
        dead_letter: false,
      }
    }
    const nextRetry = Number(row.retry_count || 0) + 1
    const errMsg = String(result.error ?? 'send_failed').slice(0, 500)
    const deadLetter = nextRetry >= maxR
    const nextStatus = deadLetter ? 'failed' : String(row.status)
    const delay = deadLetter ? 0 : Number(schedule[Math.min(nextRetry - 1, schedule.length - 1)] ?? 30_000)
    const nextRetryAt = deadLetter ? 0 : nowMs + delay
    const nextPayload = {
      ...cur,
      status: nextStatus,
      retry_count: nextRetry,
      retryCount: nextRetry,
      last_error: errMsg,
      lastError: errMsg,
      leased_until: 0,
      leasedUntil: 0,
      next_retry_at: nextRetryAt,
      nextRetryAt,
      updatedAt: nowMs,
    }
    db.prepare(`
      UPDATE outbox_items
      SET status = ?, retry_count = ?, last_error = ?, leased_until = 0, next_retry_at = ?, updated_at = ?, payload = ?
      WHERE id = ?
    `).run(nextStatus, nextRetry, errMsg, nextRetryAt, nowMs, JSON.stringify(nextPayload), targetId)
    db.exec('COMMIT')
    return {
      ok: true,
      id: targetId,
      status: nextStatus,
      external_msg_id: String(row.external_msg_id || ''),
      retry_count: nextRetry,
      last_error: errMsg,
      next_retry_at: nextRetryAt,
      dead_letter: deadLetter,
    }
  } catch (e) {
    rollbackQuietly(db, 'state-db:rollback-ack-outbox')
    throw e
  }
}

// 兼容：避免未使用的 parseJsonRows 警示，保留导入路径稳定
void parseJsonRows
