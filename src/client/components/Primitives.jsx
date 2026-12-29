import { useEffect, useRef, useState } from '../lib/react.js'
import { normNum, setPathObj, spotlightProps } from '../lib/utils.js'

// DeepSeek 拟人化蓝鲸品牌徽标（保留 KoiIcon 别名以兼容既有引用）
export function WhaleIcon({ size = 18, className = '' } = {}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M 3.5 14 C 3.5 9.2 7.2 6.6 11.8 6.9 C 15.1 7.1 17.1 9.5 17.8 12.2 C 19.3 11.1 20.4 9.8 21.1 8.5 C 21.4 10.9 20.5 12.9 18.8 14 C 19.8 14.9 20.5 15.8 20.8 17 C 19.2 16.7 17.9 15.8 16.8 14.8 C 15.1 17 11.8 17.9 8.6 17.6 C 5.6 17.3 3.5 15.9 3.5 14 Z"
        fill="currentColor"
        opacity="0.92"
      />
      <circle cx="8.4" cy="11.5" r="1.25" fill="#ffffff" />
      <path d="M 10.6 4.8 Q 11.8 2.8 13.4 3.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
export const KoiIcon = WhaleIcon

export function GalaxyIcon({ size = 18, className = '' } = {}) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="2.4" fill="currentColor" />
      <ellipse cx="12" cy="12" rx="9" ry="4.2" transform="rotate(-24 12 12)" />
      <circle cx="18.2" cy="8.2" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="6.2" cy="15.8" r="1" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function SettingsPanelIcon({ size = 16 } = {}) {
  return <WhaleIcon size={size} />
}

export function Card({ title, icon, right, id, group, wbGroup, bento, className = '', children }) {
  return (
    <section
      id={id}
      data-wb-group={group || wbGroup}
      data-bento={bento}
      className={'fy-card' + (className ? ' ' + className : '')}
      {...spotlightProps()}
    >
      {(title || right) ? (
        <div className="fy-card-head">
          <div className="fy-card-title">{icon}{title ? <span>{title}</span> : null}</div>
          {right ? <div className="fy-row">{right}</div> : null}
        </div>
      ) : null}
      <div className="fy-card-body">{children}</div>
    </section>
  )
}

const DOT_LABELS = { ok: '正常', warn: '注意', off: '异常', idle: '未检测', unknown: '未检测' }

export function StatusDot({ state = 'off', title, label, tip, tipId }) {
  const s = state === 'ok' || state === 'warn' || state === 'off' || state === 'idle' ? state : (state === 'unknown' ? 'idle' : 'off')
  const defaultTxt = DOT_LABELS[state] || DOT_LABELS[s] || '异常'
  if (tip) {
    return (
      <span className={'fy-tip fy-dot-' + s} tabIndex={0} aria-label={label || defaultTxt} aria-describedby={tipId}>
        <span id={tipId} role="tooltip" className="fy-tip-pop">{tip}</span>
      </span>
    )
  }
  const t = title || defaultTxt
  return <span className={'fy-dot-' + s} title={t} aria-label={label || t} />
}

export function Tip({ id, text, label = '说明', trigger = true, children }) {
  if (!text) return children || null
  return (
    <span className="fy-tip">
      {trigger ? (
        <button type="button" className="fy-tip-q" aria-label={label} aria-describedby={id}>?</button>
      ) : children}
      <span id={id} role="tooltip" className="fy-tip-pop">{text}</span>
    </span>
  )
}

export function Field({ label, htmlFor, suffix, tip, children }) {
  const lbl = htmlFor
    ? <label className="fy-label" htmlFor={htmlFor}>{label}</label>
    : <span className="fy-label">{label}</span>
  return (
    <div className="fy-row fy-field">
      {lbl}
      {children}
      {suffix ? <span className="fy-suffix">{suffix}</span> : null}
      {tip ? <Tip text={tip} label={String(label || '') + ' 说明'} /> : null}
    </div>
  )
}

export function Toggle({ on, onChange, disabled, danger, name, dataKey, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on ? 'true' : 'false'}
      aria-label={label || name || '开关'}
      data-key={dataKey || name}
      data-name={name}
      disabled={!!disabled}
      className={'fy-switch' + (on ? ' on' : '') + (danger ? ' fy-danger' : '')}
      onClick={() => !disabled && onChange && onChange(!on)}
    >
      <span className="fy-switch-thumb" />
    </button>
  )
}

