// brain/panel-api —— 「大肥鱼 · 记忆」页的只读数据面（T19）。
//
// 铁律（v4 设计 §9）：
//   · 只读：不跑 LLM、不写盘、不推进游标；面板刷新一百次也不能改变记忆。
//   · 缺文件是常态：返回空数组/空对象，绝不抛给路由层。
//   · 读坏/读不到的文件记进 errors（对象视图）；单条文本截断，单列表 ≤200 条。
//   · 所有返回值都必须是 JSON-safe（只含 string / number / boolean / null / array / plain object）。
//
// 这里直接读 brain/ 下的文件（raw / ep / story / journal / index / sem / alarm / dream），
// 不 import 各层的写模块 —— 面板不该因为某层正在迁移/半写入而整页白屏。
import fs from 'node:fs'
import path from 'node:path'
import { readJsonl, listFiles } from './json.mjs'
import {
  epDir, semDir, factsPath, rawDir, rawFile, storyDir, storyFile, monthJournalFile,
  dayName, monthName, topicsPath, topicLinksPath, dreamItemsPath, alarmsPath,
  consolidateCursorPath,
} from './paths.mjs'
import { filter as filterAudience } from './visibility.mjs'

/** 任何单列表最多返回这么多条（路由/面板共用）。 */
export const MAX_LIST = 200

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_RE = /^\d{4}-\d{2}$/
const EP_RE = /^\d{4}-\d{2}\.jsonl$/
const RAW_RE = /^\d{4}-\d{2}-\d{2}\.jsonl$/
// 与 tools/brain/alarms.mjs 的 STATES 对齐：pending/fired/missed 还算"活着"，acked 才结束。
const TERMINAL_ALARM = new Set(['done', 'acked', 'cancelled', 'canceled', 'expired', 'dismissed', 'closed'])

/* ── 小工具 ─────────────────────────────────────────────────────────── */

const clip = (value, max) => {
  if (value === undefined || value === null) return ''
  const text = typeof value === 'string' ? value : String(value)
  return text.length > max ? text.slice(0, max) : text
}

const num = (value, fallback = 0) => {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function clampInt(value, fallback, min, max) {
  if (value === undefined || value === null || value === '') return fallback
  const n = Math.trunc(Number(value))
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

/** 本地日期：'2026-11-26' → Date（不要用 new Date('2026-11-26')，那是 UTC，跨时区会差一天）。 */
function dateOfDay(day) {
  const m = String(day || '').match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(day)
}

function dateOfMonth(month) {
  const m = String(month || '').match(/^(\d{4})-(\d{2})$/)
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, 1) : new Date(month)
}

function dayOf(at) {
  const t = Number(at)
  if (!Number.isFinite(t) || t <= 0) return ''
  return dayName(new Date(t))
}

/** 带错误上报的 JSON 读：坏文件进 errors，缺文件不算错。 */
function readJsonSafe(file, errors, label) {
  try {
    const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '')
    if (!raw.trim()) return null
    return JSON.parse(raw)
  } catch (e) {
    if (e?.code !== 'ENOENT' && Array.isArray(errors)) {
      errors.push(`${label || path.basename(file)}: ${String(e?.message ?? e).slice(0, 120)}`)
    }
    return null
  }
}

/* ── 情景读取（带 stat 缓存；只读） ─────────────────────────────────── */

const epCache = { stamp: '', rows: [] }

function epFiles() {
  return listFiles(epDir(), EP_RE).map((f) => path.join(epDir(), f))
}

function readEps() {
  const files = epFiles()
  let stamp = ''
  for (const file of files) {
    try {
      const st = fs.statSync(file)
      stamp += `${file}:${st.size}:${st.mtimeMs}|`
    } catch {
      stamp += `${file}:?|`
    }
  }
  if (stamp === epCache.stamp) return epCache.rows
  const rows = []
  for (const file of files) {
    for (const row of readJsonl(file)) {
      if (row && typeof row === 'object') rows.push(row)
    }
  }
  rows.sort((a, b) => num(a.at) - num(b.at))
  epCache.stamp = stamp
  epCache.rows = rows
  return rows
}

/* ── 形状归一 ───────────────────────────────────────────────────────── */

