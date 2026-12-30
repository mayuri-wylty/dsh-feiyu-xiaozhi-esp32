// brain/topics —— L4 话题树：ep → 话题（关键词 / 实体 / 同现），以及话题↔原文链接。
//
// 三条设计约束：
//   1. **规则版，不调 LLM**。assign 只看 ep 自己的文本与实体；build 只做聚合。
//      这样夜间重跑、迁移回填都不会因为模型返回不同而让话题树漂移。
//   2. **话题名可能含私密词**（"鲸鱼"是联系人 A 的暗号）。所以话题本身不是可见单位，
//      **支撑它的 ep 才是**：match / linksFor 都必须用 visibility.allowed 逐条查来源 ep。
//      只由 A 支撑的话题，在 B 的上下文里查不到 —— 这是结构保证，不依赖调用方传对参数。
//   3. **只追加链接**。topic-links.jsonl 是 append-only；build 幂等（同一对 topicId+epId 不重复写）。
//
// 开关：L4 共用 brain.layers.lexicon（词典/话题/实体同属词树层）。
import { config } from '../lib/config.mjs'
import { readJson, readJsonl, writeJsonAtomic, appendJsonl, fileInfo, shortHash } from './json.mjs'
import { topicsPath, topicLinksPath } from './paths.mjs'
import { allEpisodes, episodeById, extractEntities } from './episode.mjs'
import { tokens } from './index-inv.mjs'
import { STOPWORDS } from './keywords.mjs'
import { OWNER, allowed } from './visibility.mjs'

export const TOPICS_VERSION = 1

const DEFAULT_MAX_TOPICS = 500
const DEFAULT_MAX_LINKS_PER_EP = 12
const DEFAULT_MATCH_LIMIT = 8
const KW_PER_NODE = 6

const brainCfg = () => {
  try { return config().brain || {} } catch { return {} }
}
const layerOn = () => brainCfg().layers?.lexicon !== false
const cfgInt = (key, fallback) => {
  const n = Number(brainCfg().lexicon?.[key])
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}
const topK = () => cfgInt('topK', DEFAULT_MATCH_LIMIT)

const normName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const round3 = (n) => Number(Number(n || 0).toFixed(3))

/* ── 话题 id（确定性：同名同 id，重建不漂移） ───────────────────────── */

const entIdOf = (name) => `topic-ent-${shortHash(normName(name).toLowerCase(), 8)}`
const kwIdOf = (term) => `topic-kw-${shortHash(String(term), 8)}`
const isEntId = (id) => String(id || '').startsWith('topic-ent-')

/* ── 规则抽取 ─────────────────────────────────────────────────────── */

function entityNamesOf(ep, text) {
  const out = new Set()
  for (const x of Array.isArray(ep?.entities) ? ep.entities : []) {
    const n = normName(x)
    if (n.length >= 2) out.add(n)
  }
  for (const x of extractEntities(text)) {
    const n = normName(x)
    if (n.length >= 2) out.add(n)
  }
  return [...out]
}

/**
 * 一条 ep 的话题分配（规则版）：实体 3 分；关键词 = 词频 × 长度门槛；
 * 与实体同现的关键词略加权。不调 LLM、不读全局词典，结果只取决于这条 ep。
 * @param {object} ep
 * @param {{limit?:number}} [opts]
 * @returns {Array<{id:string,score:number,name:string,via:'entity'|'kw'|'cooc'}>}
 */
