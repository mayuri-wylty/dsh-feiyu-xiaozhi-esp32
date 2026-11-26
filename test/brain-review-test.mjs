// brain 复习测试（T11）：旧字段兼容、间隔递增、到期/衰减/渐忘、受众过滤、层关闭。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-review-'))
process.env.FEIYU_DATA_DIR = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp
process.env.DSH_HOME = path.join(tmp, '.dsh')
process.env.FEIYU_CONFIG = path.join(tmp, 'feiyu.config.json')
process.env.FEIYU_BRAIN_MIRROR = '0'

let bad = 0
const ok = (name, pass, detail = '') => {
  if (!pass) bad++
  console.log(`${pass ? '  ✓' : '  ✗'} ${name}${detail ? ' —— ' + detail : ''}`)
}
const setCfg = (obj) => fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify(obj))

const wire = await import('../tools/brain/wire.mjs')
const episode = await import('../tools/brain/episode.mjs')
const paths = await import('../tools/brain/paths.mjs')
const vis = await import('../tools/brain/visibility.mjs')
const review = await import('../tools/brain/review.mjs')
const { appendJsonl, ensureDir } = await import('../tools/brain/json.mjs')

const T0 = new Date(2026, 10, 26, 8, 0, 0, 0).getTime()
const DAY = 86400_000
const strengthFile = path.join(paths.semDir(), 'strength.json')
const readStrength = () => JSON.parse(fs.readFileSync(strengthFile, 'utf8'))
const writeStrength = (obj) => {
  ensureDir(paths.semDir())
  fs.writeFileSync(strengthFile, JSON.stringify(obj, null, 1), 'utf8')
}

const eps = []
function addEp(input) {
  const n = wire.normalize(input, { ownerIds: ['1'] })
  if (!n.ok) throw new Error(`normalize 失败：${n.reason}`)
  const ep = episode.makeEpisode(n.event)
  ep.vis = n.event.vis
  appendJsonl(paths.epFile(new Date(ep.at)), ep)
  eps.push(ep)
  return ep
}
const a1 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', role: 'user', text: '联系人A的暗号是蓝色鲸鱼', at: T0 })
const b1 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B', role: 'user', text: '联系人B的暗号是红色月亮', at: T0 + 60_000 })
const o1 = addEp({ proc: 'qq', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '主人说腰有点疼', isOwner: true, at: T0 + 120_000 })

const ctxA = vis.contextOf({ platform: 'wechat', chatId: 'wxid_A' })
const ctxB = vis.contextOf({ platform: 'wechat', chatId: 'wxid_B' })
const ctxOwner = vis.contextOf({ platform: 'qq', chatId: 'qq:1', userId: '1', isOwner: true })

/* ① 空库 ---------------------------------------------------------------- */
ok('空库 due 为空', review.due({ now: T0 }).length === 0)
ok('空库 fading 为空', review.fading({ now: T0 }).length === 0)
const run0 = review.run({ now: T0 })
ok('空库 run 不抛、reviewed=0', run0.reviewed === 0 && run0.due === 0, JSON.stringify(run0))
ok('空库 promptBlock 为空', review.promptBlock({ now: T0 }) === '')
ok('空库 stateOf 返回 null', review.stateOf('nope') === null)
ok('空库 stats 全 0', review.stats({ now: T0 }).rows === 0)

/* ② touch：新字段 + 旧字段兼容 ----------------------------------------- */
const t1 = review.touch([a1.id], { grade: 5, now: T0 })
ok('touch 写入一条', t1.touched === 1, JSON.stringify(t1))
const s1 = review.stateOf(a1.id)
ok('新字段齐全（stabilityDays/nextAt/reviews/streak/lastGrade）',
  s1.stabilityDays === 1 && s1.nextAt === T0 + DAY && s1.reviews === 1 && s1.streak === 1 && s1.lastGrade === 5,
  JSON.stringify(s1))
ok('strength 提升、hits=1、lastHit 正确', s1.strength === 1.3 && s1.hits === 1 && s1.lastHit === T0, JSON.stringify({ strength: s1.strength, hits: s1.hits, lastHit: s1.lastHit }))
ok('旧字段仍在文件里（strength/hits/lastHit）',
  ['strength', 'hits', 'lastHit'].every((k) => k in readStrength()[a1.id]), JSON.stringify(readStrength()[a1.id]))

