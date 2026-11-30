// ESP32 形象流水线 · 依赖准备（setup）
//
// 只做三件事，全部落在 dataPath('avatar/cache')，**不往仓库写任何下载内容**：
//   1. pixi.js 6.5.10 + pixi-live2d-display 0.4.0（MIT）从 jsDelivr 拉，
//      按 tools/avatar/vendor.lock.json 里的 SHA-256 校验；
//   2. Live2D Cubism Core（专有许可）只有在命令行显式带 --accept-live2d-license
//      时才从 Cubism 官方地址下载，并在旁边写 LICENSE-NOTICE.txt；
//   3. Hiyori 示例模型（Free Material License）只下到缓存，写 MODEL-NOTICE.txt。
//
// 设计约束：
//   · 不引入新依赖（只用 node: 内置模块与全局 fetch）；
//   · 网络失败必须给出中文原因，不留半成品（先写 .part 再原子 rename）；
//   · 供应商文件锁定哈希；Cubism Core 官方地址会更新，所以只记录下载时的哈希到
//     缓存里的 live2dcubismcore.sha256，不写进仓库锁定表。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

import { dataPath } from '../lib/paths.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))

/** 仓库内的依赖锁定表（唯一允许提交的第三方元数据）。 */
export const VENDOR_LOCK_FILE = path.join(HERE, 'vendor.lock.json')
/** 默认缓存目录：~/.feiyu-ai/avatar/cache（随 FEIYU_DATA_DIR 变化）。 */
export const DEFAULT_AVATAR_ROOT = dataPath('avatar')
export const DEFAULT_CACHE_DIR = path.join(DEFAULT_AVATAR_ROOT, 'cache')

const USER_AGENT = 'feiyu-avatar-setup/1.0 (+local pipeline)'
const FETCH_TIMEOUT_MS = 120_000
const RETRY_ROUNDS = 3
const MIRROR_HOSTS = ['fastly.jsdelivr.net', 'gcore.jsdelivr.net']

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** 计算 Buffer 的 SHA-256（小写十六进制）。 */
export function sha256Buffer(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex')
}

/** 计算文件的 SHA-256（小写十六进制）。 */
export function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

/** 文件的展示名：只给日志用。 */
const nameOf = (file) => path.basename(String(file || ''))

/**
 * 读取并粗校验 tools/avatar/vendor.lock.json。
 * @param {string} [file]
 * @returns {{version:number, vendors:Record<string,object>, cubismCore:object, model:object}}
 */
export function loadVendorLock(file = VENDOR_LOCK_FILE) {
  let raw
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch (err) {
    if (err?.code === 'ENOENT') {
      throw new Error(`依赖锁定表不存在：${file}（仓库文件缺失，无法校验下载内容）`)
    }
    throw new Error(`依赖锁定表读取失败：${file}（${err?.message ?? err}）`)
  }
  let lock
  try {
    lock = JSON.parse(raw)
  } catch (err) {
    throw new Error(`依赖锁定表不是合法 JSON：${file}（${err?.message ?? err}）`)
  }
  if (!lock || typeof lock !== 'object' || Array.isArray(lock)) {
    throw new Error(`依赖锁定表顶层必须是对象：${file}`)
  }
  if (!lock.vendors || typeof lock.vendors !== 'object' || Object.keys(lock.vendors).length === 0) {
    throw new Error(`依赖锁定表缺少 vendors：${file}`)
  }
  return lock
}

/**
 * 为一个 URL 生成镜像候选（jsDelivr 的 cdn 主站偶尔会被本地代理重置，
 * 同源的 fastly / gcore 镜像内容完全一致，仍属于 jsDelivr 分发）。
 */
export function mirrorUrls(url) {
  const out = [url]
  try {
    const parsed = new URL(url)
    if (parsed.hostname === 'cdn.jsdelivr.net') {
      for (const host of MIRROR_HOSTS) out.push(url.replace('cdn.jsdelivr.net', host))
    }
  } catch {
    /* 非标准 URL（例如本地相对路径）原样返回 */
  }
  return [...new Set(out)]
}

