// brain 话题树 / 实体索引测试（T7）：
//   正常、空库、坏文件、layers.lexicon=false、跨联系人不可见。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-topics-'))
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
const topics = await import('../tools/brain/topics.mjs')
const entities = await import('../tools/brain/entities.mjs')
const { appendJsonl } = await import('../tools/brain/json.mjs')

const T = (h, m) => new Date(2026, 10, 26, h, m, 0, 0).getTime()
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

const ctxA = vis.contextOf({ platform: 'wechat', chatId: 'wxid_A' })
const ctxB = vis.contextOf({ platform: 'wechat', chatId: 'wxid_B' })
const ctxOwner = vis.contextOf({ platform: 'qq', chatId: 'qq:1', userId: '1', isOwner: true })
const ctxGroup = vis.contextOf({ platform: 'qq', chatId: 'qq:group-9', groupId: 'group-9', isGroup: true })

/* ① 空库：四个入口都不抛、不写坏文件 ------------------------------------ */
const emptyBuild = topics.build({ now: T(8, 0), write: false })
ok('空库 build 返回空（不抛）', emptyBuild.nodes.length === 0 && emptyBuild.links.length === 0, JSON.stringify(emptyBuild))
ok('空库 entities.all 为空', entities.all().length === 0)
ok('空库 entities.match 为空', entities.match('三体').length === 0)
ok('空库 tree 为空', topics.tree({ depth: 2 }).length === 0)
ok('空库 match 为空', topics.match('鲸鱼').length === 0)

/* ② 合成数据 ------------------------------------------------------------ */
const a1 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', role: 'user', text: '联系人A的暗号是蓝色鲸鱼，最近在看《三体》', at: T(10, 0) })
const a2 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', role: 'user', text: 'A 又聊《三体》，说还是蓝色鲸鱼好看', at: T(10, 5) })
const b1 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B', role: 'user', text: '联系人B的暗号是红色月亮', at: T(11, 0) })
const owner1 = addEp({ proc: 'qq', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '主人说最近在学量子力学', isOwner: true, at: T(9, 0) })
const owner2 = addEp({ proc: 'qq', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '主人提到了@小明，说小明也在学量子力学', isOwner: true, at: T(9, 10) })
const group1 = addEp({ proc: 'qq', platform: 'qq', chatId: 'qq:group-9', groupId: 'group-9', userId: '2', role: 'user', text: '群里在聊周末爬山', isGroup: true, at: T(15, 0) })
ok('合成 6 条 ep', episode.allEpisodes().length === 6, `ep=${episode.allEpisodes().length}`)

const assign1 = topics.assign(a1)
ok('assign 返回非空、按分排序', assign1.length > 0 && assign1.every((x, i) => i === 0 || assign1[i - 1].score >= x.score), JSON.stringify(assign1.slice(0, 3)))
ok('assign 有实体话题（三体）', assign1.some((x) => x.name === '三体' && x.via === 'entity'), JSON.stringify(assign1))
ok('assign 有关键词话题（鲸鱼）', assign1.some((x) => x.name === '鲸鱼' && x.via === 'cooc'), JSON.stringify(assign1.filter((x) => x.name === '鲸鱼')))
ok('assign 在层开时为空 ep 不抛', topics.assign({}).length === 0)

/* ③ build：nodes / links / 落盘形状 ------------------------------------ */
const built = topics.build({ now: T(23, 0) })
ok('build 产出 nodes 与 links', built.nodes.length > 0 && built.links.length > 0, `nodes=${built.nodes.length} links=${built.links.length}`)
const doc = JSON.parse(fs.readFileSync(paths.topicsPath(), 'utf8'))
ok('topics.json 形状 {v,builtAt,docs,nodes}',
  doc.v === 1 && doc.builtAt > 0 && doc.docs === 6 && Array.isArray(doc.nodes),
  JSON.stringify({ v: doc.v, docs: doc.docs, nodes: doc.nodes.length }))
const nodeShapeOk = doc.nodes.every((n) => typeof n.id === 'string' && typeof n.name === 'string'
  && (n.parent === null || typeof n.parent === 'string') && Array.isArray(n.kw)
  && Number.isFinite(n.weight) && Number.isFinite(n.first) && Number.isFinite(n.last) && Number.isFinite(n.epCount))
