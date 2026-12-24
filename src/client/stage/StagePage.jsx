import { useCallback, useEffect, useMemo, useRef, useState } from '../lib/react.js'
import { API, api, apiAudio } from '../lib/api.js'
import { createHydroSynth, createMicRecorder, createVoicePlayer } from '../lib/audio.js'
import { fetchWorldCore, fetchWorldFull, getStore, patchStore, retainSse, useStore } from '../lib/store.js'
import { navigateToPanel, prefersReducedMotion, stageIsDark, unrefTimer } from '../lib/utils.js'
import { AmbientWidget } from '../ambient/AmbientWidget.jsx'
import { CommandPalette } from '../components/CommandPalette.jsx'
import { OutboxDrawer } from '../components/OutboxDrawer.jsx'
import { ReleaseGateDialog, Segmented, StatusDot, WhaleIcon } from '../components/Primitives.jsx'
import { RecallTraceDrawer } from '../components/RecallTraceDrawer.jsx'
import { createSanctuaryEngine } from './AmbientCanvas.js'
import { AvatarStage } from './AvatarStage.jsx'
import { EmotionPopover, StageDrawer, WorkPopover } from './StageDrawers.jsx'
import {
  STAGE_CHANNELS, STAGE_DEMO_NOTICE, STAGE_ESP_STATE_LABELS,
  deriveStageModel, guardStageDemo, stageDemoWorld, stageEmotionLabel,
  stageIsEditableTarget, stageSimulateInteract,
} from './stageData.js'

const DOCK_PILLS = [
  { kind: 'pet', key: '1', label: '摸头' },
  { kind: 'feed', key: '2', label: '添白饭' },
  { kind: 'poke', key: '3', label: '戳戳' },
  { kind: 'praise', key: '4', label: '夸夸' },
  { kind: 'goodnight', key: '5', label: '晚安' },
]

const APPEARANCE_MODES = [
  { id: 'plush', label: '女仆立绘' },
  { id: 'portrait', label: '自定义立绘' },
  { id: 'live2d', label: 'Live2D' },
]

