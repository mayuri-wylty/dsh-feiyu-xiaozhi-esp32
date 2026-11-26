// brain/review —— L6 艾宾浩斯复习：strength.json 的读写方 + SM-2 lite 间隔。
//
// 设计边界（不碰别人的文件）：
//   · 旧字段 {strength, hits, lastHit} 继续有效；只**追加** stabilityDays / nextAt /
//     lapses / lastGrade / reviews（外加内部用的 streak / decayedAt），旧读取方不受影响。
//   · episode.touchStrength 仍在写同一份文件；本文件所有写操作走 store.mutateJson（跨进程锁）。
//   · consolidate.decayStrengths 也会衰减 strength —— 本文件用 decayedAt 做"每天最多一次"，
//     避免同一晚 review + consolidate 各衰减一遍。
//
// 命中召回时的强化由调用方 touch(ids, {grade})；夜间 run() 只处理到期项。
import path from 'node:path'
import { config } from '../lib/config.mjs'
import { readJson } from './json.mjs'
import { semDir, dayName, consolidateCursorPath } from './paths.mjs'
import { episodeById } from './episode.mjs'
import { mutateJson as storeMutateJson } from './store.mjs'
import { OWNER, allowed } from './visibility.mjs'

export const REVIEW_VERSION = 1

const DAY_MS = 86400_000
const FADE_BELOW = 0.6
const LEGACY_DUE_BELOW = 0.85

const brainCfg = () => {
  try { return config().brain || {} } catch { return {} }
}
const reviewCfg = () => brainCfg().review || {}
const layerOn = () => brainCfg().layers?.review !== false

const num = (v, d = 0) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : d
}
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n))
const round3 = (n) => Number(Number(n || 0).toFixed(3))
const strengthPath = () => path.join(semDir(), 'strength.json')

const cfgNum = (key, fallback) => {
  const n = Number(reviewCfg()[key])
  return Number.isFinite(n) && n >= 0 ? n : fallback
}
const minStrength = () => cfgNum('minStrength', 0.05)
const maxStrength = () => cfgNum('maxStrength', 3)
const capDays = () => cfgNum('capDays', 180)
const decayPerDay = () => {
  const v = cfgNum('decayPerDay', 0.97)
  return v > 0 && v <= 1 ? v : 0.97
}
const dailyMax = () => {
  const n = cfgNum('dailyMax', 40)
  return n > 0 ? Math.floor(n) : 40
}
const hitTop = () => {
  const n = cfgNum('hitTop', 6)
  return n > 0 ? Math.floor(n) : 6
}
const intervals = () => {
  const raw = reviewCfg().intervalsDays
  const list = (Array.isArray(raw) ? raw : []).map(Number).filter((n) => Number.isFinite(n) && n > 0)
  return (list.length ? list : [1, 2, 4, 8, 16, 32, 64, 128]).sort((a, b) => a - b)
}
const cadence = () => {
  const list = intervals()
  return Math.min(capDays(), list[list.length - 1] || 128)
}

/* ── 读（不写盘） ─────────────────────────────────────────────────── */

/** 兼容三种旧形状：{id:row} / [{id,...}] / {items:[{id,...}]}。 */
function asMap(doc) {
  if (!doc || typeof doc !== 'object') return {}
  if (Array.isArray(doc)) {
    const out = {}
    for (const row of doc) if (row && row.id) out[String(row.id)] = { ...row }
    return out
  }
  if (Array.isArray(doc.items)) {
    const out = {}
    for (const row of doc.items) if (row && row.id) out[String(row.id)] = { ...row }
    return out
  }
  const out = {}
  for (const [id, row] of Object.entries(doc)) {
    if (row && typeof row === 'object' && !Array.isArray(row)) out[String(id)] = { ...row }
  }
  return out
}

function loadMap() {
  return asMap(readJson(strengthPath(), {}))
}

/** 对外视图：保留未知字段，补齐新字段的默认值。 */
function rowView(id, raw) {
  const r = raw && typeof raw === 'object' ? raw : {}
  return {
    ...r,
    id: String(id),
    strength: round3(clamp(num(r.strength, 1), minStrength(), maxStrength())),
    hits: Math.max(0, Math.floor(num(r.hits))),
    lastHit: Math.max(0, num(r.lastHit)),
    stabilityDays: Math.max(0, num(r.stabilityDays)),
    nextAt: Math.max(0, num(r.nextAt)),
    lapses: Math.max(0, Math.floor(num(r.lapses))),
    lastGrade: clamp(num(r.lastGrade), 0, 5),
    reviews: Math.max(0, Math.floor(num(r.reviews))),
    streak: Math.max(0, Math.floor(num(r.streak))),
  }
}

function isDue(row, now) {
  if (row.nextAt > 0) return row.nextAt <= now
  return row.strength < LEGACY_DUE_BELOW
}

/** 单条记忆的复习状态；不存在 → null。 */
export function stateOf(id) {
  const key = String(id || '')
  if (!key) return null
  const raw = loadMap()[key]
  return raw ? rowView(key, raw) : null
}

