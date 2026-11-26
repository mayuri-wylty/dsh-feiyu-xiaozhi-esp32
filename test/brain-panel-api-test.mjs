// brain 面板只读 API 测试（T19）：空态、fixture、溯源链、只读、limit。
// 跑法：node test/brain-panel-api-test.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-panel-'))
process.env.FEIYU_DATA_DIR = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp
process.env.DSH_HOME = path.join(tmp, '.dsh')
process.env.FEIYU_CONFIG = path.join(tmp, 'feiyu.config.json')

let bad = 0
const ok = (name, pass, detail = '') => {
  if (!pass) bad++
  console.log(`${pass ? '  ✓' : '  ✗'} ${name}${detail ? ' —— ' + detail : ''}`)
}

const writeJson = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 1))
}
const writeJsonl = (file, rows) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : ''))
}
const appendJsonl = (file, rows) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.appendFileSync(file, rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : ''))
}

/** 严格 JSON-safe：不能有 undefined / NaN / 函数 / 类实例。 */
function assertJsonSafe(name, value) {
  try {
    const walk = (v, p) => {
      if (v === undefined) throw new Error(`undefined @ ${p}`)
      if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`non-finite @ ${p}`)
      if (typeof v === 'function' || typeof v === 'bigint' || typeof v === 'symbol') throw new Error(`${typeof v} @ ${p}`)
      if (v && typeof v === 'object') {
        if (!Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype) throw new Error(`非 plain object @ ${p}`)
        for (const [k, val] of Object.entries(v)) walk(val, `${p}.${k}`)
      }
    }
    walk(value, '$')
    JSON.parse(JSON.stringify(value))
    ok(name + ' JSON-safe', true)
  } catch (e) {
    ok(name + ' JSON-safe', false, String(e?.message ?? e))
  }
}

function snapshot(dir) {
  const out = new Map()
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name)
      if (entry.isDirectory()) { walk(file); continue }
      const st = fs.statSync(file)
      out.set(path.relative(dir, file), {
        size: st.size,
        mtime: st.mtimeMs,
        hash: crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex'),
      })
    }
  }
  walk(dir)
  return out
}

const paths = await import('../tools/brain/paths.mjs')
const panel = await import('../tools/brain/panel-api.mjs')
const memoryApi = await import('../lib/memory-api.js')

const NOW = Date.now()
const TODAY = paths.dayName(new Date(NOW))
const THIS_MONTH = paths.monthName(new Date(NOW))

/* ── ① 空目录：每个 view 结构完整、数组为空、不抛 ───────────────────── */

{
  const ov = panel.overview({ now: NOW, mode: 'live' })
  ok('空目录 overview 结构', ov.mode === 'live'
    && ov.counts && ov.counts.today === 0 && ov.counts.total === 0 && ov.counts.due === 0
    && ov.counts.alarms === 0 && ov.counts.contacts === 0 && ov.counts.groups === 0
    && ov.lastStory === null && ov.lastConsolidate === null && Array.isArray(ov.errors), JSON.stringify(ov.counts))
  assertJsonSafe('overview(empty)', ov)

  const tl = panel.timeline({ now: NOW })
  ok('空目录 timeline', Array.isArray(tl.days) && tl.days.length === 0, JSON.stringify(tl.days))
  assertJsonSafe('timeline(empty)', tl)

  ok('空目录 story', panel.story(TODAY) === null)
  const jr = panel.journal({ month: THIS_MONTH })
  ok('空目录 journal', jr.month === THIS_MONTH && Array.isArray(jr.lines) && jr.lines.length === 0)
  assertJsonSafe('journal(empty)', jr)

  ok('空目录 topics', Array.isArray(panel.topics()) && panel.topics().length === 0)
  ok('空目录 review', Array.isArray(panel.review({ now: NOW })) && panel.review({ now: NOW }).length === 0)
  ok('空目录 dreams', Array.isArray(panel.dreams()) && panel.dreams().length === 0)
  ok('空目录 alarms', Array.isArray(panel.alarms()) && panel.alarms().length === 0)

  const ep = panel.episode('ep-none')
  ok('空目录 episode 不抛', ep.ep === null && ep.raw === null
    && Array.isArray(ep.trace) && ep.trace[0].kind === 'ep' && ep.trace[0].status === 'missing')
  assertJsonSafe('episode(empty)', ep)

  const viaApi = memoryApi.readMemoryView('overview', {}, { now: NOW, mode: 'live' })
  ok('适配层 overview 透传 mode', viaApi.ok === true && viaApi.view === 'overview' && viaApi.data.mode === 'live')
  const unknown = memoryApi.readMemoryView('nope', {}, { now: NOW })
  ok('适配层 未知视图 400', unknown.ok === false && unknown.status === 400)
  const viaUrl = memoryApi.readMemoryViewFromUrl('/dsh-feiyu/api/memory/v2?view=timeline&limit=1000', { now: NOW })
  ok('适配层 URL 查询串', viaUrl.ok === true && viaUrl.view === 'timeline' && Array.isArray(viaUrl.data.days))
}

