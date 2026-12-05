// ESP32 形象推送 · 宿主 pushAssets 测试（B4）
//
// 覆盖契约 §5.3 / §6：
// 1. 推送顺序：initialize → self.assets.set_download_url({url}) → self.reboot；
// 2. deviceId 省略时只有唯一在线设备才推，0 台/多台都返回 E_DEVICE_OFFLINE；
// 3. initialize 失败不阻断（尽力而为）；
// 4. set_download_url 失败 → stage='set_download_url'，不再发 reboot；超时映射 E_MCP_TIMEOUT；
// 5. status().devices 不暴露 MCP 内部对象。
//
// 假网关 + 假设备会话；设备回包走 host 包装对象的 mcpHandle（与真网关转发路径一致）。
// 临时目录隔离配置，绝不读写真实 ~/.dsh / ~/.feiyu-ai。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// ── 隔离：必须在 import 业务模块之前设置（paths.mjs 在导入时读取） ─────────────
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-esp32-push-'))
process.env.USERPROFILE = TMP
process.env.HOME = TMP
process.env.DSH_HOME = path.join(TMP, '.dsh')
process.env.FEIYU_CONFIG = path.join(TMP, 'feiyu.config.json')
process.env.FEIYU_DATA_DIR = path.join(TMP, '.feiyu-ai')
fs.mkdirSync(process.env.DSH_HOME, { recursive: true })
fs.mkdirSync(process.env.FEIYU_DATA_DIR, { recursive: true })
fs.writeFileSync(process.env.FEIYU_CONFIG, '{}')

const { createEsp32Host } = await import('../lib/esp32/host.js')

test.after(() => {
  try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
})

const TOKEN = 'test-token-push-0123456789'
const PACK_ID = 'assets-0123456789abcdef'
const PACK_URL = `http://192.168.1.20:8765/xiaozhi/assets/${PACK_ID}.bin`

/**
 * 假网关 + 假底层会话。
 * host 的 sessionFactory 返回包装对象（含 mcpHandle），这里把它交给测试模拟设备回包。
 */
function makeHarness({ mcpTimeoutMs = 300, publicHost: gatewayHost = '192.168.1.20' } = {}) {
  const state = { createSession: null, getAssetsDir: null, starts: 0, stops: 0 }
  const sessions = []

  const createGateway = (options) => {
    state.createSession = options.createSession
    state.getAssetsDir = typeof options.getAssetsDir === 'function' ? options.getAssetsDir : null
    return {
      async start() { state.starts += 1 },
      async stop() { state.stops += 1 },
      address() { return { address: '0.0.0.0', family: 'IPv4', port: 8765 } },
      publicHost() { return gatewayHost },
      publicHostInfo() { return { address: '192.168.1.20', method: 'test' } },
    }
  }

  const createSession = (args) => {
    const session = {
      state: 'idle',
      args,
      closes: 0,
      handleJson() {},
      handleAudio() {},
      abort() { return false },
      close() { session.closes += 1 },
    }
    sessions.push(session)
    return session
  }

  const host = createEsp32Host({
    getConfig: () => ({ esp32: { enabled: true, port: 8765, publicHost: '', token: TOKEN } }),
    createGateway,
    createSession,
    mcpTimeoutMs,
  })
  return { host, state, sessions }
}

/** 默认设备：initialize 与两个工具调用都回 result。 */
function autoReply(obj, reply) {
  const payload = obj?.payload
  if (!payload) return
  queueMicrotask(() => {
    if (payload.method === 'initialize') {
      reply({ id: payload.id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} } } })
      return
    }
    if (payload.method === 'tools/call') {
      reply({ id: payload.id, result: true })
    }
  })
}

/**
 * 登记一台假设备，返回 host 包装对象（网关实际拿到的那个）。
 * @param {(obj: object, reply: Function) => void} [onMcp] 自定义回包；缺省全部成功
 */
function connect(state, deviceId, onMcp = autoReply) {
  const sent = []
  let wrapper = null
  const reply = (payload) => wrapper.mcpHandle({
    session_id: `sess-${deviceId}`,
    type: 'mcp',
    payload: { jsonrpc: '2.0', ...payload },
  })
  const args = {
    deviceId,
    clientId: `client-${deviceId}`,
    sessionId: `sess-${deviceId}`,
    remoteAddress: '192.168.1.50',
    sendJson: (obj) => {
      sent.push(obj)
      onMcp(obj, reply)
      return true
    },
    sendBinary: () => true,
    close: () => {},
    hello: { type: 'hello' },
  }
  wrapper = state.createSession(args)
  return { wrapper, args, sent, reply }
}

