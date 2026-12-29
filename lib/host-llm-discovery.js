// DSH 宿主 & Magpie 本地网关模型零配置自动发现引擎（V3 T02）
//
// 优先级：
//   1. 环境变量 DEEPSEEK_API_KEY / LLM_API_KEY
//   2. feiyu.config.json 中显式配置的 llm.api_key（或指向本机回环免密网关的 llm.base_url）
//   3. DSH_HOME（默认 ~/.dsh）下的 profiles/desktop/cordis.patch.yml 与 settings.yaml
//      自动提取 llm-pi-ai.providers 与 agent-default-model（优先 openai-completions，兼容 anthropic-messages）
//
// 安全铁律：resolveEffectiveLlm 仅供服务端内部调用；对外响应一律经 sanitizeEffectiveLlm 剥离 apiKey。
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const CACHE_TTL_MS = 15_000
let _cache = { key: '', at: 0, value: null }

export function clearLlmDiscoveryCache() {
  _cache = { key: '', at: 0, value: null }
}

function defaultDshHome() {
  if (process.env.DSH_HOME) return process.env.DSH_HOME
  const home = process.env.USERPROFILE || process.env.HOME || os.homedir() || '.'
  return path.join(home, '.dsh')
}

export function isValidHttpUrl(rawUrl) {
  const s = String(rawUrl || '').trim()
  if (!s) return false
  try {
    const u = new URL(s)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

export function isLoopbackUrl(rawUrl) {
  const s = String(rawUrl || '').trim()
  if (!s) return false
  try {
    const u = new URL(s)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false
    const h = u.hostname.toLowerCase()
    return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]'
  } catch {
    return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(?::|\/|$)/i.test(s)
  }
}

function stripInlineComment(line) {
  let inSingle = false
  let inDouble = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === "'" && !inDouble) inSingle = !inSingle
    else if (ch === '"' && !inSingle && line[i - 1] !== '\\') inDouble = !inDouble
    else if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(line[i - 1]))) {
      return line.slice(0, i).trimEnd()
    }
  }
  return line.trimEnd()
}

function parseScalar(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return ''
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1)
  }
  if (s === 'true') return true
  if (s === 'false') return false
  if (s === 'null' || s === '~') return null
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s)
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim()
    if (!inner) return []
    return inner.split(',').map((x) => parseScalar(x))
  }
  return s
}

/**
 * 零第三方依赖轻量 YAML 缩进解析器（覆盖 DSH settings.yaml 与 cordis.patch.yml 嵌套字典/列表结构）。
 */
