// ESP32 MCP 客户端：JSON-RPC 2.0 over 设备 WebSocket
//
// 契约见 docs/2026-11-30-platforms-avatar-contract.md §6。
//
// 固件侧事实（按固件源码核对）：
// - 服务端 → 设备的 MCP 消息必须包成 `{type:'mcp', payload:<JSON-RPC>}`：
//   firmware/xiaozhi-esp32/main/protocols/protocol.cc:113-117；
//   固件只处理带 `type` 的文本帧（websocket_protocol.cc:141-155），type='mcp' 时
//   把 `payload` 交给 McpServer（application.cc:716-720）。
// - 设备 → 服务端的响应由 McpServer::SendResponse → Application::SendMcpMessage →
//   Protocol::SendMcpMessage 发出，同样包在 `{type:'mcp', payload}` 里
//   （firmware/xiaozhi-esp32/main/mcp_server.cc:595-601、application.cc:1427-1436）。
//   所以 handleMessage 同时接受裸 JSON-RPC 对象和网关原样转发的 `{type:'mcp', payload}` 外壳。
// - 请求超时默认 8000ms（契约 §6）。
//
// 本模块不碰 WebSocket 细节：发送由注入的 `send(obj)` 完成（宿主传会话的 sendJson），
// 这样网关测试与推送逻辑都可以用假的 send 独立验证。

const DEFAULT_TIMEOUT_MS = 8000

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

function messageOf(error) {
  return error && typeof error.message === 'string' ? error.message : String(error ?? '')
}

function normalizeLogger(logger) {
  const noop = () => {}
  if (!logger) return { debug: noop, warn: noop, error: noop }
  const pick = (name) => (typeof logger[name] === 'function' ? logger[name].bind(logger) : noop)
  return { debug: pick('debug'), warn: pick('warn'), error: pick('error') }
}

function normalizeTimeout(value, fallback = DEFAULT_TIMEOUT_MS) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

/** JSON-RPC 的 id 可能是数字，也可能被设备回成数字字符串；两种都认。 */
function normalizeId(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value)
  return null
}

/**
 * 创建设备 MCP 客户端。
 *
 * @param {Object} options
 * @param {(obj: object) => boolean|void} options.send 把 JSON 写进设备 WebSocket 的函数；
 *        本模块传入的已经是固件要求的 `{type:'mcp', payload}` 外壳。
 * @param {number} [options.timeoutMs=8000] 单次请求超时
 * @param {object} [options.logger] { debug, info, warn, error }（只用到 debug/warn）
 * @returns {{
 *   request: (method: string, params?: object, opts?: {timeoutMs?: number}) => Promise<any>,
 *   notify: (method: string, params?: object) => boolean,
 *   initialize: () => Promise<{ok: boolean, result?: any, error?: Error}>,
 *   close: (reason?: string) => void,
 *   handleMessage: (obj: object) => boolean,
 *   pendingCount: number,
 * }}
 */
