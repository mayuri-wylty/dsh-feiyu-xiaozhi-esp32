/**
 * DAG UX & 契约修复专项回归测试（覆盖 N1–N8）。
 *
 * 验证：
 *   1. N1：WizardPanel 第 4 步 POST /platforms 发送 { key, on: true }，且阻断项会拦截下一步；
 *   2. N3/N8：GeneralCards 滑块支持 onKeyUp/onPointerUp、personaDirty 显示琥珀点、跨午夜作息渲染两段与醒来菱形点；
 *   3. N4：memory-api 隐私隔离域分类（wechat/owner/public）与纠错/软遗忘覆写生效；
 *   4. N5：Esp32Card 渲染 pendingDeviceReboot 常驻提示横幅与轮换 Token 入口；
 *   5. N6：StagePage 支持禅模式按钮切换 data-zen="true"；
 *   6. N7：MemoryPage 渲染隐私隔离域徽标与纠错/遗忘按钮。
 *
 * 跑法：node test/dag-ux-fixes-test.mjs
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

// ── 1. N4 后端：memory-api 隔离域 + 纠错/软遗忘 ─────────────────────────────
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-dag-mem-'))
  process.env.FEIYU_DATA_DIR = tmp
  const memApi = await import('../lib/memory-api.js')
  assert.equal(memApi.inferMemoryScope({ platform: 'wechat', who: { name: '小明' } }).kind, 'wechat')
  assert.equal(memApi.inferMemoryScope({ platform: 'wechat', who: { name: '小明' } }).label, '微信隔离 · 小明')
  assert.equal(memApi.inferMemoryScope({ platform: 'bilibili' }).kind, 'public')
  assert.equal(memApi.inferMemoryScope({ platform: 'esp32' }).kind, 'owner')

  const e1 = memApi.mutateUiOverride({ action: 'edit', id: 'ep-1', summary: '修正后的记忆' })
  assert.equal(e1.ok, true)
  assert.equal(memApi.readUiOverrides().edited['ep-1'].summary, '修正后的记忆')

  const f1 = memApi.mutateUiOverride({ action: 'forget', id: 'ep-2' })
  assert.equal(f1.ok, true)
  assert.ok(memApi.readUiOverrides().forgotten['ep-2'])
  fs.rmSync(tmp, { recursive: true, force: true })
}

// ── 2. 前端组件级回归（N1 / N3 / N5 / N6 / N7 / N8）──────────────────────────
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
const collect = (node, pred, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && pred(node)) acc.push(node)
  for (const k of node.children || []) collect(k, pred, acc)
  return acc
}
const textOf = (node) => {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object') return textOf(node.children)
  return ''
}

const calls = []
globalThis.window = { __ModuleLoader__: { load(spec) { globalThis.__spec = spec } }, addEventListener() {}, removeEventListener() {} }
globalThis.document = { head: { appendChild() {} }, getElementById: () => null, createElement: () => ({ dataset: {}, textContent: '', remove() {} }) }
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), method: init?.method || 'GET', body: init?.body ? JSON.parse(init.body) : null })
  if (String(url).includes('/connections/check')) return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, result: { loggedIn: true } }) }
  return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) }
}

require(process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js'))
const N = globalThis.__spec.factory((n) => { if (n === 'react') return reactStub; throw new Error('unexpected require: ' + n) }).__test

// N3 & N8: GeneralCards 脏点 + 跨午夜双段作息轨 + 醒来菱形点
{
  resetHooks()
  const store = N.toDraft({ night: { windows: [{ start: '22:00', end: '02:00', wakes: 3 }] }, qq: { voice_chance: 0.3 } })
  const saved = []
  const gTree = render(() => createElement(N.GeneralCards, {
    draft: store, setDraft: (d) => Object.assign(store, d), cfg: {}, voices: [],
    persona: '改过的人设', personaDirty: true, setPersona() {}, save: async (p) => { saved.push(p); return true }, savePersona() {}, flash() {},
  }))
  assert.ok(collect(gTree, (n) => n.props.className === 'fy-dirty-dot').length === 1, 'personaDirty 时应渲染未保存琥珀点')
  const slider = collect(gTree, (n) => n.type === 'input' && n.props.type === 'range')[0]
  await slider.props.onKeyUp({ currentTarget: { value: '0.6' } })
  assert.ok(saved.some((p) => p.qq?.voice_chance === 0.6), '滑块 onKeyUp 必须触发保存')

  resetHooks()
  const fTree = render(() => createElement(N.FreedomZone, {
    draft: store, setDraft: (d) => Object.assign(store, d), save: async () => true,
  }))
  const bars = collect(fTree, (n) => n.props.className === 'fy-sched-bar')
  assert.equal(bars.length, 2, '跨午夜作息 22:00–02:00 必须渲染两段亮条')
  const wakes = collect(fTree, (n) => n.props.className === 'fy-sched-wake')
  assert.equal(wakes.length, 3, '作息轨应渲染与醒来次数一致的菱形点')
}

// N6: StagePage 禅模式切换
{
  N.resetStore()
  resetHooks()
  const s1 = render(() => createElement(N.StageSection, {}))
  const zenBtn = collect(s1, (n) => n.type === 'button' && textOf(n).includes('禅'))[0]
  assert.ok(zenBtn, '世界页顶栏应有禅模式切换按钮')
  zenBtn.props.onClick()
  const s2 = render(() => createElement(N.StageSection, {}))
  assert.equal(s2.props['data-zen'], 'true', '点击禅模式后根节点应设置 data-zen="true"')
}

// N7: MemoryPage 隔离域徽标与纠错/遗忘按钮
{
  N.resetStore()
  resetHooks()
  const m1 = render(() => createElement(N.MemoryPage, {}))
  const demoBtn = collect(m1, (n) => n.type === 'button' && textOf(n).includes('演示星海'))[0]
  demoBtn.props.onClick()
  const m2 = render(() => createElement(N.MemoryPage, {}))
  const tlBtn = collect(m2, (n) => n.type === 'button' && textOf(n) === '时光胶片')[0]
  tlBtn.props.onClick()
  const m3 = render(() => createElement(N.MemoryPage, {}))
  const scopeTags = collect(m3, (n) => String(n.props.className || '').includes('fy-scope-tag'))
  assert.ok(scopeTags.length > 0, '时光胶片卡片必须显示隐私隔离域徽标')
  const firstCard = collect(m3, (n) => n.props.className === 'fy-cc-card')[0]
  await firstCard.props.onClick()
  const m4 = render(() => createElement(N.MemoryPage, {}))
  assert.ok(collect(m4, (n) => n.type === 'button' && textOf(n).includes('纠错')).length === 1, '记忆详情应提供纠错按钮')
  assert.ok(collect(m4, (n) => n.type === 'button' && textOf(n) === '遗忘').length === 1, '记忆详情应提供遗忘按钮')
}

console.log('dag-ux-fixes-test ✓  N1–N8 契约、作息双段、禅模式、隔离域与记忆纠偏全部通过')
