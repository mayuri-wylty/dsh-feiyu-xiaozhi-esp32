// ESP32 形象包 —— 情绪映射文件（emotions.json）的读取与校验。
//
// 映射文件的键必须与固件 SetEmotion 认的名字（FIRMWARE_EMOTIONS）完全一致：
//   · 少键 → 渲染流水线回退 neutral / 底包原表情，记 warning，不阻断；
//   · 多键 → 固件不认，写进包里是死数据，记 error，拒绝加载。
//
// 本文件只做「读盘 + 校验 + 查表」，不渲染、不碰网络，方便单独测试。
import fs from 'node:fs'
import path from 'node:path'
import { FIRMWARE_EMOTIONS } from '../../lib/esp32/contracts.js'

/** 渲染默认规格（契约 §5.1）。width/height 取 24 的倍数，方便固件按整数倍缩放。 */
export const GIF_SPEC = Object.freeze({
  width: 120,
  height: 120,
  fps: 12,
  colors: 64,
  maxBytesPerGif: 131072,
  maxTotalBytes: 2831155,
  durationMs: Object.freeze([2000, 3000]),
  // 取景：zoom=1 是整只模型缩进画布，120×120 上脸只有十几个像素，表情看不出来。
  // 示例映射默认推到上半身（头部占满画面）；换成自己的模型时按模型比例改。
  zoom: 1,
  xOffset: 0,
  yOffset: 0,
})

/** 顶层没写 name 时的形象名。 */
const DEFAULT_NAME = '未命名形象'
/** neutral 本身也缺失时的最小兜底（正常映射不会走到这里）。 */
const DEFAULT_NEUTRAL = Object.freeze({ motion: '', expression: null })

/** 只认普通对象：数组、null、类实例都不算。 */
const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
/** 数值校验统一走这里，NaN / Infinity / 字符串都算不合格。 */
const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v)
/** 错误信息里展示原值；不用模板字符串直接拼 Symbol/BigInt，避免校验函数自己抛错。 */
const show = (v) => (typeof v === 'string' ? JSON.stringify(v) : String(v))

/**
 * 校验一份映射 JSON（不抛异常，坏数据全部进 errors/warnings）。
 *
 * @param {unknown} raw JSON.parse 的结果或任意对象
 * @returns {{ok:boolean, errors:string[], warnings:string[], mapping:{name:string, spec:object, emotions:Record<string, object>}}}
 */
