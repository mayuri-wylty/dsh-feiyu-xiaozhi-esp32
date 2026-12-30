// 跨槽位全局共享 Store（世界 · 记忆 · 设置 · 全局伴随微件共享同一套热缓存与单例 SSE 连接）
// 切页 20 轮零重复 SSE 开关、零全量冷重拉；支持跨屏带上下文跳转、屏幕陪看句柄与 ESP32 空间游动状态同步。
import { useEffect, useState } from './react.js'
import { clientSwallow } from './swallow.js'
import { API, api } from './api.js'
import { unrefTimer } from './utils.js'

const initialState = () => ({
  // 世界热态缓存
  worldCore: null,
  worldAt: 0,
  worldFull: null,
  link: 'connecting',       // live | connecting | retry | poll | demo
  voiceState: 'idle',       // idle | connected | listening | thinking | speaking
  thinkingStream: '',       // DeepSeek 实时流式 CoT 思考链
  replyStream: '',          // 实时流式回复字幕
  chatHistory: [],          // 桌面近期对话流（跨切页保留）
  lastEventId: '',
  // 记忆缓存
  memoryGalaxy: null,
  memoryOverview: null,
  memoryAt: 0,
  // 设置启动聚合缓存
  settingsBoot: null,
  settingsAt: 0,
  // 跨屏意图（从记忆星海点“拉去世界聊”）
  pendingChatPrompt: '',
  // V2 / V3 SSE 实时状态（Outbox / Handoff / RecallTrace / AmbientTotem / CoWatch / SpatialHandoff）
  outboxPendingCount: 0,
  lastHandoff: null,
  lastRecallTrace: null,
  ambientFrame: null,
  cowatchActive: false,
  stopCowatch: null,
  swumToEsp32: false,
  spatialHandoff: null,
  activePanel: '',
  demoMode: false,
})

let state = initialState()
const listeners = new Set()

// 单例 SSE 管理
let sse = null
let sseUsers = 0
let sseRetryTimer = 0
let sseAttempt = 0
let sseCloseGrace = 0

// 跨槽位全局桌面活跃度监测单例（切离主舞台后依然持续追踪真实键鼠闲置时长，不因窗口后台化谎报 180s）
let presenceUsers = 0
let presenceTimer = 0
let presenceLastInputAt = Date.now()
let presenceDetach = null

function emit() {
  for (const fn of Array.from(listeners)) {
    try { fn(state) } catch (_swErr) { clientSwallow('store:1', _swErr) }
  }
}

export function getStore() {
  return state
}

export function patchStore(patch) {
  state = Object.assign({}, state, typeof patch === 'function' ? patch(state) : patch)
  emit()
}

function stopPresenceImmediate() {
  clearInterval(presenceTimer); presenceTimer = 0
  if (presenceDetach) {
    try { presenceDetach() } catch (_swErr) { clientSwallow('store:2', _swErr) }
    presenceDetach = null
  }
  presenceUsers = 0
  presenceLastInputAt = Date.now()
}

export function resetStore() {
  stopSseImmediate()
  stopPresenceImmediate()
  state = initialState()
  emit()
}

export function useStore(selector) {
  const pick = typeof selector === 'function' ? selector : (s) => s
  const [val, setVal] = useState(() => pick(state))
  useEffect(() => {
    const sync = (next) => setVal(pick(next))
    listeners.add(sync)
    sync(state)
    return () => { listeners.delete(sync) }
  }, [])
  return val
}

function stopSseImmediate() {
  clearTimeout(sseRetryTimer); sseRetryTimer = 0
  clearTimeout(sseCloseGrace); sseCloseGrace = 0
  if (sse) {
    try { sse.close() } catch (_swErr) { clientSwallow('store:3', _swErr) }
    sse = null
  }
}

function mergeDelta(base, delta) {
  const cur = base || {}
  const next = Object.assign({}, cur)
  if (delta.at) next.at = delta.at
  if (delta.mood) next.mood = Object.assign({}, cur.mood || {}, delta.mood)
  if (delta.bond) next.bond = delta.bond
  if (delta.ledger) next.ledger = delta.ledger
  if (delta.voiceState) next.voiceState = delta.voiceState
  if (delta.clock) next.clock = delta.clock
  if (delta.focus) next.focus = delta.focus
  if (delta.stats) next.stats = Object.assign({}, cur.stats || {}, delta.stats)
  if (delta.telemetry) next.telemetry = delta.telemetry
  if (delta.behaviorPolicy) next.behaviorPolicy = delta.behaviorPolicy
  if (typeof delta.ownerConfigured === 'boolean') next.ownerConfigured = delta.ownerConfigured
  if (delta.capabilities) next.capabilities = Object.assign({}, cur.capabilities || {}, delta.capabilities)
  return next
}

function applyCoreMerge(delta) {
  if (!delta || typeof delta !== 'object') return
  const nextCore = mergeDelta(state.worldCore, delta)
  const patch = {
    worldCore: nextCore,
    worldAt: Date.now(),
    voiceState: delta.voiceState || state.voiceState,
  }
  if (state.worldFull) patch.worldFull = mergeDelta(state.worldFull, delta)
  patchStore(patch)
}

