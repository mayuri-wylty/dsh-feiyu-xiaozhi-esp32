// ESP32 形象推送 · 形象包下载测试（B4）
//
// 覆盖契约 §5.4：
// 1. GET /xiaozhi/assets/assets-<16 hex>.bin → 200，带 Content-Length，字节一致；
// 2. assets-x.bin / 未知长度 / 大写 hex / 不存在文件 → 404；
// 3. `..`、URL 编码穿越、绝对路径、多余斜杠 → 404；
// 4. 未注入 getAssetsDir → 404；非 GET → 404。
//
// 起真网关（127.0.0.1 端口 0），用 node:http 发原始路径（避免客户端自行归一化），
// 临时目录隔离配置与产物，绝不读写真实 ~/.dsh / ~/.feiyu-ai。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'

// ── 隔离：必须在 import 业务模块之前设置（paths.mjs 在导入时读取） ─────────────
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-esp32-assets-'))
process.env.USERPROFILE = TMP
process.env.HOME = TMP
process.env.DSH_HOME = path.join(TMP, '.dsh')
process.env.FEIYU_CONFIG = path.join(TMP, 'feiyu.config.json')
process.env.FEIYU_DATA_DIR = path.join(TMP, '.feiyu-ai')
fs.mkdirSync(process.env.DSH_HOME, { recursive: true })
fs.mkdirSync(process.env.FEIYU_DATA_DIR, { recursive: true })
fs.writeFileSync(process.env.FEIYU_CONFIG, '{}')

const { createGateway } = await import('../lib/esp32/gateway.js')
const { ASSETS_PATH } = await import('../lib/esp32/contracts.js')

const TOKEN = 'test-token-assets-0123456789'
const ASSETS_DIR = path.join(TMP, 'avatar', 'dist')
const PACK_NAME = 'assets-0123456789abcdef.bin'
const PACK_BYTES = Buffer.alloc(5000)
for (let i = 0; i < PACK_BYTES.length; i += 1) PACK_BYTES[i] = (i * 37) & 0xff

fs.mkdirSync(ASSETS_DIR, { recursive: true })
fs.writeFileSync(path.join(ASSETS_DIR, PACK_NAME), PACK_BYTES)
// 即便目录里真的存在这个文件，文件名不合规也必须 404（证明是白名单而不是碰巧找不到）。
fs.writeFileSync(path.join(ASSETS_DIR, 'assets-x.bin'), Buffer.from('should-not-serve'))

const silentLogger = { debug() {}, info() {}, warn() {}, error() {} }

test.after(() => {
  try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
})

function makeGateway({ withAssetsDir = true } = {}) {
  return createGateway({
    host: '127.0.0.1',
    port: 0,
    esp32: {
      enabled: true,
      port: 0,
      publicHost: '',
      token: TOKEN,
      allowDevices: [],
    },
    saveConfig: async () => ({}),
    logger: silentLogger,
    interfaces: {},
    routes: [],
    addressIndexes: {},
    ...(withAssetsDir ? { getAssetsDir: () => ASSETS_DIR } : {}),
  })
}

async function withGateway(options, fn) {
  const gw = makeGateway(options)
  try {
    await gw.start()
    const port = gw.address().port
    assert.ok(Number.isInteger(port) && port > 0)
    return await fn({ gw, port })
  } finally {
    await gw.stop()
  }
}

/** 原始 HTTP 请求：path 原样进请求行，不经过 URL 归一化。 */
function rawRequest(port, rawPath, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: rawPath, method }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks),
      }))
    })
    req.on('error', reject)
    req.end()
  })
}

const assetPath = (name) => `${ASSETS_PATH}${name}`

