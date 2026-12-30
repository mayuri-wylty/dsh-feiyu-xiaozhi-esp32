// brain/dream —— L7 梦境：replay → extract → reorganize → forget → narrate。
//
// 边界（比"写得梦幻"重要）：
//   1. **只产假设**。梦里的东西是 hypothesis / forget 建议 / narrative，绝不写
//      facts、intents、strength —— 遗忘只给建议，不删任何数据。
//   2. **按受众分开做梦**。假设只在同一 aud 签名内合并；跨联系人绝不合并，
//      来源交集为空的那条直接不写。每段 LLM 提示只喂一个受众的条目。
//   3. **不进日常提示词**。promptInjection 默认 false；本模块不导出任何 promptBlock，
//      assemble 也不会读 dream/。md 与 items.jsonl 只给人和面板看。
//   4. **规则版独立可用**。chatFn 只负责把已有假设写成人话；不传/坏 JSON/抛异常
//      都落回规则版。
//   5. **幂等**。同一天重复 run 覆盖同一天的 md 和 items 行；dryRun 不写盘；
//      layers.dream=false 时零写盘，返回 {ok:false, reason:'layer-off'}。
//
// items.jsonl 是**唯一**允许改写同日行的文件：同一天重跑要覆盖当天结果，否则
// 每跑一次就多一份重复的梦。只删除 day 相同的旧行，其他天原样保留（temp+rename）。
import fs from 'node:fs'
import path from 'node:path'
import { config } from '../lib/config.mjs'
import { readJsonl, ensureDir, shortHash, listFiles } from './json.mjs'
import { dreamDir, dreamFile, dreamItemsPath, dayName } from './paths.mjs'
import * as storyM from './story.mjs'
import { tailText } from './journal.mjs'
import { fading as fadingMemories, _internal as reviewInternal } from './review.mjs'
import { episodeById } from './episode.mjs'
import { OWNER, PUBLIC } from './visibility.mjs'

export const DREAM_VERSION = 1

const DAY_MS = 86400_000
const ITEM_KINDS = new Set(['hypothesis', 'forget', 'narrative'])
const MAX_TERM_CHARS = 12
const MAX_PROV_ROWS = 8
const MAX_PROV_IDS = 12

const brainCfg = () => {
  try { return config().brain || {} } catch { return {} }
}
const dreamCfg = () => brainCfg().dream || {}
const layerOn = () => brainCfg().layers?.dream !== false

const cfgInt = (value, fallback) => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback
}
const cfgNum = (value, fallback, lo = 0, hi = Number.MAX_SAFE_INTEGER) => {
  const n = Number(value)
  return Number.isFinite(n) && n >= lo && n <= hi ? n : fallback
}

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const short = (s, n) => norm(s).slice(0, n)
const round3 = (n) => Number(Number(n || 0).toFixed(3))
const clamp01 = (n) => Math.max(0, Math.min(1, Number(n) || 0))
const dayOf = (ts) => dayName(new Date(Number(ts) || Date.now()))
const audList = (aud) => (Array.isArray(aud) ? [...new Set(aud.map(String).filter(Boolean))] : [])
const audKeyOf = (aud) => audList(aud).sort().join('|')

/** 日键 → 本地正午 Date（paths 只认 Date；正午不会跨时区改名）。 */
function dayDate(key) {
  const [y, m, d] = String(key).split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0)
}

/* ── 分词（只用于找"重复出现的话题"，不依赖词典层是否开启） ───────────── */

