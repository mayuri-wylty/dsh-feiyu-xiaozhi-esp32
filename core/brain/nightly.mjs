// brain/nightly —— T14 夜间总调度：story → journal → review → consolidate → dream
//                  → lexicon → kag → vector。
//
// 三条约束：
//   1. **单步失败不拖垮后续**。每步独立 try/catch，results 里记 {step, ok, error}，
//      后面的步骤照跑；整天的历史仍然落账（避免 catchUp 无限重试同一晚）。
//   2. **补跑不重复**。每次 run 把"壁钟日"记进 meta/nightly.json 的 history；
//      catchUp 只跑最近 maxCatchUpDays 天里 history 缺的天，从旧到新。
//      每个补跑用当天 23:00 的时间戳，保证 story 取的是"前一天"、dream 写的是当天文件。
//   3. **不投递消息**。夜间只做派生层；要发消息由调用方注入（delivery 不在本模块）。
//
// 层开关：story→layers.daily，journal→layers.monthly，review→layers.review，
// dream→layers.dream，lexicon→layers.lexicon（词典/话题/实体同属 L4），
// kag→layers.kag，vector→layers.vector（默认关，只有显式 true 才跑）。
// consolidate 没有独立开关（layers.consolidate 显式 false 才跳过）。
// schema/competence 不在这里跑 —— 由 nightly 的调用方按需补。
import path from 'node:path'
import { config } from '../lib/config.mjs'
import { readJson, writeJsonAtomic } from './json.mjs'
import { tryExclusive } from './store.mjs'
import { metaDir, dayName } from './paths.mjs'
import * as story from './story.mjs'
import * as journal from './journal.mjs'
import * as review from './review.mjs'
import * as consolidate from './consolidate.mjs'
import * as schema from './schema.mjs'
import * as competence from './competence.mjs'
import * as dream from './dream.mjs'
import * as keywords from './keywords.mjs'
import * as entities from './entities.mjs'
import * as topics from './topics.mjs'
import * as kag from './kag.mjs'
import * as vector from './vector/index.mjs'
import { allEpisodes } from './episode.mjs'

export const NIGHTLY_VERSION = 1

const DEFAULT_ORDER = ['story', 'journal', 'review', 'consolidate', 'dream', 'lexicon', 'kag', 'vector']
const NIGHTLY_LOCK = 'brain-nightly'
const STEP_LAYER = {
  story: 'daily',
  journal: 'monthly',
  review: 'review',
  consolidate: 'consolidate',
  dream: 'dream',
  lexicon: 'lexicon',
  kag: 'kag',
  vector: 'vector',
}
const MAX_HISTORY = 200

const brainCfg = () => {
  try { return config().brain || {} } catch { return {} }
}
const nightlyCfg = () => brainCfg().nightly || {}
const layersOf = () => brainCfg().layers || {}

const orderOf = () => {
  const raw = nightlyCfg().order
  const list = Array.isArray(raw) && raw.length ? raw.map(String) : DEFAULT_ORDER
  return list
}
const maxCatchUpDays = () => {
  const n = Number(nightlyCfg().maxCatchUpDays)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 7
}
const nightlyEnabled = () => nightlyCfg().enabled !== false

const errText = (e) => String(e?.message || e || 'error').slice(0, 200)

/* ── 日期 ─────────────────────────────────────────────────────────── */

const dayDate = (key) => {
  const [y, m, d] = String(key).split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0)
}

/** 本地"昨天"的日键（用正午构造，避开夏令时/时区抖动）。 */
function yesterdayKey(nowMs) {
  const d = new Date(Number(nowMs) || Date.now())
  return dayName(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12, 0, 0, 0))
}

/** 某天的夜间时刻（默认 04:30；brain.nightly.at 可改）。 */
function slotOf(day, hhmm) {
  const d = dayDate(day)
  const m = String(hhmm || '').match(/^(\d{1,2}):(\d{2})$/)
  const h = m ? Math.max(0, Math.min(23, Number(m[1]))) : 23
  const mi = m ? Math.max(0, Math.min(59, Number(m[2]))) : 0
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, mi, 0, 0).getTime()
}

/* ── meta/nightly.json ────────────────────────────────────────────── */

const metaPath = () => path.join(metaDir(), 'nightly.json')

