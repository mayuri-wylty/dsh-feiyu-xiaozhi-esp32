// ESP32 形象流水线 · PNG 序列 → 循环 GIF（ffmpeg）
//
// 滤镜链（契约 §5 / docs/ESP32-AVATAR.md）：
//   lanczos 缩到 spec 宽高 → palettegen（spec.colors 色）→ paletteuse bayer → -loop 0
//
// 编码后一律过 checkGif（尺寸 / ≥2 帧 / NETSCAPE2.0 循环 / 单文件上限），
// 不过就抛带中文原因的错，绝不把半成品留给 pack。
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { config } from '../lib/config.mjs'
import { dataPath } from '../lib/paths.mjs'
import { FIRMWARE_EMOTIONS } from '../../lib/esp32/contracts.js'
import { GIF_SPEC, loadMapping, resolveEmotion } from './mapping.mjs'
import { checkGif, inspectGif } from './gif-check.mjs'
import { decodeGrayFrames, pickLoopWindow } from './seam.mjs'

const DEFAULT_AVATAR_ROOT = dataPath('avatar')
const DEFAULT_MAPPING = fileURLToPath(new URL('./emotions.example.json', import.meta.url))

/** ffmpeg 参数里统一用正斜杠路径（Windows 反斜杠在 filter_complex 里容易被转义）。 */
export function toFfmpegPath(filePath) {
  return String(filePath).replace(/\\/g, '/')
}

/** 探测一个可执行文件能否运行（`-version` 退出码 0）。 */
export function canRunBinary(bin, { timeoutMs = 5000 } = {}) {
  if (!bin) return false
  try {
    const result = spawnSync(bin, ['-version'], { stdio: 'ignore', timeout: timeoutMs, windowsHide: true })
    return result.status === 0
  } catch {
    return false
  }
}

/** 流水线自带的 ffmpeg 缓存位置（avatar setup 也可把下载的静态包解到这里）。 */
export function cachedFfmpegCandidates() {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  return [
    dataPath('avatar', 'cache', 'ffmpeg', exe),
    dataPath('avatar', 'cache', 'ffmpeg', 'bin', exe),
  ]
}

/**
 * 选 ffmpeg：显式参数 → config().avatar.ffmpeg → config().rvc.ffmpeg
 * → 流水线缓存（avatar/cache/ffmpeg）→ PATH 里的 ffmpeg。
 * 只做存在性/可运行性检查，不抛异常（调用方决定缺 ffmpeg 时怎么报错）。
 *
 * @param {object} [cfg]
 * @param {{explicit?:string, probe?:boolean, exists?:Function, canRun?:Function}} [options]
 * @returns {{found:boolean,path:string|null,source:string|null,candidates:string[]}}
 */
export function resolveFfmpeg(cfg = config(), options = {}) {
  const { explicit, probe = true, exists = fs.existsSync, canRun = canRunBinary } = options
  const entries = [
    { value: explicit, source: '--ffmpeg' },
    { value: cfg?.avatar?.ffmpeg, source: 'avatar.ffmpeg' },
    { value: cfg?.rvc?.ffmpeg, source: 'rvc.ffmpeg' },
    ...cachedFfmpegCandidates().map((value) => ({ value, source: 'avatar.cache' })),
    { value: 'ffmpeg', source: 'PATH' },
  ]
  const tried = []
  for (const entry of entries) {
    const value = typeof entry.value === 'string' ? entry.value.trim() : ''
    if (!value) continue
    tried.push(`${entry.source}: ${value}`)
    if (value === 'ffmpeg') {
      // PATH 里的 ffmpeg 没有文件路径可查，必须真的跑一次 -version。
      if (canRun('ffmpeg')) return { found: true, path: 'ffmpeg', source: entry.source, candidates: tried }
      continue
    }
    let present = false
    try {
      present = exists(value)
    } catch {
      present = false
    }
    if (!present) continue
    if (probe && !canRun(value)) continue
    return { found: true, path: value, source: entry.source, candidates: tried }
  }
  return { found: false, path: null, source: null, candidates: tried }
}

