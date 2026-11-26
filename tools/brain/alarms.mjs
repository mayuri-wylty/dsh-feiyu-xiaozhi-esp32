// brain/alarms —— L8 闹钟（首钟 / 补投 / 巡更）。
//
// 机器会睡，闹钟不能假设"到点那一刻进程醒着"。三种唤醒情形：
//   · 准点醒（迟到 ≤ graceMin）        → 正常投一次 kind='due'
//   · 睡过头一点（grace ~ patrolAfter） → 补投一次 kind='catchup'，不装作没发生过
//   · 睡了一整天（> patrolAfter）       → 只发一次巡更 kind='patrol'，附带 intents 的欠账
// 每条闹钟同时只会被投递一次；状态推进后不再重复。maxCatchUp 限制一次唤醒的补投条数，
// 防止睡一周醒来被 50 条补投刷屏（剩下的留到下一次唤醒，按巡更处理）。
//
// 投递是**注入**的：deliver({kind, alarm, text}) 由调用方提供（QQ/ESP32/CLI）。
// 不传 deliver 时只记账不投递（delivered:[]，但状态照样推进）—— 测试与干跑都靠这个。
// layers.alarms=false 时 create/due/catchUp/patrol 全部 no-op（一行都不写）。
import { readJson, readJsonl, appendJsonl } from './json.mjs'
import { mutateJson } from './store.mjs'
import { alarmsPath, alarmFiresPath, intentsPath } from './paths.mjs'
import { parseCue, dayKey, isoOf } from './clock.mjs'
import { config } from '../lib/config.mjs'
import { debts } from './intents.mjs'
import * as wins from './wins.mjs'

export const STATES = ['pending', 'fired', 'acked', 'missed']
const MAX_ITEMS = 300

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const nowOf = (now) => {
  const n = Number(now)
  return Number.isFinite(n) && n > 0 ? n : Date.now()
}

function tsOf(v, fallback = 0) {
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.getTime() : fallback
  if (typeof v === 'number' && Number.isFinite(v)) return v
  const n = Number(v)
  if (Number.isFinite(n) && n > 0) return n
  const t = Date.parse(String(v || ''))
  return Number.isFinite(t) ? t : fallback
}

function evList(v) {
  const arr = Array.isArray(v) ? v : v ? [v] : []
  return arr.map((x) => norm(x)).filter(Boolean).slice(0, 6)
}

/** 层开关：只认 brain.layers.alarms（design §5.6 的逐层 kill switch）。 */
export function layerEnabled() {
  try { return config().brain?.layers?.alarms !== false } catch { return true }
}

function settings() {
  let a = {}
  try { a = config().brain?.alarms || {} } catch {}
  return {
    graceMin: Math.max(0, Number(a.graceMin ?? 90)),
    patrolAfterMin: Math.max(1, Number(a.patrolAfterMin ?? 180)),
    maxCatchUp: Math.max(1, Number(a.maxCatchUp ?? 5)),
    channel: String(a.channel || 'qq-owner'),
  }
}

function load() {
  const j = readJson(alarmsPath(), null)
  return j && Array.isArray(j.items) ? j.items : []
}

function loadFires() {
  return readJsonl(alarmFiresPath())
}

function saveChanges(changes, nowMs) {
  if (!changes.size) return
  try {
    mutateJson(alarmsPath(), { items: [] }, (cur) => {
      const items = Array.isArray(cur?.items) ? cur.items : []
      return {
        items: items.map((x) => (changes.has(x.id) ? { ...x, ...changes.get(x.id) } : x)),
        updatedAt: nowMs,
      }
    })
  } catch { /* 锁忙：下一次唤醒会再处理（fires 已记则不会重投） */ }
}

