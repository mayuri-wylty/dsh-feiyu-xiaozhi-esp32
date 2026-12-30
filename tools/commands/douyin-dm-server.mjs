// douyin-dm-server —— 抖音私信陪聊薄入口（N41 瘦身：决策逻辑归位 core/brain/douyin-decision.mjs）。
// 仅保留 /health 服务、RPA 轮询调度与委托调用 core 决策层。
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolveDouyinScript } from '../../lib/adapter-paths.js'
import { config } from '../../core/lib/config.mjs'
import { PLATFORM_LABELS, platformOn } from '../../core/lib/platforms.mjs'
import { startBriefRefresher } from '../../core/lib/ledger.mjs'
import { dataPath } from '../../core/lib/paths.mjs'
import {
  DOUYIN_DM_CHAT_ID,
  decideDouyinDmReply,
  recordDouyinSent,
} from '../../core/brain/douyin-decision.mjs'

const WM_FILE = dataPath('douyin-dm-watermark.json')
const LOG = dataPath('douyin-dm.log')
const execFileAsync = promisify(execFile)

function arg(argv, name, d) { const i = argv.indexOf(name); return i >= 0 ? (argv[i + 1] ?? d) : d }
function jsonOf(out) { const m = String(out).match(/\{[\s\S]*\}/); if (!m) return null; try { return JSON.parse(m[0]) } catch { return null } }
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return d } }
const writeJson = (f, v) => { try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)) } catch {} }
const log = (...a) => {
  const m = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')
  try { console.log(m) } catch {}
  try { fs.appendFileSync(LOG, `${new Date().toISOString()} ${m}\n`) } catch {}
}
const norm = (s) => String(s || '').replace(/\s+/g, '').slice(0, 60)

async function runPy(args, cfg) {
  const cmd = [resolveDouyinScript(cfg), ...args, '--cookie', cfg.douyin?.cookie || dataPath('douyin-cookies.json')]
  const { stdout } = await execFileAsync(cfg.douyin?.python || 'D:/social-auto-upload/.venv/Scripts/python.exe', cmd,
    { encoding: 'utf8', timeout: 180000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 })
  return stdout
}

function errTail(e) {
  const clean = (s) => String(s || '').split(/\r?\n/).filter((l) => !/DeprecationWarning|CVEs are not issued|In addition, the behavior|trace-deprecation/.test(l)).join('\n').trim()
  return ([clean(e?.stdout), clean(e?.stderr)].filter(Boolean).join(' | ') || String(e?.message || e || '')).slice(-600)
}

