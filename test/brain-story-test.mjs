// brain 日故事测试（T8）：先按受众分组、LLM 不跨人、读侧过滤、幂等、分层开关。
// 合成数据：2 个微信联系人 + 1 个主人私聊 + 1 个群 + 1 条公开条目。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-story-'))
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
const storyM = await import('../tools/brain/story.mjs')
const { appendJsonl } = await import('../tools/brain/json.mjs')

const DAY = '2026-11-26'
const T = (h, m) => new Date(2026, 10, 26, h, m, 0, 0).getTime()
const T2 = (h, m) => new Date(2026, 10, 27, h, m, 0, 0).getTime()
const storyFile = paths.storyFile(new Date(2026, 10, 26, 12, 0, 0))

const eps = []
function addEp(input) {
  const n = wire.normalize(input, { ownerIds: ['1'] })
  if (!n.ok) throw new Error(`normalize 失败：${n.reason}`)
  const ep = episode.makeEpisode(n.event)
  ep.vis = n.event.vis                      // 模拟 episode-store 落盘时带 vis
  appendJsonl(paths.epFile(new Date(ep.at)), ep)
  eps.push(ep)
  return ep
}

/* ① 合成一天的数据 ------------------------------------------------------ */
const a1 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', role: 'user', text: '联系人A的暗号是蓝色鲸鱼', at: T(10, 0) })
const a2 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', role: 'user', text: 'A 又说周六下午三点见', at: T(10, 5) })
const b1 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B', role: 'user', text: '联系人B的暗号是红色月亮，最近在搬家', at: T(11, 0) })
const owner1 = addEp({ proc: 'qq', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '主人早上说腰有点疼', isOwner: true, at: T(9, 0) })
const ownerOpen = addEp({ proc: 'qq', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '主人说明天要去看牙', isOwner: true, at: T(20, 0) })
const group1 = addEp({ proc: 'qq', platform: 'qq', chatId: 'qq:group-9', groupId: 'group-9', userId: '2', role: 'user', text: '群里在聊周末爬山', isGroup: true, at: T(15, 0) })
const pub1 = addEp({ proc: 'bili', platform: 'bili', chatId: 'bili:video-1', userId: 'viewer', role: 'user', text: 'B站评论区说视频好看', at: T(16, 0) })
ok('合成 7 条 ep（5 个会话）', episode.allEpisodes().length === 7, `ep=${episode.allEpisodes().length}`)
ok('微信条目带 contact 标签', a1.vis.cls === 'contact' && a1.vis.aud.includes('chat:wechat:wxid_A'), JSON.stringify(a1.vis))

/* ② 规则版：先按受众分组，再聚类 --------------------------------------- */
const story = storyM.buildDay({ day: DAY, now: T(23, 0) })
ok('buildDay 出规则版', Boolean(story) && story.day === DAY && story.method === 'rules', JSON.stringify({ day: story?.day, method: story?.method }))
ok('input 统计（eps=7 chats=5）', story.input.eps === 7 && story.input.chats === 5, JSON.stringify(story.input))
ok('threads 非空', Array.isArray(story.threads) && story.threads.length >= 5, `threads=${story.threads?.length}`)

const byId = new Map(eps.map((e) => [e.id, e]))
const aThread = story.threads.find((t) => t.epIds.includes(a1.id))
const bThread = story.threads.find((t) => t.epIds.includes(b1.id))
const gThread = story.threads.find((t) => t.aud.some((x) => x.startsWith('group:')))
const pThread = story.threads.find((t) => t.aud.includes('public'))
ok('A 的 thread 存在且不含 B', Boolean(aThread) && !aThread.epIds.includes(b1.id))
ok('A 的 thread 也不含主人/群/公开条目',
  Boolean(aThread) && !aThread.epIds.includes(owner1.id) && !aThread.epIds.includes(group1.id) && !aThread.epIds.includes(pub1.id))
ok('A 的 thread.aud = owner ∩ chat:A',
  JSON.stringify([...aThread.aud].sort()) === JSON.stringify(['chat:wechat:wxid_A', 'owner']), JSON.stringify(aThread.aud))
ok('B 的 thread.aud 只有 B', Boolean(bThread) && bThread.aud.includes('chat:wechat:wxid_B') && !bThread.aud.includes('chat:wechat:wxid_A'), JSON.stringify(bThread?.aud))
ok('群按群分组（aud 带 group:qq:group-9）', Boolean(gThread) && gThread.aud.includes('group:qq:group-9'), JSON.stringify(gThread?.aud))
ok('公开条目单独成组（aud 带 public）', Boolean(pThread), JSON.stringify(pThread?.aud))

