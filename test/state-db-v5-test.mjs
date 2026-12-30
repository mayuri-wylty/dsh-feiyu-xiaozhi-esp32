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

test('N20 state-db v3: 旧版 v1 SQLite 自动幂等迁移并写入 schema_meta v3', () => {
  const dir = makeTmp('feiyu-v5-mig-')
  const dbPath = path.join(dir, 'feiyu-state.sqlite')
  try {
    // 先构造一个不含 v2/v3 新增列与 schema_meta 的老库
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

    assert.equal(getSchemaVersion(dbPath), 3)
    // 再次触发迁移仍幂等
    const db = getStateDb(dbPath)
    const beCols = db.prepare('PRAGMA table_info(brain_events)').all().map((r) => r.name)
    assert.ok(beCols.includes('event_id') && beCols.includes('actor') && beCols.includes('session_id'))
    const obCols = db.prepare('PRAGMA table_info(outbox_items)').all().map((r) => r.name)
    assert.ok(
      obCols.includes('external_msg_id')
      && obCols.includes('retry_count')
      && obCols.includes('last_error')
      && obCols.includes('leased_until')
      && obCols.includes('next_retry_at'),
    )
    const idxList = db.prepare('PRAGMA index_list(outbox_items)').all().map((r) => r.name)
    assert.ok(idxList.includes('idx_outbox_claim'))
  } finally {
    closeAllStateDbs()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('N20 state-db v3: insertBrainEventIdempotent 按 event_id 严格去重', () => {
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

test('N20+P0-2 state-db v3: claimApprovedOutbox 租约互斥与过期重领 + ack 流转 sent', () => {
  const dir = makeTmp('feiyu-v5-ob-')
  const dbPath = path.join(dir, 'feiyu-state.sqlite')
  try {
    const t0 = 1_767_000_000_000
    replaceOutboxDb([
      { id: 'ob-1', status: 'pending', platform: 'qq', createdAt: 1000, draftText: '未审批' },
      { id: 'ob-2', status: 'approved', platform: 'qq', createdAt: 2000, draftText: '已审批1' },
      { id: 'ob-3', status: 'approved', platform: 'wechat', createdAt: 3000, draftText: '微信已审批' },
      { id: 'ob-4', status: 'approved', platform: 'qq', createdAt: 4000, draftText: '已审批2' },
      { id: 'ob-5', status: 'rejected', platform: 'qq', createdAt: 5000, draftText: '已驳回' },
    ], { dbPath })

    const claimed1 = claimApprovedOutbox('qq', 1, { dbPath, now: t0, leaseMs: 30_000 })
    assert.deepEqual(claimed1.map((x) => x.id), ['ob-2'])
    assert.equal(claimed1[0].leased_until, t0 + 30_000)

    // 租约未过期时，二次拉取不得重复认领 ob-2，只会认领下一个未加租约的 ob-4
    const claimed2 = claimApprovedOutbox('qq', 10, { dbPath, now: t0 + 5_000, leaseMs: 30_000 })
    assert.deepEqual(claimed2.map((x) => x.id), ['ob-4'])

    // 两条都在租约内 → 拉不到任何任务
    const claimedNone = claimApprovedOutbox('qq', 10, { dbPath, now: t0 + 10_000, leaseMs: 30_000 })
    assert.deepEqual(claimedNone, [])

    // t0 + 31_000：ob-2（t0+30s）租约已过期可重新认领，ob-4（t0+35s）仍在租约内
    const afterLease1 = claimApprovedOutbox('qq', 10, { dbPath, now: t0 + 31_000, leaseMs: 30_000 })
    assert.deepEqual(afterLease1.map((x) => x.id), ['ob-2'])

    // t0 + 36_000：ob-4 租约过期可重新认领（ob-2 在 t0+31s 续租到 t0+61s 暂不可领）
    const afterLease2 = claimApprovedOutbox('qq', 10, { dbPath, now: t0 + 36_000, leaseMs: 30_000 })
    assert.deepEqual(afterLease2.map((x) => x.id), ['ob-4'])

    const okAck = ackOutboxItem('ob-2', { ok: true, external_msg_id: 'ext-889' }, { dbPath, now: t0 + 37_000 })
    assert.equal(okAck.ok, true)
    assert.equal(okAck.status, 'sent')
    assert.equal(okAck.external_msg_id, 'ext-889')
    assert.equal(okAck.last_error, '')
    assert.equal(okAck.dead_letter, false)

    const afterSent = claimApprovedOutbox('qq', 10, { dbPath, now: t0 + 90_000, leaseMs: 30_000 })
    assert.deepEqual(afterSent.map((x) => x.id), ['ob-4'])

    const missing = ackOutboxItem('nope', { ok: true }, { dbPath })
    assert.equal(missing.ok, false)
    assert.equal(missing.error, 'not_found')
  } finally {
    closeAllStateDbs()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('P0-2 毒丸熔断: 失败按指数退避延后，达 3 次自动转终态 failed 永不再拉取', () => {
  const dir = makeTmp('feiyu-v5-poison-')
  const dbPath = path.join(dir, 'feiyu-state.sqlite')
  try {
    const t0 = 1_767_100_000_000
    replaceOutboxDb([
      { id: 'ob-poison', status: 'approved', platform: 'qq', createdAt: 1000, draftText: '毒丸消息' },
    ], { dbPath })

    // 第 1 次认领并失败 → 退避 30s
    assert.deepEqual(claimApprovedOutbox('qq', 5, { dbPath, now: t0 }).map((x) => x.id), ['ob-poison'])
    const f1 = ackOutboxItem('ob-poison', { ok: false, error: 'user_blocked' }, { dbPath, now: t0 + 1_000 })
    assert.equal(f1.ok, true)
    assert.equal(f1.status, 'approved')
    assert.equal(f1.retry_count, 1)
    assert.equal(f1.dead_letter, false)
    assert.equal(f1.next_retry_at, t0 + 31_000)

    // 退避期内不得拉取
    assert.deepEqual(claimApprovedOutbox('qq', 5, { dbPath, now: t0 + 20_000 }), [])

    // 退避期满 → 第 2 次认领并失败 → 退避 120s
    assert.deepEqual(claimApprovedOutbox('qq', 5, { dbPath, now: t0 + 31_000 }).map((x) => x.id), ['ob-poison'])
    const f2 = ackOutboxItem('ob-poison', { ok: false, error: 'user_blocked' }, { dbPath, now: t0 + 32_000 })
    assert.equal(f2.status, 'approved')
    assert.equal(f2.retry_count, 2)
    assert.equal(f2.dead_letter, false)
    assert.equal(f2.next_retry_at, t0 + 152_000)

    // 第 2 次退避期内不得拉取
    assert.deepEqual(claimApprovedOutbox('qq', 5, { dbPath, now: t0 + 100_000 }), [])

    // 退避期满 → 第 3 次认领并失败 → 自动熔断为 failed 终态
    assert.deepEqual(claimApprovedOutbox('qq', 5, { dbPath, now: t0 + 152_000 }).map((x) => x.id), ['ob-poison'])
    const f3 = ackOutboxItem('ob-poison', { ok: false, error: 'invalid_user_id' }, { dbPath, now: t0 + 153_000 })
    assert.equal(f3.ok, true)
    assert.equal(f3.status, 'failed')
    assert.equal(f3.retry_count, 3)
    assert.equal(f3.last_error, 'invalid_user_id')
    assert.equal(f3.dead_letter, true)
    assert.equal(f3.next_retry_at, 0)

    // 即使过了很久也永不再被认领
    assert.deepEqual(claimApprovedOutbox('qq', 5, { dbPath, now: t0 + 86_400_000 }), [])
  } finally {
    closeAllStateDbs()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
