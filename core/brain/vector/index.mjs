// brain/vector/index —— L5 向量索引（可选，默认关）。
//
// 开关：brain.layers.vector === true 才工作；默认 false 时所有入口 no-op、不写盘。
// 存储：brain/index/vector/YYYY-MM.jsonl，每行 {id,kind,vec,dim,model,at}（vec=int8 base64）。
// 权重：brain.vector.weight 默认 0 —— 即使开了索引，接进 recall 也不改变现有排序。
//
// provider：
//   · hash（默认）：零依赖、同步、确定性；
//   · http：用全局 fetch 调外部 embedding（异步）。HTTP 分支的 upsert/search/rebuild
//     返回 Promise；hash 分支返回普通值。调用方统一 `await` 即可兼容两种。
import fs from 'node:fs'
import path from 'node:path'
import { config } from '../../lib/config.mjs'
import { appendJsonl, readJsonl, listFiles, fileInfo } from '../json.mjs'
import { vectorDir, vectorFile } from '../paths.mjs'
import { allEpisodes, episodeById } from '../episode.mjs'
import { OWNER, allowed } from '../visibility.mjs'
import { embed as hashEmbed, cosine, embedFromValues } from './hash.mjs'

export const VECTOR_VERSION = 1

const VEC_RE = /^\d{4}-\d{2}\.jsonl$/
const DEFAULT_DIM = 128
const DEFAULT_TOPK = 12
const MAX_TEXT_CHARS = 600

const brainCfg = () => {
  try { return config().brain || {} } catch { return {} }
}
/** 唯一 kill switch：layers.vector===true 才开（默认 false）。 */
export const enabled = () => brainCfg().layers?.vector === true

function vectorCfgOf(cfg) {
  if (!cfg || typeof cfg !== 'object') return brainCfg().vector || {}
  if (cfg.brain && typeof cfg.brain === 'object') return cfg.brain.vector || {}
  if (cfg.vector && typeof cfg.vector === 'object') return cfg.vector
  return cfg
}

const dimOf = (cfg) => {
  const n = Number(cfg?.dim)
  return Number.isFinite(n) && n >= 8 ? Math.floor(n) : DEFAULT_DIM
}
const topKOf = (cfg) => {
  const n = Number(cfg?.topK)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_TOPK
}

/**
 * 取 embedding provider。
 * @param {object} [cfg] 完整配置 / brain / brain.vector 均可（省略则读当前配置）
 * @returns {{id:string,dim:number,model:string,async:boolean,enabled:boolean,embed:Function}}
 */
export function provider(cfg = null) {
  const v = vectorCfgOf(cfg)
  const dim = dimOf(v)
  const id = String(v.provider || 'hash').toLowerCase()

  if (id === 'http') {
    const http = v.http || {}
    const base = String(http.base_url || '').trim().replace(/\/+$/, '')
    const model = String(http.model || '').trim()
    const apiKey = String(http.api_key || '')
    const p = {
      id: 'http',
      dim,
      model: model || 'http-embedding',
      async: true,
      enabled: Boolean(base && model),
      async embed(text) {
        if (!p.enabled) return null
        try {
          const headers = { 'Content-Type': 'application/json' }
          if (apiKey) headers.Authorization = `Bearer ${apiKey}`
          const res = await fetch(base, {
            method: 'POST',
            headers,
            body: JSON.stringify({ model, input: String(text || '').slice(0, MAX_TEXT_CHARS) }),
          })
          if (!res || !res.ok) return null
          const j = await res.json()
          const arr = Array.isArray(j?.data?.[0]?.embedding) ? j.data[0].embedding
            : (Array.isArray(j?.embedding) ? j.embedding : null)
          if (!arr || !arr.length) return null
          return embedFromValues(arr, { model: model || 'http-embedding' })
        } catch { return null }
      },
    }
    return p
  }

  const model = `hash-v1-d${dim}`
  return {
    id: 'hash',
    dim,
    model,
    async: false,
    enabled: true,
    embed: (text) => hashEmbed(text, { dim, model }),
  }
}

