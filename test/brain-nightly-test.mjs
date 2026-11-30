// brain 夜间调度测试（T14）：顺序执行、单步失败不拖垮后续、catchUp 只补没跑过的天、
// status 记账、分层开关跳过、dryRun 不落 meta。全部数据落在临时 FEIYU_DATA_DIR。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-nightly-'))
const CONFIG = path.join(tmp, 'feiyu.config.json')
process.env.FEIYU_DATA_DIR = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp
process.env.DSH_HOME = path.join(tmp, '.dsh')
process.env.FEIYU_CONFIG = CONFIG
process.env.FEIYU_BRAIN_MIRROR = '0'

let bad = 0
const ok = (name, pass, detail = '') => {
  if (!pass) bad++
  console.log(`${pass ? '  ✓' : '  ✗'} ${name}${detail ? ' —— ' + detail : ''}`)
}
const setCfg = (obj) => fs.writeFileSync(CONFIG, JSON.stringify(obj))

const wire = await import('../tools/brain/wire.mjs')
const episode = await import('../tools/brain/episode.mjs')
const paths = await import('../tools/brain/paths.mjs')
const story = await import('../tools/brain/story.mjs')
const nightly = await import('../tools/brain/nightly.mjs')
const { appendJsonl } = await import('../tools/brain/json.mjs')

const D = (d, h = 23, m = 0) => new Date(2026, 10, d, h, m, 0, 0).getTime()      // 2026-11-dd
const DEC = (d, h = 23, m = 0) => new Date(2026, 11, d, h, m, 0, 0).getTime()   // 2026-12-dd
const AT26 = D(26)
const { config } = await import('../tools/lib/config.mjs')
const nightlyAt = () => String(config().brain?.nightly?.at || '23:00')
/** 与 nightly 同一口径：某天的夜间时刻（读 brain.nightly.at）。 */
const slotAt = (day) => {
  const [h, m] = nightlyAt().split(':').map(Number)
  return new Date(2026, 10, day, h || 0, m || 0, 0, 0).getTime()
}
const dreamFileDec = (d) => paths.dreamFile(new Date(2026, 11, d, 12, 0, 0))
const META = () => path.join(paths.metaDir(), 'nightly.json')
const readMeta = () => JSON.parse(fs.readFileSync(META(), 'utf8'))
const storyFile = (d) => paths.storyFile(new Date(2026, 10, d, 12, 0, 0))
const dreamFile = (d) => paths.dreamFile(new Date(2026, 10, d, 12, 0, 0))

// 两天的情景：夜跑 story 应该只做"昨天"（11-25）。
function addEp(input) {
  const n = wire.normalize(input, { ownerIds: ['1'] })
  if (!n.ok) throw new Error(`normalize 失败：${n.reason}`)
  const ep = episode.makeEpisode(n.event)
  ep.vis = n.event.vis
  appendJsonl(paths.epFile(new Date(ep.at)), ep)
}
addEp({ proc: 'qq', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '主人说今天在改记忆模块', isOwner: true, at: new Date(2026, 10, 25, 10, 0, 0, 0).getTime() })
addEp({ proc: 'qq', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '主人说明天要跑夜间任务', isOwner: true, at: new Date(2026, 10, 25, 10, 5, 0, 0).getTime() })

/* ① 正常跑：顺序 story→journal→review→consolidate→dream→lexicon→kag→vector -- */
const ORDER = ['story', 'journal', 'review', 'consolidate', 'dream', 'lexicon', 'kag', 'vector']
const r1 = nightly.run({ now: AT26 })
ok('run 返回 order/results/at', Array.isArray(r1.order) && Array.isArray(r1.results) && r1.at === AT26)
ok('默认顺序 story→journal→review→consolidate→dream→lexicon→kag→vector',
  JSON.stringify(r1.order) === JSON.stringify(ORDER)
  && JSON.stringify(r1.results.map((x) => x.step)) === JSON.stringify(r1.order),
  JSON.stringify(r1.results.map((x) => x.step)))
ok('八步都成功（vector 默认层关 → skipped）', r1.results.every((x) => x.ok === true), JSON.stringify(r1.results.map((x) => [x.step, x.ok, x.error])))
const storyStep = r1.results.find((x) => x.step === 'story')
ok('story 跑的是昨天（11-25）', storyStep.day === '2026-11-25' && fs.existsSync(storyFile(25)), JSON.stringify(storyStep))
ok('story 产出了 thread', storyStep.threads >= 1 && story.get('2026-11-25')?.threads?.length === storyStep.threads)
const journalStep = r1.results.find((x) => x.step === 'journal')
ok('L3 月志：故事被追加进 2026-11 月志', journalStep.day === '2026-11-25' && fs.existsSync(paths.monthJournalFile(new Date(2026, 10, 15))), JSON.stringify(journalStep))
const lexStep = r1.results.find((x) => x.step === 'lexicon')
ok('L4 词典/话题真的落盘', fs.existsSync(paths.termsPath()) && fs.existsSync(paths.topicsPath()) && Number(lexStep.terms) > 0, JSON.stringify(lexStep))
const kagStep = r1.results.find((x) => x.step === 'kag')
ok('L5 KAG 图真的落盘', fs.existsSync(paths.kagGraphPath()) && typeof kagStep.nodes === 'number' && typeof kagStep.edges === 'number', JSON.stringify(kagStep))
ok('vector 默认关 → skipped（层没开就不写盘）', r1.results.find((x) => x.step === 'vector')?.skipped === true && r1.results.find((x) => x.step === 'vector')?.reason === 'layer-off')
const consStep = r1.results.find((x) => x.step === 'consolidate')
ok('consolidate 处理了 ep', consStep.processed >= 2, JSON.stringify(consStep))
ok('consolidate 后重建图式/能力（live 装配要吃）',
  fs.existsSync(path.join(paths.semDir(), 'schemata.json')) && fs.existsSync(path.join(paths.semDir(), 'competence.json'))
  && typeof consStep.schema === 'number' && typeof consStep.competence === 'number',
  JSON.stringify({ schema: consStep.schema, competence: consStep.competence }))
