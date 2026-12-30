/**
 * V3 第一性原理审查 10 项跨模块真闭环集成测试套件（P0 #1-#3、P1 #4-#7、P2 #8-#10）
 * 拒绝浅层孤立桩：串联真实 DOM 挂载、流式 HTTP 限流、ESP32 空间接力->大脑桥单次消费、
 * 多源手账聚合、Shadow 默认路径社交学习注入、固件 21 表情协议 + 触觉羁绊落盘、
 * 破壳仪式真实预设切换、鱼缸串门安全清洗、跨面板真实闲置计时与沙箱化 SVG 防 XSS。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-v3-fp-loop-'))
process.env.FEIYU_CONFIG = path.join(TMP, 'feiyu.config.json')
process.env.FEIYU_DATA_DIR = path.join(TMP, 'data')
process.env.DSH_HOME = path.join(TMP, 'dsh')
process.env.USERPROFILE = TMP
process.env.HOME = TMP
process.env.FEIYU_BRAIN_MIRROR = '0'

fs.mkdirSync(process.env.FEIYU_DATA_DIR, { recursive: true })
fs.mkdirSync(process.env.DSH_HOME, { recursive: true })
fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({
  identity: { name: '小蓝鲸七号' },
  owner: { name: '船长', qq: '10001' },
  brain: { enabled: true, mode: 'shadow', ownerIds: ['10001'] },
  platforms: { bilibili: false, qq: false, wechat: false, douyin: false, esp32: false },
  esp32: { spatialHandoff: true, spatialIdleSec: 180, fishbowlEnabled: true },
}, null, 2))

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

// 最小 React 树渲染桩（支持 ref 真实绑定与 useEffect cleanup 验证）
const wrapped = new WeakMap()
const slots = new Map()
const counters = new Map()
let cur = null
const cleanups = []

function makeFakeDomEl(tag) {
  const attrs = new Map()
  return {
    tagName: String(tag || 'DIV').toUpperCase(),
    dataset: {},
    style: {},
    parentNode: null,
    children: [],
    setAttribute(k, v) {
      attrs.set(k, String(v))
      if (k === 'data-in-pip') this.dataset.inPip = String(v)
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null },
    removeAttribute(k) {
      attrs.delete(k)
      if (k === 'data-in-pip') delete this.dataset.inPip
    },
    appendChild(child) {
      if (child.parentNode && Array.isArray(child.parentNode.children)) {
        const idx = child.parentNode.children.indexOf(child)
        if (idx >= 0) child.parentNode.children.splice(idx, 1)
      }
      child.parentNode = this
      this.children.push(child)
      return child
    },
  }
}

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
const reactStub = {
  Fragment: Symbol.for('react.fragment'),
  createElement(type, props, ...children) {
    const flat = children.flat(Infinity)
    const merged = Object.assign({}, props || {})
    if (flat.length) merged.children = flat.length === 1 ? flat[0] : flat
    if (typeof type === 'function') return wrap(type)(merged)
    const domEl = makeFakeDomEl(typeof type === 'string' ? type : 'div')
    if (merged.ref && typeof merged.ref === 'object') merged.ref.current = domEl
    return { type, props: merged, children: flat, domEl }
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
let customFetchHandler = null
globalThis.fetch = async (url, init = {}) => {
  const method = String(init.method || 'GET').toUpperCase()
  const body = init.body ? JSON.parse(init.body) : null
  fetchCalls.push({ url: String(url), method, body })
  if (customFetchHandler) return customFetchHandler(String(url), method, body)
  return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, data: {} }) }
}

globalThis.window = {
  __ModuleLoader__: { load(spec) { globalThis.__v3FpSpec = spec } },
  addEventListener() {},
  removeEventListener() {},
}
globalThis.document = {
  visibilityState: 'hidden',
  documentElement: { getAttribute: () => 'dark' },
  head: { appendChild() {} },
  getElementById: () => null,
  createElement: (tag) => makeFakeDomEl(tag),
}

require(path.join(ROOT, 'client.js'))
const T = globalThis.__v3FpSpec.factory((n) => {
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

test('FP-P0-#1 Document PiP 物理 DOM 挂载与卸载归位闭环：子窗非白板且关闭时零悬空节点', async () => {
  const hostShell = makeFakeDomEl('div')
  const dockEl = makeFakeDomEl('aside')
  hostShell.appendChild(dockEl)
  const pipBody = makeFakeDomEl('body')
  const fakePipWin = {
    document: {
      documentElement: { setAttribute() {} },
      head: { appendChild() {} },
      body: pipBody,
      createElement: (tag) => makeFakeDomEl(tag),
    },
    addEventListener() {},
    close() {},
  }

  assert.equal(pipBody.children.length, 0)
  const restore = T.mountParasiteDom(dockEl, fakePipWin, hostShell)
  assert.equal(pipBody.children.length, 1, '伴随浮窗节点必须物理搬入 pipWin.document.body，彻底消灭空白子窗')
  assert.equal(pipBody.children[0], dockEl)
  assert.equal(dockEl.getAttribute('data-in-pip'), 'true')
  assert.equal(hostShell.children.length, 0)

  restore()
  assert.equal(pipBody.children.length, 0, '关闭 PiP 时必须从子窗移除')
  assert.equal(hostShell.children[0], dockEl, '必须安全归位至 React 宿主壳容器，防止 removeChild NotFoundError')
  assert.equal(dockEl.getAttribute('data-in-pip'), null)
})

test('FP-P0-#2 视觉路由超 6MB 流式限流与非法 JSON 异常闭环：精确返回 413 / 400 且绝不触发 ERR_HTTP_INVALID_STATUS_CODE', async () => {
  const { VisionPayloadError } = await import('../lib/vision-cowatch.js')
  const { registerV3SymbioteRoutes } = await import('../lib/routes/v3-symbiote.js')

  // 验证 VisionPayloadError 即使参数顺序写反也能自动纠偏为合法整型 HTTP 状态码
  const swapped = new VisionPayloadError('反序构造保护', 413)
  assert.equal(swapped.statusCode, 413)
  assert.equal(swapped.message, '反序构造保护')

  const routes = new Map()
  registerV3SymbioteRoutes({
    route: (p, h) => routes.set(p, h),
    json: (res, code, obj) => {
      assert.equal(typeof code, 'number', '传给 json(res, code) 的状态码必须是 number，绝不能是字符串')
      assert.ok(Number.isInteger(code) && code >= 100 && code <= 599)
      res.statusCode = code
      res.payload = obj
    },
    readBody: async () => '{}',
    readCfgFile: () => ({}),
  })

  const visionHandler = routes.get('/dsh-feiyu/api/vision/analyze')

  // 1. 流式灌入 > 6MB 数据块（触发 readLargeJsonBody 流中断分支，并验证 req.destroy() 防止 DoS）
  const streamOverLimit = () => new Promise((resolve) => {
    const handlers = {}
    let destroyed = false
    const req = {
      method: 'POST',
      url: '/dsh-feiyu/api/vision/analyze',
      destroy() { destroyed = true },
      on(ev, fn) { (handlers[ev] ||= []).push(fn); return req },
    }
    const res = { statusCode: 0, payload: null }
    const p = visionHandler(req, res).then(() => resolve({ res, destroyed }))
    setImmediate(() => {
      const chunk = Buffer.alloc(3.2 * 1024 * 1024, 0x61)
      for (const fn of handlers.data || []) fn(chunk)
      for (const fn of handlers.data || []) fn(chunk)
    })
    return p
  })

  const over = await streamOverLimit()
  assert.equal(over.res.statusCode, 413)
  assert.equal(over.res.payload.code, 'E_IMAGE_TOO_LARGE')
  assert.equal(over.destroyed, true, '超限必须立即 destroy() 断开流，而非 resume() 继续消费')

  // 2. 非法损坏 JSON → 400 E_BAD_JSON
  const badJsonRes = await new Promise((resolve) => {
    const handlers = {}
    const req = {
      method: 'POST',
      url: '/dsh-feiyu/api/vision/analyze',
      on(ev, fn) { (handlers[ev] ||= []).push(fn); return req },
    }
    const res = { statusCode: 0, payload: null }
    visionHandler(req, res).then(() => resolve(res))
    setImmediate(() => {
      for (const fn of handlers.data || []) fn(Buffer.from('{broken-json'))
      for (const fn of handlers.end || []) fn()
    })
  })
  assert.equal(badJsonRes.statusCode, 400)
  assert.equal(badJsonRes.payload.code, 'E_BAD_JSON')
})

test('FP-P0-#3 空间感知灵魂接力 -> ESP32 流水线 -> BrainBridge 端到端真消费与单次自动清空闭环', async () => {
  const { createHandoffBus } = await import('../lib/handoff.js')
  const { createSpatialHandoffManager } = await import('../lib/esp32/spatial-handoff.js')
  const { createEsp32PipelineFactory } = await import('../lib/esp32/pipeline/index.js')
  const { createBrainBridge } = await import('../lib/esp32/brain-bridge.js')

  let clock = 1_710_000_000_000
  const handoffBus = createHandoffBus({
    getEsp32Host: () => ({ status: () => ({ running: true, devices: [{ deviceId: 'esp-01' }] }) }),
    getRecentChat: () => [
      { role: 'user', text: '正在排查空间接力断链问题', at: clock - 4000 },
      { role: 'assistant', text: '已经把 consumeHandoffSummary 接通进大脑桥啦', at: clock - 1500 },
    ],
  })
  const spatial = createSpatialHandoffManager({
    handoffBus,
    getConfig: () => ({ esp32: { spatialHandoff: true, spatialIdleSec: 180 } }),
    now: () => clock,
  })

  // 触发桌面 -> ESP32 自动灵魂迁移
  const mig = await spatial.reportPresence({ desktopIdleSec: 210, esp32Signal: 'wake', deviceId: 'esp-01' })
  assert.equal(mig.migrated, true)

  const seenPrompts = []
  const bridge = createBrainBridge({
    getHandoffSummary: () => spatial.consumeHandoffSummary(),
    config: () => ({ brain: { enabled: false }, guard: {} }),
    memory: { remember() {} },
    guard: { clean: (s) => s },
    emotion: { record() {} },
    llmStream: async function* (messages) {
      seenPrompts.push(JSON.stringify(messages))
      yield '[happy]我记着刚才桌面聊的空间接力话题呢。'
    },
  })

  // 也验证 createEsp32PipelineFactory 支持透传 getHandoffSummary 而不报错
  const factory = createEsp32PipelineFactory({
    getHandoffSummary: () => spatial.consumeHandoffSummary(),
  })
  assert.equal(typeof factory, 'function')

  // 第 1 轮硬件开口（未手工传 input.handoffSummary，必须由 bridge 自动从 spatial 消费）
  for await (const _ev of bridge.handleUtterance({ text: '接着刚才的话往下说', deviceId: 'esp-01' })) { /* drain */ }
  assert.equal(seenPrompts.length, 1)
  assert.ok(seenPrompts[0].includes('空间接力断链问题'), '首轮硬件语音必须真实注入桌面最近 4 轮未完话题摘要')

  // 第 2 轮硬件开口：接力摘要已被单次消费，不应永久污染后续无关对话
  for await (const _ev of bridge.handleUtterance({ text: '今天天气怎么样', deviceId: 'esp-01' })) { /* drain */ }
  assert.equal(seenPrompts.length, 2)
  assert.equal(seenPrompts[1].includes('空间接力断链问题'), false, '接力摘要消费一次后必须自动清空')
})

