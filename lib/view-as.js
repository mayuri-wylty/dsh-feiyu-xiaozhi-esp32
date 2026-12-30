// 记忆 View-As 隐私防火墙模拟器（M4）：
// 强约束：必须直接复用生产级隔离过滤器 tools/brain/visibility.mjs（contextOf / allowed / describe），
// 严禁另写一套 mock 过滤逻辑，确保模拟结果与真实回复检索 100% 一致。
import path from 'node:path'
import { epDir } from '../runtime/brain/paths.mjs'
import { readJsonl, listFiles } from '../runtime/brain/json.mjs'
import { contextOf, allowed, describe, PUBLIC } from '../runtime/brain/visibility.mjs'

const EP_RE = /^\d{4}-\d{2}\.jsonl$/

function loadAllEpisodes(customEpDir) {
  const dir = customEpDir ?? epDir()
  const files = listFiles(dir, EP_RE)
  const out = []
  for (const f of files) {
    const rows = readJsonl(path.join(dir, f))
    for (const r of rows) if (r && typeof r === 'object') out.push(r)
  }
  out.sort((a, b) => Number(b.at || 0) - Number(a.at || 0))
  return out
}

/**
 * 构造与生产一致的受众上下文并运行真实 visibility.allowed() 过滤。
 * @param {object} params
 * @param {string} [params.viewerPlatform]  bilibili | douyin | qq | wechat | esp32
 * @param {string} [params.viewerScope]     owner | contact | group | public
 * @param {string} [params.viewerId]        联系人 id 或群 id（contact/group 视角用）
 * @param {string} [params.query]           可选关键词筛选
 * @param {number} [params.limit]
 * @param {Array<object>} [params.episodes] 可选注入记忆列表（单测直传）
 * @param {string} [params.epDir]           可选自定义 ep 目录
 */
export function simulateMemoryView({
  viewerPlatform = 'bilibili',
  viewerScope = '',
  viewerId = '',
  query = '',
  limit = 50,
  episodes = null,
  epDir: customEpDir = null,
  ownerIds = [],
} = {}) {
  const plat = String(viewerPlatform || 'bilibili').trim().toLowerCase()
  const scope = String(viewerScope || '').trim().toLowerCase()
  const vid = String(viewerId || '').trim()

  let audienceCtx
  if (scope === 'public') {
    audienceCtx = { cls: 'public', ids: [PUBLIC], id: PUBLIC, platform: plat }
  } else if (scope === 'group') {
    audienceCtx = contextOf({ platform: plat, groupId: vid || 'sim-group', isGroup: true, ownerIds })
  } else if (scope === 'owner') {
    audienceCtx = contextOf({ platform: plat, chatId: vid || 'owner', isOwner: true, ownerIds })
  } else if (scope === 'contact') {
    audienceCtx = contextOf({
      platform: plat,
      chatId: vid || 'sim-contact',
      isOwner: false,
      userId: vid || 'sim-contact',
      ownerIds: ownerIds.length ? ownerIds : ['__owner_sentinel__'],
    })
  } else {
    // 未显式指定 viewerScope 时按平台默认受众推导（B站=public，ESP32=owner，微信=contact 等）
    audienceCtx = contextOf({
      platform: plat,
      chatId: vid || (plat === 'wechat' ? 'sim-contact' : 'owner'),
      userId: vid || '',
      ownerIds: plat === 'wechat' ? (ownerIds.length ? ownerIds : ['__owner_sentinel__']) : ownerIds,
    })
  }

  const all = Array.isArray(episodes) ? episodes : loadAllEpisodes(customEpDir)
  const q = String(query || '').trim().toLowerCase()
  const scanned = q
    ? all.filter((ep) => {
        const txt = String(ep.summary || ep.text || ep.content || '').toLowerCase()
        return txt.includes(q)
      })
    : all

  const lim = Math.max(1, Math.min(200, Math.trunc(Number(limit) || 50)))
  const visibleItems = []
  const redactedItems = []
  const blockedScopes = {}

  for (const ep of scanned) {
    const vis = describe(ep)
    const canSee = allowed(ep, audienceCtx)
    const entry = {
      id: String(ep.id || ''),
      at: Number(ep.at || 0),
      platform: String(ep.where?.platform || ep.platform || 'misc'),
      scope: vis.cls || String(ep.scope || 'private'),
      aud: vis.aud,
      summary: String(ep.summary || ep.text || ep.content || '').slice(0, 200),
    }
    if (canSee) {
      if (visibleItems.length < lim) visibleItems.push(entry)
    } else {
      const clsKey = entry.scope || 'private'
      blockedScopes[clsKey] = (blockedScopes[clsKey] || 0) + 1
      if (redactedItems.length < lim) {
        redactedItems.push({
          id: entry.id,
          at: entry.at,
          platform: entry.platform,
          scope: entry.scope,
          reason: `受众 [${audienceCtx.id}] 与记忆可见集合 [${entry.aud.join(', ') || entry.scope}] 无交集`,
          summary: entry.summary,
        })
      }
    }
  }

  return {
    ok: true,
    audienceCtx,
    totalScanned: scanned.length,
    visibleCount: scanned.length - Object.values(blockedScopes).reduce((a, b) => a + b, 0),
    redactedCount: Object.values(blockedScopes).reduce((a, b) => a + b, 0),
    visibleItems,
    redactedItems,
    blockedScopes,
  }
}
