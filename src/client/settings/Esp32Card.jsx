import { useCallback, useEffect, useState } from '../lib/react.js'
import { api, apiRetry } from '../lib/api.js'
import { ChannelCard, Field, StatusDot, Tip } from '../components/Primitives.jsx'
import { relTime } from '../lib/utils.js'

const PROV_KIND_LABEL = { asr: '语音识别（ASR）', tts: '语音合成（TTS）' }

export function provInitForm(meta, saved) {
  const out = {}
  for (const f of meta.fields) {
    if (f.secret) { out[f.key] = ''; continue }
    const v = saved && saved[f.key]
    out[f.key] = (v !== undefined && v !== null && v !== '') ? String(v) : (f.default !== undefined ? String(f.default) : '')
  }
  return out
}

export function buildProviderTestBody(kind, meta, form, persist) {
  const values = {}
  for (const f of meta.fields) {
    const raw = String(form[f.key] == null ? '' : form[f.key]).trim()
    if (raw === '') continue
    if (f.type === 'number') {
      const n = Number(raw)
      if (Number.isFinite(n)) values[f.key] = n
    } else values[f.key] = raw
  }
  return { kind, id: meta.id, values, persist: !!persist }
}

export function describeTestResult(r) {
  if (!r || r.ok !== true) return '测试失败：' + ((r && r.error) || '未知错误')
  let t = '连接成功 · ' + r.ms + 'ms'
  if (r.ttsFirstMs != null) t += ' · 首包 ' + r.ttsFirstMs + 'ms'
  if (r.persisted) t += ' · 已启用为主（' + r.primary + '，兜底 ' + r.fallback + '）'
  else if (r.persistError) t += ' · ' + r.persistError
  return t
}

export function describePipeline(p) {
  if (!p) return { text: '—', warn: '' }
  const part = (k, label) => {
    const x = p[k]
    if (!x) return ''
    return label + ' ' + (x.primary || '—') + (x.fallback ? '（兜底 ' + x.fallback + '）' : '') + (x.ready === false ? ' ✗' : '')
  }
  const text = [part('asr', 'ASR'), part('tts', 'TTS')].filter(Boolean).join(' · ') || '—'
  const warn = p.degraded ? ('已降级：' + (p.reason || [p.asr && p.asr.error, p.tts && p.tts.error].filter(Boolean).join('；') || '原因未知')) : ''
  return { text, warn }
}

function provPick(data, kind, id) {
  const meta = data.providers.find((p) => p.kind === kind && p.id === id)
  const cur = data.current && data.current[kind]
  const saved = Object.assign({}, (cur && cur.values && cur.values[meta.configKey]) || {})
  return { id: meta.id, form: provInitForm(meta, saved), hasKey: !!saved.hasKey, preset: saved.preset || '', auto: true, res: null, busy: false }
}

function buildInitialProvUi(j, keep) {
  if (!j || !Array.isArray(j.providers)) return {}
  const next = {}
  for (const kind of ['asr', 'tts']) {
    const list = j.providers.filter((p) => p.kind === kind)
    const cur = j.current && j.current[kind]
    const primary = cur && list.find((p) => p.id === cur.primary && !p.local)
    const cloud = list.find((p) => !p.local)
    const pick = primary ? primary.id : (cloud ? cloud.id : (list[0] && list[0].id))
    if (pick) next[kind] = Object.assign(provPick(j, kind, pick), keep && keep[kind] ? { res: keep[kind] } : {})
  }
  return next
}

