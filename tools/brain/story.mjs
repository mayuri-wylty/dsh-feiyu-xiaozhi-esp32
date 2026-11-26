// brain/story —— L2 日故事：把一天的 ep 压成 thread → bullet，逐条带 epIds。
//
// 三条设计约束（比"写得好看"重要）：
//   1. **先按受众分组，再聚类**。两个微信联系人的条目绝不进同一个 thread，
//      也绝不拼进同一次 LLM 提示；群按群分、主人私聊单独成组。
//      thread.aud = 组内所有来源 ep 的 vis.aud 交集；交集为空绝不合并。
//   2. **规则版必须独立可用**。chatFn 不传 / 返回不是 JSON / 抛异常，都落回规则版。
//   3. **幂等**。同一天重复 buildDay 覆盖同一份文件；force=false 且文件已存在时直接返回。
//
// 读侧（promptBlock / summaryFor）一律走 visibility.allowed 过滤；
// 不传 audienceCtx 时按 owner 处理（主人能看到全部，其他人只能看到自己的）。
import path from 'node:path'
import { config } from '../lib/config.mjs'
import { readJson, writeJsonAtomic, listFiles, shortHash } from './json.mjs'
import { storyDir, storyFile, dayName } from './paths.mjs'
import { allEpisodes, episodeById } from './episode.mjs'
import {
  OWNER, PUBLIC, allowed, contextOf, chatToken, groupToken, isPublicPlatform, isWechat,
} from './visibility.mjs'

export const STORY_VERSION = 1

const UNRESOLVED = /等我|待会|一会|等下|回头|明天|改天|下次|答应|说好|记得|别忘|还没|没看完|看到一半/
const MAX_BULLET_CHARS = 60
const MAX_JOURNAL_CHARS = 120

/* ── 配置 / 日期 ───────────────────────────────────────────────────── */

const brainCfg = () => {
  try { return config().brain || {} } catch { return {} }
}
const layerOn = (name) => brainCfg().layers?.[name] !== false

/** 'YYYY-MM-DD' / Date / 毫秒 → 本地日键。字符串不做 new Date 解析，避免时区偏移。 */
function parseDay(day, now = Date.now()) {
  if (day instanceof Date) return dayName(day)
  const s = String(day ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const t = Number(day)
  return dayName(Number.isFinite(t) && t > 0 ? new Date(t) : new Date(now))
}

/** 日键 → 本地正午 Date（paths.storyFile 只认 Date，正午不会跨时区改名）。 */
function dayDate(key) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d, 12, 0, 0, 0)
}
const fileOf = (key) => storyFile(dayDate(key))

/** 日键标签（提示词里用；只给相对说法，不引入绝对时间）。 */
function labelOf(key, now = Date.now()) {
  const today = dayName(new Date(now))
  if (key === today) return '今天的记忆'
  const [y, m, d] = key.split('-').map(Number)
  const [ty, tm, td] = today.split('-').map(Number)
  const diff = Math.round((new Date(ty, tm - 1, td) - new Date(y, m - 1, d)) / 86400_000)
  if (diff === 1) return '昨天的记忆'
  if (diff > 1 && diff <= 7) return `${diff} 天前的记忆`
  return `${key} 的记忆`
}

/* ── 隐私：ep → 受众 ──────────────────────────────────────────────── */

/**
 * 来源 ep 的 aud。新 ep 直接读 vis；旧行（没有 vis）按 visibility 的同一套规则兜底。
 * 兜底顺序与 audienceOfEvent 保持一致：public > group > wechat 私聊 > 主人/联系人。
 */