const toolNames = (sent) => sent
  .map((obj) => obj.payload)
  .filter((payload) => payload?.method === 'tools/call')
  .map((payload) => payload.params?.name)

// ── 1. 成功推送顺序 ─────────────────────────────────────────────────────────
test('pushAssets：initialize → set_download_url({url}) → reboot', async () => {
  const { host, state } = makeHarness()
  await host.start()

  // 宿主把 dataPath('avatar/dist') 交给网关托管（契约 §5.1/§5.4）
  assert.equal(typeof state.getAssetsDir, 'function')
  assert.equal(state.getAssetsDir(), path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'dist'))

  const dev = connect(state, 'aa:bb:cc:dd:ee:ff')
  const result = await host.pushAssets({
    deviceId: 'aa:bb:cc:dd:ee:ff',
    packId: PACK_ID,
    url: PACK_URL,
    sizeBytes: 2874311,
  })

  assert.equal(result.ok, true)
  assert.equal(result.stage, 'reboot')
  assert.equal(result.url, PACK_URL)
  assert.deepEqual(
    result.steps.map((step) => step.step),
    ['online', 'initialize', 'serve', 'set_download_url', 'reboot'],
  )
  assert.ok(result.steps.every((step) => step.ok), '成功路径每步都应为 ok')

  // 设备侧收到的 JSON-RPC：先 initialize，再两个 tools/call
  assert.equal(dev.sent[0].type, 'mcp')
  assert.equal(dev.sent[0].payload.method, 'initialize')
  assert.equal(dev.sent[0].payload.jsonrpc, '2.0')
  assert.deepEqual(toolNames(dev.sent), ['self.assets.set_download_url', 'self.reboot'])

  const setCall = dev.sent.map((obj) => obj.payload)
    .find((payload) => payload?.params?.name === 'self.assets.set_download_url')
  // 按固件 mcp_server.cc:333-341：Parameter 名是 url，不是 download_url
  assert.deepEqual(setCall.params.arguments, { url: PACK_URL })

  const rebootCall = dev.sent.map((obj) => obj.payload)
    .find((payload) => payload?.params?.name === 'self.reboot')
  assert.deepEqual(rebootCall.params.arguments, {})

  await host.stop()
})

test('pushAssets：url 省略时按 packId + publicHost/端口拼下载地址', async () => {
  const { host, state } = makeHarness()
  await host.start()
  connect(state, 'dev-1')

  const result = await host.pushAssets({ deviceId: 'dev-1', packId: PACK_ID })
  assert.equal(result.ok, true)
  assert.equal(result.url, PACK_URL)
  await host.stop()
})

test('pushAssets：publicHost 是回环 → E_BAD_REQUEST，不碰设备', async () => {
  const { host, state } = makeHarness({ publicHost: '127.0.0.1' })
  await host.start()
  const dev = connect(state, 'dev-loopback')

  const result = await host.pushAssets({ deviceId: 'dev-loopback', packId: PACK_ID })
  assert.equal(result.ok, false)
  assert.equal(result.stage, 'url')
  assert.equal(result.code, 'E_BAD_REQUEST')
  assert.equal(result.url, `http://127.0.0.1:8765/xiaozhi/assets/${PACK_ID}.bin`)
  assert.equal(dev.sent.length, 0)
  await host.stop()
})

// ── 2. 设备离线 / 歧义 ──────────────────────────────────────────────────────
test('pushAssets：没有在线设备 → E_DEVICE_OFFLINE，stage=online', async () => {
  const { host } = makeHarness()
  await host.start()

  const result = await host.pushAssets({ packId: PACK_ID, url: PACK_URL })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'E_DEVICE_OFFLINE')
  assert.equal(result.stage, 'online')
  assert.deepEqual(result.steps, [{ step: 'online', ok: false, error: '当前没有在线设备' }])
  await host.stop()
})

test('pushAssets：多台在线且未指定 deviceId → E_DEVICE_OFFLINE（提示台数）', async () => {
  const { host, state } = makeHarness()
  await host.start()
  connect(state, 'dev-a')
  connect(state, 'dev-b')

  const result = await host.pushAssets({ packId: PACK_ID, url: PACK_URL })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'E_DEVICE_OFFLINE')
  assert.equal(result.stage, 'online')
  assert.match(result.error, /2 台/)
  await host.stop()
})

