// lib/memory-api.js —— 「大肥鱼 · 记忆」页的宿主侧薄适配层（T19）。
//
// 只做三件事：
//   1. 把 URL 查询串（view/from/to/limit/q/day/month/state/id）变成 panel-api 的参数；
//   2. 统一包一层 { ok, view, data }，未知视图给 400；
//   3. 把配置里的 brain.mode 透传给 overview（panel-api 自己不读配置文件）。
// 真正的读取、脱敏、截断、空态都在 tools/brain/panel-api.mjs，这里不落盘、不跑 LLM。
import fs from 'node:fs'
import path from 'node:path'
import * as panel from '../runtime/brain/panel-api.mjs'
import * as selfModel from '../runtime/brain/self.mjs'
import { kagGraphPath, dreamDir, semDir } from '../runtime/brain/paths.mjs'
import { readJson } from '../runtime/brain/json.mjs'
import { dataPath } from '../runtime/lib/paths.mjs'

export const MEMORY_VIEWS = Object.freeze([
  'overview', 'timeline', 'story', 'journal', 'topics', 'episode', 'review', 'dream', 'alarms', 'galaxy', 'self',
])

/** 面板视图名 → panel-api 导出名（route 用单数 dream，函数叫 dreams）。 */
const VIEW_ALIASES = Object.freeze({
  overview: 'overview',
  timeline: 'timeline',
  story: 'story',
  journal: 'journal',
  topics: 'topics',
  episode: 'episode',
  review: 'review',
  dream: 'dreams',
  dreams: 'dreams',
  alarm: 'alarms',
  alarms: 'alarms',
  galaxy: 'galaxy',
  self: 'self',
})

function overridesPath() {
  return path.join(semDir(), 'ui-overrides.json')
}

export function readUiOverrides() {
  const raw = readJson(overridesPath(), null)
  return {
    edited: raw && typeof raw.edited === 'object' && !Array.isArray(raw.edited) ? raw.edited : {},
    forgotten: raw && typeof raw.forgotten === 'object' && !Array.isArray(raw.forgotten) ? raw.forgotten : {},
  }
}

export function mutateUiOverride({ action, id, summary } = {}) {
  const key = String(id || '').trim()
  if (!key) return { ok: false, error: '缺少记忆 id' }
  const ov = readUiOverrides()
  if (action === 'forget') {
    ov.forgotten[key] = { at: Date.now() }
  } else if (action === 'edit') {
    const txt = String(summary || '').trim().slice(0, 300)
    if (!txt) return { ok: false, error: '纠错内容不能为空' }
    ov.edited[key] = { summary: txt, editedAt: Date.now() }
    delete ov.forgotten[key]
  } else {
    return { ok: false, error: '未知记忆操作' }
  }
  const target = overridesPath()
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const tmp = target + '.tmp.' + process.pid + '.' + Date.now()
  fs.writeFileSync(tmp, JSON.stringify(ov, null, 2), 'utf8')
  fs.renameSync(tmp, target)
  return { ok: true, id: key, action }
}

export function inferMemoryScope(ep) {
  const p = String(ep?.platform || ep?.where?.platform || 'misc').toLowerCase()
  const aud = String(ep?.audience || ep?.where?.audience || '').toLowerCase()
  if (p === 'wechat') {
    const contact = String(ep?.who?.name || ep?.who?.id || ep?.where?.chatId || '').trim()
    return {
      key: contact ? 'wechat:' + contact : 'wechat',
      kind: 'wechat',
      label: contact ? `微信隔离 · ${contact}` : '微信隔离',
    }
  }
  if (aud === 'public' || p === 'bilibili' || p === 'douyin') {
    return { key: 'public', kind: 'public', label: '公开平台' }
  }
  return { key: 'owner', kind: 'owner', label: '主人私域' }
}

