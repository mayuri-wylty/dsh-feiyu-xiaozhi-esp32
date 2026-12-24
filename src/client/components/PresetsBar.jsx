// 情景预设快捷切换栏（M5）：点击预设先触发 ConfigDiffModal 预览，确认后原子应用并支持一键撤销。
import { useEffect, useState } from '../lib/react.js'
import { api } from '../lib/api.js'

export function PresetsBar({ onPreviewDiff, lastSnapshotId, onRollback, busy, initialData = null, skipInitialFetch = false }) {
  const [presets, setPresets] = useState(() => (Array.isArray(initialData?.presets) ? initialData.presets : []))
  const [activeId, setActiveId] = useState(() => (initialData?.activeId || null))

  useEffect(() => {
    if (initialData && Array.isArray(initialData.presets)) {
      setPresets(initialData.presets)
      setActiveId(initialData.activeId || null)
    }
  }, [initialData])

  useEffect(() => {
    if (skipInitialFetch && !lastSnapshotId) return undefined
    let alive = true
    api('/presets').then((r) => {
      if (!alive || !r?.ok) return
      setPresets(Array.isArray(r.presets) ? r.presets : [])
      setActiveId(r.activeId || null)
    }).catch(() => {})
    return () => { alive = false }
  }, [lastSnapshotId, skipInitialFetch])

  if (!presets.length) return null

  return (
    <div className="fy-presets-bar" role="region" aria-label="情景预设快捷栏">
      <span className="fy-presets-label">情景预设</span>
      <div className="fy-presets-list">
        {presets.map((p) => {
          const active = activeId === p.id
          return (
            <button
              key={p.id}
              type="button"
              className={'fy-preset-chip' + (active ? ' is-active' : '')}
              disabled={!!busy}
              title={p.description || p.name}
              onClick={() => onPreviewDiff?.(p)}
            >
              <span className="fy-preset-ico">{p.icon || '✨'}</span>
              <span>{p.name}</span>
            </button>
          )
        })}
      </div>
      {lastSnapshotId ? (
        <button
          type="button"
          className="fy-btn fy-btn-ghost fy-btn-xs"
          disabled={!!busy}
          onClick={() => onRollback?.(lastSnapshotId)}
        >
          撤销上次切换
        </button>
      ) : null}
    </div>
  )
}
