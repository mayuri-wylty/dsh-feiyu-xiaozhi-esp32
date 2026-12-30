// brain 命令 —— 脑的体检 / 检索 / 巩固 / 迁移 / 评测（v3 §12/§15）。
//
//   node tools/feiyu.mjs brain doctor              # 8 条不变量 + 数字
//   node tools/feiyu.mjs brain stats
//   node tools/feiyu.mjs brain recall "烧鸭"        # 看它现在能召回什么
//   node tools/feiyu.mjs brain consolidate [--llm] [--dry]
//   node tools/feiyu.mjs brain intents [--all]
//   node tools/feiyu.mjs brain facts [--conflicts]
//   node tools/feiyu.mjs brain migrate [--dry] [--limit N] [--verify]   # 旧记忆搬进 L1
//   node tools/feiyu.mjs brain migrate [owner|lore|all]                 # 旧事实/设定搬家
//   node tools/feiyu.mjs brain backfill [--dry] [N]                     # 旧情景轻量导入
//   node tools/feiyu.mjs brain wechat-tail [--once] [--status]          # 跟读微信 per-contact JSONL
//   node tools/feiyu.mjs brain eval [--calibrate]
//   node tools/feiyu.mjs brain self [show|owner|narrative]
//   node tools/feiyu.mjs brain emit "一句话" [--platform qq] [--role user|assistant]
//   node tools/feiyu.mjs brain tick
//   node tools/feiyu.mjs brain schema [--show]      # O6 图式（30 天 × 5 次才归纳）
//   node tools/feiyu.mjs brain competence [--show]  # O13 能力自评（成功 3 次才算会）
//   node tools/feiyu.mjs brain task [list|add|done|fail|history]  # 身体/工具协议
//   node tools/feiyu.mjs brain backfill [N]         # 把旧 episodes.jsonl 导进脑
import fs from 'node:fs'
import path from 'node:path'
import { dataPath } from '../../core/lib/paths.mjs'
import { config } from '../../core/lib/config.mjs'
import * as brain from '../../core/brain/index.mjs'
import * as episode from '../../core/brain/episode.mjs'
import * as facts from '../../core/brain/facts.mjs'
import * as intents from '../../core/brain/intents.mjs'
import * as consolidate from '../../core/brain/consolidate.mjs'
import * as recall from '../../core/brain/recall.mjs'
import * as evalMod from '../../core/brain/eval.mjs'
import * as selfM from '../../core/brain/self.mjs'
import * as attention from '../../core/brain/attention.mjs'
import * as working from '../../core/brain/working.mjs'
import * as metrics from '../../core/brain/metrics.mjs'
import * as inv from '../../core/brain/index-inv.mjs'
import * as backfill from '../../core/brain/backfill.mjs'
import * as migrate from '../../core/brain/migrate.mjs'
import * as wechatTail from '../../core/brain/wechat-tail.mjs'
import * as schema from '../../core/brain/schema.mjs'
import * as competence from '../../core/brain/competence.mjs'
import * as tasks from '../../core/brain/taskqueue.mjs'
import * as story from '../../core/brain/story.mjs'
import * as journal from '../../core/brain/journal.mjs'
import * as keywords from '../../core/brain/keywords.mjs'
import * as entities from '../../core/brain/entities.mjs'
import * as topics from '../../core/brain/topics.mjs'
import * as kag from '../../core/brain/kag.mjs'
import * as review from '../../core/brain/review.mjs'
import * as dream from '../../core/brain/dream.mjs'
import * as nightly from '../../core/brain/nightly.mjs'
import * as livecheck from '../../core/brain/livecheck.mjs'
import { dayName, monthName } from '../../core/brain/paths.mjs'

const has = (flag) => process.argv.includes(flag)
// run(argv) 收到的是 feiyu.mjs 的 slice(3)：argv[0] 才是子命令，argv[1..] 是它的参数
let ARGV = []
const rest = () => ARGV.slice(1).filter((a) => !a.startsWith('--'))
const flagVal = (flag) => {
  const i = ARGV.indexOf(flag)
  return i >= 0 ? String(ARGV[i + 1] ?? '') : ''
}
const stampText = (ts) => (ts ? new Date(Number(ts)).toLocaleString('zh-CN', { hour12: false }) : '—')

function printDoctor() {
  const r = brain.doctor.run({ measurePrompt: !has('--no-prompt') })
  console.log(`脑体检 · mode=${r.mode} · ${r.ok ? '全绿' : '有项要修'}`)
  for (const it of r.items) console.log(`  ${it.ok ? '✓' : '✗'} ${it.name}${it.detail ? ' —— ' + it.detail : ''}`)
  console.log('\n数字：')
  console.log(JSON.stringify(r.numbers, null, 1))
}

