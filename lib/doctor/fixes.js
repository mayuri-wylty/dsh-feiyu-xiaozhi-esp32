// 修复白名单：医生只认这张表里的 id。
//
// 契约（计划 §4）：按 id 白名单 → preconditions() → apply() → **verify() 重跑原探针**。
// 面板只在 verify() 翻转时清掉条目，并显示 verify 的时间戳；绝不采信 apply() 的返回值。
// 所以这里的 apply() 一律不返回"成功"，只返回"做了什么"；成不成由 index.js 重探决定。
//
// 白名单之外的一律 manual：给 label / why，让人自己去做（B站 cookie、NapCat 扫码、
// 设备断电重启、路由器固定 IP 这些都不该由插件代劳）。
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { FIREWALL_RULE_NAME, clearFirewallCache } from './probes/firewall.js'

/**
 * @typedef {object} Fix
 * @property {'auto'|'elevated'|'manual'} kind
 * @property {string} label    面板按钮文案
 * @property {string} why      为什么需要人做 / 做了什么
 * @property {() => {ok:boolean, error?:string}} [preconditions]
 * @property {() => Promise<{ok:boolean, error?:string}>|{ok:boolean, error?:string}} [apply]
 */

const errText = (e) => String(e?.message ?? e ?? '').slice(0, 300)

/**
 * 提权修复：起一个 UAC 进程去注册/启用防火墙规则。
 *
 * 只负责**发起**，不负责判定成功 —— 调用方（index.js）之后会用非提权的
 * Get-NetFirewallRule 重跑防火墙探针，规则没生效就如实回 verified:false。
 * 这与 lib/routes/platforms.js 里 NapCat 的自提权模式一致（Start-Process -Verb RunAs）。
 *
 * @param {{enableOnly:boolean}} opts
 */
function runElevatedFirewall({ enableOnly, port = 0 }) {
  if (process.platform !== 'win32') return { ok: false, error: '防火墙修复只支持 Windows' }
  if (!enableOnly && !(port > 0)) return { ok: false, error: '不知道网关端口，无法建规则' }

  const inner = enableOnly
    ? `Set-NetFirewallRule -DisplayName '${FIREWALL_RULE_NAME}' -Enabled True -ErrorAction Stop`
    : `New-NetFirewallRule -DisplayName '${FIREWALL_RULE_NAME}' -Direction Inbound -Action Allow `
      + `-Protocol TCP -LocalPort ${port} -Profile Private -ErrorAction Stop | Out-Null`

  // 用 -EncodedCommand 免掉多层引号转义（规则名/端口都是我们自己拼的，不含用户输入）
  const encoded = Buffer.from(inner, 'utf16le').toString('base64')
  const args = [
    '-NoProfile', '-Command',
    `Start-Process -FilePath 'powershell.exe' -Verb RunAs -WindowStyle Hidden `
    + `-ArgumentList '-NoProfile','-NonInteractive','-EncodedCommand','${encoded}'`,
  ]
  try {
    spawn('powershell.exe', args, { windowsHide: true, stdio: 'ignore', detached: true }).unref()
    // 30 秒的查询缓存必须清掉，否则 verify 会读到提权前的旧结论
    clearFirewallCache()
    return { ok: true }
  } catch (e) {
    return { ok: false, error: errText(e) }
  }
}

/**
 * @param {object} ctx
 * @param {object} ctx.store
 * @param {object} ctx.channels
 * @param {object} ctx.esp32Host
 * @param {() => boolean} ctx.bakAvailable
 * @returns {Record<string, Fix>}
 */
