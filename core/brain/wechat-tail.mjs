// brain/wechat-tail —— 跟着读生产微信 bot 写的 per-contact JSONL（v4 §5.2，T2）。
//
// 为什么不改生产 Python：D:/wechat-bot/ 是真的在替主人干活的那个进程，仓库里的
// wechat/wechat_bot.py 只是副本。Node 侧只读 `~/.feiyu-ai/wechat/<wxid>/episodes.jsonl`，
// 把新增行变成事件丢进 inbox，由既有 ingest 落 L1 —— 写路径始终只有一条。
//
// 三条硬规矩：
//   1. 一个联系人 = 一个事件流 = 一个 inbox 写者（proc=wechat-tail-<wxid前8位>），
//      绝不把两个联系人的内容拼进同一行；
//   2. 游标在 brain/inbox/.tail-<safe(wxid)>.json，只前进到"完整读完的那一行"，
//      写者正写到一半时不消费；文件变短（轮转/重写）从 0 重读；
//   3. 同一行重复读不会产生第二条情景：事件 id 由 wire 确定性生成，ingest 按 ep id 去重；
//      poll 自己再按 ev id 在**本次读取**内去重，避免一批里重复 emit。
//
// 根目录 wechat/episodes.jsonl 是 Python 的 share 混合流（可选）：按 row.chatId 分流；
// 已有 per-contact 目录的联系人直接跳过（那份 share 一定是联系人文件的重复拷贝），
// 只在联系人目录缺失时兜底，避免同一句话被两个来源各算一次。
import fs from 'node:fs'
import path from 'node:path'
import { dataPath } from '../lib/paths.mjs'
import { config } from '../lib/config.mjs'
import { platformOn, liveConfig } from '../lib/platforms.mjs'
import { ensureDir, fileInfo, readJson, writeJsonAtomic } from './json.mjs'
import { inboxDir } from './paths.mjs'
import * as wire from './wire.mjs'
import * as event from './event.mjs'
import * as episode from './episode.mjs'
import { legacyFingerprintOf } from './migrate.mjs'

const ROOT_KEY = '__root__'

/** Python Memory._safe 的同款规则（wxid → 目录名 / 游标名）。 */
export const safeName = (s) => String(s || '').replace(/[^\w.@-]/g, '_').slice(0, 80) || 'misc'

export const wechatDir = () => dataPath('wechat')
export const rootFile = () => path.join(wechatDir(), 'episodes.jsonl')
export const cursorPath = (key) => path.join(inboxDir(), `.tail-${safeName(key)}.json`)

/**
 * 微信平台开关关没关（契约 §9）：只认权威开关 `platforms.wechat`。
 * 没有这一项（没跑过迁移 / 读不到配置）按「开」处理 —— 旧配置的 `wechat.enabled=false`
 * 表示"不随 DSH 自启"，不是平台关闭；脑自己的 `brain.wechat.mode` 是另一层（见 poll）。
 */
function platformOff() {
  const cfg = liveConfig()                                // 读失败按「开」处理（liveConfig 已 try/catch）
  if (typeof cfg?.platforms?.wechat !== 'boolean') return false
  return platformOn(cfg, 'wechat') === false
}

/** 微信 tail 相关配置（每次现读：改配置立刻生效）。 */
export function configOf(cfg = config()) {
  const b = cfg.brain || {}
  const w = b.wechat || {}
  return {
    enabled: b.enabled !== false,
    mode: w.mode === 'off' || w.mode === false ? 'off' : 'audience',
    source: String(w.source || 'tail'),
    ownerIds: (Array.isArray(b.ownerIds) ? b.ownerIds : []).map(String).filter(Boolean),
    pollSec: Math.max(1, Number(w.pollSec) || 15),
    autoTail: w.autoTail !== false,   // qq-server 启动时自动拉起常驻跟读
  }
}

/** 每个联系人一个目录：wechat/<safe(wxid)>/episodes.jsonl。 */
export function contacts() {
  const base = wechatDir()
  let ents = []
  try { ents = fs.readdirSync(base, { withFileTypes: true }) } catch { return [] }
  const out = []
  for (const e of ents) {
    if (!e.isDirectory()) continue
    const dir = path.join(base, e.name)
    const file = path.join(dir, 'episodes.jsonl')
    if (fileInfo(file).exists) out.push({ wxid: e.name, dir, file })
  }
  return out.sort((a, b) => a.wxid.localeCompare(b.wxid))
}

