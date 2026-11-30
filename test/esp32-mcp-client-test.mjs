// ESP32 形象推送 · MCP 客户端测试（B4）
//
// 覆盖：
// 1. JSON-RPC 信封与 id 从 1 递增；
// 2. 响应按 id 匹配（裸对象与 {type:'mcp', payload} 外壳都认），无关消息返回 false；
// 3. 超时 reject 且 code='E_MCP_TIMEOUT'；
// 4. close() 把未完成请求全部 reject，之后 request() 直接 reject、notify() 返回 false；
// 5. initialize() 成功返回 ok，失败不抛（返回 {ok:false,error}）。
//
// 全部用注入的假 send；不联网、不读配置。
import test from 'node:test'
import assert from 'node:assert/strict'

const { createMcpClient } = await import('../lib/esp32/mcp-client.js')

const silentLogger = { debug() {}, info() {}, warn() {}, error() {} }

function makeClient({ timeoutMs = 200, send } = {}) {
  const sent = []
  const client = createMcpClient({
    send: send ?? ((obj) => { sent.push(obj); return true }),
    timeoutMs,
    logger: silentLogger,
  })
  return { client, sent }
}

// ── 1. 信封与 id 递增 ───────────────────────────────────────────────────────
test('request：发 {type:mcp,payload} 信封，id 从 1 递增', async () => {
  const { client, sent } = makeClient()
  const first = client.request('initialize', { capabilities: {} })
  const second = client.request('tools/list', { cursor: '' })

  assert.equal(sent.length, 2)
  assert.deepEqual(sent[0], {
    type: 'mcp',
    payload: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { capabilities: {} } },
  })
  assert.deepEqual(sent[1], {
    type: 'mcp',
    payload: { jsonrpc: '2.0', id: 2, method: 'tools/list', params: { cursor: '' } },
  })

  client.close('test cleanup')
  await assert.rejects(first, (error) => error.code === 'E_MCP_CLOSED')
  await assert.rejects(second, (error) => error.code === 'E_MCP_CLOSED')
})

test('notify：无 id，关闭后返回 false', () => {
  const { client, sent } = makeClient()
  assert.equal(client.notify('notifications/initialized', {}), true)
  assert.deepEqual(sent[0], {
    type: 'mcp',
    payload: { jsonrpc: '2.0', method: 'notifications/initialized', params: {} },
  })
  client.close('bye')
  assert.equal(client.notify('notifications/initialized', {}), false)
})

// ── 2. 响应匹配 ─────────────────────────────────────────────────────────────
test('handleMessage：裸 JSON-RPC 响应按 id 结算', async () => {
  const { client, sent } = makeClient({ timeoutMs: 1000 })
  const pending = client.request('tools/call', { name: 'self.reboot', arguments: {} })
  const id = sent[0].payload.id

  assert.equal(client.pendingCount, 1)
  assert.equal(client.handleMessage({ jsonrpc: '2.0', id, result: { ok: true } }), true)
  assert.deepEqual(await pending, { ok: true })
  assert.equal(client.pendingCount, 0)

  // 已结算的 id、别的 id、通知都不是给它的
  assert.equal(client.handleMessage({ jsonrpc: '2.0', id, result: {} }), false)
  assert.equal(client.handleMessage({ jsonrpc: '2.0', id: 999, result: {} }), false)
  assert.equal(client.handleMessage({ jsonrpc: '2.0', method: 'notifications/progress' }), false)
  assert.equal(client.handleMessage(null), false)
})

test('handleMessage：网关原样转发的 {type:mcp,payload} 外壳也能匹配', async () => {
  const { client, sent } = makeClient({ timeoutMs: 1000 })
  const pending = client.request('tools/list', {})
  const id = sent[0].payload.id

  const envelope = { session_id: 's1', type: 'mcp', payload: { jsonrpc: '2.0', id, result: { tools: [] } } }
  assert.equal(client.handleMessage(envelope), true)
  assert.deepEqual(await pending, { tools: [] })
})

