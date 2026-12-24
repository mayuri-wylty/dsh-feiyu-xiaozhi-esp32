// V2 M1 + M2 单测：guard.mode 三态兼容、去硬编码、ChannelAdapter SDK、Staging Outbox 拦截与幂等投递。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { normalizeGuardMode, resolveVoiceModelsDir } from '../lib/config-store.js'
import { createDefaultAdapters } from '../lib/adapters/index.js'
import { createOutbox } from '../lib/outbox.js'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-v2-outbox-'))

test('M1: guard.mode 保守归一化与冲突保护', () => {
  assert.equal(normalizeGuardMode({}), 'dryRun')
  assert.equal(normalizeGuardMode({ guard: { dryRun: true } }), 'dryRun')
  assert.equal(normalizeGuardMode({ guard: { dryRun: false } }), 'live')
  assert.equal(normalizeGuardMode({ guard: { mode: 'staging', dryRun: false } }), 'staging')
  // 冲突（mode='live' 且 dryRun=true）必须保守降级为 staging，严禁静默 live
  assert.equal(normalizeGuardMode({ guard: { mode: 'live', dryRun: true } }), 'staging')
  assert.equal(normalizeGuardMode({ guard: { mode: 'invalid' } }), 'dryRun')
})

test('M1: resolveVoiceModelsDir 优先级（config > env > default）且无硬编码', () => {
  const prevEnv = process.env.FEIYU_VOICE_MODELS_DIR
  try {
    delete process.env.FEIYU_VOICE_MODELS_DIR
    const defDir = resolveVoiceModelsDir({})
    assert.ok(!defDir.includes('AI_Code'), '默认目录不得含硬编码开发机路径')
    assert.ok(defDir.endsWith('voice-models'))

    process.env.FEIYU_VOICE_MODELS_DIR = path.join(TMP, 'env-models')
    assert.equal(resolveVoiceModelsDir({}), path.join(TMP, 'env-models'))
    assert.equal(resolveVoiceModelsDir({ voice: { modelsDir: path.join(TMP, 'cfg-models') } }), path.join(TMP, 'cfg-models'))
  } finally {
    if (prevEnv === undefined) delete process.env.FEIYU_VOICE_MODELS_DIR
    else process.env.FEIYU_VOICE_MODELS_DIR = prevEnv
  }
})

test('M1+M2: 五平台 ChannelAdapter 注册、脱敏与 staging 100% 拦截', async () => {
  let deliveredCount = 0
  let clock = 1_700_000_000_000
  const events = []
  const outbox = createOutbox({
    filePath: path.join(TMP, 'queue.jsonl'),
    rejectionsPath: path.join(TMP, 'rejections.jsonl'),
    now: () => clock,
    onUpdate: (ev) => events.push(ev),
    deliver: async () => { deliveredCount++; return { ok: true, delivered: true } },
  })
  const adapters = createDefaultAdapters({
    qq: async () => { deliveredCount++; return { ok: true, delivered: true } },
  })
  assert.deepEqual(adapters.keys(), ['bilibili', 'douyin', 'qq', 'wechat', 'esp32'])

  const qq = adapters.get('qq')
  const masked = qq.maskSecrets({ esp32: { token: 'secret-tok' }, llm: { api_key: 'sk-secret' } })
  assert.equal(masked.esp32.token, undefined)
  assert.equal(masked.esp32.tokenSet, true)
  assert.equal(masked.llm.api_key, undefined)
  assert.equal(masked.llm.hasKey, true)

  // dryRun: 不投递、不入队
  const rDry = await qq.send({ text: '干跑测试', targetId: 'qq:1' }, { cfg: { guard: { mode: 'dryRun' } }, outbox })
  assert.equal(rDry.mode, 'dryRun')
  assert.equal(rDry.delivered, false)
  assert.equal(deliveredCount, 0)
  assert.equal(outbox.pendingCount(), 0)

  // staging: 100% 拦截入队，不真发
  const rStage = await qq.send({ text: '审稿草稿', targetId: 'qq:1' }, { cfg: { guard: { mode: 'staging' } }, outbox })
  assert.equal(rStage.mode, 'staging')
  assert.equal(rStage.delivered, false)
  assert.ok(rStage.outboxId)
  assert.equal(deliveredCount, 0)
  assert.equal(outbox.pendingCount(), 1)
  assert.ok(events.some((e) => e.action === 'enqueued' && e.pendingCount === 1))

  // approve + 编辑覆写 + 幂等防重发
  const a1 = await outbox.approve(rStage.outboxId, { editedText: '微调后的正式文案' })
  assert.equal(a1.ok, true)
  assert.equal(a1.delivered, true)
  assert.equal(a1.item.status, 'sent')
  assert.equal(a1.item.editedText, '微调后的正式文案')
  assert.equal(deliveredCount, 1)

  const a2 = await outbox.approve(rStage.outboxId)
  assert.equal(a2.ok, true)
  assert.equal(a2.idempotent, true)
  assert.equal(deliveredCount, 1, '二次审批必须幂等，绝不重复外发')

  // reject 写入负反馈
  const item2 = outbox.enqueue({ platform: 'wechat', targetId: 'wx:a', draftText: '不该发的话' })
  const rej = outbox.reject(item2.id, { reason: '语气太冲' })
  assert.equal(rej.ok, true)
  assert.equal(rej.item.status, 'rejected')
  assert.ok(fs.readFileSync(path.join(TMP, 'rejections.jsonl'), 'utf8').includes('语气太冲'))

  // TTL 自动过期
  const item3 = outbox.enqueue({ platform: 'bilibili', targetId: 'b:1', draftText: '会过期', ttlMs: 1000 })
  clock += 2000
  const listed = outbox.list({ status: 'pending' })
  assert.equal(listed.items.length, 0)
  assert.equal(outbox.get(item3.id).status, 'expired')
})

test.after(() => {
  try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
})
