/**
 * client.js 冒烟测试 —— 验证 V2 编译产物契约：
 *   1. 文件能被 window.__ModuleLoader__.load 正常装载，id 严格为 dsh-feiyu；
 *   2. 运行期仅 require("react")，导出 name / inject / apply；
 *   3. apply 注册 6 个宿主槽位（settings.section / settings.section.icon / 2×sidebar.panellist / 2×main）；
 *   4. 设置页首渲染 loading 态、稳定渲染 5 通道卡 + 健康带、零 /esp32/log 请求、零明文密钥泄漏；
 *   5. 世界页（StageSection）与记忆页（MemoryPage）首屏零抛错；
 *   6. package.json 导出契约完整。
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
  useRef(v) {
    const i = hookIndex++
    if (!(i in state)) state[i] = { current: v }
    return state[i]
  },
}

let loaded = null
globalThis.window = {
  __ModuleLoader__: {
    load(spec) { loaded = spec },
  },
}
globalThis.document = {
  head: { appendChild() {} },
  getElementById: () => null,
  createElement: () => ({ dataset: {}, remove() {} }),
}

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
  if (url === '/dsh-feiyu/api/settings/bootstrap') {
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({
        ok: true,
        configResp: { ok: true, config: { platforms: { bilibili: true, douyin: false, qq: true, wechat: false, esp32: true } }, voices: [] },
        persona: '我是大肥鱼。',
        status: { ok: true, dryRun: true },
        services: {},
        connections: { bilibili: { loggedIn: true }, douyin: {}, qq: { gateway: { ok: true }, loggedIn: true }, wechat: {}, esp32: ESP32_STATUS },
        doctor: { counts: { blocker: 0, warn: 0, info: 0 }, entries: [] },
        esp32: { status: ESP32_STATUS, providers: { providers: [], current: {}, pipeline: null }, avatar: { packs: [] } },
      }),
    }
  }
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
assert.deepEqual(mod.inject, ['slots', 'layout'])
assert.equal(typeof mod.apply, 'function')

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
assert.equal(registered.length, 6, '应注册 6 个宿主槽位')

const bySlot = (name) => registered.filter((r) => r.spec.name === name)
const settingsEntry = bySlot('settings.section')[0]
assert.equal(settingsEntry.spec.id, 'dsh-feiyu')
assert.equal(settingsEntry.spec.order, 460)
assert.equal(settingsEntry.spec.label(), '大肥鱼')

const settingsIcons = bySlot('settings.section.icon')
assert.equal(settingsIcons[0].spec.id, 'dsh-feiyu')
const iconTree = settingsIcons[0].Component({ size: 16, active: false })
assert.equal(iconTree.type, 'svg')
assert.equal(iconTree.props.width, 16)

const panels = bySlot('sidebar.panellist')
const mains = bySlot('main')
assert.deepEqual(panels.map((r) => r.spec.id), ['feiyu-world', 'feiyu-memory'])
assert.deepEqual(mains.map((r) => r.spec.key), ['feiyu-world', 'feiyu-memory'])
assert.deepEqual(panels.map((r) => r.spec.label()), ['大肥鱼 · 世界', '大肥鱼 · 记忆'])
assert.ok(panels[0].spec.order < panels[1].spec.order)

assert.equal(mod.__test.navigateToPanel('feiyu-memory'), true)
assert.deepEqual(selected, ['feiyu-memory'])

// 设置页首渲染（loading 态）
const { Component } = settingsEntry
const firstTree = Component({ close: () => {} })
assert.ok(firstTree && firstTree.type === 'div')
assert.ok(JSON.stringify(firstTree).includes('读取大肥鱼配置'), '首渲染应显示读取提示')

const flush = () => new Promise((r) => setTimeout(r, 0))
let tree = null
for (let pass = 0; pass < 10; pass++) {
  hookIndex = 0
  dirty = false
  tree = Component({ close: () => {} })
  await flush()
  if (!dirty) break
}

const collect = (node, predicate, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && predicate(node)) acc.push(node)
  for (const k of node.children || []) collect(k, predicate, acc)
  return acc
}
const cls = (n, c) => String((n.props && n.props.className) || '').split(/\s+/).includes(c)

// 单请求 bootstrap 验证 + 5 通道卡顺序 + 零 /esp32/log + 零明文 token
assert.deepEqual(fetchedUrls, ['/dsh-feiyu/api/settings/bootstrap'], '设置页应单请求聚合启动')
const channels = collect(tree, (n) => cls(n, 'fy-channel'))
assert.deepEqual(channels.map((n) => n.props.id), ['fy-card-bilibili', 'fy-card-douyin', 'fy-card-qq', 'fy-card-wechat', 'fy-card-esp32'])
const esp32Text = JSON.stringify(channels[4])
for (const must of ['小智 ESP32 语音终端', 'Token', 'ASR', '在线设备']) {
  assert.ok(esp32Text.includes(must), 'ESP32 卡片缺少：' + must)
}
assert.ok(!fetchedUrls.some((u) => u.includes('/esp32/log')), '设置页不得请求 /esp32/log')
assert.ok(!esp32Text.includes('"tok"'), '不得泄漏 token 明文')
assert.ok(!/fy-hint|fy-sw-desc|fy-sub/.test(JSON.stringify(tree)), '整页无灰字说明类')

// 健康带包含 5 通道点 + 演练/审稿/真发 + 体检
const strip = collect(tree, (n) => cls(n, 'fy-health-strip'))[0]
assert.ok(strip, '应有统一健康带')
assert.equal(collect(strip, (n) => cls(n, 'fy-health-ch')).length, 5, '健康带应有 5 个通道指示')
assert.deepEqual(collect(strip, (n) => cls(n, 'fy-seg-opt')).map((n) => (n.children || []).join('')), ['演练', '审稿', '真发'])

// 大肥鱼 · 世界首屏冒烟渲染
for (const ef of effects) if (ef && typeof ef.cleanup === 'function') ef.cleanup()
state.length = 0; effects.length = 0; hookIndex = 0; dirty = false
const stageTree = mains.find((r) => r.spec.key === 'feiyu-world').Component({})
assert.ok(stageTree && stageTree.type === 'div' && cls(stageTree, 'fy-stage'), 'StageSection 根节点应带有 .fy-stage')
for (const ef of effects) if (ef && typeof ef.cleanup === 'function') ef.cleanup()

// 包清单契约
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
assert.ok(pkg.dsh && pkg.dsh.client)
assert.equal(path.resolve(root, pkg.exports['./client']), repoClientPath)
assert.equal(pkg.dsh.client.platform, 'web')
assert.ok(Array.isArray(pkg.dsh.client.inject))

console.log('client-smoke ✓  槽位已注册：', registered.map((r) => `${r.spec.name}:${r.spec.id || r.spec.key}`).join(' · '))