const dreamStep = r1.results.find((x) => x.step === 'dream')
ok('dream 写了当天（11-26）文件', dreamStep.written === true && dreamStep.day === '2026-11-26' && fs.existsSync(dreamFile(26)), JSON.stringify(dreamStep))
ok('meta/nightly.json 记了 lastDay/lastAt', readMeta().lastDay === '2026-11-26' && readMeta().lastAt === AT26, JSON.stringify({ lastDay: readMeta().lastDay, lastAt: readMeta().lastAt }))

/* ② 同一天重跑：story 跳过已存在，不重复造文件 --------------------------- */
const builtAt = story.get('2026-11-25').builtAt
const dreamRowsBefore = fs.existsSync(paths.dreamItemsPath())
  ? fs.readFileSync(paths.dreamItemsPath(), 'utf8').split('\n').filter(Boolean).length : 0
const r2 = nightly.run({ now: AT26 + 10 * 60_000 })
const storyAgain = r2.results.find((x) => x.step === 'story')
ok('story 已存在 → skipped=exists', storyAgain.skipped === true && storyAgain.reason === 'exists', JSON.stringify(storyAgain))
ok('story 文件没有被重写', story.get('2026-11-25').builtAt === builtAt)
const dreamRowsAfter = fs.readFileSync(paths.dreamItemsPath(), 'utf8').split('\n').filter(Boolean).length
ok('dream 同日重跑不堆重复行', dreamRowsAfter === dreamRowsBefore, `${dreamRowsBefore} → ${dreamRowsAfter}`)

/* ③ status ------------------------------------------------------------- */
const st = nightly.status()
ok('status.lastDay/lastAt 正确', st.lastDay === '2026-11-26' && st.lastAt === AT26 + 10 * 60_000, JSON.stringify({ lastDay: st.lastDay, lastAt: st.lastAt }))
ok('status.order/layers 正确', JSON.stringify(st.order) === JSON.stringify(ORDER)
  && st.layers.daily === true && st.layers.review === true && st.layers.dream === true, JSON.stringify(st.layers))
ok('status.enabled=true', st.enabled === true)

/* ④ 分层关闭：对应步骤 skipped，其他照跑 -------------------------------- */
setCfg({ brain: { layers: { daily: false, review: false, dream: false } } })
const off = nightly.run({ now: DEC(2, 23, 0) })
const by = Object.fromEntries(off.results.map((x) => [x.step, x]))
ok('layers.daily=false → story skipped', by.story?.skipped === true && by.story?.reason === 'layer-off')
ok('layers.review=false → review skipped', by.review?.skipped === true && by.review?.reason === 'layer-off')
ok('layers.dream=false → dream skipped', by.dream?.skipped === true && by.dream?.reason === 'layer-off')
ok('consolidate 没有层开关，仍然跑', by.consolidate?.ok === true && !by.consolidate?.skipped)
ok('层关闭时不会写 12-02 的梦', !fs.existsSync(dreamFileDec(2)))
setCfg({})

/* ⑤ 单步失败不拖垮后续（用 deps 注入一个坏 story 步骤） ------------------ */
let storyCalled = 0
const badStory = {
  get: () => null,
  buildDay: () => { storyCalled++; throw new Error('boom-story') },
}
const failed = nightly.run({ now: DEC(1), deps: { story: badStory } })
ok('坏的 story 步骤被调用', storyCalled === 1)
ok('story 记 error 且 ok=false', failed.results[0].step === 'story' && failed.results[0].ok === false && /boom-story/.test(failed.results[0].error), JSON.stringify(failed.results[0]))
ok('后续步骤照跑（journal/review/consolidate/dream/lexicon/kag/vector）', failed.results.length === 8 && failed.results.slice(1).every((x) => x.ok === true && !x.error), JSON.stringify(failed.results.slice(1).map((x) => [x.step, x.ok])))
ok('失败的一天仍然写梦（后续步骤没被拖垮）', fs.existsSync(dreamFileDec(1)))
ok('历史里如实记了失败', readMeta().history['2026-12-01']?.ok === false && readMeta().history['2026-12-01']?.steps?.[0]?.error.includes('boom-story'))

