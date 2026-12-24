/**
 * 设置页 Bento 工作台交互与防回归测试（V2）：
 *   1. 初始 data-wb-cat="all"、4 个分类按钮（全部/通道/核心/自由与作息）、零 /memory/v2 预拉；
 *   2. Review Focus #3a：编辑 #fy-in-owner-name 未保存草稿后跨分类切换再切回，草稿 100% 保留；
 *   3. Review Focus #3b：过滤态（freedom）下经命令舱搜索 "ESP32" 并跳转，
 *      自动恢复 data-wb-cat="all"、触发 scrollIntoView 与 .fy-card-locate 高亮、关闭命令舱；
 *   4. 命令舱触发「展开配置向导」联动 WizardPanel 展开；
 *   5. 缺 window.addEventListener 时零报错；存在时支持 Ctrl+K / ⌘K 开关与卸载清理。
 *
 * 跑法：node test/client-workbench.mjs
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientPath = process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js')

function createElement(type, props, ...children) {
  const flat = children.flat(Infinity)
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
  useMemo(fn, deps) {
    const i = hookIndex++
    const prev = state[i]
    const changed = !prev || !deps || !prev.deps || deps.some((d, k) => d !== prev.deps[k])
    if (changed) state[i] = { deps, val: fn() }
    return state[i].val
  },
  useRef(v) { const i = hookIndex++; if (!(i in state)) state[i] = { current: v }; return state[i] },
}

function unmountAll() {
  for (let i = effects.length - 1; i >= 0; i--) {
    if (effects[i] && typeof effects[i].cleanup === 'function') effects[i].cleanup()
  }
  state.length = 0
  effects.length = 0
}

let loadedSpec = null
globalThis.window = { __ModuleLoader__: { load(spec) { loadedSpec = spec } } }
globalThis.document = {
  head: { appendChild() {} },
  getElementById: () => null,
  createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
}

const fetchCalls = []
const fetchPosts = []
globalThis.fetch = async (url, init) => {
  fetchCalls.push(url)
  if (init && init.method === 'POST') {
    fetchPosts.push({ url, body: init.body })
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) }
  }
  if (url === '/dsh-feiyu/api/settings/bootstrap') {
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({
        ok: true,
        configResp: {
          ok: true,
          config: {
            platforms: { bilibili: true, douyin: true, qq: true, wechat: false, esp32: true },
            owner: { qq: '3082864371', name: '友利奈绪', mid: '123', wechat: '' },
            night: { windows: [{ start: '20:00', end: '24:00', wakes: 2 }] },
            llm: { base_url: 'https://api.deepseek.com/v1', model: 'deepseek-chat', hasKey: true },
          },
          voices: [],
        },
        persona: '我是大肥鱼。',
        status: { ok: true, dryRun: true },
        services: {},
        connections: { bilibili: { loggedIn: true }, douyin: { loggedIn: true }, qq: { gateway: { ok: true }, loggedIn: true }, wechat: { alive: false }, esp32: { enabled: true, running: true } },
        doctor: { counts: { blocker: 0, warn: 0, info: 0 }, entries: [] },
        esp32: { status: { ok: true, running: true, tokenSet: true, asrAvailable: true, devices: [] }, providers: { providers: [], current: {} }, avatar: { packs: [] } },
      }),
    }
  }
  return { ok: false, status: 404, text: async () => '{}' }
}

require(clientPath)
let Component = null
const mod = loadedSpec.factory((n) => { if (n === 'react') return reactStub; throw new Error('bad req ' + n) })
mod.apply({
  slots: {
    inject: (_s, fn) => fn(),
    register: (opts, C) => { if (opts && opts.name === 'settings.section' && opts.id === 'dsh-feiyu') Component = C; return () => {} },
  },
})

const flush = () => new Promise((r) => setTimeout(r, 0))
let tree = null
async function rerender() {
  for (let pass = 0; pass < 12; pass++) {
    hookIndex = 0; dirty = false
    tree = Component({ close: () => {} })
    await flush()
    if (!dirty) break
  }
  return tree
}
const collect = (node, pred, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && pred(node)) acc.push(node)
  for (const k of node.children || []) collect(k, pred, acc)
  return acc
}
const hasCls = (n, c) => String((n && n.props && n.props.className) || '').split(/\s+/).includes(c)
const byCls = (rootNode, c) => collect(rootNode, (n) => hasCls(n, c))
const byId = (rootNode, id) => collect(rootNode, (n) => n.props.id === id)[0]
const textOf = (n) => (n == null ? '' : (typeof n === 'string' || typeof n === 'number' ? String(n) : (n.children || []).map(textOf).join('')))

// 1. 初始态（缺 window.addEventListener 零崩溃）
assert.equal(typeof globalThis.window.addEventListener, 'undefined')
await rerender()
assert.equal(tree.props['data-wb-cat'], 'all')
assert.ok(!fetchCalls.some((u) => u.includes('/memory/v2')), '打开设置页不得预拉 /memory/v2')
const catBtns = () => byCls(tree, 'fy-wb-cat')
assert.equal(catBtns().length, 4, '分类栏应有 4 个分类')
const catBtn = (label) => catBtns().find((b) => textOf(b).includes(label))

// 2. Review Focus #3a：跨分类切换保留未保存草稿
const ownerInput = () => byId(tree, 'fy-in-owner-name')
assert.equal(ownerInput().props.value, '友利奈绪')
ownerInput().props.onChange({ target: { value: '蓝鲸船长（草稿）' } })
await rerender()
assert.equal(fetchPosts.length, 0, '输入未失焦不应 POST')
for (const [label, expectedCat] of [['通道', 'channels'], ['自由与作息', 'freedom'], ['核心', 'core'], ['全部', 'all']]) {
  catBtn(label).props.onClick()
  await rerender()
  assert.equal(tree.props['data-wb-cat'], expectedCat)
  assert.equal(ownerInput().props.value, '蓝鲸船长（草稿）', '切到 ' + expectedCat + ' 后未保存草稿必须 100% 保留')
}

// 3. Review Focus #3b：过滤态（freedom）下经 ⌘K 定位 ESP32
catBtn('自由与作息').props.onClick()
await rerender()
assert.equal(tree.props['data-wb-cat'], 'freedom')
collect(tree, (n) => n.type === 'button' && textOf(n) === '⌘K')[0].props.onClick()
await rerender()
const cmdIn = () => byCls(tree, 'fy-cmd-input')[0]
assert.ok(cmdIn(), '点 ⌘K 应打开命令舱')
cmdIn().props.onChange({ target: { value: 'ESP32' } })
await rerender()
const items = byCls(tree, 'fy-cmd-item')
assert.equal(items.length, 1)

const scrollCalls = []
const locateClasses = new Set()
globalThis.document.getElementById = (id) => (id === 'fy-card-esp32' ? {
  scrollIntoView: (opts) => scrollCalls.push(opts),
  classList: { add: (c) => locateClasses.add(c), remove: (c) => locateClasses.delete(c) },
} : null)
items[0].props.onClick()
await rerender()
globalThis.document.getElementById = () => null

assert.equal(tree.props['data-wb-cat'], 'all', '跳转后必须恢复 data-wb-cat=all')
assert.equal(byCls(tree, 'fy-cmd-bg').length, 0, '执行后命令舱关闭')
assert.equal(scrollCalls.length, 1)
assert.ok(locateClasses.has('fy-card-locate'))
assert.equal(ownerInput().props.value, '蓝鲸船长（草稿）', '跳转后草稿仍保留')

// 4. 配置向导展开
collect(tree, (n) => n.type === 'button' && textOf(n) === '按向导配置')[0].props.onClick()
await rerender()
assert.ok(byCls(tree, 'fy-wiz-steps').length === 1, '点按向导配置应展开向导')

// 5. 全局 Ctrl+K / ⌘K 快捷键与卸载清理
unmountAll()
const winKeyListeners = []
globalThis.window.addEventListener = (type, fn) => { if (type === 'keydown') winKeyListeners.push(fn) }
globalThis.window.removeEventListener = (type, fn) => {
  const i = winKeyListeners.indexOf(fn)
  if (i >= 0) winKeyListeners.splice(i, 1)
}
await rerender()
assert.equal(winKeyListeners.length, 1)
let prevented = false
winKeyListeners[0]({ ctrlKey: true, key: 'k', preventDefault: () => { prevented = true } })
await rerender()
assert.equal(prevented, true)
assert.equal(byCls(tree, 'fy-cmd-bg').length, 1)
winKeyListeners[0]({ metaKey: true, key: 'K', preventDefault() {} })
await rerender()
assert.equal(byCls(tree, 'fy-cmd-bg').length, 0)
unmountAll()
assert.equal(winKeyListeners.length, 0, '卸载后必须清理全部 keydown 监听器')

console.log('client-workbench ✓  分类过滤 / 草稿零丢失 / ⌘K 搜索定位 / 向导联动 / 最小桩守卫全部通过')