/* ── 向量文件读取（按文件签名做进程内缓存） ───────────────────────── */

const cache = { sig: '', rows: [] }

function signature(files) {
  return files.map((f) => {
    const info = fileInfo(path.join(vectorDir(), f))
    return `${f}:${info.size}:${info.mtime}`
  }).join('|')
}

function loadRows() {
  const files = listFiles(vectorDir(), VEC_RE)
  const sig = signature(files)
  if (cache.sig === sig) return cache.rows
  const byId = new Map()
  for (const name of files) {
    for (const row of readJsonl(path.join(vectorDir(), name))) {
      const id = String(row?.id || '')
      if (!id || !row.vec) continue
      byId.set(id, row)               // 后写的版本覆盖先写的（重建/换模型）
    }
  }
  cache.sig = sig
  cache.rows = [...byId.values()]
  return cache.rows
}

function invalidate() {
  cache.sig = ''
  cache.rows = []
}

const textOf = (ep) => `${ep?.gist || ''} ${ep?.quote || ''} ${Array.isArray(ep?.entities) ? ep.entities.join(' ') : ''}`
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, MAX_TEXT_CHARS)

function vectorRowOf(ep, emb) {
  return {
    id: String(ep.id),
    kind: 'ep',
    vec: emb.vec,
    dim: Number(emb.dim) || 0,
    model: String(emb.model || ''),
    at: Number(ep.at) || 0,
  }
}

/* ── upsert ──────────────────────────────────────────────────────── */

function upsertSync(eps, p) {
  const existing = new Set(loadRows().filter((r) => r.model === p.model).map((r) => String(r.id)))
  let upserted = 0
  let skipped = 0
  for (const ep of Array.isArray(eps) ? eps : []) {
    const id = String(ep?.id || '')
    if (!id) { skipped++; continue }
    if (existing.has(id)) { skipped++; continue }
    const text = textOf(ep)
    if (!text) { skipped++; continue }
    const emb = p.embed(text)
    if (!emb?.vec) { skipped++; continue }
    if (appendJsonl(vectorFile(new Date(Number(ep.at) || Date.now())), vectorRowOf(ep, emb))) {
      existing.add(id)
      upserted++
    } else { skipped++ }
  }
  invalidate()
  return { upserted, skipped, off: false, dim: p.dim, model: p.model, provider: p.id }
}

async function upsertAsync(eps, p) {
  const existing = new Set(loadRows().filter((r) => r.model === p.model).map((r) => String(r.id)))
  let upserted = 0
  let skipped = 0
  for (const ep of Array.isArray(eps) ? eps : []) {
    const id = String(ep?.id || '')
    if (!id) { skipped++; continue }
    if (existing.has(id)) { skipped++; continue }
    const text = textOf(ep)
    if (!text) { skipped++; continue }
    const emb = await p.embed(text)
    if (!emb?.vec) { skipped++; continue }
    if (appendJsonl(vectorFile(new Date(Number(ep.at) || Date.now())), vectorRowOf(ep, emb))) {
      existing.add(id)
      upserted++
    } else { skipped++ }
  }
  invalidate()
  return { upserted, skipped, off: false, dim: p.dim, model: p.model, provider: p.id }
}

/**
 * 增量写入情景向量（按 id+model 去重）。
 * hash provider 同步返回；http provider 返回 Promise。
 */
export function upsert(eps) {
  if (!enabled()) return { upserted: 0, skipped: 0, off: true }
  const p = provider()
  if (!p.enabled) return { upserted: 0, skipped: 0, off: true, reason: 'provider-disabled' }
  return p.async ? upsertAsync(eps, p) : upsertSync(eps, p)
}

/* ── search ──────────────────────────────────────────────────────── */

function filterRows(rows, ctx) {
  const out = []
  for (const row of rows) {
    const ep = episodeById(String(row.id || ''))
    if (!ep) continue                       // 原文已轮转：fail-closed
    if (!allowed(ep, ctx)) continue
    out.push(row)
  }
  return out
}

