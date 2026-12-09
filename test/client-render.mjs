/**
 * client.js 渲染测试 —— 用一个极小的 hooks 运行时 + 假 fetch，
 * 把「大肥鱼」设置页真正渲染一遍（含数据回来后的一次重渲染），
 * 目的是在没起 DSH 的情况下抓出 TypeError / 白屏这类问题。
 *
 * 跑法：node test/client-render.mjs
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

// ── 假数据：和真实 /api/* 返回同形状 ──────────────────────────────────────
const CONFIG = {
  platforms: { bilibili: true, qq: true, wechat: false, douyin: true },
  owner: { qq: '3082864371', name: '友利奈绪', mid: '3493288510228945', wechat: '' },
  night: { windows: [{ start: '20:00', end: '24:00', wakes: 2 }] },
  quota: { shareDaily: 3 },
  douyin: { maxPerRun: 2 },
  qq: { voice_chance: 0.5 },
  voice: { ref_audio_path: 'D:/AI_Code/小智机器人/GPT-SoVITS/models/sunshine_girl/sunshine_girl.wav' },
  // 后端 /config 对 llm 段脱敏：删 api_key，加 hasKey
  llm: { base_url: 'https://api.deepseek.com/v1', model: 'deepseek-chat', hasKey: false },
}
const VOICES = [
  { name: 'sunshine_girl', ref_audio_path: 'D:/AI_Code/小智机器人/GPT-SoVITS/models/sunshine_girl/sunshine_girl.wav', prompt_text: '参考文本', has_prompt: true },
  { name: 'mute', ref_audio_path: 'D:/AI_Code/小智机器人/GPT-SoVITS/models/mute/mute.wav', prompt_text: '', has_prompt: false },
]
const RESPONSES = {
  '/dsh-feiyu/api/config': { ok: true, config: CONFIG, voices: VOICES, configPath: 'C:/Users/x/.dsh/feiyu.config.json' },
  '/dsh-feiyu/api/persona': { ok: true, text: '我是大肥鱼。' },
  '/dsh-feiyu/api/memory': {
    ok: true,
    stats: { episodes: 12, lore: 3, facts: 4 },
    recent: [
      { role: 'user', text: '在吗', chatId: 'qq:3082864371', platform: 'qq' },
      { role: 'assistant', text: '在的，主人。', chatId: 'qq:3082864371', platform: 'qq' },
    ],
  },
  '/dsh-feiyu/api/status': {
    ok: true, today: '2026-10-24', scheduler: { ok: true, reason: '已启动' },
    sharesToday: 1, sharesMax: 3, commentsToday: 4, mood: { value: 62, hunger: 12 },
    dryRun: false, selftestPassed: true, ownerSet: true, configPath: 'C:/Users/x/.dsh/feiyu.config.json',
  },
  '/dsh-feiyu/api/services': { ok: true, services: { qq: { running: true, pid: 1234 }, wechat: { running: false, pid: null } } },
  // 首屏待处理清单（T05 诊断注册表）：默认无待处理项
  '/dsh-feiyu/api/doctor': {
    ok: true, checkedAt: 1733100000000,
    counts: { blocker: 0, warn: 0, info: 0 }, entries: [], fixable: [],
  },
  '/dsh-feiyu/api/esp32/status': {
    ok: true, enabled: true, running: true,
    address: { address: '192.168.1.20', family: 'IPv4', port: 8765 },
    publicHost: '192.168.1.20',
    otaUrl: 'http://192.168.1.20:8765/xiaozhi/ota/',
    tokenSet: true,
    asrAvailable: true,
    devices: [{
      deviceId: 'aa:bb:cc', clientId: 'c1', sessionId: 's1', state: 'listening',
      connectedAt: Date.now() - 60_000, lastSeenAt: Date.now() - 3_000, remoteAddress: '192.168.1.50',
    }],
    lastError: 'connect ECONNREFUSED 127.0.0.1:8765',
  },
  '/dsh-feiyu/api/esp32/avatar': {
    ok: true,
    packs: [
      { packId: 'assets-0123456789abcdef', name: 'Hiyori 示例', sizeBytes: 2874311, emotions: 21, missing: [], createdAt: 1731400000000, spec: { width: 120, height: 120, fps: 12 }, kept: ['srmodels'], ok: true, warnings: [] },
      { packId: 'assets-fedcba9876543210', name: '坏包', sizeBytes: 10, emotions: 0, missing: ['neutral'], createdAt: 1731400000001, ok: false, error: '形象包缺少 srmodels：推上去唤醒词会失效', warnings: [] },
    ],
    ffmpeg: { found: false, path: '' },
  },
  // 故意保留：若设置页回退到拉日志，下面「最近对话 / 耗时」的反向断言会立刻抓到
  '/dsh-feiyu/api/esp32/log?device=aa%3Abb%3Acc&limit=20': {
    ok: true, device: 'aa:bb:cc', limit: 20,
    rows: [
      { deviceId: 'aa:bb:cc', role: 'user', text: '你好小智', meta: {} },
      { deviceId: 'aa:bb:cc', role: 'assistant', text: '我在呢', meta: { latency: { vadMs: 120, asrMs: 340, llmFirstMs: 500, ttsFirstMs: 200, totalMs: 1400 } } },
    ],
  },
}

// ── 极小 React ────────────────────────────────────────────────────────────
function createElement(type, props, ...children) {
  const flat = []
  for (const c of children.flat(Infinity)) flat.push(c)
  const merged = Object.assign({}, props || {})
  if (flat.length) merged.children = flat.length === 1 ? flat[0] : flat
  // 函数组件就地展开（Card / Row / Switch 都不带 hooks，展开是安全的）
  if (typeof type === 'function') return type(merged)
  return { type, props: merged, children: flat }
}

const state = []
const effects = []
let hookIndex = 0
let dirty = false

const reactStub = {
  createElement,
  useState(init) {
    const i = hookIndex++
    if (!(i in state)) state[i] = typeof init === 'function' ? init() : init
    return [state[i], (v) => {
      const next = typeof v === 'function' ? v(state[i]) : v
      if (next !== state[i]) { state[i] = next; dirty = true }
    }]
  },
  useEffect(fn, deps) {
    const i = hookIndex++
    const prev = effects[i]
    const changed = !prev || !deps || !prev.deps || deps.some((d, k) => d !== prev.deps[k])
    if (!changed) return
    if (prev && typeof prev.cleanup === 'function') prev.cleanup()
    const cleanup = fn()
    effects[i] = { deps, cleanup }
  },
  useCallback(fn, deps) {
    const i = hookIndex++
    const prev = state[i]
    const changed = !prev || !deps || !prev.deps || deps.some((d, k) => d !== prev.deps[k])
    if (changed) state[i] = { deps, fn }
    return state[i].fn
  },
  useRef(v) { const i = hookIndex++; if (!(i in state)) state[i] = { current: v }; return state[i] },
}

// ── 环境桩 ────────────────────────────────────────────────────────────────
globalThis.window = { __ModuleLoader__: { load(spec) { globalThis.__spec = spec } } }
const styleTags = []
globalThis.document = {
  head: { appendChild: (el) => styleTags.push(el) },
  getElementById: () => null,
  createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
}
let fetchCalls = []
let fetchPosts = []
// 设置页不再拉 /esp32/log（对话记录与耗时指标迁到「大肥鱼 · 世界」）：全程记账，文件末尾断言一次都没发生过。
const esp32LogCalls = []
// 设置弹窗的 close 回调：跳去「世界 / 记忆」成功后才会被调用
const closeCalls = []
const hostProps = { close: () => { closeCalls.push(1) } }
globalThis.fetch = async (url, init) => {
  fetchCalls.push(url)
  if (String(url).includes('/esp32/log')) esp32LogCalls.push(url)
  if (init && init.method === 'POST') {
    fetchPosts.push({ url, body: init.body })
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) }
  }
  const data = RESPONSES[url]
  if (!data) return { ok: false, status: 404, text: async () => JSON.stringify({ ok: false, error: 'no fixture: ' + url }) }
  return { ok: true, status: 200, text: async () => JSON.stringify(data) }
}
globalThis.setTimeout = ((orig) => (fn, ms) => (ms > 500 ? 0 : orig(fn, ms)))(globalThis.setTimeout)

// ── 装载 client.js，取出注册的组件 ────────────────────────────────────────
require(process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js'))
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
    register: (opts, C) => { if (opts && opts.name === 'settings.section' && opts.id === 'dsh-feiyu') Component = C; return () => {} },
  },
})
assert.equal(typeof Component, 'function', '没拿到设置页组件')

// ── 渲染直到稳定（数据回来后会有一次重渲染）────────────────────────────────
const flush = () => new Promise((r) => setTimeout(r, 0))
let tree = null
for (let pass = 0; pass < 12; pass++) {
  hookIndex = 0
  dirty = false
  tree = Component(hostProps)
  await flush()
  await flush()
  if (!dirty) break
}

const dump = JSON.stringify(tree)
const textOf = (node) => {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  const kids = (node.children || []).map(textOf).join(' ')
  const inner = node.props && node.props.children != null ? ' ' + String(node.props.children) : ''
  return kids + inner
}
const allText = (node) => {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  const own = node.props ? Object.entries(node.props)
    .filter(([k, v]) => typeof v === 'string' && k !== 'className' && k !== 'style')
    .map(([, v]) => v).join(' ') : ''
  return own + ' ' + (node.children || []).map(allText).join(' ')
}

assert.ok(!dump.includes('载入失败'), '不该走到错误态：' + allText(tree).slice(0, 200))
const text = allText(tree)
for (const must of ['大肥鱼', '演练', '真发', '体检', '主人', '音色', '微信', '作息', '角色设定']) {
  assert.ok(text.includes(must), '缺少区块：' + must)
}
for (const must of ['3082864371', 'sunshine_girl', '20:00', '生物钟 运行中']) {
  assert.ok(text.includes(must), '缺少数据：' + must)
}
assert.ok(!text.includes('记忆库'), '旧「记忆库」卡应已删除（并入记忆页）')
assert.ok(!fetchCalls.some((u) => u.includes('/memory/v2')), '没切到记忆页时不得预拉 v2 记忆数据')
// T7：旧的「运行状态 / 平台开关 / 连接中心」三张卡与 基础/平台/高级 分组已删除
for (const gone of ['运行状态', '平台开关', '连接中心', '跑一次体检', '干跑（总闸）']) {
  assert.ok(!text.includes(gone), 'T7 后不应再有：' + gone)
}
const collect = (node, predicate, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && predicate(node)) acc.push(node)
  for (const k of node.children || []) collect(k, predicate, acc)
  return acc
}
const hasCls = (n, c) => String((n.props && n.props.className) || '').split(/\s+/).includes(c)
const byCls = (root, c) => collect(root, (n) => hasCls(n, c))
const byId = (root, id) => collect(root, (n) => n.props.id === id)[0]
assert.equal(byCls(tree, 'fy-group').filter((n) => !hasCls(n, 'sub')).length, 0, '不应再有顶层折叠分组（基础/平台/高级）')
assert.ok(!/fy-hint|fy-sw-desc|fy-sub|fy-grid/.test(dump), '整页不得出现灰字说明类 fy-hint / fy-sw-desc / fy-sub / 旧开关网格')

// ── T7 布局：状态条 → 5 通道卡（B站、抖音、QQ、微信、小智ESP32）→ 通用区 → 自由度区 ──
const CH_IDS = ['fy-ch-bili', 'fy-ch-douyin', 'fy-qq', 'fy-wechat', 'fy-esp32']
const flatKids = (kids) => kids.flatMap((n) => (n && typeof n === 'object' ? (n.type === undefined ? flatKids(n.children || []) : [n]) : []))
const panelKids = flatKids(tree.children || [])
const kidIdx = (pred) => panelKids.findIndex(pred)
const chans = byCls(tree, 'fy-channel')
assert.deepEqual(chans.map((n) => n.props.id), CH_IDS, '通道卡顺序应为 B站、抖音、QQ、微信、小智ESP32')
for (const c of chans) {
  assert.ok(byCls(byCls(c, 'fy-card-head')[0], 'fy-card-title')[0].children.some((k) => k && k.props && /^fy-dot-(ok|warn|off|idle)$/.test(k.props.className)), c.props.id + ' 卡头应有 StatusDot')
}
const sbIdx = kidIdx((n) => hasCls(n, 'fy-statusbar'))
const order = CH_IDS.map((id) => kidIdx((n) => n.props.id === id))
assert.ok(sbIdx >= 0 && sbIdx < order[0], '状态条在通道卡之前（置顶）')
assert.deepEqual(order, [...order].sort((a, b) => a - b), '通道卡按序排列')
const idxOfTitle = (t) => kidIdx((n) => byCls(n, 'fy-card-title').some((x) => (x.children || []).includes(t)))
const gen = ['主人', '大脑（LLM）', '音色', '角色设定'].map(idxOfTitle)
assert.ok(gen.every((i) => i > order[4]), '通用区在通道卡之后：' + gen)
assert.deepEqual(gen, [...gen].sort((a, b) => a - b), '通用区顺序：主人、大脑、音色、角色设定')
const zoneIdx = kidIdx((n) => byCls(n, 'fy-zone-head').some((x) => allText(x).includes('完全自由')))
const expIdx = kidIdx((n) => byCls(n, 'fy-zone-head').some((x) => allText(x).includes('实验功能')))
const restIdx = idxOfTitle('作息')
assert.ok(zoneIdx > gen[3] && expIdx > zoneIdx && restIdx > expIdx, '自由度区：完全自由 → 实验功能 → 作息，都在通用区之后')
const zone = byCls(tree, 'fy-zone').find((z) => allText(z).includes('完全自由'))
assert.equal(byCls(zone, 'fy-zone-head')[0].props['aria-expanded'], 'false', '完全自由默认折叠')
assert.ok(allText(byCls(zone, 'fy-zone-head')[0]).includes('完全自由'))
// T10：实验功能默认折叠，四项高风险开关默认全关
const exp = byCls(tree, 'fy-zone').find((z) => allText(z).includes('实验功能'))
assert.equal(byCls(exp, 'fy-zone-head')[0].props['aria-expanded'], 'false', '实验功能默认折叠')
const expSw = collect(exp, (n) => n.type === 'button' && n.props.role === 'switch')
assert.deepEqual(expSw.map((n) => n.props['data-key']).sort(), ['evoOn', 'singOn', 'webRoam', 'webSelfUp'], '实验功能四项开关')
assert.ok(expSw.every((n) => n.props['aria-checked'] === 'false'), '实验功能默认全关')

// 状态条：5 个通道点 + 演练|真发 Segmented + 体检
const bar = byCls(tree, 'fy-statusbar')[0]
const sbDots = byCls(bar, 'fy-sb-dot')
assert.deepEqual(sbDots.map((n) => n.props['data-conn']), ['bilibili', 'douyin', 'qq', 'wechat', 'esp32'])
assert.deepEqual(sbDots.map((n) => (n.children || []).filter((c) => typeof c === 'string').join('')), ['B站', '抖音', 'QQ', '微信', '小智ESP32'])
assert.ok(sbDots.every((n) => byCls(n, 'fy-dot-off').length + byCls(n, 'fy-dot-ok').length + byCls(n, 'fy-dot-warn').length + byCls(n, 'fy-dot-idle').length === 1), '每个点一个 StatusDot')
const seg = byCls(bar, 'fy-seg')[0]
assert.deepEqual(byCls(seg, 'fy-seg-opt').map((n) => (n.children || []).join('')), ['演练', '真发'])
assert.ok(hasCls(byCls(seg, 'fy-seg-opt')[1], 'danger'), '真发是 danger 选项')
assert.ok(hasCls(byCls(seg, 'fy-seg-opt')[1], 'on') && !hasCls(byCls(seg, 'fy-seg-opt')[0], 'on'), 'status.dryRun=false → 真发选中')
assert.ok(byCls(bar, 'fy-btn').some((n) => (n.children || []).join('') === '体检'), '状态条右端有「体检」')

// 平台启用开关：在各自通道卡头（键 / 初始态同旧「平台开关」卡）；ESP32 卡头没有
const headSwitch = (id) => byCls(byCls(byId(tree, id), 'fy-card-head')[0], 'fy-switch')
for (const [id, label, on] of [['fy-ch-bili', 'B站', true], ['fy-ch-douyin', '抖音', true], ['fy-qq', 'QQ', true], ['fy-wechat', '微信', false]]) {
  const sw = headSwitch(id)
  assert.equal(sw.length, 1, label + ' 卡头应有 1 个平台启用开关')
  assert.equal(sw[0].props['aria-label'], label)
  assert.equal(hasCls(sw[0], 'on'), on, label + ' 初始态')
}
assert.equal(headSwitch('fy-esp32').length, 1, 'ESP32 卡头也有平台开关')
assert.equal(headSwitch('fy-esp32')[0].props['aria-label'], '小智 ESP32')
const allSwitches = collect(tree, (n) => String(n.props.className || '').includes('fy-switch'))
// 开关总数不写死魔数：按「具名设置项 + 不限开关 + 卡头平台开关」三类遍历计数。
// 具名 = 设置项（data-key）；不限 = NumberField 的附属 Toggle（个数由 .fy-unl 容器数推出）；
// 匿名 = 每个通道卡头恰好一个平台启用开关（aria-label = 卡名）。
{
  const uniq = [...new Set(allSwitches)]
  assert.equal(uniq.length, allSwitches.length, '开关元素不应重复计入')
  const named = uniq.filter((n) => n.props['data-key']).map((n) => n.props['data-key']).sort()
  assert.deepEqual(named, [
    'aiSticker', 'biliFreeRoam', 'biliUnlimited', 'douyinAt', 'douyinAutoComment', 'douyinDm',
    'douyinFreeRoam', 'douyinShare', 'douyinSilent', 'douyinUnlimited', 'dykCoin', 'dykDanmaku',
    'dykDyn', 'dykFish', 'dykFollow', 'dykImg', 'dykLike', 'dykReplies', 'evoOn', 'freedomOn',
    'qqProactive', 'share', 'singOn', 'smart_skip', 'webRoam', 'webSelfUp',
  ], '具名设置项开关集合')
  const unlBoxes = byCls(tree, 'fy-unl')
  const unlSwitches = new Set(unlBoxes.flatMap((b) => byCls(b, 'fy-switch')))
  assert.equal(unlSwitches.size, unlBoxes.length, '每个带「不限」的数值框都应有且仅有一个不限开关')
  assert.equal(byCls(tree, 'fy-unl-label').length, unlBoxes.length, '每个不限开关都应有「不限」标签')
  const headSwitches = uniq.filter((n) => !n.props['data-key'] && !unlSwitches.has(n))
  assert.deepEqual(headSwitches.map((n) => n.props['aria-label']).sort(),
    ['B站', 'QQ', '微信', '小智 ESP32', '抖音'].sort(), '匿名开关应只剩 5 个卡头平台开关')
  for (const c of byCls(tree, 'fy-channel')) {
    const head = byCls(byCls(c, 'fy-card-head')[0], 'fy-switch')
    assert.equal(head.length, 1, c.props.id + ' 卡头应恰有 1 个平台开关')
  }
  assert.equal(uniq.length, named.length + unlSwitches.size + headSwitches.length,
    '全页开关数 = 具名设置项 + 不限开关 + 卡头平台开关')
}

assert.ok(fetchCalls.includes('/dsh-feiyu/api/config'), '没有请求 /config')
assert.ok(styleTags.length >= 1, '样式没注入')

// ── ESP32 卡片（T24）：有设备 + 有 lastError 的正常态 ────────────────────────
for (const must of ['小智 ESP32 通道', 'OTA URL', '在线设备', '已配置']) {
  assert.ok(text.includes(must), 'ESP32 卡片缺少：' + must)
}
for (const must of ['192.168.1.20:8765', 'http://192.168.1.20:8765/xiaozhi/ota/', 'aa:bb:cc', 'listening']) {
  assert.ok(text.includes(must), 'ESP32 卡片缺少数据：' + must)
}
assert.ok(text.includes('ECONNREFUSED'), 'lastError 应展示出来')
assert.ok(!text.includes('secret-token-xyz'), '状态里即使混进 token 明文也不能渲染进 DOM')
assert.ok(!/"token"\s*:/.test(JSON.stringify(tree)), '渲染树不得携带 token 字段')
// 运行时观察（最近对话 / 耗时芯片）已迁到「大肥鱼 · 世界」：设置页不渲染、也不请求 /esp32/log
for (const gone of ['最近对话', '你好小智', '我在呢', '1400ms', 'LLM首字', 'TTS首帧', '总耗时']) {
  assert.ok(!text.includes(gone), 'ESP32 卡不应再有：' + gone)
}
assert.equal(byCls(tree, 'fy-bubble').length + byCls(tree, 'fy-stats').length, 0, 'ESP32 卡不应再有对话气泡 / 耗时芯片')
assert.equal(esp32LogCalls.length, 0, '设置页不得请求 /esp32/log：' + esp32LogCalls.join(','))

// ── 大脑（LLM）卡片：DSH 面板内置（主人 ↔ 音色之间）──────────────────────────
const rerender = async () => {
  for (let pass = 0; pass < 12; pass++) {
    hookIndex = 0
    dirty = false
    tree = Component(hostProps)
    await flush()
    await flush()
    if (!dirty) break
  }
}
const collect2 = (node, predicate, acc = []) => collect(node, predicate, acc)
const inputsOf = (root) => collect2(root, (n) => n.type === 'input')

assert.ok(text.includes('大脑（LLM）'), 'DSH 面板缺少「大脑（LLM）」卡片（应在主人与音色之间）')
assert.ok(text.includes('接口地址') && text.includes('模型'), '大脑卡片缺少接口地址/模型')
const keyInput = inputsOf(tree).find((n) => n.props.type === 'password' && !['SESSDATA', 'bili_jct', 'buvid3'].includes(n.props.placeholder))
assert.ok(keyInput, '应有 password 类型的 API Key 输入')
assert.equal(keyInput.props.value, '', 'Key 不得回显（保存后后端也不回传明文）')
assert.ok(String(keyInput.props.placeholder).includes('未配置'), '未配置时 placeholder 应提示未配置')
assert.ok(inputsOf(tree).some((n) => n.props.value === 'https://api.deepseek.com/v1'), '接口地址应从配置回填')
assert.ok(inputsOf(tree).some((n) => n.props.value === 'deepseek-chat'), '模型应从配置回填')

// 输入 Key → 点「保存 Key」→ POST { llm: { api_key } } → 输入框清空、状态变已配置
keyInput.props.onChange({ target: { value: ' sk-test ' } })
await rerender()
const saveKeyBtn = collect2(tree, (n) => n.type === 'button')
  .find((n) => (n.children || []).includes('保存 Key'))
assert.ok(saveKeyBtn, '应有「保存 Key」按钮')
await saveKeyBtn.props.onClick()
await rerender()
const post = fetchPosts.find((p) => p.url === '/dsh-feiyu/api/config' && String(p.body).includes('api_key'))
assert.ok(post, '保存 Key 应 POST /config')
assert.deepEqual(JSON.parse(post.body), { llm: { api_key: 'sk-test' } }, 'Key 应 trim 后只放 llm.api_key')
assert.ok(!JSON.stringify(tree).includes('sk-test'), 'Key 不得留在渲染树/面板状态里')
const keyAfter = inputsOf(tree).find((n) => n.props.type === 'password' && !['SESSDATA', 'bili_jct', 'buvid3'].includes(n.props.placeholder))
assert.equal(keyAfter.props.value, '', '保存后 Key 输入框应清空')
assert.ok(String(keyAfter.props.placeholder).includes('已配置'), '保存后应显示已配置')

// ── ESP32 形象行（B6）：包下拉 + 推送；坏包不可选，推送只发一次 POST ──────────
{
  const avSel = collect2(tree, (n) => n.type === 'select' && n.props.id === 'fy-avatar-pack')[0]
  assert.ok(avSel, 'ESP32 卡片缺少形象包下拉')
  assert.deepEqual((avSel.props.children || []).map((o) => o.props.value), ['assets-0123456789abcdef', 'assets-fedcba9876543210'])
  assert.equal(avSel.props.children[1].props.disabled, true, '坏包应不可选')
  assert.equal(avSel.props.value, 'assets-0123456789abcdef', '默认选中第一个可用包')
  // T09：包详情从 title 改成可聚焦气泡（aria-describedby → role=tooltip），键盘 Tab 到下拉即可看到
  assert.equal(avSel.props['aria-describedby'], 'fy-tip-avatar-pack', '形象包下拉应关联 tooltip')
  const avTip = collect2(tree, (n) => n.props && n.props.id === 'fy-tip-avatar-pack')[0]
  assert.ok(avTip && avTip.props.role === 'tooltip' && String(avTip.children.join('')).includes('21/21 情绪'), '包详情应在 role=tooltip 气泡里：' + (avTip && avTip.children))

  const avBtn = () => collect2(tree, (n) => n.type === 'button' && (n.children || []).includes('推送到设备'))[0]
  assert.ok(avBtn(), '缺少「推送到设备」按钮')
  assert.ok(!avBtn().props.disabled, '设备在线时按钮可点')
  const pushTip = collect2(tree, (n) => n.props && n.props.id === 'fy-tip-avatar-push')[0]
  assert.ok(pushTip && pushTip.props.role === 'tooltip' && String(pushTip.children.join('')).includes('重启'), '重启说明应在 tooltip 气泡里，不加段落文字')
  fetchPosts = []
  await avBtn().props.onClick()
  await rerender()
  const avPost = fetchPosts.filter((p) => p.url === '/dsh-feiyu/api/esp32/avatar/push').pop()
  assert.ok(avPost, '点击推送应 POST /esp32/avatar/push')
  assert.deepEqual(JSON.parse(avPost.body), { packId: 'assets-0123456789abcdef' }, '推送只带 packId（设备省略 = 唯一在线）')
  assert.equal(fetchPosts.filter((p) => p.url === '/dsh-feiyu/api/esp32/avatar/push').length, 1, '一次点击只发一次 POST')
  assert.ok(allText(tree).includes('已推送'), '推送成功后应用回执')
}

// ── ESP32 卡片空状态：未启用 + 无设备，不能崩 ───────────────────────────────
RESPONSES['/dsh-feiyu/api/esp32/status'] = {
  ok: true, enabled: false, running: false, address: null, publicHost: null,
  otaUrl: 'http://127.0.0.1:8765/xiaozhi/ota/', tokenSet: false, asrAvailable: false,
  devices: [], lastError: null,
}
state.length = 0
effects.length = 0
fetchCalls = []
let emptyTree = null
for (let pass = 0; pass < 12; pass++) {
  hookIndex = 0
  dirty = false
  emptyTree = Component(hostProps)
  await flush()
  await flush()
  if (!dirty) break
}
const emptyText = allText(emptyTree)
assert.ok(!JSON.stringify(emptyTree).includes('载入失败'), '空状态不该走到错误态')
// 11-30：卡头不再用「未启用」文字标签（开关本身表达启停），空状态只剩 token 的「未配置」
assert.ok(emptyText.includes('未配置'), 'ESP32 空状态缺少：未配置')
assert.ok(!emptyText.includes('未启用'), 'ESP32 卡不该再出现「未启用」文字')
assert.equal(headSwitch('fy-esp32').length, 1, 'ESP32 空状态也要有卡头开关')

// 设备离线：有包但推送按钮置灰，原因在可聚焦 tooltip 里
{
  const offBtn = collect(emptyTree, (n) => n.type === 'button' && (n.children || []).includes('推送到设备'))[0]
  assert.ok(offBtn, '离线时仍应显示「推送到设备」（只是置灰）')
  assert.equal(offBtn.props.disabled, true, '设备离线时按钮必须置灰')
  const offTip = collect(emptyTree, (n) => n.props && n.props.id === 'fy-tip-avatar-push')[0]
  assert.ok(offTip && offTip.props.role === 'tooltip' && String(offTip.children.join('')).includes('设备需在线'), '离线原因应在 tooltip 气泡里')
}

// 还没有产物：空态文字，不渲染下拉/按钮
{
  const saved = RESPONSES['/dsh-feiyu/api/esp32/avatar']
  RESPONSES['/dsh-feiyu/api/esp32/avatar'] = { ok: true, packs: [], ffmpeg: { found: false, path: '' } }
  state.length = 0
  effects.length = 0
  let noPackTree = null
  for (let pass = 0; pass < 12; pass++) {
    hookIndex = 0
    dirty = false
    noPackTree = Component(hostProps)
    await flush()
    await flush()
    if (!dirty) break
  }
  assert.ok(allText(noPackTree).includes('还没有形象包'), '没有产物时应是空态')
  assert.ok(!collect(noPackTree, (n) => n.type === 'select' && n.props['aria-label'] === 'avatar-pack').length, '空态不渲染下拉')
  assert.ok(!collect(noPackTree, (n) => n.type === 'button' && (n.children || []).includes('推送到设备')).length, '空态不渲染推送按钮')
  RESPONSES['/dsh-feiyu/api/esp32/avatar'] = saved
}

// ── ESP32 云端 ASR/TTS 配置块：有 providers 数据时动态渲染 ───────────────────
const F = (key, label, type, extra = {}) => ({ key, label, type, required: false, secret: type === 'password', ...extra })
RESPONSES['/dsh-feiyu/api/esp32/providers'] = {
  ok: true,
  providers: [
    { kind: 'asr', id: 'sensevoice', label: '本地 SenseVoice', configKey: 'sensevoice', local: true, testable: false, fields: [], presets: [] },
    { kind: 'asr', id: 'openai-compatible', label: 'OpenAI 兼容云 ASR', configKey: 'openai', local: false, testable: true,
      fields: [F('baseUrl', 'Base URL', 'string'), F('apiKey', 'API Key', 'password', { required: true }), F('model', '模型', 'string')],
      presets: [{ id: 'groq', label: 'Groq', values: { baseUrl: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3-turbo' } }] },
    { kind: 'tts', id: 'sovits-stream', label: '本地 GPT-SoVITS（流式）', configKey: 'sovits-stream', local: true, testable: false, fields: [], presets: [] },
    { kind: 'tts', id: 'volcengine', label: '火山豆包语音 TTS（流式）', configKey: 'volcengine', local: false, testable: true,
      fields: [F('apiKey', 'API Key', 'password', { required: true }), F('speaker', '音色', 'string', { hint: '2.0/1.0 音色需与资源 ID 匹配' })], presets: [] },
  ],
  current: {
    asr: { primary: 'sensevoice', fallback: '', values: { openai: { baseUrl: 'https://x/v1', model: 'm', hasKey: true } } },
    tts: { primary: 'sovits-stream', fallback: '', values: { volcengine: { speaker: 'zh_female', hasKey: false } } },
  },
  pipeline: { asr: { primary: 'openai-compatible', fallback: 'sensevoice', ready: false, error: 'boom' }, tts: { primary: 'volcengine', ready: true }, degraded: true, reason: 'ASR 云端不可用' },
}
state.length = 0
effects.length = 0
let provTree = null
for (let pass = 0; pass < 12; pass++) {
  hookIndex = 0
  dirty = false
  provTree = Component(hostProps)
  await flush()
  await flush()
  if (!dirty) break
}
const provText = allText(provTree)
for (const must of ['语音识别（ASR）', '语音合成（TTS）', '测试连接', '仅保存', '通过后自动启用为主', '已保存，留空保持不变', 'Groq', '2.0/1.0 音色需与资源 ID 匹配', '已降级：ASR 云端不可用', 'https://x/v1']) {
  assert.ok(provText.includes(must), 'ESP32 providers 块缺少：' + must)
}
assert.ok(!/"apiKey"\s*:/.test(JSON.stringify(provTree)), '渲染树不得携带 apiKey 字段')

// ── ESP32 卡片交互（T3）：自检 / 设备白名单 / 在线设备一键加入 ─────────────────
RESPONSES['/dsh-feiyu/api/esp32/status'] = {
  ok: true, enabled: true, running: true, address: null, publicHost: '192.168.1.20',
  otaUrl: 'http://192.168.1.20:8765/xiaozhi/ota/', tokenSet: true, asrAvailable: true,
  devices: [
    { deviceId: 'aa:bb:cc', sessionId: 's1', state: 'listening', lastSeenAt: Date.now() - 3_000 },
    { deviceId: 'aa:bb:dd', sessionId: 's2', state: 'idle', lastSeenAt: Date.now() - 30_000 },
  ],
  lastError: null,
}
RESPONSES['/dsh-feiyu/api/config'].config.esp32 = { allowDevices: ['aa:bb:dd'] }
RESPONSES['/dsh-feiyu/api/esp32/selfcheck'] = {
  ok: false,
  checks: [{ id: 'gateway', ok: true }, { id: 'ota', ok: true }, { id: 'ws', ok: false, detail: '握手超时' }, { id: 'token', ok: true }],
}
state.length = 0
effects.length = 0
fetchCalls = []
await rerender()
const btnByText = (t) => collect2(tree, (n) => n.type === 'button' && (n.children || []).includes(t))[0]
const titleDot = () => collect2(collect2(tree, (n) => n.props.id === 'fy-esp32')[0], (n) => n.props.className === 'fy-card-title' && (n.children || []).some((c) => c && c.props && /^fy-dot-/.test(c.props.className || '')))
  .map((n) => n.children.find((c) => c && c.props && /^fy-dot-/.test(c.props.className || '')).props.className)[0]
const chkItems = () => collect2(tree, (n) => n.props['data-chk'])
assert.equal(titleDot(), 'fy-dot-ok', '运行中 + Token + ASR 可用 → 卡头状态点为 ok')
assert.ok(!allText(tree).includes('通道 已启用'), '不应再有重复的状态 chip')
assert.ok(btnByText('自检'), '卡头应有「自检」按钮')

await btnByText('自检').props.onClick()
await rerender()
assert.ok(fetchCalls.includes('/dsh-feiyu/api/esp32/selfcheck'), '点击自检应请求 /esp32/selfcheck')
assert.equal(chkItems().length, 4, '自检分项应渲染 4 个点')
assert.deepEqual(chkItems().map((n) => n.props['data-chk']), ['gateway', 'ota', 'ws', 'token'])
{
  const wsItem = chkItems().find((n) => n.props['data-chk'] === 'ws')
  assert.equal(wsItem.props['data-state'], 'off', '失败项状态在 data-state 上')
  const wsDot = collect2(wsItem, (n) => n.props && n.props['aria-describedby'] === 'fy-tip-chk-ws')[0]
  assert.ok(wsDot && wsDot.props.tabIndex === 0, '失败项状态点可聚焦')
  const wsTip = collect2(wsItem, (n) => n.props && n.props.id === 'fy-tip-chk-ws')[0]
  assert.ok(wsTip && wsTip.props.role === 'tooltip' && (wsTip.children || []).join('') === '握手超时', '失败项 detail 进可聚焦气泡')
}
assert.equal(titleDot(), 'fy-dot-warn', '有失败项 → 卡头状态点降为 warn')

// 自检请求失败（api 抛错）→ err 状态点
delete RESPONSES['/dsh-feiyu/api/esp32/selfcheck']
await btnByText('自检').props.onClick()
await rerender()
assert.equal(titleDot(), 'fy-dot-off', '自检失败（接口抛错）→ 状态点为 off')

// 白名单：回车添加（trim + 小写），POST { esp32: { allowDevices } }
const allowInput = () => inputsOf(tree).find((n) => n.props.id === 'fy-allow-input')
assert.equal(allowInput().props.placeholder, '添加 Device-Id')
allowInput().props.onChange({ target: { value: ' AA:BB:EE ' } })
await rerender()
fetchPosts.length = 0
await allowInput().props.onKeyDown({ key: 'Enter', preventDefault() {} })
await rerender()
const wlPost = fetchPosts.find((p) => p.url === '/dsh-feiyu/api/config' && String(p.body).includes('allowDevices'))
assert.ok(wlPost, '添加设备应 POST /config')
assert.deepEqual(JSON.parse(wlPost.body), { esp32: { allowDevices: ['aa:bb:dd', 'aa:bb:ee'] } })
// 重复添加不再请求
fetchPosts.length = 0
allowInput().props.onChange({ target: { value: 'AA:BB:EE' } })
await rerender()
await allowInput().props.onKeyDown({ key: 'Enter', preventDefault() {} })
assert.equal(fetchPosts.length, 0, '重复 Device-Id 不应再次保存')
// 删除
const removeBtn = collect2(tree, (n) => n.props['aria-label'] === '移除 aa:bb:dd')[0]
assert.ok(removeBtn, '已加入的 Device-Id 应有可删除 chip')
fetchPosts.length = 0
await removeBtn.props.onClick()
await rerender()
assert.deepEqual(JSON.parse(fetchPosts[0].body), { esp32: { allowDevices: ['aa:bb:ee'] } })
// 在线设备一键加入：aa:bb:cc 可加入，aa:bb:dd 已被移出（可加入），aa:bb:ee 不在线
const joinBtns = collect2(tree, (n) => String(n.props.className || '').includes('fy-esp32-join'))
assert.equal(joinBtns.length, 2, '每个在线设备一行加入按钮')
fetchPosts.length = 0
await joinBtns[0].props.onClick()
await rerender()
assert.deepEqual(JSON.parse(fetchPosts[0].body), { esp32: { allowDevices: ['aa:bb:ee', 'aa:bb:cc'] } })
const joinedBtns = collect2(tree, (n) => String(n.props.className || '').includes('fy-esp32-join'))
assert.equal(joinedBtns.length, 1, '已加入的设备不再显示「加入白名单」按钮（白名单 chip 已表达成员关系）')
assert.ok(collect2(tree, (n) => n.props['aria-label'] === '移除 aa:bb:cc').length === 1, '已加入的设备出现在白名单 chip 里')

// 多台在线：形象推送必须带 deviceId（后端省略 id 只在恰好一台时成立）
{
  const devSel = () => collect2(tree, (n) => n.type === 'select' && n.props.id === 'fy-avatar-device')[0]
  assert.ok(devSel(), '多台在线时应出现推送目标下拉')
  assert.deepEqual((devSel().props.children || []).map((o) => o.props.value), ['aa:bb:cc', 'aa:bb:dd'])
  assert.equal(devSel().props.value, 'aa:bb:cc', '默认选第一台在线设备')

  const pushBtn = () => collect2(tree, (n) => n.type === 'button' && (n.children || []).includes('推送到设备'))[0]
  assert.ok(!pushBtn().props.disabled, '有可用包时按钮可点')
  fetchPosts.length = 0
  await pushBtn().props.onClick()
  await rerender()
  const firstPost = fetchPosts.filter((p) => p.url === '/dsh-feiyu/api/esp32/avatar/push').pop()
  assert.deepEqual(JSON.parse(firstPost.body), { packId: 'assets-0123456789abcdef', deviceId: 'aa:bb:cc' }, '多台在线必须带 deviceId')

  // 切到第二台再推：body 跟着换
  devSel().props.onChange({ target: { value: 'aa:bb:dd' } })
  await rerender()
  assert.equal(devSel().props.value, 'aa:bb:dd')
  fetchPosts.length = 0
  await pushBtn().props.onClick()
  await rerender()
  const secondPost = fetchPosts.filter((p) => p.url === '/dsh-feiyu/api/esp32/avatar/push').pop()
  assert.deepEqual(JSON.parse(secondPost.body), { packId: 'assets-0123456789abcdef', deviceId: 'aa:bb:dd' })
}

// ── 连接状态（T4 → T7 迁入各通道卡）：以 test/fixtures/connections.json 四种状态为准 ─────────────
const fs = await import('node:fs')
const FX = JSON.parse(fs.readFileSync(path.join(root, 'test/fixtures/connections.json'), 'utf8'))
const CT = mod.__test
assert.ok(CT && CT.CONN_API && CT.deriveConnections && CT.createLoginFlow, 'client.js 应通过 exports.__test 暴露连接中心纯函数')
const renderConn = async (fx) => {
  RESPONSES['/dsh-feiyu/api/connections'] = fx
  RESPONSES['/dsh-feiyu/api/qq/qrcode'] = { ok: true, exists: true, ageSec: fx.qq.qr.ageSec, expired: fx.qq.qr.expired, dataUrl: 'data:image/png;base64,AAAA' }
  state.length = 0
  effects.length = 0
  fetchCalls = []
  fetchPosts = []
  await rerender()
  return tree
}
const btnsOf = (t) => collect(t, (n) => n.type === 'button').map((n) => (n.children || []).join(''))
const ckInputs = (t) => inputsOf(t).filter((n) => ['SESSDATA', 'bili_jct', 'buvid3'].includes(n.props.placeholder))
const cardText = (t, id) => allText(byId(t, id))
const cardBtns = (t, id) => collect(byId(t, id), (n) => n.type === 'button').map((n) => (n.children || []).join(''))
const headBtns = (t, id) => collect(byCls(byId(t, id), 'fy-card-head')[0], (n) => n.type === 'button' && !hasCls(n, 'fy-switch')).map((n) => (n.children || []).join(''))
const textBtn = (t, id, label) => collect(byId(t, id), (n) => n.type === 'button' && (n.children || []).join('') === label)[0]

// loggedOut：全部「未检测/未登录」，有二维码图，有扫码登录按钮
let ct = await renderConn(FX.loggedOut)
let ctext = allText(ct)
for (const must of ['未检测（还没填 cookie）', '网关未启动', '未运行', '重新检测', '扫码登录', '刷新二维码', '保存 cookie']) {
  assert.ok(ctext.includes(must), '连接状态(loggedOut)缺少：' + must)
}
// 各内容落在对应通道卡内
assert.ok(cardText(ct, 'fy-ch-bili').includes('未检测（还没填 cookie）') && cardBtns(ct, 'fy-ch-bili').includes('保存 cookie') && headBtns(ct, 'fy-ch-bili').includes('Cookie 登录'), 'B站卡：状态摘要 + cookie 表单 + 头部「Cookie 登录」')
assert.ok(cardText(ct, 'fy-ch-douyin').includes('未登录') && headBtns(ct, 'fy-ch-douyin').includes('扫码登录'), '抖音卡：状态 + 头部「扫码登录」')
assert.ok(cardText(ct, 'fy-qq').includes('网关未启动') && cardBtns(ct, 'fy-qq').includes('刷新二维码'), 'QQ 卡：状态 + 刷新二维码')
assert.ok(cardText(ct, 'fy-wechat').includes('未运行') && !cardBtns(ct, 'fy-wechat').includes('重新检测'), '微信卡：摘要，无重新检测')
assert.equal(collect(byId(ct, 'fy-qq'), (n) => n.type === 'img' && n.props.src === 'data:image/png;base64,AAAA').length, 1, '二维码 <img> 在 QQ 卡内（不是浮层）')
assert.ok(hasCls(byCls(byId(ct, 'fy-ch-bili'), 'fy-conn-ck')[0], 'fy-row') && byCls(byId(ct, 'fy-ch-bili'), 'fy-conn-ck')[0].props.style.display === 'none', 'cookie 表单默认收起（仍挂在树里）')
// 状态条的点来自 deriveConnections：unknown → 灰点(idle)，off → 红点，没有绿/黄
{
  const dots = byCls(byCls(ct, 'fy-statusbar')[0], 'fy-sb-dot').map((n) => (n.children[0].props.className))
  assert.deepEqual(dots, ['fy-dot-idle', 'fy-dot-off', 'fy-dot-off', 'fy-dot-off', 'fy-dot-idle'])
}
assert.ok(fetchCalls.includes('/dsh-feiyu/api/connections'), '面板打开应拉一次 /connections')
assert.ok(!fetchCalls.some((u) => u.includes('/connections/check')), '打开面板不得自动触发 check')
assert.ok(collect(ct, (n) => n.type === 'img' && n.props.src === 'data:image/png;base64,AAAA').length === 1, '应渲染二维码 <img>')
const cks = ckInputs(ct)
assert.equal(cks.length, 3, 'cookie 应有三个输入')
assert.ok(cks.every((n) => n.props.type === 'password' && n.props.value === ''), 'cookie 输入必须 password 且为空')

// 提交 cookie：POST /cookie，成功后输入清空且不回显
cks[0].props.onChange({ target: { value: 'sess-SECRET' } })
await rerender()
ckInputs(tree)[1].props.onChange({ target: { value: 'jct-SECRET' } })
await rerender()
assert.ok(!JSON.stringify(tree).includes('SECRET') || ckInputs(tree).every((n) => n.props.type === 'password'), 'cookie 仅存在于 password 输入')
const ckOpenBtn = textBtn(tree, 'fy-ch-bili', 'Cookie 登录')
await ckOpenBtn.props.onClick()
await rerender()
assert.equal(byCls(byId(tree, 'fy-ch-bili'), 'fy-conn-ck')[0].props.style.display, 'flex', '点「Cookie 登录」展开表单')
assert.ok(textBtn(tree, 'fy-ch-bili', '收起 Cookie'), '展开后头部按钮变「收起 Cookie」')
const saveCk = textBtn(tree, 'fy-ch-bili', '保存 cookie')
await saveCk.props.onClick()
await rerender()
const ckPost = fetchPosts.find((p) => p.url === '/dsh-feiyu/api/cookie')
assert.ok(ckPost && JSON.parse(ckPost.body).sessdata === 'sess-SECRET', '应 POST /cookie')
assert.ok(ckInputs(tree).every((n) => n.props.value === ''), '提交后 cookie 输入应清空')
assert.equal(byCls(byId(tree, 'fy-ch-bili'), 'fy-conn-ck')[0].props.style.display, 'none', '保存成功后表单收起')
assert.ok(allText(tree).includes('B站 cookie 已保存'), '保存成功提示')
assert.ok(!JSON.stringify(tree).includes('SECRET'), 'cookie 不得留在渲染树')

// 重新检测：POST /connections/check {target}
const recheckQq = textBtn(tree, 'fy-qq', '重新检测')
await recheckQq.props.onClick()
assert.deepEqual(JSON.parse(fetchPosts.find((p) => p.url.endsWith('/connections/check')).body), { target: 'qq' })

// loggedIn
ct = await renderConn(FX.loggedIn)
ctext = allText(ct)
for (const must of ['已登录：测试用户（123456）', '已登录：抖音测试', '已登录：机器人（10001）', '运行中']) {
  assert.ok(ctext.includes(must), '连接状态(loggedIn)缺少：' + must)
}
assert.ok(cardText(ct, 'fy-ch-bili').includes('已登录：测试用户（123456）'), 'B站摘要在 B站卡')
assert.ok(cardText(ct, 'fy-ch-douyin').includes('已登录：抖音测试'), '抖音摘要在抖音卡')
assert.ok(cardText(ct, 'fy-qq').includes('已登录：机器人（10001）'), 'QQ 摘要在 QQ 卡')
assert.ok(cardText(ct, 'fy-wechat').includes('运行中'), '微信摘要在微信卡')
assert.equal(collect(ct, (n) => n.type === 'img').length, 0, '无二维码时不渲染 img')
{
  const dots = byCls(byCls(ct, 'fy-statusbar')[0], 'fy-sb-dot').map((n) => (n.children[0].props.className))
  assert.deepEqual(dots.slice(0, 4), ['fy-dot-ok', 'fy-dot-ok', 'fy-dot-ok', 'fy-dot-ok'], 'loggedIn：前 4 个通道点为绿')
  const cardDots = ['fy-ch-bili', 'fy-ch-douyin', 'fy-qq', 'fy-wechat'].map((id) => byCls(byId(ct, id), 'fy-card-title')[0].children.find((k) => k && k.props && /^fy-dot-/.test(k.props.className)).props.className)
  assert.deepEqual(cardDots, ['fy-dot-ok', 'fy-dot-ok', 'fy-dot-ok', 'fy-dot-ok'], '卡头状态点同样来自 deriveConnections')
}

// probeFailed：错误原因可见，二维码过期提示
ct = await renderConn(FX.probeFailed)
ctext = allText(ct)
for (const must of ['nav: -101 账号未登录', 'self-info 超时', '二维码已过期', '登录失败：Chrome 未能启动', 'get_login_info 超时']) {
  assert.ok(ctext.includes(must), '连接状态(probeFailed)缺少：' + must)
}
assert.ok(cardText(ct, 'fy-qq').includes('二维码已过期'), '二维码过期提示在 QQ 卡')
assert.ok(cardText(ct, 'fy-ch-douyin').includes('登录失败：Chrome 未能启动'), '抖音登录失败提示在抖音卡')
assert.ok(cardText(ct, 'fy-ch-bili').includes('nav: -101 账号未登录'), 'B站失败原因在 B站卡')

// douyinWaiting：等待提示 + 取消按钮
ct = await renderConn(FX.douyinWaiting)
ctext = allText(ct)
assert.ok(ctext.includes('请在弹出的 Chrome 里扫码，剩余 150 秒'), '应显示扫码倒计时')
assert.ok(btnsOf(ct).includes('取消') && !btnsOf(ct).includes('扫码登录'), '等待中应显示取消而非扫码登录')
assert.ok(cardText(ct, 'fy-ch-douyin').includes('请在弹出的 Chrome 里扫码，剩余 150 秒'), '扫码倒计时在抖音卡内')
assert.deepEqual(headBtns(ct, 'fy-ch-douyin'), ['取消'], '抖音卡头动作 = 取消')
{
  const dotOf = (id) => byCls(byId(ct, id), 'fy-card-title')[0].children.find((k) => k && k.props && /^fy-dot-/.test(k.props.className)).props.className
  assert.equal(dotOf('fy-ch-douyin'), 'fy-dot-warn', '等待扫码 → 抖音点为黄')
}

// 后端未提供（404）→ 降级提示，不崩
delete RESPONSES['/dsh-feiyu/api/connections']
state.length = 0
effects.length = 0
await rerender()
assert.ok(allText(tree).includes('后端未提供，请重启 DSH'), '404 应降级提示')
assert.ok(!JSON.stringify(tree).includes('载入失败'), '连接状态 404 不得拖垮整页')
assert.equal(byCls(byCls(tree, 'fy-statusbar')[0], 'fy-sb-dot').length, 5, '404 时状态条仍有 5 个点')

// deriveConnections 纯函数
const dv = CT.deriveConnections(FX.loggedOut)
assert.deepEqual(dv.map((x) => x.id), ['bilibili', 'douyin', 'qq', 'wechat', 'esp32'])
assert.equal(dv[0].state, 'unknown')
assert.equal(dv[0].summary.startsWith('未检测'), true)
assert.equal(CT.deriveConnections(FX.loggedIn).filter((x) => x.state === 'ok').length, 4)
assert.equal(CT.deriveConnections(FX.probeFailed)[2].state, 'warn')
assert.equal(CT.deriveConnections(null).length, 5, '空输入不抛错')

// 抖音登录状态机：start 后轮询，ok 即停；stop 即停；cancel
{
  const calls = []
  const seq = [{ state: 'waiting', remainingSec: 170 }, { state: 'waiting', remainingSec: 168 }, { state: 'ok' }, { state: 'ok' }]
  const states = []
  const timers = []
  const flow = CT.createLoginFlow({
    call: async (p, init) => { calls.push((init && init.method) || 'GET'); return p === CT.CONN_API.douyinLogin && init ? { state: 'waiting', remainingSec: 180 } : seq.shift() },
    onState: (s) => states.push(s.state),
    schedule: (fn) => { timers.push(fn); return timers.length },
    clear: () => {},
  })
  await flow.start()
  assert.deepEqual(calls, ['POST'])
  for (let i = 0; i < 5 && timers.length; i++) { await timers.shift()() }
  assert.deepEqual(states, ['waiting', 'waiting', 'waiting', 'ok'], '轮询到 ok 应停止')
  assert.equal(timers.length, 0, 'ok 后不再排下一次')
  const f2 = CT.createLoginFlow({ call: async () => ({ state: 'waiting' }), onState: () => states.push('x'), schedule: (fn) => { timers.push(fn); return 1 }, clear: () => {} })
  await f2.start()
  const pending = timers.shift()
  f2.stop()
  const before = states.length
  await pending()
  assert.equal(states.length, before, '卸载后不得再回调')
}

// ── T7：状态条交互 / 平台启用开关迁入卡头 / 卡头动作 ──────────────────────────────
{
  const gt = await renderConn(FX.loggedIn)
  assert.equal(collect(gt, (n) => String(n.props.className || '').includes('fy-switch')).length, 40, '开关总数不受重排影响（40：实验区新增唱歌开关）')
  assert.ok(allText(byId(gt, 'fy-ch-bili')).includes('主动搭话') === false && allText(byId(gt, 'fy-qq')).includes('主动搭话'), '主动搭话在 QQ 卡')
  assert.ok(!allText(gt).includes('NapCat\\cache'), '不再写死二维码路径')

  // 点击状态条的点 → scrollIntoView 到对应卡 id
  const scrolled = []
  const origGet = document.getElementById
  document.getElementById = (id) => ({ scrollIntoView: (o) => scrolled.push([id, o && o.behavior]) })
  for (const d of byCls(byCls(gt, 'fy-statusbar')[0], 'fy-sb-dot')) d.props.onClick()
  document.getElementById = origGet
  assert.deepEqual(scrolled.map((x) => x[0]), CH_IDS, '5 个点依次滚到 5 张通道卡')

  // 演练|真发：与旧总闸同一条保存路径 { guard: { dryRun } }，toast 文案不变，成功后状态条跟随
  const segOpt = (label) => byCls(byCls(tree, 'fy-statusbar')[0], 'fy-seg-opt').find((n) => (n.children || []).join('') === label)
  fetchPosts.length = 0
  await segOpt('演练').props.onClick()
  await rerender()
  const dryPost = fetchPosts.find((p) => p.url === '/dsh-feiyu/api/config' && String(p.body).includes('dryRun'))
  assert.deepEqual(JSON.parse(dryPost.body), { guard: { dryRun: true } })
  assert.ok(allText(tree).includes('已切干跑：所有对外动作只演练不发送'), '切演练 toast')
  assert.ok(hasCls(segOpt('演练'), 'on') && !hasCls(segOpt('真发'), 'on'), '保存成功后「演练」选中')
  fetchPosts.length = 0
  await segOpt('真发').props.onClick()
  await rerender()
  assert.deepEqual(JSON.parse(fetchPosts.find((p) => p.url === '/dsh-feiyu/api/config' && String(p.body).includes('dryRun')).body), { guard: { dryRun: false } }, '点「真发」POST 同一条保存路径')
  assert.ok(allText(tree).includes('已切真发：弹幕/动态/点赞/评论/群聊/说说/音频都会真的发出去'), '切真发 toast')
  assert.ok(hasCls(segOpt('真发'), 'on'))

  // 平台启用开关（卡头）：只发一次 POST /platforms（契约 §2）
  fetchPosts.length = 0
  await headSwitch('fy-wechat')[0].props.onClick()
  await rerender()
  const platPosts = fetchPosts.filter((p) => p.url === '/dsh-feiyu/api/platforms')
  assert.equal(platPosts.length, 1, '开关切换只发一次 /platforms')
  assert.deepEqual(JSON.parse(platPosts[0].body), { key: 'wechat', on: true }, '微信开 → {key,on}')
  assert.ok(!fetchPosts.some((p) => p.url === '/dsh-feiyu/api/config'), '不再写 /api/config')
  assert.ok(!fetchPosts.some((p) => p.url === '/dsh-feiyu/api/services'), '不再调 /services 重启')
  assert.ok(allText(tree).includes('已开启：微信'), '开启 toast')
  fetchPosts.length = 0
  await headSwitch('fy-ch-bili')[0].props.onClick()
  await rerender()
  const biliPost = fetchPosts.find((p) => p.url === '/dsh-feiyu/api/platforms')
  assert.deepEqual(JSON.parse(biliPost.body), { key: 'bilibili', on: false }, 'B站关 → {key:on:false}')
  assert.ok(!fetchPosts.some((p) => p.url === '/dsh-feiyu/api/services'), 'B站/抖音开关不重启服务')

  // 卡头动作：QQ 网关 / 重启 QQ / 重启微信（走 /services）
  assert.deepEqual(headBtns(tree, 'fy-qq'), ['安装并启动 QQ 网关', '重启 QQ'], 'QQ 头：网关不通 → 安装并启动 + 重启')
  assert.deepEqual(headBtns(tree, 'fy-wechat'), ['重启微信'])
  fetchPosts.length = 0
  await textBtn(tree, 'fy-wechat', '重启微信').props.onClick()
  assert.deepEqual(JSON.parse(fetchPosts.find((p) => p.url === '/dsh-feiyu/api/services').body), { target: 'wechat', action: 'restart' })
  fetchPosts.length = 0
  await textBtn(tree, 'fy-qq', '重启 QQ').props.onClick()
  assert.deepEqual(JSON.parse(fetchPosts.find((p) => p.url === '/dsh-feiyu/api/services').body), { target: 'qq', action: 'restart' })
  fetchPosts.length = 0
  await textBtn(tree, 'fy-qq', '安装并启动 QQ 网关').props.onClick()
  assert.deepEqual(JSON.parse(fetchPosts.find((p) => p.url === '/dsh-feiyu/api/services').body), { target: 'napcat', action: 'install' })
  fetchPosts.length = 0
  await textBtn(tree, 'fy-ch-douyin', '扫码登录').props.onClick()
  assert.deepEqual(JSON.parse(fetchPosts.find((p) => p.url === '/dsh-feiyu/api/douyin/login').body), { action: 'start' })

  // 体检：POST /selftest，明细（fy-check）出现在状态条下方
  RESPONSES['/dsh-feiyu/api/selftest'] = { ok: false, items: [{ name: '配置可读', ok: true }, { name: 'LLM Key', ok: false, detail: '未配置' }] }
  const origPost = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    if (init && init.method === 'POST' && url === '/dsh-feiyu/api/selftest') { fetchPosts.push({ url, body: init.body }); return { ok: true, status: 200, text: async () => JSON.stringify(RESPONSES[url]) } }
    return origPost(url, init)
  }
  fetchPosts.length = 0
  await byCls(byCls(tree, 'fy-statusbar')[0], 'fy-btn').find((n) => (n.children || []).join('') === '体检').props.onClick()
  await rerender()
  globalThis.fetch = origPost
  assert.ok(fetchPosts.some((p) => p.url === '/dsh-feiyu/api/selftest'), '体检 POST /selftest')
  const chk = byCls(tree, 'fy-check')[0]
  assert.ok(chk, '体检结果区 fy-check 在状态条下')
  assert.ok(allText(chk).includes('配置可读') && allText(chk).includes('LLM Key') && allText(chk).includes('未配置'), '体检明细')
  { const ks = flatKids(tree.children || []); assert.equal(ks.findIndex((n) => hasCls(n, 'fy-check')), ks.findIndex((n) => hasCls(n, 'fy-statusbar')) + 1, 'fy-check 紧贴状态条') }

  delete RESPONSES['/dsh-feiyu/api/connections']
  state.length = 0
  effects.length = 0
  await rerender()
  const noConn = allText(tree)
  assert.ok(noConn.includes('未检测') && !noConn.includes('已接入'), '拿不到 /connections 时显示未检测')
  assert.ok(!JSON.stringify(tree).includes('fy-hint'), '整页没有 fy-hint')
}

// ── T7 评审修复：白名单（失焦/竞态/读失败/保存失败）· 刷新入口 · 未加载灰点 · QQ 间隔回写 · 无障碍 ───────────
{
  const origST = globalThis.setTimeout
  const origFetch = globalThis.fetch
  const settle = () => new Promise((r) => origST(r, 25))
  const resetAll = async () => {
    state.length = 0; effects.length = 0; fetchCalls = []; fetchPosts = []
    await rerender(); await settle(); await rerender()
  }
  const esp = () => byId(tree, 'fy-esp32')
  const alInput = () => inputsOf(esp()).find((n) => n.props.id === 'fy-allow-input')
  const addBtn = () => collect(esp(), (n) => n.props['aria-label'] === '添加到白名单')[0]
  const joinBtns = () => collect(esp(), (n) => String(n.props.className || '').includes('fy-esp32-join'))
  const rmBtns = () => collect(esp(), (n) => String(n.props.className || '').includes('fy-esp32-wl-x'))
  const wlPosts = () => fetchPosts.filter((p) => p.url === '/dsh-feiyu/api/config' && String(p.body).includes('allowDevices')).map((p) => JSON.parse(p.body).esp32.allowDevices)
  const savedCfg = JSON.stringify(RESPONSES['/dsh-feiyu/api/config'].config.esp32)

  // 2：失焦既不加入也不清空；回车 / 「＋」才加入
  RESPONSES['/dsh-feiyu/api/config'].config.esp32 = { allowDevices: [] }
  await resetAll()
  assert.equal(alInput().props.onBlur, undefined, '白名单输入框不再挂 onBlur')
  alInput().props.onChange({ target: { value: ' AA:BB:99 ' } })
  await rerender()
  assert.ok(addBtn(), '输入框旁有「＋」按钮')
  assert.equal(alInput().props.value, ' AA:BB:99 ')
  assert.equal(wlPosts().length, 0, '输入但未回车/点＋：不保存')
  await addBtn().props.onClick()
  await rerender()
  assert.deepEqual(wlPosts(), [['aa:bb:99']], '点「＋」加入（trim + 小写）')
  assert.equal(alInput().props.value, '', '加入成功后输入框清空')
  assert.ok(addBtn().props.disabled, '输入为空时「＋」禁用')

  // 3a：连续两次「加入」不互相吞掉（不等第一个返回就点第二个）
  RESPONSES['/dsh-feiyu/api/config'].config.esp32 = { allowDevices: [] }
  await resetAll()
  fetchPosts.length = 0
  const [j0, j1] = joinBtns()
  const pa = j0.props.onClick()
  const pb = j1.props.onClick()
  await Promise.all([pa, pb])
  await rerender()
  assert.deepEqual(wlPosts(), [['aa:bb:cc'], ['aa:bb:cc', 'aa:bb:dd']], '第二次保存基于第一次落盘后的最新名单')
  assert.equal(rmBtns().length, 2, '界面两个 chip 都在')

  // 3b：白名单读取失败 → 禁用增删 + err 点，不当成空名单
  RESPONSES['/dsh-feiyu/api/config'].config.esp32 = { allowDevices: ['aa:bb:ee'] }
  let cfgGets = 0
  globalThis.fetch = async (url, init) => {
    if (url === '/dsh-feiyu/api/config' && !(init && init.method === 'POST')) {
      cfgGets++
      if (cfgGets > 1) return { ok: false, status: 500, text: async () => JSON.stringify({ ok: false, error: 'boom' }) }
    }
    return origFetch(url, init)
  }
  await resetAll()
  assert.ok(alInput().props.disabled, '白名单没读到：输入框禁用')
  assert.ok(addBtn().props.disabled, '白名单没读到：「＋」禁用')
  assert.ok(joinBtns().length > 0 && joinBtns().every((b) => b.props.disabled), '白名单没读到：「加入白名单」禁用')
  assert.ok(collect(byCls(esp(), 'fy-esp32-allow')[0], (n) => n.props.className === 'fy-dot-off').length === 1, '白名单读失败：err 点')
  fetchPosts.length = 0
  await joinBtns()[0].props.onClick()
  await addBtn().props.onClick()
  assert.equal(wlPosts().length, 0, '没读到之前点了也不保存（不会把空名单写回）')
  // 恢复后点 ESP32 卡头刷新 → 读到并解禁
  globalThis.fetch = origFetch
  await collect(byCls(esp(), 'fy-card-head')[0], (n) => n.props['aria-label'] === '刷新')[0].props.onClick()
  await settle(); await rerender()
  assert.ok(!alInput().props.disabled, '刷新后读到白名单：解禁')
  assert.equal(rmBtns().length, 1)

  // 3c：保存失败 → 输入框红边框，不写进 ESP32 状态读取失败文案，也不加前缀句子
  globalThis.fetch = async (url, init) => {
    if (url === '/dsh-feiyu/api/config' && init && init.method === 'POST' && String(init.body).includes('allowDevices')) {
      return { ok: false, status: 500, text: async () => JSON.stringify({ ok: false, error: 'disk full' }) }
    }
    return origFetch(url, init)
  }
  alInput().props.onChange({ target: { value: 'aa:bb:fe' } })
  await rerender()
  await addBtn().props.onClick()
  await rerender()
  globalThis.fetch = origFetch
  assert.ok(String(alInput().props.className).includes('fy-input-err'), '保存失败：输入框红边框')
  assert.ok(!allText(esp()).includes('ESP32 状态读取失败') && !allText(esp()).includes('白名单保存失败'), '保存失败不混进状态读取失败，也无前缀句')
  assert.equal(alInput().props.value, 'aa:bb:fe', '保存失败不清空输入')
  assert.equal(rmBtns().length, 1, '保存失败名单不变')
  alInput().props.onChange({ target: { value: 'aa:bb:f' } })
  await rerender()
  assert.ok(!String(alInput().props.className).includes('fy-input-err'), '继续输入后红边框消失')
  RESPONSES['/dsh-feiyu/api/config'].config.esp32 = JSON.parse(savedCfg)

  // 4：状态条刷新 + /status、/services 读失败的 err 点；status 没读到时演练|真发无选中
  const sbar = () => byCls(tree, 'fy-statusbar')[0]
  const savedStatus = RESPONSES['/dsh-feiyu/api/status']
  const savedSvc = RESPONSES['/dsh-feiyu/api/services']
  delete RESPONSES['/dsh-feiyu/api/status']
  delete RESPONSES['/dsh-feiyu/api/services']
  globalThis.setTimeout = (fn, ms) => origST(fn, ms > 500 ? 5 : ms)
  await resetAll()
  await settle(); await settle(); await rerender()
  assert.ok(byCls(sbar(), 'fy-seg-opt').every((n) => !hasCls(n, 'on')), 'status 未读到：演练|真发都不选中（真发不是红的）')
  const errDot = byCls(sbar(), 'fy-dot-off').find((n) => /读取失败/.test(n.props.title || ''))
  assert.ok(errDot && /运行状态读取失败/.test(errDot.props.title) && /服务读取失败/.test(errDot.props.title), '状态条 err 点的 title 带失败原因')
  assert.ok(!allText(tree).includes('点「刷新」'), '读失败提示不再提及不存在的按钮')
  // 刷新：重读 /status /services /connections，成功后 err 点消失、选中态出现
  RESPONSES['/dsh-feiyu/api/status'] = savedStatus
  RESPONSES['/dsh-feiyu/api/services'] = savedSvc
  fetchCalls = []
  const refreshBtn = collect(sbar(), (n) => n.props['aria-label'] === '刷新')[0]
  assert.ok(refreshBtn, '状态条右端有「刷新」图标按钮')
  await refreshBtn.props.onClick()
  await settle(); await rerender()
  for (const u of ['/dsh-feiyu/api/status', '/dsh-feiyu/api/services', '/dsh-feiyu/api/connections']) assert.ok(fetchCalls.includes(u), '刷新应重读 ' + u)
  assert.ok(!byCls(sbar(), 'fy-dot-off').some((n) => /读取失败/.test(n.props.title || '')), '刷新成功后 err 点消失')
  assert.ok(hasCls(byCls(sbar(), 'fy-seg-opt')[1], 'on'), 'status 读到后：dryRun=false → 真发选中')
  assert.ok(collect(byCls(esp(), 'fy-card-head')[0], (n) => n.props['aria-label'] === '刷新').length === 1, 'ESP32 卡头有刷新图标')
  globalThis.setTimeout = origST

  // 5：/connections 没读到 → 状态条与卡头全灰点，不是红点「网关未启动 / 未运行」
  const savedConn = RESPONSES['/dsh-feiyu/api/connections']
  delete RESPONSES['/dsh-feiyu/api/connections']
  await resetAll()
  assert.deepEqual(byCls(sbar(), 'fy-sb-dot').map((n) => n.children[0].props.className), Array(5).fill('fy-dot-idle'), '未加载：状态条 5 点全灰')
  for (const id of ['fy-ch-bili', 'fy-ch-douyin', 'fy-qq', 'fy-wechat']) {
    assert.ok(byCls(byCls(byId(tree, id), 'fy-card-title')[0], 'fy-dot-idle').length === 1, id + ' 卡头灰点')
  }
  assert.ok(!allText(tree).includes('网关未启动') && !allText(tree).includes('未运行'), '未加载时不显示「网关未启动 / 未运行」')
  assert.equal(CT.deriveConnections({}).filter((x) => x.state === 'unknown').length, 5, '空对象 = 全 unknown')
  assert.equal(CT.deriveConnections({ qq: {}, wechat: { alive: false } }).filter((x) => x.id === 'qq' || x.id === 'wechat').map((x) => x.state).join(), 'off,off', '已加载的 qq/wechat 仍可为 off')
  if (savedConn) RESPONSES['/dsh-feiyu/api/connections'] = savedConn

  // 6：QQ 最小间隔输 0 → 落盘 150，draft/输入框同步成 150
  await resetAll()
  const qqNums = () => inputsOf(byId(tree, 'fy-qq')).filter((n) => n.props.type === 'number')
  fetchPosts.length = 0
  qqNums()[1].props.onChange({ target: { value: '0' } })
  await rerender()
  await qqNums()[1].props.onBlur()
  await rerender()
  const gapPost = fetchPosts.find((p) => String(p.body).includes('minGapMin'))
  assert.deepEqual(JSON.parse(gapPost.body), { qq: { proactive: { minGapMin: 150 } } }, '输入 0 保存 150')
  assert.equal(String(qqNums()[1].props.value), '150', '输入框显示与落盘值一致（150，不是 0）')

  // 7：无障碍 —— 开关 aria-label 是可读中文标签（键名走 data-key），「不限」带所属标签，StatusDot 有 title/aria-label
  const sws = collect(tree, (n) => n.type === 'button' && n.props.role === 'switch')
  assert.ok(sws.length >= 40)
  const readable = (n) => /[一-龥]/.test(n.props['aria-label'] || '') || n.props['aria-label'] === 'QQ'
  assert.ok(sws.every(readable), '所有开关 aria-label 可读：' + sws.filter((n) => !readable(n)).map((n) => n.props['aria-label']))
  assert.ok(sws.every((n) => !/^[a-z][A-Za-z]+$/.test(n.props['aria-label'] || '')), '不得是 draft 键名')
  const qqSw = collect(byId(tree, 'fy-qq'), (n) => n.type === 'button' && n.props.role === 'switch')
  assert.deepEqual(qqSw.map((n) => n.props['aria-label']), ['QQ', 'QQ 主动搭话', '每日上限 不限'])
  assert.equal(qqSw[1].props['data-key'], 'qqProactive')
  assert.ok(sws.filter((n) => /不限/.test(n.props['aria-label'])).every((n) => n.props['aria-label'] !== '不限'), '「不限」开关带所属标签')
  const dots = collect(tree, (n) => /^fy-dot-(ok|warn|off|idle)$/.test(String(n.props.className || '')))
  assert.ok(dots.length > 0 && dots.every((n) => n.props['aria-label'] && (
    (n.props.title && n.props.role === 'img') ||
    (n.props.tabIndex === 0 && n.props['aria-describedby'])
  )), '每个 StatusDot 都有 aria-label；带原因的聚焦点有 aria-describedby')
  for (const d of dots.filter((n) => n.props['aria-describedby'])) {
    const tip = collect(tree, (n) => n.props && n.props.id === d.props['aria-describedby'])[0]
    assert.ok(tip && tip.props.role === 'tooltip', 'aria-describedby 必须指向 role=tooltip：' + d.props['aria-describedby'])
  }
  // 断言注入到 <style> 的那份 CSS（useStyles 的产物），不读源码文本
  const css = String((styleTags[0] && styleTags[0].textContent) || '')
  assert.ok(css.length > 1000, '注入的 CSS 不应为空')
  assert.ok(/select\.fy-input\{[^}]*min-width:0[^}]*max-width:100%/.test(css), '下拉框窄屏 min-width:0;max-width:100%')
  assert.ok(!/\.fy-field\{flex-wrap:nowrap\}/.test(css), '.fy-field 允许换行')
}

// ── 纯设置工作台（Team 3）：通道属性 · Hero 入口 · 分类坞滑块 · 状态点跳转 · 作息时间轴 · 角色设定遥测 · 危险区 ──
{
  const origFetch = globalThis.fetch
  const settle = () => new Promise((r) => setTimeout(r, 0))
  const baseResp = RESPONSES['/dsh-feiyu/api/config']
  const cloneCfg = () => JSON.parse(JSON.stringify(baseResp.config))
  const remount = async (cfg) => {
    RESPONSES['/dsh-feiyu/api/config'] = Object.assign({}, baseResp, { config: cfg || cloneCfg() })
    state.length = 0; effects.length = 0; fetchCalls = []; fetchPosts = []
    await rerender(); await settle(); await rerender()
  }
  const nightPosts = () => fetchPosts.filter((p) => p.url === '/dsh-feiyu/api/config' && String(p.body).includes('"night"')).map((p) => JSON.parse(p.body))
  const zoneOf = (title) => byCls(tree, 'fy-zone').find((z) => allText(byCls(z, 'fy-zone-head')[0]).includes(title))
  try {
    await remount()

    // ① 通道卡：data-channel / data-enabled + 通道字形；危险区默认不亮 active
    {
      const chs = byCls(tree, 'fy-channel')
      assert.deepEqual(chs.map((n) => n.props['data-channel']), ['bilibili', 'douyin', 'qq', 'wechat', 'esp32'], '通道卡带 data-channel')
      assert.deepEqual(chs.map((n) => n.props['data-enabled']), ['true', 'true', 'true', 'false', 'true'], 'data-enabled 跟平台开关（微信关着）')
      assert.ok(chs.every((c) => byCls(c, 'fy-ch-glyph').length === 1), '每张通道卡头有一个通道字形')
      for (const t of ['活人感', '风控风险', '完全自由', '实验功能']) assert.equal(zoneOf(t).props['data-active'], undefined, t + ' 默认不亮 active')
      // 平台开关即时反映到 data-enabled
      await headSwitch('fy-wechat')[0].props.onClick()
      await rerender()
      assert.equal(byId(tree, 'fy-wechat').props['data-enabled'], 'true', '开微信后 data-enabled 变 true')
      await headSwitch('fy-wechat')[0].props.onClick()
      await rerender()
      assert.equal(byId(tree, 'fy-wechat').props['data-enabled'], 'false', '关微信后 data-enabled 变 false')
    }

    // ② Hero：锦鲤图标替代 emoji；「前往大肥鱼世界」入口（无宿主 layout → 温和提示；有 layout → 跳转并收起设置弹窗）
    {
      const hero = byCls(tree, 'fy-hero')[0]
      const av = byCls(hero, 'fy-avatar')[0]
      assert.ok(!allText(hero).includes('🐟'), 'Hero 不再用 emoji')
      assert.ok(av.children[0] && av.children[0].type === 'svg' && hasCls(av.children[0], 'fy-koi-glyph'), '头像里是 KoiIcon')
      assert.equal(av.children[0].props.width, 20)
      assert.equal(byCls(hero, 'fy-tip').length, 0, '被动的生命中枢 Tip 已被入口按钮取代')
      const portal = () => byCls(byCls(tree, 'fy-hero')[0], 'fy-portal-btn')[0]
      assert.ok(portal() && portal().type === 'button' && hasCls(portal(), 'fy-btn'), '应有 .fy-btn.fy-portal-btn')
      assert.ok(allText(portal()).includes('前往大肥鱼世界'))
      assert.equal(byCls(portal(), 'fy-portal-dot').length, 1, '入口带状态点')
      assert.equal(portal().props['data-state'], 'ok', '生物钟运行中 → 绿点')
      assert.ok(portal().children.some((k) => k && k.type === 'svg'), '入口带 ArrowUpRightIcon')

      closeCalls.length = 0
      await portal().props.onClick()
      await rerender()
      assert.ok(allText(tree).includes('暂时跳不过去'), '没有宿主 layout 时给温和提示：' + allText(byCls(tree, 'fy-notice')[0] || {}))
      assert.equal(closeCalls.length, 0, '没跳成就不收起设置弹窗')

      const selected = []
      mod.apply({
        slots: { inject: (_s, fn) => fn(), register: () => () => {} },
        layout: { selectPanel: (id) => selected.push(id) },
        get(n) { return this[n] },
      })
      await portal().props.onClick()
      await rerender()
      assert.deepEqual(selected, ['feiyu-world'], '入口走 navigateToPanel("feiyu-world")')
      assert.equal(closeCalls.length, 1, '跳成后收起设置弹窗（props.close）')

      // 命令舱里的「前往世界」组：同样走 navigateToPanel + 收起弹窗
      for (const [cmdId, panel] of [['nav-world', 'feiyu-world'], ['nav-memory', 'feiyu-memory']]) {
        selected.length = 0; closeCalls.length = 0
        byCls(tree, 'fy-wb-kbd-btn')[0].props.onClick()
        await rerender()
        const item = byCls(tree, 'fy-cmd-item').find((n) => n.props['data-cmd-id'] === cmdId)
        assert.ok(item, '命令舱应有 ' + cmdId)
        await item.props.onClick()
        await rerender()
        assert.deepEqual(selected, [panel], cmdId + ' → navigateToPanel(' + panel + ')')
        assert.equal(closeCalls.length, 1, cmdId + ' 跳成后收起设置弹窗')
        assert.equal(byCls(tree, 'fy-cmd-backdrop').length, 0, cmdId + ' 执行后命令舱关闭')
      }
      mod.apply({ slots: { inject: (_s, fn) => fn(), register: () => () => {} } })   // 还原成无 layout，别影响后面的块
    }

    // ③ 分类坞滑动光学胶囊：零 Hook ref 回调写 CSS 变量，无 DOM 度量时静默退化
    {
      const box = byCls(tree, 'fy-wb-pills')[0]
      assert.ok(hasCls(box.children[0], 'fy-wb-slider') && box.children[0].props['aria-hidden'] === 'true', '滑块是 .fy-wb-pills 的首个子节点且 aria-hidden')
      const on = byCls(tree, 'fy-wb-pill').filter((n) => hasCls(n, 'on'))
      assert.equal(on.length, 1)
      assert.equal(typeof on[0].props.ref, 'function', '选中的胶囊带 ref 回调')
      assert.ok(byCls(tree, 'fy-wb-pill').filter((n) => !hasCls(n, 'on')).every((n) => n.props.ref === undefined), '未选中的胶囊不带 ref')
      const calls = []
      const holder = { style: { setProperty: (k, v) => calls.push([k, v]) }, classList: { add: (c) => calls.push(['class', c]) } }
      on[0].props.ref({ parentNode: holder, offsetLeft: 12, offsetTop: 3, offsetWidth: 64, offsetHeight: 28 })
      assert.deepEqual(Object.fromEntries(calls), { '--pill-x': '12px', '--pill-y': '3px', '--pill-w': '64px', '--pill-h': '28px', class: 'has-slider' })
      calls.length = 0
      on[0].props.ref(null)
      on[0].props.ref({ parentNode: holder })
      on[0].props.ref({ parentNode: null, offsetWidth: 10 })
      assert.equal(calls.length, 0, '缺 DOM 度量 / 卸载时不写任何东西、不抛错')
    }

    // ④ 状态点跳转：分类过滤态下点通道点 → 先回到「全部」，再滚动并脉冲高亮
    {
      byCls(tree, 'fy-wb-pill').find((n) => n.props['data-wb-pill'] === 'core').props.onClick()
      await rerender()
      assert.equal(tree.props['data-wb-cat'], 'core')
      const scrolled = []
      const pulsed = []
      const origGet = document.getElementById
      document.getElementById = (id) => ({
        offsetWidth: 10,
        scrollIntoView: (o) => scrolled.push([id, o]),
        classList: { add: (c) => pulsed.push([id, c]), remove() {} },
      })
      try {
        byCls(byCls(tree, 'fy-statusbar')[0], 'fy-sb-dot').find((n) => n.props['data-conn'] === 'esp32').props.onClick()
        await rerender()
      } finally { document.getElementById = origGet }
      assert.equal(tree.props['data-wb-cat'], 'all', '过滤态点状态点必须先把分类坞切回「全部」')
      assert.deepEqual(scrolled, [['fy-esp32', { behavior: 'smooth', block: 'center' }]], '滚到目标通道卡（居中）')
      assert.deepEqual(pulsed, [['fy-esp32', 'fy-card-locate']], '目标卡脉冲高亮')
    }

    // ⑤ 音色卡：概率滑条 + 「全部试听」并入当前音色行，音色工坊行已删
    {
      const vc = byId(tree, 'fy-card-voice')
      assert.equal(byCls(vc, 'fy-prob').length, 2, '语音概率 / 表情包概率各一个 ProbabilitySlider')
      assert.ok(!allText(vc).includes('音色工坊'), '音色工坊行已删')
      const row = byCls(vc, 'fy-field').find((r) => allText(byCls(r, 'fy-label')[0] || {}).includes('当前音色'))
      const btnLabels = collect(row, (n) => n.type === 'button').map((n) => (n.children || []).join(''))
      assert.deepEqual(btnLabels, ['试听', '全部试听'], '「全部试听」紧挨「试听」放在当前音色行里')
      assert.ok(inputsOf(vc).some((n) => n.props.id === 'fy-in-qq-voice-chance' && n.props.type === 'number'), '语音概率数值框 id 不变')
      assert.ok(inputsOf(vc).some((n) => n.props.id === 'fy-in-qq-stickerChance' && n.props.type === 'number'), '表情包概率数值框 id 不变')
    }

    // ⑥ 作息：已迁走的运行时阅读区不在；24h 时间轴 + 预设 + 步进器 + 醒来次数上限 12
    {
      const sc = () => byId(tree, 'fy-card-schedule')
      const field = (id) => inputsOf(sc()).find((n) => n.props.id === id)
      for (const gone of ['观看日报', '复盘日记', '生成今日日报', '写今日复盘']) assert.ok(!allText(sc()).includes(gone), '作息卡不应再有：' + gone)
      assert.equal(byCls(sc(), 'fy-report').length, 0, '日报阅读器 <pre> 已迁走')
      assert.equal(field('fy-night-wakes').props.max, 12, '醒来次数上限是 12（旧版错夹到 5）')
      assert.equal(field('fy-night-wakes').props.min, 1)

      const circ = () => byCls(sc(), 'fy-circ')[0]
      assert.ok(circ(), '作息卡里有 CircadianTimeline')
      const kids = flatKids(sc().children || [])
      assert.ok(kids.findIndex((n) => hasCls(n, 'fy-circ')) < kids.findIndex((n) => n.props && n.props.id === 'fy-night-start') || byCls(sc(), 'fy-circ').length === 1, '时间轴在输入框之前')
      assert.ok(allText(circ()).includes('20:00 → 24:00') && allText(circ()).includes('4h · 醒 2 次'), '摘要：窗口 + 时长 + 醒来次数：' + allText(circ()))
      const spans = byCls(circ(), 'fy-circ-span')
      assert.deepEqual(spans.map((n) => [n.props.style.left, n.props.style.width]), [['83.333%', '16.667%']], '20:00→24:00 一段')
      assert.deepEqual(byCls(circ(), 'fy-circ-pip').map((n) => n.props.style.left), ['87.500%', '95.833%'], '醒 2 次 = 两枚钻石刻度')
      assert.deepEqual(byCls(circ(), 'fy-circ-tick').map((n) => (n.children || []).join('')), ['00', '06', '12', '18', '24'], '00 · 06 · 12 · 18 · 24 刻度')
      const handles = collect(circ(), (n) => n.props.role === 'slider')
      assert.deepEqual(handles.map((n) => n.props['data-handle']), ['start', 'end'])
      assert.deepEqual(handles.map((n) => n.props['aria-valuenow']), [1200, 1440])
      assert.deepEqual(handles.map((n) => n.props['aria-valuetext']), ['20:00', '24:00'])
      assert.ok(handles.every((n) => n.props.tabIndex === 0 && n.props['aria-label']), '把手可聚焦且有名字')
      const presets = byCls(circ(), 'fy-circ-preset')
      assert.deepEqual(presets.map((n) => (n.children || []).join('')), ['晚间 20–24', '夜猫 22–02', '全天 08–24'])
      assert.deepEqual(presets.map((n) => n.props['aria-pressed']), ['true', 'false', 'false'], '当前窗口对应的预设高亮')

      // 键盘：→ 加 30 分钟，实时写草稿；抬键才落盘（只发一次）
      const startH = () => collect(circ(), (n) => n.props['data-handle'] === 'start')[0]
      const endH = () => collect(circ(), (n) => n.props['data-handle'] === 'end')[0]
      fetchPosts.length = 0
      let prevented = 0
      startH().props.onKeyDown({ key: 'ArrowRight', preventDefault() { prevented++ } })
      await rerender()
      assert.equal(prevented, 1)
      assert.equal(field('fy-night-start').props.value, '20:30', '按键实时写草稿')
      assert.equal(nightPosts().length, 0, '按键过程中不落盘')
      await startH().props.onKeyUp()
      await settle(); await settle(); await rerender()
      assert.deepEqual(nightPosts(), [{ night: { windows: [{ start: '20:30', end: '24:00', wakes: 2 }] } }], '抬键后落盘')
      // 夹紧：结束把手已在 24:00，再按 → 不越界
      endH().props.onKeyDown({ key: 'ArrowRight', preventDefault() {} })
      await rerender()
      assert.equal(field('fy-night-end').props.value, '24:00', '结束把手夹在 24:00')
      await endH().props.onKeyUp()
      await settle(); await rerender()

      // 预设：一键写入并落盘；跨零点预设画成两段
      fetchPosts.length = 0
      await collect(circ(), (n) => n.props['data-preset'] === 'owl')[0].props.onClick()
      await settle(); await settle(); await rerender()
      assert.deepEqual(nightPosts(), [{ night: { windows: [{ start: '22:00', end: '02:00', wakes: 2 }] } }], '夜猫预设落盘')
      assert.ok(allText(circ()).includes('22:00 → 02:00') && allText(circ()).includes('4h · 醒 2 次'))
      assert.deepEqual(byCls(circ(), 'fy-circ-span').map((n) => [n.props.style.left, n.props.style.width]), [['91.667%', '8.333%'], ['0.000%', '8.333%']], '跨零点 = 两段')
      assert.equal(collect(circ(), (n) => n.props['data-preset'] === 'owl')[0].props['aria-pressed'], 'true')

      // 指针拖拽：15 分钟吸附，实时写草稿，松手才落盘；副键不响应
      const rail = byCls(circ(), 'fy-circ-rail')[0]
      rail.props.ref.current = { getBoundingClientRect: () => ({ left: 100, width: 1440 }) }
      const cap = []
      const target = { setPointerCapture: () => cap.push('set'), releasePointerCapture: () => cap.push('release') }
      fetchPosts.length = 0
      startH().props.onPointerDown({ button: 2, pointerId: 7, currentTarget: target })
      startH().props.onPointerMove({ clientX: 100 + 1000 })
      await rerender()
      assert.equal(field('fy-night-start').props.value, '22:00', '副键按下不进入拖拽')
      startH().props.onPointerDown({ button: 0, pointerId: 7, currentTarget: target })
      assert.deepEqual(cap, ['set'], '主键按下捕获指针')
      startH().props.onPointerMove({ clientX: 100 + 1291 })
      await rerender()
      assert.equal(field('fy-night-start').props.value, '21:30', '拖到 1291 分钟 → 吸附 21:30')
      startH().props.onPointerMove({ clientX: 100 + 1350 })
      await rerender()
      assert.equal(field('fy-night-start').props.value, '22:30')
      assert.equal(nightPosts().length, 0, '拖拽过程中不落盘')
      await startH().props.onPointerUp({ pointerId: 7, currentTarget: target })
      await settle(); await settle(); await rerender()
      assert.deepEqual(cap, ['set', 'release'])
      assert.deepEqual(nightPosts(), [{ night: { windows: [{ start: '22:30', end: '02:00', wakes: 2 }] } }], '松手落盘（只一次，取最后位置）')
      // 没有位置度量（拿不到轨道矩形）时拖拽是空操作
      rail.props.ref.current = null
      startH().props.onPointerDown({ button: 0, pointerId: 8, currentTarget: target })
      startH().props.onPointerMove({ clientX: 5 })
      await startH().props.onPointerUp({ pointerId: 8, currentTarget: target })
      await rerender()
      assert.equal(field('fy-night-start').props.value, '22:30')

      // 步进器：± 即时落盘；输入框失焦按 1–12 归一
      const stepBtn = (label) => collect(sc(), (n) => n.type === 'button' && n.props['aria-label'] === label)[0]
      fetchPosts.length = 0
      await stepBtn('增加醒来次数').props.onClick()
      await settle(); await settle(); await rerender()
      assert.equal(nightPosts().at(-1).night.windows[0].wakes, 3, '+ → 3 次')
      assert.equal(String(field('fy-night-wakes').props.value), '3')
      assert.ok(allText(circ()).includes('醒 3 次'))
      assert.equal(byCls(circ(), 'fy-circ-pip').length, 3, '3 次 = 3 枚刻度')
      field('fy-night-wakes').props.onChange({ target: { value: '20' } })
      await rerender()
      fetchPosts.length = 0
      await field('fy-night-wakes').props.onBlur()
      await settle(); await settle(); await rerender()
      assert.equal(nightPosts().at(-1).night.windows[0].wakes, 12, '输 20 → 夹到 12 落盘')
      assert.equal(String(field('fy-night-wakes').props.value), '12', '落盘后输入框同步成 12')
      assert.ok(stepBtn('增加醒来次数').props.disabled, '到 12 后 + 禁用')
      assert.equal(byCls(circ(), 'fy-circ-pip').length, 12, '12 次 = 12 枚刻度')
      field('fy-night-wakes').props.onChange({ target: { value: '0' } })
      await rerender()
      await field('fy-night-wakes').props.onBlur()
      await settle(); await settle(); await rerender()
      assert.equal(nightPosts().at(-1).night.windows[0].wakes, 1, '输 0 → 夹到 1')
      assert.ok(stepBtn('减少醒来次数').props.disabled, '到 1 后 − 禁用')

      // 非法时间：不落盘、如实提示、时间轴只剩提示不画窗口
      fetchPosts.length = 0
      field('fy-night-start').props.onChange({ target: { value: '25:99' } })
      await rerender()
      assert.equal(circ().props['data-valid'], 'false')
      assert.ok(allText(circ()).includes('时间格式应为 HH:MM'))
      assert.equal(byCls(circ(), 'fy-circ-span').length + byCls(circ(), 'fy-circ-pip').length + collect(circ(), (n) => n.props.role === 'slider').length, 0, '非法时间不画窗口 / 刻度 / 把手')
      await field('fy-night-start').props.onBlur()
      await settle(); await rerender()
      assert.equal(nightPosts().length, 0, '非法时间不落盘')
      assert.ok(allText(tree).includes('作息时间格式应为 HH:MM'), '如实提示')
      // 写法归一：全角冒号 / 一位小时 → 规范 HH:MM
      field('fy-night-start').props.onChange({ target: { value: '8：30' } })
      await rerender()
      await field('fy-night-start').props.onBlur()
      await settle(); await settle(); await rerender()
      assert.equal(nightPosts().at(-1).night.windows[0].start, '08:30')
      assert.equal(field('fy-night-start').props.value, '08:30', '落盘后输入框同步成规范写法')
    }

    // ⑦ 角色设定：实时 字数·行数 遥测 + 未保存琥珀点；保存成功才清点（按钮始终可点）
    {
      await remount()
      const pc = () => byId(tree, 'fy-card-persona')
      const ta = () => collect(pc(), (n) => n.type === 'textarea')[0]
      const counter = () => byCls(pc(), 'fy-persona-count')[0]
      const dots = () => byCls(pc(), 'fy-persona-dirty').length
      const saveBtn = () => collect(pc(), (n) => n.type === 'button' && (n.children || []).includes('保存角色设定'))[0]
      assert.ok(allText(counter()).includes('6 字 · 1 行'), '初始遥测：' + allText(counter()))
      assert.equal(dots(), 0, '刚读到的设定没有未保存点')
      ta().props.onChange({ target: { value: '我是大肥鱼。\n第二 行' } })
      await rerender()
      assert.ok(allText(counter()).includes('9 字 · 2 行'), '空白不计字：' + allText(counter()))
      assert.equal(dots(), 1, '改过 → 亮未保存点')
      assert.ok(!saveBtn().props.disabled, '保存按钮始终可点')
      fetchPosts.length = 0
      await saveBtn().props.onClick()
      await rerender()
      assert.deepEqual(JSON.parse(fetchPosts.find((p) => p.url === '/dsh-feiyu/api/persona').body), { text: '我是大肥鱼。\n第二 行' })
      assert.equal(dots(), 0, '保存成功后基线前移，未保存点熄灭')
      ta().props.onChange({ target: { value: '我是大肥鱼。' } })
      await rerender()
      assert.equal(dots(), 1, '相对新基线又改动 → 再亮')
      // 保存失败：基线不动，未保存点继续亮
      const okFetch = globalThis.fetch
      globalThis.fetch = async (url, init) => (url === '/dsh-feiyu/api/persona' && init && init.method === 'POST')
        ? { ok: false, status: 500, text: async () => JSON.stringify({ ok: false, error: 'disk full' }) }
        : okFetch(url, init)
      try { await saveBtn().props.onClick(); await rerender() } finally { globalThis.fetch = okFetch }
      assert.equal(dots(), 1, '保存失败时未保存点保持')
      assert.ok(allText(tree).includes('保存失败'))
    }

    // ⑧ 危险区 active：只在对应开关为开时亮（不加 .fy-zone-summary）
    {
      const cfg = cloneCfg()
      cfg.freedom = { enabled: true }
      cfg.bilibili = { danmaku: { enabled: true } }
      cfg.douyin = Object.assign({}, cfg.douyin, { atMention: true })
      cfg.qq = Object.assign({}, cfg.qq, { sing: true })
      await remount(cfg)
      for (const t of ['活人感', '风控风险', '完全自由', '实验功能']) assert.equal(zoneOf(t).props['data-active'], 'true', t + ' 开着 → active')
      assert.equal(byCls(tree, 'fy-zone-summary').length, 0, '不加 .fy-zone-summary')
      const cfg2 = cloneCfg()
      cfg2.web = { selfUpgrade: { enabled: true } }
      await remount(cfg2)
      assert.equal(zoneOf('实验功能').props['data-active'], 'true', '任一实验项开 → 实验功能亮')
      assert.equal(zoneOf('活人感').props['data-active'], undefined)
      assert.equal(zoneOf('完全自由').props['data-active'], undefined)
    }
  } finally {
    RESPONSES['/dsh-feiyu/api/config'] = baseResp
    globalThis.fetch = origFetch
  }
}

// ── 坏配置（T04）：GET /config 回 200 {ok:false,code} 时渲染修复入口，而不是「载入失败」──
{
  const origST = globalThis.setTimeout
  const origFetch = globalThis.fetch
  const settle = () => new Promise((r) => origST(r, 25))
  const savedCfg = RESPONSES['/dsh-feiyu/api/config']
  const resetAll = async () => {
    state.length = 0; effects.length = 0; fetchCalls = []; fetchPosts = []
    await rerender(); await settle(); await rerender()
  }
  const CORRUPT = {
    ok: false, code: 'E_CONFIG_CORRUPT',
    error: '配置文件不是合法 JSON：C:/Users/x/.dsh/feiyu.config.json（Unexpected token）',
    configPath: 'C:/Users/x/.dsh/feiyu.config.json',
    bakAvailable: true,
  }
  try {
    // ① 有备份：渲染「从备份恢复」，且不落进「载入失败」分支
    RESPONSES['/dsh-feiyu/api/config'] = CORRUPT
    await resetAll()
    const t = allText(tree)
    assert.ok(t.includes('配置文件损坏'), '坏配置应显示「配置文件损坏」：' + t.slice(0, 200))
    assert.ok(!t.includes('载入失败'), '坏配置不是请求失败，不该显示「载入失败」')
    assert.ok(t.includes('feiyu.config.json'), '应告诉主人是哪个文件坏了')
    assert.ok(t.includes('备份'), '有 .bak 时应提示可以恢复')
    const btn = collect(tree, (n) => n.type === 'button' && (n.children || []).includes('从备份恢复'))[0]
    assert.ok(btn, '应有「从备份恢复」按钮')
    assert.ok(!btn.props.disabled, '有备份时按钮可用')

    // ② 点恢复 → POST /config/repair → 重新载入
    fetchPosts.length = 0
    await btn.props.onClick()
    await settle(); await rerender()
    assert.ok(fetchPosts.some((p) => p.url === '/dsh-feiyu/api/config/repair'), '恢复应 POST /config/repair')

    // ③ 恢复成功后回到正常面板
    RESPONSES['/dsh-feiyu/api/config'] = savedCfg
    await resetAll()
    assert.ok(!allText(tree).includes('配置文件损坏'), '恢复正常后不再显示损坏提示')
    assert.ok(allText(tree).includes('大肥鱼'), '恢复正常后渲染正常面板')

    // ④ 没有备份：按钮禁用，文案说清楚要手动修
    RESPONSES['/dsh-feiyu/api/config'] = Object.assign({}, CORRUPT, { bakAvailable: false })
    await resetAll()
    const t2 = allText(tree)
    assert.ok(t2.includes('没有可用的备份'), '无备份时如实说明：' + t2.slice(0, 200))
    const btn2 = collect(tree, (n) => n.type === 'button' && (n.children || []).includes('从备份恢复'))[0]
    assert.ok(btn2 && btn2.props.disabled, '无备份时「从备份恢复」禁用（点了也恢复不出来）')
    assert.ok(collect(tree, (n) => n.type === 'button' && (n.children || []).includes('重新读取')).length === 1, '仍有「重新读取」入口')

    // ⑤ 保存失败回滚草稿：草稿留着没落盘的错值，主人会以为已经生效（T04 完成标准）
    RESPONSES['/dsh-feiyu/api/config'] = savedCfg
    await resetAll()
    const baseInput = () => inputsOf(tree).find((n) => n.props.value === 'https://api.deepseek.com/v1' || n.props.placeholder === 'https://api.deepseek.com/v1')
    const before = baseInput()
    assert.ok(before && before.props.onBlur, '接口地址输入框应有失焦保存')
    globalThis.fetch = async (url, init) => {
      if (url === '/dsh-feiyu/api/config' && init && init.method === 'POST') {
        return { ok: false, status: 500, text: async () => JSON.stringify({ ok: false, error: 'disk full' }) }
      }
      return origFetch(url, init)
    }
    before.props.onChange({ target: { value: 'https://bad.example/v1' } })
    await rerender()
    assert.equal(baseInput().props.value, 'https://bad.example/v1', '输入后草稿是用户输入的值')
    await baseInput().props.onBlur({ target: { value: 'https://bad.example/v1' } })
    await settle(); await rerender()
    globalThis.fetch = origFetch
    assert.equal(baseInput().props.value, 'https://api.deepseek.com/v1', '保存失败后草稿回滚到盘上的值')
    assert.ok(allText(tree).includes('保存失败'), '保存失败仍要如实提示')
  } finally {
    RESPONSES['/dsh-feiyu/api/config'] = savedCfg
    globalThis.fetch = origFetch
    globalThis.setTimeout = origST
  }
}

// ── T07：首屏待处理清单（/api/doctor）三态 + 修复按钮的四种结果 ─────────────
{
  const origFetch = globalThis.fetch
  const settle = () => new Promise((r) => setTimeout(r, 0))
  const fixture = (entries, fixable, extra) => Object.assign({
    ok: entries.every((e) => e.severity !== 'blocker'),
    checkedAt: 1733100000000,
    counts: {
      blocker: entries.filter((e) => e.severity === 'blocker').length,
      warn: entries.filter((e) => e.severity === 'warn').length,
      info: entries.filter((e) => e.severity === 'info').length,
    },
    entries,
    fixable: fixable || [],
  }, extra || {})
  const E = (id, severity, title, extra) => Object.assign({
    id, source: 'test', severity, title, detail: title + '的说明', checkedAt: 1733100000000, stale: false,
  }, extra || {})
  const AUTO = (label, why) => ({ kind: 'auto', label, why: why || label })
  const ELEV = (label, why) => ({ kind: 'elevated', label, why: why || label })
  const MANUAL = (label, why) => ({ kind: 'manual', label, why: why || label })

  // 重新挂载整页（清空 hooks 状态），让待处理面板重新读一次 /api/doctor
  const mount = async (doc) => {
    RESPONSES['/dsh-feiyu/api/doctor'] = doc
    state.length = 0
    effects.length = 0
    await rerender()
    await settle()
    await rerender()
  }
  const panel = () => byCls(tree, 'fy-pending')[0]
  const panelText = () => allText(panel())
  const fixBtns = () => collect(panel(), (n) => n.type === 'button' && hasCls(n, 'fy-pending-fix'))
  const fixBtn = (label) => fixBtns().find((n) => (n.children || []).join('') === label)

  const blocker = E('config.corrupt', 'blocker', '配置文件不是合法 JSON', {
    fix: AUTO('从备份恢复配置', '把 .bak 写回'), detail: '文件：C:/Users/x/.dsh/feiyu.config.json（有 .bak）',
  })
  const warn = E('channel.qq.down', 'warn', 'QQ 通道没在跑', { fix: AUTO('重启 QQ 通道') })
  const info = E('selftest.never', 'info', '还没跑过完整体检', { fix: MANUAL('跑一次体检', '面板「体检」按钮'), stale: true })

  // ① 有 blocker：清单置顶、计数、修复按钮、手动项、落盘标记
  await mount(fixture([blocker, warn, info], ['config.corrupt', 'channel.qq.down']))
  assert.equal(panel().props['data-doctor'], 'issues', '待处理面板应进入 issues 态：' + panelText())
  {
    const t = panelText()
    for (const must of ['待处理', '阻断 1', '注意 1', '提示 1', '配置文件不是合法 JSON', 'QQ 通道没在跑', '还没跑过完整体检', '落盘报告', '需手动：跑一次体检']) {
      assert.ok(t.includes(must), '待处理(blocker)缺少：' + must)
    }
    const topKids = flatKids(tree.children || [])
    assert.ok(topKids.findIndex((n) => hasCls(n, 'fy-pending')) < topKids.findIndex((n) => hasCls(n, 'fy-statusbar')), '待处理面板在状态条之前（首屏）')
    assert.equal(fixBtns().length, 2, '只有 auto/elevated 条目显示修复按钮')
    assert.ok(fixBtn('从备份恢复配置') && fixBtn('重启 QQ 通道'), '修复按钮用条目自己的 label')
  }

  // ② 200 verified：POST 只带 id → 重拉清单 → 条目消失、显示「一切正常」
  {
    RESPONSES['/dsh-feiyu/api/doctor'] = fixture([], [])   // 模拟后端重探后条目消失
    const posts = []
    globalThis.fetch = async (url, init) => {
      if (url === '/dsh-feiyu/api/doctor/fix' && init && init.method === 'POST') {
        posts.push(JSON.parse(init.body))
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, id: 'config.corrupt', verified: true, verifiedAt: 1733100001000, entry: null }) }
      }
      return origFetch(url, init)
    }
    try {
      await fixBtn('从备份恢复配置').props.onClick()
      await rerender()
    } finally { globalThis.fetch = origFetch }
    assert.deepEqual(posts, [{ id: 'config.corrupt' }], '修复 POST 只带 id')
    assert.equal(panel().props['data-doctor'], 'clear')
    assert.ok(panelText().includes('一切正常'), 'verified 后重拉清单 → 一切正常')
    assert.ok(!panelText().includes('配置文件不是合法 JSON'), 'verified 后条目消失')
  }

  // ③ 202 pending：等 UAC，条目保留并如实提示
  {
    const fw = E('esp32.firewall.missing', 'blocker', '防火墙没有放行 ESP32 网关', { fix: ELEV('添加防火墙规则', '会弹出管理员授权') })
    await mount(fixture([fw], ['esp32.firewall.missing']))
    globalThis.fetch = async (url, init) => {
      if (url === '/dsh-feiyu/api/doctor/fix' && init && init.method === 'POST') {
        return { ok: false, status: 202, text: async () => JSON.stringify({ ok: false, code: 'E_APPLY_FAILED', id: 'esp32.firewall.missing', verified: false, pending: true, error: '已请求提权，请在 UAC 窗口点「是」', entry: fw }) }
      }
      return origFetch(url, init)
    }
    try {
      await fixBtn('添加防火墙规则').props.onClick()
      await rerender()
    } finally { globalThis.fetch = origFetch }
    assert.ok(panelText().includes('UAC'), '202 应提示在等 UAC')
    assert.ok(panelText().includes('防火墙没有放行 ESP32 网关'), '202 后条目保留')
    assert.equal(panel().props['data-doctor'], 'issues')
  }

  // ④ 400 未知 id / 前置条件不满足：如实显示原因，条目保留
  {
    await mount(fixture([blocker], ['config.corrupt']))
    globalThis.fetch = async (url, init) => {
      if (url === '/dsh-feiyu/api/doctor/fix' && init && init.method === 'POST') {
        return { ok: false, status: 400, text: async () => JSON.stringify({ ok: false, code: 'E_PRECONDITION', id: 'config.corrupt', error: '没有可用的备份（.bak 不存在），只能手工修配置文件' }) }
      }
      return origFetch(url, init)
    }
    try {
      await fixBtn('从备份恢复配置').props.onClick()
      await rerender()
    } finally { globalThis.fetch = origFetch }
    assert.ok(panelText().includes('无法修复：没有可用的备份'), '400 显示前置条件原因')
    assert.ok(panelText().includes('配置文件不是合法 JSON'), '400 后条目保留')
  }

  // ⑤ 409 执行了但没修好：条目保留，并用响应里的 entry 换掉旧说明
  {
    const after = E('channel.qq.down', 'warn', 'QQ 通道没在跑', { fix: AUTO('重启 QQ 通道'), detail: '端口 3001 仍被占用，进程没起来' })
    await mount(fixture([warn], ['channel.qq.down']))
    globalThis.fetch = async (url, init) => {
      if (url === '/dsh-feiyu/api/doctor/fix' && init && init.method === 'POST') {
        return { ok: false, status: 409, text: async () => JSON.stringify({ ok: false, code: 'E_APPLY_FAILED', id: 'channel.qq.down', verified: false, error: '修复已执行，但重探后问题仍在', entry: after }) }
      }
      return origFetch(url, init)
    }
    try {
      await fixBtn('重启 QQ 通道').props.onClick()
      await rerender()
    } finally { globalThis.fetch = origFetch }
    assert.ok(panelText().includes('修复已执行，但重探后问题仍在'), '409 显示原因')
    assert.ok(panelText().includes('端口 3001 仍被占用'), '409 用响应里的 entry 更新说明')
    assert.ok(panelText().includes('QQ 通道没在跑'), '409 后条目保留')
  }

  // ⑥ 只有 warn/info：没有阻断项，清单照常显示
  await mount(fixture([warn, info], ['channel.qq.down']))
  {
    const t = panelText()
    for (const must of ['阻断 0', '注意 1', '提示 1', 'QQ 通道没在跑', '还没跑过完整体检']) assert.ok(t.includes(must), '待处理(warn/info)缺少：' + must)
    assert.equal(byCls(panel(), 'sev-blocker').length, 0, '没有阻断项时不出现阻断标签')
    assert.ok(!t.includes('一切正常'), '有待处理项时不显示「一切正常」')
    assert.equal(fixBtns().length, 1, '只有可自动修复的 warn 项有按钮')
  }

  // ⑦ 全部正常：显示「一切正常」，不渲染条目
  await mount(fixture([], []))
  assert.equal(panel().props['data-doctor'], 'clear')
  assert.ok(panelText().includes('一切正常'), '空清单显示「一切正常」')
  assert.equal(collect(panel(), (n) => hasCls(n, 'fy-pending-item')).length, 0, '空清单不渲染条目')

  // ⑧ 接口读不到：降级成一行错误，不拖垮整页
  {
    const saved = RESPONSES['/dsh-feiyu/api/doctor']
    delete RESPONSES['/dsh-feiyu/api/doctor']
    state.length = 0
    effects.length = 0
    await rerender()
    await settle()
    await rerender()
    assert.equal(panel().props['data-doctor'], 'error')
    assert.ok(panelText().includes('待处理清单读取失败'), 'doctor 读不到时降级提示')
    assert.ok(allText(tree).includes('大肥鱼'), 'doctor 读不到不影响其余面板')
    RESPONSES['/dsh-feiyu/api/doctor'] = saved
  }

  // ⑨ fixReceipt 纯函数：四种 HTTP 结果与未知 severity
  assert.equal(CT.fixReceipt(200, { verified: true }).kind, 'ok')
  assert.equal(CT.fixReceipt(202, { pending: true, error: '等 UAC' }).kind, 'pending')
  assert.equal(CT.fixReceipt(400, { error: '前置条件' }).kind, 'err')
  assert.equal(CT.fixReceipt(409, { error: '还在' }).kind, 'err')
  assert.ok(CT.fixReceipt(200, { manual: true, fix: { why: '手动做' } }).text.includes('需要手动处理'), 'manual 200 → 需要手动处理')
  assert.equal(CT.sevOf({ severity: 'nope' }), 'warn', '未知 severity 折成 warn')
}

// ── T08：配置向导（四步 · 医生修复只认重探 · 三种失败路径）──────────────────
{
  const origFetch = globalThis.fetch
  const settle = () => new Promise((r) => setTimeout(r, 0))
  const fixture = (entries, fixable, extra) => Object.assign({
    ok: entries.every((e) => e.severity !== 'blocker'),
    checkedAt: 1733100000000,
    counts: {
      blocker: entries.filter((e) => e.severity === 'blocker').length,
      warn: entries.filter((e) => e.severity === 'warn').length,
      info: entries.filter((e) => e.severity === 'info').length,
    },
    entries,
    fixable: fixable || [],
  }, extra || {})
  const E = (id, severity, title, extra) => Object.assign({
    id, source: 'test', severity, title, detail: title + '的说明', checkedAt: 1733100000000, stale: false,
  }, extra || {})
  const AUTO = (label, why) => ({ kind: 'auto', label, why: why || label })

  const wiz = () => byCls(tree, 'fy-wizard')[0]
  const wizText = () => allText(wiz())
  const wizBtn = (label) => collect(wiz(), (n) => n.type === 'button' && (n.children || []).join('') === label)[0]
  const platBtn = (key) => collect(wiz(), (n) => n.type === 'button' && n.props['data-platform'] === key)[0]
  const wizInput = (aria) => inputsOf(wiz()).find((n) => n.props['aria-label'] === aria)
  const stepOf = () => wiz().props['data-step']
  const nextBtn = () => wizBtn('下一步') || wizBtn('保存并下一步') || wizBtn('下一步：启用')
  const click = async (node) => {
    assert.ok(node, '要点的元素不存在')
    await node.props.onClick()
    await rerender()
    await settle()
    await rerender()
  }
  const mountWizard = async (doc) => {
    RESPONSES['/dsh-feiyu/api/doctor'] = doc
    RESPONSES['/dsh-feiyu/api/connections'] = FX.loggedIn
    state.length = 0
    effects.length = 0
    fetchPosts.length = 0
    await rerender()
    await settle()
    await rerender()
    assert.equal(wiz().props['data-wizard'], 'closed', '向导默认收起')
    const launch = wizBtn('按向导配置')
    assert.ok(launch, '收起时应有「按向导配置」入口')
    await click(launch)
    assert.equal(wiz().props['data-wizard'], 'open')
  }
  const withFetch = async (fn, mock) => {
    globalThis.fetch = mock
    try { await fn() } finally { globalThis.fetch = origFetch }
  }

  // 入口与位置：待处理 → 向导 → 状态条；不替换 T07 的首屏
  await mountWizard(fixture([], []))
  {
    const topKids = flatKids(tree.children || [])
    const iP = topKids.findIndex((n) => hasCls(n, 'fy-pending'))
    const iW = topKids.findIndex((n) => hasCls(n, 'fy-wizard'))
    const iS = topKids.findIndex((n) => hasCls(n, 'fy-statusbar'))
    assert.ok(iP >= 0 && iP < iW && iW < iS, '向导挂在待处理清单与状态条之间')
    assert.equal(collect(wiz(), (n) => hasCls(n, 'fy-wizard-step')).length, 4, '打开后显示四步')
    assert.ok(allText(byCls(tree, 'fy-pending')[0]).includes('待处理'), 'T07 的待处理清单仍在')
  }

  // ① 必填校验失败：留在本步、错误逐项出现、已填内容保留；保存成功后密码框清空
  await click(platBtn('bilibili'))
  assert.equal(stepOf(), 0, '选平台不自动前进')
  assert.ok(hasCls(platBtn('bilibili'), 'on'), '选中的平台高亮')
  await click(nextBtn())
  assert.equal(stepOf(), 1)
  assert.ok(wizText().includes('SESSDATA') && wizText().includes('bili_jct'), '第 2 步显示必填字段')
  await click(wizBtn('保存并下一步'))
  assert.equal(stepOf(), 1, '校验失败不得前进')
  assert.ok(wizText().includes('SESSDATA 是必填项') && wizText().includes('bili_jct 是必填项'), '逐项报必填')
  wizInput('SESSDATA').props.onChange({ target: { value: 'sess-SECRET' } })
  await rerender()
  await click(wizBtn('保存并下一步'))
  assert.equal(stepOf(), 1)
  assert.ok(wizText().includes('bili_jct 是必填项') && !wizText().includes('SESSDATA 是必填项'), '只报还缺的那项')
  assert.equal(wizInput('SESSDATA').props.value, 'sess-SECRET', '校验失败保留已填内容')
  wizInput('bili_jct').props.onChange({ target: { value: 'jct-SECRET' } })
  await rerender()
  fetchPosts.length = 0
  await click(wizBtn('保存并下一步'))
  assert.equal(stepOf(), 2, '保存成功进入测试')
  const ckPost = fetchPosts.find((p) => p.url === '/dsh-feiyu/api/cookie')
  assert.ok(ckPost, 'Cookie 走既有 POST /api/cookie')
  assert.deepEqual(JSON.parse(ckPost.body), { sessdata: 'sess-SECRET', bili_jct: 'jct-SECRET', buvid3: '' })
  assert.ok(!JSON.stringify(tree).includes('sess-SECRET'), '保存成功后密码框清空，密钥不留在渲染树')

  // ② 测试连接失败：如实显示原因、留在测试步、不能进入启用；回上一步内容仍在
  await mountWizard(fixture([], []))
  await click(platBtn('qq'))
  await click(nextBtn())
  assert.equal(stepOf(), 1)
  wizInput('主人 QQ 号').props.onChange({ target: { value: '10001' } })
  await rerender()
  fetchPosts.length = 0
  await click(wizBtn('保存并下一步'))
  assert.equal(stepOf(), 2)
  assert.ok(fetchPosts.some((p) => p.url === '/dsh-feiyu/api/config' && String(p.body).includes('"owner"')), '主人 QQ 走既有 POST /api/config')
  await withFetch(async () => {
    await click(wizBtn('测试连接'))
  }, async (url, init) => {
    if (url === '/dsh-feiyu/api/connections/check') {
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, target: 'qq', result: { gateway: { ok: false, url: 'http://127.0.0.1:3000' }, loggedIn: null, error: '网关未监听' } }) }
    }
    return origFetch(url, init)
  })
  assert.equal(stepOf(), 2, '测试失败不得前进')
  assert.ok(wizText().includes('QQ 网关没在监听') && wizText().includes('网关未监听'), '测试失败原因可见')
  assert.ok(nextBtn().props.disabled, '测试未通过时「下一步：启用」不可点')
  await click(wizBtn('上一步'))
  assert.equal(stepOf(), 1)
  assert.equal(wizInput('主人 QQ 号').props.value, '10001', '测试失败不重置已填内容')

  // ③ 修复后重探仍在（409）：条目保留、显示新原因、不能前进
  const corrupt = E('config.corrupt', 'blocker', '配置文件不是合法 JSON', {
    fix: AUTO('从备份恢复配置', '把 .bak 写回'),
    detail: '文件：C:/Users/x/.dsh/feiyu.config.json（有 .bak）',
  })
  await mountWizard(fixture([corrupt], ['config.corrupt']))
  await click(platBtn('bilibili'))
  assert.ok(wizText().includes('配置文件不是合法 JSON') && wizText().includes('阻断 1'), '每一步都显示医生阻塞项')
  assert.ok(nextBtn().props.disabled, '有阻断项时不能进入下一步')
  const still = E('config.corrupt', 'blocker', '配置文件不是合法 JSON', {
    fix: AUTO('从备份恢复配置', '把 .bak 写回'),
    detail: '重探：文件仍是坏的',
  })
  await withFetch(async () => {
    await click(wizBtn('从备份恢复配置'))
  }, async (url, init) => {
    if (url === '/dsh-feiyu/api/doctor/fix') {
      return { ok: false, status: 409, text: async () => JSON.stringify({ ok: false, code: 'E_APPLY_FAILED', id: 'config.corrupt', verified: false, error: '修复已执行，但重探后问题仍在', entry: still }) }
    }
    return origFetch(url, init)
  })
  assert.equal(stepOf(), 0, '409 不得前进')
  assert.ok(wizText().includes('修复已执行，但重探后问题仍在'), '409 显示原因')
  assert.ok(wizText().includes('重探：文件仍是坏的'), '409 用响应里的 entry 更新说明')
  assert.ok(wizText().includes('配置文件不是合法 JSON'), '409 后条目保留')
  assert.ok(nextBtn().props.disabled, '重探仍在 → 不能前进')

  // ③b 修复接口谎报 verified：重新 GET /doctor 仍在 → 不采信
  await withFetch(async () => {
    await click(wizBtn('从备份恢复配置'))
  }, async (url, init) => {
    if (url === '/dsh-feiyu/api/doctor/fix') {
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, id: 'config.corrupt', verified: true, verifiedAt: 1733100001000, entry: null }) }
    }
    return origFetch(url, init)
  })
  assert.ok(wizText().includes('修复接口回报已通过，但重新检查后条目仍在'), '不采信 fix 的 verified')
  assert.ok(wizText().includes('配置文件不是合法 JSON'), '条目仍在')
  assert.ok(nextBtn().props.disabled, '重新检查仍在 → 不能前进')

  // ③c 重探翻转：条目消失后才放行
  RESPONSES['/dsh-feiyu/api/doctor'] = fixture([], [])
  await withFetch(async () => {
    await click(wizBtn('从备份恢复配置'))
  }, async (url, init) => {
    if (url === '/dsh-feiyu/api/doctor/fix') {
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, id: 'config.corrupt', verified: true, verifiedAt: 1733100001000, entry: null }) }
    }
    return origFetch(url, init)
  })
  assert.ok(wizText().includes('已修复，重新检查通过'), '重探翻转才报成功')
  assert.ok(!wizText().includes('配置文件不是合法 JSON'), '条目消失')
  assert.ok(!nextBtn().props.disabled, '条目消失后才允许前进')

  // ③d 有阻断项时第 4 步的「启用」也不可点（不能绕过医生直接开）
  await mountWizard(fixture([corrupt], ['config.corrupt']))
  await click(platBtn('bilibili'))
  await click(nextBtn())
  wizInput('SESSDATA').props.onChange({ target: { value: 'sess-SECRET' } })
  await rerender()
  wizInput('bili_jct').props.onChange({ target: { value: 'jct-SECRET' } })
  await rerender()
  await click(wizBtn('保存并下一步'))
  assert.equal(stepOf(), 2)
  RESPONSES['/dsh-feiyu/api/connections/check'] = { ok: true, target: 'bilibili', result: { loggedIn: true, name: '测试用户' } }
  await click(wizBtn('测试连接'))
  await click(nextBtn())
  assert.equal(stepOf(), 3)
  const enableBtn = wizBtn('启用 B站')
  assert.ok(enableBtn && enableBtn.props.disabled, '有阻断项时「启用」不可点')
  delete RESPONSES['/dsh-feiyu/api/connections/check']

  // ④ 完整走通：微信（无必填字段；开关关着时测试跳过）→ 启用 → 完成
  //    医生条目在每一步都可见，可修复项在每一步都能就地触发。
  const wxWarn = E('channel.wechat.down', 'warn', '微信通道没在跑', {
    platform: 'wechat', fix: AUTO('重启微信通道', '按平台开关把微信进程拉起来'),
  })
  await mountWizard(fixture([wxWarn], ['channel.wechat.down']))
  await click(platBtn('wechat'))
  assert.ok(wizText().includes('微信通道没在跑'), '第 1 步显示医生条目')
  await click(nextBtn())
  assert.equal(stepOf(), 1)
  assert.ok(wizText().includes('微信服务：'), '第 2 步显示服务状态')
  assert.ok(wizText().includes('微信通道没在跑') && wizBtn('重启微信通道'), '第 2 步仍显示医生条目与修复入口')
  await click(wizBtn('保存并下一步'))
  assert.equal(stepOf(), 2)
  assert.ok(wizText().includes('微信通道没在跑') && wizBtn('重启微信通道'), '第 3 步仍显示医生条目与修复入口')
  await click(wizBtn('测试连接'))
  assert.ok(wizText().includes('平台启用开关还关着'), '微信关闭时测试跳过并说明')
  assert.ok(!nextBtn().props.disabled, '跳过允许进入启用')
  await click(nextBtn())
  assert.equal(stepOf(), 3)
  assert.ok(wizText().includes('微信通道没在跑') && wizBtn('重启微信通道'), '第 4 步仍显示医生条目与修复入口')
  fetchPosts.length = 0
  await click(wizBtn('启用 微信'))
  assert.ok(fetchPosts.some((p) => p.url === '/dsh-feiyu/api/platforms'), '第 4 步复用 /platforms 开关')
  assert.ok(wizText().includes('已启用 微信'), '启用结果如实显示')
  assert.ok(wizBtn('完成'), '启用后出现「完成」')
  await click(wizBtn('完成'))
  assert.equal(wiz().props['data-wizard'], 'closed', '完成后收起')

  // ⑤ 纯函数
  assert.equal(CT.wizardValidate('bilibili', {}).ok, false)
  assert.deepEqual(Object.keys(CT.wizardValidate('bilibili', {}).errors).sort(), ['biliJct', 'biliSessdata'])
  assert.equal(CT.wizardValidate('qq', { ownerQQ: 'abc' }).ok, false)
  assert.equal(CT.wizardValidate('qq', { ownerQQ: '10001' }).ok, true)
  assert.equal(CT.wizardValidate('esp32', { espHost: '127.0.0.1' }).ok, false)
  assert.equal(CT.wizardValidate('esp32', { espHost: '' }).ok, true)
  assert.equal(CT.wizardTestVerdict('qq', 200, { ok: true, result: { gateway: { ok: false }, error: '网关未监听' } }).kind, 'fail')
  assert.equal(CT.wizardTestVerdict('bilibili', 200, { ok: true, result: { loggedIn: true, name: 'x' } }).kind, 'ok')
  assert.equal(CT.wizardTestVerdict('wechat', 200, { wechat: { alive: false } }, { platformOn: false }).kind, 'skip')
  assert.equal(CT.wizardTestVerdict('esp32', 200, { running: true, tokenSet: true, publicHost: '192.168.1.20' }, { platformOn: true }).kind, 'ok')
  assert.equal(CT.wizardEntryRelevant({ id: 'channel.qq.down', platform: 'qq' }, 'wechat'), false)
  assert.equal(CT.wizardEntryRelevant({ id: 'channel.qq.down', platform: 'qq' }, ''), false, '没选平台时不显示平台专属项')
  assert.equal(CT.wizardEntryRelevant({ id: 'config.corrupt' }, ''), true, '全局条目在选平台前也显示')
  assert.equal(CT.wizardEntryRelevant({ id: 'config.corrupt' }, 'wechat'), true)
  assert.equal(CT.wizardBlockersFor([{ id: 'x', severity: 'warn' }], 'qq').length, 0, 'warn 不挡路')
}

console.log('client-render ✓  渲染通过：状态条 + 5 通道卡（卡头平台开关/动作）· 通用区 · 自由度区 · 大脑（LLM）卡片 · ESP32 卡片（正常态 + 空状态 + 形象行推送）· 连接状态（4 夹具 + 降级 + 登录状态机）· 坏配置修复入口 · 待处理三态与修复回执 · 配置向导四步与三种失败路径 · 请求', fetchCalls.length, '次')