/** 到期列表（nextAt<=now；没有 nextAt 的旧行按 strength<0.85 视为到期）。 */
export function due({ now = Date.now(), limit } = {}) {
  if (!layerOn()) return []
  const cap = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.floor(Number(limit)) : dailyMax()
  return Object.entries(loadMap())
    .map(([id, raw]) => rowView(id, raw))
    .filter((row) => isDue(row, now))
    .sort((a, b) => (a.nextAt || 0) - (b.nextAt || 0) || a.strength - b.strength)
    .slice(0, cap)
}

/** 正在变淡的记忆（给梦境"遗忘"用；按 strength 升序）。 */
export function fading({ limit = 20, now = Date.now() } = {}) {
  if (!layerOn()) return []
  const cap = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.floor(Number(limit)) : 20
  return Object.entries(loadMap())
    .map(([id, raw]) => rowView(id, raw))
    .filter((row) => row.strength < FADE_BELOW)
    .sort((a, b) => a.strength - b.strength || a.lastHit - b.lastHit)
    .slice(0, cap)
    .map((row) => {
      const ep = episodeById(row.id)
      return { ...row, gist: String(ep?.gist || ep?.quote || ''), at: Number(ep?.at) || 0 }
    })
}

/* ── 写 ───────────────────────────────────────────────────────────── */

function applyOne(raw, grade, now) {
  const row = raw && typeof raw === 'object' ? { ...raw } : {}
  const g = clamp(Math.floor(num(grade, 4)), 0, 5)
  const list = intervals()
  row.hits = Math.max(0, Math.floor(num(row.hits))) + 1
  row.lastHit = now
  row.lastGrade = g
  row.reviews = Math.max(0, Math.floor(num(row.reviews))) + 1

  if (g >= 3) {
    row.streak = Math.max(0, Math.floor(num(row.streak))) + 1
    const idx = Math.min(row.streak - 1, list.length - 1)
    row.stabilityDays = Math.min(capDays(), list[idx])
    row.nextAt = now + row.stabilityDays * DAY_MS
    const gain = g >= 5 ? 0.3 : g === 4 ? 0.2 : 0.12
    row.strength = round3(clamp(num(row.strength, 1) + gain, minStrength(), maxStrength()))
  } else {
    // 忘了：间隔回到第一档，强度打折；lapses 单独记账（不删记忆）。
    row.streak = 0
    row.lapses = Math.max(0, Math.floor(num(row.lapses))) + 1
    row.stabilityDays = Math.min(capDays(), list[0])
    row.nextAt = now + row.stabilityDays * DAY_MS
    row.strength = round3(clamp(num(row.strength, 1) * 0.6, minStrength(), maxStrength()))
  }
  return row
}

function applyGrades(plan, now) {
  const byId = new Map()
  for (const item of plan) {
    const id = String(item?.id || '')
    if (!id) continue
    byId.set(id, item.grade)
  }
  if (!byId.size) return { touched: 0, items: [] }
  const out = storeMutateJson(strengthPath(), {}, (cur) => {
    const map = asMap(cur)
    for (const [id, grade] of byId) map[id] = applyOne(map[id], grade, now)
    return map
  })
  const items = [...byId.keys()].map((id) => rowView(id, out[id]))
  return { touched: byId.size, items }
}

/**
 * 命中召回后的强化（调用方在"她真的想起了这条"时调用）。
 * @param {string|string[]} ids
 * @param {{grade?:number, now?:number}} [opts] grade 0..5，>=3 视为想起来
 * @returns {{touched:number, items:Array, off?:boolean}}
 */
export function touch(ids, { grade = 4, now = Date.now() } = {}) {
  if (!layerOn()) return { touched: 0, items: [], off: true }
  const list = (Array.isArray(ids) ? ids : [ids]).map(String).filter(Boolean)
  const r = applyGrades(list.map((id) => ({ id, grade })), now)
  return { ...r, ids: list }
}

function heuristicGrade(row) {
  const s = num(row.strength, 1)
  if (s >= 1.5) return 5
  if (s >= 1.0) return 4
  if (s >= 0.6) return 3
  if (s >= 0.3) return 2
  return 1
}

function parseGrade(raw) {
  if (!raw || typeof raw === 'object' || typeof raw.then === 'function') return null
  const m = String(raw).match(/\{[\s\S]*\}/)
  if (!m) return null
  try {
    const j = JSON.parse(m[0])
    const g = Number(j.grade)
    return Number.isFinite(g) ? clamp(Math.floor(g), 0, 5) : null
  } catch { return null }
}

/**
 * 夜间复习：处理到期项。chatFn 可选（同步），返回 {"grade":0..5}；
 * 不传 / 坏 JSON / 抛异常都落回规则评分（按 strength 估）。
 * @returns {{reviewed:number, due:number, items:Array, llmCalls:number, dryRun?:boolean, off?:boolean}}
 */
