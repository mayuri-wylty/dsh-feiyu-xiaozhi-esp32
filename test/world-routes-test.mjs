// Phase 2 后端路由单测：活体栖境（avatar/emotion、world、interact、stream）与记忆宇宙扩展（galaxy、self、alarm、review/touch）。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-world-routes-'))
process.env.FEIYU_CONFIG = path.join(TMP, 'feiyu.config.json')
process.env.FEIYU_DATA_DIR = path.join(TMP, 'data')
process.env.DSH_HOME = path.join(TMP, 'dsh')

// 写入隔离配置与测试用 1×1 GIF
fs.mkdirSync(path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'gif'), { recursive: true })
const TINY_GIF = Buffer.from('47494638396101000100800000ffffff00000021f90401000000002c00000000010001000002024401003b', 'hex')
fs.writeFileSync(path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'gif', 'happy.gif'), TINY_GIF)
fs.writeFileSync(path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'gif', 'delicious.gif'), TINY_GIF)
fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({
  platforms: { bilibili: false, qq: false, wechat: false, douyin: false, esp32: false },
  brain: { mode: 'shadow', layers: { alarms: true, review: true } },
  guard: { dryRun: true },
  night: { windows: [{ start: '20:00', end: '24:00', wakes: 2 }] },
}))

const routes = new Map()
const effects = []
const ctx = {
  get: (k) => (k === 'connection' ? { requestRejection: () => false } : null),
  connection: { requestRejection: () => false },
  webServer: { register(r) { routes.set(r.path, r); return () => {} } },
  sessionController: { create: async () => {}, prompt: async () => {} },
  effect(fn) { effects.push(fn) },
}

const { default: plugin } = await import('../lib/index.js')
plugin.apply(ctx)

function call(pathname, { method = 'GET', url = pathname, body = '' } = {}) {
  const r = routes.get(pathname)
  assert.ok(r, 'missing route ' + pathname)
  const handlers = {}
  const req = {
    method, url, headers: { host: '127.0.0.1:3080' },
    on(ev, fn) { (handlers[ev] ||= []).push(fn); return req },
    destroy() {},
    emit(ev, arg) { for (const fn of handlers[ev] || []) fn(arg) },
  }
  const res = {
    statusCode: 0, headers: null, body: undefined, rawBuf: null,
    writeHead(code, h) { res.statusCode = code; res.headers = h },
    end(b) { if (Buffer.isBuffer(b)) { res.rawBuf = b; res.body = b.toString('utf8') } else { res.body = b === undefined ? '' : String(b) } },
  }
  setImmediate(() => {
    if (body) req.emit('data', Buffer.from(body))
    req.emit('end')
  })
  return r.handler(req, res).then(() => res)
}

test('GET /api/avatar/emotion：合法情绪返回 image/gif，非法名 400，缺失文件 404', async () => {
  const ok = await call('/dsh-feiyu/api/avatar/emotion', { url: '/dsh-feiyu/api/avatar/emotion?name=happy' })
  assert.equal(ok.statusCode, 200)
  assert.equal(ok.headers['Content-Type'], 'image/gif')
  assert.deepEqual(ok.rawBuf, TINY_GIF)

  const bad = await call('/dsh-feiyu/api/avatar/emotion', { url: '/dsh-feiyu/api/avatar/emotion?name=../../secret' })
  assert.equal(bad.statusCode, 400)

  const miss = await call('/dsh-feiyu/api/avatar/emotion', { url: '/dsh-feiyu/api/avatar/emotion?name=sleepy' })
  assert.equal(miss.statusCode, 404)
})

test('GET /api/world：单次返回完整活体栖境聚合快照', async () => {
  const res = await call('/dsh-feiyu/api/world')
  assert.equal(res.statusCode, 200)
  const b = JSON.parse(res.body)
  assert.equal(b.ok, true)
  assert.equal(typeof b.mood.value, 'number')
  assert.equal(typeof b.mood.emotion, 'string')
  assert.equal(Array.isArray(b.channels), true)
  assert.equal(b.channels.length, 5)
  assert.deepEqual(b.emotions, ['delicious', 'happy'])
  assert.equal(typeof b.clock.phaseLabel, 'string')
  assert.equal(Array.isArray(b.clock.windows), true)
  assert.equal(typeof b.stats.dryRun, 'boolean')
})

