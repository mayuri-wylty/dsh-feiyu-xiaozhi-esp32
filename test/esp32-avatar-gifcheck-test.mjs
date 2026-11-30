// B2：GIF 结构解析与合规校验测试。
//
// 手写最小 GIF 字节，不依赖任何图片库：
//   GIF89a + 逻辑屏幕描述符 + 2 色全局颜色表
//   [+ NETSCAPE2.0 循环扩展]
//   + N 个图像描述符（每个带 LZW 最小码长和子块）
//   + 0x3B
// 解析器只关心结构与宽高/帧数/循环，不解码像素。

import test from 'node:test'
import assert from 'node:assert/strict'

import { checkGif, inspectGif } from '../tools/avatar/gif-check.mjs'

function u16(value) {
  const buffer = Buffer.alloc(2)
  buffer.writeUInt16LE(value, 0)
  return buffer
}

/**
 * 造一个最小合法 GIF。
 * 全局颜色表固定 2 项（packed=0x80），每帧 1x1。
 */
function makeGif({ width = 2, height = 3, frames = 2, loop = true, trailer = true } = {}) {
  const parts = [
    Buffer.from('GIF89a', 'latin1'),
    u16(width),
    u16(height),
    Buffer.from([0x80, 0x00, 0x00]), // GCT 标志 + 2 项；背景色 0；像素比 0
    Buffer.from([0x00, 0x00, 0x00, 0xff, 0xff, 0xff]), // GCT：黑 / 白
  ]

  if (loop) {
    // Application Extension: 0x21 0xFF, 块长 11, "NETSCAPE2.0",
    // 子块 03 01 <loop count LE16>, 结束 0x00
    parts.push(Buffer.from([0x21, 0xff, 0x0b]))
    parts.push(Buffer.from('NETSCAPE2.0', 'latin1'))
    parts.push(Buffer.from([0x03, 0x01, 0x00, 0x00, 0x00]))
  }

  for (let i = 0; i < frames; i++) {
    parts.push(Buffer.from([0x2c])) // 图像描述符
    parts.push(u16(0), u16(0), u16(1), u16(1))
    parts.push(Buffer.from([0x00])) // 无局部颜色表
    // LZW 最小码长 2；数据子块：长度 2 + 2 字节；结束 0x00
    parts.push(Buffer.from([0x02, 0x02, 0x44, 0x01, 0x00]))
  }

  if (trailer) parts.push(Buffer.from([0x3b]))
  return Buffer.concat(parts)
}

test('inspectGif 认出宽高、2 帧、NETSCAPE 循环', () => {
  const gif = makeGif({ width: 120, height: 120, frames: 2, loop: true })
  const info = inspectGif(gif)

  assert.equal(info.ok, true, info.reason)
  assert.equal(info.width, 120)
  assert.equal(info.height, 120)
  assert.equal(info.frames, 2)
  assert.equal(info.looped, true)
  assert.equal(info.animated, true)
  assert.equal(info.bytes, gif.length)
  assert.equal(info.reason, '')
})

test('GIF87a 也认', () => {
  const gif = Buffer.from(makeGif({ width: 8, height: 9 }))
  gif.write('GIF87a', 0, 'latin1')
  const info = inspectGif(gif)
  assert.equal(info.ok, true, info.reason)
  assert.equal(info.width, 8)
  assert.equal(info.height, 9)
})

test('去掉 NETSCAPE 循环块 → looped:false，checkGif 报 issue', () => {
  const gif = makeGif({ width: 2, height: 3, frames: 2, loop: false })
  const info = inspectGif(gif)
  assert.equal(info.ok, true, info.reason)
  assert.equal(info.looped, false)
  assert.equal(info.frames, 2)
  assert.equal(info.animated, true)

  const check = checkGif(gif, { width: 2, height: 3, maxBytesPerGif: gif.length })
  assert.equal(check.ok, false)
  assert.ok(check.issues.some((issue) => issue.includes('NETSCAPE2.0')))
})

test('单帧 → animated:false，checkGif 报帧数 issue', () => {
  const gif = makeGif({ width: 2, height: 3, frames: 1, loop: true })
  const info = inspectGif(gif)
  assert.equal(info.ok, true, info.reason)
  assert.equal(info.frames, 1)
  assert.equal(info.animated, false)

  const check = checkGif(gif, { width: 2, height: 3, maxBytesPerGif: gif.length })
  assert.equal(check.ok, false)
  assert.ok(check.issues.some((issue) => issue.includes('帧数不足')))
  // 单帧但循环块在：不应误报 looped。
  assert.ok(!check.issues.some((issue) => issue.includes('NETSCAPE2.0')))
})

test('截断的 GIF → ok:false 且不抛异常', () => {
  const gif = makeGif({ width: 4, height: 5, frames: 2, loop: true })
  const cuts = [0, 5, 10, 13, 20, 30, gif.length - 1]

  for (const cut of cuts) {
    let info
    assert.doesNotThrow(() => {
      info = inspectGif(gif.subarray(0, cut))
    }, `截断到 ${cut} 字节不应抛异常`)
    assert.equal(info.ok, false, `截断到 ${cut} 字节应判失败`)
    assert.ok(info.reason.length > 0)
  }

  // 解析失败时 checkGif 把原因塞进 issues，同样不抛。
  let check
  assert.doesNotThrow(() => {
    check = checkGif(gif.subarray(0, 10), { width: 4, height: 5 })
  })
  assert.equal(check.ok, false)
  assert.match(check.issues[0], /解析失败/)
})

test('不是 GIF / 非 Buffer 的处理', () => {
  const notGif = Buffer.from('NOTGIF89a....', 'latin1')
  const info = inspectGif(notGif)
  assert.equal(info.ok, false)
  assert.match(info.reason, /不是 GIF/)

  assert.throws(() => inspectGif('not-a-buffer'), TypeError)
})

test('checkGif：尺寸 / 体积不符时逐条列出 issue', () => {
  const gif = makeGif({ width: 120, height: 120, frames: 2, loop: true })

  const passing = checkGif(gif, {
    width: 120,
    height: 120,
    maxBytesPerGif: gif.length,
  })
  assert.deepEqual(passing, { ok: true, issues: [] })

  const failing = checkGif(gif, { width: 64, height: 96, maxBytesPerGif: 1 })
  assert.equal(failing.ok, false)
  assert.ok(failing.issues.some((issue) => issue.includes('宽度不符')))
  assert.ok(failing.issues.some((issue) => issue.includes('高度不符')))
  assert.ok(failing.issues.some((issue) => issue.includes('体积超限')))
})

test('checkGif 允许缺省 spec（只查结构与动画硬性要求）', () => {
  const gif = makeGif({ width: 7, height: 7, frames: 3, loop: true })
  assert.deepEqual(checkGif(gif), { ok: true, issues: [] })
})
