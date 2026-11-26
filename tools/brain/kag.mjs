// brain/kag —— L5 KAG：话题/实体/事实组成的小图，按线索做有限跳扩散。
//
// 为什么值得有（而不是再塞一份 facts 摘要）：
//   线索往往不是事实本身（"烧鸭"），而是它旁边的实体/话题（"老王"）。图上走 1~2 跳，
//   就能把"老王 → 烧鸭"这种关联带出来，而不必让召回层为每种关系写硬编码。
//
// 隐私：图节点/边本身不分受众，但**每个节点都带着来源**：
//   · 事实：有 vis 走 vis；没有 vis 时 s=owner 只给主人；其余按 prov ep 判可见；
//   · 实体：按 epIds 里任一条来源 ep 判可见；没有来源只有主人能看；
//   · 话题：种子里已按 topics.match 过滤过；非种子相邻话题只有主人能扩散到。
//   这和 topics/linksFor 的 fail-closed 口径一致。
//
// 开关：brain.layers.kag===false 时 build/buildGraph 全部 no-op。
import { config } from '../lib/config.mjs'
import { readJson, writeJsonAtomic } from './json.mjs'
import { kagGraphPath } from './paths.mjs'
import { episodeById } from './episode.mjs'
import { OWNER, allowed } from './visibility.mjs'
import * as facts from './facts.mjs'
import * as entities from './entities.mjs'
import * as topics from './topics.mjs'

export const KAG_VERSION = 1

const DEFAULT_MAX_HOPS = 2
const DEFAULT_MAX_ITEMS = 6
const DEFAULT_MAX_CHARS = 600

const brainCfg = () => {
  try { return config().brain || {} } catch { return {} }
}
const layerOn = () => brainCfg().layers?.kag !== false
const kagCfg = () => brainCfg().kag || {}
const cfgInt = (key, fallback) => {
  const n = Number(kagCfg()[key])
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback
}

const isOwnerCtx = (ctx) => allowed({ vis: { aud: [OWNER] } }, ctx)

function epVisible(id, ctx) {
  const ep = episodeById(String(id || ''))
  if (ep) return allowed(ep, ctx)
  return isOwnerCtx(ctx)
}

function factVisible(f, ctx) {
  if (!f) return false
  if (f.vis) return allowed(f, ctx)
  if (String(f.s || '') === 'owner') return isOwnerCtx(ctx)
  const prov = Array.isArray(f.prov) ? f.prov : (f.prov ? [f.prov] : [])
  if (!prov.length) return false
  return prov.some((id) => epVisible(id, ctx))
}

function entityVisible(node, ctx) {
  const ids = Array.isArray(node?.epIds) ? node.epIds : []
  if (!ids.length) return isOwnerCtx(ctx)
  return ids.some((id) => epVisible(id, ctx))
}

/* ── 建图 ─────────────────────────────────────────────────────────── */

const factLabel = (f) => `${facts.P_LABEL[f.p] || f.p || '事情'}：${f.o || ''}`

function entityNodes() {
  return entities.all().map((e) => ({
    id: String(e.id),
    kind: 'entity',
    label: String(e.name || ''),
    epIds: Array.isArray(e.epIds) ? e.epIds.slice() : [],
    aliases: Array.isArray(e.aliases) ? e.aliases.slice() : [],
  }))
}

function factNodes(now) {
  return facts.active(now).map((f) => ({
    id: String(f.id),
    kind: 'fact',
    label: factLabel(f),
    fact: f,
    epIds: Array.isArray(f.prov) ? f.prov.slice() : [],
  }))
}

function topicNodes() {
  return topics.tree({ depth: 1 }).map((t) => ({
    id: String(t.id),
    kind: 'topic',
    label: String(t.name || ''),
    parent: t.parent ? String(t.parent) : null,
    kw: Array.isArray(t.kw) ? t.kw.slice() : [],
    epCount: Number(t.epCount) || 0,
  }))
}

function addEdge(map, edges, from, to, kind) {
  if (!from || !to || from === to) return
  const key = `${from}|${to}|${kind}`
  if (map.has(key)) return
  map.set(key, true)
  edges.push({ from, to, kind })
}

/** 全量图（面板/doctor 用；可落盘到 kag/graph.json）。 */
export function buildGraph({ now = Date.now(), write = true } = {}) {
  if (!layerOn()) return { nodes: [], edges: [], updatedAt: 0, off: true }
  const eNodes = entityNodes()
  const fNodes = factNodes(now)
  const tNodes = topicNodes()
  const nodes = [...eNodes, ...fNodes, ...tNodes]
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const edges = []
  const seen = new Map()

  const entNames = new Map()
  for (const e of eNodes) {
    entNames.set(e.id, [e.label, ...(e.aliases || [])].filter((x) => x && x.length >= 2))
  }

  for (const t of tNodes) {
    if (t.parent && byId.has(t.parent)) addEdge(seen, edges, t.id, t.parent, 'parent')
    const names = [t.label, ...(t.kw || [])].filter((x) => x && x.length >= 2)
    for (const e of eNodes) {
      const en = entNames.get(e.id) || []
      if (en.some((n) => names.some((x) => x === n || (n.length >= 2 && x.includes(n))))) {
        addEdge(seen, edges, e.id, t.id, 'topic')
      }
    }
    for (const f of fNodes) {
      if (t.label && t.label.length >= 2 && String(f.fact?.o || '').includes(t.label)) {
        addEdge(seen, edges, t.id, f.id, 'about')
      }
    }
  }
  for (const e of eNodes) {
    const en = entNames.get(e.id) || []
    for (const f of fNodes) {
      const o = String(f.fact?.o || '')
      if (en.some((n) => o.includes(n))) addEdge(seen, edges, e.id, f.id, 'relates')
    }
  }

  const graph = { v: KAG_VERSION, nodes, edges, updatedAt: Number(now) || Date.now() }
  if (write) {
    try { writeJsonAtomic(kagGraphPath(), graph) } catch { /* 派生层失败不阻塞主链 */ }
  }
  return graph
}

