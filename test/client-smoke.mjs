/**
 * client.js 冒烟测试 —— 不需要 DSH 起前端，也能验证：
 *   1. 文件能被 __ModuleLoader__ 正常装载；
 *   2. 导出了 name / inject / apply；
 *   3. apply 注册的槽位正确：settings.section 一页配置 + 会话页侧栏 sidebar.panellist/main 两页（id、label、组件都对）；
 *   4. 组件第一次渲染（loading 态）不抛错。
 *
 * 跑法：node test/client-smoke.mjs
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const repoClientPath = path.join(root, 'client.js')
const clientPath = process.env.FEIYU_CLIENT_PATH || repoClientPath

// —— 极简 React：能建树、能跑 hooks、能展开函数组件（ESP32 卡片是子组件）——
function createElement(type, props, ...children) {
  const flat = []
  for (const c of children.flat(Infinity)) flat.push(c)
  const merged = Object.assign({}, props || {})
  if (flat.length) merged.children = flat.length === 1 ? flat[0] : flat
  if (typeof type === 'function') return type(merged)
  return { type, props: merged, children: flat }
}
const state = []
const effects = []
let hookIndex = 0
let dirty = false
const reactStub = {
  createElement,
  Fragment: Symbol.for('react.fragment'),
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
    effects[i] = { deps, cleanup: fn() }
  },
  useCallback(fn, deps) {
    const i = hookIndex++
    const prev = state[i]
    const changed = !prev || !deps || !prev.deps || deps.some((d, k) => d !== prev.deps[k])
    if (changed) state[i] = { deps, fn }
    return state[i].fn
  },
  useRef: (v) => ({ current: v }),
}

let loaded = null
globalThis.window = {
  __ModuleLoader__: {
    load(spec) {
      loaded = spec
    },
  },
}
globalThis.document = {
  head: { appendChild() {} },
  getElementById: () => null,
  createElement: () => ({ dataset: {}, remove() {} }),
}
// 假后端：只给 ESP32 状态，其余 404（冒烟测试不关心）；记下全部请求，用来断言设置页不再拉 /esp32/log
const ESP32_STATUS = {
  ok: true, enabled: true, running: true,
  address: { address: '192.168.1.20', port: 8765 }, publicHost: '192.168.1.20',
  otaUrl: 'http://192.168.1.20:8765/xiaozhi/ota/', tokenSet: true, asrAvailable: true,
  devices: [{ deviceId: 'aa:bb:cc', sessionId: 's1', state: 'listening', lastSeenAt: Date.now() }],
  lastError: null,
}
const fetchedUrls = []
globalThis.fetch = async (url) => {
  fetchedUrls.push(String(url))
  if (url === '/dsh-feiyu/api/config') return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, config: {}, voices: [], configPath: 'x' }) }
  if (url === '/dsh-feiyu/api/esp32/status') return { ok: true, status: 200, text: async () => JSON.stringify(ESP32_STATUS) }
  return { ok: false, status: 404, text: async () => JSON.stringify({ ok: false, error: 'no fixture: ' + url }) }
}

require(clientPath)

assert.ok(loaded, 'client.js 没有调用 window.__ModuleLoader__.load')
assert.equal(loaded.id, 'dsh-feiyu', '模块 id 必须是包名 dsh-feiyu')

const mod = loaded.factory((name) => {
  if (name === 'react') return reactStub
  throw new Error('未预期的 require：' + name)
})

assert.equal(mod.name, 'dsh-feiyu')
assert.deepEqual(mod.inject, ['slots', 'layout'], 'inject = slots + layout（layout 供侧栏页面间跳转；均为宿主真实服务）')
assert.equal(typeof mod.apply, 'function')

// —— 模拟 ctx.slots / ctx.layout ——
const registered = []
const SLOTS = ['settings.section', 'settings.section.icon', 'main', 'sidebar.panellist']
const selected = []
const ctx = {
  slots: {
    inject(slotName, fn) {
      assert.ok(SLOTS.includes(slotName), '未预期的槽位：' + slotName)
      return fn()
    },
    register(spec, Component) {
      registered.push({ spec, Component })
      return () => {}
    },
  },
  layout: { selectPanel: (id) => selected.push(id) },
  get(name) { return this[name] },
}

mod.apply(ctx)
assert.equal(registered.length, 6, '应注册 1 个设置页 + 1 个设置页图标 + 2 个会话页侧栏入口(panellist) + 2 个主区页面(main)')

const bySlot = (name) => registered.filter((r) => r.spec.name === name)
const settingsEntries = bySlot('settings.section')
assert.deepEqual(settingsEntries.map((r) => r.spec.id), ['dsh-feiyu'], '设置页只剩一个「大肥鱼」（纯配置）')
const settingsEntry = settingsEntries[0]
assert.equal(settingsEntry.spec.order, 460, '设置页 order 必须为 460')
assert.equal(typeof settingsEntry.spec.label, 'function')
assert.equal(settingsEntry.spec.label(), '大肥鱼')

const settingsIcons = bySlot('settings.section.icon')
assert.deepEqual(settingsIcons.map((r) => r.spec.id), ['dsh-feiyu'], '设置页图标按 id 对应「大肥鱼」，替换默认齿轮')
assert.equal(typeof settingsIcons[0].Component, 'function', '设置页图标应是组件')
const iconTree = settingsIcons[0].Component({ size: 16, active: false })
assert.equal(iconTree.type, 'svg', '设置页图标渲染为 svg')
assert.equal(iconTree.props.width, 16, '设置页图标按宿主传入的 size 渲染')

const panels = bySlot('sidebar.panellist')
const mains = bySlot('main')
assert.deepEqual(panels.map((r) => r.spec.id), ['feiyu-world', 'feiyu-memory'], '会话页侧栏入口：世界、记忆')
assert.deepEqual(mains.map((r) => r.spec.key), ['feiyu-world', 'feiyu-memory'], '主区页面 key 与侧栏入口 id 一一对应')
assert.deepEqual(panels.map((r) => r.spec.label()), ['大肥鱼 · 世界', '大肥鱼 · 记忆'])
for (const r of panels) {
  assert.equal(typeof r.spec.order, 'number')
  assert.equal(typeof r.Component, 'function', '侧栏入口图标应是组件')
}
for (const r of mains) assert.equal(typeof r.Component, 'function', '主区页面应是组件')
assert.ok(panels[0].spec.order < panels[1].spec.order, '侧栏顺序：世界 < 记忆')

// 页面间跳转走宿主 layout.selectPanel
assert.equal(mod.__test.navigateToPanel('feiyu-memory'), true, 'navigateToPanel 应调用 layout.selectPanel')
assert.deepEqual(selected, ['feiyu-memory'])

const { spec, Component } = settingsEntry

// —— 首次渲染（loading 态，不发请求）——
const firstTree = Component({ close: () => {} })
assert.ok(firstTree && firstTree.type === 'div', '首渲染应返回一个 div')
assert.ok(JSON.stringify(firstTree).includes('读取大肥鱼配置'), '首渲染应显示读取提示')

// —— 渲染到稳定（假 fetch 只喂 ESP32 状态/日志；/config 404 → 面板停在错误态，
//    但 ESP32 卡片是独立子组件，仍应完整渲染）——
const flush = () => new Promise((r) => setTimeout(r, 0))
let tree = null
for (let pass = 0; pass < 12; pass++) {
  hookIndex = 0
  dirty = false
  tree = Component({ close: () => {} })
  await flush()
  await flush()
  if (!dirty) break
}

// —— ESP32 卡片（T24）：卡片存在 + 关键字段渲染出来 ——
const collect = (node, predicate, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && predicate(node)) acc.push(node)
  for (const k of node.children || []) collect(k, predicate, acc)
  return acc
}
const cards = collect(tree, (n) => /^fy-card( |$)/.test(String(n.props.className || '')))
const esp32Card = cards.find((c) => JSON.stringify(c).includes('小智 ESP32 通道'))
assert.ok(esp32Card, 'ESP32 卡片应渲染出来')
const esp32Text = JSON.stringify(esp32Card)
for (const must of ['小智 ESP32 通道', 'OTA URL', '在线设备', 'Token', 'ASR', '已配置']) {
  assert.ok(esp32Text.includes(must), 'ESP32 卡片缺少关键字段：' + must)
}
// 对话记录 / 耗时指标已迁到「大肥鱼 · 世界」：设置页的 ESP32 卡不渲染、也不请求 /esp32/log
assert.ok(!esp32Text.includes('最近对话'), 'ESP32 卡不应再渲染「最近对话」')
assert.ok(!fetchedUrls.some((u) => u.includes('/esp32/log')), '设置页不得请求 /esp32/log')
// 设备列表容器 + 设备行
assert.equal(collect(esp32Card, (n) => n.props.className === 'fy-dev-list').length, 1, '设备列表容器应存在')
assert.ok(esp32Text.includes('aa:bb:cc'), '设备列表应渲染 deviceId')
assert.ok(esp32Text.includes('http://192.168.1.20:8765/xiaozhi/ota/'), 'OTA URL 应渲染')
// token 明文绝不出现（状态接口只给 tokenSet 布尔值）
assert.ok(!esp32Text.includes('"tok"') && !esp32Text.includes('>tok<'), 'ESP32 卡片不应包含 token 明文')

// —— T7 布局：状态条（5 点 + 演练|真发 + 体检）+ 5 张通道卡（带 id / StatusDot），无旧分组 / 灰字说明 ——
const cls = (n, c) => String((n.props && n.props.className) || '').split(/\s+/).includes(c)
const channels = collect(tree, (n) => cls(n, 'fy-channel'))
assert.deepEqual(channels.map((n) => n.props.id), ['fy-ch-bili', 'fy-ch-douyin', 'fy-qq', 'fy-wechat', 'fy-esp32'], '通道卡顺序：B站、抖音、QQ、微信、小智ESP32')
for (const c of channels) assert.ok(collect(c, (n) => /^fy-dot-(ok|warn|off|idle)$/.test(String(n.props.className || ''))).length >= 1, c.props.id + ' 应有 StatusDot')
const bar = collect(tree, (n) => cls(n, 'fy-statusbar'))[0]
assert.ok(bar, '应有状态条')
assert.equal(collect(bar, (n) => cls(n, 'fy-sb-dot')).length, 5, '状态条 5 个通道点')
assert.deepEqual(collect(bar, (n) => cls(n, 'fy-seg-opt')).map((n) => (n.children || []).join('')), ['演练', '真发'])
assert.ok(collect(bar, (n) => n.type === 'button' && (n.children || []).join('') === '体检').length === 1, '状态条有「体检」')
// 五个平台各一个启用开关，全在各自卡头（11-30 起 ESP32 也有）
const headSw = (c) => collect(collect(c, (n) => cls(n, 'fy-card-head'))[0], (n) => cls(n, 'fy-switch')).map((n) => n.props['aria-label'])
assert.deepEqual(channels.map(headSw), [['B站'], ['抖音'], ['QQ'], ['微信'], ['小智 ESP32']], '平台启用开关在各自卡头')
assert.equal(collect(tree, (n) => cls(n, 'fy-group') && !cls(n, 'sub')).length, 0, '不应有顶层折叠分组')
assert.ok(!/fy-hint|fy-sw-desc|fy-sub/.test(JSON.stringify(tree)), '整页无灰字说明类')

// —— 大肥鱼 · 世界（会话页侧栏）首屏冒烟渲染：重置钩子槽，确保 StageSection 返回 .fy-stage div 且不抛错 ——
for (const ef of effects) {
  if (ef && typeof ef.cleanup === 'function') ef.cleanup()
}
state.length = 0
effects.length = 0
hookIndex = 0
dirty = false
const worldWrap = mains.find((r) => r.spec.key === 'feiyu-world').Component({})
const stageTree = typeof worldWrap.type === 'function' ? worldWrap.type({}) : worldWrap
assert.ok(stageTree && stageTree.type === 'div', 'StageSection 首渲染应返回一个 div')
assert.ok(cls(stageTree, 'fy-stage'), 'StageSection 根节点应带有 .fy-stage')
for (const ef of effects) {
  if (ef && typeof ef.cleanup === 'function') ef.cleanup()
}
await flush()

// —— 包清单契约：dsh-client-modules 只认 exports["./client"] + dsh.client ——
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
assert.ok(pkg.dsh && pkg.dsh.client, 'package.json 必须声明 dsh.client，否则宿主不会去装浏览器半边')
assert.equal(typeof pkg.exports['./client'], 'string', 'exports["./client"] 必须是字符串路径')
const clientOnDisk = path.resolve(root, pkg.exports['./client'])
assert.ok(fs.existsSync(clientOnDisk), 'exports["./client"] 指向的文件必须存在：' + clientOnDisk)
assert.equal(clientOnDisk, repoClientPath, 'exports["./client"] 应指向仓库根的 client.js')
assert.equal(pkg.dsh.client.platform, 'web')
assert.ok(Array.isArray(pkg.dsh.client.inject), 'dsh.client.inject 必须是数组')

console.log('client-smoke ✓  槽位已注册：', registered.map((r) => `${r.spec.name}:${r.spec.id || r.spec.key}`).join(' · '))

