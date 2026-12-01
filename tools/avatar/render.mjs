// ESP32 形象流水线 · 逐帧渲染（无头 Chrome / Edge + CDP）
//
// 流程：
//   起一个只监听 127.0.0.1、端口随机的静态服务
//     → 用独立的临时 --user-data-dir 和 --remote-debugging-port=0 启动无头 Chromium
//     → CDP 打开 tools/avatar/render/index.html
//     → 页面加载 pixi + pixi-live2d-display + 模型，逐帧 update → render → PNG
//     → PNG 通过 POST /frame 写进 dataPath('avatar/frames/<emotion>/')
//
// 硬性约束：
//   · 绝不复用 9222（那是抖音的 CDP 端口）；调试端口交给系统分配。
//   · 不引入新依赖：CDP 走仓库已有的 ws。
//   · 自动 ticker 必须停掉，帧率/时长完全由这里控制。
//   · 失败给中文原因，不静默产出半套帧。
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import WebSocket from 'ws'

import { config } from '../lib/config.mjs'
import { FIRMWARE_EMOTIONS } from '../../lib/esp32/contracts.js'
import { loadMapping, resolveEmotion } from './mapping.mjs'
import { writeFramesMode } from './fingerprint.mjs'
import {
  DEFAULT_AVATAR_ROOT,
  VENDOR_LOCK_FILE,
  loadVendorLock,
  verifyVendorFile,
} from './setup.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const RENDER_DIR = path.join(HERE, 'render')
const DEFAULT_MAPPING = path.join(HERE, 'emotions.example.json')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 找 Chromium 系浏览器：环境变量优先，然后系统 Chrome / Edge 的默认安装路径。
 * （本机没装 Chrome 时 Edge 同样支持 CDP/WebGL，属于 Chromium。）
 *
 * @param {{env?:object, platform?:string, exists?:Function, cfg?:object}} [options]
 * @returns {string|null}
 */
export function findChromeBinary(options = {}) {
  const env = options.env || process.env
  const platform = options.platform || process.platform
  const exists = options.exists || fs.existsSync
  const cfg = options.cfg || null

  const candidates = []
  const push = (value) => {
    if (typeof value === 'string' && value.trim()) candidates.push(value)
  }

  push(cfg?.avatar?.chrome)
  push(env.FEIYU_CHROME_PATH)
  push(env.CHROME_PATH)
  push(env.UI_SHOTS_BROWSER)

  if (platform === 'win32') {
    const programFiles = env.ProgramFiles || 'C:/Program Files'
    const programFilesX86 = env['ProgramFiles(x86)'] || 'C:/Program Files (x86)'
    const localAppData = env.LOCALAPPDATA || ''
    push(path.win32.join(programFiles, 'Google/Chrome/Application/chrome.exe'))
    push(path.win32.join(programFilesX86, 'Google/Chrome/Application/chrome.exe'))
    if (localAppData) push(path.win32.join(localAppData, 'Google/Chrome/Application/chrome.exe'))
    push(path.win32.join(programFilesX86, 'Microsoft/Edge/Application/msedge.exe'))
    push(path.win32.join(programFiles, 'Microsoft/Edge/Application/msedge.exe'))
    if (localAppData) push(path.win32.join(localAppData, 'Microsoft/Edge/Application/msedge.exe'))
  } else if (platform === 'darwin') {
    push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge')
    push('/Applications/Chromium.app/Contents/MacOS/Chromium')
  } else {
    push('/usr/bin/google-chrome')
    push('/usr/bin/google-chrome-stable')
    push('/usr/bin/chromium')
    push('/usr/bin/chromium-browser')
    push('/usr/bin/microsoft-edge')
  }

  for (const candidate of candidates) {
    try {
      if (exists(candidate)) return candidate
    } catch {
      /* 单个路径探测失败不影响后续候选 */
    }
  }
  return null
}

/** 默认情绪时长：映射没写 durationMs 时取 spec 区间中点。 */
export function durationOf(entry, spec) {
  if (Number.isFinite(entry?.durationMs)) return entry.durationMs
  const range = Array.isArray(spec?.durationMs) ? spec.durationMs : []
  const values = range.filter((v) => Number.isFinite(v) && v > 0)
  if (values.length >= 2) return Math.round((values[0] + values[1]) / 2)
  if (values.length === 1) return values[0]
  return 2500
}

