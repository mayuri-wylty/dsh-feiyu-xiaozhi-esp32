// 设置页 / DSH 面板「ESP32 云端 ASR/TTS」配置块契约测试（T8/T9；T02 起不再切源码文本）
//
// 两半：
//   · 纯函数（provInitForm / buildProviderTestBody / describeTestResult / describePipeline）—— 直接取 exports.__test 真跑；
//   · 页面行为 —— 用极小 hooks 运行时把 Esp32Providers 渲染出来，喂 providers 夹具 + 假 fetch，
//     断言它真的把表单渲染出来、密钥不回显、测试请求带 persist（auto 默认开）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const require = createRequire(import.meta.url)
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const clientPath = process.env.FEIYU_CLIENT_PATH || path.join(root, 'client.js')

// ── 极小 React（与 client-render.mjs 同风格）──────────────────────────────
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
  Fragment: Symbol.for('fragment'),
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
  useRef(v) { const i = hookIndex++; if (!(i in state)) state[i] = { current: v }; return state[i] },
}

// ── 环境桩 + 装载 client.js ───────────────────────────────────────────────
globalThis.window = { __ModuleLoader__: { load(spec) { globalThis.__spec = spec } } }
const styleTags = []
globalThis.document = {
  head: { appendChild: (el) => styleTags.push(el) },
  getElementById: () => null,
  createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
}
const fetches = []
let PROVIDERS = null
let TEST_RESULT = null
globalThis.fetch = async (url, init) => {
  const method = (init && init.method) || 'GET'
  const body = init && init.body ? JSON.parse(init.body) : null
  fetches.push({ url, method, body })
  let data = {}
  if (url === '/dsh-feiyu/api/esp32/providers') data = PROVIDERS
  else if (url === '/dsh-feiyu/api/esp32/providers/test') data = TEST_RESULT || { ok: true, ms: 10, persisted: false }
  else throw new Error('未预期的请求：' + method + ' ' + url)
  return { ok: true, status: 200, text: async () => JSON.stringify(data) }
}

require(clientPath)
const mod = globalThis.__spec.factory((n) => {
  if (n === 'react') return reactStub
  throw new Error('未预期的 require：' + n)
})
const T = mod.__test
const flush = () => new Promise((r) => setImmediate(r))

// ── 纯函数 ────────────────────────────────────────────────────────────────
const META = {
  id: 'volcengine',
  fields: [
    { key: 'apiKey', type: 'password', secret: true },
    { key: 'resourceId', type: 'string', default: 'seed-tts-2.0' },
    { key: 'speaker', type: 'string' },
    { key: 'speechRate', type: 'number', default: 0 },
  ],
}

test('密钥字段初始为空，非密字段取已存值，其次默认值', () => {
  const form = T.provInitForm(META, { apiKey: 'must-not-appear', speaker: 'zh_f', hasKey: true })
  assert.equal(form.apiKey, '')
  assert.equal(form.speaker, 'zh_f')
  assert.equal(form.resourceId, 'seed-tts-2.0')
  assert.equal(form.speechRate, '0')
})

test('测试 body：留空字段不带（密钥留空=保持不变），number 转数字，空白裁剪', () => {
  const body = T.buildProviderTestBody('tts', META, { apiKey: '', resourceId: ' seed-tts-1.0 ', speaker: '', speechRate: '10' }, true)
  assert.deepEqual(JSON.parse(JSON.stringify(body)), {
    kind: 'tts', id: 'volcengine', values: { resourceId: 'seed-tts-1.0', speechRate: 10 }, persist: true,
  })
  const withKey = T.buildProviderTestBody('tts', META, { apiKey: 'test-key' }, false)
  assert.equal(withKey.values.apiKey, 'test-key')
  assert.equal(withKey.persist, false)
})

test('测试结果文案：成功含延迟/首包/主备，失败含错误', () => {
  assert.match(T.describeTestResult({ ok: true, ms: 321, ttsFirstMs: 180, persisted: true, primary: 'volcengine', fallback: 'sovits-stream' }),
    /321ms.*首包 180ms.*已启用为主.*volcengine.*sovits-stream/)
  assert.match(T.describeTestResult({ ok: true, ms: 50 }), /^连接成功 · 50ms$/)
  assert.match(T.describeTestResult({ ok: false, error: '鉴权失败' }), /测试失败：鉴权失败/)
  assert.match(T.describeTestResult(null), /测试失败/)
})

test('管线状态：展示实际生效 provider 与降级原因', () => {
  assert.deepEqual({ ...T.describePipeline(null) }, { text: '—', warn: '' })
  const d = T.describePipeline({
    asr: { primary: 'openai-compatible', fallback: 'sensevoice', ready: false, error: 'x' },
    tts: { primary: 'volcengine', fallback: 'sovits-stream', ready: true },
    degraded: true, reason: 'ASR 云端不可用',
  })
  assert.match(d.text, /ASR openai-compatible（兜底 sensevoice） ✗/)
  assert.match(d.text, /TTS volcengine（兜底 sovits-stream）/)
  assert.equal(d.warn, '已降级：ASR 云端不可用')
  assert.equal(T.describePipeline({ asr: { primary: 'a', ready: true }, degraded: false }).warn, '')
})