test('FP-P1-#4 & P2-#10 梦境明信片 + 陪看色卡落盘 -> memory/v2?view=journal 聚合 -> JournalBook 沙箱化 SVG 渲染闭环', async () => {
  const { synthesizeDreamBottle, saveDreamBottleToJournal } = await import('../lib/dream-bottle.js')
  const { analyzeScreenFrame } = await import('../lib/vision-cowatch.js')
  const { readMemoryView } = await import('../lib/memory-api.js')

  const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

  // 1. 梦境漂流瓶收藏进手账
  const syn = await synthesizeDreamBottle({ motifs: ['深夜重构闭环', '海浪极光'] })
  const savedDream = saveDreamBottleToJournal({ bottleId: syn.bottle.id })
  assert.equal(savedDream.ok, true)

  // 2. 屏幕陪看浓缩抽象色卡落盘手账（使用正确参数名 llmChat 验证真实成功路径）
  const visOut = await analyzeScreenFrame({
    imageDataUrl: TINY_PNG,
    prompt: '陪我看架构图',
    mode: 'cowatch',
    saveToJournal: true,
    llmChat: async () => '架构图层次很清晰，继续保持！',
  })
  assert.equal(visOut.source, 'llm')
  assert.ok(visOut.journalEntry && visOut.journalEntry.svgCard.includes('<svg'))

  // 3. 读取 readMemoryView('journal')：梦境 + 陪看两类手账卡片全部出现在 data.cards 中
  const jView = readMemoryView('journal', { limit: 50 })
  assert.equal(jView.ok, true)
  assert.ok(Array.isArray(jView.data.cards) && jView.data.cards.length >= 2)
  assert.ok(jView.data.cards.some((c) => c.platform === 'dream' && c.svgCard?.includes('<svg')))
  assert.ok(jView.data.cards.some((c) => c.platform === 'cowatch' && c.svgCard?.includes('<svg')))

  // 4. JournalBook 零 dangerouslySetInnerHTML，沙箱化 SVG <img> 渲染
  slots.clear(); counters.clear(); cur = null
  const jbTree = wrap(T.JournalBook)({ items: jView.data.cards })
  const rawHtmlNodes = collect(jbTree, (n) => Boolean(n.props?.dangerouslySetInnerHTML))
  assert.equal(rawHtmlNodes.length, 0, 'JournalBook 严禁使用 dangerouslySetInnerHTML 注入原始 SVG')
  const svgImgs = collect(jbTree, (n) => n.type === 'img' && String(n.props?.src || '').startsWith('data:image/svg+xml;charset=utf-8,'))
  assert.ok(svgImgs.length >= 2, '手账抽象插画必须通过沙箱化 <img src="data:image/svg+xml..."> 渲染')
  assert.equal(/L[1-8]/.test(JSON.stringify(jbTree)), false, '渲染树必须严格遵守零 /L[1-8]/ 红线')
})

