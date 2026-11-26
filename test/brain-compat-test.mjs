// 旧接口门面测试（T4）：memory.mjs 导出名/返回形状不变，读路径切到 brain，
// legacy/dual/brain 三档可切，双写期不重复，微信按受众过滤。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-compat-'))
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
const episode = await import('../tools/brain/episode.mjs')
const compat = await import('../tools/brain/compat.mjs')
const visibility = await import('../tools/brain/visibility.mjs')

const setMode = (mode) => fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({ brain: { compat: { mode } } }))
const legacyFile = path.join(tmp, 'qq', 'episodes.jsonl')
const legacyText = () => { try { return fs.readFileSync(legacyFile, 'utf8') } catch { return '' } }

/* ① dual：脑 + 旧文件都要有，读回来不能重复 ---------------------------- */
setMode('dual')
memory.remember('qq', 'qq:1', '1', 'user', '今天吃了烧鸭')
const dualRows = memory.recent('qq:1', 20)
ok('dual：recent 读得到刚说的话', dualRows.some((r) => r.content === '今天吃了烧鸭'), JSON.stringify(dualRows))
ok('dual：同一条只出现一次（脑+旧文件去重）', dualRows.filter((r) => r.content === '今天吃了烧鸭').length === 1)
ok('dual：旧文件仍收到投影（可回滚）', legacyText().includes('今天吃了烧鸭'))
const ep1 = episode.allEpisodes().find((e) => /今天吃了烧鸭/.test(e.quote))
ok('dual：脑里也有同一条', Boolean(ep1), ep1?.id || '')
ok('dual：脑行带 vis 标签', ep1?.vis?.cls === 'owner', JSON.stringify(ep1?.vis))

/* ② brain：只写脑，不再写旧文件 --------------------------------------- */
setMode('brain')
const legacyBefore = legacyText()
memory.remember('qq', 'qq:1', '1', 'user', '这句只进脑')
ok('brain：recent 读得到', memory.recent('qq:1', 20).some((r) => r.content === '这句只进脑'))
ok('brain：旧文件没有再写', legacyText() === legacyBefore, `${legacyText().length} vs ${legacyBefore.length}`)

/* ③ legacy：只写旧文件，脑不新增 --------------------------------------- */
setMode('legacy')
const epBefore = episode.allEpisodes().length
memory.remember('qq', 'qq:1', '1', 'user', '这句只进旧文件')
ok('legacy：旧文件收到', legacyText().includes('这句只进旧文件'))
ok('legacy：脑没有新增', episode.allEpisodes().length === epBefore, `${epBefore} → ${episode.allEpisodes().length}`)
ok('legacy：recent 仍读得到（旧路径）', memory.recent('qq:1', 20).some((r) => r.content === '这句只进旧文件'))

/* ④ 全文检索走 raw 原文（ep.quote 只留 120 字） ------------------------ */
setMode('dual')
const longTail = '这句话的末尾有一个独一无二的暗号：蓝鲸七号'
memory.remember('qq', 'qq:1', '1', 'user', '开头是一些很长的铺垫。'.repeat(20) + longTail)
const hit = compat.grep('蓝鲸七号', { limit: 5 })
ok('grep 能按原文末尾找到（raw 全文）', hit.length === 1 && hit[0].text.includes('蓝鲸七号'), JSON.stringify(hit.map((r) => r.text.slice(-20))))
ok('grep 结果形状是旧行', hit[0] && typeof hit[0].ts === 'number' && hit[0].chatId === 'qq:1' && hit[0].role === 'user')

/* ⑤ 微信：主人能看，别的联系人看不到 ---------------------------------- */
memory.remember('wechat', 'wxid_A', 'wxid_A', 'user', '联系人 A 的暗号：海豚三号')
memory.remember('wechat', 'wxid_B', 'wxid_B', 'user', '联系人 B 的暗号：海豚四号')
const all = compat.rowsAll({ audience: 'owner' })
ok('主人能看微信', all.some((r) => r.text.includes('海豚三号')) && all.some((r) => r.text.includes('海豚四号')))
const ctxA = visibility.contextOf({ platform: 'wechat', chatId: 'wxid_A' })
const aRows = compat.rowsForChat('wxid_A', { audience: ctxA })
ok('联系人 A 能看自己的', aRows.some((r) => r.text.includes('海豚三号')))
ok('联系人 A 看不到 B 的（跨联系人）', !aRows.some((r) => r.text.includes('海豚四号')))
const ctxB = visibility.contextOf({ platform: 'wechat', chatId: 'wxid_B' })
ok('联系人 B 的上下文拿不到 A 的内容', compat.rowsForChat('wxid_A', { audience: ctxB }).length === 0)

/* ⑥ stats --------------------------------------------------------------- */
setMode('dual')
const st = compat.stats()
ok('stats 有行数/会话/平台', st.rows > 0 && st.chats >= 3 && st.platforms.qq > 0 && st.platforms.wechat > 0, JSON.stringify(st))

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