export function createMcpClient({ send, timeoutMs = DEFAULT_TIMEOUT_MS, logger } = {}) {
  if (typeof send !== 'function') {
    throw new TypeError('createMcpClient 需要 send 函数')
  }
  const log = normalizeLogger(logger)
  const defaultTimeoutMs = normalizeTimeout(timeoutMs)

  let nextId = 1
  const pending = new Map() // id → { resolve, reject, timer, method }
  let closed = false
  let closeReason = ''

  function closedError() {
    const error = new Error(`connection closed${closeReason ? `: ${closeReason}` : ''}`)
    error.code = 'E_MCP_CLOSED'
    return error
  }

  /**
   * 按固件要求的信封发送；返回 false 表示连接不可用或发送抛错。
   * 注意：protocol.cc:113-117 的发送侧带 session_id，但固件入站分发（application.cc:716-720）
   * 只读 type/payload，不校验 session_id，所以这里不依赖会话 id。
   */
  function sendEnvelope(message) {
    try {
      return send({ type: 'mcp', payload: message }) !== false
    } catch (error) {
      log.warn('MCP 发送失败：', messageOf(error))
      return false
    }
  }

  /**
   * 发起 JSON-RPC 请求。成功 resolve `result`，失败 reject Error（超时 code='E_MCP_TIMEOUT'，
   * 连接已关闭 code='E_MCP_CLOSED'，发送失败 code='E_MCP_SEND'，设备回 error 时为 'E_MCP_ERROR'）。
   */
  function request(method, params, opts = {}) {
    const methodName = String(method ?? '').trim()
    if (!methodName) {
      const error = new Error('MCP 请求缺少 method')
      error.code = 'E_BAD_REQUEST'
      return Promise.reject(error)
    }
    if (closed) return Promise.reject(closedError())

    const ms = normalizeTimeout(opts?.timeoutMs, defaultTimeoutMs)
    const id = nextId
    nextId += 1
    const message = { jsonrpc: '2.0', id, method: methodName }
    if (params !== undefined) message.params = params

    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, timer: null, method: methodName }
      entry.timer = setTimeout(() => {
        // 先删再 reject：避免 close() 或迟到的响应重复结算同一条请求。
        if (!pending.delete(id)) return
        const error = new Error(`MCP 请求超时（${methodName}，${ms}ms）`)
        error.code = 'E_MCP_TIMEOUT'
        reject(error)
      }, ms)
      entry.timer.unref?.()

      // 先登记再发送：send 可能同步触发假设备的响应（测试），此时也能对上 id。
      pending.set(id, entry)
      if (sendEnvelope(message)) return

      if (!pending.delete(id)) return // 已被同步响应结算
      clearTimeout(entry.timer)
      const error = new Error(`MCP 发送失败（${methodName}）：连接不可用`)
      error.code = 'E_MCP_SEND'
      reject(error)
    })
  }

  /**
   * 发送 JSON-RPC 通知（无 id，不等待响应）。
   * 固件对通知类方法（`notifications` 前缀）直接忽略，其他方法会记 Invalid id 但也不回包，
   * 所以这里只返回是否已写入连接。
   */
  function notify(method, params) {
    if (closed) return false
    const methodName = String(method ?? '').trim()
    if (!methodName) return false
    const message = { jsonrpc: '2.0', method: methodName }
    if (params !== undefined) message.params = params
    return sendEnvelope(message)
  }

  /**
   * 收到设备消息。认「id 匹配且带 result/error」的响应并结算；
   * 其他消息（包括通知、别的 id、非响应对象）返回 false，表示"不是给我的"。
   * 同时兼容网关原样转发的 `{type:'mcp', payload}` 外壳（固件 application.cc:716-720）。
   */
  function handleMessage(obj) {
    if (!isPlainObject(obj)) return false
    const message = obj.type === 'mcp' && isPlainObject(obj.payload) ? obj.payload : obj

    if (!Object.prototype.hasOwnProperty.call(message, 'id')) return false
    const hasResult = Object.prototype.hasOwnProperty.call(message, 'result')
    const hasError = Object.prototype.hasOwnProperty.call(message, 'error')
    if (!hasResult && !hasError) return false

    const id = normalizeId(message.id)
    if (id == null) return false
    const entry = pending.get(id)
    if (!entry) return false

    pending.delete(id)
    clearTimeout(entry.timer)

    if (hasError && message.error != null) {
      const rpcError = message.error
      const text = typeof rpcError?.message === 'string' && rpcError.message
        ? rpcError.message
        : `MCP 设备返回错误（${entry.method}）`
      const error = new Error(text)
      error.code = 'E_MCP_ERROR'
      if (rpcError && typeof rpcError === 'object') {
        error.rpcCode = rpcError.code
        error.data = rpcError.data
      }
      entry.reject(error)
      return true
    }

    entry.resolve(message.result)
    return true
  }

  /** initialize 尽力而为（契约 §6）：失败不抛，交给调用方决定是否继续。 */
  async function initialize() {
    try {
      const result = await request('initialize', { capabilities: {} })
      return { ok: true, result }
    } catch (error) {
      log.debug('MCP initialize 失败（继续）：', messageOf(error))
      return { ok: false, error }
    }
  }

  /** 关闭客户端：未完成的请求全部 reject，之后 request() 直接 reject、notify() 返回 false。 */
  function close(reason = '') {
    if (closed) return
    closed = true
    closeReason = typeof reason === 'string' ? reason : String(reason ?? '')
    const entries = [...pending.values()]
    pending.clear()
    for (const entry of entries) {
      clearTimeout(entry.timer)
      entry.reject(closedError())
    }
    log.debug('MCP 客户端已关闭', { pending: entries.length, reason: closeReason })
  }

  return {
    request,
    notify,
    initialize,
    close,
    handleMessage,
    get pendingCount() {
      return pending.size
    },
  }
}
