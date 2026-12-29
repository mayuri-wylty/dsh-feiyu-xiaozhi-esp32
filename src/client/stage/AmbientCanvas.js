// 按需唤醒 · 零空转深海粒子与本机硬件环境物理共鸣引擎（V3 T06）
// 支持 envMood: 'hotspring'（算力温泉琥珀蒸汽泡）| 'deepnight'（深夜荧光水母）| 'mist'（海雾轻浮）| 'serene'
// 以及 'levelup' 金色星尘羁绊升级庆祝爆发，保持静置 0 rAF 省电契约！
import { clampNum } from '../lib/utils.js'
import { emotionPalette } from './stageData.js'

const POOL_SIZE = 108
const RIPPLE_SIZE = 12

export function createSanctuaryEngine(canvas, opts = {}) {
  let ctx = null
  try { ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null } catch { ctx = null }
  if (!ctx) return null

  const S = {
    w: 0, h: 0, dpr: 1, dark: !!opts.dark, reduced: !!opts.reduced,
    raf: 0, last: 0, activeUntil: 0, destroyed: false, frameCount: 0,
    pal: emotionPalette('neutral'),
    envMood: opts.envMood || 'serene',
  }

  const motes = []
  for (let i = 0; i < 28; i++) {
    const s1 = Math.sin(i * 12.9898) * 43758.5453
    const s2 = Math.sin(i * 78.233) * 43758.5453
    motes.push({ u: s1 - Math.floor(s1), v: s2 - Math.floor(s2), r: 1 + (i % 3) * 0.75, a: 0.16 + (i % 4) * 0.08 })
  }

  const ripples = Array.from({ length: RIPPLE_SIZE }, () => ({ on: false, x: 0, y: 0, t: 0, max: 1.1, str: 1, gold: false }))
  const pool = Array.from({ length: POOL_SIZE }, () => ({ on: false, kind: '', x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 4, hue: 210 }))
  let cursor = 0

  const hasRaf = () => typeof requestAnimationFrame === 'function'
  const nowMs = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now())

  function wake(durationMs = 2400) {
    if (S.destroyed || S.reduced || !hasRaf()) return
    S.activeUntil = Math.max(S.activeUntil, nowMs() + durationMs)
    if (!S.raf) {
      S.last = 0
      S.raf = requestAnimationFrame(loop)
    }
  }

  function hasLiveEffects() {
    for (let i = 0; i < ripples.length; i++) if (ripples[i].on) return true
    for (let i = 0; i < pool.length; i++) if (pool[i].on) return true
    return false
  }

  function spawn(kind, x, y, vx, vy, size, max, hue) {
    const p = pool[cursor]
    cursor = (cursor + 1) % POOL_SIZE
    p.on = true; p.kind = kind; p.x = x; p.y = y; p.vx = vx; p.vy = vy
    p.life = 0; p.max = max; p.size = size; p.hue = hue
  }

  function addRipple(x, y, str = 1, gold = false) {
    for (let i = 0; i < ripples.length; i++) {
      if (!ripples[i].on) {
        ripples[i].on = true; ripples[i].x = x; ripples[i].y = y
        ripples[i].t = 0; ripples[i].max = gold ? 1.45 : 1.05; ripples[i].str = str; ripples[i].gold = gold
        wake(1800)
        return
      }
    }
  }

  function drawStaticBackdrop() {
    if (!S.w || !S.h) return
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0)
    ctx.clearRect(0, 0, S.w, S.h)

    ctx.save()
    const rayColor = S.envMood === 'hotspring'
      ? (S.dark ? 'rgba(251, 146, 60, 0.08)' : 'rgba(245, 158, 11, 0.065)')
      : S.envMood === 'deepnight'
        ? 'rgba(56, 189, 248, 0.045)'
        : (S.dark ? 'rgba(99, 139, 255, 0.055)' : 'rgba(59, 94, 246, 0.045)')
    ctx.fillStyle = rayColor
    for (let i = 0; i < 3; i++) {
      const rx = S.w * (0.16 + i * 0.32)
      ctx.beginPath()
      ctx.moveTo(rx - 40, 0)
      ctx.lineTo(rx + 65, 0)
      ctx.lineTo(rx + 180, S.h)
      ctx.lineTo(rx - 10, S.h)
      ctx.closePath()
      ctx.fill()
    }

    // 算力温泉底部琥珀暖光 或 断网/高内存柔光薄雾
    if (S.envMood === 'hotspring') {
      const g = ctx.createLinearGradient(0, S.h * 0.58, 0, S.h)
      g.addColorStop(0, 'rgba(251, 146, 60, 0)')
      g.addColorStop(1, S.dark ? 'rgba(251, 146, 60, 0.20)' : 'rgba(245, 158, 11, 0.14)')
      ctx.fillStyle = g
      ctx.fillRect(0, S.h * 0.58, S.w, S.h * 0.42)
    } else if (S.envMood === 'mist') {
      const g = ctx.createLinearGradient(0, S.h * 0.5, 0, S.h)
      g.addColorStop(0, 'rgba(148, 163, 184, 0)')
      g.addColorStop(1, S.dark ? 'rgba(148, 163, 184, 0.18)' : 'rgba(100, 116, 139, 0.12)')
      ctx.fillStyle = g
      ctx.fillRect(0, S.h * 0.5, S.w, S.h * 0.5)
    }

    // 28 枚深海星渊微尘（deepnight 下化为幽蓝荧光水母点）
    ctx.fillStyle = S.envMood === 'hotspring'
      ? (S.dark ? 'rgba(253, 186, 116, 0.55)' : 'rgba(217, 119, 6, 0.35)')
      : S.envMood === 'deepnight'
        ? 'rgba(103, 232, 249, 0.55)'
        : (S.dark ? 'rgba(147, 197, 253, 0.45)' : 'rgba(59, 94, 246, 0.24)')
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i]
      ctx.globalAlpha = m.a
      const rad = S.envMood === 'deepnight' ? m.r * 1.35 : m.r
      ctx.beginPath()
      ctx.arc(m.u * S.w, m.v * S.h, rad, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  function drawEffects() {
    ctx.save()
    for (let i = 0; i < ripples.length; i++) {
      const r = ripples[i]
      if (!r.on) continue
      const u = r.t / r.max
      const rad = 10 + u * 108 * r.str
      ctx.strokeStyle = r.gold
        ? `rgba(251, 191, 36, ${(1 - u) * 0.65})`
        : (S.dark ? `rgba(56, 189, 248, ${(1 - u) * 0.48})` : `rgba(59, 94, 246, ${(1 - u) * 0.35})`)
      ctx.lineWidth = (r.gold ? 2.4 : 1.6) * (1 - u) + 0.4
      ctx.beginPath()
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2)
      ctx.stroke()
    }
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i]
      if (!p.on) continue
      const u = p.life / p.max
      const alpha = Math.max(0, 1 - u)
      ctx.globalAlpha = alpha
      if (p.kind === 'heart') {
        ctx.fillStyle = '#fb7185'
        const s = p.size
        ctx.beginPath()
        ctx.moveTo(p.x, p.y + s * 0.35)
        ctx.bezierCurveTo(p.x - s, p.y - s * 0.35, p.x - s * 0.5, p.y - s, p.x, p.y - s * 0.4)
        ctx.bezierCurveTo(p.x + s * 0.5, p.y - s, p.x + s, p.y - s * 0.35, p.x, p.y + s * 0.35)
        ctx.fill()
      } else if (p.kind === 'rice') {
        ctx.fillStyle = S.dark ? '#fef3c7' : '#f59e0b'
        ctx.beginPath()
        ctx.ellipse(p.x, p.y, p.size * 0.85, p.size * 0.5, u * 4, 0, Math.PI * 2)
        ctx.fill()
      } else if (p.kind === 'steam') {
        ctx.strokeStyle = S.dark ? 'rgba(253, 186, 116, 0.7)' : 'rgba(217, 119, 6, 0.5)'
        ctx.lineWidth = 1.4
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2)
        ctx.stroke()
      } else {
        ctx.fillStyle = `hsl(${p.hue} 92% ${S.dark ? 72 : 52}%)`
        ctx.beginPath()
        ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * alpha), 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.restore()
  }

  function step(dt) {
    for (let i = 0; i < ripples.length; i++) {
      const r = ripples[i]
      if (!r.on) continue
      r.t += dt
      if (r.t >= r.max) r.on = false
    }
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i]
      if (!p.on) continue
      p.life += dt
      if (p.life >= p.max) { p.on = false; continue }
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vy += (p.kind === 'rice' ? 95 : (p.kind === 'steam' ? -28 : -18)) * dt
    }
  }

  function loop(ts) {
    S.raf = 0
    if (S.destroyed || S.reduced) return
    const now = Number(ts) || nowMs()
    const dt = S.last ? clampNum((now - S.last) / 1000, 0.001, 0.08) : 0.016
    S.last = now
    S.frameCount += 1
    step(dt)
    drawStaticBackdrop()
    drawEffects()
    if (hasLiveEffects() || now < S.activeUntil) {
      if (hasRaf()) S.raf = requestAnimationFrame(loop)
    }
  }

  return {
    resize(w, h, dpr) {
      S.w = Math.max(1, Math.round(Number(w) || 1))
      S.h = Math.max(1, Math.round(Number(h) || 1))
      S.dpr = clampNum(Number(dpr) || 1, 1, 2)
      canvas.width = Math.round(S.w * S.dpr)
      canvas.height = Math.round(S.h * S.dpr)
      drawStaticBackdrop()
      drawEffects()
    },
    setDark(v) { S.dark = !!v; drawStaticBackdrop(); drawEffects() },
    setReduced(v) {
      S.reduced = !!v
      if (S.reduced && S.raf && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(S.raf); S.raf = 0 }
      drawStaticBackdrop()
    },
    setEmotion(emo) { S.pal = emotionPalette(emo); drawStaticBackdrop(); drawEffects() },
    setEnvMood(mood) {
      const next = mood || 'serene'
      if (S.envMood === next) return
      S.envMood = next
      drawStaticBackdrop()
      if (next === 'hotspring' && S.w > 0 && S.h > 0) {
        for (let i = 0; i < 10; i++) {
          spawn('steam', S.w * (0.15 + (i / 10) * 0.7), S.h - 16, (i % 2 ? 8 : -8), -45 - (i % 4) * 12, 3.5 + (i % 3) * 1.6, 1.6, 32)
        }
        wake(2200)
      } else {
        drawEffects()
      }
    },
    ripple(x, y, str) { addRipple(x, y, str) },
    splash(x, y) {
      addRipple(x, y, 1)
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2
        spawn('spark', x, y, Math.cos(a) * 48, Math.sin(a) * 42 - 14, 3, 0.9, S.pal.h)
      }
      wake(1600)
    },
    burst(kind, x, y) {
      const cx = x != null ? x : S.w * 0.5
      const cy = y != null ? y : S.h * 0.42
      if (kind === 'levelup') {
        for (let i = 0; i < 20; i++) {
          const a = (i / 20) * Math.PI * 2
          const sp = 68 + (i % 5) * 22
          spawn('spark', cx, cy, Math.cos(a) * sp, Math.sin(a) * sp - 28, 5.2, 1.55, 44)
        }
        addRipple(cx, cy, 1.35, true)
        wake(2600)
        return
      }
      const mapped = kind === 'crumbs' ? 'rice' : (kind === 'hearts' ? 'heart' : 'spark')
      for (let i = 0; i < 12; i++) {
        const a = -Math.PI * 0.85 + (i / 11) * Math.PI * 0.7
        const sp = 52 + (i % 4) * 24
        spawn(mapped, cx + (i - 5.5) * 6, cy, Math.cos(a) * sp, Math.sin(a) * sp - 24, mapped === 'heart' ? 7 : 4.2, 1.15 + (i % 3) * 0.2, S.pal.h)
      }
      addRipple(cx, cy + 20, 0.9)
      wake(2000)
    },
    start() { drawStaticBackdrop() },
    pause() {
      if (S.raf && typeof cancelAnimationFrame === 'function') { try { cancelAnimationFrame(S.raf) } catch {} }
      S.raf = 0
    },
    stats() { return { frames: S.frameCount, sleeping: !S.raf, motes: motes.length, envMood: S.envMood } },
    destroy() {
      S.destroyed = true
      if (S.raf && typeof cancelAnimationFrame === 'function') { try { cancelAnimationFrame(S.raf) } catch {} }
      S.raf = 0
    },
  }
}
