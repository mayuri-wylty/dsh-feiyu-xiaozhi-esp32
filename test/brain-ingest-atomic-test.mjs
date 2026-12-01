// 摄入原子性测试：consume 不推进 / ack 才推进 / 崩溃不丢 / 坏事件进死信不卡分片。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-atomic-'))
process.env.FEIYU_DATA_DIR = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp
process.env.DSH_HOME = path.join(tmp, '.dsh')
process.env.FEIYU_BRAIN_MIRROR = '0'

let bad = 0
const ok = (name, pass, detail = '') => {
  if (!pass) bad++
  console.log(`${pass ? '  ✓' : '  ✗'} ${name}${detail ? ' —— ' + detail : ''}`)
}

const event = await import('../tools/brain/event.mjs')
const episode = await import('../tools/brain/episode.mjs')
const rawlog = await import('../tools/brain/rawlog.mjs')
const wire = await import('../tools/brain/wire.mjs')
const paths = await import('../tools/brain/paths.mjs')
const json = await import('../tools/brain/json.mjs')

/* ① 两阶段：consume 只读，ingest 成功才 ack ---------------------------- */
event.emit({ proc: 'a', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '第一条', isOwner: true, msgId: 'a1' })
ok('未 ack 前可反复读到同一条', event.consumeDetailed({ max: 10 }).length === 1)
ok('再读一次还是同一条（游标没动）', event.consumeDetailed({ max: 10 }).length === 1)
const ing = episode.ingest({ limit: 10 })
ok('ingest 落 1 条情景', ing.ingested === 1 && episode.allEpisodes().length === 1, JSON.stringify(ing))
ok('ingest 之后游标推进', event.consumeDetailed({ max: 10 }).length === 0)
ok('重复 ingest 不再产出', episode.ingest({ limit: 10 }).ingested === 0)

/* ② 崩溃注入：raw 写成功、ep 没写 → recover 补回且不重复 --------------- */
const ev2 = wire.normalize({
  proc: 'a', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '崩在 raw 和 ep 之间', isOwner: true, msgId: 'a2',
}, { ownerIds: ['1'] }).event
const ep2 = episode.makeEpisode(ev2)
rawlog.append(ev2, ep2)
ok('模拟崩溃：raw 有、ep 无', episode.episodeById(ep2.id) === null)
const rec = episode.recoverRaw({ minGapMs: 0 })
ok('recover 补回 1 条', rec.recovered === 1, JSON.stringify(rec))
ok('补回后 raw/ep 一一对应', Boolean(episode.episodeById(ep2.id)?.rawId))
const rec2 = episode.recoverRaw({ minGapMs: 0 })
ok('再 recover 不重复', rec2.recovered === 0)

/* ③ 坏事件：3 次不过进死信，越过它继续消费后面的好事件 ------------------ */
const file = paths.inboxFile('bad', new Date())
json.appendJsonl(file, { nope: true })
json.appendJsonl(file, wire.normalize({
  proc: 'bad', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '坏事件后面的好事件', isOwner: true, msgId: 'a3',
}, { ownerIds: ['1'] }).event)
ok('坏事件 + 好事件已落 inbox', json.readJsonl(file).length === 2)

const r1 = episode.ingest({ limit: 10 })
ok('第一次：坏事件被推迟，分片停住', r1.deferred === 1, JSON.stringify(r1))
const r2 = episode.ingest({ limit: 10 })
ok('第二次：仍然推迟', r2.deferred === 1, JSON.stringify(r2))
const r3 = episode.ingest({ limit: 10 })
ok('第三次：进死信并越过', r3.dead === 1, JSON.stringify(r3))
ok('坏事件后面的好事件没被卡住', episode.allEpisodes().some((e) => /坏事件后面的好事件/.test(e.quote)), JSON.stringify(episode.allEpisodes().map((e) => e.quote)))
const deadFiles = fs.readdirSync(paths.deadDir()).filter((f) => f.endsWith('.jsonl'))
ok('死信目录有记录', deadFiles.length >= 1, deadFiles.join(','))
ok('死信保留坏行原文', deadFiles.some((f) => fs.readFileSync(path.join(paths.deadDir(), f), 'utf8').includes('"nope":true')))
ok('死信之后游标已推进（不重复消费）', event.consumeDetailed({ max: 10 }).length === 0)

/* ④ 不变式：磁盘上每条 ep 都能在 raw 里找到 --------------------------- */
const rawIds = new Set(rawlog.readDay(paths.dayName()).map((r) => r.id))
const eps = episode.allEpisodes()
ok('每条 ep 都有 raw 行（L1 可溯源）', eps.length > 0 && eps.every((e) => e.rawId && rawIds.has(e.rawId)), `${eps.length}`)

/* ⑤ mutateJson：读失败（坏 JSON）不能拿 fallback 覆盖真文件；ENOENT 才用 fallback ------ */
{
  const store = await import('../tools/brain/store.mjs')
  const f = path.join(tmp, 'mutate-strict.json')
  const r0 = store.mutateJson(f, { n: 0 }, (cur) => ({ n: cur.n + 1 }))
  ok('文件不存在时用 fallback', r0.n === 1 && JSON.parse(fs.readFileSync(f, 'utf8')).n === 1)
  fs.writeFileSync(f, '{坏了')
  let threw = false
  try { store.mutateJson(f, { n: 0 }, () => ({ n: 99 })) } catch { threw = true }
  ok('坏 JSON：mutateJson 抛出而不是覆盖', threw && fs.readFileSync(f, 'utf8') === '{坏了')
  const dirAsFile = path.join(tmp, 'mutate-dir.json')
  fs.mkdirSync(dirAsFile)
  let threw2 = false
  try { store.mutateJson(dirAsFile, { n: 0 }, () => ({ n: 1 })) } catch { threw2 = true }
  ok('非 ENOENT 读错误（EISDIR）也抛出', threw2)

  /* 锁：空文件的年轻锁不被立刻接管；死 pid 的锁被接管；tryExclusive 同理 */
  const lockFile = paths.lockPath('grace-test')
  fs.mkdirSync(path.dirname(lockFile), { recursive: true })
  fs.writeFileSync(lockFile, '')
  let busy = false
  try { store.withLock('grace-test', () => 1, { timeoutMs: 200 }) } catch { busy = true }
  ok('空的年轻锁文件在宽限期内不被接管', busy && fs.existsSync(lockFile))
  fs.writeFileSync(lockFile, JSON.stringify({ pid: 2147483646, ts: Date.now(), name: 'grace-test' }))
  ok('死 pid 的锁被接管', store.withLock('grace-test', () => 'got', { timeoutMs: 500 }) === 'got')
  fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, ts: Date.now(), name: 'grace-test' }))
  ok('存活 pid 持有时 tryExclusive 拿不到', store.tryExclusive('grace-test') === null)
  fs.rmSync(lockFile, { force: true })
  const rel = store.tryExclusive('grace-test')
  ok('无锁时 tryExclusive 拿到并可释放', typeof rel === 'function' && fs.existsSync(lockFile))
  rel()
  ok('释放后锁文件消失', !fs.existsSync(lockFile))
}

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