/** 帧数 = round(fps × durationMs / 1000)，至少 2 帧。 */
export function frameCountOf(fps, durationMs) {
  return Math.max(2, Math.round((Number(fps) || 12) * (Number(durationMs) || 2500) / 1000))
}

/**
 * 循环接缝的导入帧数：多渲 1 秒，编码时在其中挑接缝最小的窗口（seam.mjs）。
 * 1 秒足够覆盖呼吸/待机的周期变化，又不会让渲染时间翻倍。
 */
export function leadFramesOf(fps) {
  return Math.max(2, Math.round(Number(fps) || 12))
}

/** 页面里要渲染的情绪计划（纯函数，方便测试）。 */
export function planEmotions(mapping, { only, lead } = {}) {
  const spec = mapping?.spec || {}
  const names = only ? [String(only).trim()] : [...FIRMWARE_EMOTIONS]
  if (only && !FIRMWARE_EMOTIONS.includes(names[0])) {
    throw new Error(`未知情绪：${only}（必须是固件 21 个表情名之一）`)
  }
  return names.map((name) => {
    const { entry, fellBack } = resolveEmotion(mapping, name)
    const fps = Number.isFinite(entry?.fps) ? entry.fps : (Number.isFinite(spec.fps) ? spec.fps : 12)
    const durationMs = durationOf(entry, spec)
    const frames = frameCountOf(fps, durationMs)
    // lead：整段多渲的导入帧。lead=0 时就是老行为（帧数恰好等于 GIF 帧数）。
    const leadFrames = lead === 0 ? 0 : (Number.isInteger(lead) && lead > 0 ? lead : leadFramesOf(fps))
    return {
      name,
      fps,
      durationMs,
      frames,
      leadFrames,
      renderFrames: frames + leadFrames,
      motion: typeof entry?.motion === 'string' ? entry.motion : '',
      motionIndex: Number.isInteger(entry?.motionIndex) ? entry.motionIndex : undefined,
      expression: entry?.expression ?? null,
      params: entry?.params && typeof entry.params === 'object' ? entry.params : {},
      fellBack,
    }
  })
}

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.moc3': 'application/octet-stream',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
}

function contentTypeOf(file) {
  return CONTENT_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream'
}

