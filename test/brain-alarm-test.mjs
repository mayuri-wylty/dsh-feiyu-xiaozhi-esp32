// brain 闹钟测试（L8）：正常到点、睡过头补投、睡一整天只巡更一次、ack 结案、
// wins 去重、层关闭零写盘。全部数据落在临时 FEIYU_DATA_DIR。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-alarm-'))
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

const alarms = await import('../tools/brain/alarms.mjs')
const wins = await import('../tools/brain/wins.mjs')
const intents = await import('../tools/brain/intents.mjs')
const paths = await import('../tools/brain/paths.mjs')
const { readJsonl, appendJsonl } = await import('../tools/brain/json.mjs')

const MIN = 60_000
const HOUR = 3600_000
const now = Date.now()
const fires = () => readJsonl(paths.alarmFiresPath())

// ① 建一条；到点前 not due，到点 due；catchUp 正常投一次，fires 只一条
const done = intents.create({ object: '把碗洗了', verify: 'delivery', now })
intents.settle(done.intent.id, { ok: true, evidence: ['delivery:qq:owner#1'], now })
const a = alarms.create({ text: '喝口水', dueAt: now + 30_000, now })
ok('create 成功并带 id', a.ok === true && Boolean(a.alarm?.id), a.reason || a.alarm?.id)
ok('到点前 due() 不含它', !alarms.due({ now: now + 10_000 }).some((x) => x.id === a.alarm.id))
ok('到点后 due() 含它', alarms.due({ now: now + 30_000 }).some((x) => x.id === a.alarm.id))

const seen = []
const spy = (p) => { seen.push(p); return true }
const r1 = alarms.catchUp({ now: now + 40_000, deliver: spy })
ok('准点到点只投一次 kind=due', r1.delivered.length === 1 && r1.delivered[0].kind === 'due', JSON.stringify(r1.delivered.map((x) => x.kind)))
ok('投递内容带「做对的本本」', /做对的本本/.test(seen[0]?.text || ''), String(seen[0]?.text || '').slice(0, 40))
ok('今天做完的意图进了本本', wins.all().some((x) => x.source === 'intent' && x.ref === done.intent.id))
ok('deliver 收到 {kind, alarm, text}', seen[0]?.kind === 'due' && seen[0]?.alarm?.id === a.alarm.id && typeof seen[0]?.text === 'string')
ok('fires.jsonl 有一条且 delivered=true', fires().length === 1 && fires()[0].kind === 'due' && fires()[0].delivered === true)
const r1b = alarms.catchUp({ now: now + 40_000, deliver: spy })
ok('重复 catchUp 不再投', r1b.delivered.length + r1b.patrol.length === 0 && fires().length === 1)
ok('投完状态是 fired', alarms.list().find((x) => x.id === a.alarm.id)?.state === 'fired')

// ② ack 后不再 due / 不再投
const d = alarms.create({ text: '提前做完的事', dueAt: now + 1_000, now })
ok('未 ack 时 due 含它', alarms.due({ now: now + 2_000 }).some((x) => x.id === d.alarm.id))
const ackD = alarms.ack(d.alarm.id, { evidence: '提前做完了', now: now + 2_000 })
ok('ack 写入 acks 且状态 acked', ackD.ok === true && ackD.alarm.state === 'acked' && ackD.alarm.acks.length === 1)
ok('ack 后 due() 不含它', !alarms.due({ now: now + 2 * MIN }).some((x) => x.id === d.alarm.id))
const rAck = alarms.catchUp({ now: now + 2 * MIN, deliver: spy })
ok('ack 过的不会被补投', !rAck.delivered.some((x) => x.alarmId === d.alarm.id) && fires().every((f) => f.alarmId !== d.alarm.id))
ok('ack 是幂等的（再 ack 不重复记）', alarms.ack(d.alarm.id, { now: now + 3_000 }).action === 'already-acked')

// ③ 睡 120 分钟：补投一次 kind=catchup，不重复
const b = alarms.create({ text: '睡过头也要说一声', dueAt: now, now })
const t2 = now + 120 * MIN
const seen2 = []
const r2 = alarms.catchUp({ now: t2, deliver: (p) => { seen2.push(p); return true } })
ok('睡 120 分钟 → 补投一次', r2.delivered.length === 1 && r2.delivered[0].kind === 'catchup', JSON.stringify(r2.delivered.map((x) => x.kind)))
ok('补投的是那条闹钟', r2.delivered[0]?.alarmId === b.alarm.id, r2.delivered[0]?.alarmId)
ok('补投也写 fires 且 delivered 如实', fires().filter((f) => f.kind === 'catchup').length === 1 && fires().find((f) => f.kind === 'catchup')?.delivered === true)
const beforeDup = fires().length
const r2b = alarms.catchUp({ now: t2, deliver: () => true })
ok('补投不重复', r2b.delivered.length + r2b.patrol.length === 0 && fires().length === beforeDup)
ok('补投后状态 fired', alarms.list().find((x) => x.id === b.alarm.id)?.state === 'fired')