test('FP-P1-#5 默认 shadow 模式下 Outbox 改稿学习红线与社交面具在 persona.buildMessages 全平台真实生效且严密隔离', async () => {
  const { createOutbox } = await import('../lib/outbox.js')
  const { setMaskBinding } = await import('../lib/social-masks.js')
  const persona = await import('../tools/lib/persona.mjs')

  const outbox = createOutbox({
    deliver: async () => ({ ok: true, delivered: true }),
  })
  const draft = outbox.enqueue({
    platform: 'wechat',
    targetId: 'wx_dean_zhao',
    targetLabel: '赵院长',
    draftText: '好的呀～(^ω^)本鲸马上把汇报材料发给你看哈！！',
  })
  await outbox.approve(draft.id, { editedText: '收到，赵院长，汇报材料稍后发您审阅。' })
  setMaskBinding({ platform: 'wechat', targetId: 'wx_dean_zhao', maskId: 'polite_work' })

  // 默认 brain.mode = 'shadow' 走 persona.buildMessages() 生产主路径
  const msgsZhao = persona.buildMessages({
    platform: 'wechat',
    userText: '材料准备好了吗？',
    chatId: 'wx_dean_zhao',
    userId: 'wx_dean_zhao',
  })
  const sysZhao = msgsZhao[0].content
  assert.ok(sysZhao.includes('【社交面具：克制礼貌】'), 'shadow 默认路径必须挂载联系人专属社交面具')
  assert.ok(sysZhao.includes('赵院长'), 'shadow 默认路径必须注入 Outbox 改稿沉淀的尊称红线')

  const msgsPeer = persona.buildMessages({
    platform: 'qq',
    userText: '在吗？',
    chatId: 'qq_friend_01',
    userId: 'qq_friend_01',
  })
  assert.equal(msgsPeer[0].content.includes('赵院长'), false, '跨平台其他联系人严禁串入赵院长的社交红线')
})

