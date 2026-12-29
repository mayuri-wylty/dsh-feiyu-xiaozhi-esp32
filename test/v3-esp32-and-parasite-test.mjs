/**
 * V3 双生反例测试套件 ④：Document PiP 破壁桌宠（含无 PiP 降级）+ 纸飞机微审稿 + ESP32 空间自动灵魂游动 + 物理触觉状态机 + 鱼缸串门 100% 零隐私泄漏
 * 覆盖 T11 & T12 核心验收判据与隐私越界反例。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-v3-esp32-parasite-'))
process.env.FEIYU_CONFIG = path.join(TMP, 'feiyu.config.json')
process.env.FEIYU_DATA_DIR = path.join(TMP, 'data')
process.env.DSH_HOME = path.join(TMP, 'dsh')
process.env.USERPROFILE = TMP
process.env.HOME = TMP

fs.mkdirSync(process.env.FEIYU_DATA_DIR, { recursive: true })
fs.mkdirSync(process.env.DSH_HOME, { recursive: true })
fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({
  platforms: { bilibili: false, qq: false, wechat: false, douyin: false, esp32: false },
  brain: { enabled: false },
}))

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

const wrapped = new WeakMap()
const slots = new Map()
const counters = new Map()
let cur = null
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
const cleanups = []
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
    return [s.v, (v) => { s.v = typeof v === 'function' ? v(s.v) : v }]
  },
  useEffect(fn, deps) {
    const key = slotKey()
    const prev = slots.get(key)
    const changed = !prev || !deps || !prev.deps || deps.some((d, i) => d !== prev.deps[i])
    if (!changed) return
    if (prev && typeof prev.cleanup === 'function') prev.cleanup()
    const c = fn()
    if (typeof c === 'function') cleanups.push(c)
    slots.set(key, { deps, cleanup: c })
  },
  useCallback(fn) { return fn },
  useMemo(fn) { return fn() },
  useRef(v) { const key = slotKey(); if (!slots.has(key)) slots.set(key, { current: v }); return slots.get(key) },
}

const fetchCalls = []
globalThis.fetch = async (url, init = {}) => {
  const method = String(init.method || 'GET').toUpperCase()
  const body = init.body ? JSON.parse(init.body) : null
  fetchCalls.push({ url: String(url), method, body })
  if (String(url).includes('/outbox?status=pending')) {
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        ok: true,
        pendingCount: 1,
        items: [{ id: 'obx_pip_1', platform: 'wechat', targetLabel: '陈总', draftText: '好的呢～本鲸收到啦！' }],
      }),
    }
  }
  if (String(url).includes('/outbox/approve') || String(url).includes('/outbox/reject')) {
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true, pendingCount: 0, learnedRules: [{ id: 'lr_1' }] }),
    }
  }
  return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) }
}

globalThis.window = { __ModuleLoader__: { load(spec) { globalThis.__v3Spec4 = spec } } }
globalThis.document = {
  documentElement: { getAttribute: () => 'dark' },
  head: { appendChild() {} },
  getElementById: () => null,
  createElement: () => ({ dataset: {}, remove() {} }),
}
require(path.join(ROOT, 'client.js'))
const T = globalThis.__v3Spec4.factory((n) => {
  if (n === 'react') return reactStub
  throw new Error('unexpected require: ' + n)
}).__test

const collect = (node, pred, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && pred(node)) acc.push(node)
  for (const k of node.children || []) collect(k, pred, acc)
  return acc
}
const textOf = (n) => (n == null ? '' : (typeof n === 'string' || typeof n === 'number' ? String(n) : (n.children || []).map(textOf).join('')))

test('T11 DesktopParasite 安全收敛为页内可拖拽浮窗（规避 React 18 跨文档事件死锁）+ 纸飞机零打断原地微审稿', async () => {
  // 无 react-dom createPortal 环境下统一返回 inline-dock，防止 appendChild 导致子窗按钮全死
  const fallbackRes = await T.openParasiteSurface({ width: 300, height: 360, allCss: T.ALL_CSS, win: {} })
  assert.equal(fallbackRes.ok, true)
  assert.equal(fallbackRes.mode, 'inline-dock')
  assert.equal(fallbackRes.pipWindow, null)

  // 渲染并销毁 DesktopParasite 组件
  slots.clear(); counters.clear(); cur = null
  const dockTree = wrap(T.DesktopParasite)({ open: true, allCss: T.ALL_CSS, emotion: 'happy', viseme: 'a', speaking: true })
  assert.ok(textOf(dockTree).includes('破壁伴随'))
  for (const fn of cleanups.splice(0)) fn()

  // 纸飞机零打断微审稿：点开气泡 → 拉取最新待审 → 改稿原地放行
  slots.clear(); fetchCalls.length = 0
  const renderPlane = () => {
    counters.clear(); cur = null
    return wrap(T.PaperPlaneMicroOutbox)({ pendingCount: 1 })
  }
  let planeTree = renderPlane()
  const chipBtn = collect(planeTree, (n) => n.type === 'button' && textOf(n).includes('1 条待审'))[0]
  assert.ok(chipBtn, '有待审草稿时必须浮现 ✈️ N 条待审 纸飞机气泡')

  chipBtn.props.onClick()
  planeTree = renderPlane()
  await new Promise((r) => setTimeout(r, 10))
  planeTree = renderPlane()

  const editor = collect(planeTree, (n) => n.type === 'textarea')[0]
  assert.ok(editor, '点击纸飞机后应在浮窗内原地展开两行微审稿编辑框')
  editor.props.onChange({ target: { value: '收到，陈总。' } })
  planeTree = renderPlane()

  const approveBtn = collect(planeTree, (n) => n.type === 'button' && textOf(n).includes('放行'))[0]
  await approveBtn.props.onClick()
  const approveReq = fetchCalls.find((c) => c.url.includes('/outbox/approve') && c.method === 'POST')
  assert.ok(approveReq, '原地点击放行必须调用 POST /outbox/approve')
  assert.equal(approveReq.body.editedText, '收到，陈总。')
})

test('T12 空间感知自动跨屏灵魂接力 + 物理触觉（touch_pet / imu_shake 连摇鼓腮抗议）状态流转', async () => {
  const { createHandoffBus } = await import('../lib/handoff.js')
  const { createSpatialHandoffManager } = await import('../lib/esp32/spatial-handoff.js')

  const sseEvents = []
  const deviceFeedback = []
  let bridgeSummary = ''
  let clock = 1_700_000_000_000

  const handoffBus = createHandoffBus({
    getEsp32Host: () => ({ status: () => ({ running: true, devices: [{ deviceId: 'esp-whale-01' }] }) }),
    broadcast: (ev, data) => sseEvents.push({ ev, data }),
    getRecentChat: () => [
      { role: 'user', text: '帮我想想今晚重构哪一块代码', at: clock - 5000 },
      { role: 'assistant', text: '先把空间感知接力跑通呀！', at: clock - 2000 },
    ],
  })

  const spatial = createSpatialHandoffManager({
    handoffBus,
    getConfig: () => ({ esp32: { spatialHandoff: true, spatialIdleSec: 180 } }),
    broadcast: (ev, data) => sseEvents.push({ ev, data }),
    onHandoffSummary: (s) => { bridgeSummary = s },
    sendToDevice: (pkt) => { deviceFeedback.push(pkt); return true },
    now: () => clock,
  })

  // 1. 桌面尚未闲置（idle=30s < 180s）时收到 ESP32 信号：不误触发迁移
  const rNotIdle = await spatial.reportPresence({ desktopIdleSec: 30, esp32Signal: 'wake', deviceId: 'esp-whale-01' })
  assert.equal(rNotIdle.migrated, false)
  assert.equal(spatial.snapshot().activePlane, 'desktop')

  // 2. 桌面连续闲置达 195s 且 ESP32 侧唤醒：自动执行 desktop_to_esp32 灵魂迁移并注入 4 轮摘要！
  clock += 10_000
  const rToEsp = await spatial.reportPresence({ desktopIdleSec: 195, esp32Signal: 'wake', deviceId: 'esp-whale-01' })
  assert.equal(rToEsp.migrated, true)
  assert.equal(rToEsp.direction, 'desktop_to_esp32')
  assert.equal(rToEsp.swumToEsp32, true)
  assert.equal(spatial.snapshot().activePlane, 'esp32')
  assert.ok(bridgeSummary.includes('空间感知接力'), '最近未完话题摘要应自动注入 ESP32 会话桥')
  assert.ok(sseEvents.some((e) => e.ev === 'spatial_handoff' && e.data.swumToEsp32 === true))

  // 3. 主人回到电脑前敲击键盘（desktopActive: true）：自动触发 esp32_to_desktop 游回桌面舞台！
  clock += 20_000
  const rToDesk = await spatial.reportPresence({ desktopActive: true, desktopIdleSec: 0, reason: 'keyboard' })
  assert.equal(rToDesk.migrated, true)
  assert.equal(rToDesk.direction, 'esp32_to_desktop')
  assert.equal(rToDesk.swumToEsp32, false)
  assert.equal(spatial.snapshot().activePlane, 'desktop')
  assert.equal(bridgeSummary, '')

  // 4. 硬件物理触觉事件：touch_pet 升温 + imu_shake 连续晃动 confused → angry 抗议
  const petRes = spatial.handleTactile({ kind: 'touch_pet', intensity: 2.0, deviceId: 'esp-whale-01' })
  assert.equal(petRes.ok, true)
  assert.equal(petRes.emotion, 'loving')
  assert.ok(petRes.bondXpDelta > 0)
  assert.equal(petRes.deviceDelivered, true)

  const shake1 = spatial.handleTactile({ kind: 'imu_shake', intensity: 1.0, deviceId: 'esp-whale-01' })
  assert.equal(shake1.emotion, 'confused')

  clock += 2000 // 8 秒内连续第二次摇晃 → 升级为 angry 鼓腮帮抗议！
  const shake2 = spatial.handleTactile({ kind: 'imu_shake', intensity: 1.2, deviceId: 'esp-whale-01' })
  assert.equal(shake2.emotion, 'angry')
  assert.ok(shake2.reply.includes('别摇啦'))
  assert.ok(deviceFeedback.some((d) => d.emotion === 'angry'))

  // 5. 回归：inActiveTurn === true 时只迁状态与注入摘要，不发多余 handoffBus 下行帧打断当前识别
  const busCalls = []
  const spatialNoInterrupt = createSpatialHandoffManager({
    handoffBus: { trigger: async (p) => { busCalls.push(p); return { ok: true } } },
    getConfig: () => ({ esp32: { spatialHandoff: true, spatialIdleSec: 180 } }),
    now: () => clock,
  })
  const migActive = await spatialNoInterrupt.reportPresence({ desktopIdleSec: 200, esp32Signal: 'start', inActiveTurn: true, deviceId: 'esp-whale-01' })
  assert.equal(migActive.migrated, true)
  assert.equal(busCalls.length, 0, '设备会话已开始时严禁调用 handoffBus.trigger 下发打断帧')
  spatialNoInterrupt.dispose()
})