/**
 * 带超时 / 重试 / jsDelivr 镜像回退的二进制下载。
 * 全部失败时抛中文错误，并附上最后一次的真实原因。
 *
 * @param {string} url
 * @param {{timeoutMs?:number, rounds?:number, fetchImpl?:typeof fetch}} [options]
 * @returns {Promise<{buffer:Buffer, url:string}>}
 */
export async function fetchBuffer(url, options = {}) {
  const { timeoutMs = FETCH_TIMEOUT_MS, rounds = RETRY_ROUNDS, fetchImpl = globalThis.fetch } = options
  if (typeof fetchImpl !== 'function') {
    throw new Error('当前 Node 没有全局 fetch（需要 Node ≥ 18，本仓库要求 ≥ 24）')
  }

  const candidates = mirrorUrls(url)
  const errors = []
  for (let round = 0; round < rounds; round++) {
    for (const candidate of candidates) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      try {
        const res = await fetchImpl(candidate, {
          redirect: 'follow',
          signal: controller.signal,
          headers: { 'user-agent': USER_AGENT, accept: '*/*' },
        })
        if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`)
        const buffer = Buffer.from(await res.arrayBuffer())
        if (buffer.length === 0) throw new Error('响应为空（0 字节）')
        return { buffer, url: candidate }
      } catch (err) {
        const reason = err?.name === 'AbortError' ? `超时（>${Math.round(timeoutMs / 1000)} 秒）` : (err?.cause?.code || err?.message || String(err))
        errors.push(`${candidate} → ${reason}`)
      } finally {
        clearTimeout(timer)
      }
      await sleep(300 * (round + 1))
    }
  }

  throw new Error(
    `下载失败（网络）：${url}\n` +
      `已重试 ${rounds} 轮 × ${candidates.length} 个地址：\n- ${errors.slice(-6).join('\n- ')}\n` +
      '请检查网络 / 代理后重试；若公司网络拦截 jsDelivr，可手动把文件放到 avatar/cache/ 下（文件名见 vendor.lock.json）。',
  )
}

/** 原子写：同目录临时文件 + rename，进程中断不会留下半个目标文件。 */
function writeAtomic(filePath, buffer) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${Date.now()}.part`,
  )
  try {
    fs.writeFileSync(tmp, buffer)
    fs.renameSync(tmp, filePath)
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true })
    } catch {
      /* 清理失败不掩盖原错误 */
    }
    throw err
  }
}

/**
 * 校验缓存里的一个供应商文件（不联网，纯读盘）。
 * @param {string} cacheDir
 * @param {{file:string, sha256?:string, bytes?:number}} vendor
 * @returns {{ok:boolean,present:boolean,file:string,bytes:number,sha256:string,reason:string}}
 */
export function verifyVendorFile(cacheDir, vendor) {
  const file = path.join(cacheDir, vendor?.file || '')
  const out = { ok: false, present: false, file, bytes: 0, sha256: '', reason: '' }
  if (!vendor || !vendor.file) return { ...out, reason: '锁定表条目缺少 file' }
  let stat
  try {
    stat = fs.statSync(file)
  } catch {
    return { ...out, reason: `缓存文件不存在：${file}` }
  }
  if (!stat.isFile()) return { ...out, reason: `缓存路径不是文件：${file}` }
  out.present = true
  out.bytes = stat.size
  try {
    out.sha256 = sha256File(file)
  } catch (err) {
    return { ...out, reason: `缓存文件读取失败：${file}（${err?.message ?? err}）` }
  }
  if (vendor.bytes !== undefined && stat.size !== vendor.bytes) {
    return { ...out, reason: `大小不符：期望 ${vendor.bytes} 字节，实际 ${stat.size} 字节` }
  }
  if (vendor.sha256 && out.sha256 !== vendor.sha256) {
    return {
      ...out,
      reason: `SHA-256 不符：期望 ${vendor.sha256}，实际 ${out.sha256}（文件损坏或被替换）`,
    }
  }
  return { ...out, ok: true }
}

