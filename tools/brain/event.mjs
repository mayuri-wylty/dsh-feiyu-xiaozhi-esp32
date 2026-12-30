// brain/event —— 事件层：一切进脑的东西先变成一个"事件"（v3 §3/§10，v4 §3.1）。
//
// 为什么要多这一层（不改就永远治不好的三个病）：
//   1. 群聊里"谁说的"以前靠 `昵称：正文` 拼字符串（qq-server.mjs:344），
//      回到私聊再召回就被当成了主人说的话 —— 现在是结构化 who.kind。
//   2. 平台只是"在哪说的"，不是"归谁存"；scope 在捕获时定死，读时按 audience 渲染。
//   3. 微信现在**全部纳入**统一脑（v4）：入口不再拒收，改为写入时打 vis 标签，
//      跨联系人由 visibility.mjs 的结构规则隔离。v3 的"入口拒收"只在 wechat.mode=off 时回滚启用。
import fs from 'node:fs'
import path from 'node:path'
import { appendJsonl, readJsonl, readJson, writeJsonAtomic, ensureDir } from './json.mjs'
import { inboxFile, inboxCursor, inboxDir, deadDir } from './paths.mjs'
import { isoOf } from './clock.mjs'
import { bump } from './metrics.mjs'
import { mutateJson as lockMutate } from './store.mjs'
import { normalize as wireNormalize, ACTS, SCOPES, EVENT_VERSION } from './wire.mjs'
import { platformKeyOf, platformOn, liveConfig } from '../lib/platforms.mjs'
import { appendBrainEventDb } from '../../lib/state-db.js'
import { swallow } from '../../lib/swallow.js'

export { ACTS, SCOPES, EVENT_VERSION }

/** 兼容导出：v4 起微信默认纳入；只有 wechat.mode=off 才会拒收。 */
export const ISOLATED_PLATFORMS = new Set()

let _ownerIds = null
let _wechatMode = 'audience'

/** 主人身份/微信开关由 index.mjs 装配时注入（避免 config ⇄ brain 的循环依赖）。 */
export function setOwnerIds(list) {
  _ownerIds = Array.isArray(list) ? list.map(String) : null
}
export function setWechatMode(mode) {
  _wechatMode = mode === false || mode === 'off' ? 'off' : 'audience'
}
export function configure({ ownerIds: ids = null, wechat = null } = {}) {
  if (ids) setOwnerIds(ids)
  if (wechat !== null) setWechatMode(wechat)
}
function ownerIds() {
  return _ownerIds || []
}

/**
 * 归一化一条事件（纯逻辑在 wire.mjs；这里只注入主人名单与微信开关）。
 * @returns {{ok:true, event:object}|{ok:false, reason:string}}
 */
export function normalize(input = {}) {
  const n = wireNormalize(input, { ownerIds: ownerIds(), wechat: _wechatMode })
  if (!n.ok && n.reason === 'wechat-isolated') bump('wechatRejected')
  return n
}

/**
 * 平台开关闸门（契约 §9）：事件属于哪个平台、那个平台是不是关着。
 * 输入既可能是扁平的 `platform`/`chatId`，也可能是已归一化的 `where`。
 * 只认权威开关 `platforms.<key>`；没有这一项（没迁移 / 读不到配置）按「开」处理。
 */
function platformGate(input) {
  const key = platformKeyOf(
    input?.where?.platform ?? input?.platform ?? input?.where?.chat ?? input?.chatId,
  )
  if (!key) return null                                   // tools/self/misc 等不受平台开关约束
  const cfg = liveConfig()                                // 读失败按「开」处理（liveConfig 已 try/catch）
  if (typeof cfg?.platforms?.[key] !== 'boolean') return null
  return platformOn(cfg, key) === false ? { ok: false, reason: 'platform-off' } : null
}

/**
 * 发一条事件（IO 进程唯一的写动作）。永不抛。
 * @returns {{ok:boolean, reason?:string, event?:object}}
 */
