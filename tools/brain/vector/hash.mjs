// brain/vector/hash —— 零依赖 hash 向量：字符 bigram 投影到 dim 维，int8 + base64。
//
// 这不是"语义 embedding"，只是**词面近邻的廉价替身**：
//   · 确定性：同样的文本永远得到同样的向量（可重跑、可对账）；
//   · 零依赖：不用 node-gyp、不下载模型、不联网；
//   · 默认 weight=0：接入 recall 时不会改变现有排序（见 vector/index.mjs）。
// 需要真语义时把 provider 换成 http（全局 fetch），存储格式不变。

const SIGNED_MAX = 127

/** 文本归一化：小写、去 CQ 码/标点/空白。 */
export function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\[CQ:[^\]]*\]/g, ' ')
    .replace(/\[\[[^\]]*\]\]/g, ' ')
    .replace(/[\s，。！？、,.!?：:；;“”"'（）()《》「」【】\-—_/\\|@#*~`]/g, '')
}

/** 词元：英文/数字整词（>=2）+ 中文 bigram；整段只有一个字符时保留它。 */
export function tokensOf(text) {
  const t = normalize(text)
  const out = []
  for (const w of t.match(/[a-z0-9]{2,}/g) || []) out.push(w)
  const zh = t.replace(/[a-z0-9]+/g, '')
  if (zh.length === 1) out.push(zh)
  for (let i = 0; i + 1 < zh.length; i++) out.push(zh.slice(i, i + 2))
  return out
}

/** FNV-1a 32-bit（纯 JS，跨平台稳定）。 */
function fnv1a(str, seed = 0x811c9dc5) {
  let h = seed >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

/** 量化到 int8（按最大绝对值缩放，全零保持全零）。 */
export function quantize(values, dim = values.length) {
  const out = new Int8Array(Math.max(0, Math.floor(dim)))
  const n = Math.min(out.length, values.length)
  let maxAbs = 0
  for (let i = 0; i < n; i++) {
    const v = Number(values[i]) || 0
    if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v)
  }
  if (!maxAbs) return out
  const scale = SIGNED_MAX / maxAbs
  for (let i = 0; i < n; i++) {
    const v = Math.round((Number(values[i]) || 0) * scale)
    out[i] = Math.max(-SIGNED_MAX, Math.min(SIGNED_MAX, v))
  }
  return out
}

/**
 * 文本 → Int8Array(dim)。token 的哈希决定落在哪一维、第二个哈希决定正负号。
 * @param {string} text
 * @param {{dim?:number}} [opts]
 */
export function hashVec(text, { dim = 128 } = {}) {
  const d = Math.max(8, Math.floor(Number(dim) || 128))
  const acc = new Float64Array(d)
  const counts = new Map()
  for (const tk of tokensOf(text)) counts.set(tk, (counts.get(tk) || 0) + 1)
  for (const [tk, count] of counts) {
    const h1 = fnv1a(tk, 0x811c9dc5)
    const h2 = fnv1a(tk, 0x7f4a7c15)
    const idx = h1 % d
    const sign = (h2 & 1) ? 1 : -1
    acc[idx] += sign * (1 + Math.log(1 + count))
  }
  return quantize(acc, d)
}

/** Int8Array / 普通数组 → base64（按字节，保留符号）。 */
export function encodeVec(vec) {
  const i8 = vec instanceof Int8Array ? vec : Int8Array.from(vec || [])
  return Buffer.from(i8.buffer, i8.byteOffset, i8.byteLength).toString('base64')
}

/** base64 → Int8Array（拷贝，避免共享 Buffer 池）。 */
export function decodeVec(b64) {
  const buf = Buffer.from(String(b64 || ''), 'base64')
  return new Int8Array(buf.buffer, buf.byteOffset, buf.length).slice()
}

export function cosine(a, b) {
  const va = a instanceof Int8Array ? a : (typeof a === 'string' ? decodeVec(a) : Int8Array.from(a || []))
  const vb = b instanceof Int8Array ? b : (typeof b === 'string' ? decodeVec(b) : Int8Array.from(b || []))
  const n = Math.min(va.length, vb.length)
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < n; i++) {
    dot += va[i] * vb[i]
    na += va[i] * va[i]
    nb += vb[i] * vb[i]
  }
  if (!na || !nb) return 0
  return dot / (Math.sqrt(na) * Math.sqrt(nb))
}

/**
 * 统一出口：{vec(base64), dim, model}。
 * @param {string} text
 * @param {{dim?:number, model?:string}} [opts]
 */
export function embed(text, { dim = 128, model = '' } = {}) {
  const d = Math.max(8, Math.floor(Number(dim) || 128))
  return {
    vec: encodeVec(hashVec(text, { dim: d })),
    dim: d,
    model: String(model || `hash-v1-d${d}`),
  }
}

/** 把外部 embedding（float 数组）存成同一种 int8/base64 形状。 */
export function embedFromValues(values, { model = '', dim } = {}) {
  const arr = Array.isArray(values) ? values : []
  const d = Math.max(1, Math.floor(Number(dim) || arr.length))
  return { vec: encodeVec(quantize(arr, d)), dim: d, model: String(model || 'external') }
}
