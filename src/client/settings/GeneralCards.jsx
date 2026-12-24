import { useRef, useState } from '../lib/react.js'
import { api, apiAudio } from '../lib/api.js'
import { createVoicePlayer } from '../lib/audio.js'
import { Card, DangerZone, Field, NumberField, Toggle, useSave } from '../components/Primitives.jsx'

export const EXP_ITEMS = [
  { key: 'singOn', label: '唱歌 / RVC', risk: '用她的音色翻唱：需要本机 RVC / Python 环境，一首歌可能占满 CPU 几分钟；结果发到主人 QQ。' },
  { key: 'webSelfUp', label: '自我升级', risk: '允许她修改自己的代码。改前自动备份，但改错仍可能影响运行，需要你复核测试结果。' },
  { key: 'webRoam', label: '自由上网', risk: '允许她自行搜索、读网页、写内容。活动记在上网日志里，随时可以关掉。' },
  { key: 'evoOn', label: '人格进化', risk: '定期复盘并改写「角色设定」中的自我迭代部分。改前自动存快照，但人设会随时间漂移。' },
]

export function GeneralCards({ draft, setDraft, cfg, voices = [], persona, personaDirty = false, setPersona, save, savePersona, flash }) {
  const { commitProps } = useSave({ save })
  const [previewing, setPreviewing] = useState(false)
  const playerRef = useRef(null)
  const setK = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }))

  // 浏览器原地试听音色（不再强制发 QQ 手机！）
  const previewInBrowser = async () => {
    setPreviewing(true)
    try {
      if (!playerRef.current) playerRef.current = createVoicePlayer()
      const hit = voices.find((v) => v.ref_audio_path === draft.voicePath)
      const { buffer, provider } = await apiAudio('/voice/speak', {
        text: '主人，这是我现在的声音，今天想吃三大碗白饭！',
        emotion: 'happy',
        ref_audio_path: draft.voicePath || undefined,
        prompt_text: hit?.prompt_text || undefined,
      })
      await playerRef.current.playWav(buffer)
      flash && flash('浏览器试听完成（' + provider + '）')
    } catch (e) {
      flash && flash('浏览器试听失败：' + ((e && e.message) || e), true)
    } finally {
      setPreviewing(false)
    }
  }

  const sendQqPreview = async () => {
    try {
      await api('/voice-test', { method: 'POST', body: JSON.stringify({ ref_audio_path: draft.voicePath }) })
      flash && flash('已合成并发送到主人 QQ')
    } catch (e) { flash && flash('QQ 试听失败：' + ((e && e.message) || e), true) }
  }

  const saveKey = async () => {
    const k = String(draft.llmKey || '').trim()
    if (!k) return
    const ok = await save({ llm: { api_key: k } }, 'API Key 已保存（不回显）')
    if (ok) setK('llmKey', '')
  }

  return (
    <>
      <Card id="fy-card-owner" title="主人信息" group="core" bento="half">
        <Field label="称呼" htmlFor="fy-in-owner-name"><input id="fy-in-owner-name" className="fy-input fy-w-md" value={draft.ownerName} onChange={(e) => setK('ownerName', e.target.value)} {...commitProps('owner.name', '称呼已保存')} /></Field>
        <Field label="QQ 号"><input className="fy-input fy-w-md" value={draft.ownerQQ} onChange={(e) => setK('ownerQQ', e.target.value)} {...commitProps('owner.qq', 'QQ 号已保存')} /></Field>
        <Field label="B站 mid"><input className="fy-input fy-w-md" value={draft.ownerMid} onChange={(e) => setK('ownerMid', e.target.value)} {...commitProps('owner.mid', 'B站 mid 已保存')} /></Field>
        <Field label="微信 wxid"><input className="fy-input fy-w-md" value={draft.ownerWechat} onChange={(e) => setK('ownerWechat', e.target.value)} {...commitProps('owner.wechat', '微信标识已保存')} /></Field>
        <Field label="抖音昵称"><input className="fy-input fy-w-md" value={draft.douyinOwner} onChange={(e) => setK('douyinOwner', e.target.value)} {...commitProps('douyin.owner.name', '抖音昵称已保存')} /></Field>
      </Card>

      <Card id="fy-card-llm" title="大脑（DeepSeek / 对话模型）" group="core" bento="half">
        <Field label="API Key" tip="环境变量 DEEPSEEK_API_KEY 或 LLM_API_KEY 优先于此处配置">
          <input className="fy-input fy-w-md" type="password" autoComplete="off" placeholder={cfg?.llm?.hasKey ? '已配置，留空则保持不变' : '未配置'} value={draft.llmKey} onChange={(e) => setK('llmKey', e.target.value)} />
          <button type="button" className="fy-btn sm primary" onClick={saveKey}>保存 Key</button>
        </Field>
        <Field label="接口地址"><input className="fy-input fy-w-md" placeholder="https://api.deepseek.com/v1" value={draft.llmBaseUrl} onChange={(e) => setK('llmBaseUrl', e.target.value)} {...commitProps('llm.base_url', '接口地址已保存')} /></Field>
        <Field label="模型"><input className="fy-input fy-w-md" placeholder="deepseek-chat / deepseek-reasoner" value={draft.llmModel} onChange={(e) => setK('llmModel', e.target.value)} {...commitProps('llm.model', '模型已保存')} /></Field>
      </Card>

      <Card id="fy-card-voice" title="音色与表情" group="core" bento="full">
        <Field label="当前音色">
          <select className="fy-input fy-w-md" value={draft.voicePath} onChange={(e) => { setK('voicePath', e.target.value); save({ voice: { ref_audio_path: e.target.value } }, '音色已保存') }}>
            <option value="">默认 / 未选</option>
            {voices.map((v) => <option key={v.name} value={v.ref_audio_path}>{v.name}{v.has_prompt ? '' : '（缺参考文本）'}</option>)}
          </select>
          <button type="button" className="fy-btn sm primary" disabled={previewing} onClick={previewInBrowser}>{previewing ? '合成中…' : '▶ 浏览器试听'}</button>
          <button type="button" className="fy-btn sm" onClick={sendQqPreview}>发到 QQ 试听</button>
        </Field>
        <Field label="语音概率" suffix={Math.round((Number(draft.voiceChance) || 0) * 100) + '%'}>
          <input
            type="range" min="0" max="1" step="0.05" value={draft.voiceChance}
            onChange={(e) => setK('voiceChance', Number(e.target.value))}
            onMouseUp={() => save({ qq: { voice_chance: Number(draft.voiceChance) } }, '语音概率已保存')}
            onPointerUp={(e) => { const n = Number(e?.currentTarget?.value ?? e?.target?.value); save({ qq: { voice_chance: Number.isFinite(n) ? n : Number(draft.voiceChance) } }, '语音概率已保存') }}
            onKeyUp={(e) => { const n = Number(e?.currentTarget?.value ?? e?.target?.value); save({ qq: { voice_chance: Number.isFinite(n) ? n : Number(draft.voiceChance) } }, '语音概率已保存') }}
            onBlur={(e) => { const n = Number(e?.currentTarget?.value ?? e?.target?.value); save({ qq: { voice_chance: Number.isFinite(n) ? n : Number(draft.voiceChance) } }, '语音概率已保存') }}
          />
        </Field>
        <Field label="表情包概率" suffix={Math.round((Number(draft.stickerChance) || 0) * 100) + '%'}>
          <input
            type="range" min="0" max="1" step="0.05" value={draft.stickerChance}
            onChange={(e) => setK('stickerChance', Number(e.target.value))}
            onMouseUp={() => save({ qq: { stickerChance: Number(draft.stickerChance) } }, '表情包概率已保存')}
            onPointerUp={(e) => { const n = Number(e?.currentTarget?.value ?? e?.target?.value); save({ qq: { stickerChance: Number.isFinite(n) ? n : Number(draft.stickerChance) } }, '表情包概率已保存') }}
            onKeyUp={(e) => { const n = Number(e?.currentTarget?.value ?? e?.target?.value); save({ qq: { stickerChance: Number.isFinite(n) ? n : Number(draft.stickerChance) } }, '表情包概率已保存') }}
            onBlur={(e) => { const n = Number(e?.currentTarget?.value ?? e?.target?.value); save({ qq: { stickerChance: Number.isFinite(n) ? n : Number(draft.stickerChance) } }, '表情包概率已保存') }}
          />
        </Field>
        <Field label="AI 现场绘表情"><Toggle on={draft.aiSticker} name="aiSticker" onChange={(v) => { setK('aiSticker', v); save({ imageGen: { enabled: v } }, 'AI 表情已保存') }} /></Field>
      </Card>

      <Card
        id="fy-card-persona"
        title="角色设定（persona.md）"
        group="core"
        bento="full"
        right={
          <div className="fy-row" style={{ gap: 6 }}>
            {personaDirty ? <span className="fy-dirty-dot" title="有未保存的改动" aria-label="有未保存的改动" /> : null}
            <button type="button" className="fy-btn sm primary" onClick={savePersona}>保存角色设定</button>
          </div>
        }
      >
        <textarea className="fy-textarea" value={persona} onChange={(e) => setPersona(e.target.value)} />
        <div style={{ fontSize: 11.5, color: 'var(--fy-ink-3)' }}>{persona.length} 字 · {persona ? persona.split('\n').length : 0} 行{personaDirty ? ' · 未保存' : ''}</div>
      </Card>
    </>
  )
}

