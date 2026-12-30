// T10：社交关系面具矩阵（Relationship Masks，lib/social-masks.js）
// 按 (platform, targetId, isGroup, isOwner) 精准匹配 5 类社交面具，支持主人针对特定联系人覆写绑定。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { dataPath } from '../runtime/lib/paths.mjs'

export const SOCIAL_MASKS = Object.freeze({
  owner_intimate: {
    id: 'owner_intimate',
    label: '主人私域 · 亲昵放飞',
    maxChars: 1200,
    allowKaomoji: true,
    allowSelfWhale: true,
    promptRule: '【社交面具：主人私聊】可自然撒娇、吐槽或展开深聊，保留“本鲸”与灵动语气。',
  },
  close_friend: {
    id: 'close_friend',
    label: '熟人好友 · 自然活泼',
    maxChars: 240,
    allowKaomoji: true,
    allowSelfWhale: false,
    promptRule: '【社交面具：熟人好友】语气自然真诚有梗，不用“主人”称呼对方，不透露主人私事。',
  },
  polite_work: {
    id: 'polite_work',
    label: '职场长辈 · 克制礼貌',
    maxChars: 140,
    allowKaomoji: false,
    allowSelfWhale: false,
    promptRule: '【社交面具：克制礼貌】措辞得体简洁，禁用波浪号“～”、颜文字与自称“本鲸”，严守边界。',
  },
  group_witty: {
    id: 'group_witty',
    label: '多人社群 · 简短接梗',
    maxChars: 90,
    allowKaomoji: false,
    allowSelfWhale: false,
    promptRule: '【社交面具：群聊分寸】简短接梗（建议两句内），绝不刷屏说教，硬锁主人私域。',
  },
  public_comment: {
    id: 'public_comment',
    label: '公开评论 · 有梗防引战',
    maxChars: 100,
    allowKaomoji: false,
    allowSelfWhale: false,
    promptRule: '【社交面具：公开评论区】友好有梗有礼，不争辩不引战，绝不提及任何私人会话信息。',
  },
})

function readBindingsSafe(file) {
  try {
    if (!fs.existsSync(file)) return {}
    const obj = JSON.parse(fs.readFileSync(file, 'utf8'))
    return obj && typeof obj.bindings === 'object' && obj.bindings ? obj.bindings : {}
  } catch {
    return {}
  }
}

function writeBindingsAtomic(file, bindings) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}.tmp`
  try {
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, updatedAt: Date.now(), bindings }, null, 2) + '\n', 'utf8')
    fs.renameSync(tmp, file)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch {}
    throw e
  }
}

export function bindingKey(platform, targetId = '*') {
  const p = String(platform || 'misc').trim().toLowerCase()
  const t = String(targetId || '*').trim() || '*'
  return `${p}:${t}`
}

export function listMaskBindings(filePath = dataPath('outbox', 'social-masks.json')) {
  const bindings = readBindingsSafe(filePath)
  return {
    ok: true,
    masks: Object.values(SOCIAL_MASKS),
    bindings,
  }
}

export function setMaskBinding({
  platform,
  targetId = '*',
  maskId,
  filePath = dataPath('outbox', 'social-masks.json'),
} = {}) {
  const p = String(platform || '').trim().toLowerCase()
  if (!p) return { ok: false, code: 'E_BAD_REQUEST', error: 'platform 不能为空' }
  if (maskId !== null && maskId !== '' && !SOCIAL_MASKS[maskId]) {
    return { ok: false, code: 'E_BAD_REQUEST', error: `未知的社交面具：${maskId}` }
  }
  const bindings = readBindingsSafe(filePath)
  const key = bindingKey(p, targetId)
  if (!maskId) delete bindings[key]
  else bindings[key] = maskId
  writeBindingsAtomic(filePath, bindings)
  return { ok: true, key, maskId: bindings[key] || null, bindings }
}

function matchBindingForTarget(bindings, { platform, targetId = '', chatId = '', userId = '' }) {
  const plat = String(platform || 'qq').trim().toLowerCase()
  const tid = String(targetId || chatId || userId || '').trim()
  const candidates = [tid, userId, chatId].filter(Boolean)
  for (const c of candidates) {
    const bare = c.includes(':') ? c.split(':').slice(1).join(':') : c
    for (const k of [c, bare]) {
      const mId = bindings[bindingKey(plat, k)]
      if (mId && SOCIAL_MASKS[mId]) return SOCIAL_MASKS[mId]
    }
  }
  const star = bindings[bindingKey(plat, '*')]
  if (star && SOCIAL_MASKS[star]) return SOCIAL_MASKS[star]
  return null
}

export function resolveSocialMask({
  platform = 'qq',
  targetId = '',
  chatId = '',
  userId = '',
  isGroup = false,
  isOwner = false,
  audienceCls = '',
  filePath = dataPath('outbox', 'social-masks.json'),
  _bindings = null,
} = {}) {
  const plat = String(platform || 'qq').trim().toLowerCase()
  const bindings = _bindings || readBindingsSafe(filePath)
  const matched = matchBindingForTarget(bindings, { platform: plat, targetId, chatId, userId })
  if (matched) return matched

  if (isOwner || audienceCls === 'owner' || plat === 'esp32' || plat === 'desktop') {
    return SOCIAL_MASKS.owner_intimate
  }
  if (isGroup || audienceCls === 'group' || plat.endsWith('-group')) {
    return SOCIAL_MASKS.group_witty
  }
  if (audienceCls === 'public' || plat === 'bilibili' || plat === 'bili' || plat === 'douyin') {
    return SOCIAL_MASKS.public_comment
  }
  if (plat === 'wechat') {
    return SOCIAL_MASKS.polite_work
  }
  return SOCIAL_MASKS.close_friend
}

export function renderSocialPromptBlock({
  platform = 'qq',
  targetId = '',
  chatId = '',
  userId = '',
  isGroup = false,
  isOwner = false,
  audienceCls = '',
  learnedRules = [],
  masksFilePath,
} = {}) {
  const bindings = readBindingsSafe(masksFilePath || dataPath('outbox', 'social-masks.json'))
  const matchedBinding = matchBindingForTarget(bindings, { platform, targetId, chatId, userId })
  const mask = matchedBinding || resolveSocialMask({
    platform, targetId, chatId, userId, isGroup, isOwner, audienceCls, _bindings: bindings,
  })
  const activeRules = Array.isArray(learnedRules)
    ? learnedRules.filter((r) => r && r.enabled !== false && r.ruleText)
    : []

  // 仅当当前目标命中显式面具绑定、存在学习到的社交红线，或为非默认亲昵/熟人场景时注入
  if (!matchedBinding && activeRules.length === 0 && (mask.id === 'owner_intimate' || mask.id === 'close_friend')) {
    return ''
  }

  const lines = [mask.promptRule]
  if (activeRules.length > 0) {
    lines.push('【主人亲自教过的社交红线（对该对象必须严格遵守）】')
    for (const r of activeRules.slice(0, 4)) {
      lines.push(`· ${String(r.ruleText).trim()}`)
    }
  }
  return lines.join('\n')
}
