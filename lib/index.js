/**
 * dsh-feiyu —— 宿主侧插件壳（装配层）。
 *
 * 这个文件只做装配：起 ESP32 网关、注册五个平台通道、把路由按域挂到 webServer、
 * 启动生物钟与看门狗。具体实现分在：
 *   lib/routes/*.js   HTTP 路由（按域：esp32 / status / settings / media / memory / platforms）
 *   lib/services.js   常驻进程生命周期（QQ / 微信 / 抖音 / 自由刷 / 自由上网 / SoVITS / NapCat）
 *
 * 所有路由都过 DSH 信任栅栏（connection.requestRejection）+ 本机回环检查：
 * fail-closed —— 栅栏不可用就拒绝，而不是放行。
 * 路由注册顺序被 test/host-routes-test.mjs 逐条钉死，装配顺序别调换。
 */
import fs from 'node:fs'
import { swallow, getSwallowSummary } from '../core/infra/swallow.js'
import { closeAllStateDbs } from '../core/infra/state-db.js'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { startScheduler } from './scheduler.js'
import { createConnections, registerConnectionRoutes } from './connections.js'
import { resolveNodeRuntime, nodeEnv } from './node-runtime.js'
import { createEsp32Host } from './esp32/host.js'
import { createChannelLog } from './esp32/channel-log.js'
import { createEsp32PipelineFactory } from './esp32/pipeline/index.js'
import { config as readToolConfig } from '../core/lib/config.mjs'
import { configPath, credentialsPath, dataPath, WORK_DIR } from '../core/lib/paths.mjs'
// 「一次只做一件事」（10-26）：她挑的那件事记在 feiyu-focus.json，宿主按它只放行一个循环
import { readFocus, writeFocus, isLoopActivity, labelOf, syncSwitches } from '../core/lib/focus.mjs'
import { platformOn, migratePlatforms, PLATFORM_LABELS } from '../core/lib/platforms.mjs'
import { createChannelRegistry } from './channels.js'
import { sendOwnerQQ } from '../core/lib/notify.mjs'
import { makeRunCli } from '../core/brain/runner.mjs'
import * as wechatTail from '../core/brain/wechat-tail.mjs'
import { createQqConnection } from './connections-qq.js'

import { createServiceManager } from './services.js'
import { registerEsp32GatewayRoutes, registerEsp32ConfigRoutes } from './routes/esp32.js'
import { registerEsp32TokenRoutes } from './routes/esp32-token.js'
import { registerStatusRoutes } from './routes/status.js'
import { registerSettingsRoutes, listVoices } from './routes/settings.js'
import { registerMediaRoutes, registerVoiceRoutes } from './routes/media.js'
import { registerMemoryRoutes, registerMemoryV2Routes } from './routes/memory.js'
import { registerPlatformRoutes } from './routes/platforms.js'
import { registerDoctorRoutes } from './routes/doctor.js'
import { registerWorldRoutes, registerWorldV2Routes } from './routes/world.js'
import { registerNextRoutes } from './routes/next.js'
import { createConfigStore } from './config-store.js'
import { createOutbox } from './outbox.js'
import { registerOutboxRoutes } from './routes/outbox.js'
import { createPresetManager } from './presets.js'
import { registerPresetRoutes } from './routes/presets.js'
import { createRecallTracer } from './recall-trace.js'
import { createHandoffBus } from './handoff.js'
import { createAmbientSync } from './esp32/ambient-sync.js'
import { createMdnsAdvertiser } from './esp32/discovery.js'
import { createSpatialHandoffManager } from './esp32/spatial-handoff.js'
import { registerV3SymbioteRoutes } from './routes/v3-symbiote.js'
import { getConnectorToken, persistConnectorToken } from './connector-auth.js'
import { loadConnectorManifests } from './connector-manifest.js'
import { createConnectorDispatcher } from './connector-dispatcher.js'
import { registerConnectorRoutes, getConnectorHealthSummary } from './routes/connector.js'

const qqConn = createQqConnection({ readConfig: readToolConfig })

const HERE = path.dirname(fileURLToPath(import.meta.url))
const PLUGIN_ROOT = path.join(HERE, '..')
const FEIYU_MJS = path.join(PLUGIN_ROOT, 'tools', 'feiyu.mjs')
const DSH_HOME = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
// 微信机器人（wechat/wechat_bot.py）写的两个文件：单实例锁（内容是 pid）和给面板看的心跳
const WECHAT_LOCK = path.join(os.homedir(), '.feiyu-ai', 'wechat-bot.lock')
const WECHAT_BEAT = path.join(os.homedir(), '.feiyu-ai', 'wechat-heartbeat.json')

/** 生物钟状态：设置/体检用它回答「时钟是不是活的」。 */
let SCHED_STATUS = { ok: false, reason: '未初始化', at: null }