/** 读文件 [offset, size) 的完整行；行尾带各自消费后的绝对偏移。 */
function readNew(file, offset) {
  const info = fileInfo(file)
  if (!info.exists) {
    return { exists: false, rotated: false, rows: [], offset: Number(offset) || 0, size: 0, mtime: 0 }
  }
  let off = Math.max(0, Number(offset) || 0)
  const rotated = info.size < off
  if (rotated) off = 0
  if (info.size === off) {
    return { exists: true, rotated, rows: [], offset: off, size: info.size, mtime: info.mtime }
  }
  let fd = null
  try {
    fd = fs.openSync(file, 'r')
    const size = fs.fstatSync(fd).size
    if (size < off) off = 0
    const buf = Buffer.alloc(Math.max(0, size - off))
    fs.readSync(fd, buf, 0, buf.length, off)
    let text = buf.toString('utf8')
    // 只消费到最后一个换行：Python 可能正写到一半（CRLF 也一并算进去）
    const lastNl = text.lastIndexOf('\n')
    if (lastNl < 0) {
      return { exists: true, rotated, rows: [], offset: off, size, mtime: info.mtime }
    }
    text = text.slice(0, lastNl)
    const rows = []
    let cursor = off
    for (const line of text.split('\n')) {
      cursor += Buffer.byteLength(line, 'utf8') + 1
      const s = line.trim()
      if (!s) continue
      let row = null
      try { row = JSON.parse(s) } catch { /* 坏行跳过，游标仍然越过它 */ }
      rows.push({ row, endOffset: cursor })
    }
    return { exists: true, rotated, rows, offset: cursor, size, mtime: info.mtime }
  } catch {
    return { exists: true, rotated, rows: [], offset: off, size: info.size, mtime: info.mtime }
  } finally {
    try { if (fd !== null) fs.closeSync(fd) } catch {}
  }
}

/** 文件最后一行的 ts（status 里给"最后时间"用，不依赖游标）。 */
function lastTsOf(file) {
  let fd = null
  try {
    const st = fs.statSync(file)
    const want = Math.min(st.size, 16 * 1024)
    if (!want) return 0
    fd = fs.openSync(file, 'r')
    const buf = Buffer.alloc(want)
    fs.readSync(fd, buf, 0, want, Math.max(0, st.size - want))
    const lines = buf.toString('utf8').split('\n').map((s) => s.trim()).filter(Boolean)
    for (let i = lines.length - 1; i >= 0; i--) {
      try {
        const r = JSON.parse(lines[i])
        const ts = Number(r?.ts ?? r?.at ?? r?.time) || 0
        if (ts) return ts
      } catch {}
    }
    return 0
  } catch { return 0 }
  finally { try { if (fd !== null) fs.closeSync(fd) } catch {} }
}

/**
 * 一行 → 一个事件。先 normalizeLoose（旧格式搬运），再 wire.normalize（确定性 id + vis），
 * 最后 event.emit 进 inbox（proc 按联系人分开，单文件单写者）。
 */
function emitRow(row, { proc, wxid, chatId, ownerIds, mode, now, seen }) {
  const src = { ...row }
  if (chatId) src.chatId = chatId
  if (wxid) {
    if (!src.platform) src.platform = 'wechat'
    if (!src.wxid) src.wxid = wxid
  }
  // Python 的 per-contact 行同时写 content 和 text；share 行只有 text。
  if (src.text === undefined || src.text === null || src.text === '') {
    const alt = row.content ?? row.summary ?? ''
    if (alt !== '') src.text = String(alt)
  }
  // 与 brain migrate 共用同一套旧行指纹：同一行历史先迁移还是先 tail，都落到同一个 ep。
  // 字段取值必须逐字对齐 migrate.looseOf（hashPlat/hashChat 用的是**原始行**字段，
  // 不是补全后的 platform/chatId），否则 share 混合流里的无平台行会对不上。
  if (!src.msgId) {
    const fpText = String(row.text || row.summary || src.text || '')
    const isContact = Boolean(wxid)
    src.msgId = `legacy:${legacyFingerprintOf({
      ts: Number(src.ts ?? src.at ?? src.time) || 0,
      platform: String(row.platform || '').toLowerCase() || (isContact ? 'wechat' : ''),
      chatId: isContact ? chatId : String(row.chatId || ''),
      role: String(row.role || ''),
      text: fpText,
    })}`
  }
  const loose = wire.normalizeLoose(src, { proc, now })
  loose.proc = proc
  const n = wire.normalize(loose, { ownerIds, wechat: mode, now })
  if (!n.ok) return { status: 'rejected', reason: n.reason }
  if (seen.has(n.event.ev)) return { status: 'duplicate' }
  seen.add(n.event.ev)
  // event.emit 会再归一化一次；显式带上确定性 ev，保证重放/配置微差时 id 不变。
  const r = event.emit({ ...loose, ev: n.event.ev })
  if (!r.ok) return { status: 'rejected', reason: r.reason }
  return { status: 'emitted', event: r.event }
}

