// 五大平台标准 ChannelAdapter 注册表（M1）：bilibili / douyin / qq / wechat / esp32。
import { ChannelAdapter } from './base.js'
import { platformOn } from '../../runtime/lib/platforms.mjs'

export function createBilibiliAdapter(opts = {}) {
  return new ChannelAdapter({
    key: 'bilibili',
    displayName: 'B 站',
    capabilities: { outbound: true, staging: true, handoff: false, media: true },
    healthCheck(cfg) {
      const enabled = platformOn(cfg, 'bilibili')
      return { ok: enabled, status: enabled ? 'ready' : 'disabled' }
    },
    validateConfig(cfg) {
      const problems = []
      if (cfg?.bilibili && typeof cfg.bilibili !== 'object') problems.push('bilibili 配置必须是对象')
      return { ok: problems.length === 0, problems }
    },
    deliver: opts.deliver,
  })
}

export function createDouyinAdapter(opts = {}) {
  return new ChannelAdapter({
    key: 'douyin',
    displayName: '抖音',
    capabilities: { outbound: true, staging: true, handoff: false, media: true },
    healthCheck(cfg) {
      const enabled = platformOn(cfg, 'douyin')
      return { ok: enabled, status: enabled ? 'ready' : 'disabled' }
    },
    validateConfig(cfg) {
      const problems = []
      const port = cfg?.douyin?.dm?.port
      if (port !== undefined && (!Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535)) {
        problems.push('douyin.dm.port 必须是有效端口号')
      }
      return { ok: problems.length === 0, problems }
    },
    deliver: opts.deliver,
  })
}

export function createQqAdapter(opts = {}) {
  return new ChannelAdapter({
    key: 'qq',
    displayName: 'QQ',
    capabilities: { outbound: true, staging: true, handoff: false, media: true },
    healthCheck(cfg) {
      const enabled = platformOn(cfg, 'qq')
      const hasOwner = Boolean(String(cfg?.owner?.qq || '').trim())
      return { ok: enabled && hasOwner, status: !enabled ? 'disabled' : (hasOwner ? 'ready' : 'missing-owner-qq') }
    },
    validateConfig(cfg) {
      const problems = []
      const port = cfg?.qq?.port
      if (port !== undefined && (!Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535)) {
        problems.push('qq.port 必须是有效端口号')
      }
      return { ok: problems.length === 0, problems }
    },
    deliver: opts.deliver,
  })
}

export function createWechatAdapter(opts = {}) {
  return new ChannelAdapter({
    key: 'wechat',
    displayName: '微信',
    capabilities: { outbound: true, staging: true, handoff: false, media: true },
    healthCheck(cfg) {
      const enabled = platformOn(cfg, 'wechat')
      return { ok: enabled, status: enabled ? 'ready' : 'disabled' }
    },
    validateConfig(cfg) {
      const problems = []
      if (cfg?.wechat && typeof cfg.wechat !== 'object') problems.push('wechat 配置必须是对象')
      return { ok: problems.length === 0, problems }
    },
    deliver: opts.deliver,
  })
}

export function createEsp32Adapter(opts = {}) {
  return new ChannelAdapter({
    key: 'esp32',
    displayName: '小智 ESP32',
    capabilities: { outbound: true, staging: false, handoff: true, media: true },
    healthCheck(cfg, ctx) {
      const enabled = platformOn(cfg, 'esp32')
      const running = Boolean(ctx?.esp32Host?.status?.()?.running)
      return { ok: enabled && running, status: !enabled ? 'disabled' : (running ? 'running' : 'stopped') }
    },
    validateConfig(cfg) {
      const problems = []
      const port = cfg?.esp32?.port
      if (port !== undefined && (!Number.isInteger(Number(port)) || Number(port) < 1 || Number(port) > 65535)) {
        problems.push('esp32.port 必须是有效端口号')
      }
      return { ok: problems.length === 0, problems }
    },
    deliver: opts.deliver,
  })
}

/** 创建五平台统一适配器注册表。 */
export function createDefaultAdapters(deliverers = {}) {
  const list = [
    createBilibiliAdapter({ deliver: deliverers.bilibili }),
    createDouyinAdapter({ deliver: deliverers.douyin }),
    createQqAdapter({ deliver: deliverers.qq }),
    createWechatAdapter({ deliver: deliverers.wechat }),
    createEsp32Adapter({ deliver: deliverers.esp32 }),
  ]
  const map = new Map(list.map((a) => [a.key, a]))
  return {
    list: () => list.slice(),
    get: (key) => map.get(String(key || '')) || null,
    keys: () => list.map((a) => a.key),
    describeAll: () => list.map((a) => ({
      key: a.key,
      displayName: a.displayName,
      capabilities: { ...a.capabilities },
    })),
  }
}

export { ChannelAdapter }
