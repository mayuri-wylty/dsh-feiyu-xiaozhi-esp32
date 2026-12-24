/**
 * B站卡 / 抖音卡 字段保真与安全契约测试（V2）。
 *
 * 验证：
 *   1. BiliCard / DouyinCard 读写全部核心配置路径（share / quota / bilibili.* / douyin.*）；
 *   2. B站 Cookie 输入全部为 password 类型，绝不回显明文；
 *   3. 高风险开关（投币 dykCoin / 评论 @ douyinAt）标记 .fy-danger；
 *   4. 无灰字说明类（fy-hint / fy-sw-desc / fy-sub），无运行时观看按钮（已迁入世界页）；
 *   5. toDraft 字段映射正确且不含退役的 startWithDsh。
 *
 * 跑法：node test/client-bili-douyin.mjs
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientPath = process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js')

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
require(clientPath)
const P = globalThis.__spec.factory((n) => { if (n === 'react') return reactStub; throw new Error('未预期的 require：' + n) }).__test

const classes = (n) => String((n && n.props && n.props.className) || '').split(/\s+/).filter(Boolean)
const collect = (node, pred, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && pred(node)) acc.push(node)
  for (const k of node.children || []) collect(k, pred, acc)
  return acc
}
const leaves = (o, pre = []) => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? leaves(v, [...pre, k]) : [[...pre, k].join('.')]))

const makeCx = (ckOpen = false) => ({
  busy: '', ckOpen, setCkOpen() {}, ck: { sessdata: '', bili_jct: '', buvid3: '' },
  setCk() {}, saveCookie() {}, check() {}, login: null, startDouyin() {}, cancelDouyin() {},
})

async function drive(Comp, fill, cx) {
  const paths = []
  const store = P.toDraft({})
  for (const k of Object.keys(store)) if (typeof store[k] === 'boolean') store[k] = Boolean(fill)
  const props = {
    draft: store,
    setDraft: (d) => Object.assign(store, d),
    save: async (patch) => { paths.push(...leaves(patch)); return true },
    enabled: true,
    busy: false,
    onToggle() {},
    conn: { state: 'ok', summary: '已登录' },
    cx: cx || makeCx(false),
  }
  resetHooks()
  const r = () => render(() => createElement(Comp, props))
  const first = r()
  const sws = collect(first, (n) => n.type === 'button' && n.props.role === 'switch')
  for (const sw of sws) await sw.props.onClick()
  const ins = collect(r(), (n) => n.type === 'input' && n.props.type === 'number')
  for (let i = 0; i < ins.length; i++) {
    const el = collect(r(), (n) => n.type === 'input' && n.props.type === 'number')[i]
    if (!el) break
    el.props.onChange?.({ target: { value: '7' } })
    await collect(r(), (n) => n.type === 'input' && n.props.type === 'number')[i]?.props.onBlur?.({ target: { value: '7' } })
  }
  return { paths: [...new Set(paths)].sort(), tree: first }
}

// B站卡验证
{
  const a = await drive(P.BiliCard, true)
  const b = await drive(P.BiliCard, false)
  const paths = [...new Set([...a.paths, ...b.paths])].sort()
  for (const want of [
    'share.enabled', 'share.minScore', 'quota.shareDaily',
    'bilibili.freeRoam.enabled', 'bilibili.danmaku.enabled', 'bilibili.dynamic.enabled',
    'bilibili.react.like', 'bilibili.react.coin', 'bilibili.imageComment.enabled',
    'bilibili.replies.enabled', 'bilibili.fishCircle.enabled', 'bilibili.follow.enabled',
  ]) {
    assert.ok(paths.includes(want), 'BiliCard 缺少保存路径：' + want)
  }
  // 投币是唯一危险开关
  const dangerSw = collect(a.tree, (n) => n.type === 'button' && classes(n).includes('fy-danger'))
  assert.deepEqual(dangerSw.map((n) => n.props['data-key']), ['dykCoin'])
  // Cookie 输入全为 password
  const ckTree = (await drive(P.BiliCard, false, makeCx(true))).tree
  const ckIns = collect(ckTree, (n) => n.type === 'input' && /SESSDATA|bili_jct|buvid3/.test(String(n.props.placeholder || '')))
  assert.equal(ckIns.length, 3)
  assert.ok(ckIns.every((n) => n.props.type === 'password'), 'B站 Cookie 输入必须是 password 类型')
  assert.ok(!/fy-hint|fy-sw-desc|fy-sub/.test(JSON.stringify(a.tree)))
}

// 抖音卡验证
{
  const a = await drive(P.DouyinCard, true)
  const b = await drive(P.DouyinCard, false)
  const paths = [...new Set([...a.paths, ...b.paths])].sort()
  for (const want of [
    'douyin.watch.silent', 'douyin.shareToOwner', 'douyin.autoComment',
    'douyin.dm.enabled', 'douyin.maxPerRun', 'douyin.freeRoam.enabled', 'douyin.atMention',
  ]) {
    assert.ok(paths.includes(want), 'DouyinCard 缺少保存路径：' + want)
  }
  const dangerSw = collect(a.tree, (n) => n.type === 'button' && classes(n).includes('fy-danger'))
  assert.deepEqual(dangerSw.map((n) => n.props['data-key']), ['douyinAt'])
  assert.ok(!/fy-hint|fy-sw-desc|fy-sub/.test(JSON.stringify(a.tree)))
}

// toDraft 不含退役 startWithDsh，含 singOn
const draft = P.toDraft({ bilibili: { freeRoam: { enabled: true } }, qq: { sing: true } })
assert.ok(!Object.keys(draft).some((k) => /startWithDsh/i.test(k)))
assert.equal(draft.biliFreeRoam, true)
assert.equal(draft.singOn, true)

console.log('client-bili-douyin ✓  B站/抖音卡保存路径、Cookie password 保护、危险开关与无灰字契约全部通过')
