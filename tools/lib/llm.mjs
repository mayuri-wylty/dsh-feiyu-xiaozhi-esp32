// LLM 直连客户端 —— 支持 OpenAI Completions 与 Anthropic Messages 双协议 + DSH 宿主/Magpie 零配置自动发现。
// 双通道：主通道在未吐字前失败自动切换 llm.fallback。
import fs from 'node:fs'
import { config, configPath } from './config.mjs'
import { isLoopbackUrl, resolveEffectiveLlm } from '../../lib/host-llm-discovery.js'

const _cfg = () => config().llm ?? {}
const _fb = () => _cfg().fallback ?? {}

function readRawUserCfg() {
  try {
    const raw = fs.readFileSync(configPath, 'utf8').replace(/^\uFEFF/, '')
    return raw.trim() ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function resolveMainChannel() {
  const rawAll = config() || {}
  const c = rawAll.llm ?? {}
  const eff = resolveEffectiveLlm(readRawUserCfg())
  if (eff.configured) {
    return {
      ...c,
      base_url: eff.baseUrl || c.base_url || 'https://api.deepseek.com/v1',
      model: eff.model || c.model || 'deepseek-chat',
      api_key: eff.apiKey,
      protocol: eff.protocol || 'openai',
      source: eff.source,
      providerName: eff.providerName,
      displayLabel: eff.displayLabel,
    }
  }
  return {
    ...c,
    base_url: c.base_url || 'https://api.deepseek.com/v1',
    model: c.model || 'deepseek-chat',
    api_key: '',
    protocol: c.protocol === 'anthropic' ? 'anthropic' : 'openai',
    source: 'none',
    providerName: '',
    displayLabel: eff.displayLabel,
  }
}

/** API key：环境变量 → feiyu.config.json → DSH 宿主/Magpie 自动发现。 */
export const apiKey = () => resolveMainChannel().api_key || ''

/** 当前主通道的简述（日志/面板用）。 */
export function describe() {
  const c = resolveMainChannel()
  const f = _fb()
  const tag = c.source === 'dsh_host' ? '[宿主直通] ' : ''
  return `${tag}${c.model || 'deepseek-chat'} @ ${(c.base_url || 'https://api.deepseek.com/v1').replace(/^https?:\/\//, '')}`
    + (f.model ? `（备：${f.model} @ ${String(f.base_url || '').replace(/^https?:\/\//, '')}）` : '')
}

function protocolOf(c) {
  const p = String(c?.protocol || c?.api || '').toLowerCase()
  if (p.includes('anthropic') || /\/v1\/messages\/?$/i.test(String(c?.base_url || ''))) return 'anthropic'
  return 'openai'
}

function endpointOf(c) {
  const base = (c.base_url || 'https://api.deepseek.com/v1').replace(/\/+$/, '')
  if (protocolOf(c) === 'anthropic') {
    if (/\/messages$/i.test(base)) return base
    if (/\/v1$/i.test(base)) return base + '/messages'
    return base + '/v1/messages'
  }
  if (/\/chat\/completions$/i.test(base)) return base
  return base + '/chat/completions'
}

function headersOf(c) {
  const key = c._explicitKey ? String(c.api_key || '') : (c.api_key || apiKey())
  if (protocolOf(c) === 'anthropic') {
    const h = {
      'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json',
    }
    if (key) {
      h['x-api-key'] = key
      h['Authorization'] = `Bearer ${key}`
    }
    return h
  }
  return {
    ...(key ? { 'Authorization': `Bearer ${key}` } : {}),
    'Content-Type': 'application/json',
  }
}

/**
 * 请求用的 signal：外部 signal 与超时同时生效。
 */
function signalFor(opts, defaultMs) {
  const ms = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : defaultMs
  const timeout = AbortSignal.timeout(ms)
  const external = opts.signal
  if (!external) return timeout
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([external, timeout])
  const ac = new AbortController()
  const onAbort = (src) => () => ac.abort(src.reason)
  if (external.aborted) ac.abort(external.reason)
  else if (timeout.aborted) ac.abort(timeout.reason)
  else {
    external.addEventListener('abort', onAbort(external), { once: true })
    timeout.addEventListener('abort', onAbort(timeout), { once: true })
  }
  return ac.signal
}

function toAnthropicContent(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return String(content ?? '')
  const out = []
  for (const part of content) {
    if (!part || typeof part !== 'object') continue
    if (part.type === 'text') {
      out.push({ type: 'text', text: String(part.text || '') })
    } else if (part.type === 'image' && part.source) {
      out.push(part)
    } else if (part.type === 'image_url' && part.image_url?.url) {
      const cleaned = String(part.image_url.url).replace(/\s+/g, '')
      const m = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(cleaned)
      if (m) {
        out.push({
          type: 'image',
          source: { type: 'base64', media_type: m[1].toLowerCase(), data: m[2] },
        })
      }
    }
  }
  return out.length ? out : ''
}

function mergeAnthropicTurns(conv) {
  const merged = []
  for (const m of conv) {
    const prev = merged[merged.length - 1]
    if (prev && prev.role === m.role) {
      const toBlocks = (c) => (Array.isArray(c) ? c : [{ type: 'text', text: String(c ?? '') }])
      prev.content = toBlocks(prev.content).concat(toBlocks(m.content))
    } else {
      merged.push({ role: m.role, content: m.content })
    }
  }
  if (!merged.length) return [{ role: 'user', content: '你好' }]
  if (merged[0].role !== 'user') merged.unshift({ role: 'user', content: '（继续）' })
  return merged
}

function payloadOf(c, messages, opts = {}) {
  if (protocolOf(c) === 'anthropic') {
    const sysParts = []
    const conv = []
    for (const m of messages || []) {
      if (!m) continue
      if (m.role === 'system') {
        const txt = typeof m.content === 'string'
          ? m.content
          : (Array.isArray(m.content) ? m.content.map((p) => p?.text || '').join('\n') : String(m.content || ''))
        if (txt.trim()) sysParts.push(txt.trim())
      } else {
        const role = m.role === 'assistant' ? 'assistant' : 'user'
        const content = toAnthropicContent(m.content)
        if (content && (!Array.isArray(content) || content.length > 0)) {
          conv.push({ role, content })
        }
      }
    }
    const normalized = mergeAnthropicTurns(conv)
    const body = {
      model: opts.model || c.model || 'claude-sonnet-4-5',
      max_tokens: opts.max_tokens || c.max_tokens || 800,
      messages: normalized,
      temperature: opts.temperature ?? (c.temperature ?? 0.85),
      stream: opts.stream === true,
    }
    if (sysParts.length) body.system = sysParts.join('\n\n')
    return body
  }

  return {
    model: opts.model || c.model || 'deepseek-chat',
    messages,
    temperature: opts.temperature ?? (c.temperature ?? 0.92),
    max_tokens: opts.max_tokens || c.max_tokens || 800,
    presence_penalty: 0.3,
    frequency_penalty: 0.2,
    stream: opts.stream === true,
    ...(c.params || {}),
    ...(opts.params || {}),
  }
}

/** 一次性拿全文。主通道失败自动换 fallback（除非 opts.noFallback）。 */
export async function chat(messages, opts = {}) {
  const main = opts.channelOverride ? { ...resolveMainChannel(), ...opts.channelOverride } : resolveMainChannel()
  const fb = _fb()
  const fetchFn = opts.fetchImpl || globalThis.fetch

  const tryOne = async (c) => {
    const proto = protocolOf(c)
    const r = await fetchFn(endpointOf(c), {
      method: 'POST',
      headers: headersOf(c),
      body: JSON.stringify(payloadOf(c, messages, opts)),
      signal: signalFor(opts, 90000),
    })
    if (!r.ok) throw new Error(`LLM HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`)
    const j = await r.json()
    if (proto === 'anthropic') {
      const blocks = Array.isArray(j.content) ? j.content : []
      const texts = []
      for (const b of blocks) {
        if (b?.type === 'thinking' && b.thinking && typeof opts.onReasoning === 'function') {
          try { opts.onReasoning(String(b.thinking)) } catch {}
        } else if (b?.type === 'text' && b.text) {
          texts.push(String(b.text))
        }
      }
      const out = texts.join('').trim()
      if (!out) throw new Error('LLM 返回空内容')
      return out
    }
    const msg = j.choices?.[0]?.message
    const reasoning = msg?.reasoning_content ?? msg?.reasoning
    if (reasoning && typeof opts.onReasoning === 'function') {
      try { opts.onReasoning(String(reasoning)) } catch {}
    }
    const out = String(msg?.content ?? '').trim()
    if (!out) throw new Error('LLM 返回空内容')
    return out
  }

  const buildFallbackChannel = (mainCfg, fbCfg) => {
    const fbKey = String(fbCfg.api_key || '').trim() || (isLoopbackUrl(fbCfg.base_url) ? 'dsh-local-gateway' : '')
    return {
      ...mainCfg,
      ...fbCfg,
      api_key: fbKey,
      _explicitKey: true,
      protocol: fbCfg.protocol || (/anthropic/i.test(String(fbCfg.base_url || '')) ? 'anthropic' : 'openai'),
      params: fbCfg.params ?? {},
    }
  }
  const canUseFallback = (fbCfg) => Boolean(
    fbCfg && fbCfg.model && (String(fbCfg.api_key || '').trim() || isLoopbackUrl(fbCfg.base_url))
  )

  try {
    return await tryOne(main)
  } catch (e) {
    const aborted = e?.name === 'AbortError' || Boolean(opts.signal?.aborted)
    if (aborted || opts.noFallback || !canUseFallback(fb)) throw e
    try {
      const out = await tryOne(buildFallbackChannel(main, fb))
      try { (await import('node:fs')).appendFileSync((await import('./paths.mjs')).dataPath('llm-fallback.log'), `${new Date().toISOString()} 主通道失败(${String(e.message).slice(0, 80)}) → 已用备通道\n`) } catch {}
      return out
    } catch (e2) {
      throw new Error(`主通道失败（${String(e.message).slice(0, 90)}）；备通道也失败（${String(e2.message).slice(0, 90)}）`)
    }
  }
}

/**
 * 流式：边收边吐增量文本（支持 OpenAI SSE 与 Anthropic Messages SSE 及 thinking 思考流透传）。
 */
export async function* chatStream(messages, opts = {}) {
  const main = opts.channelOverride ? { ...resolveMainChannel(), ...opts.channelOverride } : resolveMainChannel()
  const fb = _fb()
  const fetchFn = opts.fetchImpl || globalThis.fetch

  const parseSseLine = function* (line, proto) {
    const t = String(line || '').trim()
    if (!t.startsWith('data:')) return false
    const data = t.slice(5).trim()
    if (!data) return false
    if (data === '[DONE]') return true
    let parsed = null
    try { parsed = JSON.parse(data) } catch { return false }
    if (parsed?.error) {
      const errMsg = typeof parsed.error === 'string' ? parsed.error : (parsed.error?.message || JSON.stringify(parsed.error))
      throw new Error(`LLM stream error: ${String(errMsg).slice(0, 180)}`)
    }
    if (proto === 'anthropic') {
      if (parsed.type === 'error') {
        throw new Error(`Anthropic stream error: ${String(parsed.error?.message || JSON.stringify(parsed.error || parsed)).slice(0, 180)}`)
      }
      if (parsed.type === 'message_stop') return true
      if (parsed.type === 'content_block_start') {
        const cb = parsed.content_block
        if (cb?.type === 'thinking' && cb.thinking && typeof opts.onReasoning === 'function') {
          try { opts.onReasoning(String(cb.thinking)) } catch {}
        } else if (cb?.type === 'text' && cb.text) {
          yield String(cb.text)
        }
      } else if (parsed.type === 'content_block_delta') {
        const d = parsed.delta
        if (d?.type === 'thinking_delta' && d.thinking && typeof opts.onReasoning === 'function') {
          try { opts.onReasoning(String(d.thinking)) } catch {}
        } else if ((d?.type === 'text_delta' || typeof d?.text === 'string') && d.text) {
          yield String(d.text)
        }
      }
      return false
    }
    const dObj = parsed.choices?.[0]?.delta
    const reasoning = dObj?.reasoning_content ?? dObj?.reasoning
    if (reasoning && typeof opts.onReasoning === 'function') {
      try { opts.onReasoning(String(reasoning)) } catch {}
    }
    const delta = dObj?.content
    if (delta) yield delta
    return false
  }

  const streamOne = async function* (c) {
    const proto = protocolOf(c)
    const r = await fetchFn(endpointOf(c), {
      method: 'POST',
      headers: headersOf(c),
      body: JSON.stringify(payloadOf(c, messages, { ...opts, stream: true })),
      signal: signalFor(opts, 120000),
    })
    if (!r.ok) throw new Error(`LLM HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`)
    const reader = r.body.getReader()
    const dec = new TextDecoder()
    let buf = ''
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) {
          buf += dec.decode()
          break
        }
        buf += dec.decode(value, { stream: true })
        let idx
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx)
          buf = buf.slice(idx + 1)
          const gen = parseSseLine(line, proto)
          while (true) {
            const step = gen.next()
            if (step.done) {
              if (step.value === true) return
              break
            }
            yield step.value
          }
        }
      }
      if (buf.trim()) {
        for (const rem of buf.split('\n')) {
          const gen = parseSseLine(rem, proto)
          while (true) {
            const step = gen.next()
            if (step.done) {
              if (step.value === true) return
              break
            }
            yield step.value
          }
        }
      }
    } finally {
      try { reader.releaseLock() } catch {}
    }
  }

  const canUseFallback = (fbCfg) => Boolean(
    fbCfg && fbCfg.model && (String(fbCfg.api_key || '').trim() || isLoopbackUrl(fbCfg.base_url))
  )

  let yielded = false
  try {
    for await (const delta of streamOne(main)) {
      yielded = true
      yield delta
    }
  } catch (e) {
    const aborted = e?.name === 'AbortError' || Boolean(opts.signal?.aborted)
    if (yielded || aborted || opts.noFallback || !canUseFallback(fb)) throw e
    const fbKey = String(fb.api_key || '').trim() || (isLoopbackUrl(fb.base_url) ? 'dsh-local-gateway' : '')
    try {
      for await (const delta of streamOne({
        ...main,
        ...fb,
        api_key: fbKey,
        _explicitKey: true,
        protocol: fb.protocol || (/anthropic/i.test(String(fb.base_url || '')) ? 'anthropic' : 'openai'),
        params: fb.params ?? {},
      })) {
        yielded = true
        yield delta
      }
      try { (await import('node:fs')).appendFileSync((await import('./paths.mjs')).dataPath('llm-fallback.log'), `${new Date().toISOString()} 主通道失败(${String(e.message).slice(0, 80)}) → 已用备通道\n`) } catch {}
    } catch (e2) {
      throw new Error(`主通道失败（${String(e.message).slice(0, 90)}）；备通道也失败（${String(e2.message).slice(0, 90)}）`)
    }
  }
}

/** 要求模型只回 JSON（用于写脚本/文案）。 */
export async function jsonChat(messages, schemaHint, opts = {}) {
  const sys = { role: 'system', content: '你只输出合法 JSON，不要 markdown 代码块，不要任何解释。\n字段结构：' + schemaHint }
  let raw = await chat([sys, ...messages], opts)
  raw = raw.trim().replace(/^```json\s*/i, '').replace(/^```/, '').replace(/```$/, '').trim()
  return JSON.parse(raw)
}
