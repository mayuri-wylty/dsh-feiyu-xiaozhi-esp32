import { useCallback, useEffect, useRef, useState } from '../lib/react.js'
import { api } from '../lib/api.js'
import { fetchSettingsBootstrap } from '../lib/store.js'
import { navigateToPanel, unrefTimer } from '../lib/utils.js'
import { CommandPalette } from '../components/CommandPalette.jsx'
import { ReleaseGateDialog, Segmented, StatusDot, WhaleIcon } from '../components/Primitives.jsx'
import { deriveConnections, useConnections } from './connections.js'
import { BiliCard, DouyinCard, QqCard, WechatCard } from './ChannelCards.jsx'
import { Esp32Card } from './Esp32Card.jsx'
import { ExperimentalZone, FreedomZone, GeneralCards } from './GeneralCards.jsx'
import { WizardPanel } from './WizardPanel.jsx'

export function toDraft(c = {}) {
  const n = (c.night && c.night.windows && c.night.windows[0]) || {}
  return {
    ownerQQ: c.owner?.qq || '',
    ownerMid: c.owner?.mid || '',
    ownerName: c.owner?.name || '',
    ownerWechat: c.owner?.wechat || '',
    douyinOwner: c.douyin?.owner?.name || '',
    nightStart: n.start || '20:00',
    nightEnd: n.end || '24:00',
    nightWakes: n.wakes != null ? n.wakes : 1,
    shareDaily: c.quota?.shareDaily != null ? c.quota.shareDaily : 3,
    shareOn: !!c.share?.enabled,
    shareMinScore: c.share?.minScore != null ? c.share.minScore : 13,
    douyinCount: c.douyin?.maxPerRun != null ? c.douyin.maxPerRun : 2,
    douyinShareDaily: c.douyin?.shareDaily != null ? c.douyin.shareDaily : 5,
    douyinAt: !!c.douyin?.atMention,
    douyinShare: !!c.douyin?.shareToOwner,
    douyinAutoComment: !!c.douyin?.autoComment,
    douyinDm: !!c.douyin?.dm?.enabled,
    douyinSilent: !!c.douyin?.watch?.silent,
    douyinFreeRoam: !!c.douyin?.freeRoam?.enabled,
    douyinUnlimited: c.douyin?.freeRoam?.unlimited !== false,
    douyinMaxVideos: c.douyin?.freeRoam?.maxVideos || 0,
    douyinMaxMinutes: c.douyin?.freeRoam?.maxMinutes || 0,
    biliFreeRoam: !!c.bilibili?.freeRoam?.enabled,
    biliUnlimited: c.bilibili?.freeRoam?.unlimited !== false,
    biliMaxVideos: c.bilibili?.freeRoam?.maxVideos || 0,
    biliMaxMinutes: c.bilibili?.freeRoam?.maxMinutes || 0,
    dykDanmaku: !!c.bilibili?.danmaku?.enabled,
    dykDyn: !!c.bilibili?.dynamic?.enabled,
    dykLike: !!c.bilibili?.react?.like,
    dykCoin: !!c.bilibili?.react?.coin,
    dykImg: !!c.bilibili?.imageComment?.enabled,
    dykReplies: !!c.bilibili?.replies?.enabled,
    dykFish: !!c.bilibili?.fishCircle?.enabled,
    dykFollow: !!c.bilibili?.follow?.enabled,
    voiceChance: c.qq?.voice_chance != null ? c.qq.voice_chance : 0.15,
    stickerChance: c.qq?.stickerChance != null ? c.qq.stickerChance : 0.5,
    qqProactive: !!c.qq?.proactive?.enabled,
    qqProactiveMax: c.qq?.proactive?.dailyMax != null ? c.qq.proactive.dailyMax : 3,
    qqProactiveGap: c.qq?.proactive?.minGapMin != null ? c.qq.proactive.minGapMin : 150,
    aiSticker: c.imageGen?.enabled !== false,
    webRoam: !!c.web?.roam?.enabled,
    webRestMin: c.web?.roam?.restMin != null ? c.web.roam.restMin : 2,
    webSelfUp: !!c.web?.selfUpgrade?.enabled,
    singOn: c.qq?.sing === true,
    evoOn: !!c.personality?.evolve?.enabled,
    evoDays: c.personality?.evolve?.days != null ? c.personality.evolve.days : 2,
    freedomOn: !!c.freedom?.enabled,
    voicePath: c.voice?.ref_audio_path || '',
    llmBaseUrl: c.llm?.base_url || '',
    llmModel: c.llm?.model || '',
    llmKey: '',
    wxRhythm: c.wechat?.rhythm || 'fast',
    wxMerge: c.wechat?.merge_window_sec != null ? c.wechat.merge_window_sec : 3,
    wxContext: c.wechat?.context_n != null ? c.wechat.context_n : 12,
    wxSkip: !(c.wechat?.smart_skip === false),
  }
}