test('pushAssets：指定 deviceId 只推给对应设备', async () => {
  const { host, state } = makeHarness()
  await host.start()
  const a = connect(state, 'dev-a')
  const b = connect(state, 'dev-b')

  const result = await host.pushAssets({ deviceId: 'dev-b', packId: PACK_ID, url: PACK_URL })
  assert.equal(result.ok, true)
  assert.deepEqual(toolNames(a.sent), [])
  assert.deepEqual(toolNames(b.sent), ['self.assets.set_download_url', 'self.reboot'])
  await host.stop()
})

test('pushAssets：deviceId 大小写不敏感（面板小写 / 设备上报大写）', async () => {
  const { host, state } = makeHarness()
  await host.start()
  connect(state, 'AA:BB:CC:DD:EE:01')
  const b = connect(state, 'AA:BB:CC:DD:EE:02')

  // 面板把 Device-Id 统一小写后发过来，设备 hello 里是大写 —— 必须能匹配上
  const result = await host.pushAssets({ deviceId: 'aa:bb:cc:dd:ee:02', packId: PACK_ID, url: PACK_URL })
  assert.equal(result.ok, true, result.error)
  assert.deepEqual(toolNames(b.sent), ['self.assets.set_download_url', 'self.reboot'])
  await host.stop()
})

// ── 3. initialize 尽力而为 ──────────────────────────────────────────────────
test('pushAssets：initialize 超时/失败不阻断后续推送', async () => {
  const { host, state } = makeHarness({ mcpTimeoutMs: 25 })
  await host.start()

  // 只回工具调用，不回 initialize → initialize 超时，但 set_download_url/reboot 照发
  const dev = connect(state, 'dev-1', (obj, reply) => {
    const payload = obj?.payload
    if (payload?.method !== 'tools/call') return
    queueMicrotask(() => reply({ id: payload.id, result: true }))
  })

  const result = await host.pushAssets({ deviceId: 'dev-1', packId: PACK_ID, url: PACK_URL })
  assert.equal(result.ok, true)
  assert.equal(result.stage, 'reboot')
  const initStep = result.steps.find((step) => step.step === 'initialize')
  assert.equal(initStep.ok, false, 'initialize 失败要如实记录')
  assert.ok(initStep.error, '失败步骤应带脱敏错误文本')
  assert.deepEqual(toolNames(dev.sent), ['self.assets.set_download_url', 'self.reboot'])
  await host.stop()
})

// ── 4. 工具调用失败 ─────────────────────────────────────────────────────────
test('pushAssets：set_download_url 失败 → stage=set_download_url，且不再发 reboot', async () => {
  const { host, state } = makeHarness()
  await host.start()

  const dev = connect(state, 'dev-1', (obj, reply) => {
    const payload = obj?.payload
    if (!payload) return
    queueMicrotask(() => {
      if (payload.method === 'initialize') {
        reply({ id: payload.id, result: { capabilities: { tools: {} } } })
        return
      }
      if (payload.params?.name === 'self.assets.set_download_url') {
        reply({ id: payload.id, error: { code: -32603, message: 'nvs write failed' } })
        return
      }
      reply({ id: payload.id, result: true })
    })
  })

  const result = await host.pushAssets({ deviceId: 'dev-1', packId: PACK_ID, url: PACK_URL })
  assert.equal(result.ok, false)
  assert.equal(result.stage, 'set_download_url')
  assert.equal(result.code, 'E_INTERNAL')
  assert.match(result.error, /nvs write failed/)
  assert.deepEqual(toolNames(dev.sent), ['self.assets.set_download_url'], '失败后不得再发 reboot')
  assert.equal(result.steps.at(-1).step, 'set_download_url')
  assert.equal(result.steps.at(-1).ok, false)
  await host.stop()
})

test('pushAssets：设备不回包 → E_MCP_TIMEOUT，stage 为失败步骤', async () => {
  const { host, state } = makeHarness({ mcpTimeoutMs: 25 })
  await host.start()

  // 完全静默的假设备
  connect(state, 'dev-1', () => {})

  const result = await host.pushAssets({ deviceId: 'dev-1', packId: PACK_ID, url: PACK_URL })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'E_MCP_TIMEOUT')
  assert.equal(result.stage, 'set_download_url')
  await host.stop()
})

