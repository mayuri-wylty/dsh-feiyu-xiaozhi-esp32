// 宿主路由契约快照（T03 的入场券与出场判据）。
//
// 背景：lib/index.js 的宿主路由在此之前零 HTTP 级测试 —— 没有任何测试构造 ctx 或
// import 这个文件。T03 要把 24 个 route() 调用点搬进 lib/routes/，而「路径 / 方法 /
// 鉴权 / 错误形状完全不变」这句话没有网就无法验证。所以先在这里把契约钉死：
//
//   ① 注册顺序与 (kind, path) 集合逐条相等（33 条）
//   ② 每一条都真的经过信任栅栏（非回环 → 403；栅栏返回码 → 原样透传；栅栏缺失 → 503）
//   ③ 处理函数抛错时的错误信封形状（500 {ok:false,error}）
//   ④ GET /api/config 的脱敏（esp32.token / llm.api_key 不进响应）
//
// 为什么是 33 而不是 24：24 个 route() 调用点里有一个循环展开成 voice-tryall / sing
// 两条；另外 registerConnectionRoutes() 自己还注册了 4 条（connections、connections/check、
// qq/qrcode、douyin/login）；T04 加了 /api/config/repair；T05 又加了 doctor 与 doctor/fix；
// T11 加了 esp32/token。24 + 1 + 4 + 1 + 2 + 1 = 33。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// ── 隔离：配置、数据、DSH home 全部落在临时目录 ─────────────────────────────
// 10-27 的教训：有测试只设了自定义变量、没设 USERPROFILE，把真记忆库写脏了。
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-host-routes-'))
process.env.FEIYU_CONFIG = path.join(TMP, 'feiyu.config.json')
process.env.FEIYU_DATA_DIR = path.join(TMP, 'data')
process.env.DSH_HOME = path.join(TMP, 'dsh')

const TOKEN = 'test-esp32-token-must-not-leak'
const API_KEY = 'test-llm-key-must-not-leak'
// 所有平台关着：apply 时不会拉起任何子进程，测试才是确定性的。
fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({
  platforms: { bilibili: false, qq: false, wechat: false, douyin: false, esp32: false },
  ledger: { enabled: false },
  socialDigest: { enabled: false },
  brain: { enabled: false },
  freedom: { enabled: false },
  voice: { autoStartSovits: false },
  esp32: { token: TOKEN },
  llm: { api_key: API_KEY, model: 'test-model' },
}))

// ── 假 ctx：只实现插件真正会碰的几样 ────────────────────────────────────────
const registered = []
const effects = []
let connValue = { requestRejection: () => false }
const ctx = {
  get(name) {
    if (name === 'connection') return connValue
    return null
  },
  connection: connValue,
  webServer: {
    register(r) {
      registered.push(r)
      return () => {}
    },
  },
  sessionController: {
    create: async () => {},
    prompt: async () => {},
  },
  effect(fn) { effects.push(fn) },
}

// ── 假 req / res ───────────────────────────────────────────────────────────
function makeReq({ method = 'GET', url = '/', host = '127.0.0.1:3080', origin, remoteAddress, body = '' } = {}) {
  const handlers = {}
  const headers = { host }
  if (origin !== undefined) headers.origin = origin
  const req = {
    method,
    url,
    headers,
    ...(remoteAddress !== undefined ? { socket: { remoteAddress } } : {}),
    on(ev, fn) { (handlers[ev] ||= []).push(fn); return req },
    destroy() {},
    emit(ev, arg) { for (const fn of handlers[ev] || []) fn(arg) },
  }
  // body 在处理函数挂上监听器之后再送（readBody 在 handler 同步段里就挂了监听）
  setImmediate(() => {
    if (body) req.emit('data', Buffer.from(body))
    req.emit('end')
  })
  return req
}

function makeRes() {
  const res = {
    statusCode: 0,
    headers: null,
    body: undefined,
    writeHead(code, headers) { res.statusCode = code; res.headers = headers },
    end(b) { res.body = b === undefined ? '' : String(b) },
  }
  return res
}