/** 判断 childPath 是否在 root 内（防目录穿越）。 */
function isInside(root, childPath) {
  const rel = path.relative(root, childPath)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/**
 * 起临时静态服务（端口 0 = 系统分配，只监听 127.0.0.1）。
 * 同时承接页面 POST 回来的逐帧 PNG。
 *
 * @returns {Promise<{port:number, close:Function, frames:Array<{emotion:string,index:number,bytes:number}>}>}
 */
export async function startStaticServer({ vendorDir, modelDir, framesRoot, log = () => {} }) {
  const frames = []
  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1')
    const method = req.method || 'GET'

    if (method === 'POST' && url.pathname === '/frame') {
      const emotion = url.searchParams.get('emotion') || ''
      const index = Number(url.searchParams.get('index'))
      if (!/^[a-z]+$/.test(emotion) || !Number.isInteger(index) || index < 1 || index > 9999) {
        res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ ok: false, error: '帧参数不合法' }))
        return
      }
      const chunks = []
      let size = 0
      let aborted = false
      req.on('data', (chunk) => {
        if (aborted) return
        size += chunk.length
        if (size > 8 * 1024 * 1024) {
          aborted = true
          res.writeHead(413, { 'content-type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ ok: false, error: '单帧超过 8 MB' }))
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => {
        if (aborted) return
        try {
          const dir = path.join(framesRoot, emotion)
          fs.mkdirSync(dir, { recursive: true })
          const file = path.join(dir, `frame-${String(index).padStart(4, '0')}.png`)
          fs.writeFileSync(file, Buffer.concat(chunks))
          frames.push({ emotion, index, bytes: size })
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ ok: true }))
        } catch (err) {
          res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ ok: false, error: String(err?.message ?? err) }))
        }
      })
      return
    }

    if (method !== 'GET' && method !== 'HEAD') {
      res.writeHead(405)
      res.end('method not allowed')
      return
    }

    let file = null
    try {
      const decoded = decodeURIComponent(url.pathname)
      if (decoded === '/' || decoded === '/index.html') {
        file = path.join(RENDER_DIR, 'index.html')
      } else if (decoded === '/page.js') {
        file = path.join(RENDER_DIR, 'page.js')
      } else if (decoded.startsWith('/vendor/')) {
        const rel = decoded.slice('/vendor/'.length)
        const candidate = path.resolve(vendorDir, rel)
        if (isInside(vendorDir, candidate)) file = candidate
      } else if (decoded.startsWith('/model/')) {
        const rel = decoded.slice('/model/'.length)
        const candidate = path.resolve(modelDir, rel)
        if (isInside(modelDir, candidate)) file = candidate
      }
    } catch {
      file = null
    }

    if (!file) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('not found')
      return
    }
    let stat
    try {
      stat = fs.statSync(file)
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('not found')
      return
    }
    if (!stat.isFile()) {
      res.writeHead(404)
      res.end('not found')
      return
    }
    const headers = {
      'content-type': contentTypeOf(file),
      'content-length': stat.size,
      'cache-control': 'no-store',
    }
    res.writeHead(200, headers)
    if (method === 'HEAD') {
      res.end()
      return
    }
    fs.createReadStream(file).pipe(res)
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = server.address().port
  log(`[render] 静态服务：http://127.0.0.1:${port}/`)
  return {
    port,
    frames,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve())
        // 保险：若还有 keep-alive 连接，2 秒后强制关掉。
        setTimeout(() => {
          try { server.closeAllConnections?.() } catch { /* Node <18.2 没有 */ }
          resolve()
        }, 2000).unref?.()
      }),
  }
}

/** 极简 CDP 客户端（JSON-RPC over WebSocket）。 */
export class CdpClient {
  constructor(ws, { defaultTimeoutMs = 30_000 } = {}) {
    this.ws = ws
    this.defaultTimeoutMs = defaultTimeoutMs
    this.nextId = 1
    this.pending = new Map()
    this.listeners = new Set()
    this.closed = false
    ws.on('message', (raw) => {
      let msg
      try {
        msg = JSON.parse(String(raw))
      } catch {
        return
      }
      if (msg.id && this.pending.has(msg.id)) {
        const waiter = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        clearTimeout(waiter.timer)
        if (msg.error) waiter.reject(new Error(`${msg.error.message || 'CDP 错误'}（code ${msg.error.code}）`))
        else waiter.resolve(msg.result || {})
        return
      }
      if (msg.method) {
        for (const listener of this.listeners) {
          try { listener(msg) } catch { /* 事件监听器出错不影响主流程 */ }
        }
      }
    })
    ws.on('close', () => {
      this.closed = true
      for (const waiter of this.pending.values()) {
        clearTimeout(waiter.timer)
        waiter.reject(new Error('CDP 连接已关闭'))
      }
      this.pending.clear()
    })
    ws.on('error', (err) => {
      for (const waiter of this.pending.values()) {
        clearTimeout(waiter.timer)
        waiter.reject(new Error(`CDP 连接错误：${err?.message ?? err}`))
      }
      this.pending.clear()
    })
  }

  static connect(url, { timeoutMs = 15_000 } = {}) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { perMessageDeflate: false, maxPayload: 64 * 1024 * 1024 })
      const timer = setTimeout(() => {
        try { ws.terminate() } catch { /* ignore */ }
        reject(new Error(`CDP WebSocket 连接超时：${url}`))
      }, timeoutMs)
      ws.once('open', () => {
        clearTimeout(timer)
        resolve(new CdpClient(ws))
      })
      ws.once('error', (err) => {
        clearTimeout(timer)
        reject(new Error(`CDP WebSocket 连接失败：${err?.message ?? err}`))
      })
    })
  }

  onEvent(listener) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  send(method, params = {}, sessionId, { timeoutMs } = {}) {
    if (this.closed) return Promise.reject(new Error(`CDP 已关闭，无法调用 ${method}`))
    const id = this.nextId++
    const message = { id, method, params }
    if (sessionId) message.sessionId = sessionId
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`CDP 调用超时（${method}，>${Math.round((timeoutMs || this.defaultTimeoutMs) / 1000)} 秒）`))
      }, timeoutMs || this.defaultTimeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      try {
        this.ws.send(JSON.stringify(message))
      } catch (err) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(new Error(`CDP 发送失败（${method}）：${err?.message ?? err}`))
      }
    })
  }

  close() {
    this.closed = true
    try { this.ws.close() } catch { /* ignore */ }
  }
}