const allIds = story.threads.flatMap((t) => t.epIds)
ok('每个 ep 只进一个 thread（无遗漏无重复）', allIds.length === 7 && new Set(allIds).size === 7, `${allIds.length}/${new Set(allIds).size}`)
const audSig = (ep) => [...ep.vis.aud].sort().join('|')
const oneAudience = story.threads.every((t) => {
  const sigs = t.epIds.map((id) => byId.get(id)).filter(Boolean).map(audSig)
  return sigs.length > 0 && new Set(sigs).size === 1
})
ok('每个 thread 内所有 ep 同受众', oneAudience)

ok('owner digest 只有主人私聊', story.owner.epIds.length === 2 && story.owner.epIds.includes(owner1.id) && story.owner.epIds.includes(ownerOpen.id), JSON.stringify(story.owner.epIds))
ok('owner digest 不含联系人条目', !story.owner.epIds.includes(a1.id) && !story.owner.epIds.includes(b1.id))
ok('open 抓到"明天要去看牙"', story.open.some((o) => o.epIds.includes(ownerOpen.id)), JSON.stringify(story.open))
ok('journalLine 是短句（≤120 字）', typeof story.journalLine === 'string' && story.journalLine.length > 0 && story.journalLine.length <= 120)

/* ③ 读侧过滤：promptBlock / summaryFor ---------------------------------- */
const ctxA = vis.contextOf({ platform: 'wechat', chatId: 'wxid_A' })
const ctxB = vis.contextOf({ platform: 'wechat', chatId: 'wxid_B' })
const ctxOwner = vis.contextOf({ platform: 'qq', chatId: 'qq:1', userId: '1', isOwner: true })
const ctxGroup = vis.contextOf({ platform: 'qq', chatId: 'qq:group-9', groupId: 'group-9', isGroup: true })

const blockB = storyM.promptBlock({ audienceCtx: ctxB, limit: 20, now: T(23, 0) })
ok('B 拿得到自己的暗号', blockB.includes('红色月亮'))
ok('B 拿不到 A（跨联系人硬锁）', !blockB.includes('蓝色鲸鱼'))
ok('B 拿不到主人私聊', !blockB.includes('腰有点疼') && !blockB.includes('去看牙'))
ok('B 拿不到群聊/公开条目', !blockB.includes('周末爬山') && !blockB.includes('视频好看'))

const blockA = storyM.promptBlock({ audienceCtx: ctxA, limit: 20, now: T(23, 0) })
ok('A 拿得到自己的暗号', blockA.includes('蓝色鲸鱼'))
ok('A 拿不到 B', !blockA.includes('红色月亮'))
ok('A 拿不到主人私聊', !blockA.includes('腰有点疼'))

const blockOwner = storyM.promptBlock({ audienceCtx: ctxOwner, limit: 20, now: T(23, 0) })
ok('主人能看到所有受众的内容', ['蓝色鲸鱼', '红色月亮', '腰有点疼', '周末爬山', '视频好看'].every((s) => blockOwner.includes(s)))
ok('主人能看到未收尾的事', blockOwner.includes('还没收尾') && blockOwner.includes('去看牙'))

const blockDefault = storyM.promptBlock({ limit: 20, now: T(23, 0) })
ok('不传 audienceCtx 时按 owner 处理', blockDefault.includes('蓝色鲸鱼') && blockDefault.includes('红色月亮') && blockDefault.includes('腰有点疼'))

const blockGroup = storyM.promptBlock({ audienceCtx: ctxGroup, limit: 20, now: T(23, 0) })
ok('群只看到自己群的内容', blockGroup.includes('周末爬山') && !blockGroup.includes('蓝色鲸鱼') && !blockGroup.includes('腰有点疼'))

const sumB = storyM.summaryFor('wechat:wxid_B', { days: 1, now: T(23, 0) })
ok('summaryFor(B) 不含 A', sumB.includes('红色月亮') && !sumB.includes('蓝色鲸鱼'), sumB)
const sumOwner = storyM.summaryFor('owner', { days: 1, now: T(23, 0) })
ok('summaryFor(owner) 能回忆 A', sumOwner.includes('蓝色鲸鱼'), sumOwner)
const sumGroup = storyM.summaryFor(ctxGroup, { days: 1, now: T(23, 0) })
ok('summaryFor(群) 只给自己群', sumGroup.includes('周末爬山') && !sumGroup.includes('红色月亮'))

ok('get(day) 读回同一份', storyM.get(DAY)?.day === DAY && storyM.get(DAY)?.builtAt === story.builtAt)
ok('recent({days:1}) 只有一篇', storyM.recent({ days: 1 }).length === 1)