// 把之前的 fired 条结案，避免它们在 30 小时场景里也被巡更
alarms.ack(a.alarm.id, { evidence: '喝过了', now: t2 })
alarms.ack(b.alarm.id, { evidence: '后来看到了', now: t2 })
ok('fired → acked 后不再 due', !alarms.due({ now: t2 + 1 }).some((x) => [a.alarm.id, b.alarm.id].includes(x.id)))

// ④ 睡 30 小时：只发一次巡更，带 todo，状态不重复
const debt = intents.create({ object: '还没回主人的消息', verify: 'delivery', dueAt: now - 2 * HOUR, now })
const c = alarms.create({ text: '深夜记得关灯', dueAt: now, now })
const t3 = now + 30 * HOUR
const seen3 = []
const r3 = alarms.catchUp({ now: t3, deliver: (p) => { seen3.push(p); return true } })
ok('睡 30 小时只发一次巡更', r3.patrol.length === 1 && r3.patrol[0].kind === 'patrol', JSON.stringify(r3.patrol.map((x) => x.kind)))
ok('巡更投的是那条闹钟', r3.patrol[0]?.alarmId === c.alarm.id, r3.patrol[0]?.alarmId)
ok('巡更附带 todo（欠账前 3 条）', r3.patrol[0]?.todo?.length >= 1 && r3.patrol[0].todo.some((x) => x.id === debt.intent.id), JSON.stringify(r3.patrol[0]?.todo))
ok('巡更正文里能看到欠账', /还没回主人的消息/.test(r3.patrol[0]?.text || '') && /还欠着的/.test(r3.patrol[0]?.text || ''))
ok('巡更只写一条 fire 且 delivered=true', fires().filter((f) => f.kind === 'patrol').length === 1 && fires().find((f) => f.kind === 'patrol')?.delivered === true)
const beforePatrol = fires().length
const r3b = alarms.catchUp({ now: t3 + HOUR, deliver: () => true })
ok('巡更状态不重复推进', r3b.patrol.length === 0 && fires().length === beforePatrol)
const savedC = alarms.list().find((x) => x.id === c.alarm.id)
ok('巡更后状态 missed 且 patrolAt 只记一次', savedC?.state === 'missed' && Number(savedC?.patrolAt) === t3 && savedC?.checkCount === 1, `state=${savedC?.state} checkCount=${savedC?.checkCount}`)

// ④b 状态写失败（alarms.json 仍是 pending，但 fire 已落）：下一轮只补状态，绝不重发
const lostDueAt = now + 200 * HOUR
const lost = alarms.create({ text: '状态没写进去的那条', dueAt: lostDueAt, now })
const lostFireAt = lostDueAt + MIN
appendJsonl(paths.alarmFiresPath(), {
  id: 'fi-test-lost', at: lostFireAt, kind: 'due', alarmId: lost.alarm.id,
  delivered: true, text: lost.alarm.text, evidence: [],
})
const seenLost = []
const rLost = alarms.catchUp({ now: lostDueAt + 2 * MIN, deliver: (p) => { seenLost.push(p); return true } })
const lostSaved = alarms.list().find((x) => x.id === lost.alarm.id)
ok('已投递的 pending 闹钟不重发', seenLost.length === 0 && rLost.delivered.length + rLost.patrol.length === 0,
  JSON.stringify(seenLost.map((x) => x.kind)))
ok('下一轮补推进状态（fired + firedAt 取投递时刻）',
  lostSaved?.state === 'fired' && Number(lostSaved?.firedAt) === lostFireAt,
  JSON.stringify({ state: lostSaved?.state, firedAt: lostSaved?.firedAt }))
ok('补状态被计数（repaired）', Number(rLost.repaired) >= 1, String(rLost.repaired))
alarms.ack(lost.alarm.id, { evidence: '补过状态了', now: lostDueAt + 3 * MIN })