// Electron 主程序跑不了脚本 —— 必须找到真 node（找不到时显式报错，不静默 ✗）
const NODE_EXE = (() => {
  try {
    return resolveNodeRuntime(DSH_HOME)
  } catch (e) {
    globalThis.__feiyuNodeError = String(e?.message ?? e)
    return null
  }
})()

function execNode(args, options, cb) {
  if (!NODE_EXE) {
    const msg = globalThis.__feiyuNodeError || '未找到可用的 node 运行时'
    cb?.(new Error(msg), '', msg)
    return null
  }
  return execFile(NODE_EXE, args, { ...options, env: { ...nodeEnv(DSH_HOME), ...options?.env } }, cb)
}

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(obj))
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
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

function isAllowedLoopbackOrigin(raw, method = 'GET') {
  if (raw === undefined || raw === null || String(raw).trim() === '') return true
  const s = String(raw).trim().toLowerCase()
  const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(String(method || 'GET').toUpperCase())
  if (s === 'null') return !isWrite
  if (s.startsWith('file://') || s.startsWith('app://') || s.startsWith('dsh://')) return true
  try {
    const u = new URL(s)
    const h = u.hostname.toLowerCase()
    return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]'
  } catch {
    return false
  }
}

function isSimpleCrossOriginContentType(rawCt) {
  const ct = String(rawCt || '').trim().toLowerCase()
  if (!ct) return false
  return ct.startsWith('text/plain') || ct.startsWith('application/x-www-form-urlencoded') || ct.startsWith('multipart/form-data')
}

/** 写操作只认本机回环（防"服务绑到 0.0.0.0"时局域网里有人改你的 cookie）。 */
function isLoopbackReq(req) {
  if (!isLoopbackHost(req?.headers?.host)) return false
  const remote = req?.socket?.remoteAddress ?? req?.connection?.remoteAddress
  if (remote !== undefined && remote !== null && String(remote).trim() !== '') {
    return isLoopbackAddr(remote)
  }
  return true
}