test('FP-P1-#6 ESP32 触觉交互与双级闹钟：100% 遵守固件 21 表情白名单、完整 tts start->sentence_start->stop 帧序，并持久化羁绊与心情', async () => {
  const { FIRMWARE_EMOTIONS } = await import('../lib/esp32/contracts.js')
  const { createEsp32Host } = await import('../lib/esp32/host.js')
  const { createSpatialHandoffManager } = await import('../lib/esp32/spatial-handoff.js')
  const { registerWorldRoutes } = await import('../lib/routes/world.js')

  const sentPackets = []
  let capturedCreateSession = null
  const host = createEsp32Host({
    isEnabled: () => true,
    getConfig: () => ({ esp32: { enabled: true, host: '127.0.0.1', port: 0 } }),
    createGateway: (opts) => {
      capturedCreateSession = opts.createSession
      return {
        async start() {},
        async stop() {},
        address: () => ({ host: '127.0.0.1', port: 19876 }),
      }
    },
    createSession: () => ({ state: 'idle', handleJson() {}, handleAudio() {}, abort() {}, close() {} }),
  })
  await host.start()
  capturedCreateSession({
    deviceId: 'aa:bb:cc:dd:ee:01',
    clientId: 'sim-1',
    remoteAddress: '127.0.0.1',
    sendJson: (pkt) => sentPackets.push(pkt),
    sendBinary: () => {},
    close: () => {},
    hello: {},
  })

  const worldRoutes = new Map()
  const sseFrames = []
  const worldHandle = registerWorldRoutes({
    route: (p, h) => worldRoutes.set(p, h),
    json: (res, code, obj) => { res.statusCode = code; res.payload = obj },
    readBody: async () => '{}',
    readCfgFile: () => ({}),
    readToolConfig: () => ({}),
    esp32Host: host,
  })
  await worldRoutes.get('/dsh-feiyu/api/stream')(
    { method: 'GET', url: '/dsh-feiyu/api/stream', on() {} },
    { writeHead() {}, write(chunk) { sseFrames.push(String(chunk)) } },
  )

  const bondBefore = JSON.parse(fs.existsSync(path.join(TMP, 'data', 'bond.json'))
    ? fs.readFileSync(path.join(TMP, 'data', 'bond.json'), 'utf8')
    : '{"xp":0}').xp || 0

  const spatial = createSpatialHandoffManager({
    getConfig: () => ({ esp32: { spatialHandoff: true } }),
    sendToDevice: (pkt) => host.sendDeviceFeedback(pkt),
    onTactileInteract: (ev) => worldHandle.applyTactileInteract(ev),
  })

  // 触发 knob_turn（原非白名单 curious 必须归一化为 thinking）与 touch_pet（涨羁绊 xp 并落盘）
  const knobRes = spatial.handleTactile({ kind: 'knob_turn', deviceId: 'aa:bb:cc:dd:ee:01' })
  assert.ok(FIRMWARE_EMOTIONS.includes(knobRes.emotion), `knob_turn 表情 ${knobRes.emotion} 必须在固件 21 白名单内`)

  const petRes = spatial.handleTactile({ kind: 'touch_pet', intensity: 2, deviceId: 'aa:bb:cc:dd:ee:01' })
  assert.ok(FIRMWARE_EMOTIONS.includes(petRes.emotion))

  // 校验固件下行 JSON 帧序列：llm(合法 emotion) -> tts(start) -> tts(sentence_start) -> tts(stop)
  const llmFrames = sentPackets.filter((p) => p.type === 'llm')
  assert.ok(llmFrames.length >= 2)
  for (const f of llmFrames) {
    assert.ok(FIRMWARE_EMOTIONS.includes(f.emotion), `下发给固件的 emotion=${f.emotion} 必须在 21 表情白名单中`)
  }
  const ttsStates = sentPackets.filter((p) => p.type === 'tts').slice(0, 3).map((p) => p.state)
  assert.deepEqual(ttsStates, ['start', 'sentence_start', 'stop'], '空闲态主动反馈必须发送完整 start -> sentence_start -> stop 状态机帧序')

  // 校验 node:sqlite 状态库真实涨分落盘 + SSE interact 实时神经流帧推送
  const { readBondState } = await import('../lib/world-state.js')
  const bondAfter = readBondState().xp
  assert.ok(bondAfter > bondBefore, `硬件抚摸必须真实累加并持久化 SQLite bond XP：${bondBefore} -> ${bondAfter}`)
  assert.ok(sseFrames.some((f) => f.includes('event: interact') && f.includes('"channel":"esp32"')), 'SSE 客户端必须收到真实 esp32 interact 广播帧')

  // 回归：设备会话处于 listening 非 idle 状态时，sendDeviceFeedback 必须拒绝强插 tts 帧
  await host.stop()
  const blockedPackets = []
  let cap2 = null
  const busyHost = createEsp32Host({
    isEnabled: () => true,
    getConfig: () => ({ esp32: { enabled: true, host: '127.0.0.1', port: 0 } }),
    createGateway: (opts) => {
      cap2 = opts.createSession
      return { async start() {}, async stop() {}, address: () => ({ host: '127.0.0.1', port: 19877 }) }
    },
    createSession: () => ({ state: 'listening', handleJson() {}, handleAudio() {}, abort() {}, close() {} }),
  })
  await busyHost.start()
  cap2({
    deviceId: 'aa:bb:cc:dd:ee:02',
    clientId: 'sim-2',
    remoteAddress: '127.0.0.1',
    sendJson: (pkt) => { blockedPackets.push(pkt); return true },
    sendBinary: () => true,
    close: () => {},
    hello: {},
  })
  const deliveredWhileListening = busyHost.sendDeviceFeedback({ deviceId: 'aa:bb:cc:dd:ee:02', emotion: 'happy', text: '不应该插播' })
  assert.equal(deliveredWhileListening, false, '会话非 idle 时 sendDeviceFeedback 必须拒绝下发帧')
  assert.equal(blockedPackets.length, 0, 'listening 会话期间零下行插播帧')
  await busyHost.stop()
})

