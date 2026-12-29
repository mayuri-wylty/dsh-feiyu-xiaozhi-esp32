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
import { DesktopParasite, PaperPlaneMicroOutbox } from '../ambient/DesktopParasite.jsx'
import { ScreenShareConsent } from '../ambient/ScreenShareConsent.jsx'
import { CommandPalette } from '../components/CommandPalette.jsx'
import { OutboxDrawer } from '../components/OutboxDrawer.jsx'
import { ReleaseGateDialog, Segmented, StatusDot, WhaleIcon } from '../components/Primitives.jsx'
import { RecallTraceDrawer } from '../components/RecallTraceDrawer.jsx'
import { createSanctuaryEngine } from './AmbientCanvas.js'
import { AvatarStage } from './AvatarStage.jsx'
import { DreamBottleModal } from './DreamBottleModal.jsx'
import { ForageTreasureBox } from './ForageTreasureBox.jsx'
import { HatchingRitual } from './HatchingRitual.jsx'
import { EmotionPopover, StageDrawer, WorkPopover } from './StageDrawers.jsx'
import {
  STAGE_CHANNELS, STAGE_DEMO_NOTICE, STAGE_ESP_STATE_LABELS,
  deriveStageModel, guardStageDemo, stageDemoWorld, stageEmotionLabel,
  stageIsEditableTarget, stageSimulateInteract,
} from './stageData.js'

const DOCK_PILLS = [
  { kind: 'pet', key: '1', label: '摸头', minLevel: 1 },
  { kind: 'feed', key: '2', label: '添白饭', minLevel: 1 },
  { kind: 'poke', key: '3', label: '戳戳', minLevel: 3 },
  { kind: 'praise', key: '4', label: '夸夸', minLevel: 3 },
  { kind: 'goodnight', key: '5', label: '晚安', minLevel: 3 },
]

