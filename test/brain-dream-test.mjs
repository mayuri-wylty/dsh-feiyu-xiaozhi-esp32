// brain 梦境测试（T12）：五阶段产出、跨联系人假设不合并、遗忘只出建议、
// dryRun/层关闭零写盘、同日幂等、LLM 失败落回规则版。
// 全部数据落在临时 FEIYU_DATA_DIR，不碰 ~/.feiyu-ai。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-dream-'))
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
const journal = await import('../tools/brain/journal.mjs')
const dream = await import('../tools/brain/dream.mjs')
const { appendJsonl, readJsonl, ensureDir } = await import('../tools/brain/json.mjs')

const DAY_MS = 86400_000
const NOW = new Date(2026, 10, 26, 23, 0, 0, 0).getTime()      // 2026-11-26 23:00
const T = (d, h, m) => new Date(2026, 10, d, h, m, 0, 0).getTime()
const DAYS = ['2026-11-24', '2026-11-25', '2026-11-26']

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

/* ① 三天数据：两个微信联系人各有一个反复话题，主人有未收尾的事 ---------- */
const texts = [
  { a: 'A说蓝色鲸鱼的事还要再看看', b: 'B说红色月亮昨晚很好看', o: '主人说明天要去看牙' },
  { a: 'A又提起蓝色鲸鱼和海边', b: 'B说红色月亮像一盏灯', o: '主人说明天要去看牙' },
  { a: 'A问蓝色鲸鱼那件事定了吗', b: 'B说红色月亮拍下来了', o: '主人说明天要去看牙' },
]
const made = []
DAYS.forEach((day, i) => {
  const d = i + 24
  const a = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', role: 'user', text: texts[i].a, at: T(d, 10, 0) })
  const b = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B', role: 'user', text: texts[i].b, at: T(d, 11, 0) })
  const o = addEp({ proc: 'qq', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: texts[i].o, isOwner: true, at: T(d, 9, 0) })
  const st = story.buildDay({ day, now: T(d, 23, 0) })
  journal.appendFromStory(st, { now: T(d, 23, 0) })
  made.push({ day, a, b, o, story: st })
})
ok('合成 9 条 ep / 3 天故事', episode.allEpisodes().length === 9 && made.every((m) => m.story), `ep=${episode.allEpisodes().length}`)
ok('月志有三天记录', journal.month('2026-11').length >= 9, `rows=${journal.month('2026-11').length}`)
ok('日故事都抓到了主人的未收尾', made.every((m) => m.story.open.some((x) => x.text.includes('看牙'))))

// 复习账本：A/主人 两条又弱又久没想起；B 虽然弱但昨天还提过；另有一条查不到原文。
const aEp = made[0].a
const bEp = made[0].b
const oEp = made[0].o
const strengthFile = path.join(paths.semDir(), 'strength.json')
const strengthBefore = {
  [aEp.id]: { strength: 0.2, hits: 1, lastHit: NOW - 90 * DAY_MS },
  [oEp.id]: { strength: 0.1, hits: 1, lastHit: NOW - 120 * DAY_MS },
  [bEp.id]: { strength: 0.4, hits: 1, lastHit: NOW - 1 * DAY_MS },
  'ep-missing-source': { strength: 0.05, hits: 1, lastHit: NOW - 200 * DAY_MS },
}
ensureDir(paths.semDir())
fs.writeFileSync(strengthFile, JSON.stringify(strengthBefore, null, 1), 'utf8')
const strengthTextBefore = fs.readFileSync(strengthFile, 'utf8')

/* ② 规则版 run：五阶段都有产出 ----------------------------------------- */
const r1 = dream.run({ now: NOW })
ok('run 成功且 day 正确', r1.ok === true && r1.day === '2026-11-26', JSON.stringify({ ok: r1.ok, day: r1.day }))
ok('written=true 且 md/items 都落盘',
  r1.written === true && fs.existsSync(paths.dreamFile(new Date(2026, 10, 26, 12))) && fs.existsSync(paths.dreamItemsPath()))
ok('五阶段都有统计', ['replay', 'extract', 'reorganize', 'forget', 'narrate'].every((k) => r1.phases?.[k]))
ok('replay 读到 3 天故事 + 月志尾部 + 渐忘条目',
  r1.phases.replay.stories === 3 && r1.phases.replay.journalLines >= 3 && r1.phases.replay.fading >= 3,
  JSON.stringify(r1.phases.replay))
