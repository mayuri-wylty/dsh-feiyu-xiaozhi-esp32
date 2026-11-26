// 迁移测试（T3）：旧 episodes.jsonl（QQ + 微信）→ L1；dryRun 零写入、幂等、旧文件 sha1 不变。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-migrate-'))
process.env.FEIYU_DATA_DIR = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp
process.env.DSH_HOME = path.join(tmp, '.dsh')
process.env.FEIYU_CONFIG = path.join(tmp, 'feiyu.config.json')
process.env.FEIYU_BRAIN_MIRROR = '0'

fs.mkdirSync(path.dirname(process.env.FEIYU_CONFIG), { recursive: true })
fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({
  brain: { ownerIds: ['owner_uid'], wechat: { mode: 'audience' } },
}), 'utf8')

let bad = 0
const ok = (name, pass, detail = '') => {
  if (!pass) bad++
  console.log(`${pass ? '  ✓' : '  ✗'} ${name}${detail ? ' —— ' + detail : ''}`)
}

const migrate = await import('../tools/brain/migrate.mjs')
const backfill = await import('../tools/brain/backfill.mjs')
const episode = await import('../tools/brain/episode.mjs')
const paths = await import('../tools/brain/paths.mjs')
const wire = await import('../tools/brain/wire.mjs')
const { appendJsonl, shortHash } = await import('../tools/brain/json.mjs')

const NOW = Date.now()
const H = 3600_000
const writeJsonl = (file, rows) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
}
const sha1 = (file) => crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex')
const rawCount = () => {
  let n = 0
  try {
    for (const f of fs.readdirSync(paths.rawDir())) {
      if (!f.endsWith('.jsonl')) continue
      n += fs.readFileSync(path.join(paths.rawDir(), f), 'utf8').split('\n').filter(Boolean).length
    }
  } catch {}
  return n
}

/* 造旧数据：主文件（QQ + 微信）、qq/、wechat/<wxid>/、根 wechat 混合流 ------ */
const legacyFile = path.join(tmp, 'episodes.jsonl')
writeJsonl(legacyFile, [
  { ts: NOW - 5 * H, platform: 'qq', chatId: 'qq:123', userId: 'owner_uid', role: 'user', text: '旧QQ：今天吃了烧鸭' },
  { ts: NOW - 4 * H, platform: 'wechat', chatId: 'wechat:wxid_A', userId: 'owner', role: 'user', text: '旧微信：A的暗号是蓝鲸' },
  { ts: NOW - 3 * H, platform: 'wechat', chatId: 'wechat:wxid_A', userId: 'owner', role: 'assistant', text: '旧微信：收到蓝鲸' },
])
const qqFile = path.join(tmp, 'qq', 'episodes.jsonl')
writeJsonl(qqFile, [
  { ts: NOW - 2.5 * H, platform: 'qq', chatId: 'qq:123', userId: 'owner_uid', role: 'user', text: 'QQ目录里的一句话' },
])
const contactFile = path.join(tmp, 'wechat', 'wxid_A', 'episodes.jsonl')
writeJsonl(contactFile, [
  { ts: NOW - 2 * H, chatId: 'wechat:wxid_A', wxid: 'wxid_A', role: 'user', content: '联系人A：我明天去体检', text: '联系人A：我明天去体检', platform: 'wechat' },
])
const shareFile = path.join(tmp, 'wechat', 'episodes.jsonl')
writeJsonl(shareFile, [
  // share 流是上面联系人行的重复拷贝（ts 差 2ms）—— 迁移必须只算一次
  { ts: NOW - 2 * H + 2, platform: 'wechat', chatId: 'wechat:wxid_A', userId: 'owner', role: 'user', text: '联系人A：我明天去体检' },
])
const OLD_FILES = [legacyFile, qqFile, contactFile, shareFile]
const before = new Map(OLD_FILES.map((f) => [f, sha1(f)]))