export async function run(argv = []) {
  const cfg = config()
  if (!platformOn(cfg, 'douyin')) {
    console.error(`平台开关关着：${PLATFORM_LABELS.douyin}`)
    process.exit(3)
  }
  if (cfg.ledger?.enabled !== false) startBriefRefresher(10, (m) => console.log('[feiyu] ' + m))
  const ownerName = String(cfg.douyin?.owner?.name || '').trim()
  const secUid = String(cfg.douyin?.owner?.sec_uid || '').trim()
  if (!secUid) { log('[douyin-dm] 未配置 douyin.owner.sec_uid，无法陪聊'); process.exit(1) }
  const ownerKey = ownerName || 'owner'
  const pollSec = Number(cfg.douyin?.dm?.pollSec || 300)
  const dry = cfg.douyin?.dryRun !== false
  const silent = cfg.douyin?.watch?.silent === true || cfg.douyin?.dm?.headless === true

  let seeded = fs.existsSync(WM_FILE)
  let handled = readJson(WM_FILE, { handled: [] }).handled || []
  const dryHandled = new Set()
  const commitHandled = (key) => {
    handled.push(key)
    if (handled.length > 200) handled = handled.slice(-200)
    writeJson(WM_FILE, { handled })
  }
  let failStreak = 0, ticking = false, lastTickAt = 0

  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(req.url === '/health'
      ? { ok: true, owner: ownerName, dry, pollSec, handled: handled.length, failStreak, ticking, lastTickAt }
      : { ok: true }))
  })
  const port = Number(arg(argv, '--port', cfg.douyin?.dm?.port || 8095))
  server.on('error', (e) => {
    if (e?.code === 'EADDRINUSE') { log(`[douyin-dm] 端口 ${port} 已被占用，本实例退出`); process.exit(0) }
    log('[douyin-dm] 服务错误：' + (e?.message ?? e))
  })
  server.listen(port, '127.0.0.1', () => log(`[douyin-dm] 监听 http://127.0.0.1:${port}/health · 每 ${pollSec}s 轮询 · dry=${dry}`))

  async function enrichMedia(pick) {
    let text = String(pick.text || '').trim()
    const { visionOn, describeFrames } = await import('../../core/lib/vision.mjs')
    if (pick.img && !text && visionOn()) {
      const dl = path.join(dataPath('douyin-img'), `dm-${Date.now()}.jpg`)
      fs.mkdirSync(path.dirname(dl), { recursive: true })
      const exe = fs.existsSync('C:/Windows/System32/curl.exe') ? 'C:/Windows/System32/curl.exe' : 'curl'
      await execFileAsync(exe, ['-sS', '-L', '-m', '30', '-A', 'Mozilla/5.0', '-o', dl, pick.img], { timeout: 35000, windowsHide: true })
      if (fs.existsSync(dl) && fs.statSync(dl).size > 2000) {
        const desc = await describeFrames([dl], { query: '这是抖音私信里对方发来的图片，一两句话描述内容。' })
        text = desc ? `【图片：${desc.slice(0, 120)}】` : '【发来一张图片，我没看清】'
      }
      try { fs.rmSync(dl, { force: true }) } catch {}
    }
    if ((pick.shot || /\[分享/.test(pick.text)) && visionOn()) {
      let gotVideo = false
      try {
        const dir = dataPath('douyin-card', String(Date.now()))
        fs.mkdirSync(dir, { recursive: true })
        const c = jsonOf(await runPy(['card-open', '--sec-uid', secUid, '--name', ownerName, '--out', dir, '--n', '4', '--expect', String(pick.text || '')], cfg))
        if (c?.frames?.length) {
          const desc = await describeFrames(c.frames, { query: '这是主人分享给你的抖音视频抽帧，用2~3句话总结画面与文字。' })
          if (desc?.trim()) {
            text += `\n【主人分享的${c.isNote ? '图文' : '视频'}：${c.desc || '（无文案）'}】\n【你看过之后的印象：${desc.trim().slice(0, 320)}】`
            gotVideo = true
          }
        }
      } catch (e) { log('[douyin-dm] card-open 失败：' + String(e).slice(0, 120)) }
      if (!gotVideo && pick.shot && fs.existsSync(pick.shot)) {
        const desc = await describeFrames([pick.shot], { query: '读取抖音分享卡片的标题和画面内容。' })
        if (desc?.trim()) text += `\n【主人分享的视频卡片：${desc.trim().slice(0, 260)}】`
      }
    }
    return text || '【发来一条消息】'
  }

  async function tick() {
    if (ticking) return
    ticking = true
    lastTickAt = Date.now()
    try {
      const readArgs = ['dm-read', '--sec-uid', secUid, '--name', ownerName, '--n', '20', ...(silent ? ['--headless'] : [])]
      const data = jsonOf(await runPy(readArgs, cfg))
      const inbound = (data?.messages || []).filter((m) => m.dir === 'in')
        .map((m) => ({ text: String(m.text || '').trim(), img: String(m.img || ''), shot: String(m.shot || ''), fresh: m.fresh === true }))
        .filter((m) => m.text || m.img || m.shot)
      if (!inbound.length) { failStreak = 0; return }
      if (!seeded) {
        seeded = true
        for (const m of inbound) { const k = norm(m.text || m.img); if (k && !handled.includes(k)) handled.push(k) }
        writeJson(WM_FILE, { handled })
        return
      }
      const pendOf = (arr) => arr.filter((m) => { const k = norm(m.text || m.img || m.shot); return k && !handled.includes(k) })
      const pick = pendOf(inbound.filter((m) => m.fresh))[0] || pendOf(inbound)[0] || null
      if (!pick) { failStreak = 0; return }
      const key = norm(String(pick.text || '').trim() || pick.img || pick.shot)
      if (!key || handled.includes(key) || (dry && dryHandled.has(key))) { failStreak = 0; return }

      const text = await enrichMedia(pick)
      const decided = await decideDouyinDmReply({ text, ownerKey, turnsToday: handled.length, chatId: DOUYIN_DM_CHAT_ID, log })
      if (decided.skip) { commitHandled(key); return }
      if (dry) {
        log(`[douyin-dm] 【干跑 ✓】本要回复：${decided.reply.slice(0, 50)}`)
        dryHandled.add(key); failStreak = 0; return
      }
      const sendArgs = ['dm-send', '--sec-uid', secUid, '--name', ownerName, '--message', decided.reply, '--go', ...(silent ? ['--headless'] : ['--cdp'])]
      await runPy(sendArgs, cfg)
      recordDouyinSent({ reply: decided.reply, ownerKey, chatId: DOUYIN_DM_CHAT_ID, ownerCfg: config().owner, log })
      commitHandled(key); failStreak = 0
    } catch (e) {
      failStreak += 1
      log(`[douyin-dm] tick 失败（${failStreak}）：${errTail(e)}`)
    } finally { ticking = false }
  }

  setInterval(tick, pollSec * 1000)
  tick()
}

if (process.argv[1] && process.argv[1].endsWith('douyin-dm-server.mjs')) {
  await run(process.argv.slice(2))
}