function connectSse() {
  if (sse || sseUsers <= 0) return
  if (typeof EventSource === 'undefined') {
    patchStore({ link: 'poll' })
    return
  }
  try {
    const es = new EventSource(API + '/stream?v=2')
    sse = es
    patchStore({ link: sseAttempt > 0 ? 'retry' : 'connecting' })

    es.addEventListener('hello', (ev) => {
      sseAttempt = 0
      patchStore({ link: 'live' })
      try { applyCoreMerge(JSON.parse(ev.data)) } catch (_swErr) { clientSwallow('store:4', _swErr) }
    })
    es.addEventListener('heartbeat', (ev) => {
      patchStore({ link: 'live' })
      try { applyCoreMerge(JSON.parse(ev.data)) } catch (_swErr) { clientSwallow('store:5', _swErr) }
    })
    es.addEventListener('voice', (ev) => {
      try {
        const d = JSON.parse(ev.data)
        patchStore({ voiceState: d.voiceState || 'idle' })
      } catch (_swErr) { clientSwallow('store:6', _swErr) }
    })
    es.addEventListener('thinking_delta', (ev) => {
      try {
        const d = JSON.parse(ev.data)
        if (d && d.delta) patchStore((s) => ({ thinkingStream: (s.thinkingStream || '') + d.delta }))
      } catch (_swErr) { clientSwallow('store:7', _swErr) }
    })
    es.addEventListener('reply_delta', (ev) => {
      try {
        const d = JSON.parse(ev.data)
        if (d && d.sentence) patchStore((s) => ({ replyStream: (s.replyStream || '') + d.sentence }))
      } catch (_swErr) { clientSwallow('store:8', _swErr) }
    })
    es.addEventListener('interact', (ev) => {
      try {
        const d = JSON.parse(ev.data)
        const eid = d && d.event && d.event.id ? String(d.event.id) : ''
        if (eid && eid === state.lastEventId) return
        applyCoreMerge(d)
        const baseFeed = (state.worldFull && Array.isArray(state.worldFull.activityFeed) && state.worldFull.activityFeed)
          || (state.worldCore && Array.isArray(state.worldCore.activityFeed) && state.worldCore.activityFeed)
          || []
        const nextFeed = [d.event].filter(Boolean).concat(baseFeed).slice(0, 14)
        patchStore((s) => ({
          lastEventId: eid || s.lastEventId,
          thinkingStream: '',
          replyStream: '',
          worldCore: s.worldCore ? Object.assign({}, s.worldCore, { activityFeed: nextFeed }) : s.worldCore,
          worldFull: s.worldFull ? Object.assign({}, s.worldFull, { activityFeed: nextFeed }) : s.worldFull,
        }))
      } catch (_swErr) { clientSwallow('store:9', _swErr) }
    })
    es.addEventListener('vision:reply', (ev) => {
      try {
        const d = JSON.parse(ev.data)
        if (d && d.reply && !state.replyStream) {
          patchStore((s) => ({
            worldCore: s.worldCore && s.worldCore.mood && d.emotion
              ? Object.assign({}, s.worldCore, { mood: Object.assign({}, s.worldCore.mood, { emotion: d.emotion }) })
              : s.worldCore,
          }))
        }
      } catch (_swErr) { clientSwallow('store:10', _swErr) }
    })
    es.addEventListener('outbox:updated', (ev) => {
      try {
        const d = JSON.parse(ev.data)
        if (d && typeof d.pendingCount === 'number') patchStore({ outboxPendingCount: d.pendingCount })
      } catch (_swErr) { clientSwallow('store:11', _swErr) }
    })
    es.addEventListener('handoff:offer', (ev) => {
      try { patchStore({ lastHandoff: JSON.parse(ev.data) }) } catch (_swErr) { clientSwallow('store:12', _swErr) }
    })
    es.addEventListener('handoff:accepted', (ev) => {
      try {
        const d = JSON.parse(ev.data)
        patchStore((s) => ({ lastHandoff: Object.assign({}, s.lastHandoff || {}, d) }))
      } catch (_swErr) { clientSwallow('store:13', _swErr) }
    })
    es.addEventListener('spatial_handoff', (ev) => {
      try {
        const d = JSON.parse(ev.data)
        patchStore({
          spatialHandoff: d,
          swumToEsp32: Boolean(d?.swumToEsp32 ?? d?.activePlane === 'esp32'),
        })
      } catch (_swErr) { clientSwallow('store:14', _swErr) }
    })
    es.addEventListener('recall:trace', (ev) => {
      try { patchStore({ lastRecallTrace: JSON.parse(ev.data) }) } catch (_swErr) { clientSwallow('store:15', _swErr) }
    })
    es.addEventListener('ambient:state', (ev) => {
      try { patchStore({ ambientFrame: JSON.parse(ev.data) }) } catch (_swErr) { clientSwallow('store:16', _swErr) }
    })
    es.onerror = () => {
      if (sse !== es) return
      try { es.close() } catch (_swErr) { clientSwallow('store:17', _swErr) }
      sse = null
      if (sseUsers <= 0) return
      sseAttempt += 1
      patchStore({ link: 'retry' })
      const wait = Math.min(15000, 1500 * Math.pow(1.8, Math.min(sseAttempt, 5)))
      sseRetryTimer = unrefTimer(setTimeout(connectSse, wait))
    }
  } catch {
    patchStore({ link: 'poll' })
  }
}