function rankRows(query, rows, ctx, limit) {
  const qvec = query.vec
  const scored = []
  for (const row of filterRows(rows, ctx)) {
    if (Number(row.dim) && Number(query.dim) && Number(row.dim) !== Number(query.dim)) continue
    const score = Number(cosine(qvec, String(row.vec || '')).toFixed(4))
    scored.push({ id: String(row.id), score })
  }
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
  return scored.slice(0, limit)
}

function searchSync(cues, opts, p) {
  const q = p.embed(String(cues ?? ''))
  if (!q?.vec) return { items: [], scanned: 0, off: false, weight: 0 }
  const items = rankRows(q, loadRows(), opts.ctx, opts.limit)
  return {
    items,
    scanned: loadRows().length,
    off: false,
    weight: Number(vectorCfgOf(null).weight) || 0,
    dim: q.dim,
    model: p.model,
    provider: p.id,
  }
}

async function searchAsync(cues, opts, p) {
  const q = await p.embed(String(cues ?? ''))
  if (!q?.vec) return { items: [], scanned: 0, off: false, weight: 0 }
  const items = rankRows(q, loadRows(), opts.ctx, opts.limit)
  return {
    items,
    scanned: loadRows().length,
    off: false,
    weight: Number(vectorCfgOf(null).weight) || 0,
    dim: q.dim,
    model: p.model,
    provider: p.id,
  }
}

/**
 * 向量近邻检索（按 audienceCtx 过滤来源 ep；默认主人）。
 * hash provider 同步返回；http provider 返回 Promise。
 * @param {string|string[]} cues
 * @param {{limit?:number, ctx?:string|object, now?:number}} [opts]
 */
export function search(cues, { limit, ctx = OWNER, now = Date.now() } = {}) {
  if (!enabled()) return { items: [], scanned: 0, off: true, weight: 0 }
  const p = provider()
  if (!p.enabled) return { items: [], scanned: 0, off: true, reason: 'provider-disabled', weight: 0 }
  const n = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.floor(Number(limit)) : topKOf(vectorCfgOf(null))
  const opts = { limit: n, ctx, now }
  return p.async ? searchAsync(cues, opts, p) : searchSync(cues, opts, p)
}

/* ── rebuild / stats ─────────────────────────────────────────────── */

function rebuildSync() {
  let removed = 0
  for (const name of listFiles(vectorDir(), VEC_RE)) {
    try { fs.rmSync(path.join(vectorDir(), name), { force: true }); removed++ } catch { /* 忽略 */ }
  }
  invalidate()
  const r = upsertSync(allEpisodes(), provider())
  return { removed, ...r, off: false }
}

async function rebuildAsync() {
  let removed = 0
  for (const name of listFiles(vectorDir(), VEC_RE)) {
    try { fs.rmSync(path.join(vectorDir(), name), { force: true }); removed++ } catch { /* 忽略 */ }
  }
  invalidate()
  const p = provider()
  const r = await upsertAsync(allEpisodes(), p)
  return { removed, ...r, off: false }
}

/** 全量重建（删 vector 目录下的分片再按现有 ep 重算）。 */
export function rebuild() {
  if (!enabled()) return { removed: 0, upserted: 0, skipped: 0, off: true }
  const p = provider()
  if (!p.enabled) return { removed: 0, upserted: 0, skipped: 0, off: true, reason: 'provider-disabled' }
  return p.async ? rebuildAsync() : rebuildSync()
}

/** 面板/doctor：向量索引现状。 */
export function stats() {
  if (!enabled()) return { v: VECTOR_VERSION, rows: 0, months: 0, dim: 0, weight: 0, provider: '', off: true }
  const p = provider()
  const rows = loadRows()
  return {
    v: VECTOR_VERSION,
    rows: rows.length,
    months: listFiles(vectorDir(), VEC_RE).length,
    dim: p.dim,
    weight: Number(vectorCfgOf(null).weight) || 0,
    provider: p.id,
    off: false,
  }
}