export function audOf(ep = {}) {
  const tagged = Array.isArray(ep.vis?.aud) ? ep.vis.aud.map(String).filter(Boolean) : []
  if (tagged.length) return tagged
  const platform = String(ep.where?.platform || '')
  const chat = String(ep.where?.chat || '')
  const group = String(ep.where?.group || (ep.scope === 'group' ? chat : ''))
  if (ep.scope === 'public' || isPublicPlatform(platform)) return [OWNER, PUBLIC]
  if (ep.scope === 'group') return [OWNER, groupToken(platform, group || chat)]
  if (isWechat(platform)) return [OWNER, chatToken(platform, chat)]
  const kind = String(ep.who?.others?.[0]?.kind || ep.who?.kind || '')
  if (kind === 'owner' || kind === 'self') return [OWNER]
  return [OWNER, chatToken(platform, chat)]
}

/** 交集；返回顺序跟随第一个 aud（通常 owner 在前）。 */
function intersectAud(auds) {
  if (!auds.length) return []
  let cur = [...new Set(auds[0])]
  for (const aud of auds.slice(1)) {
    const set = new Set(aud)
    cur = cur.filter((tok) => set.has(tok))
    if (!cur.length) return []
  }
  return cur
}

const audKeyOf = (aud) => [...aud].map(String).sort().join('|')

/** 先按受众签名分组：签名不同 = 绝不合并。 */
function groupByAudience(eps) {
  const groups = new Map()
  for (const ep of eps) {
    const aud = audOf(ep)
    if (!aud.length) continue
    const key = audKeyOf(aud)
    if (!groups.has(key)) groups.set(key, { key, aud, eps: [] })
    groups.get(key).eps.push(ep)
  }
  return [...groups.values()]
}

/* ── 聚类 / 渲染 ──────────────────────────────────────────────────── */

const atOf = (ep) => Number(ep.at) || 0
const short = (text, n) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, n)

/** 组内按时间聚类：默认 45 分钟没说话就另起一个 thread。 */
function timeClusters(eps, gapMs = 45 * 60_000) {
  const sorted = [...eps].sort((a, b) => atOf(a) - atOf(b))
  const out = []
  for (const ep of sorted) {
    const last = out[out.length - 1]
    if (last && atOf(ep) - atOf(last[last.length - 1]) <= gapMs) last.push(ep)
    else out.push([ep])
  }
  return out
}

function titleOf(eps) {
  const first = eps[0] || {}
  const aud = audOf(first)
  if (aud.length === 1 && aud[0] === OWNER) return '和主人'
  if (aud.includes(PUBLIC)) return '外面'
  const groupTok = aud.find((t) => t.startsWith('group:'))
  if (groupTok) {
    const name = String(first.where?.group || groupTok.split(':').slice(2).join(':') || '群')
    return `群 · ${short(name, 12)}`
  }
  const other = first.who?.others?.[0]
  const chatTok = aud.find((t) => t.startsWith('chat:'))
  const fallback = chatTok ? chatTok.split(':').slice(2).join(':') : '某人'
  return `和 ${short(other?.name || fallback, 12)}`
}

function bulletOf(ep) {
  return {
    text: short(ep.gist || ep.quote || '（一条记忆）', MAX_BULLET_CHARS),
    epIds: [ep.id],
    at: atOf(ep),
  }
}

function feelOfEps(eps) {
  const rows = eps.map((e) => e.feel).filter((f) => f && Number.isFinite(Number(f.valence)))
  if (!rows.length) return { label: '日常', valence: 0, arousal: 0.3 }
  const valence = Number((rows.reduce((n, f) => n + Number(f.valence || 0), 0) / rows.length).toFixed(2))
  const arousal = Number((rows.reduce((n, f) => n + Number(f.arousal || 0), 0) / rows.length).toFixed(2))
  const label = valence >= 0.3 && arousal >= 0.55 ? '雀跃'
    : valence >= 0.2 ? '高兴'
      : valence <= -0.4 && arousal >= 0.5 ? '上火'
        : valence <= -0.2 ? '低落'
          : arousal >= 0.6 ? '兴奋' : '日常'
  return { label, valence, arousal }
}