// 与 keywords.STOPWORDS 口径相近，但刻意复制一份：梦境不能因为 lexicon 关掉就失忆。
const STOP = new Set([
  '的', '了', '是', '在', '我', '你', '他', '她', '它', '们', '和', '就', '都', '也', '不', '有',
  '这', '那', '一个', '什么', '怎么', '时候', '今天', '明天', '昨天', '现在', '可以', '这个',
  '那个', '我们', '你们', '他们', '自己', '没有', '就是', '还是', '但是', '因为', '所以', '如果',
  '然后', '已经', '一下', '觉得', '知道', '真的', '不是', '这么', '那么', '其实', '东西', '事情',
  '时间', '一些', '有点', '感觉', '应该', '可能', '需要', '或者', '还有', '之后', '之前', '起来',
  '出来', '回来', '这种', '那种', '怎么样', '主人', '联系', '会话', '消息',
])
// 含这些虚词/高频字的 bigram 不当"话题锚点"：自然把短语切在"的/了/说/和"等处。
const WEAK = new Set([
  '的', '了', '是', '在', '我', '你', '他', '她', '它', '们', '和', '就', '都', '也', '不', '有',
  '这', '那', '吗', '呢', '吧', '啊', '哦', '嗯', '呀', '很', '太', '还', '又', '再', '要', '会',
  '把', '被', '让', '给', '对', '从', '到', '过', '着', '说', '个', '些', '地', '得', '跟', '与',
])
const EN_STOP = new Set(['the', 'and', 'for', 'you', 'are', 'not', 'but', 'with', 'this', 'that', 'was', 'have', 'has', 'had', 'from', 'they', 'she', 'him', 'her', 'its', 'our', 'your'])

const isAnchor = (bg) => bg.length === 2 && !STOP.has(bg) && !/^\d+$/.test(bg) && ![...bg].some((ch) => WEAK.has(ch))

/** 只保留连续汉字段（英文另算），避免标点把词切碎后误连。 */
function chineseRuns(text) {
  const t = String(text || '')
    .replace(/\[CQ:[^\]]*\]/g, ' ')
    .replace(/[^一-龥]+/g, ' ')
  return t.split(/\s+/).filter((run) => run.length >= 2)
}

function bigramsOf(run) {
  const out = []
  for (let i = 0; i < run.length - 1; i++) out.push(run.slice(i, i + 2))
  return out
}

function englishWords(text) {
  return String(text || '').toLowerCase().match(/[a-z][a-z0-9]{1,}/g) || []
}

/* ── 受众 ─────────────────────────────────────────────────────────── */

/** 来源交集；空 = 不写这条（fail-closed）。 */
function intersectAud(auds) {
  const list = auds.filter((a) => Array.isArray(a) && a.length)
  if (!list.length) return []
  let cur = [...new Set(list[0])]
  for (const aud of list.slice(1)) {
    const set = new Set(aud)
    cur = cur.filter((tok) => set.has(tok))
    if (!cur.length) return []
  }
  return cur
}

/** 一串 epId 的共同受众（查不到原文的 id 忽略，但绝不能因此放宽）。 */
function audOfIds(ids) {
  const eps = (Array.isArray(ids) ? ids : []).map((id) => episodeById(String(id))).filter(Boolean)
  if (!eps.length) return []
  return intersectAud(eps.map((ep) => storyM.audOf(ep)))
}

/* ── ① replay ─────────────────────────────────────────────────────── */

function replay({ now, cfg }) {
  const days = cfgInt(cfg.days, 7)
  const today = dayOf(now)
  // story.recent 已按文件名取最近 N 份；未来日期的文件不参与做梦。
  const stories = storyM.recent({ days }).filter((s) => s && s.day && s.day <= today)
  const journalText = tailText({ lines: cfgInt(cfg.journalLines, 12), audienceCtx: OWNER, now })
  const fading = fadingMemories({ limit: cfgInt(cfg.maxItems, 20) * 2, now })
  return {
    stories,
    journalText,
    fading,
    summary: {
      days,
      stories: stories.length,
      storyDays: stories.map((s) => s.day).sort(),
      journalLines: journalText ? journalText.split('\n').filter(Boolean).length : 0,
      fading: fading.length,
    },
  }
}

/* ── ② extract ────────────────────────────────────────────────────── */

/** 把故事里的 thread/bullet 按受众收集成句子（标题也是句子）。 */
function sentencesByAudience(stories) {
  const groups = new Map()
  for (const story of stories) {
    for (const thread of Array.isArray(story.threads) ? story.threads : []) {
      const aud = audList(thread?.aud)
      if (!aud.length) continue                       // 来源交集为空：不进梦
      const key = audKeyOf(aud)
      if (!groups.has(key)) groups.set(key, { aud, key, sentences: [] })
      const group = groups.get(key)
      const threadIds = Array.isArray(thread.epIds) ? thread.epIds.map(String) : []
      if (thread.title) group.sentences.push({ text: String(thread.title), day: story.day, epIds: threadIds })
      for (const bullet of Array.isArray(thread.bullets) ? thread.bullets : []) {
        const ids = Array.isArray(bullet?.epIds) && bullet.epIds.length ? bullet.epIds.map(String) : threadIds
        if (bullet?.text) group.sentences.push({ text: String(bullet.text), day: story.day, epIds: ids })
      }
    }
  }
  return [...groups.values()]
}

