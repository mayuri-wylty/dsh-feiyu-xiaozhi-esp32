// ESP32 形象流水线 · 循环接缝取窗
//
// 问题：GIF 是「播完跳回第一帧」，首尾帧差多大，回跳就有多明显。
// 渲染时每种情绪多渲一段（leadMs），编码时在整段里挑一个长度刚好是
// GIF 帧数的窗口，让「末帧 → 首帧」的帧差最小。
//
// 只用 ffmpeg 解码（不引新依赖）：一次调用把整个帧序列解成灰度 rawvideo，
// 在 Node 里算平均绝对差（MAD）。取窗逻辑是纯函数，方便单测。
import { execFileSync } from 'node:child_process'
import path from 'node:path'

/** 与 encode.mjs 的 toFfmpegPath 一致；这里单独写一份是为了避免 encode ↔ seam 循环导入。 */
function toFfmpegPath(filePath) {
  return String(filePath).replace(/\\/g, '/')
}

/** 两帧灰度图的平均绝对差（0–255）。尺寸不同直接抛错（调用方保证一致）。 */
export function madGray(a, b) {
  if (!a || !b || a.length !== b.length) throw new Error('madGray 需要两张同尺寸的灰度帧')
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i])
  return a.length ? sum / a.length : 0
}

/** 相邻帧差的统计：中位数用来衡量「正常一帧动多少」，取窗时做归一化。 */
export function adjacentStats(frames) {
  const values = []
  for (let i = 1; i < frames.length; i++) values.push(madGray(frames[i - 1], frames[i]))
  if (!values.length) return { values, median: 0 }
  const sorted = [...values].sort((x, y) => x - y)
  const mid = Math.floor(sorted.length / 2)
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  return { values, median }
}

/**
 * 在帧序列里挑长度 length 的窗口，使「末帧→首帧」帧差最小。
 *
 * @param {Array<Uint8Array|Buffer>} frames 整段帧（已按 fps 连续渲染）
 * @param {number} length 窗口长度（= GIF 帧数）
 * @returns {{start:number, candidates:number, seam:number|null, median:number, ratio:number|null, trimmed:boolean}}
 *   ratio = 接缝帧差 / 相邻帧差中位数；越接近 1 越不容易看出回跳。
 */
export function pickLoopWindow(frames, length) {
  const total = Array.isArray(frames) ? frames.length : 0
  const size = Math.max(2, Math.floor(Number(length) || 0))
  const base = { start: 0, candidates: 1, seam: null, median: 0, ratio: null, trimmed: false }
  if (total <= size || size < 2) return base

  const { median } = adjacentStats(frames)
  let best = { start: 0, seam: Infinity }
  for (let start = 0; start + size <= total; start++) {
    const seam = madGray(frames[start + size - 1], frames[start])
    if (seam < best.seam) best = { start, seam }
  }
  return {
    start: best.start,
    candidates: total - size + 1,
    seam: best.seam,
    median,
    ratio: median > 0 ? best.seam / median : (best.seam === 0 ? 0 : null),
    trimmed: true,
  }
}

/**
 * 用 ffmpeg 把帧目录解码成灰度帧（缩到 spec 尺寸，与最终 GIF 观感一致）。
 * 一次调用解完整段；帧数对不上就抛错，调用方回退到不取窗。
 *
 * @param {{ffmpeg:string, framesDir:string, count:number, width:number, height:number,
 *          fps:number, timeoutMs?:number}} options
 * @returns {{frames:Buffer[], width:number, height:number, frameBytes:number}}
 */
export function decodeGrayFrames({ ffmpeg, framesDir, count, width, height, fps, timeoutMs = 120_000 }) {
  const w = Math.max(2, Math.round(Number(width) || 120))
  const h = Math.max(2, Math.round(Number(height) || 120))
  const rate = Math.max(1, Number(fps) || 12)
  const framesPattern = path.join(framesDir, 'frame-%04d.png')
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-framerate',
    String(rate),
    '-start_number',
    '1',
    '-i',
    toFfmpegPath(framesPattern),
    '-vf',
    `scale=${w}:${h}:flags=area`,
    '-pix_fmt',
    'gray',
    '-f',
    'rawvideo',
    '-',
  ]
  let buffer
  try {
    buffer = execFileSync(ffmpeg, args, {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 128 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (err) {
    const tail = String(err?.stderr || err?.stdout || err?.message || '')
      .trim()
      .split(/\r?\n/)
      .slice(-4)
      .join(' | ')
    throw new Error(`ffmpeg 解码帧失败（${path.basename(ffmpeg)}）：${tail.slice(0, 400) || '无错误输出'}`)
  }
  const frameBytes = w * h
  if (buffer.length === 0 || buffer.length % frameBytes !== 0) {
    throw new Error(`ffmpeg 解码出的数据不是整帧（${buffer.length} 字节，单帧 ${frameBytes} 字节）`)
  }
  const decoded = buffer.length / frameBytes
  if (Number.isFinite(count) && decoded !== count) {
    throw new Error(`ffmpeg 解码帧数不符：目录里 ${count} 帧，解出 ${decoded} 帧`)
  }
  const frames = []
  for (let i = 0; i < decoded; i++) {
    frames.push(buffer.subarray(i * frameBytes, (i + 1) * frameBytes))
  }
  return { frames, width: w, height: h, frameBytes }
}
