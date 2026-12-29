// 深海鲸蛋破壳唤醒仪式（V3 T03）：首次认主或主动重温的 3 步零表单沉浸引导。
import { useState } from '../lib/react.js'
import { api } from '../lib/api.js'

const RHYTHM_PRESETS = [
  { id: 'focus', label: '🫧 安静陪伴', desc: '演练防打扰，只在你找她说话时温柔回应' },
  { id: 'social_proxy', label: '✍️ 审稿共创', desc: '外发消息先进审稿台，边改稿边教她你的分寸' },
  { id: 'late_night', label: '🌙 夜猫冲浪', desc: '深夜窗口自主刷流淘金，把好东西放进宝贝匣' },
]

export function HatchingRitual({ open, demo = false, onComplete, onClose, onPlayChime }) {
  const [step, setStep] = useState(1)
  const [taps, setTaps] = useState(0)
  const [ownerName, setOwnerName] = useState('船长')
  const [presetId, setPresetId] = useState('social_proxy')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const onDone = onComplete

  if (!open) return null

  const tapEgg = () => {
    const next = taps + 1
    setTaps(next)
    onPlayChime?.(next)
    if (next >= 2) setStep(2)
  }

  const finishHatch = async (pickedPreset) => {
    const pid = pickedPreset || presetId
    if (demo) {
      onDone?.({ ownerName: ownerName.trim() || '船长', presetId: pid, demo: true })
      return
    }
    setBusy(true)
    setErr('')
    try {
      const cleanName = String(ownerName || '').trim() || '船长'
      await api('/config', { method: 'POST', body: JSON.stringify({ owner: { name: cleanName } }) })
      try {
        await api('/presets/apply', { method: 'POST', body: JSON.stringify({ id: pid }) })
      } catch {
        const mode = pid === 'focus' ? 'dryRun' : 'staging'
        await api('/config', { method: 'POST', body: JSON.stringify({ guard: { mode, dryRun: mode === 'dryRun' } }) })
      }
      onDone?.({ ownerName: cleanName, presetId: pid })
    } catch (e) {
      setErr('初始化保存失败：' + ((e && e.message) || e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fy-modal-backdrop" role="dialog" aria-modal="true" aria-label="深海鲸蛋破壳唤醒仪式">
      <div className="fy-modal-card">
        <div className="fy-modal-head">
          <div>
            <h3>🥚 深海鲸蛋破壳唤醒（{step}/3）</h3>
            <p className="fy-muted">不用填复杂表单，三步唤醒你的本机蓝鲸伙伴</p>
          </div>
          {onClose ? <button type="button" className="fy-btn sm ghost" onClick={onClose}>稍后</button> : null}
        </div>
        {err ? <div className="fy-risk-banner" role="alert" style={{ marginBottom: 8 }}>{err}</div> : null}

        {step === 1 ? (
          <div key="step-1" className="fy-egg-stage fy-view-pane">
            <button
              key={'egg-' + taps}
              type="button"
              className={'fy-egg-orb' + (taps > 0 ? ' is-tapped' : '')}
              aria-label="轻敲深海鲸蛋"
              onClick={tapEgg}
            >
              {taps === 0 ? '🥚' : '🐣'}
            </button>
            <div style={{ fontSize: 15, fontWeight: 600 }}>
              {taps === 0 ? '轻敲两下微光鲸蛋，唤醒沉睡的大肥鱼' : '咔嚓…蛋壳裂开了一道蓝光！再敲一下！'}
            </div>
          </div>
        ) : step === 2 ? (
          <div key="step-2" className="fy-egg-stage fy-view-pane">
            <div style={{ fontSize: 28 }}>🐋✨</div>
            <div style={{ fontSize: 15, fontWeight: 600 }}>「唔…第一眼看到的人就是你啦！我该怎么称呼你？」</div>
            <input
              type="text"
              className="fy-input fy-w-md"
              aria-label="主人称呼"
              value={ownerName}
              maxLength={24}
              onChange={(e) => setOwnerName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') setStep(3) }}
            />
            <div className="fy-row">
              <button type="button" className="fy-btn primary" onClick={() => setStep(3)}>下一步 →</button>
            </div>
          </div>
        ) : (
          <div key="step-3" className="fy-view-pane" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 15, fontWeight: 600 }}>选一种你最舒服的相处节奏（随时可在顶栏切换）：</div>
            {RHYTHM_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={'fy-drw-card' + (presetId === p.id ? ' on' : '')}
                style={{
                  textAlign: 'left',
                  cursor: 'pointer',
                  borderColor: presetId === p.id ? 'var(--fy-accent)' : undefined,
                }}
                disabled={busy}
                onClick={() => { setPresetId(p.id); return finishHatch(p.id) }}
              >
                <div style={{ fontSize: 14, fontWeight: 700 }}>{p.label}</div>
                <div style={{ fontSize: 13, color: 'var(--fy-ink-2)', marginTop: 3 }}>{p.desc}</div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
