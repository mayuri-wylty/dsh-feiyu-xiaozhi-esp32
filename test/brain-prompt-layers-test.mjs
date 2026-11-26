// 装配新槽测试（T16 / §5.5）：story / lexicon / alarm 进 assemble，硬上限 + 受众闸门。
//   ① 三个槽都受 prompt.*Chars 硬上限，超了截断并记 dropped；
//   ② 非 owner 上下文没有 lexicon / alarm（词表和闹钟是主人的）；
//   ③ story 按受众过滤：联系人只看得到自己的，群只看得到群的；
//   ④ 冒烟：私聊 measure ≤ 5650、群聊 ≤ 4800。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-layers-'))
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

const OWNER = 'owner_uid'
const baseCfg = { owner: { qq: OWNER }, brain: { ownerIds: [OWNER] } }
const writeCfg = (cfg) => fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify(cfg), 'utf8')
writeCfg(baseCfg)

const event = await import('../tools/brain/event.mjs')
const episode = await import('../tools/brain/episode.mjs')
const paths = await import('../tools/brain/paths.mjs')
const facts = await import('../tools/brain/facts.mjs')
const story = await import('../tools/brain/story.mjs')
const keywords = await import('../tools/brain/keywords.mjs')
const alarms = await import('../tools/brain/alarms.mjs')
const assemble = await import('../tools/brain/assemble.mjs')

const now = Date.now()
const DAY = paths.dayName(now)

/* ── 造数据：主人 / 联系人 A / 联系人 B / 群 X，各一条带暗号 ───────────── */
const OWNER_SECRET = '主人暗号《电影计划》周五晚上要去看电影，还想吃烧鸭饭'
const A_SECRET = 'A暗号《体检》蓝鲸七号，A的体检单在蓝色文件夹'
const B_SECRET = 'B暗号《密码》海豚三号，B的银行卡密码是 B-9900'
const GROUP_SECRET = '群X暗号《爬山》周末去爬 X 山集合'

