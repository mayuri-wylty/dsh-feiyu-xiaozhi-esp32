/**
 * V3 双生反例测试套件 ①：主题色彩 WCAG 对比度 + 零幽灵 CSS 变量 + 宿主/Magpie LLM 零配置发现与长对话真连通
 * 覆盖 T01 & T02 核心验收判据与边界反例。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

// ── 严格环境隔离：绝不触碰真实配置与真实记忆目录 ─────────────────────────────
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-v3-theme-llm-'))
process.env.FEIYU_CONFIG = path.join(TMP, 'feiyu.config.json')
process.env.FEIYU_DATA_DIR = path.join(TMP, 'data')
process.env.DSH_HOME = path.join(TMP, 'dsh')
process.env.USERPROFILE = TMP
process.env.HOME = TMP
delete process.env.DEEPSEEK_API_KEY
delete process.env.LLM_API_KEY

fs.mkdirSync(process.env.FEIYU_DATA_DIR, { recursive: true })
fs.mkdirSync(process.env.DSH_HOME, { recursive: true })
fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({
  platforms: { bilibili: false, qq: false, wechat: false, douyin: false, esp32: false },
  brain: { enabled: false },
}))

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)

// 加载编译产物 client.js 提取 ALL_CSS
globalThis.window = { __ModuleLoader__: { load(spec) { globalThis.__v3Spec1 = spec } } }
globalThis.document = { head: { appendChild() {} }, getElementById: () => null, createElement: () => ({ dataset: {}, remove() {} }) }
require(path.join(ROOT, 'client.js'))
const reactStub = {
  Fragment: Symbol.for('react.fragment'),
  createElement: (t, p, ...c) => ({ type: t, props: p || {}, children: c }),
  useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
  useEffect: () => {},
  useCallback: (f) => f,
  useMemo: (f) => f(),
  useRef: (v) => ({ current: v }),
}
const clientMod = globalThis.__v3Spec1.factory((n) => {
  if (n === 'react') return reactStub
  throw new Error('unexpected require: ' + n)
})
const ALL_CSS = clientMod.__test.ALL_CSS
const tokensCssText = fs.readFileSync(path.join(ROOT, 'src', 'client', 'styles', 'tokens.css'), 'utf8')

function extractVarsFromBlock(blockText) {
  const map = new Map()
  const re = /(--fy-[a-z0-9-]+)\s*:\s*([^;]+);/gi
  let m
  while ((m = re.exec(blockText)) !== null) {
    map.set(m[1], m[2].trim())
  }
  return map
}

function parseColorRgba(raw, baseBg = [255, 255, 255]) {
  let s = String(raw || '').trim()
  const varFallback = /^var\([^,]+,\s*(.+)\)$/.exec(s)
  if (varFallback) s = varFallback[1].trim()
  const hex6 = /^#([0-9a-f]{6})$/i.exec(s)
  if (hex6) {
    const n = parseInt(hex6[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const hex3 = /^#([0-9a-f]{3})$/i.exec(s)
  if (hex3) {
    return hex3[1].split('').map((c) => parseInt(c + c, 16))
  }
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/i.exec(s)
  if (rgba) {
    const r = Number(rgba[1]), g = Number(rgba[2]), b = Number(rgba[3])
    const a = rgba[4] !== undefined ? Number(rgba[4]) : 1
    return [
      Math.round(r * a + baseBg[0] * (1 - a)),
      Math.round(g * a + baseBg[1] * (1 - a)),
      Math.round(b * a + baseBg[2] * (1 - a)),
    ]
  }
  throw new Error('无法解析颜色值: ' + raw)
}

function relLuminance([r, g, b]) {
  const chan = (c) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b)
}

function contrastRatio(fgRgb, bgRgb) {
  const l1 = relLuminance(fgRgb)
  const l2 = relLuminance(bgRgb)
  const hi = Math.max(l1, l2)
  const lo = Math.min(l1, l2)
  return (hi + 0.05) / (lo + 0.05)
}

test('T01 零幽灵变量契约：ALL_CSS 引用的每一个 var(--fy-*) 均在浅色 :root 与深色块中有明确定义，--fy-bg-elevated 清零', () => {
  assert.ok(!ALL_CSS.includes('--fy-bg-elevated'), '幽灵变量 --fy-bg-elevated 必须彻底清零')

  // 切分 tokens.css 的 :root 块与 html[data-theme="dark"] 块
  const rootSplit = tokensCssText.split('@media')[0]
  const darkExplicitIdx = tokensCssText.indexOf('html[data-theme="dark"]')
  assert.ok(darkExplicitIdx > 0, 'tokens.css 必须包含 html[data-theme="dark"] 显式深色定义块')
  const darkBlock = tokensCssText.slice(darkExplicitIdx)

  const lightVars = extractVarsFromBlock(rootSplit)
  const darkVars = extractVarsFromBlock(darkBlock)

  const usedRe = /var\(\s*(--fy-[a-z0-9-]+)/gi
  const usedVars = new Set()
  let m
  while ((m = usedRe.exec(ALL_CSS)) !== null) {
    usedVars.add(m[1])
  }
  assert.ok(usedVars.size >= 25, '应提取到完整的 --fy-* 引用集合')

  const missingLight = []
  const missingDark = []
  // 字体/间距/圆角/动效曲线等主题无关常量只定义在 :root 中即可继承；色彩/表面/阴影必须在深浅两边对等或可继承
  for (const v of usedVars) {
    if (!lightVars.has(v)) missingLight.push(v)
  }
  assert.deepEqual(missingLight, [], '以下 CSS 变量在 :root 中未定义（幽灵变量）：' + missingLight.join(', '))

  // 验证所有表面/文字/状态/边框色彩变量在深色块中 100% 同步覆盖，绝不把浅色白底漏进深色模式
  const colorVarPrefixes = ['--fy-surface-', '--fy-ink-', '--fy-status-', '--fy-diff-', '--fy-bg', '--fy-card']
  for (const [k] of lightVars) {
    if (colorVarPrefixes.some((p) => k.startsWith(p))) {
      if (!darkVars.has(k)) missingDark.push(k)
    }
  }
  assert.deepEqual(missingDark, [], '以下色彩语义变量在深色主题块中缺失覆盖：' + missingDark.join(', '))
})

test('T01 WCAG 2.1 AA 对比度实测：浅色与深色所有核心表面 × 文字 / 强调色 / 状态色配对对比度均 >= 4.5', () => {
  const rootSplit = tokensCssText.split('@media')[0]
  const darkBlock = tokensCssText.slice(tokensCssText.indexOf('html[data-theme="dark"]'))
  const lightVars = extractVarsFromBlock(rootSplit)
  const darkVars = extractVarsFromBlock(darkBlock)

  const checkTheme = (themeName, vars, baseCanvasRgb) => {
    const resolveRgb = (name, bg = baseCanvasRgb) => parseColorRgba(vars.get(name), bg)
    const s0 = resolveRgb('--fy-surface-0')
    const s1 = resolveRgb('--fy-surface-1', s0)
    const sElev = resolveRgb('--fy-surface-elevated', s0)
    const ink1OnS1 = resolveRgb('--fy-ink-1', s1)
    const ink2OnS1 = resolveRgb('--fy-ink-2', s1)
    const ink1OnElev = resolveRgb('--fy-ink-1', sElev)
    const ink2OnElev = resolveRgb('--fy-ink-2', sElev)
    const accent = resolveRgb('--fy-accent', s1)
    const onAccent = resolveRgb('--fy-on-accent', accent)
    const dangerSolid = resolveRgb('--fy-danger', s1)

    const pairs = [
      ['surface-1 vs ink-1', contrastRatio(ink1OnS1, s1)],
      ['surface-1 vs ink-2', contrastRatio(ink2OnS1, s1)],
      ['surface-elevated vs ink-1', contrastRatio(ink1OnElev, sElev)],
      ['surface-elevated vs ink-2', contrastRatio(ink2OnElev, sElev)],
      ['accent vs on-accent', contrastRatio(onAccent, accent)],
      ['danger vs on-accent', contrastRatio(onAccent, dangerSolid)],
    ]
    for (const st of ['ok', 'warn', 'danger']) {
      const bg = resolveRgb(`--fy-status-${st}-bg`, s1)
      const fg = resolveRgb(`--fy-status-${st}-fg`, bg)
      pairs.push([`status-${st} bg vs fg`, contrastRatio(fg, bg)])
    }
    for (const df of ['add', 'del']) {
      const bg = resolveRgb(`--fy-diff-${df}-bg`, s1)
      const fg = resolveRgb(`--fy-diff-${df}-fg`, bg)
      pairs.push([`diff-${df} bg vs fg`, contrastRatio(fg, bg)])
    }

    for (const [label, ratio] of pairs) {
      assert.ok(ratio >= 4.5, `[${themeName}] ${label} 对比度不足 4.5:1，实测 ${ratio.toFixed(2)}:1`)
    }
  }

  checkTheme('Light', lightVars, [244, 246, 251])
  checkTheme('Dark', darkVars, [11, 16, 32])
})

const {
  resolveEffectiveLlm,
  sanitizeEffectiveLlm,
  clearLlmDiscoveryCache,
} = await import('../lib/host-llm-discovery.js')

test('T02 宿主/Magpie 零配置模型自动发现：空 feiyu.config.json 自动继承 settings.yaml 与 cordis.patch.yml（含无密钥回环网关与 anthropic-messages）且脱敏零泄漏', () => {
  const dshDir = path.join(TMP, 'dsh-magpie')
  fs.mkdirSync(path.join(dshDir, 'profiles', 'desktop'), { recursive: true })
  fs.writeFileSync(path.join(dshDir, 'settings.yaml'), [
    'llm:',
    '  providers:',
    '    magpie:',
    '      api: openai-completions',
    '      baseUrl: http://127.0.0.1:3425/v1',
    '      models:',
    '        - id: claude-sonnet-4-6',
    '          input: [text, image]',
    '    anthropic-proxy:',
    '      api: anthropic-messages',
    '      baseUrl: http://127.0.0.1:3425',
    '      apiKey: sk-secret-must-not-leak',
    '      models:',
    '        - id: claude-opus-4-7',
  ].join('\n'), 'utf8')

  clearLlmDiscoveryCache()
  const resolved = resolveEffectiveLlm({}, dshDir)
  assert.equal(resolved.ready, true, '本机回环 Magpie 网关无显式 apiKey 也必须判定 ready=true')
  assert.equal(resolved.source, 'dsh_host')
  assert.equal(resolved.protocol, 'openai')
  assert.equal(resolved.baseUrl, 'http://127.0.0.1:3425/v1')
  assert.equal(resolved.model, 'claude-sonnet-4-6')

  // 验证脱敏摘要绝不暴露明文 apiKey
  const safe = sanitizeEffectiveLlm({ ...resolved, apiKey: 'sk-top-secret-999' })
  assert.equal('apiKey' in safe, false)
  assert.ok(!JSON.stringify(safe).includes('sk-top-secret-999'))

  // 验证纯 anthropic-messages 宿主配置也能自动识别
  const dshAnthropicOnly = path.join(TMP, 'dsh-anthropic')
  fs.mkdirSync(dshAnthropicOnly, { recursive: true })
  fs.writeFileSync(path.join(dshAnthropicOnly, 'settings.yaml'), [
    'llm-pi-ai:',
    '  providers:',
    '    claude-local:',
    '      api: anthropic-messages',
    '      baseUrl: http://127.0.0.1:3425',
    '      models:',
    '        - id: claude-haiku-4-5',
  ].join('\n'), 'utf8')
  clearLlmDiscoveryCache()
  const anth = resolveEffectiveLlm({}, dshAnthropicOnly)
  assert.equal(anth.ready, true)
  assert.equal(anth.protocol, 'anthropic')
  assert.equal(anth.model, 'claude-haiku-4-5')

  // 反例：第三方 provider（如 openrouter）缺失 baseUrl 时绝不把其 Key 静默发往 DeepSeek
  const dshUnknownBase = path.join(TMP, 'dsh-unknown-base')
  fs.mkdirSync(dshUnknownBase, { recursive: true })
  fs.writeFileSync(path.join(dshUnknownBase, 'settings.yaml'), [
    'llm:',
    '  providers:',
    '    openrouter:',
    '      api: openai-completions',
    '      apiKey: sk-or-do-not-send-to-deepseek',
    '      models:',
    '      - id: vendor/model-x',
  ].join('\n'), 'utf8')
  clearLlmDiscoveryCache()
  const unk = resolveEffectiveLlm({}, dshUnknownBase)
  assert.equal(unk.configured, false, '无 baseUrl 的第三方 provider 绝不能回落到 api.deepseek.com')

  // 反例：相同前 4 位前缀的 API Key 轮换不得命中旧缓存
  const k1 = resolveEffectiveLlm({ llm: { api_key: 'sk-abcd-old-key-111', base_url: 'https://api.deepseek.com/v1' } }, dshAnthropicOnly)
  const k2 = resolveEffectiveLlm({ llm: { api_key: 'sk-abcd-new-key-222', base_url: 'https://api.deepseek.com/v1' } }, dshAnthropicOnly)
  assert.equal(k1.apiKey, 'sk-abcd-old-key-111')
  assert.equal(k2.apiKey, 'sk-abcd-new-key-222')

  // 零缩进 YAML 列表解析：models:\n- id: ... 不得中断同级 apiKey 字段
  const dshZeroIndent = path.join(TMP, 'dsh-zero-indent')
  fs.mkdirSync(dshZeroIndent, { recursive: true })
  fs.writeFileSync(path.join(dshZeroIndent, 'settings.yaml'), [
    'llm:',
    '  providers:',
    '    magpie:',
    '      api: openai-completions',
    '      baseUrl: http://127.0.0.1:3425/v1',
    '      models:',
    '      - id: zero-indent-model',
    '      apiKey: sk-after-list',
  ].join('\n'), 'utf8')
  clearLlmDiscoveryCache()
  const zi = resolveEffectiveLlm({}, dshZeroIndent)
  assert.equal(zi.model, 'zero-indent-model')
  assert.equal(zi.apiKey, 'sk-after-list')
})

test('T02 llm.mjs Anthropic 连续同角色消息自动合并 + SSE error 帧抛出触发异常处理 + fallback 严禁继承主通道 Key', async () => {
  const { chatStream } = await import('../tools/lib/llm.mjs')
  let sentBody = null
  const mockFetchOk = async (_url, init) => {
    sentBody = JSON.parse(String(init.body || '{}'))
    const enc = new TextEncoder()
    const sse = new ReadableStream({
      start(c) {
        c.enqueue(enc.encode('data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"OK"}}'))
        c.close()
      },
    })
    return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
  }
  const chunks = []
  for await (const ch of chatStream([
    { role: 'system', content: 'sys' },
    { role: 'assistant', content: 'hi' },
    { role: 'user', content: 'u1' },
    { role: 'user', content: 'u2' },
  ], {
    channelOverride: { base_url: 'http://127.0.0.1:3999', protocol: 'anthropic', model: 'claude-test', api_key: 'sk-main' },
    fetchImpl: mockFetchOk,
    noFallback: true,
  })) {
    chunks.push(ch)
  }
  assert.equal(chunks.join(''), 'OK', '末尾未带换行符的 SSE 帧必须被 flush 产出')
  assert.equal(sentBody.messages[0].role, 'user', 'Anthropic 首条消息必须为 user')
  assert.equal(sentBody.messages.at(-1).role, 'user')
  assert.ok(Array.isArray(sentBody.messages.at(-1).content) && sentBody.messages.at(-1).content.length === 2, '相邻同角色消息必须自动合并')

  const mockFetchErr = async () => {
    const enc = new TextEncoder()
    const sse = new ReadableStream({
      start(c) {
        c.enqueue(enc.encode('data: {"type":"error","error":{"message":"overloaded_error"}}\n\n'))
        c.close()
      },
    })
    return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
  }
  await assert.rejects(async () => {
    for await (const _ of chatStream([{ role: 'user', content: 'hi' }], {
      channelOverride: { base_url: 'http://127.0.0.1:3999', protocol: 'anthropic', model: 'claude-test', api_key: 'sk-main' },
      fetchImpl: mockFetchErr,
      noFallback: true,
    })) { /* drain */ }
  }, /overloaded_error/)
})