/* ── ② fixture：各层都有数据 ────────────────────────────────────────── */

const t1 = NOW - 2 * 86400_000
const t2 = NOW - 60_000
const day1 = paths.dayName(new Date(t1))
const day2 = paths.dayName(new Date(t2))
const month2 = paths.monthName(new Date(t2))

const OWNER_VIS = { v: 2, cls: 'owner', aud: ['owner'] }
const GROUP_VIS = { v: 2, cls: 'group', aud: ['owner', 'group:qq:g1'] }
const ownerWho = { self: 'feiyu', others: [{ kind: 'owner', id: '1', name: '主人' }] }
const memberWho = { self: 'feiyu', others: [{ kind: 'group_member', id: '2', name: '阿强' }] }
const mkEp = (over = {}) => ({
  id: 'ep-x', at: NOW, atIso: '', who: ownerWho, where: { platform: 'qq', chat: 'qq:1', group: null },
  scope: 'private', act: 'say', gist: '一句话', quote: '一句话', feel: { valence: 0, arousal: 0.3, label: '日常' },
  salience: 0.4, novelty: 0.3, entities: [], evidence: [], srcEv: '', meta: {}, vis: OWNER_VIS, ...over,
})
const epA1 = mkEp({
  id: 'ep-a1', at: t1, day: day1, gist: '主人说想吃烤鱼', quote: '我想吃烤鱼',
  entities: ['烤鱼'], rawId: 'raw-1', srcEv: 'e1',
})
const epA2 = mkEp({
  id: 'ep-a2', at: t2, day: day2, gist: '约好周末去看海', quote: '周末去看海吧',
  entities: ['海'], rawId: 'raw-2', srcEv: 'e2',
})
const epG1 = mkEp({
  id: 'ep-g1', at: t2 + 1000, day: day2, gist: '群里有人问记忆测试怎么做', quote: '记忆测试怎么做',
  who: memberWho, where: { platform: 'qq', chat: 'qq:g1', group: 'qq:g1' }, scope: 'group', vis: GROUP_VIS,
})

appendJsonl(paths.epFile(new Date(t1)), [epA1])
appendJsonl(paths.epFile(new Date(t2)), [epA2, epG1])

