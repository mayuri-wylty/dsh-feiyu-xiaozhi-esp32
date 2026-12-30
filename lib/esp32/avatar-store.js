// ESP32 形象包仓库（契约 §5.2 / §5.3 的服务端一半）。
//
// 面板只通过这里列包、校验包；真正的推送由 host.pushAssets() 做。
// 分成两层的原因：列包要读盘/解析（可能很慢、可能坏），而 pushAssets 只该
// 在用户点了「推送到设备」之后才碰 MCP。
//
// 产物由 `node tools/feiyu.mjs avatar ...` 生成在 dataPath('avatar')/dist：
//   stock.bin            原厂资源（回滚用）
//   assets-<sha16>.bin   形象包
//   manifest.json        名称 / 规格 / 情绪清单（可选；缺失时按文件名与 bin 内容兜底）
import fs from 'node:fs'
import path from 'node:path'

import { dataPath } from '../../runtime/lib/paths.mjs'
import { MAX_PACK_BYTES, parseAssetsBin } from '../../runtime/avatar/pack.mjs'
import { resolveFfmpeg } from '../../runtime/avatar/encode.mjs'
import { gifDigests, staleEmotions } from '../../runtime/avatar/fingerprint.mjs'
import { FIRMWARE_EMOTIONS } from './contracts.js'

/** 设备侧下载用这个名字（契约 §5.4），推送前用同一条正则校验。 */
const PACK_ID_RE = /^assets-[0-9a-f]{16}$/
const PACK_FILE_RE = /^assets-[0-9a-f]{16}\.bin$/
/** 唤醒词依赖它；丢了包就是坏的（build_default_assets.py:257 的条目名是 srmodels.bin）。 */
const REQUIRED_ENTRIES = ['srmodels.bin']

/** 形象包根目录（与 image 渲染流水线一致）。 */
export function avatarRoot() {
  return dataPath('avatar')
}

/** 网关托管的目录；host.js / gateway.js 的默认值必须与这里一致。 */
export function distDir() {
  return dataPath('avatar', 'dist')
}

/** 流水线产出的 GIF 目录（判断包是否过期时对比它）。 */
function gifDir() {
  return dataPath('avatar', 'gif')
}

export function isPackId(id) {
  return typeof id === 'string' && PACK_ID_RE.test(id)
}

/**
 * ffmpeg 在哪：与 `avatar encode` 共用同一个解析器（含流水线缓存目录）。
 * 找不到不是错误——只影响 `avatar encode`，面板照样能列出已有产物。
 *
 * @returns {{found: boolean, path: string}}
 */
export function findFfmpeg() {
  try {
    const r = resolveFfmpeg()
    return { found: r.found === true, path: r.path || '' }
  } catch {
    return { found: false, path: '' }
  }
}

/** 读一份清单文件；不存在 = ok + null（正常状态），解析失败 = !ok。 */
function readManifestFile(file) {
  const base = path.basename(file)
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (e) {
    if (e?.code === 'ENOENT') return { ok: true, manifest: null, error: '' }
    return { ok: false, manifest: null, error: `${base} 读不到：` + (e?.message ?? e) }
  }
  try {
    const raw = JSON.parse(text)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { ok: false, manifest: null, error: `${base} 顶层不是对象` }
    }
    return { ok: true, manifest: raw, error: '' }
  } catch (e) {
    return { ok: false, manifest: null, error: `${base} 解析失败：` + (e?.message ?? e) }
  }
}

/**
 * 读 dist/manifest.json（最近一次打包的清单）。
 * @returns {{ok: boolean, manifest: object|null, error: string}}
 */
export function readManifest() {
  return readManifestFile(path.join(distDir(), 'manifest.json'))
}

/**
 * 找一个包的清单：优先同名 sidecar（assets-<sha16>.json，每个包都有），
 * 其次 dist/manifest.json（只记录最近一包）。都没有 = 来源不明，不能推。
 *
 * @returns {{ok:boolean, manifest:object|null, error:string, source:'sidecar'|'global'|''}}
 */
function manifestFor(packId, file) {
  const side = readManifestFile(path.join(distDir(), `${packId}.json`))
  if (!side.ok) return { ...side, source: 'sidecar' }
  if (side.manifest) return { ok: true, manifest: side.manifest, error: '', source: 'sidecar' }

  const global = readManifest()
  if (!global.ok) return { ...global, source: 'global' }
  if (global.manifest && global.manifest.file === file) {
    return { ok: true, manifest: global.manifest, error: '', source: 'global' }
  }
  return { ok: true, manifest: null, error: '', source: '' }
}