export function parseSimpleYaml(text) {
  const rawLines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)
  const lines = []
  for (const raw of rawLines) {
    const cleaned = stripInlineComment(raw)
    if (!cleaned.trim() || cleaned.trim() === '---' || cleaned.trim() === '...') continue
    const indent = cleaned.match(/^ */)[0].length
    lines.push({ indent, text: cleaned.trim() })
  }
  if (!lines.length) return {}

  function parseBlock(idx, baseIndent) {
    if (idx >= lines.length || lines[idx].indent < baseIndent) return [null, idx]
    const isSeq = lines[idx].indent === baseIndent && (lines[idx].text === '-' || lines[idx].text.startsWith('- '))
    if (isSeq) {
      const arr = []
      let i = idx
      while (i < lines.length && lines[i].indent === baseIndent && (lines[i].text === '-' || lines[i].text.startsWith('- '))) {
        const rest = lines[i].text === '-' ? '' : lines[i].text.slice(2).trim()
        if (!rest) {
          const [child, nextI] = parseBlock(i + 1, lines[i + 1]?.indent ?? (baseIndent + 2))
          arr.push(child)
          i = nextI
          continue
        }
        const colonIdx = findKeyColon(rest)
        if (colonIdx > 0) {
          const k = unquoteKey(rest.slice(0, colonIdx))
          const vRaw = rest.slice(colonIdx + 1).trim()
          const itemObj = {}
          const itemIndent = baseIndent + 2
          if (vRaw) {
            itemObj[k] = parseScalar(vRaw)
            i++
          } else {
            const nextInd = lines[i + 1]?.indent ?? (itemIndent + 2)
            if (nextInd > baseIndent) {
              const [sub, nextI] = parseBlock(i + 1, nextInd)
              itemObj[k] = sub
              i = nextI
            } else {
              itemObj[k] = null
              i++
            }
          }
          while (i < lines.length && lines[i].indent >= itemIndent) {
            const subLine = lines[i]
            if (subLine.text === '-' || subLine.text.startsWith('- ')) break
            const cIdx = findKeyColon(subLine.text)
            if (cIdx <= 0) { i++; continue }
            const sk = unquoteKey(subLine.text.slice(0, cIdx))
            const sv = subLine.text.slice(cIdx + 1).trim()
            if (sv) {
              itemObj[sk] = parseScalar(sv)
              i++
            } else {
              const childInd = lines[i + 1]?.indent ?? (subLine.indent + 2)
              if (childInd > subLine.indent) {
                const [sub, nextI] = parseBlock(i + 1, childInd)
                itemObj[sk] = sub
                i = nextI
              } else {
                itemObj[sk] = {}
                i++
              }
            }
          }
          arr.push(itemObj)
        } else {
          arr.push(parseScalar(rest))
          i++
        }
      }
      return [arr, i]
    }

    const obj = {}
    let i = idx
    while (i < lines.length && lines[i].indent >= baseIndent) {
      if (lines[i].indent > baseIndent) { i++; continue }
      const t = lines[i].text
      if (t === '-' || t.startsWith('- ')) break
      const cIdx = findKeyColon(t)
      if (cIdx <= 0) { i++; continue }
      const key = unquoteKey(t.slice(0, cIdx))
      const valRaw = t.slice(cIdx + 1).trim()
      if (valRaw) {
        obj[key] = parseScalar(valRaw)
        i++
      } else {
        const nextLine = lines[i + 1]
        const nextInd = nextLine?.indent ?? -1
        if (nextInd > baseIndent) {
          const [child, nextI] = parseBlock(i + 1, nextInd)
          obj[key] = child
          i = nextI
        } else if (nextLine && nextInd === baseIndent && (nextLine.text === '-' || nextLine.text.startsWith('- '))) {
          const [child, nextI] = parseBlock(i + 1, baseIndent)
          obj[key] = child
          i = nextI
        } else {
          obj[key] = {}
          i++
        }
      }
    }
    return [obj, i]
  }

  return parseBlock(0, lines[0].indent)[0] || {}
}

function findKeyColon(s) {
  let inSingle = false
  let inDouble = false
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === "'" && !inDouble) inSingle = !inSingle
    else if (ch === '"' && !inSingle) inDouble = !inDouble
    else if (ch === ':' && !inSingle && !inDouble && (i === s.length - 1 || /\s/.test(s[i + 1]))) {
      return i
    }
  }
  return -1
}

function unquoteKey(k) {
  return String(parseScalar(k))
}

function readDotEnv(dshHome) {
  const out = {}
  const envFile = path.join(dshHome, '.env')
  let raw = ''
  try { raw = fs.readFileSync(envFile, 'utf8') } catch { return out }
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const eq = t.indexOf('=')
    if (eq <= 0) continue
    const k = t.slice(0, eq).trim().replace(/^export\s+/, '')
    const v = parseScalar(t.slice(eq + 1).trim())
    if (k && v !== undefined && v !== null) out[k] = String(v)
  }
  return out
}

function detectProtocol(apiStr, baseUrl = '') {
  const a = String(apiStr || '').trim().toLowerCase()
  if (a.includes('anthropic')) return 'anthropic'
  if (/\/v1\/messages\/?$/i.test(String(baseUrl || ''))) return 'anthropic'
  return 'openai'
}

