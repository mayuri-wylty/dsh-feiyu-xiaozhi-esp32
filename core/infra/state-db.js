// 统一本机状态存储（Node >= 24 原生 node:sqlite · WAL + busy_timeout + ACID 事务）。
//
// 收编此前散落在 ~/.feiyu-ai/ 下的多份高频写状态文件：
//   · schema_meta     : Schema 版本追踪（V5 目标 v2）
//   · kv_state        : mood / bond / taste_profile
//   · outbox_items    : 外发审稿队列（含 external_msg_id / retry_count / last_error）
//   · forage_items    : 夜间觅食宝贝匣
//   · journal_entries : dream / cowatch / fishbowl 手账卡片
//   · brain_events    : 大脑统一事件流 / 记忆索引（含 event_id 唯一索引 / actor / session_id）
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { dataPath } from '../lib/paths.mjs'
import { swallow } from './swallow.js'

const DB_CACHE = new Map()
const MIGRATED_KEYS = new Set()
const SCHEMA_VERSION = 2

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function tableColumns(db, table) {
  try {
    return new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((r) => String(r.name)))
  } catch (e) {
    swallow('state-db:table-info', e)
    return new Set()
  }
}

function ensureColumn(db, table, col, ddl) {
  const cols = tableColumns(db, table)
  if (cols.has(col)) return
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${ddl};`)
}

function runMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_meta (
      version INTEGER PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `)
  ensureColumn(db, 'brain_events', 'event_id', 'TEXT')
  ensureColumn(db, 'brain_events', 'actor', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(db, 'brain_events', 'session_id', "TEXT NOT NULL DEFAULT ''")
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_brain_events_event_id ON brain_events(event_id) WHERE event_id IS NOT NULL;`)

  ensureColumn(db, 'outbox_items', 'external_msg_id', "TEXT NOT NULL DEFAULT ''")
  ensureColumn(db, 'outbox_items', 'retry_count', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(db, 'outbox_items', 'last_error', "TEXT NOT NULL DEFAULT ''")

  db.prepare('INSERT OR IGNORE INTO schema_meta (version, applied_at) VALUES (?, ?)').run(SCHEMA_VERSION, new Date().toISOString())
}

function initSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS kv_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS outbox_items (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'pending',
      platform TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL DEFAULT 0,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_outbox_status_created ON outbox_items(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS forage_items (
      id TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL DEFAULT 0,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_forage_created ON forage_items(created_at DESC);

    CREATE TABLE IF NOT EXISTS journal_entries (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      day TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL DEFAULT 0,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_journal_kind_created ON journal_entries(kind, created_at DESC);

    CREATE TABLE IF NOT EXISTS brain_events (
      id TEXT PRIMARY KEY,
      stream TEXT NOT NULL DEFAULT 'events',
      platform TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT '',
      ts INTEGER NOT NULL DEFAULT 0,
      payload TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_brain_events_stream_ts ON brain_events(stream, ts DESC);
    CREATE INDEX IF NOT EXISTS idx_brain_events_platform_ts ON brain_events(platform, ts DESC);
  `)
  runMigrations(db)
}

/**
 * 存储边界契约（V5 冻结）：
 * - sqlite: 跨进程共享状态、可修改队列、记忆索引与统一事件流；
 * - appendOnlyJsonl: 仅限跨语言单向管道（wechat_tail_pipe 待 N40 移除）与只追加审计归档。
 */
export const STORAGE_BOUNDARY_POLICY = Object.freeze({
  sqlite: Object.freeze(['kv_state', 'outbox_items', 'forage_items', 'journal_entries', 'brain_events']),
  appendOnlyJsonl: Object.freeze(['wechat_tail_pipe', 'raw_audit_archive']),
})

export function resolveStateDbPath(customDbPath) {
  if (customDbPath && typeof customDbPath === 'string') return path.resolve(customDbPath)
  return path.resolve(dataPath('feiyu-state.sqlite'))
}

export function getStateDb(customDbPath) {
  const dbPath = resolveStateDbPath(customDbPath)
  const cached = DB_CACHE.get(dbPath)
  if (cached) {
    if (fs.existsSync(dbPath)) return cached
    try { cached.close() } catch (e) { swallow('state-db:close-stale', e) }
    DB_CACHE.delete(dbPath)
  }
  ensureDir(path.dirname(dbPath))
  const db = new DatabaseSync(dbPath)
  initSchema(db)
  DB_CACHE.set(dbPath, db)
  return db
}

