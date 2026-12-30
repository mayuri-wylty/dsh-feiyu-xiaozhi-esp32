// 真·多模态屏幕共赏与单窗口低频陪看后端引擎（V3 T04）
//
// 安全与隐私铁律：
//   1. 严格校验 data:image/(jpeg|png|webp);base64, 格式且解码后字节数 <= 2.5MB（超限抛 413）
//   2. 零原图落盘：图像 Buffer / Base64 仅驻留当次请求内存，构造 OpenAI Vision 或 Anthropic Vision 请求后立即释放
//   3. 记忆与手账仅保存文字摘要与抽象色彩 SVG 卡片（绝不写任何图像文件到磁盘）
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { chat as realLlmChat } from '../runtime/lib/llm.mjs'
import * as realMemory from '../runtime/lib/memory.mjs'
import { dataPath } from '../runtime/lib/paths.mjs'
import { isLoopbackUrl, isValidHttpUrl, resolveEffectiveLlm } from './host-llm-discovery.js'

export const MAX_VISION_IMAGE_BYTES = Math.floor(2.5 * 1024 * 1024) // 2.5 MB

export class VisionPayloadError extends Error {
  constructor(statusCode, message, code = '') {
    const swapped = typeof statusCode === 'string' && typeof message === 'number'
    const rawCode = swapped ? message : statusCode
    const rawMsg = swapped ? statusCode : message
    const safeStatus = Number.isInteger(rawCode) && rawCode >= 100 && rawCode <= 599 ? rawCode : 400
    super(String(rawMsg || '视觉请求参数不合法'))
    this.statusCode = safeStatus
    this.code = String(code || (safeStatus === 413 ? 'E_IMAGE_TOO_LARGE' : 'E_BAD_VISION_PAYLOAD'))
  }
}

/**
 * 校验并解析 Base64 DataURL（不落盘）。
 */
export function parseAndValidateImageDataUrl(imageDataUrl, maxBytes = MAX_VISION_IMAGE_BYTES) {
  const raw = String(imageDataUrl || '').trim()
  if (!raw) {
    throw new VisionPayloadError(400, '缺少画面数据（imageDataUrl 不能为空）')
  }
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(raw)
  if (!m) {
    throw new VisionPayloadError(400, '画面格式非法：仅支持 data:image/(jpeg|png|webp);base64,')
  }
  const mime = m[1].toLowerCase()
  const cleanB64 = m[2].replace(/\s+/g, '')
  const approxBytes = Math.floor((cleanB64.length * 3) / 4)
  if (approxBytes > maxBytes) {
    throw new VisionPayloadError(413, `画面体积过大（超过 2.5MB 上限）`)
  }
  const buf = Buffer.from(cleanB64, 'base64')
  if (!buf.length || buf.length > maxBytes) {
    throw new VisionPayloadError(buf.length > maxBytes ? 413 : 400, buf.length > maxBytes ? '画面体积过大（超过 2.5MB 上限）' : '空图像负载')
  }
  return {
    mime,
    byteLength: buf.length,
    dataUrl: `data:${mime};base64,${cleanB64}`,
    // 抽样几个字节做确定性色卡种子，随后允许 GC 立即回收 buf
    colorSeed: (buf[0] || 42) + ((buf[Math.floor(buf.length / 2)] || 128) << 8) + ((buf[buf.length - 1] || 200) << 16),
  }
}

/**
 * 生成抽象色卡 SVG 摘要（注意：严禁紧贴写 L1-L8，SVG 直线一律带空格！）。
 */
export function buildCowatchAbstractSvg(seed = 1024, title = '屏幕共赏瞬间') {
  const h1 = Math.abs(seed) % 360
  const h2 = (h1 + 48) % 360
  const safeTitle = String(title || '屏幕共赏').replace(/[<>&"']/g, '').replace(/L([1-8])/g, 'L $1').slice(0, 24)
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 160" width="320" height="160">',
    `<defs><linearGradient id="cwG" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="hsl(${h1}, 72%, 26%)"/><stop offset="100%" stop-color="hsl(${h2}, 78%, 16%)"/></linearGradient></defs>`,
    '<rect width="320" height="160" rx="14" fill="url(#cwG)"/>',
    '<path d="M 24 118 Q 96 76 168 106 T 296 84" fill="none" stroke="rgba(255,255,255,0.34)" stroke-width="2.5"/>',
    `<circle cx="${68 + (h1 % 160)}" cy="${48 + (h2 % 46)}" r="22" fill="rgba(255,255,255,0.14)"/>`,
    `<text x="20" y="140" fill="#eef4ff" font-size="13" font-family="sans-serif">${safeTitle}</text>`,
    '</svg>',
  ].join('')
}

function resolveVisionChannel(cfg = {}) {
  const v = cfg?.vision && typeof cfg.vision === 'object' ? cfg.vision : null
  if (v) {
    const vKey = String(v.api_key || v.apiKey || '').trim()
    const vBase = String(v.base_url || v.baseUrl || '').trim()
    if ((vKey && (!vBase || isValidHttpUrl(vBase))) || (vBase && isLoopbackUrl(vBase))) {
      return {
        configured: true,
        source: 'vision_config',
        override: {
          base_url: (vBase && isValidHttpUrl(vBase)) ? vBase : 'https://api.openai.com/v1',
          model: String(v.model || 'gpt-4o-mini').trim(),
          api_key: vKey || 'dsh-local-gateway',
          _explicitKey: true,
          protocol: /anthropic/i.test(String(v.protocol || v.api || vBase)) ? 'anthropic' : 'openai',
        },
      }
    }
  }
  const eff = resolveEffectiveLlm(cfg)
  return { configured: Boolean(eff.configured), source: eff.source, override: null }
}

function appendCowatchJournalBounded(entry, maxRows = 120) {
  const file = dataPath('brain', 'cowatch-journal.jsonl')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const rows = []
  try {
    if (fs.existsSync(file)) {
      for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
        const s = line.trim()
        if (!s) continue
        try {
          const obj = JSON.parse(s)
          if (obj && typeof obj === 'object' && obj.id) rows.push(obj)
        } catch {}
      }
    }
  } catch {}
  const next = rows.concat([entry]).slice(-maxRows)
  const tmp = `${file}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`
  try {
    fs.writeFileSync(tmp, next.map((x) => JSON.stringify(x)).join('\n') + '\n', 'utf8')
    fs.renameSync(tmp, file)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch {}
    throw e
  }
}

