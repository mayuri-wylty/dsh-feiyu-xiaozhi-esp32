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
  closeAllStateDbs,
} from '../lib/state-db.js';

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('T50 state-db: 冻结 SQLite vs JSONL 边界契约', () => {
  assert.ok(STORAGE_BOUNDARY_POLICY.sqlite.includes('brain_events'));
  assert.ok(STORAGE_BOUNDARY_POLICY.appendOnlyJsonl.includes('wechat_tail_pipe'));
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
