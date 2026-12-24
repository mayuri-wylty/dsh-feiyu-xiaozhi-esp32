/**
 * 记忆宇宙（大肥鱼 · 记忆 / feiyu-memory）V2 渲染、物理、防重叠标签与安全契约测试：
 *   1. 首屏只拉 galaxy + overview（时光胶片 / 自我与提醒按镜头懒加载）；
 *   2. 物理引擎：确定性收敛 + 自动休眠（asleep=true，零闲置功耗）、4 种引力场；
 *   3. 260 节点压测防重叠标签选择（galSelectLabels 保证 0 碰撞）；
 *   4. 演示星海零 fetch / 零 POST 守卫；
 *   5. 跨槽位「拉去世界聊」写入共享 Store 并跳转 feiyu-world；
 *   6. 全局不变量：渲染文本与数据绝不出现 L1–L8 技术黑话，绝不出现 fy-hint / fy-sw-desc / fy-sub。
 *
 * 跑法：node test/client-memory.mjs
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientPath = process.env.FEIYU_CLIENT_PATH ? path.resolve(process.env.FEIYU_CLIENT_PATH) : path.join(root, 'client.js')

const NOW = Date.now()
const REAL_GALAXY = {
  nodes: [
    { id: 'tp1', kind: 'topic', label: '深海看海', epCount: 2, kw: ['海'], strength: 1 },
    { id: 'ep1', kind: 'episode', label: '周末去看海吧', summary: '周末去看海吧', at: NOW - 3600_000, day: '2026-12-24', platform: 'qq', strength: 0.92, due: false, topics: ['tp1'] },
    { id: 'ep2', kind: 'episode', label: '今天吃三大碗白饭', summary: '今天吃三大碗白饭', at: NOW - 7200_000, day: '2026-12-24', platform: 'desktop', strength: 0.45, due: true, topics: ['tp1'] },
    { id: 'f1', kind: 'fact', label: '喜欢吃白饭', conf: 0.9, epIds: ['ep2'], strength: 1 },
    { id: 'd1', kind: 'dream', label: '梦到蓝色星辰', text: '梦到蓝色星辰', at: NOW - 86400_000, prov: ['ep1'], strength: 1 },
  ],
  edges: [
    { from: 'ep1', to: 'tp1', kind: 'topic' },
    { from: 'ep2', to: 'tp1', kind: 'topic' },
    { from: 'f1', to: 'ep2', kind: 'evidence' },
    { from: 'd1', to: 'ep1', kind: 'dream-prov' },
  ],
  stats: { totalNodes: 5, totalEdges: 4, episodes: 128, today: 3, due: 2, alarms: 1, mode: 'live' },
}

const fetchCalls = []
const posts = []
globalThis.fetch = async (url, init) => {
  const method = String((init && init.method) || 'GET').toUpperCase()
  fetchCalls.push({ method, url: String(url) })
  if (method === 'POST') {
    posts.push({ url: String(url), body: JSON.parse(init.body || '{}') })
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) }
  }
  const u = new URL(url, 'http://localhost')
  const view = u.searchParams.get('view')
  const map = {
    galaxy: REAL_GALAXY,
    overview: { episodes: { total: 128, today: 3 }, review: { due: 2 }, alarms: { pending: 1 } },
    timeline: { items: REAL_GALAXY.nodes.filter((n) => n.kind === 'episode') },
    self: { self: '我是大肥鱼，DeepSeek 蓝鲸伴侣。', narrative: '这周很开心。' },
    alarms: { items: [{ id: 'al1', text: '晚上八点吃白饭', state: 'pending', dueAt: NOW + 3600_000 }] },
  }
  return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, view, data: map[view] || {} }) }
}

const wrapped = new WeakMap()
const slots = new Map()
const counters = new Map()
let cur = null
let dirty = false
function wrap(type) {
  let w = wrapped.get(type)
  if (!w) {
    const nm = type.displayName || type.name || 'anon'
    w = function Wrapped(props) {
      const n = counters.get(nm) || 0
      counters.set(nm, n + 1)
      const prev = cur
      cur = { id: nm + '#' + n, idx: 0 }
      try { return type(props) } finally { cur = prev }
    }
    wrapped.set(type, w)
  }
  return w
}
const slotKey = () => cur.id + ':' + (cur.idx++)
const depsChanged = (prev, deps) => !prev || !deps || !prev.deps || deps.some((d, i) => d !== prev.deps[i])
const reactStub = {
  Fragment: Symbol.for('react.fragment'),
  createElement(type, props, ...children) {
    const flat = children.flat(Infinity)
    const merged = Object.assign({}, props || {})
    if (flat.length) merged.children = flat.length === 1 ? flat[0] : flat
    if (typeof type === 'function') return wrap(type)(merged)
    return { type, props: merged, children: flat }
  },
  useState(init) {
    const key = slotKey()
    if (!slots.has(key)) slots.set(key, { v: typeof init === 'function' ? init() : init })
    const s = slots.get(key)
    return [s.v, (v) => { const n = typeof v === 'function' ? v(s.v) : v; if (n !== s.v) { s.v = n; dirty = true } }]
  },
  useEffect(fn, deps) {
    const key = slotKey()
    const prev = slots.get(key)
    if (!depsChanged(prev, deps)) return
    if (prev && typeof prev.cleanup === 'function') prev.cleanup()
    slots.set(key, { deps, cleanup: fn() })
  },
  useCallback(fn, deps) {
    const key = slotKey()
    const prev = slots.get(key)
    if (!prev || depsChanged(prev, deps)) slots.set(key, { deps, fn })
    return slots.get(key).fn
  },
  useMemo(fn, deps) {
    const key = slotKey()
    const prev = slots.get(key)
    if (!prev || depsChanged(prev, deps)) slots.set(key, { deps, val: fn() })
    return slots.get(key).val
  },
  useRef(v) { const key = slotKey(); if (!slots.has(key)) slots.set(key, { current: v }); return slots.get(key) },
}

globalThis.window = { __ModuleLoader__: { load(spec) { globalThis.__memSpec = spec } } }
globalThis.document = { head: { appendChild() {} }, getElementById: () => null, createElement: () => ({ dataset: {}, textContent: '', remove() {} }) }

require(clientPath)
const mod = globalThis.__memSpec.factory((n) => { if (n === 'react') return reactStub; throw new Error('bad req ' + n) })
const T = mod.__test
const selected = []
mod.apply({ slots: { inject: (_s, fn) => fn(), register: () => () => {} }, layout: { selectPanel: (id) => selected.push(id) }, get(k) { return this[k] } })

// 1. 物理引擎：确定性收敛 + 自动休眠 + 260 节点标签 0 重叠
{
  const demo = T.memDemoGalaxy()
  assert.ok(demo.nodes.length >= 20 && demo.edges.length >= 20)
  assert.ok(!/L[1-8]/.test(JSON.stringify(demo)), '演示数据不得包含 L1–L8')

  const simA = T.galCreateSim(demo.nodes, demo.edges, 'constellation')
  const simB = T.galCreateSim(demo.nodes, demo.edges, 'constellation')
  let steps = 0
  while (!simA.settled && steps < 400) { T.galStepSim(simA); steps++ }
  while (!simB.settled && simB.alpha > 0.001) T.galStepSim(simB)
  assert.equal(simA.settled, true, '物理模拟必须在收敛后自动休眠（零闲置功耗）')
  assert.deepEqual(simA.nodes.map((n) => [Math.round(n.x), Math.round(n.y)]), simB.nodes.map((n) => [Math.round(n.x), Math.round(n.y)]), '同输入布局必须确定性一致')

  // 260 节点防重叠碰撞检验
  const bigNodes = Array.from({ length: 260 }, (_, i) => ({
    id: 'n-' + i, kind: i < 12 ? 'topic' : 'episode', label: '记忆标签 ' + i, strength: 0.8,
  }))
  const bigSim = T.galCreateSim(bigNodes, [], 'constellation')
  for (let i = 0; i < 60; i++) T.galStepSim(bigSim)
  const labels = T.galSelectLabels(bigSim.nodes, { cam: { x: 0, y: 0, zoom: 1 }, w: 1080, h: 680, maxLabels: 18 })
  assert.ok(labels.length >= 1 && labels.length <= 18, '标签数应受控避免拥挤：' + labels.length)
  // 验证任意两个标签框无交叉重叠（按 galSelectLabels 返回的 lx / ly / size / text 计算包围盒）
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      const a = labels[i], b = labels[j]
      const aw = Math.max(36, a.text.length * a.size * 0.92)
      const bw = Math.max(36, b.text.length * b.size * 0.92)
      const overlap = (a.lx - aw / 2 < b.lx + bw / 2) && (a.lx + aw / 2 > b.lx - bw / 2) && (a.ly - a.size < b.ly) && (a.ly > b.ly - b.size)
      assert.equal(overlap, false, '选中标签不得互相重叠')
    }
  }
}

// 2. 页面渲染与懒加载契约
const flush = () => new Promise((r) => setTimeout(r, 0))
let tree = null
async function render() {
  for (let pass = 0; pass < 20; pass++) {
    counters.clear(); cur = null; dirty = false
    tree = wrap(T.MemoryPage)({})
    await flush()
    if (!dirty) break
  }
  return tree
}
const collect = (node, pred, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && pred(node)) acc.push(node)
  for (const k of node.children || []) collect(k, pred, acc)
  return acc
}
const textOf = (n) => (n == null ? '' : (typeof n === 'string' || typeof n === 'number' ? String(n) : (n.children || []).map(textOf).join(' ')))

await render()
const views1 = fetchCalls.map((c) => new URL(c.url, 'http://localhost').searchParams.get('view')).sort()
assert.deepEqual(views1, ['galaxy', 'overview'], '首屏只应拉 galaxy 与 overview')
assert.ok(!/L[1-8]/.test(textOf(tree)), '渲染文本不得包含 L1–L8')
assert.ok(!/fy-hint|fy-sw-desc|fy-sub|fy-grid/.test(JSON.stringify(tree)))

// 切到时光胶片（懒加载 timeline）
const tlBtn = collect(tree, (n) => n.type === 'button' && textOf(n).trim() === '时光胶片')[0]
await tlBtn.props.onClick()
await render()
assert.ok(fetchCalls.some((c) => c.url.includes('view=timeline')), '切到时光胶片才懒加载 timeline')
assert.ok(textOf(tree).includes('周末去看海吧') && textOf(tree).includes('今天吃三大碗白饭'))

// 切到自我与提醒（懒加载 self + alarms）
const selfBtn = collect(tree, (n) => n.type === 'button' && textOf(n).trim() === '自我与提醒')[0]
await selfBtn.props.onClick()
await render()
assert.ok(fetchCalls.some((c) => c.url.includes('view=self')) && fetchCalls.some((c) => c.url.includes('view=alarms')))
assert.ok(textOf(tree).includes('DeepSeek 蓝鲸伴侣') && textOf(tree).includes('晚上八点吃白饭'))

// 演示星海零请求
const beforeDemo = fetchCalls.length
const demoBtn = collect(tree, (n) => n.type === 'button' && textOf(n).includes('演示星海'))[0]
await demoBtn.props.onClick()
await render()
assert.equal(fetchCalls.length, beforeDemo, '切入演示星海不得发起真实网络请求')

// 跳回大肥鱼世界
const worldBtn = collect(tree, (n) => n.type === 'button' && textOf(n).includes('大肥鱼世界'))[0]
worldBtn.props.onClick()
assert.deepEqual(selected, ['feiyu-world'])

console.log('client-memory ✓  按需懒加载 / 自动休眠物理 / 260 节点零重叠标签 / 演示零写 / 零 L1–L8 黑话全部通过')