function makeThread(dayKey, group, eps) {
  const aud = intersectAud(eps.map((e) => audOf(e)))
  if (!aud.length) return null          // 交集为空：不合并（宁可多一个组）
  const sorted = [...eps].sort((a, b) => atOf(a) - atOf(b))
  const first = sorted[0]
  return {
    id: `th-${shortHash(`${dayKey}|${group.key}|${first.id}`, 8)}`,
    title: titleOf(sorted),
    aud,
    epIds: sorted.map((e) => e.id),
    bullets: sorted.map(bulletOf),
    feel: feelOfEps(sorted),
  }
}

/**
 * 超过 daily.maxThreads 时，只在**同一受众组内**合并（绝不跨 aud）。
 * 隐私优先于条数上限：受众组本身多于上限时保持原样（宁可多几个 thread）。
 */
function limitThreads(threads, max) {
  const cap = Number(max)
  if (!Number.isFinite(cap) || cap <= 0 || threads.length <= cap) return threads
  const byAud = new Map()
  for (const t of threads) {
    if (!byAud.has(t.audKey)) byAud.set(t.audKey, [])
    byAud.get(t.audKey).push(t)
  }
  const out = []
  for (const list of byAud.values()) {
    if (list.length === 1) { out.push(list[0]); continue }
    const bullets = list.flatMap((t) => t.bullets).sort((a, b) => a.at - b.at)
    const epIds = [...new Set(list.flatMap((t) => t.epIds))]
    out.push({
      id: list[0].id,
      title: list[0].title,
      aud: list[0].aud,
      audKey: list[0].audKey,
      epIds,
      bullets,
      feel: feelOfEps(list.map((t) => ({ feel: t.feel }))),
    })
  }
  out.sort((a, b) => (a.bullets[0]?.at || 0) - (b.bullets[0]?.at || 0))
  return out
}

function ownerDigest(eps) {
  const own = eps.filter((e) => {
    const aud = audOf(e)
    return aud.length === 1 && aud[0] === OWNER
  }).sort((a, b) => atOf(a) - atOf(b))
  return {
    epIds: own.map((e) => e.id),
    bullets: own.map(bulletOf),
    feel: feelOfEps(own),
  }
}

function openItems(eps) {
  const out = []
  for (const ep of eps) {
    if (!UNRESOLVED.test(`${ep.gist || ''} ${ep.quote || ''}`)) continue
    out.push({ text: short(ep.gist || ep.quote, MAX_BULLET_CHARS), epIds: [ep.id] })
  }
  return out.slice(0, 20)
}

function journalLineOf(dayKey, threads, open) {
  const parts = threads.slice(0, 4).map((t) => `${t.title}${t.bullets.length}条`)
  const body = parts.length ? parts.join('，') : '安安静静的'
  return short(`${dayKey}：${body}${open.length ? `；${open.length} 件还没收尾` : ''}`, MAX_JOURNAL_CHARS)
}

/* ── LLM（可选；每次只喂一个 thread = 一个受众） ──────────────────── */

/** 把 epIds 按顺序分给 n 条 bullet，保证每条都能追到原文。 */
function chunkIds(ids, n) {
  const out = Array.from({ length: n }, () => [])
  if (!ids.length) return out
  ids.forEach((id, i) => {
    out[Math.min(n - 1, Math.floor((i * n) / ids.length))].push(id)
  })
  return out
}

/**
 * chatFn(messages) → 文本（要 JSON）。同步约定（与 consolidate 一致）；
 * 返回 Promise / 抛异常 / JSON 坏了都返回 null，调用方保留规则版。
 */