function collectFromNode(node, bag) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const item of node) collectFromNode(item, bag)
    return
  }
  for (const [k, v] of Object.entries(node)) {
    if ((k === 'agent-default-model' || k === 'defaultModel' || k === 'default_model') && v) {
      if (typeof v === 'string' && !bag.defaultModel) bag.defaultModel = v.trim()
      else if (v && typeof v === 'object' && !bag.defaultModel) {
        const p = v.provider || v.providerId || ''
        const m = v.model || v.modelId || v.id || ''
        if (p && m) bag.defaultModel = `${p}/${m}`
        else if (m) bag.defaultModel = String(m)
      }
    }
    if (k === 'llm-pi-ai' && v && typeof v === 'object') {
      if (v.defaultModel && typeof v.defaultModel === 'string' && !bag.defaultModel) {
        bag.defaultModel = v.defaultModel.trim()
      }
      if (v.providers) extractProviders(v.providers, bag.providers)
    }
    if ((node.name === 'llm-pi-ai' || node.id === 'llm-pi-ai') && (k === 'config' || k === 'options') && v && typeof v === 'object') {
      if (v.providers) extractProviders(v.providers, bag.providers)
    }
    if (k === 'providers' && v && typeof v === 'object') {
      extractProviders(v, bag.providers)
    }
    if (v && typeof v === 'object') collectFromNode(v, bag)
  }
}

function extractModelsList(modelsRaw) {
  if (!modelsRaw) return []
  if (Array.isArray(modelsRaw)) {
    return modelsRaw.map((m) => {
      if (typeof m === 'string') return { id: m, name: m }
      if (m && typeof m === 'object') {
        const id = String(m.id || m.model || m.name || '').trim()
        return id ? { id, name: String(m.name || m.label || id).trim(), input: m.input } : null
      }
      return null
    }).filter(Boolean)
  }
  if (typeof modelsRaw === 'object') {
    return Object.entries(modelsRaw).map(([id, m]) => ({
      id: String((m && typeof m === 'object' && m.id) || id).trim(),
      name: String((m && typeof m === 'object' && (m.name || m.label)) || id).trim(),
      input: m && typeof m === 'object' ? m.input : undefined,
    })).filter((x) => x.id)
  }
  return []
}

function extractProviders(rawProviders, list) {
  if (Array.isArray(rawProviders)) {
    for (const p of rawProviders) {
      if (!p || typeof p !== 'object') continue
      const id = String(p.id || p.name || p.provider || '').trim()
      const baseUrl = String(p.baseURL || p.baseUrl || p.base_url || '').trim()
      if (!id && !baseUrl) continue
      list.push({
        id: id || 'host',
        baseUrl,
        api: String(p.api || p.protocol || p.type || 'openai-completions').trim(),
        apiKey: typeof p.apiKey === 'string' ? p.apiKey.trim() : (typeof p.api_key === 'string' ? p.api_key.trim() : ''),
        apiKeyEnv: String(p.apiKeyEnv || p.api_key_env || '').trim(),
        defaultModel: String(p.defaultModel || p.model || '').trim(),
        models: extractModelsList(p.models),
      })
    }
    return
  }
  if (rawProviders && typeof rawProviders === 'object') {
    for (const [id, p] of Object.entries(rawProviders)) {
      if (!p || typeof p !== 'object') continue
      const baseUrl = String(p.baseURL || p.baseUrl || p.base_url || '').trim()
      if (!baseUrl && !p.models && !p.api) continue
      list.push({
        id: String(id).trim(),
        baseUrl,
        api: String(p.api || p.protocol || p.type || 'openai-completions').trim(),
        apiKey: typeof p.apiKey === 'string' ? p.apiKey.trim() : (typeof p.api_key === 'string' ? p.api_key.trim() : ''),
        apiKeyEnv: String(p.apiKeyEnv || p.api_key_env || '').trim(),
        defaultModel: String(p.defaultModel || p.model || '').trim(),
        models: extractModelsList(p.models),
      })
    }
  }
}

function resolveProviderKey(p, dotEnv) {
  if (p.apiKey) {
    const envMatch = /^\$\{([A-Za-z0-9_]+)\}$/.exec(p.apiKey)
    if (envMatch) {
      const k = envMatch[1]
      const val = String(process.env[k] || dotEnv[k] || '').trim()
      if (val) return val
    } else {
      return p.apiKey
    }
  }
  if (p.apiKeyEnv) {
    const fromEnv = String(process.env[p.apiKeyEnv] || dotEnv[p.apiKeyEnv] || '').trim()
    if (fromEnv) return fromEnv
  }
  if (isLoopbackUrl(p.baseUrl)) {
    return 'dsh-local-gateway'
  }
  return ''
}

