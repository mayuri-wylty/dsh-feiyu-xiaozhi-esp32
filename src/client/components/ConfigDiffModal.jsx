// 结构化配置 Diff 审批弹窗（M5）：红绿高亮展示将变更的路径与风险等级，确认后原子写盘。
export function ConfigDiffModal({ open, title, description, diff = [], highRiskCount = 0, busy, onConfirm, onCancel }) {
  if (!open) return null

  const fmt = (v) => {
    if (v === null || v === undefined) return '（未设）'
    if (typeof v === 'object') return JSON.stringify(v)
    return String(v)
  }

  return (
    <div className="fy-modal-backdrop" role="dialog" aria-modal="true" aria-label={title || '配置变更预览'}>
      <div className="fy-modal-card fy-diff-modal">
        <div className="fy-modal-head">
          <div>
            <h3>{title || '确认配置变更'}</h3>
            {description ? <p className="fy-muted">{description}</p> : null}
          </div>
          <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={onCancel}>✕</button>
        </div>

        {highRiskCount > 0 ? (
          <div className="fy-risk-banner">
            ⚠️ 包含 {highRiskCount} 项高风险变更（如放宽外发或开启自主调度），请确认无误后再应用。
          </div>
        ) : null}

        {diff.length === 0 ? (
          <div className="fy-empty-hint">当前配置已与该预设一致，无需修改。</div>
        ) : (
          <div className="fy-diff-list">
            {diff.map((row) => (
              <div key={row.path} className={'fy-diff-row risk-' + (row.risk || 'low')}>
                <div className="fy-diff-path">
                  <code>{row.path}</code>
                  {row.risk === 'high' ? <span className="fy-badge fy-badge-danger">高风险</span> : null}
                  {row.risk === 'medium' ? <span className="fy-badge fy-badge-warn">中风险</span> : null}
                </div>
                <div className="fy-diff-vals">
                  <span className="fy-diff-del">- {fmt(row.before)}</span>
                  <span className="fy-diff-arrow">→</span>
                  <span className="fy-diff-add">+ {fmt(row.after)}</span>
                </div>
                {row.reason ? <div className="fy-diff-reason">{row.reason}</div> : null}
              </div>
            ))}
          </div>
        )}

        <div className="fy-modal-foot">
          <button type="button" className="fy-btn fy-btn-ghost" disabled={!!busy} onClick={onCancel}>取消</button>
          <button
            type="button"
            className={'fy-btn ' + (highRiskCount > 0 ? 'fy-btn-danger' : 'fy-btn-primary')}
            disabled={!!busy || diff.length === 0}
            onClick={onConfirm}
          >
            {busy ? '正在应用…' : '确认并原子应用'}
          </button>
        </div>
      </div>
    </div>
  )
}