export function assign(ep, { limit } = {}) {
  if (!layerOn() || !ep || !ep.id) return []
  const text = `${ep.gist || ''} ${ep.quote || ''}`.trim()
  if (!text) return []
  const cap = (() => {
    const n = Number(limit)
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : cfgInt('maxLinksPerEp', DEFAULT_MAX_LINKS_PER_EP)
  })()

  const ents = entityNamesOf(ep, text)
  const counts = new Map()
  for (const tk of tokens(text)) {
    if (tk.length < 2 || STOPWORDS.has(tk) || /^\d+$/.test(tk)) continue
    counts.set(tk, (counts.get(tk) || 0) + 1)
  }

  const out = []
  const seen = new Set()
  for (const name of ents) {
    const id = entIdOf(name)
    if (seen.has(id)) continue
    seen.add(id)
    out.push({ id, score: 3 + Math.min(1, name.length / 16), name, via: 'entity' })
  }
  for (const [term, n] of counts) {
    const id = kwIdOf(term)
    if (seen.has(id)) continue
    seen.add(id)
    const cooc = ents.length ? 1.15 : 1
    out.push({
      id,
      score: round3((1 + Math.log(1 + n)) * cooc),
      name: term,
      via: ents.length ? 'cooc' : 'kw',
    })
  }
  out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  return out.slice(0, cap)
}

/* ── 链接文件（进程内缓存；按 size+mtime 失效） ─────────────────────── */

const linksCache = { sig: '', rows: [] }

function allLinks() {
  const info = fileInfo(topicLinksPath())
  const sig = `${info.size}:${info.mtime}`
  if (linksCache.sig === sig) return linksCache.rows
  linksCache.sig = sig
  linksCache.rows = readJsonl(topicLinksPath())
  return linksCache.rows
}

function invalidateLinks() {
  linksCache.sig = ''
  linksCache.rows = []
}

/* ── 构建 / 落盘 ─────────────────────────────────────────────────── */

function bumpTime(node, at) {
  if (!at) return
  if (!node.first || at < node.first) node.first = at
  if (!node.last || at > node.last) node.last = at
}

function topEntries(map, n) {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    .slice(0, n)
    .map(([k]) => k)
}

function emptyDoc() {
  return { v: TOPICS_VERSION, builtAt: 0, docs: 0, nodes: [] }
}

function readDoc() {
  const j = readJson(topicsPath(), null)
  if (!j || typeof j !== 'object' || Array.isArray(j) || !Array.isArray(j.nodes)) return emptyDoc()
  return j
}

/**
 * 全量重算话题树（增量只体现在链接文件：已有 pair 不重复追加）。
 * @param {object} opts
 * @param {number} [opts.now]
 * @param {Function|null} [opts.llm]  预留；规则版不用
 * @param {boolean} [opts.write=true]
 * @returns {{nodes:Array,links:Array,addedLinks:number,docs:number,off?:boolean}}
 */