function loadMeta() {
  const j = readJson(metaPath(), null)
  return {
    v: NIGHTLY_VERSION,
    lastDay: String(j?.lastDay || ''),
    lastAt: Number(j?.lastAt) || 0,
    history: j && typeof j.history === 'object' && !Array.isArray(j.history) ? j.history : {},
  }
}

function pruneHistory(history, nowMs) {
  const keepDays = Math.max(30, maxCatchUpDays() * 4)
  const d = new Date(Number(nowMs) || Date.now())
  const cutoff = dayName(new Date(d.getFullYear(), d.getMonth(), d.getDate() - keepDays, 12, 0, 0, 0))
  const out = {}
  for (const [day, row] of Object.entries(history)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day >= cutoff) out[day] = row
  }
  const keys = Object.keys(out).sort()
  while (keys.length > MAX_HISTORY) delete out[keys.shift()]
  return out
}

function saveMeta(day, at, results) {
  const meta = loadMeta()
  meta.v = NIGHTLY_VERSION
  meta.lastDay = day
  meta.lastAt = at
  meta.history[day] = {
    at,
    ranAt: Date.now(),
    ok: results.every((r) => r.ok !== false),
    steps: results.map((r) => ({
      step: r.step,
      ok: r.ok !== false,
      skipped: Boolean(r.skipped),
      error: r.error || '',
    })),
  }
  meta.history = pruneHistory(meta.history, at)
  try { writeJsonAtomic(metaPath(), meta) } catch { /* 记账失败不影响今晚已经做完的事 */ }
  return meta
}

/* ── 各步骤（deps 只给测试注入坏步骤用） ─────────────────────────── */

function stepStory({ now, dryRun, deps }) {
  const mod = deps?.story || story
  const day = yesterdayKey(now)
  const existing = typeof mod.get === 'function' ? mod.get(day, { now }) : null
  if (existing) return { skipped: true, reason: 'exists', day }
  const built = mod.buildDay({ day, now, force: false, dryRun })
  if (!built) return { skipped: true, reason: 'layer-off', day }
  return { day, threads: Array.isArray(built.threads) ? built.threads.length : 0, method: built.method || '' }
}

/**
 * L3 月志：把"昨天"的日故事压成一行追加进月志（幂等，同 day+hash 不重复）。
 * story 步骤先跑，正常能读到刚写的故事；层关或补跑时没有故事就跳过。
 */
function stepJournal({ now, dryRun, deps }) {
  const day = yesterdayKey(now)
  const storyMod = deps?.story || story
  const st = typeof storyMod.get === 'function' ? storyMod.get(day, { now }) : null
  if (!st) return { skipped: true, reason: 'no-story', day }
  if (dryRun) return { skipped: true, reason: 'dry-run', day }
  const mod = deps?.journal || journal
  const row = mod.appendFromStory(st, { now })
  if (!row) return { skipped: true, reason: 'layer-off', day }
  return { day, month: day.slice(0, 7), rows: Array.isArray(row.rows) ? row.rows.length : 1 }
}

/**
 * L4 词典/实体/话题：增量学习新情景（learn/sync 按 ep.id 去重，传全量是安全的），
 * 再全量重算话题树。三个模块各自认 layers.lexicon（层关时自己 no-op）。
 */
function stepLexicon({ now, dryRun, deps }) {
  const kw = deps?.keywords || keywords
  const ent = deps?.entities || entities
  const top = deps?.topics || topics
  const eps = dryRun ? [] : allEpisodes()
  const l = kw.learn(eps, { now })
  const e = ent.sync(eps, { now })
  const t = top.build({ now, write: !dryRun })
  return {
    terms: Number(l?.terms) || 0,
    added: Number(l?.added) || 0,
    entities: Number(e?.items) || 0,
    entAdded: Number(e?.added) || 0,
    topics: Array.isArray(t?.nodes) ? t.nodes.length : 0,
    links: Number(t?.addedLinks) || 0,
  }
}

/** L5 KAG：从实体/事实/话题建关系图并落盘（面板与线索扩散用）。 */
function stepKag({ now, dryRun, deps }) {
  const mod = deps?.kag || kag
  const g = mod.buildGraph({ now, write: !dryRun })
  return {
    nodes: Array.isArray(g?.nodes) ? g.nodes.length : 0,
    edges: Array.isArray(g?.edges) ? g.edges.length : 0,
    off: Boolean(g?.off),
  }
}