// ④c 巡更状态没写进去：同样不重发
const lostPAt = now + 210 * HOUR
const lostP = alarms.create({ text: '巡更状态丢了', dueAt: lostPAt, now })
const lostPFireAt = lostPAt + 3 * HOUR
appendJsonl(paths.alarmFiresPath(), {
  id: 'fi-test-lostp', at: lostPFireAt, kind: 'patrol', alarmId: lostP.alarm.id,
  delivered: true, text: lostP.alarm.text, evidence: [],
})
const seenLostP = []
const rLostP = alarms.patrol({ now: lostPAt + 4 * HOUR, deliver: (p) => { seenLostP.push(p); return true } })
const lostPSaved = alarms.list().find((x) => x.id === lostP.alarm.id)
ok('已巡更过的不再重发', seenLostP.length === 0 && rLostP.patrol.length === 0)
ok('巡更状态被补推进（patrolAt 取投递时刻）',
  Number(lostPSaved?.patrolAt) === lostPFireAt && lostPSaved?.state === 'missed',
  JSON.stringify({ state: lostPSaved?.state, patrolAt: lostPSaved?.patrolAt }))
alarms.ack(lostP.alarm.id, { evidence: '补过巡更了', now: lostPAt + 5 * HOUR })

// ⑤ wins 去重
const w1 = wins.add({ source: 'probe', ref: 'same', text: '第一件做对的事', at: now })
const w2 = wins.add({ source: 'probe', ref: 'same', text: '换了个说法也不记', at: now + 1 })
ok('同 source+ref 只留一条', w1?.id && w2 === null && wins.all().filter((x) => x.source === 'probe' && x.ref === 'same').length === 1)
wins.add({ source: 'probe', ref: 'long', text: '很长'.repeat(100), at: now + 2 })
ok('promptBlock 不超过 120 字', wins.promptBlock().length <= 120, String(wins.promptBlock().length))
ok('recent 新→旧', wins.recent({ limit: 1 })[0]?.id === wins.all().at(-1)?.id)

// ⑤b 异步投递：等真实结果再落账（QQ 私聊发送走这条）
const asyncAt = now + 51 * MIN
const dAsync = alarms.create({ text: '异步投递成功', dueAt: asyncAt, now })
const seenAsync = []
const ra = await alarms.catchUpAsync({ now: asyncAt + MIN, deliver: async (p) => { seenAsync.push(p); return true } })
ok('catchUpAsync 等真实投递成功', ra.delivered.length === 1 && ra.delivered[0].delivered === true && seenAsync.length === 1, JSON.stringify(ra.delivered.map((x) => x.delivered)))
ok('异步投递成功后状态 fired', alarms.list().find((x) => x.id === dAsync.alarm.id)?.state === 'fired')

const failAt = now + 53 * MIN
const dFail = alarms.create({ text: '异步投递失败', dueAt: failAt, now })
const rb = await alarms.catchUpAsync({ now: failAt + MIN, deliver: async () => false })
ok('catchUpAsync 投递失败如实记 delivered=false', rb.delivered.length === 1 && rb.delivered[0].delivered === false)
const rb2 = await alarms.catchUpAsync({ now: failAt + 2 * MIN, deliver: async () => true })
ok('异步投递失败后不重复投（状态已推进）', rb2.delivered.length === 0 && rb2.patrol.length === 0)
ok('失败条目已进入 fired', alarms.list().find((x) => x.id === dFail.alarm.id)?.state === 'fired')

const patrolAt = now + 56 * MIN
const dPatrol = alarms.create({ text: '异步巡更', dueAt: patrolAt, now })
const rp = await alarms.patrolAsync({ now: patrolAt + 4 * HOUR, deliver: async () => true })
ok('patrolAsync 巡更并记 delivered=true', rp.patrol.length >= 1 && rp.patrol.every((x) => x.delivered === true) && rp.patrol.some((x) => x.alarmId === dPatrol.alarm.id), `${rp.patrol.length} 条`)
const rp2 = await alarms.patrolAsync({ now: patrolAt + 5 * HOUR, deliver: async () => true })
ok('patrolAsync 只巡一次', rp2.patrol.length === 0)