test('handleMessage：错误响应 reject 并带 rpcCode', async () => {
  const { client, sent } = makeClient({ timeoutMs: 1000 })
  const pending = client.request('tools/call', { name: 'nope', arguments: {} })
  const id = sent[0].payload.id

  assert.equal(client.handleMessage({
    jsonrpc: '2.0',
    id,
    error: { code: -32602, message: 'Unknown tool: nope' },
  }), true)
  await assert.rejects(pending, (error) => {
    assert.equal(error.code, 'E_MCP_ERROR')
    assert.equal(error.rpcCode, -32602)
    assert.match(error.message, /Unknown tool/)
    return true
  })
})

// ── 3. 超时 ─────────────────────────────────────────────────────────────────
test('request：超时 reject 且 code=E_MCP_TIMEOUT', async () => {
  const { client } = makeClient({ timeoutMs: 30 })
  await assert.rejects(
    client.request('initialize', { capabilities: {} }),
    (error) => error.code === 'E_MCP_TIMEOUT' && error instanceof Error,
  )
  assert.equal(client.pendingCount, 0)
})

// ── 4. close ────────────────────────────────────────────────────────────────
test('close：未完成请求全部 reject，后续 request 直接 reject', async () => {
  const { client } = makeClient({ timeoutMs: 5000 })
  const a = client.request('initialize', {})
  const b = client.request('tools/list', {})
  assert.equal(client.pendingCount, 2)

  client.close('device gone')
  assert.equal(client.pendingCount, 0)

  await assert.rejects(a, (error) => error.code === 'E_MCP_CLOSED' && /connection closed/.test(error.message))
  await assert.rejects(b, (error) => error.code === 'E_MCP_CLOSED')
  await assert.rejects(client.request('tools/call', {}), (error) => error.code === 'E_MCP_CLOSED')

  // 幂等：重复 close 不抛
  client.close('again')
})

test('close 后迟到的响应被忽略', async () => {
  const { client, sent } = makeClient({ timeoutMs: 5000 })
  const pending = client.request('tools/list', {})
  const id = sent[0].payload.id
  client.close('gone')

  await assert.rejects(pending, (error) => error.code === 'E_MCP_CLOSED')
  assert.equal(client.handleMessage({ jsonrpc: '2.0', id, result: {} }), false)
})

// ── 5. initialize 尽力而为 ──────────────────────────────────────────────────
test('initialize：成功返回 {ok:true,result}', async () => {
  let client
  const sent = []
  client = createMcpClient({
    send: (obj) => {
      sent.push(obj)
      // 同步回包：验证 pending 在 send 之前登记，不会丢响应。
      client.handleMessage({
        jsonrpc: '2.0',
        id: obj.payload.id,
        result: { protocolVersion: '2024-11-05', serverInfo: { name: 'board' } },
      })
      return true
    },
    timeoutMs: 200,
    logger: silentLogger,
  })

  const result = await client.initialize()
  assert.equal(result.ok, true)
  assert.equal(result.result.protocolVersion, '2024-11-05')
  assert.equal(sent[0].payload.method, 'initialize')
})

test('initialize：失败不抛，返回 {ok:false,error}', async () => {
  const { client } = makeClient({ timeoutMs: 20 })
  const result = await client.initialize()
  assert.equal(result.ok, false)
  assert.equal(result.error.code, 'E_MCP_TIMEOUT')
})

// ── 6. 发送失败 ─────────────────────────────────────────────────────────────
test('send 返回 false：请求立即 reject（E_MCP_SEND），不占 pending', async () => {
  const client = createMcpClient({
    send: () => false,
    timeoutMs: 5000,
    logger: silentLogger,
  })
  await assert.rejects(client.request('tools/call', {}), (error) => error.code === 'E_MCP_SEND')
  assert.equal(client.pendingCount, 0)
})

test('send 抛错：请求 reject 且不影响后续请求', async () => {
  let fail = true
  const sent = []
  const client = createMcpClient({
    send: (obj) => {
      if (fail) throw new Error('ws closed')
      sent.push(obj)
      return true
    },
    timeoutMs: 1000,
    logger: silentLogger,
  })
  await assert.rejects(client.request('initialize', {}), (error) => error.code === 'E_MCP_SEND')

  fail = false
  const pending = client.request('tools/list', {})
  assert.equal(sent.length, 1)
  client.handleMessage({ jsonrpc: '2.0', id: sent[0].payload.id, result: { tools: [] } })
  assert.deepEqual(await pending, { tools: [] })
})