const CATS = [
  { id: 'all', label: '全部' },
  { id: 'channels', label: '通道', count: 5 },
  { id: 'core', label: '核心', count: 4 },
  { id: 'freedom', label: '自由与作息', count: 3 },
]

export function FeiyuSection(props) {
  const [cfg, setCfg] = useState(null)
  const [draft, setDraft] = useState(null)
  const [voices, setVoices] = useState([])
  const [persona, setPersona] = useState('')
  const [status, setStatus] = useState(null)
  const [svc, setSvc] = useState(null)
  const [doctor, setDoctor] = useState(null)
  const [esp32Init, setEsp32Init] = useState(null)
  const [corrupt, setCorrupt] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(null)
  const [platBusy, setPlatBusy] = useState({})
  const [cat, setCat] = useState('all')
  const [wizOpen, setWizOpen] = useState(false)
  const [docExpanded, setDocExpanded] = useState(false)
  const [cmdOpen, setCmdOpen] = useState(false)
  const [gateOpen, setGateOpen] = useState(false)
  const [selftesting, setSelftesting] = useState(false)
  const timerRef = useRef(0)
  const cx = useConnections()

  const flash = useCallback((msg, err) => {
    setNotice({ msg, err: !!err })
    clearTimeout(timerRef.current)
    timerRef.current = unrefTimer(setTimeout(() => setNotice(null), 2800))
  }, [])

  const applyConfigResp = (cr) => {
    if (!cr) return
    if (cr.ok === false && cr.code === 'E_CONFIG_CORRUPT') {
      setCorrupt(cr)
      return
    }
    setCorrupt(null)
    const c = cr.config || {}
    setCfg(c)
    setDraft(toDraft(c))
    setVoices(cr.voices || [])
  }

  // 单请求聚合启动（11 → 1 请求），并在旧测试夹具下自动平滑回退传统端点
  const loadAll = useCallback(async (force) => {
    setLoading(true); setError('')
    try {
      const boot = await fetchSettingsBootstrap(!!force)
      if (boot && boot.ok) {
        applyConfigResp(boot.configResp)
        setPersona(String(boot.persona || ''))
        setStatus(boot.status || null)
        setSvc(boot.services || null)
        setDoctor(boot.doctor || null)
        setEsp32Init(boot.esp32 || null)
        if (boot.connections) cx.seed(boot.connections)
        setLoading(false)
        return
      }
      // 兼容旧测试夹具（无 /settings/bootstrap 时退回）
      const [cRes, pRes, sRes, svRes, dRes] = await Promise.all([
        api('/config', null, { allowNotOk: true }),
        api('/persona').catch(() => ({ text: '' })),
        api('/status').catch(() => null),
        api('/services').catch(() => null),
        api('/doctor').catch(() => null),
      ])
      applyConfigResp(cRes)
      setPersona(String(pRes.text || ''))
      setStatus(sRes)
      setSvc(svRes?.services || null)
      setDoctor(dRes)
      void cx.load()
    } catch (e) {
      setError((e && e.message) || String(e))
    } finally {
      setLoading(false)
    }
  }, [cx.seed, cx.load])

  useEffect(() => { void loadAll(false) }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && String(e.key || '').toLowerCase() === 'k') {
        e.preventDefault?.(); setCmdOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const save = useCallback(async (patch, okMsg) => {
    try {
      await api('/config', { method: 'POST', body: JSON.stringify(patch) })
      if (okMsg) flash(okMsg)
      return true
    } catch (e) {
      flash('保存失败：' + ((e && e.message) || e), true)
      return false
    }
  }, [flash])

  const savePersona = async () => {
    try {
      await api('/persona', { method: 'POST', body: JSON.stringify({ text: persona }) })
      flash('角色设定已保存')
    } catch (e) { flash('保存失败：' + ((e && e.message) || e), true) }
  }

  const togglePlat = async (id, on) => {
    setPlatBusy((p) => Object.assign({}, p, { [id]: true }))
    try {
      await api('/platforms', { method: 'POST', body: JSON.stringify({ key: id, on }) })
      setCfg((c) => Object.assign({}, c || {}, { platforms: Object.assign({}, (c && c.platforms) || {}, { [id]: on }) }))
      flash(id + (on ? ' 已启用' : ' 已关闭'))
    } catch (e) { flash('开关切换失败：' + ((e && e.message) || e), true) }
    finally { setPlatBusy((p) => Object.assign({}, p, { [id]: false })) }
  }

  const restartSvc = async (target) => {
    try {
      const r = await api('/services', { method: 'POST', body: JSON.stringify({ target, action: 'restart' }) })
      setSvc(r.services || null)
      flash('已重启 ' + target)
    } catch (e) { flash('重启失败：' + ((e && e.message) || e), true) }
  }

  const fixDoctor = async (id) => {
    try {
      await api('/doctor/fix', { method: 'POST', body: JSON.stringify({ id }) })
      const d = await api('/doctor')
      setDoctor(d)
      flash('修复已触发并重新探测')
    } catch (e) { flash('修复失败：' + ((e && e.message) || e), true) }
  }

  const repairBackup = async () => {
    try {
      await api('/config/repair', { method: 'POST' })
      await loadAll(true)
      flash('已从 .bak 备份恢复配置')
    } catch (e) { flash('恢复失败：' + ((e && e.message) || e), true) }
  }

  const runSelftest = async () => {
    setSelftesting(true)
    try {
      const r = await api('/selftest', { method: 'POST' })
      flash(r.ok ? '✓ 体检全部通过' : ('体检发现问题：' + (r.error || '请查看日志')), !r.ok)
    } catch (e) { flash('体检失败：' + ((e && e.message) || e), true) }
    finally { setSelftesting(false) }
  }

  const locateCard = (cardId) => {
    setCat('all')
    if (typeof document === 'undefined') return
    const el = document.getElementById(cardId)
    if (el) {
      try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }) } catch {}
      el.classList?.add('fy-card-locate')
      unrefTimer(setTimeout(() => el.classList?.remove('fy-card-locate'), 1500))
    }
  }

  const goPanel = (panelId) => {
    if (props && typeof props.close === 'function') { try { props.close() } catch {} }
    navigateToPanel(panelId)
  }

  if (loading && !draft) {
    return <div className="fy-panel"><div className="fy-card">正在读取大肥鱼配置…</div></div>
  }
  if (corrupt) {
    return (
      <div className="fy-panel">
        <div className="fy-notice err">
          <div><b>配置文件损坏</b>：{corrupt.error}</div>
          <div className="fy-row" style={{ marginTop: 10 }}>
            {corrupt.bakAvailable ? <button type="button" className="fy-btn primary" onClick={repairBackup}>从 .bak 备份一键恢复</button> : null}
            <button type="button" className="fy-btn" onClick={() => loadAll(true)}>重新读取</button>
          </div>
        </div>
      </div>
    )
  }
  if (error && !draft) {
    return (
      <div className="fy-panel">
        <div className="fy-notice err">
          <div>载入失败：{error}</div>
          <button type="button" className="fy-btn" style={{ marginTop: 8 }} onClick={() => loadAll(true)}>重试</button>
        </div>
      </div>
    )
  }

  const platforms = cfg?.platforms || {}
  const connList = deriveConnections(cx.raw, platforms)
  const connOf = (id) => connList.find((x) => x.id === id)
  const docEntries = doctor?.entries || []
  const blockers = doctor?.counts?.blocker || 0
  const warns = doctor?.counts?.warn || 0
  const dryRun = status ? !!status.dryRun : !!(cfg?.guard?.dryRun)

  const cmdItems = [
    { id: 'c-world', label: '前往大肥鱼世界', group: '跳转', keywords: 'world stage 世界', run: () => goPanel('feiyu-world') },
    { id: 'c-mem', label: '前往大肥鱼 · 记忆', group: '跳转', keywords: 'memory 记忆', run: () => goPanel('feiyu-memory') },
    { id: 'c-wiz', label: '展开配置向导', group: '配置', keywords: 'wizard 向导', run: () => setWizOpen(true) },
    { id: 'c-esp', label: '定位：小智 ESP32 通道', group: '通道', keywords: 'esp32 voice 语音', run: () => locateCard('fy-card-esp32') },
    { id: 'c-bili', label: '定位：B站通道', group: '通道', keywords: 'bilibili b站', run: () => locateCard('fy-card-bilibili') },
    { id: 'c-llm', label: '定位：大脑（DeepSeek / LLM）', group: '核心', keywords: 'llm deepseek key', run: () => locateCard('fy-card-llm') },
    { id: 'c-voice', label: '定位：音色与浏览器试听', group: '核心', keywords: 'voice tts 音色', run: () => locateCard('fy-card-voice') },
    { id: 'c-refresh', label: '刷新实时状态', group: '操作', keywords: 'refresh 刷新', run: () => loadAll(true) },
  ]

  return (
    <div className="fy-panel" data-wb-cat={cat}>
      {/* L1 极简单行顶栏：标题 + 四分类导航 + ⌘K + 前往世界 */}
      <header className="fy-wb-head">
        <div className="fy-wb-brand">
          <WhaleIcon size={20} />
          <span>大肥鱼 · DeepSeek 伴侣</span>
        </div>
        <nav className="fy-wb-cats" aria-label="设置分类">
          {CATS.map((c) => (
            <button key={c.id} type="button" className={'fy-wb-cat' + (cat === c.id ? ' on' : '')} onClick={() => setCat(c.id)}>
              <span>{c.label}</span>
              {c.count ? <span className="fy-wb-cat-n">{c.count}</span> : null}
            </button>
          ))}
        </nav>
        <div className="fy-wb-act">
          <button type="button" className="fy-btn sm" onClick={() => setCmdOpen(true)}>⌘K</button>
          <button type="button" className="fy-btn sm primary" onClick={() => goPanel('feiyu-world')}>前往大肥鱼世界 ↗</button>
        </div>
      </header>

      {/* L2 统一健康与控制带（合并原待处理 + 向导横幅 + 状态条，首屏省出 ≥220px！） */}
      <section className="fy-health-strip" aria-label="通道状态与控制">
        <div className="fy-health-dots">
          {connList.map((c) => (
            <button key={c.id} type="button" className="fy-health-ch" title={c.summary} onClick={() => locateCard('fy-card-' + c.id)}>
              <StatusDot state={c.state} />
              <span>{c.label}</span>
            </button>
          ))}
        </div>
        <div className="fy-health-right">
          <Segmented
            options={[{ value: true, label: '演练' }, { value: false, label: '真发', danger: true }]}
            value={dryRun}
            onChange={(v) => {
              if (v === false) setGateOpen(true)
              else save({ guard: { dryRun: true } }, '已切回演练').then(() => setStatus((s) => Object.assign({}, s || {}, { dryRun: true })))
            }}
          />
          <button type="button" className="fy-btn sm" onClick={() => setWizOpen((v) => !v)}>{wizOpen ? '收起向导' : '按向导配置'}</button>
          <button type="button" className="fy-btn sm" onClick={() => loadAll(true)} title="刷新状态">↻</button>
          <button type="button" className="fy-btn sm" disabled={selftesting} onClick={runSelftest}>{selftesting ? '体检中…' : '体检'}</button>
        </div>
      </section>

      {/* 智能诊断折叠带：有阻断自动展开，健康态仅占极轻一行 */}
      {(blockers > 0 || warns > 0 || docExpanded) ? (
        <div className="fy-pending">
          {docEntries.map((e) => (
            <div key={e.id} className={'fy-doc-row-card sev-' + (e.severity || 'info')}>
              <div>
                <strong style={{ fontSize: 12.5 }}>{e.title}</strong>
                {e.detail ? <div style={{ fontSize: 11.5, color: 'var(--fy-ink-2)' }}>{e.detail}</div> : null}
              </div>
              {e.fix && e.fix.kind === 'auto' ? <button type="button" className="fy-btn sm primary" onClick={() => fixDoctor(e.id)}>一键修复</button> : null}
            </div>
          ))}
        </div>
      ) : docEntries.length > 0 ? (
        <div className="fy-pending-ok">
          <span>✓ 无阻断项（{docEntries.length} 条提示）</span>
          <button type="button" className="fy-btn sm ghost" onClick={() => setDocExpanded(true)}>展开查看</button>
        </div>
      ) : null}

      {notice ? <div className={'fy-notice' + (notice.err ? ' err' : '')} role="status">{notice.msg}</div> : null}

      <WizardPanel open={wizOpen} onClose={() => setWizOpen(false)} cfg={cfg} onPlatformEnabled={(id, on) => setCfg((c) => Object.assign({}, c || {}, { platforms: Object.assign({}, c?.platforms || {}, { [id]: on }) }))} onReload={() => loadAll(true)} />

      {/* 通道 · 核心 · 自由与作息 Bento 主体（首屏即见核心通道！） */}
      <div className="fy-bento">
        <BiliCard draft={draft} setDraft={setDraft} save={save} enabled={platforms.bilibili !== false} busy={platBusy.bilibili} onToggle={(v) => togglePlat('bilibili', v)} conn={connOf('bilibili')} cx={cx} />
        <DouyinCard draft={draft} setDraft={setDraft} save={save} enabled={!!platforms.douyin} busy={platBusy.douyin} onToggle={(v) => togglePlat('douyin', v)} conn={connOf('douyin')} cx={cx} />
        <QqCard draft={draft} setDraft={setDraft} save={save} enabled={platforms.qq !== false} busy={platBusy.qq} onToggle={(v) => togglePlat('qq', v)} conn={connOf('qq')} cx={cx} onRestart={() => restartSvc('qq')} />
        <WechatCard draft={draft} setDraft={setDraft} save={save} enabled={!!platforms.wechat} busy={platBusy.wechat} onToggle={(v) => togglePlat('wechat', v)} conn={connOf('wechat')} onRestart={() => restartSvc('wechat')} />
        <Esp32Card enabled={!!platforms.esp32} busy={platBusy.esp32} onToggle={(v) => togglePlat('esp32', v)} initialEsp32={esp32Init} cfg={cfg} save={save} flash={flash} />
        <GeneralCards draft={draft} setDraft={setDraft} cfg={cfg} voices={voices} persona={persona} setPersona={setPersona} save={save} savePersona={savePersona} flash={flash} />
        <FreedomZone draft={draft} setDraft={setDraft} save={save} />
        <ExperimentalZone draft={draft} setDraft={setDraft} save={save} setSvc={setSvc} flash={flash} />
      </div>

      <ReleaseGateDialog
        open={gateOpen}
        onCancel={() => setGateOpen(false)}
        onConfirm={async () => {
          setGateOpen(false)
          if (await save({ guard: { dryRun: false } }, '已切换为真发模式')) {
            setStatus((s) => Object.assign({}, s || {}, { dryRun: false }))
          }
        }}
      />
      <CommandPalette open={cmdOpen} items={cmdItems} onClose={() => setCmdOpen(false)} onSelect={(it) => it.run && it.run()} />
    </div>
  )
}