/**
 * 确保一个供应商文件在缓存里且哈希正确；缺失/损坏时下载。
 * @param {{cacheDir:string, vendor:object, force?:boolean, log?:Function}} args
 */
export async function ensureVendor({ cacheDir, vendor, force = false, log = () => {}, fetchImpl }) {
  const current = verifyVendorFile(cacheDir, vendor)
  if (current.ok && !force) {
    log(`[setup] ${vendor.name || vendor.file} 已缓存（${current.bytes} 字节），哈希校验通过`)
    return { ...current, cached: true, downloaded: false }
  }
  if (current.present && !current.ok) {
    log(`[setup] ${vendor.name || vendor.file} 缓存损坏（${current.reason}），重新下载…`)
  } else {
    log(`[setup] 下载 ${vendor.name || vendor.file}（${vendor.version || ''}）…`)
  }

  const { buffer, url } = await fetchBuffer(vendor.url, { fetchImpl })
  const actual = sha256Buffer(buffer)
  if (vendor.sha256 && actual !== vendor.sha256) {
    throw new Error(
      `下载内容校验失败：${vendor.name || vendor.file}\n` +
        `期望 SHA-256 ${vendor.sha256}\n实际 SHA-256 ${actual}\n` +
        `来源：${url}\n` +
        '可能原因：CDN 返回了错误页面 / 版本被重发 / 代理篡改。为安全起见已丢弃该文件，请检查 vendor.lock.json 或网络。',
    )
  }
  if (vendor.bytes !== undefined && buffer.length !== vendor.bytes) {
    throw new Error(
      `下载内容大小不符：${vendor.name || vendor.file} 期望 ${vendor.bytes} 字节，实际 ${buffer.length} 字节（来源 ${url}）`,
    )
  }

  const target = path.join(cacheDir, vendor.file)
  writeAtomic(target, buffer)
  const verified = verifyVendorFile(cacheDir, vendor)
  if (!verified.ok) throw new Error(`写入后校验失败：${vendor.file}（${verified.reason}）`)
  log(`[setup] ${vendor.name || vendor.file} 下载完成（${verified.bytes} 字节）`)
  return { ...verified, cached: false, downloaded: true, url }
}

/** Cubism Core 的许可提示文本（写在缓存文件旁边，不入库）。 */
function licenseNoticeText(cubism, info) {
  return [
    'Live2D Cubism Core —— 专有软件许可提示',
    '================================================',
    '',
    `文件：${cubism.file}`,
    `来源：${info.url}`,
    `下载时间：${new Date().toISOString()}`,
    `SHA-256：${info.sha256}`,
    `字节数：${info.bytes}`,
    '',
    '本文件是 Live2D 公司的专有软件（Live2D Proprietary Software License Agreement）。',
    '仅在运行本机“形象渲染”流水线时临时加载；不得提交到版本库，不得随插件/形象包分发，',
    '不得反向工程或再发布。若你不接受该许可，请删除本文件并不要运行 avatar render。',
    '',
    '许可全文与最新条款：https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_cn.html',
    '',
  ].join('\n')
}

/**
 * 确保 Cubism Core 可用。
 * 未显式接受许可时**不下载**，返回 skipped（setup 整体仍成功，render 会给出提示）。
 */
