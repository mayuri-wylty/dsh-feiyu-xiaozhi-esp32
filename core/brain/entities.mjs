// brain/entities —— L4 实体索引：谁/哪部作品/哪个地方在记忆里出现过。
//
// 与 episode.extractEntities 的分工：
//   · extractEntities 是**写入时**的规则抽取（只看当条文本，零上下文）；
//   · 这里是**跨天累积**的实体表：别名、首次/最近出现、提及次数、来源 ep。
//   本文件只 import extractEntities，不改它。
//
// 三个约束：
//   1. 增量：按 ep.id 去重（seen），夜间重跑/补跑不会把 mentions 越堆越高。
//   2. 坏文件不抛：读不出来就当空表，下一次 sync 自然覆盖。
//   3. 受众过滤：match 可以传 audienceCtx，只返回"来源 ep 对该受众可见"的实体；
//      不传则给面板/主人用（全量）。KAG 等读侧一律要传。
import { config } from '../lib/config.mjs'
import { readJson, writeJsonAtomic, shortHash } from './json.mjs'
import { entityIndexPath } from './paths.mjs'
import { allEpisodes, episodeById, extractEntities } from './episode.mjs'
import { OWNER, allowed } from './visibility.mjs'

export const ENTITIES_VERSION = 1

const SEEN_CAP = 50000
const EPIDS_CAP = 200
const KNOWN_CAP = 600
const DEFAULT_MATCH_LIMIT = 8

const KIND_RANK = { term: 0, mention: 1, quote: 2, work: 3, person: 4 }

const brainCfg = () => {
  try { return config().brain || {} } catch { return {} }
}
const layerOn = () => brainCfg().layers?.lexicon !== false
const round3 = (n) => Number(Number(n || 0).toFixed(3))
const normName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** 合并键：忽略大小写/空白/书名号/引号/@，让"三体"和"《三体》"落到同一条。 */
const groupKeyOf = (s) => normName(s).toLowerCase().replace(/[\s《》「」@]/g, '')

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 实体类型：书名号里的作品 > @ 到的人 > 引号里的说法 > 普通提及。 */
function kindOfName(name, text) {
  const t = String(text || '')
  if (name && t.includes(`《${name}》`)) return 'work'
  if (name && t.includes(`「${name}」`)) return 'quote'
  if (name && new RegExp(`@${escapeRe(name)}`).test(t)) return 'person'
  return 'mention'
}

function emptyStore() {
  return { v: ENTITIES_VERSION, builtAt: 0, seen: [], items: [] }
}

function normalizeItem(raw) {
  if (!raw || typeof raw !== 'object') return null
  const name = normName(raw.name)
  if (!name) return null
  return {
    id: String(raw.id || `ent-${shortHash(groupKeyOf(name), 8)}`),
    kind: String(raw.kind || 'mention'),
    name,
    aliases: (Array.isArray(raw.aliases) ? raw.aliases : []).map(String).filter(Boolean),
    first: Number(raw.first) || 0,
    last: Number(raw.last) || 0,
    mentions: Math.max(0, Number(raw.mentions) || 0),
    epIds: (Array.isArray(raw.epIds) ? raw.epIds : []).map(String).filter(Boolean).slice(-EPIDS_CAP),
  }
}

function loadStore() {
  const j = readJson(entityIndexPath(), null)
  if (!j || typeof j !== 'object' || Array.isArray(j)) return emptyStore()
  const items = (Array.isArray(j.items) ? j.items : []).map(normalizeItem).filter(Boolean)
  return {
    v: ENTITIES_VERSION,
    builtAt: Number(j.builtAt) || 0,
    seen: Array.isArray(j.seen) ? j.seen.map(String).slice(-SEEN_CAP) : [],
    items,
  }
}

function save(store, now) {
  store.v = ENTITIES_VERSION
  store.builtAt = Number(now) || Date.now()
  try {
    writeJsonAtomic(entityIndexPath(), store)
    return true
  } catch { return false }
}

function itemVisible(item, ctx) {
  const ids = Array.isArray(item?.epIds) ? item.epIds : []
  if (!ids.length) return allowed({ vis: { aud: [OWNER] } }, ctx)
  for (const id of ids) {
    const ep = episodeById(String(id))
    if (ep && allowed(ep, ctx)) return true
  }
  return false
}

