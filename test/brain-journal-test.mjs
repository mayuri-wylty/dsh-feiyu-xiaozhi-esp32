// brain 月志测试（T9）：按受众拆行、幂等/rev、tailText 过滤、派生 md、层关闭。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-journal-'))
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

const paths = await import('../tools/brain/paths.mjs')
const vis = await import('../tools/brain/visibility.mjs')
const journal = await import('../tools/brain/journal.mjs')
const { appendJsonl, readJsonl } = await import('../tools/brain/json.mjs')

const DAY = '2026-11-26'
const MONTH = '2026-11'
const ctxA = vis.contextOf({ platform: 'wechat', chatId: 'wxid_A' })
const ctxB = vis.contextOf({ platform: 'wechat', chatId: 'wxid_B' })
const ctxOwner = vis.contextOf({ platform: 'qq', chatId: 'qq:1', userId: '1', isOwner: true })

function makeStory(over = {}) {
  return {
    v: 1,
    day: DAY,
    builtAt: new Date(2026, 10, 26, 23, 0, 0, 0).getTime(),
    method: 'rules',
    threads: [
      { id: 'th-A', title: '和 A', aud: ['owner', 'chat:wechat:wxid_A'], epIds: ['a1', 'a2'], bullets: [{ text: 'A 说蓝色鲸鱼' }, { text: 'A 聊三体' }] },
      { id: 'th-B', title: '和 B', aud: ['owner', 'chat:wechat:wxid_B'], epIds: ['b1'], bullets: [{ text: 'B 说红色月亮' }] },
      { id: 'th-O', title: '和主人', aud: ['owner'], epIds: ['o1', 'o2', 'o3'], bullets: [{ text: '主人学量子力学' }, { text: '主人看牙' }, { text: '主人加班' }] },
    ],
    owner: { epIds: ['o1', 'o2', 'o3'], bullets: [], feel: {} },
    open: [],
    journalLine: '2026-11-26：和 A2条，和 B1条，和主人3条',
    ...over,
  }
}

/* ① 空库：读入口不抛、不写盘 -------------------------------------------- */
ok('空月 tailText 为空串', journal.tailText({ month: MONTH }) === '')
ok('空月 month() 为空数组', journal.month(MONTH).length === 0)
ok('空库 stats 全 0', journal.stats({ month: MONTH }).rows === 0 && journal.stats({ month: MONTH }).days === 0)

/* ② 正常：一个故事按受众拆成三行 ---------------------------------------- */
const story = makeStory()
const primary = journal.appendFromStory(story)
const file = paths.monthJournalFile(new Date(2026, 10, 15, 12, 0, 0, 0))
ok('appendFromStory 返回主行（owner 行优先）', Boolean(primary) && primary.day === DAY && Array.isArray(primary.aud) && primary.aud.includes('owner'))
ok('返回 rows 三行', Array.isArray(primary.rows) && primary.rows.length === 3, `${primary.rows?.length}`)
ok('月志文件写到了 journal/YYYY-MM.jsonl', fs.existsSync(file))
const rawRows = readJsonl(file)
ok('文件三行，每行形状 {day,rev,at,storyId,hash,text,aud}',
  rawRows.length === 3 && rawRows.every((r) => r.day === DAY && r.rev === 1 && Number.isFinite(r.at)
    && typeof r.storyId === 'string' && r.hash && r.text && Array.isArray(r.aud)),
  JSON.stringify(rawRows.map((r) => ({ rev: r.rev, aud: r.aud, text: r.text }))))

const rowA = rawRows.find((r) => r.aud.includes('chat:wechat:wxid_A'))
const rowB = rawRows.find((r) => r.aud.includes('chat:wechat:wxid_B'))
const rowO = rawRows.find((r) => JSON.stringify([...r.aud].sort()) === JSON.stringify(['owner']))
ok('A 行只含 A 的内容', Boolean(rowA) && rowA.text.includes('和 A') && !rowA.text.includes('和 B') && !rowA.text.includes('和主人'))
ok('B 行只含 B 的内容', Boolean(rowB) && rowB.text.includes('和 B') && !rowB.text.includes('和 A') && !rowB.text.includes('和主人'))
ok('owner 行只含主人的内容', Boolean(rowO) && rowO.text.includes('和主人') && !rowO.text.includes('和 A') && !rowO.text.includes('和 B'))
ok('没有任何一行同时含 A 与 B（跨联系人硬锁）', rawRows.every((r) => !(r.text.includes('和 A') && r.text.includes('和 B'))))

/* ③ 读侧：tailText 按受众过滤 ------------------------------------------ */
const tailOwner = journal.tailText({ month: MONTH, audienceCtx: ctxOwner })
const tailA = journal.tailText({ month: MONTH, audienceCtx: ctxA })
const tailB = journal.tailText({ month: MONTH, audienceCtx: ctxB })
ok('主人 tailText 三条都在', tailOwner.includes('和 A') && tailOwner.includes('和 B') && tailOwner.includes('和主人'), tailOwner)
ok('A tailText 只有 A', tailA.includes('和 A') && !tailA.includes('和 B') && !tailA.includes('和主人'), tailA)
ok('B tailText 只有 B', tailB.includes('和 B') && !tailB.includes('和 A') && !tailB.includes('和主人'), tailB)
ok('不传 audienceCtx 默认按主人', journal.tailText({ month: MONTH }).includes('和主人'))
ok('lines 参数生效（只取最后 1 条）', journal.tailText({ month: MONTH, lines: 1, audienceCtx: ctxOwner }).split('\n').length === 1)