/* ⑥ catchUp：只补没跑过的天，从旧到新 ----------------------------------- */
// 预置 11-20..11-25 已跑过（真实部署里这些天早就跑完了），26 已由 ① 跑过。
const metaSeed = readMeta()
for (let d = 20; d <= 25; d++) metaSeed.history[`2026-11-${d}`] = { at: D(d), ranAt: D(d), ok: true, steps: [] }
fs.writeFileSync(META(), JSON.stringify(metaSeed, null, 1))

const cuAt = slotAt(29) - 3600_000                      // 11-29 的夜间时刻前一小时：睡过 27、28 两晚
const cu = nightly.catchUp({ now: cuAt })
ok('catchUp 只补 11-27/11-28 两天', JSON.stringify(cu.ran.map((x) => x.day)) === JSON.stringify(['2026-11-27', '2026-11-28']),
  JSON.stringify({ ran: cu.ran.map((x) => x.day), skipped: cu.skipped.map((x) => x.day) }))
ok('补跑按旧→新执行', cu.ran[0].day < cu.ran[1].day)
ok('已跑过的天只记录 skipped=done', cu.skipped.some((x) => x.day === '2026-11-26' && x.reason === 'done'))
ok('补跑写出 11-27/11-28 的梦', fs.existsSync(dreamFile(27)) && fs.existsSync(dreamFile(28)))
ok('补跑写出对应故事（27 做 26、28 做 27）', fs.existsSync(storyFile(26)) && fs.existsSync(storyFile(27)))
ok('catchUp 后 lastDay=11-28', readMeta().lastDay === '2026-11-28' && readMeta().lastAt === slotAt(28),
  JSON.stringify({ lastDay: readMeta().lastDay, lastAt: readMeta().lastAt, expect: slotAt(28) }))

const cuAgain = nightly.catchUp({ now: cuAt })
ok('重复 catchUp 不重复跑', cuAgain.ran.length === 0, JSON.stringify(cuAgain.ran.map((x) => x.day)))
ok('重复 catchUp 把它们记为 done', ['2026-11-27', '2026-11-28'].every((d) => cuAgain.skipped.some((x) => x.day === d && x.reason === 'done')))

/* ⑦ maxCatchUpDays 限制窗口 --------------------------------------------- */
const beforeSlot30 = slotAt(30) - 3600_000            // 11-30 的夜间时刻前一小时
setCfg({ brain: { nightly: { maxCatchUpDays: 1 } } })
const cuN1 = nightly.catchUp({ now: beforeSlot30 })    // 1 天窗口里只有 11-30，且还没到点
ok('maxCatchUpDays=1 → 11-30 未到点，不跑', cuN1.ran.length === 0, JSON.stringify(cuN1.ran.map((x) => x.day)))
setCfg({ brain: { nightly: { maxCatchUpDays: 2 } } })
const cuN2 = nightly.catchUp({ now: beforeSlot30 })    // 窗口 = 11-30（未到点）+ 11-29（缺）
ok('maxCatchUpDays=2 → 补 11-29', JSON.stringify(cuN2.ran.map((x) => x.day)) === JSON.stringify(['2026-11-29']), JSON.stringify(cuN2.ran.map((x) => x.day)))
setCfg({})

/* ⑧ 自定义顺序 ----------------------------------------------------------- */
setCfg({ brain: { nightly: { order: ['dream', 'story'] } } })
const custom = nightly.run({ now: DEC(3, 23, 0) })
ok('自定义顺序被遵守', JSON.stringify(custom.order) === JSON.stringify(['dream', 'story'])
  && JSON.stringify(custom.results.map((x) => x.step)) === JSON.stringify(['dream', 'story']))
ok('自定义顺序只跑列出的步骤', custom.results.length === 2)
setCfg({})

/* ⑨ dryRun：不落 meta、不写盘 ------------------------------------------- */
const metaBefore = fs.readFileSync(META(), 'utf8')
const dry = nightly.run({ now: DEC(4, 23, 0), dryRun: true })
ok('dryRun 仍然给出八步结果', dry.results.length === 8 && dry.results.every((x) => x.ok === true))
ok('dryRun 的 dream 明确 written=false', dry.results.find((x) => x.step === 'dream')?.written === false)
ok('dryRun 不写 12-04 的梦', !fs.existsSync(dreamFileDec(4)))
ok('dryRun 不改 meta', fs.readFileSync(META(), 'utf8') === metaBefore)

/* ⑩ nightly.enabled=false → 整体 no-op ---------------------------------- */
setCfg({ brain: { nightly: { enabled: false } } })
const disabled = nightly.run({ now: DEC(5, 23, 0) })
ok('nightly 关闭 → reason=nightly-off 且不跑步骤', disabled.ok === false && disabled.reason === 'nightly-off' && disabled.results.length === 0)
ok('nightly 关闭时 catchUp 也 no-op', nightly.catchUp({ now: DEC(5, 23, 0) }).ran.length === 0)
ok('status.enabled=false', nightly.status().enabled === false)
setCfg({})

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
