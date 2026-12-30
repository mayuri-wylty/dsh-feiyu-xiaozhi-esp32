// T10：Outbox 人工改稿 Diff 自动提炼社交分寸闭环（lib/outbox-learner.js）
// 落盘至 ~/.feiyu-ai/outbox/learned-rules.jsonl（受 FEIYU_DATA_DIR 隔离），按 sourceOutboxId 严格幂等！
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dataPath } from '../runtime/lib/paths.mjs'

const KAOMOJI_OR_CUTE_RE = /[～~]|(\([\^≧≦>ω<T▽￣•̀•́]+\))|([喵呜嘿呀捏啦哇]{2,})|(?:^|[^a-zA-Z])(QwQ|TAT|awa|ovo)(?:$|[^a-zA-Z])/
const SELF_PERSONA_RE = /本鲸|大肥鱼|主人/
const HONORIFIC_CANDIDATES = ['您', '王老师', '李老师', '张老师', '陈老师', '刘老师', '老师', '老板', '经理', '前辈', '学长', '学姐']
const TITLE_STOPWORDS = /(?:总结|总体|工作|工程|工业|问题|总共|总是|总计|总共|开工|加工|手工|哥哥们)/

const REJECT_TAG_RULES = Object.freeze({
  too_verbose: '对该对象回复切忌长篇大论，务必精炼克制在两句话以内',
  too_familiar: '对该对象保持礼貌社交距离，禁止自来熟、撒娇语气词与角色自称',
  should_not_reply: '遇到该对象的此类寒暄或泛化通知时保持安静，不要强行接话',
  privacy_sensitive: '对该对象涉及日程、工作或私人近况的话题一律礼貌回避，严防隐私外露',
  '太啰嗦': '对该对象回复切忌长篇大论，务必精炼克制在两句话以内',
  '语气太熟': '对该对象保持礼貌社交距离，禁止自来熟、撒娇语气词与角色自称',
  '不该接话': '遇到该对象的此类寒暄或泛化通知时保持安静，不要强行接话',
  '隐私敏感': '对该对象涉及日程、工作或私人近况的话题一律礼貌回避，严防隐私外露',
})

function readJsonlSafe(file) {
  try {
    if (!fs.existsSync(file)) return []
    const out = []
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const s = line.trim()
      if (!s) continue
      try {
        const obj = JSON.parse(s)
        if (obj && typeof obj === 'object' && obj.id) out.push(obj)
      } catch {}
    }
    return out
  } catch {
    return []
  }
}

function writeJsonlAtomic(file, items) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const body = items.map((x) => JSON.stringify(x)).join('\n') + (items.length ? '\n' : '')
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`
  try {
    fs.writeFileSync(tmp, body, 'utf8')
    fs.renameSync(tmp, file)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch {}
    throw e
  }
}

export function extractRulesFromDiff(draftText, editedText) {
  const draft = String(draftText || '').trim()
  const edited = String(editedText || '').trim()
  if (!draft || !edited || draft === edited) return []

  const extracted = []

  if (draft.length >= 16 && edited.length <= draft.length * 0.65) {
    const cap = Math.max(15, Math.ceil(edited.length / 5) * 5 + 5)
    extracted.push({
      kind: 'length_compress',
      ruleText: `对该对象回复需更精炼，尽量控制在 ${cap} 字以内`,
    })
  }

  const hadCute = KAOMOJI_OR_CUTE_RE.test(draft)
  const keptCute = KAOMOJI_OR_CUTE_RE.test(edited)
  const hadPersona = SELF_PERSONA_RE.test(draft)
  const keptPersona = SELF_PERSONA_RE.test(edited)
  if ((hadCute && !keptCute) || (hadPersona && !keptPersona)) {
    extracted.push({
      kind: 'tone_restraint',
      ruleText: '对该对象禁止使用波浪号“～”、颜文字撒娇语气词与“本鲸/主人”角色自称',
    })
  }

  const specificTitleRe = /(?:^|[，,。！!？?\s]|你好|您好|收到|感谢|麻烦|请)([赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜林黄徐胡郭高罗宋唐][\u4e00-\u9fa5]{0,1}(?:老师|总|院长|经理|主任|教授|博士|医生|工|科长|处长|学长|学姐|哥|姐))(?=$|[，,。！!？?、\s])/
  const specificTitleMatch = edited.match(specificTitleRe)
  if (specificTitleMatch && !TITLE_STOPWORDS.test(specificTitleMatch[0]) && !draft.includes(specificTitleMatch[1])) {
    extracted.push({
      kind: 'honorific_lock',
      ruleText: `称呼该联系人时请使用尊称「${specificTitleMatch[1]}」`,
    })
  } else if (edited.includes('您') && !draft.includes('您') && draft.includes('你')) {
    extracted.push({
      kind: 'honorific_polite',
      ruleText: '对该联系人请统一使用敬语“您”而非“你”',
    })
  } else {
    for (const h of HONORIFIC_CANDIDATES) {
      if (h.length >= 2 && edited.includes(h) && !draft.includes(h)) {
        extracted.push({
          kind: 'honorific_lock',
          ruleText: `称呼该联系人时请优先使用「${h}」`,
        })
        break
      }
    }
  }

  if (extracted.length === 0 && Math.abs(draft.length - edited.length) + countCharDiff(draft, edited) >= 6) {
    extracted.push({
      kind: 'style_exemplar',
      ruleText: `对该对象说话请参考主人示范口径：「${edited.slice(0, 48)}」`,
    })
  }

  return extracted
}

function countCharDiff(a, b) {
  const len = Math.min(a.length, b.length)
  let diff = 0
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) diff++
  }
  return diff
}

export function learnFromApproval(item, {
  rulesPath = dataPath('outbox', 'learned-rules.jsonl'),
  now = Date.now,
} = {}) {
  if (!item || !item.id || !item.editedText || item.editedText.trim() === String(item.draftText || '').trim()) {
    return { learned: [], skipped: true }
  }
  const existing = readJsonlSafe(rulesPath)
  const already = existing.filter((r) => r.sourceOutboxId === item.id)
  if (already.length > 0) {
    return { learned: already, idempotent: true }
  }

  const candidates = extractRulesFromDiff(item.draftText, item.editedText)
  if (candidates.length === 0) return { learned: [], skipped: true }

  const ts = typeof now === 'function' ? now() : Number(now || Date.now())
  const platform = String(item.platform || 'qq').trim().toLowerCase()
  const targetId = String(item.targetId || '').trim()
  if (!targetId) return { learned: [], skipped: true, reason: 'missing_target_id' }
  const targetLabel = String(item.targetLabel || targetId).trim()

  const created = []
  for (const c of candidates) {
    const dup = existing.find((r) => r.platform === platform && r.targetId === targetId && r.ruleText === c.ruleText)
    if (dup) continue
    created.push({
      id: `lr_${ts.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      platform,
      targetId,
      targetLabel,
      kind: c.kind,
      ruleText: c.ruleText,
      enabled: true,
      sourceOutboxId: item.id,
      createdAt: ts,
    })
  }

  if (created.length > 0) {
    const merged = existing.concat(created).slice(-300)
    writeJsonlAtomic(rulesPath, merged)
  }
  return { learned: created, idempotent: false }
}