export function retainSse() {
  clearTimeout(sseCloseGrace); sseCloseGrace = 0
  sseUsers += 1
  if (!sse && sseUsers > 0) connectSse()
  let released = false
  return () => {
    if (released) return
    released = true
    sseUsers = Math.max(0, sseUsers - 1)
    if (sseUsers === 0) {
      sseCloseGrace = unrefTimer(setTimeout(() => {
        if (sseUsers === 0) stopSseImmediate()
      }, 4000))
    }
  }
}

/**
 * 基于真实最近一次键鼠输入时间戳计算桌面闲置秒数（绝不因 document.visibilityState === 'hidden' 伪造 180s 闲置）。
 */
export function computeDesktopIdleSec(lastInputAt, now = Date.now()) {
  const base = Number.isFinite(Number(lastInputAt)) ? Number(lastInputAt) : now
  return Math.max(0, Math.floor((Number(now) - base) / 1000))
}

export function retainPresenceMonitor({ idleReportFloorSec = 60, intervalMs = 30_000 } = {}) {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return () => {}
  }
  if (presenceUsers === 0) {
    presenceLastInputAt = Date.now()
    const onActive = () => {
      const now = Date.now()
      const wasIdle = (now - presenceLastInputAt) >= 15_000
      presenceLastInputAt = now
      if (state.demoMode) return
      if (state.swumToEsp32 || wasIdle) {
        patchStore({ swumToEsp32: false })
        api('/esp32/presence-report', {
          method: 'POST',
          body: JSON.stringify({ desktopActive: true, desktopIdleSec: 0, reason: 'user_input' }),
        }).catch(() => {})
      }
    }
    let lastScrollStamp = 0
    const onPassiveActive = () => {
      const now = Date.now()
      if ((now - lastScrollStamp) < 1000) return
      lastScrollStamp = now
      onActive()
    }
    window.addEventListener('keydown', onActive)
    window.addEventListener('pointerdown', onActive)
    window.addEventListener('wheel', onPassiveActive)
    window.addEventListener('scroll', onPassiveActive)
    presenceDetach = () => {
      if (typeof window.removeEventListener === 'function') {
        window.removeEventListener('keydown', onActive)
        window.removeEventListener('pointerdown', onActive)
        window.removeEventListener('wheel', onPassiveActive)
        window.removeEventListener('scroll', onPassiveActive)
      }
    }
    presenceTimer = unrefTimer(setInterval(() => {
      if (state.demoMode) return
      const idleSec = computeDesktopIdleSec(presenceLastInputAt, Date.now())
      if (idleSec >= idleReportFloorSec) {
        api('/esp32/presence-report', {
          method: 'POST',
          body: JSON.stringify({ desktopIdleSec: idleSec }),
        }).catch(() => {})
      }
    }, intervalMs))
  }
  presenceUsers += 1
  let released = false
  return () => {
    if (released) return
    released = true
    presenceUsers = Math.max(0, presenceUsers - 1)
    if (presenceUsers === 0) stopPresenceImmediate()
  }
}

export async function fetchWorldCore(force) {
  if (!force && state.worldCore && (Date.now() - state.worldAt) < 8000) return state.worldCore
  try {
    const data = await api('/world?view=core')
    patchStore({
      worldCore: data,
      worldAt: Date.now(),
      voiceState: data.voiceState || 'idle',
      chatHistory: Array.isArray(data.chatHistory) && data.chatHistory.length ? data.chatHistory : state.chatHistory,
    })
    return data
  } catch (e) {
    if (e && e.status === 404) {
      const data = await api('/world')
      patchStore({ worldCore: data, worldFull: data, worldAt: Date.now(), voiceState: data.voiceState || 'idle' })
      return data
    }
    throw e
  }
}

export async function fetchWorldFull(force) {
  if (!force && state.worldFull && (Date.now() - state.worldAt) < 12000) return state.worldFull
  const data = await api('/world')
  patchStore({ worldFull: data, worldCore: data, worldAt: Date.now(), voiceState: data.voiceState || 'idle' })
  return data
}

export async function fetchSettingsBootstrap(force) {
  if (!force && state.settingsBoot && (Date.now() - state.settingsAt) < 10000) return state.settingsBoot
  try {
    const data = await api('/settings/bootstrap')
    patchStore({ settingsBoot: data, settingsAt: Date.now() })
    return data
  } catch (e) {
    if (e && (e.status === 404 || e.status === 405)) return null
    throw e
  }
}