export function FreedomZone({ draft, setDraft, save }) {
  const setK = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }))
  const parseH = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? Math.max(0, Math.min(24, Number(m[1]) + Number(m[2]) / 60)) : 20 }
  const fmtH = (h) => {
    const total = Math.round(((h % 24) + 24) % 24 * 2) * 30
    const hh = Math.floor(total / 60)
    const mm = total % 60
    return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm
  }
  const sH = parseH(draft.nightStart)
  const eH = parseH(draft.nightEnd)
  const overnight = eH < sH
  const spanH = overnight ? (24 - sH + eH) : Math.max(0.5, eH - sH)
  const wakes = Math.max(1, Math.min(12, Number(draft.nightWakes) || 1))
  const wakePcts = Array.from({ length: wakes }, (_, i) => (((sH + (spanH * (i + 0.5)) / wakes) % 24) / 24) * 100)

  const applyPreset = (start, end) => {
    setDraft(Object.assign({}, draft, { nightStart: start, nightEnd: end }))
    save({ night: { windows: [{ start, end, wakes: Number(draft.nightWakes) || 1 }] } }, '作息窗口已保存')
  }

  const stepWindow = (deltaH) => {
    const nextS = fmtH(sH + deltaH)
    const nextE = eH === 24 && deltaH === 0 ? '24:00' : fmtH(eH + deltaH)
    applyPreset(nextS, nextE)
  }

  return (
    <>
      <Card id="fy-card-freedom" title="完全自由" group="freedom" bento="half">
        <DangerZone title="完全自由总开关" active={draft.freedomOn}>
          <Field label="完全自由"><Toggle danger on={draft.freedomOn} name="freedomOn" onChange={(v) => { setK('freedomOn', v); save({ freedom: { enabled: v } }, v ? '完全自由已开启' : '完全自由已关闭') }} /></Field>
        </DangerZone>
      </Card>
      <Card id="fy-card-schedule" title="24 小时作息轨" group="freedom" bento="full">
        <div
          className="fy-sched-rail"
          role="slider"
          tabIndex={0}
          aria-label="24 小时作息窗口（左右方向键每次平移 30 分钟）"
          aria-valuemin={0}
          aria-valuemax={24}
          aria-valuenow={Math.round(sH)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') { e.preventDefault?.(); stepWindow(0.5) }
            else if (e.key === 'ArrowLeft') { e.preventDefault?.(); stepWindow(-0.5) }
          }}
        >
          {overnight ? (
            <>
              <div className="fy-sched-bar" data-segment="first" style={{ left: ((sH / 24) * 100) + '%', width: Math.max(2, ((24 - sH) / 24) * 100) + '%' }} />
              {eH > 0 ? <div className="fy-sched-bar" data-segment="wrap" style={{ left: '0%', width: Math.max(2, (eH / 24) * 100) + '%' }} /> : null}
            </>
          ) : (
            <div className="fy-sched-bar" style={{ left: ((sH / 24) * 100) + '%', width: Math.max(4, ((eH - sH) / 24) * 100) + '%' }} />
          )}
          {wakePcts.map((pct, i) => <span key={i} className="fy-sched-wake" style={{ left: pct + '%' }} title={'预计第 ' + (i + 1) + ' 次醒来'} />)}
        </div>
        <div className="fy-row">
          <button type="button" className="fy-btn sm" onClick={() => applyPreset('20:00', '24:00')}>晚间 20–24</button>
          <button type="button" className="fy-btn sm" onClick={() => applyPreset('22:00', '02:00')}>夜猫 22–02</button>
          <button type="button" className="fy-btn sm" onClick={() => applyPreset('08:00', '24:00')}>全天 08–24</button>
        </div>
        <div className="fy-row">
          <Field label="起止窗口">
            <input className="fy-input fy-w-xs" value={draft.nightStart} onChange={(e) => setK('nightStart', e.target.value)} onBlur={() => applyPreset(draft.nightStart, draft.nightEnd)} />
            <span>—</span>
            <input className="fy-input fy-w-xs" value={draft.nightEnd} onChange={(e) => setK('nightEnd', e.target.value)} onBlur={() => applyPreset(draft.nightStart, draft.nightEnd)} />
          </Field>
          <NumberField label="醒来次数" suffix="次/天" min={1} max={12} value={draft.nightWakes} onChange={(v) => setK('nightWakes', v)} onCommit={(n) => save({ night: { windows: [{ start: draft.nightStart, end: draft.nightEnd, wakes: n }] } })} />
        </div>
      </Card>
    </>
  )
}

