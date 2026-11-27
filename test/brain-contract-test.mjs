// brain 契约测试（T0）：事件版本 / 确定性 id / 隐私标签 / 路径 / 配置默认值。
// 这一套挂了就别开任何泳道 —— 后面的层都长在这些签名上。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-contract-'))
process.env.FEIYU_DATA_DIR = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp
process.env.DSH_HOME = path.join(tmp, '.dsh')
process.env.FEIYU_CONFIG = path.join(tmp, 'feiyu.config.json')

let bad = 0
const ok = (name, pass, detail = '') => {
  if (!pass) bad++
  console.log(`${pass ? '  ✓' : '  ✗'} ${name}${detail ? ' —— ' + detail : ''}`)
}

const wire = await import('../tools/brain/wire.mjs')
const vis = await import('../tools/brain/visibility.mjs')
const paths = await import('../tools/brain/paths.mjs')
const { DEFAULTS } = await import('../tools/lib/config.mjs')

/* ① 确定性事件 id --------------------------------------------------------- */
const a = wire.makeEventId({ proc: 'qq', platform: 'qq', chatId: 'qq:1', msgId: 'm-1', at: 1, text: '甲' })
const b = wire.makeEventId({ proc: 'qq', platform: 'qq', chatId: 'qq:1', msgId: 'm-1', at: 999, text: '乙' })
const c = wire.makeEventId({ proc: 'qq', platform: 'qq', chatId: 'qq:1', msgId: 'm-2', at: 1, text: '甲' })
const aOtherProc = wire.makeEventId({ proc: 'wechat-tail', platform: 'qq', chatId: 'qq:1', msgId: 'm-1', at: 1, text: '甲' })
ok('同一 msgId → 同一事件 id（与时间/文本无关）', a === b, `${a} / ${b}`)
ok('不同 msgId → 不同事件 id', a !== c)
ok('同一消息跨写入路径 → 同一 id（migrate/tail 不重复）', a === aOtherProc)
const dOtherProc = wire.makeEventId({ proc: 'other', platform: 'wechat', chatId: 'wxid_A', at: 5, text: '同一句' })
const dBase = wire.makeEventId({ proc: 'migrate', platform: 'wechat', chatId: 'wxid_A', at: 5, text: '同一句' })
ok('无 msgId 跨写入路径 → 同一 id', dOtherProc === dBase)
const d1 = wire.makeEventId({ proc: 'migrate', platform: 'qq', chatId: 'qq:1', at: 1700000000000, text: '没有消息 id' })
const d2 = wire.makeEventId({ proc: 'migrate', platform: 'qq', chatId: 'qq:1', at: 1700000000000, text: '没有消息 id' })
ok('无 msgId 时按 时间+文本 确定性生成', d1 === d2, d1)
ok('事件 id 带 v2 前缀', a.startsWith('e2_') && d1.startsWith('e2_'))

/* ② 归一化：版本 + 隐私标签 ---------------------------------------------- */
const nqq = wire.normalize({ proc: 'qq', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '今天吃了烧鸭', isOwner: true }, { ownerIds: ['1'] })
ok('QQ 主人私聊被接受', nqq.ok === true)
ok('事件带版本号', nqq.event?.v === wire.EVENT_VERSION && wire.EVENT_VERSION === 2)
ok('QQ 主人私聊 → cls=owner，aud 只含 owner', nqq.event?.vis?.cls === 'owner' && JSON.stringify(nqq.event.vis.aud) === JSON.stringify(['owner']), JSON.stringify(nqq.event?.vis))
ok('事件带 atIso（本地 ISO）', /T.*[+-]\d{2}:\d{2}$/.test(String(nqq.event?.atIso || '')), nqq.event?.atIso)

const nesp = wire.normalize({ proc: 'esp32', platform: 'esp32', chatId: 'esp32:owner', userId: 'device-1', role: 'user', text: '小智你好' }, { ownerIds: ['qq-999'] })
ok('ESP32 设备一律归主人（不靠名单）', nesp.event?.vis?.cls === 'owner', JSON.stringify(nesp.event?.vis))
const nownerChat = wire.normalize({ platform: 'douyin', chatId: 'douyin-dm:owner', userId: 'dy-x', role: 'user', text: '主人私信' }, { ownerIds: ['qq-999'] })
ok('*:owner 会话归主人', nownerChat.event?.vis?.cls === 'owner', JSON.stringify(nownerChat.event?.vis))
ok('ESP32 读侧上下文也是 owner', vis.contextOf({ platform: 'esp32', chatId: 'esp32:owner', ownerIds: ['qq-999'] }).cls === 'owner')

