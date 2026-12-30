// T09：多模态「昨夜梦境漂流瓶」合成引擎（lib/dream-bottle.js）
// 读取八层记忆 dream 层与近期跨平台主人记忆意象，合成第一人称梦呓散文 + 深海超现实 SVG 艺术明信片。
// 铁律：所有输出文本与 SVG <path> 严禁出现 /L[1-8]/（SVG 线段命令一律写为 `L x y` 带空格），防止误伤记忆层级断言！
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dataPath } from '../core/lib/paths.mjs'
import { dreamItemsPath, epDir, dayName } from '../core/brain/paths.mjs'
import { readJsonl, listFiles } from '../core/brain/json.mjs'
import { allowed, OWNER } from '../core/brain/visibility.mjs'
import { appendJournalDb, listJournalDb } from '../core/infra/state-db.js'
import { swallow } from '../core/infra/swallow.js'

const EP_RE = /^\d{4}-\d{2}\.jsonl$/
const isSamePath = (a, b) => path.resolve(String(a || '')) === path.resolve(String(b || ''))

function hashSeed(input) {
  let h = 2166136261
  const s = String(input || 'feiyu-dream')
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * 清理任何意外形如 L1~L8 的字面序列，确保 100% 满足 !/L[1-8]/ 契约。
 */
export function sanitizeNoLayerToken(str) {
  return String(str || '').replace(/L([1-8])/g, 'L $1')
}

/**
 * 基于意象种子确定性生成深海超现实 SVG 艺术明信片（所有 path L 指令严格带空格 `L x y`）。
 */
export function buildDreamPostcardSvg({ motifs = [], day = '2026-12-28', title = '深海潮汐梦札' } = {}) {
  const cleanMotifs = (Array.isArray(motifs) && motifs.length ? motifs : ['深海星云', '热腾腾的白饭', '发光水鲸'])
    .slice(0, 3)
    .map((m) => sanitizeNoLayerToken(String(m).trim().slice(0, 14)))
  const seed = hashSeed(cleanMotifs.join('|') + '|' + day)
  const hueA = 205 + (seed % 38)
  const hueB = 252 + ((seed >>> 4) % 44)
  const hueAccent = 36 + ((seed >>> 9) % 26)
  const moonX = 336 + ((seed >>> 6) % 72)
  const moonY = 66 + ((seed >>> 11) % 34)
  const waveY = 188 + ((seed >>> 13) % 18)

  const stars = []
  for (let i = 0; i < 14; i++) {
    const sh = hashSeed(`${seed}:star:${i}`)
    const sx = 28 + (sh % 424)
    const sy = 24 + ((sh >>> 7) % 146)
    const sr = (1.1 + ((sh >>> 14) % 18) / 10).toFixed(1)
    const op = (0.32 + ((sh >>> 18) % 55) / 100).toFixed(2)
    stars.push(`<circle cx="${sx}" cy="${sy}" r="${sr}" fill="#eef6ff" opacity="${op}" />`)
  }

  // 所有 SVG path 的 M / L / Q / C 指令后均紧跟空格！
  const orbitPath = `M 36 ${waveY - 22} Q 168 ${waveY - 88} 288 ${waveY - 34} T 448 ${waveY - 52}`
  const seaPath = `M 0 ${waveY} Q 120 ${waveY - 24} 240 ${waveY} T 480 ${waveY - 8} L 480 280 L 0 280 Z`
  const rayPath = `M ${moonX} ${moonY + 18} L ${moonX - 46} 242 L ${moonX + 38} 242 Z`

  const rawSvg = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 280" role="img" aria-label="昨夜梦境漂流瓶明信片">',
    '  <defs>',
    `    <linearGradient id="fyDreamSky" x1="0" y1="0" x2="0.8" y2="1">`,
    `      <stop offset="0%" stop-color="hsl(${hueB}, 58%, 14%)" />`,
    `      <stop offset="58%" stop-color="hsl(${hueA}, 64%, 20%)" />`,
    `      <stop offset="100%" stop-color="hsl(${hueA - 8}, 68%, 11%)" />`,
    '    </linearGradient>',
    `    <radialGradient id="fyDreamMoon" cx="50%" cy="50%" r="50%">`,
    `      <stop offset="0%" stop-color="hsl(${hueAccent}, 95%, 84%)" stop-opacity="0.95" />`,
    `      <stop offset="100%" stop-color="hsl(${hueAccent}, 90%, 62%)" stop-opacity="0" />`,
    '    </radialGradient>',
    '  </defs>',
    '  <rect width="480" height="280" rx="16" fill="url(#fyDreamSky)" />',
    `  <circle cx="${moonX}" cy="${moonY}" r="52" fill="url(#fyDreamMoon)" />`,
    `  <circle cx="${moonX}" cy="${moonY}" r="18" fill="hsl(${hueAccent}, 96%, 88%)" opacity="0.9" />`,
    `  <path d="${rayPath}" fill="hsl(${hueAccent}, 90%, 76%)" opacity="0.09" />`,
    `  ${stars.join('\n  ')}`,
    `  <path d="${orbitPath}" fill="none" stroke="rgba(148, 214, 255, 0.42)" stroke-width="1.4" stroke-dasharray="4 5" />`,
    // 漂浮发光鲸影剪影
    `  <g transform="translate(152, ${waveY - 54})">`,
    '    <ellipse cx="58" cy="24" rx="46" ry="20" fill="rgba(125, 211, 252, 0.26)" />',
    '    <path d="M 14 24 Q 56 2 102 22 Q 122 14 134 6 L 128 24 L 136 38 Q 120 32 102 28 Q 56 44 14 24 Z" fill="rgba(186, 230, 253, 0.78)" />',
    '    <circle cx="34" cy="21" r="2.2" fill="#0b1528" />',
    '  </g>',
    `  <path d="${seaPath}" fill="rgba(8, 20, 44, 0.74)" />`,
    `  <text x="24" y="38" fill="#eef6ff" font-size="15" font-weight="650" font-family="system-ui, sans-serif">${escapeXml(sanitizeNoLayerToken(title))}</text>`,
    `  <text x="24" y="248" fill="rgba(226, 240, 255, 0.86)" font-size="12" font-family="system-ui, sans-serif">✦ ${escapeXml(cleanMotifs.join(' × '))}</text>`,
    `  <text x="456" y="248" text-anchor="end" fill="rgba(148, 197, 255, 0.72)" font-size="11.5" font-family="monospace">${escapeXml(sanitizeNoLayerToken(day))}</text>`,
    '</svg>',
  ].join('\n')

  return sanitizeNoLayerToken(rawSvg)
}

