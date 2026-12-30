import { useCallback, useEffect, useMemo, useRef, useState } from '../lib/react.js'
import { API, api, apiAudio } from '../lib/api.js'
import {
  createDuplexVoiceSession,
  createHydroSynth,
  createMicRecorder,
  createVoicePlayer,
} from '../lib/audio.js'
import { fetchWorldCore, fetchWorldFull, patchStore, retainPresenceMonitor, retainSse, useStore } from '../lib/store.js'
import { navigateToPanel, prefersReducedMotion, stageIsDark, unrefTimer } from '../lib/utils.js'
import { createSanctuaryEngine } from './AmbientCanvas.js'
import {
  STAGE_DEMO_NOTICE,
  deriveStageModel, guardStageDemo, stageDemoWorld,
  stageIsEditableTarget, stageSimulateInteract,
} from './stageData.js'

export const DOCK_PILLS = [
  { kind: 'pet', key: '1', label: '摸头', minLevel: 1 },
  { kind: 'feed', key: '2', label: '添白饭', minLevel: 1 },
  { kind: 'poke', key: '3', label: '戳戳', minLevel: 3 },
  { kind: 'praise', key: '4', label: '夸夸', minLevel: 3 },
  { kind: 'goodnight', key: '5', label: '晚安', minLevel: 3 },
]

export const APPEARANCE_MODES = [
  { id: 'plush', label: '女仆立绘' },
  { id: 'portrait', label: '自定义立绘' },
  { id: 'live2d', label: 'Live2D' },
]

/**
 * T03：羁绊渐进解锁判定纯函数。
 * 若后端显式返回了 behaviorPolicy.bond.unlockedActions，严格按其判定；
 * 若旧测试夹具未带 behaviorPolicy，则按 bond.level 推导（Lv.3 默认解锁全部五项陪伴动作）。
 */
export function isDockActionUnlocked(kind, policy = null, bondLevel = 3) {
  const list = policy?.bond?.unlockedActions
  if (Array.isArray(list) && list.length > 0) {
    return list.includes(kind)
  }
  const pill = DOCK_PILLS.find((p) => p.kind === kind)
  if (!pill) return bondLevel >= 6
  return Number(bondLevel || 1) >= pill.minLevel
}

