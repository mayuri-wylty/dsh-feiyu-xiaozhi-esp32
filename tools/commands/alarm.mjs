// alarm —— L8 闹钟的命令行入口。
//
//   node feiyu.mjs alarm list [--state pending|fired|acked|missed]
//   node feiyu.mjs alarm add "睡前把水杯拿进来" --at "19:30"
//   node feiyu.mjs alarm add "看《可塑性记忆》第2集" --at 2026-11-27T20:00 --verify ledger
//   node feiyu.mjs alarm ack <id> [--evidence "确实做了"]
//   node feiyu.mjs alarm check          # 唤醒补做：到点投一次/睡过头补一次/睡太久巡更
//   node feiyu.mjs alarm patrol         # 单独巡更：未 ack 且已过巡更线的条目 + 欠账
//   node feiyu.mjs alarm stats
//
// 不接网络：投递只打印到终端（deliver 注入的 CLI 版本）。
import * as alarms from '../../core/brain/alarms.mjs'
import { isoOf } from '../../core/brain/clock.mjs'

const FLAGS = new Set(['--at', '--due', '--cue', '--action', '--verify', '--channel', '--evidence', '--state'])

function arg(argv, name) {
  const i = argv.indexOf(name)
  return i >= 0 ? String(argv[i + 1] ?? '') : ''
}

function positionals(argv, from = 1) {
  const out = []
  for (let i = from; i < argv.length; i++) {
    const a = String(argv[i])
    if (a.startsWith('--')) { if (FLAGS.has(a)) i++; continue }
    out.push(a)
  }
  return out
}

function stampOf(ms) {
  const t = Number(ms) || 0
  return t ? isoOf(t) : '-'
}

function consoleDeliver({ kind, alarm, text }) {
  const tag = kind === 'patrol' ? '巡更' : kind === 'catchup' ? '补投' : '到点'
  console.log(`\n[${tag}] ${alarm?.id || ''} ${alarm?.channel || ''}`)
  console.log(text)
  return true
}

export function run(argv = []) {
  const cmd = argv[0] ?? 'list'

  if (cmd === 'add') {
    const text = positionals(argv).join(' ').trim()
    if (!text) { console.error('用法：node feiyu.mjs alarm add "要提醒的事" --at "19:30"'); process.exit(2) }
    const at = arg(argv, '--at') || arg(argv, '--due')
    // 绝对时间（毫秒 / ISO）走 dueAt；其余当自然语言线索交给 clock.parseCue
    let dueAt = 0
    let cue = arg(argv, '--cue') || at
    if (/^\d{12,}$/.test(at)) { dueAt = Number(at); cue = '' }
    else if (/^\d{4}-\d{2}-\d{2}/.test(at)) { dueAt = Date.parse(at); cue = '' }
    const r = alarms.create({
      text,
      dueAt,
      cue,
      action: arg(argv, '--action'),
      verify: arg(argv, '--verify'),
      channel: arg(argv, '--channel'),
    })
    if (!r.ok) { console.error(`✗ 没建成：${r.reason}`); process.exit(r.reason === 'layer-off' ? 0 : 2) }
    console.log(`✓ 记下闹钟 ${r.alarm.id}：${stampOf(r.alarm.dueAt)}（${r.alarm.channel}）${r.alarm.text}`)
    return
  }

  if (cmd === 'ack') {
    const id = positionals(argv)[0]
    if (!id) { console.error('用法：node feiyu.mjs alarm ack <id> [--evidence "…"]'); process.exit(2) }
    const r = alarms.ack(id, { evidence: arg(argv, '--evidence') })
    if (!r.ok) { console.error(`✗ 没找到：${id}`); process.exit(1) }
    console.log(r.action === 'already-acked' ? `· ${id} 早就 ack 过了` : `✓ 已 ack：${id}`)
    return
  }

  if (cmd === 'check') {
    const r = alarms.catchUp({ deliver: consoleDeliver })
    const n = r.delivered.length + r.patrol.length
    if (!n) console.log('（没有到点的闹钟）')
    else console.log(`\n到点 ${r.delivered.filter((x) => x.kind === 'due').length} 条，补投 ${r.delivered.filter((x) => x.kind === 'catchup').length} 条，巡更 ${r.patrol.length} 条`)
    for (const s of r.skipped) console.log(`· 略过 ${s.id}：${s.reason}`)
    return
  }

  if (cmd === 'patrol') {
    const r = alarms.patrol({ deliver: consoleDeliver })
    if (!r.patrol.length) console.log('（没有该巡更的）')
    else console.log(`\n巡更 ${r.patrol.length} 条`)
    return
  }

  if (cmd === 'stats') {
    console.log('闹钟：', JSON.stringify(alarms.stats()))
    return
  }

  // list
  const state = arg(argv, '--state')
  const items = alarms.list({ state })
  if (!items.length) { console.log(state ? `（没有 ${state} 的闹钟）` : '（还没有闹钟）'); return }
  for (const x of items) {
    const marks = x.state === 'acked' ? `（ack ${x.acks?.length || 0} 次）`
      : x.state === 'fired' ? `（${stampOf(x.firedAt)} 投过）`
        : x.state === 'missed' ? `（${stampOf(x.patrolAt)} 巡更过）` : ''
    console.log(`· [${x.state}] ${x.id} ${stampOf(x.dueAt)} ${x.text}${marks}`)
  }
  console.log(`\n共 ${items.length} 条`)
}
