/**
 * 栖境（Living Sanctuary / feiyu-world）全场景渲染与交互测试。
 *
 * 覆盖：
 *   1. 活体首屏：根节点 .fy-stage.fy-world、功能带、五颗通道卫星（顺序固定）、水晶舱、陪伴坞、两翼玻璃舱，禁用类名为零；
 *   2. 实时互动：摸头 / 喂食 / 戳戳 / 夸夸 / 哄睡 / 悄悄话 / 表情衣橱均走 POST /interact，请求体字段正确；
 *      互动回包驱动舱内表情 + 台词气泡，4 秒保持后回到由心情推导的表情；
 *   3. SSE：hello → LIVE、interact 帧生效且同 id 去重、onerror → 重连态；
 *   4. 演示态零写守卫：切入演示后真发 / 平台开关 / 互动 / 派活 / 医生快修 / 日报，全部零 POST，且弹出「演示态：不写入真实配置」；
 *   5. 快捷键：Ctrl+K / 1–5 / E / F / "/" / Esc 分层关闭；可编辑目标内全部忽略；
 *   6. 通道抽屉（ESP32 延迟瀑布、Doctor 快修 POST /doctor/fix）与手账抽屉（四个标签）；
 *   7. 日月星盘键盘预览与回归；记忆星海卡通过 layout.selectPanel 跳转；
 *   8. /world 失败的降级横幅、reduced-motion / 无 Canvas 2D 的安全回退；
 *   9. 纯函数与画布引擎（无 DOM 也能跑一帧）：21 表情、guardStageDemo、deriveStageModel、stageSimulateInteract 不改输入。
 *
 * 跑法：node test/client-stage.mjs
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientPath = process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js')

// ── 夹具工厂 ───────────────────────────────────────────────────────────────
const NOW = Date.now()
const EMOTIONS = ['angry', 'confident', 'confused', 'cool', 'crying', 'delicious', 'embarrassed', 'funny', 'happy', 'kissy', 'laughing', 'loving', 'neutral', 'relaxed', 'sad', 'shocked', 'silly', 'sleepy', 'surprised', 'thinking', 'winking']

function makeWorld(over = {}) {
  const base = {
    ok: true,
    at: NOW,
    mood: { value: 78, hunger: 22, updatedAt: NOW - 60_000, emotion: 'happy' },
    clock: {
      nowMs: NOW, hour: 14, minute: 5, phaseKey: 'afternoon', phaseLabel: '午后',
      hungryHours: [11, 12, 17, 18],
      windows: [{ start: '20:00', end: '24:00', wakes: 2 }],
      nextWake: { atMs: NOW + 3600_000, atText: '20:40', action: '夜间巡游', window: '20:00–24:00' },
      reviewAt: '23:00', dreamAt: '04:30', schedulerOk: true,
    },
    focus: { activity: 'bilibili', label: '刷B站', remainMin: 18, min: 30, note: '追一部深海科普', expired: false, setAgoMin: 12 },
    self: {
      owner: '船长', self: '我是大肥鱼', narrative: '最近我慢慢学会了记住你的喜好。',
      meta: { version: 14, updatedAt: NOW - 3600_000 },
      history: [{ version: 14, section: 'narrative', at: NOW - 3600_000, reason: '夜间复盘' }],
      wins: [{ text: '提前三天提醒了水族馆预约' }],
    },
    diary: {
      latestStory: { day: '2026-12-09', title: '海风与咖啡', threads: [{ id: 't1', title: '周末水族馆', bullets: [{ text: '约在周六上午' }] }] },
      latestDreams: [{ id: 'd1', kind: 'replay', text: '梦见自己变成一盏会游泳的水母灯', at: NOW - 40_000_000 }],
      dreamProse: '# 水母灯\n\n昨夜我漂在**很安静的蓝色**里。',
      recentJournal: [{ day: '2026-12-09', text: '海风三级，适合散步。', rev: 1 }],
    },
    channels: [
      { id: 'bilibili', enabled: true, state: 'ok', summary: '已登录 · 深海大肥鱼' },
      { id: 'douyin', enabled: true, state: 'warn', summary: '登录态待续签' },
      { id: 'qq', enabled: true, state: 'ok', summary: '网关在线' },
      { id: 'wechat', enabled: false, state: 'off', summary: '未开启' },
      { id: 'esp32', enabled: true, state: 'ok', summary: '1 台设备在线' },
    ],
    platforms: { bilibili: true, douyin: true, qq: true, wechat: false, esp32: true },
    services: { qq: { running: true, pid: 1001 } },
    qqQr: null,
    esp32: {
      enabled: true, running: true, tokenSet: true, asrAvailable: true, otaUrl: 'http://192.0.2.10:8765/xiaozhi/ota/',
      devices: [{ deviceId: 'aa:bb:cc', state: 'listening', lastSeenAt: NOW - 2000 }],
      latency: { vadMs: 95, asrMs: 280, llmFirstMs: 420, ttsFirstMs: 165, totalMs: 960 },
      recent: [
        { role: 'user', text: '你好小智', at: NOW - 60_000 },
        { role: 'assistant', text: '我在深海听着呢', at: NOW - 58_000 },
      ],
      lastError: null,
    },
    doctor: { counts: { blocker: 0, warn: 0, info: 0 }, entries: [], fixable: [] },
    stats: { commentsToday: 7, sharesToday: 1, sharesMax: 3, dryRun: true, singEnabled: true, memoryTotal: 210, memoryToday: 6, memoryDue: 3, alarmsPending: 1 },
    emotions: EMOTIONS,
    activityFeed: [
      { id: 'f1', channel: 'bilibili', title: '点赞了一条弹幕', text: '深海科普', at: NOW - 120_000 },
      { id: 'f2', channel: 'sanctuary', title: '被摸了头', text: '', at: NOW - 30_000 },
    ],
  }
  return Object.assign(base, over)
}

const DOCTOR_WORLD = {
  counts: { blocker: 1, warn: 0, info: 0 },
  entries: [{ id: 'channel.qq.down', severity: 'blocker', title: 'QQ 通道未运行', detail: '需重启', fix: { kind: 'auto', label: '一键修复' } }],
  fixable: ['channel.qq.down'],
}

let fixtures = {}
function resetFixtures() {
  fixtures = {
    '/dsh-feiyu/api/world': { status: 200, body: makeWorld() },
    '/dsh-feiyu/api/config': { status: 200, body: { ok: true, config: { freedom: { enabled: true }, guard: { dryRun: true } } } },
    '/dsh-feiyu/api/qq/qrcode': { status: 200, body: { ok: true, exists: false } },
  }
}
resetFixtures()

const fetchLog = []
const postCalls = []
let eventSeq = 0

function interactReply(body) {
  eventSeq += 1
  const emo = body.action === 'emotion' ? body.emotion : ({ pet: 'loving', feed: 'delicious', poke: 'surprised', praise: 'happy', goodnight: 'sleepy', whisper: 'kissy' }[body.action] || 'neutral')
  return {
    ok: true, action: body.action, at: Date.now(), mood: { value: 80, hunger: 20 }, focus: null, emotion: emo,
    reply: '回应：' + body.action, fx: body.action === 'feed' ? 'crumbs' : 'hearts', delta: { mood: 2, hunger: body.action === 'feed' ? -8 : 0 },
    event: { id: 'ev-' + eventSeq, channel: 'sanctuary', title: body.action, text: '', at: Date.now() },
  }
}

globalThis.fetch = async (url, init) => {
  const method = String((init && init.method) || 'GET').toUpperCase()
  let parsedBody = null
  if (init && typeof init.body === 'string' && init.body) {
    try { parsedBody = JSON.parse(init.body) } catch { parsedBody = init.body }
  }
  fetchLog.push({ url, method, body: parsedBody })
  const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) })
  if (method === 'POST') {
    postCalls.push({ url, method, body: parsedBody })
    if (url === '/dsh-feiyu/api/interact') return reply(200, interactReply(parsedBody || {}))
    if (url === '/dsh-feiyu/api/doctor/fix') return reply(200, { ok: true, verified: true, id: parsedBody && parsedBody.id })
    if (url === '/dsh-feiyu/api/report') return reply(200, { ok: true, markdown: '# 今日日报\n\n- 评论 7 条' })
    if (url === '/dsh-feiyu/api/review') return reply(200, { ok: true, text: '今天过得不错' })
    if (url === '/dsh-feiyu/api/esp32/selfcheck') return reply(200, { ok: true, checks: [{ name: 'ws', ok: true }] })
    return reply(200, { ok: true })
  }
  const u = new URL(url, 'http://localhost')
  const entry = fixtures[u.pathname]
  if (!entry) return reply(404, { ok: false, error: 'no fixture: ' + url })
  return reply(entry.status || 200, entry.body)
}

// ── 组件级分槽极小 React 运行时（多子组件绝不串槽）──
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
    const flat = []
    for (const c of children.flat(Infinity)) flat.push(c)
    const merged = Object.assign({}, props || {})
    if (flat.length) merged.children = flat.length === 1 ? flat[0] : flat
    if (typeof type === 'function') return wrap(type)(merged)
    return { type, props: merged, children: flat }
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
    slots.set(key, { deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined })
  },
  useCallback(fn, deps) {
    const key = slotKey()
    const prev = slots.get(key)
    if (!prev || depsChanged(prev, deps)) slots.set(key, { deps, fn })
    return slots.get(key).fn
  },
  useRef(v) {
    const key = slotKey()
    if (!slots.has(key)) slots.set(key, { current: v })
    return slots.get(key)
  },
}

// ── 模拟浏览器窗口/文档桩（刻意不提供 EventSource / ResizeObserver / rAF：验证全部有守卫）──
const winListeners = new Map()
function dispatchWinKey(evt) {
  const list = (winListeners.get('keydown') || []).slice()
  const e = Object.assign({
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true },
    stopPropagation() {},
  }, evt)
  for (const fn of list) fn(e)
  return e
}

const styleTags = []
globalThis.window = {
  __ModuleLoader__: { load(spec) { globalThis.__stageSpec = spec } },
  addEventListener(type, fn) {
    if (!winListeners.has(type)) winListeners.set(type, [])
    winListeners.get(type).push(fn)
  },
  removeEventListener(type, fn) {
    const list = winListeners.get(type)
    if (!list) return
    const i = list.indexOf(fn)
    if (i >= 0) list.splice(i, 1)
  },
}
globalThis.document = {
  head: { appendChild: (el) => styleTags.push(el) },
  getElementById: () => null,
  createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
}

// ── 装载 client.js 并取出页面组件 ─────────────────────────────────────────
require(clientPath)
const spec = globalThis.__stageSpec
assert.ok(spec, 'client.js 没有调用 window.__ModuleLoader__.load')
const mod = spec.factory((n) => {
  if (n === 'react') return reactStub
  throw new Error('未预期的 require：' + n)
})
const T = mod.__test
for (const name of ['LivingStagePage', 'StageSection', 'WorldSection', 'STAGE_DEMO_SNAPSHOT', 'guardStageDemo', 'STAGE_CHANNELS', 'STAGE_EMOTIONS', 'emotionPalette']) {
  assert.ok(T[name] !== undefined, '应导出 __test.' + name)
}
assert.equal(typeof T.StageSection, 'function', '应导出 __test.StageSection')
assert.equal(T.WorldSection, T.StageSection, 'WorldSection 应是 StageSection 的别名')

const registered = []
const selected = []
mod.apply({
  slots: {
    inject: (_slot, fn) => fn(),
    register: (opts, C) => { registered.push({ spec: opts, Component: C }); return () => {} },
  },
  layout: { selectPanel: (id) => selected.push(id) },
  get(name) { return this[name] },
})
const worldMain = registered.find((r) => r.spec.name === 'main' && r.spec.key === 'feiyu-world')
assert.ok(worldMain && typeof worldMain.Component === 'function', 'apply(ctx) 应在 main 槽位注册 key=feiyu-world 的世界页')
const StageComponent = T.StageSection

// ── 树查询与渲染辅助 ───────────────────────────────────────────────────────
const flush = () => new Promise((r) => setTimeout(r, 0))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let tree = null

function unmount() {
  for (const slot of slots.values()) {
    if (slot && typeof slot.cleanup === 'function') {
      try { slot.cleanup() } catch {}
    }
  }
  slots.clear()
  counters.clear()
  winListeners.clear()
  cur = null
  dirty = false
}

async function render() {
  for (let pass = 0; pass < 30; pass++) {
    counters.clear()
    cur = null
    dirty = false
    tree = wrap(StageComponent)({})
    await flush()
    await flush()
    if (!dirty) break
  }
  return tree
}

async function mountStage() {
  unmount()
  return render()
}

const collect = (node, predicate, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && predicate(node)) acc.push(node)
  for (const k of node.children || []) collect(k, predicate, acc)
  return acc
}
const hasCls = (node, c) => String((node && node.props && node.props.className) || '').split(/\s+/).includes(c)
const byCls = (c, rootNode = tree) => collect(rootNode, (n) => hasCls(n, c))
const byAttr = (k, v, rootNode = tree) => collect(rootNode, (n) => n.props[k] === v)
const allText = (node) => {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  return (node.children || []).map(allText).join(' ')
}
const click = async (node, evt) => {
  assert.ok(node && node.props && typeof node.props.onClick === 'function', '目标节点缺少可点击 onClick')
  await node.props.onClick(evt)
  await flush()
  return render()
}
const findBtnByText = (label, rootNode = tree) => collect(rootNode, (n) =>
  n.type === 'button' && allText(n).replace(/\s+/g, ' ').trim() === label
)[0]
const dockPill = (kind) => byAttr('data-dock-action', kind)[0]
const dockUtil = (act) => byAttr('data-act', act).find((n) => hasCls(n, 'fy-dk-util'))
const key = async (k, extra = {}) => {
  const e = dispatchWinKey(Object.assign({ key: k, target: { tagName: 'DIV' } }, extra))
  await flush()
  await render()
  return e
}
const lastPost = (urlPart) => [...postCalls].reverse().find((c) => c.url.includes(urlPart))

// ============================================================================
// Test 1: 活体首屏
// ============================================================================
await mountStage()
assert.ok(tree && tree.type === 'div' && hasCls(tree, 'fy-stage') && hasCls(tree, 'fy-world'), 'Test 1: 根节点应为 div.fy-stage.fy-world')
assert.equal(tree.props['data-demo'], 'false', 'Test 1: 初始应为非演示态')
assert.equal(tree.props['data-zen'], 'false', 'Test 1: 初始不在禅模式')
assert.ok(fetchLog.some((c) => c.url === '/dsh-feiyu/api/world' && c.method === 'GET'), 'Test 1: 应请求聚合接口 GET /world')
assert.equal(byCls('fy-world-canvas').length, 1, 'Test 1: 应渲染全幅水面画布')
assert.equal(byCls('fy-ribbon').length, 1, 'Test 1: 应渲染顶部功能带')
assert.equal(byCls('fy-vessel').length, 1, 'Test 1: 应渲染中央水晶舱')
assert.equal(byCls('fy-arc').length, 1, 'Test 1: 应渲染通道遥测弧')
assert.deepEqual(byCls('fy-sat').map((n) => n.props['data-stage-ch']), ['bilibili', 'douyin', 'qq', 'wechat', 'esp32'], 'Test 1: 五颗卫星顺序应为 bilibili / douyin / qq / wechat / esp32')
assert.equal(byAttr('data-stage-ch', 'wechat')[0].props['data-enabled'], 'false', 'Test 1: 未开启的通道卫星应标记 data-enabled=false')
assert.deepEqual(byCls('fy-dk-pill').map((n) => n.props['data-dock-action']), ['pet', 'feed', 'poke', 'praise', 'goodnight'], 'Test 1: 陪伴坞应有五个互动药丸')
assert.equal(byCls('fy-dock').length, 1, 'Test 1: 应渲染陪伴坞')
assert.equal(byCls('fy-wing-left').length, 1, 'Test 1: 应渲染左翼')
assert.equal(byCls('fy-wing-right').length, 1, 'Test 1: 应渲染右翼')
for (const pod of ['dial', 'focus', 'diary', 'feed', 'voice', 'galaxy']) {
  assert.equal(byAttr('data-pod', pod).length, 1, 'Test 1: 应渲染玻璃舱 ' + pod)
}
assert.equal(byCls('fy-wf-wrap').length, 1, 'Test 1: 右翼语音舱应含延迟瀑布')
const vessel = byCls('fy-vessel')[0]
assert.equal(vessel.props['data-emotion'], 'happy', 'Test 1: 舱内表情应由心情推导（happy）')
assert.equal(vessel.props['data-gif'], '0', 'Test 1: 无 Image 构造的环境应回退锦鲤灵体而非 GIF')
assert.equal(byCls('fy-koi-spirit', vessel).length, 1, 'Test 1: 应渲染锦鲤灵体回退')
const liveText = allText(tree)
for (const must of ['大肥鱼', '78', '22%', '演练', '真发', '刷B站', '世界动态', '点赞了一条弹幕', '进入记忆星海', '20:40', '21 表情', '派活', '手账']) {
  assert.ok(liveText.includes(must), 'Test 1: 页面缺少关键内容：' + must)
}
assert.ok(byCls('fy-rb-live')[0].props['data-link'] === 'poll', 'Test 1: 无 EventSource 时应降级为轮询态')
assert.equal(byCls('fy-speech').length, 1, 'Test 1: 应预留台词气泡位')
assert.ok(!/fy-hint|fy-sw-desc|fy-sub|fy-grid/.test(JSON.stringify(tree)), 'Test 1: 不得出现禁用类名')

// ============================================================================
// Test 2: 实时互动（POST /interact）+ 表情保持
// ============================================================================
postCalls.length = 0
await click(dockPill('pet'))
let p = lastPost('/interact')
assert.ok(p, 'Test 2: 摸头应 POST /dsh-feiyu/api/interact')
assert.equal(p.body.action, 'pet', 'Test 2: 摸头 action=pet')
assert.equal(byCls('fy-vessel')[0].props['data-emotion'], 'loving', 'Test 2: 互动回包的表情应立即驱动舱内表情')
assert.equal(tree.props['data-emotion'], 'loving', 'Test 2: 根节点 data-emotion 同步')
const speech = byCls('fy-speech')[0]
assert.ok(speech.props.role === 'status' && allText(speech).includes('回应：pet'), 'Test 2: 应显示互动回包台词气泡')
assert.ok(allText(byCls('fy-speech-delta')[0]).includes('+2'), 'Test 2: 台词气泡应显示心情增量')

postCalls.length = 0
for (const kind of ['feed', 'poke', 'praise', 'goodnight']) {
  await click(dockPill(kind))
  p = lastPost('/interact')
  assert.ok(p && p.body.action === kind, 'Test 2: ' + kind + ' 应 POST /interact action=' + kind)
}
assert.equal(postCalls.filter((c) => c.url.endsWith('/interact')).length, 4, 'Test 2: 四次互动应恰好四次 POST')

// 悄悄话：回车发送，输入框被清空，空文本不发
postCalls.length = 0
const whisperInput = byCls('fy-dk-input')[0]
const target = { value: '  你好呀  ' }
await whisperInput.props.onKeyDown({ key: 'Enter', target, preventDefault() {}, isComposing: false, keyCode: 13 })
await flush()
await render()
p = lastPost('/interact')
assert.ok(p && p.body.action === 'whisper' && p.body.text === '你好呀', 'Test 2: 悄悄话应 POST {action:whisper,text} 且去掉首尾空白')
assert.equal(target.value, '', 'Test 2: 发送后输入框应清空')
postCalls.length = 0
await whisperInput.props.onKeyDown({ key: 'Enter', target: { value: '   ' }, preventDefault() {}, isComposing: false, keyCode: 13 })
await whisperInput.props.onKeyDown({ key: 'Enter', target: { value: '拼音中' }, preventDefault() {}, isComposing: true, keyCode: 229 })
assert.equal(postCalls.length, 0, 'Test 2: 空白文本与输入法组合态不应发送')

// 表情衣橱：21 格，点击 → POST {action:emotion}
await click(dockUtil('wardrobe'))
const ward = byAttr('data-popover', 'wardrobe')[0]
assert.ok(ward, 'Test 2: 点击「21 表情」应打开衣橱')
const cells = byCls('fy-ward-cell', ward)
assert.equal(cells.length, 21, 'Test 2: 衣橱应展示 21 个表情格')
assert.deepEqual(cells.map((c) => c.props['data-emotion']).sort(), [...EMOTIONS].sort(), 'Test 2: 21 个表情 key 应与后端一致')
postCalls.length = 0
await click(cells.find((c) => c.props['data-emotion'] === 'sad'))
p = lastPost('/interact')
assert.ok(p && p.body.action === 'emotion' && p.body.emotion === 'sad', 'Test 2: 选择表情应 POST {action:emotion,emotion:sad}')
assert.equal(byCls('fy-vessel')[0].props['data-emotion'], 'sad', 'Test 2: 选中的表情应立即上舱')

// 保持态：4 秒后回到心情推导的表情
await sleep(4300)
await render()
assert.equal(byCls('fy-vessel')[0].props['data-emotion'], 'happy', 'Test 2: 4 秒保持结束后应回到心情推导的表情（happy）')

// ============================================================================
// Test 3: SSE（hello / interact 去重 / onerror）
// ============================================================================
const esInstances = []
class FakeEventSource {
  constructor(url) { this.url = url; this.listeners = {}; this.closed = false; esInstances.push(this) }
  addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn) }
  close() { this.closed = true }
  emit(type, data) { for (const fn of this.listeners[type] || []) fn({ data: JSON.stringify(data) }) }
}
globalThis.EventSource = FakeEventSource
await mountStage()
assert.equal(esInstances.length, 1, 'Test 3: 应打开一条 EventSource')
assert.equal(esInstances[0].url, '/dsh-feiyu/api/stream', 'Test 3: SSE 地址应为 /dsh-feiyu/api/stream')
esInstances[0].emit('hello', { mood: { value: 90, hunger: 10 } })
await flush()
await render()
assert.equal(byCls('fy-rb-live')[0].props['data-link'], 'live', 'Test 3: hello 之后应为 LIVE')
assert.ok(allText(byCls('fy-ribbon')[0]).includes('LIVE'), 'Test 3: 功能带应显示 LIVE')

const remoteFrame = { ok: true, action: 'pet', at: Date.now(), mood: { value: 81, hunger: 20 }, emotion: 'laughing', reply: '远程摸头！', fx: 'hearts', delta: { mood: 1, hunger: 0 }, event: { id: 'ev-remote-1', channel: 'esp32', title: '远程摸头', text: '', at: Date.now() } }
esInstances[0].emit('interact', remoteFrame)
await flush()
await render()
const sp1 = byCls('fy-speech')[0].props['data-speech-id']
assert.ok(allText(byCls('fy-speech')[0]).includes('远程摸头！'), 'Test 3: SSE interact 帧应驱动台词气泡')
assert.equal(byCls('fy-vessel')[0].props['data-emotion'], 'laughing', 'Test 3: SSE interact 帧应驱动舱内表情')
esInstances[0].emit('interact', remoteFrame)
await flush()
await render()
assert.equal(byCls('fy-speech')[0].props['data-speech-id'], sp1, 'Test 3: 同一事件 id 的重复帧应被去重')

esInstances[0].onerror()
await flush()
await render()
assert.equal(esInstances[0].closed, true, 'Test 3: onerror 应关闭旧连接')
assert.equal(byCls('fy-rb-live')[0].props['data-link'], 'retry', 'Test 3: 断线后应显示重连态')
unmount()
assert.equal(esInstances[0].closed, true, 'Test 3: 卸载后连接保持关闭')
delete globalThis.EventSource

// ============================================================================
// Test 4: 演示态零写守卫
// ============================================================================
resetFixtures()
fixtures['/dsh-feiyu/api/world'].body = makeWorld({ doctor: DOCTOR_WORLD })
await mountStage()
postCalls.length = 0
const demoBtn = byCls('fy-rb-demo')[0]
assert.ok(demoBtn, 'Test 4: 功能带应有「演示」切换')
await click(demoBtn)
assert.equal(tree.props['data-demo'], 'true', 'Test 4: 切入演示后根节点 data-demo=true')
assert.equal(byCls('fy-rb-live')[0].props['data-link'], 'demo', 'Test 4: 演示态链路徽标应为演示')
assert.ok(allText(tree).includes('演示态：不写入真实配置') || byCls('fy-stage-notice').length === 1, 'Test 4: 切入演示应有提示')

await click(collect(tree, (n) => hasCls(n, 'fy-seg-opt') && allText(n).trim() === '真发')[0])
await click(byAttr('data-stage-ch', 'qq')[0])
const qqDrawer = byAttr('data-drawer', 'channel')[0]
assert.ok(qqDrawer && qqDrawer.props['data-channel'] === 'qq', 'Test 4: 点击卫星应打开该通道抽屉')
await click(byCls('fy-switch', byAttr('data-drawer', 'channel')[0])[0])
await click(byAttr('data-stage-ch', 'esp32')[0])
const selfcheck = byAttr('data-act', 'esp32-selfcheck', byAttr('data-drawer', 'channel')[0])[0]
assert.ok(selfcheck, 'Test 4: ESP32 抽屉应有自检按钮')
await click(selfcheck)
await click(dockPill('pet'))
await click(dockPill('feed'))
await click(dockUtil('work'))
for (const act of ['bili-watch', 'douyin-watch', 'voice-test']) {
  const item = byAttr('data-act', act).find((n) => hasCls(n, 'fy-work-item'))
  assert.ok(item, 'Test 4: 派活浮层应有 ' + act)
  await click(item)
}
await click(byCls('fy-switch', byCls('fy-work')[0])[0])
await click(byCls('is-alert')[0])
const demoFix = byCls('fy-doc-fix')[0]
if (demoFix) await click(demoFix)
await click(dockUtil('reader'))
await click(byAttr('data-tab-id', 'report')[0])
await click(byAttr('data-act', 'report').find((n) => n.type === 'button'))
assert.equal(postCalls.length, 0, 'Test 4: 演示态下全部写操作（含互动）必须零 POST 调用')
assert.equal(tree.props['data-demo'], 'true', 'Test 4: 演示标识应保持')
assert.ok(allText(tree).includes('演示'), 'Test 4: 页面应持续标注演示')

// 演示态零写：直接断言守卫函数
const guarded = await T.guardStageDemo(true, async () => { throw new Error('不应被执行') })
assert.equal(guarded.ok, false, 'Test 4: guardStageDemo(demo=true) 必须拦截')
assert.equal(guarded.blocked, true, 'Test 4: 拦截结果应标记 blocked')
assert.equal(guarded.message, '演示态：不写入真实配置', 'Test 4: 拦截提示文案')
assert.deepEqual(await T.guardStageDemo(false, async () => ({ ok: true, n: 1 })), { ok: true, n: 1 }, 'Test 4: 非演示态应透传')

// 手工触发一次被拦截的动作，应展示演示提示条
await click(collect(tree, (n) => hasCls(n, 'fy-seg-opt') && allText(n).trim() === '演练')[0])
assert.equal(postCalls.length, 0, 'Test 4: 演练切换在演示态下同样零 POST')
assert.ok(byCls('fy-stage-notice').length === 1 && allText(byCls('fy-stage-notice')[0]).includes('演示态：不写入真实配置'), 'Test 4: 被拦截的写操作应弹出「演示态：不写入真实配置」')

await click(byCls('fy-rb-demo')[0])
assert.equal(tree.props['data-demo'], 'false', 'Test 4: 再次点击应回到真实态')

// ============================================================================
// Test 5: 快捷键
// ============================================================================
resetFixtures()
await mountStage()
postCalls.length = 0
await key('1')
assert.equal((lastPost('/interact') || { body: {} }).body.action, 'pet', 'Test 5: 按 1 → 摸头')
await key('2')
assert.equal(lastPost('/interact').body.action, 'feed', 'Test 5: 按 2 → 喂食')
await key('3')
assert.equal(lastPost('/interact').body.action, 'poke', 'Test 5: 按 3 → 戳戳')
await key('4')
assert.equal(lastPost('/interact').body.action, 'praise', 'Test 5: 按 4 → 夸夸')
await key('5')
assert.equal(lastPost('/interact').body.action, 'goodnight', 'Test 5: 按 5 → 哄睡')

const before = postCalls.length
await key('1', { target: { tagName: 'INPUT' } })
await key('f', { target: { tagName: 'TEXTAREA' } })
await key('e', { target: { tagName: 'DIV', isContentEditable: true } })
assert.equal(postCalls.length, before, 'Test 5: 可编辑目标内按数字不应触发互动')
assert.equal(tree.props['data-zen'], 'false', 'Test 5: 输入框内按 F 不应切禅模式')
assert.equal(byAttr('data-popover', 'wardrobe').length, 0, 'Test 5: 输入框内按 E 不应打开衣橱')
await key('1', { ctrlKey: true })
assert.equal(postCalls.length, before, 'Test 5: 带修饰键的数字不触发互动')

await key('f')
assert.equal(tree.props['data-zen'], 'true', 'Test 5: 按 F 进入禅模式')
assert.ok(hasCls(tree, 'is-zen'), 'Test 5: 禅模式根节点应带 is-zen')

await key('e')
assert.equal(byAttr('data-popover', 'wardrobe').length, 1, 'Test 5: 按 E 打开衣橱')

await key('k', { ctrlKey: true })
assert.equal(byCls('fy-cmd-box').length, 1, 'Test 5: Ctrl+K 应打开命令舱')
await key('Escape')
assert.equal(byCls('fy-cmd-box').length, 0, 'Test 5: 首次 Esc 先关命令舱')
assert.equal(byAttr('data-popover', 'wardrobe').length, 1, 'Test 5: 关命令舱时衣橱保持')
await key('Escape')
assert.equal(byAttr('data-popover', 'wardrobe').length, 0, 'Test 5: 第二次 Esc 关衣橱')
assert.equal(tree.props['data-zen'], 'true', 'Test 5: 关衣橱时仍在禅模式')
await click(byAttr('data-stage-ch', 'bilibili')[0])
assert.equal(byAttr('data-drawer', 'channel').length, 1, 'Test 5: 点击卫星打开通道抽屉')
await key('Escape')
assert.equal(byAttr('data-drawer', 'channel').length, 0, 'Test 5: 第三次 Esc 关抽屉')
assert.equal(tree.props['data-zen'], 'true', 'Test 5: 关抽屉时仍在禅模式')
await key('Escape')
assert.equal(tree.props['data-zen'], 'false', 'Test 5: 最后一次 Esc 退出禅模式')

await key('/')
assert.ok(hasCls(tree, 'fy-world'), 'Test 5: 按 / 在无 DOM 环境下安全无异常')
assert.equal(winListeners.get('keydown').length, 1, 'Test 5: 只应挂一个 keydown 监听')
unmount()
assert.equal((winListeners.get('keydown') || []).length, 0, 'Test 5: 卸载后应移除 keydown 监听')

// ============================================================================
// Test 6: 通道抽屉 / Doctor 快修 / 手账抽屉
// ============================================================================
resetFixtures()
fixtures['/dsh-feiyu/api/world'].body = makeWorld({ doctor: DOCTOR_WORLD })
await mountStage()
const alertBtn = byCls('is-alert')[0]
assert.ok(alertBtn && allText(alertBtn).includes('阻断 1'), 'Test 6: 功能带应有阻断告警按钮')
await click(alertBtn)
const docDrawer = byAttr('data-drawer', 'channel')[0]
assert.equal(docDrawer.props['data-channel'], 'doctor', 'Test 6: 告警按钮应原地打开医生抽屉')
assert.ok(allText(docDrawer).includes('QQ 通道未运行'), 'Test 6: 医生抽屉应展示阻断项')
postCalls.length = 0
await click(findBtnByText('一键修复', docDrawer))
const fixPost = lastPost('/doctor/fix')
assert.ok(fixPost, 'Test 6: 一键修复应 POST /dsh-feiyu/api/doctor/fix')
assert.deepEqual(fixPost.body, { id: 'channel.qq.down' }, 'Test 6: 修复请求体应只带 id')

await click(byAttr('data-stage-ch', 'esp32')[0])
const espDrawer = byAttr('data-drawer', 'channel')[0]
assert.equal(espDrawer.props['data-channel'], 'esp32', 'Test 6: 点击 ESP32 卫星应切换抽屉')
const espText = allText(espDrawer)
for (const must of ['VAD', 'ASR', 'LLM', 'TTS', '95ms', '280ms', '420ms', '165ms', '960ms', '你好小智', '我在深海听着呢', 'Token 已配置']) {
  assert.ok(espText.includes(must), 'Test 6: ESP32 抽屉缺少：' + must)
}
assert.equal(byCls('fy-drw-bubble', espDrawer).length, 2, 'Test 6: ESP32 抽屉应渲染最近 2 条对话')
postCalls.length = 0
await click(byAttr('data-act', 'esp32-selfcheck', espDrawer)[0])
assert.ok(lastPost('/esp32/selfcheck'), 'Test 6: ESP32 自检应 POST /esp32/selfcheck')

postCalls.length = 0
await click(byAttr('data-stage-ch', 'bilibili')[0])
const biliSwitch = byCls('fy-switch', byAttr('data-drawer', 'channel')[0])[0]
assert.ok(biliSwitch, 'Test 6: 通道抽屉应有热开关')
await click(biliSwitch)
const platPost = lastPost('/platforms')
assert.ok(platPost && platPost.body.key === 'bilibili' && platPost.body.on === false, 'Test 6: 热开关应 POST /platforms {key,on}')

await click(dockUtil('reader'))
const reader = byAttr('data-drawer', 'reader')[0]
assert.ok(reader, 'Test 6: 点击「手账」应打开手账抽屉')
assert.deepEqual(byCls('fy-rd-tab', reader).map((n) => n.props['data-tab-id']), ['self', 'report', 'review', 'dream'], 'Test 6: 手账应有四个标签')
assert.ok(allText(reader).includes('最近我慢慢学会了记住你的喜好'), 'Test 6: 自我画像标签应展示叙事')
await click(byAttr('data-tab-id', 'dream')[0])
const dreamText = allText(byAttr('data-drawer', 'reader')[0])
assert.ok(dreamText.includes('水母灯') && dreamText.includes('周末水族馆'), 'Test 6: 梦境标签应展示梦与故事线索')
await click(byAttr('data-tab-id', 'report')[0])
postCalls.length = 0
await click(byAttr('data-act', 'report').find((n) => n.type === 'button'))
assert.ok(lastPost('/report'), 'Test 6: 生成日报应 POST /report')
assert.ok(allText(byAttr('data-drawer', 'reader')[0]).includes('评论 7 条'), 'Test 6: 日报 Markdown 应渲染到抽屉')

// ============================================================================
// Test 7: 日月星盘 / 记忆星海跳转 / 专注切换
// ============================================================================
await mountStage()
const dial = collect(tree, (n) => n.type === 'svg' && n.props.role === 'slider')[0]
assert.ok(dial, 'Test 7: 星盘应暴露 slider 语义')
const nowVal = dial.props['aria-valuenow']
const pressed = []
const kev = (k) => ({ key: k, preventDefault() { pressed.push(k) } })
await dial.props.onKeyDown(kev('ArrowRight'))
await render()
const dial2 = collect(tree, (n) => n.type === 'svg' && n.props.role === 'slider')[0]
assert.notEqual(dial2.props['aria-valuenow'], nowVal, 'Test 7: → 键应预览半小时后')
assert.ok(hasCls(dial2, 'is-scrub'), 'Test 7: 预览态应带 is-scrub')
await dial2.props.onKeyDown(kev('Escape'))
await render()
assert.equal(collect(tree, (n) => n.type === 'svg' && n.props.role === 'slider')[0].props['aria-valuenow'], nowVal, 'Test 7: Esc 应回到当前时刻')
assert.deepEqual(pressed, ['ArrowRight', 'Escape'], 'Test 7: 星盘键盘事件应 preventDefault')

selected.length = 0
await click(byAttr('data-act', 'galaxy')[0])
assert.deepEqual(selected, ['feiyu-memory'], 'Test 7: 「进入记忆星海」应经 layout.selectPanel 跳到 feiyu-memory')

postCalls.length = 0
const focusBtn = byCls('fy-pod-btn')[0]
await click(focusBtn)
const chip = byCls('fy-chip-btn').find((n) => n.props['data-activity'] === 'douyin')
assert.ok(chip, 'Test 7: 专注切换应列出活动')
await click(chip)
p = lastPost('/interact')
assert.ok(p && p.body.action === 'focus' && p.body.activity === 'douyin' && p.body.min === 30, 'Test 7: 切换专注应 POST {action:focus,activity,min}')

// 命令舱执行：Ctrl+K → 命令数据中含通道、互动与安全项
await key('k', { ctrlKey: true })
const cmdText = allText(byCls('fy-cmd-box')[0])
for (const must of ['摸摸头', '喂鱼干', '打开 21 表情衣橱', '进入禅模式', '进入演示', '切换为真发模式', '打开 ESP32 控制台', '进入记忆星海']) {
  assert.ok(cmdText.includes(must), 'Test 7: 命令舱缺少：' + must)
}
await key('Escape')

// ============================================================================
// Test 8: 失败降级 / reduced-motion / 无 Canvas 2D
// ============================================================================
resetFixtures()
fixtures['/dsh-feiyu/api/world'] = { status: 500, body: { ok: false, error: 'world offline' } }
await mountStage()
assert.ok(tree && hasCls(tree, 'fy-stage'), 'Test 8: /world 500 时整页不应崩溃')
const errBanner = byCls('fy-world-error')[0]
assert.ok(errBanner && allText(errBanner).includes('world offline'), 'Test 8: 应展示读取失败横幅')
assert.equal(byCls('fy-vessel').length, 1, 'Test 8: 失败时舱体仍可渲染（冷启动占位）')
resetFixtures()
await click(findBtnByText('重试', byCls('fy-world-error')[0]))
assert.equal(byCls('fy-world-error').length, 0, 'Test 8: 重试成功后横幅消失')

globalThis.window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
await mountStage()
assert.ok(tree && hasCls(tree, 'fy-world'), 'Test 8: reduced-motion 下应正常渲染')
assert.equal(byCls('fy-arc-pulse').length, 0, 'Test 8: reduced-motion 下不渲染 animateMotion 脉冲')
globalThis.window.matchMedia = () => ({ matches: false })
globalThis.document.createElement = () => ({ dataset: {}, textContent: '', remove() {}, getContext: () => null })
await mountStage()
assert.equal(byCls('fy-world-canvas').length, 1, 'Test 8: 无 Canvas 2D 上下文时画布节点保留且不抛错')
unmount()

// ============================================================================
// Test 9: 纯函数与画布引擎
// ============================================================================
const emoKeys = Object.values(T.STAGE_EMOTIONS).flatMap((g) => (Array.isArray(g) ? g : (g.items || g.emotions || [])))
assert.ok(T.STAGE_EMOTIONS && (Array.isArray(T.STAGE_EMOTIONS) || typeof T.STAGE_EMOTIONS === 'object'), 'Test 9: STAGE_EMOTIONS 应为分组集合')
assert.equal(new Set(emoKeys.map((e) => (typeof e === 'string' ? e : e.key || e.id))).size, 21, 'Test 9: 衣橱分组应恰好覆盖 21 个唯一表情')
assert.deepEqual(T.STAGE_CHANNELS.map((c) => c.id), ['bilibili', 'douyin', 'qq', 'wechat', 'esp32'], 'Test 9: STAGE_CHANNELS 顺序')
for (const emo of EMOTIONS) {
  const pal = T.emotionPalette(emo)
  assert.ok(pal && typeof pal.accent === 'string' && pal.accent && typeof pal.h === 'number', 'Test 9: emotionPalette(' + emo + ') 应返回色板')
}
assert.ok(T.emotionPalette('not-an-emotion') && T.emotionPalette(undefined).accent, 'Test 9: 未知表情应安全回退')

const snapJson = JSON.stringify(T.STAGE_DEMO_SNAPSHOT)
const sim = T.stageSimulateInteract(T.stageDemoWorld(Date.now()), { action: 'pet', combo: 2 }, Date.now())
assert.ok(sim && sim.ok === true && sim.action === 'pet' && typeof sim.reply === 'string' && sim.reply, 'Test 9: 演示互动应在内存里产出回应')
assert.equal(JSON.stringify(T.STAGE_DEMO_SNAPSHOT), snapJson, 'Test 9: 演示互动不得改动常量快照')
const m0 = T.deriveStageModel(null, false)
assert.ok(m0 && m0.channels.length === 5 && m0.mood && m0.clock && m0.stats, 'Test 9: deriveStageModel(null) 应给出完整占位模型')
const m1 = T.deriveStageModel(makeWorld({ doctor: DOCTOR_WORLD }), false)
assert.equal(m1.doctor.blocker, 1, 'Test 9: 模型应统计阻断数')
assert.equal(m1.doctor.alerts, 1, 'Test 9: 阻断 + 注意合计为告警数')
assert.equal(m1.mood.emotion, 'happy', 'Test 9: 心情表情透传')
assert.ok(T.stageHourInfo(14.5, m1.clock).text === '14:30', 'Test 9: stageHourInfo 格式化小时')
assert.ok(typeof T.stageRelTime(Date.now() - 125_000, Date.now()) === 'string', 'Test 9: stageRelTime 返回文案')

// 画布引擎：无 DOM 下用记录型 2D 上下文跑一帧，验证 API 契约与对象池上限
assert.equal(T.createSanctuaryEngine({ getContext: () => null }), null, 'Test 9: 无 2D 上下文时引擎应返回 null')
const ctxCalls = { n: 0 }
const grad = { addColorStop() {} }
const fakeCtx = new Proxy({}, {
  get(t, k) { if (k in t) return t[k]; return (...a) => { ctxCalls.n += 1; return grad } },
  set(t, k, v) { t[k] = v; return true },
})
globalThis.document.createElement = () => ({ dataset: {}, textContent: '', remove() {}, getContext: () => fakeCtx })
const fakeCanvas = { width: 0, height: 0, getContext: () => fakeCtx }
const eng = T.createSanctuaryEngine(fakeCanvas, { dark: false, reduced: false })
assert.ok(eng, 'Test 9: 有 2D 上下文时应创建引擎')
for (const fn of ['resize', 'setDark', 'setReduced', 'setEmotion', 'pointer', 'splash', 'ripple', 'burst', 'comet', 'scatter', 'start', 'pause', 'step', 'still', 'stats', 'destroy']) {
  assert.equal(typeof eng[fn], 'function', 'Test 9: 引擎应提供 ' + fn)
}
eng.resize(640, 480, 2)
assert.equal(fakeCanvas.width, 960, 'Test 9: dpr 应被限制在 1.5（640×1.5=960）')
eng.setEmotion('loving')
eng.setDark(true)
eng.pointer(100, 100, true)
eng.splash(200, 200)
for (let i = 0; i < 60; i++) eng.burst('hearts', 320, 240)
eng.comet(20, 20, 320, 240, '#ff7aa2', () => {})
eng.step(16)
eng.step(16)
eng.still()
const st = eng.stats()
assert.ok(st.particles <= 160, 'Test 9: 粒子池应有上限（≤160），实际 ' + st.particles)
assert.equal(st.koi, 4, 'Test 9: 应有 4 条锦鲤')
assert.ok(st.frames >= 2 && ctxCalls.n > 50, 'Test 9: 应实际绘制过帧')
eng.setReduced(true)
eng.start()
assert.equal(eng.stats().frames >= 2, true, 'Test 9: 减弱动效下 start 不应启动循环')
eng.destroy()

// 水声合成器：无 AudioContext 时安全降级
const synthAudio = T.createHydroSynth()
assert.equal(synthAudio.isEnabled(), false, 'Test 9: 水声默认静音')
assert.equal(synthAudio.supported(), false, 'Test 9: 无 AudioContext 时不支持')
assert.equal(synthAudio.setEnabled(true), false, 'Test 9: 不支持时 setEnabled(true) 返回 false 且不抛错')
synthAudio.droplet(); synthAudio.chime(1); synthAudio.purr(); synthAudio.pop(); synthAudio.destroy()

console.log('client-stage: all 9 scenarios passed')
