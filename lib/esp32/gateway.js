// T12：小智 ESP32 网关（OTA + WebSocket v1）
//
// 职责（契约见 lib/esp32/contracts.js）：
// - HTTP：GET/POST /xiaozhi/ota/（兼容无尾斜杠），返回固件可解析的 OTA JSON；
//   不含 mqtt/activation，token 放在 websocket.token（固件会写入 NVS）。
// - HTTP：GET /xiaozhi/assets/assets-<16 hex>.bin 流式下发形象包（契约 §5.4）；
//   必须带 Content-Length（固件 assets.cc:517-522 用 GetBodyLength 判断，缺了直接失败）。
// - WS：/xiaozhi/v1/ upgrade，Authorization: Bearer <token> 必填且 timing-safe 比较；
//   10 秒内未收到 hello 关闭连接；非法 JSON 只关当前连接。
// - WS：type='mcp' 的设备消息原样交给会话的 mcpHandle（宿主注入 MCP 客户端）；
//   未接 MCP 客户端的老会话仍按「忽略且不报错」处理。
// - token：配置为空时生成 ≥16 字节随机 token，经 saveEsp32Config({ esp32: { token } }) 写回；
//   token 绝不写入日志，HTTP 错误响应不回显 token。
// - publicHost：按 docs/spikes.md §A3 选网卡（见 ./gateway/public-host.js），显式配置优先。
// - 生命周期：start()/stop() 幂等；端口占用给出明确错误；stop() 释放端口并关闭全部连接。
//
// T13 会话状态机通过 options.createSession 注入：
//   createSession({ deviceId, clientId, sessionId, remoteAddress, sendJson, sendBinary, close, hello })
// 会话对象可实现 handleJson(json) / handleAudio(buffer) / abort(reason) / close()。
import http from 'node:http'
import { swallow } from '../../core/infra/swallow.js'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import {
  ASSETS_PATH,
  AUDIO,
  DEFAULT_PORT,
  HELLO_TIMEOUT_MS,
  OTA_PATH,
  WS_PATH,
  mergeEsp32Config,
} from './contracts.js'
import { config, saveEsp32Config } from '../../core/lib/config.mjs'
import { collectWindowsNetworkInfo, selectPublicHost } from './gateway/public-host.js'

export const WS_CLOSE = Object.freeze({
  NORMAL: 1000,
  GOING_AWAY: 1001,
  PROTOCOL_ERROR: 1002,
  INVALID_JSON: 1007,
  SESSION_ERROR: 1011,
  HELLO_TIMEOUT: 4000,
  DEVICE_NOT_ALLOWED: 4003,
})

const OTA_PATH_COMPAT = OTA_PATH.replace(/\/$/, '')
const WS_PATH_COMPAT = WS_PATH.replace(/\/$/, '')
// 契约 §5.4：只放行 assets-<16 位小写十六进制>.bin，其余（含 ..、绝对路径、URL 编码穿越）一律 404。
const ASSETS_NAME_RE = /^assets-[0-9a-f]{16}\.bin$/
const STATUS_TEXT = Object.freeze({ 401: 'Unauthorized', 404: 'Not Found' })
const MAX_HTTP_BODY_BYTES = 64 * 1024
const MAX_WS_PAYLOAD_BYTES = 1 * 1024 * 1024

function isOtaPath(pathname) {
  return pathname === OTA_PATH || pathname === OTA_PATH_COMPAT
}

function isWsPath(pathname) {
  return pathname === WS_PATH || pathname === WS_PATH_COMPAT
}

function normalizeLogger(logger) {
  const noop = () => {}
  if (!logger) {
    return {
      debug: noop,
      info: (...args) => console.log('[esp32-gateway]', ...args),
      warn: (...args) => console.warn('[esp32-gateway]', ...args),
      error: (...args) => console.error('[esp32-gateway]', ...args),
    }
  }
  const pick = (name, fallback = noop) => (typeof logger[name] === 'function'
    ? logger[name].bind(logger)
    : fallback)
  return {
    debug: pick('debug'),
    info: pick('info'),
    warn: pick('warn'),
    error: pick('error'),
  }
}