// ── 1. 正常下载 ─────────────────────────────────────────────────────────────
test('GET assets-<16hex>.bin：200 + Content-Length + 字节一致', async () => {
  await withGateway({}, async ({ port }) => {
    const res = await rawRequest(port, assetPath(PACK_NAME))
    assert.equal(res.status, 200)
    assert.equal(res.headers['content-length'], String(PACK_BYTES.length), '固件缺 Content-Length 会直接失败')
    assert.equal(res.headers['content-type'], 'application/octet-stream')
    assert.equal(res.headers['cache-control'], 'no-store')
    assert.deepEqual(res.body, PACK_BYTES)
  })
})

// ── 2. 非法文件名 / 文件不存在 ──────────────────────────────────────────────
test('非法文件名与不存在的包一律 404', async () => {
  await withGateway({}, async ({ port }) => {
    const cases = [
      assetPath('assets-x.bin'),                       // 非 16 位 hex
      assetPath('assets-0123456789ABCDEF.bin'),        // 大写 hex 不放行（契约只允许 [0-9a-f]）
      assetPath('assets-0123456789abcde.bin'),         // 15 位
      assetPath('assets-0123456789abcdef0.bin'),       // 17 位
      assetPath('assets-0123456789abcdef.bin.exe'),    // 后缀不对
      assetPath('assets-ffffffffffffffff.bin'),        // 合规则但文件不存在
      assetPath(''),                                   // 空文件名
      '/xiaozhi/assets',                               // 缺尾斜杠
    ]
    for (const rawPath of cases) {
      const res = await rawRequest(port, rawPath)
      assert.equal(res.status, 404, `${rawPath} 应 404`)
      const json = JSON.parse(res.body.toString('utf8'))
      assert.equal(json.ok, false)
    }
  })
})

// ── 3. 穿越 ─────────────────────────────────────────────────────────────────
test('..、URL 编码穿越、绝对路径、多余斜杠一律 404', async () => {
  await withGateway({}, async ({ port }) => {
    const cases = [
      '/xiaozhi/assets/../x',
      '/xiaozhi/assets/../../etc/passwd',
      '/xiaozhi/assets/%2e%2e%2fx',            // URL 解析后仍保留编码，正则拒绝
      '/xiaozhi/assets/%2e%2e/x',              // URL 解析会归一化成 /xiaozhi/x
      '/xiaozhi/assets/%2fetc%2fpasswd',
      '/xiaozhi/assets//etc/passwd',
      '/xiaozhi/assets/C:\\Windows\\win.ini',
      `/xiaozhi/assets/${PACK_NAME}/../../x`,
      `/xiaozhi/assets/${encodeURIComponent('../')}${PACK_NAME}`,
    ]
    for (const rawPath of cases) {
      const res = await rawRequest(port, rawPath)
      assert.equal(res.status, 404, `${rawPath} 应 404`)
    }
  })
})

// ── 4. 未注入目录 / 方法限制 ────────────────────────────────────────────────
test('未注入 getAssetsDir：即使包名合规也 404', async () => {
  await withGateway({ withAssetsDir: false }, async ({ port }) => {
    const res = await rawRequest(port, assetPath(PACK_NAME))
    assert.equal(res.status, 404)
    assert.deepEqual(res.body, Buffer.from(JSON.stringify({ ok: false, error: 'not found' })))
  })
})

test('非 GET（POST/HEAD）不下载：404', async () => {
  await withGateway({}, async ({ port }) => {
    for (const method of ['POST', 'HEAD']) {
      const res = await rawRequest(port, assetPath(PACK_NAME), method)
      assert.equal(res.status, 404, `${method} 应 404`)
    }
  })
})

test('正常下载不影响 OTA 路由', async () => {
  await withGateway({}, async ({ port }) => {
    const res = await rawRequest(port, '/xiaozhi/ota/')
    assert.equal(res.status, 200)
    const json = JSON.parse(res.body.toString('utf8'))
    assert.equal(json.websocket.token, TOKEN)
    assert.ok(json.websocket.url.endsWith('/xiaozhi/v1/'))
  })
})
