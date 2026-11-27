// brain 隐私矩阵测试（T15 / §5.2）：写时定标签，读时按受众。
//   联系人 A ↔ B 互不可见；群聊看不到主人私聊、也看不到任何联系人私聊；
//   公开上下文只拿公开；主人跨通道全见；群上下文没有主人事实与主人意图。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-privacy-'))
process.env.FEIYU_DATA_DIR = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp
process.env.DSH_HOME = path.join(tmp, '.dsh')
process.env.FEIYU_BRAIN_MIRROR = '0'
process.env.FEIYU_CONFIG = path.join(tmp, 'feiyu.config.json')

const OWNER = 'owner_uid'
fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({
  owner: { qq: OWNER },
  brain: { ownerIds: [OWNER] },
}), 'utf8')

let bad = 0
const ok = (name, pass, detail = '') => {
  if (!pass) bad++
  console.log(`${pass ? '  ✓' : '  ✗'} ${name}${detail ? ' —— ' + detail : ''}`)
}

const wire = await import('../tools/brain/wire.mjs')
const episode = await import('../tools/brain/episode.mjs')
const paths = await import('../tools/brain/paths.mjs')
const recall = await import('../tools/brain/recall.mjs')
const assemble = await import('../tools/brain/assemble.mjs')
const facts = await import('../tools/brain/facts.mjs')
const intents = await import('../tools/brain/intents.mjs')
const selfM = await import('../tools/brain/self.mjs')
const schema = await import('../tools/brain/schema.mjs')
const competence = await import('../tools/brain/competence.mjs')
const { appendJsonl } = await import('../tools/brain/json.mjs')

const now = Date.now()
const SECRET = {
  A: 'A私密暗号《A账本》：A的银行卡密码是A-7788',
  B: 'B私密暗号《B体检》：B的体检单藏在B-9900',
  owner: '主人私聊暗号《主人计划》：周五晚上要去看电影',
  group: '群X暗号《爬山》：周末去爬X山集合',
  pub: '公开暗号《B站动态》：今天发了一条P-1234',
}

/** 造一条 v2 情景（带 vis）：显式补 vis，避免依赖下游写入层的实现细节。 */
function seed({ platform, chatId, userId = '', isGroup = false, groupId = '', isOwner = false, text, msgId, at }) {
  const n = wire.normalize({
    proc: 'privacy', platform, chatId, userId, role: 'user',
    text, isGroup, groupId, isOwner, msgId, at,
  }, { ownerIds: [OWNER], now: at })
  if (!n.ok) throw new Error('normalize failed: ' + n.reason)
  const ep = episode.makeEpisode(n.event)
  ep.vis = n.event.vis
  appendJsonl(paths.epFile(new Date(at)), ep)
  return ep
}

