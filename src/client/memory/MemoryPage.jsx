import { useCallback, useEffect, useState } from '../lib/react.js'
import { api } from '../lib/api.js'
import { patchStore, useStore } from '../lib/store.js'
import { navigateToPanel, relTime } from '../lib/utils.js'
import { GalaxyIcon, Segmented } from '../components/Primitives.jsx'
import { GalaxyCanvas } from './GalaxyCanvas.jsx'
import { GAL_FIELDS } from './galaxyPhysics.js'
import { MEM_DEMO_NOTICE, MEM_PLATFORMS, memDemoGalaxy } from './memoryData.js'

const VIEWS = [
  { value: 'galaxy', label: '星海视图' },
  { value: 'timeline', label: '时光胶片' },
  { value: 'self', label: '自我与提醒' },
]

export function MemoryPage() {
  const cached = useStore((s) => ({ galaxy: s.memoryGalaxy, overview: s.memoryOverview, at: s.memoryAt }))
  const [view, setView] = useState('galaxy')
  const [field, setField] = useState('constellation')
  const [demo, setDemo] = useState(false)
  const [query, setQuery] = useState('')
  const [platFilter, setPlatFilter] = useState('all')
  const [selected, setSelected] = useState(null)
  const [epDetail, setEpDetail] = useState(null)
  const [timeline, setTimeline] = useState([])
  const [selfData, setSelfData] = useState(null)
  const [alarms, setAlarms] = useState([])
  const [alarmText, setAlarmText] = useState('')
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 2600) }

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

  const selectNode = async (n) => {
    setSelected(n)
    setEpDetail(null)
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

  const galaxy = demo ? memDemoGalaxy() : (cached.galaxy || { nodes: [], edges: [], stats: {} })
  const ov = cached.overview || {}
  const stats = galaxy.stats || {}
  const epCount = stats.episodes ?? ov.episodes?.total ?? 0
  const dueCount = stats.due ?? ov.review?.due ?? 0
  const alarmCount = stats.alarms ?? ov.alarms?.pending ?? 0

  const filteredTimeline = (demo ? galaxy.nodes.filter((n) => n.kind === 'episode') : timeline).filter((it) => {
    const p = String(it.platform || it.where?.platform || 'misc')
    if (platFilter !== 'all' && p !== platFilter) return false
    if (query.trim()) {
      const hay = (String(it.summary || it.text || it.label || '')).toLowerCase()
      if (!hay.includes(query.trim().toLowerCase())) return false
    }
    return true
  })

  return (
    <div className="fy-mem-universe" data-view={view}>
      {/* Grid 独立首行 HUD：绝不遮挡时光胶片筛选栏！ */}
      <header className="fy-mu-hud">
        <div className="fy-mu-hud-l">
          <GalaxyIcon size={17} />
          <span className="fy-mu-stat">记忆 <b>{epCount}</b></span>
          <span className="fy-mu-stat">待复习 <b>{dueCount}</b></span>
          <span className="fy-mu-stat">闹钟 <b>{alarmCount}</b></span>
          {error ? <button type="button" className="fy-btn sm danger" onClick={() => loadCore(true)}>重试</button> : null}
        </div>
        <div className="fy-mu-hud-c">
          <Segmented options={VIEWS} value={view} onChange={setView} />
        </div>
        <div className="fy-mu-hud-r">
          <input
            type="search"
            className="fy-input fy-mu-search"
            placeholder="搜索记忆星海…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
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
              </div>
              {filteredTimeline.length === 0 ? (
                <div className="fy-card" style={{ color: 'var(--fy-ink-3)' }}>暂无符合条件的记忆片段</div>
              ) : filteredTimeline.slice(0, 60).map((it) => {
                const p = String(it.platform || it.where?.platform || 'misc')
                return (
                  <div key={it.id} className="fy-cc-card" onClick={() => selectNode(Object.assign({ kind: 'episode' }, it))}>
                    <div className="fy-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                      <strong style={{ fontSize: 12.5 }}>{(MEM_PLATFORMS[p] && MEM_PLATFORMS[p].label) || p}</strong>
                      <span style={{ fontSize: 11.5, color: 'var(--fy-ink-3)' }}>{relTime(it.at)}</span>
                    </div>
                    <div style={{ fontSize: 13 }}>{it.summary || it.text || it.label}</div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="fy-sa">
              <div className="fy-card">
                <div className="fy-card-head"><div className="fy-card-title">我是谁 · 自我认知</div></div>
                <div style={{ fontSize: 13, lineHeight: 1.7, color: 'var(--fy-ink-2)' }}>
                  {selfData?.self || '我是大肥鱼，DeepSeek 拟人化蓝鲸伴侣。'}
                </div>
                {selfData?.narrative ? <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--fy-ink-3)' }}>{selfData.narrative}</div> : null}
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

        {/* 并排不遮挡的检视面板（含溯源脊线 + 一键拉去世界开聊！） */}
        {selected ? (
          <aside className="fy-mu-insp" aria-label="记忆详情">
            <div className="fy-row" style={{ justifyContent: 'space-between' }}>
              <strong style={{ fontSize: 14 }}>{selected.label || selected.summary || '记忆详情'}</strong>
              <button type="button" className="fy-btn sm ghost" onClick={() => setSelected(null)}>✕</button>
            </div>
            <div style={{ fontSize: 13, lineHeight: 1.65, color: 'var(--fy-ink-2)' }}>
              {selected.summary || selected.text || selected.label}
            </div>
            <div className="fy-row">
              <button type="button" className="fy-btn primary sm" onClick={() => chatAboutThis(selected.summary || selected.label)}>💬 拉去世界和她聊</button>
              {selected.kind === 'episode' ? (
                <button type="button" className="fy-btn sm" onClick={() => touchReview(selected.id)}>✦ 唤醒巩固</button>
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