export async function ensureCubismCore({
  cacheDir,
  cubism,
  acceptLicense = false,
  force = false,
  log = () => {},
  fetchImpl,
}) {
  const target = path.join(cacheDir, cubism.file)
  const notice = path.join(cacheDir, 'LICENSE-NOTICE.txt')

  if (!acceptLicense) {
    const present = fs.existsSync(target)
    if (present && !fs.existsSync(notice)) writeAtomic(notice, Buffer.from(licenseNoticeText(cubism, { url: cubism.url, sha256: '', bytes: fs.statSync(target).size }), 'utf8'))
    log(
      present
        ? '[setup] Cubism Core 已在本机缓存（未重新下载；未显式接受许可）'
        : '[setup] 跳过 Cubism Core：未传 --accept-live2d-license（专有许可，需显式接受）',
    )
    return { ok: true, skipped: true, present, file: target, reason: '未传 --accept-live2d-license' }
  }

  let result
  if (!force && fs.existsSync(target) && fs.statSync(target).size > 50_000) {
    result = { ok: true, present: true, bytes: fs.statSync(target).size, sha256: sha256File(target), url: cubism.url, cached: true }
    log('[setup] Cubism Core 已缓存，跳过下载')
  } else {
    log('[setup] 下载 Live2D Cubism Core（专有许可，仅存本机缓存）…')
    const { buffer, url } = await fetchBuffer(cubism.url, { fetchImpl })
    const text = buffer.toString('utf8', 0, Math.min(buffer.length, 4096))
    if (!text.includes('Live2DCubismCore')) {
      throw new Error(
        `Cubism Core 内容校验失败：从 ${url} 下载到的文件不像 live2dcubismcore.min.js（未找到 Live2DCubismCore 标识）。` +
          '官方地址可能变更，请检查 tools/avatar/vendor.lock.json 的 cubismCore.url。',
      )
    }
    writeAtomic(target, buffer)
    result = { ok: true, present: true, bytes: buffer.length, sha256: sha256Buffer(buffer), url, cached: false }
    log(`[setup] Cubism Core 下载完成（${buffer.length} 字节）`)
  }

  writeAtomic(notice, Buffer.from(licenseNoticeText(cubism, result), 'utf8'))
  // 哈希只写缓存，不进仓库（专有文件的内容指纹也不随源码分发）。
  writeAtomic(path.join(cacheDir, 'live2dcubismcore.sha256'), Buffer.from(`${result.sha256}  ${cubism.file}\n`, 'utf8'))
  return { ...result, skipped: false }
}

/** 从 model3.json 里收集所有需要下载的文件（相对模型目录的 posix 路径）。 */
export function collectModelFiles(manifest) {
  const refs = new Set()
  const add = (value) => {
    if (typeof value === 'string' && value.trim()) refs.add(value.trim())
  }
  const fileReferences = manifest?.FileReferences
  if (!fileReferences || typeof fileReferences !== 'object') {
    throw new Error('模型清单缺少 FileReferences：不是有效的 model3.json')
  }
  add(fileReferences.Moc)
  for (const tex of fileReferences.Textures || []) add(tex)
  add(fileReferences.Physics)
  add(fileReferences.Pose)
  add(fileReferences.UserData)
  add(fileReferences.DisplayInfo)
  add(fileReferences.Effect)
  for (const expr of fileReferences.Expressions || []) add(expr?.File)
  for (const group of Object.values(fileReferences.Motions || {})) {
    for (const motion of group || []) {
      add(motion?.File)
      add(motion?.Sound)
    }
  }
  return [...refs]
}

/** 模型内的相对路径必须留在模型目录内（防目录穿越）。 */
export function safeModelRelative(rel) {
  const normalized = String(rel).replace(/\\/g, '/')
  if (!normalized) throw new Error('模型清单里有空文件路径')
  if (normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error(`模型清单里的路径必须是相对路径：${rel}`)
  }
  if (normalized.split('/').includes('..')) {
    throw new Error(`模型清单里的路径不能包含 ..：${rel}`)
  }
  return normalized
}

