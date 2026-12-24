/**
 * QqCard / WechatCard 字段保真与危险选项测试（V2）。
 *
 * 跑法：node test/client-qq-wechat.mjs
 */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const Fragment = Symbol.for('fragment')
function createElement(type, props, ...children) {
  const flat = children.flat(Infinity)
  const merged = Object.assign({}, props || {})
  if (flat.length) merged.children = flat.length === 1 ? flat[0] : flat
  if (typeof type === 'function') return type(merged)
  return { type, props: merged, children: flat }
}
const state = []
let hookIndex = 0
const reactStub = {
  createElement, Fragment,
  useState(init) {
    const i = hookIndex++
    if (!(i in state)) state[i] = typeof init === 'function' ? init() : init
    return [state[i], (v) => { state[i] = typeof v === 'function' ? v(state[i]) : v }]
  },
  useEffect() { hookIndex++ },
  useCallback(fn) { hookIndex++; return fn },
  useMemo(fn) { hookIndex++; return fn() },
  useRef(v) { const i = hookIndex++; if (!(i in state)) state[i] = { current: v }; return state[i] },
}
const resetHooks = () => { state.length = 0; hookIndex = 0 }
const render = (fn) => { hookIndex = 0; return fn() }

globalThis.window = { __ModuleLoader__: { load(spec) { globalThis.__spec = spec } } }
globalThis.document = { head: { appendChild() {} }, getElementById: () => null, createElement: () => ({ dataset: {}, textContent: '', remove() {} }) }
globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '{}' })

require(process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js'))
const N = globalThis.__spec.factory((n) => { if (n === 'react') return reactStub; throw new Error('未预期的 require：' + n) }).__test

const collect = (node, pred, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && pred(node)) acc.push(node)
  for (const k of node.children || []) collect(k, pred, acc)
  return acc
}
const leaves = (o, pre = []) => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? leaves(v, [...pre, k]) : [[...pre, k].join('.')]))

async function drive(Comp) {
  const paths = []
  const store = N.toDraft({ qq: { proactive: { enabled: true, dailyMax: 3, minGapMin: 120 } }, wechat: { rhythm: 'fast', merge_window_sec: 3, context_n: 12, smart_skip: true } })
  const props = {
    draft: store,
    setDraft: (d) => Object.assign(store, d),
    save: async (patch) => { paths.push(...leaves(patch)); return true },
    enabled: true,
    busy: false,
    onToggle() {},
    conn: { state: 'ok', summary: '运行中' },
    cx: { check() {}, loadQr() {}, qr: null },
    onRestart() {},
  }
  resetHooks()
  const r = () => render(() => createElement(Comp, props))
  const first = r()
  const sws = collect(first, (n) => n.type === 'button' && n.props.role === 'switch')
  for (let i = 0; i < sws.length; i++) await collect(r(), (n) => n.type === 'button' && n.props.role === 'switch')[i].props.onClick()
  const rads = collect(r(), (n) => n.type === 'button' && n.props.role === 'radio')
  for (let i = 0; i < rads.length; i++) await collect(r(), (n) => n.type === 'button' && n.props.role === 'radio')[i].props.onClick()
  const ins = collect(r(), (n) => n.type === 'input')
  for (let i = 0; i < ins.length; i++) {
    const el = collect(r(), (n) => n.type === 'input')[i]
    el.props.onChange?.({ target: { value: '7' } })
    await collect(r(), (n) => n.type === 'input')[i].props.onBlur?.({ target: { value: '7' } })
  }
  return { paths: [...new Set(paths)].sort(), tree: first }
}

const qq = await drive(N.QqCard)
for (const want of ['qq.proactive.enabled', 'qq.proactive.dailyMax', 'qq.proactive.minGapMin']) {
  assert.ok(qq.paths.includes(want), 'QqCard 缺少保存路径：' + want)
}
assert.ok(!/fy-hint|fy-sw-desc|fy-sub/.test(JSON.stringify(qq.tree)))

const wx = await drive(N.WechatCard)
for (const want of ['wechat.rhythm', 'wechat.merge_window_sec', 'wechat.context_n', 'wechat.smart_skip']) {
  assert.ok(wx.paths.includes(want), 'WechatCard 缺少保存路径：' + want)
}
const dangerOpts = collect(wx.tree, (x) => x.type === 'button' && String((x.props && x.props.className) || '').includes('danger'))
assert.deepEqual(dangerOpts.map((x) => (x.children || []).join('')), ['秒回'], '微信 off 档应为危险选项')
assert.ok(!/fy-hint|fy-sw-desc|fy-sub/.test(JSON.stringify(wx.tree)))

console.log('client-qq-wechat ✓  QqCard/WechatCard 字段保存路径、微信秒回危险标记与无灰字契约全部通过')