function compactWho(who) {
  if (!who) return { name: '', kind: '' }
  if (typeof who === 'string') return { name: clip(who, 40), kind: '' }
  if (Array.isArray(who.others)) {
    const first = who.others.find((x) => x && typeof x === 'object')
    if (first) return { name: clip(first.name ?? first.id ?? '', 40), kind: String(first.kind || '') }
    return { name: clip(who.self ?? '', 40), kind: who.self ? 'self' : '' }
  }
  return { name: clip(who.name ?? who.id ?? '', 40), kind: String(who.kind || '') }
}

function textHaystack(ep) {
  const parts = [ep?.gist, ep?.quote]
  if (Array.isArray(ep?.entities)) parts.push(...ep.entities)
  if (Array.isArray(ep?.who?.others)) for (const w of ep.who.others) parts.push(w?.name)
  parts.push(ep?.where?.chat)
  return parts.filter(Boolean).join(' ').toLowerCase()
}

const parseBound = (value, endOfDay, fallback) => {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value === 'number') return value
  const text = String(value).trim()
  if (/^\d+$/.test(text)) return Number(text)
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) {
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]),
      endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0)
    return d.getTime()
  }
  const t = Date.parse(text)
  return Number.isFinite(t) ? t : fallback
}

const WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function dayTitle(story, day) {
  const title = story?.title || story?.headline || story?.journalLine
  if (typeof title === 'string' && title.trim()) return clip(title, 120)
  const d = dateOfDay(day)
  return Number.isFinite(d.getTime()) ? `${day} ${WEEK_CN[d.getDay()]}` : String(day || '')
}

/** 故事 thread 里任意深度的 epIds（形状还没冻结，别假设只有 bullets）。 */
function threadEpIds(thread) {
  const ids = new Set()
  const walk = (value, depth = 0) => {
    if (!value || depth > 8) return
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1)
      return
    }
    if (typeof value !== 'object') return
    for (const [key, val] of Object.entries(value)) {
      if (/^epIds?$/i.test(key)) {
        for (const item of Array.isArray(val) ? val : [val]) {
          if (typeof item === 'string' || typeof item === 'number') ids.add(String(item))
        }
        continue
      }
      walk(val, depth + 1)
    }
  }
  walk(thread)
  return ids
}

function threadTitle(thread, index) {
  for (const key of ['title', 'name', 'topic', 'label']) {
    const value = thread?.[key]
    if (typeof value === 'string' && value.trim()) return clip(value, 80)
  }
  if (thread?.id) return clip(thread.id, 80)
  return `第${index + 1}段`
}

function threadNameFor(story, ep) {
  const threads = Array.isArray(story?.threads) ? story.threads : []
  for (let i = 0; i < threads.length; i++) {
    if (threadEpIds(threads[i]).has(String(ep?.id))) return threadTitle(threads[i], i)
  }
  return null
}

function storyForDay(day, cache, errors) {
  if (!DAY_RE.test(String(day || ''))) return null
  if (cache && cache.has(day)) return cache.get(day)
  const doc = readJsonSafe(storyFile(dateOfDay(day)), errors, `story:${day}`)
  if (cache) cache.set(day, doc)
  return doc
}

/* ── 闹钟 / 强度 / 事实 / 话题 ──────────────────────────────────────── */

function alarmItems(errors) {
  const doc = readJsonSafe(alarmsPath(), errors, 'alarms')
  if (Array.isArray(doc)) return doc
  return Array.isArray(doc?.items) ? doc.items : []
}

function compactAlarm(alarm) {
  const acks = Array.isArray(alarm?.acks)
    ? alarm.acks.length
    : num(alarm?.acks ?? alarm?.ackCount, 0)
  return {
    id: String(alarm?.id || ''),
    text: clip(alarm?.text ?? alarm?.title ?? '', 200),
    state: String(alarm?.state || ''),
    dueAt: num(alarm?.dueAt ?? alarm?.nextAt ?? alarm?.at, 0),
    acks,
  }
}

const alarmRefersTo = (alarm, id) => {
  if (!alarm || typeof alarm !== 'object') return false
  if (String(alarm.epId || '') === id) return true
  if (String(alarm.ref || '') === id) return true
  if (String(alarm.source || '') === id) return true
  for (const key of ['prov', 'epIds']) {
    if (Array.isArray(alarm[key]) && alarm[key].map(String).includes(id)) return true
  }
  return false
}

