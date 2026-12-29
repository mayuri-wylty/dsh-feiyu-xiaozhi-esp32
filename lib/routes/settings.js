// 设置页与配置读写：静态页 / GET 配置（脱敏）/ POST 配置（白名单深合并）/ POST 从备份修复。
//
// 三条注册：`/dsh-feiyu/`（旧书签落地页）在前，`/dsh-feiyu/api/config` 其次，
// `/dsh-feiyu/api/config/repair` 最后；顺序被 test/host-routes-test.mjs 钉死。
//
// 三条铁律：
//   1. GET 一律脱敏：SECRET_PATHS 里的密钥只回 hasKey / tokenSet，不回原值。
//   2. esp32.token 是设备接入凭据，只允许本机生成/手编，**绝不接受面板回写**。
//   3. 坏配置不当成空配置：GET 回 200 {ok:false, code:'E_CONFIG_CORRUPT'} 让面板渲染修复入口，
//      POST 回 409 拒绝写入。宽松读 + 写回 = 清空主人的全部配置（这正是 T04 要堵的坑）。
//
// 读写全部走 lib/config-store.js（严格读、短临界区锁、原子写、写前 .bak），
// 这里不再自己读写文件 —— 以前 lib/index.js 里那份 writeCfgFile 没有锁也没有 .bak。
import fs from 'node:fs'
import path from 'node:path'
import { prepareEsp32Patch } from '../esp32/providers/http.js'
import { resolveEffectiveLlm, sanitizeEffectiveLlm, clearLlmDiscoveryCache } from '../host-llm-discovery.js'
import {
  createConfigStore, maskSecrets, normalizeGuardMode, resolveVoiceModelsDir, GUARD_MODES,
  E_CONFIG_CORRUPT, E_CONFIG_READ, E_CONFIG_LOCK, E_CONFIG_SCHEMA,
} from '../config-store.js'

export { resolveVoiceModelsDir }

/** 音色列表：按可配置目录（config.voice.modelsDir / FEIYU_VOICE_MODELS_DIR / ~/.feiyu-ai/voice-models）扫描 .wav + .txt。 */
export function listVoices(cfg = null) {
  const modelsDir = resolveVoiceModelsDir(cfg)
  const out = []
  try {
    if (!modelsDir || !fs.existsSync(modelsDir)) return out
    for (const name of fs.readdirSync(modelsDir)) {
      const dir = path.join(modelsDir, name)
      let files = []
      try { files = fs.readdirSync(dir) } catch { continue }
      const wav = files.find((f) => f.toLowerCase().endsWith('.wav'))
      if (!wav) continue
      const txt = files.find((f) => f.toLowerCase().endsWith('.txt'))
      let promptText = ''
      if (txt) { try { promptText = fs.readFileSync(path.join(dir, txt), 'utf8').trim() } catch {} }
      out.push({
        name,
        ref_audio_path: path.join(dir, wav).replace(/\\/g, '/'),
        prompt_text: promptText,
        has_prompt: !!promptText,
      })
    }
  } catch {}
  return out
}

/** 面板每个控件只发自己那几个字段；浅合并会把同节其它嵌套配置整组冲掉。数组整体替换，对象递归合并。 */
function deepMerge(base, over) {
  const out = { ...(base && typeof base === 'object' && !Array.isArray(base) ? base : {}) }
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = (v && typeof v === 'object' && !Array.isArray(v)) ? deepMerge(out[k], v) : v
  }
  return out
}

/** POST /api/config 允许写的顶层区段（其余键一律忽略，防面板误写迁移标记之类）。 */
const WRITABLE_SECTIONS = [
  'platforms', 'owner', 'identity', 'night', 'quota', 'voice', 'qq', 'wechat', 'douyin',
  'bilibili', 'llm', 'preferences', 'share', 'imageGen', 'vision', 'rvc', 'sing', 'web',
  'personality', 'freedom', 'guard', 'esp32',
]

