/**
 * T5 字段保真：QqCard / WechatCard 重排前后，读写的 draft 键、save 路径集合必须一致。
 *
 * 做法（T02 起）：不再切源码文本。旧版（171d079:client.js）在内存里补一行导出后真跑一遍，
 * 新版取构建产物 client.js 的 exports.__test；两边同一套极小 hooks 运行时 + 同一驱动，
 * 触发全部开关 / 输入 / 下拉，收集「渲染期读到的 draft 键 / setDraft 写入键 / save 叶子路径」。
 * QQ 主动搭话的 saveProactive 记为 qq.proactive.<key>，与旧版文本扫描口径一致。
 *
 * 跑法：node test/client-qq-wechat.mjs
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = '171d079'

// ── 极小 hooks 运行时 ─────────────────────────────────────────────────────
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
  useRef(v) { const i = hookIndex++; if (!(i in state)) state[i] = { current: v }; return state[i] },
}
const resetHooks = () => { state.length = 0; hookIndex = 0 }
const render = (fn) => { hookIndex = 0; return fn() }

// ── 环境桩 + 装载新旧两份 client ──────────────────────────────────────────
globalThis.window = { __ModuleLoader__: { load(spec) { globalThis.__spec = spec } } }
globalThis.document = { head: { appendChild() {} }, getElementById: () => null, createElement: () => ({ dataset: {}, textContent: '', remove() {} }) }
globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '{}' })
const requireReact = (n) => { if (n === 'react') return reactStub; throw new Error('未预期的 require：' + n) }

require(process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js'))
const N = globalThis.__spec.factory(requireReact).__test
const oldSrc = execFileSync('git', ['show', `${BASE}:client.js`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
const patched = oldSrc.replace('exports.name = name;',
  'exports.__old = { GeneralCards, FreedomZone, QqCard, WechatCard };\n\t\texports.name = name;')
assert.notEqual(patched, oldSrc, '旧版导出注入口没找到')
vm.runInThisContext(patched, { filename: 'old-client.js' })
const O = globalThis.__spec.factory(requireReact).__old

// ── 树工具 + 驱动 ─────────────────────────────────────────────────────────
const collect = (node, pred, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && pred(node)) acc.push(node)
  for (const k of node.children || []) collect(k, pred, acc)
  return acc
}
const leaves = (o, pre = []) => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? leaves(v, [...pre, k]) : [[...pre, k].join('.')]))
const uniq = (a) => [...new Set(a)].sort()
const firstOption = (n) => {
  const os = collect(n, (x) => x.type === 'option')
  return os.length ? String(os[0].props.value) : '7'
}

async function drive(Comp, fill) {
  const reads = new Set(), setKeys = new Set(), paths = []
  const store = {}
  let recording = false
  const draft = new Proxy(store, {
    get(t, k) { if (typeof k !== 'string') return undefined; if (recording) reads.add(k); return k in t ? t[k] : fill },
  })
  const props = {
    draft, state: 'off', toggle: null, action: null,
    setDraft: (d) => { for (const k of Object.keys(d)) { setKeys.add(k); store[k] = d[k] } },
    save: async (patch) => { paths.push(...leaves(patch)); return true },
    saveProactive: async (patch) => { paths.push(...leaves(patch).map((p) => 'qq.proactive.' + p)); return true },
  }
  const r = () => { recording = true; try { return render(() => createElement(Comp, props)) } finally { recording = false } }
  resetHooks()
  const first = r()
  const switches = () => collect(r(), (n) => n.type === 'button' && n.props.role === 'switch')
  const inputs = () => collect(r(), (n) => n.type === 'input')
  const others = () => collect(r(), (n) => n.type === 'select' || n.type === 'textarea')
  // 旧版节奏档是 <select>，新版是 Segmented（role="radio" 的按钮）：两边都要点一遍
  const radios = () => collect(r(), (n) => n.type === 'button' && n.props.role === 'radio')
  const nSw = switches().length, nIn = inputs().length, nOth = others().length, nRad = radios().length
  for (let i = 0; i < nSw; i++) await switches()[i].props.onClick()
  for (let i = 0; i < nRad; i++) await radios()[i].props.onClick()
  for (let i = 0; i < nIn; i++) {
    if (inputs()[i].props.onChange) inputs()[i].props.onChange({ target: { value: '7' } })
    const el = inputs()[i]
    if (el.props.onBlur) await el.props.onBlur({ target: { value: '7' } })
  }
  for (let i = 0; i < nOth; i++) {
    const el = others()[i]
    if (el.props.onChange) el.props.onChange({ target: { value: firstOption(el) } })
  }
  return { reads: [...reads], setKeys: [...setKeys], paths, tree: first }
}

const runAll = async (Comp) => {
  const passes = []
  for (const fill of [3, 0, '']) passes.push(await drive(Comp, fill))
  const norm = (key) => uniq(passes.flatMap((p) => p[key]))
  return { reads: norm('reads'), setKeys: norm('setKeys'), paths: norm('paths'), tree: passes[0].tree }
}

for (const name of ['QqCard', 'WechatCard']) {
  const o = await runAll(O[name])
  const n = await runAll(N[name])
  assert.deepEqual(n.reads, o.reads, name + '：渲染期读取的 draft 键集合变了')
  assert.deepEqual(n.setKeys, o.setKeys, name + '：setDraft 写入键集合变了')
  assert.deepEqual(n.paths, o.paths, name + '：save 路径集合变了')
  assert.ok(n.paths.length >= 1, name + ' 应有 save 路径')
  // 设计规则：通道卡里不再有灰字说明 / 「0 = 不限」这类句子
  const texts = collect(n.tree, (x) => typeof x === 'string' || typeof x === 'number').map(String)
  for (const bad of ['fy-hint', 'fy-sw-desc', 'fy-sub']) {
    assert.equal(collect(n.tree, (x) => String((x.props && x.props.className) || '').split(/\s+/).includes(bad)).length, 0, name + ' 不应含 ' + bad)
  }
  for (const bad of ['0 = 不限', '风控风险高', '点运行状态']) {
    assert.ok(!texts.some((t) => t.includes(bad)), name + ' 不应含：' + bad)
  }
  console.log(`${name} ✓ reads=${n.reads.length} setKeys=${n.setKeys.length} savePaths=${n.paths.length}`)
}

// 微信「秒回」档是危险选项（Segmented 的 danger 选项，选中时红底）
const wx = await runAll(N.WechatCard)
const dangerOpts = collect(wx.tree, (x) => x.type === 'button' && String((x.props && x.props.className) || '').includes('danger'))
assert.deepEqual(dangerOpts.map((x) => (x.children || []).join('')), ['秒回'], '微信 off 档应为危险选项')

console.log('client-qq-wechat ✓  QqCard/WechatCard 字段保真（draft 键 / setDraft 键 / save 路径与 171d079 一致）')
