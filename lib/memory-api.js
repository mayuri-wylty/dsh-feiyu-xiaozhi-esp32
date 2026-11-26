// lib/memory-api.js —— 「大肥鱼 · 记忆」页的宿主侧薄适配层（T19）。
//
// 只做三件事：
//   1. 把 URL 查询串（view/from/to/limit/q/day/month/state/id）变成 panel-api 的参数；
//   2. 统一包一层 { ok, view, data }，未知视图给 400；
//   3. 把配置里的 brain.mode 透传给 overview（panel-api 自己不读配置文件）。
// 真正的读取、脱敏、截断、空态都在 tools/brain/panel-api.mjs，这里不落盘、不跑 LLM。
import * as panel from '../tools/brain/panel-api.mjs'

export const MEMORY_VIEWS = Object.freeze([
  'overview', 'timeline', 'story', 'journal', 'topics', 'episode', 'review', 'dream', 'alarms',
])

/** 面板视图名 → panel-api 导出名（route 用单数 dream，函数叫 dreams）。 */
const VIEW_ALIASES = Object.freeze({
  overview: 'overview',
  timeline: 'timeline',
  story: 'story',
  journal: 'journal',
  topics: 'topics',
  episode: 'episode',
  review: 'review',
  dream: 'dreams',
  dreams: 'dreams',
  alarm: 'alarms',
  alarms: 'alarms',
})

const toInt = (value) => {
  if (value === undefined || value === null || value === '') return undefined
  const n = Math.trunc(Number(value))
  return Number.isFinite(n) ? n : undefined
}

const pick = (params, keys) => {
  for (const key of keys) {
    const value = params?.[key]
    if (value !== undefined && value !== null && value !== '') return value
  }
  return undefined
}

const fail = (view, status, error) => ({ ok: false, view, status, error })

/**
 * 读一个只读视图。
 * @param {string} view overview|timeline|story|journal|topics|episode|review|dream|alarms
 * @param {object} params 查询参数（字符串或数字）
 * @param {{mode?:string, now?:number}} [opts]
 * @returns {{ok:true, view:string, data:any}|{ok:false, view:string, status:number, error:string}}
 */
export function readMemoryView(view, params = {}, opts = {}) {
  const rawView = String(view ?? 'overview').trim().toLowerCase() || 'overview'
  const target = VIEW_ALIASES[rawView]
  if (!target) {
    return fail(rawView, 400, `未知视图：${rawView}（可用：${MEMORY_VIEWS.join(' / ')}）`)
  }
  const now = Number.isFinite(Number(opts.now)) ? Number(opts.now) : Date.now()
  const mode = String(opts.mode || 'shadow')
  const p = params && typeof params === 'object' ? params : {}

  try {
    let data
    switch (target) {
      case 'overview':
        data = panel.overview({ now, mode })
        break
      case 'timeline':
        data = panel.timeline({
          from: p.from,
          to: p.to,
          limit: toInt(p.limit),
          q: p.q,
          audienceCtx: pick(p, ['audienceCtx', 'audience']) ?? 'owner',
          now,
        })
        break
      case 'story':
        data = panel.story(pick(p, ['day']))
        break
      case 'journal':
        data = panel.journal({ month: p.month, lines: toInt(p.lines ?? p.limit) })
        break
      case 'topics':
        data = panel.topics({ depth: toInt(p.depth), limit: toInt(p.limit) })
        break
      case 'episode':
        data = panel.episode(pick(p, ['id']))
        break
      case 'review':
        data = panel.review({ state: p.state, now })
        break
      case 'dreams':
        data = panel.dreams({ limit: toInt(p.limit) })
        break
      case 'alarms':
        data = panel.alarms({ state: p.state })
        break
      default:
        return fail(rawView, 400, `未知视图：${rawView}`)
    }
    return { ok: true, view: rawView, data }
  } catch (e) {
    return fail(rawView, 500, String(e?.message ?? e).slice(0, 300))
  }
}

/** 从 req.url（路径 + 查询串）直接读视图，给 lib/index.js 的 route 用。 */
export function readMemoryViewFromUrl(rawUrl, opts = {}) {
  let url
  try {
    url = rawUrl instanceof URL ? rawUrl : new URL(String(rawUrl || '/'), 'http://localhost')
  } catch {
    return fail('overview', 400, 'URL 不合法')
  }
  const params = Object.fromEntries(url.searchParams.entries())
  const view = url.searchParams.get('view') || 'overview'
  return readMemoryView(view, params, opts)
}
