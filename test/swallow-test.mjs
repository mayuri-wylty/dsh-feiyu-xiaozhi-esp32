import test from 'node:test';
import assert from 'node:assert/strict';

import { swallow, getSwallowSummary, resetSwallowStats } from '../core/infra/swallow.js';
import { clientSwallow, getClientSwallowLog, clearClientSwallowLog } from '../src/client/lib/swallow.js';

test('T40 swallow: 按 scope 聚合计数并遵守环形缓冲淘汰上限', () => {
  resetSwallowStats({ limit: 3 });

  swallow('services:stopQQ', Object.assign(new Error('process not found'), { code: 'ESRCH' }), { pid: 1234 });
  swallow('services:stopQQ', new Error('access denied'));
  swallow('scheduler:tick', 'timeout string');
  swallow('gateway:send', null);

  const summary = getSwallowSummary({ recentLimit: 10 });
  assert.equal(summary.total, 4);
  assert.equal(summary.uniqueScopes, 3);
  assert.equal(summary.ringSize, 3);
  assert.equal(summary.ringLimit, 3);
  // 最早的一条已被淘汰
  assert.deepEqual(
    summary.recent.map((r) => r.scope),
    ['services:stopQQ', 'scheduler:tick', 'gateway:send'],
  );
  assert.equal(summary.topScopes[0].scope, 'services:stopQQ');
  assert.equal(summary.topScopes[0].count, 2);
  assert.equal(summary.topScopes[0].lastMessage, 'access denied');
  assert.equal(summary.recent[2].message, 'unknown error');

  resetSwallowStats();
});

test('T40 swallow: 面对极端异常输入与非 Error 对象永不抛错', () => {
  resetSwallowStats();
  assert.doesNotThrow(() => {
    swallow('', undefined);
    swallow(null, 42, { a: 1, b: 'x', c: true, d: null, e: Symbol('s'), f: {}, g: 'overflow' });
    const bad = { get message() { throw new Error('boom getter'); } };
    swallow('bad:getter', bad);
  });
  const summary = getSwallowSummary();
  assert.ok(summary.total >= 2);
  resetSwallowStats();
});

test('T40 clientSwallow: 写入 globalThis.__FEIYU_ERRORS__ 且遵循 100 条上限', () => {
  clearClientSwallowLog();
  for (let i = 0; i < 110; i++) {
    clientSwallow('audio:decode', new Error(`err-${i}`));
  }
  const log = getClientSwallowLog();
  assert.equal(log.length, 100);
  assert.equal(log[0].message, 'err-10');
  assert.equal(log[99].message, 'err-109');
  assert.ok(Array.isArray(globalThis.__FEIYU_ERRORS__));
  clearClientSwallowLog();
});