export function getSchemaVersion(customDbPath) {
  const db = getStateDb(customDbPath)
  const row = db.prepare('SELECT MAX(version) AS v FROM schema_meta').get()
  return Number(row?.v || 0)
}

export function closeAllStateDbs() {
  for (const [, db] of DB_CACHE) {
    try { db.close() } catch (e) { swallow('state-db:close-all', e) }
  }
  DB_CACHE.clear()
  MIGRATED_KEYS.clear()
}

function readLegacyJson(file) {
  if (!file) return null
  try {
    if (!fs.existsSync(file)) return null
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').trim()
    if (!raw) return null
    return JSON.parse(raw)
  } catch (e) {
    swallow('state-db:read-legacy-json', e)
    return null
  }
}

function readLegacyJsonl(file) {
  if (!file) return []
  try {
    if (!fs.existsSync(file)) return []
    const lines = fs.readFileSync(file, 'utf8').split('\n')
    const out = []
    for (const line of lines) {
      const s = line.trim()
      if (!s) continue
      try {
        const obj = JSON.parse(s)
        if (obj && typeof obj === 'object') out.push(obj)
      } catch (e) { swallow('state-db:read-legacy-jsonl-line', e) }
    }
    return out
  } catch (e) {
    swallow('state-db:read-legacy-jsonl', e)
    return []
  }
}

function parseJsonRows(rows, scope) {
  const out = []
  for (const r of rows) {
    try { out.push(JSON.parse(r.payload)) } catch (e) { swallow(scope, e) }
  }
  return out
}

/** 原子读写键值状态（mood / bond / taste_profile 等）。 */
export function readKvState(key, fallback = null, { legacyFile = null, dbPath = null } = {}) {
  try {
    const db = getStateDb(dbPath)
    const row = db.prepare('SELECT value FROM kv_state WHERE key = ?').get(String(key))
    if (row && typeof row.value === 'string') return JSON.parse(row.value)
    const migKey = `${resolveStateDbPath(dbPath)}::kv::${key}`
    if (legacyFile && !MIGRATED_KEYS.has(migKey)) {
      MIGRATED_KEYS.add(migKey)
      const legacy = readLegacyJson(legacyFile)
      if (legacy !== null) {
        writeKvState(key, legacy, { dbPath })
        return legacy
      }
    }
    return fallback
  } catch (e) {
    swallow('state-db:read-kv', e)
    return readLegacyJson(legacyFile) ?? fallback
  }
}