/**
 * L5 可选的向量层：默认关（layers.vector 必须显式 true）。
 * hash provider 同步完成；http provider 返回 Promise —— 夜间不等网络，
 * 记 queued 后让它在后台落盘（失败静默，检索侧本来就 fail-open 到关键词）。
 */
function stepVector({ now, dryRun, deps }) {
  if (layersOf().vector !== true) return { skipped: true, reason: 'layer-off' }
  if (dryRun) return { skipped: true, reason: 'dry-run' }
  const mod = deps?.vector || vector
  const r = mod.upsert(allEpisodes())
  if (r && typeof r.then === 'function') {
    r.catch(() => {})
    return { queued: true, async: true }
  }
  return {
    upserted: Number(r?.upserted) || 0,
    skipped: Number(r?.skipped) || 0,
    off: Boolean(r?.off),
  }
}

function stepReview({ now, dryRun, deps }) {
  const mod = deps?.review || review
  const r = mod.run({ now, dryRun })
  if (r?.off) return { skipped: true, reason: 'layer-off' }
  return {
    reviewed: Number(r?.reviewed) || 0,
    due: Number(r?.due) || 0,
    llmCalls: Number(r?.llmCalls) || 0,
  }
}

function stepConsolidate({ now, chatFn, dryRun, deps }) {
  const mod = deps?.consolidate || consolidate
  const r = mod.run({ now, chatFn, dryRun })
  if (r && r.ok === false) throw new Error(r.reason || 'consolidate-failed')
  // 巩固后重建派生层（图式 O6 / 能力自评 O13）—— live 装配的 self/schema/competence
  // 槽位吃这两个文件；只跑 `brain consolidate` 时由 index.runConsolidation 做，夜间
  // 路径走的是这里，不能漏。失败静默（派生层可删可重建）。
  const derived = { schema: null, competence: null }
  if (!dryRun) {
    try { derived.schema = (deps?.schema || schema).build({ now, write: true })?.items?.length ?? null } catch {}
    try { derived.competence = (deps?.competence || competence).derive({ now, write: true })?.items?.length ?? null } catch {}
  }
  return {
    processed: Number(r?.processed) || 0,
    clusters: Number(r?.clusters) || 0,
    llmCalls: Number(r?.llmCalls) || 0,
    facts: r?.facts || { added: 0, merged: 0, rejected: 0 },
    schema: derived.schema,
    competence: derived.competence,
  }
}

function stepDream({ now, chatFn, dryRun, deps }) {
  const mod = deps?.dream || dream
  const r = mod.run({ now, chatFn, dryRun })
  if (r && r.ok === false) {
    if (r.reason === 'layer-off') return { skipped: true, reason: 'layer-off' }
    throw new Error(r.reason || 'dream-failed')
  }
  return {
    day: r?.day || dayName(new Date(now)),
    items: Array.isArray(r?.items) ? r.items.length : 0,
    written: Boolean(r?.written),
    method: r?.phases?.narrate?.method || '',
  }
}

const STEPS = {
  story: stepStory,
  journal: stepJournal,
  review: stepReview,
  consolidate: stepConsolidate,
  dream: stepDream,
  lexicon: stepLexicon,
  kag: stepKag,
  vector: stepVector,
}

/* ── 对外 ─────────────────────────────────────────────────────────── */

/**
 * 跑一次完整夜间任务。
 * @param {{now?:number, chatFn?:Function|null, dryRun?:boolean, deps?:object}} [opts]
 * @returns {{ok:boolean, reason?:string, order:string[], results:Array, at:number, day:string}}
 */
export function run(opts = {}) {
  const at = Number(opts.now) || Date.now()
  const order = orderOf()
  if (!nightlyEnabled()) return { ok: false, reason: 'nightly-off', order, results: [], at, day: dayName(new Date(at)) }
  // 单飞：qq-server 与宿主调度器可能同时到点，跨进程锁只放一个进来。
  const release = tryExclusive(NIGHTLY_LOCK, { staleMs: 15 * 60_000 })
  if (!release) return { ok: false, reason: 'busy', order, results: [], at, day: dayName(new Date(at)) }
  try { return runUnlocked(opts) } finally { release() }
}