function addOccurrence(map, term, day, epIds) {
  let row = map.get(term)
  if (!row) {
    row = { term, days: new Map(), count: 0 }
    map.set(term, row)
  }
  row.count++
  if (!row.days.has(day)) row.days.set(day, new Set())
  const set = row.days.get(day)
  for (const id of epIds) set.add(String(id))
}

/**
 * 同一受众内，连续 bigram 都跨 ≥2 天出现时合并成一个短语。
 * 例：三天都出现"蓝色鲸鱼" → 一条「蓝色鲸鱼」，而不是 蓝色/色鲸/鲸鱼 三条。
 */
function recurringInGroup(group) {
  const bigramDays = new Map()
  for (const s of group.sentences) {
    for (const run of chineseRuns(s.text)) {
      for (const bg of bigramsOf(run)) {
        if (!isAnchor(bg)) continue
        if (!bigramDays.has(bg)) bigramDays.set(bg, new Set())
        bigramDays.get(bg).add(s.day)
      }
    }
  }
  const recurring = new Set([...bigramDays].filter(([, days]) => days.size >= 2).map(([bg]) => bg))
  const phrases = new Map()

  if (recurring.size) {
    for (const s of group.sentences) {
      for (const run of chineseRuns(s.text)) {
        let i = 0
        while (i < run.length - 1) {
          if (!recurring.has(run.slice(i, i + 2))) { i++; continue }
          let j = i
          while (j < run.length - 1 && recurring.has(run.slice(j, j + 2))) j++
          let phrase = run.slice(i, j + 1)
          if (phrase.length > MAX_TERM_CHARS) phrase = phrase.slice(0, MAX_TERM_CHARS)
          if (phrase.length >= 2 && !STOP.has(phrase)) addOccurrence(phrases, phrase, s.day, s.epIds)
          i = j + 1
        }
      }
    }
  }

  // 英文/型号词整词复现（ESP32 / 蓝色鲸鱼 之类）
  const enDays = new Map()
  for (const s of group.sentences) {
    for (const w of englishWords(s.text)) {
      if (w.length < 2 || EN_STOP.has(w)) continue
      if (!enDays.has(w)) enDays.set(w, new Set())
      enDays.get(w).add(s.day)
    }
  }
  for (const [w, days] of enDays) {
    if (days.size < 2) continue
    for (const s of group.sentences) {
      if (englishWords(s.text).includes(w)) addOccurrence(phrases, w, s.day, s.epIds)
    }
  }

  return [...phrases.values()].filter((row) => row.days.size >= 2).map((row) => ({
    kind: 'hypothesis',
    text: `「${row.term}」这些天反复出现，可能是一只在惦记的事`,
    topics: [row.term],
    aud: group.aud,
    conf: round3(Math.min(0.9, 0.45 + 0.12 * row.days.size + 0.02 * Math.min(10, row.count))),
    key: `recur|${group.key}|${row.term}`,
    provRows: [...row.days.entries()].map(([day, ids]) => ({ day, epIds: [...ids] })),
  }))
}

function openHypotheses(stories) {
  const out = []
  for (const story of stories) {
    for (const item of Array.isArray(story.open) ? story.open : []) {
      const text = short(item?.text, 60)
      if (!text) continue
      const ids = Array.isArray(item.epIds) ? item.epIds.map(String) : []
      const aud = audOfIds(ids)
      if (!aud.length) continue                       // 查不到受众：fail-closed
      out.push({
        kind: 'hypothesis',
        text: `「${text}」还没收尾，可能一直挂在心上`,
        topics: [short(text, 16)],
        aud,
        conf: 0.7,
        key: `open|${audKeyOf(aud)}|${text}`,
        provRows: [{ day: story.day, epIds: ids }],
      })
    }
  }
  return out
}

function extractHypotheses(stories) {
  const out = []
  for (const group of sentencesByAudience(stories)) out.push(...recurringInGroup(group))
  out.push(...openHypotheses(stories))
  return out
}

/* ── ③ reorganize（只在同 aud 签名内合并） ─────────────────────────── */