// ⑥ layers.alarms=false：create/due/catchUp 全 no-op、零写盘
const snap = {
  alarms: fs.existsSync(paths.alarmsPath()) ? fs.readFileSync(paths.alarmsPath(), 'utf8') : null,
  fires: fs.existsSync(paths.alarmFiresPath()) ? fs.readFileSync(paths.alarmFiresPath(), 'utf8') : null,
  dir: fs.existsSync(paths.alarmDir()) ? fs.readdirSync(paths.alarmDir()).sort().join(',') : '',
}
fs.writeFileSync(CONFIG, JSON.stringify({ brain: { layers: { alarms: false } } }))
const offCreate = alarms.create({ text: '不该落盘', dueAt: now + MIN, now })
const offDue = alarms.due({ now: now + 999 * HOUR })
const offCatch = alarms.catchUp({ now: now + 999 * HOUR, deliver: () => { throw new Error('层关时不该投递') } })
const offPatrol = alarms.patrol({ now: now + 999 * HOUR, deliver: () => { throw new Error('层关时不该投递') } })
ok('层关闭 create 被拒', offCreate.ok === false && offCreate.reason === 'layer-off', JSON.stringify(offCreate))
ok('层关闭 due/catchUp/patrol 全空', offDue.length === 0 && offCatch.delivered.length === 0 && offCatch.patrol.length === 0 && offPatrol.patrol.length === 0)
const after = {
  alarms: fs.existsSync(paths.alarmsPath()) ? fs.readFileSync(paths.alarmsPath(), 'utf8') : null,
  fires: fs.existsSync(paths.alarmFiresPath()) ? fs.readFileSync(paths.alarmFiresPath(), 'utf8') : null,
  dir: fs.existsSync(paths.alarmDir()) ? fs.readdirSync(paths.alarmDir()).sort().join(',') : '',
}
ok('层关闭零写盘（文件字节与目录不变）', snap.alarms === after.alarms && snap.fires === after.fires && snap.dir === after.dir)
fs.writeFileSync(CONFIG, '{}')

/* 时间解析：上午/下午/晚上要调整小时（旧 bug：今晚9点→09:00、下午3点→明天03:00） */
{
  const clock = await import('../tools/brain/clock.mjs')
  const base = new Date(2026, 5, 10, 8, 0, 0).getTime()   // 当天 08:00
  const hm = (r) => { const d = new Date(r.from); return `${d.getDate()}日${d.getHours()}:${d.getMinutes()}` }
  const tonight = clock.resolveRelative('今晚9点', base)
  ok('"今晚9点"=今天21:00', tonight && hm(tonight) === '10日21:0', tonight && hm(tonight))
  const pm = clock.resolveRelative('下午3点', base)
  ok('"下午3点"=今天15:00（不顺延到明天）', pm && hm(pm) === '10日15:0', pm && hm(pm))
  const pmHalf = clock.resolveRelative('明天下午3点半', base)
  ok('"明天下午3点半"=明天15:30', pmHalf && hm(pmHalf) === '11日15:30', pmHalf && hm(pmHalf))
  const am = clock.resolveRelative('明早9点', base)
  ok('"明早9点"保持 09:00', am && hm(am) === '11日9:0', am && hm(am))
  const night = clock.resolveRelative('晚上8点', base)
  ok('"晚上8点"=20:00', night && hm(night) === '10日20:0', night && hm(night))
  const dawn = clock.resolveRelative('凌晨2点', base)
  ok('"凌晨2点"保持 02:00 且已过顺延明天', dawn && hm(dawn) === '11日2:0', dawn && hm(dawn))
  const noon = clock.resolveRelative('中午12点', base)
  ok('"中午12点"=12:00', noon && hm(noon) === '10日12:0', noon && hm(noon))
  const h24 = clock.resolveRelative('19:30', base)
  ok('"19:30" 24 小时写法不被改动', h24 && hm(h24) === '10日19:30', h24 && hm(h24))
  const midnightTonight = clock.resolveRelative('今晚12点', base)
  ok('"今晚12点"=次日00:00（不是中午）', midnightTonight && hm(midnightTonight) === '11日0:0', midnightTonight && hm(midnightTonight))
  const midnightEvening = clock.resolveRelative('晚上12点', base)
  ok('"晚上12点"=次日00:00', midnightEvening && hm(midnightEvening) === '11日0:0', midnightEvening && hm(midnightEvening))
  const midnightTomorrow = clock.resolveRelative('明晚12点', base)
  ok('"明晚12点"=后天00:00', midnightTomorrow && hm(midnightTomorrow) === '12日0:0', midnightTomorrow && hm(midnightTomorrow))
  const noonAfternoon = clock.resolveRelative('下午12点', base)
  ok('"下午12点"=当天12:00', noonAfternoon && hm(noonAfternoon) === '10日12:0', noonAfternoon && hm(noonAfternoon))
}

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
