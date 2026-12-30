// 活体栖境状态计算与持久化层（从 lib/routes/world.js 拆出）：
//   · mood / bond 统一收编进 node:sqlite（feiyu-state.sqlite，首次读取自动迁移历史 mood.json / bond.json）
//   · 今日白饭账本（ledger-usage.json）、昼夜时钟相态、情绪推导、ESP32 语音态推导、下一次唤醒推算
import fs from 'node:fs'
import { dataPath } from '../core/lib/paths.mjs'
import { costOf } from '../core/lib/ledger.mjs'
import { EMOTION_SET } from './world-avatar.js'
import { readKvState, writeKvState } from '../core/infra/state-db.js'

export const VOICE_TO_AVATAR_EMOTION = Object.freeze({
  calm: 'neutral',
  happy: 'happy',
  coquettish: 'loving',
  wronged: 'sad',
  angry: 'angry',
  sleepy: 'sleepy',
  shy: 'embarrassed',
  tender: 'relaxed',
  surprise: 'surprised',
})

export const BOND_XP = Object.freeze({
  pet: 4,
  feed: 6,
  poke: 2,
  praise: 5,
  whisper: 8,
  goodnight: 4,
  focus: 3,
  emotion: 1,
})

export const HUNGRY_HOURS = [11, 12, 17, 18]
// 约 8000 tokens ≈ 1 碗白饭（仅用于可爱具象化展示，精确 token 与估值同步透出）
export const TOKENS_PER_RICE_BOWL = 8000

export function readJsonSafe(file, fallback) {
  try {
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    if (!raw.trim()) return fallback
    return JSON.parse(raw)
  } catch { return fallback }
}

export function readMoodState() {
  const j = readKvState('mood', null, { legacyFile: dataPath('mood.json') })
  return {
    value: Number.isFinite(Number(j?.value)) ? Math.round(Number(j.value)) : 62,
    hunger: Number.isFinite(Number(j?.hunger)) ? Math.round(Number(j.hunger)) : 0,
    updatedAt: j?.updatedAt ?? null,
    day: String(j?.day || ''),
  }
}

export function writeMoodState(next) {
  const st = {
    value: Math.max(0, Math.min(100, Math.round(Number(next.value) || 0))),
    hunger: Math.max(0, Math.min(100, Math.round(Number(next.hunger) || 0))),
    updatedAt: new Date().toISOString(),
    day: next.day || new Date().toLocaleDateString('sv-SE'),
  }
  try { writeKvState('mood', st) } catch {}
  return st
}

export function calcBondLevel(xp) {
  const n = Math.max(0, Math.round(Number(xp) || 0))
  return Math.floor(Math.sqrt(n / 25)) + 1
}

export function readBondState() {
  const j = readKvState('bond', null, { legacyFile: dataPath('bond.json') })
  const xp = Number.isFinite(Number(j?.xp)) ? Math.max(0, Math.round(Number(j.xp))) : 0
  const totalInteractions = Number.isFinite(Number(j?.totalInteractions)) ? Math.max(0, Math.round(Number(j.totalInteractions))) : 0
  const streakDays = Number.isFinite(Number(j?.streakDays)) ? Math.max(0, Math.round(Number(j.streakDays))) : 0
  const lastDay = typeof j?.lastDay === 'string' ? j.lastDay : ''
  return { xp, level: calcBondLevel(xp), totalInteractions, streakDays, lastDay }
}

export function writeBondState(next) {
  const xp = Math.max(0, Math.round(Number(next?.xp) || 0))
  const st = {
    xp,
    level: calcBondLevel(xp),
    totalInteractions: Math.max(0, Math.round(Number(next?.totalInteractions) || 0)),
    streakDays: Math.max(0, Math.round(Number(next?.streakDays) || 0)),
    lastDay: String(next?.lastDay || ''),
  }
  try { writeKvState('bond', st) } catch {}
  return st
}

export function bumpBond(action, now = new Date()) {
  const cur = readBondState()
  const gain = BOND_XP[action] || 1
  const today = now.toLocaleDateString('sv-SE')
  const yest = new Date(now.getTime() - 86_400_000).toLocaleDateString('sv-SE')
  let streakDays = cur.streakDays
  if (!cur.lastDay) streakDays = 1
  else if (cur.lastDay === today) streakDays = Math.max(1, cur.streakDays)
  else if (cur.lastDay === yest) streakDays = cur.streakDays + 1
  else streakDays = 1
  return writeBondState({
    xp: cur.xp + gain,
    totalInteractions: cur.totalInteractions + 1,
    streakDays,
    lastDay: today,
  })
}