function fireRow(kind, alarm, text, delivered, nowMs, extra = {}) {
  return {
    id: `fi-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    at: nowMs,
    atIso: isoOf(nowMs),
    kind,
    alarmId: alarm?.id || '',
    delivered: Boolean(delivered),
    text: String(text || ''),
    evidence: [],
    ...extra,
  }
}

/** deliver 由调用方注入；抛异常/明确返回 false 都算没送到（如实记账）。 */
function callDeliver(deliver, payload) {
  if (typeof deliver !== 'function') return false
  try { return deliver(payload) !== false } catch { return false }
}

function todoOf(nowMs) {
  try { return debts(nowMs).slice(0, 3) } catch { return [] }
}

function todoText(todo) {
  if (!todo.length) return ''
  return '【还欠着的】\n' + todo
    .map((d) => `· ${d.object}${d.lateH ? `（欠着 ${d.lateH} 小时）` : ''}`)
    .join('\n')
}

function patrolText(alarm, todo, nowMs) {
  const lateH = Math.max(1, Math.round((nowMs - Number(alarm.dueAt || nowMs)) / 3600_000))
  const head = `巡更：${alarm.text || ''}（已经过去 ${lateH} 小时，没等到回话）`
  const tail = todoText(todo)
  return tail ? `${head}\n${tail}` : head
}

/**
 * 建一条闹钟。
 * dueAt 可以是毫秒数/日期串；没有 dueAt 时必须能解析出 cue，否则拒绝。
 * @returns {{ok:boolean, reason?:string, action?:string, alarm?:object}}
 */
export function create({ text = '', dueAt = 0, cue = null, action = '', verify = '', channel = '', now = Date.now() } = {}) {
  if (!layerEnabled()) return { ok: false, reason: 'layer-off' }
  const body = norm(text)
  if (!body) return { ok: false, reason: 'empty-text' }
  const nowMs = nowOf(now)

  let cueObj = null
  if (cue && typeof cue === 'object' && Number(cue.at)) {
    cueObj = {
      type: String(cue.type || 'at'),
      at: Number(cue.at),
      label: norm(cue.label).slice(0, 30),
      raw: norm(cue.raw || cue.label).slice(0, 40),
    }
  } else if (typeof cue === 'string' && cue.trim()) {
    const p = parseCue(cue, nowMs)
    if (p) {
      cueObj = { type: String(p.type || 'at'), at: Number(p.at), label: norm(p.label).slice(0, 30), raw: norm(cue).slice(0, 40) }
    }
  }

  let due = tsOf(dueAt, 0)
  if (!due && typeof dueAt === 'string' && dueAt.trim()) {
    // dueAt 传的是"19:30 / 明早九点"这类说法也认
    const p = parseCue(dueAt, nowMs)
    if (p) {
      due = Number(p.at)
      if (!cueObj) cueObj = { type: String(p.type || 'at'), at: due, label: norm(p.label).slice(0, 30), raw: norm(dueAt).slice(0, 40) }
    }
  }
  if (!due) due = Number(cueObj?.at || 0)
  if (!due) return { ok: false, reason: 'no-due' }

  const row = {
    id: `al-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    text: body.slice(0, 160),
    cue: cueObj,
    action: norm(action).slice(0, 40),
    verify: norm(verify).slice(0, 40),
    channel: norm(channel).slice(0, 40) || settings().channel,
    state: 'pending',
    dueAt: due,
    createdAt: nowMs,
    firedAt: 0,
    patrolAt: 0,
    checkCount: 0,
    acks: [],
  }
  try {
    mutateJson(alarmsPath(), { items: [] }, (cur) => {
      const items = Array.isArray(cur?.items) ? cur.items : []
      return { items: [...items, row].slice(-MAX_ITEMS), updatedAt: nowMs }
    })
  } catch { return { ok: false, reason: 'lock-busy' } }
  return { ok: true, action: 'added', alarm: row }
}

/** 到点且还没 fire 的（含 grace 内的；只查询，不投递）。 */
export function due({ now = Date.now() } = {}) {
  if (!layerEnabled()) return []
  const nowMs = nowOf(now)
  return load()
    .filter((x) => x && x.state === 'pending' && Number(x.dueAt || 0) <= nowMs)
    .sort((a, b) => Number(a.dueAt || 0) - Number(b.dueAt || 0))
}

/**
 * 把 intents 里"今天真做成（state=done 且带证据）"的结算搬进做对的本本。
 * 只读 intents.json，不碰 intents.mjs 的状态机。
 */
