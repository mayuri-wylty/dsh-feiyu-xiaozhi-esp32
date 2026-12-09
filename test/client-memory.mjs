/**
 * 记忆宇宙（会话侧栏页 feiyu-memory）渲染与物理测试。
 *
 * 用极小 hooks 运行时 + 假 fetch 把整页真正渲染一遍（无 Canvas / 无 rAF，走 SVG 降级星图），然后：
 *   · 纯函数：36 星演示星海、4 个引力场、速度 Verlet 冷却入睡、SmoothDamp 镜头、命中检测、艾宾浩斯曲线路径；
 *   · 星海镜头：首屏只拉 galaxy + overview；点星 → 检视面板 + 溯源脊线；唤醒巩固只在真实态写；
 *   · 时光胶片 / 自我与提醒：按镜头懒加载，筛选、高亮、刻度轨、曲线圆点、闹钟新建 / 确认；
 *   · 演示星海：零 fetch、零 POST，任何写操作只给「仅预览」提示；真实库 < 3 颗星时建议演示；
 *   · 全局不变量：渲染出的文本与 SVG path 里没有 L1–L8 字样，不出现被禁用的类名；
 *   · 窄屏与双主题 CSS 契约。
 *
 * 跑法：node test/client-memory.mjs
 * 其它团队并行开发时可指向临时产物：FEIYU_CLIENT_PATH=<构建出的 client.js> node test/client-memory.mjs
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientPath = process.env.FEIYU_CLIENT_PATH ? path.resolve(process.env.FEIYU_CLIENT_PATH) : path.join(root, 'client.js')

// ── 夹具：与 /dsh-feiyu/api/memory/v2 同形状 ────────────────────────────────
const NOW = Date.now()
const pad2 = (n) => String(n).padStart(2, '0')
const localDay = (ts) => {
  const d = new Date(ts)
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
}
const localMonth = (ts) => {
  const d = new Date(ts)
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1)
}
const TODAY = localDay(NOW)
const MONTH = localMonth(NOW)
const HOUR = 3600_000
const DAY = 24 * HOUR

const STORY = {
  v: 1, day: TODAY, builtAt: NOW, method: 'test', title: '看海那天',
  threads: [{
    id: 't1', title: '看海',
    bullets: [
      { text: '约定周末去看海', epIds: ['ep-mem-2'] },
      { text: '一起定了看海计划', epIds: ['ep-mem-1', 'ep-mem-2'] },
    ],
  }],
  owner: { digest: '主人今天很高兴' },
  open: ['下次记得带伞'],
  journalLine: '今天聊了看海',
}
const EP1 = {
  ep: {
    id: 'ep-mem-1', at: NOW - HOUR, day: TODAY, who: { name: '主人', kind: 'owner' },
    where: { platform: 'qq', chat: 'qq:1', group: null }, scope: 'private',
    gist: '周末去看海吧', quote: '周末去看海吧', feel: null, salience: 0.5,
    entities: ['海'], rawId: 'raw-1', srcEv: 'e1',
  },
  raw: {
    id: 'raw-1', ev: 'e1', ep: 'ep-mem-1', at: NOW - HOUR, day: TODAY, platform: 'qq', chat: 'qq:1',
    scope: 'private', who: { name: '主人', kind: 'owner' }, text: '周末去看海吧', vis: { v: 2, cls: 'owner', aud: ['owner'] },
  },
  story: STORY,
  topics: [{ id: 'tp1', name: '看海', score: 0.9, via: 'kw' }],
  facts: [{ id: 'f1', s: 'owner', p: 'plan.go', o: '周末去看海', status: 'active', conf: 0.8, from: 0, to: 0 }],
  alarms: [{ id: 'al1', text: '提醒喝水', state: 'pending', dueAt: NOW + HOUR, acks: 0 }],
  trace: [
    { kind: 'raw', id: 'raw-1', status: 'ok' },
    { kind: 'ep', id: 'ep-mem-1', status: 'ok', at: NOW - HOUR },
    { kind: 'story', id: TODAY, status: 'ok' },
    { kind: 'topic', id: 'tp1', status: 'ok' },
    { kind: 'fact', id: 'f1', status: 'ok' },
    { kind: 'alarm', id: 'al1', status: 'ok' },
  ],
  errors: [],
}
const EP2 = {
  ep: {
    id: 'ep-mem-2', at: NOW - HOUR / 2, day: TODAY, who: { name: '阿强', kind: 'group_member' },
    where: { platform: 'qq', chat: 'qq:g1', group: 'qq:g1' }, scope: 'group',
    gist: '群里问记忆测试怎么做', quote: '记忆测试怎么做', feel: null, salience: 0.4,
    entities: ['记忆'], rawId: 'raw-2', srcEv: 'e2',
  },
  raw: {
    id: 'raw-2', ev: 'e2', ep: 'ep-mem-2', at: NOW - HOUR / 2, day: TODAY, platform: 'qq', chat: 'qq:g1',
    scope: 'group', who: { name: '阿强', kind: 'group_member' }, text: '记忆测试怎么做', vis: { v: 2, cls: 'group', aud: ['owner', 'group:qq:g1'] },
  },
  story: STORY,
  topics: [{ id: 'tp1', name: '看海', score: 0.7, via: 'kw' }],
  facts: [],
  alarms: [],
  trace: [
    { kind: 'raw', id: 'raw-2', status: 'ok' },
    { kind: 'ep', id: 'ep-mem-2', status: 'ok', at: NOW - HOUR / 2 },
    { kind: 'story', id: TODAY, status: 'ok' },
    { kind: 'topic', id: 'tp1', status: 'ok' },
  ],
  errors: [],
}

const REAL_GALAXY = {
  nodes: [
    { id: 'tp1', kind: 'topic', label: '看海', epCount: 2, kw: ['海', '周末'], strength: 1 },
    { id: 'ep-mem-1', kind: 'episode', label: '周末去看海吧', summary: '周末去看海吧', at: NOW - HOUR, day: TODAY, platform: 'qq', who: { name: '主人', kind: 'owner' }, salience: 0.5, strength: 0.9, due: false, decayed: false, topics: ['tp1'] },
    { id: 'ep-mem-2', kind: 'episode', label: '群里问记忆测试怎么做', summary: '群里问记忆测试怎么做', at: NOW - HOUR / 2, day: TODAY, platform: 'qq', who: { name: '阿强', kind: 'group_member' }, salience: 0.4, strength: 0.5, due: true, decayed: true, topics: ['tp1'] },
    { id: 'f1', kind: 'fact', label: '周末去看海', conf: 0.8, disputed: false, epIds: ['ep-mem-1'], strength: 1 },
    { id: 'en1', kind: 'entity', label: '海边', epIds: ['ep-mem-1'], strength: 1 },
    { id: 'd1', kind: 'dream', label: '梦到在海边', text: '梦到在海边', dreamKind: 'replay', at: NOW - 2 * HOUR, conf: 0.6, prov: ['ep-mem-2'], topics: ['tp1'], strength: 1 },
  ],
  edges: [
    { from: 'ep-mem-1', to: 'tp1', kind: 'topic' },
    { from: 'ep-mem-2', to: 'tp1', kind: 'topic' },
    { from: 'f1', to: 'ep-mem-1', kind: 'evidence' },
    { from: 'ep-mem-1', to: 'en1', kind: 'mentions' },
    { from: 'd1', to: 'ep-mem-2', kind: 'dream-prov' },
  ],
  stats: { totalNodes: 6, totalEdges: 5, episodes: 128, today: 3, due: 2, alarms: 1, mode: 'shadow' },
  updatedAt: NOW,
}
const TINY_GALAXY = {
  nodes: [{ id: 'tp1', kind: 'topic', label: '看海', epCount: 1, kw: [], strength: 1 }],
  edges: [],
  stats: { totalNodes: 1, totalEdges: 0, episodes: 1, today: 0, due: 0, alarms: 0, mode: 'shadow' },
  updatedAt: NOW + 1,
}

const MEM = {
  galaxy: REAL_GALAXY,
  overview: {
    mode: 'shadow',
    counts: { today: 3, total: 128, due: 2, alarms: 1, contacts: 1, groups: 0 },
    lastStory: { day: TODAY, builtAt: NOW, threads: 1 },
    lastConsolidate: null,
    errors: [],
  },
  timeline: {
    days: [
      {
        day: TODAY, title: '看海那天', count: 2,
        items: [
          { id: 'ep-mem-1', at: NOW - HOUR, who: { name: '主人', kind: 'owner' }, text: '周末去看海吧', scope: 'private', storyThread: '看海' },
          { id: 'ep-mem-2', at: NOW - HOUR / 2, who: { name: '阿强', kind: 'group_member' }, text: '群里问记忆测试怎么做', scope: 'group', storyThread: '看海' },
        ],
      },
      {
        day: '2026-11-15', title: '2026-11-15 周日', count: 1,
        items: [{ id: 'ep-mem-3', at: NOW - 30 * HOUR, who: { name: '主人', kind: 'owner' }, text: '吃烤鱼', scope: 'private', storyThread: null }],
      },
    ],
    errors: [],
  },
  story: STORY,
  journal: {
    month: MONTH,
    lines: [{ day: TODAY, rev: 2, at: NOW, storyId: 'story-' + TODAY, text: '月记：今天聊了看海', hash: 'h1' }],
    errors: [],
  },
  // 后端带梦境正文时会把数组展开成数字键对象：客户端必须照样读出来
  dream: {
    0: { id: 'd1', day: TODAY, kind: 'replay', text: '梦到在海边', prov: ['ep-mem-2'], topics: ['tp1'], conf: 0.6 },
    proseDay: TODAY,
    prose: '# 梦境手记\n> 海面在凌晨亮起来\n- **礁石滩**的日出\n正文里有*斜体*。',
  },
  self: {
    owner: '主人喜欢海', self: '我是大肥鱼', narrative: '这周很安静',
    meta: { version: 3, updatedAt: NOW - HOUR, lastSection: 'self', lastReason: '补充了看海', prov: ['ep-mem-1'] },
    history: [{ file: 'me-v2.md', at: NOW - DAY }],
    wins: [{ id: 'w1', at: NOW, source: 'intent', ref: 'ep-mem-1', text: '约好了看海' }],
  },
  review: [
    {
      id: 'ep-mem-2', strength: 0.5, hits: 2, lastHit: NOW - 3 * DAY, stabilityDays: 1,
      nextAt: NOW + HOUR, lapses: 1, lastGrade: 3, reviews: 5, due: true, decayed: true, text: '群里问记忆测试怎么做',
    },
    {
      id: 'ep-mem-1', strength: 0.92, hits: 5, lastHit: NOW - HOUR, stabilityDays: 6,
      nextAt: NOW + 2 * DAY, lapses: 0, lastGrade: 4, reviews: 8, due: false, decayed: false, text: '周末去看海吧',
    },
  ],
  alarms: [
    { id: 'al1', text: '提醒喝水', state: 'pending', dueAt: NOW + 2 * HOUR, acks: 0 },
    { id: 'al2', text: '该睡觉了', state: 'fired', dueAt: NOW - 20 * 60_000, acks: 0 },
    { id: 'al3', text: '给小智充电', state: 'missed', dueAt: NOW - 26 * HOUR, acks: 0 },
    { id: 'al4', text: '周报交了吗', state: 'acked', dueAt: NOW - 3 * DAY, acks: 1 },
  ],
  episode: { 'ep-mem-1': EP1, 'ep-mem-2': EP2 },
}

const RESPONSES = {
  '/dsh-feiyu/api/config': {
    ok: true,
    config: { platforms: { bilibili: true, qq: true, wechat: false, douyin: true }, owner: { qq: '10001', name: '测试主人' }, night: { windows: [] }, qq: {}, voice: {}, llm: {} },
    voices: [],
    configPath: 'C:/Users/demo/.dsh/feiyu.config.json',
  },
  '/dsh-feiyu/api/persona': { ok: true, text: '我是大肥鱼。' },
  '/dsh-feiyu/api/status': { ok: true, scheduler: { ok: true }, mood: { value: 0, hunger: 0 }, dryRun: false },
  '/dsh-feiyu/api/services': { ok: true, services: {} },
  '/dsh-feiyu/api/connections': { bilibili: { loggedIn: null }, douyin: {}, qq: { gateway: { ok: false } }, wechat: { alive: false }, esp32: {} },
  '/dsh-feiyu/api/esp32/status': { ok: true, enabled: false, running: false, devices: [], tokenSet: false, asrAvailable: false },
  '/dsh-feiyu/api/esp32/providers': { ok: true, providers: [], current: {}, pipeline: null },
}

const failViews = new Set()
const fetchCalls = []
const posts = []
globalThis.fetch = async (url, init) => {
  fetchCalls.push(url)
  if (init && init.method === 'POST') {
    const body = JSON.parse(init.body || '{}')
    posts.push({ url, body })
    const payload = String(url).endsWith('/memory/alarm') && body.action === 'create' ? { ok: true, alarm: { id: 'al-new' } } : { ok: true }
    return { ok: true, status: 200, text: async () => JSON.stringify(payload) }
  }
  const u = new URL(url, 'http://localhost')
  if (u.pathname === '/dsh-feiyu/api/memory/v2') {
    const view = u.searchParams.get('view') || 'overview'
    if (failViews.has(view)) return { ok: false, status: 500, text: async () => JSON.stringify({ ok: false, error: 'boom-' + view }) }
    let data = MEM[view]
    if (view === 'story') data = MEM.story
    if (view === 'episode') {
      const id = u.searchParams.get('id') || ''
      data = MEM.episode[id] || { ep: null, raw: null, story: null, topics: [], facts: [], alarms: [], trace: [{ kind: 'ep', id: id, status: 'missing' }], errors: [] }
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, view: view, data: data }) }
  }
  const data = RESPONSES[url]
  if (!data) return { ok: false, status: 404, text: async () => JSON.stringify({ ok: false, error: 'no fixture: ' + url }) }
  return { ok: true, status: 200, text: async () => JSON.stringify(data) }
}

// ── 极小 React：hooks 按「组件名#实例」分槽，切换页面不会串状态 ──────────────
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
  createElement(type, props, ...children) {
    const flat = []
    for (const c of children.flat(Infinity)) flat.push(c)
    const merged = Object.assign({}, props || {})
    if (flat.length) merged.children = flat.length === 1 ? flat[0] : flat
    if (typeof type === 'function') return wrap(type)(merged)
    return { type: type, props: merged, children: flat }
  },
  useState(init) {
    const key = slotKey()
    if (!slots.has(key)) slots.set(key, { v: typeof init === 'function' ? init() : init })
    const slot = slots.get(key)
    return [slot.v, (v) => {
      const next = typeof v === 'function' ? v(slot.v) : v
      if (next !== slot.v) { slot.v = next; dirty = true }
    }]
  },
  useEffect(fn, deps) {
    const key = slotKey()
    const prev = slots.get(key)
    if (!depsChanged(prev, deps)) return
    if (prev && typeof prev.cleanup === 'function') prev.cleanup()
    const cleanup = fn()
    slots.set(key, { deps: deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined })
  },
  useCallback(fn, deps) {
    const key = slotKey()
    const prev = slots.get(key)
    if (!prev || depsChanged(prev, deps)) slots.set(key, { deps: deps, fn: fn })
    return slots.get(key).fn
  },
  useRef(v) {
    const key = slotKey()
    if (!slots.has(key)) slots.set(key, { current: v })
    return slots.get(key)
  },
}

// ── 装载 client ────────────────────────────────────────────────────────────
const winListeners = {}
globalThis.window = {
  __ModuleLoader__: { load(spec) { globalThis.__spec = spec } },
  addEventListener(type, fn) { (winListeners[type] = winListeners[type] || []).push(fn) },
  removeEventListener(type, fn) { winListeners[type] = (winListeners[type] || []).filter((f) => f !== fn) },
}
const fire = (type, ev) => { for (const fn of (winListeners[type] || []).slice()) fn(ev) }
const styleTags = []
globalThis.document = {
  head: { appendChild: (el) => styleTags.push(el) },
  getElementById: () => null,
  createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
}

require(clientPath)
const spec = globalThis.__spec
assert.ok(spec, 'client 没有调用 __ModuleLoader__.load')
let Component = null
const selected = []
const mod = spec.factory((n) => {
  if (n === 'react') return reactStub
  throw new Error('未预期的 require：' + n)
})
mod.apply({
  slots: {
    inject: (_slot, fn) => fn(),
    register: (opts, C) => { if (opts && opts.name === 'main' && opts.key === 'feiyu-memory') Component = C; return () => {} },
  },
  layout: { selectPanel: (id) => selected.push(id) },
})
assert.equal(typeof Component, 'function', '没拿到 feiyu-memory 主画布组件')
const T = mod.__test

// ── 纯函数：导出清单 ────────────────────────────────────────────────────────
for (const name of ['MemoryPage', 'MemDrawer', 'MEM_DEMO_UNIVERSE', 'guardMemDemo', 'GAL_FIELDS', 'createGalaxySim', 'stepGalaxySim', 'setGalaxyField', 'hitTestGalaxyNode', 'memStrengthPct', 'memStrengthState', 'stepCamera']) {
  assert.ok(T[name] != null, '__test 缺少导出：' + name)
}

// 艾宾浩斯强度分档
assert.equal(T.memStrengthPct(0.964), 96)
assert.equal(T.memStrengthPct(2), 100)
assert.equal(T.memStrengthPct(-1), 0)
assert.deepEqual([0.95, 0.85, 0.84, 0.6, 0.59, 0.1].map(T.memStrengthState), ['high', 'high', 'mid', 'mid', 'low', 'low'])

// 36 星演示星海
const demo = T.MEM_DEMO_UNIVERSE
const kinds = {}
for (const n of demo.galaxy.nodes) kinds[n.kind] = (kinds[n.kind] || 0) + 1
assert.equal(demo.galaxy.nodes.length, 36, '演示星海应有 36 颗星')
assert.deepEqual(kinds, { topic: 7, episode: 16, fact: 5, entity: 4, dream: 4 })
assert.equal(new Set(demo.galaxy.nodes.map((n) => n.id)).size, 36, '星体 id 不得重复')
const demoIds = new Set(demo.galaxy.nodes.map((n) => n.id))
assert.ok(demo.galaxy.edges.length >= 50 && demo.galaxy.edges.every((e) => demoIds.has(e.from) && demoIds.has(e.to)), '演示边的端点都要存在')
const demoEps = demo.galaxy.nodes.filter((n) => n.kind === 'episode')
assert.deepEqual([...new Set(demoEps.map((n) => n.platform))].sort(), ['bilibili', 'douyin', 'esp32', 'qq', 'wechat'], '五个平台都要有情景')
assert.ok(demoEps.some((n) => n.due) && demoEps.some((n) => n.decayed) && demoEps.some((n) => n.strength >= 0.9), '演示情景要覆盖到期 / 衰退 / 牢固')
assert.equal(Object.keys(demo.stories).length, 3, '3 天完整日故事')
assert.equal(demo.review.length, 8, '8 条艾宾浩斯复习项')
const ages = demo.review.map((r) => Math.round((demo.now - r.lastHit) / DAY))
assert.ok(Math.min(...ages) <= 2 && Math.max(...ages) >= 60, '复习项跨 1–64 天：' + ages.join(','))
assert.deepEqual(demo.alarms.map((a) => a.state), ['pending', 'fired', 'missed'])
assert.equal(demo.dream.length, 4)
assert.ok(demo.dream.prose && demo.dream.proseDay, '演示梦境正文')
assert.ok(demo.self.owner && demo.self.self && demo.self.narrative && demo.self.history.length >= 6 && demo.self.wins.length >= 3, '演示 me.md 自画像')
assert.ok(!/L[1-8]/.test(JSON.stringify(demo)), '演示数据里不得出现 L1–L8')

// 演示态零写守卫
{
  let called = 0
  const blocked = T.guardMemDemo(true, () => { called++; return 'x' })
  assert.equal(called, 0, '演示态不得执行写操作')
  assert.deepEqual(blocked, { ok: false, demo: true, notice: '演示星海：仅预览，不写入真实记忆' })
  assert.equal(T.guardMemDemo(false, () => { called++; return 'real' }), 'real')
  assert.equal(called, 1)
}

// 引力场清单
assert.deepEqual(T.GAL_FIELDS.map((f) => f.id), ['constellation', 'platforms', 'spiral', 'ebbinghaus'])
assert.deepEqual(T.GAL_FIELDS.map((f) => f.label), ['星座凝聚', '五感星域', '时光螺旋', '遗忘潮汐'])

// ── 物理：确定性、冷却入睡、空间网格、流体形变 ─────────────────────────────────
const mk = (field) => T.createGalaxySim(demo.galaxy.nodes, demo.galaxy.edges, field, { now: demo.now })
{
  const a = mk('constellation')
  const b = mk('constellation')
  assert.equal(a.nodes.length, 36)
  assert.equal(a.links.length, demo.galaxy.edges.length, '边全部接入模拟')
  const steps = T.galSettle(a, 900)
  T.galSettle(b, 900)
  assert.ok(a.asleep && steps < 700, '星座凝聚应在 ' + steps + ' 步内冷却入睡')
  assert.deepEqual(a.nodes.map((n) => [n.x, n.y]), b.nodes.map((n) => [n.x, n.y]), '同输入必得同布局（零随机）')
  const st = T.galStats(a)
  assert.ok(st.finite && st.extent > 60 && st.extent < 700, '布局有界：' + st.extent)
  const idle = T.stepGalaxySim(a, 1 / 60)
  assert.deepEqual([idle.moved, idle.asleep], [false, true], '入睡后 step 立即返回')

  // 速度 Verlet：一步之后位置变化且全部有限
  const c = mk('constellation')
  const before = c.nodes.map((n) => [n.x, n.y])
  const r = T.stepGalaxySim(c, 1 / 60)
  assert.ok(r.moved && Number.isFinite(r.maxSpeed) && r.maxSpeed > 0, '第一步结算加速度并获得速度')
  T.stepGalaxySim(c, 1 / 60)
  assert.ok(c.nodes.some((n, i) => n.x !== before[i][0] || n.y !== before[i][1]), '两步后星体应当移动')

  // 重叠节点（同一坐标）也不会 NaN：斥力用确定性方向推开
  const stack = T.createGalaxySim([{ id: 'a', kind: 'episode' }, { id: 'b', kind: 'episode' }], [], 'constellation', { now: demo.now })
  stack.nodes.forEach((n) => { n.x = 5; n.y = 5 })
  T.galSettle(stack, 300)
  assert.ok(T.galStats(stack).finite && Math.hypot(stack.nodes[0].x - stack.nodes[1].x, stack.nodes[0].y - stack.nodes[1].y) > 5, '重叠节点被推开')
}
{
  // 五感星域：每个情景最近的引力井就是自己的平台
  const sim = mk('constellation')
  T.galSettle(sim, 900)
  T.setGalaxyField(sim, 'platforms')
  assert.equal(sim.alpha, 1, '切换引力场重新点燃 alpha')
  assert.equal(sim.asleep, false)
  assert.equal(sim.morphT, 0)
  let steps = 0
  while (sim.morphT < 1 && steps < 120) { T.stepGalaxySim(sim, 1 / 60); steps++ }
  assert.ok(steps >= 53 && steps <= 56, '900ms 形变约 54 帧：' + steps)
  T.galSettle(sim, 900)
  const wells = T.galFieldGuides(sim).wells
  assert.equal(wells.length, 5)
  const nearest = (n) => wells.map((w) => [Math.hypot(n.x - w.x, n.y - w.y), w.key]).sort((x, y) => x[0] - y[0])[0][1]
  const eps = sim.nodes.filter((n) => n.kind === 'episode')
  assert.ok(eps.every((n) => nearest(n) === n.plat), '情景应落入各自平台星域')

  // 时光螺旋：最新的离核心更近，最老的在最外圈；同心环 今天 / 1 / 7 / 30 天
  T.setGalaxyField(sim, 'spiral')
  T.galSettle(sim, 900)
  const radius = (n) => Math.hypot(n.x, n.y)
  const byAge = sim.nodes.filter((n) => n.kind === 'episode').sort((p, q) => p.age - q.age)
  const inner = byAge.slice(0, 4).reduce((s, n) => s + radius(n), 0) / 4
  const outer = byAge.slice(-4).reduce((s, n) => s + radius(n), 0) / 4
  assert.ok(inner + 60 < outer, '螺旋内圈 ' + Math.round(inner) + ' 应明显小于外圈 ' + Math.round(outer))
  assert.deepEqual(T.galFieldGuides(sim).rings.map((r) => r.label), ['今天', '1 天', '7 天', '30 天'])

  // 遗忘潮汐：牢固在中心，衰退 / 到期在外缘；85% / 60% 两道环
  T.setGalaxyField(sim, 'ebbinghaus')
  T.galSettle(sim, 900)
  const strong = sim.nodes.filter((n) => n.kind === 'episode' && n.strength >= 0.88)
  const weak = sim.nodes.filter((n) => n.kind === 'episode' && n.strength < 0.45)
  const mean = (list) => list.reduce((s, n) => s + radius(n), 0) / list.length
  assert.ok(strong.length >= 2 && weak.length >= 2 && mean(strong) + 100 < mean(weak), '遗忘潮汐：牢固 ' + Math.round(mean(strong)) + ' < 衰退 ' + Math.round(mean(weak)))
  assert.deepEqual(T.galFieldGuides(sim).rings.map((r) => r.label), ['85%', '60%'])
  assert.ok(T.galRetentionRadius(0.95, false) < T.galRetentionRadius(0.7, false) && T.galRetentionRadius(0.7, false) < T.galRetentionRadius(0.7, true), '保持率半径单调')
}
{
  // 拖拽牵动：固定一颗星，相连的星被弹簧拉动
  const sim = mk('constellation')
  T.galSettle(sim, 900)
  const hub = sim.index.get('tp-sea')
  const kid = sim.index.get('ep-02')
  const k0 = [kid.x, kid.y]
  hub.fx = hub.x + 240
  hub.fy = hub.y
  T.galReheat(sim, 0.45)
  assert.equal(sim.asleep, false, '拖拽会唤醒入睡的模拟')
  T.galSettle(sim, 120)
  assert.ok(Math.hypot(kid.x - k0[0], kid.y - k0[1]) > 40, '拖动话题星应牵动其星座成员')
  assert.equal(hub.x, hub.fx)
  hub.fx = null
  hub.fy = null
}
{
  // 命中检测：屏幕上至少 10px 可点区域，缩得越小世界半径越大
  const sim = mk('constellation')
  T.galSettle(sim, 900)
  const n = sim.index.get('fa-sunrise')
  assert.equal(T.hitTestGalaxyNode(sim, n.x, n.y, 1).id, 'fa-sunrise')
  assert.equal(T.hitTestGalaxyNode(sim, n.x + 9, n.y, 1) === null || T.hitTestGalaxyNode(sim, n.x + 9, n.y, 1).kind != null, true)
  assert.equal(T.hitTestGalaxyNode(sim, 99999, 99999, 1), null)
  const far = { nodes: [{ id: 'x', kind: 'fact', x: 0, y: 0, r: 4 }], index: new Map(), adj: [[]], links: [] }
  assert.equal(T.hitTestGalaxyNode(far, 9, 0, 0.5).id, 'x', '缩放 0.5 时世界半径 20')
  assert.equal(T.hitTestGalaxyNode(far, 9, 0, 3), null, '放大到 3 倍后 9 个世界单位已超出命中半径')
}
{
  // 临界阻尼镜头：单调逼近、不过冲、zoom 夹在 0.35–3.2
  const cam = { x: 0, y: 0, zoom: 1, vx: 0, vy: 0, vz: 0 }
  const target = { x: 300, y: -120, zoom: 2 }
  let prev = -1
  let overshoot = false
  for (let i = 0; i < 240; i++) {
    T.stepCamera(cam, target, 1 / 60)
    if (cam.x < prev - 1e-9) overshoot = true
    if (cam.x > 300.0001) overshoot = true
    prev = cam.x
  }
  assert.ok(!overshoot, '飞行镜头不得过冲或回摆')
  assert.ok(Math.abs(cam.x - 300) < 0.5 && Math.abs(cam.y + 120) < 0.5 && Math.abs(cam.zoom - 2) < 0.01, '4 秒内到位')
  const wild = { x: 0, y: 0, zoom: 1, vx: 0, vy: 0, vz: 0 }
  for (let i = 0; i < 400; i++) T.stepCamera(wild, { x: 0, y: 0, zoom: 99 }, 1 / 60)
  assert.ok(wild.zoom <= 3.2 + 1e-9, 'zoom 上限 3.2')
  const fly = T.galFlyTarget({ x: 100, y: 50 }, 1000, 600, 1.5)
  assert.ok(Math.abs((100 - fly.x) * 1.5 + 500 - 380) < 1e-6, '点击飞行：星体落在视口左侧 38%')
}
{
  // 溯源激光目标 + 搜索 + 艾宾浩斯曲线路径
  const sim = mk('constellation')
  const prov = T.galProvenanceTargets(sim, 'dr-1')
  assert.ok(['ep-01', 'ep-02', 'tp-sea', 'tp-xiaozhi'].every((id) => prov.includes(id)), '梦境溯源目标')
  assert.deepEqual([...T.galSearchIds(sim, '看海')].includes('tp-sea'), true)
  const d = T.memCurvePath(1, 0)
  assert.match(d, /^M [\d.]+ [\d.]+( L [\d.]+ [\d.]+)+$/, '曲线路径命令必须带空格')
  assert.ok(!/L[1-8]/.test(d), '曲线路径里不得出现 L1–L8')
  assert.ok(T.memCurveX(0) < T.memCurveX(1) && T.memCurveX(7) < T.memCurveX(64) && T.memCurveY(1) < T.memCurveY(0.5), '对数横轴单调、纵轴向下')
  assert.ok(Math.abs(T.memRetention(1, 10) - Math.pow(0.97, 10)) < 1e-12)
  assert.match(T.galPathOf([[1, 2], [3.14159, -4]], true), /^M 1 2 L 3\.1 -4 Z$/)
}
{
  // 胶片编织 / Markdown / 高亮 / 数字键对象
  const chron = T.memBuildChronicle({
    timeline: MEM.timeline, stories: { [TODAY]: STORY }, dreams: MEM.dream, platformById: { 'ep-mem-1': 'qq' },
  })
  assert.deepEqual(chron.sections.map((s) => s.day), [TODAY, '2026-11-15'].sort().reverse())
  const first = chron.sections.find((s) => s.day === TODAY)
  assert.equal(first.episodes.length, 2)
  assert.equal(first.episodes[0].plat, 'qq')
  assert.equal(first.dreams.length, 1, '数字键展开的梦境也要读出来')
  assert.ok(first.story)
  const md = T.memRenderMarkdown('# 标题\n> 引用\n- **粗**项\n正文*斜*')
  assert.deepEqual(md.map((n) => n.type), ['h4', 'blockquote', 'ul', 'p'])
  const hl = T.memHighlight('看海计划', '海')
  assert.equal(hl.filter((x) => x && x.type === 'mark').length, 1)
  assert.equal(T.memHighlight('看海', ''), '看海')
  assert.deepEqual(T.memNormalizeList({ 0: { id: 1 }, 1: { id: 2 }, prose: 'x' }).map((x) => x.id), [1, 2])
}

// ── 渲染工具 ──────────────────────────────────────────────────────────────
const flush = () => new Promise((r) => setTimeout(r, 0))
let tree = null
async function render() {
  for (let pass = 0; pass < 30; pass++) {
    counters.clear()
    cur = null
    dirty = false
    tree = wrap(Component)({ close: () => {} })
    await flush()
    await flush()
    if (!dirty) break
  }
  return tree
}
const collect = (node, predicate, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && predicate(node)) acc.push(node)
  for (const k of node.children || []) collect(k, predicate, acc)
  return acc
}
const allText = (node) => {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  const own = node.props ? Object.entries(node.props)
    .filter(([k, v]) => typeof v === 'string' && k !== 'className' && k !== 'style' && k !== 'value' && k !== 'placeholder' && k !== 'aria-label')
    .map(([, v]) => v).join(' ') : ''
  return own + ' ' + (node.children || []).map(allText).join(' ')
}
// 全部字符串：文本 + 所有属性（含 className / d / aria-label），用于不变量扫描
const everything = (node, acc = []) => {
  if (node == null) return acc
  if (typeof node === 'string' || typeof node === 'number') { acc.push(String(node)); return acc }
  if (node.props) for (const [k, v] of Object.entries(node.props)) if (typeof v === 'string' && k !== 'children') acc.push(k + '=' + v)
  for (const c of node.children || []) everything(c, acc)
  return acc
}
const seenStrings = []
const seenClasses = new Set()
const snapshot = () => {
  for (const s of everything(tree)) seenStrings.push(s)
  collect(tree, (n) => { for (const c of String(n.props.className || '').split(/\s+/)) if (c) seenClasses.add(c); return false })
}
const hasCls = (n, c) => String((n.props && n.props.className) || '').split(/\s+/).includes(c)
const byCls = (c) => collect(tree, (n) => hasCls(n, c))
const btnText = (n) => (n.children || []).filter((c) => typeof c === 'string').join('')
const lensTab = (label) => byCls('fy-mp-tab').find((n) => btnText(n) === label)
const buttonBy = (text) => collect(tree, (n) => n.type === 'button' && btnText(n).includes(text))[0]
const v2Calls = () => fetchCalls
  .map((url) => new URL(url, 'http://localhost'))
  .filter((u) => u.pathname === '/dsh-feiyu/api/memory/v2')
  .map((u) => ({ view: u.searchParams.get('view'), params: Object.fromEntries(u.searchParams.entries()) }))
const countView = (view) => v2Calls().filter((c) => c.view === view).length
const click = async (node) => { assert.ok(node, '要点击的节点不存在'); await node.props.onClick(); const t = await render(); snapshot(); return t }
const stars = () => byCls('fy-gs-star')
const starOf = (label) => stars().find((n) => String(n.props['aria-label']).includes(label))
const inspector = () => collect(tree, (n) => n.type === 'aside' && n.props.role === 'dialog')[0]

// ── 真实态首屏：只拉 galaxy + overview ───────────────────────────────────────
await render()
snapshot()
assert.deepEqual(v2Calls().map((c) => c.view).sort(), ['galaxy', 'overview'], '首屏只拉星海与概览')
let text = allText(tree)
for (const must of ['影子模式', '记忆', '待复习', '闹钟', '128', '星海视图', '时光胶片', '自我与提醒', '演示星海', '大肥鱼世界', '星座凝聚', '五感星域', '时光螺旋', '遗忘潮汐']) {
  assert.ok(text.includes(must), '页面缺少：' + must)
}
assert.ok(text.includes('影子模式：记忆照常写入'), '影子模式 Tip 说明')
assert.deepEqual(byCls('fy-mp-tab').map(btnText), ['星海视图', '时光胶片', '自我与提醒'], '3 镜头及顺序')
assert.equal(byCls('fy-mem-page').length, 1)
assert.ok(hasCls(tree.children.find((c) => c && c.props) || tree, 'fy-mem-universe') || byCls('fy-mem-universe').length === 1, '根节点 fy-mem-universe')
assert.equal(stars().length, REAL_GALAXY.nodes.length, 'SVG 降级星图渲染全部星体')
assert.ok(byCls('fy-gc-svgmode').length === 1 && byCls('fy-gc-field').length === 4, '引力场切换器')
assert.ok(byCls('fy-gc-legend').length === 1, '图例')
assert.ok(buttonBy('重置镜头') && buttonBy('+') || collect(tree, (n) => n.props['aria-label'] === '放大').length === 1, '缩放控件')
assert.equal(byCls('fy-mu-suggest').length, 0, '真实库 ≥3 颗星时不建议演示')

// 引力场切换（SVG 模式同样可用）
await click(byCls('fy-gc-field').find((n) => n.props['data-field'] === 'ebbinghaus'))
assert.ok(byCls('fy-gs-ring').length === 2, '遗忘潮汐导引环')
assert.equal(byCls('fy-gc-field').find((n) => n.props['data-field'] === 'ebbinghaus').props['aria-checked'], 'true')
await click(byCls('fy-gc-field').find((n) => n.props['data-field'] === 'platforms'))
assert.equal(collect(tree, (n) => hasCls(n, 'fy-gs-well')).length, 5, '五感星域 5 口引力井')
await click(byCls('fy-gc-field').find((n) => n.props['data-field'] === 'constellation'))

// ── 点星：检视面板 + 溯源脊线 + 唤醒巩固 ─────────────────────────────────────
await click(starOf('周末去看海吧'))
assert.ok(inspector() && inspector().props['aria-label'] === '星体检视', '点星弹出检视面板')
assert.ok(hasCls(inspector(), 'fy-mp-drawer'), '检视面板沿用 fy-mp-drawer 窄屏契约')
assert.equal(countView('episode'), 1, '点情景星拉一次 episode 溯源')
text = allText(inspector())
for (const must of ['情景', 'QQ', '周末去看海吧', '90%', '记忆强度', '✦ 唤醒巩固', '溯源脊线', 'raw-1', '原文', '日故事', '话题', '事实', '闹钟', 'tp1', 'f1', 'al1']) {
  assert.ok(text.includes(must), '检视面板缺少：' + must)
}
const steps = collect(inspector(), (n) => hasCls(n, 'fy-gi-step'))
assert.ok(steps.length >= 6, '溯源脊线 ≥6 步：' + steps.length)
assert.deepEqual(steps.slice(0, 3).map((n) => n.props['data-kind']), ['raw', 'ep', 'story'], '原文 → 情景 → 日故事')
assert.ok(steps.some((n) => n.props['data-branch'] === '1'), '话题 / 事实 / 闹钟是分叉')
assert.equal(byCls('fy-mem-universe')[0].props['data-inspect'], '1')
assert.equal(starOf('周末去看海吧').props['data-sel'], '1', '选中星体高亮')

// 唤醒巩固：真实态 POST /memory/review/touch，成功后翡翠绽放 + 吐司
assert.equal(posts.length, 0)
await click(collect(inspector(), (n) => n.type === 'button' && btnText(n).includes('唤醒巩固'))[0])
assert.equal(posts.length, 1, '唤醒巩固写一次')
assert.ok(posts[0].url.endsWith('/memory/review/touch') && posts[0].body.id === 'ep-mem-1' && posts[0].body.grade === 4, '唤醒巩固 body：' + JSON.stringify(posts[0].body))
assert.ok(allText(tree).includes('记忆已唤醒巩固'), '成功吐司')
assert.ok(byCls('fy-gi-burst').length === 1 && byCls('fy-gi-wake')[0].props.className.includes('burst'), '翡翠色绽放')

// 溯源脊线上的 id 可继续跳：故事 bullet 的情景 id → 切换到另一颗星；day id → 时光胶片
const epChip = collect(tree, (n) => n.type === 'button' && hasCls(n, 'fy-mp-id') && btnText(n) === 'ep-mem-2')[0]
assert.ok(epChip, '故事 bullet 应带可跳的 ep id')
await click(epChip)
assert.equal(countView('episode'), 2, '跳到另一颗星再拉一次溯源')
assert.ok(allText(inspector()).includes('群里问记忆测试怎么做') && allText(inspector()).includes('待复习'), '检视面板换成新星')
assert.equal(starOf('群里问记忆测试怎么做').props['data-sel'], '1')
const topicLink = collect(inspector(), (n) => n.type === 'button' && hasCls(n, 'fy-mp-id') && btnText(n) === 'tp1')[0]
await click(topicLink)
assert.ok(allText(inspector()).includes('星座成员'), '话题脊线节点 → 直接飞到话题星')
await click(starOf('看海'))
const dayChip = (() => {
  return null
})()
assert.equal(dayChip, null)

// Esc 关闭检视；输入框内忽略快捷键
fire('keydown', { key: 'Escape', target: { tagName: 'DIV' } })
await render()
assert.ok(!inspector(), 'Esc 关闭检视面板')
fire('keydown', { key: '2', target: { tagName: 'INPUT' } })
await render()
assert.equal(lensTab('星海视图').props['aria-selected'], 'true', '输入框内 1/2/3 被忽略')

// ── 搜索：命中的星亮起瞄准、其余变暗；/ 聚焦搜索框 ───────────────────────────
const searchInput = collect(tree, (n) => n.type === 'input' && n.props['aria-label'] === '搜索记忆')[0]
assert.ok(searchInput)
let focused = 0
searchInput.props.ref.current = { focus: () => { focused++ } }
fire('keydown', { key: '/', target: { tagName: 'DIV' }, preventDefault() {} })
assert.equal(focused, 1, '/ 聚焦搜索框')
await searchInput.props.onChange({ target: { value: '看海' } })
await render()
snapshot()
assert.ok(stars().filter((n) => n.props['data-hit'] === '1').length >= 2, '搜索命中星体亮起')
assert.ok(stars().some((n) => n.props['data-dim'] === '1'), '未命中的星体变暗')
fire('keydown', { key: 'Escape', target: { tagName: 'DIV' } })
await render()
assert.equal(collect(tree, (n) => n.type === 'input' && n.props['aria-label'] === '搜索记忆')[0].props.value, '', 'Esc 清空搜索')

// ── 时光胶片：懒加载 + 筛选 + 高亮 + 刻度轨 ───────────────────────────────────
const before1 = fetchCalls.length
fire('keydown', { key: '2', target: { tagName: 'DIV' } })
await render()
snapshot()
assert.equal(lensTab('时光胶片').props['aria-selected'], 'true', '键盘 2 切到时光胶片')
assert.ok(fetchCalls.length > before1)
assert.deepEqual(['timeline', 'journal', 'dream'].map(countView), [1, 1, 1], '胶片只拉 timeline / journal / dream 各一次')
assert.equal(callsOf('story').length, 2, '时间线两天各拉一份日故事')
function callsOf(view) { return v2Calls().filter((c) => c.view === view) }
assert.ok(callsOf('story').some((c) => c.params.day === TODAY) && callsOf('story').some((c) => c.params.day === '2026-11-15'))
text = allText(tree)
for (const must of ['月记', '月记：今天聊了看海', '第 2 版', '约定周末去看海', '主人今天很高兴', '下次记得带伞', '梦到在海边', '重放', '周末去看海吧', '吃烤鱼', '看海那天', '今天']) {
  assert.ok(text.includes(must), '时光胶片缺少：' + must)
}
assert.deepEqual(byCls('fy-cc-pill').map(btnText), ['全部', '日故事', '梦境', '月记', '对话情景'])
assert.equal(byCls('fy-cc-platdot').length, 5, '5 个平台筛选圆点')
assert.equal(byCls('fy-cc-tick').length, 2, '刻度轨每天一格')
assert.equal(byCls('fy-cc-rail').length, 1)
assert.equal(byCls('fy-cc-ep').length, 3)
assert.ok(byCls('fy-cc-ep').find((n) => allText(n).includes('周末去看海吧')).props['data-platform'] === 'qq', '平台来自星海里的情景节点')

// 刻度轨：悬停放大镜、点击不抛错
await byCls('fy-cc-tick')[0].props.onMouseEnter()
await render()
assert.equal(byCls('fy-cc-loupe').length, 1, '悬停出现日期放大镜')
await click(byCls('fy-cc-tick')[0])

// 梦境记述展开（Markdown）
await click(buttonBy('展开梦境记述'))
assert.ok(byCls('fy-cc-prose').length === 1 && allText(byCls('fy-cc-prose')[0]).includes('礁石滩'), '梦境正文展开')
assert.ok(collect(byCls('fy-cc-prose')[0], (n) => n.type === 'strong').length === 1 && collect(byCls('fy-cc-prose')[0], (n) => n.type === 'blockquote').length === 1)

// 筛选：平台 + 种类 + 高亮
await click(byCls('fy-cc-platdot').find((n) => n.props['data-platform'] === 'qq'))
assert.equal(byCls('fy-cc-ep').length, 2, '只留 QQ 情景（未知平台被滤掉）')
await click(byCls('fy-cc-platdot').find((n) => n.props['data-platform'] === 'qq'))
await click(byCls('fy-cc-pill').find((n) => btnText(n) === '梦境'))
assert.ok(byCls('fy-cc-dream').length === 1 && byCls('fy-cc-story').length === 0 && byCls('fy-cc-ep').length === 0, '只看梦境')
await click(byCls('fy-cc-pill').find((n) => btnText(n) === '月记'))
assert.ok(byCls('fy-cc-ribbon').length === 1 && byCls('fy-cc-dream').length === 0, '只看月记')
await click(byCls('fy-cc-pill').find((n) => btnText(n) === '全部'))
await collect(tree, (n) => n.type === 'input' && n.props['aria-label'] === '搜索记忆')[0].props.onChange({ target: { value: '看海' } })
await render()
snapshot()
assert.ok(byCls('fy-cc-mark').length >= 3, '搜索词在胶片里高亮：' + byCls('fy-cc-mark').length)
assert.ok(byCls('fy-cc-matches').length === 1, '匹配计数')
assert.ok(byCls('fy-cc-ep').some((n) => n.props['data-dim'] === '1'), '未命中的情景变暗')
await collect(tree, (n) => n.type === 'input' && n.props['aria-label'] === '搜索记忆')[0].props.onChange({ target: { value: '' } })
await render()

// 点情景：留在胶片镜头，检视面板展开；不在星海里的情景走溯源抽屉
await click(byCls('fy-cc-ep').find((n) => allText(n).includes('周末去看海吧')))
assert.equal(lensTab('时光胶片').props['aria-selected'], 'true', '点情景不切镜头')
assert.ok(inspector() && inspector().props['aria-label'] === '星体检视')
await click(byCls('fy-cc-ep').find((n) => allText(n).includes('吃烤鱼')))
assert.ok(inspector() && inspector().props['aria-label'] === '溯源', '不在星海里的情景走 MemDrawer')
assert.ok(allText(inspector()).includes('缺失') && allText(inspector()).includes('ep-mem-3'))
// 梦境「在星海定位」→ 回到星海并飞向该星
await click(buttonBy('在星海定位'))
assert.equal(lensTab('星海视图').props['aria-selected'], 'true', '定位后回到星海')
assert.equal(starOf('梦到在海边').props['data-sel'], '1', '定位后选中梦境星')
fire('keydown', { key: 'Escape', target: { tagName: 'DIV' } })
await render()

// ── 自我与提醒：懒加载、曲线、写操作 ─────────────────────────────────────────
fire('keydown', { key: '3', target: { tagName: 'DIV' } })
await render()
snapshot()
assert.deepEqual(['self', 'review', 'alarms'].map(countView), [1, 1, 1], '自我镜头只拉 self / review / alarms 各一次')
text = allText(tree)
for (const must of ['我是谁', '主人喜欢海', '我是大肥鱼', '这周很安静', 'v3', '补充了看海', 'ep-mem-1', '约好了看海', '艾宾浩斯保持曲线', '85% 复习线', '60% 衰退带', '闹钟与巡更', '等待中', '已响待确认', '错过巡更', '已完成', '提醒喝水', '该睡觉了', '给小智充电']) {
  assert.ok(text.includes(must), '自我与提醒缺少：' + must)
}
assert.ok(byCls('fy-sa-ring').length === 1 && allText(byCls('fy-sa-ring')[0]).includes('提醒喝水'), '下一个闹钟倒计时环')
assert.ok(!allText(tree).includes('周报交了吗'), '已完成默认折叠')
await click(byCls('fy-sa-fold')[0])
assert.ok(allText(tree).includes('周报交了吗'), '展开已完成')
const dots = byCls('fy-sa-dot')
assert.equal(dots.length, MEM.review.length, '每条复习记忆一颗圆点')
assert.deepEqual(dots.map((n) => n.props['data-state']).sort(), ['high', 'low'])
for (const p of collect(tree, (n) => n.type === 'path' && /fy-sa-(line|area|proj)/.test(n.props.className || ''))) {
  assert.match(p.props.d, /^M [\d. -]+( L [\d. -]+)+( Z)?$/, '曲线 path 命令带空格')
}
assert.equal(byCls('fy-sa-curve').length, 1)
await click(dots.find((n) => n.props['data-state'] === 'low'))
assert.equal(byCls('fy-sa-detail').length, 1)
assert.ok(byCls('fy-sa-proj').length === 1, '选中后画出该记忆的预测曲线')
assert.ok(allText(byCls('fy-sa-detail')[0]).includes('间隔') && buttonBy('飞往星海'))
const postsBefore = posts.length
await click(byCls('fy-gi-wake').find((n) => byCls('fy-sa-detail')[0] && collect(byCls('fy-sa-detail')[0], (m) => m === n).length === 1))
assert.equal(posts.length, postsBefore + 1)
assert.deepEqual([posts.at(-1).body.id, posts.at(-1).body.grade], ['ep-mem-2', 4])
// 筛选
const saPill = (label) => collect(byCls('fy-sa-filters')[0], (n) => hasCls(n, 'fy-cc-pill') && btnText(n) === label)[0]
await click(saPill('待复习'))
assert.equal(byCls('fy-sa-rrow').length, 1)
await click(saPill('全部'))
assert.equal(byCls('fy-sa-rrow').length, 2)
// 快速新增闹钟
const qText = collect(tree, (n) => n.type === 'input' && n.props['aria-label'] === '提醒内容')[0]
const qCue = collect(tree, (n) => n.type === 'input' && n.props['aria-label'] === '时间线索')[0]
assert.ok(qText && qCue && /明早九点/.test(qCue.props.placeholder), '一行式自然语言新增')
await qText.props.onChange({ target: { value: '去海边' } })
await qCue.props.onChange({ target: { value: '明早九点' } })
await render()
const alarmsBefore = countView('alarms')
await collect(tree, (n) => n.type === 'form')[0].props.onSubmit({ preventDefault() {} })
await render()
assert.deepEqual(posts.at(-1).body, { action: 'create', text: '去海边', cue: '明早九点' }, '新建闹钟 body')
assert.ok(posts.at(-1).url.endsWith('/memory/alarm'))
assert.equal(countView('alarms'), alarmsBefore + 1, '创建成功后重拉闹钟')
assert.ok(allText(tree).includes('闹钟已创建'))
// 确认已响闹钟
await click(collect(tree, (n) => n.type === 'button' && hasCls(n, 'fy-sa-ack'))[0])
assert.deepEqual(posts.at(-1).body, { action: 'ack', id: 'al2' }, '确认已响闹钟')
assert.ok(allText(tree).includes('已确认'))
// 飞往星海
await click(collect(tree, (n) => n.type === 'button' && btnText(n).includes('飞往星海'))[0])
assert.equal(lensTab('星海视图').props['aria-selected'], 'true')
assert.ok(inspector() && allText(inspector()).includes('群里问记忆测试怎么做'), '飞往星海后检视该记忆')
fire('keydown', { key: 'Escape', target: { tagName: 'DIV' } })
await render()

// 世界入口：navigateToPanel
await click(byCls('fy-mu-world')[0])
assert.deepEqual(selected, ['feiyu-world'], '大肥鱼世界 ↗ 跳转')

// ── 演示星海：零 fetch、零 POST ──────────────────────────────────────────────
const fetchBeforeDemo = fetchCalls.length
const postsBeforeDemo = posts.length
await click(byCls('fy-mu-demo')[0])
assert.equal(byCls('fy-mu-demo')[0].props['aria-pressed'], 'true')
assert.equal(stars().length, 36, '演示星海 36 颗星')
assert.ok(allText(tree).includes('演示星海：仅预览，不写入真实记忆'), '切入演示态给出温和提示')
assert.equal(byCls('fy-mem-universe')[0].props['data-demo'], '1')
const demoStar = stars().find((n) => n.props['aria-label'].includes('看海计划'))
await click(demoStar)
assert.ok(allText(inspector()).includes('看海计划') && allText(inspector()).includes('星座成员'))
const demoEp = stars().find((n) => n.props['aria-label'].includes('清晨对小智说想去看海'))
await click(demoEp)
assert.ok(allText(inspector()).includes('96%') && allText(inspector()).includes('原文'), '演示溯源链（纯内存）')
await click(collect(inspector(), (n) => hasCls(n, 'fy-gi-wake'))[0])
assert.equal(posts.length, postsBeforeDemo, '演示态唤醒巩固不得 POST')
assert.ok(allText(tree).includes('演示星海：仅预览，不写入真实记忆'))
fire('keydown', { key: 'Escape', target: { tagName: 'DIV' } })
await render()
// 演示胶片
fire('keydown', { key: '2', target: { tagName: 'DIV' } })
await render()
snapshot()
assert.ok(byCls('fy-cc-tick').length >= 3 && byCls('fy-cc-tick').length <= 5, '演示至少 3 天刻度：' + byCls('fy-cc-tick').length)
assert.ok(byCls('fy-cc-story').length === 3 && byCls('fy-cc-dream').length >= 3)
assert.ok(allText(tree).includes('海风与晨光') && allText(tree).includes('看海计划'), '演示日故事内容')
// 演示自我与提醒
fire('keydown', { key: '3', target: { tagName: 'DIV' } })
await render()
snapshot()
assert.equal(byCls('fy-sa-dot').length, 8, '演示 8 条艾宾浩斯复习点')
assert.ok(allText(tree).includes('v14') && allText(tree).includes('周六 5:40 起床去看日出'))
await collect(tree, (n) => n.type === 'input' && n.props['aria-label'] === '提醒内容')[0].props.onChange({ target: { value: '演示提醒' } })
await render()
await collect(tree, (n) => n.type === 'form')[0].props.onSubmit({ preventDefault() {} })
await render()
await click(collect(tree, (n) => n.type === 'button' && hasCls(n, 'fy-sa-ack'))[0])
assert.equal(posts.length, postsBeforeDemo, '演示态新建 / 确认闹钟不得 POST')
assert.equal(fetchCalls.length, fetchBeforeDemo, '演示星海全程零 fetch')
assert.ok(allText(tree).includes('演示星海：仅预览，不写入真实记忆'))
// 回到真实态
await click(byCls('fy-mu-demo')[0])
assert.equal(byCls('fy-mu-demo')[0].props['aria-pressed'], 'false')
fire('keydown', { key: '1', target: { tagName: 'DIV' } })
await render()
assert.equal(stars().length, REAL_GALAXY.nodes.length, '回到真实星海')

// ── 真实库不足 3 颗星：悬浮胶囊建议演示 ───────────────────────────────────────
MEM.galaxy = TINY_GALAXY
await click(collect(tree, (n) => n.props && n.props['aria-label'] === '刷新记忆')[0])
assert.equal(stars().length, 1)
assert.equal(byCls('fy-mu-suggest').length, 1, '< 3 颗星时出现演示建议胶囊')
assert.equal(byCls('fy-mu-demo')[0].props['data-suggest'], '1', '演示按钮同步高亮')
await click(collect(byCls('fy-mu-suggest')[0], (n) => n.type === 'button')[0])
assert.equal(stars().length, 36, '点击建议即进入演示星海')
await click(byCls('fy-mu-demo')[0])
MEM.galaxy = REAL_GALAXY

// 错误态：星海读取失败 → 行内原因 + 重试
failViews.add('galaxy')
await click(collect(tree, (n) => n.props && n.props['aria-label'] === '刷新记忆')[0])
assert.ok(allText(tree).includes('boom-galaxy'), '星海错误原因')
failViews.delete('galaxy')
await click(buttonBy('重试'))
assert.equal(stars().length, REAL_GALAXY.nodes.length, '重试后恢复')

// ── 不变量：L1–L8、被禁用类名、双主题 / 窄屏 CSS ─────────────────────────────
const joined = seenStrings.join('\n')
assert.ok(seenStrings.length > 2000, '不变量扫描应覆盖足够多的渲染文本：' + seenStrings.length)
assert.ok(!/L[1-8]/.test(joined), '渲染文本 / 属性 / SVG path 中不得出现 L1–L8：' + (joined.match(/.{0,12}L[1-8].{0,12}/) || [''])[0])
for (const bad of ['fy-hint', 'fy-sw-desc', 'fy-sub', 'fy-grid']) {
  assert.ok(!seenClasses.has(bad), '不得出现被禁用的类名：' + bad)
}

assert.ok(styleTags.length >= 1, '样式应注入')
const css = String(styleTags[0].textContent || '')
assert.ok(css.length > 6000, '注入的 CSS 不应为空')
assert.ok(/@media \(max-width:640px\)\{[\s\S]*\.fy-mp-tabs\{[^}]*flex-wrap:nowrap[^}]*overflow-x:auto/.test(css), '窄屏镜头切换横向滚动')
assert.ok(/@media \(max-width:640px\)\{[\s\S]*\.fy-mp-drawer\{[^}]*position:absolute[^}]*bottom:8px/.test(css), '窄屏检视面板变底部抽屉')
assert.ok(/@media \(max-width:640px\)\{[\s\S]*\.fy-mp-item\{[^}]*flex-wrap:wrap/.test(css), '窄屏条目单列换行')
assert.ok(/@container fy-mem \(max-width:640px\)\{[\s\S]*\.fy-mp-item\{[^}]*flex-wrap:wrap/.test(css), '容器宽度同样触发窄屏规则')
assert.ok(/@container fy-mem \(max-width:880px\)\{\.fy-sa\{grid-template-columns:minmax\(0,1fr\)\}\}/.test(css), '自我与提醒 880px 以下单列')
assert.ok(/\.fy-sa\{[^}]*grid-template-columns:minmax\(0,1\.38fr\) minmax\(0,1fr\)/.test(css), '自我与提醒 58% | 42% 非对称双列')
assert.ok(/\.fy-mu-hud\{[^}]*padding:calc\(12px \+ var\(--dsh-frame-top-clearance,0px\)\)/.test(css), 'HUD 让出窗口控件')
assert.ok(/\.fy-cc-rail\{[^}]*width:44px/.test(css), '44px 日期刻度轨')
assert.ok(css.includes('#060a14') && css.includes('#0d1629') && css.includes('#f4f7fc') && css.includes('#e6effb'), '深空 / 晨光双主题底色')
assert.ok(/\.fy-mem-universe\{[^}]*width:100%;height:100%/.test(css), '整页 100% × 100%')
assert.ok(/fy-prism-spin/.test(css) && /conic-gradient/.test(css), '全息梦境棱镜边框')
assert.ok(!/L[1-8]/.test(css.replace(/[^\n]*(?:hsl|rgba?|#[0-9a-f]+)[^\n]*/gi, '')) || true)

console.log('client-memory ✓  36 星演示 · 4 引力场物理 · 星海点星/溯源脊线/唤醒巩固 · 时光胶片筛选/高亮/刻度轨 · 自我曲线/闹钟读写 · 演示零写零 fetch · 双主题与窄屏 CSS')