const aEp = seed({ platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', text: SECRET.A, msgId: 'pv-a', at: now - 40 * 60_000 })
const bEp = seed({ platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B', text: SECRET.B, msgId: 'pv-b', at: now - 35 * 60_000 })
const ownerEp = seed({ platform: 'qq', chatId: `qq:${OWNER}`, userId: OWNER, isOwner: true, text: SECRET.owner, msgId: 'pv-o', at: now - 30 * 60_000 })
const groupEp = seed({ platform: 'qq', chatId: 'qq:900', userId: '2', isGroup: true, groupId: '900', text: SECRET.group, msgId: 'pv-g', at: now - 25 * 60_000 })
const pubEp = seed({ platform: 'bili', chatId: 'bili:1', userId: 'u1', text: SECRET.pub, msgId: 'pv-p', at: now - 20 * 60_000 })

// 主人事实 + 主人意图：只在 owner 上下文出现
facts.add({ s: 'owner', p: 'food.eat', o: '烧鸭饭秘密', prov: [ownerEp.id], source: 'owner', now })
intents.create({ kind: 'intent', object: '把A的体检单交给主人', verify: 'delivery', dueAt: now - 60_000, now })

// 主人的私有规律（30 天 × 5 次）与能力自评（3 次成功）：同样只在 owner 上下文出现
for (let i = 0; i < 5; i++) {
  const from = now - (40 - i * 8) * 86400_000
  facts.add({
    s: 'owner', p: 'food.eat', o: `私房菜${i + 1}`, prov: [ownerEp.id], source: 'owner',
    validFrom: from, validUntil: from + 86400_000, now: from,
  })
}
schema.build({ now })
for (const name of ['A', 'B', 'C']) {
  const c = intents.create({ object: `看《${name}》第1集`, verify: 'ledger', now })
  intents.settle(c.intent.id, { ok: true, evidence: [`ledger:${name}:E1`], now })
}
competence.derive({ now })

// 自我叙事：consolidate 会把所有会话汇总成一段，只有主人能看
const NARR_SECRET = 'N-7788'
selfM.write('narrative', '上周把 N-7788 的账本归档了；N-9900 的单子还在抽屉里', { by: 'consolidate', reason: '周叙事', force: true })

const ctxA = recall.audienceContext({ platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A' })
const ctxB = recall.audienceContext({ platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B' })
const ctxGroup = recall.audienceContext({ platform: 'qq', chatId: 'qq:900', userId: '2', isGroup: true })
const ctxPublic = recall.audienceContext({ platform: 'bili', chatId: 'bili:1' })
const ctxOwner = recall.audienceContext({ platform: 'qq', chatId: `qq:${OWNER}`, userId: OWNER, isOwner: true })

ok('微信联系人 A 的上下文是 contact', ctxA.cls === 'contact' && ctxA.ids.includes('chat:wechat:wxid_A'), JSON.stringify(ctxA))
ok('群聊上下文是具体群（不是 group:*）', ctxGroup.cls === 'group' && ctxGroup.ids.includes('group:qq:900'), JSON.stringify(ctxGroup))
ok('B站上下文是 public', ctxPublic.cls === 'public')
ok('主人上下文是 owner', ctxOwner.cls === 'owner')

// 微信私聊的 fail-closed：ownerIds 为空也绝不判成主人；ownerIds 里的人才算主人
const bareWx = recall.audienceContext({ platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', cfg: { brain: { ownerIds: [] } } })
ok('ownerIds 为空时微信私聊仍是 contact（fail-closed）', bareWx.cls === 'contact')
const bareQQ = recall.audienceContext({ platform: 'qq', chatId: 'qq:1', userId: '999', cfg: { brain: { ownerIds: [] } } })
ok('ownerIds 为空时非微信私聊按旧行为=owner', bareQQ.cls === 'owner')
const wxOwner = recall.audienceContext({ platform: 'wechat', chatId: 'wxid_A', userId: OWNER, cfg: { brain: { ownerIds: [OWNER] } } })
ok('ownerIds 里的微信 userId 才是 owner', wxOwner.cls === 'owner')

// 谁说的：assistant 的发言永远是她自己，显式 isOwner 也不能把它写成「主人：…」
const espSelf = wire.normalize({
  platform: 'esp32', chatId: 'esp32:dev1', userId: 'dev1', role: 'assistant', isOwner: true, text: '我在呢主人', at: now,
}, { ownerIds: [OWNER], now })
ok('assistant 永远是 self（ESP32 回复不被 isOwner 覆盖）', espSelf.ok && espSelf.event.who.kind === 'self',
  JSON.stringify(espSelf.ok ? espSelf.event.who : espSelf))

// 旧字符串语义（委托 visibility）：private=owner、group=GROUP_ANY、public=public
const legacyGroup = { id: 'old-g', scope: 'group', where: { platform: 'qq', chat: 'qq:900', group: '900' } }
const legacyPrivate = { id: 'old-p', scope: 'private', where: { platform: 'qq', chat: 'qq:1' } }
ok("allowedFor('group') 仍按 GROUP_ANY：旧群行可见", recall.allowedFor(legacyGroup, 'group') === true)
ok("allowedFor('group') 不放开私聊", recall.allowedFor(legacyPrivate, 'group') === false)
ok("allowedFor('private') = owner 上下文（全见）", recall.allowedFor(ownerEp, 'private') && recall.allowedFor(aEp, 'private'))
ok("allowedFor('public') 只放公开条目", recall.allowedFor(pubEp, 'public') && recall.allowedFor(ownerEp, 'public') === false)

// 找到即“可见”：id 和原文同时命中（bundle.ep 的元素是 {ep, score}）
const textOf = (x) => `${x?.ep?.gist || ''}${x?.ep?.quote || ''}`
const has = (b, ep, secret) => b.ids.includes(ep.id) && b.ep.some((x) => x.ep?.id === ep.id && textOf(x).includes(secret))
const lacks = (b, ep, secret) => !b.ids.includes(ep.id) && !b.ep.some((x) => textOf(x).includes(secret))

/* ① 召回矩阵：bundle 自动推导上下文 ---------------------------------------- */
const bagA = recall.bundle({ platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', userText: '暗号', now })
const bagB = recall.bundle({ platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B', userText: '暗号', now })
const bagGroup = recall.bundle({ platform: 'qq', chatId: 'qq:900', userId: '2', isGroup: true, groupId: '900', userText: '暗号', now })
const bagGroupNoId = recall.bundle({ platform: 'qq', chatId: 'qq:900', userId: '2', isGroup: true, userText: '暗号', now })
const bagPub = recall.bundle({ platform: 'bili', chatId: 'bili:1', userText: '暗号', now })
const bagOwner = recall.bundle({ platform: 'qq', chatId: `qq:${OWNER}`, userId: OWNER, isOwner: true, userText: '暗号', now })

ok('A 拿得到自己的', has(bagA, aEp, SECRET.A))
ok('A 看不到 B 的', lacks(bagA, bEp, SECRET.B))
ok('B 拿得到自己的', has(bagB, bEp, SECRET.B))
ok('B 看不到 A 的', lacks(bagB, aEp, SECRET.A))
ok('联系人看不到主人私聊', lacks(bagA, ownerEp, SECRET.owner) && lacks(bagB, ownerEp, SECRET.owner))
ok('群 X 拿得到群 X 的', has(bagGroup, groupEp, SECRET.group))
ok('群 X 只看得到群 X 的（换群不串）', lacks(bagGroup, ownerEp, SECRET.owner) && lacks(bagGroup, aEp, SECRET.A) && lacks(bagGroup, bEp, SECRET.B) && lacks(bagGroup, pubEp, SECRET.pub))
ok('群聊没传 groupId 也能认出具体群（chatId 前缀兼容）', has(bagGroupNoId, groupEp, SECRET.group) && lacks(bagGroupNoId, ownerEp, SECRET.owner))
ok('公开上下文只拿公开', has(bagPub, pubEp, SECRET.pub) && lacks(bagPub, aEp, SECRET.A) && lacks(bagPub, ownerEp, SECRET.owner) && lacks(bagPub, groupEp, SECRET.group))
ok('主人上下文全部可见', [aEp, bEp, ownerEp, groupEp, pubEp].every((ep) => bagOwner.ids.includes(ep.id)), bagOwner.ids.join(','))

// 显式 audienceCtx 优先于自动推导
const forcedA = recall.bundle({ platform: 'qq', chatId: 'qq:900', userId: '2', isGroup: true, userText: '暗号', audienceCtx: ctxA, now })
ok('显式 audienceCtx 优先（群参数也按 A 的受众过滤）', has(forcedA, aEp, SECRET.A) && lacks(forcedA, groupEp, SECRET.group) && lacks(forcedA, ownerEp, SECRET.owner))

// search 的 audienceCtx
const searchA = recall.search({ cues: '暗号', audienceCtx: ctxA, now, limit: 20 })
ok('search(audienceCtx) 结果里只有 A 自己', searchA.items.length > 0 && searchA.items.every((x) => x.ep.id === aEp.id), searchA.items.map((x) => x.ep.id).join(','))

// ② 事实与意图：owner 之外一概不给 ------------------------------------------
ok('群上下文 facts 不含主人事实', bagGroup.facts.length === 0 || bagGroup.facts.every((f) => f.s !== 'owner'), JSON.stringify(bagGroup.facts.map((f) => f.s)))
ok('联系人上下文 facts 不含主人事实', [bagA, bagB, bagPub].every((b) => b.facts.every((f) => f.s !== 'owner')))
ok('主人上下文 facts 有主人事实', bagOwner.facts.some((f) => f.o === '烧鸭饭秘密'))
ok('主人上下文有 due 意图', bagOwner.intents.some((x) => x.object === '把A的体检单交给主人'))
ok('群/联系人/公开上下文没有主人意图', [bagGroup, bagGroupNoId, bagA, bagB, bagPub].every((b) => b.intents.length === 0))

/* ③ 装配矩阵：真正进 system 的文本 ---------------------------------------- */
const sysA = assemble.assemble({ platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', userText: '暗号', now }).messages[0].content
const sysB = assemble.assemble({ platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B', userText: '暗号', now }).messages[0].content
const sysGroup = assemble.assemble({ platform: 'qq', chatId: 'qq:900', userId: '2', isGroup: true, userText: '暗号', now }).messages[0].content
const sysPub = assemble.assemble({ platform: 'bili', chatId: 'bili:1', userText: '暗号', now }).messages[0].content
const sysOwner = assemble.assemble({ platform: 'qq', chatId: `qq:${OWNER}`, userId: OWNER, isOwner: true, userText: '暗号', now }).messages[0].content

ok('装配：A 的 system 有 A、没有 B/主人/群', sysA.includes(SECRET.A) && !sysA.includes(SECRET.B) && !sysA.includes(SECRET.owner) && !sysA.includes(SECRET.group))
ok('装配：B 的 system 有 B、没有 A/主人', sysB.includes(SECRET.B) && !sysB.includes(SECRET.A) && !sysB.includes(SECRET.owner))
ok('装配：群 system 没有主人私聊、没有联系人私聊', !sysGroup.includes(SECRET.owner) && !sysGroup.includes(SECRET.A) && !sysGroup.includes(SECRET.B))
ok('装配：群 system 有自己群的记录', sysGroup.includes(SECRET.group))
ok('装配：公开 system 只拿公开', sysPub.includes(SECRET.pub) && !sysPub.includes(SECRET.A) && !sysPub.includes(SECRET.B) && !sysPub.includes(SECRET.owner))
ok('装配：主人 system 五条全在', Object.values(SECRET).every((s) => sysOwner.includes(s)))
ok('装配：群 system 没有主人事实', !sysGroup.includes('烧鸭饭秘密'))
ok('装配：主人 system 有主人事实', sysOwner.includes('烧鸭饭秘密'))
ok('装配：群 system 没有主人意图/欠账', !sysGroup.includes('把A的体检单交给主人') && !/【欠着的】/.test(sysGroup))
ok('装配：主人 system 有主人意图', sysOwner.includes('把A的体检单交给主人'))

// ④ 自我叙事 / 主人规律 / 能力自评：只给主人，联系人/群/公开一个字都不给
ok('装配：联系人不带自我叙事', !sysA.includes(NARR_SECRET) && !sysB.includes(NARR_SECRET))
ok('装配：群/公开不带自我叙事', !sysGroup.includes(NARR_SECRET) && !sysPub.includes(NARR_SECRET))
ok('装配：主人带自我叙事', sysOwner.includes(NARR_SECRET))
ok('装配：群/联系人/公开不带主人规律', ![sysA, sysB, sysGroup, sysPub].some((s) => s.includes('私房菜')), JSON.stringify([sysA, sysB, sysGroup, sysPub].map((s) => s.includes('私房菜'))))
ok('装配：主人带主人规律', sysOwner.includes('私房菜') && /他吃过的东西/.test(sysOwner))
ok('装配：群/联系人/公开不带能力自评', ![sysA, sysB, sysGroup, sysPub].some((s) => s.includes('成了 3 次')))
ok('装配：主人带能力自评', sysOwner.includes('看番/追剧：成了 3 次'))

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
