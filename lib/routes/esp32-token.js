// ESP32 令牌轮换（T11）。
//
// 为什么需要重启网关：网关在构造时缓存 esp32 配置（lib/esp32/gateway.js:199），
// 改配置文件对运行中的网关不可见；只有 host.restart() 重建网关才会用新 token。
// 为什么设备要断电重启：固件在 WS 连接时从 NVS 读 token，只在开机走 OTA 时刷新 NVS
// （main/ota.cc、main/application.cc），所以网关换了 token 不会推给设备。
//
// 安全：
// - 新 token 只写进配置文件，**绝不回显**（HTTP 响应、日志都不出现明文）；
// - 响应只给 tokenSet:true 与一句下一步；
// - 错误文本走 sanitizeError，并把本次生成的新 token 也纳入脱敏。
import crypto from 'node:crypto'
import { sanitizeError } from '../esp32/host.js'

/** 与网关自动生成时保持一致：24 字节随机 → 48 位小写十六进制。 */
export function generateEsp32Token() {
  return crypto.randomBytes(24).toString('hex')
}

const NEXT_STEP_RESTARTED = '网关已用新 token 重启。设备不会自动换 token：请给设备断电重启（重新上电），'
  + '它才会在开机 OTA 时取到新 token 并重新连上。'
const NEXT_STEP_GATEWAY_OFF = '新 token 已写入配置，但 ESP32 平台开关当前是关的，网关没有运行；'
  + '下次启动网关会使用新 token。设备仍需断电重启后才会用新 token。'

/**
 * 执行一次轮换：写新 token（config-store 的锁 + 原子写 + .bak）→ 重启网关。
 *
 * @param {object} deps
 * @param {{update: Function}} deps.store  lib/config-store.js 的实例
 * @param {{restart: Function}} deps.esp32Host
 * @param {() => string} [deps.generateToken] 测试注入
 * @returns {Promise<{statusCode: number, body: object}>}
 */
export async function rotateEsp32Token({ store, esp32Host, generateToken = generateEsp32Token } = {}) {
  if (!store || typeof store.update !== 'function') {
    return { statusCode: 500, body: { ok: false, code: 'E_INTERNAL', error: '配置存储不可用' } }
  }
  if (!esp32Host || typeof esp32Host.restart !== 'function') {
    return { statusCode: 500, body: { ok: false, code: 'E_INTERNAL', error: 'ESP32 网关不可用' } }
  }

  const token = String(generateToken() ?? '')
  if (!token) {
    return { statusCode: 500, body: { ok: false, code: 'E_INTERNAL', error: '生成 token 失败' } }
  }

  // 1) 先写配置：写失败就什么都不动，旧 token 继续有效。
  try {
    store.update((cfg) => {
      const esp32 = cfg.esp32 && typeof cfg.esp32 === 'object' && !Array.isArray(cfg.esp32)
        ? cfg.esp32
        : {}
      cfg.esp32 = { ...esp32, token, tokenRotatedAt: Date.now() }
    })
  } catch (error) {
    return {
      statusCode: 500,
      body: { ok: false, code: 'E_TOKEN_WRITE_FAILED', error: sanitizeError(error, token) },
    }
  }

  // 2) 再重启网关：网关只在构造时读配置，不重启就还在用旧 token。
  let result
  try {
    result = await esp32Host.restart()
  } catch (error) {
    return {
      statusCode: 500,
      body: {
        ok: false,
        code: 'E_RESTART_FAILED',
        tokenSet: true,
        restarted: false,
        running: false,
        error: sanitizeError(error, token),
      },
    }
  }

  const restarted = result?.started === true
  const enabled = result?.enabled !== false
  if (!restarted && enabled) {
    // 平台开关是开的，但网关没起来：token 已写入，如实报告并让人去修网关。
    return {
      statusCode: 500,
      body: {
        ok: false,
        code: 'E_RESTART_FAILED',
        tokenSet: true,
        restarted: false,
        running: false,
        error: sanitizeError(result?.lastError || '网关重启失败', token),
      },
    }
  }

  // 平台关着时网关本来就不该运行：轮换本身成功，只是不需要（也无法）重启。
  return {
    statusCode: 200,
    body: {
      ok: true,
      tokenSet: true,
      restarted,
      running: result?.running === true,
      nextStep: restarted ? NEXT_STEP_RESTARTED : NEXT_STEP_GATEWAY_OFF,
    },
  }
}

/**
 * 注册 POST /dsh-feiyu/api/esp32/token。
 * 回环与信任栅栏由 lib/index.js 的 route() 统一把关（写操作只认本机）。
 *
 * @param {object} d
 * @param {(p: string, h: Function) => void} d.route
 * @param {(res: any, code: number, obj: any) => void} d.json
 * @param {{update: Function}} d.store
 * @param {{restart: Function}} d.esp32Host
 */
export function registerEsp32TokenRoutes({ route, json, store, esp32Host }) {
  route('/dsh-feiyu/api/esp32/token', async (req, res) => {
    if (req.method !== 'POST') {
      json(res, 405, { ok: false, error: 'method not allowed' })
      return
    }
    const out = await rotateEsp32Token({ store, esp32Host })
    json(res, out.statusCode, out.body)
  })
}