/** 读取已落盘的图；没有/坏文件 → null。 */
export function loadGraph() {
  const j = readJson(kagGraphPath(), null)
  if (!j || typeof j !== 'object' || !Array.isArray(j.nodes) || !Array.isArray(j.edges)) return null
  return j
}

/* ── 线索扩散 ─────────────────────────────────────────────────────── */

function seedsFor(cues, ctx, now) {
  const text = Array.isArray(cues) ? cues.join(' ') : String(cues ?? '')
  if (!text.trim()) return { text: '', ids: new Set(), topicIds: new Set() }
  const topicRows = topics.match(text, { audienceCtx: ctx, limit: 16 })
  const topicIds = new Set(topicRows.map((t) => String(t.id)))
  const ids = new Set()
  for (const e of entities.match(text, { audienceCtx: ctx, limit: 16 })) ids.add(String(e.id))
  for (const id of topicIds) ids.add(id)
  for (const f of facts.search(text, { limit: 24, now })) {
    if (factVisible(f, ctx)) ids.add(String(f.id))
  }
  return { text, ids, topicIds }
}

function nodeAllowed(node, ctx, seedTopicIds) {
  if (!node) return false
  if (node.kind === 'fact') return factVisible(node.fact, ctx)
  if (node.kind === 'entity') return entityVisible(node, ctx)
  if (node.kind === 'topic') return isOwnerCtx(ctx) || seedTopicIds.has(node.id)
  return false
}

function itemText(node) {
  if (node.kind === 'fact') {
    const disputed = node.fact?.status === 'disputed' ? '（有另一种说法）' : ''
    return `· ${factLabel(node.fact)}${disputed}`
  }
  if (node.kind === 'entity') return `· 提到过：${node.label}`
  if (node.kind === 'topic') return `· 相关话题：${node.label}`
  return ''
}

/**
 * 按线索在图上做有限跳扩散，返回提示词条目（≤ maxItems / maxChars）。
 * @param {{cues?:string|string[], ctx?:string|object, now?:number, limit?:number, maxHops?:number}} [opts]
 * @returns {{items:string[], chars:number, nodes:number, edges:number, off?:boolean}}
 */
export function build({ cues = '', ctx = OWNER, now = Date.now(), limit, maxHops } = {}) {
  if (!layerOn()) return { items: [], chars: 0, nodes: 0, edges: 0, off: true }
  const graph = buildGraph({ now, write: false })
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  const adj = new Map()
  for (const e of graph.edges) {
    if (!adj.has(e.from)) adj.set(e.from, [])
    if (!adj.has(e.to)) adj.set(e.to, [])
    adj.get(e.from).push(e.to)
    adj.get(e.to).push(e.from)
  }

  const { ids: seedIds, topicIds } = seedsFor(cues, ctx, now)
  if (!seedIds.size) return { items: [], chars: 0, nodes: 0, edges: 0, off: false }

  const hopsCap = Number.isFinite(Number(maxHops)) ? Math.max(0, Math.floor(Number(maxHops))) : cfgInt('maxHops', DEFAULT_MAX_HOPS)
  const depth = new Map()
  const queue = [...seedIds].filter((id) => byId.has(id)).map((id) => [id, 0])
  for (const [id] of queue) depth.set(id, 0)
  while (queue.length) {
    const [id, d] = queue.shift()
    if (d >= hopsCap) continue
    for (const next of adj.get(id) || []) {
      if (depth.has(next)) continue
      depth.set(next, d + 1)
      queue.push([next, d + 1])
    }
  }

  const visible = []
  for (const [id, d] of depth) {
    const node = byId.get(id)
    if (!nodeAllowed(node, ctx, topicIds)) continue
    visible.push({ node, depth: d })
  }
  visible.sort((a, b) => {
    const pa = a.node.kind === 'fact' ? 0 : a.node.kind === 'entity' ? 1 : 2
    const pb = b.node.kind === 'fact' ? 0 : b.node.kind === 'entity' ? 1 : 2
    return pa - pb || a.depth - b.depth
      || String(a.node.label).localeCompare(String(b.node.label))
      || a.node.id.localeCompare(b.node.id)
  })

  const maxItems = Number.isFinite(Number(limit)) && Number(limit) > 0
    ? Math.floor(Number(limit))
    : cfgInt('maxItems', DEFAULT_MAX_ITEMS)
  const maxChars = cfgInt('maxChars', DEFAULT_MAX_CHARS)
  const items = []
  const seenText = new Set()
  let chars = 0
  for (const { node } of visible) {
    if (items.length >= maxItems) break
    const text = itemText(node)
    if (!text || seenText.has(text)) continue
    const add = (items.length ? 1 : 0) + text.length
    if (chars + add > maxChars) continue
    seenText.add(text)
    items.push(text)
    chars += add
  }
  return { items, chars, nodes: visible.length, edges: graph.edges.length, off: false }
}

/** 面板/doctor：KAG 现状。 */
export function stats({ now = Date.now() } = {}) {
  if (!layerOn()) return { v: KAG_VERSION, nodes: 0, edges: 0, updatedAt: 0, off: true }
  const graph = buildGraph({ now, write: false })
  return { v: KAG_VERSION, nodes: graph.nodes.length, edges: graph.edges.length, updatedAt: graph.updatedAt, off: false }
}