/** 启动无头 Chromium，返回调试端口与浏览器级 WebSocket 地址。 */
export async function launchChrome({ binary, userDataDir, width = 120, height = 120, log = () => {}, timeoutMs = 30_000 }) {
  fs.mkdirSync(userDataDir, { recursive: true })
  const windowW = Math.max(320, Math.round(width * 3))
  const windowH = Math.max(320, Math.round(height * 3))
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-sync',
    '--disable-default-apps',
    '--mute-audio',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    `--window-size=${windowW},${windowH}`,
    // 无头环境用 SwiftShader 做软件 WebGL（Live2D 需要真正的 GL 上下文）。
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--disable-dev-shm-usage',
    'about:blank',
  ]

  log(`[render] 启动无头浏览器：${path.basename(binary)}（独立 profile，调试端口随机）`)
  const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  let stderr = ''
  let exitInfo = null
  child.stderr.on('data', (chunk) => {
    stderr = `${stderr}${chunk.toString('utf8')}`.slice(-8_000)
  })
  child.stdout.on('data', () => { /* 排空，避免管道写满阻塞浏览器 */ })
  child.on('exit', (code, signal) => {
    exitInfo = { code, signal }
  })

  const portFile = path.join(userDataDir, 'DevToolsActivePort')
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (exitInfo) {
      throw new Error(
        `无头浏览器启动即退出（code=${exitInfo.code}, signal=${exitInfo.signal}）。\n` +
          `浏览器：${binary}\n${stderr.trim().split(/\r?\n/).slice(-6).join('\n')}`,
      )
    }
    try {
      const lines = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/)
      const port = Number(lines[0])
      const wsPath = lines[1]
      if (Number.isInteger(port) && port > 0 && wsPath) {
        return { child, port, wsPath, stderr: () => stderr }
      }
    } catch {
      /* 还没写出来，继续等 */
    }
    await sleep(100)
  }

  try { child.kill() } catch { /* ignore */ }
  throw new Error(
    `无头浏览器 ${Math.round(timeoutMs / 1000)} 秒内未就绪（DevToolsActivePort 没出现）。\n` +
      `浏览器：${binary}\n${stderr.trim().split(/\r?\n/).slice(-6).join('\n')}`,
  )
}

/** 结束进程并清理临时 profile（Windows 上文件可能被占用，重试几次）。 */
async function stopChrome(child, userDataDir) {
  if (child && child.exitCode === null && !child.killed) {
    try { child.kill() } catch { /* ignore */ }
    for (let i = 0; i < 20 && child.exitCode === null; i++) await sleep(100)
    if (child.exitCode === null) {
      try {
        spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true })
      } catch { /* ignore */ }
      await sleep(300)
    }
  }
  for (let i = 0; i < 5; i++) {
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true })
      return
    } catch {
      await sleep(200)
    }
  }
}

/** 把 CDP Runtime.evaluate 的异常转成中文可读信息。 */
function exceptionText(details) {
  const desc = details?.exception?.description || details?.exception?.value || details?.text || '未知脚本错误'
  return String(desc)
}

async function evalValue(cdp, sessionId, expression, { awaitPromise = false, timeoutMs = 30_000 } = {}) {
  const result = await cdp.send(
    'Runtime.evaluate',
    { expression, awaitPromise, returnByValue: true, userGesture: false },
    sessionId,
    { timeoutMs },
  )
  if (result.exceptionDetails) throw new Error(`页面脚本异常：${exceptionText(result.exceptionDetails)}`)
  return result.result?.value
}