function mergeProv(rows) {
  const byDay = new Map()
  for (const row of rows || []) {
    const day = String(row?.day || '')
    if (!day) continue
    if (!byDay.has(day)) byDay.set(day, new Set())
    for (const id of Array.isArray(row.epIds) ? row.epIds : []) byDay.get(day).add(String(id))
  }
  return [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, ids]) => ({ day, epIds: [...ids] }))
}

function mergeHypotheses(list) {
  const map = new Map()
  for (const h of list) {
    const key = `${audKeyOf(h.aud)}|${h.key}`
    const prev = map.get(key)
    if (!prev) {
      map.set(key, { ...h, provRows: mergeProv(h.provRows), topics: [...new Set(h.topics || [])], hits: 1 })
      continue
    }
    prev.hits++
    prev.conf = Math.max(prev.conf, h.conf)
    prev.provRows = mergeProv([...prev.provRows, ...mergeProv(h.provRows)])
    for (const t of h.topics || []) if (!prev.topics.includes(t)) prev.topics.push(t)
  }
  return [...map.values()].sort((a, b) => b.conf - a.conf || b.hits - a.hits || a.text.localeCompare(b.text))
}

/* ── ④ forget（只写建议，不删数据） ────────────────────────────────── */

function forgetItems(fading, { now, cfg }) {
  const below = cfgNum(cfg.forgetBelow, reviewInternal?.FADE_BELOW ?? 0.6, 0, 1)
  const afterDays = cfgNum(cfg.forgetAfterDays, 30, 0, 3650)
  const out = []
  for (const row of fading) {
    const strength = Number(row?.strength)
    if (!(strength < below)) continue
    const lastHit = Number(row?.lastHit) || 0
    if (lastHit && now - lastHit < afterDays * DAY_MS) continue    // 最近还想起过：不催她忘
    const ep = episodeById(String(row?.id || ''))
    if (!ep) continue
    const gist = short(row.gist || ep.gist || ep.quote, 40)
    if (!gist) continue
    const aud = audList(storyM.audOf(ep))
    if (!aud.length) continue                       // 受众交集为空：不写
    const day = Number(ep.at) ? dayOf(ep.at) : dayOf(now)
    out.push({
      kind: 'forget',
      text: `「${gist}」很久没再想起，可以考虑淡忘（只记建议，不删数据）`,
      topics: [short(gist, 16)],
      aud,
      conf: round3(clamp01(1 - strength)),
      key: `forget|${audKeyOf(aud)}|${ep.id}`,
      provRows: [{ day, epIds: [String(ep.id)] }],
      strength: round3(strength),
    })
  }
  return out.sort((a, b) => b.conf - a.conf || a.text.localeCompare(b.text))
}

/* ── ⑤ narrate ────────────────────────────────────────────────────── */

function labelOfAud(aud) {
  const list = audList(aud)
  if (list.includes(PUBLIC)) return '外面'
  const group = list.find((t) => t.startsWith('group:'))
  if (group) return `群 · ${group.split(':').slice(2).join(':') || '群'}`
  const chat = list.find((t) => t.startsWith('chat:'))
  if (chat) return `和 ${chat.split(':').slice(2).join(':') || '某人'}`
  if (list.includes(OWNER)) return '主人'
  return '一段记忆'
}

function provStrings(rows) {
  return mergeProv(rows)
    .slice(-MAX_PROV_ROWS)
    .map((row) => `${row.day}:${row.epIds.slice(0, MAX_PROV_IDS).join(',')}`)
    .filter((s) => s.length > 11)
}

function ruleNarrative(items) {
  const parts = items.slice(0, 3).map((item) => short(item.text.replace(/^「|」/g, ''), 42)).filter(Boolean)
  if (!parts.length) return ''
  return short(`梦里留下这些念头：${parts.join('；')}`, 110)
}

function llmNarrative(items, chatFn) {
  if (typeof chatFn !== 'function') return null
  const lines = items.slice(0, 8).map((item) => `- ${short(item.text, 60)}`).join('\n')
  if (!lines) return null
  const ask = [
    '下面是一条"梦里的假设/淡忘建议"。把它写成一句人话短记。只输出 JSON：{"text":"不超过60字"}。',
    '只根据给出的内容写，不要编，不要当事实，不要提别的人。',
    '---',
    lines,
  ].join('\n')
  try {
    const raw = chatFn([{ role: 'user', content: ask }])
    if (!raw || typeof raw.then === 'function') return null
    const m = String(raw).match(/\{[\s\S]*\}/)
    if (!m) return null
    const parsed = JSON.parse(m[0])
    const text = short(parsed?.text, 80)
    return text || null
  } catch { return null }
}