// ── 页面行为：Esp32Providers ───────────────────────────────────────────────
const F = (key, label, type, extra = {}) => ({ key, label, type, required: false, secret: type === 'password', ...extra })
const FIXTURE = {
  ok: true,
  providers: [
    { kind: 'asr', id: 'sensevoice', label: '本地 SenseVoice', configKey: 'sensevoice', local: true, testable: false, fields: [], presets: [] },
    { kind: 'asr', id: 'openai-compatible', label: 'OpenAI 兼容云 ASR', configKey: 'openai', local: false, testable: true,
      fields: [F('baseUrl', 'Base URL', 'string'), F('apiKey', 'API Key', 'password', { required: true }), F('model', '模型', 'string')],
      presets: [{ id: 'groq', label: 'Groq', values: { baseUrl: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3-turbo' } }] },
    { kind: 'tts', id: 'sovits-stream', label: '本地 GPT-SoVITS（流式）', configKey: 'sovits-stream', local: true, testable: false, fields: [], presets: [] },
    { kind: 'tts', id: 'volcengine', label: '火山豆包语音 TTS（流式）', configKey: 'volcengine', local: false, testable: true,
      fields: [F('apiKey', 'API Key', 'password', { required: true }), F('speaker', '音色', 'string', { hint: '2.0/1.0 音色需与资源 ID 匹配' })], presets: [] },
  ],
  current: {
    asr: { primary: 'sensevoice', fallback: '', values: { openai: { baseUrl: 'https://x/v1', model: 'm', hasKey: true } } },
    tts: { primary: 'sovits-stream', fallback: '', values: { volcengine: { speaker: 'zh_female', hasKey: false } } },
  },
  pipeline: { asr: { primary: 'openai-compatible', fallback: 'sensevoice', ready: false, error: 'boom' }, tts: { primary: 'volcengine', ready: true }, degraded: true, reason: 'ASR 云端不可用' },
}

const collect = (node, pred, acc = []) => {
  if (!node || typeof node !== 'object') return acc
  if (node.props && pred(node)) acc.push(node)
  for (const c of node.children || []) collect(c, pred, acc)
  return acc
}
const texts = (node, acc = []) => {
  if (node == null || node === false) return acc
  if (typeof node === 'string' || typeof node === 'number') { acc.push(String(node)); return acc }
  for (const c of node.children || []) texts(c, acc)
  return acc
}

async function renderProviders() {
  PROVIDERS = FIXTURE
  state.length = 0
  effects.length = 0
  let tree = null
  for (let pass = 0; pass < 12; pass++) {
    hookIndex = 0
    dirty = false
    tree = createElement(T.Esp32Providers, { onChanged() {} })
    await flush()
    await flush()
    if (!dirty) break
  }
  return tree
}

test('Esp32Providers：按 /esp32/providers 渲染 ASR/TTS 两段表单', async () => {
  fetches.length = 0
  const tree = await renderProviders()
  assert.deepEqual(fetches.map((f) => f.method + ' ' + f.url), ['GET /dsh-feiyu/api/esp32/providers'],
    '首次挂载只读一次 provider 元数据')
  const text = texts(tree).join('')
  for (const must of ['语音识别（ASR）', '语音合成（TTS）', '测试连接', '仅保存', 'Groq', '已降级：ASR 云端不可用']) {
    assert.ok(text.includes(must), 'providers 块缺少：' + must)
  }
  // 已存值、字段提示、按钮说明都挂在属性上（placeholder/title/value），不是正文
  const values = collect(tree, (n) => n.type === 'input').map((n) => n.props.value)
  assert.ok(values.includes('https://x/v1'), 'ASR 已存 baseUrl 应回填')
  assert.equal(collect(tree, (n) => n.props.title === '2.0/1.0 音色需与资源 ID 匹配').length, 1, '音色字段应带 tooltip')
  const testBtns = collect(tree, (n) => n.type === 'button' && (n.children || []).join('') === '测试连接')
  assert.equal(testBtns.length, 2)
  for (const b of testBtns) assert.equal(b.props.title, '通过后自动启用为主', '测试按钮须说明会改主选')
})

test('不回显密钥：secret 输入初始值恒为空串，已有密钥只以占位文案提示', async () => {
  const tree = await renderProviders()
  const secretInputs = collect(tree, (n) => n.type === 'input' && n.props.type === 'password')
  assert.ok(secretInputs.length >= 2, 'ASR/TTS 都应有密钥输入')
  for (const n of secretInputs) assert.equal(n.props.value, '', '密钥输入框不得带入已存值')
  const withKey = secretInputs.find((n) => n.props.placeholder === '已保存，留空保持不变')
  assert.ok(withKey, 'hasKey=true 时用「已保存，留空保持不变」提示，而不是回显明文')
  assert.ok(!JSON.stringify(tree).includes('must-not-appear'), '渲染树不得出现密钥明文')
})

test('测试连接默认带 persist（auto 默认开），并走 POST /esp32/providers/test', async () => {
  fetches.length = 0
  const tree = await renderProviders()
  const btn = collect(tree, (n) => n.type === 'button' && (n.children || []).join('') === '测试连接')
  assert.equal(btn.length, 2, 'ASR/TTS 各一个「测试连接」')
  await btn[1].props.onClick()   // TTS = volcengine
  await flush()
  await flush()
  const post = fetches.find((f) => f.method === 'POST')
  assert.ok(post, '应发出测试请求')
  assert.equal(post.url, '/dsh-feiyu/api/esp32/providers/test')
  assert.equal(post.body.kind, 'tts')
  assert.equal(post.body.id, 'volcengine')
  assert.equal(post.body.persist, true, '测试通过后自动设为主用（auto 默认开）')
  assert.ok(!('apiKey' in post.body.values), '密钥留空时不随请求发送（保持不变）')
})
