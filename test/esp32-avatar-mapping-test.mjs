// ESP32 形象包 · B1 情绪映射（tools/avatar/mapping.mjs）测试
//
// 覆盖：
// 1. GIF_SPEC 与契约 §5.1 的数值一致且冻结；
// 2. emotions.example.json 覆盖固件 21 个表情名、校验全绿；
// 3. 缺键 → 逐条 warning、ok 仍为 true、mapping 用 neutral 补齐；
// 4. 多出未知键 → error、ok 为 false；
// 5. 单条情绪 fps / durationMs 与 spec 的 width / colors 越界各一条 error；
// 6. resolveEmotion 对未知 / 缺失名字回退 neutral；
// 7. loadMapping 读盘成功，文件不存在 / 校验失败时抛中文原因。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { GIF_SPEC, loadMapping, resolveEmotion, validateMapping } from '../tools/avatar/mapping.mjs'
import { FIRMWARE_EMOTIONS } from '../lib/esp32/contracts.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const EXAMPLE_FILE = path.join(HERE, '..', 'tools', 'avatar', 'emotions.example.json')

/** 每次读一份全新的示例，避免用例之间互相污染。 */
function exampleRaw() {
  return JSON.parse(fs.readFileSync(EXAMPLE_FILE, 'utf8'))
}

test('GIF_SPEC 与契约 §5.1 一致且已冻结', () => {
  assert.deepEqual(GIF_SPEC, {
    width: 120,
    height: 120,
    fps: 12,
    colors: 64,
    maxBytesPerGif: 131072,
    maxTotalBytes: 2831155,
    durationMs: [2000, 3000],
  })
  assert.ok(Object.isFrozen(GIF_SPEC))
  assert.ok(Object.isFrozen(GIF_SPEC.durationMs))
})

test('emotions.example.json 覆盖 21 个固件表情且校验全绿', () => {
  const raw = exampleRaw()

  assert.deepEqual(
    Object.keys(raw.emotions).sort(),
    [...FIRMWARE_EMOTIONS].sort(),
    '示例必须正好覆盖固件 21 个键，不多不少',
  )

  const res = validateMapping(raw)
  assert.equal(res.ok, true, res.errors.join('；'))
  assert.equal(res.warnings.length, 0, `示例不应有 warning：${res.warnings.join('；')}`)
  assert.equal(res.mapping.name, 'Hiyori 示例')
  assert.equal(Object.keys(res.mapping.emotions).length, FIRMWARE_EMOTIONS.length)
})

test('缺 3 个键：3 条 warning、仍 ok，mapping 用 neutral 补齐', () => {
  const raw = exampleRaw()
  const missing = ['cool', 'silly', 'confused']
  for (const key of missing) delete raw.emotions[key]

  const res = validateMapping(raw)
  assert.equal(res.ok, true, res.errors.join('；'))
  assert.equal(res.warnings.length, 3)
  for (const key of missing) {
    assert.ok(res.warnings.some((w) => w.includes(key)), `warning 应点名 ${key}`)
    assert.ok(Object.hasOwn(res.mapping.emotions, key), `mapping 应补上 ${key}`)
    assert.deepEqual(res.mapping.emotions[key], res.mapping.emotions.neutral)
  }
  assert.equal(Object.keys(res.mapping.emotions).length, FIRMWARE_EMOTIONS.length)
})

test('多出未知键：errors 非空且 ok === false', () => {
  const raw = exampleRaw()
  raw.emotions.unknownEmotion = { motion: 'Idle', expression: null }

  const res = validateMapping(raw)
  assert.equal(res.ok, false)
  assert.ok(res.errors.length >= 1)
  assert.ok(res.errors.some((e) => e.includes('unknownEmotion')), res.errors.join('；'))
})

test('单条情绪 fps 越界返回一条 error', () => {
  const raw = exampleRaw()
  raw.emotions.happy.fps = 30

  const res = validateMapping(raw)
  assert.equal(res.ok, false)
  assert.equal(res.errors.length, 1, res.errors.join('；'))
  assert.match(res.errors[0], /fps/)
})

test('单条情绪 durationMs 越界返回一条 error', () => {
  const raw = exampleRaw()
  raw.emotions.happy.durationMs = 800

  const res = validateMapping(raw)
  assert.equal(res.ok, false)
  assert.equal(res.errors.length, 1, res.errors.join('；'))
  assert.match(res.errors[0], /durationMs/)
})

test('spec.width 不是 24 的倍数返回一条 error', () => {
  const raw = exampleRaw()
  raw.spec.width = 130

  const res = validateMapping(raw)
  assert.equal(res.ok, false)
  assert.equal(res.errors.length, 1, res.errors.join('；'))
  assert.match(res.errors[0], /width/)
})

test('spec.colors 越界返回一条 error', () => {
  const raw = exampleRaw()
  raw.spec.colors = 512

  const res = validateMapping(raw)
  assert.equal(res.ok, false)
  assert.equal(res.errors.length, 1, res.errors.join('；'))
  assert.match(res.errors[0], /colors/)
})

test('resolveEmotion：未知 / 缺失名字回退 neutral', () => {
  const { mapping } = validateMapping(exampleRaw())

  const unknown = resolveEmotion(mapping, 'not-an-emotion')
  assert.equal(unknown.fellBack, true)
  assert.deepEqual(unknown.entry, mapping.emotions.neutral)

  const missing = resolveEmotion(mapping, undefined)
  assert.equal(missing.fellBack, true)
  assert.deepEqual(missing.entry, mapping.emotions.neutral)

  const hit = resolveEmotion(mapping, 'happy')
  assert.equal(hit.fellBack, false)
  assert.deepEqual(hit.entry, mapping.emotions.happy)
})

test('loadMapping 读取示例并返回 { spec, emotions, source }', () => {
  const loaded = loadMapping(EXAMPLE_FILE)

  assert.equal(loaded.source, path.resolve(EXAMPLE_FILE))
  assert.deepEqual(loaded.spec.durationMs, [2400, 3000], '示例的 spec 覆盖应被保留')
  assert.equal(loaded.spec.width, 120)
  assert.equal(loaded.spec.height, 120)
  assert.equal(Object.keys(loaded.emotions).length, FIRMWARE_EMOTIONS.length)
  assert.ok(loaded.emotions.happy)
})

test('loadMapping 文件不存在时抛中文原因', () => {
  const file = path.join(os.tmpdir(), `feiyu-avatar-missing-${process.pid}-${Date.now()}.json`)
  assert.equal(fs.existsSync(file), false)

  assert.throws(
    () => loadMapping(file),
    (err) => {
      assert.match(err.message, /映射文件不存在/)
      assert.ok(err.message.includes(file))
      return true
    },
  )
})

test('loadMapping 校验不通过时抛中文原因', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-avatar-map-'))
  try {
    const raw = exampleRaw()
    raw.emotions.typoEmotion = { motion: 'Idle', expression: null }
    const file = path.join(dir, 'emotions.json')
    fs.writeFileSync(file, JSON.stringify(raw))

    assert.throws(() => loadMapping(file), /映射文件校验不通过/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