const byPath = new Map()
async function call(pathname, opts = {}) {
  const r = byPath.get(pathname)
  assert.ok(r, '没有注册 ' + pathname)
  const res = makeRes()
  await r.handler(makeReq({ url: pathname, ...opts }), res)
  return res
}
const bodyOf = (res) => { try { return JSON.parse(res.body) } catch { return null } }

// 契约：注册顺序 + 路径，逐条写死。
const EXPECTED = [
  '/dsh-feiyu/api/esp32/status',
  '/dsh-feiyu/api/esp32/selfcheck',
  // T11：令牌轮换（写新 token → 重启网关）
  '/dsh-feiyu/api/esp32/token',
  '/dsh-feiyu/api/connections',
  '/dsh-feiyu/api/connections/check',
  '/dsh-feiyu/api/qq/qrcode',
  '/dsh-feiyu/api/douyin/login',
  '/dsh-feiyu/api/esp32/providers',
  '/dsh-feiyu/api/esp32/providers/test',
  '/dsh-feiyu/api/esp32/log',
  '/dsh-feiyu/api/esp32/avatar',
  '/dsh-feiyu/api/esp32/avatar/push',
  '/dsh-feiyu/api/status',
  '/dsh-feiyu/api/cookie',
  '/dsh-feiyu/api/selftest',
  '/dsh-feiyu/',
  '/dsh-feiyu/api/config',
  '/dsh-feiyu/api/config/repair',
  '/dsh-feiyu/api/report',
  '/dsh-feiyu/api/watch',
  '/dsh-feiyu/api/review',
  '/dsh-feiyu/api/bili-watch',
  '/dsh-feiyu/api/memory',
  '/dsh-feiyu/api/memory/v2',
  '/dsh-feiyu/api/memory/alarm',
  '/dsh-feiyu/api/memory/review/touch',
  '/dsh-feiyu/api/brain',
  '/dsh-feiyu/api/persona',
  '/dsh-feiyu/api/voice-test',
  '/dsh-feiyu/api/voice-tryall',
  '/dsh-feiyu/api/sing',
  '/dsh-feiyu/api/platforms',
  '/dsh-feiyu/api/services',
  // T05：医生（待处理清单 + 一键修复）
  '/dsh-feiyu/api/doctor',
  '/dsh-feiyu/api/doctor/fix',
  // Phase 2：活体栖境（21 情绪动图 / 聚合快照 / 互动引擎 / SSE 实时流）
  '/dsh-feiyu/api/avatar/emotion',
  '/dsh-feiyu/api/world',
  '/dsh-feiyu/api/interact',
  '/dsh-feiyu/api/stream',
  // 全栈升维 4 条新路由（设置聚合 / 浏览器语音直听与识别 / 本机 Live2D 资产桥）
  '/dsh-feiyu/api/settings/bootstrap',
  '/dsh-feiyu/api/voice/speak',
  '/dsh-feiyu/api/voice/listen',
  '/dsh-feiyu/api/avatar/live2d',
  // V2 演进 15 条冻结路由（M0 契约：Outbox / Presets & Config Diff / View-As & Persona Diff / Recall Trace & Handoff & Ambient）
  '/dsh-feiyu/api/outbox',
  '/dsh-feiyu/api/outbox/approve',
  '/dsh-feiyu/api/outbox/reject',
  '/dsh-feiyu/api/outbox/batch',
  '/dsh-feiyu/api/presets',
  '/dsh-feiyu/api/presets/preview',
  '/dsh-feiyu/api/presets/apply',
  '/dsh-feiyu/api/config/diff/apply',
  '/dsh-feiyu/api/memory/simulate-view',
  '/dsh-feiyu/api/memory/persona/history',
  '/dsh-feiyu/api/memory/persona/diff',
  '/dsh-feiyu/api/memory/persona/revert',
  '/dsh-feiyu/api/world/recall-trace',
  '/dsh-feiyu/api/handoff/trigger',
  '/dsh-feiyu/api/esp32/ambient',
  // V3 共生体演进 9 条新增 exact 路由（多模态共赏 / 灵感拾遗 / 梦境漂流瓶 / 社交面具与自学习分寸 / 空间存在与触觉）
  '/dsh-feiyu/api/vision/analyze',
  '/dsh-feiyu/api/brain/forage',
  '/dsh-feiyu/api/brain/forage/feedback',
  '/dsh-feiyu/api/brain/dream-bottle',
  '/dsh-feiyu/api/brain/dream-bottle/synthesize',
  '/dsh-feiyu/api/social/masks',
  '/dsh-feiyu/api/outbox/learned-rules',
  '/dsh-feiyu/api/esp32/presence-report',
  '/dsh-feiyu/api/esp32/tactile',
  // V5 Local Connector Protocol 4 条 exact 路由（N30 挂载）
  '/dsh-feiyu/api/connector/inbound',
  '/dsh-feiyu/api/connector/outbox',
  '/dsh-feiyu/api/connector/outbox/ack',
  '/dsh-feiyu/api/connector/heartbeat',
]

