/**
 * T4 字段保真：B站卡 / 抖音卡 重排前后，读写的 draft 键、save 路径、服务回调集合必须一致。
 *
 * 做法：不靠正则读源码，而是"行为比对"——把重排前的 DouyinCard / BiliCard（冻结副本
 * test/fixtures/client-old-cards.txt，= 171d079）和现版一起用同一套驱动跑一遍：
 *   渲染期读取的 draft 键 / setDraft 写入的键 / save(...) 的叶子路径 / restartService·toggleFreeRoam·startWatch 回调，
 * 再逐集合比较。另断言：现版卡片代码里不再出现 fy-hint / fy-sw-desc / fy-sub / 卡片级 hint，toDraft 键数仍为 60。
 *
 * 跑法：node test/client-bili-douyin.mjs
 * （未登记到 package.json / tools/run-tests.mjs，由 Lead 统一登记）
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientPath = process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js')

// ── 极小 React（同 client-primitives.mjs）────────────────────────────────
const Fragment = Symbol.for('fragment')
function createElement(type, props, ...children) {
  const flat = []
  for (const c of children.flat(Infinity)) flat.push(c)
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

globalThis.window = { __ModuleLoader__: { load(spec) { globalThis.__spec = spec } } }
globalThis.document = { head: { appendChild() {} }, getElementById: () => null, createElement: () => ({ dataset: {}, textContent: '', remove() {} }) }
require(clientPath)
const mod = globalThis.__spec.factory((n) => { if (n === 'react') return reactStub; throw new Error('未预期的 require：' + n) })
const P = mod.__test
assert.equal(typeof P.DouyinCard, 'function', 'exports.__test 应暴露 DouyinCard')
assert.equal(typeof P.BiliCard, 'function', 'exports.__test 应暴露 BiliCard')

// ── 旧版卡片：用冻结副本 + 最小旧原语桩求值 ───────────────────────────────
const oldSrc = fs.readFileSync(path.join(root, 'test', 'fixtures', 'client-old-cards.txt'), 'utf8')
const Card = (p) => createElement('section', { className: 'fy-card' }, p.title, p.children, p.hint ? createElement('div', { className: 'fy-hint' }, p.hint) : null)
const Row = (p) => createElement('div', { className: 'fy-row' }, p.label, p.children)
const Switch = (p) => createElement('button', { role: 'switch', 'aria-label': p.label, onClick: () => p.onChange(!p.on) })
const Group = (p) => createElement('div', { className: 'fy-group' }, p.title, p.children)   // 折叠组：全部展开
const OLD = new Function('h', 'react', 'Card', 'Row', 'Switch', 'Group', oldSrc + '\nreturn { DouyinCard, BiliCard };')(createElement, reactStub, Card, Row, Switch, Group)

// ── 树工具 ────────────────────────────────────────────────────────────────
const classes = (n) => String((n && n.props && n.props.className) || '').split(/\s+/).filter(Boolean)
const collect = (node, pred, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && pred(node)) acc.push(node)
  for (const k of node.children || []) collect(k, pred, acc)
  return acc
}
const texts = (node, acc = []) => {
  if (node == null || node === false) return acc
  if (typeof node === 'string' || typeof node === 'number') { acc.push(String(node)); return acc }
  for (const k of node.children || []) texts(k, acc)
  return acc
}
const switchesOf = (t) => collect(t, (n) => n.type === 'button' && n.props.role === 'switch')
const inputsOf = (t) => collect(t, (n) => n.type === 'input')
const buttonsOf = (t) => collect(t, (n) => n.type === 'button' && n.props.role !== 'switch')
const leaves = (o, pre = []) => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? leaves(v, [...pre, k]) : [[...pre, k].join('.')]))
const uniq = (a) => [...new Set(a)].sort()

// ── 驱动：渲染 + 触发全部开关 / 输入框 / 按钮，记录读写集合 ────────────────
async function drive(Comp, fill, extra = {}) {
  const reads = new Set(), setKeys = new Set(), paths = [], calls = []
  const store = {}
  let recording = false
  const draft = new Proxy(store, {
    get(t, k) { if (typeof k !== 'string') return undefined; if (recording) reads.add(k); return k in t ? t[k] : fill },
  })
  const props = Object.assign({
    draft,
    setDraft: (d) => { for (const k of Object.keys(d)) { setKeys.add(k); store[k] = d[k] } },
    save: async (patch) => { paths.push(...leaves(patch)); return true },
    busy: '',
    startWatch: () => calls.push('startWatch'),
    startBiliWatch: () => calls.push('startBiliWatch'),
    restartService: (n, a) => calls.push('restart:' + n + ':' + a),
    toggleFreeRoam: (n, v) => calls.push('freeRoam:' + n + ':' + v),
  }, extra)
  const r = () => { recording = true; try { return render(() => createElement(Comp, props)) } finally { recording = false } }
  resetHooks()
  const first = r()
  const nSw = switchesOf(first).length, nIn = inputsOf(first).length, nBtn = buttonsOf(first).length
  for (let i = 0; i < nSw; i++) await switchesOf(r())[i].props.onClick()
  for (let i = 0; i < nIn; i++) {
    inputsOf(r())[i].props.onChange({ target: { value: '7' } })
    await inputsOf(r())[i].props.onBlur()
  }
  for (let i = 0; i < nBtn; i++) await buttonsOf(r())[i].props.onClick()
  return { reads: [...reads], setKeys: [...setKeys], paths, calls, tree: first }
}

const norm = (rs) => ({
  reads: uniq(rs.flatMap((x) => x.reads)),
  setKeys: uniq(rs.flatMap((x) => x.setKeys)),
  paths: uniq(rs.flatMap((x) => x.paths)),
  calls: uniq(rs.flatMap((x) => x.calls)),
})

// 11-30 平台开关：`douyin.dm.startWithDsh` 并入 platforms.douyin 后退役，
// 对比时从旧版一侧剔掉它（新版不该再有）。
const RETIRED_KEYS = new Set(['douyinDmStartWithDsh'])
const RETIRED_PATHS = new Set(['douyin.dm.startWithDsh'])
const dropRetired = (arr) => arr.filter((k) => !RETIRED_KEYS.has(k) && !RETIRED_PATHS.has(k))

for (const name of ['DouyinCard', 'BiliCard']) {
  // fill=3：开关全为 on；fill=0：全为 off / 数值 0（覆盖"不限"开关两个方向）
  const o = norm([await drive(OLD[name], 3), await drive(OLD[name], 0)])
  const oLive = Object.assign({}, o, {
    reads: dropRetired(o.reads), setKeys: dropRetired(o.setKeys), paths: dropRetired(o.paths),
  })
  const n = norm([await drive(P[name], 3), await drive(P[name], 0)])
  assert.ok(o.paths.length >= 8, name + '：旧版 save 路径应有若干条：' + o.paths.length)
  assert.deepEqual(n.reads, oLive.reads, name + '：渲染期读取的 draft 键集合应与旧版一致（扣除退役键）')
  assert.deepEqual(n.setKeys, oLive.setKeys, name + '：setDraft 写入的键集合应与旧版一致（扣除退役键）')
  assert.deepEqual(n.paths, oLive.paths, name + '：save 路径集合应与旧版一致（扣除退役键）')
  // 「自主观看 / 静默自助刷」属运行时动作，已迁到「大肥鱼 · 世界」：卡片不再触发 startWatch / startBiliWatch，其余服务回调不变
  const RETIRED_CALLS = new Set(['startWatch', 'startBiliWatch'])
  assert.ok(o.calls.some((c) => RETIRED_CALLS.has(c)), name + '：旧版应触发过 startWatch/startBiliWatch（否则这条对比失去意义）')
  assert.deepEqual(n.calls, o.calls.filter((c) => !RETIRED_CALLS.has(c)), name + '：服务回调（启停/自由刷）应与旧版一致（扣除已迁走的观看动作）')
  assert.ok(!n.calls.some((c) => RETIRED_CALLS.has(c)), name + '：不得再有运行时观看动作')
  console.log(`${name} ✓ reads=${n.reads.length} setKeys=${n.setKeys.length} savePaths=${n.paths.length} calls=${n.calls.length}`)
}

// ── 新版结构断言 ──────────────────────────────────────────────────────────
// 行为断言（上面 drive 出来的树）已经覆盖「不再有灰字说明」：旧版 Card 会把 props.hint 渲染成 fy-hint，
// 新版的 hint 集合必须为空。这里再补三条纯函数/结构断言，不再切源码文本。
{
  // toDraft 键集合：60 → 60（douyin.dm.startWithDsh 退役，实验区新增 singOn）。按集合比对，不数正则匹配数。
  const draft = P.toDraft({
    night: { windows: [{}] }, owner: {}, douyin: { owner: {} }, share: {}, quota: {}, bilibili: {},
    qq: {}, imageGen: {}, web: {}, personality: {}, freedom: {}, voice: {}, llm: {}, wechat: {},
  })
  const keys = Object.keys(draft)
  assert.equal(keys.length, 60, 'toDraft 键数应为 60（退役 startWithDsh + 新增 singOn），实际 ' + keys.length)
  assert.ok(!keys.some((k) => /startWithDsh/i.test(k)), 'toDraft 不该再有 startWithDsh 字段')
  assert.ok(keys.includes('singOn'), 'toDraft 应含实验区字段 singOn')
  assert.ok(keys.includes('dykDanmaku') && keys.includes('biliUnlimited'), 'toDraft 应保留 B站/抖音 字段')

  // 「不限」判定是纯函数：显式 0 = 不限；空串 / null 落到默认值，不算不限
  assert.equal(P.isZeroNum(0), true)
  assert.equal(P.isZeroNum('0'), true)
  assert.equal(P.isZeroNum(''), false)
  assert.equal(P.isZeroNum(null), false)
  assert.equal(P.isZeroNum(3), false)

  const full = { dykDanmaku: true, dykDyn: true, dykLike: false, dykCoin: true, dykImg: false, dykReplies: false, dykFish: false, dykFollow: true }
  const mk = (extra) => ({ draft: Object.assign({ shareOn: true, shareMinScore: 13, shareDaily: 3, douyinAt: false, douyinCount: 2, douyinShareDaily: 5 }, full, extra), setDraft() {}, save() {}, busy: '' })
  const biliTree = render(() => createElement(P.BiliCard, Object.assign(mk(), { state: 'ok', action: createElement('button', { className: 'act' }, '扫码登录') })))
  const cls = (t, c) => collect(t, (x) => classes(x).includes(c))
  assert.equal(cls(biliTree, 'fy-channel').length, 1, 'B站卡是 ChannelCard')
  assert.equal(cls(biliTree, 'act').length, 1, 'action 槽原样渲染')
  assert.equal(cls(biliTree, 'fy-dot-ok').length, 1, 'state=ok → StatusDot')
  assert.equal(cls(biliTree, 'fy-zone').length, 1, '活人感是 DangerZone')
  assert.equal(cls(biliTree, 'fy-zone-summary').length, 0, '活人感组头不再显示「已开 N/8」计数器')
  assert.ok(texts(cls(biliTree, 'fy-zone-head')[0]).join('').includes('活人感 · 写通道'), '活人感组头只剩标题')
  assert.equal(collect(cls(biliTree, 'fy-zone')[0], (x) => x.type === 'button' && x.props.role === 'switch' && classes(x).includes('on')).length, 4, '开关状态本身仍反映已开 4 项')
  assert.equal(cls(biliTree, 'fy-hint').length + cls(biliTree, 'fy-sub').length + cls(biliTree, 'fy-sw-desc').length, 0, 'B站卡无灰字说明')
  assert.equal(cls(biliTree, 'fy-group').filter((x) => classes(x).includes('sub')).length, 1, '自由刷子组与活人感并列（自由刷 = Group sub，活人感 = DangerZone）')
  const dangerOn = collect(biliTree, (x) => x.type === 'button' && classes(x).includes('fy-danger'))
  assert.deepEqual(dangerOn.map((x) => x.props['data-key']), ['dykCoin'], '投币是唯一危险开关')

  const dyTree = render(() => createElement(P.DouyinCard, mk({ douyinAt: true })))
  assert.equal(cls(dyTree, 'fy-channel').length, 1, '抖音卡是 ChannelCard')
  assert.equal(cls(dyTree, 'fy-dot-off').length, 1, 'state 缺省 → off')
  assert.deepEqual(collect(dyTree, (x) => x.type === 'button' && classes(x).includes('fy-danger')).map((x) => x.props['data-key']), ['douyinAt'], '评论 @ 是危险开关')
  assert.equal(cls(dyTree, 'fy-zone-summary').length, 0, '风控风险组头不再显示「已开 1/1」计数器')
  assert.ok(texts(cls(dyTree, 'fy-zone-head')[0]).join('').includes('风控风险'), '风控风险组头只剩标题')
  assert.equal(collect(cls(dyTree, 'fy-zone')[0], (x) => x.type === 'button' && x.props.role === 'switch' && classes(x).includes('on')).length, 1, '评论 @ 开关本身仍反映已开')
  assert.equal(cls(dyTree, 'fy-hint').length + cls(dyTree, 'fy-sub').length + cls(dyTree, 'fy-sw-desc').length, 0, '抖音卡无灰字说明')

  // Team 3：通道属性 + 危险区 active + 运行时动作行已迁走
  assert.equal(cls(biliTree, 'fy-channel')[0].props['data-channel'], 'bilibili')
  assert.equal(cls(dyTree, 'fy-channel')[0].props['data-channel'], 'douyin')
  assert.equal(cls(biliTree, 'fy-channel')[0].props['data-enabled'], undefined, '未传 enabled 时不写 data-enabled')
  const enabledOf = (C, on) => cls(render(() => createElement(C, Object.assign(mk(), { enabled: on }))), 'fy-channel')[0].props['data-enabled']
  assert.equal(enabledOf(P.BiliCard, false), 'false')
  assert.equal(enabledOf(P.DouyinCard, true), 'true')
  assert.equal(cls(biliTree, 'fy-zone')[0].props['data-active'], 'true', '活人感有开关为开 → active')
  assert.equal(cls(dyTree, 'fy-zone')[0].props['data-active'], 'true', '评论 @ 开着 → 风控风险 active')
  const idleBili = render(() => createElement(P.BiliCard, mk(Object.fromEntries(Object.keys(full).map((k) => [k, false])))))
  assert.equal(cls(idleBili, 'fy-zone')[0].props['data-active'], undefined, '活人感全关 → 不 active')
  assert.equal(cls(render(() => createElement(P.DouyinCard, mk({ douyinAt: false }))), 'fy-zone')[0].props['data-active'], undefined, '评论 @ 关 → 不 active')
  for (const [tag, t] of [['B站', biliTree], ['抖音', dyTree]]) {
    const all = texts(t).join('|')
    for (const gone of ['静默自助刷', '静默刷一轮', '自主观看', '开始看']) assert.ok(!all.includes(gone), tag + '卡不应再有：' + gone)
  }
  assert.ok(!texts(dyTree).some((t) => /0\s*=\s*不限/.test(t)), '抖音卡无 "0 = 不限" 句子')
}

console.log('client-bili-douyin ✓  B站/抖音卡：读写键 / save 路径 / 回调集合与重排前一致；无灰字说明；组头无计数器；危险开关')
