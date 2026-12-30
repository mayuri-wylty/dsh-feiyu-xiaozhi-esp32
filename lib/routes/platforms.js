// 平台开关与服务控制：/platforms（开关唯一入口）与 /services（进程快照 + 单服务起停）。
//
// 面板切开关只发 /platforms：先写盘、再动进程，写盘失败进程一动不动。
// /services 保留给老面板/老脚本，语义是「针对某个进程做 start/stop/restart」。
import fs from 'node:fs'
import path from 'node:path'
import { spawn, execFile } from 'node:child_process'

function runSchtasksAsync(args, timeout = 8000) {
  return new Promise((resolve) => {
    execFile('schtasks.exe', args, { encoding: 'utf8', windowsHide: true, timeout }, (err, stdout, stderr) => {
      const status = err ? (typeof err.code === 'number' ? err.code : 1) : 0
      resolve({ status, stdout: String(stdout || ''), stderr: String(stderr || '') })
    })
  })
}
import { PLATFORM_LABELS } from '../../runtime/lib/platforms.mjs'
import { writeFocus } from '../../runtime/lib/focus.mjs'

/**
 * @param {object} d
 * @param {(p:string,h:Function)=>void} d.route
 * @param {(res:any,code:number,obj:any)=>void} d.json
 * @param {(req:any)=>Promise<string>} d.readBody
 * @param {{set:Function, status:Function}} d.channels
 * @param {() => object} d.svc                    svcSnapshot()
 * @param {() => object} d.svcOps                 进程起停函数集合（见 lib/services.js 返回值）
 * @param {() => ({launcher:string, helper:string})} d.napcatLaunchers
 * @param {() => object} d.readToolConfig
 */