export function build({ now = Date.now(), llm = null, write = true } = {}) {
  if (!layerOn()) return { nodes: [], links: [], addedLinks: 0, docs: 0, off: true }
  // llm 形参保留给后续"给簇起名"用；当前实现刻意不调模型。
  void llm

  const eps = allEpisodes()
  const nodes = new Map()     // id -> 内部节点（kwMap/coMap 只在此处用）
  const links = []

  for (const ep of eps) {
    if (!ep?.id) continue
    const at = Number(ep.at) || 0
    const assigned = assign(ep)
    if (!assigned.length) continue
    const entRows = assigned.filter((a) => isEntId(a.id))
    const kwRows = assigned.filter((a) => !isEntId(a.id))

    for (const a of assigned) {
      let n = nodes.get(a.id)
      if (!n) {
        n = {
          id: a.id, name: a.name, weight: 0, first: 0, last: 0, epCount: 0,
          kwMap: new Map(), coMap: new Map(),
        }
        nodes.set(a.id, n)
      }
      n.weight = round3(n.weight + a.score)
      bumpTime(n, at)
      n.epCount += 1
      if (!isEntId(a.id)) {
        // 关键词节点：记下同一条 ep 里出现的实体（用于挂父节点）
        for (const e of entRows) n.coMap.set(e.name, (n.coMap.get(e.name) || 0) + 1)
        n.kwMap.set(a.name, (n.kwMap.get(a.name) || 0) + 1)
      } else {
        // 实体节点：记下同条 ep 里一起出现的关键词（面板展示用）
        for (const k of kwRows) n.kwMap.set(k.name, (n.kwMap.get(k.name) || 0) + 1)
      }
      links.push({
        topicId: a.id,
        epId: String(ep.id),
        score: round3(a.score),
        via: a.via,
        at,
      })
    }
  }

  // 超过 maxTopics 按权重裁尾；父节点必须还在，否则子节点升为根。
  const cap = cfgInt('maxTopics', DEFAULT_MAX_TOPICS)
  let picked = [...nodes.values()].sort((a, b) => b.weight - a.weight || a.name.localeCompare(b.name))
  if (picked.length > cap) picked = picked.slice(0, cap)
  const kept = new Set(picked.map((n) => n.id))

  const outNodes = picked.map((n) => {
    let parent = null
    if (!isEntId(n.id)) {
      const best = [...n.coMap.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))[0]
      if (best && best[1] >= 2) {
        const pid = entIdOf(best[0])
        if (kept.has(pid)) parent = pid
      }
    }
    return {
      id: n.id,
      name: n.name,
      parent,
      kw: topEntries(n.kwMap, KW_PER_NODE),
      weight: round3(n.weight),
      first: n.first || 0,
      last: n.last || 0,
      epCount: n.epCount,
    }
  })

  let addedLinks = 0
  if (write) {
    try {
      writeJsonAtomic(topicsPath(), { v: TOPICS_VERSION, builtAt: Number(now) || Date.now(), docs: eps.length, nodes: outNodes })
    } catch { /* 派生层失败不许影响主链 */ }
    try {
      const existing = new Set(allLinks().map((r) => `${r?.topicId}|${r?.epId}`))
      for (const l of links) {
        const key = `${l.topicId}|${l.epId}`
        if (existing.has(key)) continue
        if (appendJsonl(topicLinksPath(), l)) addedLinks++
        existing.add(key)
      }
      invalidateLinks()
    } catch { /* 同上 */ }
  }

  return { nodes: outNodes, links, addedLinks, docs: eps.length, off: false }
}

/* ── 读侧：受众判定 ───────────────────────────────────────────────── */

const isOwnerCtx = (ctx) => allowed({ vis: { aud: [OWNER] } }, ctx)

/** 来源 ep 是否可见；ep 已经不在库里（轮转/删除）时只有主人能看。 */
function epVisible(id, ctx) {
  const ep = episodeById(String(id || ''))
  if (ep) return allowed(ep, ctx)
  return isOwnerCtx(ctx)
}

/** 当前受众能看到哪些话题（由链接反查来源 ep）。 */
function visibleTopicIds(ctx) {
  const set = new Set()
  const owner = isOwnerCtx(ctx)
  for (const row of allLinks()) {
    const id = String(row?.topicId || '')
    if (!id) continue
    if (owner || epVisible(row.epId, ctx)) set.add(id)
  }
  return set
}

/* ── 读侧：树 / 匹配 / 链接 ───────────────────────────────────────── */

function flatNodes(nodes) {
  return nodes.map((n) => ({ ...n, kw: Array.isArray(n.kw) ? n.kw.slice() : [] }))
}

/**
 * 话题树。depth<=1 返回扁平列表；depth>=2 返回嵌套（children）。
 * @param {{depth?:number, audienceCtx?:string|object}} [opts]
 */