export function readLedgerToday(cfg, now = new Date()) {
  const today = now.toLocaleDateString('sv-SE')
  const cached = readJsonSafe(dataPath('cache', 'ledger-usage.json'), null)
  const days = Array.isArray(cached?.data?.days) ? cached.data.days : []
  const row = days.find((d) => String(d?.day || d?.date || '') === today) || null
  if (!row) {
    return { day: today, tokensToday: 0, estCostCny: 0, riceBowls: 0, hasData: false }
  }
  const u = row.mine || row.total || row
  const inp = Number(u?.input || 0)
  const cache = Number(u?.cache || 0)
  const out = Number(u?.output || 0)
  const tokensToday = Math.max(0, Math.round(inp + cache + out))
  const estCostCny = Math.round(costOf({ input: inp, cache, output: out }, cfg) * 10000) / 10000
  const riceBowls = Math.round((tokensToday / TOKENS_PER_RICE_BOWL) * 10) / 10
  return { day: today, tokensToday, estCostCny, riceBowls, hasData: true }
}

export function clockPhase(now = new Date()) {
  const h = now.getHours()
  if (h >= 6 && h < 10) return { key: 'dawn', label: '刚醒迷糊' }
  if (h >= 10 && h < 11) return { key: 'morning', label: '晨间清醒' }
  if (h >= 11 && h < 13) return { key: 'lunch', label: '午饭时刻' }
  if (h >= 13 && h < 17) return { key: 'afternoon', label: '午后日常' }
  if (h >= 17 && h < 20) return { key: 'dinner', label: '晚饭时刻' }
  if (h >= 20 && h < 24) return { key: 'night', label: '夜猫高能' }
  return { key: 'midnight', label: '深夜星海' }
}

export function deriveEmotion(moodSt, hour, focusAct, recentOverride) {
  if (recentOverride && recentOverride.emotion && EMOTION_SET.has(recentOverride.emotion) && (Date.now() - recentOverride.at) < 45_000) {
    return recentOverride.emotion
  }
  if (focusAct === 'rest') return 'relaxed'
  if (hour >= 1 && hour < 6) return 'sleepy'
  if (moodSt.hunger >= 68) return 'delicious'
  if (moodSt.value >= 84) return 'happy'
  if (moodSt.value >= 72) return 'winking'
  if (moodSt.value <= 28) return 'sad'
  if (moodSt.value <= 42) return 'sleepy'
  if (focusAct === 'bilibili' || focusAct === 'douyin' || focusAct === 'binge') return 'funny'
  if (focusAct === 'web') return 'thinking'
  return 'neutral'
}

export function deriveVoiceState(espSt, espHost) {
  if (typeof espHost?.presence === 'function') {
    try {
      const p = espHost.presence()
      if (p && p.phase) return p.phase
    } catch {}
  }
  const devs = Array.isArray(espSt?.devices) ? espSt.devices : []
  if (!devs.length) return 'idle'
  const rank = { speaking: 4, thinking: 3, listening: 2, connected: 1, idle: 0 }
  let best = 'idle'
  for (const d of devs) {
    const raw = String(d?.voiceState || d?.state || d?.status || '').trim().toLowerCase()
    const norm = raw === 'speaking' || raw === 'tts' || raw === 'playing' ? 'speaking'
      : (raw === 'thinking' || raw === 'recognizing' || raw === 'llm' || raw === 'processing' ? 'thinking'
        : (raw === 'listening' || raw === 'asr' || raw === 'recording' ? 'listening'
          : (raw === 'offline' || raw === 'disconnected' || raw === 'closed' || raw === 'error' ? 'idle'
            : (raw === 'online' || raw === 'connected' || raw === 'ready' || raw === 'idle' || !raw ? 'connected' : 'idle'))))
    if ((rank[norm] || 0) > (rank[best] || 0)) best = norm
  }
  return best
}

export function pickFrom(arr, seed) {
  if (!arr.length) return ''
  return arr[Math.abs(seed) % arr.length]
}

export function computeNextWake(plan, windows, nowMs) {
  const slots = Array.isArray(plan?.slots) ? plan.slots : (Array.isArray(plan?.wakes) ? plan.wakes : [])
  const upcoming = slots
    .map((s) => {
      if (typeof s === 'number') return { atMs: s, action: '生物钟唤醒', window: '' }
      const at = Number(s?.at || s?.atMs || Date.parse(String(s?.time || s?.iso || ''))) || 0
      return { atMs: at, action: String(s?.action || s?.kind || '生物钟唤醒'), window: String(s?.window || '') }
    })
    .filter((s) => s.atMs > nowMs)
    .sort((a, b) => a.atMs - b.atMs)
  if (upcoming.length) {
    const u = upcoming[0]
    const d = new Date(u.atMs)
    const pad = (n) => String(n).padStart(2, '0')
    return { atMs: u.atMs, atText: `${pad(d.getHours())}:${pad(d.getMinutes())}`, action: u.action, window: u.window }
  }
  const first = Array.isArray(windows) && windows[0]
  if (first && first.start) {
    return { atMs: 0, atText: String(first.start), action: '下个作息窗口', window: `${first.start}–${first.end || '24:00'}` }
  }
  return null
}
