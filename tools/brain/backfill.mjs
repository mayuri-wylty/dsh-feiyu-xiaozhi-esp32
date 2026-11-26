// brain/backfill —— 旧 episodes.jsonl → brain/ep（一次性，可重复跑，只读旧文件）。
//
// 这是 `brain migrate` 的轻量前身：只补情景行，不补 raw。保留它是因为
// 有些部署只想要"今天能召回历史"，不想跑完整迁移。
//
// v4（11-26）两处变化：
//   1. 微信不再跳过（ISOLATED_PLATFORMS 已移除；只有 wechat.mode=off 时 wire.normalize 才拒收）；
//   2. 旧行统一走 wire.normalizeLoose → wire.normalize，msgId/id 与 migrate 完全一致。
//
// 去重三保险：sem/backfilled.json 的行指纹、wire 确定性事件 id、episode-store 里已有的 ep id。
// 旧文件一个字节都不写；dryRun 只读。
import path from 'node:path'
import { readJson, mutateJson, ensureDir, appendJsonl } from './json.mjs'
import { epFile, semDir } from './paths.mjs'
import { config } from '../lib/config.mjs'
import * as wire from './wire.mjs'
import * as episode from './episode.mjs'
import * as store from './episode-store.mjs'
import { inventory, looseOf } from './migrate.mjs'
import { bump } from './metrics.mjs'

const statePath = () => path.join(semDir(), 'backfilled.json')

/**
 * @param {{limit?:number, root?:string, roots?:string[], dryRun?:boolean}} opts
 * @returns {{dryRun:boolean, files:number, rows:number, imported:number, wouldImport:number,
 *            skipped:number, duplicates:number, rejected:number, wechatSkipped:number}}
 */
export function importLegacy({ limit = 20000, root = null, roots = null, dryRun = false } = {}) {
  const cfg = config()
  const b = cfg.brain || {}
  const ownerIds = (Array.isArray(b.ownerIds) ? b.ownerIds : []).map(String).filter(Boolean)
  const wechat = b.wechat?.mode === 'off' || b.wechat?.mode === false ? 'off' : 'audience'

  const inv = inventory({ roots: roots || (root ? [root] : undefined) })
  const done = new Set((readJson(statePath(), { hashes: [] }).hashes) || [])
  const max = Math.max(1, Number(limit) || 20000)

  // limit 数"新导入"（和旧版一致）；已存在/坏行不计，断点续跑才能前进
  let written = 0, rows = 0, imported = 0, wouldImport = 0
  let skipped = 0, rejected = 0, wechatSkipped = 0

  for (const e of inv.entries) {
    if (written >= max) break
    if (!e.ok) { skipped++; continue }
    rows++
    const looseRow = looseOf(e)
    const hash = String(looseRow.msgId || '').replace(/^legacy:/, '')
    if (done.has(hash)) { skipped++; continue }

    const loose = wire.normalizeLoose(looseRow, { proc: 'backfill', now: Date.now() })
    const n = wire.normalize(loose, { ownerIds, wechat })
    if (!n.ok) {
      if (n.reason === 'wechat-isolated') wechatSkipped++
      else rejected++
      continue
    }
    const id = episode.epIdOf(n.event)
    if (store.has(id)) { skipped++; done.add(hash); continue }
    if (dryRun) { written++; wouldImport++; continue }

    const ep = episode.makeEpisode(n.event, { recentGists: [] })
    ep.srcEv = n.event.ev
    ep.meta = { ...(ep.meta || {}), backfill: true, legacyFile: path.basename(e.file) }
    if (!appendJsonl(epFile(new Date(ep.at)), ep)) { skipped++; continue }
    done.add(hash)
    written++
    imported++
  }

  if (!dryRun) {
    ensureDir(semDir())
    mutateJson(statePath(), { hashes: [] }, () => ({ hashes: [...done].slice(-40000), at: Date.now() }))
  }
  if (imported) bump('episodesImported', imported)
  return {
    dryRun: Boolean(dryRun),
    files: inv.files.length,
    rows,
    imported,
    wouldImport,
    skipped,
    duplicates: inv.duplicates,
    rejected,
    wechatSkipped,
  }
}