function runUnlocked({ now = Date.now(), chatFn = null, dryRun = false, deps = null } = {}) {
  const at = Number(now) || Date.now()
  const order = orderOf()

  const layers = layersOf()
  const results = []
  for (const step of order) {
    const layer = STEP_LAYER[step]
    if (layer && layers[layer] === false) {
      results.push({ step, ok: true, skipped: true, reason: 'layer-off' })
      continue
    }
    const fn = STEPS[step]
    if (!fn) {
      results.push({ step, ok: false, error: 'unknown-step' })
      continue
    }
    try {
      results.push({ step, ok: true, ...fn({ now: at, chatFn, dryRun, deps }) })
    } catch (e) {
      results.push({ step, ok: false, error: errText(e) })
    }
  }

  const day = dayName(new Date(at))
  if (!dryRun) saveMeta(day, at, results)
  return { ok: results.every((r) => r.ok !== false), order, results, at, day }
}

/**
 * 补跑最近 maxCatchUpDays 天里没跑过的夜间任务。
 * 只在"当天的 23:00 已过"时把这一天算作到期；从旧到新依次跑。
 * @returns {{ok:boolean, reason?:string, ran:Array, skipped:Array, at:number}}
 */
export function catchUp({ now = Date.now(), chatFn = null, dryRun = false, deps = null } = {}) {
  const at = Number(now) || Date.now()
  if (!nightlyEnabled()) return { ok: false, reason: 'nightly-off', ran: [], skipped: [], at }
  const release = tryExclusive(NIGHTLY_LOCK, { staleMs: 15 * 60_000 })
  if (!release) return { ok: false, reason: 'busy', ran: [], skipped: [], at }
  try { return catchUpUnlocked({ now: at, chatFn, dryRun, deps }) } finally { release() }
}

function catchUpUnlocked({ now = Date.now(), chatFn = null, dryRun = false, deps = null } = {}) {
  const at = Number(now) || Date.now()
  const n = maxCatchUpDays()
  const base = new Date(at)
  const slots = []
  for (let i = 0; i < n; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i, 12, 0, 0, 0)
    const day = dayName(d)
    const slot = slotOf(day, nightlyCfg().at || '04:30')
    if (slot <= at) slots.push({ day, at: slot })
  }
  slots.sort((a, b) => a.at - b.at)

  const meta = loadMeta()
  const ran = []
  const skipped = []
  for (const slot of slots) {
    if (meta.history[slot.day]) {
      skipped.push({ day: slot.day, reason: 'done' })
      continue
    }
    const result = runUnlocked({ now: slot.at, chatFn, dryRun, deps })
    ran.push({ day: slot.day, ok: result.ok !== false, reason: result.reason || '', results: result.results })
  }
  return { ok: ran.every((r) => r.ok), ran, skipped, at }
}

/**
 * 心跳用：今天这次夜间任务该不该跑（只读，不执行、不补跑）。
 * 睡眠跨天由 catchUp 负责；这里只回答"今天的槽位到了没、跑过没"。
 * @returns {{due:boolean, reason?:string, day:string, slot:number}}
 */
export function due({ now = Date.now() } = {}) {
  const at = Number(now) || Date.now()
  const day = dayName(new Date(at))
  if (!nightlyEnabled()) return { due: false, reason: 'nightly-off', day, slot: 0 }
  const slot = slotOf(day, nightlyCfg().at || '04:30')
  if (at < slot) return { due: false, reason: 'before-slot', day, slot }
  const meta = loadMeta()
  if (meta.history[day]) return { due: false, reason: 'done', day, slot }
  return { due: true, day, slot }
}

/** 面板/doctor：夜间任务现状。 */
export function status() {
  const meta = loadMeta()
  return {
    v: NIGHTLY_VERSION,
    lastDay: meta.lastDay,
    lastAt: meta.lastAt,
    order: orderOf(),
    layers: { ...layersOf() },
    enabled: nightlyEnabled(),
    historyDays: Object.keys(meta.history).length,
  }
}

export const _internal = { DEFAULT_ORDER, STEP_LAYER, yesterdayKey, slotOf }
