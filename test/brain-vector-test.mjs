// brain 向量测试（T10）：hash 向量确定性、默认关、增量、受众过滤、重建、provider。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-vector-'))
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
const hash = await import('../tools/brain/vector/hash.mjs')
const vector = await import('../tools/brain/vector/index.mjs')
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

/* ① hash 向量：确定性 / 维度 / int8 base64 --------------------------------- */
const v1 = hash.hashVec('蓝色鲸鱼', { dim: 64 })
const v2 = hash.hashVec('蓝色鲸鱼', { dim: 64 })
ok('hashVec 维度正确', v1.length === 64)
ok('hashVec 确定性（同文本同向量）', hash.encodeVec(v1) === hash.encodeVec(v2))
const emb = hash.embed('蓝色鲸鱼', { dim: 64 })
ok('embed 返回 {vec,dim,model}', typeof emb.vec === 'string' && emb.dim === 64 && emb.model === 'hash-v1-d64')
const decoded = hash.decodeVec(emb.vec)
ok('base64 解码回 64 字节 int8', decoded.length === 64 && decoded instanceof Int8Array)
ok('自相似度为 1', Math.abs(hash.cosine(emb.vec, emb.vec) - 1) < 1e-6)
const near = hash.cosine(hash.embed('蓝色鲸鱼', { dim: 64 }).vec, hash.embed('蓝色鲸鱼好看', { dim: 64 }).vec)
const far = hash.cosine(hash.embed('蓝色鲸鱼', { dim: 64 }).vec, hash.embed('量子力学很难', { dim: 64 }).vec)
ok('相近文本比无关文本更像', near > far, `near=${near.toFixed(3)} far=${far.toFixed(3)}`)

/* ② 默认关：layers.vector=false 全部 no-op ------------------------------- */
ok('默认 enabled()=false', vector.enabled() === false)
const offUp = vector.upsert([])
ok('默认 upsert no-op', offUp.off === true && offUp.upserted === 0)
ok('默认 search no-op', vector.search('鲸鱼').off === true && vector.search('鲸鱼').items.length === 0)
ok('默认 rebuild no-op', vector.rebuild().off === true)
ok('默认 stats 标记 off', vector.stats().off === true)
ok('默认不写 vector 目录', !fs.existsSync(paths.vectorDir()))

/* ③ 打开后的正常路径 ---------------------------------------------------- */
setCfg({ brain: { layers: { vector: true }, vector: { enabled: true, provider: 'hash', dim: 64, topK: 12, weight: 0 } } })
ok('layers.vector=true → enabled()', vector.enabled() === true)
ok('空库 search 返回空', vector.search('鲸鱼', { ctx: ctxOwner }).items.length === 0)

const a1 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', role: 'user', text: '联系人A的暗号是蓝色鲸鱼', at: T(10, 0) })
const b1 = addEp({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B', role: 'user', text: '联系人B的暗号是红色月亮', at: T(11, 0) })
const o1 = addEp({ proc: 'qq', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '主人最近在学量子力学', isOwner: true, at: T(9, 0) })

const up = vector.upsert(episode.allEpisodes())
ok('upsert 写入 3 条', up.upserted === 3 && up.off === false, JSON.stringify(up))
ok('向量分片落在 index/vector/YYYY-MM.jsonl', fs.existsSync(paths.vectorFile(new Date(2026, 10, 15, 12, 0, 0, 0))))
const vecRows = fs.readFileSync(paths.vectorFile(new Date(2026, 10, 15, 12, 0, 0, 0)), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
ok('向量行形状 {id,kind,vec,dim,model,at}',
  vecRows.length === 3 && vecRows.every((r) => r.id && r.kind === 'ep' && typeof r.vec === 'string' && r.dim === 64 && r.model && Number.isFinite(r.at)))

const hitOwner = vector.search('蓝色鲸鱼', { ctx: ctxOwner, limit: 3 })
ok('主人按线索找回 A 的记忆', hitOwner.items[0]?.id === a1.id, JSON.stringify(hitOwner.items))
ok('weight 默认 0（不改变 recall 排序）', hitOwner.weight === 0)
ok('检索结果带 score', hitOwner.items.every((x) => Number.isFinite(x.score)))

const hitA = vector.search('蓝色鲸鱼', { ctx: ctxA, limit: 3 })
const hitB = vector.search('蓝色鲸鱼', { ctx: ctxB, limit: 3 })
ok('A 查得到自己的记忆', hitA.items.some((x) => x.id === a1.id))
ok('B 查不到 A 的记忆（跨联系人硬锁）', !hitB.items.some((x) => x.id === a1.id), JSON.stringify(hitB.items))

const up2 = vector.upsert(episode.allEpisodes())
ok('重复 upsert 幂等（按 id 去重）', up2.upserted === 0 && up2.skipped === 3, JSON.stringify(up2))

/* ④ rebuild：删掉分片按现有 ep 重算 ------------------------------------- */
const rb = vector.rebuild()
ok('rebuild 删除旧分片并重算', rb.removed >= 1 && rb.upserted === 3, JSON.stringify(rb))
ok('rebuild 后仍能检索', vector.search('红色月亮', { ctx: ctxB, limit: 3 }).items[0]?.id === b1.id)

/* ⑤ provider：默认 hash；http 只检查形状与缺参保护 --------------------- */
const hp = vector.provider({ vector: { provider: 'hash', dim: 32 } })
ok('hash provider 同步', hp.id === 'hash' && hp.async === false && hp.dim === 32)
const httpP = vector.provider({ vector: { provider: 'http', dim: 64, http: { base_url: 'http://127.0.0.1:1/embed', model: 'm' } } })
ok('http provider 异步且有 endpoint', httpP.id === 'http' && httpP.async === true && httpP.enabled === true)
const httpBad = vector.provider({ vector: { provider: 'http' } })
ok('http provider 缺 base_url/model → disabled（不外呼）', httpBad.enabled === false)

/* ⑥ 层关闭：即使已有数据也不再工作 ------------------------------------- */
const filesBefore = fs.readdirSync(paths.vectorDir()).sort().join(',')
setCfg({ brain: { layers: { vector: false }, vector: { enabled: true, provider: 'hash', dim: 64 } } })
ok('vector=false：enabled() 为 false', vector.enabled() === false)
ok('vector=false：search 返回 off', vector.search('蓝色鲸鱼').off === true && vector.search('蓝色鲸鱼').items.length === 0)
ok('vector=false：upsert 不写盘', vector.upsert(episode.allEpisodes()).off === true && fs.readdirSync(paths.vectorDir()).sort().join(',') === filesBefore)
ok('vector=false：rebuild 不删不写', vector.rebuild().off === true && fs.readdirSync(paths.vectorDir()).sort().join(',') === filesBefore)
ok('vector=false：stats 标记 off', vector.stats().off === true)
setCfg({ brain: { layers: { vector: true }, vector: { enabled: true, provider: 'hash', dim: 64 } } })
ok('重新打开后旧向量仍可检索', vector.search('蓝色鲸鱼', { ctx: ctxOwner, limit: 3 }).items.some((x) => x.id === a1.id))

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
