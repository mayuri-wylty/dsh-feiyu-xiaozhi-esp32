// 探针：ESP32 网关与设备可达性。
//
// 判断全部来自 esp32Host.status()（宿主已经算好），这里不重算、不重探。
// 三条最容易把人卡住的：
//   · 网关没起（平台开着却 running:false）
//   · publicHost 是回环地址 → 交给设备的 OTA 地址是 127.0.0.1，设备永远连不上
//   · 网关活着但一台设备都没有 → 断电 / IP 变了 / 防火墙拦了，需要人看一眼
import { sanitizeError } from '../../esp32/host.js'

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]', ''])

/** 开机宽限：网关随插件挂载异步启动，这段时间「没在跑」不是故障。 */
const BOOT_GRACE_MS = 90_000

export const esp32Probe = {
  id: 'esp32',
  source: 'lib/esp32/host.js',
  ids: ['esp32.gateway.down', 'esp32.token.unset', 'esp32.publicHost', 'esp32.device.none', 'esp32.lastError'],
  async run(ctx) {
    let cfg
    try { cfg = ctx.readToolConfig?.() ?? {} } catch { cfg = {} }
    const enabled = ctx.platformOn ? ctx.platformOn(cfg, 'esp32') : cfg?.platforms?.esp32 !== false
    if (!enabled) return []

    let status
    try { status = ctx.esp32Host?.status?.() ?? {} } catch (e) {
      return [{
        id: 'esp32.lastError',
        source: 'esp32',
        severity: 'warn',
        title: 'ESP32 网关状态读不出来',
        detail: sanitizeError(e, ''),
      }]
    }

    const out = []
    if (!status.running) {
      // 刚挂载时网关还在异步启动；没报过错就先别吓人（面板一开就一片红）
      const now = typeof ctx.now === 'function' ? ctx.now() : Date.now()
      const startedAt = Number(ctx.startedAt ?? 0)
      const inBootGrace = startedAt > 0 && now - startedAt < BOOT_GRACE_MS
      if (inBootGrace && !status.lastError) return out
      out.push({
        id: 'esp32.gateway.down',
        source: 'esp32',
        severity: 'warn',
        title: '小智 ESP32 网关没在跑',
        detail: '平台开关是开的，但网关没有监听。设备此时连不上；重启网关即可（不用重启 DSH）。',
      })
      return out
    }

    if (status.tokenSet !== true) {
      out.push({
        id: 'esp32.token.unset',
        source: 'esp32',
        severity: 'warn',
        title: 'ESP32 还没生成接入令牌',
        detail: '没有 token 时设备无法通过鉴权。重启一次网关会自动生成并写回配置。',
      })
    }

    const host = String(status.publicHost ?? '').trim()
    if (LOOPBACK_HOSTS.has(host)) {
      out.push({
        id: 'esp32.publicHost',
        source: 'esp32',
        severity: 'warn',
        title: '网关对外地址是本机回环，设备连不上',
        detail: `当前交给设备的 OTA 地址是 ${status.otaUrl || '（空）'}。设备在局域网里访问不到 127.0.0.1 —— 需要让网关填这台机器的局域网 IP（或配好 esp32.publicHost）。`,
      })
    }

    if (Array.isArray(status.devices) && status.devices.length === 0) {
      out.push({
        id: 'esp32.device.none',
        source: 'esp32',
        severity: 'info',
        title: '网关正常，但目前没有设备连着',
        detail: '设备断电、换了网络（IP 变了）、或防火墙拦住了入站端口，都会是「网关在线但设备不在」。先确认设备已上电并在同一局域网。',
      })
    }

    if (status.lastError) {
      out.push({
        id: 'esp32.lastError',
        source: 'esp32',
        severity: 'info',
        title: 'ESP32 最近一次错误',
        detail: sanitizeError(status.lastError, ''),
      })
    }
    return out
  },
}
