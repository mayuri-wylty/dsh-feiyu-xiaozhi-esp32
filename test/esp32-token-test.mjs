// ESP32 令牌轮换（T11）HTTP 契约测试。
//
// 计划里 T11 的验收是「轮换后旧 token 401」+「响应不含 token」。旧 token 401
// 由 test/esp32-sim/run.mjs 用真实网关验证；这里钉死宿主路由的契约：
//
//   ① POST /dsh-feiyu/api/esp32/token：写新 token（config-store，带 .bak）→ 重启网关；
//      响应只有 tokenSet:true 与一句下一步，**任何位置都不出现新/旧 token 明文**
//   ② 写配置失败：不重启网关，返回 500 E_TOKEN_WRITE_FAILED
//   ③ 网关重启失败：token 已写入，如实返回 500 E_RESTART_FAILED + tokenSet:true
//   ④ 平台开关关着：轮换成功但网关不启动，返回 200 + 明确的下一步
//   ⑤ 方法约束：GET/PUT → 405，且不写配置、不重启
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// ── 隔离：必须在 import 业务模块之前设置（paths.mjs 在导入时读取） ─────────────
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-esp32-token-'))
process.env.USERPROFILE = TMP
process.env.HOME = TMP
process.env.DSH_HOME = path.join(TMP, '.dsh')
process.env.FEIYU_CONFIG = path.join(TMP, 'feiyu.config.json')
process.env.FEIYU_DATA_DIR = path.join(TMP, '.feiyu-ai')
fs.mkdirSync(process.env.DSH_HOME, { recursive: true })
fs.mkdirSync(process.env.FEIYU_DATA_DIR, { recursive: true })
fs.writeFileSync(process.env.FEIYU_CONFIG, '{}')

const { createConfigStore } = await import('../lib/config-store.js')
const { registerEsp32TokenRoutes, rotateEsp32Token } = await import('../lib/routes/esp32-token.js')

test.after(() => {
  try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
})

const OLD_TOKEN = 'old-esp32-token-0123456789abcdef'
const TOKEN_HEX = /^[0-9a-f]{48}$/
let seq = 0

function makeStore() {
  seq += 1
  const file = path.join(TMP, `cfg-${seq}.json`)
  fs.writeFileSync(file, JSON.stringify({
    platforms: { esp32: true },
    esp32: { enabled: true, port: 18800, publicHost: '192.168.1.10', token: OLD_TOKEN },
  }, null, 2))
  return { file, store: createConfigStore({ configPath: file }) }
}

function makeRoute(store, esp32Host) {
  const routes = new Map()
  registerEsp32TokenRoutes({
    route: (p, h) => routes.set(p, h),
    json: (res, code, obj) => { res.statusCode = code; res.body = obj },
    store,
    esp32Host,
  })
  return routes.get('/dsh-feiyu/api/esp32/token')
}

async function call(handler, { method = 'POST' } = {}) {
  const res = { statusCode: 0, body: null }
  await handler({ method, url: '/dsh-feiyu/api/esp32/token', headers: { host: '127.0.0.1:3080' } }, res)
  return res
}

const jsonText = (res) => JSON.stringify(res.body ?? null)

test('POST：写新 token（走 config-store，生成 .bak）→ 重启网关，响应不含 token', async () => {
  const { file, store } = makeStore()
  let restarts = 0
  const host = {
    restart: async () => {
      restarts += 1
      return { started: true, enabled: true, running: true, address: { port: 18800 } }
    },
  }

  const res = await call(makeRoute(store, host))
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.ok, true)
  assert.equal(res.body.tokenSet, true)
  assert.equal(res.body.restarted, true)
  assert.equal(res.body.running, true)
  assert.match(String(res.body.nextStep), /断电重启/)
  assert.equal(restarts, 1, '必须先写 token、再重启网关')

  const newToken = store.read().esp32.token
  assert.match(newToken, TOKEN_HEX, '新 token 应是 48 位十六进制')
  assert.notEqual(newToken, OLD_TOKEN)
  assert.ok(!jsonText(res).includes(newToken), '响应不得回显新 token')
  assert.ok(!jsonText(res).includes(OLD_TOKEN), '响应不得回显旧 token')
  assert.equal('token' in res.body, false, '响应不得带 token 字段')

  // config-store 的原子写 + 写前快照：.bak 是上一份合法配置（含旧 token），文件本身是合法 JSON。
  assert.ok(fs.existsSync(file + '.bak'), '应留下 .bak')
  assert.equal(JSON.parse(fs.readFileSync(file + '.bak', 'utf8')).esp32.token, OLD_TOKEN)
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).esp32.token, newToken)
})