function llmRewrite(thread, eps, chatFn) {
  const text = eps.slice(-12).map((e) => `- ${short(e.gist || e.quote || '', 80)}`).join('\n')
  if (!text) return null
  const ask = [
    '把下面这些同一天、同一个说话对象的记忆压成一段小故事。只输出 JSON：',
    '{"title":"不超过12字","bullets":["不超过40字的短句"],"feel":"日常|高兴|低落|雀跃|上火"}',
    '只根据给出的内容写，不要编，不要提别的人。',
    '---',
    text,
  ].join('\n')
  try {
    const raw = chatFn([{ role: 'user', content: ask }])
    if (!raw || typeof raw.then === 'function') return null
    const m = String(raw).match(/\{[\s\S]*\}/)
    if (!m) return null
    const parsed = JSON.parse(m[0])
    const bullets = Array.isArray(parsed.bullets)
      ? parsed.bullets.map((x) => short(x, 40)).filter(Boolean).slice(0, 6)
      : []
    if (!bullets.length) return null
    const chunks = chunkIds(thread.epIds, bullets.length)
    const at = thread.bullets[thread.bullets.length - 1]?.at || 0
    return {
      title: short(parsed.title || thread.title, 16) || thread.title,
      // 每条 bullet 都必须能追到原文：LLM 给的条数多于 ep 时，空槽挂回整个 thread 的 epIds。
      bullets: bullets.map((b, i) => ({ text: b, epIds: chunks[i]?.length ? chunks[i] : thread.epIds.slice(), at })),
      feel: { ...thread.feel, label: short(parsed.feel || thread.feel.label, 8) || thread.feel.label },
    }
  } catch { return null }
}

/* ── 构建 / 读取 ──────────────────────────────────────────────────── */

function readStory(file) {
  const j = readJson(file, null)
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null
  if (!j.day || !Array.isArray(j.threads)) return null
  return j
}

function epsOfDay(dayKey) {
  return allEpisodes().filter((ep) => {
    const at = Number(ep.at) || 0
    return at > 0 && dayName(new Date(at)) === dayKey
  })
}

/**
 * 生成（或读取）某一天的故事。
 * @param {object} opts
 * @param {string|Date|number} [opts.day]  默认今天
 * @param {number} [opts.now]
 * @param {Function|null} [opts.chatFn]    同步 chat；不传就只跑规则版
 * @param {boolean} [opts.dryRun]          不调 LLM、不写盘
 * @param {boolean} [opts.force]           已存在也重建（覆盖同一份文件）
 * @returns {object|null} layers.daily=false 时返回 null
 */
export function buildDay({ day, now = Date.now(), chatFn = null, dryRun = false, force = false } = {}) {
  if (!layerOn('daily')) return null
  const key = parseDay(day, now)
  const file = fileOf(key)
  if (!force) {
    const existing = readStory(file)
    if (existing) return existing
  }

  const eps = epsOfDay(key)
  const threads = []
  for (const group of groupByAudience(eps)) {
    for (const cluster of timeClusters(group.eps)) {
      const t = makeThread(key, group, cluster)
      if (t) { t.audKey = group.key; threads.push(t) }
    }
  }
  threads.sort((a, b) => (a.bullets[0]?.at || 0) - (b.bullets[0]?.at || 0))
  const limited = limitThreads(threads, brainCfg().daily?.maxThreads)

  let method = 'rules'
  if (chatFn && !dryRun) {
    const byId = new Map(eps.map((e) => [e.id, e]))
    for (const thread of limited) {
      const src = thread.epIds.map((id) => byId.get(id)).filter(Boolean)
      const rewritten = llmRewrite(thread, src, chatFn)
      if (!rewritten) continue
      Object.assign(thread, rewritten)
      method = 'llm'
    }
  }
  // audKey 只是内部字段，不落盘（thread.aud 已足够）。
  for (const t of limited) delete t.audKey

  const open = openItems(eps)
  const story = {
    v: STORY_VERSION,
    day: key,
    builtAt: Number(now) || Date.now(),
    method,
    input: {
      eps: eps.length,
      chats: new Set(eps.map((e) => `${e.where?.platform || ''}:${e.where?.chat || ''}`)).size,
    },
    threads: limited,
    owner: ownerDigest(eps),
    open,
    journalLine: journalLineOf(key, limited, open),
  }
  if (!dryRun) {
    try { writeJsonAtomic(file, story) } catch { /* 记忆派生层失败不许影响主链 */ }
  }
  return story
}

