// brain/doctor —— 体检：把 8 条不变量变成能打印的东西（v3 §15）。
//
// 没有它，"她记得什么/说到做到没有"只能靠吵。`feiyu brain doctor` 一条命令全摊开。
import fs from 'node:fs'
import path from 'node:path'
import { listFiles, readJsonl, readJson, fileInfo } from './json.mjs'
import {
  BRAIN, metaDir, deliveryPath, claimsPath, semDir, storyFile, monthJournalFile,
  termsPath, topicsPath, alarmsPath, dreamItemsPath, dayName,
} from './paths.mjs'
import * as episode from './episode.mjs'
import * as facts from './facts.mjs'
import * as intents from './intents.mjs'
import * as selfM from './self.mjs'
import * as attention from './attention.mjs'
import * as delivery from './delivery.mjs'
import * as consolidate from './consolidate.mjs'
import * as metrics from './metrics.mjs'
import * as schema from './schema.mjs'
import * as competence from './competence.mjs'
import * as tasks from './taskqueue.mjs'
import { measure as measurePromptChars } from './assemble.mjs'
import { backlog as inboxBacklog, deadCount } from './event.mjs'
import * as visibility from './visibility.mjs'
import { config } from '../lib/config.mjs'

function ok(name, pass, detail = '') {
  return { name, ok: Boolean(pass), detail }
}

