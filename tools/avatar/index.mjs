// ESP32 形象流水线 · 编排与产物（setup → render → encode → pack）
//
// 目录约定（契约 §5.1）：
//   dataPath('avatar')/cache/            依赖、Cubism Core、示例模型（不入库）
//   dataPath('avatar')/frames/<emotion>/ 中间 PNG
//   dataPath('avatar')/gif/<emotion>.gif 21 个循环 GIF
//   dataPath('avatar')/dist/             stock.bin / assets-<sha16>.bin / manifest.json
//
// 本文件不碰网络、不碰浏览器（那两件事分别在 setup.mjs / render.mjs），
// 方便在测试里注入假的阶段实现验证顺序。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { config } from '../lib/config.mjs'
import { dataPath } from '../lib/paths.mjs'
import { FIRMWARE_EMOTIONS } from '../../lib/esp32/contracts.js'
import { GIF_SPEC, loadMapping } from './mapping.mjs'
import { buildAssetsBin, parseAssetsBin, replaceEntries, MAX_PACK_BYTES } from './pack.mjs'
import { checkGif, inspectGif } from './gif-check.mjs'
import { gifDigests, readFramesMode, sha256Hex, staleEmotions } from './fingerprint.mjs'
import { resolveFfmpeg } from './encode.mjs'
import {
  DEFAULT_AVATAR_ROOT,
  VENDOR_LOCK_FILE,
  loadVendorLock,
  sha256Buffer,
  verifyVendorFile,
} from './setup.mjs'
import { render } from './render.mjs'
import { encode } from './encode.mjs'
import { setup } from './setup.mjs'

const DEFAULT_MAPPING = fileURLToPath(new URL('./emotions.example.json', import.meta.url))

/** 阶段顺序是契约：setup → render → encode → pack。 */
export const PIPELINE_STAGES = Object.freeze(['setup', 'render', 'encode', 'pack'])

/** 1×1 透明 GIF（合成底包占位用；不入库，只在 dataPath 里生成）。 */
const PLACEHOLDER_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64',
)

/** 原子写。 */
function writeAtomic(filePath, buffer) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = path.join(path.dirname(filePath), `.${path.basename(filePath)}.${process.pid}.${Date.now()}.part`)
  try {
    fs.writeFileSync(tmp, buffer)
    fs.renameSync(tmp, filePath)
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }) } catch { /* ignore */ }
    throw err
  }
}

/** manifest 里的 spec 只保留契约字段。 */
export function manifestSpec(spec) {
  return {
    width: spec.width,
    height: spec.height,
    fps: spec.fps,
    colors: spec.colors,
    maxBytesPerGif: spec.maxBytesPerGif,
  }
}

/**
 * 合成底包：只在没有真实 stock.bin 时用于跑通“GIF → assets.bin → manifest”链路。
 * **禁止推送到真机**（srmodels / 字体都是假数据）。manifest 会标记 stockSource=synthetic。
 */
export function syntheticStock(spec = GIF_SPEC) {
  const emoji = FIRMWARE_EMOTIONS.map((name) => ({ name, file: `${name}.gif` }))
  const index = Buffer.from(
    JSON.stringify(
      {
        version: 1,
        srmodels: 'srmodels.bin',
        text_font: 'font_puhui_14_1.bin',
        emoji_collection: emoji,
      },
      null,
      2,
    ),
    'utf8',
  )
  const entries = [
    { name: 'index.json', data: index },
    ...FIRMWARE_EMOTIONS.map((name) => ({
      name: `${name}.gif`,
      data: PLACEHOLDER_GIF,
      width: spec.width,
      height: spec.height,
    })),
    { name: 'srmodels.bin', data: Buffer.from('SYNTHETIC-SRMODELS-DO-NOT-PUSH') },
    { name: 'multinet_model.bin', data: Buffer.from('SYNTHETIC-MULTINET-DO-NOT-PUSH') },
    { name: 'font_puhui_14_1.bin', data: Buffer.from('SYNTHETIC-FONT-DO-NOT-PUSH') },
  ]
  return buildAssetsBin(entries)
}

/** 底包里值得写进 manifest.kept 的关键条目。 */
function importantKept(names) {
  return names.filter((name) => /^(srmodels|multinet_model|font_)/.test(name))
}

