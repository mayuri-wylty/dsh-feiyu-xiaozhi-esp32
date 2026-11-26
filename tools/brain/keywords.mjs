// brain/keywords —— L4 词典（词树的地基）：高频词提取、增量学习、查询扩展。
//
// 为什么单独一层：
//   · 倒排索引（index-inv）是"每次进程内重建"的临时结构，关掉进程就没了；
//     词典要跨天累积 df/tf，才能给"烧鸭"这种词一个稳定的信息量（idf）。
//   · 提示词里的【你最近在琢磨的词】只需要 80 字，必须有上限（maxTerms）和排序（idf）。
//   · 扩展只做**结构上的共现**（同现文档里的词），不调 LLM —— 查询扩展不能改变事实。
//
// 铁律：
//   · layers.lexicon=false 时全部 no-op（不写盘、不改文件，回滚只关开关）。
//   · 坏文件不抛：读不出来就当空词典，下一次 learn 自然覆盖。
//   · 分层开关每次现读配置（面板改完立刻生效），不做进程内缓存。
import { config } from '../lib/config.mjs'
import { readJson, writeJsonAtomic } from './json.mjs'
import { termsPath } from './paths.mjs'
import { allEpisodes } from './episode.mjs'
import { tokens, build as buildIndex } from './index-inv.mjs'

export const TERMS_VERSION = 1

const DEFAULT_TOP_K = 8
const DEFAULT_MAX_TERMS = 5000
/** seen 只用于增量去重；太长会拖慢读盘，保留最近 5 万个 ep 足够。 */
const SEEN_CAP = 50000

/**
 * 停用词：单字默认不进来（tokens 只出 bigram / 英文整词），这里补两字虚词。
 * 前 22 个与 index-inv 的口径一致，后面是聊天里出现频率极高但信息量极低的词。
 */
export const STOPWORDS = new Set([
  '的', '了', '是', '在', '我', '你', '他', '她', '它', '们', '和', '就', '都', '也', '不', '有',
  '这', '那', '一个', '什么', '怎么', '时候',
  '今天', '明天', '昨天', '现在', '可以', '这个', '那个', '我们', '你们', '他们', '自己',
  '没有', '就是', '还是', '但是', '因为', '所以', '如果', '然后', '已经', '一下', '觉得',
  '知道', '真的', '不是', '这么', '那么', '其实', '东西', '事情', '时间', '一些', '有点',
  '感觉', '应该', '可能', '需要', '或者', '还有', '之后', '之前', '起来', '出来', '回来',
  '这种', '那种', '什么样', '怎么样',
])

const brainCfg = () => {
  try { return config().brain || {} } catch { return {} }
}
const layerOn = () => brainCfg().layers?.lexicon !== false
const cfgInt = (key, fallback) => {
  const n = Number(brainCfg().lexicon?.[key])
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}
const topK = () => cfgInt('topK', DEFAULT_TOP_K)
const maxTerms = () => cfgInt('maxTerms', DEFAULT_MAX_TERMS)

const kindOf = (term) => (/^[a-z0-9]+$/.test(String(term)) ? 'en' : 'zh')

/** 单个词的信息量：tf × idf；实体整词略加权（它们是"有名字的东西"）。 */
function weightOf(row, docs) {
  const df = Math.max(1, Number(row?.df) || 0)
  const tf = Math.max(1, Number(row?.tf) || 0)
  const idf = Math.log(1 + (Number(docs) + 1) / (df + 0.5))
  return tf * idf * (row?.kind === 'entity' ? 1.6 : 1)
}

/**
 * 落盘形状 = {v,builtAt,docs,terms,stop} + 一个实现字段 seen（已学过的 ep.id，
 * 让 learn 可重跑而不重复累计 df）。seen 不是记忆内容，面板不用读它。
 */
function emptyStore() {
  return {
    v: TERMS_VERSION,
    builtAt: 0,
    docs: 0,
    terms: {},
    stop: [...STOPWORDS].sort(),
    seen: [],
  }
}

/** 读词典；坏文件 / 旧形状一律落回空词典，绝不抛。 */
function loadStore() {
  const j = readJson(termsPath(), null)
  if (!j || typeof j !== 'object' || Array.isArray(j) || !j.terms || typeof j.terms !== 'object') {
    return emptyStore()
  }
  const terms = {}
  for (const [term, row] of Object.entries(j.terms)) {
    const t = String(term || '').trim()
    if (!t || !row || typeof row !== 'object') continue
    terms[t] = {
      df: Math.max(0, Number(row.df) || 0),
      tf: Math.max(0, Number(row.tf) || 0),
      first: Number(row.first) || 0,
      last: Number(row.last) || 0,
      kind: String(row.kind || kindOf(t)),
    }
  }
  return {
    v: TERMS_VERSION,
    builtAt: Number(j.builtAt) || 0,
    docs: Math.max(0, Number(j.docs) || 0),
    terms,
    stop: Array.isArray(j.stop) ? j.stop.map(String) : [...STOPWORDS].sort(),
    seen: Array.isArray(j.seen) ? j.seen.map(String).slice(-SEEN_CAP) : [],
  }
}