export function syncWins({ now = Date.now(), limit = 5 } = {}) {
  const nowMs = nowOf(now)
  const day = dayKey(nowMs)
  const j = readJson(intentsPath(), null)
  const items = Array.isArray(j?.items) ? j.items : []
  const todays = items
    .filter((x) => x && x.state === 'done' && Number(x.doneAt || 0) && dayKey(Number(x.doneAt)) === day)
    .sort((a, b) => Number(a.doneAt || 0) - Number(b.doneAt || 0))
    .slice(-Math.max(1, Number(limit) || 5))
  let added = 0
  for (const x of todays) {
    const row = wins.add({
      source: 'intent',
      ref: x.id,
      text: `${x.object || x.text || ''}`,
      evidence: x.verifyState?.evidence || [],
      prov: `intent:${x.verify || ''}`,
      at: Number(x.doneAt) || nowMs,
    })
    if (row) added++
  }
  return { added, considered: todays.length }
}

/** deliver 回调的入参：CLI 打印、QQ 发送都只认这几个字段。 */
function deliverPayload(action) {
  return { kind: action.kind, alarm: action.alarm, text: action.text, ...(action.extra || {}) }
}

/**
 * 先算"这一轮该投什么、状态怎么变"，不写盘（catchUp / catchUpAsync 共用）。
 * 唯一的副作用是首钟的 syncWins（幂等去重）。
 */
function planCatchUp(nowMs) {
  const cfg = settings()
  const graceMs = cfg.graceMin * 60_000
  const patrolMs = cfg.patrolAfterMin * 60_000
  const actions = []
  const skipped = []

  const firesBefore = loadFires()
  const today = dayKey(nowMs)
  let firstDueToday = !firesBefore.some((f) => f && f.kind === 'due' && Number(f.at) && dayKey(Number(f.at)) === today)
  let catchUps = 0

  for (const a of load()) {
    if (!a || !a.id || a.state === 'acked') continue
    const dueAt = Number(a.dueAt || 0)
    if (!dueAt || dueAt > nowMs) continue
    const late = nowMs - dueAt

    if (a.state === 'pending') {
      // ① 准点：正常投一次
      if (late <= graceMs) {
        let text = String(a.text || '')
        if (firstDueToday) {
          // 首钟：先结算今天做成的意图，再把"做对的本本"贴在投递正文前
          try { syncWins({ now: nowMs }) } catch {}
          const block = wins.promptBlock()
          if (block) text = `${block}\n\n${text}`
          firstDueToday = false
        }
        actions.push({
          kind: 'due', alarm: a, text,
          change: { state: 'fired', firedAt: nowMs, lastKind: 'due', checkCount: Number(a.checkCount || 0) + 1 },
        })
        continue
      }

      // ② 睡过头一点：补投一次（一次唤醒最多 maxCatchUp 条）
      if (late <= patrolMs) {
        if (catchUps >= cfg.maxCatchUp) {
          skipped.push({ id: a.id, reason: 'max-catchup' })
          continue
        }
        catchUps++
        actions.push({
          kind: 'catchup', alarm: a, text: `补一下：${a.text || ''}`,
          change: { state: 'fired', firedAt: nowMs, lastKind: 'catchup', checkCount: Number(a.checkCount || 0) + 1 },
        })
        continue
      }

      // ③ 睡了一整天：只发一次巡更，附带欠账
      const todo = todoOf(nowMs)
      actions.push({
        kind: 'patrol', alarm: a, text: patrolText(a, todo, nowMs), extra: { todo },
        change: { state: 'missed', patrolAt: nowMs, lastKind: 'patrol', checkCount: Number(a.checkCount || 0) + 1 },
      })
      continue
    }

    // ④ 投过但一直没 ack：从投递时刻起又过了巡更线，补一次巡更（只一次）
    const firedAt = Number(a.firedAt || a.dueAt)
    if ((a.state === 'fired' || a.state === 'missed') && !a.patrolAt && nowMs > firedAt + patrolMs) {
      const todo = todoOf(nowMs)
      actions.push({
        kind: 'patrol', alarm: a, text: patrolText(a, todo, nowMs), extra: { todo },
        change: {
          patrolAt: nowMs,
          lastKind: 'patrol',
          checkCount: Number(a.checkCount || 0) + 1,
          state: a.state === 'missed' ? 'missed' : 'fired',
        },
      })
    }
  }
  return { actions, skipped }
}

