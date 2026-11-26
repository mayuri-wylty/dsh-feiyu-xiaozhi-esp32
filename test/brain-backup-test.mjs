// 备份 / 导出 / 校验（T23）：整目录可恢复、sha1 能对、导出可读、源目录只读。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-backup-'))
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

const memory = await import('../tools/lib/memory.mjs')
const backup = await import('../tools/brain/backup.mjs')
const facts = await import('../tools/brain/facts.mjs')
const intents = await import('../tools/brain/intents.mjs')
const doctor = await import('../tools/brain/doctor.mjs')

/* 造一点真数据（走统一写路径，raw/ep/旧投影都有） */
fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({ brain: { ownerIds: ['1'], compat: { mode: 'dual' } } }))
memory.remember('qq', 'qq:1', '1', 'user', '备份测试的一句话', { isOwner: true })
memory.remember('wechat', 'wxid_A', 'wxid_A', 'user', '联系人A的备份测试')
memory.remember('bilibili', 'bilibili:BV9', 'up', 'event', '看了一个视频')
facts.add({ s: 'owner', p: 'food.eat', o: '烧鸭', prov: ['backup-test'], source: 'owner' })
intents.create({ kind: 'intent', object: '看番', verify: 'ledger' })

const before = backup.stats()
const b = backup.backup({})
ok('备份成功', b.ok === true && b.files > 0, JSON.stringify({ files: b.files, bytes: b.bytes }))
ok('备份目录里有 manifest', fs.existsSync(path.join(b.dir, 'manifest.json')))
ok('备份含 raw 与 ep', fs.existsSync(path.join(b.dir, 'raw')) && fs.existsSync(path.join(b.dir, 'ep')))

const v = backup.verify({ dir: b.dir })
ok('备份校验通过（sha1 全对）', v.ok === true, JSON.stringify({ checked: v.checked, missing: v.missing.length, bad: v.mismatched.length }))

/* 改动备份里的一个文件 → 校验必须报出来 */
const victim = Object.keys(v.manifest.hashes).find((k) => k.endsWith('.jsonl'))
fs.appendFileSync(path.join(b.dir, victim.split('/').join(path.sep)), '{"tampered":true}\n')
const v2 = backup.verify({ dir: b.dir })
ok('篡改后校验失败', v2.ok === false && v2.mismatched.includes(victim), victim)

/* 源目录只读：备份前后 brain 的文件大小/清单不变 */
const after = backup.stats()
ok('备份不改源目录', before.files === after.files && before.bytes === after.bytes, `${JSON.stringify(before)} → ${JSON.stringify(after)}`)

/* 导出 */
const e = backup.exportAll({})
ok('导出成功', e.ok === true && e.episodes >= 3, JSON.stringify({ episodes: e.episodes, lines: e.lines }))
const lines = fs.readFileSync(e.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l))
ok('导出第一行是 header', lines[0].kind === 'header')
ok('导出含 episode/fact/intent 三类', ['episode', 'fact', 'intent'].every((k) => lines.some((l) => l.kind === k)))
ok('导出的 episode 带原文与隐私标签', lines.some((l) => l.kind === 'episode' && l.row.vis?.aud?.length > 0))

/* doctor 能跑完且新检查项齐全（不要求全绿：新装机器没有故事/月志） */
const d = doctor.run({ measurePrompt: false })
ok('doctor 跑得完且返回八层数字', d && typeof d.ok === 'boolean' && d.numbers && d.numbers.layers && typeof d.numbers.dueReview === 'number')
ok('doctor 有 V4 微信标签检查', d.items.some((i) => /V4 微信行都带联系人标签/.test(i.name)))
ok('doctor 有 L1 原文可溯源检查', d.items.some((i) => /L1 原文可溯源/.test(i.name)))

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
