// live 门禁测试（T18）：隐私/预算/积压有问题时必须拦下；strict 额外要求主人名单与各层产物。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-livecheck-'))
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
const livecheck = await import('../tools/brain/livecheck.mjs')

const setCfg = (brain) => fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({ brain }))

/* 干净环境：有数据、预算够，非 strict 应通过 */
setCfg({ ownerIds: ['1'], mode: 'shadow' })
memory.remember('qq', 'qq:1', '1', 'user', '主人一句话', { isOwner: true })
memory.remember('wechat', 'wxid_A', 'wxid_A', 'user', '联系人 A 一句话')
memory.remember('wechat', 'wxid_B', 'wxid_B', 'user', '联系人 B 一句话')
memory.remember('qq', 'qq:group-9', '2', 'user', '群里一句话', { isGroup: true })

const r1 = livecheck.run({})
ok('干净环境非 strict 通过', r1.ok === true, JSON.stringify(r1.errors))
ok('隐私硬锁检查存在', r1.checks.some((c) => c.id === 'privacy' && c.ok))
ok('跨联系人抽检通过', r1.checks.find((c) => c.id === 'cross')?.ok === true)
ok('群聊不漏主人私聊', r1.checks.find((c) => c.id === 'group')?.ok === true)
ok('私聊/群聊预算都量了', r1.checks.some((c) => c.id === 'budget-private') && r1.checks.some((c) => c.id === 'budget-group'))

/* strict + 无主人名单 → 必须失败 */
setCfg({ ownerIds: [], mode: 'live' })
const r2 = livecheck.run({ strict: true })
ok('strict 下无主人名单被拦', r2.ok === false && r2.checks.find((c) => c.id === 'owners')?.ok === false)

/* 微信行被写成 owner 标签 → 必须失败 */
setCfg({ ownerIds: ['1'], mode: 'shadow' })
const ep = (await import('../tools/brain/episode.mjs'))
const store = (await import('../tools/brain/episode-store.mjs'))
const paths = (await import('../tools/brain/paths.mjs'))
const json = (await import('../tools/brain/json.mjs'))
const victim = ep.allEpisodes().find((e) => e.where?.platform === 'wechat')
json.appendJsonl(paths.epFile(new Date(victim.at)), { ...victim, id: 'ep-bad-wx', vis: { v: 2, cls: 'owner', aud: ['owner'] } })
store.reset()
const r3 = livecheck.run({})
ok('微信标签不合规被拦', r3.ok === false && r3.checks.find((c) => c.id === 'wx-label')?.ok === false)

/* strict 打开所有层但没有产物 → 必须失败（提示"还没跑夜间任务"） */
setCfg({ ownerIds: ['1'], mode: 'shadow', layers: { daily: true, monthly: true, dream: true } })
const r4 = livecheck.run({ strict: true })
ok('strict 下缺层产物被拦', r4.ok === false && r4.checks.some((c) => c.id.startsWith('layer-') && !c.ok && c.level === 'error'))

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
