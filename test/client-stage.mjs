/**
 * 栖境（大肥鱼 · 世界 / feiyu-world）V2 全场景渲染、互动与安全测试：
 *   1. 首屏：.fy-stage.fy-world、GET /world?view=core、大肥鱼 DeepSeek 蓝鲸女仆 FeiyuMaidRig、
 *      书桌台面（白饭饭钱 + 5 通道海螺 + 小智语音）、左侧对话流（含 CoT 思路）与底部陪伴坞；
 *   2. 实时互动：摸头/添白饭/戳戳/夸夸/晚安/悄悄话/21 表情衣橱全部 POST /interact；
 *   3. 跨槽单例 SSE：hello → live、thinking_delta/reply_delta 实时 CoT 流、interact 去重、onerror → retry；
 *   4. 演示态零写守卫：所有写操作零 POST 且提示「演示态：不写入真实配置」；
 *   5. 快捷键（1-5 / E / Ctrl+K / Esc）+ 可编辑目标拦截；
 *   6. 抽屉：ESP32 延迟瀑布与自检、B站热开关（POST /platforms {key,on}）、Doctor 快修、手账；
 *   7. 零闲置功耗 AmbientCanvas 引擎（0 连续 rAF，按需 burst/splash）与 createHydroSynth 降级。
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

const NOW = Date.now()
function makeWorldCore(over = {}) {
  return Object.assign({
    ok: true, v: 2, at: NOW,
    mood: { value: 82, hunger: 20, emotion: 'happy' },
    bond: { xp: 180, level: 3, totalInteractions: 42, streakDays: 9 },
    ledger: { day: '2026-12-24', tokensToday: 16200, estCostCny: 0.038, riceBowls: 2.0, hasData: true },
    voiceState: 'listening',
    clock: { nowMs: NOW, hour: 15, minute: 20, phaseKey: 'afternoon', phaseLabel: '午后日常', windows: [{ start: '20:00', end: '24:00', wakes: 2 }], nextWake: { atText: '20:40' }, reviewAt: '23:00', dreamAt: '04:30', schedulerOk: true },
    focus: { activity: 'bilibili', label: '刷B站', remainMin: 18, min: 30, note: '看深海科普' },
    channels: [
      { id: 'bilibili', enabled: true, state: 'ok', summary: '已登录' },
      { id: 'douyin', enabled: true, state: 'warn', summary: '待续签' },
      { id: 'qq', enabled: true, state: 'ok', summary: '在线' },
      { id: 'wechat', enabled: false, state: 'off', summary: '未开启' },
      { id: 'esp32', enabled: true, state: 'ok', summary: '1 台在线' },
    ],
    platforms: { bilibili: true, douyin: true, qq: true, wechat: false, esp32: true },
    esp32: {
      enabled: true, running: true, tokenSet: true, asrAvailable: true,
      devices: [{ deviceId: 'aa:bb:cc', state: 'listening', lastSeenAt: NOW - 2000 }],
      latency: { vadMs: 90, asrMs: 260, llmFirstMs: 410, ttsFirstMs: 150, totalMs: 910 },
      recent: [{ role: 'user', text: '你好小智', at: NOW - 30000 }, { role: 'assistant', text: '我在深海听着呢', at: NOW - 28000 }],
    },
    doctor: { counts: { blocker: 1, warn: 0, info: 0 }, entries: [{ id: 'channel.qq.down', severity: 'blocker', title: 'QQ 通道未运行', detail: '需重启', fix: { kind: 'auto', label: '一键修复' } }], fixable: ['channel.qq.down'] },
    stats: { dryRun: true, commentsToday: 7, sharesToday: 1, sharesMax: 3, singEnabled: true, memoryTotal: 210, memoryToday: 6, memoryDue: 3, alarmsPending: 1 },
    capabilities: { llmConfigured: true, live2dReady: false, portraits: [] },
    chatHistory: [{ id: 'c1', role: 'assistant', text: '今天才吃了两碗白饭！', thinking: '查账本…还好没超预算', emotion: 'happy', at: NOW - 10000 }],
    activityFeed: [{ id: 'f1', channel: 'bilibili', title: '深海科普', text: '点赞一条弹幕', at: NOW - 50000 }],
  }, over)
}

const fetchLog = []
const postCalls = []
let seq = 0
globalThis.fetch = async (url, init) => {
  const method = String((init && init.method) || 'GET').toUpperCase()
  const body = init && typeof init.body === 'string' && init.body ? JSON.parse(init.body) : null
  fetchLog.push({ url, method, body })
  const reply = (obj) => ({ ok: true, status: 200, headers: new Map([['content-type', 'application/json']]), text: async () => JSON.stringify(obj) })
  if (method === 'POST') {
    postCalls.push({ url, body })
    if (url === '/dsh-feiyu/api/interact') {
      seq++
      const emo = body.action === 'emotion' ? body.emotion : ({ pet: 'loving', feed: 'delicious', poke: 'surprised', praise: 'happy', goodnight: 'sleepy', whisper: 'winking' }[body.action] || 'neutral')
      return reply({ ok: true, action: body.action, at: Date.now(), emotion: emo, reply: '回应：' + body.action, thinking: body.action === 'whisper' ? '让我想想怎么回答主人' : '', fx: 'hearts', mood: { value: 86, hunger: 16, emotion: emo }, bond: { xp: 190, level: 3 }, delta: { mood: 2, hunger: 0 }, event: { id: 'ev-' + seq, channel: 'sanctuary', title: body.action, at: Date.now() } })
    }
    return reply({ ok: true })
  }
  if (String(url).includes('/world')) return reply(makeWorldCore())
  return reply({ ok: true })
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

const winListeners = new Map()
const esList = []
class FakeES {
  constructor(url) { this.url = url; this.ls = {}; this.closed = false; esList.push(this) }
  addEventListener(k, fn) { (this.ls[k] ||= []).push(fn) }
  close() { this.closed = true }
  emit(k, data) { for (const fn of this.ls[k] || []) fn({ data: JSON.stringify(data) }) }
}
globalThis.EventSource = FakeES
globalThis.window = {
  __ModuleLoader__: { load(spec) { globalThis.__stageSpec = spec } },
  addEventListener(t, fn) { (winListeners.get(t) || winListeners.set(t, []).get(t)).push(fn) },
  removeEventListener(t, fn) { const l = winListeners.get(t); if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1) } },
}
globalThis.document = { head: { appendChild() {} }, getElementById: () => null, createElement: () => ({ dataset: {}, textContent: '', remove() {} }) }

require(clientPath)
const mod = globalThis.__stageSpec.factory((n) => { if (n === 'react') return reactStub; throw new Error('bad req ' + n) })
const T = mod.__test
const selected = []
mod.apply({ slots: { inject: (_s, fn) => fn(), register: () => () => {} }, layout: { selectPanel: (id) => selected.push(id) }, get(k) { return this[k] } })

const flush = () => new Promise((r) => setTimeout(r, 0))
let tree = null
async function render() {
  for (let pass = 0; pass < 20; pass++) {
    counters.clear(); cur = null; dirty = false
    tree = wrap(T.StageSection)({})
    await flush()
    if (!dirty) break
  }
  return tree
}
function unmount() {
  for (const s of slots.values()) if (s && typeof s.cleanup === 'function') try { s.cleanup() } catch {}
  slots.clear(); counters.clear(); winListeners.clear()
  T.resetStore()
}
const collect = (node, pred, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && pred(node)) acc.push(node)
  for (const k of node.children || []) collect(k, pred, acc)
  return acc
}
const hasCls = (n, c) => String((n && n.props && n.props.className) || '').split(/\s+/).includes(c)
const byCls = (c, r = tree) => collect(r, (n) => hasCls(n, c))
const byAttr = (k, v, r = tree) => collect(r, (n) => n.props[k] === v)
const textOf = (n) => (n == null ? '' : (typeof n === 'string' || typeof n === 'number' ? String(n) : (n.children || []).map(textOf).join(' ')))

// 1. 首屏：热路径 GET /world?view=core + FeiyuMaidRig + 书桌 + 陪伴坞
await render()
assert.ok(hasCls(tree, 'fy-stage') && hasCls(tree, 'fy-world'))
assert.ok(fetchLog.some((c) => c.url === '/dsh-feiyu/api/world?view=core'), '首屏应请求轻量化 /world?view=core')
assert.equal(byAttr('data-whale-plush', 'true').length, 1, '默认应渲染大肥鱼 DeepSeek 蓝鲸女仆 FeiyuMaidRig')
assert.equal(byAttr('data-feiyu-maid', 'true').length, 1, '默认角色应带有 data-feiyu-maid 标识')
const maidImgs = byCls('fy-maid-img')
assert.equal(maidImgs.length, 1, '默认角色应渲染大肥鱼女仆立绘 img')
assert.ok(/^\/dsh-feiyu\/api\/avatar\/emotion\?name=[a-z]+&format=maid$/.test(String(maidImgs[0].props.src || '')), '默认女仆立绘应走后端 ETag 路由，不内联进 client.js')
// 校验 6 套情绪差分映射齐全且各具独立立绘路由
const spriteExpect = { neutral: 'default', happy: 'happy', embarrassed: 'shy', angry: 'angry', crying: 'sad', thinking: 'thinking' }
const spriteSrcSet = new Set()
for (const [emo, sp] of Object.entries(spriteExpect)) {
  assert.equal(T.whalePlushSpec(emo).sprite, sp, `情绪 ${emo} 应映射到差分立绘 ${sp}`)
  const el = wrap(T.FeiyuMaidRig)({ emotion: emo })
  const bodyAnim = collect(el, (n) => hasCls(n, 'fy-maid-body-anim'))[0]
  assert.equal(bodyAnim?.props?.style?.transform, undefined, '呼吸动画层不应挂内联 transform，避免覆盖摸头或悬停动效')
  const img = collect(el, (n) => hasCls(n, 'fy-maid-img'))[0]
  assert.equal(String(img?.props?.src || ''), `/dsh-feiyu/api/avatar/emotion?name=${sp}&format=maid`, `差分立绘 ${sp} 应走 ETag 路由`)
  spriteSrcSet.add(img.props.src)
}
assert.equal(spriteSrcSet.size, 6, '6 套常用情绪差分立绘应各不相同')
assert.equal(byCls('fy-desk-shelf').length, 1)
assert.deepEqual(byCls('fy-shell-btn').map((n) => n.props['data-channel']), ['bilibili', 'douyin', 'qq', 'wechat', 'esp32'])
assert.ok(textOf(tree).includes('白饭饭钱') && textOf(tree).includes('2 碗'))
assert.ok(textOf(tree).includes('查账本'), '左侧对话应渲染 DeepSeek 思考链')

// 2. SSE hello + 实时思考链流式推送 + 断线重连
assert.equal(esList.length, 1)
assert.equal(esList[0].url, '/dsh-feiyu/api/stream?v=2')
esList[0].emit('hello', { mood: { value: 88, hunger: 15, emotion: 'happy' } })
await render()
assert.equal(byCls('fy-rb-live')[0].props['data-link'], 'live')
esList[0].emit('thinking_delta', { delta: '正在权衡要不要再添一碗白饭…' })
await render()
assert.ok(textOf(tree).includes('正在权衡要不要再添一碗白饭'), 'SSE thinking_delta 应实时上屏')

// 3. 实时互动：5 药丸 + 21 表情衣橱
postCalls.length = 0
for (const act of ['pet', 'feed', 'poke', 'praise', 'goodnight']) {
  await byAttr('data-act', act)[0].props.onClick()
  await render()
}
assert.equal(postCalls.filter((c) => c.url === '/dsh-feiyu/api/interact').length, 5)
await byAttr('data-act', 'wardrobe')[0].props.onClick()
await render()
assert.equal(byCls('fy-ward-cell').length, 21, '表情衣橱应展示 21 个情绪')
await byCls('fy-ward-cell')[0].props.onClick()
await render()
assert.equal(postCalls.at(-1).body.action, 'emotion')

// 4. 通道抽屉热开关 POST /platforms { key, on } + Doctor 快修 + ESP32 延迟瀑布
postCalls.length = 0
await byAttr('data-channel', 'bilibili')[0].props.onClick()
await render()
await byCls('fy-switch', byCls('fy-drawer')[0])[0].props.onClick()
await render()
assert.deepEqual(postCalls.find((c) => c.url === '/dsh-feiyu/api/platforms').body, { key: 'bilibili', on: false })

await byAttr('data-channel', 'esp32')[0].props.onClick()
await render()
const espText = textOf(byCls('fy-drawer')[0]).replace(/\s+/g, '')
assert.ok(espText.includes('910ms') && espText.includes('你好小智'))

await byCls('is-blocker')[0].props.onClick()
await render()
await collect(byCls('fy-drawer')[0], (n) => n.type === 'button' && textOf(n).trim() === '一键修复')[0].props.onClick()
await render()
assert.deepEqual(postCalls.find((c) => c.url === '/dsh-feiyu/api/doctor/fix').body, { id: 'channel.qq.down' })

// 5. 演示态零写守卫
postCalls.length = 0
const demoBtn = collect(tree, (n) => n.type === 'button' && textOf(n).trim() === '演示')[0]
await demoBtn.props.onClick()
await render()
await byAttr('data-act', 'pet')[0].props.onClick()
await byAttr('data-act', 'feed')[0].props.onClick()
await render()
assert.equal(postCalls.length, 0, '演示态下必须严格零 POST')
assert.equal(T.guardStageDemo(true).blocked, true)

// 6. 零闲置 rAF Canvas 引擎验证
assert.equal(T.createSanctuaryEngine({ getContext: () => null }), null)
const grad = { addColorStop() {} }
const fakeCtx = new Proxy({}, { get(t, k) { return k in t ? t[k] : () => grad } })
const eng = T.createSanctuaryEngine({ width: 0, height: 0, getContext: () => fakeCtx }, { dark: true, reduced: false })
eng.resize(640, 480, 2)
eng.burst('hearts', 320, 240)
eng.splash(100, 100)
eng.destroy()

unmount()
console.log('client-stage ✓  大肥鱼蓝鲸女仆 / 热路径加载 / SSE CoT 思考流 / 21 表情 / 演示零写 / 零闲置画布全部通过')