export function ExperimentalZone({ draft, setDraft, save, setSvc, flash }) {
  const { commitProps } = useSave({ save })
  const [pending, setPending] = useState('')
  const setK = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }))
  const itemOf = (k) => EXP_ITEMS.find((x) => x.key === k) || { label: '', risk: '' }

  const applyOff = (key) => {
    setPending(''); setK(key, false)
    if (key === 'singOn') { save({ qq: { sing: false } }, '唱歌已关'); return }
    if (key === 'webSelfUp') { save({ web: { selfUpgrade: { enabled: false } } }, '自我升级已关'); return }
    if (key === 'evoOn') { save({ personality: { evolve: { enabled: false } } }, '人格进化已关'); return }
    if (key === 'webRoam') {
      save({ web: { roam: { enabled: false } } }, '自由上网已关')
      api('/services', { method: 'POST', body: JSON.stringify({ target: 'web-roam', action: 'stop' }) })
        .then((r) => setSvc && setSvc(r.services || null)).catch(() => {})
    }
  }

  const applyOn = async (key) => {
    setPending(''); setK(key, true)
    if (key === 'singOn') { await save({ qq: { sing: true } }, '唱歌已开，可前往「大肥鱼世界」派活点「唱一首」'); return }
    if (key === 'webSelfUp') { await save({ web: { selfUpgrade: { enabled: true } } }, '自我升级已开'); return }
    if (key === 'evoOn') { await save({ personality: { evolve: { enabled: true } } }, '人格进化已开'); return }
    if (key === 'webRoam') {
      const ok = await save({ web: { roam: { enabled: true } } }, '自由上网已开')
      if (!ok) return
      try {
        const r = await api('/services', { method: 'POST', body: JSON.stringify({ target: 'web-roam', action: 'start' }) })
        setSvc && setSvc(r.services || null)
      } catch (e) { flash && flash('自由上网启动失败：' + ((e && e.message) || e), true) }
    }
  }

  const pendingItem = pending ? itemOf(pending) : null
  return (
    <Card id="fy-card-experimental" title="实验功能" group="freedom" bento="half">
      <DangerZone title="实验功能（高风险 · 默认全关）" active={!!(draft.singOn || draft.webSelfUp || draft.webRoam || draft.evoOn)}>
        {EXP_ITEMS.map((it) => (
          <Field key={it.key} label={it.label} tip={it.risk}>
            <Toggle danger on={!!draft[it.key]} name={it.key} label={it.label} onChange={(v) => (v ? setPending(it.key) : applyOff(it.key))} />
          </Field>
        ))}
        {draft.webRoam ? (
          <Field label="轮间休息" suffix="分钟">
            <input type="number" min="1" max="60" value={draft.webRestMin} onChange={(e) => setK('webRestMin', e.target.value)} {...commitProps('web.roam.restMin', '轮间休息已保存', { className: 'fy-input fy-w-xs', parse: (v) => Math.max(1, Number(v) || 2) })} />
          </Field>
        ) : null}
        {draft.evoOn ? (
          <Field label="进化间隔" suffix="天">
            <input type="number" min="1" max="30" value={draft.evoDays} onChange={(e) => setK('evoDays', e.target.value)} {...commitProps('personality.evolve.days', '进化间隔已保存', { className: 'fy-input fy-w-xs', parse: (v) => Math.max(1, Number(v) || 2) })} />
          </Field>
        ) : null}
        {pendingItem ? (
          <div className="fy-exp-confirm" role="group" aria-label="确认开启实验功能">
            <div className="fy-exp-confirm-title">{'确认开启「' + pendingItem.label + '」？'}</div>
            <div className="fy-exp-confirm-risk">{pendingItem.risk}</div>
            <div className="fy-row">
              <button type="button" className="fy-btn sm primary" onClick={() => applyOn(pending)}>确认开启</button>
              <button type="button" className="fy-btn sm" onClick={() => setPending('')}>取消</button>
            </div>
          </div>
        ) : null}
      </DangerZone>
    </Card>
  )
}
