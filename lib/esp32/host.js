// T23：ESP32 通道宿主接线（网关生命周期 + 状态/日志路由的数据源）
//
// 职责（契约见 lib/esp32/contracts.js）：
// - 按平台开关决定是否启动 T12 网关；启动/停止幂等，异常只记录不抛出，
//   绝不拖垮宿主插件；
// - reconcile() 支持热开关：平台开关一变就把网关拉到一致状态，不重启 DSH；
// - 用 T13 会话工厂包装网关的 createSession：透传 deviceId/clientId/sessionId/
//   remoteAddress/sendJson/sendBinary/close/hello，并维护设备注册表；
// - 为宿主路由提供 status() / log()：地址、OTA URL、token 是否已配置、
//   ASR 可用性、在线设备与最近错误；
// - 预留 T22 管线注入点：options.createPipeline(sessionCtx, { getSpeechToText, getConfig })，
//   缺省返回 null（会话仍可安全运行，只做状态机与协议回执）；
// - 为每个设备会话建 MCP 客户端（lib/esp32/mcp-client.js），把网关转发来的 MCP 响应
//   接上 pending；pushAssets() 按契约 §5.3 在线推送形象包：
//   initialize（尽力而为）→ self.assets.set_download_url → self.reboot。
//
// 安全：token 只在本机进程内读用（校验/脱敏），绝不写日志、绝不出现在任何 HTTP 响应里；
// 状态接口只暴露 tokenSet 布尔值，也不暴露 MCP 客户端等内部对象。错误文本统一脱敏。
import { config as defaultConfig, saveEsp32Config as defaultSaveConfig } from '../../runtime/lib/config.mjs'
import { apiKey as defaultApiKey } from '../../runtime/lib/llm.mjs'
import { dataPath } from '../../runtime/lib/paths.mjs'
import { createGateway as defaultCreateGateway } from './gateway.js'
import { createEsp32Session as defaultCreateSession } from './session.js'
import { createMcpClient as defaultCreateMcpClient } from './mcp-client.js'
import { ASSETS_PATH, DEFAULT_PORT, FIRMWARE_EMOTIONS, OTA_PATH, firmwareEmotionOf } from './contracts.js'

const noop = () => {}

function normalizeLogger(logger) {
  const prefix = '[esp32-host]'
  if (!logger) {
    return {
      debug: noop,
      info: (...args) => console.log(prefix, ...args),
      warn: (...args) => console.warn(prefix, ...args),
      error: (...args) => console.error(prefix, ...args),
    }
  }
  const pick = (name) => (typeof logger[name] === 'function' ? logger[name].bind(logger) : noop)
  return { debug: pick('debug'), info: pick('info'), warn: pick('warn'), error: pick('error') }
}

const messageOf = (error) => (error && typeof error.message === 'string' ? error.message : String(error ?? ''))

/**
 * 错误文本脱敏：抹掉已知 token、Bearer 凭据与 token=/api_key= 形式的值。
 * 结果截断到 300 字符，避免把整段堆栈塞进状态接口。
 */
