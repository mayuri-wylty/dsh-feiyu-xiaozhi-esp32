import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  STORAGE_BOUNDARY_POLICY,
  appendBrainEventDb,
  listBrainEventsDb,
  countBrainEventsDb,
  replaceOutboxDb,
  listOutboxDb,
  replaceForageDb,
  listForageDb,
  appendJournalDb,
  listJournalDb,
  closeAllStateDbs,
} from '../core/infra/state-db.js';
import { normalize as normalizeWireEvent } from '../core/brain/wire.mjs';
import { synthesizeDreamBottle, saveDreamBottleToJournal } from '../lib/dream-bottle.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('T50 state-db: 冻结 SQLite vs JSONL 边界契约（N40 已移除 wechat_tail_pipe）', () => {
  assert.ok(STORAGE_BOUNDARY_POLICY.sqlite.includes('brain_events'));
  assert.ok(!STORAGE_BOUNDARY_POLICY.appendOnlyJsonl.includes('wechat_tail_pipe'));
  assert.ok(STORAGE_BOUNDARY_POLICY.appendOnlyJsonl.includes('raw_audit_archive'));
});

test('T50 state-db: brain_events 支持历史 JSONL 单次透明迁移、幂等写入与平台/时间过滤', () => {
  const dir = makeTempDir('feiyu-t50-');
  const dbPath = path.join(dir, 'feiyu-state.sqlite');
  const legacyFile = path.join(dir, 'events.jsonl');

  const seed = [
    { id: 'ev-1', platform: 'qq', kind: 'chat', ts: 1000, text: 'hello qq' },
    { id: 'ev-2', platform: 'bilibili', kind: 'watch', ts: 2000, text: 'watch video' },
  ];
  fs.writeFileSync(legacyFile, `${seed.map((x) => JSON.stringify(x)).join('\n')}\n`, 'utf8');

  try {
    const migrated = listBrainEventsDb('events', { legacyFile, dbPath });
    assert.equal(migrated.length, 2);
    assert.equal(migrated[0].id, 'ev-2');
    assert.equal(countBrainEventsDb('events', { dbPath }), 2);

    // 幂等覆盖写入 + 新增事件
    appendBrainEventDb('events', { id: 'ev-2', platform: 'bilibili', kind: 'watch', ts: 2000, text: 'updated' }, { dbPath });
    appendBrainEventDb('events', { id: 'ev-3', platform: 'qq', kind: 'reply', ts: 3000, text: 'reply qq' }, { dbPath });
    assert.equal(countBrainEventsDb('events', { dbPath }), 3);

    const qqOnly = listBrainEventsDb('events', { dbPath, platform: 'qq', sinceTs: 1500 });
    assert.equal(qqOnly.length, 1);
    assert.equal(qqOnly[0].id, 'ev-3');

    const biliOnly = listBrainEventsDb('events', { dbPath, platform: 'bilibili' });
    assert.equal(biliOnly[0].text, 'updated');
  } finally {
    closeAllStateDbs();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('T50 state-db: 兼容 wire.normalize 真实事件结构（ev / where.platform / act）的幂等去重与平台查询', () => {
  const dir = makeTempDir('feiyu-t50-wire-');
  const dbPath = path.join(dir, 'feiyu-state.sqlite');

  try {
    const n1 = normalizeWireEvent({
      platform: 'qq',
      chatId: 'qq:10001',
      msgId: 'm-42',
      role: 'user',
      text: '大肥鱼晚上好',
      at: 5000,
    });
    assert.equal(n1.ok, true);

    // 同一 wire 事件重放两次必须按 ev 幂等去重
    appendBrainEventDb('inbox', n1.event, { dbPath });
    appendBrainEventDb('inbox', n1.event, { dbPath });
    assert.equal(countBrainEventsDb('inbox', { dbPath }), 1);

    const hits = listBrainEventsDb('inbox', { dbPath, platform: 'qq' });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].ev, n1.event.ev);
    assert.equal(hits[0].act, 'say');
  } finally {
    closeAllStateDbs();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('T51 dream-bottle: 自定义 bottlePath 写入时不污染默认 SQLite 状态库', async () => {
  const dir = makeTempDir('feiyu-t51-iso-');
  const prevDataDir = process.env.FEIYU_DATA_DIR;
  process.env.FEIYU_DATA_DIR = path.join(dir, 'default-data');
  const customBottlePath = path.join(dir, 'custom', 'dream-bottles.jsonl');
  const customJournalPath = path.join(dir, 'custom', 'dream-journal.jsonl');

  try {
    const res = await synthesizeDreamBottle({
      bottlePath: customBottlePath,
      journalPath: customJournalPath,
      save: true,
      now: () => 1767000000000,
    });
    assert.equal(res.ok, true);
    assert.equal(fs.existsSync(customBottlePath), true);
    assert.equal(listJournalDb('dream-bottle').length, 0);

    const saved = saveDreamBottleToJournal({
      bottleId: res.bottle.id,
      bottlePath: customBottlePath,
      journalPath: customJournalPath,
      now: () => 1767000001000,
    });
    assert.equal(saved.ok, true);
    assert.equal(listJournalDb('dream-bottle').length, 0);
    assert.equal(listJournalDb('dream').length, 0);
  } finally {
    closeAllStateDbs();
    if (prevDataDir === undefined) delete process.env.FEIYU_DATA_DIR;
    else process.env.FEIYU_DATA_DIR = prevDataDir;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('state-db: ISO 字符串时间戳在 outbox / forage / journal 中正确解析并保持时序', () => {
  const dir = makeTempDir('feiyu-t50-iso-ts-');
  const dbPath = path.join(dir, 'feiyu-state.sqlite');

  try {
    const tOld = '2026-12-28T08:00:00.000Z';
    const tNew = '2026-12-30T10:00:00.000Z';

    replaceOutboxDb([
      { id: 'ob-new', status: 'pending', platform: 'qq', createdAt: tNew, updatedAt: tNew },
      { id: 'ob-old', status: 'pending', platform: 'qq', createdAt: tOld, updatedAt: tOld },
    ], { dbPath });
    assert.deepEqual(listOutboxDb({ dbPath }).map((x) => x.id), ['ob-old', 'ob-new']);

    replaceForageDb([
      { id: 'fg-old', createdAt: tOld },
      { id: 'fg-new', createdAt: tNew },
    ], { dbPath });
    assert.deepEqual(listForageDb({ dbPath }).map((x) => x.id), ['fg-new', 'fg-old']);

    appendJournalDb('dream', { id: 'jr-old', at: tOld }, { dbPath });
    appendJournalDb('dream', { id: 'jr-new', at: tNew }, { dbPath });
    assert.deepEqual(listJournalDb('dream', { dbPath }).map((x) => x.id), ['jr-new', 'jr-old']);
  } finally {
    closeAllStateDbs();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
