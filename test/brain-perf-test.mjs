// 性能门禁（T5/T21）：10 万条情景下，冷启动/热读/检索/摄入都要留在可用范围。
// 口径来自设计文档 §3.4：ingest ≤10ms/条、recall ≤80ms；冷启动/建索引给宽松上限。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-perf-'))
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
const ms = (t0) => Number(process.hrtime.bigint() - t0) / 1e6
const timed = (fn) => { const t = process.hrtime.bigint(); const v = fn(); return { v, ms: ms(t) } }

const paths = await import('../tools/brain/paths.mjs')
const store = await import('../tools/brain/episode-store.mjs')
const indexInv = await import('../tools/brain/index-inv.mjs')
const recall = await import('../tools/brain/recall.mjs')
const event = await import('../tools/brain/event.mjs')
const episode = await import('../tools/brain/episode.mjs')

/* 造 10 万条：180 天、10 个会话、词表随机但确定 ------------------------ */
const N = 100_000
const CHATS = ['qq:1', 'qq:2', 'qq:3', 'qq:4', 'qq:5', 'wechat:wxid_A', 'wechat:wxid_B', 'douyin:1', 'esp32:owner', 'qq:group-9']
const WORDS = ['烧鸭', '猫猫', '番剧', '代码', '下雨', '好吃', '困', '游戏', '月亮', '工作', '唱歌', '散步']
const BASE = Date.now() - 180 * 86400_000
const dir = paths.epDir()
fs.mkdirSync(dir, { recursive: true })
const file = path.join(dir, '2025-01.jsonl')
{
  let chunk = []
  for (let i = 0; i < N; i++) {
    const at = BASE + Math.floor((i / N) * 180 * 86400_000)
    const chat = CHATS[i % CHATS.length]
    const w = WORDS[i % WORDS.length]
    const isGroup = chat.includes('group')
    const isWx = chat.startsWith('wechat:')
    const isPublic = i % 97 === 0
    const platform = isWx ? 'wechat' : chat.split(':')[0]
    const scope = isPublic ? 'public' : isGroup ? 'group' : 'private'
    const aud = scope === 'public' ? ['owner', 'public']
      : scope === 'group' ? ['owner', `group:${platform}:${chat}`]
        : isWx ? ['owner', `chat:wechat:${chat.split(':')[1]}`] : ['owner']
    const row = {
      id: `ep-perf-${i}`,
      at,
      atIso: new Date(at).toISOString(),
      who: { self: 'feiyu', others: i % 2 ? [{ kind: 'owner', id: '1', name: '主人' }] : [] },
      where: { platform, chat, group: isGroup ? chat : null },
      scope,
      vis: { v: 2, cls: scope, aud },
      act: 'say',
      gist: `${w} 第 ${i} 条：今天聊了 ${w}`,
      quote: `${w} 第 ${i} 条原话`,
      feel: { valence: 0, arousal: 0.3, label: '日常' },
      salience: 0.3,
      novelty: 0.5,
      entities: [w],
      evidence: [],
      srcEv: `e2_perf_${i}`,
      meta: {},
    }
    chunk.push(JSON.stringify(row))
    if (chunk.length >= 5000) { fs.appendFileSync(file, chunk.join('\n') + '\n'); chunk = [] }
  }
  if (chunk.length) fs.appendFileSync(file, chunk.join('\n') + '\n')
}
const sizeMb = (fs.statSync(file).size / 1048576).toFixed(1)

/* ① 冷启动 / 热读 ------------------------------------------------------ */
const cold = timed(() => store.all())
ok('10 万条冷启动 ≤ 15s', cold.ms <= 15_000, `${cold.ms.toFixed(0)}ms（${sizeMb}MB，${cold.v.length} 行）`)
const warm = timed(() => store.recent({ hours: 26 }))
ok('26h 热读 ≤ 200ms', warm.ms <= 200, `${warm.ms.toFixed(1)}ms（${warm.v.length} 条）`)
const byChat = timed(() => store.byChat('qq:3', { limit: 40 }))
ok('单会话尾部 40 条 ≤ 50ms', byChat.ms <= 50, `${byChat.ms.toFixed(1)}ms`)

/* ② 倒排索引：首次建 / 查询 ------------------------------------------- */
const build = timed(() => indexInv.search('烧鸭 猫猫'))
ok('倒排索引首次构建 ≤ 10s', build.ms <= 10_000, `${build.ms.toFixed(0)}ms（候选 ${build.v.size}）`)
const q1 = timed(() => indexInv.search('烧鸭 猫猫'))
ok('倒排查询 ≤ 80ms', q1.ms <= 80, `${q1.ms.toFixed(1)}ms`)

/* ③ 召回（含打分与折叠） ----------------------------------------------- */
const ctx = { cls: 'owner', ids: ['owner'] }
const rec = timed(() => recall.search({ cues: '烧鸭 猫猫', audienceCtx: ctx, limit: 6 }))
ok('recall.search ≤ 120ms', rec.ms <= 120, `${rec.ms.toFixed(1)}ms（候选 ${rec.v.candidates}）`)

/* ④ 摄入 200 条：raw + ep + ack --------------------------------------- */
const t0 = Date.now()
for (let i = 0; i < 200; i++) {
  event.emit({ proc: 'perf', platform: 'qq', chatId: 'qq:1', userId: '1', role: 'user', text: `性能事件 ${i}`, isOwner: true, msgId: `perf-${i}`, at: t0 + i })
}
const ing = timed(() => episode.ingest({ limit: 500 }))
ok('摄入 200 条 ≤ 10ms/条', ing.ms / 200 <= 10, `${(ing.ms / 200).toFixed(2)}ms/条，共 ${ing.ms.toFixed(0)}ms（${JSON.stringify(ing.v)}）`)

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