function termCount(store) {
  return Object.keys(store.terms || {}).length
}

/** 超过 maxTerms 就按权重裁尾；实体词权重更高，不容易被裁掉。 */
function prune(store) {
  const cap = maxTerms()
  const keys = Object.keys(store.terms)
  if (keys.length <= cap) return 0
  keys.sort((a, b) => weightOf(store.terms[b], store.docs) - weightOf(store.terms[a], store.docs)
    || Number(store.terms[b].last) - Number(store.terms[a].last))
  for (const k of keys.slice(cap)) delete store.terms[k]
  return keys.length - cap
}

function bumpTerm(store, term, { df = 1, tf = 1, at = 0, kind = '' } = {}) {
  let row = store.terms[term]
  if (!row) {
    row = { df: 0, tf: 0, first: 0, last: 0, kind: kind || kindOf(term) }
    store.terms[term] = row
    return true
  }
  row.df += df
  row.tf += tf
  if (!row.first || (at && at < row.first)) row.first = at
  if (!row.last || (at && at > row.last)) row.last = at
  if (kind === 'entity') row.kind = 'entity'
  return false
}

/**
 * 把一批 ep 累计进词典（内部用，调用方负责开关）。
 * 同一个 ep.id 只算一次（seen 去重）—— 夜间补跑/重试不会把 df 越堆越高。
 * @returns {{added:number, docs:number}}
 */
function accumulate(store, eps) {
  const seen = new Set(store.seen || [])
  let added = 0
  let docs = 0
  for (const ep of Array.isArray(eps) ? eps : []) {
    if (!ep || !ep.id || seen.has(String(ep.id))) continue
    seen.add(String(ep.id))
    store.seen.push(String(ep.id))
    docs++
    const at = Number(ep.at) || 0
    const text = `${ep.gist || ep.text || ''} ${ep.quote || ''} ${Array.isArray(ep.entities) ? ep.entities.join(' ') : ''}`
    const counts = new Map()
    for (const tk of tokens(text)) {
      if (tk.length < 2 || STOPWORDS.has(tk) || /^\d+$/.test(tk)) continue
      counts.set(tk, (counts.get(tk) || 0) + 1)
    }
    for (const [tk, n] of counts) {
      if (bumpTerm(store, tk, { df: 1, tf: n, at, kind: kindOf(tk) })) added++
    }
    // 实体整词（书名/人/@）单独成词条：bigram 拼不出完整名字。
    const inDoc = new Set(counts.keys())
    const ents = new Set((Array.isArray(ep.entities) ? ep.entities : [])
      .map((x) => String(x || '').trim())
      .filter((x) => x.length >= 2))
    for (const ent of ents) {
      if (inDoc.has(ent)) {
        // 同一篇里已被 bigram 记过：只升级 kind，不重复计 df。
        if (bumpTerm(store, ent, { df: 0, tf: 0, at, kind: 'entity' })) added++
        continue
      }
      if (bumpTerm(store, ent, { df: 1, tf: 1, at, kind: 'entity' })) added++
    }
  }
  if (store.seen.length > SEEN_CAP) store.seen = store.seen.slice(-SEEN_CAP)
  store.docs += docs
  return { added, docs }
}

function save(store, now) {
  store.v = TERMS_VERSION
  store.builtAt = Number(now) || Date.now()
  store.stop = [...STOPWORDS].sort()
  try {
    writeJsonAtomic(termsPath(), store)
    return true
  } catch { return false }
}

function offLearn() {
  return { terms: 0, added: 0, docs: 0, off: true }
}

/**
 * 提前 N 个高信息量词（提示词 / 面板用）。
 * 排序 = 词内频次 × idf（词典里越少见的词越靠前；新词 df=0，天然优先）。
 * @param {string} text
 * @param {{limit?:number}} [opts]
 * @returns {string[]}
 */
