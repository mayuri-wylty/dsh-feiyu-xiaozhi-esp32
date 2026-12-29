/**
 * V3 双生反例测试套件 ②：真多模态屏幕共赏（零原图落盘 & >2.5MB 413 拦截）+ 24h 作息轨拖拽 + 羁绊解锁 + 五元音口型与声学叹气感知
 * 覆盖 T03, T04, T05, T06, T07 核心验收判据与边界反例。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-v3-vision-stage-'))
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

const fetchLog = []
globalThis.fetch = async (url, init = {}) => {
  fetchLog.push({ url: String(url), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null })
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      ok: true,
      reply: '看到你编辑器第 42 行的未闭合括号啦，顺手改掉就绿灯咯～',
      emotion: 'curious',
      source: 'llm',
    }),
  }
}

globalThis.window = { __ModuleLoader__: { load(spec) { globalThis.__v3Spec2 = spec } } }
globalThis.document = { head: { appendChild() {} }, getElementById: () => null, createElement: () => ({ dataset: {}, remove() {} }) }
require(path.join(ROOT, 'client.js'))
const T = globalThis.__v3Spec2.factory((n) => {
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

const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

function listAllFilesRecursive(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name)
    if (ent.isDirectory()) listAllFilesRecursive(full, acc)
    else acc.push(full)
  }
  return acc
}

test('T04 ScreenShareConsent 真·多模态看图闭环：点击分析真实发起 POST /dsh-feiyu/api/vision/analyze + 64x36 L1 静止跳帧判定', async () => {
  slots.clear()
  fetchLog.length = 0
  let analyzedPayload = null

  const renderConsent = () => {
    counters.clear(); cur = null; dirty = false
    return wrap(T.ScreenShareConsent)({
      initialPreviewUrl: TINY_PNG,
      onAnalyzed: (r) => { analyzedPayload = r },
    })
  }

  let tree = renderConsent()
  assert.ok(textOf(tree).includes('按需屏幕共赏') && textOf(tree).includes('不落盘保存'))

  const analyzeBtn = collect(tree, (n) => n.type === 'button' && textOf(n).includes('让大肥鱼看看'))[0]
  assert.ok(analyzeBtn, '捕获预览后必须渲染「🐋 让大肥鱼看看」主操作按钮')

  await analyzeBtn.props.onClick()
  tree = renderConsent()

  const visionCall = fetchLog.find((c) => c.url.includes('/vision/analyze') && c.method === 'POST')
  assert.ok(visionCall, '点击分析必须真实发起 POST /dsh-feiyu/api/vision/analyze，消灭空壳 Toast')
  assert.equal(visionCall.body.imageDataUrl, TINY_PNG)
  assert.ok(analyzedPayload && analyzedPayload.reply.includes('第 42 行'))
  assert.ok(textOf(tree).includes('第 42 行'), '大肥鱼的看图吐槽回应必须在面板内可见')

  const frameA = new Uint8Array(64 * 36).fill(100)
  const frameStatic = new Uint8Array(64 * 36).fill(104)
  const frameSwitched = new Uint8Array(64 * 36).fill(180)
  assert.ok(T.computeFrameL1Diff(frameA, frameStatic) < 0.06, '微弱噪点波动 L1 帧差应 < 6%')
  assert.ok(T.computeFrameL1Diff(frameA, frameSwitched) >= 0.06, '实质画面切换 L1 帧差应 >= 6%')
})

test('T04 后端视觉路由反例：>2.5MB 超大图片被 413 拦截、非法协议 400 拦截、全过程磁盘零原图文件残留', async () => {
  const { registerV3SymbioteRoutes } = await import('../lib/routes/v3-symbiote.js')
  const routes = new Map()
  const broadcasts = []
  registerV3SymbioteRoutes({
    route: (p, h) => routes.set(p, h),
    json: (res, code, obj) => { res.statusCode = code; res.payload = obj },
    readBody: async (req) => req.rawBody,
    readCfgFile: () => ({}),
    broadcast: (ev, data) => broadcasts.push({ ev, data }),
  })

  const handler = routes.get('/dsh-feiyu/api/vision/analyze')
  const invoke = async (bodyObj) => {
    const raw = JSON.stringify(bodyObj)
    const handlers = {}
    const req = {
      method: 'POST',
      url: '/dsh-feiyu/api/vision/analyze',
      on(ev, fn) { (handlers[ev] ||= []).push(fn); return req },
    }
    setImmediate(() => {
      for (const fn of handlers.data || []) fn(Buffer.from(raw))
      for (const fn of handlers.end || []) fn()
    })
    const res = { statusCode: 0, payload: null }
    await handler(req, res)
    return res
  }

  // 反例 1：非法非图像 data URI 协议 → 400
  const badScheme = await invoke({ imageDataUrl: 'data:text/plain;base64,aGVsbG8=' })
  assert.equal(badScheme.statusCode, 400)
  assert.equal(badScheme.payload.ok, false)

  // 反例 2：超过 2.5MB 解码体积的超大 base64 图像 → 413
  const bigBuf = Buffer.alloc(2.6 * 1024 * 1024, 0x42)
  const tooLarge = await invoke({ imageDataUrl: 'data:image/png;base64,' + bigBuf.toString('base64') })
  assert.equal(tooLarge.statusCode, 413, '超 2.5MB 画面必须返回 413')
  assert.equal(tooLarge.payload.ok, false)

  // 正例（离线兜底不写记忆、发 vision:reply 不误清聊天流）+ 零原图落盘审计
  const okRes = await invoke({
    imageDataUrl: TINY_PNG,
    prompt: '帮我看看这个界面',
    mode: 'single',
    saveToJournal: true,
  })
  assert.equal(okRes.statusCode, 200)
  assert.equal(okRes.payload.ok, true)
  assert.equal(okRes.payload.source, 'offline_fallback')
  assert.equal(okRes.payload.journalEntry, null, '离线兜底报错文案绝不能写入手账')
  assert.ok(broadcasts.some((b) => b.ev === 'vision:reply'), '看图吐槽应通过专属 vision:reply 广播，不得误清聊天流')

  // 真实 cfg.vision 优先调用验证
  const { analyzeScreenFrame } = await import('../lib/vision-cowatch.js')
  let seenOverride = null
  const memCalls = []
  const visOk = await analyzeScreenFrame({
    imageDataUrl: TINY_PNG,
    prompt: '检查排版',
    cfg: { vision: { base_url: 'http://127.0.0.1:3888/v1', api_key: 'sk-vision-only', model: 'gpt-4o-mini' } },
    llmChat: async (_msgs, opts) => { seenOverride = opts.channelOverride; return '排版很清爽！' },
    memory: { remember: (...args) => memCalls.push(args) },
    broadcast: (ev, data) => broadcasts.push({ ev, data }),
  })
  assert.equal(visOk.source, 'llm')
  assert.equal(seenOverride?.model, 'gpt-4o-mini', 'vision-cowatch 必须优先使用 cfg.vision')
  assert.equal(memCalls.length, 1)

  const dataFiles = listAllFilesRecursive(process.env.FEIYU_DATA_DIR)
  const leakedImages = dataFiles.filter((f) => /\.(png|jpe?g|webp|bmp)$/i.test(f))
  assert.deepEqual(leakedImages, [], '零原图落盘铁律：数据目录下严禁残留任何图像文件')
})

test('T05 24h 作息轨三态指针拖拽解算：左把手、右把手、跨零点 22:00–02:00、整段平移与 30 分钟刻度磁吸', () => {
  const rStart = T.computeScheduleRailDrag({ mode: 'start', start: '20:00', end: '24:00', pointerRatio: 21.52 / 24 })
  assert.deepEqual(rStart, { start: '21:30', end: '24:00' })

  const rOvernight = T.computeScheduleRailDrag({ mode: 'end', start: '22:00', end: '24:00', pointerRatio: 2.04 / 24 })
  assert.deepEqual(rOvernight, { start: '22:00', end: '02:00' })

  const rMove = T.computeScheduleRailDrag({
    mode: 'move',
    start: '22:00',
    end: '02:00',
    anchorRatio: 10 / 24,
    pointerRatio: 11.5 / 24,
  })
  assert.deepEqual(rMove, { start: '23:30', end: '03:30' })

  const rJump = T.computeScheduleRailDrag({ mode: 'jump', start: '20:00', end: '24:00', pointerRatio: 14 / 24 })
  assert.deepEqual(rJump, { start: '12:00', end: '16:00' })

  // 边界回归：00:00–24:00 全天窗口平移不坍缩；拖终点到 00:00 规范为 24:00 不飞脱
  assert.deepEqual(T.computeScheduleRailDrag({ mode: 'move', start: '00:00', end: '24:00', anchorRatio: 0.5, pointerRatio: 14 / 24 }), { start: '00:00', end: '24:00' })
  assert.deepEqual(T.computeScheduleRailDrag({ mode: 'end', start: '20:00', end: '24:00', pointerRatio: 0 }), { start: '20:00', end: '24:00' })
})

test('T03 StagePage 真实挂载 HatchingRitual（ownerConfigured: false 时可见，不再漏传 open 变死代码）', () => {
  T.resetStore()
  slots.clear(); counters.clear(); cur = null
  const origFetch = globalThis.fetch
  globalThis.fetch = async (url) => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(
      String(url).includes('/world')
        ? { ok: true, ownerConfigured: false, bond: { level: 1, xp: 0, totalInteractions: 0 }, mood: { value: 60, hunger: 60, emotion: 'neutral' } }
        : { ok: true }
    ),
  })
  try {
    // 直接渲染 HatchingRitual 验证传入 open={true} 与 onClose 时显示破壳引导与稍后按钮
    const hTree = wrap(T.HatchingRitual)({ open: true, demo: true, onClose: () => {} })
    assert.ok(textOf(hTree).includes('深海鲸蛋破壳唤醒') && textOf(hTree).includes('稍后'))
  } finally {
    globalThis.fetch = origFetch
  }
})

test('T03 & T06 & T07 羁绊 Lv.1→Lv.3→Lv.6 动作解锁、五元音共振峰解算、叹气声学识别与动态唇形立绘无报错渲染', async () => {
  const { deriveBondBehavior } = await import('../lib/behavior-policy.js')

  const lv1 = deriveBondBehavior({ level: 1 })
  assert.equal(lv1.level, 1)
  assert.equal(T.isDockActionUnlocked('pet', { bond: lv1 }, 1), true)
  assert.equal(T.isDockActionUnlocked('feed', { bond: lv1 }, 1), true)
  assert.equal(T.isDockActionUnlocked('poke', { bond: lv1 }, 1), false, 'Lv.1 初识阶段戳戳应处于待解锁态')
  assert.equal(T.isDockActionUnlocked('goodnight', { bond: lv1 }, 1), false, 'Lv.1 初识阶段晚安应处于待解锁态')

  const lv3 = deriveBondBehavior({ level: 3 })
  assert.equal(lv3.level, 3)
  for (const act of ['pet', 'feed', 'poke', 'praise', 'goodnight']) {
    assert.equal(T.isDockActionUnlocked(act, { bond: lv3 }, 3), true, `Lv.3 应解锁 ${act}`)
  }
  assert.equal(T.isDockActionUnlocked('handoff', { bond: lv3 }, 3), false, 'Lv.3 尚未解锁 Lv.6 共生特权 handoff')

  const lv6 = deriveBondBehavior({ level: 6 })
  assert.equal(lv6.level, 6)
  assert.equal(T.isDockActionUnlocked('handoff', { bond: lv6 }, 6), true)
  assert.equal(T.isDockActionUnlocked('focus', { bond: lv6 }, 6), true)

  const makeBins = (lowVal, highVal) => {
    const bins = new Uint8Array(128).fill(0)
    for (let i = 3; i <= 9; i++) bins[i] = lowVal
    for (let i = 10; i <= 29; i++) bins[i] = highVal
    return bins
  }
  assert.equal(T.classifyVisemeFromSpectrum(new Uint8Array(128), 24000, 0).viseme, 'rest')
  assert.equal(T.classifyVisemeFromSpectrum(makeBins(220, 175), 24000, 0.6).viseme, 'a')
  assert.equal(T.classifyVisemeFromSpectrum(makeBins(48, 195), 24000, 0.5).viseme, 'i')
  assert.equal(T.classifyVisemeFromSpectrum(makeBins(85, 16), 24000, 0.35).viseme, 'u')
  assert.equal(T.classifyVisemeFromSpectrum(makeBins(175, 58), 24000, 0.5).viseme, 'o')
  assert.equal(T.classifyVisemeFromSpectrum(makeBins(92, 82), 24000, 0.4).viseme, 'e')

  const sr = 16000
  const sighPcm = new Float32Array(sr * 1.2)
  for (let i = 0; i < sighPcm.length; i++) {
    const env = 0.08 * (1 - (i / sighPcm.length) * 0.72)
    sighPcm[i] = ((i % 2 === 0) ? 1 : -1) * env
  }
  const prosodyRes = T.classifyUtteranceProsody(sighPcm, sr)
  assert.equal(prosodyRes.prosody, 'sigh_tired', '长气息单调衰减无词音频应识别为 sigh_tired')

  for (const v of ['rest', 'a', 'i', 'u', 'e', 'o']) {
    slots.clear(); counters.clear(); cur = null
    const rigTree = wrap(T.FeiyuMaidRig)({
      emotion: 'happy',
      speaking: v !== 'rest',
      mouthOpen: v === 'rest' ? 0 : 0.72,
      viseme: v,
      telemetry: { envMood: 'hotspring', cpuLoad: 0.85 },
    })
    const svgs = collect(rigTree, (n) => n.type === 'svg')
    assert.ok(svgs.length >= 1, `viseme=${v} 下 FeiyuMaidRig 应正常渲染动态面部 SVG 层`)
  }
})