test('两次轮换生成不同 token', async () => {
  const { store } = makeStore()
  const host = { restart: async () => ({ started: true, enabled: true, running: true }) }
  const handler = makeRoute(store, host)
  assert.equal((await call(handler)).statusCode, 200)
  const first = store.read().esp32.token
  assert.equal((await call(handler)).statusCode, 200)
  const second = store.read().esp32.token
  assert.notEqual(first, second)
  assert.match(first, TOKEN_HEX)
  assert.match(second, TOKEN_HEX)
})

test('写配置失败：不重启网关，500 E_TOKEN_WRITE_FAILED，响应不含 token', async () => {
  let restarts = 0
  const store = { update() { throw new Error('磁盘已满') } }
  const host = { restart: async () => { restarts += 1; return { started: true, enabled: true, running: true } } }

  const res = await call(makeRoute(store, host))
  assert.equal(res.statusCode, 500)
  assert.equal(res.body.ok, false)
  assert.equal(res.body.code, 'E_TOKEN_WRITE_FAILED')
  assert.match(res.body.error, /磁盘已满/)
  assert.equal(restarts, 0, '写失败时绝不能重启网关')
  assert.equal(/[0-9a-f]{48}/.test(jsonText(res)), false, '响应不得出现 token 形态的字符串')
})

test('网关重启失败：token 已写入，500 E_RESTART_FAILED + tokenSet:true', async () => {
  const { store } = makeStore()
  const host = {
    restart: async () => ({
      started: false,
      enabled: true,
      running: false,
      lastError: '端口 18800 被占用',
    }),
  }

  const res = await call(makeRoute(store, host))
  assert.equal(res.statusCode, 500)
  assert.equal(res.body.code, 'E_RESTART_FAILED')
  assert.equal(res.body.tokenSet, true, 'token 确实已经写进配置')
  assert.equal(res.body.restarted, false)
  assert.match(res.body.error, /18800/)

  const newToken = store.read().esp32.token
  assert.notEqual(newToken, OLD_TOKEN)
  assert.ok(!jsonText(res).includes(newToken), '错误响应也不得回显 token')
})

test('restart 抛错：500 E_RESTART_FAILED，响应不含 token', async () => {
  const { store } = makeStore()
  const host = { restart: async () => { throw new Error('网关进程崩了') } }
  const res = await call(makeRoute(store, host))
  assert.equal(res.statusCode, 500)
  assert.equal(res.body.code, 'E_RESTART_FAILED')
  assert.equal(res.body.tokenSet, true)
  const newToken = store.read().esp32.token
  assert.ok(!jsonText(res).includes(newToken))
})

test('平台开关关着：轮换成功但不启动网关，200 + 下一步说明', async () => {
  const { store } = makeStore()
  const host = { restart: async () => ({ started: false, enabled: false, running: false }) }
  const res = await call(makeRoute(store, host))
  assert.equal(res.statusCode, 200)
  assert.equal(res.body.ok, true)
  assert.equal(res.body.tokenSet, true)
  assert.equal(res.body.restarted, false)
  assert.equal(res.body.running, false)
  assert.match(String(res.body.nextStep), /平台开关|下次启动/)
  assert.match(String(res.body.nextStep), /断电重启/)
  assert.ok(!jsonText(res).includes(store.read().esp32.token))
})

test('方法约束：GET / PUT → 405，不写配置、不重启', async () => {
  const { store } = makeStore()
  let restarts = 0
  const host = { restart: async () => { restarts += 1; return { started: true, enabled: true, running: true } } }
  const handler = makeRoute(store, host)

  for (const method of ['GET', 'PUT', 'DELETE']) {
    const res = await call(handler, { method })
    assert.equal(res.statusCode, 405, method)
    assert.equal(res.body.ok, false)
  }
  assert.equal(store.read().esp32.token, OLD_TOKEN, '非 POST 不得改 token')
  assert.equal(restarts, 0)
})

test('依赖缺失：没有 store / esp32Host 时回 500，不抛错', async () => {
  const noStore = await rotateEsp32Token({ esp32Host: { restart: async () => ({}) } })
  assert.equal(noStore.statusCode, 500)
  assert.equal(noStore.body.ok, false)

  const noHost = await rotateEsp32Token({ store: { update() {} } })
  assert.equal(noHost.statusCode, 500)
  assert.equal(noHost.body.ok, false)
})
