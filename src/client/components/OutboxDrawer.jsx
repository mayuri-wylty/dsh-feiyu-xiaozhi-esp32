// Staging Outbox 外发审稿台抽屉（M5）：查看触发上下文、在线微调草稿、一键放行或驳回。
import { useCallback, useEffect, useState } from '../lib/react.js'
import { api } from '../lib/api.js'
import { patchStore } from '../lib/store.js'

const STATUS_TABS = [
  { id: 'pending', label: '待审' },
  { id: 'sent', label: '已放行' },
  { id: 'rejected', label: '已驳回' },
  { id: 'all', label: '全部' },
]

export function OutboxDrawer({ open, onClose, onFlash }) {
  const [statusTab, setStatusTab] = useState('pending')
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)
  const [edits, setEdits] = useState({})
  const [busyId, setBusyId] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const r = await api('/outbox?status=' + encodeURIComponent(statusTab) + '&limit=50')
      if (r && r.ok) {
        setItems(Array.isArray(r.items) ? r.items : [])
        patchStore({ outboxPendingCount: Number(r.pendingCount || 0) })
      }
    } catch (e) {
      onFlash?.('读取审稿队列失败：' + ((e && e.message) || e), true)
    } finally {
      setLoading(false)
    }
  }, [statusTab, onFlash])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  if (!open) return null

  const approve = async (item) => {
    setBusyId(item.id)
    try {
      const editedText = edits[item.id] !== undefined ? edits[item.id] : undefined
      const r = await api('/outbox/approve', { method: 'POST', body: JSON.stringify({ id: item.id, editedText }) })
      if (r && r.ok) {
        onFlash?.(r.idempotent ? '该条已放行（幂等跳过）' : '已审批并投递外发')
        patchStore({ outboxPendingCount: Number(r.pendingCount || 0) })
        await load()
      } else {
        onFlash?.('放行失败：' + (r?.error || '未知错误'), true)
      }
    } catch (e) {
      onFlash?.('放行失败：' + ((e && e.message) || e), true)
    } finally {
      setBusyId('')
    }
  }

  const reject = async (item) => {
    setBusyId(item.id)
    try {
      const r = await api('/outbox/reject', { method: 'POST', body: JSON.stringify({ id: item.id, reason: '面板手动驳回' }) })
      if (r && r.ok) {
        onFlash?.('已驳回并记录负反馈')
        patchStore({ outboxPendingCount: Number(r.pendingCount || 0) })
        await load()
      }
    } catch (e) {
      onFlash?.('驳回失败：' + ((e && e.message) || e), true)
    } finally {
      setBusyId('')
    }
  }

  const batchReject = async () => {
    setBusyId('__batch__')
    try {
      const r = await api('/outbox/batch', { method: 'POST', body: JSON.stringify({ action: 'reject', reason: '一键清空待审' }) })
      if (r && r.ok) {
        onFlash?.(`已批量驳回 ${r.affected || 0} 条待审草稿`)
        patchStore({ outboxPendingCount: Number(r.pendingCount || 0) })
        await load()
      }
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="fy-drawer-backdrop" role="dialog" aria-modal="true" aria-label="外发审稿台">
      <div className="fy-drawer-panel fy-outbox-drawer">
        <div className="fy-drawer-head">
          <div>
            <h3>外发审稿台（Staging Outbox）</h3>
            <p className="fy-muted">审稿模式下拦截的所有对外发言均在此等待确认，支持微调后一键放行。</p>
          </div>
          <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={onClose}>✕</button>
        </div>

        <div className="fy-drawer-toolbar">
          <div className="fy-tab-pills">
            {STATUS_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={'fy-pill' + (statusTab === t.id ? ' is-active' : '')}
                onClick={() => setStatusTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="fy-drawer-actions">
            <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={() => void load()}>刷新</button>
            {statusTab === 'pending' && items.length > 0 ? (
              <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" disabled={busyId === '__batch__'} onClick={batchReject}>
                全部驳回
              </button>
            ) : null}
          </div>
        </div>

        <div className="fy-drawer-body">
          {loading ? <div className="fy-empty-hint">加载中…</div> : null}
          {!loading && items.length === 0 ? (
            <div className="fy-empty-hint">当前分类暂无外发草稿。</div>
          ) : null}
          {!loading && items.map((item) => {
            const val = edits[item.id] !== undefined ? edits[item.id] : (item.editedText || item.draftText)
            const isPending = item.status === 'pending'
            return (
              <div key={item.id} className={'fy-outbox-card status-' + item.status}>
                <div className="fy-outbox-meta">
                  <span className="fy-badge">{item.platform}</span>
                  <span className="fy-outbox-target">{item.targetLabel || item.targetId}</span>
                  <span className="fy-outbox-status">{item.status}</span>
                </div>
                {item.triggerSummary ? <div className="fy-outbox-trigger">触发：{item.triggerSummary}</div> : null}
                {isPending ? (
                  <textarea
                    className="fy-outbox-editor"
                    rows={3}
                    value={val}
                    onChange={(e) => setEdits((m) => Object.assign({}, m, { [item.id]: e.target.value }))}
                  />
                ) : (
                  <div className="fy-outbox-text">{val}</div>
                )}
                {isPending ? (
                  <div className="fy-outbox-ops">
                    <button type="button" className="fy-btn fy-btn-primary fy-btn-xs" disabled={busyId === item.id} onClick={() => void approve(item)}>
                      ✓ 放行发送
                    </button>
                    <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" disabled={busyId === item.id} onClick={() => void reject(item)}>
                      ✕ 驳回
                    </button>
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
