// ESP32 形象流水线 · 产物指纹
//
// 两个用途（都只读盘，不碰网络/浏览器）：
//   1. 判断形象包是否落后：manifest 里记下每个 GIF 的 SHA-256，
//      与当前 gif/ 目录比对 —— 重渲染后忘了重新 pack 的面板不能推旧包。
//   2. 判断帧目录来自哪种渲染：render 在 frames/.render-mode.json 写 mode，
//      pack / status 据此拒绝把 --shape 占位帧打进真实底包。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

/** frames 根目录下的渲染模式标记（每次 render 覆盖写）。 */
export const FRAMES_MODE_FILE = '.render-mode.json'

export function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

/**
 * 读 gif/ 下所有 GIF 的 { bytes, sha256 }。
 * 文件读不到就跳过（缺项交给 checkGif / 缺项逻辑报）。
 *
 * @param {string} gifRoot
 * @returns {Map<string, {bytes:number, sha256:string}>} 键是情绪名（不带 .gif）
 */
export function gifDigests(gifRoot) {
  const digests = new Map()
  let files = []
  try {
    files = fs.readdirSync(gifRoot)
  } catch {
    return digests
  }
  for (const file of files) {
    if (!file.endsWith('.gif')) continue
    try {
      const buffer = fs.readFileSync(path.join(gifRoot, file))
      digests.set(file.slice(0, -4), { bytes: buffer.length, sha256: sha256Hex(buffer) })
    } catch {
      /* 读不到就当不存在 */
    }
  }
  return digests
}

/**
 * 比较清单里记录的情绪指纹与当前 gif/ 目录。
 *
 * · 清单没记 sha256（旧包）或该情绪打包时就没有 GIF（sha256=null）→ 跳过，
 *   无法判断不代表过期，避免把旧清单误报成"过期"。
 * · 当前 gif/ 里已经没有这个 GIF → 跳过（缺项由别处报告）。
 *
 * @param {Array<{name:string, sha256?:string|null}>|undefined} manifestEmotions
 * @param {Map<string, {bytes:number, sha256:string}>} digests
 * @returns {{stale:string[]}} 打包后有改动的情绪名
 */
export function staleEmotions(manifestEmotions, digests) {
  const stale = []
  for (const item of Array.isArray(manifestEmotions) ? manifestEmotions : []) {
    if (!item || typeof item.name !== 'string') continue
    if (typeof item.sha256 !== 'string' || !item.sha256) continue
    const current = digests.get(item.name)
    if (!current) continue
    if (item.sha256 !== current.sha256) stale.push(item.name)
  }
  return { stale }
}

/**
 * 读 frames 根目录的渲染模式标记。
 * @param {string} framesRoot
 * @returns {'shape'|'model'|'unknown'}
 */
export function readFramesMode(framesRoot) {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(framesRoot, FRAMES_MODE_FILE), 'utf8'))
    return raw?.mode === 'shape' || raw?.mode === 'model' ? raw.mode : 'unknown'
  } catch {
    return 'unknown'
  }
}

/**
 * 写渲染模式标记（render 每次开始渲染时调用）。
 * @param {string} framesRoot
 * @param {'shape'|'model'} mode
 * @param {object} [extra]
 */
export function writeFramesMode(framesRoot, mode, extra = {}) {
  fs.mkdirSync(framesRoot, { recursive: true })
  const body = { version: 1, mode, at: Date.now(), ...extra }
  fs.writeFileSync(path.join(framesRoot, FRAMES_MODE_FILE), `${JSON.stringify(body, null, 2)}\n`, 'utf8')
}
