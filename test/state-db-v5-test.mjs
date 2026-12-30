import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import {
  getStateDb,
  getSchemaVersion,
  insertBrainEventIdempotent,
  claimApprovedOutbox,
  ackOutboxItem,
  replaceOutboxDb,
  countBrainEventsDb,
  closeAllStateDbs,
} from '../core/infra/state-db.js'

function makeTmp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

test('N20 state-db v2: 旧版 v1 SQLite 自动幂等迁移并写入 schema_meta', () => {
  const dir = makeTmp('feiyu-v5-mig-')
  const dbPath = path.join(dir, 'feiyu-state.sqlite')
  try {
    // 先构造一个不含 v2 新增列与 schema_meta 的老库
    const rawDb = new DatabaseSync(dbPath)
    rawDb.exec(`
      CREATE TABLE brain_events (
        id TEXT PRIMARY KEY,
        stream TEXT NOT NULL DEFAULT 'events',
        platform TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT '',
        ts INTEGER NOT NULL DEFAULT 0,
        payload TEXT NOT NULL
      );
      CREATE TABLE outbox_items (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'pending',
        platform TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT 0,
        payload TEXT NOT NULL
      );
    `)
    rawDb.close()

    assert.equal(getSchemaVersion(dbPath), 2)
    // 再次触发迁移仍幂等
    const db = getStateDb(dbPath)
    const beCols = db.prepare('PRAGMA table_info(brain_events)').all().map((r) => r.name)
    assert.ok(beCols.includes('event_id') && beCols.includes('actor') && beCols.includes('session_id'))
    const obCols = db.prepare('PRAGMA table_info(outbox_items)').all().map((r) => r.name)
    assert.ok(obCols.includes('external_msg_id') && obCols.includes('retry_count') && obCols.includes('last_error'))
  } finally {
    closeAllStateDbs()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('N20 state-db v2: insertBrainEventIdempotent 按 event_id 严格去重', () => {
  const dir = makeTmp('feiyu-v5-idem-')
  const dbPath = path.join(dir, 'feiyu-state.sqlite')
  try {
    const r1 = insertBrainEventIdempotent({
      platform: 'qq',
      event_id: 'qq:msg:101',
      kind: 'message',
      actor: '10001',
      session_id: 'qq:10001',
      content: '你好',
      ts: 1767000000000,
    }, { dbPath })
    assert.equal(r1.ok, true)
    assert.equal(r1.deduplicated, false)

    const r2 = insertBrainEventIdempotent({
      platform: 'qq',
      event_id: 'qq:msg:101',
      kind: 'message',
      actor: '10001',
      session_id: 'qq:10001',
      content: '重复投递',
      ts: 1767000001000,
    }, { dbPath })
    assert.equal(r2.ok, true)
    assert.equal(r2.deduplicated, true)
    assert.equal(countBrainEventsDb('inbox', { dbPath }), 1)
  } finally {
    closeAllStateDbs()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('N20 state-db v2: claimApprovedOutbox 仅拉取 approved 且 ack 正确流转 sent / retry', () => {
  const dir = makeTmp('feiyu-v5-ob-')
  const dbPath = path.join(dir, 'feiyu-state.sqlite')
  try {
    replaceOutboxDb([
      { id: 'ob-1', status: 'pending', platform: 'qq', createdAt: 1000, draftText: '未审批' },
      { id: 'ob-2', status: 'approved', platform: 'qq', createdAt: 2000, draftText: '已审批1' },
      { id: 'ob-3', status: 'approved', platform: 'wechat', createdAt: 3000, draftText: '微信已审批' },
      { id: 'ob-4', status: 'approved', platform: 'qq', createdAt: 4000, draftText: '已审批2' },
      { id: 'ob-5', status: 'rejected', platform: 'qq', createdAt: 5000, draftText: '已驳回' },
    ], { dbPath })

    const claimed = claimApprovedOutbox('qq', 1, { dbPath })
    assert.equal(claimed.length, 1)
    assert.equal(claimed[0].id, 'ob-2')

    const allQq = claimApprovedOutbox('qq', 10, { dbPath })
    assert.deepEqual(allQq.map((x) => x.id), ['ob-2', 'ob-4'])

    const failAck = ackOutboxItem('ob-2', { ok: false, error: 'network timeout' }, { dbPath })
    assert.equal(failAck.ok, true)
    assert.equal(failAck.status, 'approved')
    assert.equal(failAck.retry_count, 1)
    assert.equal(failAck.last_error, 'network timeout')

    const okAck = ackOutboxItem('ob-2', { ok: true, external_msg_id: 'ext-889' }, { dbPath })
    assert.equal(okAck.ok, true)
    assert.equal(okAck.status, 'sent')
    assert.equal(okAck.external_msg_id, 'ext-889')
    assert.equal(okAck.last_error, '')

    const after = claimApprovedOutbox('qq', 10, { dbPath })
    assert.deepEqual(after.map((x) => x.id), ['ob-4'])

    const missing = ackOutboxItem('nope', { ok: true }, { dbPath })
    assert.equal(missing.ok, false)
    assert.equal(missing.error, 'not_found')
  } finally {
    closeAllStateDbs()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