writeJson(paths.storyFile(new Date(t2)), {
  v: 1, day: day2, builtAt: t2, method: 'test', input: {},
  threads: [{ id: 't1', title: '第一段：看海', bullets: [{ text: '约定周末去看海', epIds: ['ep-a2'] }] }],
  owner: { digest: '主人今天很高兴' }, open: [], journalLine: '今天聊了看海',
})
appendJsonl(paths.monthJournalFile(new Date(t2)), [
  { day: day2, rev: 1, at: t2, storyId: `story-${day2}`, hash: 'h1', text: '月志：今天聊了看海' },
])
writeJson(paths.topicsPath(), {
  v: 1, builtAt: NOW,
  nodes: [{ id: 'tp1', name: '看海', parent: null, kw: ['海', '周末'], weight: 2.5, first: t2, last: t2, epCount: 1 }],
})
appendJsonl(paths.topicLinksPath(), [{ topicId: 'tp1', epId: 'ep-a2', score: 0.9, via: 'kw', at: t2 }])
writeJson(paths.alarmsPath(), {
  items: [{
    id: 'al1', text: '提醒喝水', cue: '下午三点', action: 'send', verify: 'ack', channel: 'qq',
    state: 'pending', dueAt: NOW + 3600_000, acks: [], ref: 'ep-a2',
  }],
})
appendJsonl(paths.dreamItemsPath(), [
  { id: 'd1', day: day2, kind: 'replay', text: '梦到在海边', prov: ['ep-a2'], topics: ['tp1'], conf: 0.6 },
  { id: 'd2', day: day2, kind: 'extract', text: '梦到烤鱼', prov: ['ep-a1'], topics: [], conf: 0.5 },
])
writeJson(path.join(tmp, 'brain', 'sem', 'strength.json'), {
  'ep-a2': { strength: 0.5, hits: 2, lastHit: t2 - 86400_000, stabilityDays: 1, nextAt: NOW - 3600_000, lapses: 1, lastGrade: 3, reviews: 5 },
})
writeJson(paths.factsPath(), {
  items: [{
    id: 'f1', s: 'owner', p: 'plan.go', o: '周末去看海',
    valid: { from: t2, to: t2 + 86400_000 }, prov: ['ep-a2'], belief: { conf: 0.8, hits: 1 },
    status: 'active', source: 'owner',
  }],
})
appendJsonl(paths.rawFile(new Date(t2)), [{
  id: 'raw-2', ev: 'e2', ep: 'ep-a2', at: t2, day: day2, platform: 'qq', chat: 'qq:1',
  scope: 'private', who: { kind: 'owner', id: '1', name: '主人' }, text: '周末去看海吧', vis: OWNER_VIS,
  src: { proc: 'test' },
}])
writeJson(paths.consolidateCursorPath(), { lastRunAt: t2, lastRunIso: '', processed: 7, clusters: 1 })