function buildNarratives({ day, items, chatFn, now, dryRun }) {
  const groups = new Map()
  for (const item of items) {
    const key = audKeyOf(item.aud)
    if (!groups.has(key)) groups.set(key, { aud: item.aud, key, items: [] })
    groups.get(key).items.push(item)
  }
  // 主人排第一，其余按受众键稳定排序
  const ordered = [...groups.values()].sort((a, b) => {
    const ao = a.aud.length === 1 && a.aud[0] === OWNER ? 0 : 1
    const bo = b.aud.length === 1 && b.aud[0] === OWNER ? 0 : 1
    return ao - bo || a.key.localeCompare(b.key)
  })

  const narratives = []
  let llmCalls = 0
  let usedLlm = false
  for (const group of ordered) {
    let text = null
    if (chatFn && !dryRun) {
      text = llmNarrative(group.items, chatFn)
      llmCalls++
      if (text) usedLlm = true
    }
    if (!text) text = ruleNarrative(group.items)
    if (!text) continue
    group.narrative = {
      id: `dr-${shortHash(`${day}|narrative|${group.key}|${text}`, 10)}`,
      day,
      kind: 'narrative',
      text,
      prov: [...new Set(group.items.flatMap((item) => item.prov || []))].slice(0, MAX_PROV_ROWS),
      topics: [...new Set(group.items.flatMap((item) => item.topics || []))].slice(0, 5),
      aud: group.aud,
      conf: round3(group.items.reduce((n, item) => n + Number(item.conf || 0), 0) / group.items.length),
      at: now,
    }
    narratives.push(group.narrative)
  }
  return { ordered, narratives, llmCalls, method: usedLlm ? 'llm' : 'rules' }
}

function renderMarkdown(day, groups) {
  const lines = [
    `# ${day} 的梦`,
    '',
    '> 只是梦里的假设，不是事实；不删任何记忆，也不进日常提示词。',
    '',
  ]
  if (!groups.length) {
    lines.push('今天梦里很安静，没有留下反复出现的念头。', '')
    return lines.join('\n')
  }
  for (const group of groups) {
    lines.push(`## ${labelOfAud(group.aud)}`, '')
    for (const item of group.items) {
      if (item.kind === 'hypothesis') lines.push(`- 假设（${Math.round(Number(item.conf || 0) * 100)}%）：${item.text}`)
      else if (item.kind === 'forget') lines.push(`- 可以考虑淡忘：${item.text}`)
    }
    if (group.narrative) lines.push(`- 短记：${group.narrative.text}`)
    lines.push('')
  }
  return lines.join('\n')
}

/* ── 写盘（同日覆盖） ─────────────────────────────────────────────── */

function writeTextAtomic(file, text) {
  ensureDir(path.dirname(file))
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, text, 'utf8')
  fs.renameSync(temp, file)
}

/** 只替换 day 相同的旧行；其他天原样保留。 */
function writeItemsForDay(day, items) {
  const file = dreamItemsPath()
  const rows = readJsonl(file).filter((row) => row && String(row.day || '') !== day)
  const next = [...rows, ...items]
  ensureDir(path.dirname(file))
  const body = next.length ? next.map((row) => JSON.stringify(row)).join('\n') + '\n' : ''
  const temp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(temp, body, 'utf8')
  fs.renameSync(temp, file)
  return next.length
}

/* ── 对外 ─────────────────────────────────────────────────────────── */

/**
 * 做一场梦。
 * @param {{now?:number, chatFn?:Function|null, dryRun?:boolean}} [opts]
 * @returns {{ok:true, day:string, items:Array, written:boolean, phases:object}
 *          |{ok:false, reason:string}}
 */