export function tree({ depth = 1, audienceCtx } = {}) {
  if (!layerOn()) return []
  const doc = readDoc()
  let nodes = flatNodes(doc.nodes)
  if (audienceCtx !== undefined) {
    const visible = visibleTopicIds(audienceCtx)
    nodes = nodes.filter((n) => visible.has(n.id))
    const ids = new Set(nodes.map((n) => n.id))
    for (const n of nodes) if (n.parent && !ids.has(n.parent)) n.parent = null
  }
  nodes.sort((a, b) => (b.weight - a.weight) || (b.epCount - a.epCount) || a.name.localeCompare(b.name))
  const levels = Math.max(0, Math.floor(Number(depth) || 0))
  if (levels <= 1) return nodes

  const byId = new Map(nodes.map((n) => [n.id, { ...n, children: [] }]))
  const roots = []
  for (const n of byId.values()) {
    const p = n.parent ? byId.get(String(n.parent)) : null
    if (p && p !== n) p.children.push(n)
    else roots.push(n)
  }
  // depth=2 → 根 + 一层子节点；depth=3 → 再深一层（与面板 depth 的含义一致）。
  const prune = (list, level) => list.map((n) => ({
    ...n,
    children: level >= levels ? [] : prune(n.children, level + 1),
  }))
  return prune(roots, 1)
}

/**
 * 按线索找话题。返回的话题必须有**对该受众可见的来源 ep**，否则一律不出现。
 * @param {string|string[]} cues
 * @param {{audienceCtx?:string|object, limit?:number}} [opts]
 * @returns {Array<object>} 节点 + score
 */
export function match(cues, { audienceCtx = OWNER, limit } = {}) {
  if (!layerOn()) return []
  const text = Array.isArray(cues) ? cues.join(' ') : String(cues ?? '')
  if (!text.trim()) return []
  const q = new Set(tokens(text))
  const lower = text.toLowerCase()

  const visible = isOwnerCtx(audienceCtx) ? null : visibleTopicIds(audienceCtx)
  const rows = []
  for (const node of readDoc().nodes) {
    if (!node || !node.id) continue
    if (visible && !visible.has(node.id)) continue
    const names = [node.name, ...(Array.isArray(node.kw) ? node.kw : [])].filter(Boolean)
    let hits = 0
    for (const n of names) {
      const toks = tokens(n)
      if (!toks.length) continue
      const h = toks.filter((t) => q.has(t)).length
      if (h) hits += h / Math.max(1, toks.length)
    }
    const direct = node.name && lower.includes(String(node.name).toLowerCase()) ? 2 : 0
    if (!hits && !direct) continue
    const score = round3(direct + hits + Math.log(1 + Number(node.epCount || 0)) * 0.05)
    rows.push({ ...node, kw: Array.isArray(node.kw) ? node.kw.slice() : [], score })
  }
  const n = (() => {
    const x = Number(limit)
    return Number.isFinite(x) && x > 0 ? Math.floor(x) : topK()
  })()
  rows.sort((a, b) => b.score - a.score || b.weight - a.weight || a.name.localeCompare(b.name))
  return rows.slice(0, n)
}

/**
 * 某条 ep 的话题链接。非主人受众先查 ep 本身是否可见（fail-closed）。
 * @param {string} epId
 * @param {{audienceCtx?:string|object}} [opts]
 */
export function linksFor(epId, { audienceCtx = OWNER } = {}) {
  if (!layerOn()) return []
  const id = String(epId || '')
  if (!id) return []
  if (!isOwnerCtx(audienceCtx) && !epVisible(id, audienceCtx)) return []
  return allLinks()
    .filter((r) => String(r?.epId || '') === id)
    .map((r) => ({
      topicId: String(r.topicId || ''),
      epId: String(r.epId || ''),
      score: Number(r.score) || 0,
      via: String(r.via || ''),
      at: Number(r.at) || 0,
    }))
    .filter((r) => r.topicId)
    .sort((a, b) => b.score - a.score)
}

/** 面板/doctor：话题树现状。 */
export function stats() {
  if (!layerOn()) return { v: TOPICS_VERSION, nodes: 0, links: 0, docs: 0, builtAt: 0, off: true }
  const doc = readDoc()
  return {
    v: Number(doc.v) || TOPICS_VERSION,
    nodes: Array.isArray(doc.nodes) ? doc.nodes.length : 0,
    links: allLinks().length,
    docs: Number(doc.docs) || 0,
    builtAt: Number(doc.builtAt) || 0,
    off: false,
  }
}

export const _internal = { entIdOf, kwIdOf }
