// brain 评测门禁测试（T21）：指标计算（确定性 fixture）、按受众筛题、空库。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-eval-'))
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

const wire = await import('../tools/brain/wire.mjs')
const episode = await import('../tools/brain/episode.mjs')
const paths = await import('../tools/brain/paths.mjs')
const vis = await import('../tools/brain/visibility.mjs')
const evalM = await import('../tools/brain/eval.mjs')
const { appendJsonl } = await import('../tools/brain/json.mjs')

/* ① 指标计算：确定性 fixture ------------------------------------------- */
const fixture = [
  { expect: 'a', ids: ['a'] },                    // 第 1 名
  { expect: 'b', ids: ['x', 'b'] },               // 第 2 名
  { expect: 'c', ids: ['x', 'y', 'z', 'w', 'v', 'u', 'c'] }, // 第 7 名（Recall@6 不算）
  { expect: 'd', ids: [] },                       // 没召回
]
const m6 = evalM.computeMetrics(fixture, { k: 6 })
ok('fixture：n=4', m6.n === 4)
ok('fixture：Recall@6 = 2/4', m6.recallAt6 === 0.5 && m6.recallAtK === 0.5, JSON.stringify(m6))
ok('fixture：MRR = (1 + 1/2 + 1/7) / 4 = 0.411', m6.mrr === 0.411, `${m6.mrr}`)
ok('fixture：hits 只数前 k', m6.hits === 2)
const m1 = evalM.computeMetrics(fixture, { k: 1 })
ok('k=1 时 recallAtK = 1/4，Recall@6 不变', m1.recallAtK === 0.25 && m1.recallAt6 === 0.5, JSON.stringify(m1))
const m0 = evalM.computeMetrics([], { k: 6 })
ok('空 fixture：n=0、指标为 0（不除零）', m0.n === 0 && m0.recallAt6 === 0 && m0.mrr === 0 && m0.recallAtK === 0, JSON.stringify(m0))
const mRank = evalM.computeMetrics([{ expect: 'b', ids: ['a', 'b'] }])
ok('位置从 1 开始计 MRR', mRank.mrr === 0.5)

/* ② 空库 ---------------------------------------------------------------- */
const runEmpty = evalM.run({ queries: [], now: Date.now() })
ok('空查询集：n=0、指标为 0', runEmpty.n === 0 && runEmpty.recallAt6 === 0 && runEmpty.mrr === 0, JSON.stringify(runEmpty))
ok('空库 buildQueries 不抛', Array.isArray(evalM.buildQueries({ limit: 10, now: Date.now() })))

/* ③ 合成语料 + 按受众筛题 ---------------------------------------------- */
const DAY = 86400_000
const T0 = Date.now() - 3 * DAY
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
const a1 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', role: 'user', text: '联系人A的暗号是蓝色鲸鱼，周六见', at: T0 })
const b1 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B', role: 'user', text: '联系人B的暗号是红色月亮，最近在搬家', at: T0 + 60_000 })
const o1 = addEp({ proc: 'qq', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '主人最近在学量子力学', isOwner: true, at: T0 + 120_000 })

const ctxA = vis.contextOf({ platform: 'wechat', chatId: 'wxid_A' })
const ctxB = vis.contextOf({ platform: 'wechat', chatId: 'wxid_B' })
const ctxOwner = vis.contextOf({ platform: 'qq', chatId: 'qq:1', userId: '1', isOwner: true })
const ctxPublic = vis.contextOf({ platform: 'bili', chatId: 'bili:1' })

const queries = [
  { id: 'q-a', cues: '蓝色鲸鱼', expect: a1.id },
  { id: 'q-b', cues: '红色月亮', expect: b1.id },
]

const runNoCtx = evalM.run({ queries, now: Date.now() })
ok('不传 audienceCtx：两题都参与', runNoCtx.n === 2, JSON.stringify(runNoCtx))
ok('现有召回能找到两条', runNoCtx.recallAt6 === 1 && runNoCtx.mrr === 1, JSON.stringify(runNoCtx))

const runB = evalM.run({ queries, now: Date.now(), audienceCtx: ctxB })
ok('B 的评测只保留 B 的题（A 的题被筛掉）', runB.n === 1, JSON.stringify(runB))
ok('B 的 Recall@6/MRR 正常输出', runB.recallAt6 === 1 && runB.mrr === 1, JSON.stringify(runB))
ok('B 的 misses 里没有 A 的题', !runB.misses.some((x) => x.expect === a1.id))

const runA = evalM.run({ queries, now: Date.now(), audienceCtx: ctxA })
ok('A 的评测只保留 A 的题', runA.n === 1 && runA.recallAt6 === 1, JSON.stringify(runA))

const runOwner = evalM.run({ queries, now: Date.now(), audienceCtx: ctxOwner })
ok('主人能看到两题', runOwner.n === 2 && runOwner.recallAt6 === 1, JSON.stringify(runOwner))

const runPublic = evalM.run({ queries, now: Date.now(), audienceCtx: ctxPublic })
ok('公开上下文两题都不可见 → n=0', runPublic.n === 0 && runPublic.recallAt6 === 0, JSON.stringify(runPublic))

/* ④ buildQueries 在合成语料上可用 ------------------------------------- */
const built = evalM.buildQueries({ limit: 10, now: Date.now(), minAgeDays: 2 })
ok('buildQueries 出题（按两天前的真人语句）', built.length >= 2 && built.every((q) => q.cues && q.expect), JSON.stringify(built.map((q) => q.cues)))

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