const { default: plugin } = await import('../lib/index.js')

test('apply：注册 71 条 exact 路由，集合完备且无重复（松绑脆弱注册顺序耦合）', () => {
  plugin.apply(ctx)
  assert.ok(registered.every((r) => r.kind === 'exact'), '所有宿主路由均应为 exact 匹配')
  const actualPaths = registered.map((r) => r.path)
  assert.equal(new Set(actualPaths).size, actualPaths.length, '宿主路由不应存在重复注册')
  assert.deepEqual([...actualPaths].sort(), [...EXPECTED].sort(), '宿主路由集合应与契约完全一致')
  assert.equal(registered.length, EXPECTED.length)
  for (const r of registered) {
    assert.equal(typeof r.handler, 'function', r.path + ' 缺 handler')
    byPath.set(r.path, r)
  }
})

test('信任栅栏：每一条路由对非回环请求都回 403，且处理函数不执行', async () => {
  for (const pathname of EXPECTED) {
    const res = await call(pathname, { host: '192.168.1.50:3080' })
    assert.equal(res.statusCode, 403, pathname + ' 未过回环检查')
    assert.deepEqual(bodyOf(res), { ok: false, error: '只接受本机回环访问' }, pathname + ' 的 403 信封')
  }
})

test('信任栅栏：connection.requestRejection 的返回码原样透传、无响应体', async () => {
  const prev = connValue
  try {
    for (const code of [401, 403, 'forbidden']) {
      connValue = { requestRejection: () => code }
      ctx.connection = connValue
      const res = await call('/dsh-feiyu/api/config')
      assert.equal(res.statusCode, code === 'forbidden' ? 403 : code, '非数字返回码应折算成 403')
      assert.equal(res.body, '', '栅栏拒绝时不写响应体')
    }
    connValue = { requestRejection: () => false }
    ctx.connection = connValue
  } finally {
    connValue = prev
    ctx.connection = prev
  }
})

test('信任栅栏：connection 缺失且无已验证回环 socket 时 fail-closed 回 503', async () => {
  const prev = connValue
  try {
    connValue = null
    ctx.connection = null
    const res = await call('/dsh-feiyu/api/config')
    assert.equal(res.statusCode, 503)
    assert.deepEqual(bodyOf(res), { ok: false, error: '信任栅栏不可用，拒绝访问（fail-closed）' })
  } finally {
    connValue = prev
    ctx.connection = prev
  }
})

