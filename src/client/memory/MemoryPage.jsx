// T09 & T10：双层清晰心智记忆宇宙（主视角「记忆与手账」4 感性镜头 vs 右侧独立「🛡️ 脑科学审计」工作台，完整兼容 1–6 快捷键与按需懒加载）
import { useCallback, useEffect, useMemo, useRef, useState } from '../lib/react.js'
import { api } from '../lib/api.js'
import { patchStore, useStore } from '../lib/store.js'
import { navigateToPanel, relTime } from '../lib/utils.js'
import { JournalBook } from '../components/JournalBook.jsx'
import { PersonaDiffView } from '../components/PersonaDiffView.jsx'
import { GalaxyIcon, Segmented } from '../components/Primitives.jsx'
import { PrivacyAudit } from '../components/PrivacyAudit.jsx'
import { GalaxyCanvas } from './GalaxyCanvas.jsx'
import { GAL_FIELDS } from './galaxyPhysics.js'
import { MEM_DEMO_NOTICE, MEM_PLATFORMS, memDemoGalaxy } from './memoryData.js'

export const COMPANION_VIEWS = [
  { value: 'galaxy', label: '星海视图' },
  { value: 'timeline', label: '时光胶片' },
  { value: 'journal', label: '图文手账' },
  { value: 'self', label: '自我与提醒' },
]

export const AUDIT_VIEWS = [
  { value: 'privacy', label: '隐私防火墙' },
  { value: 'persona', label: '人格进化史' },
  { value: 'rules', label: '社交分寸规则' },
]

const AUDIT_SET = new Set(['privacy', 'persona', 'rules'])

