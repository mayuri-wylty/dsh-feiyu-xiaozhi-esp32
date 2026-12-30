// brain/wins —— 做对的本本（L8 首钟的奖励面）。
//
// 只记"真做成、且有证据"的事，来源是别层的账本（intents 的 done、delivery 的送达），
// 不自己发明成绩。写 self/wins.json，纯派生：删了能重建。
// 与 competence 的分工：competence 是"数出来会什么"（≥3 次门槛），这里只留最近做成的原话，
// 首钟时贴一小段给她自己看 —— 所以她不会拿"我应该会"当本事。
import { readJson } from './json.mjs'
import { mutateJson as lockedMutateJson } from './store.mjs'
import { winsPath } from './paths.mjs'

const MAX_ITEMS = 200
const TEXT_MAX = 120
const PROMPT_MAX_CHARS = 120

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

function tsOf(v, fallback = Date.now()) {
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.getTime() : fallback
  if (typeof v === 'number' && Number.isFinite(v)) return v
  const n = Number(v)
  if (Number.isFinite(n) && n > 0) return n
  const t = Date.parse(String(v || ''))
  return Number.isFinite(t) ? t : fallback
}

function evList(v) {
  const arr = Array.isArray(v) ? v : v ? [v] : []
  return arr.map((x) => norm(x)).filter(Boolean).slice(0, 6)
}

function load() {
  const j = readJson(winsPath(), null)
  return j && Array.isArray(j.items) ? j.items : []
}

/**
 * 记一条"做对了"。
 * 同 source+ref 只留一条（重复结算不重复记账）；ref 缺省时用正文代替。
 * @returns {object|null} 新行；去重/空正文/写失败返回 null
 */
export function add({ source = 'misc', ref = '', text = '', evidence = [], prov = '', at = Date.now() } = {}) {
  const atMs = tsOf(at)
  const body = norm(text)
  if (!body) return null
  const src = norm(source).slice(0, 40) || 'misc'
  const key = norm(ref).slice(0, 120) || body.slice(0, 120)
  const proof = evList(evidence)

  let row = null
  try {
    lockedMutateJson(winsPath(), { items: [] }, (cur) => {
      const items = Array.isArray(cur?.items) ? cur.items : []
      if (items.some((x) => x && x.source === src && x.ref === key)) return undefined
      row = {
        id: `wn-${atMs.toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        at: atMs,
        source: src,
        ref: key,
        text: body.slice(0, TEXT_MAX),
        evidence: proof,
        prov: norm(prov).slice(0, 80),
      }
      return { items: [...items, row].slice(-MAX_ITEMS), updatedAt: atMs }
    })
  } catch { return null }
  return row
}

/** 全部（按写入顺序，旧→新）。 */
export function all() {
  return load()
}

/** 最近 N 条（新→旧）。 */
export function recent({ limit = 5 } = {}) {
  const n = Math.max(1, Number(limit) || 5)
  return load().slice(-n).reverse()
}

/** 价值权重：有证据的、来自意图结算的排前面，再按时间。 */
function score(x) {
  return (Array.isArray(x.evidence) && x.evidence.length ? 1 : 0)
    + (x.source === 'intent' ? 2 : 0)
}

/**
 * 提示词块：只给最近的高价值条目，总长 ≤120 字；没有就返回 ''。
 * 首钟时由 alarms 贴在闹钟正文前（设计 §5.5 alarm 槽上限 120）。
 */
export function promptBlock({ limit = 3, maxChars = PROMPT_MAX_CHARS } = {}) {
  const rows = load()
    .filter((x) => norm(x?.text))
    .sort((a, b) => score(b) - score(a) || Number(b.at || 0) - Number(a.at || 0))
    .slice(0, Math.max(1, Number(limit) || 3))
  if (!rows.length) return ''
  const head = '【做对的本本】'
  const lines = []
  let total = head.length
  for (const x of rows) {
    const line = `· ${x.text}`
    if (total + 1 + line.length > maxChars) {
      const room = maxChars - total - 1
      if (room > 4) lines.push(line.slice(0, room))
      break
    }
    lines.push(line)
    total += 1 + line.length
  }
  if (!lines.length) return ''
  return [head, ...lines].join('\n')
}

export function stats() {
  const items = load()
  const bySource = {}
  for (const x of items) bySource[x.source] = (bySource[x.source] || 0) + 1
  return {
    total: items.length,
    bySource,
    lastAt: items.length ? Number(items[items.length - 1].at || 0) : 0,
  }
}
