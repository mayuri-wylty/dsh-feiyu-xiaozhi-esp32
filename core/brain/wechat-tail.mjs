// brain/wechat-tail —— 已在 V5 N40 迁移至 Local Connector Protocol。
//
// 微信机器人（connectors/wechat/wechat_bot.py）现在直接通过
// POST /dsh-feiyu/api/connector/inbound 上报入站事件，不再依赖 JSONL 文件轮询管道。
// 本模块仅保留轻量无操作（no-op）兼容导出，防止历史调用点报错。
import path from 'node:path'
import { dataPath } from '../lib/paths.mjs'
import { config } from '../lib/config.mjs'
import { inboxDir } from './paths.mjs'

const ROOT_KEY = '__root__'
const MIGRATED_REASON = 'migrated-to-connector-protocol'

export const safeName = (s) => String(s || '').replace(/[^\w.@-]/g, '_').slice(0, 80) || 'misc'
export const wechatDir = () => dataPath('wechat')
export const rootFile = () => path.join(wechatDir(), 'episodes.jsonl')
export const cursorPath = (key) => path.join(inboxDir(), `.tail-${safeName(key)}.json`)

export function configOf(cfg = config()) {
  const b = cfg.brain || {}
  const w = b.wechat || {}
  return {
    enabled: false,
    mode: w.mode === 'off' || w.mode === false ? 'off' : 'audience',
    source: 'connector',
    ownerIds: (Array.isArray(b.ownerIds) ? b.ownerIds : []).map(String).filter(Boolean),
    pollSec: Math.max(1, Number(w.pollSec) || 15),
    autoTail: false,
    migrated: true,
  }
}

export function contacts() {
  return []
}

export function poll({ now = Date.now() } = {}) {
  return {
    ok: true,
    skipped: true,
    reason: MIGRATED_REASON,
    at: now,
    contacts: 0,
    emitted: 0,
    rejected: 0,
    duplicates: 0,
    processed: 0,
    files: [],
  }
}

export function pump({ now = Date.now() } = {}) {
  return poll({ now })
}

export function autoStatus(now = Date.now()) {
  return { running: false, reason: MIGRATED_REASON, at: now }
}

export function autoStop() {
  return { stopped: false, reason: MIGRATED_REASON }
}

export function autoStart() {
  return { started: false, reason: MIGRATED_REASON }
}

export function status({ now = Date.now() } = {}) {
  return {
    enabled: false,
    mode: 'connector',
    source: 'connector',
    reason: MIGRATED_REASON,
    at: now,
    contacts: [],
    root: { key: ROOT_KEY, wxid: '', root: true, file: rootFile(), exists: false, offset: 0, size: 0, pending: 0, lastAt: 0, polledAt: 0 },
    totalPending: 0,
  }
}
