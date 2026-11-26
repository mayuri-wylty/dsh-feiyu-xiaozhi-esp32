// brain KAG 测试（T10）：图来自 topics/entities/facts、有限跳、受众过滤、层关闭。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-kag-'))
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
const facts = await import('../tools/brain/facts.mjs')
const entities = await import('../tools/brain/entities.mjs')
const topics = await import('../tools/brain/topics.mjs')
const kag = await import('../tools/brain/kag.mjs')
const { appendJsonl } = await import('../tools/brain/json.mjs')

const T = (h, m) => new Date(2026, 10, 26, h, m, 0, 0).getTime()
const now = Date.now()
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

/* ① 空库 ---------------------------------------------------------------- */
const empty = kag.build({ cues: '烧鸭', now })
ok('空库 build 返回空（不抛）', empty.items.length === 0 && empty.chars === 0, JSON.stringify(empty))
const emptyGraph = kag.buildGraph({ now, write: false })
ok('空库 buildGraph 节点/边为空', emptyGraph.nodes.length === 0 && emptyGraph.edges.length === 0)
ok('空库 stats 不抛', kag.stats({ now }).nodes === 0)

/* ② 合成图数据 ---------------------------------------------------------- */
const a1 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', role: 'user', text: '联系人A的暗号是蓝色鲸鱼，最近在看《三体》', at: T(10, 0) })
const b1 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B', role: 'user', text: '联系人B的暗号是红色月亮', at: T(11, 0) })
const o1 = addEp({ proc: 'qq', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '主人说今天吃了烧鸭', isOwner: true, at: T(9, 0) })

const fOwner = facts.add({ s: 'owner', p: 'food.eat', o: '烧鸭', prov: [o1.id], conf: 0.9, now })
const fB = facts.add({ s: 'contact:B', p: 'note', o: '红色月亮约定', prov: [b1.id], conf: 0.8, now })
const fA = facts.add({ s: 'contact:A', p: 'note', o: '蓝色鲸鱼暗号', prov: [a1.id], conf: 0.8, now })
ok('三条事实入库', fOwner.ok && fB.ok && fA.ok, JSON.stringify([fOwner.action, fB.action, fA.action]))
entities.sync(episode.allEpisodes(), { now })
topics.build({ now })

const graph = kag.buildGraph({ now, write: true })
ok('buildGraph 产出 nodes/edges', graph.nodes.length > 0 && graph.edges.length > 0, `nodes=${graph.nodes.length} edges=${graph.edges.length}`)
ok('图里同时有 fact/entity/topic', ['fact', 'entity', 'topic'].every((k) => graph.nodes.some((n) => n.kind === k)))
ok('graph.json 落盘', fs.existsSync(paths.kagGraphPath()))
const savedGraph = kag.loadGraph()
ok('loadGraph 读回', Boolean(savedGraph) && savedGraph.nodes.length === graph.nodes.length)
ok('stats 与图一致', kag.stats({ now }).nodes === graph.nodes.length)

/* ③ 线索扩散 + 受众过滤 ------------------------------------------------ */
const ownerDuck = kag.build({ cues: '烧鸭', ctx: ctxOwner, now })
ok('主人按"烧鸭"拿到事实', ownerDuck.items.some((s) => s.includes('烧鸭')), JSON.stringify(ownerDuck.items))
ok('chars 与 items 一致', ownerDuck.chars === ownerDuck.items.join('\n').length)
const bDuck = kag.build({ cues: '烧鸭', ctx: ctxB, now })
ok('B 拿不到主人的"烧鸭"（主人事实只给 owner）', !bDuck.items.join('').includes('烧鸭'), JSON.stringify(bDuck.items))

const bMoon = kag.build({ cues: '红色月亮', ctx: ctxB, now })
ok('B 按"红色月亮"拿到自己的事实', bMoon.items.some((s) => s.includes('红色月亮')), JSON.stringify(bMoon.items))
const aMoon = kag.build({ cues: '红色月亮', ctx: ctxA, now })
ok('A 拿不到 B 的"红色月亮"', !aMoon.items.join('').includes('红色月亮'), JSON.stringify(aMoon.items))
const ownerMoon = kag.build({ cues: '红色月亮', ctx: ctxOwner, now })
ok('主人能拿到 B 的事实', ownerMoon.items.some((s) => s.includes('红色月亮')), JSON.stringify(ownerMoon.items))

const ownerSanTi = kag.build({ cues: '三体', ctx: ctxOwner, now })
ok('主人按"三体"拿到实体/话题', ownerSanTi.items.join('').includes('三体'), JSON.stringify(ownerSanTi.items))
const bSanTi = kag.build({ cues: '三体', ctx: ctxB, now })
ok('B 拿不到只由 A 支撑的"三体"', !bSanTi.items.join('').includes('三体'), JSON.stringify(bSanTi.items))
const aSanTi = kag.build({ cues: '三体', ctx: ctxA, now })
ok('A 拿得到"三体"', aSanTi.items.join('').includes('三体'), JSON.stringify(aSanTi.items))

ok('空线索返回空', kag.build({ cues: '', ctx: ctxOwner, now }).items.length === 0)
ok('不传 ctx 默认主人', kag.build({ cues: '烧鸭', now }).items.some((s) => s.includes('烧鸭')))

/* ④ 预算：maxItems / maxChars / maxHops -------------------------------- */
setCfg({ brain: { kag: { maxItems: 1, maxChars: 600, maxHops: 2 } } })
const capped = kag.build({ cues: '烧鸭 红色月亮 蓝色鲸鱼 三体', ctx: ctxOwner, now })
ok('maxItems=1 生效', capped.items.length <= 1, JSON.stringify(capped.items))
setCfg({ brain: { kag: { maxItems: 6, maxChars: 10, maxHops: 2 } } })
const tiny = kag.build({ cues: '烧鸭 红色月亮 蓝色鲸鱼 三体', ctx: ctxOwner, now })
ok('maxChars 生效', tiny.chars <= 10 && tiny.items.join('\n').length === tiny.chars, JSON.stringify(tiny))
setCfg({ brain: { kag: { maxItems: 6, maxChars: 600, maxHops: 0 } } })
const hop0 = kag.build({ cues: '三体', ctx: ctxOwner, now })
ok('maxHops=0 只保留种子', hop0.nodes >= 1 && hop0.nodes <= graph.nodes.length, `nodes=${hop0.nodes}`)
setCfg({})

/* ⑤ 坏图文件 / 层关闭 -------------------------------------------------- */
fs.writeFileSync(paths.kagGraphPath(), '{坏图')
ok('坏 graph.json → loadGraph 返回 null', kag.loadGraph() === null)
ok('坏 graph.json 不影响在线 build（按源数据现算）', kag.build({ cues: '烧鸭', ctx: ctxOwner, now }).items.some((s) => s.includes('烧鸭')))

fs.rmSync(paths.kagGraphPath(), { force: true })
setCfg({ brain: { layers: { kag: false } } })
const offBuild = kag.build({ cues: '烧鸭', ctx: ctxOwner, now })
ok('kag=false：build 返回 off', offBuild.off === true && offBuild.items.length === 0)
const offGraph = kag.buildGraph({ now })
ok('kag=false：buildGraph no-op 且不写盘', offGraph.off === true && offGraph.nodes.length === 0 && !fs.existsSync(paths.kagGraphPath()))
ok('kag=false：stats 标记 off', kag.stats({ now }).off === true)
setCfg({})
ok('重新开启后在线 build 仍可用', kag.build({ cues: '烧鸭', ctx: ctxOwner, now }).items.some((s) => s.includes('烧鸭')))

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