/**
 * @param {object} d
 * @param {(p:string,h:Function)=>void} d.route
 * @param {(res:any,code:number,obj:any)=>void} d.json
 * @param {(req:any)=>Promise<string>} d.readBody
 * @param {string} d.configPath
 * @param {() => void} d.stopLoops              关掉「完全自由」时收掉所有自主循环
 * @param {object} [d.store]                    可注入（测试 / 宿主共用同一实例）；默认按 configPath 现建
 * @param {object} [d.esp32Host]                ESP32 网关（连接配置变更后重启；测试可省）
 */
export function registerSettingsRoutes({
  route, json, readBody, configPath, stopLoops, store: injectedStore, esp32Host,
}) {
  const store = injectedStore ?? createConfigStore({ configPath })
  const bakAvailable = () => { try { return fs.existsSync(store.bakFile) } catch { return false } }
  const msgOf = (e) => String(e?.message ?? e).slice(0, 300)

  /** 统一错误信封：面板据 code 渲染不同的修复入口，而不是一句「保存失败」。 */
  const fail = (res, e, fallbackStatus = 500) => {
    const code = e?.code
    if (code === E_CONFIG_CORRUPT) {
      json(res, 409, { ok: false, code, error: msgOf(e), configPath: store.configPath, bakAvailable: bakAvailable() })
      return
    }
    if (code === E_CONFIG_LOCK) {
      json(res, 503, { ok: false, code, error: msgOf(e), retryable: true })
      return
    }
    if (code === E_CONFIG_SCHEMA) {
      json(res, 400, { ok: false, code, error: msgOf(e), problems: Array.isArray(e?.problems) ? e.problems : [] })
      return
    }
    json(res, fallbackStatus, { ok: false, error: msgOf(e) })
  }

  // 独立设置页已废弃：设置只在 DSH「设置 → 大肥鱼」里（client.js）。保留路由避免旧书签 404。
  route('/dsh-feiyu/', async (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end('<!doctype html><meta charset="utf-8"><title>大肥鱼</title><body style="font-family:sans-serif;max-width:32em;margin:4em auto"><h3>这个页面已搬家</h3><p>请在 DSH 桌面版的「设置 → 大肥鱼」里配置（含连接中心：B站 cookie、抖音/QQ 扫码）。</p></body>')
  })

  route('/dsh-feiyu/api/config', async (req, res) => {
    if (req.method === 'GET') {
      const snap = store.readLenient()
      if (snap.corrupt) {
        // 200 而不是 500：请求本身成功了，坏的是盘上的配置。
        // 面板据此渲染「从备份恢复 / 重新读取」，而不是静默显示一份空配置。
        json(res, 200, {
          ok: false,
          code: snap.code || E_CONFIG_CORRUPT,
          error: snap.error || '配置文件损坏',
          configPath: store.configPath,
          bakAvailable: bakAvailable(),
        })
        return
      }
      const safeCfg = maskSecrets(snap.cfg)
      const llmDiscovery = sanitizeEffectiveLlm(resolveEffectiveLlm(snap.cfg || {}))
      safeCfg.guard = { ...(safeCfg.guard || {}), mode: normalizeGuardMode(snap.cfg) }
      safeCfg.llmDiscovery = llmDiscovery
      const voiceModelsDir = resolveVoiceModelsDir(snap.cfg)
      const voiceModelsDirExists = (() => { try { return !!voiceModelsDir && fs.existsSync(voiceModelsDir) } catch { return false } })()
      json(res, 200, {
        ok: true,
        config: safeCfg,
        llmDiscovery,
        voices: listVoices(snap.cfg),
        voiceModelsDir,
        voiceModelsDirExists,
        configPath: store.configPath,
      })
      return
    }

    if (req.method === 'POST') {
      const body = JSON.parse(await readBody(req))
      // esp32 段先整理成可深合并的 patch（密钥空串 = 保持不变、丢弃 hasKey/tokenSet/token）
      const patch = body && typeof body === 'object' ? { ...body } : {}
      if (patch.esp32 && typeof patch.esp32 === 'object') patch.esp32 = prepareEsp32Patch(patch.esp32)
      let out
      let esp32ConnChanged = false
      try {
        out = store.update((cfg) => {
          const prevPublicHost = cfg.esp32 && typeof cfg.esp32 === 'object' ? cfg.esp32.publicHost : undefined
          const prevPort = cfg.esp32 && typeof cfg.esp32 === 'object' ? cfg.esp32.port : undefined
          // esp32.token 是设备接入凭据，只允许本机生成/手编，绝不接受面板回写。
          // 锁内读到的是盘上最新值，合并后显式钉回去（prepareEsp32Patch 已经删掉了 patch 里的 token）。
          const prevToken = cfg.esp32 && typeof cfg.esp32 === 'object' ? cfg.esp32.token : undefined
          for (const k of WRITABLE_SECTIONS) {
            if (patch[k] !== undefined && typeof patch[k] === 'object' && patch[k] !== null) {
              cfg[k] = deepMerge(cfg[k] ?? {}, patch[k])
            }
          }
          // 外发总闸三态与旧 dryRun 双向同步
          if (patch.guard && typeof patch.guard === 'object') {
            cfg.guard = cfg.guard && typeof cfg.guard === 'object' ? cfg.guard : {}
            if (typeof patch.guard.mode === 'string' && GUARD_MODES.includes(patch.guard.mode)) {
              cfg.guard.mode = patch.guard.mode
              cfg.guard.dryRun = patch.guard.mode === 'dryRun'
            } else if (typeof patch.guard.dryRun === 'boolean' && patch.guard.mode === undefined) {
              cfg.guard.mode = patch.guard.dryRun ? 'dryRun' : 'live'
            }
          }
          // 安全总闸切回「演练」时，若本次未显式改抖音静默开关，联动将抖音也收为静默，杜绝“假总闸”
          if ((patch.guard?.dryRun === true || patch.guard?.mode === 'dryRun') && patch.douyin?.watch?.silent === undefined) {
            cfg.douyin = deepMerge(cfg.douyin ?? {}, { watch: { silent: true } })
          }
          if (cfg.esp32 && typeof cfg.esp32 === 'object') {
            if (typeof prevToken === 'string' && prevToken) cfg.esp32.token = prevToken
            else delete cfg.esp32.token
            // 网关在构造时缓存 esp32；publicHost/port 变了必须重启，否则向导保存后测的还是旧地址
            if (cfg.esp32.publicHost !== prevPublicHost || cfg.esp32.port !== prevPort) esp32ConnChanged = true
          }
        })
      } catch (e) {
        fail(res, e)   // 坏配置 → 409；校验不过 → 400；抢不到锁 → 503
        return
      }
      // 「完全自由」不是"三条流水线全开"（10-26 主人纠正）：总开关只负责"按时摇她起来"，
      // 具体做什么由 `feiyu focus <活动> --min N` 定，focusTick 只放行那**一件**事。
      // 这里只负责：关掉完全自由就把所有循环收干净。
      if (patch.freedom && patch.freedom.enabled === false) {
        try { stopLoops() } catch {}
      }
      // 保存成功就算成功；重启失败只记日志，让医生去报「网关没在跑」。
      if (esp32ConnChanged && esp32Host && typeof esp32Host.restart === 'function') {
        try { await esp32Host.restart() } catch (e) {
          try { console.warn('[feiyu] esp32 配置变更后重启网关失败：' + msgOf(e)) } catch {}
        }
      }
      clearLlmDiscoveryCache()
      json(res, 200, { ok: true, changed: out.changed })
      return
    }

    json(res, 405, { ok: false })
  })

  // 从 .bak 恢复：面板的「一键修复」入口。坏文件留档 .corrupt.<ts>，.bak 本身保留。
  route('/dsh-feiyu/api/config/repair', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    try {
      store.repairFromBackup()
      clearLlmDiscoveryCache()
      json(res, 200, { ok: true, configPath: store.configPath })
    } catch (e) {
      const code = e?.code
      // 没有备份 / 备份也坏 = 前置条件不满足，不是服务器故障
      if (code === E_CONFIG_READ || code === E_CONFIG_CORRUPT) {
        json(res, 409, { ok: false, code, error: msgOf(e), configPath: store.configPath })
        return
      }
      fail(res, e)
    }
  })
}
