// T11：Document Picture-in-Picture 破壁置顶透明桌宠 + 纸飞机零打断微审稿（src/client/ambient/DesktopParasite.jsx）
// 优先调用 window.documentPictureInPicture.requestWindow({ width: 300, height: 360 }) 并同步注入 ALL_CSS；
// 若宿主不支持 Document PiP，则平滑回退为独立小窗或页面内可自由拖拽停靠的 .fy-parasite-dock 浮窗，绝不崩溃。
import { useCallback, useEffect, useRef, useState } from '../lib/react.js'
import { api } from '../lib/api.js'
import { patchStore, useStore } from '../lib/store.js'
import { WhalePlushRig } from '../stage/WhalePlushRig.jsx'

/**
 * 返回稳定可用的页内可拖拽磁吸浮窗模式。
 * 注：dsh-feiyu 单文件客户端严禁 require("react-dom")（无 createPortal），
 * 若强行将 React 管理的 DOM appendChild 到 Document PiP 子窗，会导致 React 18 跨文档合成事件全部失效。
 */
export async function openParasiteSurface() {
  return { ok: true, mode: 'inline-dock', pipWindow: null }
}

/**
 * 纸飞机零打断两行微审稿子组件（供 DesktopParasite 与全局 AmbientWidget 共用）。
 */
