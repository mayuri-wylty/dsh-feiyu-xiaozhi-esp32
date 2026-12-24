import { useEffect, useState } from '../lib/react.js'
import { api } from '../lib/api.js'
import { Card, Field } from '../components/Primitives.jsx'

export const WIZARD_STEPS = ['选平台', '填必填', '测试', '启用']
export const WIZARD_PLATFORMS = [
  { key: 'bilibili', label: 'B站', need: 'Cookie（SESSDATA / bili_jct）' },
  { key: 'douyin', label: '抖音', need: '扫码登录' },
  { key: 'qq', label: 'QQ', need: '主人 QQ 号 + NapCat 扫码' },
  { key: 'wechat', label: '微信', need: 'PC 微信已登录' },
  { key: 'esp32', label: '小智 ESP32', need: '局域网地址（可留空自动探测）' },
]

export function WizardPanel({ open, onClose, cfg, onPlatformEnabled, onReload }) {
  const [step, setStep] = useState(0)
  const [plat, setPlat] = useState('bilibili')
  const [form, setForm] = useState({ sessdata: '', bili_jct: '', buvid3: '', ownerQQ: cfg?.owner?.qq || '', espHost: cfg?.esp32?.publicHost || '' })
  const [res, setRes] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (open) { setStep(0); setRes(null) }
  }, [open])

  if (!open) return null

  const saveFields = async () => {
    setBusy(true); setRes(null)
    try {
      if (plat === 'bilibili' && form.sessdata.trim()) {
        await api('/cookie', { method: 'POST', body: JSON.stringify({ sessdata: form.sessdata.trim(), bili_jct: form.bili_jct.trim(), buvid3: form.buvid3.trim() }) })
        setForm((f) => Object.assign({}, f, { sessdata: '', bili_jct: '', buvid3: '' }))
      } else if (plat === 'qq' && form.ownerQQ.trim()) {
        await api('/config', { method: 'POST', body: JSON.stringify({ owner: { qq: form.ownerQQ.trim() } }) })
      } else if (plat === 'esp32') {
        await api('/config', { method: 'POST', body: JSON.stringify({ esp32: { publicHost: form.espHost.trim() } }) })
      }
      setStep(2)
    } catch (e) { setRes({ ok: false, text: (e && e.message) || String(e) }) }
    finally { setBusy(false) }
  }

  const runTest = async () => {
    setBusy(true); setRes(null)
    try {
      if (plat === 'bilibili' || plat === 'douyin' || plat === 'qq') {
        const r = await api('/connections/check', { method: 'POST', body: JSON.stringify({ target: plat }) })
        setRes({ ok: !!r.result?.loggedIn, text: r.result?.loggedIn ? '连接验证通过 ✓' : ('未登录：' + (r.result?.error || '请检查凭据或扫码')) })
      } else if (plat === 'esp32') {
        const r = await api('/esp32/status')
        setRes({ ok: true, text: r.running ? '网关运行正常 ✓' : '开关尚未开启，可直接进入第 4 步启用后自动复测' })
      } else {
        setRes({ ok: true, text: '微信无需预填，可直接进入第 4 步启用' })
      }
    } catch (e) { setRes({ ok: false, text: '测试失败：' + ((e && e.message) || e) }) }
    finally { setBusy(false) }
  }

  const enablePlat = async () => {
    setBusy(true)
    try {
      await api('/platforms', { method: 'POST', body: JSON.stringify({ platform: plat, enabled: true }) })
      onPlatformEnabled && onPlatformEnabled(plat, true)
      onReload && onReload()
      setRes({ ok: true, text: '已启用并生效 ✓' })
    } catch (e) { setRes({ ok: false, text: '启用失败：' + ((e && e.message) || e) }) }
    finally { setBusy(false) }
  }

  return (
    <Card title="四步配置向导" right={<button type="button" className="fy-btn sm ghost" onClick={onClose}>✕ 收起</button>}>
      <div className="fy-wiz-steps">
        {WIZARD_STEPS.map((s, i) => <span key={s} className={'fy-wiz-step' + (i === step ? ' on' : '')}>{i + 1}. {s}</span>)}
      </div>

      {step === 0 ? (
        <div className="fy-row">
          {WIZARD_PLATFORMS.map((p) => (
            <button key={p.key} type="button" className={'fy-btn' + (plat === p.key ? ' primary' : '')} onClick={() => setPlat(p.key)}>
              {p.label}
            </button>
          ))}
          <button type="button" className="fy-btn primary" style={{ marginLeft: 'auto' }} onClick={() => setStep(1)}>下一步 →</button>
        </div>
      ) : step === 1 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {plat === 'bilibili' ? (
            <>
              <Field label="SESSDATA"><input className="fy-input fy-w-md" value={form.sessdata} onChange={(e) => setForm(Object.assign({}, form, { sessdata: e.target.value }))} /></Field>
              <Field label="bili_jct"><input className="fy-input fy-w-md" value={form.bili_jct} onChange={(e) => setForm(Object.assign({}, form, { bili_jct: e.target.value }))} /></Field>
            </>
          ) : plat === 'qq' ? (
            <Field label="主人 QQ 号"><input className="fy-input fy-w-md" value={form.ownerQQ} onChange={(e) => setForm(Object.assign({}, form, { ownerQQ: e.target.value }))} /></Field>
          ) : plat === 'esp32' ? (
            <Field label="局域网 IP"><input className="fy-input fy-w-md" placeholder="留空自动探测" value={form.espHost} onChange={(e) => setForm(Object.assign({}, form, { espHost: e.target.value }))} /></Field>
          ) : (
            <div style={{ fontSize: 12.5, color: 'var(--fy-ink-2)' }}>该平台无需手填字段，请直接进入下一步测试或扫码。</div>
          )}
          <div className="fy-row">
            <button type="button" className="fy-btn" onClick={() => setStep(0)}>← 上一步</button>
            <button type="button" className="fy-btn primary" disabled={busy} onClick={saveFields}>保存并下一步 →</button>
          </div>
        </div>
      ) : step === 2 ? (
        <div className="fy-row">
          <button type="button" className="fy-btn" onClick={() => setStep(1)}>← 上一步</button>
          <button type="button" className="fy-btn primary" disabled={busy} onClick={runTest}>{busy ? '测试中…' : '立即测试'}</button>
          <button type="button" className="fy-btn" onClick={() => setStep(3)}>进入启用 →</button>
        </div>
      ) : (
        <div className="fy-row">
          <button type="button" className="fy-btn" onClick={() => setStep(2)}>← 上一步</button>
          <button type="button" className="fy-btn primary" disabled={busy} onClick={enablePlat}>{busy ? '启用中…' : '立即启用该通道'}</button>
          <button type="button" className="fy-btn" onClick={onClose}>完成</button>
        </div>
      )}
      {res ? <div className={'fy-notice' + (res.ok ? '' : ' err')} style={{ marginTop: 8 }}>{res.text}</div> : null}
    </Card>
  )
}