export function run({ now = Date.now(), chatFn = null, dryRun = false } = {}) {
  if (!layerOn()) return { ok: false, reason: 'layer-off' }
  const at = Number(now) || Date.now()
  const day = dayOf(at)
  const cfg = dreamCfg()

  // ① replay
  const seen = replay({ now: at, cfg })
  const phases = { replay: seen.summary }

  // ② extract（只产假设）
  const rawHyps = extractHypotheses(seen.stories)
  const recurring = rawHyps.filter((h) => h.key.startsWith('recur|')).length
  phases.extract = { hypotheses: rawHyps.length, recurring, open: rawHyps.length - recurring }

  // ③ reorganize（同受众内合并/排序；跨联系人绝不合并）
  const mergedHyps = mergeHypotheses(rawHyps)
  phases.reorganize = {
    before: rawHyps.length,
    after: mergedHyps.length,
    merged: rawHyps.length - mergedHyps.length,
  }

  // ④ forget（只写建议，不删数据）
  const allForgets = forgetItems(seen.fading, { now: at, cfg })
  phases.forget = { candidates: seen.fading.length, marked: allForgets.length }

  // 上限：hypotheses + forget 合计不超过 maxItems（narrative 另算）
  const cap = cfgInt(cfg.maxItems, 20)
  const forgetCap = Math.max(1, Math.min(10, Math.floor(cap / 2)))
  const forgets = allForgets.slice(0, forgetCap)
  const hyps = mergedHyps.slice(0, Math.max(1, cap - forgets.length))

  const toItem = (h) => ({
    id: `dr-${shortHash(`${day}|${h.kind}|${audKeyOf(h.aud)}|${h.text}`, 10)}`,
    day,
    kind: h.kind,
    text: h.text,
    prov: provStrings(h.provRows),
    topics: [...new Set(h.topics || [])],
    aud: audList(h.aud),
    conf: round3(clamp01(h.conf)),
    at,
  })
  const baseItems = [...hyps.map(toItem), ...forgets.map(toItem)]

  // ⑤ narrate（每个受众一段；LLM 失败落回规则）
  const narrated = buildNarratives({ day, items: baseItems, chatFn, now: at, dryRun })
  const narratives = narrated.narratives
  const items = [...baseItems, ...narratives]
  const markdown = renderMarkdown(day, narrated.ordered.map((group) => ({
    ...group,
    items: group.items,
    narrative: group.narrative,
  })))

  let written = false
  let writeError = ''
  if (!dryRun) {
    try {
      writeItemsForDay(day, items)
      writeTextAtomic(dreamFile(dayDate(day)), markdown)
      written = true
    } catch (e) {
      writeError = String(e?.message || e).slice(0, 160)
    }
  }

  phases.narrate = {
    groups: narrated.ordered.length,
    narratives: narratives.length,
    file: path.join(dreamDir(), `${day}.md`),
    method: narrated.method,
    llmCalls: narrated.llmCalls,
    chars: markdown.length,
    ...(writeError ? { error: writeError } : {}),
  }

  return { ok: true, day, items, written, phases }
}

/** 'YYYY-MM-DD' / Date / 毫秒 → 本地日键。 */
function dayKeyOf(day, now = Date.now()) {
  if (day instanceof Date) return dayName(day)
  const s = String(day ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const n = Number(day)
  return dayName(Number.isFinite(n) && n > 0 ? new Date(n) : new Date(now))
}

/** 读某天的梦境 md（给 CLI/面板看）；没有或读不到 → null。 */
export function get(day, { now = Date.now() } = {}) {
  const key = dayKeyOf(day, now)
  try { return fs.readFileSync(dreamFile(dayDate(key)), 'utf8') } catch { return null }
}

/** 面板/doctor：梦境层现状（读文件，不写）。 */
export function status() {
  const dir = dreamDir()
  const files = listFiles(dir, /^\d{4}-\d{2}-\d{2}\.md$/)
  const items = readJsonl(dreamItemsPath(), { limit: 500 })
  const days = new Set(items.map((row) => String(row?.day || '')).filter(Boolean))
  const lastFile = files.length ? files[files.length - 1] : ''
  return {
    v: DREAM_VERSION,
    layer: layerOn(),
    lastDay: lastFile ? lastFile.slice(0, 10) : '',
    days: days.size,
    items: items.length,
    file: lastFile ? path.join(dir, lastFile) : '',
    promptInjection: dreamCfg().promptInjection === true,
  }
}

export const _internal = { ITEM_KINDS, chineseRuns, isAnchor, mergeHypotheses, provStrings, labelOfAud }
