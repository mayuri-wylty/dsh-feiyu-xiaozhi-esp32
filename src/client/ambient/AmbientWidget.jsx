// 桌面灵动伴随微件（M9 + V3 T04/T11 跨面板全局伴随、红点陪看停止、纸飞机微审稿与破壁浮窗唤起）：
// 离开 feiyu-world 时作为安静全局角落伴随胶囊常驻；支持一键停止屏幕陪看、原地微审稿与弹出破壁伴随小窗。
import { useState } from '../lib/react.js'
import { useStore } from '../lib/store.js'
import { api } from '../lib/api.js'
import { navigateToPanel } from '../lib/utils.js'
import { ScreenShareConsent } from './ScreenShareConsent.jsx'
import { DesktopParasite, PaperPlaneMicroOutbox } from './DesktopParasite.jsx'

export function AmbientWidget({ onOpenOutbox, onOpenParasite, allCss = '', globalCompanion = false, onFlash }) {
  const snap = useStore((s) => ({
    link: s.link,
    voiceState: s.voiceState,
    pending: s.outboxPendingCount || 0,
    focusLabel: s.worldCore?.focus?.label || '自由时间',
    riceLabel: s.worldCore?.behaviorPolicy?.rice?.label || '',
    bondTitle: s.worldCore?.behaviorPolicy?.bond?.title || '',
    cowatchActive: s.cowatchActive === true,
    stopCowatch: s.stopCowatch || null,
    swumToEsp32: s.swumToEsp32 === true,
  }))
  const [expanded, setExpanded] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const [parasiteOpen, setParasiteOpen] = useState(false)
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

  const handleOpenParasite = () => {
    if (onOpenParasite) onOpenParasite()
    else setParasiteOpen((v) => !v)
  }

  return (
    <>
      <aside className={'fy-ambient-island' + (expanded ? ' is-open' : '') + (globalCompanion ? ' is-global' : '')} aria-label="大肥鱼灵动微件">
        {snap.cowatchActive ? (
          <button
            type="button"
            className="fy-btn sm danger"
            style={{ marginBottom: 6 }}
            onClick={() => { snap.stopCowatch?.(); setShareOpen(false) }}
          >
            🔴 正在陪看屏幕 · 一键停止
          </button>
        ) : null}

        <PaperPlaneMicroOutbox pendingCount={snap.pending} onFlash={onFlash} />

        <button
          type="button"
          className="fy-island-pill"
          onClick={() => setExpanded((v) => !v)}
          title="展开/收起大肥鱼灵动微件"
        >
          <span className={'fy-island-dot ' + (snap.link === 'live' ? 'is-live' : '')} />
          <span>🐋 {snap.swumToEsp32 ? '已游去小智硬件' : snap.focusLabel}</span>
          {snap.voiceState && snap.voiceState !== 'idle' ? <span className="fy-badge">ESP32</span> : null}
          {snap.pending > 0 ? <span className="fy-badge fy-badge-danger">{snap.pending} 待审</span> : null}
        </button>

        {expanded ? (
          <div className="fy-island-panel">
            <div className="fy-island-meta">
              {snap.bondTitle ? <span>✨ {snap.bondTitle}</span> : null}
              {snap.riceLabel ? <span>🍚 {snap.riceLabel}</span> : null}
            </div>
            <div className="fy-island-actions" style={{ flexWrap: 'wrap' }}>
              {globalCompanion ? (
                <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={() => navigateToPanel('feiyu-world')}>
                  🌊 回主舞台
                </button>
              ) : null}
              {onOpenOutbox ? (
                <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={onOpenOutbox}>
                  审稿台{snap.pending > 0 ? ` (${snap.pending})` : ''}
                </button>
              ) : null}
              <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={handleOpenParasite}>
                🪟 破壁浮窗
              </button>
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
                onAnalyzed={(r) => onFlash?.(r?.reply ? `大肥鱼：${String(r.reply).slice(0, 42)}` : '大肥鱼看完画面啦')}
                onClose={() => setShareOpen(false)}
              />
            ) : null}
          </div>
        ) : null}
      </aside>

      {parasiteOpen ? (
        <DesktopParasite
          open={parasiteOpen}
          allCss={allCss}
          onClose={() => setParasiteOpen(false)}
          onFlash={onFlash}
        />
      ) : null}
    </>
  )
}