test('pushAssets：reboot 时设备断连（真机重启）→ 视为成功', async () => {
  const { host, state } = makeHarness()
  await host.start()

  // 真机：self.reboot 的回包排在重启任务之后，连接先断，宿主只能拿到 closed。
  connect(state, 'dev-1', (obj, reply) => {
    const payload = obj?.payload
    if (!payload) return
    queueMicrotask(() => {
      if (payload.params?.name === 'self.reboot') {
        reply({ id: payload.id, error: { code: -32000, message: 'connection closed: device session closed' } })
        return
      }
      reply({ id: payload.id, result: true })
    })
  })

  // 假设备回 error 时 mcp-client 会映射成 E_MCP_ERROR，不会走 E_MCP_CLOSED；
  // 真机断连则是 pending 被 close() 以 E_MCP_CLOSED 拒绝，下面直接验证后者。
  const result = await host.pushAssets({ deviceId: 'dev-1', packId: PACK_ID, url: PACK_URL })
  assert.equal(result.ok, false, '设备明确回 error 时仍算失败')
  assert.equal(result.stage, 'reboot')

  // 模拟真机：发 reboot 后立刻关闭 MCP（pending 以 E_MCP_CLOSED 拒绝）
  const dev2 = connect(state, 'dev-2')
  const pending = host.pushAssets({ deviceId: 'dev-2', packId: PACK_ID, url: PACK_URL })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.ok(toolNames(dev2.sent).includes('self.reboot'), '应已发出 self.reboot')
  dev2.wrapper.close()
  const closed = await pending
  assert.equal(closed.ok, true, '连接因重启断开不应报失败：' + JSON.stringify(closed))
  assert.equal(closed.stage, 'reboot')
  assert.ok(closed.steps.every((step) => step.ok), '重启断开这一步应记为成功')
  await host.stop()
})

test('pushAssets：reboot 失败 → stage=reboot，E_INTERNAL', async () => {
  const { host, state } = makeHarness()
  await host.start()

  connect(state, 'dev-1', (obj, reply) => {
    const payload = obj?.payload
    if (!payload) return
    queueMicrotask(() => {
      if (payload.params?.name === 'self.reboot') {
        reply({ id: payload.id, error: { code: -32603, message: 'reboot failed' } })
        return
      }
      reply({ id: payload.id, result: true })
    })
  })

  const result = await host.pushAssets({ deviceId: 'dev-1', packId: PACK_ID, url: PACK_URL })
  assert.equal(result.ok, false)
  assert.equal(result.stage, 'reboot')
  assert.equal(result.code, 'E_INTERNAL')
  assert.equal(result.steps.at(-1).step, 'reboot')
  await host.stop()
})

// ── 5. 状态不暴露内部对象 ───────────────────────────────────────────────────
test('status().devices：只有公开字段，不含 mcp / mcpHandle', async () => {
  const { host, state } = makeHarness()
  await host.start()
  connect(state, 'dev-1')

  const status = host.status()
  assert.equal(status.devices.length, 1)
  assert.deepEqual(
    Object.keys(status.devices[0]).sort(),
    ['clientId', 'connectedAt', 'deviceId', 'lastSeenAt', 'remoteAddress', 'sessionId', 'state'],
  )
  assert.equal(JSON.stringify(status).includes('mcpHandle'), false)
  assert.equal(JSON.stringify(status).includes('"mcp"'), false)
  await host.stop()
})

// ── 6. 宿主停止时收掉 MCP pending ───────────────────────────────────────────
test('host.stop()：在途 MCP 请求被 reject，不会挂到超时', async () => {
  const { host, state } = makeHarness({ mcpTimeoutMs: 5000 })
  await host.start()
  // 设备静默：initialize 会一直挂着
  connect(state, 'dev-1', () => {})

  const pendingPush = host.pushAssets({ deviceId: 'dev-1', packId: PACK_ID, url: PACK_URL })
  // 等 initialize 真正发出
  await new Promise((resolve) => setTimeout(resolve, 10))
  await host.stop()

  const result = await pendingPush
  assert.equal(result.ok, false)
  assert.equal(result.stage, 'set_download_url')
  assert.equal(result.code, 'E_INTERNAL', '连接关闭不是超时，按 E_INTERNAL 返回')
})