/**
 * 拼 ffmpeg 参数（纯函数，方便单测）。
 *
 * startFrame / frameCount 给定时先 trim 出窗口再缩放：渲染会多渲一段导入帧，
 * 编码只取接缝最小的那 `frameCount` 帧（见 seam.mjs）。trim 放在 scale 之前，
 * palettegen 也只看窗口内的帧。
 */
export function buildEncodeArgs({ framesPattern, outFile, width, height, fps, colors, startFrame, frameCount }) {
  if (typeof framesPattern !== 'string' || !framesPattern) throw new TypeError('buildEncodeArgs 需要 framesPattern')
  if (typeof outFile !== 'string' || !outFile) throw new TypeError('buildEncodeArgs 需要 outFile')
  const w = Math.max(2, Math.round(Number(width) || 120))
  const h = Math.max(2, Math.round(Number(height) || 120))
  const rate = Math.max(1, Number(fps) || 12)
  const palette = Math.max(2, Math.min(256, Math.round(Number(colors) || 64)))
  const start = Number.isInteger(startFrame) && startFrame > 0 ? startFrame : 0
  const count = Number.isInteger(frameCount) && frameCount > 0 ? frameCount : 0
  // 窗口从第 0 帧开始（start=0）时也必须 trim：否则会把渲染多出来的导入帧
  // 全部编进 GIF，帧数/循环点都不对。count>0 表示调用方明确要一个窗口。
  const trim = count > 0
    ? `trim=start_frame=${start}:end_frame=${start + count},setpts=PTS-STARTPTS,`
    : ''
  const filter =
    `[0:v]${trim}scale=${w}:${h}:flags=lanczos,split[a][b];` +
    `[a]palettegen=max_colors=${palette}:stats_mode=full[p];` +
    `[b][p]paletteuse=dither=bayer:bayer_scale=5:alpha_threshold=128`
  return [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-framerate',
    String(rate),
    '-i',
    toFfmpegPath(framesPattern),
    '-filter_complex',
    filter,
    '-loop',
    '0',
    toFfmpegPath(outFile),
  ]
}

/** 统计目录里的帧文件。 */
export function countFrames(framesDir) {
  try {
    return fs.readdirSync(framesDir).filter((f) => /^frame-\d{4}\.png$/.test(f)).length
  } catch {
    return 0
  }
}