/** 投递结果已知后落账：先推进状态（防重复投递），再补审计行。 */
function commitCatchUp(plan, flags, nowMs) {
  const out = { delivered: [], patrol: [], skipped: plan.skipped }
  const changes = new Map()
  const rows = []
  plan.actions.forEach((action, i) => {
    const row = fireRow(action.kind, action.alarm, action.text, flags[i], nowMs, action.extra || {})
    rows.push(row)
    if (action.kind === 'patrol') out.patrol.push(row)
    else out.delivered.push(row)
    changes.set(action.alarm.id, action.change)
  })
  saveChanges(changes, nowMs)
  for (const row of rows) appendJsonl(alarmFiresPath(), row)
  return out
}

/**
 * 唤醒补做（睡眠场景）。
 * @returns {{delivered:object[], patrol:object[], skipped:object[]}}
 *   delivered —— 正常投 + 补投的 fire 行；patrol —— 巡更 fire 行；skipped —— 被 maxCatchUp 挡下的
 */
export function catchUp({ now = Date.now(), deliver = null } = {}) {
  if (!layerEnabled()) return { delivered: [], patrol: [], skipped: [] }
  const nowMs = nowOf(now)
  const plan = planCatchUp(nowMs)
  const flags = plan.actions.map((a) => callDeliver(deliver, deliverPayload(a)))
  return commitCatchUp(plan, flags, nowMs)
}

/**
 * catchUp 的异步版：投递要 await 真实结果（QQ 私聊发送），delivered 记账才是真的。
 * 先算计划 → 逐条 await → 再落账；抛错/返回 false 的那条记 delivered=false，其余照投。
 * @returns {Promise<{delivered:object[], patrol:object[], skipped:object[]}>}
 */
export async function catchUpAsync({ now = Date.now(), deliver = null } = {}) {
  if (!layerEnabled()) return { delivered: [], patrol: [], skipped: [] }
  const nowMs = nowOf(now)
  const plan = planCatchUp(nowMs)
  const flags = []
  for (const action of plan.actions) {
    if (typeof deliver !== 'function') { flags.push(false); continue }
    try { flags.push((await deliver(deliverPayload(action))) !== false) } catch { flags.push(false) }
  }
  return commitCatchUp(plan, flags, nowMs)
}

/** 先算"这一轮巡更要投什么"，不写盘。 */
function planPatrol(nowMs) {
  const patrolMs = settings().patrolAfterMin * 60_000
  const eligible = load().filter((a) => a && a.id && a.state !== 'acked'
    && Number(a.dueAt || 0) && nowMs > Number(a.dueAt) + patrolMs
    && !a.patrolAt)
  if (!eligible.length) return null

  const todo = todoOf(nowMs)
  const lines = eligible.slice(0, 6).map((a) => {
    const lateH = Math.max(1, Math.round((nowMs - Number(a.dueAt)) / 3600_000))
    return `· ${a.text || ''}（错过 ${lateH} 小时）`
  })
  if (eligible.length > 6) lines.push(`· 还有 ${eligible.length - 6} 条…`)
  const tail = todoText(todo)
  const text = `巡更：有 ${eligible.length} 件到点了没回音\n${lines.join('\n')}${tail ? `\n${tail}` : ''}`
  return { eligible, todo, text }
}

function commitPatrol(plan, delivered, nowMs) {
  const out = { delivered: [], patrol: [], skipped: [] }
  const changes = new Map()
  for (const a of plan.eligible) {
    out.patrol.push(fireRow('patrol', a, plan.text, delivered, nowMs, { todo: plan.todo }))
    changes.set(a.id, {
      state: a.state === 'fired' ? 'fired' : 'missed',
      patrolAt: nowMs,
      lastKind: 'patrol',
      checkCount: Number(a.checkCount || 0) + 1,
    })
  }
  saveChanges(changes, nowMs)
  for (const row of out.patrol) appendJsonl(alarmFiresPath(), row)
  return out
}