/* ① scan：盘点（含重复副本） --------------------------------------------- */
const scan = migrate.scan({})
ok('scan 认出 4 个旧文件', scan.files.length === 4, String(scan.files.length))
ok('scan 去重后 5 行', scan.rows === 5, JSON.stringify({ rows: scan.rows, duplicates: scan.duplicates }))
ok('scan 按平台：qq 2 / wechat 3', scan.byPlatform.qq === 2 && scan.byPlatform.wechat === 3, JSON.stringify(scan.byPlatform))
ok('scan 认出微信联系人', scan.wechatContacts.length === 1 && scan.wechatContacts[0] === 'wxid_A', JSON.stringify(scan.wechatContacts))
ok('scan 有字节数', scan.bytes > 0 && scan.duplicates === 1, `${scan.bytes}B dup=${scan.duplicates}`)

/* ② dryRun：零写入 ------------------------------------------------------- */
const dry = migrate.run({ dryRun: true, now: NOW })
ok('dryRun 报告将迁移 5 条', dry.migrated === 5 && dry.skipped === 0, JSON.stringify(dry))
ok('dryRun 不创建 brain 目录', !fs.existsSync(path.join(tmp, 'brain')), path.join(tmp, 'brain'))
ok('dryRun 后旧文件 sha1 不变', OLD_FILES.every((f) => sha1(f) === before.get(f)))

/* ③ 真迁移：raw + ep 同步落 L1 ------------------------------------------- */
const real = migrate.run({ dryRun: false, now: NOW })
ok('迁移 5 条', real.migrated === 5 && real.rejected === 0, JSON.stringify({ m: real.migrated, r: real.rejected }))
ok('报告里旧文件 sha1 未变', real.oldFilesChanged === false && real.oldFiles.length === 4)
ok('raw 也落了 5 条', rawCount() === 5, String(rawCount()))

const all = episode.allEpisodes()
ok('脑内有 5 条情景', all.length === 5, String(all.length))
const qqEps = all.filter((e) => e.where?.platform === 'qq')
const wxEps = all.filter((e) => e.where?.platform === 'wechat')
ok('QQ 2 条 / 微信 3 条', qqEps.length === 2 && wxEps.length === 3, `${qqEps.length}/${wxEps.length}`)
ok('QQ 主人行 vis=owner', qqEps.some((e) => e.vis?.cls === 'owner' && e.vis.aud.includes('owner')))
ok('微信行 vis=contact 且带自己 token',
  wxEps.every((e) => e.vis?.cls === 'contact' && e.vis.aud.includes('chat:wechat:wechat:wxid_A')))
ok('联系人行也带自己的 token（目录权威）',
  all.some((e) => /体检/.test(e.quote) && e.where.chat === 'wechat:wxid_A' && e.vis.aud.includes('chat:wechat:wechat:wxid_A')))
ok('迁移行带 rawId', all.every((e) => Boolean(e.rawId)), all.map((e) => e.rawId).join(','))
ok('迁移行可追溯旧文件', all.every((e) => e.meta?.backfill === true && Boolean(e.meta?.legacyFile)))

/* ④ verify：旧行 ↔ 新 ep，按 platform+chat 对比 -------------------------- */
const v = migrate.verify({ now: NOW })
ok('verify 通过', v.ok === true, JSON.stringify({ missing: v.missing, dups: v.duplicates, wx: v.wechat.ok }))
ok('verify 没有缺失 id', v.missing.count === 0, JSON.stringify(v.missing))
ok('verify 没有重复 id', v.duplicates.count === 0, JSON.stringify(v.duplicates))
const cmp = v.chats.find((c) => c.platform === 'wechat' && c.chat === 'wechat:wxid_A')
ok('verify 按 platform+chat 对齐（微信 3→3）', cmp && cmp.old === 3 && cmp.new === 3 && cmp.ok, JSON.stringify(cmp))
const qqCmp = v.chats.find((c) => c.platform === 'qq' && c.chat === 'qq:123')
ok('verify 按 platform+chat 对齐（QQ 2→2）', qqCmp && qqCmp.old === 2 && qqCmp.new === 2, JSON.stringify(qqCmp))
const wxRow = v.wechat.contacts.find((c) => c.chat === 'wechat:wxid_A')
ok('verify 微信隔离抽查通过', v.wechat.ok && wxRow?.ok && wxRow.eps === 3, JSON.stringify(v.wechat))

