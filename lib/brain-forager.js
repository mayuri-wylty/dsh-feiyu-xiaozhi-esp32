// T08：好奇心驱动的「夜间觅食宝贝匣」与双向品味对齐飞轮
// 落盘至 ~/.feiyu-ai/brain/taste-profile.json 与 ~/.feiyu-ai/brain/forage-box.jsonl（受 FEIYU_DATA_DIR 隔离）。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dataPath } from '../tools/lib/paths.mjs'

export const DEFAULT_TAG_WEIGHT = 1.0
export const LIKE_DELTA = 0.35
export const CHAT_DELTA = 0.2
export const DISLIKE_DELTA = -0.45
const MIN_WEIGHT = 0.05
const MAX_WEIGHT = 3.2
const MAX_FORAGE_ITEMS = 100

function readJsonSafe(file, fallback) {
  try {
    if (!fs.existsSync(file)) return fallback
    const obj = JSON.parse(fs.readFileSync(file, 'utf8'))
    return obj && typeof obj === 'object' ? obj : fallback
  } catch {
    return fallback
  }
}

function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`
  try {
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8')
    fs.renameSync(tmp, file)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch {}
    throw e
  }
}

function readJsonlSafe(file) {
  try {
    if (!fs.existsSync(file)) return []
    const lines = fs.readFileSync(file, 'utf8').split('\n')
    const out = []
    for (const line of lines) {
      const s = line.trim()
      if (!s) continue
      try {
        const obj = JSON.parse(s)
        if (obj && typeof obj === 'object' && obj.id) out.push(obj)
      } catch {}
    }
    return out
  } catch {
    return []
  }
}

function writeJsonlAtomic(file, items) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const body = items.map((x) => JSON.stringify(x)).join('\n') + (items.length ? '\n' : '')
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`
  try {
    fs.writeFileSync(tmp, body, 'utf8')
    fs.renameSync(tmp, file)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch {}
    throw e
  }
}

export function loadTasteProfile(profilePath = dataPath('brain', 'taste-profile.json')) {
  const raw = readJsonSafe(profilePath, null)
  const weights = {}
  if (raw && raw.weights && typeof raw.weights === 'object') {
    for (const [k, v] of Object.entries(raw.weights)) {
      const num = Number(v)
      if (k && Number.isFinite(num)) weights[k] = Number(Math.max(MIN_WEIGHT, Math.min(MAX_WEIGHT, num)).toFixed(4))
    }
  }
  return {
    version: 1,
    updatedAt: Number(raw?.updatedAt || 0),
    feedbackCount: Number(raw?.feedbackCount || 0),
    weights,
  }
}

export function saveTasteProfile(profile, profilePath = dataPath('brain', 'taste-profile.json')) {
  const clean = {
    version: 1,
    updatedAt: Number(profile?.updatedAt || Date.now()),
    feedbackCount: Number(profile?.feedbackCount || 0),
    weights: profile?.weights || {},
  }
  writeJsonAtomic(profilePath, clean)
  return clean
}

function extractCandidateSeeds({ memoryOverview = null, recentBiliDouyinLog = null } = {}) {
  const seeds = []

  // 1. 从传入的 B站/抖音浏览记录提取
  if (Array.isArray(recentBiliDouyinLog)) {
    for (const row of recentBiliDouyinLog) {
      if (!row || typeof row !== 'object') continue
      const title = String(row.title || row.summary || row.desc || '').trim()
      if (!title) continue
      const tags = Array.isArray(row.tags) && row.tags.length
        ? row.tags.map((t) => String(t).trim()).filter(Boolean)
        : extractKeywordsFromTitle(title)
      seeds.push({
        title: title.slice(0, 96),
        url: String(row.url || (row.bvid ? `https://www.bilibili.com/video/${row.bvid}` : '')).trim(),
        sourcePlatform: String(row.platform || (row.bvid ? 'bilibili' : 'douyin')).toLowerCase(),
        tags: tags.length ? tags.slice(0, 4) : ['日常灵感'],
        memoryAnchor: String(row.memoryAnchor || row.reason || '').trim(),
      })
    }
  }

  // 2. 从记忆概览话题与事实合成可核验灵感拾遗卡
  const rawTopics = [
    ...(Array.isArray(memoryOverview?.topics) ? memoryOverview.topics : []),
    ...(Array.isArray(memoryOverview?.topKeywords) ? memoryOverview.topKeywords : []),
    ...(Array.isArray(memoryOverview?.facts) ? memoryOverview.facts : []),
  ]
  for (const t of rawTopics) {
    const label = typeof t === 'string' ? t : String(t?.label || t?.topic || t?.o || t?.summary || '').trim()
    if (!label) continue
    const bracketMatch = label.match(/[「《【]([^」》】]{2,20})[」》】]/)
    const tag = bracketMatch ? bracketMatch[1].trim() : label.slice(0, 18)
    seeds.push({
      title: `关于「${tag}」的夜间深海拾遗札记`,
      url: '',
      sourcePlatform: 'bilibili',
      tags: [tag, '深海拾遗'],
      memoryAnchor: `记得你最近聊起过「${label.slice(0, 36)}」`,
    })
  }

  // 4. 离线兜底种子（纯离线/单测环境零外部网络也不崩溃）
  if (seeds.length === 0) {
    seeds.push(
      {
        title: '高并发 Agent 架构与极简桌面交互设计拆解',
        url: 'https://www.bilibili.com',
        sourcePlatform: 'bilibili',
        tags: ['架构设计', '极简交互'],
        memoryAnchor: '看你最近一直在打磨共生体桌面体验与代码重构',
      },
      {
        title: '深夜写代码配一碗热腾腾白饭的治愈系白噪音歌单',
        url: 'https://www.bilibili.com',
        sourcePlatform: 'bilibili',
        tags: ['深夜歌单', '白饭日常'],
        memoryAnchor: '每次你熬夜肝活的时候都需要一点安静陪伴',
      }
    )
  }
  return seeds
}

