// brain/store —— 写锁 + 原子事务（v3 的 I1「单写者」在这里落地）。
//
// 设计取舍（为什么不搞一个中心进程）：
//   本机没有服务管理器、机器还会睡眠，多一个常驻进程就多一种"半夜没了"的故障。
//   单写者的实质是"同一时刻只有一个写者"，用**带 TTL 的写锁 + temp/rename** 就能保证，
//   而每个 IO 进程只写自己的 inbox 分片（天然单写者）。
//
// 锁的语义：
//   · 只有短事务持锁（读-改-写一份 JSON），持锁期间不做网络/LLM。
//   · 持锁进程死了 → pid 探活失败或 ts 超过 staleMs → 下一个人直接接管。
import fs from 'node:fs'
import path from 'node:path'
import { ensureDir, readJson, writeJsonAtomic, shortHash } from './json.mjs'
import { lockPath } from './paths.mjs'

const sab = new Int32Array(new SharedArrayBuffer(4))
export function sleepSync(ms) {
  try { Atomics.wait(sab, 0, 0, Math.max(1, ms)) } catch { const t = Date.now(); while (Date.now() - t < ms) { /* spin */ } }
}

function alive(pid) {
  try { process.kill(Number(pid), 0); return true } catch (e) { return e && e.code === 'EPERM' }
}

/** 锁文件空/半写时的宽限期：别立刻判 stale 把别人刚抢到的锁删掉。 */
const LOCK_GRACE_MS = 1500

/** 读锁文件（内容 + 年龄）；读不到返回 null。 */
function readLockFile(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8')
    let hold = null
    try { hold = JSON.parse(raw) } catch {}
    let age = Infinity
    try { age = Date.now() - fs.statSync(file).mtimeMs } catch {}
    return { raw, hold, age }
  } catch { return null }
}

/** 锁是否可接管：持有者已死 / 超过 staleMs / 空或坏内容且超过宽限期。读不到（刚释放）不算 stale，直接重试 wx。 */
function lockStale(info, staleMs) {
  if (!info) return false
  const { hold, age } = info
  if (!hold || !hold.pid || !hold.ts) return age > LOCK_GRACE_MS
  return (Date.now() - Number(hold.ts) > staleMs) || !alive(hold.pid)
}

/** 一次写入创建锁文件（wx，没有「先建空文件再写内容」的窗口）。已存在返回 false，其它错误抛出。 */
function createLockFile(file, name) {
  try {
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, ts: Date.now(), name }), { flag: 'wx' })
    return true
  } catch (e) {
    if (e && e.code === 'EEXIST') return false
    throw e
  }
}

/** 内容没变才删，避免误删刚被别人接管的新锁。 */
function removeIfSame(file, info) {
  const again = readLockFile(file)
  if (again && again.raw === info.raw) { try { fs.rmSync(file, { force: true }) } catch {} }
}

/**
 * 拿锁执行一段同步逻辑。拿不到（超时）就抛 —— 调用方决定是跳过还是重试。
 */
export function withLock(name, fn, { timeoutMs = 3000, staleMs = 15000 } = {}) {
  const file = lockPath(name)
  ensureDir(path.dirname(file))
  const started = Date.now()
  for (;;) {
    if (!createLockFile(file, name)) {
      if (Date.now() - started > timeoutMs) throw new Error(`brain 写锁忙：${name}`)
      const info = readLockFile(file)
      if (lockStale(info, staleMs)) { removeIfSame(file, info); continue }
      sleepSync(15 + Math.floor(Math.random() * 25))
      continue
    }
    try {
      return fn()
    } finally {
      try { fs.rmSync(file, { force: true }) } catch {}
    }
  }
}

/** 严格读 JSON：只有文件不存在（ENOENT）/ 内容为空才用 fallback；占用、权限、坏 JSON 一律抛出。 */
function readJsonStrict(file, fallback) {
  let raw
  try {
    raw = fs.readFileSync(file, 'utf8')
  } catch (e) {
    if (e && e.code === 'ENOENT') return fallback
    throw e
  }
  raw = raw.replace(/^\uFEFF/, '')
  if (!raw.trim()) return fallback
  return JSON.parse(raw)
}

/** 读-改-写一份 JSON（原子）。fn 返回 undefined 表示不改。读失败（非 ENOENT）直接抛，绝不拿 fallback 覆盖真文件。 */
export function mutateJson(file, fallback, fn) {
  const key = 'json-' + shortHash(path.resolve(file))
  return withLock(key, () => {
    const cur = readJsonStrict(file, fallback)
    const next = fn(cur)
    const value = next === undefined ? cur : next
    writeJsonAtomic(file, value)
    return value
  })
}

/** 游标（inbox / 巩固 / 索引都能用）。 */
export function readCursor(file, fallback = {}) {
  return readJson(file, fallback)
}
export function writeCursor(file, value) {
  return writeJsonAtomic(file, value)
}

/** 一次性独占（巩固任务这类"同一时刻只能有一个"的活）。 */
export function tryExclusive(name, { staleMs = 10 * 60 * 1000 } = {}) {
  const file = lockPath(name)
  ensureDir(path.dirname(file))
  // 最多两轮：wx 失败 → 判 stale 并清理 → 再抢一次；不无限重试
  let got = false
  for (let i = 0; i < 2 && !got; i++) {
    try { got = createLockFile(file, name) } catch { return null }
    if (got) break
    const info = readLockFile(file)
    if (!lockStale(info, staleMs)) return null
    removeIfSame(file, info)
  }
  if (!got) return null
  const release = () => {
    try {
      const hold = JSON.parse(fs.readFileSync(file, 'utf8'))
      if (hold?.pid === process.pid) fs.rmSync(file, { force: true })
    } catch {}
  }
  return release
}

/** 心跳：长时间任务里定期调一下，别被当成死锁接管。 */
export function touchLock(name) {
  const file = lockPath(name)
  try {
    const hold = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (hold?.pid === process.pid) writeJsonAtomic(file, { ...hold, ts: Date.now() })
  } catch {}
}