export function extract(text, { limit } = {}) {
  if (!layerOn()) return []
  const store = loadStore()
  const counts = new Map()
  for (const tk of tokens(text)) {
    if (tk.length < 2 || STOPWORDS.has(tk) || /^\d+$/.test(tk)) continue
    counts.set(tk, (counts.get(tk) || 0) + 1)
  }
  const n = (() => {
    const want = Number(limit)
    return Number.isFinite(want) && want > 0 ? Math.floor(want) : topK()
  })()
  const scored = [...counts.entries()].map(([term, tf], order) => {
    const row = store.terms[term]
    const df = Math.max(0, Number(row?.df) || 0)
    const idf = Math.log(1 + (store.docs + 1) / (df + 0.5))
    return { term, order, score: tf * idf * (row?.kind === 'entity' ? 1.6 : 1) }
  })
  scored.sort((a, b) => b.score - a.score || a.order - b.order)
  return scored.slice(0, n).map((x) => x.term)
}

/**
 * 增量学习：只累计没见过的 ep（按 ep.id 去重），原子写回 terms.json。
 * @param {Array} eps
 * @returns {{terms:number, added:number, docs:number}}
 */
export function learn(eps, { now = Date.now() } = {}) {
  if (!layerOn()) return offLearn()
  const store = loadStore()
  const before = termCount(store)
  const { added, docs } = accumulate(store, eps)
  if (!docs && !added) {
    return { terms: before, added: 0, docs: store.docs }
  }
  prune(store)
  save(store, now)
  return { terms: termCount(store), added, docs: store.docs }
}

/** 全量重建（迁移 / 面板"重建词典"）。原子写，坏 ep 行由 allEpisodes 自己跳过。 */
export function rebuild({ now = Date.now() } = {}) {
  if (!layerOn()) return offLearn()
  const store = emptyStore()
  accumulate(store, allEpisodes())
  prune(store)
  save(store, now)
  return { terms: termCount(store), added: termCount(store), docs: store.docs, builtAt: store.builtAt }
}

/**
 * 查询扩展：先保留原词，再补"和原词出现在同一批 ep 里"的共现词。
 * 只读 index-inv 的内存倒排，不新增存储、不调 LLM。
 * @param {string|string[]} cues
 * @param {{limit?:number}} [opts]
 * @returns {string[]}
 */
export function expand(cues, { limit } = {}) {
  if (!layerOn()) return []
  const raw = Array.isArray(cues) ? cues.join(' ') : String(cues ?? '')
  const base = []
  const baseSet = new Set()
  for (const tk of tokens(raw)) {
    if (tk.length < 2 || STOPWORDS.has(tk) || /^\d+$/.test(tk) || baseSet.has(tk)) continue
    baseSet.add(tk)
    base.push(tk)
  }
  if (!base.length) return []
  const want = (() => {
    const n = Number(limit)
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : topK()
  })()
  if (base.length >= want) return base.slice(0, want)

  const store = loadStore()
  const candidates = new Map()
  try {
    const { index, per } = buildIndex()
    const docsHit = new Set()
    for (const tk of base) {
      const bucket = index.get(tk)
      if (!bucket) continue
      for (const id of bucket) docsHit.add(id)
    }
    for (const id of docsHit) {
      const set = per.get(id)
      if (!set) continue
      for (const other of set) {
        if (baseSet.has(other) || other.length < 2 || STOPWORDS.has(other) || /^\d+$/.test(other)) continue
        candidates.set(other, (candidates.get(other) || 0) + 1)
      }
    }
  } catch { return base }
  const scored = [...candidates.entries()].map(([term, cooc]) => {
    const row = store.terms[term]
    const df = Math.max(0, Number(row?.df) || 0)
    const idf = Math.log(1 + (store.docs + 1) / (df + 0.5))
    return { term, score: cooc * idf * (row?.kind === 'entity' ? 1.6 : 1) }
  })
  scored.sort((a, b) => b.score - a.score)
  const out = [...base]
  for (const x of scored) {
    if (out.length >= want) break
    if (!out.includes(x.term)) out.push(x.term)
  }
  return out
}

/** 面板/doctor 用：词典现状。 */
export function stats() {
  if (!layerOn()) {
    return { v: TERMS_VERSION, docs: 0, terms: 0, builtAt: 0, stop: 0, off: true, top: [] }
  }
  const store = loadStore()
  const keys = Object.keys(store.terms)
  const top = keys
    .sort((a, b) => weightOf(store.terms[b], store.docs) - weightOf(store.terms[a], store.docs))
    .slice(0, 12)
    .map((term) => ({
      term,
      df: store.terms[term].df,
      tf: store.terms[term].tf,
      kind: store.terms[term].kind,
    }))
  return {
    v: store.v,
    docs: store.docs,
    terms: keys.length,
    builtAt: store.builtAt,
    stop: store.stop.length,
    off: false,
    top,
  }
}