function extractKeywordsFromTitle(title) {
  const s = String(title || '')
  const out = []
  const bracketRe = /[「《【]([^」》】]{2,10})[」》】]/g
  let m
  while ((m = bracketRe.exec(s)) !== null) {
    if (m[1]) out.push(m[1].trim())
  }
  for (const kw of ['ESP32', 'Agent', '代码', '重构', '白饭', '深海', '音乐', '硬件', 'UI', '设计', '手冲咖啡', '番剧']) {
    if (s.toLowerCase().includes(kw.toLowerCase()) && !out.includes(kw)) out.push(kw)
  }
  if (!out.length) {
    const clean = s.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').slice(0, 6)
    out.push(clean || '趣味拾遗')
  }
  return out.slice(0, 4)
}

function scoreSeed(seed, weights) {
  const tags = Array.isArray(seed.tags) && seed.tags.length ? seed.tags : ['日常灵感']
  let sum = 0
  for (const t of tags) {
    const w = Number.isFinite(weights[t]) ? weights[t] : DEFAULT_TAG_WEIGHT
    sum += w
  }
  return sum / tags.length
}

function buildDefaultCommentary(seed, score) {
  const tag = (seed.tags && seed.tags[0]) || '这个话题'
  if (score >= 1.3) {
    return `本鲸夜里潜出去逛了一圈，一眼就觉得你会喜欢这条「${tag}」！快夸我眼力好～`
  }
  return `夜里巡游水面时顺爪捞回来的「${tag}」小宝贝，感觉和咱们之前聊的对得上号，先收进匣子里给你留着啦。`
}

/**
 * 执行一次好奇心夜间觅食。
 */