function buildGalaxyView(now, mode) {
  const ov = panel.overview({ now, mode })
  const uiOv = readUiOverrides()
  const topicRes = panel.topics({ depth: 3, limit: 100 })
  const tlRes = panel.timeline({ limit: 80, audienceCtx: 'owner', now })
  const revRes = panel.review({ now })
  const dreamRes = panel.dreams({ limit: 24 })
  const kag = readJson(kagGraphPath(), null)
  const strengthRaw = readJson(path.join(semDir(), 'strength.json'), {}) || {}

  const strengthById = new Map()
  for (const r of (revRes.items || [])) {
    if (r && r.id) strengthById.set(String(r.id), r)
  }
  if (strengthRaw && typeof strengthRaw === 'object' && !Array.isArray(strengthRaw)) {
    for (const [id, r] of Object.entries(strengthRaw)) {
      if (!strengthById.has(id) && r && typeof r === 'object') {
        strengthById.set(id, { id, strength: Number(r.strength ?? 1), due: false, decayed: Number(r.strength ?? 1) < 0.6, hits: Number(r.hits || 0) })
      }
    }
  }

  const nodeMap = new Map()
  const edgeMap = new Map()
  const addNode = (n) => {
    if (!n || !n.id || nodeMap.has(n.id) || nodeMap.size >= 260) return
    nodeMap.set(n.id, n)
  }
  const addEdge = (from, to, kind) => {
    if (!from || !to || from === to || edgeMap.size >= 600) return
    const key = `${from}|${to}|${kind}`
    if (edgeMap.has(key)) return
    edgeMap.set(key, { from, to, kind })
  }

  for (const t of (topicRes.topics || [])) {
    addNode({
      id: String(t.id),
      kind: 'topic',
      label: String(t.name || t.id).slice(0, 32),
      parent: t.parent || null,
      epCount: Number(t.epCount || 0),
      kw: Array.isArray(t.kw) ? t.kw.slice(0, 6) : [],
      strength: 1,
    })
    if (t.parent) addEdge(String(t.id), String(t.parent), 'parent')
  }

  for (const ep of (tlRes.items || [])) {
    const id = String(ep.id || '')
    if (!id || uiOv.forgotten[id]) continue
    const st = strengthById.get(id)
    const edited = uiOv.edited[id]?.summary
    const sum = String(edited || ep.summary || ep.text || '').slice(0, 140)
    const scope = inferMemoryScope(ep)
    addNode({
      id,
      kind: 'episode',
      label: (sum || id).slice(0, 36),
      summary: sum,
      edited: !!edited,
      scope,
      at: Number(ep.at || 0),
      day: String(ep.day || ''),
      platform: String(ep.platform || ep.where?.platform || 'misc'),
      who: ep.who || null,
      salience: Number(ep.salience ?? 0.5),
      strength: Number(st?.strength ?? 1),
      due: !!st?.due,
      decayed: !!st?.decayed,
      topics: Array.isArray(ep.topics) ? ep.topics.slice(0, 4) : [],
    })
    for (const tid of (ep.topics || [])) addEdge(id, String(tid), 'topic')
  }

  if (kag && Array.isArray(kag.nodes)) {
    for (const kn of kag.nodes) {
      if (!kn || !kn.id) continue
      const k = String(kn.kind || 'entity')
      if (k !== 'fact' && k !== 'entity' && k !== 'topic') continue
      addNode({
        id: String(kn.id),
        kind: k,
        label: String(kn.label || kn.name || kn.id).slice(0, 36),
        conf: Number(kn.fact?.conf ?? 0.8),
        disputed: kn.fact?.status === 'disputed',
        epIds: Array.isArray(kn.epIds) ? kn.epIds.slice(0, 6) : [],
        strength: 1,
      })
    }
    for (const ke of (kag.edges || [])) {
      if (ke && ke.from && ke.to && nodeMap.has(String(ke.from)) && nodeMap.has(String(ke.to))) {
        addEdge(String(ke.from), String(ke.to), String(ke.kind || 'relates'))
      }
    }
  }

  for (const dr of (dreamRes.items || [])) {
    const id = String(dr.id || '')
    if (!id) continue
    addNode({
      id,
      kind: 'dream',
      label: String(dr.text || dr.summary || dr.kind || '梦境').slice(0, 36),
      text: String(dr.text || dr.summary || '').slice(0, 180),
      dreamKind: String(dr.kind || 'replay'),
      at: Number(dr.at || 0),
      conf: Number(dr.conf ?? 0.7),
      prov: Array.isArray(dr.prov) ? dr.prov.slice(0, 6) : [],
      strength: 1,
    })
    for (const pid of (dr.prov || [])) {
      if (nodeMap.has(String(pid))) addEdge(id, String(pid), 'dream-prov')
    }
    for (const tid of (dr.topics || [])) {
      if (nodeMap.has(String(tid))) addEdge(id, String(tid), 'topic')
    }
  }

  const edges = Array.from(edgeMap.values()).filter((e) => nodeMap.has(e.from) && nodeMap.has(e.to))
  return {
    nodes: Array.from(nodeMap.values()),
    edges,
    stats: {
      totalNodes: nodeMap.size,
      totalEdges: edges.length,
      episodes: Number(ov?.episodes?.total || 0),
      today: Number(ov?.episodes?.today || 0),
      due: Number(ov?.review?.due || 0),
      alarms: Number(ov?.alarms?.pending || 0),
      mode,
    },
    updatedAt: Number(kag?.updatedAt || now),
  }
}

