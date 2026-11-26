// L1 原文层测试：raw 按天分片、字段可溯源、写入幂等、崩溃恢复补 ep。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-raw-'))
process.env.FEIYU_DATA_DIR = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp
process.env.DSH_HOME = path.join(tmp, '.dsh')
process.env.FEIYU_BRAIN_MIRROR = '0'

let bad = 0
const ok = (name, pass, detail = '') => {
  if (!pass) bad++
  console.log(`${pass ? '  ✓' : '  ✗'} ${name}${detail ? ' —— ' + detail : ''}`)
}

const event = await import('../tools/brain/event.mjs')
const episode = await import('../tools/brain/episode.mjs')
const rawlog = await import('../tools/brain/rawlog.mjs')
const wire = await import('../tools/brain/wire.mjs')
const paths = await import('../tools/brain/paths.mjs')

/* ① 一条消息 = raw + ep，字段互相指得到 -------------------------------- */
const sent = event.emit({
  proc: 'w', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user',
  text: '原始层的一句话', isOwner: true, msgId: 'raw-1',
})
ok('事件写入成功', sent.ok === true, sent.reason || '')
const ing = episode.ingest({ limit: 10 })
ok('摄入 1 条', ing.ingested === 1, JSON.stringify(ing))
const ep = episode.allEpisodes()[0]
ok('情景带 rawId', Boolean(ep?.rawId), ep?.rawId || '')
ok('情景 id 确定性（同 ev 同 id）', ep.id === episode.epIdOf(sent.event), ep.id)

const day = paths.dayName(ep.at)
const rawRows = rawlog.readDay(day)
const row = rawRows.find((r) => r.id === ep.rawId)
ok('raw 按天分片', fs.existsSync(paths.rawFile(ep.at)) && rawRows.length === 1)
ok('raw 行指回事件与情景', row?.ev === sent.event.ev && row?.ep === ep.id, JSON.stringify(row && { ev: row.ev, ep: row.ep }))
ok('raw 留原话与隐私标签', row?.text === '原始层的一句话' && row?.vis?.cls === 'owner', JSON.stringify(row?.vis))
ok('raw 带平台/会话/作用域', row?.platform === 'qq' && row?.chat === 'qq:1' && row?.scope === 'private')

/* ② 写入幂等：同一条情景重复落 raw 不会多行 ---------------------------- */
const before = rawlog.readDay(day).length
rawlog.append(sent.event, ep)
ok('raw 写入幂等', rawlog.readDay(day).length === before, `${before} → ${rawlog.readDay(day).length}`)

/* ③ 崩溃恢复：raw 有、ep 没有 ------------------------------------------ */
const ev2 = wire.normalize({
  proc: 'w', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user',
  text: '崩在中间的一句', isOwner: true, msgId: 'raw-2',
}, { ownerIds: ['1'] }).event
const ep2 = episode.makeEpisode(ev2)
ok('模拟：只写了 raw', rawlog.append(ev2, ep2) !== null)
ok('模拟：ep 确实缺失', episode.episodeById(ep2.id) === null, ep2.id)

const rec = episode.recoverRaw({ minGapMs: 0 })
ok('recover 补回缺失的 ep', rec.recovered === 1, JSON.stringify(rec))
const back = episode.episodeById(ep2.id)
ok('补回的 ep 保持原 id 且带 rawId', Boolean(back) && back.id === ep2.id && Boolean(back.rawId), back?.id || '')
ok('补回的 ep 保留原文', /崩在中间/.test(String(back?.quote || '')), back?.quote || '')

const rec2 = episode.recoverRaw({ minGapMs: 0 })
ok('recover 幂等（再跑不重复）', rec2.recovered === 0, JSON.stringify(rec2))

/* ④ 统计 ---------------------------------------------------------------- */
const st = rawlog.stats()
ok('raw stats 有天数与字节数', st.days >= 1 && st.bytes > 0, JSON.stringify(st))

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