export function emit(input = {}) {
  try {
    // 平台关着 = 彻底静默：在归一化、写 inbox 之前就返回
    const off = platformGate(input)
    if (off) return off
    const n = normalize(input)
    if (!n.ok) return n
    const file = inboxFile(n.event.src.proc, new Date(n.event.at))
    const ok = appendJsonl(file, n.event)
    if (ok) {
      try { appendBrainEventDb('inbox', n.event) } catch (err) { swallow('brain-event:db-mirror', err) }
    }
    bump(ok ? 'eventsIn' : 'eventsLost')
    return ok ? { ok: true, event: n.event } : { ok: false, reason: 'append-failed' }
  } catch (e) {
    return { ok: false, reason: String((e && e.message) || e) }
  }
}

/* ── 两阶段消费：consume 只读，ack 才推进 ─────────────────────────── */

function inboxFiles() {
  try {
    return fs.readdirSync(inboxDir())
      .filter((f) => f.endsWith('.jsonl'))
      .sort()
      .map((f) => path.join(inboxDir(), f))
  } catch { return [] }
}

function cursorOf(file) {
  const cur = readJson(inboxCursor(file), null)
  return cur && Number.isFinite(Number(cur.lines)) ? Math.max(0, Number(cur.lines)) : 0
}

/**
 * 列出还没消费的事件（带文件/行号，供 ack 用）。**不推进游标**。
 * @returns {Array<{file:string, line:number, event:object}>}
 */
export function consumeDetailed({ max = 500 } = {}) {
  const out = []
  for (const file of inboxFiles()) {
    const cursor = cursorOf(file)
    const rows = readJsonl(file)
    const start = rows.length < cursor ? 0 : cursor   // 文件被轮转过
    for (let i = start; i < rows.length; i++) {
      if (out.length >= max) return out
      out.push({ file, line: i + 1, event: rows[i] })
    }
  }
  return out
}

/** 兼容旧调用：只要事件本体（仍然不推进游标）。 */
export function consume({ max = 500 } = {}) {
  return consumeDetailed({ max }).map((r) => r.event)
}

/** 确认某个分片已消费到第 lines 行（1-based 行数）。 */
export function ack(file, lines) {
  try {
    writeJsonAtomic(inboxCursor(file), { lines: Math.max(0, Number(lines) || 0), at: Date.now() })
    return true
  } catch { return false }
}

/* ── 坏事件：3 次不过 → 死信，别卡住整个分片 ─────────────────────── */

const ATTEMPTS = () => path.join(inboxDir(), '.attempts.json')

export function bumpAttempt(key) {
  let n = 1
  try {
    lockMutate(ATTEMPTS(), {}, (cur) => {
      n = Number(cur[key] || 0) + 1
      cur[key] = n
      const keys = Object.keys(cur)
      if (keys.length > 2000) for (const k of keys.slice(0, keys.length - 2000)) delete cur[k]
      return cur
    })
  } catch { n = 1 }
  return n
}

export function clearAttempt(key) {
  try {
    if (!fs.existsSync(ATTEMPTS())) return
    lockMutate(ATTEMPTS(), {}, (cur) => {
      if (cur[key]) delete cur[key]
      return cur
    })
  } catch {}
}

export function deadLetter(file, line, ev, reason = '') {
  try {
    ensureDir(deadDir())
    const base = path.basename(String(file)).replace(/\.jsonl$/i, '')
    appendJsonl(path.join(deadDir(), `${base}.jsonl`), {
      at: Date.now(), reason: String(reason || '').slice(0, 200),
      file: path.basename(String(file)), line, event: ev || null,
    })
    bump('eventsLost')
    return true
  } catch { return false }
}

/** 死信条数（doctor / metrics 用）。 */
export function deadCount() {
  try {
    return fs.readdirSync(deadDir()).filter((f) => f.endsWith('.jsonl'))
      .reduce((n, f) => n + readJsonl(path.join(deadDir(), f)).length, 0)
  } catch { return 0 }
}

/** 只数一数积压（doctor / metrics 用）。 */
export function backlog() {
  let n = 0
  try {
    for (const name of fs.readdirSync(inboxDir())) {
      if (!name.endsWith('.jsonl')) continue
      const file = path.join(inboxDir(), name)
      const cur = readJson(inboxCursor(file), { lines: 0 }) || { lines: 0 }
      n += Math.max(0, readJsonl(file).length - Number(cur.lines || 0))
    }
  } catch {}
  return n
}