// 严格按需显式触发的屏幕共赏组件（M9 隐私红线 #5）：
// 默认完全关闭，绝不后台静默录屏或持久化原图；仅捕获单帧预览，带清晰红框状态条与一键销毁（立即释放所有 MediaStreamTrack）。
import { useCallback, useEffect, useRef, useState } from '../lib/react.js'

export function ScreenShareConsent({ onFrameCaptured, onClose }) {
  const [active, setActive] = useState(false)
  const [previewUrl, setPreviewUrl] = useState('')
  const [err, setErr] = useState('')
  const streamRef = useRef(null)

  const releaseAll = useCallback(() => {
    const s = streamRef.current
    if (s && typeof s.getTracks === 'function') {
      for (const t of s.getTracks()) {
        try { t.stop() } catch {}
      }
    }
    streamRef.current = null
    setActive(false)
    setPreviewUrl('')
  }, [])

  useEffect(() => () => releaseAll(), [releaseAll])

  const captureOnce = async () => {
    setErr('')
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
      setErr('当前运行环境不支持屏幕共赏（缺少 getDisplayMedia）。')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false })
      streamRef.current = stream
      setActive(true)
      const video = document.createElement('video')
      video.srcObject = stream
      video.muted = true
      await video.play()
      const canvas = document.createElement('canvas')
      canvas.width = Math.min(1280, video.videoWidth || 1280)
      canvas.height = Math.round(canvas.width * ((video.videoHeight || 720) / (video.videoWidth || 1280)))
      const ctx2d = canvas.getContext('2d')
      ctx2d.drawImage(video, 0, 0, canvas.width, canvas.height)
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78)
      // 单帧捕获完成后立即释放媒体流句柄，严禁后台持续录制
      for (const t of stream.getTracks()) { try { t.stop() } catch {} }
      streamRef.current = null
      setActive(false)
      setPreviewUrl(dataUrl)
      onFrameCaptured?.(dataUrl)
    } catch (e) {
      releaseAll()
      setErr('已取消或无法开启屏幕共赏：' + ((e && e.message) || e))
    }
  }

  return (
    <div className="fy-screen-consent" role="region" aria-label="按需屏幕共赏">
      <div className="fy-screen-head">
        <strong>🖥️ 按需屏幕共赏（单帧受控）</strong>
        <span className="fy-muted">默认关闭 · 拍完即释放媒体流 · 不落盘保存</span>
      </div>
      {active ? (
        <div className="fy-risk-banner">🔴 正在捕获屏幕单帧，捕获后立即停止共享…</div>
      ) : null}
      {err ? <div className="fy-muted">{err}</div> : null}
      {previewUrl ? (
        <div className="fy-screen-preview-wrap">
          <img src={previewUrl} alt="屏幕共赏单帧" className="fy-screen-preview" />
          <div className="fy-screen-ops">
            <button type="button" className="fy-btn fy-btn-danger fy-btn-xs" onClick={releaseAll}>
              🗑️ 一键销毁画面
            </button>
          </div>
        </div>
      ) : (
        <div className="fy-screen-ops">
          <button type="button" className="fy-btn fy-btn-primary fy-btn-xs" onClick={() => void captureOnce()}>
            拍一帧给大肥鱼看
          </button>
          {onClose ? (
            <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={() => { releaseAll(); onClose() }}>
              收起
            </button>
          ) : null}
        </div>
      )}
    </div>
  )
}
