// 真·多模态屏幕共赏与单窗口受控低频陪看组件（V3 T04）：
// 默认完全关闭，绝不后台静默录屏或持久化原图；支持单帧附言看图对话 + 64×36 帧差门限（<6% 静止免发）20s 同屏陪看，卸载或点停止立即释放全部 MediaStreamTrack。
import { useCallback, useEffect, useRef, useState } from '../lib/react.js'
import { api } from '../lib/api.js'
import { patchStore } from '../lib/store.js'
import { unrefTimer } from '../lib/utils.js'

/**
 * 计算两帧灰度采样数组的归一化 L1 像素差（0..1）。小于 0.06（6%）视为画面静止，跳过多模态请求节省 Token。
 */
export function computeFrameL1Diff(prevLuma, nextLuma) {
  if (!prevLuma || !nextLuma || prevLuma.length !== nextLuma.length || prevLuma.length === 0) return 1
  let sum = 0
  for (let i = 0; i < nextLuma.length; i++) {
    sum += Math.abs(Number(nextLuma[i] || 0) - Number(prevLuma[i] || 0))
  }
  return sum / (nextLuma.length * 255)
}

function sampleVideoFrame(video) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.min(1280, video.videoWidth || 1280)
  canvas.height = Math.max(1, Math.round(canvas.width * ((video.videoHeight || 720) / Math.max(1, video.videoWidth || 1280))))
  const ctx2d = canvas.getContext('2d')
  ctx2d.drawImage(video, 0, 0, canvas.width, canvas.height)
  const dataUrl = canvas.toDataURL('image/jpeg', 0.76)

  // 64×36 极小离屏灰度图计算帧差
  let luma = null
  try {
    const mini = document.createElement('canvas')
    mini.width = 64
    mini.height = 36
    const mctx = mini.getContext('2d')
    mctx.drawImage(video, 0, 0, 64, 36)
    const rgba = mctx.getImageData(0, 0, 64, 36).data
    luma = new Uint8Array(64 * 36)
    for (let i = 0, p = 0; p < luma.length; p++, i += 4) {
      luma[p] = Math.round(rgba[i] * 0.299 + rgba[i + 1] * 0.587 + rgba[i + 2] * 0.114)
    }
  } catch {}
  return { dataUrl, luma }
}

// 模块级受控陪看会话句柄：确保关闭弹层或切换面板不会误杀用户已显式开启的同屏陪看，仅在点击停止/顶栏红点/流结束时立即切断。
const cowatchSingleton = {
  active: false,
  stream: null,
  video: null,
  timer: 0,
  lastLuma: null,
  previewUrl: '',
  listeners: new Set(),
}

function notifyCowatchSync() {
  for (const fn of Array.from(cowatchSingleton.listeners)) {
    try { fn(cowatchSingleton.active, cowatchSingleton.previewUrl) } catch {}
  }
}

export function stopCowatchSession() {
  clearInterval(cowatchSingleton.timer)
  cowatchSingleton.timer = 0
  const s = cowatchSingleton.stream
  if (s && typeof s.getTracks === 'function') {
    for (const t of s.getTracks()) {
      try { t.stop() } catch {}
    }
  }
  if (cowatchSingleton.video) {
    try { cowatchSingleton.video.pause?.() } catch {}
    try { cowatchSingleton.video.srcObject = null } catch {}
  }
  cowatchSingleton.active = false
  cowatchSingleton.stream = null
  cowatchSingleton.video = null
  cowatchSingleton.lastLuma = null
  patchStore({ cowatchActive: false, stopCowatch: null })
  notifyCowatchSync()
}

