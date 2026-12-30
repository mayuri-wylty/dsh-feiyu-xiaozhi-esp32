// 常驻服务生命周期：QQ / 微信 / 抖音私信 / 自由刷 / 自由上网 / SoVITS / NapCat 网关。
//
// 这一块以前整个长在 lib/index.js 的 apply() 里，和路由、通道注册表互相闭包引用。
// 拆出来时保留同一份执行顺序：createServiceManager() → createChannelRegistry() →
// attachChannels() → setSched() → startWatchdogs()。
// 「一次只做一件事」的 focusTick 与平台看门狗也在这里，因为它们操作的就是这些进程。
import fs from 'node:fs'
import { swallow } from '../core/infra/swallow.js'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import net from 'node:net'
import { spawn, execFile } from 'node:child_process'

/** 异步执行系统命令（永不阻塞主事件循环 / ESP32 实时语音 / SSE）。 */
function execCmdAsync(cmd, args, { timeout = 5000 } = {}) {
  return new Promise((resolve) => {
    try {
      execFile(cmd, args, { encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
        const status = err ? (typeof err.code === 'number' ? err.code : 1) : 0
        resolve({ status, stdout: String(stdout || ''), stderr: String(stderr || ''), err })
      })
    } catch (err) {
      resolve({ status: 1, stdout: '', stderr: String(err?.message || err), err })
    }
  })
}
import { nodeEnv } from './node-runtime.js'
import { buildConnectorEnv } from './connector-manifest.js'
import { platformOn, PLATFORM_LABELS } from '../core/lib/platforms.mjs'
import { readFocus, writeFocus, isLoopActivity, labelOf, syncSwitches } from '../core/lib/focus.mjs'

const GATEWAY_TASK = 'DSH-Feiyu-NapCat'

/**
 * @param {object} d
 * @param {() => object} d.readCfgFile        宽松读
 * @param {() => object} d.readToolConfig     合并默认值后的配置
 * @param {(cfg:object)=>void} d.writeCfgFile
 * @param {{update:Function}} [d.store]  配置存储（读-改-写走锁；缺省时退回 readCfgFile/writeCfgFile）
 * @param {string|null} d.nodeExe
 * @param {string} d.dshHome
 * @param {string} d.feiyuMjs
 * @param {string} d.wechatLockPath
 * @param {() => string} d.napcatDir
 * @param {() => ({status: Function})} d.getEsp32Host
 */