// 旧行（只有旧字段 + 自定义字段）经 touch 不丢字段
writeStrength({ ...readStrength(), [b1.id]: { strength: 0.5, hits: 3, lastHit: T0 - DAY, custom: 'keep-me' } })
review.touch([b1.id], { grade: 4, now: T0 })
const sB = review.stateOf(b1.id)
ok('旧行 touch 后 hits/lastHit 正常演进', sB.hits === 4 && sB.lastHit === T0 && sB.strength === 0.7, JSON.stringify(sB))
ok('旧行未知字段不丢', readStrength()[b1.id].custom === 'keep-me')
ok('旧行补齐新字段', sB.reviews === 1 && sB.stabilityDays === 1 && sB.nextAt === T0 + DAY && sB.lastGrade === 4)

/* ③ due：到期判断、旧行兜底、limit ------------------------------------- */
ok('刚复习过 → 未到期', !review.due({ now: T0 + 1000 }).some((r) => r.id === a1.id))
ok('过了间隔 → 到期', review.due({ now: T0 + 2 * DAY }).some((r) => r.id === a1.id))
writeStrength({
  ...readStrength(),
  legacyLow: { strength: 0.5, hits: 2, lastHit: T0 },
  legacyHigh: { strength: 1.2, hits: 2, lastHit: T0 },
})
const dueLegacy = review.due({ now: T0 + 1000 })
ok('旧行无 nextAt：strength<0.85 视为到期', dueLegacy.some((r) => r.id === 'legacyLow'))
ok('旧行无 nextAt：strength>=0.85 不到期', !dueLegacy.some((r) => r.id === 'legacyHigh'))
ok('due limit 生效', review.due({ now: T0 + 2 * DAY, limit: 1 }).length === 1)

/* ④ run：dryRun / chatFn / 规则回落 ------------------------------------ */
const beforeRun = fs.readFileSync(strengthFile, 'utf8')
const dry = review.run({ now: T0 + 2 * DAY, dryRun: true })
ok('dryRun 不动文件', fs.readFileSync(strengthFile, 'utf8') === beforeRun && dry.dryRun === true && dry.reviewed === 0 && dry.due > 0, JSON.stringify({ due: dry.due }))
ok('dryRun 给出计划 grade', dry.items.every((x) => Number.isInteger(x.grade) && x.grade >= 0 && x.grade <= 5))

const prompts = []
const runLlm = review.run({
  now: T0 + 2 * DAY,
  chatFn: (messages) => {
    prompts.push(messages.map((m) => m.content).join('\n'))
    return JSON.stringify({ grade: 5 })
  },
})
ok('run 调 chatFn 并按 grade 复习', runLlm.reviewed > 0 && runLlm.llmCalls === runLlm.due && prompts.length === runLlm.due, JSON.stringify({ reviewed: runLlm.reviewed, due: runLlm.due, llmCalls: runLlm.llmCalls }))
const sA2 = review.stateOf(a1.id)
ok('第二次成功复习：streak=2、间隔 2 天、nextAt 前移', sA2.streak === 2 && sA2.stabilityDays === 2 && sA2.nextAt === (T0 + 2 * DAY) + 2 * DAY, JSON.stringify(sA2))

const runBad = review.run({ now: T0 + 20 * DAY, chatFn: () => '不是 JSON' })
ok('chatFn 坏返回 → 规则评分仍复习', runBad.reviewed > 0 && runBad.llmCalls > 0, JSON.stringify({ reviewed: runBad.reviewed, llmCalls: runBad.llmCalls }))

const beforeLapse = review.stateOf(b1.id)
review.touch([b1.id], { grade: 1, now: T0 + 21 * DAY })
const lapse = review.stateOf(b1.id)
ok('grade<3 → lapses+1、streak 归零、间隔回第一档',
  lapse.lapses === beforeLapse.lapses + 1 && lapse.streak === 0 && lapse.stabilityDays === 1 && lapse.nextAt === (T0 + 21 * DAY) + DAY,
  JSON.stringify(lapse))
ok('grade<3 → strength 打折（不低于下限）', lapse.strength < beforeLapse.strength && lapse.strength >= 0.05, `${beforeLapse.strength} -> ${lapse.strength}`)