function isPrivateWechatOrGroup(row) {
  const plat = String(row?.where?.platform || row?.platform || '').toLowerCase()
  if (plat === 'wechat' || plat === 'wx') return true
  if (row?.where?.isGroup === true || row?.isGroup === true) return true
  const aud = Array.isArray(row?.aud) ? row.aud.map(String) : []
  if (aud.some((a) => a.startsWith('group:') || a.startsWith('contact:wechat:'))) return true
  return false
}

export function collectOwnerMotifs({ memories = null, customEpDir = null, dreamRows = null } = {}) {
  const motifs = []
  const ownerCtx = { cls: 'owner', ids: [OWNER], id: OWNER, platform: 'qq' }

  if (Array.isArray(memories) && memories.length) {
    for (const m of memories) {
      const s = typeof m === 'string' ? m : String(m?.summary || m?.text || m?.label || '').trim()
      if (s) motifs.push(extractMotifPhrase(s))
    }
  }

  // 读取 dream/items.jsonl 中属于纯主人/公开的假设（严格排除微信与群聊来源）
  if (motifs.length < 3) {
    try {
      const dRows = (Array.isArray(dreamRows) ? dreamRows : readJsonl(dreamItemsPath())).slice(-12).reverse()
      for (const r of dRows) {
        if (isPrivateWechatOrGroup(r)) continue
        const aud = Array.isArray(r?.aud) ? r.aud : []
        if (aud.length && !aud.includes(OWNER) && !aud.includes('public')) continue
        const txt = String(r?.text || r?.narrative || r?.term || '').trim()
        if (txt) motifs.push(extractMotifPhrase(txt))
        if (motifs.length >= 3) break
      }
    } catch {}
  }

  // 补充纯主人私聊（desktop/qq主人/esp32）或 public 公开记忆意象，100% 物理排除微信联系人与群聊
  if (motifs.length < 3) {
    try {
      const dir = customEpDir ?? epDir()
      const files = listFiles(dir, EP_RE).slice(-2).reverse()
      for (const f of files) {
        const rows = readJsonl(path.join(dir, f)).slice(-24).reverse()
        for (const ep of rows) {
          if (isPrivateWechatOrGroup(ep)) continue
          if (!allowed(ep, ownerCtx)) continue
          const txt = String(ep?.summary || ep?.text || '').trim()
          if (txt) motifs.push(extractMotifPhrase(txt))
          if (motifs.length >= 3) break
        }
        if (motifs.length >= 3) break
      }
    } catch {}
  }

  const dedup = [...new Set(motifs.filter(Boolean).map((m) => sanitizeNoLayerToken(m)))]
  if (dedup.length === 0) {
    return ['白天的代码重构', '深夜热腾腾的白饭', '深海发光水鲸']
  }
  while (dedup.length < 3) {
    const fillers = ['深海发光水鲸', '热腾腾的白饭', '星海潮汐声']
    const next = fillers.find((x) => !dedup.includes(x)) || '星海微光'
    dedup.push(next)
  }
  return dedup.slice(0, 3)
}