export function Esp32Providers({ initialProviders, onChanged } = {}) {
  const [prov, setProv] = useState(initialProviders || null)
  const [provUi, setProvUi] = useState(() => buildInitialProvUi(initialProviders))

  useEffect(() => {
    if (initialProviders) {
      setProv(initialProviders)
      setProvUi(buildInitialProvUi(initialProviders))
      return
    }
    let alive = true
    apiRetry('/esp32/providers').then((p) => {
      if (!alive || !p) return
      setProv(p)
      setProvUi(buildInitialProvUi(p))
    }).catch(() => {})
    return () => { alive = false }
  }, [initialProviders])

  if (!prov || !Array.isArray(prov.providers)) return null
  const pd = describePipeline(prov.pipeline)

  const doProvTest = async (kind) => {
    const s = provUi[kind]
    const meta = prov.providers.find((p) => p.kind === kind && p.id === s.id)
    setProvUi((u) => Object.assign({}, u, { [kind]: Object.assign({}, s, { busy: true, res: null }) }))
    let r
    try {
      r = await api('/esp32/providers/test', {
        method: 'POST',
        body: JSON.stringify(buildProviderTestBody(kind, meta, s.form, s.auto !== false)),
      })
    } catch (e) {
      r = { ok: false, error: String((e && e.message) || e) }
    }
    const res = { ok: r.ok === true, text: describeTestResult(r) }
    if (r.ok && r.persisted) {
      const nextP = await apiRetry('/esp32/providers').catch(() => prov)
      setProv(nextP)
      setProvUi(buildInitialProvUi(nextP, { [kind]: res }))
      if (onChanged) onChanged()
    } else {
      setProvUi((u) => Object.assign({}, u, { [kind]: Object.assign({}, u[kind], { busy: false, res }) }))
    }
  }

  const doProvSave = async (kind) => {
    const s = provUi[kind]
    const meta = prov.providers.find((p) => p.kind === kind && p.id === s.id)
    const body = buildProviderTestBody(kind, meta, s.form, false)
    setProvUi((u) => Object.assign({}, u, { [kind]: Object.assign({}, s, { busy: true }) }))
    try {
      await api('/config', { method: 'POST', body: JSON.stringify({ esp32: { [kind]: { [meta.configKey]: body.values } } }) })
      setProvUi((u) => Object.assign({}, u, { [kind]: Object.assign({}, u[kind], { busy: false, res: { ok: true, text: '已保存（未切换主用）' } }) }))
      if (onChanged) onChanged()
    } catch (e) {
      setProvUi((u) => Object.assign({}, u, { [kind]: Object.assign({}, u[kind], { busy: false, res: { ok: false, text: '保存失败：' + ((e && e.message) || e) } }) }))
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <Field label="生效语音管线"><span className="fy-mono">{pd.text}</span></Field>
      {pd.warn ? <div className="fy-notice err">{pd.warn}</div> : null}
      <div className="fy-prov-cols">
        {['asr', 'tts'].map((kind) => {
          const s = provUi[kind]
          if (!s) return null
          const list = prov.providers.filter((p) => p.kind === kind)
          const meta = list.find((p) => p.id === s.id) || list[0]
          return (
            <div key={kind} className="fy-esp32-kind">
              <div className="fy-esp32-sec">{PROV_KIND_LABEL[kind]}</div>
              <Field label="服务商">
                <select className="fy-input" value={s.id} onChange={(e) => setProvUi((u) => Object.assign({}, u, { [kind]: provPick(prov, kind, e.target.value) }))}>
                  {list.map((p) => <option key={p.id} value={p.id}>{p.label}{p.local ? '（本地）' : ''}</option>)}
                </select>
              </Field>
              {Array.isArray(meta.presets) && meta.presets.length > 0 ? (
                <Field label="快捷预设">
                  {meta.presets.map((pr) => (
                    <button
                      key={pr.id}
                      type="button"
                      className="fy-btn sm"
                      onClick={() => setProvUi((u) => Object.assign({}, u, {
                        [kind]: Object.assign({}, u[kind], {
                          preset: pr.id,
                          form: Object.assign({}, u[kind].form, pr.values || {}),
                        }),
                      }))}
                    >
                      {pr.label}
                    </button>
                  ))}
                </Field>
              ) : null}
              {meta.fields.map((f) => (
                <Field key={f.key} label={f.label + (f.required ? ' *' : '')}>
                  <input
                    className="fy-input fy-w-md"
                    type={f.type === 'password' ? 'password' : (f.type === 'number' ? 'number' : 'text')}
                    autoComplete="off"
                    title={f.hint || undefined}
                    value={s.form[f.key] == null ? '' : s.form[f.key]}
                    placeholder={f.secret ? (s.hasKey ? '已保存，留空保持不变' : '未配置') : (f.placeholder || '')}
                    onChange={(e) => setProvUi((u) => Object.assign({}, u, { [kind]: Object.assign({}, u[kind], { form: Object.assign({}, u[kind].form, { [f.key]: e.target.value }) }) }))}
                  />
                  {f.hint ? <Tip text={f.hint} /> : null}
                </Field>
              ))}
              <div className="fy-row">
                {meta.testable ? <button type="button" className="fy-btn sm primary" title="通过后自动启用为主" disabled={s.busy} onClick={() => doProvTest(kind)}>{s.busy ? '测试中…' : '测试连接'}</button> : null}
                {meta.fields.length ? <button type="button" className="fy-btn sm" disabled={s.busy} onClick={() => doProvSave(kind)}>仅保存</button> : null}
              </div>
              {s.res ? <div className={'fy-notice' + (s.res.ok ? '' : ' err')}>{s.res.text}</div> : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function Esp32Card({ enabled, busy, onToggle, initialEsp32, cfg, save, flash }) {
  const [st, setSt] = useState(initialEsp32?.status || null)
  const [prov, setProv] = useState(initialEsp32?.providers || null)
  const [packs, setPacks] = useState(initialEsp32?.avatar?.packs || [])
  const [packId, setPackId] = useState('')
  const [selfcheck, setSelfcheck] = useState(null)
  const [checking, setChecking] = useState(false)
  const [pushing, setPushing] = useState(false)
  const [rotating, setRotating] = useState(false)
  const [showOps, setShowOps] = useState(false)
  const [wlInput, setWlInput] = useState('')

  const reloadAll = useCallback(async () => {
    const [s, p, a] = await Promise.all([
      apiRetry('/esp32/status').catch(() => null),
      apiRetry('/esp32/providers').catch(() => null),
      apiRetry('/esp32/avatar').catch(() => null),
    ])
    if (s) setSt(s)
    if (p) setProv(p)
    if (a && Array.isArray(a.packs)) setPacks(a.packs)
  }, [])

  // 仅当未通过 bootstrap 预注入数据时才独立拉取，彻底消除首屏重复请求
  useEffect(() => {
    if (!initialEsp32) void reloadAll()
  }, [])

  const runSelfcheck = async () => {
    setChecking(true)
    try { setSelfcheck(await api('/esp32/selfcheck', { method: 'POST' })) }
    catch (e) { flash && flash('自检失败：' + ((e && e.message) || e), true) }
    finally { setChecking(false) }
  }

  const pushAvatar = async () => {
    const chosen = packId || (packs.find((p) => p.ok)?.packId || '')
    if (!chosen) return
    setPushing(true)
    try {
      const r = await api('/esp32/avatar/push', { method: 'POST', body: JSON.stringify({ packId: chosen }) })
      flash && flash(r.ok ? '已推送形象包，设备正在重启应用' : (r.error || '推送失败'), !r.ok)
    } catch (e) { flash && flash('推送失败：' + ((e && e.message) || e), true) }
    finally { setPushing(false) }
  }

  const rotateToken = async () => {
    setRotating(true)
    try {
      const r = await api('/esp32/token', { method: 'POST' })
      await reloadAll()
      flash && flash(r.nextStep || '令牌已轮换，请给设备断电重启', !r.ok)
    } catch (e) { flash && flash('轮换失败：' + ((e && e.message) || e), true) }
    finally { setRotating(false) }
  }

  const whitelist = Array.isArray(cfg?.esp32?.allowDevices) ? cfg.esp32.allowDevices : []
  const addWhitelist = (dev) => {
    const v = String(dev || wlInput).trim().toLowerCase()
    if (!v || whitelist.includes(v)) return
    setWlInput('')
    save && save({ esp32: { allowDevices: whitelist.concat([v]) } }, '已加入设备白名单')
  }
  const removeWhitelist = (dev) => {
    save && save({ esp32: { allowDevices: whitelist.filter((x) => x !== dev) } }, '已移出白名单')
  }

  const cardState = !enabled ? 'idle' : (st?.running ? (st.tokenSet && st.asrAvailable ? 'ok' : 'warn') : 'off')
  const pd = describePipeline(prov && prov.pipeline)
  const devices = Array.isArray(st?.devices) ? st.devices : []

  return (
    <ChannelCard
      id="fy-card-esp32"
      channel="esp32"
      title="小智 ESP32 语音终端"
      bento="full"
      state={cardState}
      statusTitle={st?.running ? '网关运行中' : '未运行'}
      enabled={enabled}
      forceOpen={Boolean(checking || selfcheck)}
      busy={busy}
      onToggle={onToggle}
      actions={
        <>
          <button type="button" className="fy-btn sm" onClick={reloadAll}>↻</button>
          <button type="button" className="fy-btn sm" disabled={checking} onClick={runSelfcheck}>{checking ? '自检中…' : '自检'}</button>
        </>
      }
    >
      <Field label="实时状态">
        <StatusDot state={st?.running ? 'ok' : 'off'} /><span>网关</span>
        <StatusDot state={st?.tokenSet ? 'ok' : 'warn'} /><span>Token</span>
        <StatusDot state={st?.asrAvailable ? 'ok' : 'warn'} /><span>ASR</span>
        <span style={{ fontSize: 12, color: 'var(--fy-ink-2)', marginLeft: 6 }}>在线设备：{devices.length} 台</span>
      </Field>
      <Field label="生效语音管线"><span className="fy-mono">{pd.text}</span></Field>
      {st?.pendingDeviceReboot ? (
        <div className="fy-doc-row-card sev-warn" role="status">
          <div>
            <strong style={{ fontSize: 12 }}>待设备断电重启</strong>
            <div style={{ fontSize: 11.5, color: 'var(--fy-ink-2)' }}>网关令牌已轮换，ESP32 仅在开机 OTA 时拉取新令牌；请给设备重新上电，设备上线后此提示自动消除。</div>
          </div>
        </div>
      ) : null}
      {pd.warn ? <div className="fy-notice err">{pd.warn}</div> : null}
      {st?.lastError ? <div className="fy-notice err">最近错误：{st.lastError}</div> : null}

      <Field label="屏幕形象包">
        <select className="fy-input fy-w-md" value={packId || (packs.find((p) => p.ok)?.packId || '')} onChange={(e) => setPackId(e.target.value)}>
          {packs.length === 0 ? <option value="">暂无已打包形象</option> : packs.map((p) => (
            <option key={p.packId} value={p.packId} disabled={!p.ok}>{p.name || p.packId}{!p.ok ? '（不可用）' : ''}</option>
          ))}
        </select>
        <button type="button" className="fy-btn sm primary" disabled={pushing || devices.length === 0 || !packs.some((p) => p.ok)} onClick={pushAvatar}>
          {pushing ? '推送中…' : '推送到设备'}
        </button>
      </Field>

      {selfcheck ? (
        <div className="fy-notice">{selfcheck.ok ? '✓ 网关 / OTA / 握手 / Token 自检通过' : '自检存在异常，请查看诊断条目'}</div>
      ) : null}

      {/* 渐进披露：把 OTA URL、设备白名单、云端 ASR/TTS 工程细项收进清晰展开区 */}
      <button type="button" className="fy-details-toggle" onClick={() => setShowOps((v) => !v)}>
        {showOps ? '▾ 收起云端 ASR/TTS 与设备运维配置' : '▸ 展开云端 ASR/TTS、OTA 地址与设备白名单'}
      </button>

      {showOps ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {st?.otaUrl ? (
            <Field label="OTA 地址" tip="服务地址为固件编译期常量，更换局域网 IP 或端口需重新烧录固件">
              <span className="fy-mono">{st.otaUrl}</span>
            </Field>
          ) : null}
          <Field label="接入令牌" tip="轮换后网关自动重启，但设备必须断电重启才能拉取新令牌">
            <span style={{ fontSize: 12, color: 'var(--fy-ink-2)' }}>{st?.tokenSet ? '已配置（不回显）' : '未配置'}</span>
            <button type="button" className="fy-btn sm" disabled={rotating} onClick={rotateToken}>{rotating ? '轮换中…' : '轮换 Token'}</button>
          </Field>
          <Field label="设备白名单">
            {whitelist.map((d) => (
              <span key={d} className="fy-btn sm">{d} <b onClick={() => removeWhitelist(d)} style={{ cursor: 'pointer' }}>×</b></span>
            ))}
            <input className="fy-input fy-w-sm" placeholder="添加 Device-Id" value={wlInput} onChange={(e) => setWlInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addWhitelist() }} />
            <button type="button" className="fy-btn sm" onClick={() => addWhitelist()}>＋</button>
          </Field>
          {devices.length > 0 ? (
            <Field label="在线设备">
              {devices.map((d) => (
                <span key={d.deviceId} className="fy-mono" style={{ marginRight: 10 }}>{d.deviceId} ({relTime(d.lastSeenAt)})</span>
              ))}
            </Field>
          ) : null}

          <Esp32Providers initialProviders={prov} onChanged={reloadAll} />
        </div>
      ) : null}
    </ChannelCard>
  )
}