{
  const ov = panel.overview({ now: NOW })
  ok('overview counts', ov.counts.total === 3 && ov.counts.today === 2
    && ov.counts.contacts === 1 && ov.counts.groups === 1, JSON.stringify(ov.counts))
  ok('overview due/alarms', ov.counts.due === 1 && ov.counts.alarms === 1, JSON.stringify(ov.counts))
  ok('overview lastStory', ov.lastStory && ov.lastStory.day === day2 && ov.lastStory.threads === 1, JSON.stringify(ov.lastStory))
  ok('overview 读 consolidation/cursor.json', ov.lastConsolidate
    && ov.lastConsolidate.lastRunAt === t2 && ov.lastConsolidate.processed === 7, JSON.stringify(ov.lastConsolidate))
  assertJsonSafe('overview(fixture)', ov)

  const tl = panel.timeline({ now: NOW, limit: 10 })
  ok('timeline 按天分组', tl.days.length === 2 && tl.days[0].day === day2
    && tl.days[0].count === 2 && tl.days[1].count === 1, JSON.stringify(tl.days.map((d) => [d.day, d.count])))
  const items = tl.days.flatMap((d) => d.items)
  ok('timeline item 形状', items.every((item) => ['id', 'at', 'who', 'text', 'scope', 'storyThread'].every((k) => k in item)))
  const a2 = tl.days[0].items.find((item) => item.id === 'ep-a2')
  ok('timeline storyThread 关联', a2 && a2.storyThread === '第一段：看海', a2?.storyThread)
  const g1 = tl.days[0].items.find((item) => item.id === 'ep-g1')
  ok('timeline 未入故事为 null', g1 && g1.storyThread === null)
  assertJsonSafe('timeline(fixture)', tl)

  const q = panel.timeline({ now: NOW, q: '烤鱼' })
  ok('timeline q 过滤', q.days.length === 1 && q.days[0].items.length === 1 && q.days[0].items[0].id === 'ep-a1')
  const range = panel.timeline({ now: NOW, from: day2, to: day2 })
  ok('timeline from/to 按天', range.days.length === 1 && range.days[0].day === day2 && range.days[0].count === 2)
  ok('timeline audienceCtx=public 过滤', panel.timeline({ now: NOW, audienceCtx: 'public' }).days.length === 0)
  ok('timeline audienceCtx=owner 全见', panel.timeline({ now: NOW, audienceCtx: 'owner' }).days.flatMap((d) => d.items).length === 3)
  const limited = panel.timeline({ now: NOW, limit: 1 })
  ok('timeline limit 取最近', limited.days.flatMap((d) => d.items).length === 1
    && limited.days[0].items[0].id === 'ep-g1')

  const st = panel.story(day2)
  ok('story 读取', st && st.day === day2 && st.threads.length === 1)
  ok('story 缺日为 null', panel.story('1999-01-01') === null)

  const jr = panel.journal({ month: month2 })
  ok('journal 月志', jr.month === month2 && jr.lines.length === 1 && jr.lines[0].text.includes('看海'), JSON.stringify(jr.lines))

  const tp = panel.topics()
  ok('topics 列表', tp.length === 1 && tp[0].id === 'tp1' && tp[0].name === '看海')
  const tree = panel.topics({ depth: 2 })
  ok('topics 树', tree.length === 1 && Array.isArray(tree[0].children))

  const epView = panel.episode('ep-a2')
  ok('episode ep', epView.ep && epView.ep.id === 'ep-a2' && epView.ep.gist.includes('看海'))
  ok('episode raw 溯源', epView.raw && epView.raw.id === 'raw-2' && epView.raw.text.includes('看海'))
  ok('episode trace raw ok', epView.trace.some((t) => t.kind === 'raw' && t.status === 'ok'))
  ok('episode story/topic/fact/alarm', Boolean(epView.story)
    && epView.topics.some((t) => t.id === 'tp1')
    && epView.facts.some((f) => f.id === 'f1')
    && epView.alarms.some((a) => a.id === 'al1'))
  ok('episode trace 链', ['raw', 'ep', 'story', 'topic', 'fact', 'alarm'].every((kind) => epView.trace.some((t) => t.kind === kind)),
    JSON.stringify(epView.trace.map((t) => t.kind + ':' + t.status)))
  assertJsonSafe('episode(fixture)', epView)

  const noRaw = panel.episode('ep-a1')
  ok('episode raw 缺失标 missing 不抛', noRaw.ep && noRaw.raw === null
    && noRaw.trace[0].kind === 'raw' && noRaw.trace[0].status === 'missing', JSON.stringify(noRaw.trace[0]))
  const noEp = panel.episode('ep-nope')
  ok('episode 不存在不抛', noEp.ep === null && noEp.trace[0].status === 'missing')

  const rv = panel.review({ now: NOW })
  ok('review 默认待复习+衰退', rv.length === 1 && rv[0].id === 'ep-a2' && rv[0].text.includes('看海'), JSON.stringify(rv.map((r) => r.id)))
  ok('review state 过滤', panel.review({ state: 'due', now: NOW }).length === 1
    && panel.review({ state: 'decayed', now: NOW }).length === 1
    && panel.review({ state: 'all', now: NOW }).length === 1)
  assertJsonSafe('review(fixture)', rv)

  const dr = panel.dreams()
  ok('dreams 尾部', dr.length === 2 && dr[1].id === 'd2', JSON.stringify(dr.map((d) => d.id)))
  ok('dreams limit', panel.dreams({ limit: 1 }).length === 1 && panel.dreams({ limit: 1 })[0].id === 'd2')
  assertJsonSafe('dreams(fixture)', dr)

  const al = panel.alarms()
  ok('alarms 脱敏字段', al.length === 1 && Object.keys(al[0]).sort().join(',') === 'acks,dueAt,id,state,text'
    && !('cue' in al[0]) && !('action' in al[0]) && !('channel' in al[0]), JSON.stringify(al[0]))
  ok('alarms state 过滤', panel.alarms({ state: 'pending' }).length === 1 && panel.alarms({ state: 'done' }).length === 0)
  assertJsonSafe('alarms(fixture)', al)

  const viaTimeline = memoryApi.readMemoryView('timeline', { limit: '1' }, { now: NOW })
  ok('适配层 timeline limit', viaTimeline.ok === true
    && viaTimeline.data.days.reduce((n, d) => n + d.count, 0) === 1)
  const viaDream = memoryApi.readMemoryView('dream', { limit: '1' }, { now: NOW })
  ok('适配层 dream 别名', viaDream.ok === true && viaDream.view === 'dream' && viaDream.data.length === 1)
}