/**
 * 校验一个 bin：大小、格式、唤醒词条目、情绪覆盖。
 * @returns {{ok:boolean, code:string, error:string, warnings:string[],
 *   emotions:number, missing:string[], sizeBytes:number, entries:string[]}}
 */
export function inspectPackFile(filePath) {
  const warnings = []
  let buffer
  try {
    buffer = fs.readFileSync(filePath)
  } catch (e) {
    return {
      ok: false, code: 'E_PACK_MISSING', error: '形象包读不到：' + (e?.message ?? e),
      warnings, emotions: 0, missing: [...FIRMWARE_EMOTIONS], sizeBytes: 0, entries: [],
    }
  }
  const sizeBytes = buffer.length
  if (sizeBytes > MAX_PACK_BYTES) {
    return {
      ok: false, code: 'E_PACK_INVALID',
      error: `形象包 ${(sizeBytes / 1024 / 1024).toFixed(1)} MB，超过 ${MAX_PACK_BYTES / 1024 / 1024} MB 上限`,
      warnings, emotions: 0, missing: [...FIRMWARE_EMOTIONS], sizeBytes, entries: [],
    }
  }

  const parsed = parseAssetsBin(buffer)
  if (!parsed.ok) {
    return {
      ok: false, code: 'E_PACK_INVALID', error: '形象包格式不对：' + parsed.reason,
      warnings, emotions: 0, missing: [...FIRMWARE_EMOTIONS], sizeBytes, entries: [],
    }
  }

  const names = new Set(parsed.entries.map((e) => e.name))
  const missingRequired = REQUIRED_ENTRIES.filter((n) => !names.has(n))
  if (missingRequired.length) {
    return {
      ok: false, code: 'E_PACK_INVALID',
      error: `形象包缺少 ${missingRequired.join('、')}：推上去唤醒词会失效`,
      warnings, emotions: 0, missing: [...FIRMWARE_EMOTIONS], sizeBytes, entries: [...names],
    }
  }

  // 情绪缺项不算坏包：固件会自动回退到字形表情，只记 warning。
  const missing = FIRMWARE_EMOTIONS.filter((name) => !names.has(`${name}.gif`))
  if (missing.length) {
    warnings.push(`缺 ${missing.length} 个情绪（固件会回退到字形表情）：${missing.slice(0, 5).join('、')}${missing.length > 5 ? '…' : ''}`)
  }

  return {
    ok: true, code: '', error: '',
    warnings, emotions: FIRMWARE_EMOTIONS.length - missing.length, missing,
    sizeBytes, entries: [...names],
  }
}

/**
 * 列出 dist 下所有形象包（契约 §5.2）。
 * @returns {{ok:true, packs:Array<object>, ffmpeg:{found:boolean,path:string}}}
 */