export async function run(argv = []) {
  ARGV = argv
  const sub = String(argv[0] || 'doctor').toLowerCase()
  const cfg = config()
  brain.configure(cfg)

  if (sub === 'doctor') return printDoctor()

  if (sub === 'stats') {
    console.log(JSON.stringify({
      mode: brain.mode(),
      episodes: episode.allEpisodes().length,
      index: inv.stats(),
      facts: facts.stats(),
      intents: intents.stats(),
      consolidation: consolidate.status(),
      attention: attention.state().inbox?.length || 0,
      metrics: metrics.snapshot().last30,
      nightly: nightly.status(),
      dream: dream.status(),
    }, null, 1))
    return
  }

  if (sub === 'recall') {
    const q = rest().join(' ') || '最近'
    const isGroup = has('--group')
    const b = recall.bundle({ platform: 'qq', chatId: has('--chat') ? argv[argv.indexOf('--chat') + 1] : 'qq:cli', userText: q, isGroup })
    console.log(`线索：${q}${isGroup ? '（群聊 audience）' : ''}`)
    console.log('情景：\n' + (b.lines.map((l) => '  ' + l).join('\n') || '  （没有）'))
    console.log('事实：\n' + (b.facts.map((f) => `  · ${facts.P_LABEL[f.p] || f.p}：${f.o}`).join('\n') || '  （没有）'))
    console.log(`字数：${b.chars}`)
    return
  }

  if (sub === 'consolidate') {
    const dryRun = has('--dry')
    let chatFn = null
    if (has('--llm')) {
      const llm = await import('../../core/lib/llm.mjs')
      chatFn = (messages) => llm.chat(messages, { temperature: 0.3, max_tokens: 400 })
    }
    const r = brain.runConsolidation({ dryRun, chatFn })
    console.log(JSON.stringify(r, null, 1))
    return
  }

  if (sub === 'intents') {
    const rows = has('--all') ? intents.all() : intents.all().filter((x) => ['open', 'leased', 'blocked', 'missed'].includes(x.state))
    for (const x of rows) {
      const late = Number(x.dueAt) < Date.now() ? ` 晚 ${Math.round((Date.now() - x.dueAt) / 3600000)}h` : ''
      console.log(`${x.id} [${x.state}/${x.kind}] ${x.object}  验收=${x.verify || '-'}${late}${x.verifyState?.reason ? '  ' + x.verifyState.reason : ''}`)
    }
    if (!rows.length) console.log('（空）')
    return
  }

  if (sub === 'schema') {
    const r = has('--show') ? { items: schema.all() } : brain.rebuildDerived({ write: true })
    console.log(JSON.stringify(has('--show') ? r : { schema: r.schema, competence: r.competence }, null, 1))
    return
  }

  if (sub === 'competence') {
    const r = has('--show') ? { items: competence.all(), stats: competence.stats() } : brain.rebuildDerived({ write: true })
    console.log(JSON.stringify(has('--show') ? r : { competence: r.competence }, null, 1))
    return
  }

  // 身体/工具协议：脑出任务、常驻体认领执行（node tools/feiyu.mjs brain task add binge -- --show X）
  if (sub === 'task') {
    const act = rest()[0] || 'list'
    if (act === 'add') {
      const kind = rest()[1] || ''
      const dash = ARGV.indexOf('--')
      const args = dash >= 0 ? ARGV.slice(dash + 1) : ARGV.slice(3)
      console.log(JSON.stringify(tasks.enqueue({ kind, args, note: rest()[2] || '' }), null, 1))
      return
    }
    if (act === 'done') {
      console.log(JSON.stringify(tasks.complete(rest()[1] || '', { ok: true, result: rest()[2] || '' }), null, 1))
      return
    }
    if (act === 'fail') {
      console.log(JSON.stringify(tasks.complete(rest()[1] || '', { ok: false, error: rest()[2] || '' }), null, 1))
      return
    }
    if (act === 'history') {
      console.log(JSON.stringify(tasks.history(Number(rest()[1]) || 20), null, 1))
      return
    }
    console.log(JSON.stringify({ stats: tasks.stats(), rows: tasks.list() }, null, 1))
    return
  }

  if (sub === 'facts') {
    if (has('--conflicts')) {
      console.log(JSON.stringify(facts.conflicts(), null, 1))
      return
    }
    for (const f of facts.active()) console.log(`${f.p}  ${f.o}  [${f.source}] conf=${f.belief?.conf} prov=${(f.prov || []).join(',')}`)
    return
  }

  if (sub === 'migrate') {
    const what = rest()[0] || ''
    // 新用法：brain migrate [--dry] [--limit N] [--verify] —— 旧记忆搬进 L1
    if (!['owner', 'lore', 'all'].includes(what)) {
      const limit = Number(flagVal('--limit')) || undefined
      if (has('--verify')) {
        const r = migrate.verify({})
        const wx = r.wechat.contacts
          .map((c) => `${c.chat} ${c.ok ? '✓' : '✗'}（${c.eps} 条）`)
          .join('；') || '无微信联系人'
        console.log(`迁移核对 · ${r.ok ? '✓ 通过' : '✗ 有问题'}`)
        console.log(`  旧行 ${r.old.rows}（唯一 ${r.expected.ids} 个 id，重复副本 ${r.old.duplicates}）→ 脑内情景 ${r.brain.rows}`)
        for (const c of r.chats) {
          const mark = c.ok ? '✓' : '✗'
          console.log(`  ${mark} ${c.platform || '?'} / ${c.chat || '(无会话)'}：旧 ${c.old} → 新 ${c.new}`)
        }
        if (r.missing.count) console.log(`  ✗ 缺失 id ${r.missing.count}：${r.missing.ids.slice(0, 5).join(', ')}`)
        else console.log('  ✓ 没有缺失 id')
        if (r.duplicates.count) console.log(`  ✗ 重复 ep id ${r.duplicates.count}：${r.duplicates.ids.slice(0, 5).map((x) => x.id).join(', ')}`)
        else console.log('  ✓ 没有重复 ep id')
        console.log(`  微信隔离：${r.wechat.ok ? '✓' : '✗'} ${wx}`)
        if (r.expected.rejected) console.log(`  拒收旧行 ${r.expected.rejected}${r.expected.rejectedWechat ? `（微信 ${r.expected.rejectedWechat}）` : ''}`)
        process.exitCode = r.ok ? 0 : 1
        return
      }
      const dry = has('--dry')
      const r = migrate.run({ dryRun: dry, limit })
      const head = dry ? '迁移预演（未写入任何文件）' : '迁移完成'
      console.log(`${head} · 用时 ${r.elapsedMs}ms`)
      console.log(`  旧文件 ${r.files} · 旧行 ${r.rows}（重复副本 ${r.duplicates}，无效 ${r.invalid}，坏行 ${r.badLines}）`)
      console.log(`  ${dry ? '将迁移' : '新落 L1'} ${r.migrated} 条 · 已存在 ${r.skipped} · 拒收 ${r.rejected}${r.rejectedWechat ? `（微信 ${r.rejectedWechat}）` : ''}${r.limitReached ? ' · 触到 limit，剩余下次继续' : ''}`)
      const plats = Object.entries(r.byPlatform).map(([p, n]) => `${p} ${n}`).join(' / ')
      if (plats) console.log(`  按平台：${plats}`)
      if (r.oldFilesChanged) {
        console.log('  ✗ 旧文件字节发生了变化（迁移只该读，请立即检查）')
        process.exitCode = 1
      } else {
        console.log(`  ✓ 旧文件 sha1 未变（${r.oldFiles.length} 个）`)
      }
      return
    }
    // 旧用法：brain migrate owner|lore|all —— 旧事实/设定搬家（保留）
    const out = {}
    if (what === 'owner' || what === 'all') {
      const legacy = (() => {
        try {
          const j = JSON.parse(fs.readFileSync(dataPath('facts.json'), 'utf8').replace(/^\uFEFF/, ''))
          return Array.isArray(j?.owner) ? j.owner : []
        } catch { return [] }
      })()
      out.owner = { rows: legacy.length, ...facts.migrateOwnerFacts({ legacyRows: legacy }) }
    }
    if (what === 'lore' || what === 'all') {
      const lore = (() => { try { return JSON.parse(fs.readFileSync(dataPath('lore.json'), 'utf8').replace(/^\uFEFF/, '')) } catch { return null } })()
      out.lore = facts.classifyLore({ lore })
    }
    console.log(JSON.stringify(out, null, 1))
    return
  }

  if (sub === 'eval') {
    if (has('--calibrate')) {
      const r = evalMod.calibrate({ rounds: 2 })
      console.log(JSON.stringify(r, null, 1))
    } else {
      const r = evalMod.run({ limit: Number(rest()[0]) || 120 })
      console.log(JSON.stringify({ n: r.n, recallAt6: r.recallAt6, mrr: r.mrr }, null, 1))
      for (const m of r.misses) console.log(`  漏了：${m.cues} → 期望 ${m.expect}，拿到 ${m.got.join(',')}`)
    }
    return
  }

  if (sub === 'self') {
    const what = rest()[0] || 'show'
    const s = selfM.read()
    if (what === 'owner') console.log(s.owner || '（空）')
    else if (what === 'narrative') console.log(s.narrative || '（空）')
    else console.log(JSON.stringify({ owner: s.owner, self: s.self, narrative: s.narrative, meta: selfM.readMeta(), manifest: selfM.manifest() }, null, 1))
    return
  }

  if (sub === 'emit') {
    const text = rest().join(' ')
    const role = has('--role') ? argv[argv.indexOf('--role') + 1] : 'user'
    const platform = has('--platform') ? argv[argv.indexOf('--platform') + 1] : 'qq'
    const r = brain.onEvent({ proc: 'brain-cli', platform, chatId: 'qq:cli', userId: 'cli', role, text })
    console.log(JSON.stringify({ ok: r.ok, id: r.ep?.id, gist: r.ep?.gist, reason: r.reason }, null, 1))
    return
  }

  if (sub === 'backfill') {
    const dry = has('--dry')
    const limit = Number(flagVal('--limit') || rest()[0]) || 20000
    const r = backfill.importLegacy({ limit, dryRun: dry })
    console.log(dry ? '回填预演（未写入任何文件）' : '回填完成')
    console.log(`  旧文件 ${r.files} · 可导行 ${r.rows} · ${dry ? '将导入' : '新导入'} ${dry ? r.wouldImport : r.imported} · 已存在 ${r.skipped} · 重复副本 ${r.duplicates} · 拒收 ${r.rejected}${r.wechatSkipped ? `（微信 ${r.wechatSkipped}）` : ''}`)
    return
  }

  if (sub === 'wechat-tail') {
    if (has('--status')) {
      const st = wechatTail.status()
      console.log(`微信跟读 · mode=${st.mode} source=${st.source} · ${st.enabled ? '启用' : '停用'} · 待读 ${st.totalPending} 字节`)
      for (const c of st.contacts) {
        console.log(`  ${c.wxid}  已读 ${c.offset}/${c.size}B · 待读 ${c.pending}B · 最后一条 ${stampText(c.lastAt)}${c.polledAt ? ` · 上次跟读 ${stampText(c.polledAt)}` : ''}`)
      }
      if (!st.contacts.length) console.log('  （没有联系人目录）')
      if (st.root.exists) console.log(`  根目录混合流  已读 ${st.root.offset}/${st.root.size}B · 待读 ${st.root.pending}B`)
      else console.log('  根目录混合流：无')
      return
    }
    const once = has('--once')
    const tick = () => {
      const r = wechatTail.poll({ limit: Number(flagVal('--limit')) || 500 })
      if (r.skipped) {
        const why = r.reason === 'brain-off' ? 'brain.enabled=false（脑整体停用）'
          : r.reason === 'wechat-off' ? 'wechat.mode=off（回滚状态）'
            : 'brain.wechat.source 不是 tail'
        console.log(`微信跟读跳过：${why}`)
        return r
      }
      console.log(`微信跟读 · 联系人 ${r.contacts} · 处理 ${r.processed} 行 · 新事件 ${r.emitted} · 重复 ${r.duplicates} · 拒收 ${r.rejected}`)
      for (const f of r.files) console.log(`  ${f.key}：读 ${f.processed} · 发 ${f.emitted} · 待读 ${f.pending}B`)
      return r
    }
    const first = tick()
    if (once || first.skipped) return
    const wc = wechatTail.configOf()
    console.log(`进入跟读循环（每 ${wc.pollSec}s；Ctrl+C 退出）`)
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, wc.pollSec * 1000))
      tick()
    }
  }

  if (sub === 'livecheck') {
    const r = livecheck.run({ strict: has('--strict') })
    console.log(`上线门禁 · ${r.ok ? '✓ 通过' : '✗ 有项要修'} · mode=${r.mode}${r.strict ? ' · strict' : ''}`)
    for (const c of r.checks) {
      const mark = c.ok ? '✓' : (c.level === 'warn' ? '!' : '✗')
      console.log(`  ${mark} ${c.name}${c.detail ? ' —— ' + c.detail : ''}`)
    }
    process.exitCode = r.ok ? 0 : 1
    return
  }

  if (sub === 'story') {
    const day = flagVal('--day') || dayName()
    if (has('--build')) {
      const st = story.buildDay({ day, force: has('--force') })
      if (!st) { console.log('（日故事层已关闭，没有生成）'); return }
      console.log(`日故事 ${day} · ${st.threads.length} 个 thread · ${st.method}`)
      for (const t of st.threads) console.log(`  · ${t.title}（${t.epIds?.length || 0} 条）${t.aud?.join(',')}`)
      return
    }
    const st = story.get(day)
    if (!st) { console.log(`（${day} 还没有日故事；用 --build 生成）`); return }
    console.log(has('--json') ? JSON.stringify(st, null, 1) : `${day} · ${st.threads.length} 个 thread\n${st.journalLine || ''}`)
    return
  }

  if (sub === 'journal') {
    const month = flagVal('--month') || monthName()
    if (has('--tail')) {
      const text = journal.tailText({ month, lines: Number(flagVal('--tail')) || 12 })
      console.log(text || '（本月还没有月志）')
      return
    }
    const rows = journal.month(month)
    if (!rows.length) { console.log(`（${month} 还没有月志）`); return }
    for (const r of rows) console.log(`${r.day}  ${String(r.text || '').slice(0, 160)}`)
    return
  }

  // L4 词典/实体/话题：默认看统计，--build 立即增量重算（夜间任务也会跑）
  if (sub === 'lexicon') {
    if (has('--build')) {
      const eps = episode.allEpisodes()
      const l = keywords.learn(eps)
      const e = entities.sync(eps)
      const t = topics.build()
      console.log(JSON.stringify({ keywords: l, entities: e, topics: { nodes: t.nodes.length, links: t.addedLinks, docs: t.docs } }, null, 1))
      return
    }
    console.log(JSON.stringify({ keywords: keywords.stats(), entities: entities.stats(), topics: topics.stats() }, null, 1))
    return
  }

  // L5 KAG：默认看已落盘的图，--build 立即重建（夜间任务也会跑）
  if (sub === 'kag') {
    if (has('--build')) {
      const g = kag.buildGraph()
      console.log(JSON.stringify({ nodes: g.nodes.length, edges: g.edges.length, updatedAt: g.updatedAt, off: Boolean(g.off) }, null, 1))
      return
    }
    const g = kag.loadGraph()
    console.log(JSON.stringify({
      stats: kag.stats(),
      graph: g ? { nodes: g.nodes.length, edges: g.edges.length, updatedAt: g.updatedAt } : null,
    }, null, 1))
    return
  }

  if (sub === 'review') {
    if (has('--run')) {
      const r = review.run({ dryRun: has('--dry') })
      console.log(JSON.stringify(r, null, 1))
      return
    }
    const due = review.due()
    console.log(`待复习 ${due.length} 条`)
    for (const x of due.slice(0, 20)) console.log(`  ${x.id}  strength=${Number(x.strength || 0).toFixed(2)}  next=${stampText(x.nextAt)}`)
    return
  }

  if (sub === 'dream') {
    if (has('--run')) {
      const r = dream.run({ dryRun: has('--dry') })
      console.log(JSON.stringify(r, null, 1))
      return
    }
    const day = flagVal('--day') || dayName()
    const d = dream.get?.(day)
    if (!d) { console.log(`（${day} 还没有梦境；用 --run 生成）`); return }
    console.log(typeof d === 'string' ? d : JSON.stringify(d, null, 1))
    return
  }

  if (sub === 'nightly') {
    if (has('--status') || (!has('--run') && !has('--catch-up'))) {
      console.log(JSON.stringify(nightly.status(), null, 1))
      return
    }
    if (has('--catch-up')) {
      console.log(JSON.stringify(nightly.catchUp({ now: Date.now() }), null, 1))
      return
    }
    const r = nightly.run({ dryRun: has('--dry') })
    console.log(JSON.stringify(r, null, 1))
    return
  }

  if (sub === 'tick') {
    console.log(JSON.stringify(brain.tick(), null, 1))
    return
  }

  if (sub === 'working') {
    const chat = has('--chat') ? argv[argv.indexOf('--chat') + 1] : 'qq:cli'
    console.log(working.render(chat) || '（空）')
    return
  }

  console.log(`不认识的子命令：${sub}`)
  console.log('可用：doctor / livecheck / stats / recall / story / journal / lexicon / kag / review / dream / nightly / consolidate / intents / facts / migrate / backfill / wechat-tail / eval / self / emit / tick / working')
  process.exit(1)
}

export default { run }