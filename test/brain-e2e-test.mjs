// 端到端（T24）：写 → 日故事 → 召回 → 面板 → 备份，一条链跑通。
// 重点不是覆盖每个函数，而是验证"五个通道进同一套脑、隐私边界不被任何一层打破"。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-e2e-'))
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

fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({
  brain: { ownerIds: ['1'], mode: 'shadow', compat: { mode: 'dual' } },
}))

const memory = await import('../tools/lib/memory.mjs')
const brain = await import('../tools/brain/index.mjs')
const episode = await import('../tools/brain/episode.mjs')
const recall = await import('../tools/brain/recall.mjs')
const story = await import('../tools/brain/story.mjs')
const panel = await import('../tools/brain/panel-api.mjs')
const backup = await import('../tools/brain/backup.mjs')
const doctor = await import('../tools/brain/doctor.mjs')
const rawlog = await import('../tools/brain/rawlog.mjs')
const paths = await import('../tools/brain/paths.mjs')

const now = Date.now()
const day = paths.dayName(now)

/* ① 五个通道各写一点，含两条必须隔离的暗号 ----------------------------- */
memory.remember('qq', 'qq:1', '1', 'user', '今天想吃烧鸭', { isOwner: true })
memory.remember('qq', 'qq:1', '1', 'assistant', '那晚上去买半只')
memory.remember('wechat', 'wxid_A', 'wxid_A', 'user', 'A 的暗号：蓝鲸七号')
memory.remember('wechat', 'wxid_A', 'wxid_A', 'assistant', '收到，我不跟别人说')
memory.remember('wechat', 'wxid_B', 'wxid_B', 'user', 'B 的暗号：海豚三号')
memory.remember('qq', 'qq:group-9', '2', 'user', '群里说周末去爬山', { isGroup: true })
memory.remember('bilibili', 'bilibili:BV1', 'up', 'event', '看了一个做菜视频')
brain.onEvent({ proc: 'esp32', platform: 'esp32', chatId: 'esp32:owner', userId: 'owner', role: 'user', text: '小智，放首歌', isOwner: true })

const eps = episode.allEpisodes()
ok('五个通道都进了同一套脑', ['qq', 'wechat', 'bilibili', 'esp32'].every((p) => eps.some((e) => e.where?.platform === p)), JSON.stringify([...new Set(eps.map((e) => e.where?.platform))]))
ok('每条情景都有 raw', eps.every((e) => e.rawId))
ok('raw 按天分片', fs.existsSync(paths.rawFile(now)) && rawlog.readDay(day).length === eps.length)

/* ② 日故事：按受众分组，A/B 不共 thread ------------------------------- */
const st = story.buildDay({ day, now })
ok('日故事生成', Boolean(st) && Array.isArray(st.threads) && st.threads.length > 0, `${st?.threads?.length} 个 thread`)
const threadOfA = st.threads.find((t) => t.epIds?.some((id) => episode.episodeById(id)?.where?.chat === 'wxid_A'))
const threadOfB = st.threads.find((t) => t.epIds?.some((id) => episode.episodeById(id)?.where?.chat === 'wxid_B'))
ok('A 的故事存在', Boolean(threadOfA), threadOfA?.title || '')
ok('B 的故事存在', Boolean(threadOfB), threadOfB?.title || '')
ok('A/B 不在同一个 thread', !threadOfA || !threadOfB || threadOfA.id !== threadOfB.id)
const blockB = story.promptBlock({ audienceCtx: { cls: 'contact', ids: ['chat:wechat:wxid_B'] }, now })
ok('B 的故事块不含 A 的暗号', !String(blockB || '').includes('蓝鲸七号'), String(blockB || '').slice(0, 80))

/* ③ 召回：联系人 B 拿不到 A，主人拿得到 ------------------------------- */
const bundleB = recall.bundle({ platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B', userText: '暗号', now })
ok('B 的召回不含 A 的原文', !JSON.stringify(bundleB.items || bundleB.ep || []).includes('蓝鲸七号'))
const bundleOwner = recall.bundle({ platform: 'qq', chatId: 'qq:1', userId: '1', isOwner: true, userText: '蓝鲸', now })
ok('主人能召回 A 的内容', JSON.stringify(bundleOwner.ep || []).includes('蓝鲸七号'))

/* ④ 面板：概览/时间线/溯源 ------------------------------------------- */
const ov = panel.overview({ now })
ok('面板概览有计数', ov && ov.counts.total >= eps.length && ov.counts.contacts >= 2, JSON.stringify(ov.counts))
const tl = panel.timeline({ now: Date.now() })
ok('时间线按天分组且有内容', tl.days?.length === 1 && tl.days[0].items.length >= eps.length, JSON.stringify(tl.days?.map((d) => d.count)))
const aEp = episode.allEpisodes().find((e) => /蓝鲸七号/.test(String(e.quote)))
const one = panel.episode(aEp.id, { now })
ok('单条能溯到 raw', one?.trace?.some((x) => x.kind === 'raw' && x.status === 'ok'), JSON.stringify(one?.trace?.map((x) => x.kind + ':' + (x.status || 'ok'))))

/* ⑤ 备份 + doctor ------------------------------------------------------ */
const bk = backup.backup({})
ok('备份成功且校验通过', bk.ok && backup.verify({ dir: bk.dir }).ok, `${bk.files} 个文件`)
const d = doctor.run({ measurePrompt: false })
ok('doctor 能跑完（八层体检）', d && typeof d.ok === 'boolean' && d.items.some((i) => /L1 原文可溯源/.test(i.name)))
ok('doctor 的微信行全部带联系人标签', d.items.find((i) => /V4 微信行都带联系人标签/.test(i.name))?.ok === true)

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
