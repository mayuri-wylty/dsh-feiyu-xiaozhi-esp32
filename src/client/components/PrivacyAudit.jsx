// 隐私防火墙模拟（View-As Simulator，M6 + V3 T10 社交关系面具联动展示）：
// 直接调用后端生产级隔离过滤器（POST /dsh-feiyu/api/memory/simulate-view），高亮展示“对方可见”、“已隔离保护”与当前生效社交面具。
import { useCallback, useEffect, useState } from '../lib/react.js'
import { api } from '../lib/api.js'

const PERSPECTIVES = [
  { id: 'bilibili:public', label: 'B 站公开评论', platform: 'bilibili', scope: 'public', defaultMask: '公开评论 · 有梗防引战' },
  { id: 'douyin:public', label: '抖音公开区', platform: 'douyin', scope: 'public', defaultMask: '公开评论 · 有梗防引战' },
  { id: 'wechat:contact', label: '微信陌生/某联系人', platform: 'wechat', scope: 'contact', defaultMask: '职场长辈 · 克制礼貌' },
  { id: 'qq:group', label: 'QQ 群聊视角', platform: 'qq', scope: 'group', defaultMask: '多人社群 · 简短接梗' },
  { id: 'esp32:owner', label: '小智 ESP32（主人）', platform: 'esp32', scope: 'owner', defaultMask: '主人私域 · 亲昵放飞' },
]

export function PrivacyAudit({ demo }) {
  const [picked, setPicked] = useState(PERSPECTIVES[0].id)
  const [viewerId, setViewerId] = useState('wx_stranger')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState(null)
  const [err, setErr] = useState('')

  const activePerspective = PERSPECTIVES.find((x) => x.id === picked) || PERSPECTIVES[0]

  const runSim = useCallback(async (pId, vId, q) => {
    const p = PERSPECTIVES.find((x) => x.id === pId) || PERSPECTIVES[0]
    if (demo) {
      setResult({
        ok: true,
        audienceCtx: { id: p.scope === 'owner' ? 'owner' : `${p.platform}:${p.scope}`, cls: p.scope },
        totalScanned: 4,
        visibleCount: p.scope === 'owner' ? 4 : 1,
        redactedCount: p.scope === 'owner' ? 0 : 3,
        visibleItems: [{ id: 'demo-1', platform: p.platform, scope: p.scope, summary: '（演示）该视角允许可见的公开/同会话记忆' }],
        redactedItems: p.scope === 'owner' ? [] : [
          { id: 'demo-2', platform: 'qq', scope: 'owner', summary: '主人深夜私聊内容', reason: '受众与 owner 私聊无交集' },
          { id: 'demo-3', platform: 'wechat', scope: 'contact', summary: '另一位微信联系人的对话', reason: '微信跨联系人硬隔离' },
        ],
        blockedScopes: p.scope === 'owner' ? {} : { owner: 2, contact: 1 },
      })
      return
    }
    setLoading(true); setErr('')
    try {
      const r = await api('/memory/simulate-view', {
        method: 'POST',
        body: JSON.stringify({ viewerPlatform: p.platform, viewerScope: p.scope, viewerId: vId, query: q, limit: 40 }),
      })
      if (r && r.ok) setResult(r)
      else setErr(r?.error || '模拟失败')
    } catch (e) {
      setErr('模拟失败：' + ((e && e.message) || e))
    } finally {
      setLoading(false)
    }
  }, [demo])

  useEffect(() => {
    void runSim(picked, viewerId, query)
  }, [picked, runSim])

  return (
    <div className="fy-privacy-audit">
      <div className="fy-audit-bar">
        <div className="fy-tab-pills">
          {PERSPECTIVES.map((p) => (
            <button
              key={p.id}
              type="button"
              className={'fy-pill' + (picked === p.id ? ' is-active' : '')}
              onClick={() => setPicked(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="fy-audit-inputs">
          <input
            type="text"
            className="fy-input fy-input-sm"
            placeholder="模拟对方 ID（可选）"
            value={viewerId}
            onChange={(e) => setViewerId(e.target.value)}
          />
          <input
            type="text"
            className="fy-input fy-input-sm"
            placeholder="关键词筛选"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="button" className="fy-btn fy-btn-primary fy-btn-xs" disabled={loading} onClick={() => void runSim(picked, viewerId, query)}>
            {loading ? '审计中…' : '运行真实隔离审计'}
          </button>
        </div>
      </div>

      {err ? <div className="fy-risk-banner">{err}</div> : null}

      {result ? (
        <div className="fy-audit-summary">
          <span>受众令牌：<code>{result.audienceCtx?.id}</code></span>
          <span>🎭 面具：<b>{activePerspective.defaultMask}</b></span>
          <span>扫描 {result.totalScanned} 条</span>
          <span className="fy-tag-ok">对方可见 {result.visibleCount} 条</span>
          <span className="fy-tag-shield">已隔离保护 {result.redactedCount} 条</span>
        </div>
      ) : null}

      {result ? (
        <div className="fy-audit-cols">
          <div className="fy-audit-col">
            <h4>👁️ 对方可见（{result.visibleItems?.length || 0}）</h4>
            {(result.visibleItems || []).length === 0 ? (
              <div className="fy-empty-hint">该视角下没有任何可见记忆（最严隔离）。</div>
            ) : (result.visibleItems || []).map((it) => (
              <div key={it.id} className="fy-audit-item is-visible">
                <div className="fy-audit-meta"><span>{it.platform}</span><span>{it.scope}</span></div>
                <div className="fy-drw-prose">{it.summary}</div>
              </div>
            ))}
          </div>
          <div className="fy-audit-col">
            <h4>🛡️ 已隔离保护（{result.redactedItems?.length || 0}）</h4>
            {(result.redactedItems || []).length === 0 ? (
              <div className="fy-empty-hint">该视角（如主人本人）无拦截条目。</div>
            ) : (result.redactedItems || []).map((it) => (
              <div key={it.id} className="fy-audit-item is-blocked">
                <div className="fy-audit-meta"><span>{it.platform}</span><span>{it.scope}</span></div>
                <div className="fy-drw-prose">{it.summary}</div>
                <div className="fy-audit-reason">{it.reason}</div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