/* ⑤ 再跑一次：幂等，不新增 ----------------------------------------------- */
const again = migrate.run({ dryRun: false, now: NOW })
ok('重复迁移 0 新增', again.migrated === 0 && again.skipped === 5, JSON.stringify({ m: again.migrated, s: again.skipped }))
ok('重复迁移后 ep/raw 行数不变', episode.allEpisodes().length === 5 && rawCount() === 5)
ok('重复迁移后旧文件 sha1 仍不变', OLD_FILES.every((f) => sha1(f) === before.get(f)))

/* ⑥ backfill 也认微信，且 dryRun 只读 ------------------------------------ */
const bf = backfill.importLegacy({ dryRun: true })
ok('backfill 盘点 5 行（含微信）', bf.rows === 5, JSON.stringify(bf))
ok('backfill dryRun 不重复导入', bf.wouldImport === 0 && bf.skipped === 5, JSON.stringify(bf))
ok('backfill dryRun 不写 state', !fs.existsSync(path.join(tmp, 'brain', 'sem', 'backfilled.json')))
ok('backfill dryRun 后 ep/raw 不变', episode.allEpisodes().length === 5 && rawCount() === 5)

/* ⑦ 与旧 backfill 兼容：老回填导过的行不能再导一遍 ----------------------- */
const root2 = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-migrate-old-'))
const row2 = { ts: NOW - 60_000, platform: 'qq', chatId: 'qq:999', userId: 'owner_uid', role: 'user', text: '老回填已经导过的一句' }
writeJsonl(path.join(root2, 'episodes.jsonl'), [row2])
// 复刻旧 backfill：同样的指纹 + proc=backfill + msgId=legacy:<hash>，直接 appendJsonl 到 ep 分片
const hash2 = shortHash(`${row2.ts}|qq|${row2.chatId}|user|${row2.text.slice(0, 80)}`, 16)
const oldEv = wire.normalize({
  proc: 'backfill', platform: 'qq', chatId: row2.chatId, userId: row2.userId, role: 'user',
  text: row2.text, at: row2.ts, msgId: `legacy:${hash2}`,
}, { ownerIds: ['owner_uid'], now: NOW }).event
const oldEp = episode.makeEpisode(oldEv)
appendJsonl(paths.epFile(new Date(oldEp.at)), oldEp)
const beforeCompat = episode.allEpisodes().length
const compat = migrate.run({ dryRun: false, now: NOW, roots: [root2] })
ok('旧 backfill 已导过的行不重复导入', compat.migrated === 0 && compat.skipped === 1, JSON.stringify(compat))
ok('旧 id 兼容后 ep 数不变', episode.allEpisodes().length === beforeCompat, `${beforeCompat} → ${episode.allEpisodes().length}`)

/* ⑧ --limit 只数新写入：断点续跑能前进，不卡在已存在的行上 ------------- */
const root3 = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-migrate-limit-'))
writeJsonl(path.join(root3, 'episodes.jsonl'), [
  { ts: NOW - 30_000, platform: 'qq', chatId: 'qq:999', userId: 'owner_uid', role: 'user', text: 'limit 续跑第一句' },
  { ts: NOW - 20_000, platform: 'qq', chatId: 'qq:999', userId: 'owner_uid', role: 'user', text: 'limit 续跑第二句' },
])
const lim1 = migrate.run({ dryRun: false, now: NOW, roots: [root3], limit: 1 })
const lim2 = migrate.run({ dryRun: false, now: NOW, roots: [root3], limit: 1 })
const lim3 = migrate.run({ dryRun: false, now: NOW, roots: [root3], limit: 1 })
ok('limit=1 第一次落 1 条', lim1.migrated === 1, JSON.stringify(lim1))
ok('limit=1 第二次继续落 1 条（不卡住）', lim2.migrated === 1 && lim2.skipped === 1, JSON.stringify(lim2))
ok('limit=1 第三次 0 新增', lim3.migrated === 0 && lim3.skipped === 2, JSON.stringify(lim3))

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
