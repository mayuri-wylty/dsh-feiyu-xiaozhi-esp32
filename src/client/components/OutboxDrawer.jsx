// Staging Outbox 外发审稿台抽屉（M5 + V3 T10 改稿自学习与快捷驳回分寸标签）：
// 查看触发上下文、在线微调草稿、一键放行或按分寸原因驳回，并可随时展开查看/启停大肥鱼已学会的社交分寸规则。
import { useCallback, useEffect, useState } from '../lib/react.js'
import { api } from '../lib/api.js'
import { patchStore } from '../lib/store.js'

const STATUS_TABS = [
  { id: 'pending', label: '待审' },
  { id: 'sent', label: '已放行' },
  { id: 'rejected', label: '已驳回' },
  { id: 'all', label: '全部' },
]

export const REJECT_QUICK_TAGS = [
  { tag: 'too_verbose', label: '太啰嗦' },
  { tag: 'too_familiar', label: '语气太熟' },
  { tag: 'should_not_reply', label: '不该接话' },
  { tag: 'privacy_sensitive', label: '隐私敏感' },
]

export function OutboxDrawer({ open, demo = false, onClose, onFlash }) {
  const [statusTab, setStatusTab] = useState('pending')
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)
  const [edits, setEdits] = useState({})
  const [busyId, setBusyId] = useState('')
  const [rulesOpen, setRulesOpen] = useState(false)
  const [rules, setRules] = useState([])

  const load = useCallback(async () => {
    if (demo) {
      setItems([{ id: 'obx_demo_1', platform: 'wechat', targetLabel: '王老师', status: 'pending', draftText: '好的呀～本鲸马上帮你查一下哈！' }])
      return
    }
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
  }, [statusTab, demo, onFlash])

  const loadRules = useCallback(async () => {
    if (demo) { setRules([]); return }
    try {
      const r = await api('/outbox/learned-rules')
      if (r && r.ok) setRules(Array.isArray(r.items) ? r.items : [])
    } catch {}
  }, [demo])

  useEffect(() => {
    if (open) {
      void load()
      void loadRules()
    }
  }, [open, load, loadRules])

  if (!open) return null

  const approve = async (item) => {
    const editedText = edits[item.id] !== undefined ? edits[item.id] : undefined
    const effective = editedText !== undefined ? editedText : (item.editedText || item.draftText || '')
    if (!String(effective).trim()) {
      onFlash?.('正文为空，无法放行', true)
      return
    }
    if (demo) {
      setItems((prev) => prev.filter((x) => x.id !== item.id))
      onFlash?.('（演示）✓ 已模拟放行草稿，未发出真实请求')
      return
    }
    setBusyId(item.id)
    try {
      const isModified = typeof editedText === 'string' && editedText.trim() !== String(item.draftText || '').trim()
      const r = await api('/outbox/approve', { method: 'POST', body: JSON.stringify({ id: item.id, editedText }) })
      if (r && r.ok) {
        const learned = Array.isArray(r.learnedRules) && r.learnedRules.length > 0
        onFlash?.(
          r.idempotent
            ? '该条已放行（幂等跳过）'
            : (learned || isModified ? '✓ 已放行，并记住你对该联系人的语气微调' : '✓ 已审批并投递外发')
        )
        patchStore({ outboxPendingCount: Number(r.pendingCount || 0) })
        await load()
        if (learned) void loadRules()
      } else {
        onFlash?.('放行失败：' + (r?.error || '未知错误'), true)
      }
    } catch (e) {
      onFlash?.('放行失败：' + ((e && e.message) || e), true)
    } finally {
      setBusyId('')
    }
  }

  const reject = async (item, tag = '', label = '面板手动驳回') => {
    if (demo) {
      setItems((prev) => prev.filter((x) => x.id !== item.id))
      onFlash?.('（演示）已模拟驳回，未发出真实请求')
      return
    }
    setBusyId(item.id)
    try {
      const r = await api('/outbox/reject', {
        method: 'POST',
        body: JSON.stringify({ id: item.id, reason: label, tag }),
      })
      if (r && r.ok) {
        const learned = Array.isArray(r.learnedRules) && r.learnedRules.length > 0
        onFlash?.(learned ? `✓ 已驳回（${label}），大肥鱼已记住该社交分寸` : '已驳回并记录负反馈')
        patchStore({ outboxPendingCount: Number(r.pendingCount || 0) })
        await load()
        if (learned) void loadRules()
      }
    } catch (e) {
      onFlash?.('驳回失败：' + ((e && e.message) || e), true)
    } finally {
      setBusyId('')
    }
  }

  const toggleRule = async (rule) => {
    if (demo) return
    try {
      const r = await api('/outbox/learned-rules', {
        method: 'POST',
        body: JSON.stringify({ id: rule.id, enabled: !rule.enabled }),
      })
      if (r && r.ok) {
        setRules((prev) => prev.map((x) => (x.id === rule.id ? { ...x, enabled: !x.enabled } : x)))
        onFlash?.(!rule.enabled ? '✓ 已启用该社交分寸规则' : '已暂停该社交分寸规则')
      }
    } catch (e) {
      onFlash?.('更新规则失败：' + ((e && e.message) || e), true)
    }
  }

  const batchReject = async () => {
    if (demo) {
      setItems([])
      onFlash?.('（演示）已模拟清空待审')
      return
    }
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
            <p className="fy-muted">审稿模式下拦截的所有对外发言均在此确认；你的每次删改都会自动沉淀为对该联系人的说话分寸。当前一键直发仅支持 QQ，其他平台仅支持改稿归档与偏好学习。</p>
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
            <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={() => setRulesOpen((v) => !v)}>
              🧠 已学会分寸 ({rules.filter((x) => x.enabled !== false).length}) {rulesOpen ? '▴' : '▾'}
            </button>
            <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={() => void load()}>刷新</button>
            {statusTab === 'pending' && items.length > 0 ? (
              <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" disabled={busyId === '__batch__'} onClick={batchReject}>
                全部驳回
              </button>
            ) : null}
          </div>
        </div>

        {rulesOpen ? (
          <div style={{ padding: '8px 16px', borderBottom: '1px solid var(--fy-border-subtle)', background: 'var(--fy-surface-subtle)' }}>
            {rules.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--fy-ink-3)' }}>暂无自动提炼的社交分寸规则（当你改短句子、去掉颜文字、改尊称或点原因驳回时会自动学习）。</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 150, overflowY: 'auto' }}>
                {rules.map((rl) => (
                  <div key={rl.id} className="fy-row" style={{ justifyContent: 'space-between', fontSize: 12.5, opacity: rl.enabled === false ? 0.55 : 1 }}>
                    <span>
                      <span className="fy-badge" style={{ marginRight: 6 }}>{rl.platform}:{rl.targetLabel || rl.targetId}</span>
                      <span>{rl.ruleText}</span>
                    </span>
                    <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={() => void toggleRule(rl)}>
                      {rl.enabled === false ? '启用' : '暂停'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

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
                  <div className="fy-outbox-ops" style={{ flexWrap: 'wrap', gap: 6 }}>
                    <button
                      type="button"
                      className="fy-btn fy-btn-primary fy-btn-xs"
                      disabled={busyId === item.id || !String(val || '').trim()}
                      title={!String(val || '').trim() ? '正文为空，无法放行' : undefined}
                      onClick={() => void approve(item)}
                    >
                      ✓ 放行发送
                    </button>
                    <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" disabled={busyId === item.id} onClick={() => void reject(item)}>
                      ✕ 驳回
                    </button>
                    {REJECT_QUICK_TAGS.map((qt) => (
                      <button
                        key={qt.tag}
                        type="button"
                        className="fy-btn fy-btn-ghost fy-btn-xs"
                        disabled={busyId === item.id}
                        title={`以「${qt.label}」驳回并自动让大肥鱼记住该联系人的分寸`}
                        onClick={() => void reject(item, qt.tag, qt.label)}
                      >
                        驳回·{qt.label}
                      </button>
                    ))}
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
