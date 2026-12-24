// 桌面灵动伴随微件（M9）：边缘停靠状态胶囊（在线/专注/待审草稿红点/ESP32 在线），展开支持快速审稿、Handoff 与按需屏幕共赏。
import { useState } from '../lib/react.js'
import { useStore } from '../lib/store.js'
import { api } from '../lib/api.js'
import { ScreenShareConsent } from './ScreenShareConsent.jsx'

export function AmbientWidget({ onOpenOutbox, onFlash }) {
  const snap = useStore((s) => ({
    link: s.link,
    voiceState: s.voiceState,
    pending: s.outboxPendingCount || 0,
    focusLabel: s.worldCore?.focus?.label || '自由时间',
    riceLabel: s.worldCore?.behaviorPolicy?.rice?.label || '',
    bondTitle: s.worldCore?.behaviorPolicy?.bond?.title || '',
  }))
  const [expanded, setExpanded] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const triggerHandoff = async () => {
    setBusy(true)
    try {
      const r = await api('/handoff/trigger', { method: 'POST', body: JSON.stringify({ direction: 'desktop_to_esp32', contextTurns: 4 }) })
      if (r && r.ok) {
        onFlash?.(r.delivered ? '已甩到小智 ESP32 续播语音' : `小智当前离线（${r.fallbackReason || 'offline'}），已保留在桌面端`)
      }
    } catch (e) {
      onFlash?.('接力失败：' + ((e && e.message) || e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <aside className={'fy-ambient-island' + (expanded ? ' is-open' : '')} aria-label="大肥鱼灵动微件">
      <button
        type="button"
        className="fy-island-pill"
        onClick={() => setExpanded((v) => !v)}
        title="展开/收起大肥鱼灵动微件"
      >
        <span className={'fy-island-dot ' + (snap.link === 'live' ? 'is-live' : '')} />
        <span>🐋 {snap.focusLabel}</span>
        {snap.voiceState && snap.voiceState !== 'idle' ? <span className="fy-badge">ESP32</span> : null}
        {snap.pending > 0 ? <span className="fy-badge fy-badge-danger">{snap.pending} 待审</span> : null}
      </button>

      {expanded ? (
        <div className="fy-island-panel">
          <div className="fy-island-meta">
            {snap.bondTitle ? <span>✨ {snap.bondTitle}</span> : null}
            {snap.riceLabel ? <span>🍚 {snap.riceLabel}</span> : null}
          </div>
          <div className="fy-island-actions">
            {onOpenOutbox ? (
              <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={onOpenOutbox}>
                审稿台{snap.pending > 0 ? ` (${snap.pending})` : ''}
              </button>
            ) : null}
            <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" disabled={busy} onClick={() => void triggerHandoff()}>
              📡 甩到小智
            </button>
            <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={() => setShareOpen((v) => !v)}>
              🖥️ 屏幕共赏
            </button>
          </div>
          {shareOpen ? (
            <ScreenShareConsent
              onFrameCaptured={() => onFlash?.('已捕获单帧画面（未落盘，随时可销毁）')}
              onClose={() => setShareOpen(false)}
            />
          ) : null}
        </div>
      ) : null}
    </aside>
  )
}