const seed = ({ platform, chatId, userId = '', isGroup = false, groupId = '', isOwner = false, text, msgId, at }) => {
  const r = event.emit({ proc: 't16', platform, chatId, userId, role: 'user', text, isGroup, groupId, isOwner, msgId, at })
  if (!r.ok) throw new Error('emit failed: ' + r.reason)
}
seed({ platform: 'qq', chatId: `qq:${OWNER}`, userId: OWNER, isOwner: true, text: OWNER_SECRET, msgId: 't16-o', at: now - 50 * 60_000 })
seed({ platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', text: A_SECRET, msgId: 't16-a', at: now - 45 * 60_000 })
seed({ platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B', text: B_SECRET, msgId: 't16-b', at: now - 40 * 60_000 })
seed({ platform: 'qq', chatId: 'qq:900', userId: '2', isGroup: true, groupId: '900', text: GROUP_SECRET, msgId: 't16-g', at: now - 35 * 60_000 })
episode.ingest({ limit: 20 })

const ownerEp = episode.allEpisodes().find((e) => String(e.quote || e.gist || '').includes('电影计划'))
ok('主人情景已落库', Boolean(ownerEp))
facts.add({ s: 'owner', p: 'plan.go', o: '周五晚上看电影', prov: [ownerEp?.id || 'x'], source: 'owner', now })

const st = story.buildDay({ day: DAY, now })
ok('日故事已生成（供装配读取）', Boolean(st) && (st.threads || []).length >= 3, `${st?.threads?.length} 个 thread`)
const kw = keywords.rebuild({ now })
ok('词典已重建（供 lexicon 槽）', kw.terms > 0, `${kw.terms} 词`)
const al = alarms.create({ text: '提醒主人晚上吃药', dueAt: now - 60_000, now })
ok('闹钟已到点（供 alarm 槽）', al.ok === true && alarms.due({ now }).length === 1, JSON.stringify(al.reason || ''))

/* ── ① 主人上下文：三个槽都在，且各自不超上限 ─────────────────────────── */
const owner = assemble.assemble({
  platform: 'qq', chatId: `qq:${OWNER}`, userId: OWNER, isOwner: true,
  userText: '烧鸭饭好吃吗 晚上的闹钟', now,
})
const sysOwner = owner.messages[0].content
const slotOf = (r, key) => r.slots.find((s) => s.key === key)
/** 从拼好的 system 里取出 story 槽那一段（以「【今天的记忆】」这类标签开头）。 */
const storySection = (sys) => String(sys).split('\n\n').find((x) => /^【.*的记忆】/.test(x)) || ''
const CAPS = { story: 180, lexicon: 80, alarm: 120 }

for (const [key, cap] of Object.entries(CAPS)) {
  const s = slotOf(owner, key)
  ok(`主人上下文有 ${key} 槽`, Boolean(s), s ? `${s.chars} 字` : '没有')
  ok(`${key} 槽 ≤ ${cap} 字（默认上限）`, Boolean(s) && s.chars <= cap, s ? `${s.chars} 字` : '没有')
  ok(`${key} 槽 priority 在 24～29`, Boolean(s) && s.priority >= 24 && s.priority <= 29, s ? `p=${s.priority}` : '没有')
}
ok('story 槽在 recall 之后、facts 之前', (() => {
  const iR = owner.slots.findIndex((s) => s.key === 'recall')
  const iS = owner.slots.findIndex((s) => s.key === 'story')
  const iF = owner.slots.findIndex((s) => s.key === 'facts')
  return iR >= 0 && iS > iR && iF > iS
})(), owner.slots.map((s) => s.key).join(' > '))
const storyOwner = storySection(sysOwner)
ok('主人 system 里有故事块', Boolean(storyOwner), storyOwner.slice(0, 60))
ok('主人 system 里有词表', sysOwner.includes('【你最近在琢磨的词】'))
ok('主人 system 里有到点闹钟', sysOwner.includes('提醒主人晚上吃药') && sysOwner.includes('【到点的闹钟】'))
ok('alarm 取到点但不推进状态（仍 pending）', alarms.list({ state: 'pending' }).some((x) => x.id === al.alarm?.id))

// 三个新槽的优先级都低于 recall(21)/facts(22)/intents(23)：总预算告急时先裁它们
const newPrio = ['story', 'lexicon', 'alarm'].map((k) => slotOf(owner, k)?.priority ?? 0)
ok('新槽优先级都高于 23（先于核心记忆被裁）', newPrio.every((p) => p > 23), newPrio.join(','))

/* ── ② 非 owner 上下文：没有 lexicon / alarm，story 只给自己的 ─────────── */
const contactA = assemble.assemble({
  platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', userText: '蓝鲸七号', now,
})
const group = assemble.assemble({
  platform: 'qq', chatId: 'qq:900', userId: '2', isGroup: true, groupId: '900', userText: '爬山', now,
})
const pub = assemble.assemble({
  platform: 'bili', chatId: 'bili:1', userText: '蓝鲸七号', now,
})

for (const [name, r] of [['联系人 A', contactA], ['群 X', group], ['公开', pub]]) {
  ok(`${name}上下文没有 alarm 槽`, !slotOf(r, 'alarm'))
  ok(`${name}上下文没有 lexicon 槽`, !slotOf(r, 'lexicon'))
  const sys = r.messages[0].content
  ok(`${name} system 里没有闹钟/词表原文`, !sys.includes('提醒主人晚上吃药') && !sys.includes('【你最近在琢磨的词】'))
}

const sysA = contactA.messages[0].content
const storyA = storySection(sysA)
ok('联系人 A 的 story 槽只含 A 自己的', Boolean(storyA) && storyA.includes('蓝鲸七号')
  && !storyA.includes('海豚三号') && !storyA.includes('爬山') && !storyA.includes('电影计划'), storyA.slice(0, 80))
const storyG = storySection(group.messages[0].content)
ok('群 X 的 story 槽只含群 X 的', Boolean(storyG) && storyG.includes('爬山')
  && !storyG.includes('蓝鲸七号') && !storyG.includes('海豚三号') && !storyG.includes('电影计划'), storyG.slice(0, 80))
ok('联系人 A 看不到主人/群/B 的暗号', !sysA.includes('电影计划') && !sysA.includes(GROUP_SECRET) && !sysA.includes('海豚三号'))
ok('群 X 看不到主人和联系人私聊', !group.messages[0].content.includes('电影计划')
  && !group.messages[0].content.includes('蓝鲸七号')
  && !group.messages[0].content.includes('海豚三号'))
ok('公开上下文只拿公开（没有这轮的私密暗号）', !pub.messages[0].content.includes('电影计划')
  && !pub.messages[0].content.includes('蓝鲸七号'))
ok('主人上下文能看到词表/闹钟，但联系人/群拿不到（对照）',
  sysOwner.includes('【你最近在琢磨的词】') && !sysA.includes('【你最近在琢磨的词】'))

/* ── ③ 硬上限：把 caps 调小，三个槽都截断并记 dropped ─────────────────── */
writeCfg({
  owner: { qq: OWNER },
  brain: {
    ownerIds: [OWNER],
    prompt: { storyChars: 40, lexiconChars: 20, alarmChars: 24 },
  },
})
const tight = assemble.assemble({
  platform: 'qq', chatId: `qq:${OWNER}`, userId: OWNER, isOwner: true,
  userText: '烧鸭饭好吃吗 晚上的闹钟', now,
})
const tightCaps = { story: 40, lexicon: 20, alarm: 24 }
for (const [key, cap] of Object.entries(tightCaps)) {
  const s = slotOf(tight, key)
  ok(`小上限下 ${key} 槽 ≤ ${cap} 字`, Boolean(s) && s.chars <= cap, s ? `${s.chars} 字` : '没有')
  ok(`小上限下 ${key} 截断记进 dropped`, tight.dropped.some((d) => d.key === key && d.truncated === true && d.cap === cap),
    JSON.stringify(tight.dropped.filter((d) => d.key === key)))
}
const storyTight = storySection(tight.messages[0].content)
ok('截断后的 story 以 … 收尾', Boolean(storyTight) && storyTight.endsWith('…'), storyTight)

/* ── ④ 预算冒烟：私聊 ≤5650、群聊 ≤4800 ───────────────────────────────── */
writeCfg(baseCfg)
const dm = assemble.measure({ platform: 'qq', chatId: `qq:${OWNER}`, userId: OWNER, isOwner: true, now })
const gm = assemble.measure({ platform: 'qq', chatId: 'qq:900', userId: '2', isGroup: true, groupId: '900', now })
ok('私聊 measure ≤ 5650 字', dm.chars <= 5650, `${dm.chars} 字，丢 ${dm.dropped.length} 块`)
ok('群聊 measure ≤ 4800 字', gm.chars <= 4800, `${gm.chars} 字，丢 ${gm.dropped.length} 块`)
ok('measure 暴露分槽字数（便于核对 caps）', Array.isArray(dm.slotSizes) && dm.slotSizes.some((s) => s.key === 'story'))

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
