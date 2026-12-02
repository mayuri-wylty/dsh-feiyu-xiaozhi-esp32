// ESP32 第五通道的宿主路由：网关状态 / 自检 / 云端 ASR-TTS 配置 / 日志 / 形象包。
//
// 分两次注册，因为连接中心（registerConnectionRoutes）夹在中间：网关两件必须
// 先注册，providers 之后那五件排在连接中心后面。两次调用的先后顺序就是
// test/host-routes-test.mjs 钉死的注册顺序，别调换。
//
// 推送（avatar/push）是唯一会动设备的入口；错误文本一律过 sanitizeError。
import fs from 'node:fs'
import { listPacks, resolvePack } from '../esp32/avatar-store.js'
import { sanitizeError as sanitizeEsp32Error } from '../esp32/host.js'
import { createSelfcheck } from '../esp32/selfcheck.js'
import { createProviderTester } from '../esp32/providers/test.js'
import { createAsrProviderFromConfig } from '../esp32/asr/fallback.js'
import { createTtsProviderFromConfig } from '../esp32/tts/fallback.js'
import {
  buildProvidersView, handleProvidersTest, deepMerge as providersDeepMerge,
} from '../esp32/providers/http.js'

/**
 * 网关两件：运行状态 + 连通性自检。
 * @param {object} d
 * @param {(p:string,h:Function)=>void} d.route
 * @param {(res:any,code:number,obj:any)=>void} d.json
 * @param {{status:Function}} d.esp32Host
 * @param {() => object} d.readToolConfig  合并默认值后的配置
 */
export function registerEsp32GatewayRoutes({ route, json, esp32Host, readToolConfig }) {
  route('/dsh-feiyu/api/esp32/status', async (req, res) => {
    json(res, 200, esp32Host.status())
  })

  // 网关连通性自检（gateway/ota/ws/token 四项；探测只打本机回环，token 不出宿主进程）
  const esp32Selfcheck = createSelfcheck({
    getStatus: () => esp32Host.status(),
    getToken: () => readToolConfig().esp32?.token,
  })
  route('/dsh-feiyu/api/esp32/selfcheck', async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'POST') { json(res, 405, { ok: false }); return }
    try {
      json(res, 200, await esp32Selfcheck())
    } catch (e) {
      json(res, 500, { ok: false, error: sanitizeEsp32Error(e), code: 'selfcheck_failed' })
    }
  })
}

/**
 * 配置 / 日志 / 形象包五件。
 * @param {object} d
 * @param {(p:string,h:Function)=>void} d.route
 * @param {(res:any,code:number,obj:any)=>void} d.json
 * @param {(req:any)=>Promise<string>} d.readBody
 * @param {{status:Function, log:Function, pushAssets:Function}} d.esp32Host
 * @param {() => object} d.readToolConfig
 * @param {() => object} d.getPipelineHealth
 * @param {string} d.configPath
 * @param {(cfg:object)=>void} d.writeCfgFile
 */
export function registerEsp32ConfigRoutes({
  route, json, readBody, esp32Host, readToolConfig, getPipelineHealth, configPath, writeCfgFile,
}) {
  // 云端 ASR/TTS 配置：schema + 非密当前值；测试连接（通过且 persist 时原子写主备）
  route('/dsh-feiyu/api/esp32/providers', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
    let health = null
    try { health = getPipelineHealth() } catch {}
    json(res, 200, buildProvidersView({ esp32: readToolConfig().esp32, health }))
  })

  const esp32ProviderTester = createProviderTester({
    createAsr: ({ id, config }) => createAsrProviderFromConfig({ primary: id, fallback: '', openai: config, volcengine: config }),
    createTts: ({ id, config }) => createTtsProviderFromConfig({ provider: id, fallback: '', cloud: config, volcengine: config }),
  })
  route('/dsh-feiyu/api/esp32/providers/test', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    let body
    try { body = JSON.parse(await readBody(req) || '{}') } catch { json(res, 400, { ok: false, error: '请求体不是合法 JSON' }); return }
    const out = await handleProvidersTest({
      body,
      getStored: () => readToolConfig().esp32,
      test: esp32ProviderTester,
      persist: ({ esp32 }) => {
        // 严格读取（坏 JSON 不覆盖）→ 写前留快照 → 一次原子写
        let raw = ''
        try { raw = fs.readFileSync(configPath, 'utf8') } catch (e) { if (e.code !== 'ENOENT') throw e }
        const cfg = raw.trim() ? JSON.parse(raw.replace(/^\uFEFF/, '')) : {}
        if (raw) fs.writeFileSync(configPath + '.esp32-providers.bak', raw)
        cfg.esp32 = providersDeepMerge(cfg.esp32 ?? {}, esp32)
        writeCfgFile(cfg)
      },
    })
    json(res, out.status, out.body)
  })

  route('/dsh-feiyu/api/esp32/log', async (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost')
    const device = String(url.searchParams.get('device') || '')
    const rawLimit = Number(url.searchParams.get('limit'))
    const limit = Number.isFinite(rawLimit) ? Math.min(200, Math.max(1, Math.trunc(rawLimit))) : 50
    json(res, 200, { ok: true, device, limit, rows: esp32Host.log({ device, limit }) })
  })

  // ── ESP32 形象包（契约 §5.2 / §5.3）：列已有产物 + 一键在线推送 ─────────────
  // 列包只读 dist，不碰设备；推送是唯一会动设备的入口（用户在面板上点了才推）。
  route('/dsh-feiyu/api/esp32/avatar', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
    try {
      json(res, 200, listPacks())
    } catch (e) {
      json(res, 500, { ok: false, code: 'E_INTERNAL', error: sanitizeEsp32Error(e) })
    }
  })

  route('/dsh-feiyu/api/esp32/avatar/push', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    let body
    try { body = JSON.parse(await readBody(req) || '{}') } catch {
      json(res, 400, { ok: false, code: 'E_BAD_REQUEST', error: '请求体不是合法 JSON' })
      return
    }
    // 先校验产物（404 E_PACK_MISSING / 400 E_PACK_INVALID），再动设备
    const pack = resolvePack(body?.packId)
    if (!pack.ok) {
      json(res, pack.code === 'E_PACK_MISSING' ? 404 : 400, { ok: false, code: pack.code, error: pack.error })
      return
    }
    try {
      const out = await esp32Host.pushAssets({
        deviceId: body?.deviceId,
        packId: pack.packId,
        sizeBytes: pack.sizeBytes,
      })
      const status = out.ok ? 200 : out.code === 'E_DEVICE_OFFLINE' ? 409 : 500
      json(res, status, out)
    } catch (e) {
      json(res, 500, { ok: false, code: 'E_INTERNAL', error: sanitizeEsp32Error(e) })
    }
  })
}
