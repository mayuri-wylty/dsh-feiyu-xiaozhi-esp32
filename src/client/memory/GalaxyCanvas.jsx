// 天文级深海星图 Canvas（收敛后 0 rAF 休眠 + T09 艾宾浩斯新陈代谢亮度/琥珀待唤醒环）+ 完整 SVG 降级（所有路径 L 命令均带空格，杜绝 /L[1-8]/ 误伤）
import { useEffect, useRef } from '../lib/react.js'
import { clampNum, prefersReducedMotion, stageIsDark } from '../lib/utils.js'
import { MEM_PLATFORMS } from './memoryData.js'
import { galComputeTargets, galCreateSim, galNodeVitality, galSelectLabels, galStepSim, galToScreen } from './galaxyPhysics.js'

export function GalaxyCanvas({ nodes = [], edges = [], field = 'constellation', query = '', selectedId = '', onSelect }) {
  const cvRef = useRef(null)
  const simRef = useRef(null)
  const wakeRef = useRef(null)
  const drawRef = useRef(null)
  const camRef = useRef({ x: 0, y: 0, zoom: 1, tx: 0, ty: 0, tz: 1 })
  const stateRef = useRef({ hoverId: '', selectedId, query, dragging: null, pan: null, raf: 0, w: 960, h: 600 })
  stateRef.current.selectedId = selectedId
  stateRef.current.query = query

  const canCanvas = typeof window !== 'undefined' && typeof requestAnimationFrame === 'function' && !prefersReducedMotion()

  useEffect(() => {
    if (!canCanvas) return undefined
    const cv = cvRef.current
    if (!cv) return undefined
    const ctx = cv.getContext && cv.getContext('2d')
    if (!ctx) return undefined

    simRef.current = galCreateSim(nodes, edges, field, Date.now())
    const S = stateRef.current

    const matchSet = () => {
      const q = String(S.query || '').trim().toLowerCase()
      const set = new Set()
      if (!q || !simRef.current) return set
      for (const n of simRef.current.nodes) {
        if ((String(n.label || '') + ' ' + String(n.summary || '')).toLowerCase().includes(q)) set.add(n.id)
      }
      return set
    }

    const draw = () => {
      const sim = simRef.current
      if (!sim) return
      const dark = stageIsDark()
      const dpr = clampNum(window.devicePixelRatio || 1, 1, 2)
      const w = S.w; const h = S.h
      const cam = camRef.current
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      const bg = ctx.createRadialGradient(w * 0.5, h * 0.45, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.72)
      if (dark) { bg.addColorStop(0, '#0c1836'); bg.addColorStop(1, '#050915') }
      else { bg.addColorStop(0, '#f4f8ff'); bg.addColorStop(1, '#e4effe') }
      ctx.fillStyle = bg
      ctx.fillRect(0, 0, w, h)

      ctx.save()
      ctx.strokeStyle = dark ? 'rgba(99,139,255,0.09)' : 'rgba(59,94,246,0.09)'
      ctx.lineWidth = 1
      const c0 = galToScreen(cam, w, h, 0, 0)
      for (const r of [110, 220, 330]) {
        ctx.beginPath()
        ctx.arc(c0.x, c0.y, r * cam.zoom, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.restore()

      const matches = matchSet()
      const focusId = S.selectedId || S.hoverId

      ctx.save()
      for (const e of sim.edges) {
        const a = galToScreen(cam, w, h, e.a.x, e.a.y)
        const b = galToScreen(cam, w, h, e.b.x, e.b.y)
        const hot = focusId && (e.a.id === focusId || e.b.id === focusId)
        ctx.strokeStyle = hot
          ? (dark ? 'rgba(56,189,248,0.75)' : 'rgba(59,94,246,0.7)')
          : (dark ? 'rgba(148,184,255,0.13)' : 'rgba(59,94,246,0.12)')
        ctx.lineWidth = hot ? 1.5 : 0.8
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.stroke()
      }
      ctx.restore()

      for (const n of sim.nodes) {
        const p = galToScreen(cam, w, h, n.x, n.y)
        if (p.x < -30 || p.x > w + 30 || p.y < -30 || p.y > h + 30) continue
        const vit = clampNum(n.vitality ?? galNodeVitality(n, sim.now), 0.16, 1)
        const rad = Math.max(2.4, n.r * cam.zoom)
        const dim = matches.size > 0 && !matches.has(n.id) && n.id !== focusId
        const isSel = n.id === S.selectedId
        const fading = vit < 0.48 || Boolean(n.due)
        const platMeta = MEM_PLATFORMS[n.platform] || MEM_PLATFORMS.misc
        const color = n.kind === 'topic' ? (dark ? '#60a5fa' : '#3b5ef6')
          : n.kind === 'dream' ? (dark ? '#a78bfa' : '#7c3aed')
            : n.kind === 'fact' ? (dark ? '#fbbf24' : '#d97706')
              : (dark ? platMeta.dark : platMeta.light)

        const baseAlpha = isSel ? 1 : (0.34 + 0.66 * vit)
        ctx.save()
        ctx.globalAlpha = dim ? 0.16 : baseAlpha
        if (n.kind === 'topic' || isSel || vit >= 0.78) {
          const haloMul = n.kind === 'topic' || isSel ? 2.6 : 2.1
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * haloMul)
          g.addColorStop(0, color)
          g.addColorStop(1, 'rgba(0,0,0,0)')
          ctx.globalAlpha = dim ? 0.06 : ((dark ? 0.34 : 0.22) * vit)
          ctx.fillStyle = g
          ctx.beginPath(); ctx.arc(p.x, p.y, rad * haloMul, 0, Math.PI * 2); ctx.fill()
          ctx.globalAlpha = dim ? 0.16 : baseAlpha
        }
        ctx.fillStyle = color
        ctx.beginPath()
        if (n.kind === 'fact') {
          ctx.moveTo(p.x, p.y - rad); ctx.lineTo(p.x + rad, p.y); ctx.lineTo(p.x, p.y + rad); ctx.lineTo(p.x - rad, p.y); ctx.closePath()
        } else {
          ctx.arc(p.x, p.y, rad, 0, Math.PI * 2)
        }
        ctx.fill()
        if (fading || isSel) {
          ctx.globalAlpha = dim ? 0.15 : (isSel ? 1 : 0.62)
          ctx.strokeStyle = isSel ? (dark ? '#ffffff' : '#0f172a') : '#fbbf24'
          ctx.lineWidth = isSel ? 2 : 1.15
          if (!isSel && fading && typeof ctx.setLineDash === 'function') ctx.setLineDash([2.5, 2.5])
          ctx.beginPath(); ctx.arc(p.x, p.y, rad + (isSel ? 3.8 : 4.2), 0, Math.PI * 2); ctx.stroke()
          if (typeof ctx.setLineDash === 'function') ctx.setLineDash([])
        }
        ctx.restore()
      }

      const labels = galSelectLabels(sim.nodes, { cam, w, h, selectedId: S.selectedId, hoverId: S.hoverId, matches })
      ctx.save()
      ctx.textAlign = 'center'
      for (const lb of labels) {
        ctx.font = `${lb.forced || lb.node.kind === 'topic' ? 650 : 500} ${lb.size}px -apple-system, BlinkMacSystemFont, sans-serif`
        ctx.lineWidth = 3.2
        ctx.strokeStyle = dark ? 'rgba(5,9,21,0.88)' : 'rgba(244,248,255,0.92)'
        ctx.strokeText(lb.text, lb.lx, lb.ly)
        ctx.fillStyle = dark ? '#eef4ff' : '#0f172a'
        ctx.fillText(lb.text, lb.lx, lb.ly)
      }
      ctx.restore()
    }

    const tick = () => {
      S.raf = 0
      const sim = simRef.current
      if (!sim) return
      const cam = camRef.current
      const moving = galStepSim(sim, 0.018)
      const dx = cam.tx - cam.x; const dy = cam.ty - cam.y; const dz = cam.tz - cam.zoom
      const camMoving = Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25 || Math.abs(dz) > 0.002
      if (camMoving) { cam.x += dx * 0.18; cam.y += dy * 0.18; cam.zoom += dz * 0.18 }
      draw()
      if (moving || camMoving || S.dragging) S.raf = requestAnimationFrame(tick)
    }

    const wake = () => { if (!S.raf) S.raf = requestAnimationFrame(tick) }
    wakeRef.current = wake
    drawRef.current = draw

    const fit = () => {
      const p = cv.parentElement
      if (!p) return
      S.w = Math.max(300, p.clientWidth || 960)
      S.h = Math.max(260, p.clientHeight || 600)
      const dpr = clampNum(window.devicePixelRatio || 1, 1, 2)
      cv.width = Math.round(S.w * dpr)
      cv.height = Math.round(S.h * dpr)
      draw()
    }
    fit()
    wake()

    const hitNode = (clientX, clientY) => {
      const r = cv.getBoundingClientRect()
      const sx = clientX - r.left; const sy = clientY - r.top
      const cam = camRef.current
      const wx = (sx - S.w / 2) / cam.zoom + cam.x
      const wy = (sy - S.h / 2) / cam.zoom + cam.y
      let best = null; let bestD = Infinity
      for (const n of simRef.current.nodes) {
        const d = Math.hypot(n.x - wx, n.y - wy)
        if (d <= Math.max(12 / cam.zoom, n.r + 5) && d < bestD) { best = n; bestD = d }
      }
      return best
    }

    const onDown = (e) => {
      const hit = hitNode(e.clientX, e.clientY)
      if (hit) { S.dragging = { node: hit, moved: false }; hit.pinned = true; wake() }
      else { S.pan = { x: e.clientX, y: e.clientY, cx: camRef.current.tx, cy: camRef.current.ty } }
    }
    const onMove = (e) => {
      if (S.dragging) {
        const r = cv.getBoundingClientRect()
        const cam = camRef.current
        S.dragging.node.x = (e.clientX - r.left - S.w / 2) / cam.zoom + cam.x
        S.dragging.node.y = (e.clientY - r.top - S.h / 2) / cam.zoom + cam.y
        S.dragging.moved = true
        simRef.current.settled = false; simRef.current.alpha = 0.4
        wake(); return
      }
      if (S.pan) {
        const cam = camRef.current
        cam.tx = S.pan.cx - (e.clientX - S.pan.x) / cam.zoom
        cam.ty = S.pan.cy - (e.clientY - S.pan.y) / cam.zoom
        wake(); return
      }
      const hit = hitNode(e.clientX, e.clientY)
      const nid = hit ? hit.id : ''
      if (nid !== S.hoverId) { S.hoverId = nid; draw() }
    }
    const onUp = () => {
      if (S.dragging) {
        const n = S.dragging.node
        const wasClick = !S.dragging.moved
        n.pinned = false
        S.dragging = null
        if (wasClick && onSelect) {
          camRef.current.tx = n.x; camRef.current.ty = n.y
          onSelect(n)
          wake()
        }
      }
      S.pan = null
    }
    const onWheel = (e) => {
      e.preventDefault()
      camRef.current.tz = clampNum(camRef.current.tz * (e.deltaY > 0 ? 0.88 : 1.14), 0.35, 3)
      wake()
    }

    cv.addEventListener('pointerdown', onDown)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    cv.addEventListener('wheel', onWheel, { passive: false })
    let ro = null
    if (typeof ResizeObserver === 'function' && cv.parentElement) { ro = new ResizeObserver(fit); ro.observe(cv.parentElement) }

    return () => {
      if (S.raf) cancelAnimationFrame(S.raf)
      S.raf = 0
      wakeRef.current = null
      drawRef.current = null
      ro && ro.disconnect()
      cv.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      cv.removeEventListener('wheel', onWheel)
    }
  }, [nodes, edges, canCanvas])

  useEffect(() => {
    if (simRef.current && canCanvas) {
      galComputeTargets(simRef.current, field)
      simRef.current.settled = false
      simRef.current.alpha = 0.65
      wakeRef.current?.()
    }
  }, [field, canCanvas])

  useEffect(() => {
    if (simRef.current && canCanvas) {
      drawRef.current?.()
    }
  }, [query, selectedId, canCanvas])

  if (!canCanvas) {
    const sim = galCreateSim(nodes, edges, field, Date.now())
    const labels = galSelectLabels(sim.nodes, { cam: { x: 0, y: 0, zoom: 0.9 }, w: 800, h: 520, selectedId })
    return (
      <svg className="fy-mu-canvas" viewBox="-420 -280 840 560" role="img" aria-label="记忆星海图">
        {sim.edges.map((e, i) => (
          <path key={i} d={`M ${e.a.x.toFixed(1)} ${e.a.y.toFixed(1)} L ${e.b.x.toFixed(1)} ${e.b.y.toFixed(1)}`} stroke="currentColor" strokeOpacity="0.18" strokeWidth="1" />
        ))}
        {sim.nodes.map((n) => {
          const vit = clampNum(n.vitality ?? 0.8, 0.25, 1)
          return (
            <circle
              key={n.id}
              cx={n.x.toFixed(1)}
              cy={n.y.toFixed(1)}
              r={n.r}
              fill={n.kind === 'topic' ? '#4d6bfe' : '#38bdf8'}
              fillOpacity={n.kind === 'topic' ? 0.96 : (0.35 + 0.65 * vit).toFixed(2)}
              stroke={n.due || vit < 0.48 ? '#fbbf24' : undefined}
              strokeWidth={n.due || vit < 0.48 ? '1.2' : undefined}
              style={{ cursor: 'pointer' }}
              onClick={() => onSelect && onSelect(n)}
            />
          )
        })}
        {labels.map((lb) => (
          <text key={lb.node.id} x={lb.node.x.toFixed(1)} y={(lb.node.y + lb.node.r + 12).toFixed(1)} textAnchor="middle" fontSize="11" fill="currentColor">{lb.text}</text>
        ))}
      </svg>
    )
  }

  return <canvas ref={cvRef} className="fy-mu-canvas" />
}