/* ④ 幂等：同一天重复 build 不重写 ---------------------------------------- */
const again = storyM.buildDay({ day: DAY, now: T(23, 30) })
ok('force=false 且已存在 → 直接返回（builtAt 不变）', again.builtAt === story.builtAt, `${story.builtAt} / ${again.builtAt}`)
const filesNow = fs.readdirSync(paths.storyDir()).filter((f) => f.endsWith('.json'))
ok('同一天只写一份 story 文件', filesNow.length === 1, filesNow.join(','))

/* ⑤ force：重写覆盖同一份文件，并纳入新 ep ------------------------------ */
const a3 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', role: 'user', text: 'A 又补一句：明天再定', at: T(21, 0) })
const stale = storyM.buildDay({ day: DAY, now: T(23, 35) })
ok('force=false 不纳入新 ep（读旧文件）', !stale.threads.some((t) => t.epIds.includes(a3.id)))
const refreshed = storyM.buildDay({ day: DAY, now: T(23, 36), force: true })
ok('force=true 重写并纳入新 ep', refreshed.threads.some((t) => t.epIds.includes(a3.id)))
const filesAfterForce = fs.readdirSync(paths.storyDir()).filter((f) => f.endsWith('.json'))
ok('force 后仍只有一份文件', filesAfterForce.length === 1, filesAfterForce.join(','))
ok('force 后 A 的新条目仍在 A 的 thread 里（aud 不变）', refreshed.threads.every((t) => {
  if (!t.epIds.includes(a3.id)) return true
  return t.aud.includes('chat:wechat:wxid_A') && !t.epIds.includes(b1.id)
}))

/* ⑥ LLM 可选：坏 JSON 落回规则版，且每次提示只含一个受众 ---------------- */
const prompts = []
const badChat = (messages) => {
  prompts.push(messages.map((m) => m.content).join('\n'))
  return '这不是 JSON'
}
const withBadLlm = storyM.buildDay({ day: DAY, now: T(23, 40), chatFn: badChat, force: true })
ok('LLM 返回坏 JSON → 落回 rules', withBadLlm.method === 'rules' && withBadLlm.threads.length > 0)
ok('LLM 确实被调用过', prompts.length > 0, `calls=${prompts.length}`)
const markerGroups = {
  A: ['蓝色鲸鱼', '明天再定'],
  B: ['红色月亮'],
  owner: ['腰有点疼', '去看牙'],
  group: ['周末爬山'],
  public: ['视频好看'],
}
let crossLeak = 0
for (const p of prompts) {
  const hit = Object.entries(markerGroups).filter(([, ms]) => ms.some((m) => p.includes(m))).map(([k]) => k)
  if (hit.length > 1) crossLeak++
}
ok('每次 LLM 提示只含一个受众（不跨联系人）', crossLeak === 0, `cross=${crossLeak}/${prompts.length}`)

const goodChat = () => JSON.stringify({ title: '一段故事', bullets: ['一句短句'], feel: '高兴' })
const withLlm = storyM.buildDay({ day: DAY, now: T(23, 42), chatFn: goodChat, force: true })
ok('LLM 成功时 method=llm', withLlm.method === 'llm')
ok('LLM 后每条 bullet 仍带 epIds（可追溯）', withLlm.threads.every((t) => t.bullets.every((b) => Array.isArray(b.epIds) && b.epIds.length > 0)))
ok('LLM 后 thread.aud 仍按受众分组', withLlm.threads.every((t) => Array.isArray(t.aud) && t.aud.includes('owner')) && withLlm.threads.some((t) => t.aud.includes('chat:wechat:wxid_A')))

/* ⑦ dryRun / 分层开关 / 坏文件 ------------------------------------------ */
const dry = storyM.buildDay({ day: '2026-11-27', now: T2(23, 0), dryRun: true })
const file2 = paths.storyFile(new Date(2026, 10, 27, 12, 0, 0))
ok('dryRun 返回故事但不写盘', Boolean(dry) && dry.threads.length === 0 && !fs.existsSync(file2))

setCfg({ brain: { layers: { daily: false } } })
const off = storyM.buildDay({ day: '2026-11-27', now: T2(23, 10) })
ok('layers.daily=false → buildDay 返回 null', off === null)
ok('layers.daily=false → 不写盘', !fs.existsSync(file2))
setCfg({})

fs.writeFileSync(file2, '{坏文件')
ok('坏 story 文件 → get 返回 null（不抛）', storyM.get('2026-11-27') === null)
ok('坏 story 文件 → recent 跳过它', storyM.recent({ days: 2 }).every((s) => s.day !== '2026-11-27'))

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