function keyIndexOf(items) {
  const map = new Map()
  const remember = (item) => {
    if (!item) return
    map.set(groupKeyOf(item.name), item)
    for (const a of item.aliases || []) map.set(groupKeyOf(a), item)
  }
  for (const item of items) remember(item)
  return { map, remember }
}

function bumpTime(item, at) {
  if (!at) return
  if (!item.first || at < item.first) item.first = at
  if (!item.last || at > item.last) item.last = at
}

/**
 * 增量同步实体表。同一个 ep.id 只计一次；新出现的名字按规则分型。
 * @param {Array} eps 省略时读全部情景
 * @param {{now?:number}} [opts]
 * @returns {{items:number,added:number,docs:number,mentions:number,off?:boolean}}
 */
export function sync(eps, { now = Date.now() } = {}) {
  if (!layerOn()) return { items: 0, added: 0, docs: 0, mentions: 0, off: true }
  const list = Array.isArray(eps) ? eps : allEpisodes()
  const store = loadStore()
  const seen = new Set(store.seen)
  const known = store.items.flatMap((x) => [x.name, ...(x.aliases || [])]).filter(Boolean).slice(-KNOWN_CAP)
  const { map: byKey, remember } = keyIndexOf(store.items)
  let added = 0
  let docs = 0
  let mentions = 0

  for (const ep of list) {
    const id = String(ep?.id || '')
    if (!id || seen.has(id)) continue
    seen.add(id)
    docs++
    const text = `${ep.gist || ''} ${ep.quote || ''}`.trim()
    const names = new Set()
    for (const x of Array.isArray(ep.entities) ? ep.entities : []) {
      const n = normName(x)
      if (n.length >= 2) names.add(n)
    }
    for (const x of extractEntities(text, known)) {
      const n = normName(x)
      if (n.length >= 2) names.add(n)
    }
    const at = Number(ep.at) || 0

    for (const name of names) {
      const key = groupKeyOf(name)
      if (!key) continue
      const kind = kindOfName(name, text)
      let item = byKey.get(key) || null
      if (!item) {
        item = {
          id: `ent-${shortHash(key, 8)}`, kind, name, aliases: [],
          first: 0, last: 0, mentions: 0, epIds: [],
        }
        store.items.push(item)
        remember(item)
        added++
      } else if ((KIND_RANK[kind] || 0) > (KIND_RANK[item.kind] || 0)) {
        item.kind = kind
      }
      // 同一归一化键的不同写法（例如《三体》与三体）进别名，主名保持第一次见的写法。
      if (normName(item.name) !== name) {
        const alias = name
        if (!item.aliases.some((a) => groupKeyOf(a) === groupKeyOf(alias))) {
          item.aliases.push(alias)
          byKey.set(groupKeyOf(alias), item)
        }
      }
      item.mentions = Number(item.mentions || 0) + 1
      mentions++
      bumpTime(item, at)
      if (!item.epIds.includes(id)) {
        item.epIds.push(id)
        if (item.epIds.length > EPIDS_CAP) item.epIds = item.epIds.slice(-EPIDS_CAP)
      }
      if (known.length < KNOWN_CAP * 2) known.push(name)
    }
    store.seen.push(id)
  }

  if (store.seen.length > SEEN_CAP) store.seen = store.seen.slice(-SEEN_CAP)
  if (docs) save(store, now)
  return { items: store.items.length, added, docs, mentions, off: false }
}

/** 全部实体（层关闭时返回空，与 keywords 的读侧行为一致）。 */
export function all() {
  if (!layerOn()) return []
  return loadStore().items.map((x) => ({ ...x, aliases: x.aliases.slice(), epIds: x.epIds.slice() }))
}

/**
 * 在文本里找已知实体（按名字/别名包含）。
 * @param {string} text
 * @param {{limit?:number, audienceCtx?:string|object}} [opts]
 * @returns {Array<object>} 实体 + score
 */
