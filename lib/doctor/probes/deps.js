// 探针：可选依赖在不在（只查**用户配置里显式写出来**的路径）。
//
// 两个坑，这里都躲开：
//   ① 不扫 PATH、不猜安装位置 —— 那会把"本机没装"误报成"插件坏了"，
//      而缺 ffmpeg / SoVITS / 抖音 python 只是对应功能用不了，不是故障。
//   ② **不能读合并了默认值的配置**。tools/lib/config.mjs 的 DEFAULTS 里写死了
//      D:/AI_Code/小智机器人/GPT-SoVITS/... 这类开发机路径；在没装语音的机器上，
//      合并读会让这条探针天天报「路径不存在」。只读盘上那份用户配置，
//      主人没写过这一行就当他没配。
import fs from 'node:fs'
import { platformOn } from '../../../runtime/lib/platforms.mjs'

const exists = (p) => { try { return fs.existsSync(p) } catch { return false } }

/** 用户配置原文（不含 DEFAULTS）。读不出来就返回 {}：坏配置由 config 探针负责报。 */
function userCfg(ctx) {
  try {
    if (ctx.store && typeof ctx.store.readLenient === 'function') {
      const snap = ctx.store.readLenient()
      return snap.corrupt ? {} : (snap.cfg ?? {})
    }
  } catch { /* 落到下面的兜底 */ }
  return {}
}

export const depsProbe = {
  id: 'deps',
  source: 'tools/lib/config.mjs',
  ids: ['deps.ffmpeg', 'deps.sovits', 'deps.socialPython'],
  async run(ctx) {
    const cfg = userCfg(ctx)
    const out = []

    // ffmpeg：视频生产用；只在用户配了 video.ffmpeg 时核对
    const ff = String(cfg.video?.ffmpeg ?? '').trim()
    if (ff && !exists(ff)) {
      out.push({
        id: 'deps.ffmpeg',
        source: 'config',
        severity: 'warn',
        title: '配置里的 ffmpeg 路径不存在',
        detail: ff,
      })
    }

    // GPT-SoVITS：QQ 语音用；用户配了路径才核对，且只有 QQ 开着时才算问题
    const sovitsPaths = [cfg.voice?.sovitsCmd, cfg.voice?.sovitsScript]
      .map((p) => String(p ?? '').trim())
      .filter(Boolean)
    const missingSovits = sovitsPaths.filter((p) => !exists(p))
    if (missingSovits.length) {
      out.push({
        id: 'deps.sovits',
        source: 'config',
        severity: platformOn(cfg, 'qq') ? 'warn' : 'info',
        title: '配置里的语音服务路径不存在',
        detail: missingSovits.join('；'),
      })
    }

    // 抖音互动脚本：用户配了才核对
    const dyPython = String(cfg.douyin?.python ?? '').trim()
    if (dyPython && !exists(dyPython)) {
      out.push({
        id: 'deps.socialPython',
        source: 'config',
        severity: platformOn(cfg, 'douyin') ? 'warn' : 'info',
        title: '配置里的抖音 python 路径不存在',
        detail: dyPython,
      })
    }
    return out
  },
}
