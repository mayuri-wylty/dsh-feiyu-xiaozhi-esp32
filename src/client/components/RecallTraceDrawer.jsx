// 世界页大脑神经追踪器抽屉（M7）：展示单次回复命中的记忆节点、权重分与被拦截的隐私条目。
import { useEffect, useState } from '../lib/react.js'
import { api } from '../lib/api.js'

export function RecallTraceDrawer({ open, traceId, onClose }) {
  const [trace, setTrace] = useState(null)
  const [recent, setRecent] = useState([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open) return
    let alive = true
    setLoading(true)
    const url = traceId ? ('/world/recall-trace?id=' + encodeURIComponent(traceId)) : '/world/recall-trace?limit=10'
    api(url).then((r) => {
      if (!alive || !r?.ok) return
      if (r.trace) setTrace(r.trace)
      else if (Array.isArray(r.traces)) {
        setRecent(r.traces)
        setTrace(r.traces[0] || null)
      }
    }).catch(() => {}).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [open, traceId])

  if (!open) return null

  return (
    <div className="fy-drawer-backdrop" role="dialog" aria-modal="true" aria-label="大脑神经追踪器">
      <div className="fy-drawer-panel fy-trace-drawer">
        <div className="fy-drawer-head">
          <div>
            <h3>大脑神经追踪器（Recall Trace）</h3>
            <p className="fy-muted">查看本次回复召回的记忆源、权重分与跨平台隐私拦截记录。</p>
          </div>
          <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={onClose}>✕</button>
        </div>

        <div className="fy-drawer-body">
          {loading ? <div className="fy-empty-hint">追踪中…</div> : null}
          {!loading && !trace ? <div className="fy-empty-hint">暂无最近的神经追踪记录，发一句悄悄话试试吧。</div> : null}
          {!loading && trace ? (
            <div className="fy-trace-detail">
              <div className="fy-trace-meta">
                <span className="fy-badge">{trace.platform}</span>
                <span className="fy-badge">总闸: {trace.guardMode}</span>
                <span className="fy-muted">耗时 {trace.durationMs}ms · 候选 {trace.totalCandidates} 条</span>
              </div>
              <div className="fy-trace-box">
                <div className="fy-trace-lbl">输入触发</div>
                <div>{trace.query || '—'}</div>
              </div>
              <div className="fy-trace-box">
                <div className="fy-trace-lbl">命中记忆节点（{trace.hits?.length || 0}）</div>
                {(trace.hits || []).length === 0 ? (
                  <div className="fy-muted">本次直接基于当前上下文回复，未额外命中长期记忆。</div>
                ) : (trace.hits || []).map((h, i) => (
                  <div key={h.id || i} className="fy-trace-hit">
                    <span className="fy-badge">{h.scope}</span>
                    <span className="fy-trace-score">w={h.score}</span>
                    <span>{h.text}</span>
                  </div>
                ))}
              </div>
              <div className="fy-trace-box">
                <div className="fy-trace-lbl">隐私防火墙拦截（{trace.blocked?.length || 0}）</div>
                {(trace.blocked || []).length === 0 ? (
                  <div className="fy-muted">无跨平台隐私条目被拦截。</div>
                ) : (trace.blocked || []).map((b, i) => (
                  <div key={b.id || i} className="fy-trace-blocked">
                    <span>🛡️ [{b.scope}] {b.reason}</span>
                  </div>
                ))}
              </div>
              {recent.length > 1 ? (
                <div className="fy-trace-recent">
                  <div className="fy-trace-lbl">最近追踪切换</div>
                  {recent.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className={'fy-pill' + (trace.id === r.id ? ' is-active' : '')}
                      onClick={() => setTrace(r)}
                    >
                      {String(r.query || r.id).slice(0, 16)}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