function headerString(value) {
  if (Array.isArray(value)) return value.length > 0 ? String(value[0]) : ''
  return value == null ? '' : String(value)
}

/**
 * 校验 Authorization: Bearer <token>。
 * 先比较长度（长度不等直接拒绝），再用 crypto.timingSafeEqual 定长比较。
 */
export function verifyBearerToken(header, token) {
  if (typeof header !== 'string' || typeof token !== 'string' || token.length === 0) return false
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim())
  if (!match) return false
  const provided = Buffer.from(match[1], 'utf8')
  const expected = Buffer.from(token, 'utf8')
  if (provided.length !== expected.length) return false
  try {
    return crypto.timingSafeEqual(provided, expected)
  } catch {
    return false
  }
}

function sendJsonResponse(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  })
  res.end(body)
}

function readJsonBody(req, limit = MAX_HTTP_BODY_BYTES) {
  return new Promise((resolve) => {
    let size = 0
    let done = false
    const chunks = []
    const finish = (value) => {
      if (done) return
      done = true
      resolve(value)
    }
    req.on('data', (chunk) => {
      if (done) return
      size += chunk.length
      if (size > limit) {
        req.removeAllListeners('data')
        req.resume()
        finish(null)
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (done) return
      const raw = Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '')
      if (!raw.trim()) return finish(null)
      try {
        finish(JSON.parse(raw))
      } catch {
        finish(null)
      }
    })
    req.on('error', () => finish(null))
  })
}

function rejectUpgrade(socket, status, message, extraHeaders = {}) {
  const body = `${message}\n`
  const lines = [
    `HTTP/1.1 ${status} ${STATUS_TEXT[status] || 'Error'}`,
    'Connection: close',
    'Content-Type: text/plain; charset=utf-8',
    `Content-Length: ${Buffer.byteLength(body)}`,
    ...Object.entries(extraHeaders).map(([key, value]) => `${key}: ${value}`),
    '',
    body,
  ]
  try {
    socket.end(lines.join('\r\n'))
  } catch {
    try { socket.destroy() } catch (_swErr) { swallow('esp32-gateway:1', _swErr) }
  }
}

/**
 * 创建 ESP32 网关。
 * @param {object} [options]
 * @param {string} [options.host='0.0.0.0'] 监听地址（测试用 127.0.0.1）
 * @param {number} [options.port] 监听端口，默认 config().esp32.port
 * @param {object} [options.esp32] 覆盖 esp32 配置（测试注入，避免读真实配置）
 * @param {Function} [options.getConfig] 返回完整配置，默认 tools/lib/config.mjs 的 config()
 * @param {Function} [options.saveConfig] token 写回函数，默认 saveEsp32Config
 * @param {(report: {deviceId: string, clientId: string, boardIp: string, remoteAddress: string}) => void}
 *        [options.onOtaReport] 设备 OTA POST 里带了 board.ip 时回调（宿主用来做网络变化检测）；
 *        回调抛错只记日志，不影响 OTA 响应
 * @param {object} [options.logger] { debug, info, warn, error }
 * @param {object} [options.interfaces] 覆盖 os.networkInterfaces()（测试）
 * @param {object[]} [options.routes] 覆盖 Windows 默认路由（测试）
 * @param {Record<string, number>} [options.addressIndexes] 覆盖 IP → InterfaceIndex（测试）
 * @param {number} [options.helloTimeoutMs] hello 超时，默认 HELLO_TIMEOUT_MS
 * @param {Function} [options.createSession] 会话工厂（T13 注入）
 * @param {() => string|null} [options.getAssetsDir] 形象包目录（宿主传 dataPath('avatar/dist')）；
 *        未注入时 /xiaozhi/assets/ 一律 404
 * @param {Function} [options.now] 时间源，默认 Date.now
 * @returns {{ start: Function, stop: Function, address: Function, publicHost: Function, publicHostInfo: Function }}
 */