test('POST /api/interact：摸头/喂食/切换专注真实更新状态并返回情绪与台词', async () => {
  const pet = await call('/dsh-feiyu/api/interact', { method: 'POST', body: JSON.stringify({ action: 'pet', combo: 3 }) })
  assert.equal(pet.statusCode, 200)
  const pb = JSON.parse(pet.body)
  assert.equal(pb.ok, true)
  assert.equal(pb.emotion, 'loving')
  assert.equal(pb.fx, 'hearts')
  assert.ok(pb.reply.length > 0)
  assert.equal(pb.delta.mood, 4)

  const feed = await call('/dsh-feiyu/api/interact', { method: 'POST', body: JSON.stringify({ action: 'feed' }) })
  const fb = JSON.parse(feed.body)
  assert.equal(fb.ok, true)
  assert.equal(fb.emotion, 'delicious')
  assert.equal(fb.fx, 'crumbs')

  const foc = await call('/dsh-feiyu/api/interact', { method: 'POST', body: JSON.stringify({ action: 'focus', activity: 'bilibili', min: 25 }) })
  const fob = JSON.parse(foc.body)
  assert.equal(fob.ok, true)
  assert.equal(fob.focus.activity, 'bilibili')
  assert.equal(fob.focus.min, 25)

  const bad = await call('/dsh-feiyu/api/interact', { method: 'POST', body: JSON.stringify({ action: 'hack' }) })
  assert.equal(bad.statusCode, 400)
})

test('GET /api/stream?once=1：返回 SSE text/event-stream hello 帧', async () => {
  const res = await call('/dsh-feiyu/api/stream', { url: '/dsh-feiyu/api/stream?once=1' })
  assert.equal(res.statusCode, 200)
  assert.match(String(res.headers['Content-Type']), /text\/event-stream/)
  assert.match(res.body, /^event: hello\ndata: \{/)
})

test('记忆扩展：galaxy / self 视图 + alarm 创建确认 + review/touch 唤醒巩固', async () => {
  const g = JSON.parse((await call('/dsh-feiyu/api/memory/v2', { url: '/dsh-feiyu/api/memory/v2?view=galaxy' })).body)
  assert.equal(g.ok, true)
  assert.equal(g.view, 'galaxy')
  assert.ok(Array.isArray(g.data.nodes) && Array.isArray(g.data.edges))

  const s = JSON.parse((await call('/dsh-feiyu/api/memory/v2', { url: '/dsh-feiyu/api/memory/v2?view=self' })).body)
  assert.equal(s.ok, true)
  assert.equal(s.view, 'self')
  assert.equal(typeof s.data.owner, 'string')

  const mk = await call('/dsh-feiyu/api/memory/alarm', {
    method: 'POST',
    body: JSON.stringify({ action: 'create', text: '喝水提醒', dueAt: Date.now() + 3600_000 }),
  })
  assert.equal(mk.statusCode, 200)
  const mkb = JSON.parse(mk.body)
  assert.equal(mkb.ok, true)
  assert.ok(mkb.alarm.id)

  const ak = await call('/dsh-feiyu/api/memory/alarm', {
    method: 'POST',
    body: JSON.stringify({ action: 'ack', id: mkb.alarm.id }),
  })
  assert.equal(ak.statusCode, 200)
  assert.equal(JSON.parse(ak.body).alarm.state, 'acked')

  const rt = await call('/dsh-feiyu/api/memory/review/touch', {
    method: 'POST',
    body: JSON.stringify({ id: 'ep-demo-1', grade: 4 }),
  })
  assert.equal(rt.statusCode, 200)
  assert.equal(JSON.parse(rt.body).ok, true)
})

test('清理资源与临时目录', () => {
  for (const fn of effects) {
    const d = fn()
    if (typeof d === 'function') d()
  }
  try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
})