/** 模型下载地址候选：jsDelivr 镜像在前，raw.githubusercontent 兜底。 */
function modelBaseUrls(model) {
  const urls = []
  if (model.baseUrl) urls.push(...mirrorUrls(model.baseUrl))
  if (model.source && model.ref) {
    const repo = String(model.source).replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '')
    // CubismWebSamples 的模型固定在 Samples/Resources/<name>/
    urls.push(`https://raw.githubusercontent.com/${repo}/${model.ref}/Samples/Resources/${encodeURIComponent(model.name)}/`)
  }
  return [...new Set(urls.map((u) => (u.endsWith('/') ? u : `${u}/`)))]
}

function modelNoticeText(model, info) {
  return [
    `${model.name} 示例模型 · 许可与来源说明`,
    '================================================',
    '',
    `来源仓库：${model.source}`,
    `锁定提交：${model.ref}`,
    `模型目录：${model.dir}`,
    `下载时间：${new Date().toISOString()}`,
    `文件数：${info.files.length}`,
    '',
    '许可：Live2D Free Material License（Live2D Cubism Sample Model）。',
    '本目录只存在于本机缓存，仅用于本机渲染“小智 ESP32”形象包；',
    '不得把模型文件提交到版本库、不得随插件分发、不得单独再分发。',
    '渲染产出的 GIF / assets 包可以离开本机（属于成品素材，不是模型本身）。',
    '',
    `许可说明：https://www.live2d.com/en/learn/sample/`,
    '来源仓库：https://github.com/Live2D/CubismWebSamples',
    '',
    ...info.files.map((f) => `${f.sha256}  ${f.path}`),
    '',
  ].join('\n')
}

/**
 * 下载示例模型：先取 model3.json，再按清单递归取 Moc / 贴图 / 动作 / 物理等。
 * 失败不写状态文件；已下好的文件保留（下次继续）。
 */
export async function ensureModel({
  cacheDir,
  model,
  force = false,
  log = () => {},
  fetchImpl,
}) {
  const modelDir = path.join(cacheDir, model.dir)
  const entryFile = path.join(modelDir, model.entry)
  const stateFile = path.join(modelDir, '.model-state.json')
  const noticeFile = path.join(modelDir, 'MODEL-NOTICE.txt')

  if (!force && fs.existsSync(entryFile) && fs.existsSync(stateFile)) {
    try {
      const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'))
      const missing = (state.files || []).filter((f) => !fs.existsSync(path.join(modelDir, f.path)))
      if (missing.length === 0) {
        log(`[setup] 示例模型 ${model.name} 已缓存（${state.files.length} 个文件），跳过下载`)
        return { ok: true, dir: modelDir, entry: entryFile, files: state.files, cached: true }
      }
      log(`[setup] 示例模型 ${model.name} 缓存缺 ${missing.length} 个文件，补齐…`)
    } catch {
      log(`[setup] 示例模型 ${model.name} 的缓存状态损坏，重新下载…`)
    }
  }

  const bases = modelBaseUrls(model)
  if (bases.length === 0) throw new Error(`示例模型 ${model.name} 没有下载地址（vendor.lock.json 的 model 配置为空）`)

  /** 依次尝试每个 base URL 拉一个文件。 */
  const fetchModelFile = async (rel) => {
    const errors = []
    for (const base of bases) {
      const url = base + rel.split('/').map(encodeURIComponent).join('/')
      try {
        return { ...(await fetchBuffer(url, { fetchImpl })), url }
      } catch (err) {
        errors.push(err?.message || String(err))
      }
    }
    throw new Error(
      `示例模型文件下载失败：${rel}\n已尝试 ${bases.length} 个地址。\n最后一次原因：${errors[errors.length - 1] || '未知'}`,
    )
  }

  log(`[setup] 下载示例模型 ${model.name}（${model.license}）…`)
  const manifestRel = safeModelRelative(model.entry)
  const manifestDownload = await fetchModelFile(manifestRel)
  let manifest
  try {
    manifest = JSON.parse(manifestDownload.buffer.toString('utf8'))
  } catch (err) {
    throw new Error(`示例模型清单不是合法 JSON：${manifestRel}（${err?.message ?? err}）`)
  }

  const rels = [manifestRel, ...collectModelFiles(manifest).map(safeModelRelative)]
  const uniqueRels = [...new Set(rels)]
  const files = []
  for (const rel of uniqueRels) {
    const target = path.join(modelDir, ...rel.split('/'))
    // 清单本身已经下载过，直接复用（但也要写盘）
    const downloaded = rel === manifestRel ? manifestDownload : await fetchModelFile(rel)
    writeAtomic(target, downloaded.buffer)
    files.push({ path: rel, bytes: downloaded.buffer.length, sha256: sha256Buffer(downloaded.buffer) })
    log(`[setup]   ${rel}（${downloaded.buffer.length} 字节）`)
  }

  const state = {
    version: 1,
    name: model.name,
    source: model.source,
    ref: model.ref,
    license: model.license,
    downloadedAt: new Date().toISOString(),
    files,
  }
  writeAtomic(stateFile, Buffer.from(`${JSON.stringify(state, null, 2)}\n`, 'utf8'))
  writeAtomic(noticeFile, Buffer.from(modelNoticeText(model, { files }), 'utf8'))
  log(`[setup] 示例模型 ${model.name} 下载完成：${files.length} 个文件`)
  return { ok: true, dir: modelDir, entry: entryFile, files, cached: false }
}