ok('每个 node 形状 {id,name,parent,kw,weight,first,last,epCount}', nodeShapeOk)
const linkRows = fs.readFileSync(paths.topicLinksPath(), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
ok('topic-links.jsonl 形状 {topicId,epId,score,via,at}',
  linkRows.length > 0 && linkRows.every((r) => r.topicId && r.epId && Number.isFinite(r.score) && ['entity', 'kw', 'cooc'].includes(r.via) && Number.isFinite(r.at)),
  `${linkRows.length} links`)
ok('A 的 ep 有话题链接', linkRows.some((r) => r.epId === a1.id))
ok('B 的 ep 有话题链接', linkRows.some((r) => r.epId === b1.id))

/* ④ 树：关键词挂在同现实体下 ------------------------------------------- */
const kwSanTi = built.nodes.find((n) => n.id === assign1.find((x) => x.name === '三体' && x.via === 'cooc')?.id)
const entSanTi = built.nodes.find((n) => n.id === assign1.find((x) => x.name === '三体' && x.via === 'entity')?.id)
ok('三体关键词节点存在', Boolean(kwSanTi))
ok('三体实体节点存在', Boolean(entSanTi))
ok('关键词"三体"的 parent = 实体"三体"（同现≥2）', Boolean(kwSanTi && entSanTi && kwSanTi.parent === entSanTi.id), JSON.stringify({ parent: kwSanTi?.parent, ent: entSanTi?.id }))
const flat = topics.tree({ depth: 1 })
ok('tree(depth=1) 返回扁平节点', Array.isArray(flat) && flat.length > 0 && !('children' in flat[0]))
const nested = topics.tree({ depth: 2 })
ok('tree(depth=2) 返回带 children 的根', Array.isArray(nested) && nested.length > 0 && Array.isArray(nested[0].children))
const entRoot = nested.find((n) => n.id === entSanTi?.id)
ok('tree(depth=2) 实体节点下挂着关键词', Boolean(entRoot) && entRoot.children.some((c) => c.id === kwSanTi?.id))
ok('tree(depth=1) 带受众过滤不抛', Array.isArray(topics.tree({ depth: 1, audienceCtx: ctxB })))
ok('tree(B) 里没有只由 A 支撑的"三体"', !topics.tree({ depth: 1, audienceCtx: ctxB }).some((n) => n.name === '三体'))

/* ⑤ 隐私：A 的话题不能出现在 B 的上下文 -------------------------------- */
const mA = topics.match('蓝色鲸鱼', { audienceCtx: ctxA })
const mB = topics.match('蓝色鲸鱼', { audienceCtx: ctxB })
const mOwner = topics.match('蓝色鲸鱼', { audienceCtx: ctxOwner })
ok('A 查得到自己的鲸鱼话题', mA.some((n) => n.name === '鲸鱼'), mA.map((n) => n.name).join(','))
ok('主人查得到 A 的鲸鱼话题', mOwner.some((n) => n.name === '鲸鱼'), mOwner.map((n) => n.name).join(','))
ok('B 查不到 A 的鲸鱼话题（跨联系人硬锁）', !mB.some((n) => ['鲸鱼', '色鲸', '蓝色'].includes(n.name)), mB.map((n) => n.name).join(','))
ok('B 查不到只由 A 支撑的"三体"', topics.match('三体', { audienceCtx: ctxB }).length === 0)
ok('A 查得到"三体"', topics.match('三体', { audienceCtx: ctxA }).length > 0)
ok('不传 audienceCtx 默认按主人（全量）', topics.match('鲸鱼').some((n) => n.name === '鲸鱼'))

const la = topics.linksFor(a1.id, { audienceCtx: ctxA })
const lb = topics.linksFor(a1.id, { audienceCtx: ctxB })
ok('linksFor(A 的 ep, A) 非空', la.length > 0)
ok('linksFor(A 的 ep, B) 为空', lb.length === 0)
ok('linksFor(A 的 ep, 主人) 非空', topics.linksFor(a1.id, { audienceCtx: ctxOwner }).length > 0)
ok('linksFor(B 的 ep, A) 为空', topics.linksFor(b1.id, { audienceCtx: ctxA }).length === 0)
ok('群条目对自己的群可见', topics.linksFor(group1.id, { audienceCtx: ctxGroup }).length > 0)
ok('群条目对 B 不可见', topics.linksFor(group1.id, { audienceCtx: ctxB }).length === 0)

/* ⑥ 实体索引：增量 / 类型 / 合并 --------------------------------------- */
const allEps = episode.allEpisodes()
const syn = entities.sync(allEps, { now: T(23, 0) })
ok('sync 首次入库', syn.docs === 6 && syn.added > 0 && syn.items > 0, JSON.stringify(syn))
const itemSanTi = entities.all().find((x) => x.name === '三体')
const itemXiaoMing = entities.all().find((x) => x.name === '小明')
ok('《三体》识别为 work', itemSanTi?.kind === 'work', JSON.stringify(itemSanTi))
ok('@小明识别为 person', itemXiaoMing?.kind === 'person', JSON.stringify(itemXiaoMing))
ok('实体记录 epIds 与 mentions', itemSanTi?.epIds.includes(a1.id) && itemSanTi?.mentions >= 2, JSON.stringify({ epIds: itemSanTi?.epIds, mentions: itemSanTi?.mentions }))
ok('entity 文件在 index/entities.json', fs.existsSync(paths.entityIndexPath()))
const st = entities.stats()
ok('stats 统计 byKind', st.items === entities.all().length && st.byKind.work >= 1 && st.byKind.person >= 1, JSON.stringify(st))
ok('match 命中实体', entities.match('三体第二部').some((x) => x.name === '三体'))
ok('match 按受众过滤：B 查不到 A 的三体', entities.match('三体', { audienceCtx: ctxB }).length === 0)
ok('match 按受众过滤：A 查得到三体', entities.match('三体', { audienceCtx: ctxA }).length > 0)
const syn2 = entities.sync(allEps, { now: T(23, 10) })
ok('重复 sync 幂等（docs=0）', syn2.docs === 0 && syn2.items === syn.items && syn2.added === 0, JSON.stringify(syn2))

// 人为塞一条重复（《三体》/别名），merge 应合并回一条
const rawIndex = JSON.parse(fs.readFileSync(paths.entityIndexPath(), 'utf8'))
rawIndex.items.push({
  id: 'ent-dup', kind: 'work', name: '《三体》', aliases: ['三体'], first: T(10, 0), last: T(10, 5), mentions: 2, epIds: [a2.id],
})
fs.writeFileSync(paths.entityIndexPath(), JSON.stringify(rawIndex))
const merged = entities.merge({ now: T(23, 20) })
ok('merge 合并同名/别名', merged.merged === 1 && merged.items === st.items, JSON.stringify(merged))
const mergedSanTi = entities.all().filter((x) => x.name === '三体' || x.aliases.includes('三体'))
ok('merge 后只剩一条三体', mergedSanTi.length === 1, JSON.stringify(mergedSanTi.map((x) => ({ name: x.name, aliases: x.aliases }))))

/* ⑦ 坏文件不抛 ---------------------------------------------------------- */
fs.writeFileSync(paths.topicsPath(), '{这不是 JSON')
ok('坏 topics 文件：tree 返回空', topics.tree({ depth: 2 }).length === 0)
ok('坏 topics 文件：match 返回空', topics.match('鲸鱼').length === 0)
ok('坏 topics 文件：stats 不抛', topics.stats().nodes === 0)
fs.writeFileSync(paths.entityIndexPath(), '{坏实体表')
ok('坏 entities 文件：all 返回空', entities.all().length === 0)
ok('坏 entities 文件：stats 不抛', entities.stats().items === 0)
const recovered = entities.sync(allEps, { now: T(23, 30) })
ok('坏 entities 文件后 sync 自愈', recovered.docs === 6 && recovered.items > 0, JSON.stringify(recovered))

/* ⑧ layers.lexicon=false：全部 no-op ----------------------------------- */
fs.rmSync(paths.topicsPath(), { force: true })
fs.rmSync(paths.topicLinksPath(), { force: true })
fs.rmSync(paths.entityIndexPath(), { force: true })
setCfg({ brain: { layers: { lexicon: false } } })
const offBuild = topics.build({ now: T(23, 40) })
ok('lexicon=false：build 返回 off 且不写盘',
  offBuild.off === true && offBuild.nodes.length === 0
  && !fs.existsSync(paths.topicsPath()) && !fs.existsSync(paths.topicLinksPath()), JSON.stringify(offBuild))
ok('lexicon=false：assign 返回空', topics.assign(a1).length === 0)
ok('lexicon=false：match/tree/linksFor 返回空',
  topics.match('鲸鱼').length === 0 && topics.tree({ depth: 2 }).length === 0 && topics.linksFor(a1.id).length === 0)
const offSync = entities.sync(allEps)
ok('lexicon=false：entities.sync no-op 且不写盘', offSync.off === true && !fs.existsSync(paths.entityIndexPath()), JSON.stringify(offSync))
ok('lexicon=false：entities.all/match/merge 为空',
  entities.all().length === 0 && entities.match('三体').length === 0 && entities.merge().off === true)
ok('lexicon=false：stats 标记 off', topics.stats().off === true && entities.stats().off === true)
setCfg({})

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
