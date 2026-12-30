// Connector Manifest 加载、校验与子进程环境变量注入（N22）
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataPath } from '../core/lib/paths.mjs'
import { swallow } from '../core/infra/swallow.js'
import { getConnectorToken } from './connector-auth.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const DEFAULT_CONNECTORS_DIR = path.resolve(HERE, '..', 'connectors')
const VALID_RUNTIMES = new Set(['node', 'python'])

export function validateConnectorManifest(raw, dir = '') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'manifest 必须是 JSON 对象' }
  }
  const name = String(raw.name || '').trim()
  const platform = String(raw.platform || '').trim()
  const runtime = String(raw.runtime || '').trim().toLowerCase()
  const entry = String(raw.entry || '').trim()
  if (!name) return { ok: false, error: '缺少必填字段 name' }
  if (!platform) return { ok: false, error: '缺少必填字段 platform' }
  if (!VALID_RUNTIMES.has(runtime)) return { ok: false, error: `非法 runtime：${runtime}（仅支持 node | python）` }
  if (!entry) return { ok: false, error: '缺少必填字段 entry' }
  if (path.isAbsolute(entry) || entry.includes('..') || /^[a-zA-Z]:/.test(entry)) {
    return { ok: false, error: `entry 不允许绝对路径或路径穿越：${entry}` }
  }
  const args = Array.isArray(raw.args) ? raw.args.map((a) => String(a)) : []
  if (raw.args !== undefined && !Array.isArray(raw.args)) {
    return { ok: false, error: 'args 必须是字符串数组' }
  }
  const env = {}
  if (raw.env !== undefined) {
    if (!raw.env || typeof raw.env !== 'object' || Array.isArray(raw.env)) {
      return { ok: false, error: 'env 必须是对象' }
    }
    for (const [k, v] of Object.entries(raw.env)) env[String(k)] = String(v ?? '')
  }
  const timeoutRaw = Number(raw.health_timeout_ms ?? 90_000)
  const health_timeout_ms = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? Math.trunc(timeoutRaw) : 90_000
  const entryPath = dir ? path.resolve(dir, entry) : entry
  if (dir) {
    const resolvedDir = path.resolve(dir)
    if (!entryPath.startsWith(resolvedDir + path.sep) && entryPath !== resolvedDir) {
      return { ok: false, error: `entry 越界：${entry}` }
    }
  }
  return {
    ok: true,
    manifest: { name, platform, runtime, entry, args, env, health_timeout_ms, dir: dir ? path.resolve(dir) : '', entryPath },
  }
}

export function loadConnectorManifests({ connectorsDir = DEFAULT_CONNECTORS_DIR } = {}) {
  const manifests = []
  const errors = []
  if (!fs.existsSync(connectorsDir)) return { manifests, errors }
  let entries = []
  try {
    entries = fs.readdirSync(connectorsDir, { withFileTypes: true })
  } catch (e) {
    swallow('connector-manifest:readdir', e)
    return { manifests, errors: [{ dir: connectorsDir, error: String(e?.message || e) }] }
  }
  for (const ent of entries) {
    if (!ent.isDirectory()) continue
    const dir = path.join(connectorsDir, ent.name)
    const file = path.join(dir, 'manifest.json')
    if (!fs.existsSync(file)) continue
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
      const res = validateConnectorManifest(raw, dir)
      if (res.ok) manifests.push(res.manifest)
      else errors.push({ dir, file, error: res.error })
    } catch (e) {
      errors.push({ dir, file, error: `JSON 解析失败：${String(e?.message || e)}` })
    }
  }
  manifests.sort((a, b) => a.platform.localeCompare(b.platform))
  return { manifests, errors }
}

export function buildConnectorEnv(manifest, {
  connectorUrl = process.env.FEIYU_CONNECTOR_URL || 'http://127.0.0.1:3080',
  connectorToken = getConnectorToken(),
  tokenFile = '',
  dataDir = dataPath(),
  baseEnv = process.env,
} = {}) {
  const resolvedDataDir = String(dataDir || '')
  const resolvedTokenFile = String(tokenFile || (resolvedDataDir ? path.join(path.resolve(resolvedDataDir), '.connector-token') : ''))
  return {
    ...baseEnv,
    ...(manifest?.env || {}),
    FEIYU_CONNECTOR_URL: String(connectorUrl).replace(/\/+$/, ''),
    FEIYU_CONNECTOR_TOKEN: String(connectorToken || ''),
    FEIYU_CONNECTOR_TOKEN_FILE: resolvedTokenFile,
    FEIYU_DATA_DIR: resolvedDataDir,
  }
}