/**
 * 打包：GIF → assets-<sha16>.bin + manifest.json。
 *
 * 底包来源优先级：options.stockFile / options.stock（'synthetic' 允许合成）
 *   → <root>/cache/stock.bin → <root>/dist/stock.bin。
 * 没有底包时默认报错；只有显式 `stock:'synthetic'` 才用合成底包（禁止推真机）。
 *
 * @param {{
 *   root?:string, mappingPath?:string, stockFile?:string, stock?:string,
 *   name?:string, log?:Function
 * }} [options]
 */
export async function pack(options = {}) {
  const {
    root = DEFAULT_AVATAR_ROOT,
    mappingPath = DEFAULT_MAPPING,
    stockFile,
    stock,
    log = console.log,
  } = options

  const mapping = loadMapping(mappingPath)
  const spec = { ...GIF_SPEC, ...mapping.spec }
  const gifRoot = path.join(root, 'gif')
  const distDir = path.join(root, 'dist')
  fs.mkdirSync(distDir, { recursive: true })

  // 映射缺键（回退 neutral）要跟本包的警告一起写进清单，面板与 status 都能看到。
  const warnings = [...(mapping.warnings || [])]
  for (const warning of mapping.warnings || []) log(`[pack] ! ${warning}`)
  let stockBuffer = null
  let stockSource = null
  const useSynthetic = stock === 'synthetic' || options.syntheticStock === true

  if (useSynthetic) {
    // 显式合成底包：不查任何文件。以前会把合成底包留成 dist/stock.bin，
    // 下一次不带参数的 pack 就会把它当"真实底包"用 —— 必须避免。
    stockBuffer = syntheticStock(spec)
    stockSource = { type: 'synthetic' }
    warnings.push(
      '当前使用合成底包：srmodels / 字体都是占位数据，**只能用于验证流水线，禁止推送到真实设备**。' +
        '真实使用请把固件的原厂 assets.bin 放到 avatar/cache/stock.bin，或用 --stock 指定。',
    )
    log('[pack] ⚠ 使用合成底包（仅供流水线验证，禁止推真机）')
  } else {
    const explicitStock = stockFile || (stock && stock !== 'synthetic' ? stock : null)
    const candidates = [
      explicitStock,
      path.join(root, 'cache', 'stock.bin'),
      path.join(distDir, 'stock.bin'),
    ].filter((v) => typeof v === 'string' && v.trim())
    const foundStock = candidates.find((file) => {
      try { return fs.statSync(file).isFile() } catch { return false }
    })
    if (!foundStock) {
      throw new Error(
        '缺少底包 stock.bin（原厂 assets.bin）。\n' +
          '请任选一种方式提供：\n' +
          '  1) 把固件原厂 assets.bin 放到 avatar/cache/stock.bin；\n' +
          '  2) node tools/feiyu.mjs avatar pack --stock <assets.bin 路径>；\n' +
          '  3) 只验证流水线：加 --synthetic-stock（合成底包禁止推真机）。',
      )
    }
    stockBuffer = fs.readFileSync(foundStock)
    // 旧版本可能把合成底包留成了 stock.bin：内容完全一致就拒绝，别让占位 srmodels 混进真机包。
    if (sha256Buffer(stockBuffer) === sha256Buffer(syntheticStock(spec))) {
      throw new Error(
        `底包 ${foundStock} 是合成底包（srmodels / 字体都是占位数据），不能用来生成可推送的形象包。\n` +
          '请删除它，并把固件原厂 assets.bin 放到 avatar/cache/stock.bin（或用 --stock 指定）。',
      )
    }
    stockSource = { type: 'file', path: foundStock }
    log(`[pack] 底包：${foundStock}（${stockBuffer.length} 字节）`)
  }

  const parsedStock = parseAssetsBin(stockBuffer)
  if (!parsedStock.ok) throw new Error(`底包不是有效的 assets.bin：${parsedStock.reason}`)

  // --shape 渲染的是几何占位图形（只为验证链路）。打进真实底包会推上真机，
  // 设备上就只剩色块 —— 必须拦住，只允许配合成底包。
  const framesMode = readFramesMode(path.join(root, 'frames'))
  if (framesMode === 'shape' && stockSource.type !== 'synthetic') {
    throw new Error(
      '当前 frames/ 来自 avatar render --shape（几何占位图形），不能打进真实底包。\n' +
        '请先运行 node tools/feiyu.mjs avatar render（不带 --shape）重新渲染，再 pack。',
    )
  }

  // 真实底包留一份 dist/stock.bin 用于回滚；合成底包单独放 stock.synthetic.bin，绝不混用。
  const stockCopy = path.join(distDir, stockSource.type === 'synthetic' ? 'stock.synthetic.bin' : 'stock.bin')
  if (!fs.existsSync(stockCopy)) {
    writeAtomic(stockCopy, stockBuffer)
    log(`[pack] 已留存底包：${stockCopy}`)
  }

  // 收集 21 个 GIF；缺的记 missing，用底包原表情（若有）。
  const gifBuffers = new Map()
  const missing = []
  const invalid = []
  for (const name of FIRMWARE_EMOTIONS) {
    const file = path.join(gifRoot, `${name}.gif`)
    let buffer
    try {
      buffer = fs.readFileSync(file)
    } catch {
      missing.push(name)
      continue
    }
    const check = checkGif(buffer, {
      width: spec.width,
      height: spec.height,
      maxBytesPerGif: spec.maxBytesPerGif,
    })
    if (!check.ok) {
      invalid.push({ name, issues: check.issues })
      continue
    }
    gifBuffers.set(name, buffer)
  }
  if (invalid.length) {
    throw new Error(
      `GIF 不合规，拒绝打包：\n${invalid.map((item) => `- ${item.name}: ${item.issues.join('；')}`).join('\n')}`,
    )
  }
  if (gifBuffers.size === 0) {
    throw new Error('没有任何 GIF 可打包：先运行 avatar render + avatar encode。')
  }
  if (missing.length) {
    warnings.push(`缺少 GIF：${missing.join(', ')}（固件会回退到底包原表情或字形）`)
  }

  // 注意 replaceEntries 收到 Map 时会把 value 当 data；我们需要带宽高，所以传数组。
  const replacements = []
  for (const [name, data] of gifBuffers) {
    replacements.push({
      name: `${name}.gif`,
      data,
      width: spec.width,
      height: spec.height,
    })
  }

  // 真实底包的 index.json 引用的是 *.png；只把 GIF 塞进包而不改 index.json，
  // 固件仍会按旧文件名找 PNG，动图永远不会显示。这里把有 GIF 的情绪改成 <name>.gif，
  // 没有 GIF 的情绪保持原引用（固件继续显示底包原表情）。
  let indexLinked = false
  const stockIndex = parsedStock.entries.find((entry) => entry.name === 'index.json')
  if (!stockIndex) {
    warnings.push('底包没有 index.json：GIF 可能不会被固件引用')
  } else {
    let indexJson = null
    try {
      indexJson = JSON.parse(stockIndex.data.toString('utf8'))
    } catch (err) {
      warnings.push('底包 index.json 不是合法 JSON，未改写表情引用：' + (err?.message ?? err))
    }
    if (indexJson) {
      if (!Array.isArray(indexJson.emoji_collection)) indexJson.emoji_collection = []
      const byEmotion = new Map()
      for (const item of indexJson.emoji_collection) {
        if (item && typeof item.name === 'string') byEmotion.set(item.name, item)
      }
      for (const name of gifBuffers.keys()) {
        const item = byEmotion.get(name)
        if (item) {
          item.file = `${name}.gif`
        } else {
          const added = { name, file: `${name}.gif` }
          indexJson.emoji_collection.push(added)
          byEmotion.set(name, added)
        }
      }
      replacements.push({
        name: 'index.json',
        data: Buffer.from(`${JSON.stringify(indexJson, null, 2)}\n`, 'utf8'),
      })
      indexLinked = true
    }
  }

  const merged = replaceEntries(stockBuffer, replacements)
  if (merged.added.length && !indexLinked) {
    warnings.push(
      `底包原本没有这些条目，已追加但 index.json 未改写：${merged.added.join(', ')}`,
    )
  }
  if (merged.buffer.length > MAX_PACK_BYTES) {
    throw new Error(
      `形象包过大：${merged.buffer.length} 字节 > 上限 ${MAX_PACK_BYTES} 字节（4 MB，assets 分区 8 MB 要留余量）`,
    )
  }

  const sha256 = sha256Buffer(merged.buffer)
  const packId = `assets-${sha256.slice(0, 16)}`
  const fileName = `${packId}.bin`
  const packFile = path.join(distDir, fileName)
  writeAtomic(packFile, merged.buffer)

  // 自检：重新解析，确认 21 个（存在的）GIF 字节级一致、关键条目还在。
  const parsed = parseAssetsBin(merged.buffer)
  if (!parsed.ok) throw new Error(`打包后自检失败：${parsed.reason}`)
  const byName = new Map(parsed.entries.map((entry) => [entry.name, entry]))
  for (const [name, data] of gifBuffers) {
    const entry = byName.get(`${name}.gif`)
    if (!entry || !entry.data.equals(data)) {
      throw new Error(`打包后自检失败：${name}.gif 内容与源 GIF 不一致`)
    }
  }
  for (const keptName of merged.kept) {
    if (/^(srmodels|multinet_model)/.test(keptName) && !byName.has(keptName)) {
      throw new Error(`打包后自检失败：关键条目 ${keptName} 丢失（唤醒词会失效）`)
    }
  }

  const manifest = {
    version: 1,
    packId,
    name: String(options.name || mapping.name || '未命名形象'),
    file: fileName,
    sizeBytes: merged.buffer.length,
    sha256,
    createdAt: Date.now(),
    spec: manifestSpec(spec),
    // 每个 GIF 的 SHA-256：重渲染后没重新 pack 时，面板/status 靠它认出旧包。
    emotions: FIRMWARE_EMOTIONS.map((name) => {
      const buffer = gifBuffers.get(name)
      return {
        name,
        bytes: buffer?.length ?? 0,
        sha256: buffer ? sha256Hex(buffer) : null,
      }
    }),
    kept: importantKept(merged.kept),
    missing,
    stockSource: stockSource.type,
    framesMode,
    warnings,
  }
  const manifestFile = path.join(distDir, 'manifest.json')
  const manifestBuffer = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  writeAtomic(manifestFile, manifestBuffer)
  // 每个包再写一份同名 sidecar（assets-<sha16>.json）：manifest.json 只记最近一包，
  // 历史包靠 sidecar 确认来源（合成底包 / 缺情绪），面板才敢把它列为可推送。
  writeAtomic(path.join(distDir, `${packId}.json`), manifestBuffer)

  log(`[pack] 形象包：${packFile}`)
  log(`[pack] ${merged.buffer.length} 字节，sha256=${sha256.slice(0, 16)}…，替换 ${merged.replaced.length} 个条目，保留 ${merged.kept.length} 个条目`)
  if (missing.length) log(`[pack] 缺 ${missing.length} 个 GIF：${missing.join(', ')}`)

  return {
    ok: true,
    distDir,
    file: fileName,
    path: packFile,
    manifestPath: manifestFile,
    packId,
    sizeBytes: merged.buffer.length,
    sha256,
    replaced: merged.replaced,
    added: merged.added,
    kept: merged.kept,
    missing,
    stockSource,
    framesMode,
    manifest,
    warnings,
  }
}