export function Segmented({ options = [], value, onChange, disabled }) {
  const wrapRef = useRef(null)
  const [ind, setInd] = useState(null)
  const activeOpt = options.find((o) => value === o.value)
  const optSig = options.map((o) => String(o.value) + ':' + String(o.label || '')).join('|')

  useEffect(() => {
    const wrap = wrapRef && wrapRef.current
    if (!wrap || typeof wrap.querySelector !== 'function') return
    const measure = () => {
      try {
        const btn = wrap.querySelector('.fy-seg-opt.on')
        if (!btn || !btn.offsetWidth) { setInd(null); return }
        setInd({ x: btn.offsetLeft || 0, w: btn.offsetWidth })
      } catch {}
    }
    measure()
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(measure)
      ro.observe(wrap)
      return () => ro.disconnect()
    }
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
  }, [value, optSig])

  return (
    <div ref={wrapRef} className={'fy-seg' + (ind ? ' has-indicator' : '')} role="radiogroup">
      {ind ? (
        <span
          className={'fy-seg-indicator' + (activeOpt && activeOpt.danger ? ' is-danger' : '')}
          aria-hidden="true"
          style={{ width: ind.w + 'px', transform: 'translate3d(' + ind.x + 'px, 0, 0)' }}
        />
      ) : null}
      {options.map((o) => {
        const active = value === o.value
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={active ? 'true' : 'false'}
            disabled={!!disabled || !!o.disabled}
            className={'fy-seg-opt' + (active ? ' on' : '') + (o.danger ? ' danger' : '')}
            onClick={() => !disabled && onChange && onChange(o.value)}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function NumberField({ label, value, onChange, onCommit, suffix, min = 0, max, dflt, unlimited, onUnlimited, id, width = 'fy-w-xs', tip }) {
  const [buf, setBuf] = useState(null)
  const shown = buf !== null ? buf : (value == null ? '' : value)
  const commit = (e) => {
    const raw = buf !== null ? buf : (e && e.target ? e.target.value : null)
    const changed = buf !== null
    setBuf(null)
    if (!changed && !onChange) return
    if (onCommit && (changed || e)) {
      let n = normNum(raw, dflt !== undefined ? dflt : min)
      if (min != null && n < min) n = min
      if (max != null && n > max) n = max
      onCommit(n)
    }
  }
  return (
    <Field label={label} htmlFor={id} suffix={suffix} tip={tip}>
      <input
        id={id}
        type="number"
        min={min}
        max={max}
        disabled={!!unlimited}
        className={'fy-input ' + width}
        value={shown}
        onChange={(e) => {
          const v = e && e.target ? e.target.value : ''
          setBuf(v)
          if (onChange) onChange(v)
        }}
        onBlur={commit}
      />
      {typeof onUnlimited === 'function' ? (
        <span className="fy-unl">
          <span className="fy-unl-label">不限</span>
          <Toggle on={!!unlimited} label={(label || '') + ' 不限'} onChange={onUnlimited} />
        </span>
      ) : null}
    </Field>
  )
}

export function ChannelCard({ id, title, icon, state, statusTitle, channel, enabled, savedBadge, forceOpen = false, busy, onToggle, toggle, action, actions, group = 'channels', bento = 'half', children }) {
  const [manualExpanded, setManualExpanded] = useState(false)
  const canFold = enabled === false
  const isCollapsed = canFold && !manualExpanded && !forceOpen
  const actNode = actions || action
  const tgNode = toggle || (typeof onToggle === 'function'
    ? <Toggle on={!!enabled} disabled={!!busy} label={title} onChange={onToggle} />
    : null)
  return (
    <section
      id={id}
      data-wb-group={group}
      data-bento={bento}
      data-channel={channel}
      data-enabled={enabled === undefined ? undefined : String(!!enabled)}
      data-collapsed={isCollapsed ? 'true' : undefined}
      className="fy-card fy-channel"
      {...spotlightProps()}
    >
      <div className="fy-card-head">
        <div className="fy-card-title">
          {icon}
          <StatusDot state={state} title={statusTitle} />
          <span>{title}</span>
          {savedBadge ? <span className="fy-saved-chip" role="status">✓ 已保存</span> : null}
        </div>
        {tgNode ? (
          <div className="fy-card-act">{tgNode}{actNode}</div>
        ) : (actNode || null)}
      </div>
      {canFold ? (
        <div className="fy-fold-bar">
          <span>{isCollapsed ? '通道未启用 · 已收起高级参数' : '预配模式（打开右上开关后生效）'}</span>
          <button
            type="button"
            className="fy-details-toggle"
            aria-expanded={isCollapsed ? 'false' : 'true'}
            onClick={() => setManualExpanded((v) => !v)}
          >
            <span className={'fy-chevron' + (isCollapsed ? '' : ' is-open')} aria-hidden="true">▸</span>
            {isCollapsed ? '展开预配' : '收起预配'}
          </button>
        </div>
      ) : null}
      <div className={'fy-card-body' + (isCollapsed ? ' is-collapsed' : '')}>{children}</div>
    </section>
  )
}

export function DangerZone({ title, summary, active, defaultOpen = false, children }) {
  const [open, setOpen] = useState(!!defaultOpen)
  return (
    <div className={'fy-zone' + (active ? ' is-active' : '')} data-active={active ? 'true' : undefined}>
      <button type="button" className="fy-zone-head" aria-expanded={open ? 'true' : 'false'} onClick={() => setOpen((v) => !v)}>
        <span><span className={'fy-chevron' + (open ? ' is-open' : '')} aria-hidden="true">▸</span>{title}</span>
        {summary ? <span className="fy-zone-summary">{summary}</span> : null}
      </button>
      <div className="fy-zone-body" style={{ display: open ? 'flex' : 'none' }}>{children}</div>
    </div>
  )
}

export function FreeBrowse({ label = '自由刷', platform, draft, setDraft, save, toggleFreeRoam, enabled, unlimited, maxVideos, maxMinutes, onChange, onSave }) {
  // 支持精简 props 与 (platform, draft, setDraft, save, toggleFreeRoam) 双调用约定
  if (platform && draft) {
    const pre = platform === 'douyin' ? 'douyin' : 'bili'
    const cfgPlat = platform === 'douyin' ? 'douyin' : 'bilibili'
    const cnPlat = platform === 'douyin' ? '抖音' : 'B站'
    const kEn = pre + 'FreeRoam', kUn = pre + 'Unlimited', kVid = pre + 'MaxVideos', kMin = pre + 'MaxMinutes'
    const setK = (k, v) => setDraft && setDraft(Object.assign({}, draft, { [k]: v }))
    return (
      <div className="fy-group sub">
        <Field label="启用">
          <Toggle
            on={!!draft[kEn]}
            dataKey={kEn}
            label={cnPlat + '自由刷'}
            onChange={(v) => {
              setK(kEn, v)
              save && save({ [cfgPlat]: { freeRoam: { enabled: v } } }, (v ? '已开启' : '已关闭') + (platform === 'bili' ? ' ' : '') + cnPlat + '自由刷')
              toggleFreeRoam && toggleFreeRoam(cfgPlat, v)
            }}
          />
        </Field>
        <Field label="不限量">
          <Toggle
            on={!!draft[kUn]}
            dataKey={kUn}
            label={cnPlat + '不限量'}
            onChange={(v) => {
              setK(kUn, v)
              save && save({ [cfgPlat]: { freeRoam: { unlimited: v } } }, v ? '自由：不限条数/时长' : '按下面限度刷')
            }}
          />
        </Field>
        <NumberField label="最大条数" suffix="条" value={draft[kVid]} onChange={(v) => setK(kVid, v)} onCommit={(n) => save && save({ [cfgPlat]: { freeRoam: { maxVideos: n } } }, cnPlat + '自由刷条数已保存')} />
        <NumberField label="最长时长" suffix="分钟" value={draft[kMin]} onChange={(v) => setK(kMin, v)} onCommit={(n) => save && save({ [cfgPlat]: { freeRoam: { maxMinutes: n } } }, cnPlat + '自由刷时长已保存')} />
      </div>
    )
  }
  return (
    <div className="fy-card-body">
      <Field label={label}>
        <Toggle on={!!enabled} label={label + ' 开关'} onChange={(v) => { onChange('enabled', v); onSave && onSave({ enabled: v }) }} />
      </Field>
      {enabled ? (
        <>
          <Field label="不限量">
            <Toggle on={!!unlimited} label={label + ' 不限量'} onChange={(v) => { onChange('unlimited', v); onSave && onSave({ unlimited: v }) }} />
          </Field>
          {!unlimited ? (
            <>
              <NumberField label="最大条数" suffix="条" value={maxVideos} onChange={(v) => onChange('maxVideos', v)} onCommit={(n) => onSave && onSave({ maxVideos: n })} />
              <NumberField label="最长时长" suffix="分钟" value={maxMinutes} onChange={(v) => onChange('maxMinutes', v)} onCommit={(n) => onSave && onSave({ maxMinutes: n })} />
            </>
          ) : null}
        </>
      ) : null}
    </div>
  )
}

export function useSave({ save } = {}) {
  const [flashed, setFlashed] = useState({})
  const commitProps = (pathStr, msg, opts = {}) => {
    const baseCls = opts.className || 'fy-input'
    const className = flashed[pathStr] ? baseCls + ' fy-flash' : baseCls
    return {
      className,
      async onBlur(e) {
        const raw = e && e.target ? e.target.value : ''
        const val = typeof opts.parse === 'function' ? opts.parse(raw) : raw
        if (typeof save !== 'function') return
        const ok = await save(setPathObj(pathStr, val), msg)
        if (ok) {
          setFlashed((f) => Object.assign({}, f, { [pathStr]: true }))
          setTimeout(() => setFlashed((f) => Object.assign({}, f, { [pathStr]: false })), 900)
        }
      },
    }
  }
  return { commitProps }
}

// 外发真发二次确认（默认聚焦取消，防止误触真发）
export function ReleaseGateDialog({ open, busy, onCancel, onConfirm }) {
  const cancelRef = useRef(null)
  useEffect(() => {
    if (open && cancelRef.current && typeof cancelRef.current.focus === 'function') {
      try { cancelRef.current.focus() } catch {}
    }
  }, [open])
  if (!open) return null
  return (
    <div className="fy-modal-bg" role="dialog" aria-modal="true" aria-label="切换为真发？">
      <div className="fy-modal">
        <div className="fy-modal-title">切换为真发？</div>
        <div className="fy-modal-desc">
          切到「真发」后，她在 B站、QQ、微信等已开启通道的评论、动态、点赞与消息将真实对外发出。请确认账号与额度配置无误。
        </div>
        <div className="fy-modal-act">
          <button ref={cancelRef} type="button" className="fy-btn" disabled={!!busy} onClick={onCancel}>取消</button>
          <button type="button" className="fy-btn danger" disabled={!!busy} onClick={onConfirm}>{busy ? '切换中…' : '确认切换真发'}</button>
        </div>
      </div>
    </div>
  )
}