/* ── ③ 只读：调用前后 fixture 文件内容与 mtime 不变 ─────────────────── */

{
  const before = snapshot(tmp)
  panel.overview({ now: NOW })
  panel.timeline({ now: NOW, limit: 200 })
  panel.story(day2)
  panel.journal({ month: month2, lines: 200 })
  panel.topics({ depth: 2 })
  panel.episode('ep-a2')
  panel.episode('ep-a1')
  panel.review({ state: 'all', now: NOW })
  panel.dreams({ limit: 200 })
  panel.alarms({ state: 'all' })
  memoryApi.readMemoryViewFromUrl(`/dsh-feiyu/api/memory/v2?view=episode&id=ep-a2`, { now: NOW })
  const after = snapshot(tmp)
  ok('只读：内容与 mtime 完全不变', JSON.stringify([...before]) === JSON.stringify([...after]),
    `文件 ${before.size} 个`)
}

/* ── ④ 单条文本截断（ep 原文 ≤400 / timeline ≤200） ─────────────────── */

{
  appendJsonl(paths.epFile(new Date(NOW)), [mkEp({
    id: 'ep-long', at: NOW - 2000, day: TODAY, gist: '长'.repeat(1000), quote: '引'.repeat(1000),
    rawId: 'raw-long', srcEv: 'elong',
  })])
  appendJsonl(paths.rawFile(new Date(NOW)), [{
    id: 'raw-long', ev: 'elong', ep: 'ep-long', at: NOW - 2000, day: TODAY, platform: 'qq', chat: 'qq:1',
    scope: 'private', who: { kind: 'owner', id: '1', name: '主人' }, text: '原'.repeat(1000), vis: OWNER_VIS,
  }])
  const longView = panel.episode('ep-long')
  ok('ep 原文 ≤400 字', longView.ep && longView.ep.gist.length <= 400 && longView.ep.quote.length <= 400
    && longView.raw && longView.raw.text.length <= 400, `${longView.ep?.gist.length}/${longView.raw?.text.length}`)
  const longTimeline = panel.timeline({ now: NOW, q: '长' })
  ok('timeline 单条 ≤200 字', longTimeline.days.every((d) => d.items.every((item) => item.text.length <= 200)))
}

/* ── ⑤ limit > 200 一律截到 200 ─────────────────────────────────────── */

{
  appendJsonl(paths.dreamItemsPath(), Array.from({ length: 250 }, (_, i) => ({
    id: `db-${i}`, day: day2, kind: 'replay', text: `批量梦 ${i}`, prov: [], topics: [], conf: 0.5,
  })))
  const manyDreams = panel.dreams({ limit: 1000 })
  ok('dreams >200 截到 200', manyDreams.length === 200, String(manyDreams.length))

  appendJsonl(paths.epFile(new Date(NOW)), Array.from({ length: 250 }, (_, i) => mkEp({
    id: `ep-bulk-${i}`, at: NOW - i * 1000, day: TODAY, gist: `批量情景 ${i}`, quote: '',
    rawId: '', srcEv: '',
  })))
  const manyTimeline = panel.timeline({ now: NOW, limit: 1000 })
  const total = manyTimeline.days.reduce((n, d) => n + d.count, 0)
  ok('timeline >200 截到 200', total === 200, String(total))

  const strength = {}
  for (let i = 0; i < 250; i++) {
    strength[`ep-bulk-${i}`] = { strength: 0.5, hits: 1, lastHit: NOW - 1000, nextAt: NOW - 1000, lapses: 0, lastGrade: 3, reviews: 1 }
  }
  writeJson(path.join(tmp, 'brain', 'sem', 'strength.json'), strength)
  const manyReview = panel.review({ state: 'all', now: NOW })
  ok('review >200 截到 200', manyReview.length === 200, String(manyReview.length))

  assertJsonSafe('timeline(limit)', manyTimeline)
  assertJsonSafe('review(limit)', manyReview)
}

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