/**
 * 扫一轮新增行并 emit 进 inbox（同步、不落 ep）。
 * @param {{now?:number, limit?:number}} opts limit = 本次最多处理多少行（保证总能前进）
 * @returns {{ok:boolean, skipped:boolean, reason:string, contacts:number, emitted:number,
 *            rejected:number, duplicates:number, processed:number, files:Array}}
 */
export function poll({ now = Date.now(), limit = 500 } = {}) {
  const out = {
    ok: true, skipped: false, reason: '', at: now,
    contacts: 0, emitted: 0, rejected: 0, duplicates: 0, processed: 0, files: [],
  }
  // 平台关着 = 彻底静默：不读生产文件、不写 inbox、不动游标（一个字节都不碰）
  if (platformOff()) { out.skipped = true; out.reason = 'platform-off'; return out }
  const wc = configOf()
  if (!wc.enabled) { out.skipped = true; out.reason = 'brain-off'; return out }
  if (wc.mode === 'off') { out.skipped = true; out.reason = 'wechat-off'; return out }
  if (wc.source !== 'tail') { out.skipped = true; out.reason = 'source-not-tail'; return out }

  ensureDir(inboxDir())
  const list = contacts()
  const covered = new Set(list.map((c) => safeName(c.wxid)))
  out.contacts = list.length
  const seen = new Set()
  let left = Math.max(1, Number(limit) || 500)

  function drain(key, file, { wxid = '', root = false } = {}) {
    const cur = readJson(cursorPath(key), {}) || {}
    const read = readNew(file, cur.offset)
    if (!read.exists) return
    let endOffset = read.offset
    let lastAt = Number(cur.lastAt) || 0
    let processed = 0, emitted = 0, rejected = 0, duplicates = 0
    for (const item of read.rows) {
      if (left <= 0) break
      left--
      processed++
      endOffset = item.endOffset   // 只越过真正处理过的行
      if (!item.row) { rejected++; out.rejected++; continue }
      const row = item.row
      const ts = Number(row.ts ?? row.at ?? row.time) || 0
      if (ts > lastAt) lastAt = ts

      let chatId = ''
      let proc = ''
      let rowWxid = ''
      if (root) {
        // 混合流：按 row.chatId 分流，绝不把两行并成一个事件
        chatId = String(row.chatId ?? (row.wxid ? `wechat:${row.wxid}` : ''))
        rowWxid = chatId.startsWith('wechat:') ? chatId.slice(7) : String(row.wxid || '')
        if (!chatId && !rowWxid) { rejected++; out.rejected++; continue }
        if (rowWxid && covered.has(safeName(rowWxid))) { duplicates++; out.duplicates++; continue }  // per-contact 已有权威副本
        proc = `wechat-tail-${safeName(rowWxid || chatId).slice(0, 8)}`
      } else {
        chatId = `wechat:${wxid}`
        rowWxid = wxid
        proc = `wechat-tail-${safeName(wxid).slice(0, 8)}`
      }

      const r = emitRow(row, {
        proc, wxid: root ? '' : wxid, chatId,
        ownerIds: wc.ownerIds, mode: wc.mode, now, seen,
      })
      if (r.status === 'emitted') { emitted++; out.emitted++ }
      else if (r.status === 'duplicate') { duplicates++; out.duplicates++ }
      else { rejected++; out.rejected++ }
    }
    writeJsonAtomic(cursorPath(key), {
      offset: endOffset,
      size: read.size,
      mtime: read.mtime,
      at: now,
      lastAt,
    })
    out.processed += processed
    out.files.push({
      key, file: path.basename(file), root,
      processed, emitted, rejected, duplicates,
      offset: endOffset, size: read.size, pending: Math.max(0, read.size - endOffset),
    })
  }

  for (const c of list) {
    if (left <= 0) break
    drain(c.wxid, c.file, { wxid: c.wxid })
  }
  if (left > 0 && fileInfo(rootFile()).exists) drain(ROOT_KEY, rootFile(), { root: true })
  return out
}

/**
 * 跟读一轮 + 立刻消费 inbox：qq-server 常驻循环用这一版，微信新消息不等 60s 心跳就进 L1。
 * 都在本进程同步完成；ingest 失败不抛 —— 事件仍在 inbox，下一轮 tick 会兜底。
 */
