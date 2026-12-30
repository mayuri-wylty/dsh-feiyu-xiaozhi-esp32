// experimental-zone-test —— T10：实验区 + 自我升级权限统一
//
// 要防的回归（两条都来自计划原文）：
//   ① 自我升级只有一个权限判定 selfUpgradeAllowed(cfg)：默认关；提示词与执行闸门
//      以前语义相反（persona `!== false` 缺省即授权，web `=== true` 缺省即拒绝）。
//   ② 唱歌/RVC、自我升级、自由上网、人格进化归入「实验功能」，默认关闭；
//      首次开启要二次确认，确认前不落盘。
//
// 跑法：node test/experimental-zone-test.mjs（先跑 node scripts/build-client.mjs）
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`) }
}

// ── ① 默认值与单一权限函数 ────────────────────────────────────────────────
const { DEFAULTS, selfUpgradeAllowed } = await import('../core/lib/config.mjs')
ok('默认关闭：web.selfUpgrade.enabled=false', DEFAULTS.web.selfUpgrade.enabled === false)
ok('默认关闭：qq.sing=false（唱歌属实验区）', DEFAULTS.qq.sing === false)
ok('默认关闭：web.roam.enabled=false', DEFAULTS.web.roam.enabled === false)
ok('默认关闭：personality.evolve.enabled=false', DEFAULTS.personality.evolve.enabled === false)

ok('缺省（无 web 段）→ 拒绝', selfUpgradeAllowed({}) === false)
ok('缺省（web 段无 selfUpgrade）→ 拒绝', selfUpgradeAllowed({ web: {} }) === false)
ok('显式 false → 拒绝', selfUpgradeAllowed({ web: { selfUpgrade: { enabled: false } } }) === false)
ok('显式 true → 放行', selfUpgradeAllowed({ web: { selfUpgrade: { enabled: true } } }) === true)
ok('兼容旧写法 web.selfUpgrade=true → 放行', selfUpgradeAllowed({ web: { selfUpgrade: true } }) === true)
ok('config() 默认值也拒绝', selfUpgradeAllowed(DEFAULTS) === false)

// ── ② 提示词授权：关闭时不含授权句，开启时含 ──────────────────────────────
const { capabilityBlock } = await import('../core/lib/persona.mjs')
const AUTH = /selfup backup[\s\S]*你有这个权限/
const offPrompt = capabilityBlock({ web: { selfUpgrade: { enabled: false } } })
const onPrompt = capabilityBlock({ web: { selfUpgrade: { enabled: true } } })
ok('关闭：提示词不含自我升级授权句', !AUTH.test(offPrompt), offPrompt.slice(-120))
ok('关闭：提示词仍列 selfup backup/log 命令（只是不授权）', /selfup backup \/ selfup log/.test(offPrompt))
ok('开启：提示词含授权句', AUTH.test(onPrompt))
ok('缺省（无 web 段）按关闭处理', !AUTH.test(capabilityBlock({})))

// ── ③ 执行闸门：web.mjs 只调同一个判定，不再各比布尔值 ────────────────────
const webSrc = fs.readFileSync(path.join(root, 'tools', 'commands', 'web.mjs'), 'utf8')
const personaSrc = fs.readFileSync(path.join(root, 'core', 'lib', 'persona.mjs'), 'utf8')
ok('web.mjs 从 config 引入 selfUpgradeAllowed', /import\s*\{[^}]*selfUpgradeAllowed[^}]*\}\s*from\s*'\.\.\/\.\.\/core\/lib\/config\.mjs'/.test(webSrc))
const gateUses = webSrc.match(/selfUpgradeAllowed\(cfg\)/g) || []
ok('web.mjs 的执行闸门与提示行都调 selfUpgradeAllowed（≥2 处）', gateUses.length >= 2, '实际 ' + gateUses.length)
ok('web.mjs 不再比较 selfUpgrade 布尔值', !/selfUpgrade\?\.enabled\s*[!=]==?\s*(?:true|false)/.test(webSrc))
ok('persona.mjs 不再比较 selfUpgrade 布尔值', !/selfUpgrade\s*!==\s*false/.test(personaSrc))

// 闸门是纯函数：同一份 cfg，提示与执行同源
const { roamActionAllowed } = await import('../tools/commands/web.mjs')
const OFF = { web: { selfUpgrade: { enabled: false } } }
const ON = { web: { selfUpgrade: { enabled: true } } }
ok('关闭时执行闸门拒绝自我升级', roamActionAllowed('自我升级', OFF) === false)
ok('开启时执行闸门放行自我升级', roamActionAllowed('自我升级', ON) === true)
ok('缺省配置拒绝自我升级', roamActionAllowed('自我升级', {}) === false)
ok('其它行动不受自我升级开关影响', ['搜索', '读网页', '写小说', '学习'].every((a) => roamActionAllowed(a, OFF) === true))

// ── ④ 实验区 UI：默认关闭、确认后才落盘、解锁后可见入口 ────────────────────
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

globalThis.window = { __ModuleLoader__: { load(spec) { globalThis.__spec = spec } } }
globalThis.document = { head: { appendChild() {} }, getElementById: () => null, createElement: () => ({ dataset: {}, textContent: '', remove() {} }) }
globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '{}' })
require(process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js'))
const P = globalThis.__spec.factory((n) => { if (n === 'react') return reactStub; throw new Error('未预期的 require：' + n) }).__test
assert.equal(typeof P.ExperimentalZone, 'function', 'exports.__test 应暴露 ExperimentalZone')

const collect = (node, pred, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && pred(node)) acc.push(node)
  for (const k of node.children || []) collect(k, pred, acc)
  return acc
}
const allText = (node) => {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  const own = node.props ? Object.entries(node.props).filter(([k, v]) => typeof v === 'string' && k !== 'className' && k !== 'style').map(([, v]) => v).join(' ') : ''
  return own + ' ' + (node.children || []).map(allText).join(' ')
}
const switchesOf = (t) => collect(t, (n) => n.type === 'button' && n.props.role === 'switch')
const buttonsOf = (t) => collect(t, (n) => n.type === 'button' && n.props.role !== 'switch')

const ALL_OFF = { singOn: false, webSelfUp: false, webRoam: false, evoOn: false, webRestMin: 2, evoDays: 2 }
const renderZone = (draftOver, extra) => {
  const saves = []
  const store = Object.assign({}, ALL_OFF, draftOver || {})
  const props = Object.assign({
    draft: store,
    setDraft: (d) => Object.assign(store, d),
    save: async (patch, msg) => { saves.push({ patch, msg }); return true },
    setSvc: () => {},
    flash: () => {},
    busy: '',
    setBusy: () => {},
  }, extra || {})
  resetHooks()
  const tree = render(() => createElement(P.ExperimentalZone, props))
  return { tree, saves, store }
}

// 默认：四项全关、默认折叠、没有唱歌按钮、没有确认块
{
  const { tree } = renderZone({})
  const zone = collect(tree, (n) => String(n.props.className || '').split(/\s+/).includes('fy-zone'))[0]
  assert.ok(zone, '应渲染 DangerZone')
  const head = collect(zone, (n) => String(n.props.className || '').split(/\s+/).includes('fy-zone-head'))[0]
  ok('实验功能默认折叠', head && head.props['aria-expanded'] === 'false')
  ok('分组标题为「实验功能」', allText(head).includes('实验功能'))
  const sws = switchesOf(tree)
  ok('四项实验开关都在', sws.length === 4, '实际 ' + sws.length)
  ok('默认全关', sws.every((n) => n.props['aria-checked'] === 'false'))
  ok('默认没有「唱一首」入口', !allText(tree).includes('唱一首'))
  ok('默认没有二次确认块', !collect(tree, (n) => String(n.props.className || '').split(/\s+/).includes('fy-exp-confirm')).length)
}

// 关 → 开：先挂确认，不落盘；确认后才 save 对应路径
{
  const store = Object.assign({}, ALL_OFF)
  const saves = []
  const props = {
    draft: store, setDraft: (d) => Object.assign(store, d),
    save: async (patch, msg) => { saves.push({ patch, msg }); return true },
    setSvc: () => {}, flash: () => {}, busy: '', setBusy: () => {},
  }
  resetHooks()
  let tree = render(() => createElement(P.ExperimentalZone, props))
  switchesOf(tree).find((n) => n.props['data-key'] === 'singOn').props.onClick()
  ok('开启先弹确认（未落盘）', saves.length === 0 && store.singOn === false)
  tree = render(() => createElement(P.ExperimentalZone, props))
  ok('确认块写明风险', allText(tree).includes('确认开启「唱歌 / RVC」') && allText(tree).includes('RVC'))
  const confirm = buttonsOf(tree).find((n) => (n.children || []).join('') === '确认开启')
  ok('出现「确认开启」按钮', !!confirm)
  await confirm.props.onClick()
  ok('确认后保存 qq.sing=true', saves.length === 1 && saves[0].patch.qq.sing === true, JSON.stringify(saves))
  ok('确认后开关为开', store.singOn === true)
  tree = render(() => createElement(P.ExperimentalZone, props))
  // 「唱一首」属运行时动作，已迁到「大肥鱼 · 世界」；设置页即使唱歌已开也只管开关与风险确认
  ok('解锁后设置页仍没有「唱一首」（动作台已迁走）', !allText(tree).includes('唱一首'))
  ok('开启提示指路大肥鱼世界', saves[0].msg.includes('大肥鱼世界') && saves[0].msg.includes('唱一首'), String(saves[0].msg))
  const zoneActive = collect(tree, (n) => String(n.props.className || '').split(/\s+/).includes('fy-zone'))[0]
  ok('任一实验项开着 → DangerZone data-active', zoneActive && zoneActive.props['data-active'] === 'true')
}
{
  // 取消：不落盘
  const store = Object.assign({}, ALL_OFF)
  const saves = []
  const props = {
    draft: store, setDraft: (d) => Object.assign(store, d),
    save: async (patch, msg) => { saves.push({ patch, msg }); return true },
    setSvc: () => {}, flash: () => {}, busy: '', setBusy: () => {},
  }
  resetHooks()
  let tree = render(() => createElement(P.ExperimentalZone, props))
  switchesOf(tree).find((n) => n.props['data-key'] === 'webSelfUp').props.onClick()
  tree = render(() => createElement(P.ExperimentalZone, props))
  buttonsOf(tree).find((n) => (n.children || []).join('') === '取消').props.onClick()
  ok('取消开启：不落盘', saves.length === 0 && store.webSelfUp === false)
}
{
  // 关 → 立即落盘，且不需要确认
  const { tree, saves } = renderZone({ webSelfUp: true })
  switchesOf(tree).find((n) => n.props['data-key'] === 'webSelfUp').props.onClick()
  ok('关闭自我升级立即保存', saves.length === 1 && saves[0].patch.web.selfUpgrade.enabled === false, JSON.stringify(saves))
  ok('关闭不弹确认', !allText(tree).includes('确认开启「自我升级」'))
}
{
  // 已开启的自由上网：显示轮间休息；已开启的人格进化：显示进化间隔
  const { tree } = renderZone({ webRoam: true, evoOn: true })
  ok('自由上网开启后显示轮间休息', allText(tree).includes('轮间休息'))
  ok('人格进化开启后显示进化间隔', allText(tree).includes('进化间隔'))
}
{
  // 风险说明走可聚焦 Tip（T09 原语），不是只挂原生 title
  const { tree } = renderZone({})
  const tips = collect(tree, (n) => n.props && n.props.role === 'tooltip')
  ok('四项都有常驻 tooltip 风险说明', tips.length >= 4, '实际 ' + tips.length)
}

console.log(fail ? `\n✗ ${fail} 条没过（通过 ${pass}）` : `\n✓ 全部 ${pass} 条通过`)
process.exit(fail ? 1 : 0)