/** 读 manifest 并核对包文件（status 用）。 */
function inspectPack(distDir, gifRoot) {
  const manifestFile = path.join(distDir, 'manifest.json')
  const base = { present: false, ok: false, manifestFile, manifest: null, warnings: [], issues: [] }
  let manifest
  try {
    manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
  } catch (err) {
    return { ...base, warnings: [`清单不存在或损坏：${err?.code === 'ENOENT' ? 'manifest.json 缺失' : err?.message || err}`] }
  }
  const issues = []
  const file = path.join(distDir, String(manifest.file || ''))
  let sizeBytes = null
  let sha256 = null
  try {
    const buffer = fs.readFileSync(file)
    sizeBytes = buffer.length
    sha256 = sha256Buffer(buffer)
  } catch {
    issues.push(`包文件不存在：${manifest.file || '(清单没写 file)'}`)
  }
  if (sizeBytes !== null) {
    if (Number.isFinite(manifest.sizeBytes) && manifest.sizeBytes !== sizeBytes) {
      issues.push(`大小与清单不符：清单 ${manifest.sizeBytes} 字节，实际 ${sizeBytes} 字节`)
    }
    if (manifest.sha256 && sha256 !== manifest.sha256) {
      issues.push('SHA-256 与清单不符（文件被替换或损坏）')
    }
    if (sizeBytes > MAX_PACK_BYTES) {
      issues.push(`包超过 4 MB（${sizeBytes} 字节）`)
    }
  }
  const emotions = Array.isArray(manifest.emotions) ? manifest.emotions : []
  const missing = Array.isArray(manifest.missing) ? manifest.missing : []
  if (manifest.stockSource === 'synthetic') {
    issues.push('合成底包（--synthetic-stock）只能验证流水线，禁止推送到真机')
  }
  if (manifest.framesMode === 'shape') {
    issues.push('这个包是用 --shape 占位帧打的，设备上只会显示色块，不能推送')
  }
  // 打包后又重渲染/重编码过：包里的 GIF 已经不是当前 gif/ 目录的内容，必须重新 pack。
  const { stale } = staleEmotions(emotions, gifRoot ? gifDigests(gifRoot) : new Map())
  if (stale.length) {
    issues.push(
      `形象包已过期：打包后 ${stale.length} 个 GIF 有改动（${stale.slice(0, 5).join('、')}${stale.length > 5 ? '…' : ''}），重新 pack`,
    )
  }
  return {
    present: true,
    ok: issues.length === 0,
    manifestFile,
    file,
    manifest: {
      packId: manifest.packId,
      name: manifest.name,
      file: manifest.file,
      sizeBytes: manifest.sizeBytes,
      sha256: manifest.sha256,
      createdAt: manifest.createdAt,
      spec: manifest.spec,
      emotions: emotions.length,
      missing,
      kept: manifest.kept,
      stockSource: manifest.stockSource,
      framesMode: manifest.framesMode || 'unknown',
    },
    sizeBytes,
    sha256,
    stale,
    issues,
    warnings: Array.isArray(manifest.warnings) ? manifest.warnings : [],
  }
}

