// brain/record —— 统一写路径（v4 §3.1）：normalize → raw → ep，同步完成。
//
// 为什么同步：同一轮对话里 `recent()` 必须立刻看到刚说的话；夜间任务只做派生层。
// 为什么不在 inbox 里绕一圈：record 是 IO 进程自己的写动作，inbox 是给"多进程异步"
// 用的；直接落 L1 少一次序列化，也让 memory.mjs 的返回值能带上 epId。
// 旧文件投影由 memory.mjs 注入（dual 模式），避免 compat ⇄ memory 的循环依赖。
import { config } from '../lib/config.mjs'
import { platformKeyOf, platformOn, liveConfig } from '../lib/platforms.mjs'
import { extract as extractOwnerFacts } from '../lib/owner-facts.mjs'
import { normalize } from './wire.mjs'
import * as episode from './episode.mjs'
import * as store from './episode-store.mjs'
import * as rawlog from './rawlog.mjs'
import * as facts from './facts.mjs'
import * as working from './working.mjs'
import * as attention from './attention.mjs'
import * as affect from './affect.mjs'
import { bump } from './metrics.mjs'
import { projectLegacy } from './legacy-projector.mjs'

// 投影器住在 legacy-projector.mjs（叶子模块）：memory.mjs 在模块顶层注入它，而
// record ⇄ memory 是循环依赖 —— 注入函数若住在 record 里，record 先被加载时会在
// 模块体执行前就被调用，`let _project` 还在 TDZ。见那个文件的注释。
export { setLegacyProjector } from './legacy-projector.mjs'

function brainCfg() {
  try { return config().brain || {} } catch { return {} }
}

/**
 * 平台开关闸门（契约 §9）：这条记录属于哪个平台、那个平台是不是关着。
 * 只认权威开关 `platforms.<key>`；配置里没有这一项（没跑过迁移 / 读不到配置）按「开」处理 ——
 * 旧配置里的 `qq.enabled=false` 只表示"不随 DSH 自启"，不是平台关闭。
 * @returns {{ok:false, reason:'platform-off'}|null} 关着时返回统一拒写结果，放行返回 null
 */
function platformGate(platformStr) {
  const key = platformKeyOf(platformStr)
  if (!key) return null                                   // tools/self/misc 等不受平台开关约束
  const cfg = liveConfig()                                // 读失败按「开」处理（liveConfig 已 try/catch）
  if (typeof cfg?.platforms?.[key] !== 'boolean') return null
  return platformOn(cfg, key) === false ? { ok: false, reason: 'platform-off' } : null
}

/**
 * 写一条记忆。
 * @returns {{ok:boolean, reason?:string, ev?:object, ep?:object, epId?:string, rawId?:string, dup?:boolean}}
 */
export function write(input = {}) {
  // 平台关着 = 彻底静默：在归一化、落 raw/ep、投影旧文件之前就返回
  const off = platformGate(input.platform ?? input.chatId)
  if (off) return off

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

  projectLegacy(ev, ep)
  if (added) {
    bump('episodesIn', 1)
    afterWrite(ev, ep)
  }
  return { ok: true, ev, ep, epId: ep.id, rawId, dup: !added }
}

const OWNER_KEY_MAP = { food: 'food.eat', doing: 'activity.do', plan: 'plan.go', mood: 'mood.state', media: 'media.like' }

/** 主人一句话里的事实 → 结构化事实（带 ep 证据）。 */
export function learnOwnerFacts(ev, epId) {
  const got = extractOwnerFacts(ev.text)
  for (const g of got) {
    const p = OWNER_KEY_MAP[g.key] || 'note'
    facts.add({
      s: 'owner', p, o: g.value,
      validFrom: ev.at, validUntil: null,
      prov: [epId], source: 'owner', conf: 0.8, raw: g.line, now: ev.at,
    })
  }
  return got
}

/**
 * 写路径的实时副作用：工作记忆 / 注意力 / 情绪着色 / 主人事实（v3 O2/O3/O5）。
 *
 * 这些副作用原来挂在 `brain.onEvent` 上；收成单写入口后必须跟着 `record.write` 走，
 * 否则 QQ/抖音/ESP32 的消息只落 L1，working/attention/affect 全部停更，live 装配
 * 拿到的是过期槽位。每项独立 try —— 副作用不许影响主链。
 */
export function afterWrite(ev, ep) {
  if (!ev || !ep) return
  try {
    if (ev.who?.kind === 'owner') learnOwnerFacts(ev, ep.id)
  } catch {}
  const chat = ev.where?.chat
  if (chat) {
    try {
      working.refresh(chat, {
        topic: String(ep.gist || '').slice(0, 80),
        mood: affect.line().replace(/^你现在的底色：/, '').slice(0, 60),
        recallA: ep.quote ? `刚说的：${String(ep.quote).slice(0, 60)}` : '',
      })
    } catch {}
    try {
      attention.arrive({
        chat,
        label: ep.gist,
        kind: 'chat',
        urgency: attention.urgencyOf({
          isOwner: ev.who?.kind === 'owner',
          isPrivate: ev.scope === 'private',
          atMe: ev.meta?.atMe,
          important: /答应|说好|记得|几点|叫我|提醒/.test(String(ev.text || '')),
          emotion: Math.abs(Number(ep.feel?.valence || 0)),
        }),
      })
    } catch {}
  }
  try { affect.feel({ valence: ep.feel?.valence, arousal: ep.feel?.arousal }) } catch {}
}

/** 最近一条情景（调用方可以据此拿到 epId）。 */
export function last() {
  const rows = store.all()
  return rows.length ? rows[rows.length - 1] : null
}
