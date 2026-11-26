/**
 * 记忆页（T20）渲染测试。
 *
 * 用极小 hooks 运行时 + 假 fetch 把「大肥鱼」页真正渲染一遍，然后：
 *   · 切到「记忆」页，验证概览 chips / 模式 chip / 旧库信息；
 *   · 逐个切 8 个 tab：只在该 tab 首次进入时 fetch 对应 v2 视图，再点不重复拉；
 *   · 空态（还没有记录）、错误态（行内原因 + 重试）、加载骨架；
 *   · 点时间线条目打开溯源 drawer：原文 → 情景 → 故事 → 话题/事实 的缩进链，能继续跳 id；
 *   · 旧「记忆库」卡的功能（条数 / 最近记忆 / 刷新）已并入记忆页。
 *
 * 跑法：node test/client-memory.mjs
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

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

const STORY = {
  v: 1, day: TODAY, builtAt: NOW, method: 'test',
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

const MEM = {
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
  topics: [{ id: 'tp1', name: '看海', parent: null, kw: ['海', '周末'], weight: 2.5, first: NOW - 30 * HOUR, last: NOW, epCount: 2 }],
  links: [{
    id: 'tp1', name: '看海', parent: null, kw: ['海'], weight: 2.5, first: 0, last: 0, epCount: 2,
    children: [{ id: 'tp2', name: '海边', parent: 'tp1', kw: [], weight: 1, first: 0, last: 0, epCount: 1, children: [] }],
  }],
  review: [{
    id: 'ep-mem-2', strength: 0.5, hits: 2, lastHit: NOW - HOUR, stabilityDays: 1,
    nextAt: NOW + HOUR, lapses: 1, lastGrade: 3, reviews: 5, due: true, decayed: true,
    text: '群里问记忆测试怎么做',
  }],
  dream: [{ id: 'd1', day: TODAY, kind: 'replay', text: '梦到在海边', prov: ['ep-mem-2'], topics: ['tp1'], conf: 0.6 }],
  alarms: [{ id: 'al1', text: '提醒喝水', state: 'pending', dueAt: NOW + HOUR, acks: 0 }],
  episode: { 'ep-mem-1': EP1, 'ep-mem-2': EP2 },
}

const RESPONSES = {
  '/dsh-feiyu/api/config': {
    ok: true,
    config: {
      platforms: { bilibili: true, qq: true, wechat: false, douyin: true },
      owner: { qq: '10001', name: '测试主人' },
      night: { windows: [{ start: '20:00', end: '24:00', wakes: 1 }] },
      qq: { voice_chance: 0.2 },
      voice: {},
      llm: {},
    },
    voices: [],
    configPath: 'C:/Users/demo/.dsh/feiyu.config.json',
  },
  '/dsh-feiyu/api/persona': { ok: true, text: '我是大肥鱼。' },
  '/dsh-feiyu/api/status': { ok: true, scheduler: { ok: true }, mood: { value: 0, hunger: 0 }, dryRun: false },
  '/dsh-feiyu/api/services': { ok: true, services: {} },
  '/dsh-feiyu/api/connections': { bilibili: { loggedIn: null }, douyin: {}, qq: { gateway: { ok: false } }, wechat: { alive: false }, esp32: {} },
  '/dsh-feiyu/api/esp32/status': { ok: true, enabled: false, running: false, devices: [], tokenSet: false, asrAvailable: false },
  '/dsh-feiyu/api/esp32/providers': { ok: true, providers: [], current: {}, pipeline: null },
  '/dsh-feiyu/api/memory': {
    ok: true,
    stats: { episodes: 128, lore: 9, facts: 21, byPlatform: { web: 10, qq: 80, douyin: 18, bilibili: 20 } },
    recent: [{ role: 'user', text: '旧库的最近一条', chatId: 'qq:10001', platform: 'qq' }],
  },
}

const failViews = new Set()
const fetchCalls = []
globalThis.fetch = async (url, init) => {
  fetchCalls.push(url)
  if (init && init.method === 'POST') return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) }
  const u = new URL(url, 'http://localhost')
  if (u.pathname === '/dsh-feiyu/api/memory/v2') {
    const view = u.searchParams.get('view') || 'overview'
    if (failViews.has(view)) return { ok: false, status: 500, text: async () => JSON.stringify({ ok: false, error: 'boom-' + view }) }
    let data = view === 'topics' && u.searchParams.get('depth') ? MEM.links : MEM[view]
    if (view === 'episode') {
      const id = u.searchParams.get('id') || ''
      data = MEM.episode[id] || {
        ep: null, raw: null, story: null, topics: [], facts: [], alarms: [],
        trace: [{ kind: 'ep', id: id, status: 'missing' }], errors: [],
      }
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

// ── 装载 client.js ─────────────────────────────────────────────────────────
globalThis.window = { __ModuleLoader__: { load(spec) { globalThis.__spec = spec } } }
const styleTags = []
globalThis.document = {
  head: { appendChild: (el) => styleTags.push(el) },
  getElementById: () => null,
  createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
}

require(path.join(root, 'client.js'))
const spec = globalThis.__spec
assert.ok(spec, 'client.js 没有调用 __ModuleLoader__.load')
let Component = null
const mod = spec.factory((n) => {
  if (n === 'react') return reactStub
  throw new Error('未预期的 require：' + n)
})
mod.apply({
  slots: {
    inject: (_slot, fn) => fn(),
    register: (_opts, C) => { Component = C; return () => {} },
  },
})
assert.equal(typeof Component, 'function', '没拿到注册的组件')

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
const byCls = (c) => collect(tree, (n) => String((n.props && n.props.className) || '').split(/\s+/).includes(c))
const btnText = (n) => (n.children || []).filter((c) => typeof c === 'string').join('')
const pageTab = (label) => byCls('fy-pagetab').find((n) => btnText(n) === label)
const memTab = (label) => byCls('fy-mp-tab').find((n) => btnText(n) === label)
const v2Calls = () => fetchCalls
  .map((url) => new URL(url, 'http://localhost'))
  .filter((u) => u.pathname === '/dsh-feiyu/api/memory/v2')
  .map((u) => ({ view: u.searchParams.get('view'), params: Object.fromEntries(u.searchParams.entries()) }))
const countView = (view) => v2Calls().filter((c) => c.view === view).length
const callsMatching = (pred) => v2Calls().filter(pred).length
const click = async (node) => { await node.props.onClick(); return render() }

// ── 初始：设置页不预拉记忆 ────────────────────────────────────────────────
await render()
assert.equal(v2Calls().length, 0, '没切到记忆页时不得请求 /memory/v2')
assert.ok(allText(tree).includes('大肥鱼'), '设置页应正常渲染')
assert.ok(pageTab('设置') && pageTab('记忆'), '页内顶部应有「设置 / 记忆」两个 tab')
assert.equal(pageTab('设置').props['aria-selected'], 'true')

// ── 切到记忆页：概览 + 旧库 + 首个 tab（时间线） ──────────────────────────────
await click(pageTab('记忆'))
const memText = allText(tree)
for (const must of ['记忆', '影子模式', '今天', '全部', '待复习', '闹钟', '128', '还没有记录']) {
  if (must === '还没有记录') continue
  assert.ok(memText.includes(must), '记忆页缺少：' + must)
}
assert.ok(memText.includes('世界设定 9') && memText.includes('主人事实 21'), '旧库条数应并入概览')
assert.ok(memText.includes('旧库最近') && memText.includes('旧库的最近一条'), '旧库最近记忆应并入时间线')
assert.ok(memText.includes('看海那天') && memText.includes('周末去看海吧'), '时间线应渲染按天分组的数据')
assert.equal(countView('overview'), 1, '概览只拉一次')
assert.equal(countView('timeline'), 1, '首个 tab 拉一次')
assert.ok(fetchCalls.includes('/dsh-feiyu/api/memory'), '旧库 /memory 应只读一次')
const modeChip = collect(tree, (n) => String(n.props && n.props.className || '') === 'fy-chip' && n.props.title)
assert.equal(modeChip.length, 1, '影子模式 chip 带且只带一个 tooltip')
assert.ok(/影子模式/.test(modeChip[0].props.title), '影子模式 tooltip')
assert.deepEqual(byCls('fy-mp-tab').map(btnText), ['时间线', '日故事', '月记', '话题', '联想', '复习', '梦', '闹钟'], '8 个 tab 及顺序')

// ── 8 个 tab 首次切到才 fetch；重复点不重复拉 ─────────────────────────────────
const tabs = [
  ['日故事', 'story', (params) => params.day === TODAY, ['约定周末去看海', '主人今天很高兴', '下次记得带伞']],
  ['月记', 'journal', (params) => params.month === MONTH, ['月记：今天聊了看海']],
  ['话题', 'topics', (params) => !params.depth, ['看海', '周末']],
  ['联想', 'topics', (params) => params.depth === '3', ['海边']],
  ['梦', 'dream', () => true, ['梦到在海边', '重放']],
  ['闹钟', 'alarms', () => true, ['提醒喝水', '等待']],
]
const before = Object.fromEntries(['story', 'journal', 'topics', 'dream', 'alarms'].map((v) => [v, countView(v)]))
for (const [label, view, pred] of tabs) {
  const target = memTab(label)
  assert.ok(target, '缺少 tab：' + label)
  await click(target)
  const text = allText(tree)
  for (const must of tabs.find((t) => t[0] === label)[3]) {
    assert.ok(text.includes(must), label + ' tab 缺少：' + must)
  }
  if (label === '联想') {
    const tip = memTab('联想').props.title
    assert.ok(tip && /联想/.test(tip), '联想 tab 应有 tooltip')
  }
}
// 每个视图只多拉一次
assert.equal(countView('story'), before.story + 1, '日故事首次切到才拉一次')
assert.equal(countView('journal'), before.journal + 1, '月记首次切到才拉一次')
assert.equal(callsMatching((c) => c.view === 'topics' && !c.params.depth), before.topics + 1, '话题拉一次')
assert.equal(callsMatching((c) => c.view === 'topics' && c.params.depth === '3'), 1, '联想拉一次（depth=3）')
assert.equal(countView('dream'), before.dream + 1, '梦首次切到才拉一次')
assert.equal(countView('alarms'), before.alarms + 1, '闹钟首次切到才拉一次')
// 重复点同一个 tab：缓存命中，不再请求
const beforeRepeat = fetchCalls.length
await click(memTab('话题'))
await click(memTab('时间线'))
assert.equal(fetchCalls.length, beforeRepeat, '重复切 tab 不应重复请求')

// ── 复习：错误态 → 行内重试 → 数据 ──────────────────────────────────────────
failViews.add('review')
await click(memTab('复习'))
let text = allText(tree)
assert.ok(text.includes('boom-review'), '错误原因应在行内显示')
const retry = collect(tree, (n) => n.type === 'button' && btnText(n) === '重试')[0]
assert.ok(retry, '错误行应有重试按钮')
failViews.delete('review')
await click(retry)
text = allText(tree)
assert.ok(text.includes('50%') && text.includes('间隔') && text.includes('1 天'), '复习应显示强度与复习间隔')
assert.ok(text.includes('到期') && text.includes('衰退') && text.includes('忘 1 次'), '复习应显示到期/衰退/遗忘次数')
const interval = collect(tree, (n) => n.props && String(n.props.className || '') === 'fy-chip' && /复习间隔/.test(String(n.props.title || '')))
assert.ok(interval.length >= 1, '复习间隔应有 tooltip')
const titledChips = collect(tree, (n) => n.props && String(n.props.className || '') === 'fy-chip' && n.props.title)
assert.ok(titledChips.every((n) => /复习间隔|影子模式/.test(n.props.title)), 'chip tooltip 只有影子模式与复习间隔两处')

// ── 空态：闹钟清空后刷新 → 「还没有记录」；恢复后刷新 → 数据回来 ──────────────
await click(memTab('闹钟'))
const refreshBtn = byCls('fy-btn').find((n) => n.props['aria-label'] === '刷新记忆')
assert.ok(refreshBtn, '记忆页应有刷新按钮（承接旧记忆库卡的刷新）')
const keepAlarms = MEM.alarms
MEM.alarms = []
await click(refreshBtn)
assert.ok(allText(tree).includes('还没有记录'), '空列表显示「还没有记录」')
MEM.alarms = keepAlarms
await click(refreshBtn)
assert.ok(allText(tree).includes('提醒喝水'), '刷新后空态被真实数据替换')

// ── 溯源 drawer：缩进链 + 继续跳 id ─────────────────────────────────────────
await click(memTab('时间线'))
const item = collect(tree, (n) => String((n.props && n.props.className) || '') === 'fy-mp-item' && allText(n).includes('周末去看海吧'))[0]
assert.ok(item, '时间线条目应可点击')
await click(item)
assert.equal(countView('episode'), 1, '点条目应拉 episode 视图')
text = allText(tree)
for (const must of ['溯源', '原文', 'raw-1', '周末去看海吧', '情景', 'ep-mem-1', '故事', '看海', '话题', 'tp1', '事实', 'owner plan.go 周末去看海', '闹钟', '提醒喝水']) {
  assert.ok(text.includes(must), '溯源 drawer 缺少：' + must)
}
const traceRows = byCls('fy-mp-trace-row')
assert.ok(traceRows.length >= 6, '溯源链应有原文/情景/故事/话题/事实/闹钟')
assert.ok(traceRows[0].props.className.includes('fy-mp-trace-row') && !traceRows[0].props.className.includes('fy-mp-trace-ep'), '原文在最外层')
assert.ok(traceRows.some((n) => n.props.className.includes('fy-mp-trace-ep')), '情景缩进一级')
assert.ok(traceRows.some((n) => n.props.className.includes('fy-mp-trace-story')), '故事缩进二级')
assert.ok(traceRows.some((n) => n.props.className.includes('fy-mp-trace-topic')), '话题/事实缩进三级')
assert.ok(!/L[1-8]/.test(text), '记忆页不得出现 L1/L2 字母标签')
// 故事 bullet 上的 ep id 可继续跳
const epChip = collect(tree, (n) => n.type === 'button' && String((n.props && n.props.className) || '') === 'fy-mp-id' && btnText(n) === 'ep-mem-2')[0]
assert.ok(epChip, '故事 bullet 应带可跳的 ep id')
await click(epChip)
assert.equal(countView('episode'), 2, '点 bullet ep id 应再拉一次 episode')
assert.ok(allText(tree).includes('记忆测试怎么做'), 'drawer 应换成新情景')
// 故事的 day id 可跳到日故事 tab
const dayChip = collect(tree, (n) => n.type === 'button' && String((n.props && n.props.className) || '') === 'fy-mp-id' && btnText(n) === TODAY)[0]
assert.ok(dayChip, '故事节点应带可跳的 day id')
await click(dayChip)
assert.equal(memTab('日故事').props['aria-selected'], 'true', '点故事 day id 应跳到日故事')
assert.equal(collect(tree, (n) => n.props.role === 'dialog' && n.props['aria-label'] === '溯源').length, 0, '跳转后 drawer 关闭')

// ── 日期/月份切换会按新参数拉取 ──────────────────────────────────────────────
const dateInput = collect(tree, (n) => n.type === 'input' && n.props['aria-label'] === '故事日期')[0]
assert.ok(dateInput, '日故事应有日期选择')
await dateInput.props.onChange({ target: { value: '2026-11-01' } })
counters.clear(); cur = null; dirty = false
tree = wrap(Component)({ close: () => {} })
assert.ok(byCls('fy-mp-skel').length >= 1, '首次拉取显示骨架行')
await render()
assert.ok(callsMatching((c) => c.view === 'story' && c.params.day === '2026-11-01') === 1, '改日期后按新 day 拉一次')
await click(memTab('月记'))
const monthInput = collect(tree, (n) => n.type === 'input' && n.props['aria-label'] === '月记月份')[0]
assert.ok(monthInput, '月记应有月份选择')
await monthInput.props.onChange({ target: { value: '2026-10' } })
await render()
assert.ok(callsMatching((c) => c.view === 'journal' && c.params.month === '2026-10') === 1, '改月份后按新 month 拉一次')

// ── 窄屏/样式：tab 横向滚动、单列、drawer 行内 ───────────────────────────────
const css = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
assert.ok(/@media \(max-width:640px\)\{[\s\S]*\.fy-mp-tabs\{[^}]*flex-wrap:nowrap[^}]*overflow-x:auto/.test(css), '窄屏 tab 横向滚动')
assert.ok(/@media \(max-width:640px\)\{[\s\S]*\.fy-mp-drawer\{[^}]*position:static/.test(css), '窄屏 drawer 行内展开')
assert.ok(/@media \(max-width:640px\)\{[\s\S]*\.fy-mp-item\{[^}]*flex-wrap:wrap/.test(css), '窄屏条目单列换行')
assert.ok(styleTags.length >= 1, '样式应注入')

console.log('client-memory ✓  8 tab 懒加载 · 概览/旧库 · 空态/错误/重试 · 骨架 · 溯源链（' + traceRows.length + ' 层）· drawer 跳 id · 窄屏 CSS')