function pickBestHostCandidate(bag, dotEnv) {
  const candidates = []
  let defProvider = ''
  let defModel = ''
  if (bag.defaultModel) {
    const slash = bag.defaultModel.indexOf('/')
    if (slash > 0) {
      defProvider = bag.defaultModel.slice(0, slash).trim()
      defModel = bag.defaultModel.slice(slash + 1).trim()
    } else {
      defModel = bag.defaultModel.trim()
    }
  }

  for (const p of bag.providers) {
    const idLow = p.id.toLowerCase()
    const baseUrl = p.baseUrl || (idLow.includes('anthropic') ? 'https://api.anthropic.com' : (idLow.includes('deepseek') ? 'https://api.deepseek.com/v1' : ''))
    if (!baseUrl || !isValidHttpUrl(baseUrl)) continue
    const key = resolveProviderKey({ ...p, baseUrl }, dotEnv)
    if (!key) continue
    const protocol = detectProtocol(p.api, baseUrl)
    let modelId = p.defaultModel || ''
    let modelDisplay = ''
    if (defProvider && p.id.toLowerCase() === defProvider.toLowerCase() && defModel) {
      modelId = defModel
      const hit = p.models.find((m) => m.id === defModel)
      if (hit) modelDisplay = hit.name
    } else if (!modelId && defModel && p.models.some((m) => m.id === defModel)) {
      modelId = defModel
      modelDisplay = p.models.find((m) => m.id === defModel)?.name || ''
    }
    if (!modelId && p.models.length > 0) {
      const preferred = p.models.find((m) => /deepseek-flash|deepseek-chat|deepseek|gpt-4o|sonnet/i.test(m.id)) || p.models[0]
      modelId = preferred.id
      modelDisplay = preferred.name
    }
    if (!modelId) {
      modelId = defModel || (protocol === 'anthropic' ? 'claude-sonnet-4-5' : 'deepseek-chat')
    }
    let score = 0
    if (protocol === 'openai') score += 100
    else score += 40
    if (isLoopbackUrl(baseUrl)) score += 25
    if (defProvider && p.id.toLowerCase() === defProvider.toLowerCase()) score += 35
    if (/deepseek/i.test(p.id) || /deepseek/i.test(modelId)) score += 20
    if (/chatgpt|openai|magpie/i.test(p.id)) score += 10

    candidates.push({
      score,
      providerName: p.id,
      baseUrl,
      model: modelId,
      modelDisplay: modelDisplay || modelId,
      apiKey: key,
      protocol,
    })
  }

  candidates.sort((a, b) => b.score - a.score)
  return candidates[0] || null
}