test('信任栅栏：DSH 0.2.2+ 缺 requestRejection 时仅对已验证本机回环 socket + 合法 Origin 降级放行', async () => {
  const prev = connValue
  try {
    connValue = {}
    ctx.connection = connValue
    const localOrigin = ['http:', '', '127.0.0.1:3080'].join('/')
    const lanOrigin = ['http:', '', '192.168.1.50:8080'].join('/')
    const ok1 = await call('/dsh-feiyu/api/config', { remoteAddress: '127.0.0.1', origin: localOrigin })
    assert.equal(ok1.statusCode, 200)
    const ok2 = await call('/dsh-feiyu/api/config', { host: '[::1]:3080', remoteAddress: '::1' })
    assert.equal(ok2.statusCode, 200)
    const badOrigin = await call('/dsh-feiyu/api/config', { remoteAddress: '127.0.0.1', origin: lanOrigin })
    assert.equal(badOrigin.statusCode, 403)
    assert.deepEqual(bodyOf(badOrigin), { ok: false, error: '拒绝跨源访问' })
    const nullOriginPost = await call('/dsh-feiyu/api/config', { method: 'POST', remoteAddress: '127.0.0.1', origin: 'null', body: '{}' })
    assert.equal(nullOriginPost.statusCode, 403)
    assert.deepEqual(bodyOf(nullOriginPost), { ok: false, error: '拒绝跨源访问' })
    const spoofed = await call('/dsh-feiyu/api/config', { host: '127.0.0.1:3080', remoteAddress: '192.168.1.99' })
    assert.equal(spoofed.statusCode, 403)
    assert.deepEqual(bodyOf(spoofed), { ok: false, error: '只接受本机回环访问' })
  } finally {
    connValue = prev
    ctx.connection = prev
  }
})

test('错误信封：处理函数抛错 → 500 {ok:false,error}，宿主不崩', async () => {
  const res = await call('/dsh-feiyu/api/config', { method: 'POST', body: '{not json' })
  assert.equal(res.statusCode, 500)
  const b = bodyOf(res)
  assert.equal(b.ok, false)
  assert.equal(typeof b.error, 'string')
  assert.ok(b.error.length > 0)
})

test('GET /api/config：esp32.token 与 llm.api_key 不进响应，其余段保留', async () => {
  const res = await call('/dsh-feiyu/api/config', { method: 'GET' })
  assert.equal(res.statusCode, 200)
  assert.ok(!res.body.includes(TOKEN), 'esp32.token 泄露')
  assert.ok(!res.body.includes(API_KEY), 'llm.api_key 泄露')
  const b = bodyOf(res)
  assert.equal(b.ok, true)
  assert.equal(b.config.esp32.tokenSet, true, '应告诉面板 token 已配置')
  assert.equal(b.config.llm.hasKey, true)
  assert.equal(b.config.llm.model, 'test-model')
  assert.ok(b.llmDiscovery && typeof b.llmDiscovery.configured === 'boolean', 'GET /api/config 应同步返回脱敏 llmDiscovery')
  assert.equal('apiKey' in b.llmDiscovery, false)
  assert.equal(b.configPath, process.env.FEIYU_CONFIG)
})

test('坏配置：GET 回 200 {ok:false,code} 供面板渲染修复入口，POST 拒绝 409，repair 从 .bak 恢复', async () => {
  const CFG = process.env.FEIYU_CONFIG
  const good = fs.readFileSync(CFG, 'utf8')
  const broken = '{ "llm": { "api_key": "sk-corrupt-should-not-echo" ,, }'
  try {
    fs.writeFileSync(CFG + '.bak', good)
    fs.writeFileSync(CFG, broken)

    // 200 而不是 500：请求本身成功了，坏的是盘上的配置。
    const get = await call('/dsh-feiyu/api/config', { method: 'GET' })
    assert.equal(get.statusCode, 200)
    const g = bodyOf(get)
    assert.equal(g.ok, false)
    assert.equal(g.code, 'E_CONFIG_CORRUPT')
    assert.equal(g.configPath, CFG)
    assert.equal(g.bakAvailable, true, '有 .bak 时要告诉面板可以一键修复')
    assert.ok(!String(get.body).includes('sk-corrupt-should-not-echo'), '坏文件里的密钥也不能回显')

    // 坏配置上写回必须拒绝：宽松读 + 写回 = 清空主人的全部配置。
    const post = await call('/dsh-feiyu/api/config', { method: 'POST', body: JSON.stringify({ llm: { model: 'x' } }) })
    assert.equal(post.statusCode, 409)
    assert.equal(bodyOf(post).code, 'E_CONFIG_CORRUPT')
    assert.equal(fs.readFileSync(CFG, 'utf8'), broken, '拒绝后坏文件原样（没被 {} 覆盖）')

    // 一键修复：从 .bak 恢复，恢复后 GET 恢复正常。
    const rep = await call('/dsh-feiyu/api/config/repair', { method: 'POST' })
    assert.equal(rep.statusCode, 200)
    assert.equal(bodyOf(rep).ok, true)
    const after = bodyOf(await call('/dsh-feiyu/api/config', { method: 'GET' }))
    assert.equal(after.ok, true, '恢复后 GET 应正常')
    assert.equal(after.config.esp32.tokenSet, true, '恢复回来的配置要包含原来的 token')

    // 没有备份时如实报错，不假装成功。
    fs.rmSync(CFG + '.bak', { force: true })
    fs.writeFileSync(CFG, 'still broken')
    const rep2 = await call('/dsh-feiyu/api/config/repair', { method: 'POST' })
    assert.equal(rep2.statusCode, 409)
    assert.equal(bodyOf(rep2).code, 'E_CONFIG_READ')
  } finally {
    fs.writeFileSync(CFG, good)
    try { fs.rmSync(CFG + '.bak', { force: true }) } catch {}
  }
})