export function createFixes(ctx) {
  return {
    // ── 配置 ────────────────────────────────────────────────────────────
    'config.corrupt': {
      kind: 'auto',
      label: '从备份恢复配置',
      why: '把 .bak（上一份合法配置）写回，坏文件留档成 .corrupt.<时间戳>；.bak 本身保留。',
      preconditions: () => (ctx.bakAvailable?.()
        ? { ok: true }
        : { ok: false, error: '没有可用的备份（.bak 不存在），只能手工修配置文件' }),
      apply: () => {
        ctx.store.repairFromBackup()
        return { ok: true }
      },
    },

    // ── 通道进程 ────────────────────────────────────────────────────────
    'channel.qq.down': {
      kind: 'auto',
      label: '重启 QQ 通道',
      why: '按平台开关把 QQ 进程拉起来（先清端口上的残留实例）。',
      apply: async () => {
        const r = await ctx.channels.reconcile('qq', { force: true })
        return r?.running ? { ok: true } : { ok: false, error: r?.error || '进程仍未起来' }
      },
    },
    'channel.wechat.down': {
      kind: 'auto',
      label: '重启微信通道',
      why: '按平台开关把微信机器人拉起来。',
      apply: async () => {
        const r = await ctx.channels.reconcile('wechat', { force: true })
        return r?.running ? { ok: true } : { ok: false, error: r?.error || '进程仍未起来' }
      },
    },
    'channel.douyin.down': {
      kind: 'auto',
      label: '重启抖音私信',
      why: '按平台开关把抖音私信陪聊进程拉起来。',
      apply: async () => {
        const r = await ctx.channels.reconcile('douyin', { force: true })
        // dm 子功能关着时 startDouyinDm 返回 skipped：不是失败；探针会跳过它，重探即消失
        return r?.running || r?.skipped ? { ok: true } : { ok: false, error: r?.error || '进程仍未起来' }
      },
    },

    // ── ESP32 ───────────────────────────────────────────────────────────
    'esp32.gateway.down': {
      kind: 'auto',
      label: '重启 ESP32 网关',
      why: '把网关拉到平台开关要求的状态（幂等；设备不用重启）。',
      apply: async () => {
        const r = await ctx.esp32Host.reconcile()
        return r?.running ? { ok: true } : { ok: false, error: '网关仍未监听' }
      },
    },
    'esp32.token.unset': {
      kind: 'auto',
      label: '生成接入令牌',
      why: '重启网关会生成 token 并写回配置；设备之后需要重新配网/断电重启才会用新 token。',
      apply: async () => {
        // 只有重建网关才会走 gateway.start() → ensureToken()；reconcile 在运行中是 no-op
        const r = await ctx.esp32Host.restart()
        return r?.running ? { ok: true } : { ok: false, error: '网关重启后仍未运行' }
      },
    },
    'esp32.publicHost': {
      kind: 'manual',
      label: '填局域网 IP',
      why: '在配置的 esp32.publicHost 里填这台机器的局域网地址（192.168.x.x），或在 DSH 设置里改。',
    },
    // elevated：弹一次 UAC 注册/启用入站规则；用 -DisplayName 做幂等键，
    // 验证走非提权的 Get-NetFirewallRule（verify 重跑防火墙探针）。
    'esp32.firewall.missing': {
      kind: 'elevated',
      label: '放行防火墙',
      why: '会弹一次 UAC，注册入站规则 feiyu-esp32（TCP 网关端口，仅专用网络）。之后不再需要授权。',
      // UAC 要人等，重探几乎必然还没翻转 —— 如实说「等确认」，而不是「修复失败」
      pendingNote: '已弹出 UAC 授权框。点「是」之后规则才会生效，生效后刷新即可（这里不会假装成功）。',
      apply: () => runElevatedFirewall({ enableOnly: false, port: ctx.esp32Port?.() ?? 0 }),
    },
    'esp32.firewall.disabled': {
      kind: 'elevated',
      label: '重新启用规则',
      why: '会弹一次 UAC，把 feiyu-esp32 规则重新启用。',
      pendingNote: '已弹出 UAC 授权框。点「是」之后规则才会重新启用，生效后刷新即可。',
      apply: () => runElevatedFirewall({ enableOnly: true }),
    },
    'esp32.device.none': {
      kind: 'manual',
      label: '检查设备',
      why: '确认设备已上电、和电脑在同一局域网、防火墙放行了网关端口；换过网络要重新配网。',
    },
    'esp32.lastError': {
      kind: 'manual',
      label: '看通道日志',
      why: '面板的 ESP32 日志卡片里有逐条记录，按最近一条错误处理。',
    },

    // ── 依赖 ────────────────────────────────────────────────────────────
    'deps.ffmpeg': { kind: 'manual', label: '装 ffmpeg', why: '装 ffmpeg 并改配置里的 video.ffmpeg 指向它，或把它放进 PATH。' },
    'deps.sovits': { kind: 'manual', label: '装 GPT-SoVITS', why: '语音走 GPT-SoVITS；装好后改配置里的 voice.sovitsCmd / voice.sovitsScript。' },
    'deps.socialPython': { kind: 'manual', label: '修抖音 python 路径', why: '改配置里的 douyin.python 指向 social-auto-upload 的 venv 解释器。' },

    // ── 其它 ────────────────────────────────────────────────────────────
    'dataDir.missing': {
      kind: 'auto',
      label: '建数据目录',
      why: '建 ~/.feiyu-ai（凭据、账本、记忆、情绪都住这里）。',
      apply: () => {
        const dir = ctx.dataDir
        if (!dir) return { ok: false, error: '没有可用的数据目录路径' }
        fs.mkdirSync(dir, { recursive: true })
        return { ok: true }
      },
    },
    'dataDir.unwritable': { kind: 'manual', label: '检查目录权限', why: '确认数据目录所在磁盘没满、当前用户有写权限。' },
    'config.schema': { kind: 'manual', label: '改配置字段类型', why: '按提示把对应区段改成对象/布尔值，或从 .bak 恢复。' },
    'config.unreadable': { kind: 'manual', label: '检查文件权限', why: '配置文件存在但读不出来，多半是权限或占用；确认后重启 DSH。' },
  }
}

export { errText }