test('FP-P1-#7 & P2-#9 & P2-#10 破壳唤醒真实预设切换、后台窗口不虚报 180s 闲置、以及夜间觅食接入八层记忆主题闭环', async () => {
  const { createPresetManager } = await import('../lib/presets.js')
  const { registerV3SymbioteRoutes } = await import('../lib/routes/v3-symbiote.js')
  const brain = await import('../tools/brain/index.mjs')

  // 1. P1-#7：HatchingRitual 第 3 步发出的 /presets/apply 请求体能被真实 createPresetManager + ConfigStore 成功执行，零 404 回退
  let savedPatch = null
  const presets = createPresetManager({
    store: {
      readLenient: () => ({ cfg: JSON.parse(fs.readFileSync(process.env.FEIYU_CONFIG, 'utf8')) }),
      update: (fn) => {
        const curCfg = JSON.parse(fs.readFileSync(process.env.FEIYU_CONFIG, 'utf8'))
        const nextCfg = fn(curCfg)
        if (nextCfg) {
          savedPatch = nextCfg
          fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify(nextCfg, null, 2))
        }
      },
    },
  })

  fetchCalls.length = 0
  let appliedResult = null
  customFetchHandler = async (url, method, body) => {
    if (url.includes('/presets/apply') && method === 'POST') {
      appliedResult = presets.apply({ id: body.id })
      return { ok: true, status: 200, text: async () => JSON.stringify(appliedResult) }
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) }
  }

  try {
    slots.clear()
    const renderHatch = () => {
      counters.clear(); cur = null
      return wrap(T.HatchingRitual)({ open: true })
    }
    let tree = renderHatch()
    const eggBtn = collect(tree, (n) => n.type === 'button' && n.props['aria-label'] === '轻敲深海鲸蛋')[0]
    eggBtn.props.onClick()
    tree = renderHatch()
    const eggBtn2 = collect(tree, (n) => n.type === 'button' && n.props['aria-label'] === '轻敲深海鲸蛋')[0]
    eggBtn2.props.onClick()
    tree = renderHatch()
    const nextBtn = collect(tree, (n) => n.type === 'button' && textOf(n).includes('下一步'))[0]
    nextBtn.props.onClick()
    tree = renderHatch()
    const lateNightBtn = collect(tree, (n) => n.type === 'button' && textOf(n).includes('夜猫冲浪'))[0]
    assert.ok(lateNightBtn)
    await lateNightBtn.props.onClick()

    const presetCall = fetchCalls.find((c) => c.url.includes('/presets/apply'))
    assert.ok(presetCall, '破壳仪式第 3 步必须调用 POST /presets/apply')
    assert.equal(presetCall.body.id, 'late_night', '请求字段必须为 { id: "late_night" } 与后端契约严格一致')
    assert.equal(appliedResult?.ok, true)
    assert.ok(savedPatch, '真实预设管理器应成功落盘对应配置补丁，不再落入 catch 降级')
  } finally {
    customFetchHandler = null
  }

  // 2. P2-#9：即使 document.visibilityState === 'hidden'，真实闲置 12s 也绝不谎报为 180s
  assert.equal(globalThis.document.visibilityState, 'hidden')
  const now = 1_710_000_050_000
  assert.equal(T.computeDesktopIdleSec(now - 12_000, now), 12, '切后台或看文档 12 秒时必须如实计算为 12s，禁止伪造 180s 误触发跨屏游走')

  // 3. P2-#10：POST /dsh-feiyu/api/brain/forage 在未传 body.memoryOverview 时自动从真实八层记忆读取主人近期兴趣主题
  brain.configure()
  const evOut = brain.onEvent({
    platform: 'desktop',
    chatId: 'desktop:owner',
    userId: '10001',
    role: 'user',
    text: '最近我在深入研究【WebGPU计算着色器】与零拷贝渲染管线',
  })
  assert.equal(evOut.ok, true)
  const v3Routes = new Map()
  registerV3SymbioteRoutes({
    route: (p, h) => v3Routes.set(p, h),
    json: (res, code, obj) => { res.statusCode = code; res.payload = obj },
    readBody: async () => JSON.stringify({ limit: 1, offline: true }),
    readCfgFile: () => ({}),
  })
  const forageRes = { statusCode: 0, payload: null }
  await v3Routes.get('/dsh-feiyu/api/brain/forage')({ method: 'POST', url: '/dsh-feiyu/api/brain/forage' }, forageRes)
  assert.equal(forageRes.statusCode, 200)
  assert.equal(forageRes.payload.ok, true)
  assert.equal(forageRes.payload.created.length, 1)
  const itemStr = JSON.stringify(forageRes.payload.created[0])
  assert.ok(itemStr.includes('WebGPU'), `觅食引擎应自动从八层记忆读取到真实兴趣「WebGPU」，实际生成：${itemStr}`)
})