const patrolPayload = (plan) => ({ kind: 'patrol', alarm: plan.eligible[0], alarms: plan.eligible, text: plan.text, todo: plan.todo })

/**
 * 单独巡更：把未 ack 且已过巡更线的条目合成一条巡更消息 + 欠账。
 * 同一批在本轮一次投递；每条各自记 fire、各自推进 patrolAt，之后不再重发。
 */
export function patrol({ now = Date.now(), deliver = null } = {}) {
  if (!layerEnabled()) return { delivered: [], patrol: [], skipped: [] }
  const nowMs = nowOf(now)
  const plan = planPatrol(nowMs)
  if (!plan) return { delivered: [], patrol: [], skipped: [] }
  const delivered = callDeliver(deliver, patrolPayload(plan))
  return commitPatrol(plan, delivered, nowMs)
}

/** patrol 的异步版（QQ 发送用）：await 真实结果后再落账。 */
export async function patrolAsync({ now = Date.now(), deliver = null } = {}) {
  if (!layerEnabled()) return { delivered: [], patrol: [], skipped: [] }
  const nowMs = nowOf(now)
  const plan = planPatrol(nowMs)
  if (!plan) return { delivered: [], patrol: [], skipped: [] }
  let delivered = false
  if (typeof deliver === 'function') {
    try { delivered = (await deliver(patrolPayload(plan))) !== false } catch { delivered = false }
  }
  return commitPatrol(plan, delivered, nowMs)
}

/** 结算：写 acks、state='acked'；ack 过的不再 due/patrol。 */
export function ack(id, { evidence = [], now = Date.now() } = {}) {
  const nowMs = nowOf(now)
  const proofs = evList(evidence)
  let result = { ok: false, reason: 'not-found' }
  try {
    mutateJson(alarmsPath(), { items: [] }, (cur) => {
      const items = Array.isArray(cur?.items) ? cur.items : []
      const x = items.find((i) => i && i.id === id)
      if (!x) { result = { ok: false, reason: 'not-found' }; return undefined }
      if (x.state === 'acked') { result = { ok: true, action: 'already-acked', alarm: x }; return undefined }
      const next = {
        ...x,
        acks: [...(Array.isArray(x.acks) ? x.acks : []), { at: nowMs, evidence: proofs }],
        state: 'acked',
        ackedAt: nowMs,
        lastKind: 'ack',
      }
      result = { ok: true, action: 'acked', alarm: next }
      return { items: items.map((i) => (i.id === id ? next : i)), updatedAt: nowMs }
    })
  } catch { return { ok: false, reason: 'lock-busy' } }
  return result
}

/** 列出全部；state 可以是单个状态或数组。 */
export function list({ state = '' } = {}) {
  const items = load()
  if (!state) return items
  const want = Array.isArray(state) ? state.map(String) : [String(state)]
  return items.filter((x) => x && want.includes(x.state))
}

export function stats({ now = Date.now() } = {}) {
  const nowMs = nowOf(now)
  const cfg = settings()
  const items = load()
  const by = {}
  for (const x of items) by[x.state] = (by[x.state] || 0) + 1
  const fires = loadFires()
  const today = dayKey(nowMs)
  const todays = fires.filter((f) => f && Number(f.at) && dayKey(Number(f.at)) === today)
  return {
    total: items.length,
    byState: by,
    pendingDue: due({ now: nowMs }).length,
    overdue: items.filter((x) => x && x.state !== 'acked'
      && Number(x.dueAt || 0) && nowMs > Number(x.dueAt) + cfg.patrolAfterMin * 60_000).length,
    firesToday: todays.length,
    deliveredToday: todays.filter((f) => f.delivered).length,
    lastFireAt: fires.length ? Number(fires[fires.length - 1].at || 0) : 0,
  }
}