/** 轮询页面就绪标记；把页面的中文错误原样抛出来。 */
async function waitForPageReady(cdp, sessionId, { timeoutMs, log }) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const state = await evalValue(
      cdp,
      sessionId,
      '(() => ({ ready: window.__avatarReady === true, error: window.__avatarError || null }))()',
      { timeoutMs: 10_000 },
    )
    if (state?.error) throw new Error(`渲染页加载失败：${state.error}`)
    if (state?.ready) {
      const info = await evalValue(cdp, sessionId, 'window.__avatarInfo || null', { timeoutMs: 10_000 })
      log(`[render] 渲染页就绪（模式 ${info?.mode || '?'}，画布 ${info?.canvasWidth}×${info?.canvasHeight}）`)
      return info
    }
    await sleep(100)
  }
  throw new Error(
    `渲染页 ${Math.round(timeoutMs / 1000)} 秒内未就绪。常见原因：Cubism Core 缺失、模型文件缺失、WebGL 初始化失败。` +
      '可先运行 avatar setup --accept-live2d-license，并检查浏览器是否支持软件 WebGL。',
  )
}

/** 根据 config().avatar.model 解析模型入口（目录或 model3.json 文件都可以）。 */
export function resolveModelEntry(value, exists = fs.existsSync) {
  if (typeof value !== 'string' || !value.trim()) return null
  const resolved = path.resolve(value.trim())
  try {
    const stat = fs.statSync(resolved)
    if (stat.isDirectory()) {
      const entries = fs
        .readdirSync(resolved)
        .filter((f) => f.toLowerCase().endsWith('.model3.json'))
        .map((f) => path.join(resolved, f))
      if (entries.length === 1) return entries[0]
      if (entries.length > 1) {
        throw new Error(`模型目录里有多个 .model3.json，无法自动选择：${resolved}`)
      }
      throw new Error(`模型目录里没有 .model3.json：${resolved}`)
    }
    return resolved
  } catch (err) {
    if (err?.code === 'ENOENT') {
      throw new Error(`配置的模型路径不存在：${resolved}（avatar.model）`)
    }
    throw err
  }
}

/** 默认模型入口：优先 config().avatar.model，其次缓存里的 Hiyori 示例。 */
export function defaultModelEntry({ cfg = config(), cacheDir = path.join(DEFAULT_AVATAR_ROOT, 'cache'), lock } = {}) {
  const configured = cfg?.avatar?.model
  if (configured) return resolveModelEntry(configured)
  const model = lock?.model || (() => {
    try { return loadVendorLock().model } catch { return null }
  })()
  if (!model) throw new Error('依赖锁定表缺少 model 段，无法确定示例模型路径')
  return path.join(cacheDir, model.dir, model.entry)
}

/**
 * 渲染主入口。
 *
 * @param {{
 *   root?:string, cacheDir?:string, mappingPath?:string, only?:string, lead?:number,
 *   chrome?:string, shape?:boolean, modelPath?:string,
 *   width?:number, height?:number, resolution?:number,
 *   zoom?:number, xOffset?:number, yOffset?:number, background?:string,
 *   cfg?:object, lockFile?:string, log?:Function,
 *   readyTimeoutMs?:number, renderTimeoutMs?:number
 * }} [options]
 * @returns {Promise<object>} 汇总（emotions / framesRoot / chrome / mode / spec）
 */
