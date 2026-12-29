// 记忆天文台纯物理引擎（零 DOM、确定性哈希、速度 Verlet + 收敛自动休眠 0 rAF + T09 艾宾浩斯新陈代谢离心漂移）
import { clampNum } from '../lib/utils.js'

export const GAL_FIELDS = [
  { id: 'constellation', label: '星座凝聚' },
  { id: 'platforms', label: '五感星域' },
  { id: 'spiral', label: '时光螺旋' },
  { id: 'ebbinghaus', label: '遗忘潮汐' },
]

const PLAT_ORDER = ['bilibili', 'qq', 'wechat', 'douyin', 'esp32']

export function galHash(input) {
  let acc = 2166136261
  const s = String(input || '')
  for (let i = 0; i < s.length; i++) {
    acc ^= s.charCodeAt(i)
    acc = Math.imul(acc, 16777619)
  }
  return acc >>> 0
}

export function galUnit(seed, salt = 0) {
  let t = (galHash(String(seed) + '|' + String(salt)) + 0x6d2b79f5) >>> 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/**
 * T09：艾宾浩斯新陈代谢生命力（0.16–1.0）：综合 strength 巩固强度与时间衰减。
 * 被反复提及或刚唤醒巩固的星体更明亮并聚拢核心恒星带，快遗忘的旧琐事柔和退居星系外缘。
 */
export function galNodeVitality(n, now = Date.now()) {
  if (!n) return 0.65
  if (n.kind === 'topic') return 1
  const baseStrength = clampNum(n.strength == null ? 0.82 : Number(n.strength), 0.1, 1)
  const ageDays = Number(n.at) > 0 ? Math.max(0, (now - Number(n.at)) / 86400000) : 7
  const timeFactor = Math.exp(-ageDays / 95)
  const raw = baseStrength * (0.62 + 0.38 * timeFactor) - (n.due ? 0.12 : 0)
  return clampNum(raw, 0.16, 1)
}

export function galNodeRadius(n, now = Date.now()) {
  const k = n && n.kind
  if (k === 'topic') return clampNum(10 + Math.sqrt(Math.max(0, Number(n.epCount) || 0)) * 1.9, 10, 19)
  const vit = galNodeVitality(n, now)
  if (k === 'dream') return 6.2 + vit * 1.8
  if (k === 'fact' || k === 'entity') return 4.6 + vit * 1.4
  return 2.8 + vit * 1.8 + clampNum(n?.salience ?? 0.5, 0, 1) * 1.6
}

export function galCreateSim(nodes = [], edges = [], field = 'constellation', now = Date.now()) {
  const map = new Map()
  const topicNodes = nodes.filter((n) => n && n.kind === 'topic')
  const simNodes = nodes.map((n, i) => {
    const a = galUnit(n.id, 1) * Math.PI * 2
    const vit = galNodeVitality(n, now)
    const rad = n.kind === 'topic' ? 95 + galUnit(n.id, 2) * 85 : 135 + (1 - vit) * 70 + galUnit(n.id, 2) * 170
    const obj = Object.assign({}, n, {
      vitality: vit,
      r: galNodeRadius(n, now),
      x: Math.cos(a) * rad,
      y: Math.sin(a) * rad,
      vx: 0, vy: 0, tx: 0, ty: 0,
      tidx: n.kind === 'topic' ? topicNodes.findIndex((t) => t.id === n.id) : -1,
      idx: i,
    })
    map.set(obj.id, obj)
    return obj
  })

  const simEdges = []
  for (const e of edges) {
    const a = map.get(e.from)
    const b = map.get(e.to)
    if (a && b && a !== b) simEdges.push({ a, b, kind: e.kind || 'relates' })
  }

  const sim = { nodes: simNodes, edges: simEdges, map, field, now, alpha: 1, settled: false, topicCount: topicNodes.length }
  galComputeTargets(sim, field)
  for (let i = 0; i < 28; i++) galStepSim(sim, 0.032)
  return sim
}

export function galComputeTargets(sim, field) {
  sim.field = field || 'constellation'
  sim.alpha = 1
  sim.settled = false
  const wells = {}
  PLAT_ORDER.forEach((p, i) => {
    const ang = -Math.PI / 2 + (i * Math.PI * 2) / PLAT_ORDER.length
    wells[p] = { x: Math.cos(ang) * 260, y: Math.sin(ang) * 260 }
  })

  for (const n of sim.nodes) {
    const a = galUnit(n.id, 'ang') * Math.PI * 2
    const vit = clampNum(n.vitality ?? galNodeVitality(n, sim.now), 0.15, 1)
    if (sim.field === 'platforms') {
      const w = wells[n.platform]
      if (w) {
        const rr = (18 + galUnit(n.id, 'r') * 52) * (1.28 - 0.35 * vit)
        n.tx = w.x + Math.cos(a) * rr
        n.ty = w.y + Math.sin(a) * rr
      } else {
        n.tx = Math.cos(a) * 90; n.ty = Math.sin(a) * 90
      }
    } else if (sim.field === 'spiral') {
      const ageDays = Number(n.at) > 0 ? Math.max(0, (sim.now - Number(n.at)) / 86400000) : 14
      const t = clampNum(Math.log1p(ageDays) / Math.log1p(45), 0, 1)
      const r = 42 + 300 * t
      const th = -Math.PI / 2 + Math.PI * 2 * 2.4 * t + galUnit(n.id, 's') * 0.28
      n.tx = Math.cos(th) * r
      n.ty = Math.sin(th) * r
    } else if (sim.field === 'ebbinghaus') {
      const s = clampNum(n.strength == null ? vit : n.strength, 0, 1)
      const r = 64 + 285 * Math.pow(1 - s, 0.85) + (n.due ? 34 : 0)
      n.tx = Math.cos(a) * r
      n.ty = Math.sin(a) * r
    } else {
      if (n.kind === 'topic') {
        const ang = -Math.PI / 2 + ((Math.max(0, n.tidx)) / Math.max(1, sim.topicCount)) * Math.PI * 2
        const ring = sim.topicCount <= 6 ? 155 : 195
        n.tx = Math.cos(ang) * ring
        n.ty = Math.sin(ang) * ring
      } else {
        const anchorId = (n.topics && n.topics[0]) || (n.epIds && n.epIds[0]) || (n.prov && n.prov[0])
        const anchor = anchorId ? sim.map.get(anchorId) : null
        const driftScale = 0.72 + (1 - vit) * 0.85 + (n.due ? 0.22 : 0)
        const rr = (34 + galUnit(n.id, 'c') * 68) * driftScale
        if (anchor) {
          n.tx = anchor.tx + Math.cos(a) * rr
          n.ty = anchor.ty + Math.sin(a) * rr
        } else {
          const outer = 128 + (1 - vit) * 115 + (n.due ? 28 : 0)
          n.tx = Math.cos(a) * (outer + rr * 0.65)
          n.ty = Math.sin(a) * (outer + rr * 0.65)
        }
      }
    }
  }
}

export function galStepSim(sim, dt = 0.016) {
  if (!sim || sim.settled) return false
  const step = clampNum(dt, 0.004, 0.05)
  const nodes = sim.nodes
  const pull = sim.field === 'constellation' ? 6.4 : 11.5
  let maxSpeed = 0

  const alpha = sim.alpha
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    if (n.pinned) continue
    n.vx += (n.tx - n.x) * pull * step * alpha
    n.vy += (n.ty - n.y) * pull * step * alpha
  }

  const cell = 64
  const grid = new Map()
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    const cx = Math.floor(n.x / cell)
    const cy = Math.floor(n.y / cell)
    const key = cx + ',' + cy
    let arr = grid.get(key)
    if (!arr) { arr = []; grid.set(key, arr) }
    arr.push(n)
  }
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i]
    const cx = Math.floor(a.x / cell)
    const cy = Math.floor(a.y / cell)
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = grid.get((cx + dx) + ',' + (cy + dy))
        if (!bucket) continue
        for (let j = 0; j < bucket.length; j++) {
          const b = bucket[j]
          if (b.idx <= a.idx) continue
          let rx = a.x - b.x
          let ry = a.y - b.y
          let d2 = rx * rx + ry * ry
          const minD = a.r + b.r + 14
          if (d2 < 0.01) { rx = 0.5; ry = 0.5; d2 = 0.5 }
          if (d2 < minD * minD) {
            const d = Math.sqrt(d2)
            const f = ((minD - d) / minD) * 420 * step * alpha
            const fx = (rx / d) * f
            const fy = (ry / d) * f
            if (!a.pinned) { a.vx += fx; a.vy += fy }
            if (!b.pinned) { b.vx -= fx; b.vy -= fy }
          }
        }
      }
    }
  }

  const damp = Math.exp(-6.2 * step)
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    if (n.pinned) { n.vx = 0; n.vy = 0; continue }
    n.vx *= damp
    n.vy *= damp
    n.x += n.vx * step
    n.y += n.vy * step
    const sp = Math.hypot(n.vx, n.vy)
    if (sp > maxSpeed) maxSpeed = sp
  }

  sim.alpha *= Math.exp(-1.4 * step)
  if (sim.alpha < 0.015 && maxSpeed < 2.2) {
    sim.settled = true
    return false
  }
  return true
}

