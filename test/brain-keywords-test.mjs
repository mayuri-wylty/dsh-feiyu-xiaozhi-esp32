// brain 词典测试（T6）：增量学习、idf 排序、maxTerms、空库/坏文件、分层开关。
// 风格同 brain-event-test：先隔离数据目录与配置，再 import 模块。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-keywords-'))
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

const event = await import('../tools/brain/event.mjs')
const episode = await import('../tools/brain/episode.mjs')
const paths = await import('../tools/brain/paths.mjs')
const keywords = await import('../tools/brain/keywords.mjs')

/* ① 空库：四个入口都不抛、不写盘 ---------------------------------------- */
const s0 = keywords.stats()
ok('空库 stats 不抛', s0.docs === 0 && s0.terms === 0, JSON.stringify(s0))
ok('空库 extract 不抛', Array.isArray(keywords.extract('今天天气不错')) && keywords.extract('今天天气不错').length >= 0)
ok('空库 expand 不抛', Array.isArray(keywords.expand(['随便'])) && keywords.expand([]).length === 0)
const learn0 = keywords.learn([])
ok('空库 learn 是 no-op（不写盘）', learn0.added === 0 && !fs.existsSync(paths.termsPath()), JSON.stringify(learn0))

/* ② 合成 20 条 ep → rebuild --------------------------------------------- */
const specs = []
for (let i = 0; i < 10; i++) specs.push(`烧鸭老王${i}`)
for (let i = 0; i < 3; i++) specs.push('加班到很晚')
for (let i = 0; i < 3; i++) specs.push('在写 memory 层的代码')
for (let i = 0; i < 3; i++) specs.push('周末想去爬山')
specs.push('量子力学真难')
const base = Date.now() - 3600_000
for (const [i, text] of specs.entries()) {
  event.emit({ proc: 'k', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text, isOwner: true, msgId: `k-${i}`, at: base + i * 60_000 })
}
const ing = episode.ingest({ limit: 100 })
const all = episode.allEpisodes()
ok('20 条 ep 都落盘', all.length === 20, `ep=${all.length} ingested=${ing.ingested}`)

const learned = keywords.learn(episode.allEpisodes(), { now: base + 3600_000 })
ok('learn 首次学习 20 条 ep', learned.docs === 20 && learned.terms > 0 && learned.added > 0, JSON.stringify(learned))
const rb = keywords.rebuild({ now: base + 7200_000 })
ok('rebuild 全量重建（docs=20）', rb.docs === 20 && rb.terms > 0, JSON.stringify(rb))
const file = paths.termsPath()
const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
ok('词典文件形状 {v,builtAt,docs,terms,stop}',
  raw.v === 1 && raw.docs === 20 && typeof raw.terms === 'object' && Array.isArray(raw.stop) && raw.builtAt > 0,
  JSON.stringify({ v: raw.v, docs: raw.docs, terms: Object.keys(raw.terms).length, stop: raw.stop.length }))

/* ③ extract：高频词可提取 + idf 排序 ------------------------------------ */
const e1 = keywords.extract('烧鸭和老王的晚饭')
ok('高频词可提取（烧鸭/老王）', e1.includes('烧鸭') && e1.includes('老王'), e1.join(','))
const e2 = keywords.extract('memory 层代码')
ok('英文整词可提取（memory）', e2.includes('memory'), e2.join(','))
const e3 = keywords.extract('烧鸭和量子')
ok('稀有词（量子）排在常见词（烧鸭）前面', e3.indexOf('量子') >= 0 && e3.indexOf('量子') < e3.indexOf('烧鸭'), e3.join(','))
ok('停用词被过滤（今天/明天）', !keywords.extract('今天明天').some((t) => t === '今天' || t === '明天'))
ok('返回的词都不短于 2 字', keywords.extract('烧鸭老王').every((t) => [...t].length >= 2))

/* ④ expand：同现扩展（不调 LLM） ---------------------------------------- */
const ex = keywords.expand(['烧鸭'])
ok('expand 保留原词', ex.includes('烧鸭'))
ok('expand 带出同现词（老王）', ex.includes('老王'), ex.join(','))
ok('expand 不返回停用词/单字', ex.every((t) => t.length >= 2 && !keywords.STOPWORDS.has(t)))

/* ⑤ learn 增量：只累计新 ep，重跑不重复计数 ----------------------------- */
const beforeDocs = keywords.stats().docs
for (let i = 0; i < 2; i++) {
  event.emit({ proc: 'k', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: `新词葡萄${i}`, isOwner: true, msgId: `k-new-${i}`, at: base + 86_400_000 + i })
}
episode.ingest({ limit: 10 })
const l1 = keywords.learn(episode.allEpisodes())
ok('learn 增量累计新 ep（docs +2）', l1.docs === beforeDocs + 2, JSON.stringify(l1))
ok('learn 报出新词（added > 0）', l1.added > 0, `added=${l1.added}`)
const l2 = keywords.learn(episode.allEpisodes())
ok('同一批 ep 重跑 learn 不重复计数', l2.docs === l1.docs && l2.added === 0, JSON.stringify(l2))

/* ⑥ maxTerms 生效 ------------------------------------------------------- */
setCfg({ brain: { lexicon: { maxTerms: 5 } } })
const rb2 = keywords.rebuild({ now: base + 9000_000 })
ok('maxTerms=5 时词典不超过 5 条', rb2.terms <= 5 && keywords.stats().terms <= 5, `terms=${rb2.terms}`)
setCfg({})

/* ⑦ 坏文件不抛 ---------------------------------------------------------- */
fs.writeFileSync(paths.termsPath(), '{这不是 JSON')
let threw = false
let sBad = null
try { sBad = keywords.stats() } catch { threw = true }
ok('坏文件 stats 不抛（按空词典算）', !threw && sBad.terms === 0 && sBad.docs === 0, JSON.stringify(sBad))
let exBad = []
try { exBad = keywords.extract('烧鸭') } catch { threw = true }
ok('坏文件 extract 不抛', !threw && Array.isArray(exBad) && exBad.includes('烧鸭'), exBad.join(','))
const recovered = keywords.learn(episode.allEpisodes())
ok('坏文件后 learn 能自愈', recovered.docs === 22 && recovered.terms > 0 && Boolean(JSON.parse(fs.readFileSync(paths.termsPath(), 'utf8')).terms))

/* ⑧ layers.lexicon=false 全部 no-op ------------------------------------ */
fs.unlinkSync(paths.termsPath())
setCfg({ brain: { layers: { lexicon: false } } })
const offLearn = keywords.learn(episode.allEpisodes())
const offStats = keywords.stats()
ok('lexicon=false：learn no-op 且不写盘', offLearn.added === 0 && !fs.existsSync(paths.termsPath()), JSON.stringify(offLearn))
ok('lexicon=false：extract 返回空', keywords.extract('烧鸭').length === 0)
ok('lexicon=false：expand 返回空', keywords.expand(['烧鸭']).length === 0)
ok('lexicon=false：rebuild no-op', keywords.rebuild().docs === 0 && !fs.existsSync(paths.termsPath()))
ok('lexicon=false：stats 标记 off', offStats.off === true && offStats.terms === 0)
setCfg({})

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