function strengthRows(errors) {
  const doc = readJsonSafe(path.join(semDir(), 'strength.json'), errors, 'strength')
  if (!doc || typeof doc !== 'object') return []
  const rows = []
  const put = (id, row) => {
    if (row && typeof row === 'object' && !Array.isArray(row)) rows.push({ ...row, id: String(row.id ?? id ?? '') })
  }
  if (Array.isArray(doc)) {
    for (const row of doc) put(row?.id, row)
  } else if (Array.isArray(doc.items)) {
    for (const row of doc.items) put(row?.id, row)
  } else {
    for (const [id, row] of Object.entries(doc)) put(id, row)
  }
  return rows
}

function reviewEntries(now, errors) {
  const eps = readEps()
  const byId = new Map(eps.map((ep) => [String(ep.id || ''), ep]))
  return strengthRows(errors).map((row) => {
    const id = String(row.id || '')
    const strength = num(row.strength, 1)
    const nextAt = num(row.nextAt, 0)
    const ep = byId.get(id)
    return {
      id,
      strength,
      hits: num(row.hits, 0),
      lastHit: num(row.lastHit, 0),
      stabilityDays: num(row.stabilityDays, 0),
      nextAt,
      lapses: num(row.lapses, 0),
      lastGrade: num(row.lastGrade, 0),
      reviews: num(row.reviews, 0),
      due: nextAt > 0 ? nextAt <= now : strength < 0.85,
      decayed: strength < 0.6,
      text: clip(ep?.gist || ep?.quote || '', 200),
    }
  })
}

function factItems(errors) {
  const doc = readJsonSafe(factsPath(), errors, 'facts')
  if (Array.isArray(doc)) return doc
  if (Array.isArray(doc?.items)) return doc.items
  if (doc && typeof doc === 'object') {
    const rows = []
    for (const value of Object.values(doc)) {
      if (Array.isArray(value)) rows.push(...value)
      else if (value && typeof value === 'object' && value.id) rows.push(value)
    }
    return rows
  }
  return []
}

function topicNodes(errors) {
  const doc = readJsonSafe(topicsPath(), errors, 'topics')
  if (Array.isArray(doc)) return doc
  return Array.isArray(doc?.nodes) ? doc.nodes : []
}

function compactTopic(node) {
  if (typeof node === 'string') {
    return { id: node, name: clip(node, 80), parent: null, kw: [], weight: 0, first: 0, last: 0, epCount: 0 }
  }
  return {
    id: String(node?.id ?? node?.name ?? ''),
    name: clip(node?.name ?? node?.id ?? '', 80),
    parent: node?.parent === undefined || node?.parent === null ? null : String(node.parent),
    kw: Array.isArray(node?.kw) ? node.kw.slice(0, 12).map((x) => clip(x, 30)) : [],
    weight: num(node?.weight, 0),
    first: num(node?.first, 0),
    last: num(node?.last, 0),
    epCount: num(node?.epCount, 0),
  }
}

/* ── 视图：overview ─────────────────────────────────────────────────── */

export function overview({ now = Date.now(), mode = 'shadow' } = {}) {
  const errors = []
  const eps = readEps()
  const today = dayOf(now)
  const counts = { today: 0, total: eps.length, due: 0, alarms: 0, contacts: 0, groups: 0 }
  const contacts = new Set()
  const groups = new Set()

  for (const ep of eps) {
    if (dayOf(ep?.at) === today) counts.today++
    const scope = String(ep?.scope || 'private')
    const platform = String(ep?.where?.platform || '')
    const chat = String(ep?.where?.chat ?? '')
    if (scope === 'group') {
      const key = String(ep?.where?.group || chat || platform)
      if (key) groups.add(key)
    } else if (scope !== 'public') {
      const key = `${platform}:${chat}`
      if (chat || platform) contacts.add(key)
    }
  }

  counts.due = reviewEntries(now, errors).filter((row) => row.due).length
  counts.alarms = alarmItems(errors).filter((row) => !TERMINAL_ALARM.has(String(row?.state || '').toLowerCase())).length
  counts.contacts = contacts.size
  counts.groups = groups.size

  const storyFiles = listFiles(storyDir(), /^\d{4}-\d{2}-\d{2}\.json$/)
  let lastStory = null
  const lastStoryFile = storyFiles[storyFiles.length - 1]
  if (lastStoryFile) {
    const day = lastStoryFile.slice(0, 10)
    const doc = readJsonSafe(storyFile(dateOfDay(day)), errors, `story:${day}`)
    lastStory = {
      day,
      builtAt: num(doc?.builtAt, 0),
      threads: Array.isArray(doc?.threads) ? doc.threads.length : 0,
    }
  }

  const cursor = readJsonSafe(consolidateCursorPath(), errors, 'consolidate-cursor')
  const lastConsolidate = cursor && typeof cursor === 'object'
    ? { lastRunAt: num(cursor.lastRunAt, 0), processed: num(cursor.processed, 0) }
    : null

  return {
    mode: String(mode || 'shadow'),
    counts,
    lastStory,
    lastConsolidate,
    errors: errors.slice(0, 20),
  }
}