/** 跑一条 ffmpeg，失败时把 stderr 末尾带出来（静默失败最坑）。 */
function runFfmpeg(bin, args, { timeoutMs = 180_000 } = {}) {
  try {
    return execFileSync(bin, args, {
      encoding: 'utf8',
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (err) {
    const tail = String(err?.stderr || err?.stdout || err?.message || '')
      .trim()
      .split(/\r?\n/)
      .slice(-6)
      .join(' | ')
    if (err?.code === 'ETIMEDOUT') {
      throw new Error(`ffmpeg 编码超时（>${Math.round(timeoutMs / 1000)} 秒）：${path.basename(bin)}`)
    }
    throw new Error(`ffmpeg 编码失败（${path.basename(bin)}）：${tail.slice(0, 600) || '无错误输出'}`)
  }
}

/**
 * 编码单种情绪：PNG 序列 → GIF，并做结构校验。
 *
 * frames 给定时，从整段帧里挑一个长度刚好是 frames 的窗口（末帧→首帧帧差最小），
 * 这样渲染多出来的导入帧就被丢掉，循环回跳变小。挑窗失败（ffmpeg 解码出错、
 * 帧数不够）只记 warning，退回从头取，不阻断编码。
 */
export function encodeEmotion({ name, framesDir, outFile, spec, fps, frames, ffmpeg, log = () => {}, timeoutMs }) {
  const count = countFrames(framesDir)
  if (count === 0) {
    throw new Error(`没有可编码的帧：${framesDir}（先运行 avatar render）`)
  }
  const wanted = Number.isInteger(frames) && frames > 0 ? frames : count
  if (count < wanted) {
    throw new Error(`情绪 "${name}" 帧数不够：需要 ${wanted} 帧，目录里只有 ${count} 帧（重新 render）`)
  }

  let window = { start: 0, seam: null, median: 0, ratio: null, trimmed: false, candidates: 1 }
  if (count > wanted) {
    try {
      const decoded = decodeGrayFrames({
        ffmpeg,
        framesDir,
        count,
        width: spec.width,
        height: spec.height,
        fps,
        timeoutMs,
      })
      window = pickLoopWindow(decoded.frames, wanted)
    } catch (err) {
      log(`[encode] ! ${name}：取循环接缝失败，退回从头取帧（${err?.message ?? err}）`)
    }
  }

  const framesPattern = path.join(framesDir, 'frame-%04d.png')
  const args = buildEncodeArgs({
    framesPattern,
    outFile,
    width: spec.width,
    height: spec.height,
    fps,
    colors: spec.colors,
    startFrame: window.trimmed ? window.start : 0,
    frameCount: wanted,
  })
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  log(
    `[encode] ${name.padEnd(12)} ${count} 帧 @ ${fps}fps` +
      (window.trimmed ? `（取 ${window.start + 1}–${window.start + wanted} 帧，接缝 ${fmtSeam(window)}）` : '') +
      ` → ${outFile}`,
  )
  runFfmpeg(ffmpeg, args, { timeoutMs })

  if (!fs.existsSync(outFile)) {
    throw new Error(`ffmpeg 没有生成 GIF：${outFile}`)
  }
  const buffer = fs.readFileSync(outFile)
  const check = checkGif(buffer, {
    width: spec.width,
    height: spec.height,
    maxBytesPerGif: spec.maxBytesPerGif,
  })
  if (!check.ok) {
    throw new Error(
      `GIF 不合规：${name}（${outFile}）\n- ${check.issues.join('\n- ')}\n` +
        '可尝试：降低 spec.colors（例如 32）/ 缩短 durationMs / 检查映射里的 fps。',
    )
  }
  const info = inspectGif(buffer)
  if (info.frames !== wanted) {
    log(`[encode] ! ${name}：GIF 实际 ${info.frames} 帧，预期 ${wanted} 帧（ffmpeg trim 丢帧）`)
  }
  return {
    name,
    file: outFile,
    bytes: buffer.length,
    frames: info.frames,
    width: info.width,
    height: info.height,
    looped: info.looped,
    sourceFrames: count,
    window,
  }
}

/** 接缝信息压成一句：绝对帧差 + 相对相邻帧中位数的倍数。 */
export function fmtSeam(window) {
  if (!window || window.seam === null || window.seam === undefined) return '未测'
  const seam = window.seam.toFixed(2)
  if (!Number.isFinite(window.ratio)) return `帧差 ${seam}`
  return `帧差 ${seam}（${window.ratio.toFixed(1)}× 相邻帧）`
}

/** 按情绪映射算帧率/时长（与 render.mjs 的规则一致）。 */
function planOf(mapping, only) {
  const spec = mapping.spec
  const names = only ? [String(only).trim()] : [...FIRMWARE_EMOTIONS]
  if (only && !FIRMWARE_EMOTIONS.includes(names[0])) {
    throw new Error(`未知情绪：${only}（必须是固件 21 个表情名之一）`)
  }
  return names.map((name) => {
    const { entry } = resolveEmotion(mapping, name)
    let durationMs = entry?.durationMs
    if (!Number.isFinite(durationMs)) {
      const range = Array.isArray(spec.durationMs) ? spec.durationMs.filter((v) => Number.isFinite(v) && v > 0) : []
      durationMs = range.length >= 2 ? Math.round((range[0] + range[1]) / 2) : (range[0] || 2500)
    }
    const fps = Number.isFinite(entry?.fps) ? entry.fps : spec.fps
    return { name, fps, durationMs, frames: Math.max(2, Math.round(fps * durationMs / 1000)) }
  })
}

/**
 * 编码全部（或 --only 指定）情绪。
 *
 * @param {{
 *   root?:string, mappingPath?:string, only?:string,
 *   width?:number, height?:number, colors?:number,
 *   ffmpeg?:string, cfg?:object, log?:Function, timeoutMs?:number
 * }} [options]
 */
export async function encode(options = {}) {
  const {
    root = DEFAULT_AVATAR_ROOT,
    mappingPath = DEFAULT_MAPPING,
    only,
    cfg = config(),
    log = console.log,
    timeoutMs,
  } = options

  const resolved = resolveFfmpeg(cfg, { explicit: options.ffmpeg || options.ffmpegPath })
  if (!resolved.found) {
    throw new Error(
      '未找到 ffmpeg：已尝试 config().avatar.ffmpeg / config().rvc.ffmpeg / ' +
        'avatar/cache/ffmpeg / PATH。\n' +
        '请把 ffmpeg 放到 ' + dataPath('avatar', 'cache', 'ffmpeg') + '（或把 ffmpeg 放进 PATH），' +
        '也可以在 feiyu.config.json 的 avatar.ffmpeg 写绝对路径，或用 avatar encode --ffmpeg <路径> 临时指定。',
    )
  }

  const mapping = loadMapping(mappingPath)
  for (const warning of mapping.warnings || []) log(`[encode] ! ${warning}`)
  const spec = {
    ...GIF_SPEC,
    ...mapping.spec,
    ...(Number(options.width) ? { width: Number(options.width) } : {}),
    ...(Number(options.height) ? { height: Number(options.height) } : {}),
    ...(Number(options.colors) ? { colors: Number(options.colors) } : {}),
  }
  const plan = planOf({ ...mapping, spec }, only)
  const framesRoot = path.join(root, 'frames')
  const gifRoot = path.join(root, 'gif')
  fs.mkdirSync(gifRoot, { recursive: true })

  log(`[encode] ffmpeg：${resolved.path}（来源 ${resolved.source}）`)
  log(`[encode] 目标：${spec.width}×${spec.height}，${spec.colors} 色，≤ ${spec.maxBytesPerGif} 字节/GIF`)

  const gifs = []
  let totalBytes = 0
  for (const item of plan) {
    const framesDir = path.join(framesRoot, item.name)
    const count = countFrames(framesDir)
    if (count === 0) {
      throw new Error(`情绪 "${item.name}" 没有帧：${framesDir}\n先运行：node tools/feiyu.mjs avatar render${only ? ` --only ${only}` : ''}`)
    }
    // render 会多渲一段导入帧（leadFrames），所以允许 count ≥ item.frames：
    // 多出来的部分由 encodeEmotion 挑接缝最小的窗口。少了就不行。
    if (count < item.frames) {
      throw new Error(
        `情绪 "${item.name}" 帧数不够：映射要求至少 ${item.frames} 帧，目录里只有 ${count} 帧。` +
          '帧目录可能来自旧映射或上次渲染中断，请重新 render 这一种情绪。',
      )
    }
    const outFile = path.join(gifRoot, `${item.name}.gif`)
    const result = encodeEmotion({
      name: item.name,
      framesDir,
      outFile,
      spec,
      fps: item.fps,
      frames: item.frames,
      ffmpeg: resolved.path,
      log,
      timeoutMs,
    })
    gifs.push(result)
    totalBytes += result.bytes
    log(`[encode] ${item.name.padEnd(12)} ${result.bytes} 字节，${result.frames} 帧，循环=${result.looped}`)
  }

  const totalLimit = Number.isFinite(spec.maxTotalBytes) ? spec.maxTotalBytes : Infinity
  if (totalBytes > totalLimit) {
    throw new Error(
      `GIF 总体积超限：${totalBytes} 字节 > ${totalLimit} 字节（docs/ESP32-AVATAR.md：21 个合计 ≤ 2.7 MB）。` +
        '请降低颜色数或缩短时长。',
    )
  }

  return {
    ok: true,
    root,
    framesRoot,
    gifRoot,
    mappingPath,
    spec,
    ffmpeg: { path: resolved.path, source: resolved.source },
    gifs,
    totalBytes,
  }
}

export { DEFAULT_MAPPING, DEFAULT_AVATAR_ROOT }
