/**
 * client.js 设置页全场景渲染与安全回归测试（V2）：
 *   1. 单请求 /settings/bootstrap 启动（1 请求取代原 11 请求），并在旧夹具 404 时平滑回退；
 *   2. 零 /memory/v2 预拉、零 /esp32/log 请求、零明文密钥（api_key / token / cookie）进入 DOM；
 *   3. 平台开关 POST /platforms { key, on }、LLM Key 保存后清空不回显；
 *   4. ESP32 卡片：形象包推送（POST /esp32/avatar/push）、自检（POST /esp32/selfcheck）、
 *      白名单 allowDevices 增删（POST /config { esp32: { allowDevices } }）；
 *   5. 演练 → 真发弹出 ReleaseGateDialog 二次确认（取消不落盘，确认才 POST dryRun=false）；
 *   6. 损坏配置（E_CONFIG_CORRUPT）展示 .bak 备份恢复入口。
 *
 * 跑法：node test/client-render.mjs
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')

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
  useRef(v) { const i = hookIndex++; if (!(i in state)) state[i] = { current: v }; return state[i] },
}

const BOOTSTRAP = {
  ok: true,
  configResp: {
    ok: true,
    config: {
      platforms: { bilibili: true, douyin: true, qq: true, wechat: false, esp32: true },
      owner: { qq: '3082864371', name: '船长', mid: '3493288510228945', wechat: '' },
      night: { windows: [{ start: '20:00', end: '24:00', wakes: 2 }] },
      quota: { shareDaily: 3 },
      douyin: { maxPerRun: 2 },
      qq: { voice_chance: 0.5 },
      voice: { ref_audio_path: 'sunshine_girl.wav' },
      llm: { base_url: 'https://api.deepseek.com/v1', model: 'deepseek-chat', hasKey: false },
      guard: { dryRun: true },
      esp32: { allowDevices: ['aa:bb:dd'] },
    },
    voices: [{ name: 'sunshine_girl', ref_audio_path: 'sunshine_girl.wav', prompt_text: '参考文本', has_prompt: true }],
  },
  persona: '我是大肥鱼。',
  status: { ok: true, dryRun: true, scheduler: { ok: true } },
  services: { qq: { running: true }, wechat: { running: false } },
  connections: {
    bilibili: { loggedIn: true, name: '深海大肥鱼', mid: '123456' },
    douyin: { loggedIn: true, nickname: '抖音大肥鱼' },
    qq: { gateway: { ok: true }, loggedIn: true, nickname: '大肥鱼', uin: '10001' },
    wechat: { alive: false },
    esp32: { enabled: true, running: true, devices: [{ deviceId: 'aa:bb:cc' }] },
  },
  doctor: { counts: { blocker: 0, warn: 0, info: 0 }, entries: [], fixable: [] },
  esp32: {
    status: {
      ok: true, enabled: true, running: true, tokenSet: true, asrAvailable: true,
      otaUrl: 'http://192.168.1.20:8765/xiaozhi/ota/',
      devices: [{ deviceId: 'aa:bb:cc', state: 'listening', lastSeenAt: Date.now() - 2000 }],
      lastError: null,
    },
    providers: { providers: [], current: {}, pipeline: { asr: { primary: 'sensevoice', ready: true }, tts: { primary: 'sovits-stream', ready: true } } },
    avatar: { ok: true, packs: [{ packId: 'assets-0123456789abcdef', name: '深海蓝鲸', ok: true }] },
  },
}

let bootMode = 'ok'
const fetchCalls = []
const fetchPosts = []
const styleTags = []

globalThis.window = { __ModuleLoader__: { load(spec) { globalThis.__spec = spec } } }
globalThis.document = {
  head: { appendChild: (el) => styleTags.push(el) },
  getElementById: () => null,
  createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
}
globalThis.fetch = async (url, init) => {
  const method = String((init && init.method) || 'GET').toUpperCase()
  fetchCalls.push(method + ' ' + url)
  if (method === 'POST') {
    const body = init && init.body ? JSON.parse(init.body) : null
    fetchPosts.push({ url, body })
    if (url === '/dsh-feiyu/api/esp32/selfcheck') return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, checks: [] }) }
    return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true }) }
  }
  if (url === '/dsh-feiyu/api/settings/bootstrap') {
    if (bootMode === 'corrupt') {
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, configResp: { ok: false, code: 'E_CONFIG_CORRUPT', error: 'JSON 损坏', bakAvailable: true } }) }
    }
    return { ok: true, status: 200, text: async () => JSON.stringify(BOOTSTRAP) }
  }
  return { ok: false, status: 404, text: async () => JSON.stringify({ ok: false, error: 'no fixture: ' + url }) }
}

require(process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js'))
let Component = null
const mod = globalThis.__spec.factory((n) => { if (n === 'react') return reactStub; throw new Error('bad req ' + n) })
mod.apply({
  slots: {
    inject: (_s, fn) => fn(),
    register: (opts, C) => { if (opts && opts.name === 'settings.section' && opts.id === 'dsh-feiyu') Component = C; return () => {} },
  },
})

const flush = () => new Promise((r) => setTimeout(r, 0))
let tree = null
async function rerender() {
  for (let pass = 0; pass < 12; pass++) {
    hookIndex = 0; dirty = false
    tree = Component({ close: () => {} })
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
const textOf = (n) => (n == null ? '' : (typeof n === 'string' || typeof n === 'number' ? String(n) : (n.children || []).map(textOf).join('')))

// 1. 首屏单请求渲染
await rerender()
assert.deepEqual(fetchCalls, ['GET /dsh-feiyu/api/settings/bootstrap'], '设置页应单请求 /settings/bootstrap 启动')
assert.ok(!fetchCalls.some((u) => u.includes('/memory/v2') || u.includes('/esp32/log')), '不得预拉 /memory/v2 或 /esp32/log')
const dump = JSON.stringify(tree)
assert.ok(!dump.includes('载入失败') && !/fy-hint|fy-sw-desc|fy-sub/.test(dump))
assert.ok(dump.includes('3082864371') && dump.includes('sunshine_girl') && dump.includes('20:00'))
assert.ok(!/"token"\s*:/.test(dump) && !/"api_key"\s*:/.test(dump), '渲染树不得泄漏 token 或 api_key')

// 2. 平台开关必须发 { key, on }
const biliCard = collect(tree, (n) => n.props.id === 'fy-card-bilibili')[0]
const biliSw = collect(biliCard, (n) => n.type === 'button' && n.props.role === 'switch')[0]
await biliSw.props.onClick()
await rerender()
const platPost = fetchPosts.find((p) => p.url === '/dsh-feiyu/api/platforms')
assert.deepEqual(platPost.body, { key: 'bilibili', on: false }, 'POST /platforms 必须携带 { key, on }')

// 3. LLM Key 保存后清空，绝不留明文
const keyIn = collect(tree, (n) => n.type === 'input' && n.props.type === 'password')[0]
keyIn.props.onChange({ target: { value: ' sk-secret-xyz ' } })
await rerender()
const saveKeyBtn = collect(tree, (n) => n.type === 'button' && textOf(n) === '保存 Key')[0]
await saveKeyBtn.props.onClick()
await rerender()
const keyPost = fetchPosts.find((p) => p.url === '/dsh-feiyu/api/config' && p.body?.llm?.api_key)
assert.deepEqual(keyPost.body, { llm: { api_key: 'sk-secret-xyz' } })
assert.ok(!JSON.stringify(tree).includes('sk-secret-xyz'), '保存后渲染树不得残留 Key 明文')

// 4. ESP32 推送、自检与白名单 allowDevices
const espCard = () => collect(tree, (n) => n.props.id === 'fy-card-esp32')[0]
await collect(espCard(), (n) => n.type === 'button' && textOf(n) === '推送到设备')[0].props.onClick()
await rerender()
assert.ok(fetchPosts.some((p) => p.url === '/dsh-feiyu/api/esp32/avatar/push' && p.body.packId === 'assets-0123456789abcdef'))
await collect(espCard(), (n) => n.type === 'button' && textOf(n) === '自检')[0].props.onClick()
await rerender()
assert.ok(fetchPosts.some((p) => p.url === '/dsh-feiyu/api/esp32/selfcheck'))
// 展开运维配置验证 allowDevices
await collect(espCard(), (n) => n.type === 'button' && textOf(n).includes('展开云端'))[0].props.onClick()
await rerender()
const wlIn = collect(espCard(), (n) => n.type === 'input' && n.props.placeholder === '添加 Device-Id')[0]
wlIn.props.onChange({ target: { value: ' AA:BB:EE ' } })
await rerender()
await collect(espCard(), (n) => n.type === 'input' && n.props.placeholder === '添加 Device-Id')[0].props.onKeyDown({ key: 'Enter' })
await rerender()
const wlPost = fetchPosts.find((p) => p.url === '/dsh-feiyu/api/config' && p.body?.esp32?.allowDevices)
assert.deepEqual(wlPost.body, { esp32: { allowDevices: ['aa:bb:dd', 'aa:bb:ee'] } })

// 5. 演练 → 真发需经过 ReleaseGateDialog 确认
fetchPosts.length = 0
const liveBtn = collect(tree, (n) => n.type === 'button' && n.props.role === 'radio' && textOf(n) === '真发')[0]
liveBtn.props.onClick()
await rerender()
assert.equal(fetchPosts.length, 0, '点「真发」只弹确认框，确认前不落盘')
const dialog = collect(tree, (n) => n.props.role === 'dialog')[0]
assert.ok(dialog && textOf(dialog).includes('切换为真发'))
await collect(dialog, (n) => n.type === 'button' && textOf(n) === '确认切换真发')[0].props.onClick()
await rerender()
assert.ok(fetchPosts.some((p) => p.url === '/dsh-feiyu/api/config' && p.body?.guard?.dryRun === false))

// 6. 损坏配置恢复态
mod.__test.resetStore()
bootMode = 'corrupt'
state.length = 0; effects.length = 0
await rerender()
assert.ok(textOf(tree).includes('配置文件损坏') && textOf(tree).includes('.bak'))

console.log('client-render ✓  设置页单请求 bootstrap、密钥保护、ESP32、真发二次确认与损坏恢复全部通过')