/* ④ 幂等：同内容重复 append 不新增 ------------------------------------- */
const before = readJsonl(file).length
const again = journal.appendFromStory(makeStory())
ok('同 day+hash 不重复追加', readJsonl(file).length === before, `${before} -> ${readJsonl(file).length}`)
ok('重复 append 返回同一主行（rev 不变）', again.rev === primary.rev && again.hash === primary.hash)

/* ⑤ 内容变化：rev 递增，旧行保留 --------------------------------------- */
const revised = makeStory()
revised.threads[0].bullets.push({ text: 'A 又补一条' })
const p2 = journal.appendFromStory(revised)
const rows2 = readJsonl(file)
ok('只追加变化的那一组（+1 行）', rows2.length === before + 1, `${before} -> ${rows2.length}`)
const rowA2 = rows2.filter((r) => r.aud.includes('chat:wechat:wxid_A')).sort((a, b) => b.rev - a.rev)[0]
ok('A 行 rev 递增到 2', rowA2.rev === 2, JSON.stringify(rows2.filter((r) => r.aud.includes('chat:wechat:wxid_A')).map((r) => r.rev)))
ok('未变化的 B/owner 行不重复写', rows2.filter((r) => r.aud.includes('chat:wechat:wxid_B')).length === 1 && rows2.filter((r) => r.aud.length === 1 && r.aud[0] === 'owner').length === 1)
ok('revised 返回主行仍是 owner 行', Boolean(p2) && p2.aud.length === 1 && p2.aud[0] === 'owner')
const tailOwner2 = journal.tailText({ month: MONTH, audienceCtx: ctxOwner })
ok('tailText 每天只取最新版（A 只出现一次）', (tailOwner2.match(/和 A/g) || []).length === 1, tailOwner2)

/* ⑥ month / renderMonth ------------------------------------------------- */
ok('month 原样返回 4 行（不折叠 rev）', journal.month(MONTH).length === 4)
ok('month 带受众过滤', journal.month(MONTH, { audienceCtx: ctxB }).length === 1)
const md = journal.renderMonth(MONTH)
const mdFile = paths.monthJournalMd(new Date(2026, 10, 15, 12, 0, 0, 0))
ok('renderMonth 写派生 md', Boolean(md) && fs.existsSync(mdFile) && md.file === mdFile)
const mdText = fs.readFileSync(mdFile, 'utf8')
ok('md 是派生视图（每天最新版，含三条）', mdText.includes('月志') && mdText.includes('和 A') && mdText.includes('和 B') && mdText.includes('和主人'))
ok('md 里 A 只出现一次（取最新 rev）', (mdText.match(/和 A/g) || []).length === 1)

/* ⑦ 旧行 / 坏行：没有 aud 的行只给主人 -------------------------------- */
appendJsonl(file, { day: '2026-11-25', rev: 1, at: 1, storyId: 'old', hash: 'oldhash', text: '2026-11-25：旧格式一行' })
appendJsonl(file, '{坏行')
ok('坏行跳过、旧行可读', journal.month(MONTH).some((r) => r.hash === 'oldhash'))
ok('旧行没有 aud → 默认只给主人', journal.tailText({ month: MONTH, audienceCtx: ctxB }) === tailB)
ok('旧行主人可见', journal.tailText({ month: MONTH, audienceCtx: ctxOwner }).includes('旧格式一行'))

/* ⑧ 空月 / 层关闭 ------------------------------------------------------ */
ok('没有记录的月 tailText 为空', journal.tailText({ month: '2026-12' }) === '')
const emptyMd = journal.renderMonth('2026-12')
ok('空月也能生成 md（占位）', Boolean(emptyMd) && fs.existsSync(emptyMd.file) && emptyMd.text.includes('还没有记录'))

setCfg({ brain: { layers: { monthly: false } } })
const f2027 = paths.monthJournalFile(new Date(2027, 0, 15, 12, 0, 0, 0))
const offRow = journal.appendFromStory(makeStory({ day: '2027-01-02' }))
ok('monthly=false：appendFromStory 返回 null 且不写盘', offRow === null && !fs.existsSync(f2027))
ok('monthly=false：tailText 为空', journal.tailText({ month: '2027-01' }) === '')
ok('monthly=false：month 为空', journal.month('2027-01').length === 0)
ok('monthly=false：renderMonth 返回 null 且不写盘', journal.renderMonth('2027-01') === null && !fs.existsSync(paths.monthJournalMd(new Date(2027, 0, 15, 12, 0, 0, 0))))
ok('monthly=false：stats 标记 off', journal.stats({ month: '2027-01' }).off === true)
setCfg({})
ok('重新开启后旧数据仍在', journal.month(MONTH).length >= 4)

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