export function registerPlatformRoutes({
  route, json, readBody, channels, svc, svcOps, napcatLaunchers, readToolConfig,
}) {
  // ── 平台开关（契约 §2）──────────────────────────────────────────────
  route('/dsh-feiyu/api/platforms', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    let body
    try { body = JSON.parse(await readBody(req) || '{}') }
    catch { json(res, 400, { ok: false, code: 'E_BAD_REQUEST', error: '请求体不是合法 JSON' }); return }
    const r = await channels.set(String(body.key || ''), body.on)
    if (!r.ok) {
      const status = r.code === 'E_UNKNOWN_PLATFORM' || r.code === 'E_BAD_REQUEST' ? 400 : 500
      json(res, status, { ok: false, code: r.code || 'E_INTERNAL', error: r.error || '开关切换失败' })
      return
    }
    const errors = []
    if (r.result?.error) errors.push(`${PLATFORM_LABELS[r.key]}：${r.result.error}`)
    // platforms 平铺布尔值（面板直接覆盖 cfg.platforms）；运行态看 services
    const platforms = {}
    for (const [key, st] of Object.entries(channels.status())) platforms[key] = st.enabled
    json(res, 200, { ok: true, platforms, services: svc(), errors })
  })

  route('/dsh-feiyu/api/services', async (req, res) => {
    if (req.method === 'GET') { json(res, 200, { ok: true, services: svc() }); return }
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const body = JSON.parse((await readBody(req)) || '{}')
    const target = String(body.target || 'all')
    const action = String(body.action || 'restart')
    const errors = []
    const run = async (fn, label) => { const r = await fn(); if (r && !r.ok && r.error) errors.push(`${label}：${r.error}`); return r }
    // 平台级目标：与 POST /platforms 等价（老面板/老脚本还在用这一条）
    if (target === 'esp32' || target === 'bilibili') {
      const r = await channels.set(target, action !== 'stop')
      if (!r.ok) errors.push(`${PLATFORM_LABELS[target]}：${r.error}`)
      json(res, 200, { ok: errors.length === 0, services: svc(), errors })
      return
    }
    if (target === 'qq' || target === 'all') {
      if (action === 'stop' || action === 'restart') await run(svcOps.stopQQ, 'QQ')
      if (action === 'start' || action === 'restart') {
        await new Promise((r) => setTimeout(r, 400))
        await run(svcOps.startQQ, 'QQ')
      }
    }
    if (target === 'napcat') {
      // QQ 真正的网关是 NapCat（D:/NapCat），它必须管理员权限注入 QQ。
      // install：弹一次 UAC，注册成"登录即启动 + 最高权限"的计划任务，以后不再需要授权。
      // start  ：直接跑那个计划任务（不需要再弹 UAC）。
      const nc = napcatLaunchers()
      const bat = String(body.launcher || nc.launcher)
      const act = String(body.action || 'install')
      const taskName = String(body.task || 'DSH-Feiyu-NapCat')

      if (act === 'start') {
        const r = await runSchtasksAsync(['/Run', '/TN', taskName], 8000)
        const bad = r.status !== 0
        json(res, 200, {
          ok: !bad,
          services: svc(),
          errors: bad ? ['启动计划任务失败：' + String(r.stderr || r.stdout || '').trim()] : [],
          note: bad ? '' : '已启动 QQ 网关（计划任务 ' + taskName + '）',
        })
        return
      }

      // 用自提权 bat：它先注册计划任务（登录自启 + 最高权限），失败就直接把 NapCat 拉起来。
      const helper = String(body.helper || nc.helper)
      if (!fs.existsSync(bat)) {
        json(res, 200, { ok: false, services: svc(), errors: ['没找到 QQ 网关启动器：' + bat] })
        return
      }
      if (!fs.existsSync(helper)) {
        json(res, 200, { ok: false, services: svc(), errors: ['缺少自提权脚本：' + helper] })
        return
      }
      // 让 NapCat 用快速登录：账号是「机器人自己的 QQ 号」（NapCat 登录态），不是 owner.qq。
      // 从 NapCat 配置文件 napcat_<QQ>.json 自动探测，其次用显式 qq.account。
      try {
        let acc = ''
        const configDir = path.join(path.dirname(bat), 'config')
        const m = fs.readdirSync(configDir).find(f => /^napcat_(\d+)\.json$/.test(f))
        if (m) acc = m.match(/^napcat_(\d+)\.json$/)[1]
        if (!acc) acc = String((readToolConfig().qq?.account) || '').trim()
        if (acc) fs.writeFileSync(path.join(path.dirname(bat), 'qq-account.txt'), acc + '\n')
      } catch {}
      try {
        spawn('powershell.exe', ['-NoProfile', '-Command',
          `Start-Process -FilePath '${helper}' -WorkingDirectory '${path.dirname(helper)}' -ArgumentList 'elevated' -Verb RunAs`],
        { windowsHide: true, stdio: 'ignore', detached: true }).unref()
        json(res, 200, {
          ok: true,
          services: svc(),
          errors: [],
          note: '已请求管理员权限：UAC 弹窗点「是」后会自动注册开机自启并启动 QQ，之后再也不用授权。',
        })
      } catch (e) {
        json(res, 200, { ok: false, services: svc(), errors: ['拉起 QQ 网关失败：' + e.message] })
      }
      return
    }
    if (target === 'wechat' || target === 'all') {
      if (action === 'stop' || action === 'restart') await run(svcOps.stopWechat, '微信')
      if (action === 'start' || action === 'restart') await run(svcOps.startWechat, '微信')
    }
    if (target === 'douyin-dm' || target === 'all') {
      if (action === 'stop' || action === 'restart') await run(svcOps.stopDouyinDm, '抖音私信陪聊')
      if (action === 'start' || action === 'restart') await run(svcOps.startDouyinDm, '抖音私信陪聊')
    }
    // 手动开/关也要服从"一次只做一件事"，否则面板刚点开就被 focusTick 让位掉：
    //   手动 start  = "就让她现在做这个" → 顺手把 focus 改成它（别的活动随之让位）
    //   手动 stop   = "这件别做了"     → focus 记成收工，免得 60 秒后又被她/自愈拉起
    if (target === 'free-roam') {
      const plat = String(body.platform || 'douyin') === 'bilibili' ? 'bilibili' : 'douyin'
      if (action === 'stop' || action === 'restart') await run(() => svcOps.stopFreeRoam(String(body.platform || '')), '自由刷')
      if (action === 'start' || action === 'restart') await run(() => svcOps.startFreeRoam(String(body.platform || 'douyin')), '自由刷')
      try {
        if (action === 'start') writeFocus(plat, 0, '面板手动开始')
        else writeFocus('off', 0, '面板手动停掉')
      } catch {}
    }
    if (target === 'web-roam') {
      if (action === 'stop' || action === 'restart') await run(svcOps.stopWebRoam, '自由上网')
      if (action === 'start' || action === 'restart') await run(svcOps.startWebRoam, '自由上网')
      try {
        if (action === 'start') writeFocus('web', 0, '面板手动开始')
        else writeFocus('off', 0, '面板手动停掉')
      } catch {}
    }
    json(res, 200, { ok: errors.length === 0, services: svc(), errors })
  })
}
