// V2 M4 单测：View-As 隐私防火墙（100% 复用生产 visibility.mjs）、人格 Git Diff/Revert 与 Recall Trace。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { simulateMemoryView } from '../lib/view-as.js'
import { allowed, contextOf } from '../tools/brain/visibility.mjs'
import { snapshotPersona, listPersonaHistory, diffPersona, revertPersona } from '../lib/persona-history.js'
import { createRecallTracer } from '../lib/recall-trace.js'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-v2-mem-'))

test('M4: View-As 模拟器与生产 visibility.allowed 判定 100% 一致', () => {
  const episodes = [
    { id: 'ep-pub', at: 1000, summary: 'B站公开美食评论', vis: { v: 2, cls: 'public', aud: ['owner', 'public'] } },
    { id: 'ep-own', at: 2000, summary: '主人深夜私聊秘密', vis: { v: 2, cls: 'owner', aud: ['owner'] } },
    { id: 'ep-wxA', at: 3000, summary: '微信联系人A的暗号', vis: { v: 2, cls: 'contact', aud: ['owner', 'chat:wechat:wx_A'] } },
    { id: 'ep-wxB', at: 4000, summary: '微信联系人B的日常', vis: { v: 2, cls: 'contact', aud: ['owner', 'chat:wechat:wx_B'] } },
  ]

  // B站公开视角：仅见 public，其余 3 条被隔离
  const pubSim = simulateMemoryView({ viewerPlatform: 'bilibili', episodes })
  assert.deepEqual(pubSim.visibleItems.map((x) => x.id), ['ep-pub'])
  assert.equal(pubSim.redactedCount, 3)

  // 微信联系人 B 视角：绝对看不到联系人 A 和主人私聊，与生产 allowed() 逐条核对一致
  const wxBSim = simulateMemoryView({ viewerPlatform: 'wechat', viewerScope: 'contact', viewerId: 'wx_B', episodes })
  const prodCtxB = contextOf({ platform: 'wechat', chatId: 'wx_B', ownerIds: ['__owner_sentinel__'] })
  const prodVisibleIds = episodes.filter((e) => allowed(e, prodCtxB)).map((e) => e.id).sort()
  assert.deepEqual(wxBSim.visibleItems.map((x) => x.id).sort(), prodVisibleIds)
  assert.ok(!wxBSim.visibleItems.some((x) => x.id === 'ep-wxA'))
  assert.ok(!wxBSim.visibleItems.some((x) => x.id === 'ep-own'))

  // 主人视角（ESP32）：全量可见
  const ownerSim = simulateMemoryView({ viewerPlatform: 'esp32', episodes })
  assert.equal(ownerSim.visibleCount, 4)
  assert.equal(ownerSim.redactedCount, 0)
})

test('M4: 人格演化快照、行级红绿 Diff 与一键 Revert', () => {
  const historyDir = path.join(TMP, 'persona-history')
  const personaFile = path.join(TMP, 'persona.md')

  const v1Text = '名字：大肥鱼\n性格：傲娇但温柔\n口头禅：炫白饭'
  const v2Text = '名字：大肥鱼\n性格：温柔且话痨\n口头禅：炫白饭\n新习惯：深夜看海'
  fs.writeFileSync(personaFile, v1Text, 'utf8')
  const s1 = snapshotPersona({ text: v1Text, author: 'user', note: '初版', historyDir })
  fs.writeFileSync(personaFile, v2Text, 'utf8')
  const s2 = snapshotPersona({ text: v2Text, author: 'user', note: '二版', historyDir })

  const hist = listPersonaHistory({ historyDir, personaFile })
  assert.equal(hist.versions.length, 2)

  const d = diffPersona({ from: s1.version.id, to: s2.version.id, historyDir, personaFile })
  assert.equal(d.ok, true)
  assert.equal(d.stats.removed, 1)
  assert.equal(d.stats.added, 2)
  assert.ok(d.lines.some((l) => l.type === 'del' && l.text.includes('傲娇但温柔')))
  assert.ok(d.lines.some((l) => l.type === 'add' && l.text.includes('深夜看海')))

  // 一键回滚至 v1
  const rev = revertPersona({ versionId: s1.version.id, historyDir, personaFile })
  assert.equal(rev.ok, true)
  assert.equal(fs.readFileSync(personaFile, 'utf8'), v1Text)
  const histAfter = listPersonaHistory({ historyDir, personaFile })
  assert.equal(histAfter.versions[0].author, 'revert')
})

test('M4: RecallTrace 环形缓存（容量上限与查询）', () => {
  const tracer = createRecallTracer({ capacity: 12, filePath: path.join(TMP, 'traces.json') })
  let lastId = ''
  for (let i = 0; i < 15; i++) {
    const tr = tracer.record({ query: `问题 ${i}`, hits: [{ id: `m${i}`, text: '记忆', score: 0.9 }], totalCandidates: 5 })
    lastId = tr.id
  }
  assert.equal(tracer.list(50).length, 12, '环形缓存超过容量应自动截断')
  const got = tracer.get(lastId)
  assert.equal(got.query, '问题 14')
})

test.after(() => {
  try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
})