export function ScreenShareConsent({ initialPreviewUrl = '', demo = false, onFrameCaptured, onVisionReply, onAnalyzed, onClose }) {
  const [active, setActive] = useState(false)
  const [cowatchOn, setCowatchOn] = useState(() => cowatchSingleton.active)
  const [previewUrl, setPreviewUrl] = useState(() => initialPreviewUrl || cowatchSingleton.previewUrl || '')
  const [prompt, setPrompt] = useState('')
  const [saveToJournal, setSaveToJournal] = useState(false)
  const [analyzing, setAnalyzing] = useState(false)
  const [replyText, setReplyText] = useState('')
  const [err, setErr] = useState('')

  const transientStreamRef = useRef(null)

  const releaseTransientOnly = useCallback(() => {
    const s = transientStreamRef.current
    if (s && typeof s.getTracks === 'function') {
      for (const t of s.getTracks()) {
        try { t.stop() } catch {}
      }
    }
    transientStreamRef.current = null
    setActive(false)
  }, [])

  const releaseAll = useCallback(() => {
    releaseTransientOnly()
    stopCowatchSession()
    cowatchSingleton.previewUrl = ''
    setCowatchOn(false)
    setPreviewUrl('')
    setReplyText('')
  }, [releaseTransientOnly])

  // 组件卸载仅回收未完成单帧采样的临时流，不误杀进行中的同屏陪看单例
  useEffect(() => {
    const sync = (isOn, nextPreview) => {
      setCowatchOn(isOn)
      if (nextPreview) setPreviewUrl(nextPreview)
    }
    cowatchSingleton.listeners.add(sync)
    return () => {
      cowatchSingleton.listeners.delete(sync)
      releaseTransientOnly()
    }
  }, [releaseTransientOnly])

  const sendFrameToBrain = useCallback(async (imgUrl, mode = 'single', customPrompt = prompt) => {
    if (!imgUrl) return null
    if (demo) {
      const fake = { ok: true, reply: '（演示态）我看见你的屏幕啦！不过演示态不会真正上传画面。', emotion: 'winking' }
      setReplyText(fake.reply)
      onVisionReply?.(fake)
      onAnalyzed?.(fake)
      return fake
    }
    setAnalyzing(true)
    setErr('')
    try {
      const res = await api('/vision/analyze', {
        method: 'POST',
        body: JSON.stringify({
          imageDataUrl: imgUrl,
          prompt: String(customPrompt || '').trim(),
          mode,
          saveToJournal: Boolean(saveToJournal),
        }),
      })
      if (res && res.reply) {
        setReplyText(res.reply)
        patchStore((s) => ({
          chatHistory: (s.chatHistory || []).concat([
            { id: 'vu-' + Date.now(), role: 'user', text: `[屏幕共赏] ${customPrompt || '给你看一眼我的屏幕'}`, at: Date.now() },
            { id: 'va-' + Date.now(), role: 'assistant', text: res.reply, emotion: res.emotion || 'winking', source: res.source || 'llm', at: Date.now() },
          ]).slice(-20),
        }))
        onVisionReply?.(res)
        onAnalyzed?.(res)
      }
      return res
    } catch (e) {
      setErr('看图分析失败：' + ((e && e.message) || e))
      return null
    } finally {
      setAnalyzing(false)
    }
  }, [demo, prompt, saveToJournal, onVisionReply, onAnalyzed])

  const captureOnce = async () => {
    setErr('')
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setErr('当前运行环境不支持屏幕共赏（缺少 getDisplayMedia）。')
      return
    }
    try {
      releaseTransientOnly()
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false })
      transientStreamRef.current = stream
      setActive(true)
      const video = document.createElement('video')
      video.srcObject = stream
      video.muted = true
      await video.play()
      if (!(video.videoWidth > 0) && typeof video.addEventListener === 'function') {
        await new Promise((res) => {
          const done = () => res()
          video.addEventListener('loadedmetadata', done, { once: true })
          setTimeout(done, 400)
        })
      }
      const { dataUrl } = sampleVideoFrame(video)
      try { video.pause?.(); video.srcObject = null } catch {}
      // 单帧捕获完成后立即释放媒体流句柄
      for (const t of stream.getTracks()) { try { t.stop() } catch {} }
      transientStreamRef.current = null
      setActive(false)
      setPreviewUrl(dataUrl)
      onFrameCaptured?.(dataUrl)
    } catch (e) {
      releaseTransientOnly()
      setErr('已取消或无法开启屏幕共赏：' + ((e && e.message) || e))
    }
  }

  const toggleCowatch = async () => {
    if (demo) {
      setErr('演示态下不会开启真实同屏陪看或上传画面。')
      return
    }
    if (cowatchOn || cowatchSingleton.active) {
      stopCowatchSession()
      return
    }
    setErr('')
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setErr('当前运行环境不支持同屏陪看（缺少 getDisplayMedia）。')
      return
    }
    try {
      stopCowatchSession()
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 2 }, audio: false })
      const video = document.createElement('video')
      video.srcObject = stream
      video.muted = true
      await video.play()
      const track = stream.getVideoTracks?.()[0]
      if (track && typeof track.addEventListener === 'function') {
        track.addEventListener('ended', () => stopCowatchSession())
      }
      cowatchSingleton.active = true
      cowatchSingleton.stream = stream
      cowatchSingleton.video = video
      setCowatchOn(true)
      patchStore({ cowatchActive: true, stopCowatch: stopCowatchSession })

      // 立即抽首帧
      const first = sampleVideoFrame(video)
      cowatchSingleton.lastLuma = first.luma
      cowatchSingleton.previewUrl = first.dataUrl
      setPreviewUrl(first.dataUrl)
      notifyCowatchSync()
      void sendFrameToBrain(first.dataUrl, 'cowatch', prompt)

      const saveJournalSnap = Boolean(saveToJournal)
      cowatchSingleton.timer = unrefTimer(setInterval(() => {
        if (!cowatchSingleton.active || !cowatchSingleton.video || !cowatchSingleton.stream) return
        try {
          const next = sampleVideoFrame(cowatchSingleton.video)
          const diff = computeFrameL1Diff(cowatchSingleton.lastLuma, next.luma)
          if (diff < 0.06) return // 画面静止（<6% 变化），跳过请求省 Token
          cowatchSingleton.lastLuma = next.luma
          cowatchSingleton.previewUrl = next.dataUrl
          notifyCowatchSync()
          api('/vision/analyze', {
            method: 'POST',
            body: JSON.stringify({
              imageDataUrl: next.dataUrl,
              prompt: '',
              mode: 'cowatch',
              saveToJournal: saveJournalSnap,
            }),
          }).then((res) => {
            if (res && res.reply) {
              patchStore((s) => ({
                chatHistory: (s.chatHistory || []).concat([
                  { id: 'vu-' + Date.now(), role: 'user', text: '[屏幕共赏] 同屏变化感知', at: Date.now() },
                  { id: 'va-' + Date.now(), role: 'assistant', text: res.reply, emotion: res.emotion || 'winking', source: res.source || 'llm', at: Date.now() },
                ]).slice(-20),
              }))
            }
          }).catch(() => {})
        } catch {}
      }, 20_000))
    } catch (e) {
      stopCowatchSession()
      setErr('未开启同屏陪看：' + ((e && e.message) || e))
    }
  }

  return (
    <div className="fy-screen-consent" role="region" aria-label="按需屏幕共赏">
      <div className="fy-screen-head">
        <strong>🖥️ 按需屏幕共赏（内存直传多模态）</strong>
        <div className="fy-muted">默认关闭 · 原始画面绝不落盘保存 · 随时一键切断</div>
      </div>
      {active || cowatchOn ? (
        <div className="fy-risk-banner">
          {cowatchOn ? '🔴 正在同屏陪看（每 20s 画面变化 ≥6% 时自动吐槽）' : '🔴 正在捕获屏幕单帧…'}
        </div>
      ) : null}
      {err ? <div className="fy-risk-banner" role="alert">{err}</div> : null}

      {previewUrl ? (
        <div className="fy-screen-preview-wrap" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
          <img src={previewUrl} alt="屏幕共赏单帧" className="fy-screen-preview" />
          <input
            type="text"
            className="fy-input"
            aria-label="屏幕共赏附言"
            placeholder="直接发给她看，或问问她画面里哪里有问题…"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') void sendFrameToBrain(previewUrl, 'single', prompt) }}
          />
          <label className="fy-row" style={{ fontSize: 12, color: 'var(--fy-ink-2)', cursor: 'pointer' }}>
            <input type="checkbox" checked={saveToJournal} onChange={(e) => setSaveToJournal(e.target.checked)} />
            <span>顺手浓缩一张抽象色卡记入今日陪看手账</span>
          </label>
          <div className="fy-row">
            <button
              type="button"
              className="fy-btn primary sm"
              data-action="vision-analyze"
              disabled={analyzing}
              onClick={() => sendFrameToBrain(previewUrl, 'single', prompt)}
            >
              {analyzing ? '大肥鱼正在看…' : '🐋 让大肥鱼看看'}
            </button>
            <button type="button" className="fy-btn sm" onClick={() => captureOnce()}>重拍一帧</button>
            {cowatchOn ? (
              <button type="button" className="fy-btn danger sm" onClick={() => stopCowatchSession()}>⏹ 停止同屏陪看</button>
            ) : null}
            <button type="button" className="fy-btn danger sm" onClick={releaseAll}>🗑️ 销毁画面</button>
            {onClose ? (
              <button type="button" className="fy-btn ghost sm" onClick={() => onClose()}>收起弹层</button>
            ) : null}
          </div>
          {replyText ? (
            <div className="fy-drw-card" style={{ fontSize: 13.5, lineHeight: 1.55 }}>
              <strong style={{ color: 'var(--fy-accent-ink)' }}>大肥鱼：</strong>{replyText}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="fy-row" style={{ marginTop: 8 }}>
          <button type="button" className="fy-btn primary sm" onClick={() => captureOnce()}>
            📸 拍一帧给大肥鱼看
          </button>
          <button
            type="button"
            className={'fy-btn sm' + (cowatchOn ? ' danger' : '')}
            onClick={() => toggleCowatch()}
          >
            {cowatchOn ? '⏹ 停止同屏陪看' : '🎬 开启同屏陪看（每 20s 变化吐槽）'}
          </button>
          {onClose ? (
            <button type="button" className="fy-btn ghost sm" onClick={() => { if (!cowatchOn) releaseAll(); onClose() }}>
              收起
            </button>
          ) : null}
        </div>
      )}
    </div>
  )
}