export async function render(options = {}) {
  const {
    root = DEFAULT_AVATAR_ROOT,
    cacheDir = path.join(root, 'cache'),
    mappingPath = DEFAULT_MAPPING,
    only,
    lead,
    chrome,
    shape = false,
    modelPath,
    cfg = config(),
    lockFile = VENDOR_LOCK_FILE,
    log = console.log,
    readyTimeoutMs = 90_000,
    renderTimeoutMs = 15 * 60_000,
  } = options
  const specWidth = Number(options.width) || undefined
  const specHeight = Number(options.height) || undefined
  const resolution = Number(options.resolution) || 2
  const background = options.background || '#ffffff'

  const mapping = loadMapping(mappingPath)
  const spec = {
    ...mapping.spec,
    ...(specWidth ? { width: specWidth } : {}),
    ...(specHeight ? { height: specHeight } : {}),
  }
  // 取景：命令行/调用参数优先，其次映射文件的 spec（示例映射把镜头推到头肩）。
  const zoomOf = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : undefined)
  const zoom = zoomOf(options.zoom) ?? zoomOf(spec.zoom) ?? 1
  const xOffset = Number.isFinite(Number(options.xOffset)) ? Number(options.xOffset)
    : (Number.isFinite(spec.xOffset) ? spec.xOffset : 0)
  const yOffset = Number.isFinite(Number(options.yOffset)) ? Number(options.yOffset)
    : (Number.isFinite(spec.yOffset) ? spec.yOffset : 0)
  const plan = planEmotions({ ...mapping, spec }, { only, lead })
  log(`[render] 情绪映射：${mappingPath}（${plan.length} 种情绪，${spec.width}×${spec.height} @ ${resolution}x 超采样）`)
  for (const warning of mapping.warnings || []) log(`[render] ! ${warning}`)

  const lock = loadVendorLock(lockFile)
  const requiredVendors = shape
    ? [lock.vendors.pixi]
    : [lock.vendors.pixi, lock.vendors['pixi-live2d-display']]
  for (const vendor of requiredVendors) {
    const check = verifyVendorFile(cacheDir, vendor)
    if (!check.ok) {
      throw new Error(
        `渲染依赖缺失：${vendor.name || vendor.file}（${check.reason}）。\n请先运行：node tools/feiyu.mjs avatar setup${shape ? '' : ' --accept-live2d-license'}`,
      )
    }
  }

  let modelEntry = null
  if (!shape) {
    const cubism = verifyVendorFile(cacheDir, lock.cubismCore)
    if (!cubism.ok) {
      throw new Error(
        `Cubism Core 不可用（${cubism.reason}）。\nLive2D 专有许可需显式接受：node tools/feiyu.mjs avatar setup --accept-live2d-license`,
      )
    }
    modelEntry = modelPath ? resolveModelEntry(modelPath) : defaultModelEntry({ cfg, cacheDir, lock })
    if (!fs.existsSync(modelEntry)) {
      throw new Error(
        `模型文件不存在：${modelEntry}\n请先运行 avatar setup 下载示例模型，或把 avatar.model 指向自己的 .model3.json。`,
      )
    }
  }

  const chromeBinary = chrome || findChromeBinary({ cfg })
  if (!chromeBinary) {
    throw new Error(
      '找不到 Chrome / Edge（Chromium）。请安装 Chrome，或设置环境变量 UI_SHOTS_BROWSER / CHROME_PATH / FEIYU_CHROME_PATH 指向可执行文件。',
    )
  }

  const framesRoot = path.join(root, 'frames')
  // 标记这批帧是真实模型还是 --shape 占位图形：pack 用它拦住"色块包推真机"。
  writeFramesMode(framesRoot, shape ? 'shape' : 'model', {
    mapping: path.basename(mappingPath),
    model: modelEntry ? path.basename(modelEntry) : null,
  })
  const modelDir = modelEntry ? path.dirname(modelEntry) : cacheDir
  const modelUrl = modelEntry ? `/model/${encodeURIComponent(path.basename(modelEntry))}` : ''
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-avatar-chrome-'))

  const server = await startStaticServer({ vendorDir: cacheDir, modelDir, framesRoot, log })
  let browser = null
  let child = null
  const results = []

  try {
    const launched = await launchChrome({ binary: chromeBinary, userDataDir, width: spec.width, height: spec.height, log })
    child = launched.child
    browser = await CdpClient.connect(`ws://127.0.0.1:${launched.port}${launched.wsPath}`, { timeoutMs: 15_000 })
    log('[render] CDP 已连接')

    browser.onEvent((msg) => {
      if (msg.method === 'Runtime.consoleAPICalled' && (msg.params?.type === 'warning' || msg.params?.type === 'error')) {
        const text = (msg.params.args || [])
          .map((arg) => arg?.value ?? arg?.description ?? '')
          .filter(Boolean)
          .join(' ')
        if (text) log(`[page] ${text}`)
      }
    })

    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' })
    const attached = await browser.send('Target.attachToTarget', { targetId, flatten: true })
    const sessionId = attached.sessionId
    if (!sessionId) throw new Error('CDP 附加页面失败：没有 sessionId')
    await browser.send('Page.enable', {}, sessionId)
    await browser.send('Runtime.enable', {}, sessionId)

    const query = new URLSearchParams({
      mode: shape ? 'shape' : 'model',
      width: String(spec.width),
      height: String(spec.height),
      resolution: String(resolution),
      zoom: String(zoom),
      xOffset: String(xOffset),
      yOffset: String(yOffset),
      background,
    })
    if (!shape) query.set('model', modelUrl)
    const pageUrl = `http://127.0.0.1:${server.port}/index.html?${query.toString()}`
    log(`[render] 打开 ${pageUrl}`)
    await browser.send('Page.navigate', { url: pageUrl }, sessionId)
    const info = await waitForPageReady(browser, sessionId, { timeoutMs: readyTimeoutMs, log })

    for (const item of plan) {
      const outDir = path.join(framesRoot, item.name)
      fs.rmSync(outDir, { recursive: true, force: true })
      fs.mkdirSync(outDir, { recursive: true })
      const startedAt = Date.now()
      const payload = {
        emotion: item.name,
        motion: item.motion,
        motionIndex: item.motionIndex,
        expression: item.expression,
        params: item.params,
        fps: item.fps,
        // 多渲 leadFrames 帧：encode 在这整段里挑循环接缝最小的窗口。
        frames: item.renderFrames,
      }
      const pageResult = await evalValue(
        browser,
        sessionId,
        `window.avatarRenderer.renderEmotion(${JSON.stringify(payload)})`,
        { awaitPromise: true, timeoutMs: renderTimeoutMs },
      )
      const files = fs.existsSync(outDir)
        ? fs.readdirSync(outDir).filter((f) => /^frame-\d{4}\.png$/.test(f))
        : []
      if (files.length !== item.renderFrames) {
        throw new Error(
          `情绪 "${item.name}" 帧数不符：计划 ${item.renderFrames} 帧（${item.frames} + 导入 ${item.leadFrames}），` +
            `实际落盘 ${files.length} 帧（页面报告 ${pageResult?.frames ?? '?'}）`,
        )
      }
      // 记下这批量帧是「GIF 用前 N 帧、后面是导入帧」：encode 据此挑窗，人工排查也看得懂。
      fs.writeFileSync(
        path.join(outDir, '.render-meta.json'),
        `${JSON.stringify({ version: 1, fps: item.fps, durationMs: item.durationMs, frames: item.frames, leadFrames: item.leadFrames, renderFrames: item.renderFrames }, null, 2)}\n`,
      )
      const bytes = files.reduce((sum, f) => sum + fs.statSync(path.join(outDir, f)).size, 0)
      results.push({
        name: item.name,
        dir: outDir,
        frames: files.length,
        gifFrames: item.frames,
        leadFrames: item.leadFrames,
        bytes,
        fps: item.fps,
        durationMs: item.durationMs,
        motion: pageResult?.motion || null,
        expression: pageResult?.expression || null,
        paramsApplied: pageResult?.paramsApplied ?? 0,
        elapsedMs: Date.now() - startedAt,
      })
      log(
        `[render] ${item.name.padEnd(12)} ${String(files.length).padStart(3)} 帧` +
          `（GIF ${item.frames} + 导入 ${item.leadFrames}）→ ${outDir}` +
          (pageResult?.motion?.fallback ? `（动作回退 ${pageResult.motion.group}）` : '') +
          (pageResult?.expression?.applied === false && item.expression ? `（表情未应用：${pageResult.expression.reason}）` : ''),
      )
    }

    return {
      ok: true,
      mode: shape ? 'shape' : 'model',
      chrome: chromeBinary,
      headless: true,
      modelEntry,
      modelInfo: info,
      spec,
      resolution,
      framesRoot,
      emotions: results,
      framesTotal: results.reduce((sum, r) => sum + r.frames, 0),
      bytesTotal: results.reduce((sum, r) => sum + r.bytes, 0),
    }
  } finally {
    if (browser) browser.close()
    await stopChrome(child, userDataDir)
    await server.close()
  }
}

export { DEFAULT_MAPPING, DEFAULT_AVATAR_ROOT }
