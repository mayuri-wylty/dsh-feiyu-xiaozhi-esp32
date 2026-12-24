// V2 M3 单测：情景预设引擎、结构化 Config Diff 高风险标注、预览不写盘与一键回滚。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createConfigStore } from '../lib/config-store.js'
import { computeConfigDiff } from '../lib/config-diff.js'
import { createPresetManager, BUILTIN_PRESETS } from '../lib/presets.js'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-v2-presets-'))

test('M3: computeConfigDiff 准确识别高风险变更', () => {
  const diff = computeConfigDiff(
    { guard: { mode: 'dryRun', dryRun: true }, freedom: { enabled: false } },
    { guard: { mode: 'live', dryRun: false }, freedom: { enabled: true } },
  )
  const byPath = Object.fromEntries(diff.map((d) => [d.path, d]))
  assert.equal(byPath['guard.mode'].risk, 'high')
  assert.equal(byPath['guard.dryRun'].risk, 'high')
  assert.equal(byPath['freedom.enabled'].risk, 'high')
})

test('M3: 预设预览不写盘、原子应用保留 esp32.token 且支持一键回滚', () => {
  const cfgPath = path.join(TMP, 'feiyu.config.json')
  const store = createConfigStore({ configPath: cfgPath })
  store.write({
    guard: { mode: 'dryRun', dryRun: true },
    freedom: { enabled: false, wakeEveryMin: 75 },
    esp32: { token: 'keep-this-token-secret' },
  })
  const pm = createPresetManager({
    store,
    customPath: path.join(TMP, 'custom.json'),
    snapshotsPath: path.join(TMP, 'snapshots.json'),
  })

  assert.equal(BUILTIN_PRESETS.length, 4)
  const beforeRaw = fs.readFileSync(cfgPath, 'utf8')
  const prev = pm.preview({ id: 'focus' })
  assert.equal(prev.ok, true)
  assert.ok(prev.diff.length > 0)
  assert.equal(fs.readFileSync(cfgPath, 'utf8'), beforeRaw, 'preview 严禁污染配置文件')

  // 应用 focus 预设
  const applied = pm.apply({ id: 'focus' })
  assert.equal(applied.ok, true)
  assert.ok(applied.snapshotId)
  assert.equal(applied.config.esp32.token, undefined, '对外返回配置必须脱敏')
  assert.equal(applied.config.esp32.tokenSet, true)
  assert.equal(store.read().esp32.token, 'keep-this-token-secret', '盘上 esp32.token 必须保留')
  assert.equal(store.read().guard.mode, 'staging')

  // 一键回滚
  const rb = pm.rollback(applied.snapshotId)
  assert.equal(rb.ok, true)
  assert.equal(store.read().guard.mode, 'dryRun')
  assert.equal(store.read().guard.dryRun, true)
  assert.equal(store.read().esp32.token, 'keep-this-token-secret')

  // 自定义预设保存与列出
  const saved = pm.saveCustom({ id: 'coding_sprint', name: '写代码冲刺', patch: { guard: { mode: 'dryRun' } } })
  assert.equal(saved.ok, true)
  assert.ok(pm.list().presets.some((p) => p.id === 'coding_sprint'))
})

test.after(() => {
  try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
})
