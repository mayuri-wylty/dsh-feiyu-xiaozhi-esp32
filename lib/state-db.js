// 统一本机状态存储（Node >= 24 原生 node:sqlite · WAL + busy_timeout + ACID 事务）。
//
// 收编此前散落在 ~/.feiyu-ai/ 下的多份高频写状态文件：
//   · kv_state        : mood / bond / taste_profile
//   · outbox_items    : 外发审稿队列
//   · forage_items    : 夜间觅食宝贝匣
//   · journal_entries : dream / cowatch / fishbowl 手账卡片
//
// 兼容策略：
//   1) 受 FEIYU_DATA_DIR 隔离（按 dbPath 缓存连接，测试切目录互不污染）；
//   2) 首次读取若表内无记录且存在历史 JSON/JSONL 文件，自动一次性透明迁移进 SQLite；
//   3) 彻底消除 Windows NTFS 下 fs.renameSync 并发 EPERM/EBUSY 与非原子覆盖风险。
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { dataPath } from '../tools/lib/paths.mjs'

const DB_CACHE = new Map()
const MIGRATED_KEYS = new Set()

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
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
  `)
}

export function resolveStateDbPath(customDbPath) {
  if (customDbPath && typeof customDbPath === 'string') return path.resolve(customDbPath)
  return path.resolve(dataPath('feiyu-state.sqlite'))
}

export function getStateDb(customDbPath) {
  const dbPath = resolveStateDbPath(customDbPath)
  const cached = DB_CACHE.get(dbPath)
  if (cached) {
    // 测试可能删掉临时目录后重建，若文件已被删则重开连接
    if (fs.existsSync(dbPath)) return cached
    try { cached.close() } catch {}
    DB_CACHE.delete(dbPath)
  }
  ensureDir(path.dirname(dbPath))
  const db = new DatabaseSync(dbPath)
  initSchema(db)
  DB_CACHE.set(dbPath, db)
  return db
}

export function closeAllStateDbs() {
  for (const [, db] of DB_CACHE) {
    try { db.close() } catch {}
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
  } catch {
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
      } catch {}
    }
    return out
  } catch {
    return []
  }
}

/** 原子读写键值状态（mood / bond / taste_profile 等）。 */
export function readKvState(key, fallback = null, { legacyFile = null, dbPath = null } = {}) {
  try {
    const db = getStateDb(dbPath)
    const row = db.prepare('SELECT value FROM kv_state WHERE key = ?').get(String(key))
    if (row && typeof row.value === 'string') {
      return JSON.parse(row.value)
    }
    // 一次性透明迁移历史 JSON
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
  } catch {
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
  const out = []
  for (const r of rows) {
    try { out.push(JSON.parse(r.payload)) } catch {}
  }
  return out
}

export function replaceOutboxDb(items, { dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec('DELETE FROM outbox_items')
    const ins = db.prepare(`
      INSERT OR REPLACE INTO outbox_items (id, status, platform, created_at, updated_at, payload)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    for (const it of items) {
      if (!it || !it.id) continue
      const createdAt = Number(it.createdAt || Date.parse(it.createdAt || '') || 0) || 0
      const updatedAt = Number(it.updatedAt || Date.parse(it.updatedAt || '') || createdAt) || 0
      ins.run(String(it.id), String(it.status || 'pending'), String(it.platform || ''), createdAt, updatedAt, JSON.stringify(it))
    }
    db.exec('COMMIT')
  } catch (e) {
    try { db.exec('ROLLBACK') } catch {}
    throw e
  }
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
  const out = []
  for (const r of rows) {
    try { out.push(JSON.parse(r.payload)) } catch {}
  }
  return out
}

export function replaceForageDb(items, { dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec('DELETE FROM forage_items')
    const ins = db.prepare(`
      INSERT OR REPLACE INTO forage_items (id, created_at, payload)
      VALUES (?, ?, ?)
    `)
    for (const it of items) {
      if (!it || !it.id) continue
      const createdAt = Number(it.createdAt || Date.parse(it.createdAt || '') || 0) || 0
      ins.run(String(it.id), createdAt, JSON.stringify(it))
    }
    db.exec('COMMIT')
  } catch (e) {
    try { db.exec('ROLLBACK') } catch {}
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
    MIGRATED_KEYS.add(migKey)
    const legacy = readLegacyJsonl(legacyFile)
    if (legacy.length) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const ins = db.prepare(`
          INSERT OR REPLACE INTO journal_entries (id, kind, day, created_at, payload)
          VALUES (?, ?, ?, ?, ?)
        `)
        legacy.forEach((it, idx) => {
          const id = String(it.id || `${k}-${idx}-${Date.now()}`)
          const day = String(it.day || (it.at ? String(it.at).slice(0, 10) : ''))
          const ts = Number(it.createdAt || Date.parse(it.at || it.createdAt || '') || idx) || idx
          ins.run(id, k, day, ts, JSON.stringify(it))
        })
        db.exec('COMMIT')
      } catch {
        try { db.exec('ROLLBACK') } catch {}
      }
      rows = db.prepare('SELECT payload FROM journal_entries WHERE kind = ? ORDER BY created_at DESC LIMIT ?').all(k, Math.max(1, Number(limit) || 120))
    }
  }
  const out = []
  for (const r of rows) {
    try { out.push(JSON.parse(r.payload)) } catch {}
  }
  return out
}

export function appendJournalDb(kind, entry, { dbPath = null } = {}) {
  const db = getStateDb(dbPath)
  const k = String(kind || 'dream')
  const id = String(entry?.id || `${k}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
  const day = String(entry?.day || (entry?.at ? String(entry.at).slice(0, 10) : new Date().toLocaleDateString('sv-SE')))
  const ts = Number(entry?.createdAt || Date.parse(entry?.at || entry?.createdAt || '') || Date.now()) || Date.now()
  db.prepare(`
    INSERT OR REPLACE INTO journal_entries (id, kind, day, created_at, payload)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, k, day, ts, JSON.stringify(entry))
  return entry
}