function buildSelfView() {
  let doc = { owner: '', self: '', narrative: '' }
  try { doc = selfModel.read() } catch {}
  let meta = { version: 0 }
  try { meta = selfModel.readMeta() || { version: 0 } } catch {}
  let hist = []
  try { hist = selfModel.history(8) || [] } catch {}
  const winsRaw = readJson(dataPath('brain', 'meta', 'wins.json'), { items: [] })
  const wins = Array.isArray(winsRaw?.items) ? winsRaw.items.slice(-8).reverse() : []
  return {
    owner: String(doc.owner || '').slice(0, 1200),
    self: String(doc.self || '').slice(0, 1200),
    narrative: String(doc.narrative || '').slice(0, 1200),
    meta: {
      version: Number(meta.version || 0),
      updatedAt: Number(meta.updatedAt || meta.lastAt || 0),
      lastSection: String(meta.lastSection || ''),
      lastReason: String(meta.lastReason || meta.lastWhy || '').slice(0, 160),
      prov: Array.isArray(meta.prov) ? meta.prov.slice(0, 6) : [],
    },
    history: hist,
    wins,
  }
}

function readLatestDreamProse(day) {
  try {
    const dir = dreamDir()
    if (day && /^\d{4}-\d{2}-\d{2}$/.test(day)) {
      const f = path.join(dir, day + '.md')
      if (fs.existsSync(f)) return { day, prose: fs.readFileSync(f, 'utf8').slice(0, 2400) }
    }
    const files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort().reverse()
    if (!files.length) return { day: '', prose: '' }
    const pickFile = files[0]
    return { day: pickFile.slice(0, 10), prose: fs.readFileSync(path.join(dir, pickFile), 'utf8').slice(0, 2400) }
  } catch { return { day: '', prose: '' } }
}

function readSupplementalJournalCards(uiOv = { edited: {}, forgotten: {} }) {
  const files = [
    ['dream', dataPath('brain', 'dream-journal.jsonl')],
    ['cowatch', dataPath('brain', 'cowatch-journal.jsonl')],
  ]
  const cards = []
  for (const [fallbackPlat, file] of files) {
    let raw = ''
    try {
      if (fs.existsSync(file)) raw = fs.readFileSync(file, 'utf8')
    } catch { raw = '' }
    if (!raw.trim()) continue
    for (const line of raw.split(/\r?\n/)) {
      const s = line.trim()
      if (!s) continue
      let row = null
      try { row = JSON.parse(s) } catch { row = null }
      if (!row || typeof row !== 'object' || !row.id) continue
      const id = String(row.id)
      if (uiOv.forgotten[id]) continue
      const edited = uiOv.edited[id]?.summary
      const summary = String(edited || row.summary || row.commentary || row.prose || row.label || '').trim()
      if (!summary) continue
      cards.push({
        id,
        at: Number(row.at || row.savedAt || row.createdAt || 0),
        platform: String(row.platform || fallbackPlat),
        scope: row.scope ? (typeof row.scope === 'object' ? row.scope : inferMemoryScope({ platform: row.platform || fallbackPlat })) : { key: 'owner', kind: 'owner', label: '主人私域' },
        summary,
        ...(edited ? { edited: true } : {}),
        ...(Array.isArray(row.motifs) ? { motifs: row.motifs } : {}),
        ...(row.svgCard ? { svgCard: String(row.svgCard) } : {}),
      })
    }
  }
  return cards
}

const toInt = (value) => {
  if (value === undefined || value === null || value === '') return undefined
  const n = Math.trunc(Number(value))
  return Number.isFinite(n) ? n : undefined
}

const pick = (params, keys) => {
  for (const key of keys) {
    const value = params?.[key]
    if (value !== undefined && value !== null && value !== '') return value
  }
  return undefined
}

const fail = (view, status, error) => ({ ok: false, view, status, error })