export function run({ now = Date.now(), limit, dryRun = false, chatFn = null } = {}) {
  if (!layerOn()) return { reviewed: 0, due: 0, items: [], llmCalls: 0, off: true }
  const list = due({ now, limit })
  if (!list.length) return { reviewed: 0, due: 0, items: [], llmCalls: 0, off: false }

  let llmCalls = 0
  const plan = []
  for (const row of list) {
    let grade = heuristicGrade(row)
    if (chatFn) {
      try {
        const ep = episodeById(row.id)
        const gist = String(ep?.gist || ep?.quote || '').slice(0, 80)
        const ask = [
          '下面是一条快要忘掉的记忆。判断现在还能不能想起来，只输出 JSON：',
          '{"grade":0到5的整数}（5=完全清楚，3=勉强记得，0=完全忘了）',
          '---',
          gist || `记忆 ${row.id}`,
        ].join('\n')
        const parsed = parseGrade(chatFn([{ role: 'user', content: ask }]))
        if (parsed !== null) grade = parsed
        llmCalls++
      } catch { /* 落回规则评分 */ }
    }
    plan.push({ id: row.id, grade })
  }

  if (dryRun) {
    const map = loadMap()
    return {
      reviewed: 0,
      due: list.length,
      dryRun: true,
      llmCalls,
      items: plan.map((p) => ({ ...rowView(p.id, map[p.id]), grade: p.grade })),
    }
  }
  const res = applyGrades(plan, now)
  return { reviewed: res.touched, due: list.length, items: res.items, llmCalls, off: false }
}

/**
 * 夜间衰减（每天最多一次；不改变 nextAt，只降 strength）。
 * @returns {{decayed:number, skipped:number, off?:boolean}}
 */
export function decay({ now = Date.now() } = {}) {
  if (!layerOn()) return { decayed: 0, skipped: 0, off: true }
  const today = dayName(new Date(now))
  // consolidate 的旧实现也会衰减同一份 strength.json；它今天已经跑过就不再叠加一次。
  const cons = readJson(consolidateCursorPath(), null)
  if (cons && Number(cons.lastRunAt) && dayName(new Date(Number(cons.lastRunAt))) === today) {
    return { decayed: 0, skipped: Object.keys(loadMap()).length, off: false, reason: 'consolidated-today' }
  }
  let decayed = 0
  let skipped = 0
  try {
    storeMutateJson(strengthPath(), {}, (cur) => {
      const map = asMap(cur)
      for (const [id, row] of Object.entries(map)) {
        const last = num(row.lastHit)
        if (!last) { skipped++; continue }
        if (row.decayedAt && dayName(new Date(num(row.decayedAt))) === today) { skipped++; continue }
        const days = (Number(now) - last) / DAY_MS
        if (!(days > 1)) { skipped++; continue }
        row.strength = round3(clamp(num(row.strength, 1) * Math.pow(decayPerDay(), Math.min(capDays(), days)), minStrength(), maxStrength()))
        row.decayedAt = now
        decayed++
      }
      return map
    })
  } catch { /* 锁忙：本轮跳过，不阻塞主链 */ }
  return { decayed, skipped, off: false }
}

/* ── 提示词槽 ─────────────────────────────────────────────────────── */

/**
 * 复习槽（≤ limit 行；调用方再按 prompt.reviewChars 截 80 字）。
 * 只给**当前受众看得见**的记忆：联系人 A 的复习项不会出现在 B 的上下文。
 * @param {{limit?:number, audienceCtx?:string|object, now?:number}} [opts]
 */
export function promptBlock({ limit, audienceCtx = OWNER, now = Date.now() } = {}) {
  if (!layerOn()) return ''
  const cap = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.floor(Number(limit)) : hitTop()
  const list = due({ now, limit: Math.max(cap * 3, cap) })
  const lines = []
  for (const row of list) {
    if (lines.length >= cap) break
    const ep = episodeById(row.id)
    if (!ep) continue
    if (!allowed(ep, audienceCtx)) continue
    const gist = String(ep.gist || ep.quote || '').replace(/\s+/g, ' ').trim().slice(0, 30)
    if (!gist) continue
    lines.push(`· 还想得起来吗：${gist}`)
  }
  return lines.join('\n')
}

/** 面板/doctor：复习层现状。 */
export function stats({ now = Date.now() } = {}) {
  if (!layerOn()) return { v: REVIEW_VERSION, rows: 0, due: 0, fading: 0, avgStrength: 0, off: true }
  const rows = Object.entries(loadMap()).map(([id, raw]) => rowView(id, raw))
  const dueCount = rows.filter((r) => isDue(r, now)).length
  const fadeCount = rows.filter((r) => r.strength < FADE_BELOW).length
  const avg = rows.length ? round3(rows.reduce((n, r) => n + r.strength, 0) / rows.length) : 0
  return { v: REVIEW_VERSION, rows: rows.length, due: dueCount, fading: fadeCount, avgStrength: avg, off: false }
}

export const _internal = { intervals, cadence, isDue, FADE_BELOW }
