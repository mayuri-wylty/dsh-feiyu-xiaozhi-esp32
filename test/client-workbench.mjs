/**
 * 设置页 Bento 工作台（T07）交互与防回归测试：
 *   1. 初始 data-wb-cat="all"、4 个分类胶囊、总 .fy-switch 严格为 40、零 /memory/v2 预拉；
 *   2. Review Focus #3a：编辑主人称呼未保存草稿后切换分类坞再切回，草稿 100% 保留；
 *   3. Review Focus #3b：过滤态（freedom）下经 Ctrl+K 命令舱搜索 "ESP32" 并跳转，
 *      自动恢复 data-wb-cat="all"、滚动并添加 .fy-card-locate 脉冲高亮、关闭命令舱；
 *   4. 命令舱触发「展开配置向导」联动 WizardPanel.openSeq 展开（含收起后二次触发）；
 *   5. 缺 window.addEventListener 时全程零报错；存在时支持 Ctrl+K / ⌘K 开关与卸载清理。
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

// ── 假数据：与真实 /dsh-feiyu/api/* 响应形状一致 ────────────────────────────
const CONFIG = {
  platforms: { bilibili: true, qq: true, wechat: false, douyin: true, esp32: true },
  owner: { qq: '3082864371', name: '友利奈绪', mid: '3493288510228945', wechat: '' },
  night: { windows: [{ start: '20:00', end: '24:00', wakes: 2 }] },
  quota: { shareDaily: 3 },
  douyin: { maxPerRun: 2 },
  qq: { voice_chance: 0.5 },
  voice: { ref_audio_path: 'D:/models/sunshine_girl.wav' },
  llm: { base_url: 'https://api.deepseek.com/v1', model: 'deepseek-chat', hasKey: true },
}
const VOICES = [
  { name: 'sunshine_girl', ref_audio_path: 'D:/models/sunshine_girl.wav', prompt_text: '参考文本', has_prompt: true },
]

const CONN_ALERT = {
  bilibili: { loggedIn: false, configured: true, error: 'cookie 失效' },
  douyin: { loggedIn: true, nickname: '抖音测试' },
  qq: { gateway: { ok: true }, loggedIn: true, nickname: '大肥鱼', uin: '10001' },
  wechat: { alive: false },
  esp32: { enabled: true, running: true, devices: [{ deviceId: 'aa:bb:cc' }] },
}
const CONN_ALL_OK = {
  bilibili: { loggedIn: true, name: '测试用户', mid: '123456' },
  douyin: { loggedIn: true, nickname: '抖音测试' },
  qq: { gateway: { ok: true }, loggedIn: true, nickname: '大肥鱼', uin: '10001' },
  wechat: { alive: true },
  esp32: { enabled: true, running: true, devices: [{ deviceId: 'aa:bb:cc' }] },
}

const RESPONSES = {
  '/dsh-feiyu/api/config': { ok: true, config: CONFIG, voices: VOICES, configPath: 'C:/Users/x/.dsh/feiyu.config.json' },
  '/dsh-feiyu/api/persona': { ok: true, text: '我是大肥鱼。' },
  '/dsh-feiyu/api/status': {
    ok: true, today: '2026-12-09', scheduler: { ok: true, reason: '已启动' },
    sharesToday: 1, sharesMax: 3, commentsToday: 4, mood: { value: 68, hunger: 18 },
    dryRun: false, selftestPassed: true, ownerSet: true,
  },
  '/dsh-feiyu/api/services': { ok: true, services: { qq: { running: true, pid: 1234 }, wechat: { running: false, pid: null } } },
  '/dsh-feiyu/api/connections': CONN_ALERT,
  '/dsh-feiyu/api/doctor': {
    ok: true, checkedAt: 1733100000000,
    counts: { blocker: 0, warn: 0, info: 0 }, entries: [], fixable: [],
  },
  '/dsh-feiyu/api/esp32/status': {
    ok: true, enabled: true, running: true,
    address: { address: '192.168.1.20', family: 'IPv4', port: 8765 },
    publicHost: '192.168.1.20', otaUrl: 'http://192.168.1.20:8765/xiaozhi/ota/',
    tokenSet: true, asrAvailable: true,
    devices: [{ deviceId: 'aa:bb:cc', sessionId: 's1', state: 'listening', lastSeenAt: Date.now() - 2000 }],
    lastError: null,
  },
  '/dsh-feiyu/api/esp32/avatar': { ok: true, packs: [], ffmpeg: { found: false, path: '' } },
  '/dsh-feiyu/api/esp32/log?device=aa%3Abb%3Acc&limit=20': { ok: true, device: 'aa:bb:cc', limit: 20, rows: [] },
}

// ── 极小 React hooks 运行时 ──────────────────────────────────────────────────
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
  Fragment: undefined,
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
  useRef(v) {
    const i = hookIndex++
    if (!(i in state)) state[i] = { current: v }
    return state[i]
  },
}

function unmountAll() {
  for (let i = effects.length - 1; i >= 0; i--) {
    if (effects[i] && typeof effects[i].cleanup === 'function') effects[i].cleanup()
  }
  state.length = 0
  effects.length = 0
}

// ── 宿主最小桩：故意不提供 window.addEventListener，先验证零崩溃 ──────────────
let loadedSpec = null
globalThis.window = {
  __ModuleLoader__: { load(spec) { loadedSpec = spec } },
}
const styleTags = []
globalThis.document = {
  head: { appendChild: (el) => styleTags.push(el) },
  getElementById: () => null,
  createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
}

let fetchCalls = []
let fetchPosts = []
globalThis.fetch = async (url, init) => {
  fetchCalls.push(url)
  if (init && init.method === 'POST') {
    fetchPosts.push({ url, body: init.body })
    if (url === '/dsh-feiyu/api/selftest') {
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, items: [{ name: '配置可读', ok: true }] }) }
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) }
  }
  const data = RESPONSES[url]
  if (!data) return { ok: false, status: 404, text: async () => JSON.stringify({ ok: false, error: 'no fixture: ' + url }) }
  return { ok: true, status: 200, text: async () => JSON.stringify(data) }
}

const origSetTimeout = globalThis.setTimeout
const scheduledTimers = []
globalThis.setTimeout = (fn, ms) => {
  if (ms >= 1000) {
    const rec = { fn, ms, cleared: false }
    scheduledTimers.push(rec)
    return rec
  }
  return origSetTimeout(fn, ms)
}
const origClearTimeout = globalThis.clearTimeout
globalThis.clearTimeout = (id) => {
  if (id && typeof id === 'object' && 'cleared' in id) { id.cleared = true; return }
  return origClearTimeout(id)
}

require(clientPath)
assert.ok(loadedSpec, 'client.js 没有调用 __ModuleLoader__.load')

let Component = null
const mod = loadedSpec.factory((name) => {
  if (name === 'react') return reactStub
  throw new Error('未预期的 require：' + name)
})
mod.apply({
  slots: {
    inject: (_slot, fn) => fn(),
    register: (opts, C) => { if (opts && opts.name === 'settings.section' && opts.id === 'dsh-feiyu') Component = C; return () => {} },
  },
})
assert.equal(typeof Component, 'function', '没拿到设置页组件 FeiyuSection')

// ── 树查询工具 ───────────────────────────────────────────────────────────────
const flush = () => new Promise((r) => origSetTimeout(r, 0))
let tree = null
const rerender = async () => {
  for (let pass = 0; pass < 12; pass++) {
    hookIndex = 0
    dirty = false
    tree = Component({ close: () => {} })
    await flush()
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
const flatKids = (kids) => kids.flatMap((n) => (n && typeof n === 'object' ? (n.type === undefined ? flatKids(n.children || []) : [n]) : []))
const textOf = (node) => {
  if (node == null) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  return (node.children || []).map(textOf).join('')
}

// ── 1. 初始态：data-wb-cat="all"、4 个分类胶囊、40 开关、零 /memory/v2 ───────
assert.equal(typeof globalThis.window.addEventListener, 'undefined', '验证初始环境无 window.addEventListener')
await rerender()

const dump = JSON.stringify(tree)
assert.equal(tree.props.className, 'fy-panel', '根节点应为 .fy-panel')
assert.equal(tree.props['data-wb-cat'], 'all', '初始 data-wb-cat 应为 all')
assert.ok(!/fy-hint|fy-sw-desc|fy-sub|fy-grid/.test(dump), '不得出现任何违禁类名')
assert.ok(!fetchCalls.some((u) => u.includes('/memory/v2')), '打开设置页不得预拉 /memory/v2')

const switches = collect(tree, (n) => String(n.props.className || '').includes('fy-switch'))
assert.equal(switches.length, 40, '总 .fy-switch 必须严格维持 40 个，实际：' + switches.length)

// Hero + 右侧命令舱触发钮 + 生命中枢 Tip
const hero = byCls(tree, 'fy-hero')[0]
assert.ok(hero, '应有 .fy-hero')
assert.equal(hero.props['data-wb-group'], 'always')
assert.equal(hero.props['data-bento'], 'full')
{
  const av = byCls(hero, 'fy-avatar')[0]
  assert.equal(textOf(av), '', '头像不再是 emoji 文本')
  assert.ok(av.children[0] && av.children[0].type === 'svg' && hasCls(av.children[0], 'fy-koi-glyph'), '头像应为 KoiIcon（.fy-koi-glyph）')
}
assert.equal(textOf(byCls(hero, 'fy-h1')[0]), '大肥鱼 · 私享版')
const kbdBtn = byCls(hero, 'fy-wb-kbd-btn')[0]
assert.ok(kbdBtn && hasCls(kbdBtn, 'fy-btn'), 'Hero 右侧应有 .fy-btn.fy-wb-kbd-btn')
assert.equal(kbdBtn.props['aria-label'], '打开快捷命令舱')
assert.ok(textOf(kbdBtn).includes('指令') && byCls(kbdBtn, 'fy-cmd-kbd').length === 1, '触发钮应含「指令」与 Ctrl K 键帽')
assert.equal(collect(hero, (n) => n.props.role === 'tooltip').length, 0, '被动的生命中枢 Tooltip 已被「前往大肥鱼世界」入口取代')
{
  const portal = byCls(hero, 'fy-portal-btn')[0]
  assert.ok(portal && portal.type === 'button' && hasCls(portal, 'fy-btn'), 'Hero 右侧应有 .fy-btn.fy-portal-btn 入口')
  assert.ok(textOf(portal).includes('前往大肥鱼世界'), '入口文案')
  assert.equal(byCls(portal, 'fy-portal-dot').length, 1, '入口带状态点')
  const kids = flatKids(byCls(hero, 'fy-hero-act')[0].children || [])
  assert.ok(kids.findIndex((n) => hasCls(n, 'fy-wb-kbd-btn')) < kids.findIndex((n) => hasCls(n, 'fy-portal-btn')), '指令钮在前、入口在后')
}

// 黏性分类坞位置：紧跟 Hero、位于 PendingPanel 之前
const topKids = flatKids(tree.children || [])
const idxHero = topKids.findIndex((n) => hasCls(n, 'fy-hero'))
const idxNav = topKids.findIndex((n) => hasCls(n, 'fy-wb-nav'))
const idxPending = topKids.findIndex((n) => hasCls(n, 'fy-pending'))
const idxWizard = topKids.findIndex((n) => hasCls(n, 'fy-wizard'))
const idxBar = topKids.findIndex((n) => hasCls(n, 'fy-statusbar'))
assert.ok(idxHero >= 0 && idxNav === idxHero + 1 && idxNav < idxPending && idxPending < idxWizard && idxWizard < idxBar,
  '顶层子序应为 Hero → WorkbenchNav → Pending → Wizard → StatusBar')

const wbNav = topKids[idxNav]
assert.equal(wbNav.props.role, 'tablist')
assert.equal(wbNav.props['aria-label'], '设置分组')
assert.equal(wbNav.props['data-wb-group'], 'always')
assert.equal(wbNav.props['data-bento'], 'full')
assert.equal(byCls(wbNav, 'fy-switch').length, 0, '分类坞内零 .fy-switch')

const pills = () => byCls(tree, 'fy-wb-pill')
const pillOf = (id) => pills().find((p) => p.props['data-wb-pill'] === id)
assert.equal(pills().length, 4, '分类坞应有 4 个分类胶囊')
assert.deepEqual(pills().map((p) => p.props['data-wb-pill']), ['all', 'channels', 'core', 'freedom'])
assert.ok(pills().every((p) => p.props.role === 'tab'), '每个分类胶囊应为 role="tab"')
assert.equal(pillOf('all').props['aria-selected'], 'true')
assert.ok(hasCls(pillOf('all'), 'on'))
assert.ok(textOf(pillOf('all')).includes('全部'))
assert.ok(textOf(pillOf('channels')).includes('通道'))
assert.ok(textOf(pillOf('core')).includes('核心'))
assert.ok(textOf(pillOf('freedom')).includes('自由与作息'))

// 通道告警徽标：CONN_ALERT 中 B站(warn) + 微信(off) = 2 个告警，带 .warn
{
  const chBadge = byCls(pillOf('channels'), 'fy-wb-badge')[0]
  assert.ok(chBadge && hasCls(chBadge, 'warn'), '有通道异常/注意时徽标应带 .warn')
  assert.equal(textOf(chBadge), '2', 'CONN_ALERT 应有 2 个异常/注意通道')
}

// ── 2. Review Focus #3a：编辑主人称呼草稿后跨分类切换再切回，未保存草稿 100% 保留 ──
const ownerNameInput = () => byId(tree, 'fy-in-owner-name')
assert.ok(ownerNameInput(), '应渲染主人称呼输入框 #fy-in-owner-name')
assert.equal(ownerNameInput().props.value, '友利奈绪')

fetchPosts = []
ownerNameInput().props.onChange({ target: { value: '小肥鱼的主人（未保存草稿）' } })
await rerender()
assert.equal(ownerNameInput().props.value, '小肥鱼的主人（未保存草稿）')
assert.equal(fetchPosts.length, 0, '仅输入未失焦不应 POST 保存')

for (const cat of ['channels', 'freedom', 'core', 'all']) {
  pillOf(cat).props.onClick()
  await rerender()
  assert.equal(tree.props['data-wb-cat'], cat, '点击胶囊后 data-wb-cat 应切至 ' + cat)
  assert.equal(pillOf(cat).props['aria-selected'], 'true')
  assert.ok(hasCls(pillOf(cat), 'on'))
  assert.equal(ownerNameInput().props.value, '小肥鱼的主人（未保存草稿）', '切到 ' + cat + ' 后未保存草稿必须 100% 保留')
}

// 键盘方向键切换分类坞同样保留草稿
byCls(tree, 'fy-wb-nav')[0].props.onKeyDown({ key: 'ArrowRight', preventDefault() {} })
await rerender()
assert.equal(tree.props['data-wb-cat'], 'channels', 'ArrowRight 应从 all 切至 channels')
assert.equal(ownerNameInput().props.value, '小肥鱼的主人（未保存草稿）')

// ── 3. Review Focus #3b：过滤态（freedom）下经命令舱搜索 "ESP32" 并跳转 ─────────
pillOf('freedom').props.onClick()
await rerender()
assert.equal(tree.props['data-wb-cat'], 'freedom')
assert.equal(byCls(tree, 'fy-cmd-backdrop').length, 0, '命令舱默认关闭')

// 通过 .fy-wb-kbd-btn 打开命令舱
byCls(tree, 'fy-wb-kbd-btn')[0].props.onClick()
await rerender()
assert.equal(byCls(tree, 'fy-cmd-backdrop').length, 1, '点按钮后命令舱应打开')
assert.equal(collect(tree, (n) => String(n.props.className || '').includes('fy-switch')).length, 40, '命令舱打开后全页 .fy-switch 仍严格 40 个')

const cmdInput = () => byCls(tree, 'fy-cmd-input')[0]
const cmdItems = () => byCls(tree, 'fy-cmd-item')
assert.ok(cmdInput(), '命令舱应有输入框')
{
  const ids = cmdItems().map((n) => n.props['data-cmd-id'])
  // 纯设置工作台：只留「跳转 / 前往 / 配置动作」；日报 / 复盘 / 观看 / 静默刷属运行时动作，已迁到「大肥鱼 · 世界」
  for (const want of ['jump-bili', 'jump-douyin', 'jump-qq', 'jump-wechat', 'jump-esp32', 'jump-owner', 'jump-llm', 'jump-voice', 'jump-persona',
    'jump-freedom', 'jump-experimental', 'jump-schedule', 'nav-world', 'nav-memory', 'act-wizard', 'act-refresh', 'act-selftest', 'act-dryrun', 'act-voice-test']) {
    assert.ok(ids.includes(want), '命令舱应含指令 ' + want + '，实际：' + ids.join(','))
  }
  for (const gone of ['act-bili-watch', 'act-douyin-watch', 'act-report', 'act-review']) {
    assert.ok(!ids.includes(gone), '运行时动作指令应已删除：' + gone)
  }
  assert.equal(ids.length, 19, '命令舱指令总数应为 19，实际 ' + ids.length)
  assert.ok(textOf(cmdItems()[ids.indexOf('jump-schedule')]).includes('生物钟作息'), '作息跳转更名为「前往 生物钟作息」')
  assert.ok(textOf(cmdItems()[ids.indexOf('nav-world')]).includes('前往大肥鱼世界'))
  assert.ok(textOf(cmdItems()[ids.indexOf('nav-memory')]).includes('大肥鱼 · 记忆'))
}

// 过滤 "ESP32"
cmdInput().props.onChange({ target: { value: 'ESP32' } })
await rerender()
assert.equal(cmdItems().length, 1, '过滤 "ESP32" 应精准匹配 1 项')
assert.equal(cmdItems()[0].props['data-cmd-id'], 'jump-esp32')
assert.ok(textOf(cmdItems()[0]).includes('ESP32'))

// Mock 目标卡片 DOM，执行跳转指令
const scrollCalls = []
const locateClasses = new Set()
const mockCardEl = {
  offsetWidth: 420,
  scrollIntoView: (opts) => scrollCalls.push(opts),
  classList: {
    add: (c) => locateClasses.add(c),
    remove: (c) => locateClasses.delete(c),
  },
}
const origGetById = globalThis.document.getElementById
globalThis.document.getElementById = (id) => (id === 'fy-esp32' ? mockCardEl : null)
scheduledTimers.length = 0

cmdItems()[0].props.onClick()
await rerender()
globalThis.document.getElementById = origGetById

assert.equal(tree.props['data-wb-cat'], 'all', '在 freedom 过滤态执行 ESP32 跳转后必须自动恢复为 all')
assert.equal(byCls(tree, 'fy-cmd-backdrop').length, 0, '执行跳转后命令舱应关闭')
assert.equal(scrollCalls.length, 1, '应触发目标卡 scrollIntoView')
assert.deepEqual(scrollCalls[0], { behavior: 'smooth', block: 'center' })
assert.ok(locateClasses.has('fy-card-locate'), '应给目标卡添加 fy-card-locate 脉冲高亮类')
assert.ok(scheduledTimers.some((t) => t.ms === 1400 && !t.cleared), '应安排 1400ms 后移除脉冲高亮')
// 触发定时器回调，确认自动移除
for (const t of scheduledTimers) { if (!t.cleared) t.fn() }
assert.ok(!locateClasses.has('fy-card-locate'), '1400ms 后应自动移除 fy-card-locate')
assert.equal(ownerNameInput().props.value, '小肥鱼的主人（未保存草稿）', '命令舱跳转后未保存草稿仍保留')

// ── 4. 命令舱触发「展开配置向导」→ WizardPanel 展开（含收起后二次触发）────────
const wizardNode = () => byCls(tree, 'fy-wizard')[0]
assert.equal(wizardNode().props['data-wizard'], 'closed', '配置向导初始应为收起态')
assert.equal(byCls(wizardNode(), 'fy-wizard-step').length, 0)

byCls(tree, 'fy-wb-kbd-btn')[0].props.onClick()
await rerender()
cmdInput().props.onChange({ target: { value: '展开配置向导' } })
await rerender()
assert.equal(cmdItems().length, 1)
assert.equal(cmdItems()[0].props['data-cmd-id'], 'act-wizard')

cmdItems()[0].props.onClick()
await rerender()
assert.equal(byCls(tree, 'fy-cmd-backdrop').length, 0, '执行后命令舱关闭')
assert.equal(wizardNode().props['data-wizard'], 'open', '触发「展开配置向导」后 WizardPanel 应展开')
assert.equal(byCls(wizardNode(), 'fy-wizard-step').length, 4, '展开后应渲染 4 个步骤芯片')

// 收起后再触发一次，验证 openSeq 递增可重复唤起
const closeWizBtn = collect(wizardNode(), (n) => n.type === 'button' && n.props['aria-label'] === '收起向导')[0]
assert.ok(closeWizBtn, '展开态应有收起向导按钮')
closeWizBtn.props.onClick()
await rerender()
assert.equal(wizardNode().props['data-wizard'], 'closed')

byCls(tree, 'fy-wb-kbd-btn')[0].props.onClick()
await rerender()
cmdInput().props.onChange({ target: { value: '展开配置向导' } })
await rerender()
cmdItems()[0].props.onClick()
await rerender()
assert.equal(wizardNode().props['data-wizard'], 'open', '收起后再次经命令舱触发应重新展开')

// ── 5. 快捷动作联动：切换演练/真发 + 立即体检 + 通道全绿徽标 ──────────────────
fetchPosts = []
byCls(tree, 'fy-wb-kbd-btn')[0].props.onClick()
await rerender()
cmdInput().props.onChange({ target: { value: '演练' } })
await rerender()
const dryCmd = cmdItems().find((n) => n.props['data-cmd-id'] === 'act-dryrun')
assert.ok(dryCmd, '应有切换演练/真发指令')
await dryCmd.props.onClick()
await rerender()
assert.ok(fetchPosts.some((p) => p.url === '/dsh-feiyu/api/config' && JSON.stringify(JSON.parse(p.body)) === JSON.stringify({ guard: { dryRun: true } })),
  '执行切换演练应 POST /config { guard: { dryRun: true } }')

fetchPosts = []
byCls(tree, 'fy-wb-kbd-btn')[0].props.onClick()
await rerender()
cmdInput().props.onChange({ target: { value: '立即体检' } })
await rerender()
const stCmd = cmdItems().find((n) => n.props['data-cmd-id'] === 'act-selftest')
assert.ok(stCmd, '应有立即体检指令')
await stCmd.props.onClick()
await rerender()
assert.ok(fetchPosts.some((p) => p.url === '/dsh-feiyu/api/selftest'), '执行立即体检应 POST /selftest')

// 缺 window.addEventListener 下卸载同样零报错
unmountAll()

// ── 6. 通道全正常徽标 + 全局 Ctrl+K / ⌘K 快捷键注册与卸载清理 ─────────────────
RESPONSES['/dsh-feiyu/api/connections'] = CONN_ALL_OK
const winKeyListeners = []
globalThis.window.addEventListener = (type, fn) => {
  if (type === 'keydown') winKeyListeners.push(fn)
}
globalThis.window.removeEventListener = (type, fn) => {
  if (type === 'keydown') {
    const i = winKeyListeners.indexOf(fn)
    if (i >= 0) winKeyListeners.splice(i, 1)
  }
}

await rerender()
{
  const chBadge = byCls(pillOf('channels'), 'fy-wb-badge')[0]
  assert.ok(chBadge && !hasCls(chBadge, 'warn'), '通道全正常时徽标不应带 .warn')
  assert.equal(textOf(chBadge), '5', '通道全正常时徽标应显示总数 5')
}
assert.ok(winKeyListeners.length >= 1, '有 window.addEventListener 时应绑定全局 keydown')

let prevented = false
winKeyListeners[0]({ ctrlKey: true, key: 'k', preventDefault: () => { prevented = true } })
await rerender()
assert.equal(prevented, true, 'Ctrl+K 应调用 preventDefault')
assert.equal(byCls(tree, 'fy-cmd-backdrop').length, 1, 'Ctrl+K 应打开命令舱')

// ⌘K 再次触发关闭
winKeyListeners[0]({ metaKey: true, key: 'K', preventDefault() {} })
await rerender()
assert.equal(byCls(tree, 'fy-cmd-backdrop').length, 0, '⌘K 应切换关闭命令舱')

unmountAll()
assert.equal(winKeyListeners.length, 0, '卸载后应彻底清理全部 window keydown 监听器')

console.log('client-workbench ✓  分类坞 / 草稿零丢失 / Ctrl+K 过滤跳转 / 向导联动 / 最小桩守卫全部通过')