export function pump({ now = Date.now(), limit = 500 } = {}) {
  const r = poll({ now, limit })
  if (!r.skipped && r.emitted > 0) {
    try { episode.ingest({ limit: 200 }) } catch {}
  }
  return r
}

/* ── 常驻跟读（qq-server 启动时拉起；不需要额外守护进程） ───────────── */

let AUTO = null

export function autoStatus(now = Date.now()) {
  if (!AUTO) return { running: false, at: now }
  return {
    running: true, every: AUTO.every, startedAt: AUTO.startedAt, at: now,
    polls: AUTO.polls, emitted: AUTO.emitted, rejected: AUTO.rejected,
    lastAt: AUTO.lastAt, last: AUTO.last,
  }
}

export function autoStop() {
  if (!AUTO) return { stopped: false }
  try { clearInterval(AUTO.timer) } catch {}
  AUTO = null
  return { stopped: true }
}

/**
 * 启动常驻跟读。重复调用返回 already；配置不允许时返回原因，不抛。
 * 首轮同步执行（启动即补齐睡眠期间的新行），之后每 pollSec 秒一轮。
 * mode/source 每轮由 poll() 现读，热改成 off / 非 tail 会立刻 no-op。
 */
export function autoStart({ log = () => {}, intervalMs = 0, now = Date.now() } = {}) {
  // 平台关着时直接返回，不设定时器（运行中的定时器由 poll 每轮 no-op 兜住）
  if (platformOff()) return { started: false, reason: 'platform-off' }
  if (AUTO) return { started: false, reason: 'already', every: AUTO.every }
  const wc = configOf()
  if (!wc.enabled) return { started: false, reason: 'brain-off' }
  if (!wc.autoTail) return { started: false, reason: 'auto-tail-off' }
  if (wc.mode === 'off') return { started: false, reason: 'wechat-off' }
  if (wc.source !== 'tail') return { started: false, reason: 'source-not-tail' }
  const every = Math.max(50, Number(intervalMs) || wc.pollSec * 1000)
  const state = {
    timer: null, every, startedAt: Number(now) || Date.now(),
    polls: 0, emitted: 0, rejected: 0, lastAt: 0, last: null,
  }
  AUTO = state
  const run = () => {
    const at = Date.now()
    try {
      const r = pump({ now: at })
      state.polls++
      state.lastAt = at
      state.emitted += r.emitted || 0
      state.rejected += r.rejected || 0
      state.last = {
        contacts: r.contacts, processed: r.processed, emitted: r.emitted,
        duplicates: r.duplicates, rejected: r.rejected, skipped: r.skipped, reason: r.reason,
      }
      if (r.emitted > 0 || r.rejected > 0) {
        log(`[wechat-tail] 跟读：处理 ${r.processed} 行 · 新事件 ${r.emitted} · 拒收 ${r.rejected}`)
      }
    } catch (e) {
      state.lastAt = at
      log(`[wechat-tail] 跟读异常：${String(e?.message || e)}`)
    }
  }
  run()
  state.timer = setInterval(run, every)
  try { state.timer.unref?.() } catch {}
  return { started: true, every, first: state.last }
}

/**
 * 每个联系人的游标状态（面板/CLI 用）。
 * @returns {{enabled:boolean, mode:string, source:string, at:number,
 *            contacts:Array, root:object, totalPending:number}}
 */
export function status({ now = Date.now() } = {}) {
  const wc = configOf()
  const statOf = (key, file, root = false) => {
    const info = fileInfo(file)
    const cur = readJson(cursorPath(key), {}) || {}
    const rawOffset = Math.max(0, Number(cur.offset) || 0)
    const offset = info.size < rawOffset ? 0 : rawOffset
    return {
      key,
      wxid: root ? '' : key,
      root,
      file: file,
      exists: info.exists,
      offset,
      size: info.size,
      pending: Math.max(0, info.size - offset),
      lastAt: Number(cur.lastAt) || (info.exists ? lastTsOf(file) : 0),
      polledAt: Number(cur.at) || 0,
    }
  }
  const list = contacts().map((c) => statOf(c.wxid, c.file))
  const root = statOf(ROOT_KEY, rootFile(), true)
  return {
    enabled: wc.enabled && wc.mode !== 'off' && wc.source === 'tail',
    mode: wc.mode,
    source: wc.source,
    at: now,
    contacts: list,
    root,
    totalPending: list.reduce((n, x) => n + x.pending, 0) + root.pending,
  }
}
