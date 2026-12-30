// 探针：五个通道「开关开着但进程没活」—— 面板显示"开"、实际不回复，就是这个。
//
// 不自己判活：channels.status() 已经是唯一权威（lib/channels.js 的 running()）。
// B站没有常驻进程（running() 恒等于开关），所以不在这里报。
//
// ⚠️ 开机宽限：插件刚挂载时 reconcileAll() 还在跑（通道注册表 12 秒后才第一次对齐，
// spawn 到端口就绪又要几秒）。这段时间报「进程没跑」是假警报，会让人一开面板就
// 看见一片红。所以启动后 90 秒内只在**已经失败过**（status().error 有值）时才报。
import { PLATFORM_LABELS, platformOn } from '../../../runtime/lib/platforms.mjs'

// 有常驻进程、可以"重启一下"的通道；esp32 是网关，单独由 esp32 探针负责
const PROCESS_CHANNELS = ['qq', 'wechat', 'douyin']

/** 开机宽限：这段时间内不因为「还没起来」报错。 */
export const BOOT_GRACE_MS = 90_000

export const channelsProbe = {
  id: 'channels',
  source: 'lib/channels.js',
  ids: PROCESS_CHANNELS.map((k) => `channel.${k}.down`).concat(['channel.degraded']),
  async run(ctx) {
    const out = []
    let status = {}
    try { status = ctx.channels?.status?.() ?? {} } catch { status = {} }
    const cfg = (() => { try { return ctx.readToolConfig?.() ?? {} } catch { return {} } })()
    const now = typeof ctx.now === 'function' ? ctx.now() : Date.now()
    const startedAt = Number(ctx.startedAt ?? 0)
    const inBootGrace = startedAt > 0 && now - startedAt < BOOT_GRACE_MS

    for (const key of PROCESS_CHANNELS) {
      const st = status[key] ?? {}
      const enabled = typeof st.enabled === 'boolean' ? st.enabled : platformOn(cfg, key)
      if (!enabled) continue
      // douyin 平台开着但 douyin.dm 子功能关着时，startDouyinDm 主动返回 skipped，
      // 通道本来就不该有进程；这不是「开关开着但进程没跑」，报出来修也修不好。
      if (key === 'douyin' && cfg.douyin?.dm?.enabled !== true) continue
      if (st.running) {
        // 活着但上一轮报过错（端口被占、spawn 失败又自己起来了）：只提示，不拦
        if (st.error) {
          out.push({
            id: 'channel.degraded',
            source: 'channels',
            severity: 'info',
            title: `${PLATFORM_LABELS[key]} 上一轮启动报过错`,
            detail: String(st.error).slice(0, 300),
            platform: key,
          })
        }
        continue
      }
      // 开机宽限内、还没失败过：可能只是还没轮到它，别吓人
      if (inBootGrace && !st.error) continue
      out.push({
        id: `channel.${key}.down`,
        source: 'channels',
        severity: 'warn',
        title: `${PLATFORM_LABELS[key]} 开关开着，但进程没在跑`,
        detail: `平台开关是开的，宿主这边没有活着的 ${PLATFORM_LABELS[key]} 进程。看门狗每 60 秒会重试一次；一直起不来通常是依赖没装或端口被占。`,
        platform: key,
      })
    }
    return out
  },
}
