// 设置页与配置读写：静态页 / GET 配置（脱敏）/ POST 配置（白名单深合并）。
//
// 两条注册：`/dsh-feiyu/`（旧书签落地页）在前，`/dsh-feiyu/api/config` 在后，
// 顺序被 test/host-routes-test.mjs 钉死。
//
// 两条铁律：
//   1. GET 一律脱敏：llm / imageGen / vision 的 api_key 只回 hasKey，不回原值。
//   2. esp32.token 是设备接入凭据，只允许本机生成/手编，**绝不接受面板回写**。
import fs from 'node:fs'
import path from 'node:path'
import { maskConfigForGet, prepareEsp32Patch } from '../esp32/providers/http.js'

// ⚠️ 硬编码本机路径，属安装性债务（计划 §6 要清掉）；搬到这里是为了让 /config 与
// /voice-test 共用同一份音色清单，不再各扫各的。
const VOICE_MODELS_DIR = 'D:/AI_Code/小智机器人/GPT-SoVITS/models'

/** 音色列表：扫 VOICE_MODELS_DIR 里同时有 .wav（参考音频）和 .txt（参考文本）的目录。 */
export function listVoices() {
  const out = []
  try {
    for (const name of fs.readdirSync(VOICE_MODELS_DIR)) {
      const dir = path.join(VOICE_MODELS_DIR, name)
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

/**
 * @param {object} d
 * @param {(p:string,h:Function)=>void} d.route
 * @param {(res:any,code:number,obj:any)=>void} d.json
 * @param {(req:any)=>Promise<string>} d.readBody
 * @param {() => object} d.readCfgFile          宽松读（GET 用：坏配置退化成 {}，至少能渲染）
 * @param {() => object} d.readCfgFileStrict    严格读（POST 用：读不出来就拒绝写入）
 * @param {(cfg:object)=>void} d.writeCfgFile   原子写
 * @param {string} d.configPath
 * @param {() => void} d.stopLoops              关掉「完全自由」时收掉所有自主循环
 */
export function registerSettingsRoutes({
  route, json, readBody, readCfgFile, readCfgFileStrict, writeCfgFile, configPath, stopLoops,
}) {
  // 独立设置页已废弃：设置只在 DSH「设置 → 大肥鱼」里（client.js）。保留路由避免旧书签 404。
  route('/dsh-feiyu/', async (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end('<!doctype html><meta charset="utf-8"><title>大肥鱼</title><body style="font-family:sans-serif;max-width:32em;margin:4em auto"><h3>这个页面已搬家</h3><p>请在 DSH 桌面版的「设置 → 大肥鱼」里配置（含连接中心：B站 cookie、抖音/QQ 扫码）。</p></body>')
  })

  // 配置：GET 读（api_key 脱敏）/ POST 写（白名单字段合并）
  route('/dsh-feiyu/api/config', async (req, res) => {
    if (req.method === 'GET') {
      const cfg = readCfgFile()
      const safe = JSON.parse(JSON.stringify(cfg))
      // 三处密钥都得脱敏：以前只删 llm.api_key，imageGen / vision 的 key 明文随 GET /config 进了浏览器
      for (const sec of ['llm', 'imageGen', 'vision']) {
        if (safe[sec]) { safe[sec].hasKey = !!safe[sec].api_key; delete safe[sec].api_key }
      }
      json(res, 200, { ok: true, config: maskConfigForGet(safe), voices: listVoices(), configPath })
      return
    }
    if (req.method === 'POST') {
      const body = JSON.parse(await readBody(req))
      // 严格读：坏 JSON / 读盘失败就报错、绝不写盘（宽松读会得到 {}，合并后写回会清空整份配置含 esp32.token）
      let cfg
      try { cfg = readCfgFileStrict() } catch (e) {
        json(res, 500, { ok: false, error: '配置文件读取/解析失败，已拒绝写入：' + String(e?.message || e).slice(0, 200) })
        return
      }
      // 深合并：面板每个控件只发自己那几个字段，浅合并会把同节其它嵌套配置整组冲掉
      // （实测：proactive 的 activeHours、freeRoam 的 maxVideos 都被冲过）。数组整体替换，对象递归合并。
      const deepMerge = (base, over) => {
        const out = { ...(base && typeof base === 'object' && !Array.isArray(base) ? base : {}) }
        for (const [k, v] of Object.entries(over || {})) {
          out[k] = (v && typeof v === 'object' && !Array.isArray(v)) ? deepMerge(out[k], v) : v
        }
        return out
      }
      if (body.esp32 && typeof body.esp32 === 'object') body.esp32 = prepareEsp32Patch(body.esp32)
      for (const k of ['platforms', 'owner', 'identity', 'night', 'quota', 'voice', 'qq', 'wechat', 'douyin', 'bilibili', 'llm', 'preferences', 'share', 'imageGen', 'vision', 'rvc', 'sing', 'web', 'personality', 'freedom', 'guard', 'esp32']) {
        if (body[k] !== undefined && typeof body[k] === 'object' && body[k] !== null) {
          cfg[k] = deepMerge(cfg[k] ?? {}, body[k])
        }
      }
      // esp32.token 是设备接入凭据，只允许本机生成/手编，绝不接受面板回写
      // （面板只读展示"已配置/未配置"，回写等于把凭据暴露在 HTTP 请求体里）。
      if (cfg.esp32 && typeof cfg.esp32 === 'object') {
        let prevToken
        try { prevToken = readCfgFileStrict()?.esp32?.token } catch (e) {
          json(res, 500, { ok: false, error: '配置文件读取/解析失败，已拒绝写入：' + String(e?.message || e).slice(0, 200) })
          return
        }
        if (typeof prevToken === 'string' && prevToken) cfg.esp32.token = prevToken
        else delete cfg.esp32.token
      }
      // 「完全自由」不是"三条流水线全开"（10-26 主人纠正）：
      // 她要的是**高权限 + 自主** —— 什么时候、干什么，由她自己挑；
      // 活人也不会一边刷抖音一边刷B站一边上网，那不像活人，像三个机器人。
      // 所以总开关只负责"按时摇她起来"，具体做什么由 `feiyu focus <活动> --min N` 定，
      // focusTick 只放行那**一件**事。这里不再连带点亮三个子循环。
      writeCfgFile(cfg)
      // 关掉完全自由就把所有循环收干净（这个语义没变）
      if (body.freedom && body.freedom.enabled === false) {
        try { stopLoops() } catch {}
      }
      json(res, 200, { ok: true })
      return
    }
    json(res, 405, { ok: false })
  })
}