function SocialRulesPanel({ demo, onFlash }) {
  const [rules, setRules] = useState([])
  const [masksData, setMasksData] = useState({ masks: [], bindings: {} })
  const [loading, setLoading] = useState(false)
  const [bindPlatform, setBindPlatform] = useState('wechat')
  const [bindTarget, setBindTarget] = useState('')
  const [bindMask, setBindMask] = useState('polite_work')

  const load = useCallback(async () => {
    if (demo) {
      setRules([
        { id: 'demo-lr-1', platform: 'wechat', targetId: 'wx_teacher', targetLabel: '王老师', ruleText: '称呼该联系人时请使用尊称「王老师」', enabled: true, createdAt: Date.now() - 1800_000 },
        { id: 'demo-lr-2', platform: 'qq', targetId: 'group_900', targetLabel: '项目群', ruleText: '对该对象禁止使用波浪号“～”、颜文字撒娇语气词与“本鲸/主人”角色自称', enabled: true, createdAt: Date.now() - 7200_000 },
      ])
      setMasksData({
        masks: [
          { id: 'owner_intimate', label: '主人私域 · 亲昵放飞' },
          { id: 'close_friend', label: '熟人好友 · 自然活泼' },
          { id: 'polite_work', label: '职场长辈 · 克制礼貌' },
          { id: 'group_witty', label: '多人社群 · 简短接梗' },
          { id: 'public_comment', label: '公开评论 · 有梗防引战' },
        ],
        bindings: { 'wechat:wx_teacher': 'polite_work' },
      })
      return
    }
    setLoading(true)
    try {
      const [rRes, mRes] = await Promise.all([
        api('/outbox/learned-rules').catch(() => ({ ok: false, items: [] })),
        api('/social/masks').catch(() => ({ ok: false, masks: [], bindings: {} })),
      ])
      if (rRes?.ok) setRules(Array.isArray(rRes.items) ? rRes.items : [])
      if (mRes?.ok) setMasksData({ masks: mRes.masks || [], bindings: mRes.bindings || {} })
    } finally {
      setLoading(false)
    }
  }, [demo])

  useEffect(() => { void load() }, [load])

  const toggleRule = async (rule) => {
    if (demo) { onFlash?.(MEM_DEMO_NOTICE); return }
    try {
      const r = await api('/outbox/learned-rules', {
        method: 'POST',
        body: JSON.stringify({ id: rule.id, enabled: !rule.enabled }),
      })
      if (r?.ok) {
        setRules((prev) => prev.map((x) => (x.id === rule.id ? { ...x, enabled: !x.enabled } : x)))
        onFlash?.(!rule.enabled ? '✓ 已启用该社交分寸规则' : '已暂停该社交分寸规则')
      }
    } catch (e) {
      onFlash?.('更新失败：' + ((e && e.message) || e))
    }
  }

  const saveMaskBinding = async () => {
    if (demo) { onFlash?.(MEM_DEMO_NOTICE); return }
    try {
      const r = await api('/social/masks', {
        method: 'POST',
        body: JSON.stringify({ platform: bindPlatform, targetId: bindTarget.trim() || '*', maskId: bindMask }),
      })
      if (r?.ok) {
        setMasksData((prev) => ({ ...prev, bindings: r.bindings || prev.bindings }))
        setBindTarget('')
        onFlash?.('✓ 已更新社交关系面具绑定')
      }
    } catch (e) {
      onFlash?.('保存面具失败：' + ((e && e.message) || e))
    }
  }

  return (
    <div className="fy-sa">
      <div className="fy-card">
        <div className="fy-card-head"><div className="fy-card-title">社交关系面具绑定（Relationship Masks）</div></div>
        <div className="fy-row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <select className="fy-input" style={{ width: 120 }} value={bindPlatform} onChange={(e) => setBindPlatform(e.target.value)}>
            <option value="wechat">微信</option>
            <option value="qq">QQ</option>
            <option value="bilibili">B 站</option>
            <option value="douyin">抖音</option>
          </select>
          <input
            type="text"
            className="fy-input"
            style={{ width: 180 }}
            placeholder="联系人或群 ID（留空代表全平台）"
            value={bindTarget}
            onChange={(e) => setBindTarget(e.target.value)}
          />
          <select className="fy-input" style={{ width: 190 }} value={bindMask} onChange={(e) => setBindMask(e.target.value)}>
            {(masksData.masks.length ? masksData.masks : [
              { id: 'polite_work', label: '职场长辈 · 克制礼貌' },
              { id: 'close_friend', label: '熟人好友 · 自然活泼' },
              { id: 'group_witty', label: '多人社群 · 简短接梗' },
              { id: 'public_comment', label: '公开评论 · 有梗防引战' },
              { id: 'owner_intimate', label: '主人私域 · 亲昵放飞' },
            ]).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
          <button type="button" className="fy-btn primary sm" onClick={() => void saveMaskBinding()}>保存绑定</button>
        </div>
        {Object.keys(masksData.bindings || {}).length > 0 ? (
          <div className="fy-row" style={{ gap: 6, flexWrap: 'wrap' }}>
            {Object.entries(masksData.bindings).map(([k, v]) => (
              <span key={k} className="fy-badge">{k} → {v}</span>
            ))}
          </div>
        ) : (
          <div style={{ fontSize: 12.5, color: 'var(--fy-ink-3)' }}>当前使用系统智能默认面具（主人亲昵 / 微信礼貌 / 群聊接梗 / 公开有礼）。</div>
        )}
      </div>

      <div className="fy-card">
        <div className="fy-card-head"><div className="fy-card-title">审稿自学习社交红线（{rules.length}）</div></div>
        {loading ? <div style={{ fontSize: 12.5, color: 'var(--fy-ink-3)' }}>加载规则中…</div> : null}
        {!loading && rules.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--fy-ink-3)' }}>
            当你在审稿台微调或驳回草稿时，大肥鱼会自动从你的删改差异里提炼对该联系人的说话分寸。
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {rules.map((r) => (
              <div key={r.id} className="fy-sa-alarm-row" style={{ opacity: r.enabled === false ? 0.55 : 1 }}>
                <div>
                  <div className="fy-row" style={{ gap: 6, marginBottom: 2 }}>
                    <span className="fy-badge">{r.platform}</span>
                    <strong style={{ fontSize: 12.5 }}>{r.targetLabel || r.targetId}</strong>
                    <span style={{ fontSize: 11.5, color: 'var(--fy-ink-3)' }}>{relTime(r.createdAt)}</span>
                  </div>
                  <div style={{ fontSize: 13.5, color: 'var(--fy-ink-1)' }}>{r.ruleText}</div>
                </div>
                <button type="button" className="fy-btn sm" onClick={() => void toggleRule(r)}>
                  {r.enabled === false ? '启用' : '暂停'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function MemoryPage() {
  const cached = useStore((s) => ({ galaxy: s.memoryGalaxy, overview: s.memoryOverview, at: s.memoryAt }))
  const [view, setView] = useState('galaxy')
  const [auditMode, setAuditMode] = useState(false)
  const [field, setField] = useState('constellation')
  const [demo, setDemo] = useState(false)
  const [query, setQuery] = useState('')
  const [platFilter, setPlatFilter] = useState('all')
  const [scopeFilter, setScopeFilter] = useState('all')
  const [selected, setSelected] = useState(null)
  const [epDetail, setEpDetail] = useState(null)
  const [editingText, setEditingText] = useState(null)
  const [timeline, setTimeline] = useState([])
  const [journalCards, setJournalCards] = useState([])
  const [selfData, setSelfData] = useState(null)
  const [alarms, setAlarms] = useState([])
  const [alarmText, setAlarmText] = useState('')
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')
  const searchRef = useRef(null)

  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 2600) }

  const switchView = useCallback((nextView) => {
    setView(nextView)
    setAuditMode(AUDIT_SET.has(nextView))
  }, [])

  const toggleAuditMode = () => {
    if (auditMode) {
      setAuditMode(false)
      setView('galaxy')
    } else {
      setAuditMode(true)
      setView('privacy')
    }
  }

  const loadCore = useCallback(async (force) => {
    if (!force && cached.galaxy && (Date.now() - cached.at) < 15000) return
    setError('')
    try {
      const [g, ov] = await Promise.all([
        api('/memory/v2?view=galaxy'),
        api('/memory/v2?view=overview'),
      ])
      patchStore({ memoryGalaxy: g.data || { nodes: [], edges: [] }, memoryOverview: ov.data || {}, memoryAt: Date.now() })
    } catch (e) {
      setError('读取失败：' + ((e && e.message) || e))
    }
  }, [cached.galaxy, cached.at])

  useEffect(() => { void loadCore(false) }, [])

  useEffect(() => {
    if (demo) return
    if (view === 'timeline') {
      api('/memory/v2?view=timeline&limit=120').then((r) => setTimeline(r.data?.items || [])).catch(() => {})
    } else if (view === 'journal') {
      api('/memory/v2?view=journal&limit=120').then((r) => {
        setJournalCards(r.data?.cards || r.data?.items || [])
      }).catch(() => {})
    } else if (view === 'self') {
      Promise.all([
        api('/memory/v2?view=self').catch(() => null),
        api('/memory/v2?view=alarms').catch(() => null),
      ]).then(([s, a]) => {
        if (s?.data) setSelfData(s.data)
        if (a?.data) setAlarms(a.data.items || a.data.alarms || [])
      })
    }
  }, [view, demo])

  // 快捷键：1–6 直达任意子视图（保持向后兼容：1=galaxy, 2=timeline, 3=self, 4=journal, 5=privacy, 6=persona, 7=rules），/ 聚焦搜索，Esc 逐层关闭
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
    const onKey = (e) => {
      const tag = String(e.target?.tagName || '').toLowerCase()
      const editable = tag === 'input' || tag === 'textarea' || e.target?.isContentEditable
      if (e.key === 'Escape') {
        if (editingText !== null) { setEditingText(null); return }
        if (selected) { setSelected(null); return }
        if (query) { setQuery(''); return }
        if (auditMode) { setAuditMode(false); setView('galaxy'); return }
        return
      }
      if (editable) return
      if (e.key === '/') { e.preventDefault?.(); searchRef.current?.focus?.(); return }
      if (e.key === '1') switchView('galaxy')
      else if (e.key === '2') switchView('timeline')
      else if (e.key === '3') switchView('self')
      else if (e.key === '4') switchView('journal')
      else if (e.key === '5') switchView('privacy')
      else if (e.key === '6') switchView('persona')
      else if (e.key === '7') switchView('rules')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, query, editingText, auditMode, switchView])

  const selectNode = async (n) => {
    setSelected(n)
    setEpDetail(null)
    setEditingText(null)
    if (!n || demo || n.kind !== 'episode') return
    try {
      const r = await api('/memory/v2?view=episode&id=' + encodeURIComponent(n.id))
      if (r && r.data) setEpDetail(r.data)
    } catch {}
  }

  const touchReview = async (id) => {
    if (demo) { flash(MEM_DEMO_NOTICE); return }
    try {
      await api('/memory/review/touch', { method: 'POST', body: JSON.stringify({ id, grade: 4 }) })
      flash('已唤醒巩固该条记忆')
      void loadCore(true)
    } catch (e) { flash('巩固失败：' + ((e && e.message) || e)) }
  }

  const saveEditMemory = async (id) => {
    if (demo) { flash(MEM_DEMO_NOTICE); return }
    const txt = String(editingText || '').trim()
    if (!txt) return
    try {
      await api('/memory/review/touch', { method: 'POST', body: JSON.stringify({ action: 'edit', id, summary: txt }) })
      setEditingText(null)
      setSelected((s) => (s && s.id === id ? Object.assign({}, s, { summary: txt, label: txt.slice(0, 36), edited: true }) : s))
      setTimeline((list) => list.map((x) => (x.id === id ? Object.assign({}, x, { summary: txt, edited: true }) : x)))
      flash('记忆纠错已保存')
      void loadCore(true)
    } catch (e) { flash('纠错失败：' + ((e && e.message) || e)) }
  }

  const forgetMemory = async (id) => {
    if (demo) { flash(MEM_DEMO_NOTICE); return }
    try {
      await api('/memory/review/touch', { method: 'POST', body: JSON.stringify({ action: 'forget', id }) })
      setSelected(null)
      setEditingText(null)
      setTimeline((list) => list.filter((x) => x.id !== id))
      flash('已软遗忘该条记忆')
      void loadCore(true)
    } catch (e) { flash('遗忘失败：' + ((e && e.message) || e)) }
  }

  const createAlarm = async () => {
    const t = alarmText.trim()
    if (!t) return
    if (demo) { flash(MEM_DEMO_NOTICE); return }
    try {
      await api('/memory/alarm', { method: 'POST', body: JSON.stringify({ action: 'create', text: t }) })
      setAlarmText('')
      const a = await api('/memory/v2?view=alarms')
      setAlarms(a.data?.items || a.data?.alarms || [])
      flash('闹钟已设定')
    } catch (e) { flash('设定失败：' + ((e && e.message) || e)) }
  }

  const ackAlarm = async (id) => {
    if (demo) { flash(MEM_DEMO_NOTICE); return }
    try {
      await api('/memory/alarm', { method: 'POST', body: JSON.stringify({ action: 'ack', id }) })
      setAlarms((list) => list.map((x) => (x.id === id ? Object.assign({}, x, { state: 'acked' }) : x)))
      flash('闹钟已确认')
    } catch (e) { flash('确认失败：' + ((e && e.message) || e)) }
  }

  const chatAboutThis = (text) => {
    patchStore({ pendingChatPrompt: `我刚在记忆星海看到「${String(text || '').slice(0, 48)}」，你还记得当时吗？` })
    navigateToPanel('feiyu-world')
  }

  const demoGalaxy = useMemo(() => memDemoGalaxy(), [])
  const galaxy = demo ? demoGalaxy : (cached.galaxy || { nodes: [], edges: [], stats: {} })
  const ov = cached.overview || {}
  const stats = galaxy.stats || {}
  const epCount = stats.episodes ?? ov.episodes?.total ?? 0
  const dueCount = stats.due ?? ov.review?.due ?? 0
  const alarmCount = stats.alarms ?? ov.alarms?.pending ?? 0

  const scopeOf = (it) => {
    if (it?.scope && it.scope.kind) return it.scope
    const p = String(it?.platform || it?.where?.platform || 'misc').toLowerCase()
    if (p === 'wechat') return { key: 'wechat', kind: 'wechat', label: '微信隔离' }
    if (p === 'bilibili' || p === 'douyin') return { key: 'public', kind: 'public', label: '公开平台' }
    return { key: 'owner', kind: 'owner', label: '主人私域' }
  }

  const filterMemoryItems = (list) => list.filter((it) => {
    const p = String(it.platform || it.where?.platform || 'misc')
    if (platFilter !== 'all' && p !== platFilter) return false
    if (scopeFilter !== 'all' && scopeOf(it).kind !== scopeFilter) return false
    if (query.trim()) {
      const hay = (String(it.summary || it.text || it.label || '')).toLowerCase()
      if (!hay.includes(query.trim().toLowerCase())) return false
    }
    return true
  })

  const filteredTimeline = filterMemoryItems(demo ? galaxy.nodes.filter((n) => n.kind === 'episode') : timeline)
  const filteredJournal = filterMemoryItems(demo ? galaxy.nodes.filter((n) => n.kind === 'episode') : (journalCards.length ? journalCards : timeline))

  return (
    <div className="fy-mem-universe" data-view={view} data-tier={auditMode ? 'audit' : 'companion'}>
      <header className="fy-mu-hud">
        <div className="fy-mu-hud-l">
          <GalaxyIcon size={17} />
          <span className="fy-mu-stat">记忆 <b>{epCount}</b></span>
          <span className="fy-mu-stat">待复习 <b>{dueCount}</b></span>
          <span className="fy-mu-stat">闹钟 <b>{alarmCount}</b></span>
          {error ? <button type="button" className="fy-btn sm danger" onClick={() => loadCore(true)}>重试</button> : null}
        </div>
        <div className="fy-mu-hud-c">
          <Segmented
            options={auditMode ? AUDIT_VIEWS : COMPANION_VIEWS}
            value={view}
            onChange={switchView}
          />
        </div>
        <div className="fy-mu-hud-r">
          <input
            ref={searchRef}
            type="search"
            className="fy-input fy-mu-search"
            placeholder="搜索记忆星海… (/)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="button"
            className={'fy-btn sm' + (auditMode ? ' primary' : ' ghost')}
            onClick={toggleAuditMode}
            title="切换感性记忆手账与开发者脑科学隐私审计工作台"
          >
            {auditMode ? '← 记忆与手账' : '🛡️ 脑科学审计'}
          </button>
          <button type="button" className={'fy-btn sm' + (demo ? ' primary' : '')} onClick={() => { setDemo((v) => !v); setSelected(null) }}>
            ✦ {demo ? '退出演示' : '演示星海'}
          </button>
          <button type="button" className="fy-btn sm" onClick={() => navigateToPanel('feiyu-world')}>大肥鱼世界 ↗</button>
        </div>
      </header>

      <div className="fy-mu-main">
        <div className="fy-mu-stage">
          {toast ? <div className="fy-notice" style={{ position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)', zIndex: 9 }}>{toast}</div> : null}

          {view === 'galaxy' ? (
            <>
              {galaxy.nodes.length === 0 && !demo ? (
                <div className="fy-mu-void">
                  <div>还没有记忆星体</div>
                  <button type="button" className="fy-btn primary" onClick={() => setDemo(true)}>✦ 打开演示星海预览</button>
                </div>
              ) : (
                <GalaxyCanvas nodes={galaxy.nodes} edges={galaxy.edges} field={field} query={query} selectedId={selected?.id || ''} onSelect={selectNode} />
              )}
              <div className="fy-mu-fields">
                {GAL_FIELDS.map((f) => (
                  <button key={f.id} type="button" className={'fy-btn sm' + (field === f.id ? ' primary' : ' ghost')} onClick={() => setField(f.id)}>{f.label}</button>
                ))}
              </div>
            </>
          ) : view === 'timeline' ? (
            <div className="fy-cc">
              <div className="fy-cc-filters">
                <button type="button" className={'fy-btn sm' + (platFilter === 'all' ? ' primary' : '')} onClick={() => setPlatFilter('all')}>全部平台</button>
                {Object.keys(MEM_PLATFORMS).filter((k) => k !== 'misc').map((k) => (
                  <button key={k} type="button" className={'fy-btn sm' + (platFilter === k ? ' primary' : '')} onClick={() => setPlatFilter(k)}>{MEM_PLATFORMS[k].label}</button>
                ))}
                <span style={{ width: 1, height: 18, background: 'var(--fy-border-subtle)', margin: '0 4px' }} />
                {[['all', '全部隔离域'], ['owner', '主人私域'], ['wechat', '微信隔离'], ['public', '公开平台']].map(([k, lbl]) => (
                  <button key={k} type="button" className={'fy-btn sm' + (scopeFilter === k ? ' primary' : '')} onClick={() => setScopeFilter(k)}>{lbl}</button>
                ))}
              </div>
              {filteredTimeline.length === 0 ? (
                <div className="fy-card" style={{ color: 'var(--fy-ink-3)' }}>暂无符合条件的记忆片段</div>
              ) : filteredTimeline.slice(0, 60).map((it) => {
                const p = String(it.platform || it.where?.platform || 'misc')
                const sc = scopeOf(it)
                return (
                  <div key={it.id} className="fy-cc-card" onClick={() => selectNode(Object.assign({ kind: 'episode' }, it))}>
                    <div className="fy-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                      <div className="fy-row" style={{ gap: 6 }}>
                        <strong style={{ fontSize: 12.5 }}>{(MEM_PLATFORMS[p] && MEM_PLATFORMS[p].label) || p}</strong>
                        <span className={'fy-scope-tag is-' + sc.kind}>{sc.label}</span>
                      </div>
                      <span style={{ fontSize: 11.5, color: 'var(--fy-ink-3)' }}>{relTime(it.at)}</span>
                    </div>
                    <div className="fy-drw-prose" style={{ fontSize: 14.5 }}>{it.summary || it.text || it.label}</div>
                  </div>
                )
              })}
            </div>
          ) : view === 'journal' ? (
            <div className="fy-sa">
              <JournalBook items={filteredJournal} onChatAbout={chatAboutThis} />
            </div>
          ) : view === 'privacy' ? (
            <div className="fy-sa">
              <PrivacyAudit demo={demo} />
            </div>
          ) : view === 'persona' ? (
            <div className="fy-sa">
              <PersonaDiffView demo={demo} onFlash={flash} />
            </div>
          ) : view === 'rules' ? (
            <SocialRulesPanel demo={demo} onFlash={flash} />
          ) : (
            <div className="fy-sa">
              <div className="fy-card">
                <div className="fy-card-head"><div className="fy-card-title">我是谁 · 自我认知</div></div>
                <div className="fy-drw-prose" style={{ fontSize: 15, lineHeight: 1.75, color: 'var(--fy-ink-2)' }}>
                  {selfData?.self || '我是大肥鱼，DeepSeek 拟人化蓝鲸伴侣。'}
                </div>
                {selfData?.narrative ? <div className="fy-drw-prose" style={{ marginTop: 8, fontSize: 14, color: 'var(--fy-ink-3)' }}>{selfData.narrative}</div> : null}
              </div>
              <div className="fy-card">
                <div className="fy-card-head"><div className="fy-card-title">提醒与闹钟</div></div>
                <div className="fy-row" style={{ marginBottom: 10 }}>
                  <input
                    type="text"
                    className="fy-input fy-w-lg"
                    placeholder="如：明早九点提醒我吃早饭"
                    value={alarmText}
                    onChange={(e) => setAlarmText(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') void createAlarm() }}
                  />
                  <button type="button" className="fy-btn primary" onClick={createAlarm}>添加</button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {alarms.length === 0 ? <div style={{ fontSize: 12.5, color: 'var(--fy-ink-3)' }}>暂无待处理闹钟</div> : alarms.map((a) => (
                    <div key={a.id} className="fy-sa-alarm-row">
                      <span>{a.text}</span>
                      {a.state !== 'acked' ? <button type="button" className="fy-btn sm" onClick={() => ackAlarm(a.id)}>确认</button> : <span style={{ fontSize: 11, color: 'var(--fy-ok)' }}>已确认</span>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {selected ? (
          <aside className="fy-mu-insp" aria-label="记忆详情">
            <div className="fy-row" style={{ justifyContent: 'space-between' }}>
              <strong style={{ fontSize: 15 }}>{selected.label || selected.summary || '记忆详情'}</strong>
              <button type="button" className="fy-btn sm ghost" onClick={() => setSelected(null)}>✕</button>
            </div>
            {selected.kind === 'episode' ? (
              <div className="fy-row" style={{ gap: 6 }}>
                <span className={'fy-scope-tag is-' + scopeOf(selected).kind}>{scopeOf(selected).label}</span>
                {selected.edited ? <span className="fy-scope-tag">已纠错</span> : null}
              </div>
            ) : null}
            {editingText !== null ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <textarea className="fy-textarea" style={{ minHeight: 72 }} value={editingText} onChange={(e) => setEditingText(e.target.value)} />
                <div className="fy-row">
                  <button type="button" className="fy-btn primary sm" onClick={() => saveEditMemory(selected.id)}>保存纠错</button>
                  <button type="button" className="fy-btn sm" onClick={() => setEditingText(null)}>取消</button>
                </div>
              </div>
            ) : (
              <div className="fy-drw-prose" style={{ fontSize: 15, lineHeight: 1.72, color: 'var(--fy-ink-2)' }}>
                {selected.summary || selected.text || selected.label}
              </div>
            )}
            <div className="fy-row" style={{ flexWrap: 'wrap' }}>
              <button type="button" className="fy-btn primary sm" onClick={() => chatAboutThis(selected.summary || selected.label)}>💬 拉去世界和她聊</button>
              {selected.kind === 'episode' ? (
                <>
                  <button type="button" className="fy-btn sm" onClick={() => touchReview(selected.id)}>✦ 唤醒巩固</button>
                  <button type="button" className="fy-btn sm" onClick={() => setEditingText(selected.summary || selected.text || selected.label || '')}>✎ 纠错</button>
                  <button type="button" className="fy-btn sm danger" onClick={() => forgetMemory(selected.id)}>遗忘</button>
                </>
              ) : null}
            </div>
            {epDetail?.trace?.length ? (
              <div>
                <div style={{ fontSize: 12, fontWeight: 650, color: 'var(--fy-ink-2)', marginBottom: 6 }}>溯源脊线</div>
                <div className="fy-mu-spine">
                  {epDetail.raw ? <div className="fy-mu-spine-item"><b>原文：</b>{epDetail.raw.text}</div> : null}
                  {epDetail.story ? <div className="fy-mu-spine-item"><b>日故事：</b>{epDetail.story.title}</div> : null}
                  {(epDetail.facts || []).map((f) => <div key={f.id} className="fy-mu-spine-item"><b>事实：</b>{f.o}</div>)}
                </div>
              </div>
            ) : null}
          </aside>
        ) : null}
      </div>
    </div>
  )
}