export function listPacks() {
  const dir = distDir()
  let files = []
  try {
    files = fs.readdirSync(dir).filter((f) => PACK_FILE_RE.test(f))
  } catch {
    // 目录不存在 = 还没渲染过，不是错误
  }

  const packs = files
    .map((file) => {
      const packId = file.replace(/\.bin$/, '')
      const filePath = path.join(dir, file)
      const checked = inspectPackFile(filePath)
      const warnings = [...checked.warnings]
      let ok = checked.ok
      let error = checked.error

      let createdAt = 0
      try { createdAt = Math.round(fs.statSync(filePath).mtimeMs) } catch {}

      // 清单：sidecar 优先，其次全局 manifest.json。都没有 = 来源不明，置灰。
      const mf = manifestFor(packId, file)
      const m = mf.manifest
      if (!mf.ok) {
        ok = false
        error = mf.error
        warnings.unshift(mf.error)
      } else if (!m) {
        ok = false
        error = '没有清单（assets-<id>.json / manifest.json），来源不明，重新打包后再推送'
        warnings.unshift(error)
      } else if (typeof m.file === 'string' && m.file !== file) {
        ok = false
        error = `清单与文件名不一致（清单写的是 ${m.file}），重新打包`
        warnings.unshift(error)
      }
      // 合成底包（--synthetic-stock）里的 srmodels / 字体是占位数据，推真机会丢唤醒词。
      if (m && m.stockSource === 'synthetic') {
        ok = false
        error = '合成底包只能验证流水线，禁止推送到真机（重跑 avatar pack 用真实 stock.bin）'
        warnings.unshift(error)
      }
      // --shape 占位帧：设备上只有色块，同样禁止推送。
      if (m && m.framesMode === 'shape') {
        ok = false
        error = '这个包是用 --shape 占位帧打的，设备上只会显示色块（重跑 avatar render 后重新 pack）'
        warnings.unshift(error)
      }
      // 打包后又重渲染/重编码：包里的 GIF 已不是当前产物，必须重新 pack。
      if (m && checked.ok) {
        const { stale } = staleEmotions(m.emotions, gifDigests(gifDir()))
        if (stale.length) {
          ok = false
          error = `形象包已过期：打包后 ${stale.length} 个 GIF 有改动（${stale.slice(0, 5).join('、')}${stale.length > 5 ? '…' : ''}），重新 pack 后再推送`
          warnings.unshift(error)
        }
      }
      return {
        packId,
        name: (m && typeof m.name === 'string' && m.name.trim()) || packId,
        sizeBytes: checked.sizeBytes,
        emotions: checked.emotions,
        missing: checked.missing,
        createdAt: (m && Number.isFinite(m.createdAt) ? m.createdAt : createdAt),
        spec: (m && m.spec) || null,
        kept: (m && Array.isArray(m.kept)) ? m.kept : [],
        ok,
        error,
        warnings,
      }
    })
    .sort((a, b) => b.createdAt - a.createdAt)

  return { ok: true, packs, ffmpeg: findFfmpeg() }
}

/**
 * 推送前定位并校验一个包（契约 §5.3 的 404 / 400）。
 *
 * @param {string} packId
 * @returns {{ok:true, packId:string, file:string, path:string, sizeBytes:number, name:string}
 *   | {ok:false, code:string, error:string}}
 */
export function resolvePack(packId) {
  const id = String(packId ?? '').trim()
  if (!isPackId(id)) {
    return { ok: false, code: 'E_BAD_REQUEST', error: '形象包 id 不合法（应为 assets-<16 位十六进制>）' }
  }
  const file = `${id}.bin`
  const filePath = path.join(distDir(), file)
  if (!fs.existsSync(filePath)) {
    return { ok: false, code: 'E_PACK_MISSING', error: `形象包 ${id} 不存在：先跑 avatar pack` }
  }
  const checked = inspectPackFile(filePath)
  if (!checked.ok) {
    return {
      ok: false,
      code: checked.code === 'E_PACK_MISSING' ? 'E_PACK_MISSING' : 'E_PACK_INVALID',
      error: checked.error,
    }
  }
  const mf = manifestFor(id, file)
  if (!mf.ok) return { ok: false, code: 'E_PACK_INVALID', error: mf.error }
  const manifest = mf.manifest
  if (!manifest) {
    return {
      ok: false,
      code: 'E_PACK_INVALID',
      error: '没有清单（assets-<id>.json / manifest.json），来源不明，重新打包后再推送',
    }
  }
  if (typeof manifest.file === 'string' && manifest.file !== file) {
    return { ok: false, code: 'E_PACK_INVALID', error: `清单与文件名不一致（清单写的是 ${manifest.file}），重新打包` }
  }
  if (manifest.stockSource === 'synthetic') {
    return {
      ok: false,
      code: 'E_PACK_INVALID',
      error: '合成底包只能验证流水线，禁止推送到真机（重跑 avatar pack 用真实 stock.bin）',
    }
  }
  if (manifest.framesMode === 'shape') {
    return {
      ok: false,
      code: 'E_PACK_INVALID',
      error: '这个包是用 --shape 占位帧打的，设备上只会显示色块（重跑 avatar render 后重新 pack）',
    }
  }
  const { stale } = staleEmotions(manifest.emotions, gifDigests(gifDir()))
  if (stale.length) {
    return {
      ok: false,
      code: 'E_PACK_INVALID',
      error: `形象包已过期：打包后 ${stale.length} 个 GIF 有改动（${stale.slice(0, 5).join('、')}${stale.length > 5 ? '…' : ''}），重新 pack 后再推送`,
    }
  }
  const named = typeof manifest.name === 'string' && manifest.name.trim()
  return {
    ok: true,
    packId: id,
    file,
    path: filePath,
    sizeBytes: checked.sizeBytes,
    name: named ? manifest.name.trim() : id,
    warnings: checked.warnings,
  }
}
