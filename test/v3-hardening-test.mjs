// 架构清淤与底座加固验收套件（Wave 1-3）：
//   1. client.js 瘦身契约：< 450 KiB 且零 data:image/webp;base64 内联；format=maid 路由 ETag 304 + 白名单防护
//   2. 零主循环阻塞契约：lib/services.js 与 lib/routes/platforms.js 禁止出现 spawnSync
//   3. Node >= 24 原生 node:sqlite 统一状态库：mood / bond / taste_profile / forage_box / outbox ACID 持久化与历史 JSON/JSONL 透明迁移
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-hardening-'))
process.env.FEIYU_DATA_DIR = TMP

const { handleAvatarEmotionRequest, MAID_SPRITES } = await import('../lib/world-avatar.js')
const { readMoodState, writeMoodState, readBondState, bumpBond } = await import('../lib/world-state.js')
const { loadTasteProfile, runCuriosityForage, recordForageFeedback, listForageBox } = await import('../lib/brain-forager.js')
const { createOutbox } = await import('../lib/outbox.js')
const { closeAllStateDbs, resolveStateDbPath } = await import('../core/infra/state-db.js')

function makeMockRes() {
  const res = {
    statusCode: 0,
    headers: {},
    body: null,
    writeHead(code, headers = {}) { res.statusCode = code; res.headers = headers },
    end(b) { res.body = b ?? null },
  }
  return res
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(obj))
}

test('Wave 1：client.js 已剥离内联 WebP 立绘，体积 < 450 KiB', () => {
  const clientPath = path.join(ROOT, 'client.js')
  const st = fs.statSync(clientPath)
  assert.ok(st.size < 450 * 1024, `client.js 应小于 450 KiB，当前 ${st.size} 字节`)
  const code = fs.readFileSync(clientPath, 'utf8')
  assert.ok(!code.includes('data:image/webp;base64,'), 'client.js 不应再内联 WebP Base64 立绘')
})

test('Wave 1：/avatar/emotion?format=maid 托管 6 套女仆立绘并支持 ETag 304 与白名单拦截', () => {
  for (const name of MAID_SPRITES) {
    const res1 = makeMockRes()
    handleAvatarEmotionRequest({ method: 'GET', url: `/dsh-feiyu/api/avatar/emotion?name=${name}&format=maid`, headers: {} }, res1, sendJson)
    assert.equal(res1.statusCode, 200, `立绘 ${name} 应返回 200`)
    assert.equal(res1.headers['Content-Type'], 'image/webp')
    assert.ok(res1.headers.ETag && res1.headers.ETag.startsWith('W/"maid-'), '应返回合法 ETag')
    assert.ok(Buffer.isBuffer(res1.body) && res1.body.length > 1000, '应返回真实 WebP 二进制')

    const res304 = makeMockRes()
    handleAvatarEmotionRequest({
      method: 'GET',
      url: `/dsh-feiyu/api/avatar/emotion?name=${name}&format=maid`,
      headers: { 'if-none-match': res1.headers.ETag },
    }, res304, sendJson)
    assert.equal(res304.statusCode, 304, `携带匹配 ETag 应返回 304`)
  }
  const bad = makeMockRes()
  handleAvatarEmotionRequest({ method: 'GET', url: '/dsh-feiyu/api/avatar/emotion?name=../../package.json&format=maid', headers: {} }, bad, sendJson)
  assert.equal(bad.statusCode, 400, '越权路径名必须 400 拒绝')
})

test('Wave 2：lib/services.js 与 lib/routes/platforms.js 零 spawnSync 阻塞调用', () => {
  for (const rel of ['lib/services.js', 'lib/routes/platforms.js']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    assert.ok(!/\bspawnSync\b/.test(src), `${rel} 不应包含阻塞主事件循环的 spawnSync`)
  }
})

test('Wave 3：node:sqlite 状态库透明迁移历史 JSON/JSONL 并原子持久化', async () => {
  // 写入历史遗留文件，验证首次读取自动迁入 feiyu-state.sqlite
  fs.writeFileSync(path.join(TMP, 'mood.json'), JSON.stringify({ value: 88, hunger: 12, day: '2026-12-30' }))
  fs.writeFileSync(path.join(TMP, 'bond.json'), JSON.stringify({ xp: 100, totalInteractions: 9, streakDays: 4, lastDay: '2026-12-29' }))
  fs.mkdirSync(path.join(TMP, 'brain'), { recursive: true })
  fs.writeFileSync(path.join(TMP, 'brain', 'taste-profile.json'), JSON.stringify({ version: 1, feedbackCount: 2, weights: { '架构设计': 1.75 } }))

  const m0 = readMoodState()
  assert.equal(m0.value, 88)
  const m1 = writeMoodState({ value: 93, hunger: 5 })
  assert.equal(m1.value, 93)
  assert.equal(readMoodState().value, 93)

  const b0 = readBondState()
  assert.equal(b0.xp, 100)
  const b1 = bumpBond('pet', new Date('2026-12-30T12:00:00Z'))
  assert.equal(b1.xp, 104)
  assert.equal(b1.streakDays, 5)

  const tp = loadTasteProfile()
  assert.equal(tp.weights['架构设计'], 1.75)

  const forageRes = await runCuriosityForage({ limit: 2 })
  assert.equal(forageRes.ok, true)
  assert.ok(forageRes.created.length >= 1)
  const fb = recordForageFeedback({ itemId: forageRes.created[0].id, action: 'like' })
  assert.equal(fb.ok, true)
  assert.ok(listForageBox().items.length >= 1)

  const outbox = createOutbox()
  const enq = outbox.enqueue({ platform: 'qq', targetLabel: '测试群', draftText: '早安测试' })
  assert.ok(enq && enq.id, 'outbox.enqueue 应返回入队条目对象')
  assert.equal(outbox.list().items.length, 1)

  assert.ok(fs.existsSync(resolveStateDbPath()), '应生成统一的 feiyu-state.sqlite 数据库文件')
  closeAllStateDbs()
})