export function StageSection() {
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
  const [speaking, setSpeaking] = useState(false)
  const [mouthOpen, setMouthOpen] = useState(0)
  const [fedPulse, setFedPulse] = useState(false)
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
  const inputRef = useRef(null)
  const holdTimer = useRef(0)
  const toastTimer = useRef(0)

  const flash = useCallback((msg) => {
    setToast(String(msg || ''))
    clearTimeout(toastTimer.current)
    toastTimer.current = unrefTimer(setTimeout(() => setToast(''), 2800))
  }, [])

  // 首屏极速加载 /world?view=core + 复用跨槽位单例 SSE
  useEffect(() => {
    let alive = true
    const releaseSse = retainSse()
    fetchWorldCore(false).catch((e) => {
      if (alive) setError('无法读取栖境：' + ((e && e.message) || e))
    })
    return () => {
      alive = false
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
          synthRef.current?.destroy()
          playerRef.current?.destroy()
        }
      }
    }
    return () => {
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

  useEffect(() => {
    engRef.current?.setEmotion(activeEmotion)
  }, [activeEmotion])

  // 浏览器原生朗读（调用 POST /api/voice/speak，真实 RMS 振幅驱动嘴型！）
  const speakText = useCallback(async (text, emo) => {
    if (!text || demo || !playerRef.current?.supported()) return
    try {
      const { buffer } = await apiAudio('/voice/speak', { text, emotion: emo || activeEmotion })
      await playerRef.current.playWav(buffer, {
        onStart: () => setSpeaking(true),
        onLevel: (lvl) => setMouthOpen(lvl),
        onEnd: () => { setSpeaking(false); setMouthOpen(0) },
      })
    } catch {
      setSpeaking(false); setMouthOpen(0)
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
      setSpeech({ id: Date.now(), emotion: r.emotion, reply: r.reply, thinking: r.thinking || '', delta: r.delta })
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

    setBusy(action)
    if (action === 'whisper') {
      patchStore({ thinkingStream: '', replyStream: '' })
      if (payload.text) {
        patchStore((s) => ({
          chatHistory: (s.chatHistory || []).concat([{ id: 'u-' + Date.now(), role: 'user', text: payload.text, at: Date.now() }]).slice(-20),
        }))
      }
    }
    try {
      const r = await api('/interact', { method: 'POST', body: JSON.stringify(Object.assign({ action }, payload)) })
      triggerHoldEmotion(r.emotion)
      setSpeech({ id: Date.now(), emotion: r.emotion, reply: r.reply, thinking: r.thinking || '', delta: r.delta })
      engRef.current?.burst(r.fx)
      if (action === 'pet') synthRef.current?.chime(payload.combo || 1)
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
            at: r.at || Date.now(),
          }]).slice(-20),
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
  }, [demo, demoSnap, voiceSpeakOn, speakText, flash])

  const openDrawer = useCallback((nextDrawer) => {
    setDrawer(nextDrawer)
    setWardOpen(false); setWorkOpen(false)
    // 打开手账/诊断抽屉时按需补全全量数据（首屏 0 负担）
    if (!demo && (nextDrawer?.type === 'reader' || nextDrawer?.type === 'doctor')) {
      fetchWorldFull(false).catch(() => {})
    }
  }, [demo])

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
        const r = await fetch(API + '/voice/listen', {
          method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'audio/wav' }, body: wav,
        })
        const j = await r.json().catch(() => ({}))
        if (!r.ok || !j.ok || !j.text) { flash('未听清或语音识别未就绪：' + (j.error || '无文本')); return }
        await interact('whisper', { text: j.text })
      } catch (e) {
        flash('语音识别失败：' + ((e && e.message) || e))
      } finally {
        setBusy('')
      }
    } else {
      try {
        await mic.start()
        setRecording(true)
        flash('正在聆听… 再次点击麦克风发送')
      } catch (e) {
        flash('无法打开麦克风：' + ((e && e.message) || e))
      }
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
      const pathMap = { 'bili-watch': '/bili-watch', 'douyin-watch': '/watch', sing: '/sing', report: '/report', review: '/review' }
      const r = await api(pathMap[kind] || ('/' + kind), { method: 'POST', body: JSON.stringify(opts) })
      flash(r.note || '已开始执行')
      setWorkOpen(false)
    } catch (e) { flash('执行失败：' + ((e && e.message) || e)) }
    finally { setBusy('') }
  }

  // 全局快捷键：Ctrl+K / 1-5 / E / / / Esc 分层关闭
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
        e.preventDefault?.(); setCmdOpen((v) => !v); return
      }
      if (e.key === 'Escape') {
        if (cmdOpen) { setCmdOpen(false); return }
        if (gateOpen) { setGateOpen(false); return }
        if (traceOpen) { setTraceOpen(false); return }
        if (outboxOpen) { setOutboxOpen(false); return }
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
          if (next) { setTraceOpen(false); setOutboxOpen(false) }
          return next
        })
        return
      }
      const idx = ['1', '2', '3', '4', '5'].indexOf(e.key)
      if (idx >= 0) void interact(DOCK_PILLS[idx].kind)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cmdOpen, gateOpen, traceOpen, outboxOpen, wardOpen, workOpen, drawer, zen, interact])

  const cycleAppearance = () => {
    const idx = APPEARANCE_MODES.findIndex((m) => m.id === appearance)
    const next = APPEARANCE_MODES[(idx + 1) % APPEARANCE_MODES.length]
    setAppearance(next.id)
    flash('已切换外观：' + next.label)
  }

  const cmdItems = [
    { id: 'pet', label: '摸摸大肥鱼的头', group: '互动', keywords: 'pet 摸头', run: () => interact('pet') },
    { id: 'feed', label: '添一碗热白饭（喂食）', group: '互动', keywords: 'feed 白饭 喂鱼干 饭钱', run: () => interact('feed') },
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
  const curLook = APPEARANCE_MODES.find((m) => m.id === appearance) || APPEARANCE_MODES[0]
  const policy = rawWorld?.behaviorPolicy || null
  const stageGuardMode = rawWorld?.guardMode || (model.stats.dryRun ? 'dryRun' : 'live')
  const riceSub = policy?.rice?.label
    ? `${policy.rice.label} · ${model.ledger.hasData ? `${model.ledger.riceBowls}碗` : `饥饿${model.mood.hunger}%`}`
    : (model.ledger.hasData
      ? `${model.ledger.riceBowls} 碗 · ${(model.ledger.tokensToday / 1000).toFixed(1)}k tok`
      : `饥饿 ${model.mood.hunger}% · 点我添饭`)

  return (
    <div
      className={'fy-stage fy-world' + (drawer ? ' has-drawer' : '') + (zen ? ' is-zen' : '')}
      data-zen={zen ? 'true' : undefined}
      style={{ '--world-accent': model.mood.emoPalette.accent, '--world-glow': model.mood.emoPalette.glow }}
      onClick={(e) => {
        if (e.target === e.currentTarget && engRef.current) {
          const r = e.currentTarget.getBoundingClientRect()
          engRef.current.splash(e.clientX - r.left, e.clientY - r.top)
        }
      }}
    >
      <canvas ref={canvasRef} className="fy-world-canvas" aria-hidden="true" />

      {/* 收敛后的陪伴顶栏：健康态仅露必要项，异常时才浮出告警 */}
      <header className="fy-ribbon" aria-label="栖境顶栏">
        <div className="fy-rb-left">
          <div className={'fy-rb-pill fy-rb-live is-' + link} data-link={link}>
            <i className="fy-rb-beacon" aria-hidden="true" />
            <WhaleIcon size={15} />
            <span>大肥鱼</span>
            <span className="fy-rb-sub">· {model.clock.phaseLabel} {model.timeText} · Lv.{model.bond.level} · ♥{model.mood.value}</span>
          </div>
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
          <button type="button" className="fy-rb-btn" onClick={cycleAppearance} title="切换形象轨道（女仆立绘 / 自定义立绘 / Live2D）">
            <span>✦</span><span className="fy-rb-lbl">{curLook.label}</span>
          </button>
          <button type="button" className={'fy-rb-btn' + (voiceSpeakOn ? ' on' : '')} title="开关语音朗读（水声氛围可在 ⌘K 单独控制）" onClick={() => setVoiceSpeakOn((v) => !v)}>
            <span>{voiceSpeakOn ? '🔊' : '🔇'}</span><span className="fy-rb-lbl">{voiceSpeakOn ? '朗读' : '静音'}</span>
          </button>
          <button type="button" className={'fy-rb-btn' + (zen ? ' on' : '')} title="禅模式（快捷键 F）" onClick={() => setZen((v) => !v)}>
            <span>{zen ? '◎' : '◯'}</span><span className="fy-rb-lbl">{zen ? '退出禅' : '禅'}</span>
          </button>
          <button type="button" className={'fy-rb-btn' + (demo ? ' is-demo' : '')} onClick={() => setDemo((v) => !v)}>
            <span>{demo ? '演示中' : '演示'}</span>
          </button>
          <button type="button" className="fy-rb-btn" aria-label="快捷指令舱" onClick={() => setCmdOpen(true)}>⌘K</button>
        </div>
      </header>

      {/* 左侧轻透明实时对话流（含 DeepSeek 思考链与一键朗读，可收起） */}
      {chatOpen && chatList.length > 0 ? (
        <aside className="fy-chat-float" aria-label="近期对话">
          <div className="fy-chat-head">
            <span>深海悄悄话（统一记忆）</span>
            <button type="button" className="fy-btn sm ghost" onClick={() => setChatOpen(false)}>收起</button>
          </div>
          <div className="fy-chat-list">
            {chatList.slice(-8).map((m) => (
              <div key={m.id} className={'fy-chat-msg ' + (m.role === 'user' ? 'user' : 'assistant')}>
                {m.thinking ? <div className="fy-chat-cot">💭 {m.thinking}</div> : null}
                <div>{m.text}</div>
                {m.role !== 'user' && !demo ? (
                  <button type="button" className="fy-speech-play" onClick={() => speakText(m.text, m.emotion)}>▶ 朗读</button>
                ) : null}
              </div>
            ))}
          </div>
        </aside>
      ) : null}

      {/* 中央环境叙事主舞台（≥75% 呼吸空间） */}
      <main className="fy-sanctuary-body">
        <div className="fy-thought-stack">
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
              <div>{liveReply}</div>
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
          voiceState={model.voiceState}
          fedPulse={fedPulse}
          onPet={(combo) => interact('pet', { combo })}
          onPoke={(combo) => interact('poke', { combo })}
        />

        {/* 环境叙事书桌台面：白饭饭钱碗 · 小智硬件摆件 · 五通道微光海螺 */}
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

      {/* 底部灵动陪伴坞 */}
      <div className="fy-dock-wrap">
        <EmotionPopover open={wardOpen} current={activeEmotion} onHover={setPreviewEmotion} onPick={(emo) => { setWardOpen(false); setPreviewEmotion(''); void interact('emotion', { emotion: emo }) }} onClose={() => { setWardOpen(false); setPreviewEmotion('') }} />
        <WorkPopover open={workOpen} busy={busy} singEnabled={model.stats.singEnabled} onAction={runWorkAction} onClose={() => setWorkOpen(false)} />
        {toast ? <div className="fy-notice" style={{ marginBottom: 6 }} role="status">{toast}</div> : null}

        <nav className="fy-dock" role="toolbar" aria-label="陪伴坞">
          <div className="fy-dk-pills">
            {DOCK_PILLS.map((pl) => (
              <button key={pl.kind} type="button" className="fy-dk-pill" data-act={pl.kind} disabled={busy === pl.kind} onClick={() => interact(pl.kind)}>
                <span>{pl.label}</span>
                <kbd className="fy-dk-kbd">{pl.key}</kbd>
              </button>
            ))}
          </div>

          <div className="fy-dk-whisper">
            <input
              ref={inputRef}
              type="text"
              className="fy-dk-input"
              placeholder="跟大肥鱼聊聊（接入统一记忆 + DeepSeek 思考流）…"
              aria-label="悄悄话输入框"
              maxLength={200}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault?.(); sendWhisper() } }}
            />
            <button type="button" className={'fy-dk-mic' + (recording ? ' rec' : '')} aria-label={recording ? '停止录音并发送' : '语音说话'} title="桌面麦克风直聊" onClick={toggleMic}>
              {recording ? '■' : '🎤'}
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
      />

      {!zen ? <AmbientWidget onOpenOutbox={() => setOutboxOpen(true)} onFlash={flash} /> : null}
      <RecallTraceDrawer open={traceOpen} traceId={traceId} onClose={() => setTraceOpen(false)} />
      <OutboxDrawer open={outboxOpen} onClose={() => setOutboxOpen(false)} onFlash={flash} />
      <ReleaseGateDialog open={gateOpen} busy={busy === 'gate'} onCancel={() => setGateOpen(false)} onConfirm={confirmGoLive} />
      <CommandPalette open={cmdOpen} items={cmdItems} onClose={() => setCmdOpen(false)} onSelect={(it) => it.run && it.run()} />
    </div>
  )
}
