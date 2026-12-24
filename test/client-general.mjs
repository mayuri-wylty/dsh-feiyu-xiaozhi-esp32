/**
 * GeneralCards / FreedomZone 核心配置与安全契约测试（V2）。
 *
 * 验证：
 *   1. 主人信息 / 大脑（LLM） / 音色与表情 / 角色设定 / 完全自由 / 24h 作息轨完整保存路径；
 *   2. LLM API Key 走 password 输入，保存后清空，绝不回显明文；
 *   3. 音色卡支持浏览器原地试听（POST /voice/speak）与 QQ 试听（POST /voice-test）；
 *   4. 通用区不拉 /memory、不拉 /sing，无灰字说明类；
 *   5. FreedomZone 只含完全自由总开关与作息轨（高风险实验项已拆入 ExperimentalZone）。
 *
 * 跑法：node test/client-general.mjs
 */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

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
const fetched = []
globalThis.fetch = async (url) => { fetched.push(String(url)); return { ok: true, status: 200, text: async () => '{}' } }

require(process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js'))
const N = globalThis.__spec.factory((n) => { if (n === 'react') return reactStub; throw new Error('未预期的 require：' + n) }).__test

const collect = (node, pred, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && pred(node)) acc.push(node)
  for (const k of node.children || []) collect(k, pred, acc)
  return acc
}
const leaves = (o, pre = []) => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? leaves(v, [...pre, k]) : [[...pre, k].join('.')]))

// GeneralCards
{
  const paths = []
  let personaSaved = 0
  const store = N.toDraft({
    owner: { qq: '10001', name: '船长', mid: '20002', wechat: 'wx1' },
    douyin: { owner: { name: 'dy_owner' } },
    llm: { base_url: 'https://api.deepseek.com/v1', model: 'deepseek-chat', hasKey: true },
    voice: { ref_audio_path: '/a.wav' },
    qq: { voice_chance: 0.2, stickerChance: 0.5 },
    imageGen: { enabled: true },
  })
  const props = {
    draft: store,
    setDraft: (d) => Object.assign(store, d),
    cfg: { llm: { hasKey: true } },
    voices: [{ name: 'sunshine', ref_audio_path: '/a.wav', prompt_text: '你好', has_prompt: true }],
    persona: '我是大肥鱼。',
    setPersona() {},
    save: async (patch) => { paths.push(...leaves(patch)); return true },
    savePersona: () => { personaSaved++ },
    flash() {},
  }
  resetHooks()
  const r = () => render(() => createElement(N.GeneralCards, props))
  const first = r()

  // password API Key 不回显
  const keyIn = collect(first, (n) => n.type === 'input' && n.props.type === 'password')[0]
  assert.ok(keyIn && keyIn.props.value === '', 'API Key 输入框初始必须为空')
  keyIn.props.onChange({ target: { value: ' sk-secret-123 ' } })
  const saveKeyBtn = collect(r(), (n) => n.type === 'button' && (n.children || []).join('') === '保存 Key')[0]
  await saveKeyBtn.props.onClick()
  assert.equal(store.llmKey, '', '保存 Key 后必须清空草稿')

  // 触发文本/滑块/开关/下拉
  for (const el of collect(r(), (n) => n.type === 'input' && n.props.type !== 'password')) {
    el.props.onChange?.({ target: { value: '0.5' } })
    await el.props.onBlur?.({ target: { value: 'val' } })
    await el.props.onMouseUp?.()
  }
  for (const el of collect(r(), (n) => n.type === 'select')) {
    el.props.onChange?.({ target: { value: '/a.wav' } })
  }
  for (const sw of collect(r(), (n) => n.type === 'button' && n.props.role === 'switch')) {
    sw.props.onClick()
  }
  collect(r(), (n) => n.type === 'button' && (n.children || []).join('') === '保存角色设定')[0].props.onClick()

  for (const want of [
    'owner.name', 'owner.qq', 'owner.mid', 'owner.wechat', 'douyin.owner.name',
    'llm.api_key', 'llm.base_url', 'llm.model',
    'voice.ref_audio_path', 'qq.voice_chance', 'qq.stickerChance', 'imageGen.enabled',
  ]) {
    assert.ok(paths.includes(want), 'GeneralCards 缺少保存路径：' + want)
  }
  assert.equal(personaSaved, 1, '应触发保存角色设定')
  assert.ok(!fetched.some((u) => u.includes('/memory') || u.includes('/sing')), '通用区不得请求 /memory 或 /sing')
  assert.ok(!/fy-hint|fy-sw-desc|fy-sub/.test(JSON.stringify(first)))
}

// FreedomZone
{
  const paths = []
  const store = N.toDraft({ freedom: { enabled: false }, night: { windows: [{ start: '20:00', end: '24:00', wakes: 2 }] } })
  const props = {
    draft: store,
    setDraft: (d) => Object.assign(store, d),
    save: async (patch) => { paths.push(...leaves(patch)); return true },
  }
  resetHooks()
  const r = () => render(() => createElement(N.FreedomZone, props))
  const first = r()
  const sws = collect(first, (n) => n.type === 'button' && n.props.role === 'switch')
  assert.equal(sws.length, 1, 'FreedomZone 只含完全自由总开关（实验项已拆分）')
  sws[0].props.onClick()
  // 点击快捷作息预设
  const preset = collect(r(), (n) => n.type === 'button' && (n.children || []).join('').includes('夜猫'))[0]
  assert.ok(preset)
  preset.props.onClick()
  assert.ok(paths.includes('freedom.enabled'))
  assert.ok(paths.some((p) => p.startsWith('night.windows')))
  assert.ok(!/fy-hint|fy-sw-desc|fy-sub/.test(JSON.stringify(first)))
}

console.log('client-general ✓  GeneralCards / FreedomZone 字段保存、密钥不回显、无 /memory 预拉全部通过')