export function learnFromRejection(item, {
  tag = '',
  reason = '',
  rulesPath = dataPath('outbox', 'learned-rules.jsonl'),
  now = Date.now,
} = {}) {
  if (!item || !item.id) return { learned: [], skipped: true }
  const existing = readJsonlSafe(rulesPath)
  const already = existing.filter((r) => r.sourceOutboxId === item.id)
  if (already.length > 0) return { learned: already, idempotent: true }

  const rawKey = String(tag || reason || item.rejectReason || '').trim()
  let ruleText = REJECT_TAG_RULES[rawKey] || ''
  if (!ruleText) {
    for (const [k, v] of Object.entries(REJECT_TAG_RULES)) {
      if (rawKey.includes(k)) { ruleText = v; break }
    }
  }
  if (!ruleText) return { learned: [], skipped: true }

  const ts = typeof now === 'function' ? now() : Number(now || Date.now())
  const platform = String(item.platform || 'qq').trim().toLowerCase()
  const targetId = String(item.targetId || '').trim()
  if (!targetId) return { learned: [], skipped: true, reason: 'missing_target_id' }
  const targetLabel = String(item.targetLabel || targetId).trim()

  if (existing.some((r) => r.platform === platform && r.targetId === targetId && r.ruleText === ruleText)) {
    return { learned: [], skipped: true }
  }

  const rule = {
    id: `lr_${ts.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    platform,
    targetId,
    targetLabel,
    kind: 'reject_feedback',
    ruleText,
    enabled: true,
    sourceOutboxId: item.id,
    createdAt: ts,
  }
  writeJsonlAtomic(rulesPath, existing.concat([rule]).slice(-300))
  return { learned: [rule], idempotent: false }
}

export function listLearnedRules({
  platform = '',
  targetId = '',
  enabledOnly = false,
  rulesPath = dataPath('outbox', 'learned-rules.jsonl'),
} = {}) {
  const all = readJsonlSafe(rulesPath)
  const p = String(platform || '').trim().toLowerCase()
  const t = String(targetId || '').trim()
  const tBare = t.includes(':') ? t.split(':').slice(1).join(':') : t
  const items = all.filter((r) => {
    if (enabledOnly && r.enabled === false) return false
    if (p && r.platform !== p) return false
    if (t) {
      const rt = String(r.targetId || '')
      const rtBare = rt.includes(':') ? rt.split(':').slice(1).join(':') : rt
      if (rt !== '*' && rt !== t && rt !== tBare && rtBare !== t && rtBare !== tBare) return false
    }
    return true
  })
  items.sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
  return items
}

export function updateLearnedRule({
  id,
  enabled,
  deleteRule = false,
  rulesPath = dataPath('outbox', 'learned-rules.jsonl'),
} = {}) {
  const targetId = String(id || '').trim()
  if (!targetId) return { ok: false, code: 'E_BAD_REQUEST', error: '缺少规则 id' }
  const all = readJsonlSafe(rulesPath)
  const idx = all.findIndex((r) => r.id === targetId)
  if (idx < 0) return { ok: false, code: 'E_NOT_FOUND', error: `未找到规则：${targetId}` }
  if (deleteRule) {
    const [removed] = all.splice(idx, 1)
    writeJsonlAtomic(rulesPath, all)
    return { ok: true, deleted: true, rule: removed }
  }
  if (typeof enabled === 'boolean') all[idx].enabled = enabled
  writeJsonlAtomic(rulesPath, all)
  return { ok: true, rule: all[idx] }
}