export default {
  name: 'dsh-feiyu',
  // ⚠️ 一个数组写全（bili-whale 踩过"写两个 inject 键后者覆盖前者"的坑 → 时钟静默 60 秒空转）
  inject: ['sessionController', 'webServer', 'connection'],
  apply(ctx) {

    // 信任栅栏：优先走宿主 connection.requestRejection；
    // DSH 0.2.2+ 若移除/改名该方法，仅对「已验证本机回环 socket + 回环 Host + 同源/桌面端 Origin」降级放行，其余一律 fail-closed。
    function rejected(req, res) {
      if (isLoopbackReq(req) === false) {
        json(res, 403, { ok: false, error: '只接受本机回环访问' })
        return true
      }
      try {
        const conn = ctx.get('connection') || ctx.connection
        if (!conn || typeof conn.requestRejection !== 'function') {
          const remote = req?.socket?.remoteAddress ?? req?.connection?.remoteAddress
          if (isLoopbackAddr(remote)) {
            const secFetch = String(req?.headers?.['sec-fetch-site'] || '').trim().toLowerCase()
            const origin = req?.headers?.origin
            const method = String(req?.method || 'GET').toUpperCase()
            const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(method)
            if (secFetch === 'cross-site' || !isAllowedLoopbackOrigin(origin, method)) {
              json(res, 403, { ok: false, error: '拒绝跨源访问' })
              return true
            }
            if (isWrite && origin && isSimpleCrossOriginContentType(req?.headers?.['content-type'])) {
              json(res, 403, { ok: false, error: '拒绝跨源简单表单提交' })
              return true
            }
            if (!rejected.fallbackWarned) {
              rejected.fallbackWarned = true
              const keys = conn && typeof conn === 'object' ? Object.keys(conn).join(',') : 'none'
              console.warn(`[feiyu] 宿主 connection.requestRejection 不可用（keys=${keys}），已降级为本机回环严格校验`)
            }
            return false
          }
          if (!rejected.warned) {
            rejected.warned = true
            console.warn('[feiyu] 信任栅栏不可用：connection 服务缺失 → 按 fail-closed 处理')
          }
          json(res, 503, { ok: false, error: '信任栅栏不可用，拒绝访问（fail-closed）' })
          return true
        }
        const code = conn.requestRejection(req)
        if (code === undefined || code === null || code === false) return false
        res.statusCode = typeof code === 'number' ? code : 403
        res.end()
        return true
      } catch {
        json(res, 503, { ok: false, error: '信任栅栏异常，拒绝访问（fail-closed）' })
        return true
      }
    }

    // ── 配置读写（唯一权威：lib/config-store.js）─────────────────────────
    // 用函数声明（会被提升），所以下面的 route 处理函数在定义之前就能引用。
    // 以前这里各写一份读/写：宽松读把坏 JSON 吞成 {}，写没有锁也没有 .bak ——
    // 面板保存与 focus 切换撞车时，后写者整份覆盖前一份，丢更新且不报错（T04）。
    const store = createConfigStore({ configPath })
    // 挂载时刻：医生探针的开机宽限按它算。必须在 apply 里取一次，
    // 不能在 doctorCtx 里现取 —— 那样宽限会从「第一次打开面板」开始算。
    const MOUNTED_AT = Date.now()
    /** 宽松读：只给「读不出来就先按默认跑」的只读判断用（坏配置退化成 {}）。 */
    function readCfgFile() { return store.readLenient().cfg }
    /**
     * 严格读：坏 JSON / 读盘错误直接抛，只有「文件不存在 / 空文件」才当空配置。
     * 平台开关写盘用它 —— 读不出来就不写，绝不能拿 {} 去覆盖整份配置。
     */
    function readCfgFileStrict() { return store.read() }
    /** 整份原子写（校验 + 写前 .bak）。读-改-写请用 store.update()，别用这条。 */
    function writeCfgFile(cfg) { return store.write(cfg) }

    /**
     * 平台开关迁移（一次性）：旧的 platforms.qq / qq.enabled / startWithDsh 三套旗标
     * 收敛成 platforms.<key> 五个布尔值。走 store.update（锁内读-改-写 + 写前 .bak，
     * 那份 .bak 就是迁移前的原文件，不必再单独存 .platforms2.bak）。
     * 失败就按旧旗标继续跑，绝不拦启动。
     */
    function migrateConfigOnce() {
      try {
        const { raw } = store.readRaw()             // 坏 JSON 抛错 → 下面统一按旧旗标继续
        if (!raw.trim()) return                     // 还没配置文件：platformOn 走默认值
        let migrated = null
        store.update((cfg) => {
          if (cfg.migrations?.platforms2 === true) return false
          const out = migratePlatforms(cfg)
          if (!out.changed) return false
          migrated = out
          return out.cfg
        })
        if (!migrated) return
        try { console.log('[feiyu] 平台开关已迁移：' + JSON.stringify(migrated.cfg.platforms) + (migrated.removed.length ? '（退役 ' + migrated.removed.join('、') + '）' : '')) } catch (_swErr) { swallow('index:1', _swErr) }
      } catch (e) {
        try { console.warn('[feiyu] 平台开关迁移失败（按旧旗标继续跑）：' + String(e?.message ?? e)) } catch (_swErr) { swallow('index:2', _swErr) }
      }
    }

    migrateConfigOnce()

    const disposers = []
    function route(pathname, handler) {
      disposers.push(ctx.webServer.register({
        kind: 'exact',
        path: pathname,
        handler: async (req, res) => {
          if (rejected(req, res)) return
          try { await handler(req, res) } catch (err) {
            try { json(res, 500, { ok: false, error: String(err?.message ?? err) }) } catch (_swErr) { swallow('index:3', _swErr) }
          }
        },
      }))
    }

    // ── ESP32 第五通道（T23 宿主接线）：网关随插件起停，状态/日志走本机路由 ──────
    // speechToText 故意**不**放进 inject 主数组：本 DSH 的 Cordis inject 是硬依赖，
    // voice-input bundle 未启用时整个 feiyu 插件都不会加载（QQ/B站/微信通道全挂）。
    // 所以这里懒解析：拿不到就按「ASR 不可用」处理，通道其余部分照常工作。
    const getSpeechToText = () => {
      try { return ctx.get('speechToText', false) || null } catch { return null }
    }
    const esp32Logger = {
      debug: () => {},
      info: (m, meta) => { try { console.log('[feiyu] esp32:', m, meta ?? '') } catch (_swErr) { swallow('index:4', _swErr) } },
      warn: (m, meta) => { try { console.warn('[feiyu] esp32:', m, meta ?? '') } catch (_swErr) { swallow('index:5', _swErr) } },
      error: (m, meta) => { try { console.warn('[feiyu] esp32:', m, meta ?? '') } catch (_swErr) { swallow('index:6', _swErr) } },
    }
    // 通道日志：设置页气泡 + 耗时 chips 的数据源（纯内存，不落盘）
    const esp32ChannelLog = createChannelLog()
    let currentSpatialHandoff = null
    // 管线工厂：按 esp32.pipeline 选 qa/asr/echo，ASR/TTS 不可用时降级为回声；直通空间接力摘要
    const esp32CreatePipeline = createEsp32PipelineFactory({
      getConfig: readToolConfig,
      getSpeechToText,
      getHandoffSummary: () => currentSpatialHandoff?.consumeHandoffSummary?.() || '',
      channelLog: esp32ChannelLog,
      logger: esp32Logger,
    })
    // 平台开关是唯一权威：esp32 的起停交给下面的 channels 注册表（热开关，不需重启 DSH）
    const esp32Host = createEsp32Host({
      ctx,
      getConfig: readToolConfig,
      getSpeechToText,
      createPipeline: esp32CreatePipeline,
      getPipelineHealth: esp32CreatePipeline.getPipelineHealth,
      channelLog: esp32ChannelLog,
      logger: esp32Logger,
      isEnabled: () => platformOn(readCfgFile(), 'esp32'),
    })

    // ── V5 Connector Manifests & Token（统一注入宿主与子进程，防 401/403）──
    const connectorUrl = String(
      process.env.FEIYU_CONNECTOR_URL
      || ctx.webServer?.url
      || ctx.webServer?.origin
      || (ctx.webServer?.port ? `http://127.0.0.1:${ctx.webServer.port}` : 'http://127.0.0.1:3080'),
    ).replace(/\/+$/, '')
    const connectorToken = getConnectorToken()
    const connectorTokenFile = persistConnectorToken(connectorToken, { dataDir: dataPath() })
    const { manifests: connectorManifests, errors: connectorManifestErrors } = loadConnectorManifests()
    if (connectorManifestErrors.length) {
      try { console.warn('[feiyu] connector manifest 加载存在错误：', connectorManifestErrors) } catch (_swErr) { swallow('index:manifest', _swErr) }
    }

    // ── 常驻服务生命周期（lib/services.js）──────────────────────────────────
    const services = createServiceManager({
      readCfgFile, readToolConfig, writeCfgFile, store,
      nodeExe: NODE_EXE, dshHome: DSH_HOME, feiyuMjs: FEIYU_MJS,
      wechatLockPath: WECHAT_LOCK,
      napcatDir: () => qqConn.resolveNapcatDir(),
      getEsp32Host: () => esp32Host,
      connectorManifests,
      connectorUrl,
      connectorToken,
      connectorTokenFile,
      dataDir: dataPath(),
    })

    // ── 平台开关：五个通道的生命周期 ────────────────────────────────────────
    // 唯一权威是 platforms.<key>（tools/lib/platforms.mjs）。关 = 彻底静默：
    // 停进程、不收不发、不写该平台的记忆（写入闸门在 tools/brain 里）。
    const channels = createChannelRegistry({
      // 严格读：读不出来就返回错误、不写盘（普通 readCfgFile 会把坏配置吞成 {}，
      // 写回去等于把主人的全部设置清空）。reconcile 内部有自己的 try/catch。
      readCfg: readCfgFileStrict,
      writeCfg: writeCfgFile,
      // 平台开关的读-改-写必须走锁：否则与 focus/voice 等跨进程写入并发时会丢更新
      updateCfg: (fn) => store.update(fn),
      log: (m) => { try { console.log(m) } catch (_swErr) { swallow('index:7', _swErr) } },
      connectorManifests,
      connectorRuntimeOpts: {
        connectorUrl,
        connectorToken,
        tokenFile: connectorTokenFile,
        dataDir: dataPath(),
        resolveBin: (rt) => rt === 'python'
          ? (readCfgFile().wechat?.python || process.env.FEIYU_PYTHON || 'python')
          : (NODE_EXE || process.execPath),
      },
      channels: {
        // B站没有自己的常驻进程：调度器到点叫醒会话。所以 start 是空操作，
        // stop 只负责把「自由刷」和 focus 收干净。
        bilibili: {
          running: () => platformOn(readCfgFile(), 'bilibili'),
          start: () => ({ ok: true, already: true }),
          stop: () => {
            try { services.stopFreeRoam('bilibili') } catch (_swErr) { swallow('index:8', _swErr) }
            try {
              const f = readFocus()
              if (f && String(f.activity || '') === 'bilibili') writeFocus('off', 0, '平台开关关着')
            } catch (_swErr) { swallow('index:9', _swErr) }
            return { ok: true }
          },
        },
        qq: {
          running: () => services.isQqRunning(),
          probe: () => services.portHealthy(Number(readCfgFile().qq?.port || 8080)),
          start: services.startQQ,
          stop: services.stopQQ,
        },
        wechat: {
          running: () => services.isWechatRunning(),
          start: async () => {
            const r = await services.startWechat()
            // 微信跟读（记忆入库）属于微信平台：开着才跟，关了就停。
            // 以前它寄生在 qq-server 里，于是“关 QQ 连微信记忆也断了”。
            if (r?.ok) { try { wechatTail.autoStart({ log: (m) => { try { console.log(String(m)) } catch (_swErr) { swallow('index:10', _swErr) } } }) } catch (_swErr) { swallow('index:11', _swErr) } }
            return r
          },
          stop: () => {
            try { wechatTail.autoStop() } catch (_swErr) { swallow('index:12', _swErr) }
            return services.stopWechat()
          },
        },
        douyin: {
          running: () => services.isDouyinDmRunning(),
          probe: () => services.portHealthy(Number(readCfgFile().douyin?.dm?.port || 8095)),
          start: services.startDouyinDm,
          stop: () => {
            const r = services.stopDouyinDm()
            try { services.stopFreeRoam('douyin') } catch (_swErr) { swallow('index:13', _swErr) }
            // 调度器替它起的 interact/engage 是 detached 的，不收就会在后台继续刷
            try { services.getSched()?.killPlatform?.('douyin') } catch (_swErr) { swallow('index:14', _swErr) }
            try {
              const f = readFocus()
              if (f && String(f.activity || '') === 'douyin') writeFocus('off', 0, '平台开关关着')
            } catch (_swErr) { swallow('index:15', _swErr) }
            return r
          },
        },
        esp32: {
          running: () => !!esp32Host.status().running,
          // 注册表用 r.ok 判断成败，而 host.start() 返回的是 {started,...}：
          // 必须在这里适配，否则网关明明起来了也会被记成「启动失败」。
          start: async () => {
            const r = await esp32Host.start()
            return { ok: r?.started === true, already: r?.already === true, error: r?.lastError }
          },
          stop: () => esp32Host.stop(),
        },
      },
    })
    services.attachChannels(channels)

    // ── 路由（按域，注册顺序见 test/host-routes-test.mjs）───────────────────
    registerEsp32GatewayRoutes({ route, json, esp32Host, readToolConfig })
    // 令牌轮换（T11）：写新 token → 重启网关；设备需断电重启才会换 token。
    registerEsp32TokenRoutes({ route, json, store, esp32Host })

    // ── 连接中心：B站/抖音/QQ 真实登录态 + 扫码（lib/connections.js）──────────────
    const connections = createConnections({
      readConfig: readToolConfig,
      credentialsPath,
      wechatBeatPath: WECHAT_BEAT,
      esp32Status: () => esp32Host.status(),
    })
    registerConnectionRoutes({ route, json, readBody, connections })

    registerEsp32ConfigRoutes({
      route, json, readBody, esp32Host, readToolConfig,
      getPipelineHealth: esp32CreatePipeline.getPipelineHealth,
      store,
    })

    registerStatusRoutes({
      route, json, readBody, readToolConfig,
      getSchedStatus: () => SCHED_STATUS,
      wechatBeatPath: WECHAT_BEAT,
      napcatDir: () => qqConn.resolveNapcatDir(),
      credentialsPath, connections, execNode, feiyuMjs: FEIYU_MJS,
    })

    registerSettingsRoutes({
      route, json, readBody, configPath, store,
      stopLoops: () => { services.stopWebRoam(); services.stopFreeRoam('all') },
      // esp32 网关在构造时缓存配置；publicHost/port 变更后必须重建才会生效
      esp32Host,
    })

    registerMediaRoutes({
      route, json, readBody, readCfgFile,
      nodeExe: NODE_EXE, dshHome: DSH_HOME, feiyuMjs: FEIYU_MJS, pluginRoot: PLUGIN_ROOT,
      execNode, listVoices,
    })

    registerMemoryRoutes({ route, json, readBody, readCfgFile })

    registerVoiceRoutes({
      route, json, readBody, readCfgFile,
      nodeExe: NODE_EXE, dshHome: DSH_HOME, feiyuMjs: FEIYU_MJS, pluginRoot: PLUGIN_ROOT,
      execNode, listVoices,
    })

    registerPlatformRoutes({
      route, json, readBody, channels,
      svc: services.svcSnapshot,
      svcOps: services,
      napcatLaunchers: services.napcatLaunchers,
      readToolConfig,
    })

    // ── 医生（T05）：待处理清单 + 一键修复 ───────────────────────────────────
    // 探针只翻译已有结果（config-store / channels.status / esp32Host.status /
    // 落盘体检报告），不重新实现探测；修复必须重探验证。
    // doctorCtx 用函数传：探针运行时才取依赖，注册时它们可能还没就绪。
    const doctorHandle = registerDoctorRoutes({
      route, json, readBody,
      doctorCtx: () => ({
        store,
        channels,
        esp32Host,
        readToolConfig,
        dataDir: dataPath(),
        selftestPassedPath: dataPath('selftest-passed.json'),
        bakAvailable: () => { try { return fs.existsSync(store.bakFile) } catch { return false } },
        platformOn,
        esp32Port: () => Number(esp32Host.status()?.address?.port ?? 0) || null,
        // 开机宽限：通道注册表 12 秒后才第一次对齐，spawn 到端口就绪又要几秒。
        // 这段时间里报「进程没跑」是假警报，会让人一开面板就看见一片红。
        startedAt: MOUNTED_AT,
      }),
    })

    // ── V2 追踪器（先实例化，供 world 互动记录与 SSE 广播使用）──────────────────
    let sseBroadcast = () => {}
    const recallTracer = createRecallTracer({
      onTrace: (tr) => sseBroadcast('recall:trace', {
        traceId: tr.id, platform: tr.platform, hitCount: tr.hits.length, blockedCount: tr.blocked.length, at: tr.at,
      }),
    })

    // ── 活体栖境（Phase 2）：21 情绪动图 / 聚合世界快照 / 互动引擎 / SSE 神经流 ──
    const worldHandle = registerWorldRoutes({
      route, json, readBody, readToolConfig, readCfgFile,
      getSchedStatus: () => SCHED_STATUS,
      connections, services, esp32Host, esp32ChannelLog,
      napcatDir: () => qqConn.resolveNapcatDir(),
      runDoctor: () => doctorHandle.snapshot(),
      recallTracer,
    })
    sseBroadcast = worldHandle.broadcast

    const presets = createPresetManager({ store })

    // ── 全栈升维路由（4 条新路由：设置聚合 / 浏览器语音直听与识别 / 本机 Live2D 桥）──
    registerNextRoutes({
      route, json, readBody, store, listVoices, readToolConfig,
      getSchedStatus: () => SCHED_STATUS,
      wechatBeatPath: WECHAT_BEAT,
      napcatDir: () => qqConn.resolveNapcatDir(),
      connections, services, esp32Host,
      getPipelineHealth: esp32CreatePipeline.getPipelineHealth,
      getSpeechToText,
      runDoctor: () => doctorHandle.snapshot(),
      getPresets: () => presets.list(),
    })

    // ── V2 演进路由（15 条 exact 路由，按 M0 冻结顺序挂载，全部受 loopback 栅栏保护）──
    const outbox = createOutbox({
      deliver: async (item) => {
        if (item.platform === 'wechat' || item.platform === 'douyin') {
          return { ok: true, queued: true, delivered: false }
        }
        if (item.platform === 'qq') {
          if (getConnectorHealthSummary().platforms?.qq?.healthy || String(item.targetId || '').startsWith('qq-group:')) {
            return { ok: true, queued: true, delivered: false }
          }
          const ok = await sendOwnerQQ(item.finalText || item.draftText, { ignoreDryRun: true })
          return { ok, delivered: ok, reason: ok ? undefined : 'qq-send-failed' }
        }
        return { ok: false, delivered: false, reason: `platform-deliver-not-implemented:${item.platform || 'unknown'}` }
      },
      onUpdate: (ev) => sseBroadcast('outbox:updated', ev),
    })
    registerOutboxRoutes({ route, json, readBody, outbox, readCfgFile })

    registerPresetRoutes({ route, json, readBody, presets })

    registerMemoryV2Routes({ route, json, readBody, readCfgFile })

    const handoffBus = createHandoffBus({
      getEsp32Host: () => esp32Host,
      broadcast: sseBroadcast,
      getRecentChat: worldHandle.getRecentChat,
    })
    const ambientSync = createAmbientSync({
      getSnapshot: worldHandle.buildCoreSnapshot,
      getOutboxPending: () => outbox.pendingCount(),
      broadcast: sseBroadcast,
    })
    ambientSync.start()
    registerWorldV2Routes({ route, json, readBody, recallTracer, handoffBus, ambientSync })

    // ── V3 共生体演进路由（9 条 exact 路由，挂载于 V2 之后，保持前 58 条顺序严格不变）──
    const spatialHandoff = createSpatialHandoffManager({
      handoffBus,
      getConfig: readCfgFile,
      broadcast: sseBroadcast,
      sendToDevice: ({ deviceId, emotion, text }) => esp32Host.sendDeviceFeedback?.({ deviceId, emotion, text }),
      onTactileInteract: (ev) => worldHandle.applyTactileInteract?.(ev),
    })
    currentSpatialHandoff = spatialHandoff
    esp32Host.setDeviceSignalHandler?.((ev) => {
      const msg = ev?.message || {}
      if (msg.type === 'tactile') {
        spatialHandoff.handleTactile({ kind: msg.kind, intensity: msg.intensity, deviceId: ev?.deviceId || '' })
      } else if (msg.type === 'presence') {
        void spatialHandoff.reportPresence({
          esp32Signal: msg.signal || 'wake',
          deviceId: ev?.deviceId || '',
          inActiveTurn: Boolean(msg.inActiveTurn),
        })
      }
    })
    registerV3SymbioteRoutes({
      route,
      json,
      readBody,
      readCfgFile,
      broadcast: sseBroadcast,
      spatialHandoff,
    })

    // ── V5 Local Connector Protocol（4 条 exact 路由，复用同一 loopback 信任围栏 + 入站决策分发）──
    const connectorDispatcher = createConnectorDispatcher({
      outbox,
      readCfgFile,
      broadcast: sseBroadcast,
    })
    registerConnectorRoutes(route, {
      json,
      readBody,
      onInbound: (ev) => { void connectorDispatcher.dispatch(ev) },
    })

    const mdnsAdvertiser = createMdnsAdvertiser({
      getPort: () => Number(readCfgFile()?.esp32?.port || 8765),
      logger: esp32Logger,
    })
    mdnsAdvertiser.start()

    /**
     * 闹钟投递（脑注入的 deliver + V3 T12 双级海浪晨间闹钟：ESP32 在线时优先轻柔唤醒，90s 未确认再回落 QQ）。
     */
    async function deliverQqAlarmFallback(payload) {
      const ch = String(payload?.alarm?.channel || payload?.alarms?.[0]?.channel || 'qq-owner')
      if (!/^qq(-owner)?$/i.test(ch)) return { ok: false, reason: 'channel-unsupported:' + ch }
      if (!platformOn(readCfgFile(), 'qq')) return { ok: false, reason: 'platform-off:qq' }
      try {
        const ok = await sendOwnerQQ(String(payload?.text || ''), { ignoreDryRun: true })
        return ok ? { ok: true } : { ok: false, reason: 'send-failed' }
      } catch (e) {
        return { ok: false, reason: String(e?.message ?? e).slice(0, 120) }
      }
    }
    async function deliverAlarm(payload) {
      // 当前 sendDeviceFeedback 无真实 Opus 音频流，ESP32 在线时同步推送屏幕问候，
      // 仍直接执行 QQ 提醒兜底，避免无声闪屏盲等 90 秒误事。
      try {
        const st = esp32Host.status()
        if (st?.running && Array.isArray(st?.devices) && st.devices.length > 0) {
          esp32Host.sendDeviceFeedback?.({
            emotion: 'relaxed',
            text: String(payload?.text || '早安呀，海面亮起来啦，该起床活动一下啦～'),
          })
        }
      } catch (_swErr) { swallow('index:16', _swErr) }
      return deliverQqAlarmFallback(payload)
    }

    // ── 生物钟 ────────────────────────────────────────────────────────────────
    let sched = null
    try {
      fs.mkdirSync(WORK_DIR, { recursive: true })
      sched = startScheduler(ctx, {
        dshHome: DSH_HOME,
        feiyuMjs: FEIYU_MJS,
        cwd: WORK_DIR,
        sessionId: 'feiyu',
        log: (m) => { try { console.log(m) } catch (_swErr) { swallow('index:17', _swErr) } },
        // 脑的心跳（inbox / 闹钟 / 夜间任务 / 任务队列）现在由调度器驱动
        deliverAlarm,
        runCli: NODE_EXE ? makeRunCli({ nodeBin: NODE_EXE, feiyuMjs: FEIYU_MJS }) : undefined,
      })
      SCHED_STATUS = { ok: true, reason: '已启动（每 60 秒 tick）', at: new Date().toISOString() }
    } catch (e) {
      SCHED_STATUS = { ok: false, reason: String(e?.message ?? e).slice(0, 300), at: new Date().toISOString() }
      try { console.warn('[feiyu] 生物钟启动失败：' + e.message) } catch (_swErr) { swallow('index:18', _swErr) }
    }
    services.setSched(sched)

    // ── 常驻服务按需启动（10-24 用户拍板）─────────────────────────────────
    // DSH 开机不再全家桶（QQ 客户端+SoVITS+微信+dm 的 Chrome 一起起，电脑瞬间卡死）：
    // QQ / 微信 / 抖音私信陪聊 全部由面板开关点开才启动。
    // 想恢复"随 DSH 自动启动"：配置里给对应服务加 "startWithDsh": true。
    // 开关即持久：开着的平台随 DSH 启动，看门狗保活；关着的什么都不拉。
    // （旧的 qq/wechat/douyin.dm startWithDsh 已在迁移时并入 platforms.<key>。）
    void channels.reconcileAll()
      .then((all) => {
        const up = Object.values(all).filter((x) => x.running).map((x) => PLATFORM_LABELS[x.key])
        try { console.log('[feiyu] 平台开关：' + (up.length ? up.join('、') + ' 运行中' : '全部关着')) } catch (_swErr) { swallow('index:19', _swErr) }
      })
      .catch((e) => { try { console.warn('[feiyu] 平台自启失败：' + String(e?.message ?? e)) } catch (_swErr) { swallow('index:20', _swErr) } })
    // 完全自由 startWithDsh（10-26）：主人要的是"她一直自己在过日子"，重启后不用再去面板点一遍。
    // 但注意：**不启动任何循环** —— 只把总开关保持开着，让她下次醒来自己挑那一件事
    //（启动就把三条流水线全拉开，正好是主人否掉的"没自主性"）。当前那件事如果还没到点，
    // 下面的 focusTick 会把它拉起来。
    // 读-改-写走 store.update：锁内读到的是盘上最新值，不会把面板刚存的改动覆盖掉。
    let freedomBoot = null
    try {
      store.update((cfg) => {
        // 总开关没开就什么都不做（不改盘、不起循环）。
        const wantsBoot = cfg.freedom?.startWithDsh === true
        if (!wantsBoot) return false
        let dirty = false
        if (cfg.freedom.enabled !== true) { cfg.freedom = { ...(cfg.freedom || {}), enabled: true }; dirty = true }
        // 退出时子开关都被复位了，这里按 focus 记录对齐（没有记录就全关）
        const f = readFocus()
        const keep = f && Number(f.until || 0) > Date.now() && isLoopActivity(f.activity) ? String(f.activity) : ''
        if (syncSwitches(cfg, keep)) dirty = true
        freedomBoot = { keep }
        return dirty ? cfg : false
      })
      if (freedomBoot) {
        // 只把总开关保持开着，不启动任何循环：她下次醒来自己挑那件事。
        try {
          console.log('[feiyu] 完全自由随 DSH 自启：总开关已开，' + (freedomBoot.keep ? '接着' + labelOf(freedomBoot.keep) : '等她自己挑下一件事'))
        } catch (_swErr) { swallow('index:21', _swErr) }
      }
    } catch (e) { try { console.warn('[feiyu] 完全自由自启失败：' + e.message) } catch (_swErr) { swallow('index:22', _swErr) } }

    // 注意：自由刷默认不随 DSH 自动启动 —— 它是"手动点开、DSH 在才刷"的东西，
    // 退出时下面 dispose 会把 freeRoam.enabled 复位成 false，下次打开面板看到的就是真实状态。

    /** DSH 退出时把"按需开关"复位：进程都停了，开关留着"开"就是假状态。
     *  自由刷 + QQ + 微信 + 抖音私信陪聊（除非配置了 startWithDsh:true 要自启，那开关本来就是开的）。 */
    const resetOnExitToggles = () => {
      try {
        // 锁内读-改-写：退出瞬间面板/CLI 也可能正在写，整份覆盖会把刚存的改动冲掉。
        store.update((cfg) => {
          let changed = false
          const turnOff = (get, set) => { if (get() === true) { set(false); changed = true } }
          // 三个常驻循环的开关一律复位成 false（进程都停了，开关留着"开"就是假状态）。
          // 完全自由配了 startWithDsh:true → 只有总开关保持开着；具体哪件事由 feiyu-focus.json 记录，
          // 下次开机由 focusTick 按它拉起（一次仍然只有一件）。
          for (const key of ['douyin', 'bilibili']) {
            turnOff(() => cfg[key]?.freeRoam?.enabled, (v) => { cfg[key].freeRoam.enabled = v })
          }
          turnOff(() => cfg.web?.roam?.enabled, (v) => { cfg.web.roam.enabled = v })
          if (cfg.freedom?.startWithDsh !== true) {
            turnOff(() => cfg.freedom?.enabled, (v) => { cfg.freedom.enabled = v })
          }
          // 平台开关（platforms.*）**不复位**：开关即持久，重启后照样开着。
          // 其它“手动点开、DSH 退出就停”的临时开关才复位。
          return changed ? cfg : false
        })
      } catch (_swErr) { swallow('index:23', _swErr) }
    }

    services.startWatchdogs()

    ctx.effect(() => () => {
      try { resetOnExitToggles() } catch (_swErr) { swallow('index:24', _swErr) }
      try { ambientSync?.stop?.() } catch (_swErr) { swallow('index:25', _swErr) }
      try { mdnsAdvertiser?.stop?.() } catch (_swErr) { swallow('index:26', _swErr) }
      try { void esp32Host.stop().catch(() => {}) } catch (_swErr) { swallow('index:27', _swErr) }
      try { wechatTail.autoStop() } catch (_swErr) { swallow('index:28', _swErr) }
      try { sched?.stop() } catch (_swErr) { swallow('index:29', _swErr) }
      try { spatialHandoff?.dispose?.() } catch (_swErr) { swallow('index:30', _swErr) }
      try { worldHandle?.dispose?.() } catch (_swErr) { swallow('index:31', _swErr) }
      try { services.dispose() } catch (_swErr) { swallow('index:32', _swErr) }
      try { void channels?.dispose?.() } catch (_swErr) { swallow('index:37', _swErr) }
      try { connections.dispose() } catch (_swErr) { swallow('index:33', _swErr) }
      for (const d of disposers) { try { d() } catch (_swErr) { swallow('index:34', _swErr) } }
      try { closeAllStateDbs() } catch (_swErr) { swallow('index:36', _swErr) }
    })

    try {
      console.log(`[feiyu] 已挂载：/dsh-feiyu/api/* · 配置 ${configPath} · 工作目录 ${WORK_DIR}`)
    } catch (_swErr) { swallow('index:35', _swErr) }
  },
}
