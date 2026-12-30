// lib/connector-dispatcher.js —— 入站 Connector 事件统一分发至 core/brain 决策内核。
//
// 收到 POST /dsh-feiyu/api/connector/inbound 后：
//   1) 广播前端 SSE 事件 connector:inbound
//   2) 检查平台开关与自消息防回环
//   3) 按 platform 分发到 qq-decision / douyin-decision 生成草稿并写入 outbox_items
import { platformOn } from '../core/lib/platforms.mjs'
import { swallow } from '../core/infra/swallow.js'
import { processQqEvent } from '../core/brain/qq-decision.mjs'
import {
  DOUYIN_DM_CHAT_ID,
  decideDouyinDmReply,
  enqueueDouyinOutbox,
} from '../core/brain/douyin-decision.mjs'

function normalizeSenderId(sender) {
  if (sender && typeof sender === 'object') {
    const v = sender.id ?? sender.user_id ?? sender.name
    return v === undefined || v === null ? '' : String(v).trim()
  }
  return sender === undefined || sender === null ? '' : String(sender).trim()
}

function normalizeSenderLabel(sender) {
  if (sender && typeof sender === 'object') {
    const v = sender.name ?? sender.id ?? sender.user_id
    return v === undefined || v === null ? '' : String(v).trim()
  }
  return sender === undefined || sender === null ? '' : String(sender).trim()
}

export function createConnectorDispatcher({
  outbox,
  readCfgFile,
  broadcast = () => {},
  qqProcessor = processQqEvent,
  douyinDecider = decideDouyinDmReply,
  douyinEnqueuer = enqueueDouyinOutbox,
  log = () => {},
} = {}) {
  async function dispatch(ev) {
    try {
      broadcast('connector:inbound', ev)
    } catch (e) {
      swallow('connector-dispatcher:broadcast', e)
    }

    const platform = String(ev?.platform || '').trim().toLowerCase()
    if (!platform) return { ok: false, skipped: true, reason: 'missing-platform' }

    const cfg = typeof readCfgFile === 'function' ? (readCfgFile() || {}) : {}
    if (platformOn(cfg, platform) === false) {
      return { ok: true, skipped: true, reason: 'platform-off' }
    }

    const rawRef = ev?.raw_ref || {}
    const senderId = normalizeSenderId(ev?.sender)
    const senderLabel = normalizeSenderLabel(ev?.sender)
    if (rawRef.self_id && String(rawRef.user_id || senderId) === String(rawRef.self_id)) {
      return { ok: true, skipped: true, reason: 'self-message' }
    }

    try {
      if (platform === 'qq') {
        const normalizedEv = (ev?.sender && typeof ev.sender === 'object') ? { ...ev, sender: senderId } : ev
        return await qqProcessor(normalizedEv, { outbox })
      }
      if (platform === 'douyin') {
        const chatId = rawRef.sec_uid ? `douyin-dm:${rawRef.sec_uid}` : DOUYIN_DM_CHAT_ID
        const decided = await douyinDecider({
          text: String(ev?.content || ''),
          ownerKey: senderId || 'owner',
          chatId,
          log,
        })
        if (decided?.skip || !decided?.reply) {
          return { ok: true, skipped: true, reason: 'model_skip' }
        }
        const item = douyinEnqueuer({
          targetId: chatId,
          targetLabel: senderLabel || '抖音',
          draftText: decided.reply,
          triggerSummary: String(ev?.content || ''),
          kind: ev?.kind || 'dm',
          outbox,
        })
        return { ok: true, skipped: false, outboxId: item.id }
      }
      return { ok: true, skipped: true, reason: 'no-host-decision-handler' }
    } catch (e) {
      swallow(`connector-dispatcher:${platform}`, e)
      return { ok: false, error: String(e?.message || e) }
    }
  }

  return { dispatch }
}