/**
 * status 汇总（纯读盘，不联网）。
 * @param {{root?:string, cfg?:object, lockFile?:string, mappingPath?:string, spec?:object, ffmpeg?:string}} [options]
 *   mappingPath：与 render / encode 用同一份映射（自定义 spec 时不能拿默认值去校验 GIF）
 */
export function statusReport(options = {}) {
  const {
    root = DEFAULT_AVATAR_ROOT,
    cfg = config(),
    lockFile = VENDOR_LOCK_FILE,
    mappingPath = DEFAULT_MAPPING,
  } = options
  const cacheDir = path.join(root, 'cache')
  const gifRoot = path.join(root, 'gif')
  const distDir = path.join(root, 'dist')

  let spec = { ...GIF_SPEC }
  let mappingWarnings = []
  try {
    const mapping = loadMapping(mappingPath)
    spec = { ...spec, ...mapping.spec }
    mappingWarnings = mapping.warnings || []
  } catch (err) {
    /* 映射文件坏了不影响 status 展示基本结构，交给 render/encode 报错；这里把原因带出来 */
    mappingWarnings = [`映射文件不可用：${err?.message ?? err}`]
  }
  if (options.spec) spec = { ...spec, ...options.spec }

  let lock
  try {
    lock = loadVendorLock(lockFile)
  } catch (err) {
    const reason = String(err?.message ?? err)
    return {
      ok: true,
      root,
      mapping: mappingPath,
      mappingWarnings,
      spec,
      cache: { complete: false, vendors: [], cubismCore: null, model: null, error: reason },
      gifs: { count: 0, valid: 0, totalBytes: 0, items: [] },
      pack: { present: false, ok: false, manifest: null, warnings: [reason] },
      ffmpeg: { found: false, path: null, source: null },
      ready: false,
    }
  }

  const vendors = Object.entries(lock.vendors).map(([key, vendor]) => ({
    key,
    name: vendor.name,
    version: vendor.version,
    ...verifyVendorFile(cacheDir, vendor),
  }))
  const cubismCore = {
    file: path.join(cacheDir, lock.cubismCore.file),
    ...verifyVendorFile(cacheDir, { file: lock.cubismCore.file }),
  }
  const modelEntry = path.join(cacheDir, lock.model.dir, lock.model.entry)
  let modelFiles = null
  try {
    const state = JSON.parse(fs.readFileSync(path.join(cacheDir, lock.model.dir, '.model-state.json'), 'utf8'))
    modelFiles = Array.isArray(state.files) ? state.files.length : null
  } catch {
    modelFiles = null
  }
  const model = {
    name: lock.model.name,
    entry: modelEntry,
    present: fs.existsSync(modelEntry),
    files: modelFiles,
  }
  const cacheComplete = vendors.every((v) => v.ok) && cubismCore.ok && model.present

  const items = FIRMWARE_EMOTIONS.map((name) => {
    const file = path.join(gifRoot, `${name}.gif`)
    const base = { name, file, present: false, bytes: 0, valid: false, issues: [], width: 0, height: 0, frames: 0, looped: false }
    let buffer
    try {
      buffer = fs.readFileSync(file)
    } catch {
      return { ...base, issues: ['GIF 不存在'] }
    }
    const check = checkGif(buffer, {
      width: spec.width,
      height: spec.height,
      maxBytesPerGif: spec.maxBytesPerGif,
    })
    const info = inspectGif(buffer)
    return {
      ...base,
      present: true,
      bytes: buffer.length,
      valid: check.ok,
      issues: check.issues,
      width: info.width,
      height: info.height,
      frames: info.frames,
      looped: info.looped,
    }
  })
  const gifCount = items.filter((item) => item.present).length
  const validCount = items.filter((item) => item.valid).length
  const totalBytes = items.reduce((sum, item) => sum + item.bytes, 0)

  const packInfo = inspectPack(distDir, gifRoot)
  const ffmpeg = resolveFfmpeg(cfg, { explicit: options.ffmpeg })

  return {
    ok: true,
    root,
    mapping: mappingPath,
    mappingWarnings,
    spec,
    framesMode: readFramesMode(path.join(root, 'frames')),
    cache: {
      dir: cacheDir,
      complete: cacheComplete,
      vendors,
      cubismCore,
      model,
    },
    gifs: {
      dir: gifRoot,
      expected: FIRMWARE_EMOTIONS.length,
      count: gifCount,
      valid: validCount,
      totalBytes,
      items,
    },
    pack: packInfo,
    ffmpeg,
    ready: cacheComplete && gifCount === FIRMWARE_EMOTIONS.length && validCount === FIRMWARE_EMOTIONS.length && packInfo.ok,
  }
}

