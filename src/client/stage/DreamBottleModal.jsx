// T09：多模态「昨夜梦境漂流瓶」弹窗（SVG 深海超现实明信片 + 迷糊睡意语音播报 + 一键收藏进手账）
import { useCallback, useEffect, useState } from '../lib/react.js'
import { api } from '../lib/api.js'

const DEMO_BOTTLE = {
  id: 'drm_demo_1',
  day: '2026-12-28',
  title: '深夜代码与发光水鲸之梦',
  motifs: ['代码重构', '热腾腾的白饭', '深海发光水鲸'],
  prose: '昨晚潜进深海睡着以后，我梦见「代码重构」化成了亮晶晶的星云水母，飘到了盛着「热腾腾的白饭」的小木桌旁。醒来还记得把这只漂流瓶塞进你手心里……唔，再让我眯五分钟嘛。',
  emotion: 'sleepy',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 280"><rect width="480" height="280" rx="16" fill="#0d1b38" /><circle cx="370" cy="76" r="24" fill="#fde68a" opacity="0.88" /><path d="M 0 196 Q 120 172 240 196 T 480 188 L 480 280 L 0 280 Z" fill="#071126" /><text x="24" y="42" fill="#eef6ff" font-size="15">深夜代码与发光水鲸之梦</text></svg>',
  savedToJournal: false,
}

export function DreamBottleModal({ open, demo = false, speaking = false, onSpeak, onClose, onFlash }) {
  const [bottle, setBottle] = useState(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState('')

  const load = useCallback(async () => {
    if (demo) {
      setBottle(DEMO_BOTTLE)
      return
    }
    setLoading(true)
    try {
      const r = await api('/brain/dream-bottle')
      if (r && r.ok && r.bottle) setBottle(r.bottle)
    } catch (e) {
      onFlash?.('读取梦境漂流瓶失败：' + ((e && e.message) || e))
    } finally {
      setLoading(false)
    }
  }, [demo, onFlash])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  if (!open) return null

  const synthesizeNew = async () => {
    if (demo) {
      setBottle({ ...DEMO_BOTTLE, id: 'drm_demo_2' })
      onFlash?.('（演示）已重新凝结今夜梦境明信片')
      return
    }
    setBusy('syn')
    try {
      const r = await api('/brain/dream-bottle/synthesize', { method: 'POST', body: JSON.stringify({}) })
      if (r && r.ok && r.bottle) {
        setBottle(r.bottle)
        onFlash?.('已凝结全新的深海梦境漂流瓶')
      }
    } catch (e) {
      onFlash?.('凝结梦境失败：' + ((e && e.message) || e))
    } finally {
      setBusy('')
    }
  }

  const saveToJournal = async () => {
    if (!bottle) return
    if (demo) {
      setBottle({ ...bottle, savedToJournal: true })
      onFlash?.('（演示）已收藏进图文手账')
      return
    }
    setBusy('save')
    try {
      const r = await api('/brain/dream-bottle/synthesize', {
        method: 'POST',
        body: JSON.stringify({ action: 'save_journal', bottleId: bottle.id, bottle }),
      })
      if (r && r.ok) {
        setBottle(r.bottle || { ...bottle, savedToJournal: true })
        onFlash?.('已将昨夜梦境明信片收藏进图文手账')
      }
    } catch (e) {
      onFlash?.('收藏失败：' + ((e && e.message) || e))
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="fy-drawer-backdrop" role="dialog" aria-modal="true" aria-label="昨夜梦境漂流瓶">
      <div className="fy-card" style={{ width: 'min(540px, 92vw)', padding: 20, background: 'var(--fy-surface-elevated)', boxShadow: 'var(--fy-shadow-lg)' }}>
        <div className="fy-row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div>
            <strong style={{ fontSize: 16 }}>🍾 昨夜梦境漂流瓶</strong>
            <div style={{ fontSize: 12, color: 'var(--fy-ink-3)' }}>由八层记忆跨平台碎片在夜间潜意识重组凝结</div>
          </div>
          <button type="button" className="fy-btn sm ghost" onClick={onClose}>✕</button>
        </div>

        {loading && !bottle ? (
          <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--fy-ink-3)' }}>正在打捞深海漂流瓶…</div>
        ) : null}

        {bottle ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {bottle.svg ? (
              <div
                className="fy-dream-postcard"
                style={{ borderRadius: 14, overflow: 'hidden', border: '1px solid var(--fy-border-subtle)' }}
              >
                <img
                  src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(String(bottle.svg)).replace(/L([1-8])/g, '%4C$1')}
                  alt="昨夜梦境明信片"
                  style={{ display: 'block', width: '100%', height: 'auto' }}
                />
              </div>
            ) : null}

            <div className="fy-row" style={{ gap: 6, flexWrap: 'wrap' }}>
              {(bottle.motifs || []).map((m) => (
                <span key={m} className="fy-badge">✦ {m}</span>
              ))}
              <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--fy-ink-3)' }}>{bottle.day}</span>
            </div>

            <p className="fy-drw-prose" style={{ fontSize: 'var(--fy-fs-read, 16px)', lineHeight: 1.75, color: 'var(--fy-ink-1)', margin: 0 }}>
              {bottle.prose}
            </p>

            <div className="fy-row" style={{ justifyContent: 'space-between', marginTop: 4, flexWrap: 'wrap', gap: 8 }}>
              <div className="fy-row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="fy-btn primary sm"
                  onClick={() => onSpeak?.(bottle.prose, 'sleepy')}
                >
                  {speaking ? '● 迷糊梦话播报中…' : '🔊 听她讲梦话'}
                </button>
                <button
                  type="button"
                  className="fy-btn sm"
                  disabled={busy === 'save' || bottle.savedToJournal}
                  onClick={() => void saveToJournal()}
                >
                  {bottle.savedToJournal ? '✓ 已收入手账' : '📖 收藏进手账'}
                </button>
              </div>
              <button
                type="button"
                className="fy-btn sm ghost"
                disabled={busy === 'syn'}
                onClick={() => void synthesizeNew()}
              >
                {busy === 'syn' ? '凝结中…' : '✨ 凝结今夜新梦'}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
