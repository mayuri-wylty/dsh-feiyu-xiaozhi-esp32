// brain/journal —— L3 月志：故事 → 月分片（YYYY-MM.jsonl）+ 派生 md。
//
// 为什么月志是"按受众拆行"的：
//   story 一天里可能同时有联系人 A、联系人 B、主人私聊。如果只写一行文本，
//   这一行必然同时含 A 和 B 的内容；行级 aud 只能取交集（通常只剩 owner），
//   于是 B 看不到，但**主人会看到一行跨联系人的拼接**，而且将来任何按行过滤
//   的读取都救不回来。所以：**先按 thread.aud 分组，每组写一行**。
//   每行的 aud = 组内 thread.aud 的交集；跨联系人内容永远不进同一条。
//
// 幂等：同 day + hash 已存在就不再追加；内容变了 rev 递增（append-only，不删旧行）。
// 读侧 tailText 只取每天的**最新版本**，再按 audienceCtx 过滤，最后取尾部 N 条。
import fs from 'node:fs'
import path from 'node:path'
import { config } from '../lib/config.mjs'
import { readJsonl, appendJsonl, ensureDir, shortHash } from './json.mjs'
import { monthJournalFile, monthJournalMd, monthName, dayName } from './paths.mjs'
import { OWNER, allowed } from './visibility.mjs'

export const JOURNAL_VERSION = 1

const MAX_ROW_CHARS = 160
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

const brainCfg = () => {
  try { return config().brain || {} } catch { return {} }
}
const layerOn = () => brainCfg().layers?.monthly !== false
const tailDefault = () => {
  const n = Number(brainCfg().monthly?.tailLines)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 40
}

const short = (text, n) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, n)
const audKeyOf = (aud) => [...aud].map(String).sort().join('|')

/** 'YYYY-MM' / Date / 毫秒 → 月键。 */
function monthKeyOf(m, now = Date.now()) {
  const s = String(m ?? '').trim()
  if (/^\d{4}-\d{2}$/.test(s)) return s
  if (DAY_RE.test(s)) return s.slice(0, 7)
  return monthName(new Date(Number(m) || Number(now)))
}

/** 月键 → 本地月中正午 Date（paths 只认 Date，正午不会跨时区换月）。 */
function monthDate(key) {
  const [y, m] = String(key).split('-').map(Number)
  return new Date(y, (m || 1) - 1, 15, 12, 0, 0, 0)
}

function normalizeRow(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const day = String(raw.day || '')
  if (!DAY_RE.test(day)) return null
  const aud = Array.isArray(raw.aud) ? raw.aud.map(String).filter(Boolean) : []
  return {
    day,
    rev: Math.max(1, Number(raw.rev) || 1),
    at: Number(raw.at) || 0,
    storyId: String(raw.storyId || ''),
    hash: String(raw.hash || ''),
    text: String(raw.text || ''),
    aud: aud.length ? aud : [OWNER],       // 旧行没有 aud：fail-closed（只给主人）
  }
}

function rowsOfMonth(key) {
  return readJsonl(monthJournalFile(monthDate(key))).map(normalizeRow).filter(Boolean)
}

/**
 * 每到「一天 × 一个受众签名」只保留 rev 最大的一条（同 rev 取更晚的 at）。
 * 不能只按 day 折叠：同一天 A 行和 B 行都是合法内容，主人两边都要能看到。
 */
function latestByDay(rows) {
  const map = new Map()
  for (const row of rows) {
    const key = `${row.day}|${audKeyOf(row.aud)}`
    const prev = map.get(key)
    if (!prev || row.rev > prev.rev || (row.rev === prev.rev && row.at >= prev.at)) map.set(key, row)
  }
  return [...map.values()].sort((a, b) => a.day.localeCompare(b.day) || audKeyOf(a.aud).localeCompare(audKeyOf(b.aud)))
}

/* ── 写：故事 → 月志 ──────────────────────────────────────────────── */

function groupsOf(story) {
  const threads = Array.isArray(story?.threads) ? story.threads : []
  const groups = new Map()
  for (const t of threads) {
    if (!t || typeof t !== 'object') continue
    const aud = Array.isArray(t.aud) && t.aud.length ? [...new Set(t.aud.map(String).filter(Boolean))] : [OWNER]
    const key = audKeyOf(aud)
    if (!groups.has(key)) groups.set(key, { aud, threads: [] })
    groups.get(key).threads.push(t)
  }
  if (!groups.size) groups.set(OWNER, { aud: [OWNER], threads: [] })
  return [...groups.values()]
}

