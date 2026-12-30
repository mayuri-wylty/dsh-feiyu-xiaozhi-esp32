// Local Connector Protocol 启动期令牌鉴权（N21）
//
// 进程级一次性随机 Token（hex），通过请求头 `X-Feiyu-Connector-Token` 恒定时间校验，
// 同时强制本机回环来源（Host + socket.remoteAddress）。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { swallow } from '../core/infra/swallow.js'

let activeToken = crypto.randomBytes(24).toString('hex')

export function resolveConnectorTokenFile(dataDir = '') {
  const dir = String(dataDir || process.env.FEIYU_DATA_DIR || '').trim()
  return dir ? path.join(path.resolve(dir), '.connector-token') : ''
}

/** 将当前宿主 Token 写入受限本机运行态文件（0600），供重启后存活 Connector 自恢复。 */
export function persistConnectorToken(token = activeToken, { tokenFile = '', dataDir = '' } = {}) {
  const target = String(tokenFile || resolveConnectorTokenFile(dataDir)).trim()
  const value = String(token || '').trim()
  if (!target || !value) return ''
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, value, { encoding: 'utf8', mode: 0o600 })
    try { fs.chmodSync(target, 0o600) } catch (e) { swallow('connector-auth:chmod', e) }
    return target
  } catch (e) {
    swallow('connector-auth:persist-token', e)
    return ''
  }
}

export function getConnectorToken() {
  return activeToken
}

export function resetConnectorToken(override) {
  activeToken = typeof override === 'string' && override.length > 0
    ? override
    : crypto.randomBytes(24).toString('hex')
  return activeToken
}

function isLoopbackHost(raw) {
  const host = String(raw ?? '').trim().toLowerCase()
  if (!host) return false
  if (host.startsWith('[')) {
    const end = host.indexOf(']')
    const inner = end > 0 ? host.slice(1, end) : host
    return inner === '::1' || inner === '::ffff:127.0.0.1'
  }
  const h = host.split(':')[0]
  return h === '127.0.0.1' || h === 'localhost' || h === '::1'
}

function isLoopbackAddr(addr) {
  const a = String(addr ?? '').trim().toLowerCase()
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1'
}

export function isConnectorLoopbackReq(req) {
  const host = req?.headers?.host
  if (host !== undefined && !isLoopbackHost(host)) return false
  const remote = req?.socket?.remoteAddress ?? req?.connection?.remoteAddress
  if (remote === undefined || remote === null || String(remote).trim() === '') {
    return false
  }
  return isLoopbackAddr(remote)
}

function timingSafeMatch(expected, actual) {
  const a = Buffer.from(String(expected || ''), 'utf8')
  const b = Buffer.from(String(actual || ''), 'utf8')
  if (a.length === 0 || a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

/**
 * 校验 Local Connector Protocol 请求：
 * - 非回环来源 → 403
 * - 缺失或错误 X-Feiyu-Connector-Token → 401
 */
export function verifyConnectorToken(req, { expectedToken } = {}) {
  if (!isConnectorLoopbackReq(req)) {
    return { ok: false, status: 403, error: '仅允许本机回环调用 Connector 接口' }
  }
  const rawHeader = req?.headers?.['x-feiyu-connector-token'] ?? req?.headers?.['X-Feiyu-Connector-Token']
  const provided = Array.isArray(rawHeader) ? rawHeader[0] : String(rawHeader ?? '').trim()
  if (!provided) {
    return { ok: false, status: 401, error: '缺少 X-Feiyu-Connector-Token' }
  }
  const expected = expectedToken ?? activeToken
  if (!timingSafeMatch(expected, provided)) {
    return { ok: false, status: 403, error: 'Connector Token 校验失败' }
  }
  return { ok: true }
}
