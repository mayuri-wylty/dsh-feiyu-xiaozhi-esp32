// brain/episode-store —— L1 情景的增量索引（v4 §3.4 性能）。
//
// 旧 allEpisodes() 每次都要把全部分片读一遍再排序（60k 行 1~2 秒），
// 每条消息 ingest 一次就全量扫一次 —— 10 万条以后必然塌。
//
// 这里做三件事：
//   1. 每个分片记住已读到的字节偏移，别的进程追加了只读**新增的那一段**；
//   2. 行一进来就进 byId / byChat / byDay 三个索引，召回不再遍历全量；
//   3. 自己 append 成功后直接进内存，不触发重读。
// 文件被轮转/截断（size < offset）才整份重读重建，属于异常路径。
import fs from 'node:fs'
import path from 'node:path'
import { appendJsonl, listFiles, fileInfo } from './json.mjs'
import { epDir, epFile, dayName } from './paths.mjs'

const EP_RE = /^\d{4}-\d{2}\.jsonl$/

const state = {
  files: new Map(),      // file -> { offset, size, mtime, rows: [] }
  rows: [],
  byId: new Map(),
  byChat: new Map(),
  byDay: new Map(),
  chatDirty: new Set(),
  sorted: true,
}

const chatOf = (ep) => String(ep?.where?.chat ?? ep?.chatId ?? '')
const atOf = (ep) => Number(ep?.at ?? ep?.ts ?? 0) || 0

function addRow(ep) {
  const id = String(ep?.id || '')
  if (!id || state.byId.has(id)) return false
  state.rows.push(ep)
  state.byId.set(id, ep)
  const c = chatOf(ep)
  if (!state.byChat.has(c)) state.byChat.set(c, [])
  state.byChat.get(c).push(ep)
  state.chatDirty.add(c)
  const d = dayName(atOf(ep))
  if (!state.byDay.has(d)) state.byDay.set(d, [])
  state.byDay.get(d).push(ep)
  const prev = state.rows[state.rows.length - 2]
  if (prev && atOf(prev) > atOf(ep)) state.sorted = false
  return true
}

function clearAll() {
  state.files.clear()
  state.rows = []
  state.byId.clear()
  state.byChat.clear()
  state.byDay.clear()
  state.chatDirty.clear()
  state.sorted = true
}

/** 读文件 [offset, size) 的完整行；返回 {rows, offset}。 */
function readTail(file, offset) {
  let fd = null
  try {
    fd = fs.openSync(file, 'r')
    const size = fs.fstatSync(fd).size
    if (offset > size) return { rows: [], offset: 0, truncated: true }
    if (offset === size) return { rows: [], offset, truncated: false }
    const buf = Buffer.alloc(size - offset)
    fs.readSync(fd, buf, 0, buf.length, offset)
    let text = buf.toString('utf8')
    // 只消费到最后一个换行：写者可能正写到一半
    const lastNl = text.lastIndexOf('\n')
    if (lastNl < 0) return { rows: [], offset, truncated: false }
    text = text.slice(0, lastNl)
    const rows = []
    for (const line of text.split('\n')) {
      const s = line.trim()
      if (!s) continue
      try { rows.push(JSON.parse(s)) } catch { /* 坏行跳过 */ }
    }
    return { rows, offset: offset + Buffer.byteLength(text, 'utf8') + 1, truncated: false }
  } catch { return { rows: [], offset, truncated: false } }
  finally { try { if (fd !== null) fs.closeSync(fd) } catch {} }
}

/** 把外部写入追进来（只读新增段）。 */
export function refresh() {
  const files = listFiles(epDir(), EP_RE).map((f) => path.join(epDir(), f))
  const alive = new Set(files)
  let rebuilt = false

  // 分片被删/轮转：整份重建（异常路径）
  for (const f of [...state.files.keys()]) {
    if (!alive.has(f)) { rebuilt = true; break }
  }
  if (rebuilt) { clearAll(); for (const f of files) state.files.set(f, { offset: 0, size: 0, mtime: 0, rows: [] }) }
  for (const f of files) if (!state.files.has(f)) state.files.set(f, { offset: 0, size: 0, mtime: 0, rows: [] })

  for (const [file, st] of state.files) {
    const info = fileInfo(file)
    if (!info.exists) continue
    if (info.size === st.size && info.mtime === st.mtime) continue
    const tail = readTail(file, st.offset)
    if (tail.truncated) {
      // 文件变短：整份重读
      clearAll()
      for (const f of files) state.files.set(f, { offset: 0, size: 0, mtime: 0, rows: [] })
      refresh()
      return
    }
    st.offset = tail.offset
    st.size = info.size
    st.mtime = info.mtime
    for (const row of tail.rows) {
      if (addRow(row)) st.rows.push(row)
    }
  }
}

function ensureSorted() {
  if (state.sorted) return
  state.rows.sort((a, b) => atOf(a) - atOf(b))
  state.sorted = true
}

function ensureChatSorted(chat) {
  if (!state.chatDirty.has(chat)) return
  const arr = state.byChat.get(chat)
  if (arr) arr.sort((a, b) => atOf(a) - atOf(b))
  state.chatDirty.delete(chat)
}

/** 写一条情景（行永不改写）。返回是否新增。 */
export function append(ep) {
  if (!ep?.id || state.byId.has(ep.id)) return false
  const file = epFile(new Date(atOf(ep) || Date.now()))
  // 先记下"我们写之前文件有多长"，再 refresh。
  // 顺序不能反：若先 refresh 再取长度，中间别进程写的行会被算进 before，永久跳过。
  const before = fileInfo(file).size
  refresh()
  let st = state.files.get(file)
  if (!st) { st = { offset: 0, size: 0, mtime: 0, rows: [] }; state.files.set(file, st) }
  if (!appendJsonl(file, ep)) return false
  // 游标停在本行之前：下一次 refresh 会从行首重读（addRow 按 id 去重），
  // 顺带把期间别进程写进来的行一并吞掉，不会从半行开始解析。
  st.offset = before
  if (addRow(ep)) { st.rows.push(ep); return true }
  return false
}

/* ── 读 ───────────────────────────────────────────────────────────── */

export function all() {
  refresh()
  ensureSorted()
  return state.rows
}

export function byId(id) {
  refresh()
  return state.byId.get(String(id || '')) || null
}

export function has(id) {
  return byId(id) !== null
}

export function recent({ hours = 26, now = Date.now(), limit = 0 } = {}) {
  refresh()
  ensureSorted()
  const from = Number(now) - Number(hours) * 3600_000
  let lo = 0, hi = state.rows.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (atOf(state.rows[mid]) < from) lo = mid + 1
    else hi = mid
  }
  const out = state.rows.slice(lo)
  return limit > 0 ? out.slice(-limit) : out
}

export function byChat(chat, { limit = 0 } = {}) {
  refresh()
  const c = String(chat ?? '')
  ensureChatSorted(c)
  const arr = state.byChat.get(c) || []
  return limit > 0 ? arr.slice(-limit) : arr.slice()
}

export function byDay(day) {
  refresh()
  return (state.byDay.get(dayName(day)) || []).slice()
}

export function stats() {
  refresh()
  return {
    rows: state.rows.length,
    chats: state.byChat.size,
    days: state.byDay.size,
    files: state.files.size,
  }
}

/** 测试用：丢掉内存状态，下次读重建。 */
export function reset() {
  clearAll()
}