/**
 * 读一个只读视图。
 * @param {string} view overview|timeline|story|journal|topics|episode|review|dream|alarms
 * @param {object} params 查询参数（字符串或数字）
 * @param {{mode?:string, now?:number}} [opts]
 * @returns {{ok:true, view:string, data:any}|{ok:false, view:string, status:number, error:string}}
 */
export function readMemoryView(view, params = {}, opts = {}) {
  const rawView = String(view ?? 'overview').trim().toLowerCase() || 'overview'
  const target = VIEW_ALIASES[rawView]
  if (!target) {
    return fail(rawView, 400, `未知视图：${rawView}（可用：${MEMORY_VIEWS.join(' / ')}）`)
  }
  const now = Number.isFinite(Number(opts.now)) ? Number(opts.now) : Date.now()
  const mode = String(opts.mode || 'shadow')
  const p = params && typeof params === 'object' ? params : {}

  try {
    let data
    switch (target) {
      case 'overview':
        data = panel.overview({ now, mode })
        break
      case 'timeline': {
        const rawTl = panel.timeline({
          from: p.from,
          to: p.to,
          limit: toInt(p.limit),
          q: p.q,
          audienceCtx: pick(p, ['audienceCtx', 'audience']) ?? 'owner',
          now,
        })
        const uiOv = readUiOverrides()
        const items = (rawTl?.items || [])
          .filter((ep) => !uiOv.forgotten[String(ep?.id || '')])
          .map((ep) => {
            const id = String(ep?.id || '')
            const edited = uiOv.edited[id]?.summary
            return {
              ...ep,
              ...(edited ? { summary: edited, edited: true } : {}),
              scope: inferMemoryScope(ep),
            }
          })
        data = { ...rawTl, items }
        break
      }
      case 'story':
        data = panel.story(pick(p, ['day']))
        break
      case 'journal': {
        const baseJournal = panel.journal({ month: p.month, lines: toInt(p.lines ?? p.limit) })
        const uiOv = readUiOverrides()
        const extraCards = readSupplementalJournalCards(uiOv)
        const rawTl = panel.timeline({ limit: toInt(p.limit) || 120, audienceCtx: 'owner', now })
        const tlCards = (rawTl?.items || [])
          .filter((ep) => !uiOv.forgotten[String(ep?.id || '')])
          .map((ep) => {
            const id = String(ep?.id || '')
            const edited = uiOv.edited[id]?.summary
            return {
              ...ep,
              ...(edited ? { summary: edited, edited: true } : {}),
              scope: inferMemoryScope(ep),
            }
          })
        const seenIds = new Set()
        const cards = [...extraCards, ...tlCards]
          .filter((c) => {
            if (!c?.id || seenIds.has(c.id)) return false
            seenIds.add(c.id)
            return true
          })
          .sort((a, b) => Number(b.at || 0) - Number(a.at || 0))
          .slice(0, toInt(p.limit) || 120)
        data = { ...baseJournal, cards }
        break
      }
      case 'topics':
        data = panel.topics({ depth: toInt(p.depth), limit: toInt(p.limit) })
        break
      case 'episode':
        data = panel.episode(pick(p, ['id']))
        break
      case 'review':
        data = panel.review({ state: p.state, now })
        break
      case 'dreams': {
        const d = panel.dreams({ limit: toInt(p.limit) })
        const proseInfo = readLatestDreamProse(p.day)
        data = proseInfo.prose ? { ...d, proseDay: proseInfo.day, prose: proseInfo.prose } : d
        break
      }
      case 'alarms':
        data = panel.alarms({ state: p.state })
        break
      case 'galaxy':
        data = buildGalaxyView(now, mode)
        break
      case 'self':
        data = buildSelfView()
        break
      default:
        return fail(rawView, 400, `未知视图：${rawView}`)
    }
    return { ok: true, view: rawView, data }
  } catch (e) {
    return fail(rawView, 500, String(e?.message ?? e).slice(0, 300))
  }
}

/** 从 req.url（路径 + 查询串）直接读视图，给 lib/index.js 的 route 用。 */
export function readMemoryViewFromUrl(rawUrl, opts = {}) {
  let url
  try {
    url = rawUrl instanceof URL ? rawUrl : new URL(String(rawUrl || '/'), 'http://localhost')
  } catch {
    return fail('overview', 400, 'URL 不合法')
  }
  const params = Object.fromEntries(url.searchParams.entries())
  const view = url.searchParams.get('view') || 'overview'
  return readMemoryView(view, params, opts)
}
