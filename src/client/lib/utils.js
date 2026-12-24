export function clampNum(v, lo, hi) {
  const n = Number(v)
  if (!Number.isFinite(n)) return lo
  return n < lo ? lo : (n > hi ? hi : n)
}

export function lerpNum(a, b, t) {
  return a + (b - a) * clampNum(t, 0, 1)
}

export function normNum(v, dflt) {
  if (v === '' || v === null || v === undefined || (typeof v === 'string' && !v.trim())) {
    return dflt === undefined ? 0 : dflt
  }
  const n = Number(v)
  if (!Number.isFinite(n) || n < 0) return 0
  return n
}

export function prefersReducedMotion() {
  try {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return !!window.matchMedia('(prefers-reduced-motion: reduce)').matches
    }
  } catch {}
  return false
}

export function stageIsDark() {
  try {
    if (typeof document !== 'undefined' && document.documentElement) {
      const root = document.documentElement
      const attr = typeof root.getAttribute === 'function' ? root.getAttribute('data-theme') : ''
      if (attr === 'dark') return true
      if (attr === 'light') return false
      if (root.classList && typeof root.classList.contains === 'function') {
        if (root.classList.contains('dark')) return true
        if (root.classList.contains('light')) return false
      }
    }
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return !!window.matchMedia('(prefers-color-scheme: dark)').matches
    }
  } catch {}
  return false
}

export function spotlightProps() {
  return {
    onPointerMove(e) {
      try {
        const el = e && e.currentTarget
        if (!el || typeof el.getBoundingClientRect !== 'function' || !el.style) return
        const r = el.getBoundingClientRect()
        if (!r.width || !r.height) return
        el.style.setProperty('--mx', Math.round((Number(e.clientX) || 0) - r.left) + 'px')
        el.style.setProperty('--my', Math.round((Number(e.clientY) || 0) - r.top) + 'px')
        el.style.setProperty('--spot-o', '1')
      } catch {}
    },
    onPointerLeave(e) {
      try {
        const el = e && e.currentTarget
        if (el && el.style) el.style.setProperty('--spot-o', '0')
      } catch {}
    },
  }
}

export function moodPalette(val, hunger) {
  const v = clampNum(val == null ? 62 : val, 0, 100)
  const hg = clampNum(hunger == null ? 0 : hunger, 0, 100)
  // 高饥饿度呼吸更快（周期更短：1.8s ~ 7.5s）
  const pulseSec = Number(clampNum(6.2 - (hg / 100) * 3.8 + (v / 100) * 0.8, 1.8, 7.5).toFixed(2))
  if (hg >= 68) return { key: 'hungry', hue: 38, pulseSec, label: '想干饭', accent: '#f59e0b', glow: 'rgba(245,158,11,.32)' }
  if (v >= 80) return { key: 'bright', hue: 199, pulseSec, label: '元气满满', accent: '#38bdf8', glow: 'rgba(56,189,248,.34)' }
  if (v >= 55) return { key: 'calm', hue: 229, pulseSec, label: '深海惬意', accent: '#4d6bfe', glow: 'rgba(77,107,254,.30)' }
  if (v >= 35) return { key: 'drowsy', hue: 239, pulseSec, label: '有点犯困', accent: '#818cf8', glow: 'rgba(129,140,248,.28)' }
  return { key: 'low', hue: 350, pulseSec, label: '求摸头', accent: '#fb7185', glow: 'rgba(251,113,133,.30)' }
}

export function deepMerge(base, over) {
  const out = Object.assign({}, base && typeof base === 'object' && !Array.isArray(base) ? base : {})
  for (const k of Object.keys(over || {})) {
    const v = over[k]
    out[k] = v && typeof v === 'object' && !Array.isArray(v) ? deepMerge(out[k], v) : v
  }
  return out
}

export function unrefTimer(t) {
  try { if (t && typeof t.unref === 'function') t.unref() } catch {}
  return t
}

export function pad2(n) {
  return (n < 10 ? '0' : '') + Math.floor(Math.max(0, Number(n) || 0))
}

export function relTime(ts, nowMs) {
  const n = Number(ts)
  if (!Number.isFinite(n) || n <= 0) return '—'
  const sec = Math.max(0, Math.round(((nowMs || Date.now()) - n) / 1000))
  if (sec < 8) return '刚刚'
  if (sec < 60) return sec + ' 秒前'
  if (sec < 3600) return Math.round(sec / 60) + ' 分钟前'
  if (sec < 86400) return Math.round(sec / 3600) + ' 小时前'
  return Math.round(sec / 86400) + ' 天前'
}

export function setPathObj(pathStr, val) {
  const parts = String(pathStr).split('.')
  const root = {}
  let cur = root
  for (let i = 0; i < parts.length - 1; i++) {
    cur[parts[i]] = {}
    cur = cur[parts[i]]
  }
  cur[parts[parts.length - 1]] = val
  return root
}

// ── 宿主跨槽位跳转（由 apply(ctx) 注入）──────────────────────────────────────
let __hostCtx = null
export function setHostCtx(ctx) { __hostCtx = ctx || null }
export function navigateToPanel(panelId) {
  try {
    const lay = __hostCtx && (typeof __hostCtx.get === 'function' ? __hostCtx.get('layout') : __hostCtx.layout)
    if (lay && typeof lay.selectPanel === 'function') {
      lay.selectPanel(panelId)
      return true
    }
  } catch {}
  return false
}
