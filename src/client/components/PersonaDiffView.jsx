// 人格进化史红绿 Git Diff 与一键 Revert 视图（M6）。
import { useCallback, useEffect, useState } from '../lib/react.js'
import { api } from '../lib/api.js'
import { relTime } from '../lib/utils.js'

export function PersonaDiffView({ demo, onFlash }) {
  const [versions, setVersions] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [diff, setDiff] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  const loadHistory = useCallback(async () => {
    if (demo) {
      setVersions([
        { id: 'pv_demo_2', at: Date.now() - 3600_000, author: 'user', note: '新增深夜看海习惯', hash: 'b2c4d6' },
        { id: 'pv_demo_1', at: Date.now() - 86400_000, author: 'user', note: '初始大肥鱼人设', hash: 'a1b2c3' },
      ])
      setSelectedId('pv_demo_1')
      setDiff({
        from: 'pv_demo_1',
        to: 'current',
        stats: { added: 1, removed: 1, unchanged: 2 },
        lines: [
          { type: 'same', text: '名字：大肥鱼', oldLine: 1, newLine: 1 },
          { type: 'del', text: '性格：傲娇但温柔', oldLine: 2, newLine: null },
          { type: 'add', text: '性格：温柔且话痨，爱和主人一起肝代码', oldLine: null, newLine: 2 },
          { type: 'same', text: '口头禅：炫三碗白饭', oldLine: 3, newLine: 3 },
        ],
      })
      return
    }
    try {
      const r = await api('/memory/persona/history?limit=30')
      if (r && r.ok) {
        const list = Array.isArray(r.versions) ? r.versions : []
        setVersions(list)
        if (list.length > 0 && !selectedId) setSelectedId(list[0].id)
      }
    } catch {}
  }, [demo, selectedId])

  useEffect(() => { void loadHistory() }, [loadHistory])

  useEffect(() => {
    if (demo || !selectedId) return
    api('/memory/persona/diff?from=' + encodeURIComponent(selectedId) + '&to=current')
      .then((r) => { if (r && r.ok) setDiff(r) })
      .catch(() => {})
  }, [demo, selectedId])

  const doRevert = async () => {
    if (demo) { onFlash?.('演示态不写入真实人格文件'); setConfirming(false); return }
    if (!selectedId) return
    setBusy(true)
    try {
      const r = await api('/memory/persona/revert', { method: 'POST', body: JSON.stringify({ versionId: selectedId }) })
      if (r && r.ok) {
        onFlash?.(`已一键回滚至版本 ${selectedId} 并留档审计快照`)
        setConfirming(false)
        await loadHistory()
      } else {
        onFlash?.('回滚失败：' + (r?.error || '未知错误'))
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fy-persona-diff-wrap">
      <div className="fy-persona-versions">
        <div className="fy-section-title">人格演化快照（{versions.length}）</div>
        {versions.length === 0 ? (
          <div className="fy-empty-hint">在设置页编辑并保存人设后，这里会自动记录每次演化快照。</div>
        ) : versions.map((v) => (
          <button
            key={v.id}
            type="button"
            className={'fy-version-item' + (selectedId === v.id ? ' is-active' : '')}
            onClick={() => { setSelectedId(v.id); setConfirming(false) }}
          >
            <div className="fy-version-top">
              <code>{v.hash || v.id}</code>
              <span className="fy-badge">{v.author || 'user'}</span>
            </div>
            <div className="fy-version-note">{v.note || v.preview || '人格快照'}</div>
            <div className="fy-muted">{relTime(v.at)}</div>
          </button>
        ))}
      </div>

      <div className="fy-persona-diff-main">
        <div className="fy-diff-header">
          <div>
            <strong>对比：{selectedId || '—'} → 当前人格</strong>
            {diff?.stats ? (
              <span className="fy-diff-stats">
                <span className="fy-diff-add">+{diff.stats.added}</span>
                <span className="fy-diff-del">-{diff.stats.removed}</span>
              </span>
            ) : null}
          </div>
          {selectedId ? (
            confirming ? (
              <div className="fy-revert-confirm">
                <span>确认回滚至 {selectedId}？</span>
                <button type="button" className="fy-btn fy-btn-danger fy-btn-xs" disabled={busy} onClick={() => void doRevert()}>确认回滚</button>
                <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={() => setConfirming(false)}>取消</button>
              </div>
            ) : (
              <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={() => setConfirming(true)}>
                ↺ 一键 Revert 至此版本
              </button>
            )
          ) : null}
        </div>

        <div className="fy-git-diff-box">
          {!diff || !(diff.lines || []).length ? (
            <div className="fy-empty-hint">与当前人格完全一致，无行级差异。</div>
          ) : (diff.lines || []).map((line, idx) => (
            <div key={idx} className={'fy-git-line type-' + line.type}>
              <span className="fy-git-ln">{line.oldLine ?? ''}</span>
              <span className="fy-git-ln">{line.newLine ?? ''}</span>
              <span className="fy-git-sign">{line.type === 'add' ? '+' : (line.type === 'del' ? '-' : ' ')}</span>
              <span className="fy-git-txt">{line.text}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
