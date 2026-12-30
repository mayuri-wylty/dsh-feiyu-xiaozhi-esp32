// core/brain/douyin-decision.mjs —— 抖音私信/评论决策与情绪记忆联动内核（N41）。
//
// 纯决策层：严禁直接 import lib/ / tools/ / connectors/；
// 仅复用 core/lib/* 与 core/brain/* 以及 core/infra/outbox.js。
import fs from 'node:fs'
import * as persona from '../lib/persona.mjs'
import * as llm from '../lib/llm.mjs'
import * as guard from '../lib/guard.mjs'
import * as memory from '../lib/memory.mjs'
import * as qqMemory from '../lib/qq-memory.mjs'
import { dataPath } from '../lib/paths.mjs'
import { mentionsDays, sanitizeDayClaims } from '../lib/timefix.mjs'
import { looksBlind, looksAsking, askInstead, noBlindHint } from '../lib/speechfix.mjs'
import * as brain from './index.mjs'
import { createOutbox } from '../infra/outbox.js'

export const DOUYIN_DM_CHAT_ID = 'douyin-dm:owner'

/** 主人最后一条抖音私信时间戳，用于天数护栏。 */
export function lastOwnerMsgTsDouyin() {
  try {
    const rows = fs.readFileSync(dataPath('episodes.jsonl'), 'utf8').trim().split('\n')
    for (let i = rows.length - 1; i >= 0; i--) {
      const r = JSON.parse(rows[i])
      if (r && r.platform === 'douyin' && r.role === 'user') return Number(r.ts) || 0
    }
  } catch { /* 无历史记录返回 0 */ }
  return 0
}

/** 构造抖音私信 Prompt（含分享卡片/视频观看提示）。 */
export function buildDouyinMessages({ text, ownerKey, turnsToday = 0, chatId = DOUYIN_DM_CHAT_ID }) {
  const brainedOut = brain.assembleFor({ platform: 'douyin-dm', userText: text, chatId, userId: ownerKey, turnsToday })
  const msgsOut = brainedOut?.messages
    ?? persona.buildMessages({ platform: 'douyin-dm', userText: text, chatId, userId: ownerKey, turnsToday, audience: 'owner' })
  if (/\[分享/.test(text)) {
    const last = msgsOut[msgsOut.length - 1]
    const watched = text.includes('你看过之后的印象：')
    const seenCard = text.includes('分享的视频卡片：')
    last.content += '\n\n（提示：主人这条是**分享给你的内容**。'
      + (watched
        ? '你**已经把这条视频看完了**——上面【主人分享的视频：标题/作者/时长】和'
          + '【你看过之后的印象：…】就是你亲眼看到的画面。就按那个聊：可以点出画面里的细节、'
          + '吐槽、联想到你馋的东西，像真刷到过一样。'
        : seenCard
          ? '上面【主人分享的视频卡片：…】是你亲眼看过的卡片（标题/画面都读了），就按那个说，别再说不知道是什么。'
          : '这条你没读到内容。')
      + '**绝对不要**说"看不到内容""链接打不开""标题念给我听""发我标题""你分享的哪个"这类向他要东西的话；'
      + '看过就说你看到的，没看过就顺着他那句感想接一句。）'
  } else if (/分享/.test(text)) {
    const last = msgsOut[msgsOut.length - 1]
    last.content += '\n\n（提示：主人提到"分享"，去上文找他刚发来的那条内容，据此接话。）'
  }
  return msgsOut
}

/** 生成抖音私信回复文本（含去重清洗、防装瞎重试与天数护栏）。 */
export async function decideDouyinDmReply({
  text,
  ownerKey = 'owner',
  turnsToday = 0,
  chatId = DOUYIN_DM_CHAT_ID,
  log = () => {},
  chatFn = (m, opts) => llm.chat(m, opts),
  recordUserMemory = true,
} = {}) {
  if (recordUserMemory) {
    memory.remember('douyin', chatId, ownerKey, 'user', text, {
      isOwner: true, scope: 'private', at: Date.now(), proc: 'douyin-decision',
    })
  }
  const msgsOut = buildDouyinMessages({ text, ownerKey, turnsToday, chatId })
  const resp = await chatFn(msgsOut, { temperature: 0.85 })
  let reply = guard.clean(String(resp?.content ?? resp ?? ''))

  if (reply && (looksBlind(reply) || looksAsking(reply))) {
    log(`[douyin-decision] 回复里在要内容：「${reply.slice(0, 30)}」→ 重说`)
    try {
      const retryMsgs = msgsOut.slice()
      const li = retryMsgs.length - 1
      retryMsgs[li] = { role: 'user', content: String(retryMsgs[li].content) + '\n\n【重说】' + noBlindHint() }
      const r2 = await chatFn(retryMsgs, { temperature: 0.85 })
      const t2 = guard.clean(String(r2?.content ?? r2 ?? ''))
      if (t2 && !looksBlind(t2) && !looksAsking(t2)) reply = t2
    } catch (e) {
      log('[douyin-decision] 重说失败：' + String(e?.message || e).slice(0, 120))
    }
    if (looksBlind(reply) || looksAsking(reply)) {
      reply = askInstead(reply)
    }
  }

  if (reply && mentionsDays(reply)) {
    const gapMs = Math.max(0, Date.now() - lastOwnerMsgTsDouyin())
    reply = sanitizeDayClaims(reply, gapMs)
  }

  if (!reply || reply.toUpperCase() === 'SKIP') {
    memory.remember('douyin', chatId, ownerKey, 'assistant', '（这次没接话）')
    return { skip: true, reply: '' }
  }
  return { skip: false, reply }
}

/** 将抖音回复写入 outbox_items 审稿队列（遵守外发安全铁律）。 */
export function enqueueDouyinOutbox({ targetId, targetLabel, draftText, triggerSummary = '', kind = 'dm', outbox = createOutbox() }) {
  return outbox.enqueue({
    platform: 'douyin',
    targetId: String(targetId || DOUYIN_DM_CHAT_ID),
    targetLabel: String(targetLabel || targetId || '抖音'),
    triggerSummary: String(triggerSummary || (kind === 'comment' ? '抖音评论回复' : '抖音私信回复')).slice(0, 240),
    draftText: String(draftText || '').trim(),
  })
}

/** 抖音回复完成后的记忆维护与交付证据登记。 */
export function recordDouyinSent({ reply, ownerKey = 'owner', chatId = DOUYIN_DM_CHAT_ID, ownerCfg = {}, log = () => {} }) {
  memory.remember('douyin', chatId, ownerKey, 'assistant', reply, {
    scope: 'private', at: Date.now(), proc: 'douyin-decision',
  })
  try {
    brain.onSent({ chat: chatId, platform: 'douyin', text: reply, msgId: '' })
  } catch (e) {
    log('[douyin-decision] onSent 失败：' + String(e?.message || e))
  }
  try {
    qqMemory.bump(chatId)
    if (qqMemory.due(chatId)) {
      qqMemory.refresh({ chatId, owner: ownerCfg, chat: (m) => llm.chat(m) })
        .then((ok) => { if (ok) log('[douyin-decision] 记忆已压缩（摘要 + 主人画像）') })
        .catch((e) => log('[douyin-decision] 记忆压缩失败：' + (e?.message ?? e)))
    }
  } catch (e) {
    log('[douyin-decision] 记忆维护异常：' + (e?.message ?? e))
  }
}