/** 写缓存级状态（便于 status 排查；哈希来自实际文件）。 */
function writeVendorState(cacheDir, vendors) {
  const state = {
    version: 1,
    checkedAt: new Date().toISOString(),
    vendors,
  }
  writeAtomic(path.join(cacheDir, 'vendor-state.json'), Buffer.from(`${JSON.stringify(state, null, 2)}\n`, 'utf8'))
}

/**
 * 完整 setup：依赖 + Cubism Core（需显式接受许可）+ 示例模型。
 *
 * @param {{
 *   root?:string, cacheDir?:string, acceptLive2dLicense?:boolean, force?:boolean,
 *   lockFile?:string, fetchImpl?:typeof fetch, log?:Function
 * }} [options]
 * @returns {Promise<object>} 汇总（ok / vendors / cubismCore / model / warnings）
 */
export async function setup(options = {}) {
  const {
    root = DEFAULT_AVATAR_ROOT,
    cacheDir = path.join(root, 'cache'),
    acceptLive2dLicense = false,
    force = false,
    lockFile = VENDOR_LOCK_FILE,
    fetchImpl,
    log = () => {},
  } = options

  const lock = loadVendorLock(lockFile)
  fs.mkdirSync(cacheDir, { recursive: true })

  const warnings = []
  const vendors = []
  for (const [key, vendor] of Object.entries(lock.vendors)) {
    const result = await ensureVendor({ cacheDir, vendor: { ...vendor, key }, force, log, fetchImpl })
    vendors.push({ key, name: vendor.name, version: vendor.version, license: vendor.license, ...result })
  }
  writeVendorState(cacheDir, vendors)

  if (!lock.cubismCore) throw new Error(`依赖锁定表缺少 cubismCore 段：${lockFile}`)
  const cubismCore = await ensureCubismCore({
    cacheDir,
    cubism: lock.cubismCore,
    acceptLicense: acceptLive2dLicense,
    force,
    log,
    fetchImpl,
  })
  if (cubismCore.skipped) {
    warnings.push('Cubism Core 未下载：需 `avatar setup --accept-live2d-license` 才能渲染 Live2D 模型')
  }

  if (!lock.model) throw new Error(`依赖锁定表缺少 model 段：${lockFile}`)
  const model = await ensureModel({ cacheDir, model: lock.model, force, log, fetchImpl })

  return {
    ok: true,
    root,
    cacheDir,
    vendors,
    cubismCore,
    model,
    warnings,
  }
}