function shortHost(baseUrl) {
  return String(baseUrl || '').replace(/^https?:\/\//i, '').replace(/\/+$/, '')
}

/**
 * 解析当前生效的大模型通道（含 15s 缓存）。
 * @param {object} [cfg] feiyu.config.json 对象
 * @param {string} [dshHome] DSH 主目录，默认 process.env.DSH_HOME || ~/.dsh
 */
export function resolveEffectiveLlm(cfg = {}, dshHome = defaultDshHome()) {
  const llm = cfg?.llm || {}
  const envKey = String(process.env.DEEPSEEK_API_KEY || process.env.LLM_API_KEY || '').trim()
  const cfgKey = String(llm.api_key || '').trim()
  const cfgBase = String(llm.base_url || '').trim()
  const cfgModel = String(llm.model || '').trim()
  const cfgProto = String(llm.protocol || llm.api || '').trim()

  const keyDigest = (k) => (k ? crypto.createHash('sha256').update(String(k)).digest('hex').slice(0, 16) : '')
  const cacheKey = JSON.stringify([dshHome, keyDigest(envKey), keyDigest(cfgKey), cfgBase, cfgModel, cfgProto])
  const now = Date.now()
  if (_cache.key === cacheKey && _cache.value && (now - _cache.at) < CACHE_TTL_MS && now >= _cache.at) {
    return _cache.value
  }

  const finish = (val) => {
    _cache = { key: cacheKey, at: now, value: val }
    return val
  }

  // ① 环境变量优先（严禁与非 http(s) 协议或恶意伪造 base_url 混用；DEEPSEEK_API_KEY 仅默认/合法 http(s) 端点）
  if (envKey) {
    const safeCfgBase = isValidHttpUrl(cfgBase) ? cfgBase : ''
    const baseUrl = safeCfgBase || 'https://api.deepseek.com/v1'
    const model = cfgModel || 'deepseek-chat'
    const protocol = detectProtocol(cfgProto, baseUrl)
    return finish({
      configured: true,
      ready: true,
      source: 'env',
      providerName: process.env.DEEPSEEK_API_KEY ? 'env:DEEPSEEK_API_KEY' : 'env:LLM_API_KEY',
      baseUrl,
      model,
      apiKey: envKey,
      protocol,
      displayLabel: `已通过环境变量接入：${model} @ ${shortHost(baseUrl)}`,
    })
  }

  // ② feiyu.config.json 显式配置了 api_key（或显式指向本机回环免密网关）
  if ((cfgKey && (!cfgBase || isValidHttpUrl(cfgBase))) || (cfgBase && isLoopbackUrl(cfgBase))) {
    const baseUrl = (cfgBase && isValidHttpUrl(cfgBase)) ? cfgBase : 'https://api.deepseek.com/v1'
    const model = cfgModel || 'deepseek-chat'
    const protocol = detectProtocol(cfgProto, baseUrl)
    return finish({
      configured: true,
      ready: true,
      source: 'feiyu_config',
      providerName: 'feiyu.config.json',
      baseUrl,
      model,
      apiKey: cfgKey || 'dsh-local-gateway',
      protocol,
      displayLabel: `已使用专属配置：${model} @ ${shortHost(baseUrl)}`,
    })
  }

  // ③ 自动探查 DSH_HOME 下的 cordis.patch.yml 与 settings.yaml
  const candidateFiles = [
    path.join(dshHome, 'profiles', 'desktop', 'cordis.patch.yml'),
    path.join(dshHome, 'profiles', 'desktop', 'cordis.patch.yaml'),
    path.join(dshHome, 'settings.yaml'),
    path.join(dshHome, 'settings.yml'),
  ]
  const bag = { defaultModel: '', providers: [] }
  for (const file of candidateFiles) {
    let raw = ''
    try {
      if (fs.existsSync(file)) raw = fs.readFileSync(file, 'utf8')
    } catch { raw = '' }
    if (!raw.trim()) continue
    try {
      const parsed = parseSimpleYaml(raw)
      collectFromNode(parsed, bag)
    } catch {}
  }

  if (bag.providers.length > 0) {
    const dotEnv = readDotEnv(dshHome)
    const best = pickBestHostCandidate(bag, dotEnv)
    if (best) {
      return finish({
        configured: true,
        ready: true,
        source: 'dsh_host',
        providerName: best.providerName,
        baseUrl: best.baseUrl,
        model: best.model,
        apiKey: best.apiKey,
        protocol: best.protocol,
        displayLabel: `✓ 已自动复用 DSH 宿主网关：${best.modelDisplay || best.model} @ ${shortHost(best.baseUrl)}`,
      })
    }
  }

  return finish({
    configured: false,
    ready: false,
    source: 'none',
    providerName: '',
    baseUrl: cfgBase || 'https://api.deepseek.com/v1',
    model: cfgModel || 'deepseek-chat',
    apiKey: '',
    protocol: 'openai',
    displayLabel: '未发现可用大模型（当前为离线轻聊兜底）',
  })
}

/**
 * 剥离 apiKey，生成可安全下发给前端的大脑状态摘要。
 */
export function sanitizeEffectiveLlm(resolved) {
  const r = resolved || {}
  return {
    configured: Boolean(r.configured),
    ready: Boolean(r.configured),
    source: String(r.source || 'none'),
    providerName: String(r.providerName || ''),
    baseUrl: String(r.baseUrl || ''),
    model: String(r.model || ''),
    protocol: r.protocol === 'anthropic' ? 'anthropic' : 'openai',
    hasKey: Boolean(r.apiKey),
    displayLabel: String(r.displayLabel || ''),
  }
}