function extractMotifPhrase(text) {
  const s = sanitizeNoLayerToken(String(text || '').trim())
  const m = /[「《【]([^」》】]{2,12})[」》】]/.exec(s)
  if (m && m[1]) return m[1].trim()
  const clean = s.replace(/^\[[^\]]+\]\s*/, '').replace(/[，。！？、；,.!?].*$/, '').trim()
  return clean.slice(0, 12) || '深海微光'
}

function buildDreamProse(motifs) {
  const [m1, m2, m3] = motifs
  return sanitizeNoLayerToken(
    `昨晚潜进深海睡着以后，我梦见「${m1}」化成了亮晶晶的星云水母，一路飘到了盛着「${m2}」的小木桌旁。` +
    `我在「${m3}」的柔光里翻了个身，尾巴拍起一串暖乎乎的气泡，醒来还记得要把这只漂流瓶塞进你手心里……唔，再让我眯五分钟嘛。`
  )
}

function writeBottleAtomic(file, items) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const body = items.map((x) => JSON.stringify(x)).join('\n') + (items.length ? '\n' : '')
  const tmp = `${file}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`
  try {
    fs.writeFileSync(tmp, body, 'utf8')
    fs.renameSync(tmp, file)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch {}
    throw e
  }
}

/**
 * 合成一只新的昨夜梦境漂流瓶。
 */
export async function synthesizeDreamBottle({
  motifs = null,
  memories = null,
  customEpDir = null,
  llm = null,
  save = true,
  bottlePath = dataPath('brain', 'dream-bottles.jsonl'),
  journalPath = dataPath('brain', 'dream-journal.jsonl'),
  now = Date.now,
} = {}) {
  const ts = typeof now === 'function' ? now() : Number(now || Date.now())
  const day = sanitizeNoLayerToken(dayName(new Date(ts)))
  const rawMotifs = Array.isArray(motifs)
    ? motifs.map((m) => sanitizeNoLayerToken(String(m || '').trim()).slice(0, 14)).filter(Boolean)
    : []
  const pickedMotifs = rawMotifs.length >= 2
    ? [...new Set(rawMotifs)]
    : collectOwnerMotifs({ memories: rawMotifs.length ? rawMotifs : memories, customEpDir })
  while (pickedMotifs.length < 3) {
    const fillers = ['深海发光水鲸', '热腾腾的白饭', '星海潮汐声']
    const next = fillers.find((x) => !pickedMotifs.includes(x)) || '星海微光'
    pickedMotifs.push(next)
  }
  pickedMotifs.length = 3

  let prose = buildDreamProse(pickedMotifs)
  if (typeof llm === 'function') {
    try {
      const custom = await llm({ motifs: pickedMotifs, day })
      if (typeof custom === 'string' && custom.trim()) {
        prose = sanitizeNoLayerToken(custom.trim().slice(0, 320))
      }
    } catch {}
  }

  const title = sanitizeNoLayerToken(`${pickedMotifs[0]}与深海梦呓`)
  const svg = buildDreamPostcardSvg({ motifs: pickedMotifs, day, title })
  const bottle = {
    id: sanitizeNoLayerToken(`drm_${ts.toString(36)}_${crypto.randomBytes(3).toString('hex')}`),
    day,
    createdAt: ts,
    title,
    motifs: pickedMotifs,
    prose,
    emotion: 'sleepy',
    svg,
    savedToJournal: false,
  }

  if (save) {
    if (isSamePath(bottlePath, dataPath('brain', 'dream-bottles.jsonl'))) {
      try { appendJournalDb('dream-bottle', bottle) } catch (err) { swallow('dream-bottle:db-save', err) }
    }
    const existing = readJsonl(bottlePath).filter((x) => x && x.id)
    const next = existing.concat([bottle]).slice(-60)
    writeBottleAtomic(bottlePath, next)
  }

  return { ok: true, bottle, journalPath }
}

/**
 * 获取最新梦境漂流瓶（若尚无落盘记录则即时无副作用凝结预览）。
 */