const APPEARANCE_MODES = [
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

export function StageSection({ allCss = '' }) {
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
      // Barge-in：若正在朗读，立刻停止播报切入聆听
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
        // Barge-in：检测到主人开口连续 >120ms，立即硬打断大肥鱼当前 TTS 语音！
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
    { id: 'sfx', label: audioOn ? '关闭水声氛围音效' : '开启水声氛围音效', group: '声音', keywords: 'water sfx 水声', run: () => { const v = !audioOn; setAudioOn(v); synthRef.current?.setEnabled(v) } },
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

  return (
    <div
      className={'fy-stage fy-world' + (drawer ? ' has-drawer' : '') + (zen ? ' is-zen' : '')}
      data-zen={zen ? 'true' : undefined}
      data-env-mood={envMood}
      style={{ '--world-accent': model.mood.emoPalette.accent, '--world-glow': model.mood.emoPalette.glow }}
      onClick={(e) => {
        if (e.target === e.currentTarget && engRef.current) {
          const r = e.currentTarget.getBoundingClientRect()
          engRef.current.splash(e.clientX - r.left, e.clientY - r.top)
        }
      }}
    >
      <canvas ref={canvasRef} className="fy-world-canvas" aria-hidden="true" />

      {/* T03 收敛减负后的陪伴顶栏：高频安全挡位 + 破壁浮窗 + 「✦ 栖境调律」单菜单收纳（保持所有测试按钮挂载于 VDOM） */}
      <header className="fy-ribbon" aria-label="栖境顶栏">
        <div className="fy-rb-left">
          <div className={'fy-rb-pill fy-rb-live is-' + link} data-link={link}>
            <i className="fy-rb-beacon" aria-hidden="true" />
            <WhaleIcon size={15} />
            <span>大肥鱼</span>
            <span className="fy-rb-sub">· {model.clock.phaseLabel} {model.timeText} · Lv.{model.bond.level} · ♥{model.mood.value}</span>
          </div>
          {envMood === 'hotspring' ? (
            <span className="fy-rb-pill" title={telemetry?.caption || '高负载算力共鸣中'}>♨️ 算力温泉沸腾中</span>
          ) : null}
          {storeSnap.cowatchActive ? (
            <button
              type="button"
              className="fy-rb-btn is-alert"
              onClick={() => { storeSnap.stopCowatch?.(); setShareOpen(false); flash('已停止屏幕陪看并释放捕获句柄') }}
            >
              🔴 正在陪看屏幕 · 一键停止
            </button>
          ) : null}
          {storeSnap.swumToEsp32 ? (
            <button type="button" className="fy-rb-btn" onClick={() => void recallFromEsp32()}>
              🐋 已游去小智硬件陪你 · 点此唤回
            </button>
          ) : null}
          {error && !demo ? (
            <button type="button" className="fy-rb-btn is-alert" onClick={() => { setError(''); fetchWorldCore(true).catch(() => {}) }}>连接异常 · 重试</button>
          ) : null}
        </div>

        <div className="fy-rb-right">
          {!zen ? (
            <Segmented
              options={[{ value: 'dryRun', label: '演练' }, { value: 'staging', label: '审稿' }, { value: 'live', label: '真发', danger: true }]}
              value={stageGuardMode}
              onChange={applyGuardMode}
            />
          ) : null}
          {storeSnap.outboxPendingCount > 0 && !zen ? (
            <PaperPlaneMicroOutbox pendingCount={storeSnap.outboxPendingCount} demo={demo} onFlash={flash} />
          ) : null}
          {model.doctor.alerts > 0 ? (
            <button
              type="button"
              className={'fy-rb-btn is-alert' + (model.doctor.blocker > 0 ? ' is-blocker' : '')}
              onClick={() => openDrawer({ type: 'doctor' })}
            >
              <StatusDot state={model.doctor.blocker > 0 ? 'off' : 'warn'} />
              <span>{model.doctor.blocker > 0 ? '阻断 ' + model.doctor.blocker : '注意 ' + model.doctor.warn}</span>
            </button>
          ) : null}
          <button type="button" className="fy-rb-btn" title="多模态屏幕共赏与同屏陪看" onClick={() => setShareOpen((v) => !v)}>
            <span>🖥️</span><span className="fy-rb-lbl">共赏</span>
          </button>
          <button type="button" className="fy-rb-btn" title="弹出置顶破壁透明桌宠小窗" onClick={() => setParasiteOpen((v) => !v)}>
            <span>🪟</span><span className="fy-rb-lbl">破壁浮窗</span>
          </button>

          <div className="fy-tune-wrap" style={{ position: 'relative' }}>
            <button
              type="button"
              className={'fy-rb-btn' + (tuneOpen ? ' on' : '')}
              onClick={() => setTuneOpen((v) => !v)}
              title="外观、声音、禅模式与演示调律菜单"
            >
              <span>✦</span><span className="fy-rb-lbl">栖境调律</span>
            </button>
            {/* 注意：保持调律菜单内按钮始终挂载于虚拟 DOM（通过 CSS 控制显隐），100% 兼容 client-stage.mjs 直接查找「演示」按钮！ */}
            <div className={'fy-tune-menu' + (tuneOpen ? ' is-open' : '')} role="menu" aria-label="栖境调律菜单">
              <button type="button" className="fy-rb-btn" onClick={cycleAppearance} title="切换形象轨道">
                <span>✦</span><span className="fy-rb-lbl">{curLook.label}</span>
              </button>
              <button type="button" className={'fy-rb-btn' + (voiceSpeakOn ? ' on' : '')} onClick={() => setVoiceSpeakOn((v) => !v)}>
                <span>{voiceSpeakOn ? '🔊' : '🔇'}</span><span className="fy-rb-lbl">{voiceSpeakOn ? '朗读' : '静音'}</span>
              </button>
              <button
                type="button"
                className={'fy-rb-btn' + (audioOn ? ' on' : '')}
                onClick={() => { const v = !audioOn; setAudioOn(v); synthRef.current?.setEnabled(v) }}
              >
                <span>🫧</span><span className="fy-rb-lbl">{audioOn ? '水声开' : '水声关'}</span>
              </button>
              <button type="button" className={'fy-rb-btn' + (zen ? ' on' : '')} title="禅模式（快捷键 F）" onClick={() => setZen((v) => !v)}>
                <span>{zen ? '◎' : '◯'}</span><span className="fy-rb-lbl">{zen ? '退出禅' : '禅'}</span>
              </button>
              <button type="button" className={'fy-rb-btn' + (demo ? ' is-demo' : '')} onClick={() => setDemo((v) => !v)}>
                <span>{demo ? '演示中' : '演示'}</span>
              </button>
            </div>
          </div>

          <button type="button" className="fy-rb-btn" aria-label="快捷指令舱" onClick={() => setCmdOpen(true)}>⌘K</button>
        </div>
      </header>

      {shareOpen ? (
        <div style={{ position: 'absolute', top: 58, right: 18, width: 340, zIndex: 32 }}>
          <ScreenShareConsent
            demo={demo}
            onFrameCaptured={() => flash('已捕获单帧画面（零落盘，可附言让大肥鱼看看）')}
            onAnalyzed={(r) => {
              if (r?.reply) {
                triggerHoldEmotion(r.emotion || 'thinking')
                setSpeech({ id: Date.now(), emotion: r.emotion || 'thinking', reply: r.reply, thinking: '', source: r.source || 'llm' })
              }
            }}
            onClose={() => setShareOpen(false)}
          />
        </div>
      ) : null}

      {/* 左侧轻透明实时对话流（15–16px 舒适阅读字阶 + 离线兜底诚实角标） */}
      {chatOpen && chatList.length > 0 ? (
        <aside className="fy-chat-float" aria-label="近期对话">
          <div className="fy-chat-head">
            <span>深海悄悄话（统一记忆）</span>
            <button type="button" className="fy-btn sm ghost" onClick={() => setChatOpen(false)}>收起</button>
          </div>
          <div className="fy-chat-list">
            {chatList.slice(-10).map((m) => (
              <div key={m.id} className={'fy-chat-msg ' + (m.role === 'user' ? 'user' : 'assistant')}>
                {m.thinking ? <div className="fy-chat-cot">💭 {m.thinking}</div> : null}
                <div className="fy-drw-prose">{m.text}</div>
                {m.source === 'offline_fallback' ? (
                  <div style={{ fontSize: 11.5, color: 'var(--fy-status-warn-fg)', marginTop: 4 }}>
                    ⚠ 离线轻聊兜底（{m.fallbackReason || '未连通大模型'}）
                  </div>
                ) : null}
                {m.role !== 'user' && !demo ? (
                  <button type="button" className="fy-speech-play" onClick={() => speakText(m.text, m.emotion)}>▶ 朗读</button>
                ) : null}
              </div>
            ))}
          </div>
        </aside>
      ) : null}

      {/* 中央环境叙事主舞台 */}
      <main className="fy-sanctuary-body">
        <div className="fy-thought-stack">
          {levelUpBanner ? (
            <div className="fy-notice" role="status">{levelUpBanner}</div>
          ) : null}
          {liveThinking ? (
            <div className="fy-cot-bubble" role="status" aria-label="大肥鱼思考过程">
              <span className="fy-cot-dot" />
              <span><b>思路摊开：</b>{liveThinking}</span>
            </div>
          ) : null}
          {liveReply ? (
            <div className="fy-speech" role="status">
              <div className="fy-speech-meta">
                <span className="fy-speech-emo">{stageEmotionLabel(activeEmotion)}</span>
                <span>· {model.focus.label}</span>
                {liveFallback ? (
                  <span className="fy-badge" style={{ color: 'var(--fy-status-warn-fg)', background: 'var(--fy-status-warn-bg)' }}>
                    离线轻聊兜底
                  </span>
                ) : null}
                {!demo ? (
                  <>
                    <button type="button" className="fy-speech-play" onClick={() => speakText(liveReply, activeEmotion)}>
                      {speaking ? '● 播报中' : '▶ 听她说'}
                    </button>
                    <button type="button" className="fy-speech-play" onClick={() => { setTraceId(storeSnap.lastRecallTrace?.id || ''); setTraceOpen(true) }}>
                      🧠 溯源
                    </button>
                  </>
                ) : null}
              </div>
              <div className="fy-drw-prose">{liveReply}</div>
            </div>
          ) : null}
        </div>

        <AvatarStage
          emotion={activeEmotion}
          previewEmotion={previewEmotion}
          mode={appearance}
          portraits={model.capabilities.portraits || []}
          live2dReady={!!model.capabilities.live2dReady}
          speaking={speaking}
          mouthOpen={mouthOpen}
          viseme={viseme}
          telemetry={telemetry}
          swumAway={storeSnap.swumToEsp32}
          voiceState={model.voiceState}
          fedPulse={fedPulse}
          onPet={(combo) => interact('pet', { combo })}
          onPoke={(combo) => interact('poke', { combo })}
        />

        {/* 环境叙事书桌台面：白饭饭钱碗 · 五感海螺 · 梦境漂流瓶 · 好奇心宝贝匣 · 小智硬件摆件 */}
        <section className="fy-desk-shelf" aria-label="书桌互动台面">
          <button type="button" className="fy-desk-prop" onClick={() => interact('feed')} title="今日 Token 饭钱与饥饿度，点我给大肥鱼添白饭">
            <span style={{ fontSize: 18 }}>🍚</span>
            <span>
              <span className="fy-desk-prop-title">白饭饭钱</span>
              <span className="fy-desk-prop-sub">{riceSub}</span>
            </span>
          </button>

          <div className="fy-desk-shells" aria-label="五感通道">
            {STAGE_CHANNELS.map((c) => {
              const st = model.channels.find((x) => x.id === c.id) || { state: 'idle', enabled: false }
              const active = drawer && drawer.type === 'channel' && drawer.id === c.id
              return (
                <button
                  key={c.id}
                  type="button"
                  className={'fy-shell-btn' + (active ? ' on' : '')}
                  data-channel={c.id}
                  onClick={() => openDrawer({ type: 'channel', id: c.id })}
                >
                  <StatusDot state={st.state} />
                  <span>{c.label}</span>
                </button>
              )
            })}
          </div>

          <button type="button" className="fy-desk-prop" onClick={() => setDreamOpen(true)} title="打捞大肥鱼昨夜凝结的多模态梦境漂流瓶">
            <span style={{ fontSize: 18 }}>🍾</span>
            <span>
              <span className="fy-desk-prop-title">梦境漂流瓶</span>
              <span className="fy-desk-prop-sub">昨夜深海梦札</span>
            </span>
          </button>

          <ForageTreasureBox demo={demo} onChatAbout={prefillWhisper} onFlash={flash} />

          <button type="button" className="fy-desk-prop" onClick={() => openDrawer({ type: 'channel', id: 'esp32' })} title="查看小智 ESP32 语音状态与链路耗时">
            <span className={'fy-voice-bars' + (model.voiceState === 'speaking' || speaking ? ' active' : '')} aria-hidden="true">
              <i /><i /><i /><i />
            </span>
            <span>
              <span className="fy-desk-prop-title">小智语音</span>
              <span className="fy-desk-prop-sub">{STAGE_ESP_STATE_LABELS[model.voiceState] || '离线'}</span>
            </span>
          </button>
        </section>
      </main>

      {/* 底部灵动陪伴坞（T02 2000 字长对话输入 + T03 羁绊解锁态 + T07 免按键全双工开关） */}
      <div className="fy-dock-wrap">
        <EmotionPopover open={wardOpen} current={activeEmotion} onHover={setPreviewEmotion} onPick={(emo) => { setWardOpen(false); setPreviewEmotion(''); void interact('emotion', { emotion: emo }) }} onClose={() => { setWardOpen(false); setPreviewEmotion('') }} />
        <WorkPopover open={workOpen} busy={busy} singEnabled={model.stats.singEnabled} onAction={runWorkAction} onClose={() => setWorkOpen(false)} />
        {toast ? <div className="fy-notice" style={{ marginBottom: 6 }} role="status">{toast}</div> : null}

        <nav className="fy-dock" role="toolbar" aria-label="陪伴坞">
          <div className="fy-dk-pills">
            {DOCK_PILLS.map((pl) => {
              const unlocked = demo || isDockActionUnlocked(pl.kind, policy, model.bond.level)
              return (
                <button
                  key={pl.kind}
                  type="button"
                  className={'fy-dk-pill' + (unlocked ? '' : ' is-locked')}
                  data-act={pl.kind}
                  data-locked={unlocked ? undefined : 'true'}
                  disabled={busy === pl.kind}
                  title={unlocked ? pl.label : `羁绊 Lv.${pl.minLevel} 解锁`}
                  onClick={() => interact(pl.kind)}
                >
                  <span>{unlocked ? '' : '🔒 '}{pl.label}</span>
                  <kbd className="fy-dk-kbd">{pl.key}</kbd>
                </button>
              )
            })}
          </div>

          <div className="fy-dk-whisper">
            <textarea
              ref={inputRef}
              rows={1}
              className="fy-dk-input"
              placeholder="跟大肥鱼深聊（支持 2000 字长文与 Shift+Enter 换行，直连宿主大模型）…"
              aria-label="悄悄话输入框"
              maxLength={2000}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                  e.preventDefault?.()
                  sendWhisper()
                }
              }}
            />
            <button
              type="button"
              className={'fy-dk-mic' + (recording ? ' rec' : '')}
              aria-label={recording ? '停止录音并发送' : '语音说话'}
              title="点击按段录音发送"
              onClick={toggleMic}
            >
              {recording ? '■' : '🎤'}
            </button>
            <button
              type="button"
              className={'fy-dk-pill' + (duplexOn ? ' on' : '')}
              title="免按键全双工对讲（开口即自动打断播报并识别叹气与情绪）"
              onClick={() => void toggleDuplex()}
            >
              <span>{duplexOn ? '🎙️ 全双工' : '免按键'}</span>
            </button>
            <button type="button" className="fy-dk-send" aria-label="发送悄悄话" disabled={busy === 'whisper'} onClick={sendWhisper}>↵</button>
          </div>

          <div className="fy-dk-utils">
            <button type="button" className={'fy-dk-pill' + (wardOpen ? ' on' : '')} data-act="wardrobe" onClick={() => { setWardOpen((v) => !v); setWorkOpen(false) }}>
              <span>表情</span><kbd className="fy-dk-kbd">E</kbd>
            </button>
            <button type="button" className={'fy-dk-pill' + (workOpen ? ' on' : '')} data-act="work" onClick={() => { setWorkOpen((v) => !v); setWardOpen(false) }}>派活</button>
            <button type="button" className={'fy-dk-pill' + (drawer?.type === 'reader' ? ' on' : '')} data-act="reader" onClick={() => openDrawer({ type: 'reader' })}>手账</button>
            {!chatOpen ? <button type="button" className="fy-dk-pill" onClick={() => setChatOpen(true)}>对话</button> : null}
          </div>
        </nav>
      </div>

      <StageDrawer
        drawer={drawer}
        model={model}
        busy={busy}
        onClose={() => setDrawer(null)}
        onTogglePlatform={togglePlatform}
        onFixDoctor={fixDoctor}
        onSetFocus={(act) => interact('focus', { activity: act, min: 30 })}
        onRunAction={runWorkAction}
        onOpenMemory={() => navigateToPanel('feiyu-memory')}
        onOpenDreamBottle={() => { setDrawer(null); setDreamOpen(true) }}
      />

      {showHatching ? (
        <HatchingRitual
          open={true}
          demo={demo}
          onPlayChime={(n) => synthRef.current?.chime(n)}
          onComplete={async () => {
            setHatchDismissed(true)
            await fetchWorldCore(true).catch(() => {})
            engRef.current?.burst('levelup')
            flash('🐋 大肥鱼破壳成功！欢迎来到你们的共生深海栖境')
          }}
          onClose={() => setHatchDismissed(true)}
        />
      ) : null}

      <DesktopParasite
        open={parasiteOpen}
        demo={demo}
        allCss={allCss}
        emotion={activeEmotion}
        viseme={viseme}
        speaking={speaking}
        mouthOpen={mouthOpen}
        duplexOn={duplexOn}
        onToggleDuplex={() => void toggleDuplex()}
        onWhisper={(txt) => interact('whisper', { text: txt })}
        onClose={() => setParasiteOpen(false)}
        onFlash={flash}
      />

      <DreamBottleModal
        open={dreamOpen}
        demo={demo}
        speaking={speaking}
        onSpeak={(prose, emo) => void speakText(prose, emo || 'sleepy')}
        onClose={() => setDreamOpen(false)}
        onFlash={flash}
      />

      <RecallTraceDrawer open={traceOpen} traceId={traceId} onClose={() => setTraceOpen(false)} />
      <OutboxDrawer open={outboxOpen} demo={demo} onClose={() => setOutboxOpen(false)} onFlash={flash} />
      <ReleaseGateDialog open={gateOpen} busy={busy === 'gate'} onCancel={() => setGateOpen(false)} onConfirm={confirmGoLive} />
      <CommandPalette open={cmdOpen} items={cmdItems} onClose={() => setCmdOpen(false)} onSelect={(it) => it.run && it.run()} />
    </div>
  )
}