ok('extract 至少抽出反复话题和未收尾', r1.phases.extract.recurring >= 2 && r1.phases.extract.open >= 1, JSON.stringify(r1.phases.extract))

const hyps = r1.items.filter((x) => x.kind === 'hypothesis')
const forgets = r1.items.filter((x) => x.kind === 'forget')
const narratives = r1.items.filter((x) => x.kind === 'narrative')
const hypA = hyps.find((x) => x.topics.includes('蓝色鲸鱼'))
const hypB = hyps.find((x) => x.topics.includes('红色月亮'))
const hypOwner = hyps.find((x) => x.text.includes('看牙'))
ok('A 的反复话题成了一条假设', Boolean(hypA) && hypA.aud.includes('chat:wechat:wxid_A'), JSON.stringify(hypA?.topics))
ok('B 的反复话题成了一条假设', Boolean(hypB) && hypB.aud.includes('chat:wechat:wxid_B'), JSON.stringify(hypB?.topics))
ok('主人的未收尾成了一条假设', Boolean(hypOwner) && hypOwner.aud.includes('owner'), JSON.stringify(hypOwner?.aud))
ok('A/B 假设各自只带自己的受众',
  hypA?.aud.includes('chat:wechat:wxid_A') && !hypA?.aud.includes('chat:wechat:wxid_B')
  && hypB?.aud.includes('chat:wechat:wxid_B') && !hypB?.aud.includes('chat:wechat:wxid_A'))
ok('没有任何一条同时含 A 和 B 的暗号',
  !r1.items.some((x) => x.text.includes('蓝色鲸鱼') && x.text.includes('红色月亮')))
ok('没有任何一条 aud 同时含 A 和 B',
  !r1.items.some((x) => x.aud.includes('chat:wechat:wxid_A') && x.aud.includes('chat:wechat:wxid_B')))
ok('每条 item 都有 aud / conf / prov 形状',
  r1.items.every((x) => Array.isArray(x.aud) && x.aud.length > 0
    && Number(x.conf) >= 0 && Number(x.conf) <= 1
    && Array.isArray(x.prov) && x.prov.every((p) => typeof p === 'string' && /^\d{4}-\d{2}-\d{2}:/.test(p))))

ok('久未命中的 A 被标了可考虑淡忘', forgets.some((x) => x.prov.some((p) => p.includes(aEp.id)) && x.aud.includes('chat:wechat:wxid_A')))
ok('久未命中的主人条目也被标了', forgets.some((x) => x.prov.some((p) => p.includes(oEp.id)) && x.aud.includes('owner')))
ok('昨天还提过的 B 不催忘', !forgets.some((x) => x.prov.some((p) => p.includes(bEp.id))))
ok('查不到原文的弱条目被跳过（fail-closed）', !r1.items.some((x) => x.prov.some((p) => p.includes('ep-missing-source'))))
ok('遗忘只写建议，不动 strength.json', fs.readFileSync(strengthFile, 'utf8') === strengthTextBefore)
ok('没有写 facts / intents', !fs.existsSync(paths.factsPath()) && !fs.existsSync(paths.intentsPath()))

ok('每个受众一段短记（narrative）', narratives.length === 3, `narratives=${narratives.length}`)
ok('narrative 也带受众', narratives.every((x) => x.aud.length > 0))
ok('梦境模块不导出 promptBlock（进不了日常提示词）', dream.promptBlock === undefined)

const md = fs.readFileSync(paths.dreamFile(new Date(2026, 10, 26, 12)), 'utf8')
ok('md 有人话短记和分受众小节', md.includes('# 2026-11-26 的梦') && md.includes('## 主人') && md.includes('## 和 wxid_A') && md.includes('## 和 wxid_B'))
ok('md 含三类内容', md.includes('蓝色鲸鱼') && md.includes('红色月亮') && md.includes('可以考虑淡忘'))

ok('dream.get(day) 读回 md', dream.get('2026-11-26') === md)
ok('dream.get(没有的天) 返回 null', dream.get('2026-11-20') === null)

const rows1 = readJsonl(paths.dreamItemsPath())
ok('items.jsonl 只写了当天', rows1.length === r1.items.length && rows1.every((x) => x.day === '2026-11-26'), `${rows1.length}/${r1.items.length}`)
ok('items.jsonl 形状齐全', rows1.every((x) => x.id && x.day && ['hypothesis', 'forget', 'narrative'].includes(x.kind)
  && typeof x.text === 'string' && Array.isArray(x.prov) && Array.isArray(x.topics) && Array.isArray(x.aud)
  && Number(x.conf) >= 0 && Number(x.conf) <= 1 && Number(x.at) > 0))

