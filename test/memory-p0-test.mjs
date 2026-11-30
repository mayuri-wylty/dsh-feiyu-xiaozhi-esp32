// 记忆 P0 回归：微信读侧受众门控 / 单写入口 / 群标签 / 双写期去重 / 迁移收敛 / 情景游标。
//
// 跑法：node test/memory-p0-test.mjs
//
// ⚠️ 隔离：paths.mjs 在 import 时就把 HOME 定死，所以要在任何 import 之前
// 把 FEIYU_DATA_DIR / USERPROFILE / HOME 指到临时目录。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-mem-p0-'))
process.env.FEIYU_DATA_DIR = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp
process.env.DSH_HOME = path.join(tmp, '.dsh')
process.env.FEIYU_CONFIG = path.join(tmp, 'feiyu.config.json')
fs.mkdirSync(process.env.DSH_HOME, { recursive: true })
fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({
  brain: { ownerIds: ['u_owner'], wechat: { mode: 'audience', source: 'tail' } },
}))

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const R = 'file:///' + path.join(HERE, '..').replace(/\\/g, '/') + '/'
const memory = await import(R + 'tools/lib/memory.mjs')
const store = await import(R + 'tools/brain/episode-store.mjs')
const compat = await import(R + 'tools/brain/compat.mjs')
const migrate = await import(R + 'tools/brain/migrate.mjs')
const tail = await import(R + 'tools/brain/wechat-tail.mjs')
const episode = await import(R + 'tools/brain/episode.mjs')

let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`) }
}
const epsOf = (chat) => store.all().filter((e) => e.where?.chat === chat)

console.log('\n[1] 微信读侧：默认拒绝，主人视角才可见')
memory.remember('wechat', 'wechat:wxid_a', 'wxid_a', 'user', '微信这周的安排')
memory.remember('wechat', 'wechat:wxid_a', 'wxid_a', 'user', '供应商报销单我下周交', { at: Date.now() - 30 * 86400e3 })
memory.remember('qq', 'qq:1', 'u_owner', 'user', 'QQ 这边在说别的事')
const plain = memory.recallAll('qq:1', { hours: 12, max: 12, audience: 'contact' }).lines.join('\n')
ok('联系人/群视角看不到微信行', !plain.includes('微信这周的安排'), plain)
const owner = memory.recallAll('qq:1', { hours: 12, max: 12, audience: 'owner' }).lines.join('\n')
ok('主人视角能看到微信行', owner.includes('微信这周的安排'), owner)
ok('recall 默认不带微信', memory.recall('报销').length === 0)
ok('recall 主人视角带微信', memory.recall('报销', 2, 7, { audience: 'owner' }).length === 1)

console.log('\n[2] 单写入口 + 群标签：一条消息一个 ep')
memory.remember('qq', 'qq:900', 'u1', 'user', '群里第一句', {
  isGroup: true, groupId: '900', msgId: 'M1', at: Date.now(), proc: 'qq-server',
})
const g = epsOf('qq:900')
ok('一条消息只落一个 ep', g.length === 1, String(g.length))
ok('群标签是 group:qq:900', g[0]?.vis?.aud?.includes('group:qq:900'), JSON.stringify(g[0]?.vis?.aud))
ok('不再写成 group:qq:qq:900', !g[0]?.vis?.aud?.includes('group:qq:qq:900'))
ok('rowsForChat 看得到这条群消息', compat.rowsForChat('qq:900', { audience: 'owner' }).length === 1)
// 修复前写坏的标签 group:qq:qq:<gid> 也要被读路径认出来，否则旧群记忆整段消失。
store.append({
  ...g[0], id: 'ep-oldtag', rawId: '', gist: '旧标签群消息', quote: '旧标签群消息', text: '旧标签群消息',
  where: { ...g[0].where, chat: 'qq:901', group: 'qq:901' },
  vis: { ...g[0].vis, aud: ['owner', 'group:qq:qq:901'] }, at: Date.now(),
})
ok('旧 group:qq:qq:<gid> 标签仍可见', compat.rowsForChat('qq:901', { audience: 'owner' }).some((r) => r.text === '旧标签群消息'))
ok('入站 msgId 与回复不共用 id：回复写出一条新 ep', (() => {
  const before = new Set(epsOf('qq:900').map((e) => e.id))
  memory.remember('qq', 'qq:900', 'u1', 'assistant', '在的在的', { isGroup: true, groupId: '900', at: Date.now() })
  const added = epsOf('qq:900').filter((e) => !before.has(e.id))
  return added.length === 1
})())

console.log('\n[3] 双写期去重不能吃掉同分钟的真实重复')
const at = Date.now()
memory.remember('qq', 'qq:42', 'u_owner', 'user', '好', { at, msgId: 'A1' })
memory.remember('qq', 'qq:42', 'u_owner', 'user', '好', { at: at + 30_000, msgId: 'A2' })
ok('两条都进了库', epsOf('qq:42').length === 2, String(epsOf('qq:42').length))
ok('recent 返回两条「好」', memory.recent('qq:42').length === 2, JSON.stringify(memory.recent('qq:42')))

console.log('\n[4] migrate 与 wechat-tail 对同一行收敛到一个 ep')
const wxid = 'wxid_p0'
const wxFile = path.join(tmp, 'wechat', wxid, 'episodes.jsonl')
fs.mkdirSync(path.dirname(wxFile), { recursive: true })
const wxRow = {
  ts: Date.now() - 3600_000, chatId: `wechat:${wxid}`, wxid, role: 'user',
  content: '报销单记得盖章', text: '报销单记得盖章', platform: 'wechat',
}
fs.writeFileSync(wxFile, JSON.stringify(wxRow) + '\n')
const mig = migrate.run({ dryRun: false })
const wxEps = () => store.all().filter((e) => e.where?.platform === 'wechat' && e.where?.chat === `wechat:${wxid}`)
ok('migrate 导入 1 条', mig.migrated >= 1 && wxEps().length === 1, JSON.stringify({ m: mig.migrated, n: wxEps().length }))
const poll = tail.poll({ limit: 100 })
try { episode.ingest({ limit: 100 }) } catch {}
ok('tail 再读同一行不新增', wxEps().length === 1, JSON.stringify({ emitted: poll.emitted, n: wxEps().length }))

console.log('\n[5] 情景游标：别的进程先写的行不能丢')
const mk = (id, t, gist) => ({
  id, at: t, where: { platform: 'qq', chat: 'qq:1' }, who: { kind: 'owner', id: 'u' },
  act: 'say', gist, quote: gist, scope: 'private',
})
store.all()   // 本进程先把当前文件读进索引
const child = `
  const store = await import(${JSON.stringify(R + 'tools/brain/episode-store.mjs')})
  store.append(${JSON.stringify(mk('ep-child', Date.now() - 1000, '别的进程写的'))})