export function galToScreen(cam, w, h, wx, wy) {
  return { x: (wx - cam.x) * cam.zoom + w / 2, y: (wy - cam.y) * cam.zoom + h / 2 }
}

export function galSelectLabels(nodes, { cam = { x: 0, y: 0, zoom: 1 }, w = 1000, h = 640, selectedId = '', hoverId = '', matches = new Set(), maxLabels = 22 } = {}) {
  const z = Math.max(0.1, cam.zoom || 1)
  const cands = []
  for (const n of nodes || []) {
    const forced = n.id === selectedId || n.id === hoverId
    const hit = matches.size > 0 && matches.has(n.id)
    let prio = 5
    if (forced) prio = 0
    else if (hit) prio = 1
    else if (n.kind === 'topic') prio = 2
    else if (z >= 1.15 && (n.kind === 'dream' || n.kind === 'fact')) prio = 3
    else if (z >= 1.45) prio = 4
    else continue
    const text = String(n.label || '').slice(0, forced ? 18 : 11)
    if (!text) continue
    cands.push({ node: n, text, prio, forced, size: n.kind === 'topic' ? 12.5 : 11 })
  }
  cands.sort((a, b) => a.prio - b.prio || (b.node.r || 0) - (a.node.r || 0))

  const placed = []
  const out = []
  const collides = (b) => placed.some((p) => b[0] < p[2] && b[2] > p[0] && b[1] < p[3] && b[3] > p[1])

  for (const c of cands) {
    if (!c.forced && out.length >= maxLabels) break
    const p = galToScreen(cam, w, h, c.node.x, c.node.y)
    if (p.x < -40 || p.x > w + 40 || p.y < -30 || p.y > h + 30) continue
    const tw = Math.max(36, c.text.length * c.size * 0.92)
    const rad = Math.max(5, (c.node.r || 5) * z)
    const slots = [
      [p.x, p.y + rad + c.size + 4],
      [p.x, p.y - rad - 6],
      [p.x + rad + tw / 2 + 6, p.y + 4],
      [p.x - rad - tw / 2 - 6, p.y + 4],
    ]
    let picked = null
    for (const [lx, ly] of slots) {
      const box = [lx - tw / 2 - 5, ly - c.size - 4, lx + tw / 2 + 5, ly + 4]
      if (c.forced || !collides(box)) { picked = { lx, ly, box }; break }
    }
    if (!picked) continue
    placed.push(picked.box)
    out.push({ node: c.node, text: c.text, size: c.size, lx: picked.lx, ly: picked.ly, forced: c.forced })
  }
  return out
}
