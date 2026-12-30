// 运行状态与凭据：/status（只读）、/cookie（写 B站凭据，永不回显）、/selftest（体检）。
//
// 三条按此顺序注册，注册顺序被 test/host-routes-test.mjs 钉死。
// /selftest 会 spawn 一个最长 90 秒的子进程 —— 它是唯一一个「点了要等」的路由。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { dataPath, nightStatePath, configPath } from '../../runtime/lib/paths.mjs'

/**
 * @param {object} d
 * @param {(p:string,h:Function)=>void} d.route
 * @param {(res:any,code:number,obj:any)=>void} d.json
 * @param {(req:any)=>Promise<string>} d.readBody
 * @param {() => object} d.readToolConfig  合并默认值后的配置
 * @param {() => object} d.getSchedStatus  生物钟状态（闭包取值：注册时它还没启动）
 * @param {string} d.wechatBeatPath
 * @param {() => string} d.napcatDir
 * @param {string} d.credentialsPath
 * @param {{noteBiliWrite:Function}} d.connections
 * @param {(args:any[],opts:any,cb:Function)=>any} d.execNode
 * @param {string} d.feiyuMjs
 */
export function registerStatusRoutes({
  route, json, readBody, readToolConfig, getSchedStatus, wechatBeatPath, napcatDir,
  credentialsPath, connections, execNode, feiyuMjs,
}) {
  // ── 状态（只读）：生物钟 / 额度 / 情绪 / 干跑 ─────────────────────────────
  route('/dsh-feiyu/api/status', async (req, res) => {
    const cfg = readToolConfig()
    const readJson = (p, f) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return f } }
    const quota = readJson(dataPath('quota.json'), { log: [] })
    const today = new Date().toLocaleDateString('sv-SE')
    const todays = (quota.log ?? []).filter(x => new Date(x.at).toLocaleDateString('sv-SE') === today)
    const mood = readJson(dataPath('mood.json'), { value: 62, hunger: 0 })
    // 通道健康：QQ 真正的网关是 NapCat（8080 只是中转壳），微信看心跳文件 —— 这两个才是"服务在跑却没回复"的关键
    let qqChannel = null
    // 直接探 NapCat 端口，别再绕 qq-server 的健康接口：中间壳可能起了、也可能被代理拦，
    // 判断「能不能收发」唯一可靠的是 NapCat 本身有没有在监听。
    try {
      const napcatCfg = String((readToolConfig().qq?.napcat_http) || 'http://127.0.0.1:3000')
      const napcatUrl = napcatCfg.replace(/\/+$/, '')
      let port = 3000
      try { port = Number(new URL(napcatUrl).port) || 3000 } catch {}
      const open = await new Promise((resolve) => {
        const sock = net.connect({ host: '127.0.0.1', port })
        const finish = (v) => { try { sock.destroy() } catch {}; resolve(v) }
        sock.setTimeout(1200)
        sock.once('connect', () => finish(true))
        sock.once('error', () => finish(false))
        sock.once('timeout', () => finish(false))
      })
      qqChannel = { napcat: { ok: open, online: open, url: napcatUrl, checkedAt: Date.now() } }
    } catch { qqChannel = { napcat: { ok: false, online: false, checkedAt: Date.now() } } }
    let wxBeat = null
    try { wxBeat = JSON.parse(fs.readFileSync(wechatBeatPath, 'utf8')) } catch {}
    // RVC 唱歌音色（说话音色是 GPT-SoVITS 那套，唱歌走 RVC 换声——两套东西，面板分别显示）
    let rvcVoice = ''
    try { rvcVoice = String(JSON.parse(fs.readFileSync(path.join(os.homedir(), '.feiyu-ai', 'rvc-voice.json'), 'utf8')).current || '') } catch {}
    // NapCat 起了但在等扫码登录时，3000 是关的 —— 这不是故障，要看二维码
    let napcatQr = null
    try {
      const qrPath = path.join(napcatDir(), 'cache', 'qrcode.png')
      const st = fs.statSync(qrPath)
      const age = Date.now() - st.mtimeMs
      if (age < 15 * 60_000) napcatQr = { path: qrPath, ageSec: Math.round(age / 1000) }
    } catch {}
    json(res, 200, {
      ok: true,
      today,
      scheduler: getSchedStatus(),
      plan: readJson(nightStatePath, null),
      sharesToday: todays.filter(x => x.share).length,
      sharesMax: cfg.quota?.shareDaily ?? 3,
      commentsToday: todays.length,
      mood: { value: Math.round(Number(mood.value) || 0), hunger: Math.round(Number(mood.hunger) || 0) },
      dryRun: !!cfg.guard?.dryRun,
      selftestPassed: fs.existsSync(dataPath('selftest-passed.json')),
      ownerSet: !!(cfg.owner?.mid && cfg.owner?.name),
      qqChannel,
      wxBeat,
      napcatQr,
      rvcVoice,
      configPath,
    })
  })

  // ── 凭据写入（只写不回显；清洗 + nav 实时验证 —— bili-whale 的实战清洗逻辑）─────
  route('/dsh-feiyu/api/cookie', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const b = JSON.parse(await readBody(req) || '{}')
    // 自动清洗三种最常见的粘错：带前缀 / 整条 cookie / 带引号分号
    const pick = (raw, key) => {
      let v = String(raw ?? '').trim()
      const m = v.match(new RegExp('(?:^|;)\\s*' + key + '=([^;]+)', 'i'))
      if (m) return m[1].trim()
      v = v.replace(new RegExp('^' + key + '\\s*=', 'i'), '')
      v = v.replace(/^["'\s]+|["';\s]+$/g, '')
      return v
    }
    const sessdata = pick(b.sessdata, 'SESSDATA')
    const bili_jct = pick(b.bili_jct, 'bili_jct')
    const buvid3 = pick(b.buvid3, 'buvid3')
    const problems = []
    if (!sessdata) problems.push('SESSDATA 空着（HttpOnly，document.cookie 读不到 —— 必须 F12 → Application → Cookies 手动复制）')
    else if (sessdata.length < 20) problems.push(`SESSDATA 太短（${sessdata.length}）——大概只复制到一半`)
    if (!bili_jct) problems.push('bili_jct 空着')
    else if (!/^[0-9a-fA-F]{32}$/.test(bili_jct)) problems.push(`bili_jct 格式可疑（${bili_jct.length} 位，应为 32 位十六进制）`)
    if (problems.length) {
      json(res, 400, { ok: false, error: '凭据有问题，没写入：\n  · ' + problems.join('\n  · ') })
      return
    }
    fs.mkdirSync(path.dirname(credentialsPath), { recursive: true })
    fs.writeFileSync(credentialsPath, JSON.stringify({ sessdata, bili_jct, buvid3 }, null, 2) + '\n')
    try { fs.chmodSync(credentialsPath, 0o600) } catch {}
    // 写完立刻问一次 nav，确认登录态
    let who = null, navMsg = ''
    try {
      const navRes = await fetch('https://api.bilibili.com/x/web-interface/nav', {
        headers: { 'user-agent': 'Mozilla/5.0', referer: 'https://www.bilibili.com/', cookie: `SESSDATA=${sessdata}; bili_jct=${bili_jct}; buvid3=${buvid3}` },
      })
      const navJson = await navRes.json().catch(() => ({}))
      if (navJson?.data?.isLogin && navJson.data.mid) who = { mid: String(navJson.data.mid), name: String(navJson.data.uname ?? '') }
      else navMsg = navJson?.message ?? ''
    } catch (e) { navMsg = String(e?.message ?? e).slice(0, 120) }
    try { connections.noteBiliWrite(who) } catch {}
    json(res, 200, {
      ok: true,
      self: who,
      detail: who ? `已写入 ✓ 当前登录：${who.name}（mid ${who.mid}）`
        : '已写入，但 B站 不认这个 cookie ✗ —— 最常见：SESSDATA 复制截断 / 来自别的浏览器' + (navMsg ? `（nav：${navMsg}）` : ''),
    })
  })

  // ── 体检：spawn 真 node 跑 selftest --json ─────────────────────────────────
  route('/dsh-feiyu/api/selftest', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    execNode([feiyuMjs, 'selftest', '--json'], { timeout: 90_000, windowsHide: true }, (err, stdout, stderr) => {
      try {
        const parsed = JSON.parse(String(stdout || '{}'))
        json(res, 200, { ...parsed, scheduler: getSchedStatus(), nodeError: err ? String(err.message).slice(0, 200) : null, stderr: String(stderr ?? '').slice(0, 300) })
      } catch {
        json(res, 200, { ok: false, error: String(stderr || err?.message || 'selftest 跑失败').slice(0, 300), items: [], scheduler: getSchedStatus() })
      }
    })
  })
}