export async function getLatestDreamBottle({
  bottlePath = dataPath('brain', 'dream-bottles.jsonl'),
  now = Date.now,
} = {}) {
  const defaultPath = dataPath('brain', 'dream-bottles.jsonl')
  if (isSamePath(bottlePath, defaultPath)) {
    try {
      const dbRows = listJournalDb('dream-bottle', { legacyFile: bottlePath, limit: 60 }).filter((x) => x && x.id)
      if (dbRows.length > 0) {
        return { ok: true, bottle: dbRows[0], count: dbRows.length }
      }
    } catch (err) {
      swallow('dream-bottle:db-read', err)
    }
  }
  const existing = readJsonl(bottlePath).filter((x) => x && x.id)
  if (existing.length > 0) {
    return { ok: true, bottle: existing[existing.length - 1], count: existing.length }
  }
  const syn = await synthesizeDreamBottle({ save: false, bottlePath, now })
  return { ok: true, bottle: syn.bottle, count: 0 }
}

function sanitizeSuppliedBottle(raw, ts) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const id = sanitizeNoLayerToken(String(raw.id || '').trim()).slice(0, 80)
  const title = sanitizeNoLayerToken(String(raw.title || '深海潮汐梦札').trim()).slice(0, 80)
  const prose = sanitizeNoLayerToken(String(raw.prose || '').trim()).slice(0, 600)
  if (!id || !prose) return null
  const motifs = Array.isArray(raw.motifs)
    ? raw.motifs.slice(0, 3).map((m) => sanitizeNoLayerToken(String(m || '').trim()).slice(0, 20)).filter(Boolean)
    : []
  const rawSvg = typeof raw.svg === 'string' ? raw.svg.trim() : ''
  const svg = rawSvg.startsWith('<svg') ? sanitizeNoLayerToken(rawSvg.slice(0, 12_000)) : buildDreamPostcardSvg({ motifs, title })
  return {
    id,
    day: sanitizeNoLayerToken(String(raw.day || dayName(new Date(ts))).slice(0, 16)),
    createdAt: Number(raw.createdAt) || ts,
    title,
    motifs,
    prose,
    emotion: 'sleepy',
    svg,
    savedToJournal: true,
    savedAt: ts,
  }
}

/**
 * 将梦境漂流瓶一键收藏进图文手账（优先按 bottleId 查找服务端已生成记录，拒绝未校验对象注入）。
 */
export function saveDreamBottleToJournal({
  bottleId = '',
  bottle = null,
  bottlePath = dataPath('brain', 'dream-bottles.jsonl'),
  journalPath = dataPath('brain', 'dream-journal.jsonl'),
  now = Date.now,
} = {}) {
  const ts = typeof now === 'function' ? now() : Number(now || Date.now())
  const all = readJsonl(bottlePath).filter((x) => x && x.id)
  const wantedId = String(bottleId || '').trim()
  let target = wantedId
    ? all.find((x) => x.id === wantedId) || null
    : (bottle === null ? all[all.length - 1] || null : null)
  if (!target && bottle !== null) {
    target = sanitizeSuppliedBottle(bottle, ts)
  }
  if (!target) {
    return { ok: false, code: 'E_NOT_FOUND', error: '未找到可收藏的梦境漂流瓶' }
  }
  target = { ...target, savedToJournal: true, savedAt: ts }
  const updated = all.some((x) => x.id === target.id)
    ? all.map((x) => (x.id === target.id ? target : x))
    : all.concat([target])
  if (isSamePath(bottlePath, dataPath('brain', 'dream-bottles.jsonl'))) {
    try { appendJournalDb('dream-bottle', target) } catch (err) { swallow('dream-bottle:db-update', err) }
  }
  writeBottleAtomic(bottlePath, updated.slice(-60))

  const entry = {
    id: `jrn_${target.id}`,
    at: ts,
    platform: 'dream',
    scope: 'owner',
    summary: sanitizeNoLayerToken(`【梦境漂流瓶 · ${target.title}】${target.prose}`),
    motifs: target.motifs,
    svgCard: target.svg,
  }
  if (isSamePath(journalPath, dataPath('brain', 'dream-journal.jsonl'))) {
    try { appendJournalDb('dream', entry) } catch (err) { swallow('dream-bottle:db-journal', err) }
  }
  const jRows = readJsonl(journalPath).filter((x) => x && x.id && x.id !== entry.id)
  writeBottleAtomic(journalPath, jRows.concat([entry]).slice(-120))
  return { ok: true, bottle: target, journalEntry: entry }
}