export async function runCuriosityForage({
  cfg = {},
  memoryOverview = null,
  recentBiliDouyinLog = null,
  llm = null,
  limit = 2,
  boxPath = dataPath('brain', 'forage-box.jsonl'),
  profilePath = dataPath('brain', 'taste-profile.json'),
  now = Date.now,
} = {}) {
  const ts = typeof now === 'function' ? now() : Number(now || Date.now())
  const profile = loadTasteProfile(profilePath)
  const existing = readJsonlSafe(boxPath)
  const recentTitles = new Set(existing.slice(-24).map((x) => x.title))

  const seeds = extractCandidateSeeds({ memoryOverview, recentBiliDouyinLog })
    .map((s) => ({ ...s, score: scoreSeed(s, profile.weights) }))
    .sort((a, b) => b.score - a.score)

  // 优先过滤被多次点“下次别推”压低权重的标签（除非没有其他候选）
  const viable = seeds.filter((s) => s.score >= 0.48 && !recentTitles.has(s.title))
  const picked = (viable.length ? viable : seeds).slice(0, Math.max(1, Math.min(5, Number(limit) || 2)))

  const created = []
  for (const seed of picked) {
    let commentary = buildDefaultCommentary(seed, seed.score)
    const whyForYou = seed.memoryAnchor || `关联了你近期关注的「${(seed.tags || []).join(' · ')}」偏好（匹配度 ${seed.score.toFixed(2)}）`
    if (typeof llm === 'function') {
      try {
        const custom = await llm({ title: seed.title, tags: seed.tags, whyForYou, cfg })
        if (typeof custom === 'string' && custom.trim()) commentary = custom.trim().slice(0, 220)
      } catch {
        // 离线或上游超时平滑回退规则批注，绝不崩溃
      }
    }
    const item = {
      id: `frg_${ts.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      createdAt: ts,
      title: seed.title,
      url: seed.url || '',
      sourcePlatform: seed.sourcePlatform || 'bilibili',
      tags: Array.isArray(seed.tags) ? seed.tags : ['深海拾遗'],
      whyForYou,
      commentary,
      tasteScore: Number(seed.score.toFixed(3)),
      read: false,
      feedback: null,
    }
    created.push(item)
  }

  const merged = existing.concat(created).slice(-MAX_FORAGE_ITEMS)
  writeJsonlAtomic(boxPath, merged)
  const unreadCount = merged.filter((x) => !x.read).length
  return {
    ok: true,
    created,
    items: [...merged].reverse().slice(0, 20),
    unreadCount,
    tasteProfile: profile,
  }
}

/**
 * 查询宝贝匣列表。
 */
export function listForageBox({
  limit = 20,
  unreadOnly = false,
  boxPath = dataPath('brain', 'forage-box.jsonl'),
  profilePath = dataPath('brain', 'taste-profile.json'),
} = {}) {
  const all = readJsonlSafe(boxPath)
  const unreadCount = all.filter((x) => !x.read).length
  const filtered = unreadOnly ? all.filter((x) => !x.read) : all
  const lim = Math.max(1, Math.min(50, Math.trunc(Number(limit) || 20)))
  return {
    ok: true,
    items: [...filtered].reverse().slice(0, lim),
    total: filtered.length,
    unreadCount,
    tasteProfile: loadTasteProfile(profilePath),
  }
}

/**
 * 记录主人对宝贝匣条目的品味反馈（like: +0.35 / chat: +0.20 / dislike: -0.45）。
 */
export function recordForageFeedback({
  itemId = '',
  action = 'like',
  tags = null,
  boxPath = dataPath('brain', 'forage-box.jsonl'),
  profilePath = dataPath('brain', 'taste-profile.json'),
  now = Date.now,
} = {}) {
  const act = String(action || '').trim().toLowerCase()
  if (!['like', 'chat', 'dislike', 'read'].includes(act)) {
    return { ok: false, code: 'E_BAD_REQUEST', error: 'action 仅支持 like / chat / dislike / read' }
  }
  const ts = typeof now === 'function' ? now() : Number(now || Date.now())
  const all = readJsonlSafe(boxPath)
  const item = all.find((x) => x.id === String(itemId || '').trim()) || null
  const targetTags = Array.isArray(tags) && tags.length
    ? tags.map((t) => String(t).trim()).filter(Boolean)
    : (Array.isArray(item?.tags) ? item.tags : [])

  const profile = loadTasteProfile(profilePath)
  // 幂等保护：同一条目重复提交相同 feedback 动作时不重复累加权重
  if (item && act !== 'read' && item.feedback === act) {
    return {
      ok: true,
      idempotent: true,
      action: act,
      item,
      updatedWeights: {},
      unreadCount: all.filter((x) => !x.read).length,
      tasteProfile: profile,
      reaction: '这条已经记下过啦～',
    }
  }
  const delta = act === 'like' ? LIKE_DELTA : (act === 'chat' ? CHAT_DELTA : (act === 'dislike' ? DISLIKE_DELTA : 0))

  const updatedWeights = {}
  if (delta !== 0) {
    for (const tag of targetTags) {
      const prev = Number.isFinite(profile.weights[tag]) ? profile.weights[tag] : DEFAULT_TAG_WEIGHT
      const next = Number(Math.max(MIN_WEIGHT, Math.min(MAX_WEIGHT, prev + delta)).toFixed(4))
      profile.weights[tag] = next
      updatedWeights[tag] = { before: prev, after: next, delta }
    }
    profile.feedbackCount = Number(profile.feedbackCount || 0) + 1
    profile.updatedAt = ts
    saveTasteProfile(profile, profilePath)
  }

  if (item) {
    item.read = true
    if (act !== 'read') item.feedback = act
    item.feedbackAt = ts
    writeJsonlAtomic(boxPath, all)
  }

  const reaction = act === 'like'
    ? '嘿嘿，我就知道这条超合你胃口！小本本记下啦，下次多往这个方向淘～'
    : (act === 'dislike'
      ? '收到收到，这类话题本鲸以后绕着游，绝不往你桌上塞啦。'
      : (act === 'chat' ? '来嘛来嘛，刚好我也对这条超好奇，咱们细聊！' : '已标记阅读'))

  return {
    ok: true,
    action: act,
    item,
    updatedWeights,
    unreadCount: all.filter((x) => !x.read).length,
    tasteProfile: profile,
    reaction,
  }
}