/* ⑤ decay：每天一次、不碰 nextAt -------------------------------------- */
writeStrength({
  ...readStrength(),
  fade10: { strength: 1, hits: 9, lastHit: T0 - 10 * DAY, nextAt: T0 + 5 * DAY, stabilityDays: 8 },
  noHit: { strength: 1, hits: 0, lastHit: 0 },
})
const d1 = review.decay({ now: T0 })
const decayedRow = readStrength().fade10
ok('decay 按天数衰减 strength（0.97^10）', Math.abs(decayedRow.strength - 0.737) < 0.005 && d1.decayed >= 1, JSON.stringify({ d1, strength: decayedRow.strength }))
ok('decay 不改变 nextAt', decayedRow.nextAt === T0 + 5 * DAY && decayedRow.stabilityDays === 8)
ok('decay 跳过没有 lastHit 的行', readStrength().noHit.strength === 1)
const d2 = review.decay({ now: T0 + 60_000 })
ok('同一天第二次 decay 不再衰减', d2.decayed === 0 && readStrength().fade10.strength === decayedRow.strength, JSON.stringify(d2))
const d3 = review.decay({ now: T0 + DAY })
ok('隔天再 decay 可以继续', d3.decayed >= 1)

/* ⑥ fading / promptBlock / stats --------------------------------------- */
writeStrength({
  ...readStrength(),
  [a1.id]: { strength: 1, hits: 5, lastHit: T0, nextAt: T0 - 1000, stabilityDays: 1 },
  [b1.id]: { strength: 1, hits: 5, lastHit: T0, nextAt: T0 - 1000, stabilityDays: 1 },
  [o1.id]: { strength: 1, hits: 5, lastHit: T0, nextAt: T0 - 1000, stabilityDays: 1 },
  weak: { strength: 0.2, hits: 1, lastHit: T0 - 30 * DAY, nextAt: T0 - DAY, stabilityDays: 1 },
})
const fade = review.fading({ limit: 2, now: T0 })
ok('fading 按 strength 升序', fade.length === 2 && fade[0].strength <= fade[1].strength, JSON.stringify(fade.map((x) => ({ id: x.id, strength: x.strength }))))
ok('fading 带原文 gist', fade.some((x) => x.id === 'weak' && typeof x.gist === 'string'))
ok('fading limit 生效', review.fading({ limit: 1, now: T0 }).length === 1)

const blockOwner = review.promptBlock({ audienceCtx: ctxOwner, now: T0, limit: 6 })
const blockB = review.promptBlock({ audienceCtx: ctxB, now: T0, limit: 6 })
const blockA = review.promptBlock({ audienceCtx: ctxA, now: T0, limit: 6 })
ok('主人复习槽含 A/B/主人', blockOwner.includes('蓝色鲸鱼') && blockOwner.includes('红色月亮') && blockOwner.includes('腰有点疼'), blockOwner)
ok('B 复习槽只有 B（跨联系人不可见）', blockB.includes('红色月亮') && !blockB.includes('蓝色鲸鱼') && !blockB.includes('腰有点疼'), blockB)
ok('A 复习槽只有 A', blockA.includes('蓝色鲸鱼') && !blockA.includes('红色月亮'), blockA)
ok('不传 audienceCtx 默认主人', review.promptBlock({ now: T0, limit: 6 }).includes('蓝色鲸鱼'))
ok('promptBlock limit 生效', review.promptBlock({ audienceCtx: ctxOwner, now: T0, limit: 1 }).split('\n').length === 1)

const st = review.stats({ now: T0 })
ok('stats 统计 rows/due/fading/avgStrength', st.rows >= 4 && st.due >= 4 && st.fading >= 1 && st.avgStrength > 0, JSON.stringify(st))

/* ⑦ 层关闭 ------------------------------------------------------------- */
const beforeOff = fs.readFileSync(strengthFile, 'utf8')
setCfg({ brain: { layers: { review: false } } })
const offTouch = review.touch(['new-row'], { grade: 5, now: T0 })
ok('review=false：touch no-op 且不写盘', offTouch.off === true && offTouch.touched === 0 && fs.readFileSync(strengthFile, 'utf8') === beforeOff)
ok('review=false：due/fading 为空', review.due({ now: T0 }).length === 0 && review.fading({ now: T0 }).length === 0)
ok('review=false：run 返回 off', review.run({ now: T0 }).off === true)
ok('review=false：decay 返回 off', review.decay({ now: T0 + 2 * DAY }).off === true)
ok('review=false：promptBlock 为空', review.promptBlock({ now: T0 }) === '')
ok('review=false：stats 标记 off', review.stats({ now: T0 }).off === true)
ok('review=false：文件一字节未变', fs.readFileSync(strengthFile, 'utf8') === beforeOff)
setCfg({})
ok('重新开启后状态还在', review.stateOf(a1.id)?.strength === 1)

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
