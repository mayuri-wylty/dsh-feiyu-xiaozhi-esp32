// 新路由与升级后端单测：settings/bootstrap、world?view=core、portrait ETag、Live2D 安全桥、voice/speak & listen 校验、ESP32 presence 订阅。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-next-routes-'))
process.env.FEIYU_CONFIG = path.join(TMP, 'feiyu.config.json')
process.env.FEIYU_DATA_DIR = path.join(TMP, 'data')
process.env.DSH_HOME = path.join(TMP, 'dsh')

// 写入隔离配置、自定义立绘、Live2D 模拟缓存与饭钱账本缓存
fs.mkdirSync(path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'portraits'), { recursive: true })
fs.mkdirSync(path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'cache', 'vendor'), { recursive: true })
fs.mkdirSync(path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'cache', 'models', 'whale'), { recursive: true })
fs.mkdirSync(path.join(process.env.FEIYU_DATA_DIR, 'cache'), { recursive: true })

const TINY_PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082', 'hex')
fs.writeFileSync(path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'portraits', 'base.png'), TINY_PNG)
fs.writeFileSync(path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'cache', 'vendor', 'live2dcubismcore.min.js'), '/* core */')
fs.writeFileSync(path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'cache', 'vendor', 'pixi.min.js'), '/* pixi */')
fs.writeFileSync(path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'cache', 'vendor', 'pixi-live2d-display-cubism4.min.js'), '/* display */')
fs.writeFileSync(path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'cache', 'models', 'whale', 'whale.model3.json'), '{"Version":3}')
const todayKey = new Date().toLocaleDateString('sv-SE')
fs.writeFileSync(path.join(process.env.FEIYU_DATA_DIR, 'cache', 'ledger-usage.json'), JSON.stringify({
  data: { days: [{ day: todayKey, mine: { input: 12000, cache: 4000, output: 2400 } }] },
}))
fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({
  platforms: { bilibili: false, qq: false, wechat: false, douyin: false, esp32: false },
  llm: { api_key: 'secret-must-not-leak', model: 'deepseek-chat' },
  esp32: { token: 'secret-token-must-not-leak' },
  guard: { dryRun: true },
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

function call(pathname, { method = 'GET', url = pathname, body = '', headers = {} } = {}) {
  const r = routes.get(pathname)
  assert.ok(r, 'missing route ' + pathname)
  const ev = {}
  const req = {
    method, url, headers: { host: '127.0.0.1:3080', ...headers },
    on(k, fn) { (ev[k] ||= []).push(fn); return req },
    destroy() {},
    emit(k, a) { for (const fn of ev[k] || []) fn(a) },
  }
  const res = {
    statusCode: 0, headers: null, body: undefined, rawBuf: null,
    writeHead(code, h) { res.statusCode = code; res.headers = h },
    end(b) { if (Buffer.isBuffer(b)) { res.rawBuf = b; res.body = b.toString('utf8') } else { res.body = b === undefined ? '' : String(b) } },
  }
  setImmediate(() => {
    if (body) req.emit('data', Buffer.isBuffer(body) ? body : Buffer.from(body))
    req.emit('end')
  })
  return r.handler(req, res).then(() => res)
}

test('GET /api/world?view=core：返回精简热态、token 饭钱、羁绊与 Live2D/立绘能力标记', async () => {
  const res = await call('/dsh-feiyu/api/world', { url: '/dsh-feiyu/api/world?view=core' })
  assert.equal(res.statusCode, 200)
  assert.ok(Buffer.byteLength(res.body) < 12 * 1024, 'core 快照应足够精简')
  const b = JSON.parse(res.body)
  assert.equal(b.ok, true)
  assert.equal(b.v, 2)
  assert.equal(b.diary, undefined, 'core 快照不应携带重型手账')
  assert.equal(b.ledger.hasData, true)
  assert.equal(b.ledger.tokensToday, 18400)
  assert.equal(b.ledger.riceBowls, 2.3)
  assert.equal(b.capabilities.live2dReady, true)
  assert.deepEqual(b.capabilities.portraits, ['base'])
})

test('GET /api/avatar/emotion?format=portrait：返回自定义立绘并支持 ETag 304 与非法拦截', async () => {
  const r1 = await call('/dsh-feiyu/api/avatar/emotion', { url: '/dsh-feiyu/api/avatar/emotion?name=base&format=portrait' })
  assert.equal(r1.statusCode, 200)
  assert.equal(r1.headers['Content-Type'], 'image/png')
  assert.ok(r1.headers.ETag)

  const r304 = await call('/dsh-feiyu/api/avatar/emotion', {
    url: '/dsh-feiyu/api/avatar/emotion?name=base&format=portrait',
    headers: { 'if-none-match': r1.headers.ETag },
  })
  assert.equal(r304.statusCode, 304)

  const bad = await call('/dsh-feiyu/api/avatar/emotion', { url: '/dsh-feiyu/api/avatar/emotion?name=../etc&format=portrait' })
  assert.equal(bad.statusCode, 400)
})

test('GET /api/settings/bootstrap：单请求聚合设置首屏且绝不泄露密钥', async () => {
  const res = await call('/dsh-feiyu/api/settings/bootstrap')
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.includes('secret-must-not-leak'), false)
  assert.equal(res.body.includes('secret-token-must-not-leak'), false)
  const b = JSON.parse(res.body)
  assert.equal(b.ok, true)
  assert.equal(b.configResp.ok, true)
  assert.equal(b.configResp.config.llm.hasKey, true)
  assert.ok(b.status && b.doctor && b.esp32 && b.connections)
})

test('GET /api/avatar/live2d：manifest 发现模型且严格拦截路径穿越与非白名单目录', async () => {
  const m = await call('/dsh-feiyu/api/avatar/live2d', { url: '/dsh-feiyu/api/avatar/live2d?manifest=1' })
  assert.equal(m.statusCode, 200)
  const mb = JSON.parse(m.body)
  assert.equal(mb.ready, true)
  assert.equal(mb.models[0].modelJson, 'models/whale/whale.model3.json')

  const ok = await call('/dsh-feiyu/api/avatar/live2d', { url: '/dsh-feiyu/api/avatar/live2d?file=models/whale/whale.model3.json' })
  assert.equal(ok.statusCode, 200)
  assert.match(ok.headers['Content-Type'], /application\/json/)

  const badTraversal = await call('/dsh-feiyu/api/avatar/live2d', { url: '/dsh-feiyu/api/avatar/live2d?file=../../feiyu.config.json' })
  assert.equal(badTraversal.statusCode, 400)

  const badRoot = await call('/dsh-feiyu/api/avatar/live2d', { url: '/dsh-feiyu/api/avatar/live2d?file=secret/x.json' })
  assert.equal(badRoot.statusCode, 400)
})

test('POST /api/interact：白饭文案、羁绊累加与悄悄话思考流（offline 模式零外网）', async () => {
  const feed = await call('/dsh-feiyu/api/interact', { method: 'POST', body: JSON.stringify({ action: 'feed' }) })
  const fb = JSON.parse(feed.body)
  assert.equal(fb.ok, true)
  assert.match(fb.reply, /白饭/)
  assert.ok(fb.bond.xp >= 6)

  const wh = await call('/dsh-feiyu/api/interact', {
    method: 'POST',
    body: JSON.stringify({ action: 'whisper', text: '你是不是又胖了', offline: true }),
  })
  const wb = JSON.parse(wh.body)
  assert.equal(wb.ok, true)
  assert.equal(wb.emotion, 'angry')
  assert.ok(wb.thinking.length > 0, '本地悄悄话也应包含大肥鱼摊开思考的思维泡')
})

test('POST /api/voice/speak & /api/voice/listen：严格校验输入体', async () => {
  const badSpeak = await call('/dsh-feiyu/api/voice/speak', { method: 'POST', body: 'not-json' })
  assert.equal(badSpeak.statusCode, 400)

  const badListen = await call('/dsh-feiyu/api/voice/listen', { method: 'POST', body: Buffer.from('short') })
  assert.equal(badListen.statusCode, 400)
})

test('清理资源与临时目录', () => {
  for (const fn of effects) {
    const d = fn()
    if (typeof d === 'function') d()
  }
  try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
})