export function createServiceManager({
  readCfgFile, readToolConfig, writeCfgFile, store, nodeExe, dshHome, feiyuMjs,
  wechatLockPath, napcatDir, getEsp32Host,
  connectorManifests = [], connectorUrl = '', connectorToken = '', connectorTokenFile = '', dataDir = '',
}) {
  const manifestByPlatform = new Map(connectorManifests.map((m) => [m.platform, m]))
  const connEnv = (platform, baseEnv) => buildConnectorEnv(manifestByPlatform.get(platform), {
    connectorUrl: connectorUrl || undefined,
    connectorToken: connectorToken || undefined,
    tokenFile: connectorTokenFile || undefined,
    dataDir: dataDir || undefined,
    baseEnv,
  })
  // 读-改-写：有 store 就走它的短临界区锁；没有（老调用方/测试）就退回原来的读写对。
  const updateCfg = store && typeof store.update === 'function'
    ? (fn) => store.update(fn)
    : (fn) => { const c = readCfgFile(); if (fn(c)) writeCfgFile(c) }

  const WECHAT_LOCK = wechatLockPath
  const DSH_HOME = dshHome
  const NODE_EXE = nodeExe
  const FEIYU_MJS = feiyuMjs

  let qqProc = null
  let wechatProc = null
  let douyinDmProc = null
  let freeRoamDouyinProc = null
  let freeRoamBiliProc = null
  let webRoamProc = null
  let sovitsProc = null
  let disposed = false

  // 后装配的依赖（channels 要等五个通道都注册完；sched 要等生物钟启动）
  let channels = null
  let sched = null
  const attachChannels = (ch) => { channels = ch }
  const setSched = (s) => { sched = s }

  /** 按 qq.napcat_dir 推导启动器：NapCatOld 用 start-napcat-standalone.bat（存在才用），否则回落旧注入版。 */
  function napcatLaunchers() {
    const dir = napcatDir()
    const base = path.basename(dir.replace(/[\\/]+$/, '')).toLowerCase() === 'napcat' ? path.dirname(dir) : dir
    const standalone = path.join(base, 'start-napcat-standalone.bat')
    if (fs.existsSync(standalone)) return { launcher: standalone, helper: standalone }
    const legacy = path.join(base, 'launcher-user.bat')
    if (fs.existsSync(legacy)) return { launcher: legacy, helper: path.join(base, 'start-qq-gateway.bat') }
    return { launcher: 'D:/NapCat/launcher-user.bat', helper: 'D:/NapCat/start-qq-gateway.bat' }
  }

  const procAlive = (p) => !!p && p.exitCode === null && p.signalCode === null
  // 异步按 PID 杀整棵进程树（不阻塞主事件循环；权限不够/超时返回 false）
  const killPidTree = async (pid) => {
    if (!(Number(pid) > 0)) return false
    const r = await execCmdAsync('taskkill.exe', ['/T', '/F', '/PID', String(pid)], { timeout: 5000 })
    return r.status === 0
  }
  // NODE_EXE 是 launcher，会再 spawn 一个真 node；只 kill launcher 会让子进程变孤儿继续占端口。
  const killTree = (proc) => {
    if (!proc) return
    try { proc.kill() } catch (_swErr) { swallow('services:1', _swErr) }
    void killPidTree(proc.pid)
  }
  const procInfo = (p) => ({ running: procAlive(p), pid: (p && p.pid) || null })
  // 按 pid 清残留进程前，先用 tasklist 核对进程名：pid 会被系统复用，盲杀会误伤别的程序
  async function killPidIfImage(pid, imageRe, what) {
    const tl = await execCmdAsync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { timeout: 5000 })
    if (!imageRe.test(String(tl.stdout || ''))) return
    if (await killPidTree(pid)) { try { console.log(`[feiyu] 清掉${what} pid=${pid}`) } catch (_swErr) { swallow('services:2', _swErr) } }
  }

  // 端口上残留的旧实例（上次 DSH 没杀干净 / 手动起的 / 崩溃后留的僵尸）必须先清掉：
  // 否则新实例绑不上端口 → 静默退出 → 面板显示"开了"但其实没跑（10-25 抖音私信就是这个现象）。
  // 只杀 node.exe，绝不误伤同端口的第三方服务。
  async function killPortListeners(port, tag = '') {
    try {
      const r = await execCmdAsync('netstat', ['-ano', '-p', 'tcp'], { timeout: 5000 })
      const re = new RegExp(`:${port}\\s+.*LISTENING`, 'i')
      const pids = new Set()
      for (const line of String(r.stdout || '').split('\n')) {
        if (!re.test(line)) continue
        const m = line.trim().match(/(\d+)\s*$/)
        if (m) pids.add(m[1])
      }
      await Promise.all([...pids].map((pid) => killPidIfImage(pid, /node\.exe/i, `占用 ${port} 的旧${tag}实例`)))
    } catch (_swErr) { swallow('services:3', _swErr) }
  }
  // 看门狗用：端口上有没有活着的 /health（有就什么都不做，别去抢别人的进程）
  function portHealthy(port) {
    return new Promise((resolve) => {
      try {
        const req = http.get({ host: '127.0.0.1', port: Number(port), path: '/health', timeout: 2500 }, (r) => {
          let b = ''
          r.on('data', (d) => { b += d })
          r.on('end', () => resolve(r.statusCode === 200))
        })
        req.on('timeout', () => { req.destroy(); resolve(false) })
        req.on('error', () => resolve(false))
      } catch { resolve(false) }
    })
  }

  // 异步启动去重锁与代际号：避免连点并发误杀，以及 start 等待期间 stop/dispose 后又被延迟拉起
  const startInFlight = new Map()
  const startGen = { qq: 0, wechat: 0, douyinDm: 0 }
  let qqGatewayTimer = null
  let qqSovitsTimer = null
  let sovitsBootTimer = null
  const clearQqTimers = () => {
    if (qqGatewayTimer) { clearTimeout(qqGatewayTimer); qqGatewayTimer = null }
    if (qqSovitsTimer) { clearTimeout(qqSovitsTimer); qqSovitsTimer = null }
  }
  function dedupeStart(key, fn) {
    const pending = startInFlight.get(key)
    if (pending) return pending
    const p = Promise.resolve().then(fn).finally(() => {
      if (startInFlight.get(key) === p) startInFlight.delete(key)
    })
    startInFlight.set(key, p)
    return p
  }

  function startQQ() {
    return dedupeStart('qq', async () => {
      const gen = startGen.qq
      const cfg = readCfgFile()
      // 平台开关是唯一权威：`qq.enabled` 已在迁移时并入 platforms.qq，不再读也不再强写
      if (!platformOn(cfg, 'qq')) return { ok: false, error: 'QQ 平台开关是关的' }
      if (procAlive(qqProc)) return { ok: true, already: true, pid: qqProc.pid }
      if (!NODE_EXE) return { ok: false, error: globalThis.__feiyuNodeError || '未找到 node 运行时' }
      const port = String(cfg.qq?.port || 8080)
      await killPortListeners(port, ' QQ ')
      if (disposed || gen !== startGen.qq || !platformOn(readCfgFile(), 'qq')) return { ok: false, error: disposed ? '插件已卸载' : 'QQ 已停止' }
      if (procAlive(qqProc)) return { ok: true, already: true, pid: qqProc.pid }
      const child = spawn(NODE_EXE, [FEIYU_MJS, 'qq-server', port], { env: connEnv('qq', nodeEnv(DSH_HOME)), windowsHide: true, stdio: 'ignore' })
      child.on('exit', (code) => { qqProc = null; try { console.log(`[feiyu] qq-server 退出 code=${code}`) } catch (_swErr) { swallow('services:4', _swErr) } })
      qqProc = child
      // QQ 开了才拉全家：网关(NapCat) +2.5s、语音(SoVITS) +6s —— 错开启动高峰，别瞬间挤爆电脑
      clearQqTimers()
      qqGatewayTimer = setTimeout(() => { qqGatewayTimer = null; if (!disposed && gen === startGen.qq && platformOn(readCfgFile(), 'qq')) void ensureGateway() }, 2500)
      qqSovitsTimer = setTimeout(() => { qqSovitsTimer = null; if (!disposed && gen === startGen.qq && platformOn(readCfgFile(), 'qq')) { try { void ensureSovits() } catch (_swErr) { swallow('services:5', _swErr) } } }, 6000)
      return { ok: true, pid: child.pid }
    })
  }
  function stopQQ() {
    startGen.qq += 1
    clearQqTimers()
    if (qqProc) { killTree(qqProc); qqProc = null }
    // 开关关 = QQ 全家收摊：网关（NapCat/QQ 客户端 ~500MB）+ 语音（SoVITS ~450MB）一起停，
    // 不然"关了开关"内存一点没省
    try { void stopGateway() } catch (_swErr) { swallow('services:6', _swErr) }
    try { killTree(sovitsProc) } catch (_swErr) { swallow('services:7', _swErr) }
    return { ok: true }
  }
  function startWechat() {
    return dedupeStart('wechat', async () => {
      const gen = startGen.wechat
      const cfg = readCfgFile()
      if (!platformOn(cfg, 'wechat')) return { ok: false, error: '微信平台开关是关的' }
      if (procAlive(wechatProc)) return { ok: true, already: true, pid: wechatProc.pid }
      const wx = cfg.wechat ?? {}
      const wxScript = wx.script || manifestByPlatform.get('wechat')?.entryPath || ''
      if (!wx.python || !wxScript) return { ok: false, error: '配置里缺 wechat.python / wechat.script' }
      await killStaleWechat(wxScript)
      if (disposed || gen !== startGen.wechat || !platformOn(readCfgFile(), 'wechat')) return { ok: false, error: disposed ? '插件已卸载' : '微信已停止' }
      if (procAlive(wechatProc)) return { ok: true, already: true, pid: wechatProc.pid }
      const child = spawn(wx.python, [wxScript], { env: connEnv('wechat', process.env), windowsHide: true, stdio: 'ignore' })
      // spawn 失败（python 路径写错/被删）是异步 'error' 事件：没有监听器会变成
      // 未捕获异常，把整个 DSH 宿主炸掉。这里收掉并如实记录。
      child.on('error', (e) => {
        wechatProc = null
        try { console.log('[feiyu] 微信机器人启动失败：' + String(e?.message ?? e)) } catch (_swErr) { swallow('services:8', _swErr) }
      })
      child.on('exit', (code) => { wechatProc = null; try { console.log(`[feiyu] 微信机器人退出 code=${code}`) } catch (_swErr) { swallow('services:9', _swErr) } })
      wechatProc = child
      return { ok: true, pid: child.pid }
    })
  }
  // 上次 DSH 留下 / 手动起的机器人不在 wechatProc 里，却占着单实例互斥量，新实例一起来就退出
  // （切微信号后机器人还绑在旧号上就是这么来的）。启动、停止时都按锁文件里的 pid 把它找回来清掉。
  async function killStaleWechat(script) {
    let pid
    try { pid = parseInt(await fs.promises.readFile(WECHAT_LOCK, 'utf8'), 10) } catch { return }
    if (!(pid > 0)) return
    // 锁文件从不删除，pid 可能早被系统分给了别的 python（比如 SoVITS），而且机器人卡住时心跳也不刷新，
    // 所以不看心跳，直接核对进程命令行：必须是在跑机器人脚本的那个进程才杀。先探活，进程不在就省掉 PowerShell。
    try { process.kill(pid, 0) } catch (e) { if (e.code === 'ESRCH') return }
    const name = path.basename(String(script || '')) || 'wechat_bot.py'
    const q = await execCmdAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CommandLine`],
    { timeout: 8000 })
    if (!String(q.stdout || '').toLowerCase().includes(name.toLowerCase())) return
    if (await killPidTree(pid)) { try { console.log(`[feiyu] 清掉残留的旧微信机器人 pid=${pid}`) } catch (_swErr) { swallow('services:10', _swErr) } }
  }
  function stopWechat() {
    startGen.wechat += 1
    if (wechatProc) { killTree(wechatProc); wechatProc = null }
    void killStaleWechat(readCfgFile().wechat?.script)
    return { ok: true }
  }
  function startDouyinDm() {
    return dedupeStart('douyinDm', async () => {
      const gen = startGen.douyinDm
      const cfg = readCfgFile()
      if (!platformOn(cfg, 'douyin')) return { ok: false, error: '抖音平台开关是关的' }
      // douyin.dm.enabled 是抖音内部的子功能开关（私信陪聊），保留；
      // 它关着就不拉进程——但这不是“拉起失败”，不该让看门狗反复重试
      // 用合并默认值的 readToolConfig 判断：没配置文件时原始值是 undefined，不能当成"开"
      if (readToolConfig().douyin?.dm?.enabled !== true) return { ok: true, already: true, skipped: 'dm-disabled' }
      if (procAlive(douyinDmProc)) return { ok: true, already: true, pid: douyinDmProc.pid }
      if (!NODE_EXE) return { ok: false, error: globalThis.__feiyuNodeError || '未找到 node 运行时' }
      const port = String(cfg.douyin?.dm?.port || 8095)
      await killPortListeners(port, '抖音私信')
      if (disposed || gen !== startGen.douyinDm || !platformOn(readCfgFile(), 'douyin')) return { ok: false, error: disposed ? '插件已卸载' : '抖音私信已停止' }
      if (procAlive(douyinDmProc)) return { ok: true, already: true, pid: douyinDmProc.pid }
      // 端口上已经有一个活着的实例（比如手动起的、或上次 DSH 没杀干净）→ 上面已经清掉，
      // 这里只记一笔，避免"看起来开了其实没跑"
      const child = spawn(NODE_EXE, [FEIYU_MJS, 'douyin-dm-server', '--port', port], { env: connEnv('douyin', nodeEnv(DSH_HOME)), windowsHide: true, stdio: 'ignore' })
      child.on('exit', () => { douyinDmProc = null; try { console.log('[feiyu] 抖音私信陪聊退出') } catch (_swErr) { swallow('services:11', _swErr) } })
      douyinDmProc = child
      return { ok: true, pid: child.pid }
    })
  }
  function stopDouyinDm() {
    startGen.douyinDm += 1
    if (douyinDmProc) { killTree(douyinDmProc); douyinDmProc = null }
    return { ok: true }
  }
  // 自由刷（抖音/B站 各一个进程，可同时跑：抖音用无头 Chrome、B站纯 API，互不抢资源）
  function startFreeRoam(platform) {
    const cfg = readCfgFile()
    const isDouyin = platform === 'douyin'
    const key = isDouyin ? 'douyin' : 'bilibili'
    if (!platformOn(cfg, key)) return { ok: false, error: PLATFORM_LABELS[key] + ' 平台开关是关的' }
    const fr = isDouyin ? cfg.douyin?.freeRoam : cfg.bilibili?.freeRoam
    const cur = isDouyin ? freeRoamDouyinProc : freeRoamBiliProc
    if (fr?.enabled === false) return { ok: false, error: `${platform} 自由刷开关（freeRoam.enabled）是关的` }
    if (procAlive(cur)) return { ok: true, already: true, pid: cur.pid }
    if (!NODE_EXE) return { ok: false, error: globalThis.__feiyuNodeError || '未找到 node 运行时' }
    const cmd = isDouyin ? 'watch' : 'bili-watch'
    const child = spawn(NODE_EXE, [FEIYU_MJS, cmd, '--free'], { env: nodeEnv(DSH_HOME), windowsHide: true, stdio: 'ignore' })
    child.on('exit', () => {
      if (isDouyin) freeRoamDouyinProc = null; else freeRoamBiliProc = null
      try { console.log(`[feiyu] ${platform} 自由刷退出`) } catch (_swErr) { swallow('services:12', _swErr) }
    })
    if (isDouyin) freeRoamDouyinProc = child; else freeRoamBiliProc = child
    return { ok: true, pid: child.pid }
  }
  function stopFreeRoam(platform) {
    // 不带 platform 或 'all' = 全停（dispose 用）；否则只停对应平台（面板开关各管各的）
    if (!platform || platform === 'all') {
      killTree(freeRoamDouyinProc); killTree(freeRoamBiliProc)
      freeRoamDouyinProc = freeRoamBiliProc = null
    } else if (platform === 'douyin') {
      killTree(freeRoamDouyinProc); freeRoamDouyinProc = null
    } else {
      killTree(freeRoamBiliProc); freeRoamBiliProc = null
    }
    return { ok: true }
  }
  // 自由上网（web --free 常驻）：她在全网瞎溜达/玩/学习/自我升级 —— 跟自由刷同款开关哲学
  function startWebRoam() {
    const cfg = readCfgFile()
    if (cfg.web?.roam?.enabled === false) return { ok: false, error: '自由上网开关（web.roam.enabled）是关的' }
    if (procAlive(webRoamProc)) return { ok: true, already: true, pid: webRoamProc.pid }
    if (!NODE_EXE) return { ok: false, error: globalThis.__feiyuNodeError || '未找到 node 运行时' }
    const child = spawn(NODE_EXE, [FEIYU_MJS, 'web', 'roam'], { env: nodeEnv(DSH_HOME), windowsHide: true, stdio: 'ignore' })
    child.on('exit', () => { webRoamProc = null; try { console.log('[feiyu] 自由上网退出') } catch (_swErr) { swallow('services:13', _swErr) } })
    webRoamProc = child
    return { ok: true, pid: child.pid }
  }
  function stopWebRoam() {
    killTree(webRoamProc); webRoamProc = null
    return { ok: true }
  }
  // 「一次只做一件事」（10-26 主人纠正：三个循环全开 = 没了自主性，也不像活人）
  //
  // 模型：完全自由只管"按时摇她起来"；起来之后她**自己挑一件**，写在 ~/.dsh/feiyu-focus.json
  // （`feiyu focus web --min 25`）。这个 tick 只放行她挑的那一件，其余一律停掉；
  // 到点自动收工 → 什么都不跑 → 下次醒了再挑。歇着（rest）也照样收干净。
  // 没有 focus 记录时不干预 —— 面板手动开的那一套还是手动说了算。
  const focusTick = () => {
    try {
      const cfg = readCfgFile()
      if (cfg.freedom?.enabled !== true) return
      const f = readFocus()
      if (!f) return
      const now = Date.now()
      const until = Number(f.until || 0)
      const activity = String(f.activity || '')

      // 到点收工：停干净 + 记成"自由时间"，下次醒了她再挑
      if (until && until <= now) {
        let stopped = false
        if (procAlive(webRoamProc)) { stopWebRoam(); stopped = true }
        if (procAlive(freeRoamBiliProc) || procAlive(freeRoamDouyinProc)) { stopFreeRoam('all'); stopped = true }
        // 读-改-写走锁（T04）：与面板保存并发时不丢更新
        try { updateCfg((cfg2) => (syncSwitches(cfg2, '') ? cfg2 : false)) } catch (_swErr) { swallow('services:14', _swErr) }
        writeFocus('', 0, '到点收工')
        try { console.log('[feiyu] 完全自由：' + (isLoopActivity(activity) ? labelOf(activity) + ' 到点' : '空闲时段结束') + '，已收工' + (stopped ? '（循环已停）' : '')) } catch (_swErr) { swallow('services:15', _swErr) }
        return
      }

      const want = isLoopActivity(activity) ? activity : null
      // 1) 不是她挑的那件 → 停
      if (want !== 'web' && procAlive(webRoamProc)) { stopWebRoam(); try { console.log('[feiyu] 让位：先停下自由上网（一次只做一件事）') } catch (_swErr) { swallow('services:16', _swErr) } }
      if (want !== 'bilibili' && procAlive(freeRoamBiliProc)) { stopFreeRoam('bilibili'); try { console.log('[feiyu] 让位：先停下自由刷B站（一次只做一件事）') } catch (_swErr) { swallow('services:17', _swErr) } }
      if (want !== 'douyin' && procAlive(freeRoamDouyinProc)) { stopFreeRoam('douyin'); try { console.log('[feiyu] 让位：先停下自由刷抖音（一次只做一件事）') } catch (_swErr) { swallow('services:18', _swErr) } }
      // 2) 开关跟"当下这件事"对齐（面板看到的就是真的）
      try { updateCfg((cfg2) => (syncSwitches(cfg2, want || '') ? cfg2 : false)) } catch (_swErr) { swallow('services:19', _swErr) }
      // 3) 她挑的那件没在跑 → 拉起（崩了也自愈）
      if (want === 'web' && !procAlive(webRoamProc) && startWebRoam().ok) { try { console.log('[feiyu] 开始自由上网（她自己挑的）') } catch (_swErr) { swallow('services:20', _swErr) } }
      if (want === 'bilibili' && !procAlive(freeRoamBiliProc) && startFreeRoam('bilibili').ok) { try { console.log('[feiyu] 开始刷B站（她自己挑的）') } catch (_swErr) { swallow('services:21', _swErr) } }
      if (want === 'douyin' && !procAlive(freeRoamDouyinProc) && startFreeRoam('douyin').ok) { try { console.log('[feiyu] 开始刷抖音（她自己挑的）') } catch (_swErr) { swallow('services:22', _swErr) } }
    } catch (_swErr) { swallow('services:23', _swErr) }
  }
  focusTick()
  const webRoamHeal = setInterval(focusTick, 60_000)

  // 服务看门狗（11-30）：按平台开关对齐——开着的必须活着，关着的必须停。
  // 3 分钟退避、端口探活不抢别人的实例，这些都在 lib/channels.js 里（以前散在这一段）。
  // 句柄必须留着：插件卸载/热重载时 disposer 要清掉，否则旧闭包会把刚停掉的进程又拉起来。
  const channelsTick = () => { if (!disposed && channels) void channels.reconcileAll().catch(() => {}) }
  let channelsWatchdog = null
  let channelsBootTimer = null
  const startWatchdogs = () => {
    channelsWatchdog = setInterval(channelsTick, 60_000)
    channelsBootTimer = setTimeout(channelsTick, 12_000)
  }

  const svcSnapshot = () => ({
    qq: procInfo(qqProc), wechat: procInfo(wechatProc), douyinDm: procInfo(douyinDmProc),
    freeRoamDouyin: procInfo(freeRoamDouyinProc), freeRoamBili: procInfo(freeRoamBiliProc),
    webRoam: procInfo(webRoamProc),
    freeRoam: procInfo(freeRoamDouyinProc) || procInfo(freeRoamBiliProc),
    // ESP32 没有独立进程：它是这个进程里的网关，跑没跑看面板状态
    esp32: { running: !!getEsp32Host().status().running, pid: null, enabled: platformOn(readCfgFile(), 'esp32') },
  })

  // ── QQ 网关（NapCat）：跟随 QQ 服务按需拉起 ─────────────────────────────
  // QQ 是 Electron 客户端，常驻要 400~700MB。10-24 起不再随 DSH 启动全家桶 ——
  // QQ 开关打开时才拉（startQQ 里调），QQ 开关关着就别动它。
  const portOpen = (port, timeout = 800) => new Promise((resolve) => {
    let done = false
    const finish = (v) => { if (done) return; done = true; try { sock.destroy() } catch (_swErr) { swallow('services:24', _swErr) } resolve(v) }
    const sock = net.connect({ host: '127.0.0.1', port })
    sock.setTimeout(timeout)
    sock.once('connect', () => finish(true))
    sock.once('error', () => finish(false))
    sock.once('timeout', () => finish(false))
  })

  const ensureGateway = async () => {
    try {
      if (await portOpen(3000)) return                    // 已经有人拉起来了，别开第二个
      const r = await execCmdAsync('schtasks.exe', ['/Run', '/TN', GATEWAY_TASK], { timeout: 5000 })
      if (r && r.status === 0) console.log('[feiyu] QQ 网关已拉起（计划任务 ' + GATEWAY_TASK + '，QQ 登录约需 3-4 分钟）')
    } catch { /* 没装过任务就算了，面板上会提示 */ }
  }

  /** 语音服务（GPT-SoVITS）随 DSH 起停：有声音开关、服务挂了，等于没声音。 */
  const SOVITS_LOCK = path.join(os.homedir(), '.feiyu-ai', 'sovits.lock')
  const startSovits = () => {
    const cfg2 = readToolConfig()
    if (cfg2.qq?.voice_enabled === false || cfg2.voice?.autoStartSovits === false) return
    if (sovitsProc && procAlive(sovitsProc)) return
    const cmd = cfg2.voice?.sovitsCmd || process.env.FEIYU_SOVITS_PYTHON || ''
    const script = cfg2.voice?.sovitsScript || process.env.FEIYU_SOVITS_SCRIPT || ''
    if (!cmd || !script || !fs.existsSync(cmd) || !fs.existsSync(script)) return
    const child = spawn(cmd, [script, '-a', '127.0.0.1', '-p', '9880'],
      { cwd: path.dirname(script), windowsHide: true, stdio: 'ignore' })
    child.on('exit', () => { sovitsProc = null })
    sovitsProc = child
    try { console.log('[feiyu] 已拉起 GPT-SoVITS 语音服务（9880）') } catch (_swErr) { swallow('services:25', _swErr) }
  }
  const ensureSovits = async () => {
    try {
      if (await portOpen(9880, 800)) { try { fs.unlinkSync(SOVITS_LOCK) } catch (_swErr) { swallow('services:26', _swErr) }; return }
      // 模型加载约 90s：窗口内别重复 spawn 第二个实例
      try { const st = fs.statSync(SOVITS_LOCK); if (Date.now() - st.mtimeMs < 150_000) return } catch (_swErr) { swallow('services:27', _swErr) }
      try { fs.mkdirSync(path.dirname(SOVITS_LOCK), { recursive: true }); fs.writeFileSync(SOVITS_LOCK, String(Date.now())) } catch (_swErr) { swallow('services:28', _swErr) }
      startSovits()
    } catch (_swErr) { swallow('services:29', _swErr) }
  }
  // 语音服务只在 QQ 活着（或显式 startWithDsh）时才自动拉/探活 ——
  // QQ 都没开，450MB 的 SoVITS 就别白占了
  // 音色服务属于 QQ 平台：QQ 开关开着就保活（开关即持久），关了就不白占 450MB
  const sovitsWanted = () => platformOn(readCfgFile(), 'qq')
  sovitsBootTimer = setTimeout(() => { sovitsBootTimer = null; if (!disposed && sovitsWanted()) ensureSovits() }, 6000)
  const sovitsTimer = setInterval(() => { if (sovitsWanted()) ensureSovits() }, 60_000)

  /** DSH 退出时收掉网关：先结束计划任务，再兜底关 QQ（它就是 NapCat 的宿主）。 */
  const stopGateway = async () => {
    try {
      const qqCfg = readToolConfig().qq ?? {}
      if (qqCfg.stopWithDsh === false) return
      const tasks = [execCmdAsync('schtasks.exe', ['/End', '/TN', GATEWAY_TASK], { timeout: 8000 })]
      if (qqCfg.killQqOnExit !== false) {
        tasks.push(execCmdAsync('taskkill.exe', ['/F', '/T', '/IM', 'QQ.exe'], { timeout: 8000 }))
        tasks.push(execCmdAsync('taskkill.exe', ['/F', '/T', '/IM', 'NapCatWinBootMain.exe'], { timeout: 8000 }))
      }
      await Promise.allSettled(tasks)
    } catch (_swErr) { swallow('services:30', _swErr) }
  }

  /** 插件卸载：收掉所有进程与定时器。 */
  const dispose = () => {
    disposed = true
    startGen.qq += 1; startGen.wechat += 1; startGen.douyinDm += 1
    try { clearQqTimers() } catch (_swErr) { swallow('services:43', _swErr) }
    try { if (sovitsBootTimer) { clearTimeout(sovitsBootTimer); sovitsBootTimer = null } } catch (_swErr) { swallow('services:44', _swErr) }
    try { clearInterval(channelsWatchdog) } catch (_swErr) { swallow('services:31', _swErr) }
    try { clearTimeout(channelsBootTimer) } catch (_swErr) { swallow('services:32', _swErr) }
    try { clearInterval(webRoamHeal) } catch (_swErr) { swallow('services:33', _swErr) }
    try { clearInterval(sovitsTimer) } catch (_swErr) { swallow('services:34', _swErr) }
    try { stopGateway() } catch (_swErr) { swallow('services:35', _swErr) }
    try { killTree(sovitsProc) } catch (_swErr) { swallow('services:36', _swErr) }
    try { killTree(qqProc) } catch (_swErr) { swallow('services:37', _swErr) }
    try { killTree(wechatProc) } catch (_swErr) { swallow('services:38', _swErr) }
    try { killTree(douyinDmProc) } catch (_swErr) { swallow('services:39', _swErr) }
    try { killTree(freeRoamDouyinProc) } catch (_swErr) { swallow('services:40', _swErr) }
    try { killTree(freeRoamBiliProc) } catch (_swErr) { swallow('services:41', _swErr) }
    try { killTree(webRoamProc) } catch (_swErr) { swallow('services:42', _swErr) }
  }

  return {
    attachChannels, setSched, startWatchdogs, svcSnapshot, focusTick, dispose,
    napcatLaunchers, procAlive, portHealthy, killTree,
    isQqRunning: () => procAlive(qqProc),
    isWechatRunning: () => procAlive(wechatProc),
    isDouyinDmRunning: () => procAlive(douyinDmProc),
    startQQ, stopQQ, startWechat, stopWechat, startDouyinDm, stopDouyinDm,
    startFreeRoam, stopFreeRoam, startWebRoam, stopWebRoam,
    ensureGateway, ensureSovits, stopGateway, sovitsWanted,
    getSched: () => sched,
    getChannels: () => channels,
  }
}