export function match(text, { limit = DEFAULT_MATCH_LIMIT, audienceCtx } = {}) {
  if (!layerOn()) return []
  const t = String(text ?? '')
  if (!t) return []
  const out = []
  for (const item of loadStore().items) {
    const names = [item.name, ...(item.aliases || [])].filter((x) => x && x.length >= 2)
    if (!names.some((n) => t.includes(n))) continue
    if (audienceCtx !== undefined && !itemVisible(item, audienceCtx)) continue
    const longest = names.reduce((n, x) => (t.includes(x) ? Math.max(n, x.length) : n), 0)
    out.push({ ...item, aliases: item.aliases.slice(), epIds: item.epIds.slice(), score: round3(longest + Math.min(2, item.mentions / 20)) })
  }
  const n = Number(limit)
  const cap = Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_MATCH_LIMIT
  out.sort((a, b) => b.score - a.score || b.mentions - a.mentions || a.name.localeCompare(b.name))
  return out.slice(0, cap)
}

/* ── 合并同名/别名 ─────────────────────────────────────────────────── */

const decorated = (name) => /[《》「」@]/.test(String(name || ''))

function mergeGroup(items) {
  // 主名优先：提及多 → 不带书名号/引号/@ 的写法 → 更长 → 更早。
  const primary = [...items].sort((a, b) => b.mentions - a.mentions
    || Number(decorated(a.name)) - Number(decorated(b.name))
    || b.name.length - a.name.length
    || (a.first || Infinity) - (b.first || Infinity))[0]
  const kind = items.reduce((k, x) => ((KIND_RANK[x.kind] || 0) > (KIND_RANK[k] || 0) ? x.kind : k), primary.kind)
  const aliases = []
  for (const x of items) {
    for (const a of [x.name, ...(x.aliases || [])]) {
      if (!a || groupKeyOf(a) === groupKeyOf(primary.name)) continue
      if (!aliases.some((y) => groupKeyOf(y) === groupKeyOf(a))) aliases.push(a)
    }
  }
  const epIds = []
  for (const x of [...items].sort((a, b) => (a.first || 0) - (b.first || 0))) {
    for (const id of x.epIds || []) if (!epIds.includes(id)) epIds.push(id)
  }
  const firsts = items.map((x) => Number(x.first) || 0).filter((x) => x > 0)
  const lasts = items.map((x) => Number(x.last) || 0).filter((x) => x > 0)
  return {
    id: primary.id,
    kind,
    name: primary.name,
    aliases,
    first: firsts.length ? Math.min(...firsts) : 0,
    last: lasts.length ? Math.max(...lasts) : 0,
    mentions: items.reduce((n, x) => n + (Number(x.mentions) || 0), 0),
    epIds: epIds.slice(-EPIDS_CAP),
  }
}

/**
 * 合并同名/别名重复项（幂等；没有重复就不写盘）。
 * @returns {{merged:number, items:number, off?:boolean}}
 */
export function merge({ now = Date.now() } = {}) {
  if (!layerOn()) return { merged: 0, items: 0, off: true }
  const store = loadStore()
  const groups = []
  const keyToGroup = new Map()
  for (const item of store.items) {
    const keys = new Set([groupKeyOf(item.name), ...(item.aliases || []).map(groupKeyOf), String(item.id)].filter(Boolean))
    const hit = [...new Set([...keys].map((k) => keyToGroup.get(k)).filter(Boolean))]
    let group
    if (hit.length) {
      group = hit[0]
      for (const other of hit.slice(1)) {
        if (other === group || other.dead) continue
        group.items.push(...other.items)
        for (const k of other.keys) { group.keys.add(k); keyToGroup.set(k, group) }
        other.dead = true
      }
    } else {
      group = { keys: new Set(), items: [] }
      groups.push(group)
    }
    group.items.push(item)
    for (const k of keys) { group.keys.add(k); keyToGroup.set(k, group) }
  }
  const items = groups.filter((g) => !g.dead).map((g) => mergeGroup(g.items))
  const merged = store.items.length - items.length
  if (merged > 0) save({ ...store, items }, now)
  return { merged, items: items.length, off: false }
}

/** 面板/doctor：实体表现状。 */
export function stats() {
  if (!layerOn()) return { v: ENTITIES_VERSION, items: 0, mentions: 0, byKind: {}, builtAt: 0, off: true }
  const store = loadStore()
  const byKind = {}
  let mentions = 0
  for (const item of store.items) {
    byKind[item.kind] = (byKind[item.kind] || 0) + 1
    mentions += Number(item.mentions) || 0
  }
  return { v: store.v, items: store.items.length, mentions, byKind, builtAt: store.builtAt, off: false }
}

export const _internal = { groupKeyOf, kindOfName }