export function useStageController() {
  const storeSnap = useStore((s) => s)
  const [demo, setDemo] = useState(false)
  const [demoSnap, setDemoSnap] = useState(() => stageDemoWorld())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [toast, setToast] = useState('')
  const [speech, setSpeech] = useState(null)
  const [holdEmotion, setHoldEmotion] = useState('')
  const [previewEmotion, setPreviewEmotion] = useState('')
  const [appearance, setAppearance] = useState('plush')
  const [audioOn, setAudioOn] = useState(false)
  const [voiceSpeakOn, setVoiceSpeakOn] = useState(true)
  const [zen, setZen] = useState(false)
  const [chatOpen, setChatOpen] = useState(true)
  const [recording, setRecording] = useState(false)
  const [duplexOn, setDuplexOn] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [mouthOpen, setMouthOpen] = useState(0)
  const [viseme, setViseme] = useState('rest')
  const [fedPulse, setFedPulse] = useState(false)
  const [levelUpBanner, setLevelUpBanner] = useState('')
  const [tuneOpen, setTuneOpen] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [parasiteOpen, setParasiteOpen] = useState(false)
  const [dreamOpen, setDreamOpen] = useState(false)
  const [hatchDismissed, setHatchDismissed] = useState(false)
  const [drawer, setDrawer] = useState(null)
  const [wardOpen, setWardOpen] = useState(false)
  const [workOpen, setWorkOpen] = useState(false)
  const [cmdOpen, setCmdOpen] = useState(false)
  const [gateOpen, setGateOpen] = useState(false)
  const [traceOpen, setTraceOpen] = useState(false)
  const [traceId, setTraceId] = useState('')
  const [outboxOpen, setOutboxOpen] = useState(false)

  const canvasRef = useRef(null)
  const engRef = useRef(null)
  const synthRef = useRef(null)
  const playerRef = useRef(null)
  const micRef = useRef(null)
  const duplexRef = useRef(null)
  const inputRef = useRef(null)
  const submitVoiceWavRef = useRef(null)
  const holdTimer = useRef(0)
  const toastTimer = useRef(0)

  const flash = useCallback((msg) => {
    setToast(String(msg || ''))
    clearTimeout(toastTimer.current)
    toastTimer.current = unrefTimer(setTimeout(() => setToast(''), 2800))
  }, [])

  // 首屏极速加载 /world?view=core + 复用跨槽位单例 SSE
  useEffect(() => {
    patchStore({ activePanel: 'feiyu-world' })
    let alive = true
    const releaseSse = retainSse()
    fetchWorldCore(false).catch((e) => {
      if (alive) setError('无法读取栖境：' + ((e && e.message) || e))
    })
    return () => {
      alive = false
      patchStore({ activePanel: '' })
      releaseSse()
    }
  }, [])

  // 接住从记忆星海跳来“拉去世界聊”的上下文提示
  useEffect(() => {
    if (storeSnap.pendingChatPrompt && inputRef.current) {
      inputRef.current.value = storeSnap.pendingChatPrompt
      try { inputRef.current.focus() } catch {}
      patchStore({ pendingChatPrompt: '' })
    }
  }, [storeSnap.pendingChatPrompt])

  // 按需唤醒 Canvas 引擎（静置 0 rAF！）+ 音频工具生命周期
  useEffect(() => {
    synthRef.current = createHydroSynth()
    playerRef.current = createVoicePlayer()
    micRef.current = createMicRecorder()
    const cv = canvasRef.current
    if (cv) {
      const eng = createSanctuaryEngine(cv, { dark: stageIsDark(), reduced: prefersReducedMotion() })
      engRef.current = eng
      if (eng) {
        const fit = () => {
          const p = cv.parentElement
          if (p) eng.resize(p.clientWidth || 1100, p.clientHeight || 720, window.devicePixelRatio || 1)
        }
        fit()
        let ro = null
        if (typeof ResizeObserver === 'function' && cv.parentElement) {
          ro = new ResizeObserver(fit)
          ro.observe(cv.parentElement)
        }
        return () => {
          ro && ro.disconnect()
          eng.destroy()
          engRef.current = null
          clearTimeout(holdTimer.current)
          clearTimeout(toastTimer.current)
          void micRef.current?.stop?.()
          duplexRef.current?.stop?.()
          synthRef.current?.destroy()
          playerRef.current?.destroy()
        }
      }
    }
    return () => {
      clearTimeout(holdTimer.current)
      clearTimeout(toastTimer.current)
      void micRef.current?.stop?.()
      duplexRef.current?.stop?.()
      synthRef.current?.destroy()
      playerRef.current?.destroy()
    }
  }, [])

  const rawWorld = demo
    ? demoSnap
    : (storeSnap.worldFull ? Object.assign({}, storeSnap.worldFull, storeSnap.worldCore || {}) : (storeSnap.worldCore || null))
  const model = useMemo(() => deriveStageModel(rawWorld, rawWorld?.at || Date.now()), [rawWorld])
  const activeEmotion = previewEmotion || holdEmotion || model.mood.emotion
  const chatList = demo ? (demoSnap.chatHistory || []) : (storeSnap.chatHistory || [])
  const link = demo ? 'demo' : storeSnap.link
  const telemetry = rawWorld?.telemetry || null
  const envMood = telemetry?.envMood || 'serene'

  useEffect(() => {
    engRef.current?.setEmotion(activeEmotion)
  }, [activeEmotion])

  useEffect(() => {
    engRef.current?.setEnvMood?.(envMood)
  }, [envMood])

  // T12：复用跨面板单例活跃监测器，并在演示态同步暂停真实 presence-report 上报
  useEffect(() => {
    patchStore({ demoMode: demo })
    return () => { if (demo) patchStore({ demoMode: false }) }
  }, [demo])

  useEffect(() => {
    if (demo) return undefined
    return retainPresenceMonitor()
  }, [demo])

  // T06：浏览器原生朗读 + 双频带五元音口型实时驱动（onViseme ~30fps）
  const speakText = useCallback(async (text, emo) => {
    if (!text || demo || !playerRef.current?.supported()) return
    try {
      const { buffer } = await apiAudio('/voice/speak', { text, emotion: emo || activeEmotion })
      await playerRef.current.playWav(buffer, {
        onStart: () => setSpeaking(true),
        onLevel: (lvl) => setMouthOpen(lvl),
        onViseme: ({ level, viseme: v }) => {
          setMouthOpen(level)
          setViseme(v || 'rest')
        },
        onEnd: () => { setSpeaking(false); setMouthOpen(0); setViseme('rest') },
      })
    } catch {
      setSpeaking(false); setMouthOpen(0); setViseme('rest')
    }
  }, [demo, activeEmotion])

  const triggerHoldEmotion = (emo) => {
    setHoldEmotion(emo)
    clearTimeout(holdTimer.current)
    holdTimer.current = unrefTimer(setTimeout(() => setHoldEmotion(''), 4200))
  }

  const interact = useCallback(async (action, payload = {}) => {
    if (demo) {
      const sim = stageSimulateInteract(demoSnap, action, payload)
      setDemoSnap(sim.next)
      const r = sim.response
      triggerHoldEmotion(r.emotion)
      setSpeech({ id: Date.now(), emotion: r.emotion, reply: r.reply, thinking: r.thinking || '', delta: r.delta, source: 'demo' })
      engRef.current?.burst(r.fx)
      if (action === 'feed') { setFedPulse(true); unrefTimer(setTimeout(() => setFedPulse(false), 3200)) }
      if (action === 'whisper' && payload.text) {
        setDemoSnap((prev) => Object.assign({}, prev, {
          chatHistory: (prev.chatHistory || []).concat([
            { id: 'du-' + Date.now(), role: 'user', text: payload.text, at: Date.now() },
            { id: 'da-' + Date.now(), role: 'assistant', text: r.reply, thinking: r.thinking, emotion: r.emotion, at: Date.now() },
          ]).slice(-16),
        }))
      }
      flash(STAGE_DEMO_NOTICE)
      return r
    }

    const curPolicy = rawWorld?.behaviorPolicy || null
    if (DOCK_PILLS.some((p) => p.kind === action) && !isDockActionUnlocked(action, curPolicy, model.bond.level)) {
      const pill = DOCK_PILLS.find((p) => p.kind === action)
      flash(`🔒 「${pill?.label || action}」将在羁绊 Lv.${pill?.minLevel || 2} 解锁，先摸摸头或陪她聊聊升升温吧～`)
      return null
    }

    setBusy(action)
    if (action === 'whisper') {
      patchStore({ thinkingStream: '', replyStream: '' })
      if (payload.text) {
        patchStore((s) => ({
          chatHistory: (s.chatHistory || []).concat([{ id: 'u-' + Date.now(), role: 'user', text: payload.text, at: Date.now() }]).slice(-24),
        }))
      }
    }
    try {
      const r = await api('/interact', { method: 'POST', body: JSON.stringify(Object.assign({ action }, payload)) })
      triggerHoldEmotion(r.emotion)
      setSpeech({
        id: Date.now(),
        emotion: r.emotion,
        reply: r.reply,
        thinking: r.thinking || '',
        delta: r.delta,
        source: r.source || 'llm',
        fallbackReason: r.fallbackReason || '',
      })
      engRef.current?.burst(r.levelUp ? 'levelup' : r.fx)
      if (r.levelUp) {
        synthRef.current?.chime(5)
        const banner = `🎉 羁绊升至 Lv.${r.bond?.level || (model.bond.level + 1)}！解锁了新的亲密互动特权`
        setLevelUpBanner(banner)
        unrefTimer(setTimeout(() => setLevelUpBanner(''), 5200))
      } else if (action === 'pet') synthRef.current?.chime(payload.combo || 1)
      else if (action === 'feed') {
        synthRef.current?.pop()
        setFedPulse(true)
        unrefTimer(setTimeout(() => setFedPulse(false), 3200))
      } else synthRef.current?.droplet()

      if (action === 'whisper') {
        patchStore((s) => ({
          thinkingStream: '',
          replyStream: '',
          chatHistory: (s.chatHistory || []).concat([{
            id: (r.turnId || Date.now()) + '-a',
            role: 'assistant',
            text: r.reply,
            thinking: r.thinking || '',
            emotion: r.emotion,
            source: r.source || 'llm',
            fallbackReason: r.fallbackReason || '',
            at: r.at || Date.now(),
          }]).slice(-24),
        }))
        if (voiceSpeakOn && r.reply) void speakText(r.reply, r.emotion)
      }
      return r
    } catch (e) {
      flash('互动失败：' + ((e && e.message) || e))
      return null
    } finally {
      setBusy('')
    }
  }, [demo, demoSnap, rawWorld, model.bond.level, voiceSpeakOn, speakText, flash])

  const openDrawer = useCallback((nextDrawer) => {
    setDrawer(nextDrawer)
    setWardOpen(false); setWorkOpen(false); setTuneOpen(false)
    if (!demo && (nextDrawer?.type === 'reader' || nextDrawer?.type === 'doctor')) {
      fetchWorldFull(false).catch(() => {})
    }
  }, [demo])

  const submitVoiceWav = useCallback(async (wavOrPacket, prosodyMeta = {}) => {
    const isPacket = wavOrPacket && typeof wavOrPacket === 'object' && wavOrPacket.wav && !(wavOrPacket instanceof Uint8Array)
    const wavBytes = isPacket ? wavOrPacket.wav : wavOrPacket
    const meta = isPacket ? wavOrPacket : (prosodyMeta && typeof prosodyMeta === 'object' ? prosodyMeta : {})
    const pTag = meta?.prosody || (typeof wavBytes?.prosody === 'string' ? wavBytes.prosody : wavBytes?.prosody?.prosody) || 'normal'
    const durMs = meta?.durationMs || (typeof wavBytes?.durationMs === 'number' ? wavBytes.durationMs : wavBytes?.prosody?.durationMs) || 0
    const r = await fetch(API + '/voice/listen', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'content-type': 'audio/wav',
        'X-Feiyu-Prosody': String(pTag),
        'X-Feiyu-Duration-Ms': String(Math.round(durMs)),
      },
      body: wavBytes,
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.ok || !j.text) {
      if (!duplexOn) flash('未听清或语音识别未就绪：' + (j.error || '无文本'))
      return
    }
    await interact('whisper', { text: j.text, prosody: j.prosody || pTag })
  }, [duplexOn, interact, flash])
  submitVoiceWavRef.current = submitVoiceWav

  const toggleMic = async () => {
    if (demo) { flash(STAGE_DEMO_NOTICE); return }
    const mic = micRef.current
    if (!mic || !mic.supported()) { flash('当前浏览器不支持麦克风录音'); return }
    if (recording) {
      setRecording(false)
      setBusy('listen')
      try {
        const wav = await mic.stop()
        if (!wav || wav.byteLength < 1000) { flash('录音太短，请按久一点再说话'); return }
        await submitVoiceWav(wav, {
          prosody: typeof wav.prosody === 'string' ? wav.prosody : wav.prosody?.prosody,
          durationMs: wav.durationMs || wav.prosody?.durationMs || 0,
        })
      } catch (e) {
        flash('语音识别失败：' + ((e && e.message) || e))
      } finally {
        setBusy('')
      }
    } else {
      playerRef.current?.stop?.()
      setSpeaking(false); setViseme('rest')
      try {
        await mic.start()
        setRecording(true)
        flash('正在聆听… 再次点击麦克风发送')
      } catch (e) {
        flash('无法打开麦克风：' + ((e && e.message) || e))
      }
    }
  }

  // T07：桌面端免按键 VAD 全双工语聊（含 Barge-in 硬打断与叹气声学情绪感知）
  const toggleDuplex = async () => {
    if (demo) { flash(STAGE_DEMO_NOTICE); return }
    if (duplexOn) {
      duplexRef.current?.stop?.()
      duplexRef.current = null
      setDuplexOn(false)
      flash('已关闭免按键全双工语聊')
      return
    }
    const sess = createDuplexVoiceSession({
      isOutputPlaying: () => Boolean(playerRef.current?.isPlaying?.()),
      onSpeechStart: () => {
        playerRef.current?.stop?.()
        setSpeaking(false)
        setMouthOpen(0)
        setViseme('rest')
      },
      onUtteranceWav: (packet, maybeMeta) => {
        const fn = submitVoiceWavRef.current || submitVoiceWav
        void fn(packet, maybeMeta)
      },
    })
    if (!sess.supported()) {
      flash('当前环境不支持免按键全双工麦克风流')
      return
    }
    try {
      await sess.start()
      duplexRef.current = sess
      setDuplexOn(true)
      flash('🎙️ 已开启免按键全双工语聊：直接开口即可随时打断并对话')
    } catch (e) {
      flash('开启全双工语聊失败：' + ((e && e.message) || e))
    }
  }

  const sendWhisper = () => {
    const el = inputRef.current
    const text = el ? el.value.trim() : ''
    if (!text) return
    el.value = ''
    void interact('whisper', { text })
  }

  const applyGuardMode = async (mode) => {
    const guard = guardStageDemo(demo)
    if (guard && guard.blocked) { flash(guard.message); return }
    if (mode === 'live' || mode === false) { setGateOpen(true); return }
    const nextMode = mode === 'staging' ? 'staging' : 'dryRun'
    try {
      await api('/config', { method: 'POST', body: JSON.stringify({ guard: { mode: nextMode, dryRun: nextMode === 'dryRun' } }) })
      await fetchWorldCore(true)
      flash(nextMode === 'staging' ? '已切为审稿模式（外发进入 Outbox）' : '已切回演练模式（所有外发仅演练）')
    } catch (e) { flash('切换失败：' + ((e && e.message) || e)) }
  }

  const confirmGoLive = async () => {
    const guard = guardStageDemo(demo)
    if (guard && guard.blocked) { setGateOpen(false); flash(guard.message); return }
    setGateOpen(false)
    setBusy('gate')
    try {
      await api('/config', { method: 'POST', body: JSON.stringify({ guard: { mode: 'live', dryRun: false } }) })
      await fetchWorldCore(true)
      flash('已切为真发模式')
    } catch (e) { flash('切换失败：' + ((e && e.message) || e)) }
    finally { setBusy('') }
  }

  const triggerHandoff = async () => {
    const guard = guardStageDemo(demo)
    if (guard && guard.blocked) { flash(guard.message); return }
    try {
      const r = await api('/handoff/trigger', { method: 'POST', body: JSON.stringify({ direction: 'desktop_to_esp32', contextTurns: 4 }) })
      if (r && r.ok) flash(r.delivered ? '已甩到小智 ESP32 续播语音' : `小智离线（${r.fallbackReason || 'offline'}），保留桌面端`)
    } catch (e) { flash('接力失败：' + ((e && e.message) || e)) }
  }

  const recallFromEsp32 = async () => {
    patchStore({ swumToEsp32: false })
    if (!demo) {
      await api('/esp32/presence-report', {
        method: 'POST',
        body: JSON.stringify({ desktopActive: true, desktopIdleSec: 0, reason: 'manual_recall' }),
      }).catch(() => {})
    }
    flash('🐋 大肥鱼已游回桌面主舞台')
  }

  const togglePlatform = async (id, enabled) => {
    const guard = guardStageDemo(demo)
    if (guard && guard.blocked) { flash(guard.message); return }
    setBusy('plat-' + id)
    try {
      await api('/platforms', { method: 'POST', body: JSON.stringify({ key: id, on: enabled }) })
      await fetchWorldFull(true)
      flash(id + (enabled ? ' 已开启' : ' 已关闭'))
    } catch (e) { flash('操作失败：' + ((e && e.message) || e)) }
    finally { setBusy('') }
  }

  const fixDoctor = async (id) => {
    const guard = guardStageDemo(demo)
    if (guard && guard.blocked) { flash(guard.message); return }
    setBusy('fix-' + id)
    try {
      await api('/doctor/fix', { method: 'POST', body: JSON.stringify({ id }) })
      await fetchWorldFull(true)
      flash('已触发修复并重新探测')
    } catch (e) { flash('修复失败：' + ((e && e.message) || e)) }
    finally { setBusy('') }
  }

  const runWorkAction = async (kind, opts = {}) => {
    const guard = guardStageDemo(demo)
    if (guard && guard.blocked) { flash(guard.message); return }
    setBusy(kind)
    try {
      const pathMap = {
        'bili-watch': '/bili-watch',
        'douyin-watch': '/watch',
        'forage-now': '/brain/forage',
        sing: '/sing',
        report: '/report',
        review: '/review',
      }
      const r = await api(pathMap[kind] || ('/' + kind), { method: 'POST', body: JSON.stringify(opts) })
      flash(r.note || '已开始执行')
      setWorkOpen(false)
    } catch (e) { flash('执行失败：' + ((e && e.message) || e)) }
    finally { setBusy('') }
  }

  // 全局快捷键：Ctrl+K / 1-5 / E / F / / / Esc 分层关闭
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
        e.preventDefault?.(); setCmdOpen((v) => !v); return
      }
      if (e.key === 'Escape') {
        if (cmdOpen) { setCmdOpen(false); return }
        if (gateOpen) { setGateOpen(false); return }
        if (dreamOpen) { setDreamOpen(false); return }
        if (shareOpen) { setShareOpen(false); return }
        if (traceOpen) { setTraceOpen(false); return }
        if (outboxOpen) { setOutboxOpen(false); return }
        if (tuneOpen) { setTuneOpen(false); return }
        if (wardOpen) { setWardOpen(false); return }
        if (workOpen) { setWorkOpen(false); return }
        if (drawer) { setDrawer(null); return }
        if (zen) { setZen(false); return }
        return
      }
      if (stageIsEditableTarget(e.target)) return
      if (e.key === '/') { e.preventDefault?.(); inputRef.current?.focus?.(); return }
      if (e.key === 'e' || e.key === 'E') { setWardOpen((v) => !v); return }
      if (e.key === 'f' || e.key === 'F') {
        setZen((v) => {
          const next = !v
          if (next) { setTraceOpen(false); setOutboxOpen(false); setTuneOpen(false) }
          return next
        })
        return
      }
      const idx = ['1', '2', '3', '4', '5'].indexOf(e.key)
      if (idx >= 0) void interact(DOCK_PILLS[idx].kind)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cmdOpen, gateOpen, dreamOpen, shareOpen, traceOpen, outboxOpen, tuneOpen, wardOpen, workOpen, drawer, zen, interact])

  const cycleAppearance = () => {
    const idx = APPEARANCE_MODES.findIndex((m) => m.id === appearance)
    const next = APPEARANCE_MODES[(idx + 1) % APPEARANCE_MODES.length]
    setAppearance(next.id)
    flash('已切换外观：' + next.label)
  }

  const prefillWhisper = (txt) => {
    if (inputRef.current) {
      inputRef.current.value = txt
      try { inputRef.current.focus() } catch {}
    }
  }

  const toggleWaterSfx = () => {
    const v = !audioOn
    setAudioOn(v)
    synthRef.current?.setEnabled(v)
  }

  const cmdItems = [
    { id: 'pet', label: '摸摸大肥鱼的头', group: '互动', keywords: 'pet 摸头', run: () => interact('pet') },
    { id: 'feed', label: '添一碗热白饭（喂食）', group: '互动', keywords: 'feed 白饭 喂鱼干 饭钱', run: () => interact('feed') },
    { id: 'dream', label: '打捞昨夜梦境漂流瓶', group: '记忆', keywords: 'dream bottle 梦境 漂流瓶', run: () => setDreamOpen(true) },
    { id: 'screen', label: '开启多模态屏幕共赏 / 同屏陪看', group: '共生', keywords: 'screen vision 屏幕共赏 陪看', run: () => setShareOpen(true) },
    { id: 'parasite', label: '弹出破壁置顶伴随桌宠小窗', group: '共生', keywords: 'pip parasite 浮窗 桌宠', run: () => setParasiteOpen(true) },
    { id: 'duplex', label: duplexOn ? '关闭免按键全双工语聊' : '开启免按键全双工语聊', group: '声音', keywords: 'duplex vad 语音 全双工', run: toggleDuplex },
    { id: 'ward', label: '打开 21 表情衣橱', group: '外观', keywords: 'emotion 表情', run: () => setWardOpen(true) },
    { id: 'look', label: '切换外观模式（女仆立绘 / 自定义立绘 / Live2D）', group: '外观', keywords: 'appearance live2d portrait maid 女仆', run: cycleAppearance },
    { id: 'zen', label: zen ? '退出禅模式 (F)' : '进入禅模式 (F)', group: '外观', keywords: 'zen 禅模式 专注', run: () => setZen((v) => !v) },
    { id: 'sfx', label: audioOn ? '关闭水声氛围音效' : '开启水声氛围音效', group: '声音', keywords: 'water sfx 水声', run: toggleWaterSfx },
    { id: 'demo', label: demo ? '退出演示态' : '开启演示态预览', group: '预览', keywords: 'demo 演示', run: () => setDemo((v) => !v) },
    { id: 'trace', label: '打开大脑神经追踪器 (Recall Trace)', group: '记忆', keywords: 'recall trace 记忆追踪', run: () => { setTraceId(storeSnap.lastRecallTrace?.id || ''); setTraceOpen(true) } },
    { id: 'outbox', label: '打开 Staging 外发审稿台', group: '安全', keywords: 'outbox staging 审稿', run: () => setOutboxOpen(true) },
    { id: 'handoff', label: '甩到小智 ESP32 续播 (Handoff)', group: '硬件', keywords: 'handoff esp32 接力', run: triggerHandoff },
    { id: 'reader', label: '打开手账与生物钟', group: '生活', keywords: 'diary clock 手账 生物钟', run: () => openDrawer({ type: 'reader' }) },
    { id: 'esp32', label: '查看小智 ESP32 语音舱与延迟瀑布', group: '硬件', keywords: 'esp32 voice 语音', run: () => openDrawer({ type: 'channel', id: 'esp32' }) },
    { id: 'mem', label: '前往「大肥鱼 · 记忆」星海', group: '跳转', keywords: 'memory 记忆', run: () => navigateToPanel('feiyu-memory') },
    { id: 'live', label: model.stats.dryRun ? '切换为真发模式…' : '切回演练模式', group: '安全', danger: model.stats.dryRun, keywords: 'dryrun live 真发', run: () => applyGuardMode(model.stats.dryRun ? 'live' : 'dryRun') },
  ]

  const liveThinking = storeSnap.thinkingStream || (speech && speech.thinking) || ''
  const liveReply = storeSnap.replyStream || (speech && speech.reply) || ''
  const liveFallback = !storeSnap.replyStream && speech && speech.source === 'offline_fallback'
  const curLook = APPEARANCE_MODES.find((m) => m.id === appearance) || APPEARANCE_MODES[0]
  const policy = rawWorld?.behaviorPolicy || null
  const stageGuardMode = rawWorld?.guardMode || (model.stats.dryRun ? 'dryRun' : 'live')
  const showHatching = !demo && !hatchDismissed && rawWorld && rawWorld.ownerConfigured === false && Number(rawWorld.bond?.xp || 0) === 0
  const riceSub = policy?.rice?.label
    ? `${policy.rice.label} · ${model.ledger.hasData ? `${model.ledger.riceBowls}碗` : `饥饿${model.mood.hunger}%`}`
    : (model.ledger.hasData
      ? `${model.ledger.riceBowls} 碗 · ${(model.ledger.tokensToday / 1000).toFixed(1)}k tok`
      : `饥饿 ${model.mood.hunger}% · 点我添饭`)

  return {
    storeSnap, demo, setDemo, error, setError, busy, toast,
    speech, setSpeech, previewEmotion, setPreviewEmotion, appearance,
    audioOn, voiceSpeakOn, setVoiceSpeakOn, zen, setZen,
    chatOpen, setChatOpen, recording, duplexOn, speaking, mouthOpen, viseme,
    fedPulse, levelUpBanner, tuneOpen, setTuneOpen, shareOpen, setShareOpen,
    parasiteOpen, setParasiteOpen, dreamOpen, setDreamOpen,
    setHatchDismissed, drawer, setDrawer, wardOpen, setWardOpen,
    workOpen, setWorkOpen, cmdOpen, setCmdOpen, gateOpen, setGateOpen,
    traceOpen, setTraceOpen, traceId, setTraceId, outboxOpen, setOutboxOpen,
    canvasRef, engRef, synthRef, inputRef,
    model, activeEmotion, chatList, link, telemetry, envMood,
    liveThinking, liveReply, liveFallback, curLook, policy,
    stageGuardMode, showHatching, riceSub, cmdItems,
    flash, triggerHoldEmotion, speakText, interact, openDrawer,
    toggleMic, toggleDuplex, sendWhisper, applyGuardMode, confirmGoLive,
    recallFromEsp32, togglePlatform, fixDoctor, runWorkAction,
    cycleAppearance, prefillWhisper, toggleWaterSfx,
  }
}