function textOf(dayKey, group, story) {
  const parts = group.threads.slice(0, 6).map((t) => {
    const title = short(t.title || '一段日子', 12)
    const n = Array.isArray(t.bullets) ? t.bullets.length : 0
    return `${title}${n}条`
  })
  if (!parts.length) {
    // 整天没有 thread（空故事）：只有 owner 行会走到这里，可以用故事自带的摘要行。
    return short(story?.journalLine || `${dayKey}：安安静静的`, MAX_ROW_CHARS)
  }
  return short(`${dayKey}：${parts.join('，')}`, MAX_ROW_CHARS)
}

/**
 * 把一天的故事追加进月志。幂等：同 day+hash 不重复；内容变化时 rev 递增。
 * @param {object} story story.buildDay 的返回值
 * @param {{now?:number}} [opts]
 * @returns {object|null} 主行（aud 只含 owner 的那组优先）；层关闭时 null
 */
export function appendFromStory(story, { now = Date.now() } = {}) {
  if (!layerOn() || !story || typeof story !== 'object') return null
  const day = DAY_RE.test(String(story.day || '')) ? String(story.day) : dayName(Number(now))
  const month = day.slice(0, 7)
  const at = Number(story.builtAt) || Number(now) || Date.now()
  const existing = rowsOfMonth(month)
  const dayRows = existing.filter((r) => r.day === day)
  const maxRev = dayRows.reduce((n, r) => Math.max(n, r.rev), 0)

  const groups = groupsOf(story)
  const rows = []
  for (const group of groups) {
    const text = textOf(day, group, story)
    const hash = shortHash(`${day}|${audKeyOf(group.aud)}|${text}`, 10)
    const same = dayRows.find((r) => r.hash === hash)
    if (same) { rows.push(same); continue }
    const row = {
      day,
      rev: maxRev + 1,
      at,
      storyId: `st-${shortHash(`${day}|${audKeyOf(group.aud)}`, 8)}`,
      hash,
      text,
      aud: group.aud,
      v: JOURNAL_VERSION,
    }
    appendJsonl(monthJournalFile(monthDate(month)), row)
    dayRows.push(row)
    rows.push(row)
  }

  const primary = rows.find((r) => audKeyOf(r.aud) === OWNER) || rows[0] || null
  if (!primary) return null
  const out = { ...primary }
  if (rows.length > 1) out.rows = rows.map((r) => ({ ...r }))
  return out
}

/* ── 读：尾部文本 / 整月 / 派生 md ─────────────────────────────────── */

/**
 * 压缩/梦境前读最后 N 条（按受众过滤后取尾部）。
 * @param {{month?:string, lines?:number, audienceCtx?:string|object, now?:number}} [opts]
 * @returns {string}
 */
export function tailText({ month, lines, audienceCtx = OWNER, now = Date.now() } = {}) {
  if (!layerOn()) return ''
  const key = monthKeyOf(month, now)
  const n = Number.isFinite(Number(lines)) && Number(lines) > 0 ? Math.floor(Number(lines)) : tailDefault()
  const rows = latestByDay(rowsOfMonth(key))
    .filter((row) => allowed({ vis: { aud: row.aud } }, audienceCtx))
    .slice(-n)
  return rows.map((r) => r.text).join('\n')
}

/**
 * 某个月的全部行（append-only 原样返回；不折叠 rev）。
 * @param {string} m 'YYYY-MM'
 * @param {{audienceCtx?:string|object}} [opts]
 */
export function month(m, { audienceCtx } = {}) {
  if (!layerOn()) return []
  const key = monthKeyOf(m)
  let rows = rowsOfMonth(key)
  if (audienceCtx !== undefined) rows = rows.filter((row) => allowed({ vis: { aud: row.aud } }, audienceCtx))
  return rows
}

/**
 * 生成派生 md（每天只写最新版本）。文件是给人看的，不进提示词。
 * @param {string} m 'YYYY-MM'
 * @returns {{month:string,file:string,rows:Array,text:string}|null} 层关闭时 null
 */
export function renderMonth(m, { now = Date.now() } = {}) {
  if (!layerOn()) return null
  const key = monthKeyOf(m, now)
  const rows = latestByDay(rowsOfMonth(key))
  const body = rows.length ? rows.map((r) => `- ${r.text}`).join('\n') : '- （这个月还没有记录）'
  const text = `# ${key} 月志\n\n${body}\n`
  const file = monthJournalMd(monthDate(key))
  ensureDir(path.dirname(file))
  fs.writeFileSync(file, text, 'utf8')
  return { month: key, file, rows, text }
}

/** 面板/doctor：月志现状。 */
export function stats({ month: m, now = Date.now() } = {}) {
  if (!layerOn()) return { v: JOURNAL_VERSION, month: monthKeyOf(m, now), rows: 0, days: 0, off: true }
  const key = monthKeyOf(m, now)
  const rows = rowsOfMonth(key)
  return { v: JOURNAL_VERSION, month: key, rows: rows.length, days: new Set(rows.map((r) => r.day)).size, off: false }
}
