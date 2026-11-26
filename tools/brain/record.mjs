// brain/record —— 统一写路径（v4 §3.1）：normalize → raw → ep，同步完成。
//
// 为什么同步：同一轮对话里 `recent()` 必须立刻看到刚说的话；夜间任务只做派生层。
// 为什么不在 inbox 里绕一圈：record 是 IO 进程自己的写动作，inbox 是给"多进程异步"
// 用的；直接落 L1 少一次序列化，也让 memory.mjs 的返回值能带上 epId。
// 旧文件投影由 memory.mjs 注入（dual 模式），避免 compat ⇄ memory 的循环依赖。
import { config } from '../lib/config.mjs'
import { normalize } from './wire.mjs'
import * as episode from './episode.mjs'
import * as store from './episode-store.mjs'
import * as rawlog from './rawlog.mjs'
import { bump } from './metrics.mjs'

let _project = null

/** memory.mjs 注入：把一条新记忆投影回旧文件（dual 模式）。 */
export function setLegacyProjector(fn) {
  _project = typeof fn === 'function' ? fn : null
}

function brainCfg() {
  try { return config().brain || {} } catch { return {} }
}

/**
 * 写一条记忆。
 * @returns {{ok:boolean, reason?:string, ev?:object, ep?:object, epId?:string, rawId?:string, dup?:boolean}}
 */
export function write(input = {}) {
  const cfg = brainCfg()
  if (cfg.enabled === false || cfg.mode === 'off') return { ok: false, reason: 'brain-off' }

  const n = normalize(input, {
    ownerIds: cfg.ownerIds || [],
    wechat: cfg.wechat?.mode || (cfg.wechatIsolated === true ? 'off' : 'audience'),
  })
  if (!n.ok) return { ok: false, reason: n.reason }
  const ev = n.event
  const id = episode.epIdOf(ev)      // 确定性 id：重放/双写都不会多一条

  if (store.has(id)) return { ok: true, ev, epId: id, dup: true }

  const ep = episode.makeEpisode(ev, { recentGists: store.all().slice(-20).map((r) => r.gist) })
  const rawId = rawlog.append(ev, ep)
  if (!rawId) return { ok: false, reason: 'raw-append-failed', ev }
  ep.rawId = rawId
  const added = store.append(ep)

  if (_project) {
    try { _project(ev, ep) } catch { /* 投影失败不影响脑 */ }
  }
  if (added) bump('episodesIn', 1)
  return { ok: true, ev, ep, epId: ep.id, rawId, dup: !added }
}

/** 最近一条情景（调用方可以据此拿到 epId）。 */
export function last() {
  const rows = store.all()
  return rows.length ? rows[rows.length - 1] : null
}