/**
 * 编排整条流水线。阶段实现可注入（测试用），默认就是本仓库的真实实现。
 *
 * @param {{
 *   stages?:string[], deps?:Record<string,Function>,
 *   acceptLive2dLicense?:boolean, only?:string, shape?:boolean,
 *   root?:string, mappingPath?:string, ffmpeg?:string, stock?:string, stockFile?:string,
 *   log?:Function
 * }} [options]
 */
export async function runPipeline(options = {}) {
  const requested = options.stages ?? PIPELINE_STAGES
  if (!Array.isArray(requested) || requested.length === 0) {
    throw new Error('runPipeline 需要至少一个阶段')
  }
  for (const stage of requested) {
    if (!PIPELINE_STAGES.includes(stage)) {
      throw new Error(`未知流水线阶段：${stage}（可选：${PIPELINE_STAGES.join(' / ')}）`)
    }
  }
  // 按契约顺序执行，不按传入顺序（避免 encode 跑到 render 前面）。
  const selected = PIPELINE_STAGES.filter((stage) => requested.includes(stage))
  const deps = {
    setup,
    render,
    encode,
    pack,
    ...(options.deps || {}),
  }

  const results = []
  for (const stage of selected) {
    const startedAt = Date.now()
    const impl = deps[stage]
    if (typeof impl !== 'function') throw new Error(`流水线阶段 ${stage} 没有实现`)
    try {
      const result = await impl(options)
      results.push({ stage, ok: true, elapsedMs: Date.now() - startedAt, result })
    } catch (err) {
      const wrapped = new Error(`流水线阶段 ${stage} 失败：${err?.message ?? err}`, { cause: err })
      wrapped.stage = stage
      wrapped.results = results
      throw wrapped
    }
  }
  return { ok: true, stages: results }
}

export { DEFAULT_MAPPING, DEFAULT_AVATAR_ROOT, dataPath }