export function sanitizeError(error, token = '') {
  let text = messageOf(error)
  if (token) text = text.split(String(token)).join('[redacted]')
  text = text.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
  text = text.replace(/((?:token|api[_-]?key|authorization)\s*[=:]\s*)["']?[^\s"',;}]+/gi, '$1[redacted]')
  return text.slice(0, 300)
}

/**
 * 创建 ESP32 宿主接线。
 *
 * @param {Object} [options]
 * @param {object} [options.ctx] 宿主插件上下文（保留，当前不直接使用）
 * @param {() => object} [options.getConfig] 配置源，默认 tools/lib/config.mjs 的 config()
 * @param {Function} [options.saveConfig] token 写回，默认 saveEsp32Config
 * @param {Function} [options.createGateway] 网关工厂，默认 createGateway（测试注入）
 * @param {Function} [options.createSession] 会话工厂，默认 createEsp32Session（测试注入）
 * @param {(sessionCtx: object, deps: object) => object|null} [options.createPipeline]
 *        管线工厂（T22 注入）；缺省返回 null
 * @param {{recent: Function}} [options.channelLog] 通道日志（T22 注入）
 * @param {object} [options.logger] { debug, info, warn, error }
 * @param {() => object|null} [options.getSpeechToText] 懒解析 ASR 服务
 * @param {() => string} [options.getLlmApiKey] LLM Key 解析（默认 tools/lib/llm.mjs 的 apiKey；测试注入）
 * @param {() => object|null} [options.getPipelineHealth] 管线健康快照（可选；status().pipeline 与 asrAvailable 使用）
 * @param {() => number} [options.now] 时间源，默认 Date.now（测试注入）
 * @param {() => boolean} [options.isEnabled] 平台开关（平台开关是唯一权威）；
 *        不传时退回 esp32.enabled（向后兼容）
 * @param {Function} [options.createMcpClient] MCP 客户端工厂，默认 ./mcp-client.js（测试注入）
 * @param {number} [options.mcpTimeoutMs=8000] MCP 单次请求超时
 * @param {() => string} [options.getAssetsDir] 形象包目录，默认 dataPath('avatar/dist')
 * @returns {{ start: Function, stop: Function, restart: Function, reconcile: Function, status: Function, log: Function,
 *   address: Function, pushAssets: Function }}
 */
export function createEsp32Host(options = {}) {
  const getConfig = typeof options.getConfig === 'function' ? options.getConfig : defaultConfig
  const saveConfig = typeof options.saveConfig === 'function' ? options.saveConfig : defaultSaveConfig
  const createGatewayImpl = typeof options.createGateway === 'function' ? options.createGateway : defaultCreateGateway
  const createSessionImpl = typeof options.createSession === 'function' ? options.createSession : defaultCreateSession
  const resolvePipeline = typeof options.createPipeline === 'function' ? options.createPipeline : null
  const channelLog = options.channelLog ?? null
  const logger = normalizeLogger(options.logger)
  const getSpeechToText = typeof options.getSpeechToText === 'function' ? options.getSpeechToText : () => null
  const getLlmApiKey = typeof options.getLlmApiKey === 'function' ? options.getLlmApiKey : defaultApiKey
  const getPipelineHealth = typeof options.getPipelineHealth === 'function' ? options.getPipelineHealth : null
  const now = typeof options.now === 'function' ? options.now : Date.now
  const isEnabled = typeof options.isEnabled === 'function' ? options.isEnabled : null
  const createMcpClientImpl = typeof options.createMcpClient === 'function'
    ? options.createMcpClient
    : defaultCreateMcpClient
  const mcpTimeoutMs = Number(options.mcpTimeoutMs) > 0 ? Number(options.mcpTimeoutMs) : 8000
  const getAssetsDir = typeof options.getAssetsDir === 'function'
    ? options.getAssetsDir
    : () => dataPath('avatar', 'dist')
  let deviceSignalHandler = typeof options.onDeviceSignal === 'function' ? options.onDeviceSignal : null

  /** sessionId → { deviceId, clientId, sessionId, remoteAddress, state, connectedAt, lastSeenAt, session, mcp, sendJson } */
  const devices = new Map()
  /**
   * 设备最近一次 OTA 上报的 board.ip（deviceId/clientId → 报告）。
   * 固件在开机 OTA 时把 board.ip 放进 POST body；它只在「设备连上网关」时才有值，
   * 所以这里单独存，不挂到 WS 会话上（OTA 通常发生在 WS 连接之前）。
   */
  const boardReports = new Map()
  const BOARD_REPORT_LIMIT = 16
  let gateway = null
  let running = false
  let enabled = false
  let lastError = null
  let startPromise = null
  let stopPromise = null
  let reconcileChain = Promise.resolve()
  let sessionSeq = 0
  let presenceSeq = 0
  let lastPresenceSig = ''
  const presenceListeners = new Set()

  function computePresence() {
    const rank = { speaking: 4, thinking: 3, listening: 2, connected: 1, idle: 0 }
    let best = 'idle'
    let activeDeviceId = ''
    for (const entry of devices.values()) {
      const raw = String(entry.session?.state ?? entry.state ?? '').trim().toLowerCase()
      const norm = raw === 'speaking' || raw === 'tts' || raw === 'playing' ? 'speaking'
        : (raw === 'thinking' || raw === 'recognizing' || raw === 'llm' || raw === 'processing' ? 'thinking'
          : (raw === 'listening' || raw === 'asr' || raw === 'recording' ? 'listening'
            : (raw === 'closed' || raw === 'error' || raw === 'offline' ? 'idle' : 'connected')))
      if ((rank[norm] || 0) > (rank[best] || 0)) {
        best = norm
        activeDeviceId = entry.deviceId || ''
      }
    }
    return {
      online: devices.size > 0,
      phase: best,
      deviceId: activeDeviceId,
      devicesCount: devices.size,
      seq: presenceSeq,
    }
  }

  function emitPresenceIfChanged() {
    if (!presenceListeners.size) return
    const cur = computePresence()
    const sig = `${cur.online}|${cur.phase}|${cur.deviceId}|${cur.devicesCount}`
    if (sig === lastPresenceSig) return
    lastPresenceSig = sig
    presenceSeq += 1
    const payload = { ...cur, seq: presenceSeq }
    for (const fn of Array.from(presenceListeners)) {
      try { fn(payload) } catch {}
    }
  }

  function presence() {
    return computePresence()
  }

  function subscribePresence(fn) {
    if (typeof fn !== 'function') return () => {}
    presenceListeners.add(fn)
    let active = true
    return () => {
      if (!active) return
      active = false
      presenceListeners.delete(fn)
    }
  }

  /**
   * 平台开关是唯一权威：注入了 isEnabled 就只认它（面板读到的与实际运行同源）；
   * 没注入时才看 esp32.enabled（向后兼容旧调用方）。
   */
  function resolveEnabled(esp32) {
    if (isEnabled) {
      try {
        return !!isEnabled()
      } catch (error) {
        logger.warn('读取平台开关失败，按关闭处理：', messageOf(error))
        return false
      }
    }
    return esp32?.enabled === true
  }

  function readEsp32Config() {
    try {
      return getConfig()?.esp32 ?? {}
    } catch (error) {
      logger.warn('读取 esp32 配置失败：', messageOf(error))
      return {}
    }
  }

  function currentToken() {
    const token = readEsp32Config().token
    return typeof token === 'string' ? token : ''
  }

  /** 记录 OTA 上报的 board.ip（只保留最近 BOARD_REPORT_LIMIT 台设备）。 */
  function recordBoardReport(report) {
    const boardIp = String(report?.boardIp ?? '').trim().slice(0, 64)
    if (!boardIp) return
    const deviceId = String(report?.deviceId ?? '').trim()
    const clientId = String(report?.clientId ?? '').trim()
    const remoteAddress = String(report?.remoteAddress ?? '')
    const key = (deviceId || clientId || remoteAddress).toLowerCase()
    if (!key) return
    boardReports.delete(key)
    boardReports.set(key, { deviceId, clientId, boardIp, remoteAddress, reportedAt: now() })
    while (boardReports.size > BOARD_REPORT_LIMIT) {
      boardReports.delete(boardReports.keys().next().value)
    }
  }

  function pipelineHealth() {
    if (!getPipelineHealth) return null
    try {
      return getPipelineHealth() ?? null
    } catch (error) {
      logger.warn('读取管线健康状态失败：', messageOf(error))
      return null
    }
  }

  /** 配置的 ASR 可构造（云 ASR 不依赖 voice-input），或 stt 服务存在。未注入健康探针 = 旧行为。 */
  function asrAvailable(health) {
    try {
      if (getSpeechToText()) return true
    } catch (error) {
      logger.warn('解析 speechToText 失败，按不可用处理：', messageOf(error))
    }
    return health?.asr?.ready === true
  }

  /** LLM Key 是否已配置（只回布尔，绝不回明文）。 */
  function llmKeySet() {
    try {
      return Boolean(getLlmApiKey())
    } catch {
      return false
    }
  }

  /**
   * 管线错误上报（qa.js 的 onError 注入点）：写 status.lastError（脱敏）并记一条 warn。
   * 交给 logger 的只能是脱敏后的字符串 —— 原始 error 可能带 Authorization 头或 token。
   */
  function reportError(error, meta = {}) {
    const text = sanitizeError(error, currentToken())
    lastError = text
    logger.warn(
      `ESP32 管线错误（${meta?.stage || 'unknown'}）：${text}`,
      meta?.deviceId ? { deviceId: meta.deviceId } : undefined,
    )
    return text
  }

  function address() {
    try {
      return gateway?.address?.() ?? null
    } catch {
      return null
    }
  }

  function publicHost() {
    try {
      return gateway?.publicHost?.() ?? null
    } catch {
      return null
    }
  }

  function deviceKey(args) {
    const sessionId = String(args?.sessionId ?? '')
    if (sessionId) return sessionId
    sessionSeq += 1
    return `${String(args?.deviceId ?? '')}:${sessionSeq}`
  }

  /**
   * 包装网关的 createSession：登记设备、包装 sendJson/sendBinary 刷新 lastSeenAt、
   * 建 MCP 客户端（send 走同一条设备 WebSocket）、包装 close 注销设备并关 MCP
   * （保持原 close 的幂等语义）。
   */
  function sessionFactory(args = {}) {
    const key = deviceKey(args)
    const connectedAt = now()
    const entry = {
      deviceId: String(args.deviceId ?? ''),
      clientId: String(args.clientId ?? ''),
      sessionId: String(args.sessionId ?? ''),
      remoteAddress: String(args.remoteAddress ?? ''),
      state: 'idle',
      connectedAt,
      lastSeenAt: connectedAt,
      session: null,
      mcp: null,
      sendJson: null,
    }

    const touch = () => { entry.lastSeenAt = now() }
    const sendJson = (obj) => {
      touch()
      const r = typeof args.sendJson === 'function' ? args.sendJson(obj) : false
      emitPresenceIfChanged()
      return r
    }
    entry.sendJson = sendJson
    const sendBinary = (buffer) => {
      touch()
      const r = typeof args.sendBinary === 'function' ? args.sendBinary(buffer) : false
      emitPresenceIfChanged()
      return r
    }

    // MCP 客户端只负责 JSON-RPC 与超时；信封 {type:'mcp', payload} 由 mcp-client 组装，
    // 这里传入的 sendJson 就是写设备 WebSocket 的函数。
    const mcp = createMcpClientImpl({ send: sendJson, timeoutMs: mcpTimeoutMs, logger })
    entry.mcp = mcp

    const session = createSessionImpl({
      deviceId: entry.deviceId,
      clientId: entry.clientId,
      sessionId: entry.sessionId,
      remoteAddress: entry.remoteAddress,
      sendJson,
      sendBinary,
      close: args.close,
      hello: args.hello,
      getConfig,
      createPipeline: (sessionCtx) => (resolvePipeline
        ? resolvePipeline(sessionCtx, { getSpeechToText, getConfig, reportError })
        : null),
      logger,
    })

    entry.session = session
    devices.set(key, entry)
    emitPresenceIfChanged()

    // 网关依赖 state / handleJson / handleAudio / abort / close / mcpHandle；
    // 用包装对象而不是改写原对象，避免依赖会话实现是否可写。
    return {
      get state() {
        return session?.state ?? entry.state
      },
      handleJson: (json) => { const r = session?.handleJson?.(json); emitPresenceIfChanged(); return r },
      handleAudio: (chunk) => session?.handleAudio?.(chunk),
      abort: (reason) => { const r = session?.abort?.(reason); emitPresenceIfChanged(); return r },
      // 网关把设备发来的 {type:'mcp', payload} 原样转进来；mcp-client 自己拆信封。
      mcpHandle: (json) => mcp.handleMessage(json),
      close: () => {
        devices.delete(key)
        emitPresenceIfChanged()
        try {
          mcp.close('device session closed')
        } catch (error) {
          logger.warn('关闭 MCP 客户端失败：', messageOf(error))
        }
        try {
          return session?.close?.()
        } catch (error) {
          logger.warn('关闭设备会话失败：', messageOf(error))
          return undefined
        }
      },
    }
  }

  async function doStart() {
    const esp32 = readEsp32Config()
    // 平台开关是唯一权威：esp32.enabled 只在没人注入 isEnabled 时才看
    enabled = resolveEnabled(esp32)
    if (!enabled) {
      running = false
      return { started: false, enabled: false }
    }
    if (running && gateway) return { started: true, already: true, address: address() }

    try {
      const created = createGatewayImpl({
        getConfig,
        saveConfig,
        logger,
        createSession: sessionFactory,
        getAssetsDir,
        onOtaReport: recordBoardReport,
        onDeviceSignal: (ev) => {
          if (typeof deviceSignalHandler === 'function') {
            try { deviceSignalHandler(ev) } catch {}
          }
        },
      })
      gateway = created
      await created.start()
      // 启动期间可能被 stop() 接管：gateway 已被清空时，不能再把 running 打开，
      // 否则 panel / 通道注册表会以为网关活着，后面的 start 也被 already 短路。
      if (gateway !== created) {
        try { await created.stop?.() } catch {}
        return { started: false, enabled: resolveEnabled(readEsp32Config()) }
      }
      running = true
      lastError = null
      logger.info('ESP32 网关已启动', { address: address() })
      return { started: true, enabled: true, address: address() }
    } catch (error) {
      running = false
      lastError = sanitizeError(error, currentToken())
      logger.warn('ESP32 网关启动失败（插件继续运行）：', lastError)
      const failed = gateway
      gateway = null
      try { await failed?.stop?.() } catch { /* 启动失败后的清理失败不再上报 */ }
      return { started: false, enabled: true, lastError }
    }
  }

  function start() {
    if (startPromise) return startPromise
    startPromise = doStart().finally(() => { startPromise = null })
    return startPromise
  }

  async function doStop() {
    // 启动在途时先等它落定：否则 doStart 可能在 stop 之后把 running 重新打开
    if (startPromise) {
      try { await startPromise } catch { /* 启动失败则无需再停 */ }
    }
    for (const entry of devices.values()) {
      // 这里直接关底层会话、不经过包装对象的 close，所以单独收掉 MCP 的 pending。
      try { entry.mcp?.close?.('host stopped') } catch { /* 单个 MCP 客户端关闭失败不影响整体停止 */ }
      try { entry.session?.close?.() } catch { /* 单个会话关闭失败不影响整体停止 */ }
    }
    devices.clear()
    emitPresenceIfChanged()
    const current = gateway
    gateway = null
    running = false
    if (!current) return
    try {
      await current.stop?.()
      logger.info('ESP32 网关已停止')
    } catch (error) {
      lastError = sanitizeError(error, currentToken())
      logger.warn('ESP32 网关停止失败：', lastError)
    }
  }

  function stop() {
    if (stopPromise) return stopPromise
    stopPromise = doStop().finally(() => { stopPromise = null })
    return stopPromise
  }

  /**
   * 重启网关。令牌轮换必须走这里：网关在构造时缓存 esp32 配置（gateway.js:199），
   * 改 token 对运行中的网关不可见，只有 stop + start 重建网关才会读新 token。
   * 平台开关关着时只停不起，如实返回 { started:false, enabled:false }。
   */
  async function restart() {
    await stop()
    const result = await start()
    return { ...result, running }
  }

  async function doReconcile() {
    // 先等在途的 start/stop 落定，避免按中间态做决定
    if (startPromise) await startPromise
    if (stopPromise) await stopPromise
    const desired = resolveEnabled(readEsp32Config())
    if (desired) await start()
    else await stop()
    return { running, enabled: desired }
  }

  /**
   * 热开关：把网关拉到平台开关要求的状态（开且没跑 → start；关且在跑 → stop）。
   * start/stop 本身幂等、失败不抛；这里按到达顺序串行执行并复用它们的在途 promise，
   * 所以并发调用 reconcile() 不会重复拉起或重复停止。
   * @returns {Promise<{running:boolean, enabled:boolean}>}
   */
  function reconcile() {
    const run = reconcileChain.then(doReconcile, doReconcile)
    reconcileChain = run.then(noop, noop)
    return run
  }

  function status() {
    const esp32 = readEsp32Config()
    const addr = address()
    const host = publicHost() || '127.0.0.1'
    const port = Number(addr?.port ?? esp32.port ?? DEFAULT_PORT)
    const health = pipelineHealth()
    const rows = []
    for (const entry of devices.values()) {
      // 状态查询是只读的：lastSeenAt 只由 sendJson/sendBinary（touch）刷新，
      // 否则前端轮询状态就会把所有设备伪装成「刚刚在线」。
      entry.state = entry.session?.state ?? entry.state
      rows.push({
        deviceId: entry.deviceId,
        clientId: entry.clientId,
        sessionId: entry.sessionId,
        remoteAddress: entry.remoteAddress,
        state: entry.state,
        connectedAt: entry.connectedAt,
        lastSeenAt: entry.lastSeenAt,
      })
    }
    return {
      ok: true,
      // 与 doStart 同源：平台开关是唯一权威，面板读到的 enabled 必须等于实际判断依据
      enabled: resolveEnabled(esp32),
      running,
      address: addr,
      publicHost: publicHost(),
      otaUrl: `http://${host}:${port}${OTA_PATH}`,
      // 安全：只暴露「是否已配置」，绝不把明文 token 交给任何 HTTP 响应。
      tokenSet: typeof esp32.token === 'string' && esp32.token.length > 0,
      llmKeySet: llmKeySet(),
      asrAvailable: asrAvailable(health),
      ...(health ? { pipeline: health } : {}),
      devices: rows,
      // 设备开机 OTA 时上报的 board.ip（网络变化探针用；不是当前 WS 会话的实时 IP）
      boardReports: [...boardReports.values()],
      lastError,
    }
  }

  function log({ device = '', limit = 50 } = {}) {
    if (!channelLog || typeof channelLog.recent !== 'function') return []
    try {
      const rows = channelLog.recent(device, limit)
      return Array.isArray(rows) ? rows : []
    } catch (error) {
      logger.warn('读取通道日志失败：', messageOf(error))
      return []
    }
  }

  /** 由 packId 拼设备可访问的下载 URL（契约 §5.4 的路径 + 网关实际端口/publicHost）。 */
  function assetUrlFor(packId) {
    const id = String(packId ?? '').trim()
    if (!/^assets-[0-9a-f]{16}$/.test(id)) return ''
    const host = publicHost() || '127.0.0.1'
    const port = Number(address()?.port ?? readEsp32Config().port ?? DEFAULT_PORT)
    return `http://${host}:${port}${ASSETS_PATH}${id}.bin`
  }

  /**
   * 找在线设备：指定 deviceId 精确匹配；省略时只有「唯一一台」才可推。
   * Device-Id 是 MAC 形态的十六进制，大小写不敏感（面板会统一小写，
   * 设备 hello 里可能报大写）—— 两边都归一化再比，否则多设备推送会"设备不在线"。
   */
  function findDeviceEntry(deviceId) {
    const wanted = String(deviceId ?? '').trim().toLowerCase()
    if (wanted) {
      let found = null
      for (const entry of devices.values()) {
        if (String(entry.deviceId || '').toLowerCase() !== wanted) continue
        // 同一设备短时间重连可能有两段会话，取最近活跃的那段。
        if (!found || entry.lastSeenAt >= found.lastSeenAt) found = entry
      }
      return { entry: found, online: found ? 1 : 0 }
    }
    const all = [...devices.values()]
    return { entry: all.length === 1 ? all[0] : null, online: all.length }
  }

  /** 设备侧失败 → 契约错误码：只有 MCP 不回包算 E_MCP_TIMEOUT，其余一律 E_INTERNAL。 */
  function mcpFailure(error) {
    return {
      code: error?.code === 'E_MCP_TIMEOUT' ? 'E_MCP_TIMEOUT' : 'E_INTERNAL',
      error: sanitizeError(error, currentToken()),
    }
  }

  /**
   * 设备重启导致连接断开：MCP 回包排在固件主任务队列里重启任务之后
   * （mcp_server.cc 的 self.reboot → Schedule → vTaskDelay(1000) → Reboot），
   * 连接先断、回包发不出来。调用已送达，不算失败。
   */
  function isDeviceGone(error) {
    return error?.code === 'E_MCP_CLOSED' || error?.code === 'E_MCP_TIMEOUT'
  }

  /**
   * 在线推送形象包（契约 §5.3 / §6）。只在本函数被调用时动设备，宿主启动/状态轮询不会主动推。
   *
   * 顺序固定：找设备 → initialize（尽力而为，失败不阻断）→ serve（调用方已核对产物时记录）
   * → self.assets.set_download_url → self.reboot。
   * `self.assets.set_download_url` 只写 NVS（mcp_server.cc:333-341），
   * 下载与写入 assets 分区发生在下次开机（application.cc:430-468），所以必须跟一次 reboot。
   *
   * @param {{deviceId?: string, packId?: string, url?: string, sizeBytes?: number}} [args]
   * @returns {Promise<{ok: boolean, stage: string, url: string, code?: string, error?: string,
   *   steps: Array<{step: string, ok: boolean, error?: string, sizeBytes?: number}>}>}
   */
  async function pushAssets(args = {}) {
    const packId = String(args?.packId ?? '').trim()
    const url = String(args?.url ?? '').trim() || assetUrlFor(packId)
    const sizeBytes = Number(args?.sizeBytes)
    const steps = []

    if (!url) {
      return {
        ok: false,
        stage: 'serve',
        url: '',
        code: 'E_BAD_REQUEST',
        error: '缺少形象包 URL（需要 packId 或 url）',
        steps,
      }
    }

    // 设备只能访问局域网地址；回环 URL 会让它下载自己，推送却假装成功。
    let parsedUrl
    try { parsedUrl = new URL(url) } catch {
      return { ok: false, stage: 'url', url, code: 'E_BAD_REQUEST', error: '形象包 URL 不合法', steps }
    }
    const assetHost = String(parsedUrl.hostname || '').toLowerCase()
    if (assetHost === '' || assetHost === 'localhost' || assetHost === '::1' || assetHost === '[::1]'
      || assetHost === '0.0.0.0' || /^127\./.test(assetHost)) {
      return {
        ok: false,
        stage: 'url',
        url,
        code: 'E_BAD_REQUEST',
        error: '网关对外地址是本机回环，设备下载不到；先在设置里配置 esp32.publicHost',
        steps,
      }
    }

    // 1. 找设备：deviceId 省略 = 唯一在线设备；0 台或多台都算 E_DEVICE_OFFLINE。
    const { entry, online } = findDeviceEntry(args?.deviceId)
    if (!entry) {
      const wanted = String(args?.deviceId ?? '').trim()
      const error = wanted
        ? `设备 ${wanted} 不在线`
        : (online === 0 ? '当前没有在线设备' : `当前有 ${online} 台在线设备，请指定 deviceId`)
      steps.push({ step: 'online', ok: false, error })
      return { ok: false, stage: 'online', url, code: 'E_DEVICE_OFFLINE', error, steps }
    }
    if (!entry.mcp || typeof entry.mcp.request !== 'function') {
      const error = '设备会话未接 MCP 客户端'
      steps.push({ step: 'initialize', ok: false, error })
      return { ok: false, stage: 'initialize', url, code: 'E_INTERNAL', error, steps }
    }
    steps.push({ step: 'online', ok: true })

    // 2. initialize 尽力而为（契约 §6）：失败只记录，不阻断后续工具调用。
    let initialized
    try {
      initialized = await entry.mcp.initialize()
    } catch (error) {
      initialized = { ok: false, error }
    }
    if (initialized?.ok === true) {
      steps.push({ step: 'initialize', ok: true })
    } else {
      steps.push({
        step: 'initialize',
        ok: false,
        error: sanitizeError(initialized?.error, currentToken()),
      })
    }

    // 3. serve：产物由 HTTP 路由负责校验/托管；调用方传了大小就记录进步骤（契约示例形状）。
    if (Number.isFinite(sizeBytes) && sizeBytes > 0) {
      steps.push({ step: 'serve', ok: true, sizeBytes })
    }

    // 4. self.assets.set_download_url —— 参数名是 url：
    //    固件 mcp_server.cc:333-341 的 PropertyList({Property("url", kPropertyTypeString)})。
    try {
      await entry.mcp.request('tools/call', {
        name: 'self.assets.set_download_url',
        arguments: { url },
      })
      steps.push({ step: 'set_download_url', ok: true })
    } catch (error) {
      const failure = mcpFailure(error)
      steps.push({ step: 'set_download_url', ok: false, error: failure.error })
      return { ok: false, stage: 'set_download_url', url, ...failure, steps }
    }

    // 5. self.reboot（mcp_server.cc:146-156）：资源只在开机时应用，必须重启。
    //    重启会先断连接、回包发不出去，所以 E_MCP_CLOSED / E_MCP_TIMEOUT 都算已送达；
    //    只有设备明确回了 error（重启工具本身失败）才算这一步失败。
    try {
      await entry.mcp.request('tools/call', { name: 'self.reboot', arguments: {} })
      steps.push({ step: 'reboot', ok: true })
    } catch (error) {
      if (isDeviceGone(error)) {
        steps.push({ step: 'reboot', ok: true, note: '设备已断开连接（正在重启）' })
      } else {
        const failure = mcpFailure(error)
        steps.push({ step: 'reboot', ok: false, error: failure.error })
        return { ok: false, stage: 'reboot', url, ...failure, steps }
      }
    }

    return { ok: true, stage: 'reboot', url, steps }
  }

  function setDeviceSignalHandler(fn) {
    deviceSignalHandler = typeof fn === 'function' ? fn : null
  }

  const EXTRA_EMOTION_ALIASES = Object.freeze({ curious: 'thinking', gentle: 'relaxed' })
  function normalizeFirmwareEmotion(raw) {
    const s = String(raw || '').trim().toLowerCase()
    if (!s) return 'neutral'
    if (FIRMWARE_EMOTIONS.includes(s)) return s
    if (EXTRA_EMOTION_ALIASES[s]) return EXTRA_EMOTION_ALIASES[s]
    return firmwareEmotionOf(s)
  }

  function sendDeviceFeedback({ deviceId = '', emotion = 'happy', text = '' } = {}) {
    let sent = 0
    const wanted = String(deviceId || '').trim().toLowerCase()
    const fwEmotion = normalizeFirmwareEmotion(emotion)
    const cleanText = String(text || '').trim().slice(0, 220)
    for (const entry of devices.values()) {
      if (wanted && String(entry.deviceId || '').toLowerCase() !== wanted) continue
      if (typeof entry.sendJson !== 'function') continue
      const curState = String(entry.session?.state ?? entry.state ?? 'idle')
      // 严禁在设备处于 listening / recognizing / speaking 会话中途强插 tts 帧破坏状态机
      if (curState !== 'idle') continue
      const okLlm = entry.sendJson({ type: 'llm', emotion: fwEmotion, text: cleanText || fwEmotion })
      if (cleanText && okLlm !== false) {
        entry.sendJson({ type: 'tts', state: 'start' })
        entry.sendJson({ type: 'tts', state: 'sentence_start', text: cleanText })
        entry.sendJson({ type: 'tts', state: 'stop' })
      }
      if (okLlm !== false) sent++
    }
    return sent > 0
  }

  async function sendHandoff(payload = {}) {
    const ok = sendDeviceFeedback({
      emotion: 'happy',
      text: String(payload.text || payload.summary || '我游来小智这边继续陪你聊啦～').slice(0, 180),
    })
    return { ok, delivered: ok, reason: ok ? undefined : 'no_active_device_socket' }
  }

  return {
    start, stop, restart, reconcile, status, log, address, pushAssets,
    presence, subscribePresence, setDeviceSignalHandler, sendDeviceFeedback, sendHandoff,
  }
}