const ngrp = wire.normalize({ proc: 'qq', platform: 'qq', chatId: 'qq:group-9', groupId: 'group-9', userId: '2', role: 'user', text: '群友说话', isGroup: true })
ok('群聊 → cls=group，aud 带群令牌', ngrp.event?.vis?.cls === 'group' && ngrp.event.vis.aud.includes('group:qq:group-9'), JSON.stringify(ngrp.event?.vis))
ok('群聊事件 who.kind=group_member', ngrp.event?.who?.kind === 'group_member')

const nwx = wire.normalize({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', role: 'user', text: '联系人 A 的暗号' })
ok('微信事件被接受（纳入统一脑）', nwx.ok === true, JSON.stringify(nwx))
ok('微信私聊 → cls=contact，aud=[owner, chat:wechat:A]', nwx.event?.vis?.cls === 'contact' && nwx.event.vis.aud.includes('chat:wechat:wxid_A'), JSON.stringify(nwx.event?.vis))
ok('微信发言人不会被误判成主人', nwx.event?.who?.kind === 'stranger', nwx.event?.who?.kind)

const nwxg = wire.normalize({ proc: 'wechat', platform: 'wechat', chatId: 'wx-group', groupId: 'wx-group', role: 'user', text: '微信群消息', isGroup: true })
ok('微信群 → cls=group（群内可回忆，群外不可）', nwxg.event?.vis?.cls === 'group' && nwxg.event.vis.aud.includes('group:wechat:wx-group'), JSON.stringify(nwxg.event?.vis))

const nwxOff = wire.normalize({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_A', text: '回滚用' }, { wechat: 'off' })
ok('wechat.mode=off 时入口拒收（可回滚）', nwxOff.ok === false && nwxOff.reason === 'wechat-isolated')

const nempty = wire.normalize({ platform: 'qq', chatId: 'qq:1', text: '   ' })
ok('空文本被拒', nempty.ok === false && nempty.reason === 'empty')

const nbili = wire.normalize({ proc: 'bili', platform: 'bili', chatId: 'bili:video-1', role: 'user', text: '评论一句' })
ok('B站 → cls=public，aud 带 public', nbili.event?.vis?.cls === 'public' && nbili.event.vis.aud.includes('public'), JSON.stringify(nbili.event?.vis))

/* ③ 受众矩阵：交集非空才可见 ---------------------------------------------- */
const ownerCtx = vis.contextOf({ platform: 'qq', chatId: 'qq:1', userId: '1', isOwner: true })
const contactA = vis.contextOf({ platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A' })
const contactB = vis.contextOf({ platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B' })
const groupX = vis.contextOf({ platform: 'qq', chatId: 'gx', groupId: 'gx', isGroup: true })
const groupY = vis.contextOf({ platform: 'qq', chatId: 'gy', groupId: 'gy', isGroup: true })
const publicCtx = vis.contextOf({ platform: 'bili', chatId: 'bili:1' })

ok('owner 上下文 cls=owner', ownerCtx.cls === 'owner' && ownerCtx.ids.includes('owner'))
ok('微信联系人上下文 cls=contact', contactA.cls === 'contact' && contactA.ids.includes('chat:wechat:wxid_A'))

const epA = nwx.event
const epB = wire.normalize({ proc: 'wechat', platform: 'wechat', chatId: 'wxid_B', userId: 'wxid_B', role: 'user', text: '联系人 B 的暗号' }).event
ok('主人能看联系人 A', vis.allowed(epA, ownerCtx))
ok('联系人 A 能看自己那条', vis.allowed(epA, contactA))
ok('联系人 B 看不到联系人 A（跨联系人硬锁）', vis.allowed(epA, contactB) === false)
ok('联系人 A 看不到联系人 B', vis.allowed(epB, contactA) === false)
ok('群聊看不到主人私聊', vis.allowed(nqq.event, groupX) === false)
const ngx = wire.normalize({ proc: 'qq', platform: 'qq', chatId: 'gx', groupId: 'gx', userId: '3', role: 'user', text: '群 X 的话', isGroup: true }).event
ok('群聊 X 能看到自己群的条目', vis.allowed(ngx, groupX))
ok('群聊 Y 看不到群 X 的条目', vis.allowed(ngx, groupY) === false)
ok('公开上下文只看得见公开条目', vis.allowed(nbili.event, publicCtx) && vis.allowed(nqq.event, publicCtx) === false)
ok('主人能看群聊与公开条目', vis.allowed(ngrp.event, ownerCtx) && vis.allowed(nbili.event, ownerCtx))
ok('filter 按受众裁剪', vis.filter([epA, epB, nqq.event], contactA).length === 1, `实际 ${vis.filter([epA, epB, nqq.event], contactA).length}`)

// 旧数据（没有 vis）：按 scope + 会话位置兜底
const legacyA = { id: 'old-a', scope: 'private', where: { platform: 'wechat', chat: 'wxid_A' } }
const legacyGroup = { id: 'old-g', scope: 'group', where: { platform: 'qq', chat: 'gx', group: 'gx' } }
const legacyPublic = { id: 'old-p', scope: 'public', where: { platform: 'bili', chat: 'bili:1' } }
ok('旧私聊行：主人可见', vis.allowed(legacyA, ownerCtx))
ok('旧私聊行：只给同一联系人，不给别的联系人', vis.allowed(legacyA, contactA) && vis.allowed(legacyA, contactB) === false)
ok('旧群聊行：只给同一个群', vis.allowed(legacyGroup, groupX) && vis.allowed(legacyGroup, groupY) === false)
ok('旧公开行：公开上下文可见', vis.allowed(legacyPublic, publicCtx))

/* ④ 旧行迁移入口 ---------------------------------------------------------- */
const loose = wire.normalizeLoose({ ts: 1700000000000, platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: '旧行的一句话' })
ok('normalizeLoose 把 ts 映射成 at', loose.at === 1700000000000)
ok('normalizeLoose 保留平台/会话', loose.platform === 'qq' && loose.chatId === 'qq:1')
const migrated = wire.normalize(loose, { ownerIds: ['1'] })
ok('旧行归一化后也是 v2 + vis', migrated.ok === true && migrated.event.v === 2 && Boolean(migrated.event.vis?.aud?.length))
const looseWx = wire.normalizeLoose({ ts: 1, platform: 'wechat', chatId: 'wxid_A', role: 'user', text: 'x', who: { kind: 'owner' } })
ok('旧微信行不会被标成主人', looseWx.isOwner === false)

/* ⑤ 路径布局 -------------------------------------------------------------- */
const day = new Date(2026, 10, 26, 12, 0, 0)
const under = (p) => path.relative(paths.BRAIN(), p).split(path.sep)[0]
ok('raw 按天分片', paths.rawFile(day).endsWith('2026-11-26.jsonl') && under(paths.rawFile(day)) === 'raw', paths.rawFile(day))
ok('story 按天分片', paths.storyFile(day).endsWith('2026-11-26.json') && under(paths.storyFile(day)) === 'story', paths.storyFile(day))
ok('月志按月分片（.jsonl + .md）', paths.monthJournalFile(day).endsWith('2026-11.jsonl') && paths.monthJournalMd(day).endsWith('2026-11.md') && under(paths.monthJournalFile(day)) === 'journal')
ok('词典/话题/实体在 index/ 下', under(paths.termsPath()) === 'index' && under(paths.topicsPath()) === 'index' && under(paths.entityIndexPath()) === 'index')
ok('向量在 index/vector/ 下', under(paths.vectorFile(day)) === 'index' && path.relative(paths.indexPath(), paths.vectorFile(day)).split(path.sep)[0] === 'vector')
ok('KAG 图在 kag/ 下', under(paths.kagGraphPath()) === 'kag')
ok('梦境按天分片', under(paths.dreamFile(day)) === 'dream' && paths.dreamFile(day).endsWith('2026-11-26.md'))
ok('闹钟在 alarm/ 下', under(paths.alarmsPath()) === 'alarm' && under(paths.alarmFiresPath()) === 'alarm')
ok('死信目录在 inbox 下', path.basename(paths.deadDir()) === '.dead')

/* ⑥ 配置默认值 ------------------------------------------------------------ */
const brain = DEFAULTS.brain
ok('八层开关默认值齐全', brain.layers.raw === true && brain.layers.daily === true && brain.layers.monthly === true && brain.layers.lexicon === true && brain.layers.review === true && brain.layers.dream === true && brain.layers.alarms === true)
ok('向量默认关', brain.layers.vector === false && brain.vector.enabled === false && brain.vector.weight === 0)
ok('隐私硬锁默认值', brain.privacy.groupSeesOwnerPrivate === false && brain.privacy.requireOwnerIdsForLive === true)
ok('微信默认纳入但跨联系人隔离', brain.wechat.mode === 'audience' && brain.wechat.crossContact === false && brain.wechatIsolated === false)
ok('兼容模式双写', brain.compat.mode === 'dual')
ok('群聊预算 4800 / 私聊 5650', brain.budget.promptChars === 5650 && brain.budget.promptCharsGroup === 4800)
ok('月志读末尾 40 行', brain.monthly.tailLines === 40)
ok('夜间任务顺序固定（L2–L5 全部接线）',
  JSON.stringify(brain.nightly.order) === JSON.stringify(['story', 'journal', 'review', 'consolidate', 'dream', 'lexicon', 'kag', 'vector']))
ok('夜间任务 04:30 跑（处理刚结束的一天）', brain.nightly.at === '04:30', brain.nightly.at)

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