export function validateMapping(raw) {
  const errors = []
  const warnings = []

  if (!isPlainObject(raw)) {
    errors.push('映射文件顶层必须是 JSON 对象')
  }
  const src = isPlainObject(raw) ? raw : {}

  const name = typeof src.name === 'string' && src.name.trim() ? src.name.trim() : DEFAULT_NAME
  const spec = normalizeSpec(src.spec, errors)
  const emotions = {}

  if (!isPlainObject(src.emotions)) {
    errors.push('emotions 必须是对象：键为固件表情名（neutral / happy / …）')
  } else {
    // 未知键先报错：固件 SetEmotion 不认的名字，渲染出来也不会显示
    for (const key of Object.keys(src.emotions)) {
      if (!FIRMWARE_EMOTIONS.includes(key)) {
        errors.push(`未知情绪 "${key}"：不在固件 FIRMWARE_EMOTIONS 的 21 个名字里`)
      }
    }

    // 已知键逐项校验；无效项不写进 mapping（errors 已经能说明原因）
    for (const key of FIRMWARE_EMOTIONS) {
      if (!Object.hasOwn(src.emotions, key)) continue
      const entry = normalizeEmotion(key, src.emotions[key], errors)
      if (entry) emotions[key] = entry
    }

    // 缺键用 neutral 补齐：运行时按 neutral 渲染，打包时也可换回底包原表情
    const neutral = emotions.neutral ?? DEFAULT_NEUTRAL
    for (const key of FIRMWARE_EMOTIONS) {
      if (Object.hasOwn(src.emotions, key)) continue
      warnings.push(`缺少情绪 "${key}"：运行时会回退到 neutral 或底包原表情`)
      emotions[key] = neutral
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    mapping: { name, spec, emotions },
  }
}

/**
 * 读取映射文件并校验。
 * 文件不存在 / JSON 语法错误 / 校验不通过时抛出带中文原因的错误。
 *
 * @param {string} filePath 映射 JSON 路径
 * @returns {{name:string, spec:object, emotions:Record<string, object>, warnings:string[], source:string}}
 *   source 为绝对路径；warnings 是「缺键回退 neutral」之类的提示，调用方要打印出来
 */
export function loadMapping(filePath) {
  if (typeof filePath !== 'string' || !filePath.trim()) {
    throw new Error('映射文件路径为空：无法读取情绪映射')
  }

  let text
  try {
    text = fs.readFileSync(filePath, 'utf8')
  } catch (err) {
    if (err?.code === 'ENOENT') {
      throw new Error(
        `映射文件不存在：${filePath}（可复制 tools/avatar/emotions.example.json 后按模型修改）`,
      )
    }
    throw new Error(`映射文件读取失败：${filePath}（${err?.message ?? show(err)}）`)
  }

  let raw
  try {
    raw = JSON.parse(text)
  } catch (err) {
    throw new Error(`映射文件不是合法 JSON：${filePath}（${err?.message ?? show(err)}）`)
  }

  const result = validateMapping(raw)
  if (!result.ok) {
    throw new Error(`映射文件校验不通过：${filePath}\n- ${result.errors.join('\n- ')}`)
  }

  return {
    name: result.mapping.name,
    spec: result.mapping.spec,
    emotions: result.mapping.emotions,
    warnings: result.warnings,
    source: path.resolve(filePath),
  }
}

/**
 * 按名字取情绪项；未知 / 缺失一律回退 neutral。
 *
 * @param {{emotions?:Record<string, object>}} mapping validateMapping / loadMapping 的产物
 * @param {string} name 固件表情名
 * @returns {{entry: object|null, fellBack: boolean}}
 */
export function resolveEmotion(mapping, name) {
  const emotions = isPlainObject(mapping?.emotions) ? mapping.emotions : {}
  const key = typeof name === 'string' ? name.trim() : ''

  if (key && Object.hasOwn(emotions, key)) {
    const entry = emotions[key]
    if (entry) return { entry, fellBack: false }
  }

  return { entry: emotions.neutral ?? null, fellBack: true }
}

/**
 * 合并 spec 覆盖项并校验。
 * width / height：24 的倍数且 ≤ 240；colors：8–256 的整数；fps：6–24；
 * durationMs：两个 1000–5000 的数值组成的数组（写错会悄悄换成别的时长，必须拦下）。
 */
function normalizeSpec(rawSpec, errors) {
  let override = {}
  if (rawSpec !== undefined) {
    if (isPlainObject(rawSpec)) override = rawSpec
    else errors.push('spec 必须是对象')
  }

  const spec = { ...GIF_SPEC, ...override }

  for (const label of ['width', 'height']) {
    const v = spec[label]
    if (!Number.isInteger(v) || v <= 0 || v % 24 !== 0 || v > 240) {
      errors.push(`spec.${label} 必须是 24 的倍数且不超过 240（当前 ${show(v)}）`)
    }
  }
  if (!Number.isInteger(spec.colors) || spec.colors < 8 || spec.colors > 256) {
    errors.push(`spec.colors 必须是 8–256 之间的整数（当前 ${show(spec.colors)}）`)
  }
  if (!isFiniteNumber(spec.fps) || spec.fps < 6 || spec.fps > 24) {
    errors.push(`spec.fps 必须是 6–24 之间的数值（当前 ${show(spec.fps)}）`)
  }
  const duration = spec.durationMs
  if (!Array.isArray(duration) || duration.length !== 2 ||
      !duration.every((v) => isFiniteNumber(v) && v >= 1000 && v <= 5000) ||
      duration[0] > duration[1]) {
    errors.push(
      `spec.durationMs 必须是 [最短, 最长] 两个 1000–5000 之间的数值（当前 ${show(duration)}）；` +
        '单种情绪想换时长请写在 emotions.<名字>.durationMs',
    )
  }
  if (!isFiniteNumber(spec.zoom) || spec.zoom < 0.2 || spec.zoom > 8) {
    errors.push(`spec.zoom 必须是 0.2–8 之间的数值（当前 ${show(spec.zoom)}）`)
  }
  for (const label of ['xOffset', 'yOffset']) {
    if (!isFiniteNumber(spec[label]) || Math.abs(spec[label]) > 1000) {
      errors.push(`spec.${label} 必须是 -1000–1000 之间的数值（当前 ${show(spec[label])}）`)
    }
  }

  return spec
}

/**
 * 校验单个情绪项，返回归一化后的条目（只保留契约里的字段）。
 * 无效时也返回条目并记录 error，好让调用方一次看全所有问题。
 */
function normalizeEmotion(name, rawEntry, errors) {
  if (!isPlainObject(rawEntry)) {
    errors.push(`情绪 "${name}" 的配置必须是对象`)
    return null
  }

  const entry = {}

  if (typeof rawEntry.motion !== 'string') {
    errors.push(`情绪 "${name}" 的 motion 必须是字符串（可为空串）`)
  } else {
    entry.motion = rawEntry.motion
  }

  if (rawEntry.expression === null || typeof rawEntry.expression === 'string') {
    entry.expression = rawEntry.expression
  } else {
    errors.push(`情绪 "${name}" 的 expression 必须是字符串或 null`)
  }

  if (rawEntry.motionIndex !== undefined) {
    if (!Number.isInteger(rawEntry.motionIndex) || rawEntry.motionIndex < 0) {
      errors.push(`情绪 "${name}" 的 motionIndex 必须是 ≥ 0 的整数（当前 ${show(rawEntry.motionIndex)}）`)
    } else {
      entry.motionIndex = rawEntry.motionIndex
    }
  }

  if (rawEntry.params !== undefined) {
    if (!isPlainObject(rawEntry.params)) {
      errors.push(`情绪 "${name}" 的 params 必须是对象`)
    } else {
      entry.params = { ...rawEntry.params }
    }
  }

  if (rawEntry.fps !== undefined) {
    if (!isFiniteNumber(rawEntry.fps) || rawEntry.fps < 6 || rawEntry.fps > 24) {
      errors.push(`情绪 "${name}" 的 fps 必须是 6–24 之间的数值（当前 ${show(rawEntry.fps)}）`)
    } else {
      entry.fps = rawEntry.fps
    }
  }

  if (rawEntry.durationMs !== undefined) {
    if (!isFiniteNumber(rawEntry.durationMs) || rawEntry.durationMs < 1000 || rawEntry.durationMs > 5000) {
      errors.push(`情绪 "${name}" 的 durationMs 必须是 1000–5000 之间的数值（当前 ${show(rawEntry.durationMs)}）`)
    } else {
      entry.durationMs = rawEntry.durationMs
    }
  }

  return entry
}