export function writeKvState(key, value, { dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  const now = new Date().toISOString()
  db.prepare(`
    INSERT INTO kv_state (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(String(key), JSON.stringify(value), now)
  return value
}

/** 外发审稿队列（outbox_items）事务读写。 */
export function listOutboxDb({ legacyFile = null, dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  let rows = db.prepare('SELECT payload FROM outbox_items ORDER BY created_at ASC').all()
  const migKey = `${resolveStateDbPath(dbPath)}::outbox`
  if (!rows.length && legacyFile && !MIGRATED_KEYS.has(migKey)) {
    MIGRATED_KEYS.add(migKey)
    const legacy = readLegacyJsonl(legacyFile).filter((x) => x && x.id)
    if (legacy.length) {
      replaceOutboxDb(legacy, { dbPath })
      rows = db.prepare('SELECT payload FROM outbox_items ORDER BY created_at ASC').all()
    }
  }
  return parseJsonRows(rows, 'state-db:parse-outbox')
}

export function replaceOutboxDb(items, { dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec('DELETE FROM outbox_items')
    const ins = db.prepare(`
      INSERT OR REPLACE INTO outbox_items (id, status, platform, created_at, updated_at, external_msg_id, retry_count, last_error, payload)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    for (const it of items) {
      if (!it || !it.id) continue
      const createdAt = parseEventTs({ ts: it.createdAt }, 0)
      const updatedAt = parseEventTs({ ts: it.updatedAt }, createdAt)
      const extMsgId = String(it.external_msg_id ?? it.externalMsgId ?? '')
      const retryCount = Math.max(0, Number(it.retry_count ?? it.retryCount ?? 0) || 0)
      const lastError = String(it.last_error ?? it.lastError ?? '')
      ins.run(String(it.id), String(it.status || 'pending'), String(it.platform || ''), createdAt, updatedAt, extMsgId, retryCount, lastError, JSON.stringify(it))
    }
    db.exec('COMMIT')
  } catch (e) {
    try { db.exec('ROLLBACK') } catch (rbErr) { swallow('state-db:rollback-outbox', rbErr) }
    throw e
  }
}

/** 仅拉取已审批（status='approved'）的外发任务供 Connector 执行。 */
export function claimApprovedOutbox(platform, limit = 5, { dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  const lim = Math.max(1, Math.min(20, Math.trunc(Number(limit) || 5)))
  const plat = String(platform || '').trim()
  const rows = plat
    ? db.prepare(`SELECT id, status, platform, external_msg_id, retry_count, last_error, payload FROM outbox_items WHERE status = 'approved' AND platform = ? ORDER BY created_at ASC LIMIT ?`).all(plat, lim)
    : db.prepare(`SELECT id, status, platform, external_msg_id, retry_count, last_error, payload FROM outbox_items WHERE status = 'approved' ORDER BY created_at ASC LIMIT ?`).all(lim)
  const out = []
  for (const r of rows) {
    let payload = {}
    try { payload = JSON.parse(r.payload) || {} } catch (e) { swallow('state-db:claim-outbox-parse', e) }
    out.push({
      ...payload,
      id: String(r.id),
      status: String(r.status),
      platform: String(r.platform),
      external_msg_id: String(r.external_msg_id || ''),
      retry_count: Number(r.retry_count || 0),
      last_error: String(r.last_error || ''),
    })
  }
  return out
}

/** Connector 回执更新：成功置 sent，失败递增 retry_count 并记录 last_error。 */
export function ackOutboxItem(id, result = {}, { dbPath = null } = {}) {
  const targetId = String(id || '').trim()
  if (!targetId) return { ok: false, error: 'missing_id' }
  const db = getStateDb(dbPath)
  const row = db.prepare('SELECT status, external_msg_id, retry_count, last_error, payload FROM outbox_items WHERE id = ?').get(targetId)
  if (!row) return { ok: false, error: 'not_found' }
  let payload = {}
  try { payload = JSON.parse(row.payload) || {} } catch (e) { swallow('state-db:ack-outbox-parse', e) }
  const nowMs = Date.now()
  if (result.ok) {
    const extMsgId = String(result.external_msg_id ?? result.externalMsgId ?? row.external_msg_id ?? '')
    const nextPayload = { ...payload, status: 'sent', sentAt: nowMs, updatedAt: nowMs, externalMsgId: extMsgId, lastError: '' }
    db.prepare('UPDATE outbox_items SET status = ?, external_msg_id = ?, last_error = ?, updated_at = ?, payload = ? WHERE id = ?')
      .run('sent', extMsgId, '', nowMs, JSON.stringify(nextPayload), targetId)
    return { ok: true, id: targetId, status: 'sent', external_msg_id: extMsgId, retry_count: Number(row.retry_count || 0), last_error: '' }
  }
  const nextRetry = Number(row.retry_count || 0) + 1
  const errMsg = String(result.error ?? 'send_failed').slice(0, 500)
  const nextPayload = { ...payload, retryCount: nextRetry, lastError: errMsg, updatedAt: nowMs }
  db.prepare('UPDATE outbox_items SET retry_count = ?, last_error = ?, updated_at = ?, payload = ? WHERE id = ?')
    .run(nextRetry, errMsg, nowMs, JSON.stringify(nextPayload), targetId)
  return { ok: true, id: targetId, status: String(row.status), external_msg_id: String(row.external_msg_id || ''), retry_count: nextRetry, last_error: errMsg }
}

/** 夜间觅食宝贝匣（forage_items）事务读写。 */
export function listForageDb({ legacyFile = null, dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  let rows = db.prepare('SELECT payload FROM forage_items ORDER BY created_at DESC').all()
  const migKey = `${resolveStateDbPath(dbPath)}::forage`
  if (!rows.length && legacyFile && !MIGRATED_KEYS.has(migKey)) {
    MIGRATED_KEYS.add(migKey)
    const legacy = readLegacyJsonl(legacyFile).filter((x) => x && x.id)
    if (legacy.length) {
      replaceForageDb(legacy, { dbPath })
      rows = db.prepare('SELECT payload FROM forage_items ORDER BY created_at DESC').all()
    }
  }
  return parseJsonRows(rows, 'state-db:parse-forage')
}

export function replaceForageDb(items, { dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec('DELETE FROM forage_items')
    const ins = db.prepare('INSERT OR REPLACE INTO forage_items (id, created_at, payload) VALUES (?, ?, ?)')
    for (const it of items) {
      if (!it || !it.id) continue
      const createdAt = parseEventTs({ ts: it.createdAt }, 0)
      ins.run(String(it.id), createdAt, JSON.stringify(it))
    }
    db.exec('COMMIT')
  } catch (e) {
    try { db.exec('ROLLBACK') } catch (rbErr) { swallow('state-db:rollback-forage', rbErr) }
    throw e
  }
}

/** 统一手账条目（dream / cowatch / fishbowl）事务读写。 */
export function listJournalDb(kind, { legacyFile = null, dbPath = null, limit = 120 } = {}) {
  const db = getStateDb(dbPath)
  const k = String(kind || 'dream')
  let rows = db.prepare('SELECT payload FROM journal_entries WHERE kind = ? ORDER BY created_at DESC LIMIT ?').all(k, Math.max(1, Number(limit) || 120))
  const migKey = `${resolveStateDbPath(dbPath)}::journal::${k}`
  if (!rows.length && legacyFile && !MIGRATED_KEYS.has(migKey)) {
    const legacy = readLegacyJsonl(legacyFile)
    if (!legacy.length) {
      MIGRATED_KEYS.add(migKey)
    } else {
      db.exec('BEGIN IMMEDIATE')
      try {
        const ins = db.prepare('INSERT OR REPLACE INTO journal_entries (id, kind, day, created_at, payload) VALUES (?, ?, ?, ?, ?)')
        legacy.forEach((it, idx) => {
          const id = String(it.id || `${k}-${idx}-${Date.now()}`)
          const day = String(it.day || (it.at ? String(it.at).slice(0, 10) : ''))
          ins.run(id, k, day, parseEventTs(it, idx), JSON.stringify(it))
        })
        db.exec('COMMIT')
        MIGRATED_KEYS.add(migKey)
      } catch (err) {
        try { db.exec('ROLLBACK') } catch (rbErr) { swallow('state-db:rollback', rbErr) }
        swallow('state-db:migrate-journal', err)
      }
      rows = db.prepare('SELECT payload FROM journal_entries WHERE kind = ? ORDER BY created_at DESC LIMIT ?').all(k, Math.max(1, Number(limit) || 120))
    }
  }
  return parseJsonRows(rows, 'state-db:parse-journal')
}

export function appendJournalDb(kind, entry, { dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  const k = String(kind || 'dream')
  const id = String(entry?.id || `${k}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  const day = String(entry?.day || (entry?.at ? String(entry.at).slice(0, 10) : new Date().toLocaleDateString('sv-SE')))
  const ts = parseEventTs(entry, Date.now())
  db.prepare('INSERT OR REPLACE INTO journal_entries (id, kind, day, created_at, payload) VALUES (?, ?, ?, ?, ?)')
    .run(id, k, day, ts, JSON.stringify(entry))
  return entry
}

function parseEventTs(ev, fallback = Date.now()) {
  const raw = ev?.ts ?? ev?.createdAt ?? ev?.at ?? ev?.time
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string' && raw.trim()) {
    const n = Number(raw)
    if (Number.isFinite(n)) return n
    const parsed = Date.parse(raw)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

function extractBrainEventFields(ev, fallbackId) {
  const id = String(ev?.id || ev?.ev || fallbackId)
  const platform = String(ev?.platform || ev?.where?.platform || ev?.src?.platform || ev?.source || '')
  const kind = String(ev?.kind || ev?.act || ev?.type || '')
  return { id, platform, kind }
}

/** 统一大脑事件流（brain_events）幂等写入（覆盖式）。 */
export function appendBrainEventDb(stream, event, { dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  const s = String(stream || 'events')
  const ts = parseEventTs(event, Date.now())
  const { id, platform, kind } = extractBrainEventFields(event, `${s}-${ts}-${Math.random().toString(36).slice(2, 8)}`)
  db.prepare('INSERT OR REPLACE INTO brain_events (id, stream, platform, kind, ts, payload) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, s, platform, kind, ts, JSON.stringify(event))
  return { ...event, id, ts }
}

/** 幂等入站事件写入（基于 event_id 唯一索引去重，供 Local Connector Protocol 使用）。 */
export function insertBrainEventIdempotent(ev, { dbPath = null, stream = 'inbox' } = {}) {
  const db = getStateDb(dbPath)
  const s = String(stream || 'inbox')
  const ts = parseEventTs(ev, Date.now())
  const eventIdRaw = ev?.event_id ?? ev?.eventId ?? ev?.id ?? ev?.ev ?? null
  const eventId = eventIdRaw !== null && String(eventIdRaw).trim() ? String(eventIdRaw).trim() : null
  const { id, platform, kind } = extractBrainEventFields(ev, `${s}-${ts}-${Math.random().toString(36).slice(2, 8)}`)
  const rowId = eventId || id
  const actor = String(ev?.actor ?? ev?.sender?.id ?? ev?.sender?.name ?? ev?.sender ?? '')
  const sessionId = String(ev?.session_id ?? ev?.sessionId ?? ev?.chatId ?? ev?.where?.chat ?? '')
  const res = db.prepare(`
    INSERT OR IGNORE INTO brain_events (id, stream, platform, kind, ts, event_id, actor, session_id, payload)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(rowId, s, platform, kind, ts, eventId, actor, sessionId, JSON.stringify({ ...ev, id: rowId, event_id: eventId, ts }))
  const inserted = Number(res?.changes || 0) > 0
  return { ok: true, deduplicated: !inserted, id: rowId, event_id: eventId, ts }
}

/** 读取大脑事件流（支持单次历史 JSONL 透明迁移、平台与时间游标过滤）。 */
export function listBrainEventsDb(stream = 'events', { legacyFile = null, dbPath = null, limit = 200, sinceTs = 0, platform = '' } = {}) {
  const db = getStateDb(dbPath)
  const s = String(stream || 'events')
  const migKey = `${resolveStateDbPath(dbPath)}::brain_events::${s}`
  const existing = db.prepare('SELECT COUNT(1) AS cnt FROM brain_events WHERE stream = ?').get(s)
  if ((!existing || Number(existing.cnt) === 0) && legacyFile && !MIGRATED_KEYS.has(migKey)) {
    const legacy = readLegacyJsonl(legacyFile)
    if (!legacy.length) {
      MIGRATED_KEYS.add(migKey)
    } else {
      db.exec('BEGIN IMMEDIATE')
      try {
        const ins = db.prepare('INSERT OR REPLACE INTO brain_events (id, stream, platform, kind, ts, payload) VALUES (?, ?, ?, ?, ?, ?)')
        legacy.forEach((ev, idx) => {
          const ts = parseEventTs(ev, idx)
          const { id, platform: plat, kind } = extractBrainEventFields(ev, `${s}-legacy-${idx}-${ts}`)
          ins.run(id, s, plat, kind, ts, JSON.stringify(ev))
        })
        db.exec('COMMIT')
        MIGRATED_KEYS.add(migKey)
      } catch (err) {
        try { db.exec('ROLLBACK') } catch (rbErr) { swallow('state-db:rollback', rbErr) }
        swallow('state-db:migrate-brain-events', err)
      }
    }
  }
  const safeLimit = Math.max(1, Math.min(Number(limit) || 200, 5000))
  const safeSince = Number(sinceTs) || 0
  const rows = platform
    ? db.prepare('SELECT payload FROM brain_events WHERE stream = ? AND platform = ? AND ts >= ? ORDER BY ts DESC LIMIT ?').all(s, String(platform), safeSince, safeLimit)
    : db.prepare('SELECT payload FROM brain_events WHERE stream = ? AND ts >= ? ORDER BY ts DESC LIMIT ?').all(s, safeSince, safeLimit)
  return parseJsonRows(rows, 'state-db:parse-brain-events')
}

export function countBrainEventsDb(stream = 'events', { dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  const row = db.prepare('SELECT COUNT(1) AS cnt FROM brain_events WHERE stream = ?').get(String(stream || 'events'))
  return Number(row?.cnt || 0)
}