test('医生：GET /api/doctor 秒回真实清单，条目形状固定；fix 只认白名单', async () => {
  const res = await call('/dsh-feiyu/api/doctor')
  assert.equal(res.statusCode, 200)
  const b = bodyOf(res)
  assert.equal(typeof b.ok, 'boolean')
  assert.equal(typeof b.checkedAt, 'number')
  assert.ok(Array.isArray(b.entries), 'entries 必须是数组')
  assert.ok(Array.isArray(b.fixable), 'fixable 必须是数组')
  assert.ok(b.connectors && typeof b.connectors === 'object', 'connectors 心跳摘要缺失')
  assert.equal(typeof b.connectors.online, 'number')
  assert.deepEqual(Object.keys(b.counts).sort(), ['blocker', 'info', 'warn'])

  for (const e of b.entries) {
    assert.equal(typeof e.id, 'string', '条目缺 id')
    assert.ok(['blocker', 'warn', 'info'].includes(e.severity), `severity 越界：${e.severity}`)
    assert.equal(typeof e.title, 'string')
    assert.equal(typeof e.detail, 'string')
    assert.equal(typeof e.checkedAt, 'number')
    assert.equal(typeof e.stale, 'boolean')
    // 条目里绝不能出现密钥（探针要过 sanitizeError）
    assert.ok(!JSON.stringify(e).includes(TOKEN), '条目泄露了 esp32 token')
    assert.ok(!JSON.stringify(e).includes(API_KEY), '条目泄露了 llm key')
  }
  // 这个夹具里五个平台全关、配置合法 —— 不该报 blocker
  assert.equal(b.counts.blocker, 0, '合法配置 + 平台全关不该有 blocker：' + JSON.stringify(b.entries))

  // 未知 id 走白名单拒绝，不是 500
  const bad = await call('/dsh-feiyu/api/doctor/fix', { method: 'POST', body: JSON.stringify({ id: 'nope' }) })
  assert.equal(bad.statusCode, 400)
  assert.equal(bodyOf(bad).code, 'E_UNKNOWN_FIX')

  // manual 类条目：如实说「得人来做」，不是错误
  const manual = await call('/dsh-feiyu/api/doctor/fix', { method: 'POST', body: JSON.stringify({ id: 'esp32.publicHost' }) })
  assert.equal(manual.statusCode, 200)
  assert.equal(bodyOf(manual).code, 'E_MANUAL_FIX')
})