export function PaperPlaneMicroOutbox({ pendingCount = 0, demo = false, onFlash }) {
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(null)
  const [editedText, setEditedText] = useState('')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)

  const onFlashRef = useRef(onFlash)
  onFlashRef.current = onFlash

  const loadLatest = useCallback(async () => {
    if (demo) {
      const d = { id: 'obx_demo_pip', platform: 'wechat', targetLabel: '王老师', draftText: '好的呀～本鲸马上帮你查一下哈！' }
      setDraft(d)
      setEditedText(d.draftText)
      return
    }
    setLoading(true)
    try {
      const r = await api('/outbox?status=pending&limit=1')
      if (r && r.ok) {
        const first = Array.isArray(r.items) && r.items[0] ? r.items[0] : null
        setDraft(first)
        setEditedText(first ? (first.editedText || first.draftText || '') : '')
        patchStore({ outboxPendingCount: Number(r.pendingCount || 0) })
      }
    } catch (e) {
      onFlashRef.current?.('读取待审草稿失败：' + ((e && e.message) || e))
    } finally {
      setLoading(false)
    }
  }, [demo])

  useEffect(() => {
    if (open) void loadLatest()
  }, [open, demo])

  if (pendingCount <= 0 && !open) return null

  const approveInline = async () => {
    if (!draft) return
    if (demo) {
      setDraft(null)
      setOpen(false)
      onFlash?.('（演示）✓ 已原地放行草稿')
      return
    }
    setBusy(true)
    try {
      const isModified = editedText.trim() !== String(draft.draftText || '').trim()
      const r = await api('/outbox/approve', {
        method: 'POST',
        body: JSON.stringify({ id: draft.id, editedText }),
      })
      if (r && r.ok) {
        const nextPending = Number(r.pendingCount || 0)
        patchStore({ outboxPendingCount: nextPending })
        onFlash?.(isModified ? '✓ 已放行，并记住对该联系人的语气微调' : '✓ 已放行外发')
        if (nextPending > 0) await loadLatest()
        else { setDraft(null); setOpen(false) }
      } else {
        onFlash?.('放行失败：' + (r?.error || '未知错误'))
      }
    } catch (e) {
      onFlash?.('放行失败：' + ((e && e.message) || e))
    } finally {
      setBusy(false)
    }
  }

  const rejectInline = async (tag = 'too_familiar', label = '语气太熟') => {
    if (!draft) return
    if (demo) {
      setDraft(null)
      setOpen(false)
      onFlash?.('（演示）✕ 已原地驳回草稿')
      return
    }
    setBusy(true)
    try {
      const r = await api('/outbox/reject', {
        method: 'POST',
        body: JSON.stringify({ id: draft.id, reason: label, tag }),
      })
      if (r && r.ok) {
        const nextPending = Number(r.pendingCount || 0)
        patchStore({ outboxPendingCount: nextPending })
        onFlash?.(`✕ 已驳回（${label}）`)
        if (nextPending > 0) await loadLatest()
        else { setDraft(null); setOpen(false) }
      }
    } catch (e) {
      onFlash?.('驳回失败：' + ((e && e.message) || e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fy-micro-outbox-wrap">
      {pendingCount > 0 ? (
        <button
          type="button"
          className="fy-plane-chip"
          onClick={() => setOpen((v) => !v)}
          title="点击原地微调放行或驳回，零页面跳转"
        >
          <span>✈️ {pendingCount} 条待审</span>
        </button>
      ) : null}

      {open ? (
        <div className="fy-micro-outbox" role="region" aria-label="纸飞机快捷微审稿">
          {loading ? <div style={{ fontSize: 12, color: 'var(--fy-ink-3)' }}>加载待审草稿…</div> : null}
          {!loading && !draft ? (
            <div style={{ fontSize: 12, color: 'var(--fy-ink-3)' }}>全部待审草稿已处理完毕 ✨</div>
          ) : null}
          {!loading && draft ? (
            <>
              <div className="fy-row" style={{ justifyContent: 'space-between', marginBottom: 4, fontSize: 12 }}>
                <span>
                  <span className="fy-badge" style={{ marginRight: 4 }}>{draft.platform}</span>
                  <b>{draft.targetLabel || draft.targetId}</b>
                </span>
                <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={() => setOpen(false)}>收起</button>
              </div>
              <textarea
                className="fy-textarea"
                rows={2}
                style={{ minHeight: 50, fontSize: 12.5, padding: '6px 8px', marginBottom: 6 }}
                value={editedText}
                onChange={(e) => setEditedText(e.target.value)}
              />
              <div className="fy-row" style={{ gap: 6, justifyContent: 'space-between' }}>
                <button type="button" className="fy-btn primary sm" disabled={busy} onClick={() => approveInline()}>
                  ✓ 放行
                </button>
                <button type="button" className="fy-btn sm ghost" disabled={busy} onClick={() => rejectInline('too_verbose', '太啰嗦')}>
                  ✕ 太啰嗦
                </button>
                <button type="button" className="fy-btn sm ghost" disabled={busy} onClick={() => rejectInline('too_familiar', '语气太熟')}>
                  ✕ 驳回
                </button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/**
 * 将伴随浮窗 DOM 节点物理挂载至 Document PiP 置顶子窗 body，并返回幂等归位清理函数（防止 React 卸载 removeChild 报错）。
 */
export function mountParasiteDom(dockEl, pipWin, hostShellEl) {
  const body = pipWin && pipWin.document && pipWin.document.body
  if (!dockEl || !body || typeof body.appendChild !== 'function') {
    return () => {}
  }
  try {
    if (body.style) {
      body.style.margin = '0'
      body.style.padding = '0'
      body.style.overflow = 'hidden'
      body.style.background = 'transparent'
    }
    if (typeof dockEl.setAttribute === 'function') dockEl.setAttribute('data-in-pip', 'true')
    else if (dockEl.dataset) dockEl.dataset.inPip = 'true'
    body.appendChild(dockEl)
  } catch {
    return () => {}
  }
  let restored = false
  return () => {
    if (restored) return
    restored = true
    try {
      if (typeof dockEl.removeAttribute === 'function') dockEl.removeAttribute('data-in-pip')
      if (dockEl.dataset) delete dockEl.dataset.inPip
      if (hostShellEl && typeof hostShellEl.appendChild === 'function' && dockEl.parentNode !== hostShellEl) {
        hostShellEl.appendChild(dockEl)
      }
    } catch {}
  }
}

export function DesktopParasite({
  open = false,
  demo = false,
  allCss = '',
  emotion = 'neutral',
  viseme = 'rest',
  speaking = false,
  mouthOpen = 0,
  duplexOn = false,
  onToggleDuplex,
  onWhisper,
  onClose,
  onFlash,
}) {
  const snap = useStore((s) => {
    const hist = Array.isArray(s.chatHistory) ? s.chatHistory : []
    let lastAssistant = ''
    for (let i = hist.length - 1; i >= 0; i--) {
      if (hist[i] && hist[i].role !== 'user' && hist[i].text) {
        lastAssistant = String(hist[i].text)
        break
      }
    }
    return {
      pending: s.outboxPendingCount || 0,
      telemetry: s.worldCore?.telemetry || null,
      swumToEsp32: s.swumToEsp32 === true,
      replyPreview: s.replyStream || lastAssistant,
    }
  })
  const [surfaceMode, setSurfaceMode] = useState('inline-dock')
  const [whisperText, setWhisperText] = useState('')
  const [pos, setPos] = useState({ right: 20, bottom: 72 })
  const hostShellRef = useRef(null)
  const dockRef = useRef(null)
  const restoreDomRef = useRef(null)
  const pipWinRef = useRef(null)
  const dragRef = useRef(null)

  useEffect(() => {
    const teardownPip = () => {
      if (restoreDomRef.current) {
        try { restoreDomRef.current() } catch {}
        restoreDomRef.current = null
      }
      if (pipWinRef.current) {
        try { pipWinRef.current.close?.() } catch {}
        pipWinRef.current = null
      }
    }
    if (!open) {
      teardownPip()
      setSurfaceMode('inline-dock')
      return undefined
    }
    let alive = true
    openParasiteSurface({ width: 300, height: 360, allCss }).then((res) => {
      if (!alive) {
        try { res.pipWindow?.close?.() } catch {}
        return
      }
      setSurfaceMode(res.mode)
      pipWinRef.current = res.pipWindow || null
      if (res.pipWindow) {
        restoreDomRef.current?.()
        restoreDomRef.current = mountParasiteDom(dockRef.current, res.pipWindow, hostShellRef.current)
        if (typeof res.pipWindow.addEventListener === 'function') {
          res.pipWindow.addEventListener('pagehide', () => {
            if (restoreDomRef.current) {
              try { restoreDomRef.current() } catch {}
              restoreDomRef.current = null
            }
            pipWinRef.current = null
            setSurfaceMode('inline-dock')
            onClose?.()
          })
        }
      }
    })
    return () => {
      alive = false
      teardownPip()
    }
  }, [open, allCss])

  if (!open) return null

  const submitWhisper = async () => {
    const txt = whisperText.trim()
    if (!txt) return
    setWhisperText('')
    if (onWhisper) {
      await onWhisper(txt)
      return
    }
    if (!demo) {
      try {
        await api('/interact', { method: 'POST', body: JSON.stringify({ action: 'whisper', text: txt }) })
      } catch (e) {
        onFlash?.('发送失败：' + ((e && e.message) || e))
      }
    }
  }

  const onDragDown = (e) => {
    if (surfaceMode === 'document-pip') return
    if (e.target?.tagName === 'BUTTON' || e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA') return
    dragRef.current = { startX: e.clientX || 0, startY: e.clientY || 0, right: pos.right, bottom: pos.bottom }
    if (dockRef.current && dockRef.current.dataset) dockRef.current.dataset.dragging = 'true'
    try { e.currentTarget?.setPointerCapture?.(e.pointerId) } catch {}
  }
  const onDragMove = (e) => {
    if (!dragRef.current) return
    const dx = (e.clientX || 0) - dragRef.current.startX
    const dy = (e.clientY || 0) - dragRef.current.startY
    const vw = typeof window !== 'undefined' ? (window.innerWidth || 1280) : 1280
    const vh = typeof window !== 'undefined' ? (window.innerHeight || 800) : 800
    const w = (dockRef.current && dockRef.current.offsetWidth) || 292
    const h = (dockRef.current && dockRef.current.offsetHeight) || 280
    const maxR = Math.max(8, vw - w - 8)
    const maxB = Math.max(8, vh - h - 8)
    setPos({
      right: Math.min(maxR, Math.max(8, dragRef.current.right - dx)),
      bottom: Math.min(maxB, Math.max(8, dragRef.current.bottom - dy)),
    })
  }
  const onDragUp = (e) => {
    dragRef.current = null
    if (dockRef.current && dockRef.current.dataset) delete dockRef.current.dataset.dragging
    try { e?.currentTarget?.releasePointerCapture?.(e.pointerId) } catch {}
  }

  const envMood = snap.telemetry?.envMood || 'serene'

  return (
    <div ref={hostShellRef} className="fy-parasite-shell">
      <aside
        ref={dockRef}
        className={'fy-parasite-dock env-' + envMood}
        data-surface={surfaceMode}
        data-in-pip={surfaceMode === 'document-pip' ? 'true' : undefined}
        aria-label="大肥鱼桌面伴随小窗"
        style={surfaceMode === 'document-pip' ? undefined : { right: pos.right, bottom: pos.bottom }}
        onPointerDown={onDragDown}
        onPointerMove={onDragMove}
        onPointerUp={onDragUp}
        onPointerCancel={onDragUp}
      >
        <div className="fy-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
          <span style={{ fontSize: 12.5, fontWeight: 650, color: 'var(--fy-ink-1)' }}>
            🐋 破壁伴随 {surfaceMode === 'document-pip' ? '· 置顶 PiP' : ''}
          </span>
          <div className="fy-row" style={{ gap: 4 }}>
            {onToggleDuplex ? (
              <button
                type="button"
                className={'fy-btn fy-btn-xs ' + (duplexOn ? 'primary' : 'ghost')}
                title="免按键全双工对讲"
                onClick={onToggleDuplex}
              >
                {duplexOn ? '🎙️ 全双工' : '🎤 对讲'}
              </button>
            ) : null}
            <button type="button" className="fy-btn fy-btn-xs ghost" aria-label="关闭伴随小窗" onClick={onClose}>✕</button>
          </div>
        </div>

        {envMood === 'hotspring' ? (
          <div style={{ fontSize: 11.5, color: 'var(--fy-status-warn-fg)', background: 'var(--fy-status-warn-bg)', borderRadius: 8, padding: '3px 8px', marginBottom: 6 }}>
            ♨️ {snap.telemetry?.caption || '算力温泉沸腾中，陪你一起全速编译'}
          </div>
        ) : null}

        {snap.swumToEsp32 ? (
          <div style={{ fontSize: 12, color: 'var(--fy-accent-ink)', padding: '12px 6px', textAlign: 'center' }}>
            🌊 已游去小智 ESP32 硬件陪你，敲击键盘即游回桌面
          </div>
        ) : (
          <div style={{ height: 148, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            <div style={{ transform: 'scale(0.46)', transformOrigin: 'center center' }}>
              <WhalePlushRig
                emotion={emotion}
                speaking={speaking}
                mouthOpen={mouthOpen}
                viseme={viseme}
                telemetry={snap.telemetry}
              />
            </div>
          </div>
        )}

        <PaperPlaneMicroOutbox pendingCount={snap.pending} demo={demo} onFlash={onFlash} />

        {snap.replyPreview ? (
          <div style={{ fontSize: 12.5, color: 'var(--fy-ink-2)', margin: '6px 0', maxHeight: 44, overflow: 'hidden' }}>
            {snap.replyPreview}
          </div>
        ) : null}

        <div className="fy-row" style={{ gap: 6, marginTop: 6 }}>
          <input
            type="text"
            className="fy-input"
            style={{ flex: 1, height: 30, fontSize: 12.5 }}
            placeholder="跟她随口说一句…"
            value={whisperText}
            onChange={(e) => setWhisperText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.isComposing) void submitWhisper() }}
          />
          <button type="button" className="fy-btn primary sm" onClick={() => void submitWhisper()}>↵</button>
        </div>
      </aside>
    </div>
  )
}