/* ③ dryRun：算得出东西，但零写盘 ---------------------------------------- */
const itemsBeforeDry = fs.readFileSync(paths.dreamItemsPath(), 'utf8')
const mdBeforeDry = md
const dry = dream.run({ now: new Date(2026, 10, 27, 23, 0, 0, 0).getTime(), dryRun: true })
ok('dryRun 返回 items 但 written=false', dry.ok === true && dry.written === false && dry.items.length > 0, `items=${dry.items.length}`)
ok('dryRun 不写次日 md/items', !fs.existsSync(paths.dreamFile(new Date(2026, 10, 27, 12)))
  && fs.readFileSync(paths.dreamItemsPath(), 'utf8') === itemsBeforeDry)
ok('dryRun 不改已有 md', fs.readFileSync(paths.dreamFile(new Date(2026, 10, 26, 12)), 'utf8') === mdBeforeDry)

/* ④ 同日重复 run 幂等：覆盖同一天，不堆重复行 --------------------------- */
const r2 = dream.run({ now: NOW + 30 * 60_000 })
const rows2 = readJsonl(paths.dreamItemsPath())
const ids1 = r1.items.map((x) => x.id).sort()
const ids2 = r2.items.map((x) => x.id).sort()
ok('重复 run 覆盖同一天（行数不变）', rows2.length === rows1.length && rows2.every((x) => x.day === '2026-11-26'), `${rows1.length} → ${rows2.length}`)
ok('重复 run 的 item id 稳定', JSON.stringify(ids1) === JSON.stringify(ids2))
ok('重复 run 的 md 内容稳定', fs.readFileSync(paths.dreamFile(new Date(2026, 10, 26, 12)), 'utf8') === mdBeforeDry)

/* ⑤ 层关闭：零写盘，只返回 layer-off ------------------------------------- */
setCfg({ brain: { layers: { dream: false } } })
const itemsBeforeOff = fs.readFileSync(paths.dreamItemsPath(), 'utf8')
const filesBeforeOff = fs.readdirSync(paths.dreamDir()).sort()
const off = dream.run({ now: new Date(2026, 10, 28, 23, 0, 0, 0).getTime() })
ok('layers.dream=false → {ok:false, reason:layer-off}', JSON.stringify(off) === JSON.stringify({ ok: false, reason: 'layer-off' }), JSON.stringify(off))
ok('层关闭零写盘', fs.readdirSync(paths.dreamDir()).sort().join('|') === filesBeforeOff.join('|')
  && fs.readFileSync(paths.dreamItemsPath(), 'utf8') === itemsBeforeOff)
setCfg({})

/* ⑥ LLM 可选：坏 JSON 落回规则；好 JSON 只在本受众提示里 ----------------- */
const prompts = []
const badChat = (messages) => {
  prompts.push(messages.map((m) => m.content).join('\n'))
  return '这不是 JSON'
}
const withBad = dream.run({ now: NOW + 40 * 60_000, chatFn: badChat })
ok('LLM 坏 JSON → method=rules', withBad.phases.narrate.method === 'rules' && withBad.phases.narrate.llmCalls > 0, JSON.stringify(withBad.phases.narrate))
ok('坏 JSON 时 narrative 仍存在', withBad.items.some((x) => x.kind === 'narrative'))

const goodPrompts = []
const goodChat = (messages) => {
  goodPrompts.push(messages.map((m) => m.content).join('\n'))
  return JSON.stringify({ text: '梦里的话，轻轻记一下' })
}
const withGood = dream.run({ now: NOW + 50 * 60_000, chatFn: goodChat })
ok('LLM 好 JSON → method=llm', withGood.phases.narrate.method === 'llm', JSON.stringify(withGood.phases.narrate))
ok('narrative 采用 LLM 文本', withGood.items.filter((x) => x.kind === 'narrative').every((x) => x.text === '梦里的话，轻轻记一下'))
let crossPrompts = 0
for (const p of goodPrompts) {
  const hasA = p.includes('蓝色鲸鱼')
  const hasB = p.includes('红色月亮')
  if (hasA && hasB) crossPrompts++
}
ok('每次 LLM 提示只含一个受众', crossPrompts === 0, `cross=${crossPrompts}/${goodPrompts.length}`)

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