export function createGateway(options = {}) {
  const getConfig = typeof options.getConfig === 'function' ? options.getConfig : config
  const saveConfig = typeof options.saveConfig === 'function' ? options.saveConfig : saveEsp32Config
  const logger = normalizeLogger(options.logger)
  const host = options.host ?? '0.0.0.0'
  const esp32 = mergeEsp32Config(options.esp32 ?? (getConfig()?.esp32 ?? {}))
  const portValue = options.port != null ? Number(options.port) : Number(esp32.port)
  const port = Number.isFinite(portValue) ? portValue : DEFAULT_PORT
  const helloTimeoutMs = Number.isFinite(Number(options.helloTimeoutMs))
    ? Number(options.helloTimeoutMs)
    : HELLO_TIMEOUT_MS
  const createSession = typeof options.createSession === 'function' ? options.createSession : null
  const getAssetsDir = typeof options.getAssetsDir === 'function' ? options.getAssetsDir : null
  const onOtaReport = typeof options.onOtaReport === 'function' ? options.onOtaReport : null
  const now = typeof options.now === 'function' ? options.now : Date.now

  let server = null
  let wss = null
  let startPromise = null
  let stopPromise = null
  let hostSelection = null
  const connections = new Map()
  const sockets = new Set()

  async function ensureToken() {
    if (esp32.token) return false
    const token = crypto.randomBytes(24).toString('hex')
    // 先更新内存，保证即使写回失败，本次运行 OTA/WS 也使用同一个 token。
    esp32.token = token
    try {
      await saveConfig({ esp32: { token } })
    } catch (error) {
      // 注意：错误信息里不能带 token。
      logger.error('esp32 token 写回配置失败（本次运行使用内存 token）：', error?.message ?? String(error))
    }
    return true
  }

  async function resolveHostSelection() {
    const interfaces = options.interfaces ?? os.networkInterfaces()
    const explicit = String(esp32.publicHost ?? '').trim()
    if (explicit) {
      return selectPublicHost({ interfaces, routes: [], addressIndexes: {}, override: explicit })
    }

    let routes = options.routes
    let addressIndexes = options.addressIndexes
    if (routes == null) {
      const info = await collectWindowsNetworkInfo()
      routes = info.routes
      addressIndexes = info.addressIndexes
      if (info.error) {
        logger.warn('读取 Windows 默认路由失败，按 RFC1918 规则兜底：', info.error)
      }
    }
    return selectPublicHost({
      interfaces,
      routes: routes ?? [],
      addressIndexes: addressIndexes ?? {},
      override: '',
    })
  }

  function address() {
    const info = server?.address()
    return info && typeof info === 'object' ? info : null
  }

  function publicHost() {
    if (hostSelection?.address) return hostSelection.address
    const explicit = String(esp32.publicHost ?? '').trim()
    return explicit || null
  }

  function publicHostInfo() {
    if (hostSelection) return { ...hostSelection }
    const explicit = String(esp32.publicHost ?? '').trim()
    return explicit
      ? { address: explicit, interfaceName: null, method: 'explicit', route: null, candidates: [], eligibleAddresses: [], defaultRoutes: [] }
      : null
  }

  function listenError(cause) {
    const code = cause?.code || 'ERROR'
    const detail = code === 'EADDRINUSE'
      ? `端口 ${port} 已被占用，请关闭占用该端口的程序或修改 esp32.port`
      : (cause?.message ?? String(cause))
    const error = new Error(`esp32 gateway 无法监听 ${host}:${port}（${code}）：${detail}`)
    error.code = code
    error.cause = cause
    return error
  }

  function handleOta(req, res) {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST')
      sendJsonResponse(res, 405, { ok: false, error: 'method not allowed' })
      return Promise.resolve()
    }
    return (async () => {
      let deviceVersion = ''
      if (req.method === 'POST') {
        const body = await readJsonBody(req)
        const version = body?.application?.version
        if (typeof version === 'string') deviceVersion = version
        // 固件 board.GetSystemInfoJson() 把 board.ip 一起 POST 过来（wifi_board.cc:265-276）。
        // 宿主只拿它做网络变化检测；OTA 响应与日志都不回显 token。
        const boardIp = typeof body?.board?.ip === 'string' ? body.board.ip.trim().slice(0, 64) : ''
        if (boardIp && onOtaReport) {
          try {
            onOtaReport({
              deviceId: headerString(req.headers?.['device-id']),
              clientId: headerString(req.headers?.['client-id']),
              boardIp,
              remoteAddress: req.socket?.remoteAddress ?? '',
            })
          } catch (error) {
            logger.warn('OTA 上报处理失败（不影响 OTA 响应）：', error?.message ?? String(error))
          }
        }
      }
      const bound = address()
      const boundPort = bound ? bound.port : port
      const otaHost = publicHost() || '127.0.0.1'
      sendJsonResponse(res, 200, {
        firmware: {
          // 首版不做 OTA 升级：url 为空字符串，force=0，固件不会触发下载。
          version: deviceVersion || '0.0.0',
          force: 0,
          url: '',
        },
        websocket: {
          url: `ws://${otaHost}:${boundPort}${WS_PATH}`,
          token: esp32.token,
        },
        server_time: {
          timestamp: now(),
          timezone_offset: -new Date().getTimezoneOffset(),
        },
      })
    })()
  }

  function sendNotFound(res) {
    sendJsonResponse(res, 404, { ok: false, error: 'not found' })
  }

  /**
   * GET /xiaozhi/assets/assets-<16 hex>.bin：流式下发形象包（契约 §5.4）。
   *
   * 固件 assets.cc:495-522 用 GET + GetBodyLength() 取 Content-Length，为 0 直接判失败；
   * 所以这里先 stat 拿到大小，写死 Content-Length 后再 createReadStream().pipe(res)，
   * 不把几 MB 的包整块读进内存。
   */
  function handleAssets(req, res, pathname) {
    try {
      if (req.method !== 'GET') {
        sendNotFound(res)
        return
      }
      // 路径名保持 URL 编码原样；只接受严格文件名，任何 %、/、\、.. 都会被正则挡掉。
      const name = pathname.slice(ASSETS_PATH.length)
      if (!ASSETS_NAME_RE.test(name)) {
        sendNotFound(res)
        return
      }

      const dir = getAssetsDir ? getAssetsDir() : null
      if (!dir) {
        sendNotFound(res)
        return
      }

      // 防御性二次校验：即使正则将来放宽，也不允许跳出注入的目录。
      const root = path.resolve(String(dir))
      const file = path.resolve(root, name)
      if (path.dirname(file) !== root) {
        sendNotFound(res)
        return
      }

      fs.stat(file, (error, stat) => {
        if (error || !stat.isFile()) {
          sendNotFound(res)
          return
        }
        try {
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            // 固件缺 Content-Length 会直接失败：assets.cc:517-522。
            'Content-Length': stat.size,
            'Cache-Control': 'no-store',
          })
        } catch (writeError) {
          logger.warn('写形象包响应头失败：', writeError?.message ?? String(writeError))
          try { res.destroy() } catch (_swErr) { swallow('esp32-gateway:2', _swErr) }
          return
        }

        const stream = fs.createReadStream(file)
        stream.on('error', (streamError) => {
          logger.warn('读取形象包失败：', streamError?.message ?? String(streamError))
          try { res.destroy() } catch (_swErr) { swallow('esp32-gateway:3', _swErr) }
        })
        // 设备中途断开时释放文件句柄。
        res.on('close', () => {
          try { stream.destroy() } catch (_swErr) { swallow('esp32-gateway:4', _swErr) }
        })
        stream.pipe(res)
      })
    } catch (error) {
      logger.error('处理形象包下载失败：', error?.message ?? String(error))
      if (!res.headersSent) sendNotFound(res)
      else { try { res.destroy() } catch (_swErr) { swallow('esp32-gateway:5', _swErr) } }
    }
  }

  function handleRequest(req, res) {
    try {
      const pathname = new URL(req.url || '/', 'http://localhost').pathname
      if (isOtaPath(pathname)) {
        handleOta(req, res).catch((error) => {
          logger.error('处理 OTA 请求失败：', error?.message ?? String(error))
          try { sendJsonResponse(res, 500, { ok: false, error: 'internal error' }) } catch (_swErr) { swallow('esp32-gateway:6', _swErr) }
        })
        return
      }
      if (pathname.startsWith(ASSETS_PATH)) {
        handleAssets(req, res, pathname)
        return
      }
      sendJsonResponse(res, 404, { ok: false, error: 'not found' })
    } catch (error) {
      logger.error('处理 HTTP 请求失败：', error?.message ?? String(error))
      try { sendJsonResponse(res, 500, { ok: false, error: 'internal error' }) } catch (_swErr) { swallow('esp32-gateway:7', _swErr) }
    }
  }

  function handleUpgrade(req, socket, head) {
    try {
      const pathname = new URL(req.url || '/', 'http://localhost').pathname
      if (!isWsPath(pathname)) {
        rejectUpgrade(socket, 404, 'Not Found')
        return
      }
      if (!verifyBearerToken(req.headers?.authorization, esp32.token)) {
        logger.warn('WS upgrade 拒绝：Bearer token 缺失或不匹配', { remote: socket.remoteAddress })
        rejectUpgrade(socket, 401, 'Unauthorized', { 'WWW-Authenticate': 'Bearer' })
        return
      }
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
    } catch (error) {
      logger.error('WS upgrade 处理失败：', error?.message ?? String(error))
      try { socket.destroy() } catch (_swErr) { swallow('esp32-gateway:8', _swErr) }
    }
  }

  function sendJsonToConn(conn, obj) {
    const { ws } = conn
    if (ws.readyState !== WebSocket.OPEN) return false
    try {
      ws.send(JSON.stringify(obj))
      return true
    } catch (error) {
      logger.warn('向设备发送 JSON 失败：', { deviceId: conn.deviceId, error: error?.message ?? String(error) })
      return false
    }
  }

  function sendBinaryToConn(conn, buffer) {
    const { ws } = conn
    if (ws.readyState !== WebSocket.OPEN) return false
    try {
      ws.send(buffer, { binary: true })
      return true
    } catch (error) {
      logger.warn('向设备发送音频失败：', { deviceId: conn.deviceId, error: error?.message ?? String(error) })
      return false
    }
  }

  function closeConn(conn, code = WS_CLOSE.NORMAL, reason = '') {
    if (conn.closed) return
    conn.closed = true
    clearTimeout(conn.helloTimer)
    try {
      conn.ws.close(code, reason)
    } catch {
      try { conn.ws.terminate() } catch (_swErr) { swallow('esp32-gateway:9', _swErr) }
    }
  }

  function callSession(conn, method, arg) {
    const fn = conn.session?.[method]
    if (typeof fn !== 'function') return
    try {
      fn.call(conn.session, arg)
    } catch (error) {
      logger.error('设备会话处理异常，关闭该连接：', {
        deviceId: conn.deviceId,
        method,
        error: error?.message ?? String(error),
      })
      closeConn(conn, WS_CLOSE.SESSION_ERROR, 'session error')
    }
  }

  function normalizeAllowedDevices(value) {
    if (!Array.isArray(value)) return []
    return value
      .map((item) => String(item ?? '').trim().toLowerCase())
      .filter(Boolean)
  }

  function handleHello(conn, json) {
    if (conn.helloReceived) {
      logger.debug('重复 hello，忽略', { remote: conn.remote, deviceId: conn.deviceId })
      return
    }
    conn.helloReceived = true
    clearTimeout(conn.helloTimer)

    // 仅当调用方显式传了 getConfig（host 路径）时才热读最新白名单；否则沿用创建时快照
    let allowRaw = esp32.allowDevices
    if (typeof options.getConfig === 'function') {
      try {
        const live = options.getConfig()?.esp32?.allowDevices
        if (live !== undefined) allowRaw = live
      } catch { /* 读取失败回退快照 */ }
    }
    const allowed = normalizeAllowedDevices(allowRaw)
    if (allowed.length > 0) {
      const deviceId = String(conn.deviceId || '').trim().toLowerCase()
      if (!deviceId || !allowed.includes(deviceId)) {
        logger.warn('设备不在 allowDevices 白名单，关闭连接', {
          deviceId: conn.deviceId || null,
          remote: conn.remote,
        })
        closeConn(conn, WS_CLOSE.DEVICE_NOT_ALLOWED, 'device not allowed')
        return
      }
    }

    sendJsonToConn(conn, {
      type: 'hello',
      transport: 'websocket',
      session_id: conn.sessionId,
      audio_params: {
        format: 'opus',
        sample_rate: AUDIO.downlink.sampleRate,
        channels: AUDIO.downlink.channels,
        frame_duration: AUDIO.downlink.frameMs,
      },
    })
    logger.info('设备 hello 完成', {
      deviceId: conn.deviceId,
      clientId: conn.clientId,
      remote: conn.remote,
      sessionId: conn.sessionId,
    })

    if (!createSession) return
    try {
      conn.session = createSession({
        deviceId: conn.deviceId,
        clientId: conn.clientId,
        sessionId: conn.sessionId,
        remoteAddress: conn.remote,
        sendJson: (obj) => sendJsonToConn(conn, obj),
        sendBinary: (buffer) => sendBinaryToConn(conn, buffer),
        close: (code = WS_CLOSE.NORMAL, reason = '') => closeConn(conn, code, reason),
        hello: json,
      })
    } catch (error) {
      logger.error('创建设备会话失败，关闭该连接：', {
        deviceId: conn.deviceId,
        error: error?.message ?? String(error),
      })
      closeConn(conn, WS_CLOSE.SESSION_ERROR, 'session error')
      return
    }
    callSession(conn, 'handleJson', json)
  }

  function handleText(conn, data) {
    const text = data.toString('utf8')
    let json
    try {
      json = JSON.parse(text)
    } catch {
      logger.warn('收到非法 JSON，关闭该连接', {
        remote: conn.remote,
        deviceId: conn.deviceId,
        bytes: Buffer.byteLength(text),
      })
      closeConn(conn, WS_CLOSE.INVALID_JSON, 'invalid json')
      return
    }
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      logger.debug('忽略非对象 JSON 消息', { remote: conn.remote })
      return
    }

    const type = typeof json.type === 'string' ? json.type : ''
    if (type === 'hello') {
      handleHello(conn, json)
      return
    }
    if (!conn.helloReceived) {
      logger.debug('hello 之前收到其他消息，忽略', { remote: conn.remote, type })
      return
    }
    if (type === 'mcp') {
      // 设备 → 服务端的 MCP 响应/通知（固件包成 {type:'mcp', payload}，见
      // application.cc:716-720 的入站方向与 mcp_server.cc:595-601 的发送方向）。
      // 宿主会话注入了 mcpHandle 就原样转交，由 MCP 客户端按 id 匹配 pending；
      // 未接 MCP 客户端的老会话保持「忽略且不报错」。
      const handle = conn.session?.mcpHandle
      if (typeof handle !== 'function') {
        logger.debug('未接 MCP 客户端，忽略 mcp 消息', { remote: conn.remote })
        return
      }
      try {
        handle.call(conn.session, json)
      } catch (error) {
        // MCP 响应异常不应拖垮设备连接：记录后丢弃这条消息。
        logger.warn('MCP 消息处理失败：', error?.message ?? String(error))
      }
      return
    }
    if (type === 'tactile' || type === 'presence') {
      if (typeof options.onDeviceSignal === 'function') {
        try {
          options.onDeviceSignal({
            deviceId: conn.deviceId,
            clientId: conn.clientId,
            sessionId: conn.sessionId,
            remoteAddress: conn.remote,
            message: json,
            sendJson: (obj) => sendJsonToConn(conn, obj),
          })
        } catch (error) {
          logger.warn('设备触觉或存在信号处理失败：', error?.message ?? String(error))
        }
      }
      if (type === 'tactile' && conn.session && typeof conn.session.handleTactile === 'function') {
        callSession(conn, 'handleTactile', json)
      }
      return
    }
    if (type === 'listen' || type === 'abort') {
      if (type === 'listen' && (json.state === 'start' || json.state === 'detect') && typeof options.onDeviceSignal === 'function') {
        try {
          options.onDeviceSignal({
            deviceId: conn.deviceId,
            clientId: conn.clientId,
            sessionId: conn.sessionId,
            remoteAddress: conn.remote,
            message: { type: 'presence', signal: json.state, inActiveTurn: true },
            sendJson: (obj) => sendJsonToConn(conn, obj),
          })
        } catch (_swErr) { swallow('esp32-gateway:10', _swErr) }
      }
      if (!conn.session) {
        logger.debug('未接会话，忽略消息', { type })
        return
      }
      callSession(conn, 'handleJson', json)
      return
    }
    logger.debug('忽略未知消息类型', { remote: conn.remote, type })
  }

  function handleBinary(conn, data) {
    if (!conn.session) return
    callSession(conn, 'handleAudio', data)
  }

  function cleanupConn(conn, code, reason) {
    if (conn.cleaned) return
    conn.cleaned = true
    clearTimeout(conn.helloTimer)
    connections.delete(conn.ws)
    if (conn.session && typeof conn.session.close === 'function') {
      try {
        conn.session.close()
      } catch (error) {
        logger.warn('关闭设备会话失败：', error?.message ?? String(error))
      }
    }
    logger.debug('WS 连接关闭', {
      remote: conn.remote,
      deviceId: conn.deviceId,
      code,
      reason: reason?.toString?.() ?? '',
    })
  }

  function handleConnection(ws, req) {
    const remote = req.socket?.remoteAddress ?? 'unknown'
    const conn = {
      ws,
      remote,
      deviceId: headerString(req.headers?.['device-id']),
      clientId: headerString(req.headers?.['client-id']),
      sessionId: crypto.randomUUID(),
      helloReceived: false,
      session: null,
      closed: false,
      cleaned: false,
      helloTimer: null,
    }
    connections.set(ws, conn)
    logger.debug('WS 连接建立', { remote, deviceId: conn.deviceId })

    conn.helloTimer = setTimeout(() => {
      if (conn.closed || conn.helloReceived) return
      logger.warn('等待 hello 超时，关闭连接', { remote, deviceId: conn.deviceId })
      closeConn(conn, WS_CLOSE.HELLO_TIMEOUT, 'hello timeout')
    }, helloTimeoutMs)
    conn.helloTimer.unref?.()

    ws.on('message', (data, isBinary) => {
      try {
        if (conn.closed) return
        if (isBinary) handleBinary(conn, data)
        else handleText(conn, data)
      } catch (error) {
        logger.error('处理设备消息失败，关闭该连接：', {
          remote,
          deviceId: conn.deviceId,
          error: error?.message ?? String(error),
        })
        closeConn(conn, WS_CLOSE.SESSION_ERROR, 'internal error')
      }
    })
    ws.on('close', (code, reason) => cleanupConn(conn, code, reason))
    ws.on('error', (error) => {
      logger.warn('WS 连接错误：', { remote, deviceId: conn.deviceId, error: error?.message ?? String(error) })
      try { ws.terminate() } catch (_swErr) { swallow('esp32-gateway:11', _swErr) }
    })
  }

  async function doStart() {
    await ensureToken()
    hostSelection = await resolveHostSelection()
    if (hostSelection?.address) {
      logger.info('publicHost 选择结果：', {
        address: hostSelection.address,
        interface: hostSelection.interfaceName,
        method: hostSelection.method,
      })
    } else {
      logger.warn('未找到可用的局域网 IPv4（已排除 loopback/169.254/198.18/虚拟网卡），请在设置中配置 esp32.publicHost；当前 OTA 暂用 127.0.0.1，设备无法连接')
    }

    const httpServer = http.createServer(handleRequest)
    const wsServer = new WebSocketServer({
      noServer: true,
      maxPayload: MAX_WS_PAYLOAD_BYTES,
    })
    server = httpServer
    wss = wsServer

    wsServer.on('connection', (ws, req) => handleConnection(ws, req))
    httpServer.on('upgrade', (req, socket, head) => handleUpgrade(req, socket, head))
    httpServer.on('connection', (socket) => {
      sockets.add(socket)
      socket.once('close', () => sockets.delete(socket))
    })

    try {
      await new Promise((resolve, reject) => {
        const onError = (error) => {
          httpServer.off('listening', onListening)
          try { wsServer.close() } catch (_swErr) { swallow('esp32-gateway:12', _swErr) }
          try { httpServer.close() } catch (_swErr) { swallow('esp32-gateway:13', _swErr) }
          server = null
          wss = null
          reject(listenError(error))
        }
        const onListening = () => {
          httpServer.off('error', onError)
          resolve()
        }
        httpServer.once('error', onError)
        httpServer.once('listening', onListening)
        httpServer.listen(port, host)
      })
    } catch (error) {
      hostSelection = null
      throw error
    }

    httpServer.on('error', (error) => {
      logger.error('esp32 gateway HTTP 服务错误：', error?.message ?? String(error))
    })
    logger.info('ESP32 网关已监听', {
      host,
      port: address()?.port,
      otaPath: OTA_PATH,
      wsPath: WS_PATH,
    })
    return address()
  }

  async function start() {
    if (server?.listening) return address()
    if (startPromise) return startPromise
    startPromise = doStart().finally(() => { startPromise = null })
    return startPromise
  }

  async function doStop() {
    if (startPromise) {
      try { await startPromise } catch { /* 启动失败则无需再停 */ }
    }
    const httpServer = server
    const wsServer = wss
    if (!httpServer && !wsServer) return

    logger.info('正在停止 ESP32 网关')
    for (const conn of connections.values()) {
      clearTimeout(conn.helloTimer)
      try { conn.ws.terminate() } catch (_swErr) { swallow('esp32-gateway:14', _swErr) }
    }
    connections.clear()

    if (wsServer) {
      try { wsServer.close() } catch (_swErr) { swallow('esp32-gateway:15', _swErr) }
    }
    if (httpServer) {
      await new Promise((resolve) => {
        let settled = false
        const done = () => {
          if (settled) return
          settled = true
          resolve()
        }
        try {
          httpServer.close(done)
        } catch {
          done()
        }
        // 关闭 keep-alive / 尚未升级的裸连接，确保端口立即释放。
        for (const socket of sockets) {
          try { socket.destroy() } catch (_swErr) { swallow('esp32-gateway:16', _swErr) }
        }
        sockets.clear()
      })
    }

    server = null
    wss = null
    hostSelection = null
    logger.info('ESP32 网关已停止')
  }

  async function stop() {
    if (stopPromise) return stopPromise
    if (!server && !startPromise) return undefined
    stopPromise = doStop().finally(() => { stopPromise = null })
    return stopPromise
  }

  return {
    start,
    stop,
    address,
    publicHost,
    publicHostInfo,
  }
}