/** 读某一天的故事；没有或坏文件 → null。 */
export function get(day, { now = Date.now() } = {}) {
  return readStory(fileOf(parseDay(day, now)))
}

/** 最近 N 天的故事（新→旧）。缺的天跳过。 */
export function recent({ days = 7 } = {}) {
  const n = Math.max(1, Number(days) || 1)
  const names = listFiles(storyDir(), /^\d{4}-\d{2}-\d{2}\.json$/).slice(-n)
  const out = []
  for (const name of names) {
    const s = readStory(path.join(storyDir(), name))
    if (s) out.push(s)
  }
  return out.reverse()
}

/* ── 读侧：按受众过滤 ─────────────────────────────────────────────── */

/** 读侧上下文：chatId 字符串 / visibility 上下文对象 / 'owner'|'public' 原样。 */
function ctxOfChat(chatId) {
  if (chatId && typeof chatId === 'object') return chatId
  const s = String(chatId ?? '')
  if (!s || s === OWNER || s === PUBLIC || s === 'group') return s || OWNER
  const i = s.indexOf(':')
  const platform = i > 0 ? s.slice(0, i) : 'qq'
  const cid = i > 0 ? s.slice(i + 1) : s
  if (/^group:/.test(cid)) {
    return contextOf({ platform, chatId: cid, groupId: cid.slice(6), isGroup: true })
  }
  // 非微信私聊默认陪主人（与 visibility.contextOf 的旧行为一致）；微信私聊是联系人。
  return contextOf({ platform, chatId: cid, isOwner: !isWechat(platform) })
}

const threadAllowed = (thread, ctx) => allowed({ vis: { aud: thread.aud } }, ctx)

/** open 条目只有 epIds：回查原文的 vis 再判（查不到就不展示，fail-closed）。 */
function openAllowed(item, ctx) {
  for (const id of Array.isArray(item.epIds) ? item.epIds : []) {
    const ep = episodeById(String(id))
    if (!ep) continue
    if (allowed({ vis: { aud: audOf(ep) } }, ctx)) return true
  }
  return false
}

/**
 * 给某个会话的日摘要（纯文本，一条一行；给面板/人看，不进提示词预算）。
 * @param {string|object} chatId  'wechat:wxid_A' / 'qq:123' / visibility 上下文
 */
export function summaryFor(chatId, { days = 1, now = Date.now(), audienceCtx } = {}) {
  const ctx = audienceCtx ?? ctxOfChat(chatId)
  const lines = []
  for (const s of recent({ days })) {
    for (const t of s.threads || []) {
      if (!threadAllowed(t, ctx)) continue
      for (const b of (t.bullets || []).slice(-2)) lines.push(`${t.title}：${b.text}`)
    }
  }
  return lines.slice(0, 8).join('；')
}

/**
 * 提示词里的故事槽（调用方再按 prompt.storyChars 截 180 字；这里只给短句）。
 * @param {{days?:number, limit?:number, audienceCtx?:string|object, now?:number}} opts
 */
export function promptBlock({ days = 1, limit = 6, audienceCtx, now = Date.now() } = {}) {
  const ctx = audienceCtx ?? OWNER
  const max = Math.max(1, Number(limit) || 6)
  const out = []
  let used = 0
  for (const s of recent({ days })) {
    const lines = []
    for (const t of s.threads || []) {
      if (!threadAllowed(t, ctx)) continue
      for (const b of (t.bullets || []).slice(-2)) {
        if (used >= max) break
        lines.push(`· ${t.title}：${b.text}`)
        used++
      }
      if (used >= max) break
    }
    for (const item of s.open || []) {
      if (used >= max) break
      if (!openAllowed(item, ctx)) continue
      lines.push(`· 还没收尾：${item.text}`)
      used++
    }
    if (lines.length) out.push(`【${labelOf(s.day, now)}】`, ...lines)
    if (used >= max) break
  }
  return out.join('\n')
}
