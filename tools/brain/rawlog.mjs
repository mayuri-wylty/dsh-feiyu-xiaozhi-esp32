// brain/rawlog —— L1 原文层：事件落了什么，就原样留一份（v4 §2 L1）。
//
// 与 ep 分片的区别：
//   · ep 是"事情"（gist/情绪/显著度/实体），夜间会被派生物引用；
//   · raw 是"原话"（不可变、append-only、按天分片），溯源和崩溃恢复都靠它。
// 一份事件先落 raw 再落 ep；崩在中间时，下次启动用 recover() 补 ep，不丢记忆。
import fs from 'node:fs'
import path from 'node:path'
import { appendJsonl, readJsonl, listFiles, fileInfo, shortHash } from './json.mjs'
import { rawDir, rawFile, dayName } from './paths.mjs'
import { isoOf } from './clock.mjs'

const DAY_RE = /^\d{4}-\d{2}-\d{2}\.jsonl$/

/** raw id 由 ep id 决定：同一条情景重放也只留一行。 */
export const rawIdOf = (epId) => `raw-${shortHash(String(epId || ''), 12)}`

/* 每个日文件只扫一次，判断"这行 raw 是不是已经写过"。 */
const dayCache = new Map()   // file -> Set(rawId)
function idsOf(file) {
  if (dayCache.has(file)) return dayCache.get(file)
  const set = new Set()
  for (const r of readJsonl(file)) if (r && r.id) set.add(String(r.id))
  dayCache.set(file, set)
  return set
}

/**
 * 落一条原文。幂等：同一个 ep 重复调用只写一行。
 * @returns {string|null} rawId
 */
export function append(ev = {}, ep = {}) {
  try {
    const at = Number(ep.at || ev.at) || Date.now()
    const file = rawFile(at)
    const id = rawIdOf(ep.id)
    const ids = idsOf(file)
    if (ids.has(id)) return id
    const row = {
      id,
      ev: String(ev.ev || ep.srcEv || ''),
      ep: String(ep.id || ''),
      at,
      day: dayName(at),
      platform: String(ep.where?.platform || ev.where?.platform || ''),
      chat: String(ep.where?.chat || ev.where?.chat || ''),
      group: ep.where?.group || ev.where?.group || null,
      scope: String(ep.scope || ev.scope || 'private'),
      who: ep.who?.others?.[0] || ev.who || null,
      act: String(ep.act || ev.act || 'say'),
      text: String(ev.text ?? ep.quote ?? '').slice(0, 2000),
      quote: String(ep.quote || ev.quote || '').slice(0, 500),
      vis: ep.vis || ev.vis || null,
      src: ev.src || null,
      atIso: isoOf(at),
    }
    if (!appendJsonl(file, row)) return null
    ids.add(id)
    return id
  } catch { return null }
}

/** 读某天的原文（默认今天）。 */
export function readDay(day = dayName()) {
  return readJsonl(path.join(rawDir(), `${dayName(day)}.jsonl`))
}

/** 最近的日文件（新 → 旧）。 */
export function recentFiles({ days = 7 } = {}) {
  return listFiles(rawDir(), DAY_RE).slice(-Math.max(1, days)).reverse().map((f) => path.join(rawDir(), f))
}

/* ── 崩溃恢复：有 raw、没 ep 的补回来 ─────────────────────────────── */

let _rebuild = null
/** episode.mjs 启动时注册：raw 行 → 情景行（保持原 ep id）。 */
export function setRebuilder(fn) {
  _rebuild = typeof fn === 'function' ? fn : null
}

/**
 * 扫最近几天的 raw，重建缺失的 ep。
 * @param {{days?:number, limit?:number, hasEp?:(id:string)=>boolean}} opts
 * @returns {{recovered:number, scanned:number, failed:number}}
 */
export function recover({ days = 7, limit = 500, hasEp = null } = {}) {
  const out = { recovered: 0, scanned: 0, failed: 0 }
  if (!_rebuild || typeof hasEp !== 'function') return out
  for (const file of recentFiles({ days })) {
    // 日文件大了就只读尾部：恢复是兜底，不是全量重建
    const rows = readJsonl(file, { limit: limit * 4 })
    for (const row of rows) {
      if (out.recovered >= limit) return out
      out.scanned++
      if (!row?.ep || !row?.ev) continue
      try {
        if (hasEp(row.ep)) continue
        const ep = _rebuild(row)
        if (ep) out.recovered++
        else out.failed++
      } catch { out.failed++ }
    }
  }
  return out
}

export function stats() {
  const files = listFiles(rawDir(), DAY_RE)
  let bytes = 0
  for (const f of files) bytes += fileInfo(path.join(rawDir(), f)).size
  return { days: files.length, bytes }
}

export { dayName }