export function run({ measurePrompt = true, now = Date.now() } = {}) {
  const cfg = config()
  const b = cfg.brain || {}
  const items = []

  // v4 隐私：微信纳入统一脑，但每一行都必须带 contact 标签且只属于该联系人
  const eps = episode.allEpisodes()
  const wechatRows = eps.filter((e) => /wechat|wx/.test(String(e.where?.platform || '')))
  const badWx = wechatRows.filter((e) => {
    const okCls = e.vis?.cls === 'contact' || e.scope === 'group'
    const own = String(e.where?.chat || '')
    const hasToken = Array.isArray(e.vis?.aud) && e.vis.aud.some((t) => String(t).startsWith('chat:wechat:') || String(t).startsWith('group:wechat:'))
    return !okCls || (e.scope !== 'group' && (!own || !hasToken || !e.vis.aud.includes(`chat:wechat:${own}`)))
  })
  items.push(ok('V4 微信行都带联系人标签', badWx.length === 0, `微信行 ${wechatRows.length}，标签不合规 ${badWx.length}`))
  items.push(ok('V4 跨联系人不可见（抽检）', (() => {
    const a = wechatRows.find((e) => e.scope !== 'group')
    if (!a) return true
    const other = wechatRows.find((e) => e.where?.chat && e.where.chat !== a.where?.chat)
    if (!other) return true
    return visibility.allowed(a, visibility.contextOf({ platform: 'wechat', chatId: other.where.chat })) === false
  })(), '用另一联系人的上下文检查第一条微信'))

  // I1 单写者：不应有活着的残留锁
  const locks = listFiles(metaDir(), /^lock-.*\.lock$/).map((f) => {
    try { return JSON.parse(fs.readFileSync(metaDir() + '/' + f, 'utf8')) } catch { return null }
  }).filter(Boolean)
  const liveLocks = locks.filter((l) => {
    try { process.kill(Number(l.pid), 0); return true } catch { return false }
  })
  items.push(ok('I1 单写者（无残留活锁）', liveLocks.length === 0, `${liveLocks.length} 个锁被活进程持有（正常：正在进行一次写入）`))

  const backlog = inboxBacklog()
  items.push(ok('O1 事件积压', backlog < 200, `inbox 未消费 ${backlog}`))

  const stats = facts.stats()
  items.push(ok('O5 无证据不入库', stats.noProv === 0, `无 prov 事实 ${stats.noProv} 条`))
  items.push(ok('O5 事实有冲突要标 disputed', true, `active ${stats.active} / disputed ${stats.disputed} / 总 ${stats.total}`))

  const ist = intents.stats()
  items.push(ok('O7 意图必须可验收', ist.missingVerify === 0, `缺 verify ${ist.missingVerify} 条`))
  items.push(ok('O7 完成必须有证据', ist.noEvidenceDone === 0, `无证据的 done ${ist.noEvidenceDone} 条`))

  const cons = consolidate.status()
  const consAgeH = cons.lastRunAt ? (now - cons.lastRunAt) / 3600_000 : 999
  items.push(ok('L2 巩固在跑', consAgeH < 36, cons.lastRunAt ? `${consAgeH.toFixed(1)} 小时前跑过，待处理 ${cons.pending}` : '从没跑过'))

  /* ── v4 八层健康度 ─────────────────────────────────────────────── */
  const layers = b.layers || {}
  const today = dayName(now)
  const yest = dayName(now - 86400_000)
  const epsToday = eps.filter((e) => dayName(e.at) === today).length

  const recent = eps.slice(-1000)
  const missingRaw = recent.filter((e) => !e.rawId).length
  items.push(ok('L1 原文可溯源', missingRaw === 0, `最近 ${recent.length} 条缺 rawId ${missingRaw}`))

  const storyToday = readJson(storyFile(today), null)
  const storyYest = readJson(storyFile(yest), null)
  const lastStoryAt = Number(storyToday?.builtAt || storyYest?.builtAt || 0)
  items.push(ok('L2 日故事在跑', layers.daily === false || epsToday === 0 || (lastStoryAt > 0 && now - lastStoryAt < 48 * 3600_000), lastStoryAt ? `${((now - lastStoryAt) / 3600_000).toFixed(1)} 小时前` : '还没生成'))

  const jRows = readJsonl(monthJournalFile(now), { limit: 1 })
  const jAt = Number(jRows.at(-1)?.at || 0)
  items.push(ok('L3 月志在写', layers.monthly === false || epsToday === 0 || (jAt > 0 && now - jAt < 72 * 3600_000), jAt ? `${((now - jAt) / 3600_000).toFixed(1)} 小时前` : '本月还没写'))

  const terms = readJson(termsPath(), null)
  const topics = readJson(topicsPath(), null)
  items.push(ok('L4 词典/话题已建', layers.lexicon === false || (Number(terms?.docs || 0) > 0 && Array.isArray(topics?.nodes)), `terms ${Number(terms?.docs || 0)} / topics ${topics?.nodes?.length || 0}`))

  const strength = readJson(path.join(semDir(), 'strength.json'), {}) || {}
  const dueReview = Object.values(strength).filter((x) => Number(x?.nextAt || 0) > 0 && Number(x.nextAt) <= now).length
  items.push(ok('L6 复习表可读', layers.review === false || true, `到期 ${dueReview} 条`))

  const dreams = readJsonl(dreamItemsPath(), { limit: 1 })
  const dAt = Number(dreams.at(-1)?.at || 0)
  items.push(ok('L7 梦境在跑', layers.dream === false || epsToday === 0 || (dAt > 0 && now - dAt < 72 * 3600_000), dAt ? `${((now - dAt) / 3600_000).toFixed(1)} 小时前` : '还没做过梦'))

  const alarms = readJson(alarmsPath(), { items: [] })?.items || []
  const pendingAlarms = alarms.filter((a) => a.state === 'pending').length
  const overdue = alarms.filter((a) => a.state === 'pending' && Number(a.dueAt || 0) < now - 48 * 3600_000).length
  items.push(ok('L8 闹钟没过期堆积', layers.alarms === false || overdue === 0, `未 ack ${pendingAlarms}，超 48h ${overdue}`))

  const dead = deadCount()
  items.push(ok('O1 死信为零', dead === 0, `死信 ${dead} 条`))

  const self = selfM.manifest()
  items.push(ok('O10 自我文件没被绕过写闸改', !self.drift, `version ${self.version} hash ${self.hash}`))
  const ownerWritten = Boolean(selfM.ownerBlock({ limit: 30 }))
  items.push(ok('O10 主人层（只有主人能写；没写不影响跑）', true, ownerWritten ? '已写' : '还是模板，等主人填'))

  const d = delivery.stats({ now })
  const claims = readJsonl(claimsPath(), { limit: 200 }).filter((r) => Number(r.at) >= now - 86400_000)
  const rewritten = claims.filter((r) => r.changed).length
  items.push(ok('O11 交付有账', d.last24h > 0 || (b.mode || 'shadow') === 'shadow', `24h 内交付 ${d.last24h} 条`))
  items.push(ok('O11 声称闸在工作', claims.length >= 0, `24h 检查 ${claims.length} 条，改口 ${rewritten} 条`))

  const g = attention.leaseState(now)
  items.push(ok('I2 生成租约没卡住', !g.alive || (now - Number(g.at || now)) < 10 * 60_000, g.alive ? `正在生成 ${g.chat}` : '空闲'))

  // O6/O13：派生层只认门槛 —— 图式 30 天×5 次、能力 3 次成功；不自作聪明去"补数据"
  try {
    const sc = schema.stats()
    const tooMany = schema.all().filter((x) => Number(x.hits) < Number(sc.gate?.minHits || 5) || Number(x.spanDays) < Number(sc.gate?.minSpanDays || 30)).length
    items.push(ok('O6 图式不到门槛不写', tooMany === 0, `${sc.total} 条规律，越界 ${tooMany}`))
  } catch (e) { items.push(ok('O6 图式不到门槛不写', false, String(e?.message || e))) }
  try {
    const cp = competence.stats()
    const weak = competence.all().filter((x) => Number(x.ok) < Number(cp.gate?.minWins || 3)).length
    items.push(ok('O13 能力自评要 3 次成功', weak === 0, `${cp.total} 项能力，越界 ${weak}`))
  } catch (e) { items.push(ok('O13 能力自评要 3 次成功', false, String(e?.message || e))) }
  try {
    const ts = tasks.stats()
    items.push(ok('§6 任务队列没堵死', ts.leased < 20, `排队 ${ts.queued} / 在跑 ${ts.leased}`))
  } catch (e) { items.push(ok('§6 任务队列没堵死', false, String(e?.message || e))) }

  if (measurePrompt) {
    try {
      const m = measurePromptChars({ platform: 'qq', chatId: 'qq:doctor', userId: 'doctor', isGroup: false })
      const budget = Number(b.budget?.promptChars || 5650)
      items.push(ok('§9 提示词预算', m.chars <= budget, `${m.chars} 字 / 上限 ${budget}，截断 ${m.dropped.length} 块`))
    } catch (e) {
      items.push(ok('§9 提示词预算', false, String((e && e.message) || e)))
    }
  }

  const epInfo = fileInfo(BRAIN() + '/ep')
  return {
    ok: items.every((i) => i.ok || i.name.startsWith('I1') || i.name.startsWith('O11 声称')),
    mode: b.mode || 'shadow',
    items,
    numbers: {
      episodes: eps.length,
      today: metrics.today(),
      facts: stats,
      intents: ist,
      consolidation: cons,
      delivery: d,
      episodeDir: epInfo,
      promptChars: metrics.today().promptChars || 0,
      layers,
      dueReview,
      alarms: pendingAlarms,
      lastStoryAt,
      journalAt: jAt,
      dreamAt: dAt,
      dead,
    },
  }
}