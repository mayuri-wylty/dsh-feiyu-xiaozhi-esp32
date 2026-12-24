import { useEffect, useRef, useState } from '../lib/react.js'

export function CommandPalette({ open, items = [], onClose, onSelect }) {
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const inputRef = useRef(null)

  useEffect(() => {
    if (open) {
      setQ('')
      setIdx(0)
      if (inputRef.current && typeof inputRef.current.focus === 'function') {
        try { inputRef.current.focus() } catch {}
      }
    }
  }, [open])

  if (!open) return null
  const needle = q.trim().toLowerCase()
  const filtered = needle
    ? items.filter((it) => (String(it.label || '') + ' ' + String(it.keywords || '') + ' ' + String(it.group || '')).toLowerCase().includes(needle))
    : items

  const run = (item) => {
    if (!item) return
    if (onSelect) onSelect(item)
    if (onClose) onClose()
  }

  return (
    <div className="fy-cmd-bg" role="dialog" aria-modal="true" aria-label="快捷指令舱" onClick={(e) => { if (e.target === e.currentTarget && onClose) onClose() }}>
      <div className="fy-cmd">
        <input
          ref={inputRef}
          type="text"
          className="fy-cmd-input"
          placeholder="搜索操作、通道、设置项或跳转入口…（Esc 关闭）"
          value={q}
          onChange={(e) => { setQ(e.target.value); setIdx(0) }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.preventDefault?.(); onClose && onClose() }
            else if (e.key === 'ArrowDown') { e.preventDefault?.(); setIdx((i) => Math.min(filtered.length - 1, i + 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault?.(); setIdx((i) => Math.max(0, i - 1)) }
            else if (e.key === 'Enter' && filtered[idx]) { e.preventDefault?.(); run(filtered[idx]) }
          }}
        />
        <div className="fy-cmd-list" role="listbox">
          {filtered.length === 0 ? (
            <div style={{ padding: '14px 10px', fontSize: 12.5, color: 'var(--fy-ink-3)' }}>没有匹配的指令</div>
          ) : filtered.map((it, i) => (
            <button
              key={it.id || i}
              type="button"
              role="option"
              aria-selected={i === idx ? 'true' : 'false'}
              className={'fy-cmd-item' + (i === idx ? ' on' : '') + (it.danger ? ' danger' : '')}
              onClick={() => run(it)}
            >
              <span>{it.label}</span>
              {it.group ? <span className="fy-cmd-tag">{it.group}</span> : null}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