/* ── 视图：timeline ─────────────────────────────────────────────────── */

export function timeline({ from, to, limit, q, audienceCtx, now = Date.now() } = {}) {
  const errors = []
  const cap = clampInt(limit, 100, 1, MAX_LIST)
  let lo = parseBound(from, false, now - 7 * 86400_000)
  let hi = parseBound(to, true, now)
  if (hi < lo) [lo, hi] = [hi, lo]

  const needle = String(q || '').trim().toLowerCase()
  let rows = readEps().filter((ep) => {
    const at = num(ep?.at)
    return at >= lo && at <= hi
  })
  if (audienceCtx !== undefined && audienceCtx !== null && audienceCtx !== '') {
    rows = filterAudience(rows, audienceCtx)
  }
  if (needle) rows = rows.filter((ep) => textHaystack(ep).includes(needle))
  rows = rows.slice(-cap)

  const storyCache = new Map()
  const grouped = new Map()
  for (const ep of rows) {
    const day = dayOf(ep?.at) || 'unknown'
    if (!grouped.has(day)) grouped.set(day, [])
    grouped.get(day).push(ep)
  }

  const days = [...grouped.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .map(([day, list]) => {
      const story = storyForDay(day, storyCache, errors)
      const items = list
        .slice()
        .sort((a, b) => num(a.at) - num(b.at))
        .map((ep) => ({
          id: String(ep?.id || ''),
          at: num(ep?.at),
          who: compactWho(ep?.who),
          text: clip(ep?.gist || ep?.quote || '', 200),
          scope: String(ep?.scope || 'private'),
          storyThread: threadNameFor(story, ep),
        }))
      return { day, title: dayTitle(story, day), count: items.length, items }
    })

  return { days, errors: errors.slice(0, 20) }
}

/* ── 视图：story / journal / topics ─────────────────────────────────── */

export function story(day = dayName()) {
  const key = String(day || '')
  if (!DAY_RE.test(key)) return null
  return readJsonSafe(storyFile(dateOfDay(key)), [], `story:${key}`)
}

export function journal({ month = monthName(), lines = 40 } = {}) {
  const errors = []
  const key = String(month || '')
  if (!MONTH_RE.test(key)) {
    return { month: key, lines: [], errors: ['month 需为 YYYY-MM'] }
  }
  const count = clampInt(lines, 40, 1, MAX_LIST)
  const rows = readJsonl(monthJournalFile(dateOfMonth(key)), { limit: count })
  const out = rows
    .map((row) => {
      if (!row || typeof row !== 'object') return null
      const item = {
        day: String(row.day || row.dayKey || ''),
        rev: num(row.rev, 1),
        at: num(row.at, 0),
        storyId: String(row.storyId || ''),
        text: clip(row.text ?? row.line ?? '', 400),
      }
      if (row.hash) item.hash = String(row.hash)
      return item
    })
    .filter(Boolean)
  return { month: key, lines: out.slice(-MAX_LIST), errors: errors.slice(0, 20) }
}

export function topics({ depth = 0, limit = 50 } = {}) {
  const errors = []
  const cap = clampInt(limit, 50, 1, MAX_LIST)
  const nodes = topicNodes(errors)
    .map(compactTopic)
    .filter((node) => node.id || node.name)
    .sort((a, b) => (b.weight - a.weight) || (b.epCount - a.epCount) || a.name.localeCompare(b.name))
    .slice(0, cap)

  const levels = clampInt(depth, 0, 0, 6)
  if (levels <= 1) return nodes

  const byId = new Map(nodes.map((node) => [node.id, { ...node, children: [] }]))
  const roots = []
  for (const node of byId.values()) {
    const parent = node.parent !== null ? byId.get(String(node.parent)) : null
    if (parent && parent !== node) parent.children.push(node)
    else roots.push(node)
  }
  const prune = (list, level) => list.map((node) => ({
    ...node,
    children: level + 1 >= levels ? [] : prune(node.children, level + 1),
  }))
  return prune(roots, 1)
}

/* ── 视图：episode（溯源链 raw → ep → story/topic/fact） ────────────── */

function findRaw(ep) {
  const day = DAY_RE.test(String(ep?.day || '')) ? String(ep.day) : dayOf(ep?.at)
  const wanted = new Set([ep?.rawId, ep?.srcEv, ep?.id].filter(Boolean).map(String))
  const matches = (row) => Boolean(row) && (
    wanted.has(String(row.id || ''))
    || wanted.has(String(row.ev || ''))
    || String(row.ep || '') === String(ep?.id || '')
  )

  if (day) {
    for (const row of readJsonl(rawFile(dateOfDay(day)))) if (matches(row)) return row
  }
  const files = listFiles(rawDir(), RAW_RE).map((f) => path.join(rawDir(), f))
  for (const file of files) {
    if (day && path.basename(file) === `${day}.jsonl`) continue
    for (const row of readJsonl(file)) if (matches(row)) return row
  }
  return null
}

function compactEpisode(ep, day) {
  return {
    id: String(ep?.id || ''),
    at: num(ep?.at),
    day: String(day || ''),
    who: compactWho(ep?.who),
    where: {
      platform: String(ep?.where?.platform || ''),
      chat: String(ep?.where?.chat ?? ''),
      group: ep?.where?.group ? String(ep.where.group) : null,
    },
    scope: String(ep?.scope || ''),
    gist: clip(ep?.gist ?? '', 400),
    quote: clip(ep?.quote ?? '', 400),
    feel: ep?.feel && typeof ep.feel === 'object'
      ? { valence: num(ep.feel.valence), arousal: num(ep.feel.arousal), label: String(ep.feel.label || '') }
      : null,
    salience: num(ep?.salience, 0),
    entities: Array.isArray(ep?.entities) ? ep.entities.slice(0, 12).map((x) => clip(x, 40)) : [],
    rawId: ep?.rawId ? String(ep.rawId) : '',
    srcEv: ep?.srcEv ? String(ep.srcEv) : '',
  }
}

export function episode(id) {
  const errors = []
  const target = String(id ?? '')
  if (!target) {
    return {
      ep: null, raw: null, story: null, topics: [], facts: [], alarms: [],
      trace: [{ kind: 'ep', id: target, status: 'missing' }],
      errors: errors.slice(0, 20),
    }
  }

  const ep = readEps().find((row) => String(row?.id || '') === target)
  if (!ep) {
    return {
      ep: null, raw: null, story: null, topics: [], facts: [], alarms: [],
      trace: [{ kind: 'ep', id: target, status: 'missing' }],
      errors: errors.slice(0, 20),
    }
  }

  const day = DAY_RE.test(String(ep.day || '')) ? String(ep.day) : dayOf(ep.at)
  const raw = findRaw(ep)
  const storyDoc = day ? storyForDay(day, null, errors) : null

  const links = readJsonl(topicLinksPath()).filter((link) => String(link?.epId || '') === target)
  const nodeById = new Map(topicNodes(errors).map((node) => [String(node?.id ?? ''), node]))
  const epTopics = links.map((link) => {
    const node = nodeById.get(String(link.topicId || ''))
    return {
      id: String(link.topicId || ''),
      name: clip(node?.name ?? link.topicId ?? '', 80),
      score: num(link.score, 0),
      via: String(link.via || ''),
    }
  }).slice(0, MAX_LIST)

  const facts = factItems(errors)
    .filter((fact) => Array.isArray(fact?.prov) && fact.prov.map(String).includes(target))
    .slice(0, MAX_LIST)
    .map((fact) => ({
      id: String(fact.id || ''),
      s: String(fact.s || ''),
      p: String(fact.p || ''),
      o: clip(fact.o, 80),
      status: String(fact.status || ''),
      conf: num(fact?.belief?.conf, 0),
      from: num(fact?.valid?.from, 0),
      to: num(fact?.valid?.to, 0),
    }))

  const alarmRows = alarmItems(errors)
    .filter((alarm) => alarmRefersTo(alarm, target))
    .sort((a, b) => num(a?.dueAt ?? a?.nextAt ?? a?.at) - num(b?.dueAt ?? b?.nextAt ?? b?.at))
    .slice(0, MAX_LIST)
    .map(compactAlarm)

  const trace = [
    {
      kind: 'raw',
      id: raw ? String(raw.id || '') : String(ep.rawId || ep.srcEv || ''),
      status: raw ? 'ok' : 'missing',
    },
    { kind: 'ep', id: target, status: 'ok', at: num(ep.at) },
    { kind: 'story', id: day || null, status: storyDoc ? 'ok' : 'missing' },
    ...epTopics.map((topic) => ({ kind: 'topic', id: topic.id, status: 'ok' })),
    ...facts.map((fact) => ({ kind: 'fact', id: fact.id, status: 'ok' })),
    ...alarmRows.map((alarm) => ({ kind: 'alarm', id: alarm.id, status: 'ok' })),
  ]

  return {
    ep: compactEpisode(ep, day),
    raw: raw
      ? {
          id: String(raw.id || ''),
          ev: String(raw.ev || ''),
          ep: String(raw.ep || ''),
          at: num(raw.at, 0),
          day: String(raw.day || day || ''),
          platform: String(raw.platform || raw?.where?.platform || ''),
          chat: String(raw.chat ?? raw?.where?.chat ?? ''),
          scope: String(raw.scope || ''),
          who: compactWho(raw.who),
          text: clip(raw.text ?? raw.quote ?? '', 400),
          vis: raw.vis && typeof raw.vis === 'object'
            ? {
                v: num(raw.vis.v, 0),
                cls: String(raw.vis.cls || ''),
                aud: Array.isArray(raw.vis.aud) ? raw.vis.aud.slice(0, 8).map(String) : [],
              }
            : null,
        }
      : null,
    story: storyDoc,
    topics: epTopics,
    facts,
    alarms: alarmRows,
    trace,
    errors: errors.slice(0, 20),
  }
}

/* ── 视图：review / dreams / alarms ────────────────────────────────── */

export function review({ state = '', now = Date.now() } = {}) {
  const errors = []
  const all = reviewEntries(now, errors)
  const key = String(state || '').trim().toLowerCase()
  let rows
  if (key === 'all') rows = all
  else if (key === 'due') rows = all.filter((row) => row.due)
  else if (key === 'decayed') rows = all.filter((row) => row.decayed)
  else rows = all.filter((row) => row.due || row.decayed)

  return rows
    .sort((a, b) => (num(a.nextAt, Number.MAX_SAFE_INTEGER) - num(b.nextAt, Number.MAX_SAFE_INTEGER)) || (a.strength - b.strength))
    .slice(0, MAX_LIST)
}

export function dreams({ limit = 30 } = {}) {
  const cap = clampInt(limit, 30, 1, MAX_LIST)
  return readJsonl(dreamItemsPath(), { limit: cap })
    .map((row) => ({
      id: String(row?.id || ''),
      day: String(row?.day || ''),
      kind: String(row?.kind || ''),
      text: clip(row?.text ?? '', 300),
      prov: Array.isArray(row?.prov) ? row.prov.slice(0, 10).map(String) : [],
      topics: Array.isArray(row?.topics) ? row.topics.slice(0, 10).map(String) : [],
      conf: num(row?.conf, 0),
    }))
    .filter((row) => row.id || row.text)
}

export function alarms({ state = '' } = {}) {
  const errors = []
  const key = String(state || '').trim().toLowerCase()
  let rows = alarmItems(errors)
  if (key && key !== 'all') {
    const wanted = new Set(key.split(',').map((x) => x.trim()).filter(Boolean))
    rows = rows.filter((alarm) => {
      const st = String(alarm?.state || '').toLowerCase()
      if (wanted.has('active')) return !TERMINAL_ALARM.has(st)
      return wanted.has(st)
    })
  }
  return rows
    .slice()
    .sort((a, b) => num(a?.dueAt ?? a?.nextAt ?? a?.at) - num(b?.dueAt ?? b?.nextAt ?? b?.at))
    .slice(0, MAX_LIST)
    .map(compactAlarm)
}