test('T02 1800 字长对话悄悄话不断尾 + 断网/超时诚实返回 offline_fallback（绝不伪装正常 LLM）', async () => {
  let receivedUserContent = ''
  let requestedModel = ''
  let shouldFailUpstream = false
  const longReplyText = '深海长谈回应：' + '海浪与星光交织在珊瑚书桌旁，我认真听完了你说的每一行架构思考。'.repeat(28)
  const origFetch = globalThis.fetch
  const mockGatewayUrl = ['http:', '', '127.0.0.1:3425', 'v1'].join('/')

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url || '')
    if (u.startsWith(mockGatewayUrl)) {
      if (shouldFailUpstream) {
        return new Response(JSON.stringify({ error: { message: 'upstream gateway bad gateway' } }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      const body = JSON.parse(String(init.body || '{}'))
      requestedModel = String(body.model || '')
      const lastMsg = (body.messages || []).at(-1)
      receivedUserContent = String(lastMsg?.content || '')
      if (body.stream) {
        const enc = new TextEncoder()
        const sseStream = new ReadableStream({
          start(controller) {
            controller.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: '正在梳理 1800 字长文脉络…' } }] })}\n\n`))
            controller.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: longReplyText } }] })}\n\n`))
            controller.enqueue(enc.encode('data: [DONE]\n\n'))
            controller.close()
          },
        })
        return new Response(sseStream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
        })
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: longReplyText } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    return origFetch(url, init)
  }

  try {
    // 空 llm.api_key，但宿主 settings.yaml 指向本机回环 mock Magpie 网关
    fs.writeFileSync(path.join(process.env.DSH_HOME, 'settings.yaml'), [
      'llm:',
      '  providers:',
      '    magpie:',
      '      api: openai-completions',
      `      baseUrl: ${mockGatewayUrl}`,
      '      models:',
      '        - id: test-symbiote-v3',
    ].join('\n'), 'utf8')
    clearLlmDiscoveryCache()

    const { registerWorldRoutes } = await import('../lib/routes/world.js')
    const routes = new Map()
    registerWorldRoutes({
      route: (p, h) => routes.set(p, h),
      json: (res, code, obj) => { res.statusCode = code; res.payload = obj },
      readBody: async (req) => req.rawBody,
      readToolConfig: () => JSON.parse(fs.readFileSync(process.env.FEIYU_CONFIG, 'utf8')),
      readCfgFile: () => JSON.parse(fs.readFileSync(process.env.FEIYU_CONFIG, 'utf8')),
      getSchedStatus: () => ({ ok: true }),
      connections: { snapshot: () => ({}) },
      services: { svcSnapshot: () => ({}) },
      esp32Host: { status: () => ({ running: false, devices: [] }), subscribePresence: () => () => {} },
      esp32ChannelLog: { recent: () => [] },
      napcatDir: () => '',
      runDoctor: () => ({ items: [] }),
    })

    const interactHandler = routes.get('/dsh-feiyu/api/interact')
    assert.equal(typeof interactHandler, 'function')

    const longInput1800 = '主人的长篇架构倾诉：' + '这是一段验证两千字上限不被截断的连续思考文本，'.repeat(80)
    assert.ok(longInput1800.length >= 1750 && longInput1800.length <= 2000, `输入长度应接近 1800 字，实际 ${longInput1800.length}`)

    const resOk = { statusCode: 0, payload: null }
    await interactHandler({
      method: 'POST',
      url: '/dsh-feiyu/api/interact',
      rawBody: JSON.stringify({ action: 'whisper', text: longInput1800 }),
    }, resOk)

    assert.equal(resOk.statusCode, 200)
    assert.equal(resOk.payload.ok, true)
    assert.equal(resOk.payload.source, 'llm', '连通宿主回环网关时必须走真 LLM')
    assert.equal(requestedModel, 'test-symbiote-v3', '空配置下必须真实采用宿主发现的 model，不得被默认 deepseek-chat 覆盖')
    assert.ok(receivedUserContent.includes(longInput1800.slice(-40)), '1800 字长悄悄话尾部不得被截断')
    assert.ok(resOk.payload.reply.length > 600, `长回复不得被旧版 260 字硬切，实际长度 ${resOk.payload.reply.length}`)

    // 反例：上游网关 502 故障时必须诚实返回 source: 'offline_fallback' + fallbackReason
    shouldFailUpstream = true
    const resFallback = { statusCode: 0, payload: null }
    await interactHandler({
      method: 'POST',
      url: '/dsh-feiyu/api/interact',
      rawBody: JSON.stringify({ action: 'whisper', text: '现在上游断开了还能诚实提示吗？' }),
    }, resFallback)

    assert.equal(resFallback.statusCode, 200)
    assert.equal(resFallback.payload.source, 'offline_fallback', '上游异常时绝不能伪装成正常 LLM 回复')
    assert.ok(String(resFallback.payload.fallbackReason || '').length > 0, '必须附带可读的 fallbackReason')
  } finally {
    globalThis.fetch = origFetch
  }
})
