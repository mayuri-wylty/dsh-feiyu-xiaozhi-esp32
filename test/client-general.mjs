/**
 * T6 字段保真：GeneralCards / FreedomZone 重排前后，读写的 draft 键、save 路径、api 路径集合必须一致。
 *
 * 做法（T02 起）：不再切源码文本。旧版（171d079:client.js）在内存里补一行导出后真跑一遍，
 * 新版取构建产物 client.js 的 exports.__test；两边用同一套极小 hooks 运行时 + 同一驱动，
 * 逐个触发开关 / 输入 / 下拉 / 按钮，收集「渲染期读到的 draft 键 / setDraft 写入键 / save 叶子路径 / 回调」，
 * 再逐集合比较。记忆库卡片从通用区移到了记忆页，所以旧版多出的 /memory 请求单独扣除。
 *
 * 跑法：node test/client-general.mjs
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASE = '171d079'

// ── 极小 hooks 运行时（同 client-bili-douyin.mjs）──────────────────────────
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
const fetched = []
globalThis.fetch = async (url) => { fetched.push(String(url)); return { ok: true, status: 200, text: async () => '{}' } }
const requireReact = (n) => { if (n === 'react') return reactStub; throw new Error('未预期的 require：' + n) }

const loadNew = () => {
  require(process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js'))
  return globalThis.__spec.factory(requireReact).__test
}
// 旧版只有 exports.__test 里那几件原语；这里补一行导出，把四个卡片放出来再求值。
const loadOld = () => {
  const src = execFileSync('git', ['show', `${BASE}:client.js`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
  const patched = src.replace('exports.name = name;',
    'exports.__old = { GeneralCards, FreedomZone, QqCard, WechatCard };\n\t\texports.name = name;')
  assert.notEqual(patched, src, '旧版导出注入口没找到')
  vm.runInThisContext(patched, { filename: 'old-client.js' })
  return globalThis.__spec.factory(requireReact).__old
}

const N = loadNew()
const O = loadOld()
assert.equal(typeof N.GeneralCards, 'function', 'exports.__test 应暴露 GeneralCards')
assert.equal(typeof N.FreedomZone, 'function', 'exports.__test 应暴露 FreedomZone')
assert.equal(typeof N.toDraft, 'function', 'exports.__test 应暴露 toDraft')

// ── 树工具 ────────────────────────────────────────────────────────────────
const classes = (n) => String((n && n.props && n.props.className) || '').split(/\s+/).filter(Boolean)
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

// ── 驱动：渲染 + 触发全部开关 / 输入 / 下拉 / 按钮，记录读写集合 ────────────
async function drive(Comp, baseProps, fill) {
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
    setBusy: (v) => calls.push('busy:' + v),
    setPersona: () => calls.push('setPersona'),
    savePersona: () => calls.push('savePersona'),
    flash: (m, bad) => calls.push('flash:' + (bad ? 'err' : 'ok')),
    saveLlmKey: () => calls.push('saveLlmKey'),
    testVoice: () => calls.push('testVoice'),
    setSvc: () => calls.push('setSvc'),
    setMem: () => calls.push('setMem'),
    commitNight: () => calls.push('commitNight'),
    genReport: () => calls.push('genReport'),
    genReview: () => calls.push('genReview'),
  }, baseProps)
  const r = () => { recording = true; try { return render(() => createElement(Comp, props)) } finally { recording = false } }
  resetHooks()
  const first = r()
  const switches = () => collect(r(), (n) => n.type === 'button' && n.props.role === 'switch')
  const inputs = () => collect(r(), (n) => n.type === 'input')
  const others = () => collect(r(), (n) => n.type === 'select' || n.type === 'textarea')
  const buttons = () => collect(r(), (n) => n.type === 'button' && n.props.role !== 'switch')
  const nSw = switches().length, nIn = inputs().length, nOth = others().length, nBtn = buttons().length
  for (let i = 0; i < nSw; i++) await switches()[i].props.onClick()
  for (let i = 0; i < nIn; i++) {
    if (inputs()[i].props.onChange) inputs()[i].props.onChange({ target: { value: '7' } })
    const el = inputs()[i]   // 重渲染后的闭包：受控输入先写本地缓冲，再失焦提交
    if (el.props.onBlur) await el.props.onBlur({ target: { value: '7' } })
  }
  for (let i = 0; i < nOth; i++) {
    const el = others()[i]
    if (el.props.onChange) el.props.onChange({ target: { value: firstOption(el) } })
  }
  for (let i = 0; i < nBtn; i++) { const b = buttons()[i]; if (b.props.onClick) await b.props.onClick() }   // T09 起「?」说明按钮只靠 focus/hover，不是动作按钮
  return { reads: [...reads], setKeys: [...setKeys], paths, calls, tree: first }
}

// fill=3 全开、fill=0 全关（覆盖「不限」两个方向）、fill='' 空串（覆盖空值不保存的分支）
const runAll = async (Comp, baseProps) => {
  const passes = []
  for (const fill of [3, 0, '']) passes.push(await drive(Comp, baseProps, fill))
  const norm = (key) => uniq(passes.flatMap((p) => p[key]))
  return { reads: norm('reads'), setKeys: norm('setKeys'), paths: norm('paths'), calls: norm('calls'), tree: passes[0].tree }
}

// ── 逐块比对 ──────────────────────────────────────────────────────────────
const CFG = { llm: { hasKey: true }, voice: { prompt_text: 'p' }, imageGen: { dailyMax: 30 } }
const VOICES = [{ ref_audio_path: '/a.wav', name: 'A', prompt_text: 't' }]

for (const part of ['base', 'persona']) {
  const base = { part, cfg: CFG, voices: VOICES, busy: '', persona: 'p' }
  const o = await runAll(O.GeneralCards, base)
  const n = await runAll(N.GeneralCards, base)
  const tag = 'GeneralCards/' + part
  assert.deepEqual(n.reads, o.reads, tag + '：渲染期读取的 draft 键集合变了')
  assert.deepEqual(n.setKeys, o.setKeys, tag + '：setDraft 写入键集合变了')
  assert.deepEqual(n.paths, o.paths, tag + '：save 路径集合变了')
  for (const bad of ['fy-hint', 'fy-sub', 'fy-sw-desc']) {
    assert.equal(collect(n.tree, (x) => classes(x).includes(bad)).length, 0, tag + '：不应再有 ' + bad)
  }
  assert.equal(collect(n.tree, (x) => 'hint' in (x.props || {})).length, 0, tag + '：不应再传卡片级 hint')
}

// 作息：字段保真（与旧版逐集合比对）。
{
  const base = { part: 'schedule', busy: '', report: '' }
  const o = await runAll(O.FreedomZone, base)
  const n = await runAll(N.FreedomZone, base)
  assert.deepEqual(n.reads, o.reads, 'FreedomZone/schedule：渲染期读取的 draft 键集合变了')
  assert.deepEqual(n.setKeys, o.setKeys, 'FreedomZone/schedule：setDraft 写入键集合变了')
  assert.deepEqual(n.paths, o.paths, 'FreedomZone/schedule：save 路径集合变了')
  // 观看日报 / 复盘日记属运行时阅读，已迁到「大肥鱼 · 世界」：作息卡只剩 commitNight
  assert.ok(o.calls.includes('genReport') && o.calls.includes('genReview'), '旧版作息卡应带 genReport/genReview（否则这条对比失去意义）')
  assert.deepEqual(n.calls, o.calls.filter((c) => c !== 'genReport' && c !== 'genReview'), 'FreedomZone/schedule：回调集合变了（扣除已迁走的日报/复盘）')
  assert.deepEqual(n.calls, ['commitNight'], 'FreedomZone/schedule：只应触发 commitNight')
  assert.equal(collect(n.tree, (x) => classes(x).includes('fy-report')).length, 0, '作息卡不再有 .fy-report 阅读器')
}

// 自由区（T10 拆分后）：只剩「完全自由」总开关；其余高风险项归 ExperimentalZone。
{
  const n = await runAll(N.FreedomZone, { part: 'freedom', busy: '', report: '' })
  assert.deepEqual(n.reads, ['freedomOn'], 'FreedomZone/freedom 只应读 freedomOn')
  assert.deepEqual(n.setKeys, ['freedomOn'], 'FreedomZone/freedom 只应写 freedomOn')
  assert.deepEqual(n.paths, ['freedom.enabled'], 'FreedomZone/freedom 只应保存 freedom.enabled')
  assert.deepEqual(n.calls, ['flash:ok', 'setSvc'], 'FreedomZone/freedom 只应回写服务状态并提示')
  for (const moved of ['webRoam', 'webRestMin', 'webSelfUp', 'evoOn', 'evoDays']) {
    assert.ok(!n.reads.includes(moved), '自由区不该再读 ' + moved + '（已移入实验区）')
  }
  for (const bad of ['fy-hint', 'fy-sub', 'fy-sw-desc']) {
    assert.equal(collect(n.tree, (x) => classes(x).includes(bad)).length, 0, 'FreedomZone/freedom：不应再有 ' + bad)
  }
}

// ── api 路径：记忆库卡片搬去记忆页后，通用区不该再拉 /memory ───────────────
fetched.length = 0
await runAll(N.GeneralCards, { part: 'persona', cfg: CFG, voices: VOICES, busy: '', persona: 'p' })
await runAll(N.GeneralCards, { part: 'base', cfg: CFG, voices: VOICES, busy: '', persona: 'p' })
const newApis = uniq(fetched.map((u) => u.replace('/dsh-feiyu/api', '')))
fetched.length = 0
await runAll(O.GeneralCards, { part: 'persona', cfg: CFG, voices: VOICES, busy: '', persona: 'p' })
await runAll(O.GeneralCards, { part: 'base', cfg: CFG, voices: VOICES, busy: '', persona: 'p' })
const oldApis = uniq(fetched.map((u) => u.replace('/dsh-feiyu/api', '')))
assert.deepEqual(newApis, oldApis.filter((p) => p !== '/memory' && p !== '/sing'), '通用区 api 路径变了（只允许退役 /memory，/sing 已移入实验区）')
assert.ok(!newApis.includes('/memory'), '通用区不该再自己拉 /memory（已归记忆页）')
assert.ok(!newApis.includes('/sing'), '唱歌按钮已移入实验区，通用区不该再拉 /sing')

// ── toDraft 键集合：旧 60 减去退役的 douyinDmStartWithDsh、加上实验区 singOn = 60，按集合比对 ──
const RETIRED = new Set(['douyinDmStartWithDsh'])
const ADDED = new Set(['singOn'])
const OLD_TO_DRAFT = [
  'ownerQQ', 'ownerMid', 'ownerName', 'ownerWechat', 'douyinOwner', 'nightStart', 'nightEnd', 'nightWakes',
  'shareDaily', 'shareOn', 'shareMinScore', 'douyinCount', 'douyinShareDaily', 'douyinAt', 'douyinShare',
  'douyinAutoComment', 'douyinDm', 'douyinDmStartWithDsh', 'douyinSilent', 'douyinFreeRoam', 'douyinUnlimited',
  'douyinMaxVideos', 'douyinMaxMinutes', 'biliFreeRoam', 'biliUnlimited', 'biliMaxVideos', 'biliMaxMinutes',
  'dykDanmaku', 'dykDanmakuMax', 'dykDyn', 'dykDynMax', 'dykLike', 'dykCoin', 'dykCoinMax', 'dykImg', 'dykImgMax',
  'dykReplies', 'dykRepliesMax', 'dykFish', 'dykFollow', 'voiceChance', 'stickerChance', 'qqProactive',
  'qqProactiveMax', 'qqProactiveGap', 'aiSticker', 'webRoam', 'webRestMin', 'webSelfUp', 'evoOn', 'evoDays',
  'freedomOn', 'voicePath', 'llmBaseUrl', 'llmModel', 'llmKey', 'wxRhythm', 'wxMerge', 'wxContext', 'wxSkip',
]
const expectedDraft = OLD_TO_DRAFT.filter((k) => !RETIRED.has(k)).concat([...ADDED]).sort()
const draft = N.toDraft({
  night: { windows: [{ start: '20:00', end: '24:00', wakes: 2 }] },
  owner: { qq: '1', name: 'n', mid: '2', wechat: 'w' },
  douyin: { owner: { name: 'd' } }, share: {}, quota: {}, bilibili: {}, qq: {}, imageGen: {},
  web: {}, personality: {}, freedom: {}, voice: {}, llm: {}, wechat: {},
})
assert.deepEqual(Object.keys(draft).sort(), expectedDraft, 'toDraft 键集合变了（旧 60 − 退役 douyinDmStartWithDsh + 实验区 singOn）')
assert.ok(!Object.keys(draft).some((k) => /startWithDsh/i.test(k)), '不该再有 startWithDsh 字段')
// 值映射也抽查几处，避免 toDraft 退化成「只有键名对」
assert.equal(draft.nightStart, '20:00')
assert.equal(draft.nightWakes, 2)
assert.equal(draft.ownerQQ, '1')
assert.equal(draft.douyinOwner, 'd')
assert.equal(draft.wxSkip, true, 'wechat.smart_skip 缺省应视为开')

// ── Team 3 纯函数：生物钟时间轴 / 角色设定遥测 ─────────────────────────────────
{
  const { parseClockMin, formatClockMin, circadianSegments, circadianWakeNotches, circadianSpanMin, circadianDurationLabel, snapClockMin, clampWakes, personaStats } = N
  for (const f of [parseClockMin, formatClockMin, circadianSegments, circadianWakeNotches, circadianSpanMin, circadianDurationLabel, snapClockMin, clampWakes, personaStats]) {
    assert.equal(typeof f, 'function', '纯函数应挂在 __test 上')
  }
  // 解析：与后端 night-plan 同语义，24:00 合法、24:30 非法、全角冒号与空白可容忍
  assert.equal(parseClockMin('20:00'), 1200)
  assert.equal(parseClockMin('24:00'), 1440)
  assert.equal(parseClockMin('0:05'), 5)
  assert.equal(parseClockMin(' 08：30 '), 510)
  for (const bad of ['24:30', '25:00', '12:60', '12:5', '', 'abc', null, undefined, '12']) assert.ok(Number.isNaN(parseClockMin(bad)), '应为 NaN：' + String(bad))
  assert.equal(formatClockMin(1200), '20:00')
  assert.equal(formatClockMin(1440), '24:00')
  assert.equal(formatClockMin(5), '00:05')
  assert.equal(formatClockMin(-30), '00:00')
  assert.equal(formatClockMin(9999), '24:00')
  assert.equal(formatClockMin('x'), '00:00')
  // 区段：普通 1 段；跨零点 2 段；起止相同 = 整天
  assert.deepEqual(circadianSegments(1200, 1440), [{ from: 1200, to: 1440 }])
  assert.deepEqual(circadianSegments(1320, 150), [{ from: 1320, to: 1440 }, { from: 0, to: 150 }])
  assert.deepEqual(circadianSegments(480, 480), [{ from: 480, to: 1440 }, { from: 0, to: 480 }], '起止相同 = 整天（跨零点语义）')
  assert.deepEqual(circadianSegments(NaN, 100), [])
  assert.equal(circadianSpanMin(1200, 1440), 240)
  assert.equal(circadianSpanMin(1320, 150), 270)
  assert.equal(circadianSpanMin(480, 480), 1440)
  assert.equal(circadianSpanMin('a', 1), 0)
  // 醒来刻度：n 等分居中；夹到 1–12；跨零点落回 24h 内
  assert.deepEqual(circadianWakeNotches(1200, 1440, 2), [1260, 1380])
  assert.deepEqual(circadianWakeNotches(1200, 1440, 1), [1320])
  assert.equal(circadianWakeNotches(1200, 1440, 99).length, 12, '最多 12 枚')
  assert.equal(circadianWakeNotches(1200, 1440, 0).length, 1, '最少 1 枚')
  assert.deepEqual(circadianWakeNotches(1320, 150, 2), [1388, 83], '跨零点：22:00→02:30（270 分）两枚刻度 = 1387.5 与 1522.5(−1440)，一个在午夜前、一个在午夜后')
  assert.ok(circadianWakeNotches(1320, 150, 12).every((m) => m >= 0 && m < 1440))
  assert.deepEqual(circadianWakeNotches(NaN, 100, 3), [])
  assert.equal(clampWakes(20), 12)
  assert.equal(clampWakes(0), 1)
  assert.equal(clampWakes('3'), 3)
  assert.equal(clampWakes('x'), 1)
  assert.equal(circadianDurationLabel(240), '4h')
  assert.equal(circadianDurationLabel(270), '4h30m')
  assert.equal(circadianDurationLabel(45), '45m')
  assert.equal(snapClockMin(1291, 15), 1290)
  assert.equal(snapClockMin(1299, 15), 1305)
  assert.equal(snapClockMin(-50, 15), 0)
  assert.equal(snapClockMin(5000, 15), 1440)
  assert.ok(Number.isNaN(snapClockMin('x', 15)))
  // 角色设定遥测：字数不计空白，行数不把末尾换行算一行
  assert.deepEqual(personaStats(''), { chars: 0, lines: 0 })
  assert.deepEqual(personaStats(null), { chars: 0, lines: 0 })
  assert.deepEqual(personaStats('我是大肥鱼。'), { chars: 6, lines: 1 })
  assert.deepEqual(personaStats('我是大肥鱼。\n第二 行'), { chars: 9, lines: 2 })
  assert.deepEqual(personaStats('一\r\n二\r\n'), { chars: 2, lines: 2 })
  assert.deepEqual(personaStats('😀 a'), { chars: 2, lines: 1 }, 'emoji 按码点计 1 个')
}

console.log('client-general ✓  GeneralCards/FreedomZone 读写键·save 路径·回调与 171d079 一致 · toDraft ' +
  expectedDraft.length + ' 键（集合）· 通用区不再拉 /memory · 无灰字说明')