`
const r = spawnSync(process.execPath, ['--input-type=module', '-e', child], { env: process.env, encoding: 'utf8' })
ok('子进程写入成功', r.status === 0, String(r.stderr || '').slice(0, 200))
store.append(mk('ep-self', Date.now(), '本进程写的'))
const ids = store.all().map((e) => e.id)
ok('本进程能看到子进程写的行', ids.includes('ep-child'), ids.join(','))
ok('没有多出重复行', ids.filter((x) => x === 'ep-child').length === 1 && new Set(ids).size === ids.length)

console.log('\n[6] 写路径副作用：working / attention / 主人事实')
const working = await import(R + 'tools/brain/working.mjs')
const attention = await import(R + 'tools/brain/attention.mjs')
const facts = await import(R + 'tools/brain/facts.mjs')
const t6 = Date.now()
memory.remember('qq', 'qq:7', 'u_owner', 'user', '我明天要去看牙医，记得提醒我', { at: t6, msgId: 'S1' })
ok('working 记下了这条的话题', /看牙/.test(String(working.render('qq:7') || '')), String(working.render('qq:7')))
ok('attention 收到这条', (attention.state().inbox || []).some((x) => String(x.chat) === 'qq:7'), JSON.stringify(attention.state().inbox))
ok('主人事实被抽取（带 ep 证据）', facts.all().some((f) => /看牙/.test(String(f.o || '')) && (f.prov || []).length > 0), JSON.stringify(facts.all().slice(-2)))
const inboxBefore = (attention.state().inbox || []).length
memory.remember('qq', 'qq:7', 'u_owner', 'user', '我明天要去看牙医，记得提醒我', { at: t6, msgId: 'S1' })
ok('重复写（同一 msgId）不重复触发副作用', (attention.state().inbox || []).length === inboxBefore)

console.log(`\n结果：${pass} 通过 / ${fail} 失败`)
process.exit(fail ? 1 : 0)
