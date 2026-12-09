/**
 * 生命中枢（T08 Living Stage）全场景渲染与交互测试 —— dsh-feiyu-stage。
 *
 * 覆盖：
 *   1. 正常数据态完整渲染（BioCore、五感轨道 5 节点、ChannelInspector、MemoryNebula、VitalHeader、CommandDock）；
 *   2. 选中 ESP32 通道：延迟瀑布（VAD/ASR/LLM/TTS）、最近对话气泡、形象包就绪态与「推送形象」POST；
 *   3. Review Focus #1 —— 演示态零写守卫：切入演示态后点击真发/平台开关/推送形象/看抖音/体检，零 POST 且弹出演示态提示；
 *   4. 全屏沉浸态切换（按钮与 F / Ctrl+K / Esc 快捷键）；
 *   5. Review Focus #4 —— 局部接口失败（/memory/v2、/brain 500）与冷启动降级 + 原地医生快修（POST /doctor/fix）；
 *   6. Review Focus #2 —— reduced-motion / 无 Canvas 2D 时安全回退 .fy-biocore-svg。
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

function makeLiveFixtures() {
  return {
    '/dsh-feiyu/api/config': {
      status: 200,
      body: {
        ok: true,
        config: {
          platforms: { bilibili: true, douyin: true, qq: true, wechat: true, esp32: true },
          quota: { shareDaily: 3 },
          guard: { dryRun: true },
          owner: { name: '船长' },
          brain: { mode: 'active' },
        },
      },
    },
    '/dsh-feiyu/api/status': {
      status: 200,
      body: {
        ok: true,
        today: '2026-12-09',
        scheduler: { ok: true, reason: '已启动（每 60 秒 tick）' },
        sharesToday: 1,
        sharesMax: 3,
        commentsToday: 7,
        mood: { value: 78, hunger: 22 },
        dryRun: true,
        selftestPassed: true,
      },
    },
    '/dsh-feiyu/api/services': {
      status: 200,
      body: {
        ok: true,
        services: {
          qq: { running: true, pid: 1001 },
          wechat: { running: true, pid: 1002 },
          douyin: { running: true, pid: 1003 },
        },
      },
    },
    '/dsh-feiyu/api/connections': {
      status: 200,
      body: {
        ok: true,
        bilibili: { configured: true, loggedIn: true, mid: '204880', name: '深海大肥鱼', error: null },
        douyin: { configured: true, loggedIn: true, nickname: '大肥鱼游呀游', error: null },
        qq: { gateway: { ok: true, url: 'http://127.0.0.1:3000' }, loggedIn: true, uin: '20261209', nickname: '大肥鱼', qr: { exists: false } },
        wechat: { alive: true, ageSec: 4 },
        esp32: { enabled: true, running: true, devices: [{ deviceId: 'aa:bb:cc', state: 'listening' }] },
      },
    },
    '/dsh-feiyu/api/doctor': {
      status: 200,
      body: {
        ok: true,
        checkedAt: NOW - 10_000,
        counts: { blocker: 0, warn: 0, info: 0 },
        entries: [],
        fixable: [],
      },
    },
    '/dsh-feiyu/api/esp32/status': {
      status: 200,
      body: {
        ok: true,
        enabled: true,
        running: true,
        publicHost: '192.0.2.10',
        otaUrl: 'http://192.0.2.10:8765/xiaozhi/ota/',
        tokenSet: true,
        asrAvailable: true,
        devices: [{
          deviceId: 'aa:bb:cc',
          clientId: 'c1',
          sessionId: 's1',
          state: 'listening',
          connectedAt: NOW - 60_000,
          lastSeenAt: NOW - 2_000,
          remoteAddress: '192.0.2.50',
        }],
        lastError: '',
      },
    },
    '/dsh-feiyu/api/esp32/log': {
      status: 200,
      body: {
        ok: true,
        device: 'aa:bb:cc',
        limit: 20,
        rows: [
          { deviceId: 'aa:bb:cc', role: 'user', text: '你好小智', meta: {} },
          {
            deviceId: 'aa:bb:cc',
            role: 'assistant',
            text: '我在深海听着呢',
            meta: { latency: { vadMs: 95, asrMs: 280, llmFirstMs: 420, ttsFirstMs: 165, totalMs: 960 } },
          },
        ],
      },
    },
    '/dsh-feiyu/api/esp32/avatar': {
      status: 200,
      body: {
        ok: true,
        packs: [
          {
            packId: 'pack-coral-01',
            name: '珊瑚荧光鱼',
            sizeBytes: 2048000,
            emotions: 21,
            missing: [],
            createdAt: NOW - 3600_000,
            ok: true,
            warnings: [],
          },
        ],
      },
    },
    '/dsh-feiyu/api/memory/v2?view=overview': {
      status: 200,
      body: {
        ok: true,
        view: 'overview',
        data: {
          mode: 'active',
          counts: { today: 6, total: 210, due: 3, alarms: 1, contacts: 4, groups: 1 },
          lastStory: { day: '2026-12-09', builtAt: NOW - 1800_000, threads: 2 },
          lastConsolidate: { lastRunAt: NOW - 900_000, processed: 32 },
          errors: [],
        },
      },
    },
    '/dsh-feiyu/api/memory/v2?view=topics': {
      status: 200,
      body: {
        ok: true,
        view: 'topics',
        data: [
          { id: 'tp-sea', name: '深海观展', parent: null, kw: ['水母', '蓝光'], weight: 4.5, epCount: 18 },
          { id: 'tp-esp', name: '小智语音', parent: 'tp-sea', kw: ['ESP32', '蓝光'], weight: 3.2, epCount: 12 },
          { id: 'tp-bili', name: 'B站追番', parent: null, kw: ['弹幕', '深海鱼'], weight: 2.6, epCount: 9 },
        ],
      },
    },
    '/dsh-feiyu/api/brain': {
      status: 200,
      body: {
        ok: true,
        mode: 'active',
        episodes: 210,
        facts: { total: 30, active: 26, noProv: 0 },
        intents: { total: 4, byState: { pending: 1, done: 3 } },
        consolidation: { lastRunAt: NOW - 900_000, processed: 32 },
        derived: { schemata: 3, competence: 5 },
        tasks: { queued: 0, leased: 0 },
        today: { episodes: 6, recalls: 11 },
      },
    },
  }
}

let fixtures = makeLiveFixtures()
const fetchLog = []
const postCalls = []

globalThis.fetch = async (url, init) => {
  const method = String((init && init.method) || 'GET').toUpperCase()
  let parsedBody = null
  if (init && typeof init.body === 'string' && init.body) {
    try { parsedBody = JSON.parse(init.body) } catch { parsedBody = init.body }
  }
  fetchLog.push({ url, method, body: parsedBody })
  if (method === 'POST') {
    postCalls.push({ url, method, body: parsedBody })
    if (url === '/dsh-feiyu/api/doctor/fix') {
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ok: true, verified: true, id: parsedBody && parsedBody.id }),
      }
    }
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true }),
    }
  }

  const u = new URL(url, 'http://localhost')
  let entry = fixtures[u.pathname]
  if (u.pathname === '/dsh-feiyu/api/memory/v2') {
    const view = u.searchParams.get('view') || 'overview'
    entry = fixtures['/dsh-feiyu/api/memory/v2?view=' + view] || fixtures['/dsh-feiyu/api/memory/v2']
  }
  if (!entry) {
    return { ok: false, status: 404, text: async () => JSON.stringify({ ok: false, error: 'no fixture: ' + url }) }
  }
  const status = entry.status || 200
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(entry.body),
  }
}

// ── 组件级分槽极小 React 运行时（与 client-memory.mjs 同契约，多子组件绝不串槽）──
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

// ── 模拟浏览器窗口/文档桩 ─────────────────────────────────────────────────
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

// ── 装载 client.js 并取出 dsh-feiyu-stage 组件 ─────────────────────────────
require(clientPath)
const spec = globalThis.__stageSpec
assert.ok(spec, 'client.js 没有调用 window.__ModuleLoader__.load')
const mod = spec.factory((n) => {
  if (n === 'react') return reactStub
  throw new Error('未预期的 require：' + n)
})
assert.equal(typeof mod.__test.LivingStagePage, 'function', '应导出 __test.LivingStagePage')
assert.equal(typeof mod.__test.StageSection, 'function', '应导出 __test.StageSection')

let StageComponent = null
mod.apply({
  slots: {
    inject: (_slot, fn) => fn(),
    register: (opts, C) => {
      if (opts && opts.id === 'dsh-feiyu-stage') StageComponent = C
      return () => {}
    },
  },
})
assert.equal(typeof StageComponent, 'function', 'apply(ctx) 应注册 dsh-feiyu-stage 槽位')

// ── 树查询与渲染辅助 ───────────────────────────────────────────────────────
const flush = () => new Promise((r) => setTimeout(r, 0))
let tree = null

function unmount() {
  for (const slot of slots.values()) {
    if (slot && typeof slot.cleanup === 'function') {
      try { slot.cleanup() } catch {}
    }
  }
  slots.clear()
  counters.clear()
  cur = null
  dirty = false
}

async function render() {
  for (let pass = 0; pass < 30; pass++) {
    counters.clear()
    cur = null
    dirty = false
    tree = wrap(StageComponent)({ close: () => {} })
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
const allText = (node) => {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  return (node.children || []).map(allText).join(' ')
}
const click = async (node) => {
  assert.ok(node && node.props && typeof node.props.onClick === 'function', '目标节点缺少可点击 onClick')
  await node.props.onClick()
  return render()
}
const findBtnByText = (label, rootNode = tree) => collect(rootNode, (n) =>
  n.type === 'button' && allText(n).replace(/\s+/g, ' ').trim() === label
)[0]

// ============================================================================
// Test 1: Full populated live render
// ============================================================================
await mountStage()
assert.ok(tree && tree.type === 'div' && hasCls(tree, 'fy-stage'), 'Test 1: 根节点应为 .fy-stage')
assert.equal(tree.props['data-demo'], 'false', 'Test 1: 初始应为非演示态')
assert.equal(byCls('fy-stage-vhead').length, 1, 'Test 1: 应渲染 VitalHeader')
assert.equal(byCls('fy-biocore-wrap').length, 1, 'Test 1: 应渲染 BioCoreCanvas')
assert.equal(byCls('fy-orbit-wrap').length, 1, 'Test 1: 应渲染 OrbitTopology')
assert.equal(byCls('fy-orbit-node').length, 5, 'Test 1: 五感轨道应渲染 5 个通道节点')
assert.deepEqual(
  byCls('fy-orbit-node').map((n) => n.props['data-stage-ch']),
  ['bilibili', 'douyin', 'qq', 'wechat', 'esp32'],
  'Test 1: 5 个轨道节点顺序应为 bilibili / douyin / qq / wechat / esp32'
)
assert.equal(byCls('fy-insp-card').length, 1, 'Test 1: 应渲染 ChannelInspector')
assert.equal(byCls('fy-nebula-card').length, 1, 'Test 1: 应渲染 MemoryNebula')
assert.ok(byCls('fy-nebula-star').length >= 3, 'Test 1: 记忆星云应渲染话题星点')
assert.equal(byCls('fy-dock').length, 1, 'Test 1: 应渲染 CommandDock')
const liveText = allText(tree)
for (const must of ['大肥鱼 · 生命中枢', '78', '22%', '深海观展', '演练', '真发', '体检', '看抖音']) {
  assert.ok(liveText.includes(must), 'Test 1: 页面缺少关键内容：' + must)
}
assert.ok(!/fy-hint|fy-sw-desc|fy-sub|fy-grid/.test(JSON.stringify(tree)), 'Test 1: 不得出现禁用类名')

// ============================================================================
// Test 2: Selecting ESP32 channel & pushing avatar
// ============================================================================
const biliNode = byCls('fy-orbit-node').find((n) => n.props['data-stage-ch'] === 'bilibili')
await click(biliNode)
assert.equal(byCls('fy-insp-card')[0].props['data-insp-ch'], 'bilibili', 'Test 2: 点击 B站节点应切换检视舱至 bilibili')

const espNode = byCls('fy-orbit-node').find((n) => n.props['data-stage-ch'] === 'esp32')
await click(espNode)
const espInsp = byCls('fy-insp-card')[0]
assert.equal(espInsp.props['data-insp-ch'], 'esp32', 'Test 2: 点击 ESP32 节点应切换检视舱至 esp32')
assert.equal(byCls('fy-wf-wrap', espInsp).length, 1, 'Test 2: 应渲染 LatencyWaterfall')
const espText = allText(espInsp)
for (const must of ['VAD', 'ASR', 'LLM', 'TTS', '95ms', '280ms', '420ms', '165ms', '960ms', '你好小智', '我在深海听着呢', '珊瑚荧光鱼']) {
  assert.ok(espText.includes(must), 'Test 2: ESP32 检视舱缺少：' + must)
}
assert.equal(byCls('fy-bubble', espInsp).length, 2, 'Test 2: 应渲染 2 条最近语音对话气泡')

postCalls.length = 0
const pushBtn = findBtnByText('推送形象', espInsp)
assert.ok(pushBtn && !pushBtn.props.disabled, 'Test 2: 「推送形象」按钮应可点击')
await click(pushBtn)
const pushPost = postCalls.find((c) => c.url === '/dsh-feiyu/api/esp32/avatar/push')
assert.ok(pushPost, 'Test 2: 点击「推送形象」应发送 POST /dsh-feiyu/api/esp32/avatar/push')
assert.deepEqual(pushPost.body, { packId: 'pack-coral-01', deviceId: 'aa:bb:cc' }, 'Test 2: 推送形象请求体应包含 packId 与 deviceId')

// ============================================================================
// Test 3 (Review Focus #1): Demo Mode Zero-Mutation Guard
// ============================================================================
postCalls.length = 0
const demoBtn = findBtnByText('演示态')
assert.ok(demoBtn, 'Test 3: VitalHeader 应有「演示态」切换按钮')
await click(demoBtn)
assert.equal(tree.props['data-demo'], 'true', 'Test 3: 切入演示态后根节点应标注 data-demo="true"')

const liveOptBtn = collect(tree, (n) => hasCls(n, 'fy-seg-opt') && allText(n).trim() === '真发')[0]
assert.ok(liveOptBtn, 'Test 3: 控制坞应有「真发」按钮')
await click(liveOptBtn)

const platSwitch = byCls('fy-switch', byCls('fy-insp-card')[0])[0]
assert.ok(platSwitch, 'Test 3: 检视舱应有平台热开关')
await click(platSwitch)

const demoPushBtn = findBtnByText('推送形象', byCls('fy-insp-card')[0])
assert.ok(demoPushBtn && !demoPushBtn.props.disabled, 'Test 3: 演示态下 ESP32 应展示就绪形象包与推送按钮')
await click(demoPushBtn)

const watchDouyinBtn = findBtnByText('看抖音')
assert.ok(watchDouyinBtn, 'Test 3: 控制坞应有「看抖音」按钮')
await click(watchDouyinBtn)

const selftestBtn = findBtnByText('体检')
assert.ok(selftestBtn, 'Test 3: 控制坞应有「体检」按钮')
await click(selftestBtn)

assert.equal(postCalls.length, 0, 'Test 3 (Review Focus #1): 演示态下全部写操作必须零 POST 调用')
const demoNotices = byCls('fy-stage-notice')
assert.ok(demoNotices.length >= 1 && allText(demoNotices[0]).includes('演示态：不写入真实配置'), 'Test 3: 应显示「演示态：不写入真实配置」轻提示')
assert.equal(tree.props['data-demo'], 'true', 'Test 3: 演示态标识应保持 data-demo="true"')

// 退出演示态，恢复真实态供后续断言
await click(findBtnByText('演示态'))
assert.equal(tree.props['data-demo'], 'false', 'Test 3: 再次点击演示态应切回真实态')

// ============================================================================
// Test 4: Fullscreen toggle & keyboard shortcuts (F / Ctrl+K / Esc)
// ============================================================================
const fsEnterBtn = findBtnByText('沉浸全屏')
assert.ok(fsEnterBtn, 'Test 4: 应有「沉浸全屏」按钮')
await click(fsEnterBtn)
assert.ok(hasCls(tree, 'fy-stage-fullscreen'), 'Test 4: 点击「沉浸全屏」应给 .fy-stage 加上 .fy-stage-fullscreen')

const fsExitBtn = findBtnByText('退出全屏')
assert.ok(fsExitBtn, 'Test 4: 全屏态下按钮文案应变为「退出全屏」')
await click(fsExitBtn)
assert.ok(!hasCls(tree, 'fy-stage-fullscreen'), 'Test 4: 点击「退出全屏」应移除 .fy-stage-fullscreen')

// 快捷键 F 进入全屏，输入框内按 F 忽略，Ctrl+K 打开命令舱，Esc 先关命令舱再退全屏
dispatchWinKey({ key: 'f', target: { tagName: 'DIV' } })
await render()
assert.ok(hasCls(tree, 'fy-stage-fullscreen'), 'Test 4: 按 F 应进入全屏')

dispatchWinKey({ key: 'f', target: { tagName: 'INPUT' } })
await render()
assert.ok(hasCls(tree, 'fy-stage-fullscreen'), 'Test 4: 表单输入态下按 F 不应退出全屏')

dispatchWinKey({ key: 'k', ctrlKey: true, target: { tagName: 'DIV' } })
await render()
assert.equal(byCls('fy-cmd-box').length, 1, 'Test 4: Ctrl+K 应打开命令舱')

dispatchWinKey({ key: 'Escape', target: { tagName: 'DIV' } })
await render()
assert.equal(byCls('fy-cmd-box').length, 0, 'Test 4: 首次 Esc 应先关闭命令舱')
assert.ok(hasCls(tree, 'fy-stage-fullscreen'), 'Test 4: 首次 Esc 关闭命令舱时不应退出全屏')

dispatchWinKey({ key: 'Escape', target: { tagName: 'DIV' } })
await render()
assert.ok(!hasCls(tree, 'fy-stage-fullscreen'), 'Test 4: 再次 Esc 应退出全屏')

// ============================================================================
// Test 5 (Review Focus #4): Partial API Failure & Cold-Start + Doctor Quick-Fix
// ============================================================================
fixtures = makeLiveFixtures()
fixtures['/dsh-feiyu/api/memory/v2?view=overview'] = { status: 500, body: { ok: false, error: 'memory offline' } }
fixtures['/dsh-feiyu/api/memory/v2?view=topics'] = { status: 500, body: { ok: false, error: 'topics offline' } }
fixtures['/dsh-feiyu/api/brain'] = { status: 500, body: { ok: false, error: 'brain offline' } }
fixtures['/dsh-feiyu/api/esp32/status'] = {
  status: 200,
  body: { ok: true, enabled: false, running: false, devices: [], tokenSet: false, asrAvailable: false, lastError: '' },
}
fixtures['/dsh-feiyu/api/doctor'] = {
  status: 200,
  body: {
    ok: false,
    counts: { blocker: 1, warn: 0, info: 0 },
    entries: [{
      id: 'channel.qq.down',
      severity: 'blocker',
      title: 'QQ 通道未运行',
      detail: '需重启',
      fix: { kind: 'auto', label: '一键修复' },
    }],
    fixable: ['channel.qq.down'],
  },
}

await mountStage()
assert.ok(tree && hasCls(tree, 'fy-stage'), 'Test 5: 局部接口 500 时整页不应崩溃或白屏')
assert.equal(byCls('fy-nebula-empty').length, 1, 'Test 5: 记忆与大脑接口失败时应呈现克制的空态记忆星云')
assert.ok(byCls('is-degraded').length === 1, 'Test 5: 顶部体征条应呈现降级提示胶囊')
const refreshBtn = collect(tree, (n) => n.type === 'button' && n.props['aria-label'] === '刷新')[0]
assert.ok(refreshBtn, 'Test 5: 底部控制坞应保留刷新重试入口')

const alertPill = byCls('is-alert')[0]
assert.ok(alertPill && allText(alertPill).includes('阻断 1'), 'Test 5: 顶部体征条应渲染阻断告警胶囊')
await click(alertPill)
const docInsp = byCls('fy-insp-card')[0]
assert.equal(docInsp.props['data-insp-mode'], 'doctor', 'Test 5: 点击告警胶囊应原地打开医生快修视图')
assert.ok(allText(docInsp).includes('QQ 通道未运行'), 'Test 5: 医生视图应展示阻断项标题')

postCalls.length = 0
const fixBtn = findBtnByText('一键修复', docInsp)
assert.ok(fixBtn, 'Test 5: 可修复项应渲染「一键修复」按钮')
await click(fixBtn)
const fixPost = postCalls.find((c) => c.url === '/dsh-feiyu/api/doctor/fix')
assert.ok(fixPost, 'Test 5: 点击「一键修复」应发送 POST /dsh-feiyu/api/doctor/fix')
assert.deepEqual(fixPost.body, { id: 'channel.qq.down' }, 'Test 5: 修复请求体应携带对应 id')

// ============================================================================
// Test 6 (Review Focus #2): Reduced-Motion / No-Canvas Fallback
// ============================================================================
fixtures = makeLiveFixtures()
globalThis.window.matchMedia = () => ({ matches: true })
await mountStage()
assert.equal(byCls('fy-biocore-svg').length, 1, 'Test 6: prefers-reduced-motion: reduce 时应回退渲染 .fy-biocore-svg')
assert.equal(byCls('fy-biocore-canvas').length, 0, 'Test 6: 回退态不应渲染 <canvas>')
// 触发一次生命核点击脉冲，验证降级路径无异常
await click(byCls('fy-biocore-wrap')[0])
assert.equal(tree.props['data-pulse'], '1', 'Test 6: SVG 回退核点击应正常触发脉冲')

// 无 Canvas 2D（matchMedia=false 但 getContext 返回 null）也安全回退 SVG
globalThis.window.matchMedia = () => ({ matches: false })
globalThis.document.createElement = () => ({ dataset: {}, textContent: '', remove() {}, getContext: () => null })
await mountStage()
assert.equal(byCls('fy-biocore-svg').length, 1, 'Test 6: 无 Canvas 2D 上下文时也应安全回退 .fy-biocore-svg')

unmount()
console.log('client-stage ✓  6/6 场景全部通过（实时渲染 · ESP32瀑布/推送 · 演示态零写守卫 · 全屏与快捷键 · 局部故障与快修 · SVG降级核）')