function detectReplyEmotion(replyText) {
  const s = String(replyText || '')
  if (/报错|error|bug|异常|崩溃/i.test(s)) return 'thinking'
  if (/好看|厉害|漂亮|棒|哈哈|有趣/.test(s)) return 'happy'
  if (/熬夜|太晚|歇|累/.test(s)) return 'relaxed'
  return 'winking'
}

/**
 * 分析单帧屏幕画面并接入统一记忆与舞台语音/气泡广播。
 */
export async function analyzeScreenFrame({
  imageDataUrl,
  prompt = '',
  mode = 'single',
  saveToJournal = false,
  cfg = {},
  llmChat = realLlmChat,
  memory = realMemory,
  broadcast = null,
} = {}) {
  const parsed = parseAndValidateImageDataUrl(imageDataUrl)
  const userPrompt = String(prompt || '').trim().slice(0, 600)
  const visionChan = resolveVisionChannel(cfg)

  const sysText = [
    '你是大肥鱼（DeepSeek 拟人化蓝鲸女仆伙伴），正在陪主人一起看他的电脑屏幕。',
    mode === 'cowatch'
      ? '当前是「同屏低频陪看」模式：用自然亲切的一两句话（80字以内）点评画面里的进展、报错细节或有趣槽点，像坐在旁边的朋友一样，不要机械描述截图分辨率。'
      : '请仔细看主人的屏幕画面（如果是代码报错/UI问题请一针见血指出关键处，如果是视频/网页请用你有梗可爱的口吻陪聊吐槽），控制在 180 字以内。',
  ].join('\n')

  const askText = userPrompt || (mode === 'cowatch' ? '画面刚切换了，陪我看看现在屏幕上是什么？' : '看看我现在的屏幕画面，跟我聊聊！')

  let reply = ''
  let source = 'llm'
  let fallbackReason = ''

  if (visionChan.configured || llmChat !== realLlmChat) {
    try {
      const messages = [
        { role: 'system', content: sysText },
        {
          role: 'user',
          content: [
            { type: 'text', text: askText },
            { type: 'image_url', image_url: { url: parsed.dataUrl } },
          ],
        },
      ]
      const callOpts = { max_tokens: 420, timeoutMs: 35_000 }
      if (visionChan.override) callOpts.channelOverride = visionChan.override
      reply = await llmChat(messages, callOpts)
    } catch (e) {
      reply = ''
      fallbackReason = String(e?.message || e).slice(0, 120)
    }
  } else {
    fallbackReason = '未检测到可用多模态大模型'
  }

  if (!reply) {
    source = 'offline_fallback'
    reply = userPrompt
      ? `我看到你发来的屏幕快照啦（关于「${userPrompt.slice(0, 32)}」），不过当前还没连上多模态大脑（${fallbackReason || '离线态'}），快在设置里配置 vision 或接通宿主多模态模型让我看清细节吧！`
      : `收到屏幕画面啦（${Math.round(parsed.byteLength / 1024)} KB，纯内存零落盘），配置 vision 或接通宿主多模态模型后我就能直接帮你盯报错、看网页啦！`
  }

  const emotion = detectReplyEmotion(reply)
  let journalEntry = null

  // 离线兜底报错文案绝不写入永久记忆与手账，避免污染真实回忆
  if (source !== 'offline_fallback') {
    const summaryLine = `[屏幕共赏${mode === 'cowatch' ? '·同屏陪看' : ''}] ${userPrompt ? `主人问：${userPrompt} → ` : ''}${reply.slice(0, 160)}`
    try {
      memory?.remember?.('desktop', 'desktop:owner', 'owner', 'assistant', summaryLine)
    } catch {}

    if (saveToJournal) {
      journalEntry = {
        id: 'cw-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex'),
        at: Date.now(),
        mode,
        prompt: userPrompt,
        commentary: reply,
        emotion,
        svgCard: buildCowatchAbstractSvg(parsed.colorSeed, userPrompt || '同屏陪看手账'),
      }
      try {
        appendCowatchJournalBounded(journalEntry, 120)
      } catch {}
    }
  }

  const eventPayload = {
    ok: true,
    turnId: 'vis-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex'),
    action: 'vision',
    mode: mode === 'cowatch' ? 'cowatch' : 'single',
    at: Date.now(),
    emotion,
    fx: 'spark',
    reply,
    source,
    llmSource: visionChan.source,
    fallbackReason,
    byteLength: parsed.byteLength,
    journalEntry,
  }

  // 改发专属 vision:reply 事件，避免触发 store.js 的 interact 分支误清正在流式输出的聊天回复
  if (typeof broadcast === 'function') {
    try { broadcast('vision:reply', eventPayload) } catch {}
  }

  return eventPayload
}