test('医生：坏配置在真实 apply 上下文里被发现，一键修复后重探翻转', async () => {
  const CFG = process.env.FEIYU_CONFIG
  const good = fs.readFileSync(CFG, 'utf8')
  try {
    fs.writeFileSync(CFG + '.bak', good)
    fs.writeFileSync(CFG, '{ "llm": { "api_key": "sk-doctor-should-not-echo" ,, }')

    const snap = bodyOf(await call('/dsh-feiyu/api/doctor'))
    const hit = snap.entries.find((e) => e.id === 'config.corrupt')
    assert.ok(hit, '医生应报 config.corrupt：' + JSON.stringify(snap.entries))
    assert.equal(hit.severity, 'blocker')
    assert.equal(hit.fix.kind, 'auto', '坏配置应带一键修复入口')
    assert.ok(snap.fixable.includes('config.corrupt'))
    assert.ok(!JSON.stringify(snap).includes('sk-doctor-should-not-echo'), '坏文件里的密钥不能进医生清单')

    const fix = await call('/dsh-feiyu/api/doctor/fix', { method: 'POST', body: JSON.stringify({ id: 'config.corrupt' }) })
    assert.equal(fix.statusCode, 200, fix.body)
    const f = bodyOf(fix)
    assert.equal(f.verified, true, '重探必须翻转')
    assert.equal(typeof f.verifiedAt, 'number')

    const after = bodyOf(await call('/dsh-feiyu/api/doctor'))
    assert.ok(!after.entries.some((e) => e.id === 'config.corrupt'), '修复后条目应消失')
    assert.equal(bodyOf(await call('/dsh-feiyu/api/config')).ok, true)
  } finally {
    fs.writeFileSync(CFG, good)
    try { fs.rmSync(CFG + '.bak', { force: true }) } catch {}
  }
})

test('静态页 /dsh-feiyu/ 仍回 200 HTML（旧书签不 404）', async () => {
  const res = await call('/dsh-feiyu/')
  assert.equal(res.statusCode, 200)
  assert.match(String(res.headers?.['Content-Type']), /text\/html/)
  assert.match(res.body, /这个页面已搬家/)
})

test('方法约束：只收 POST 的路由对 GET 回 405 {ok:false}', async () => {
  for (const p of ['/dsh-feiyu/api/platforms', '/dsh-feiyu/api/selftest', '/dsh-feiyu/api/voice-test']) {
    const res = await call(p, { method: 'GET' })
    assert.equal(res.statusCode, 405, p)
    assert.equal(bodyOf(res).ok, false, p)
  }
})

test('响应形状：只读路由的顶层键与搬迁前一致', async () => {
  const cases = [
    ['/dsh-feiyu/api/status', ['ok', 'today', 'scheduler', 'plan', 'sharesToday', 'sharesMax',
      'commentsToday', 'mood', 'dryRun', 'selftestPassed', 'ownerSet', 'qqChannel', 'wxBeat',
      'napcatQr', 'rvcVoice', 'configPath']],
    ['/dsh-feiyu/api/memory', ['ok', 'deprecated', 'note', 'stats', 'recent']],
    ['/dsh-feiyu/api/brain', ['ok', 'mode', 'episodes', 'facts', 'intents', 'consolidation', 'derived', 'tasks', 'today']],
    ['/dsh-feiyu/api/persona', ['ok', 'text']],
    ['/dsh-feiyu/api/services', ['ok', 'services']],
    ['/dsh-feiyu/api/esp32/avatar', ['ok', 'packs', 'ffmpeg']],
  ]
  for (const [p, keys] of cases) {
    const res = await call(p)
    assert.equal(res.statusCode, 200, p)
    const b = bodyOf(res)
    assert.deepEqual(Object.keys(b).sort(), keys.slice().sort(), p + ' 顶层键漂移')
  }
  // 嵌套形状也钉住：services 的六个进程槽 + esp32
  const svc = bodyOf(await call('/dsh-feiyu/api/services'))
  assert.deepEqual(Object.keys(svc.services).sort(),
    ['douyinDm', 'esp32', 'freeRoam', 'freeRoamBili', 'freeRoamDouyin', 'qq', 'wechat', 'webRoam'].sort())
})

test('卸载：effect disposer 可调用，重复调用不抛', () => {
  assert.equal(effects.length, 1, '插件应只注册一个 effect')
  const dispose = effects[0]()
  assert.equal(typeof dispose, 'function')
  dispose()
  dispose()
  // 清掉临时目录（Windows 上文件可能被占用，失败不影响断言）
  try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
})
