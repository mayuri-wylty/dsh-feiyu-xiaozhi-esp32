// 脑心跳（tools/brain/runner.mjs）回归测试
//
// 要防的回归：
//   ① 闹钟投递失败被记成"已送达"（平台开关关着时 QQ 通道回 {ok:false, reason}）
//      —— 主人以为被提醒了，其实一条都没发出去
//   ② 心跳的四个部分（inbox / 闹钟 / 夜间任务 / 任务队列）任何一个抛错拖垮另外三个
//   ③ 任务队列认领了却不执行、执行了却不回写
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-runner-'))
const CONFIG = path.join(tmp, 'feiyu.config.json')
process.env.FEIIYU_UNUSED = '1'
process.env.FEIYU_DATA_DIR = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp
process.env.DSH_HOME = path.join(tmp, '.dsh')
process.env.FEIYU_CONFIG = CONFIG

let bad = 0
const ok = (name, pass, detail = '') => {
  if (!pass) bad++
  console.log(`${pass ? '  ✓' : '  ✗'} ${name}${detail ? ' —— ' + detail : ''}`)
}

const alarms = await import('../tools/brain/alarms.mjs')
const taskqueue = await import('../tools/brain/taskqueue.mjs')
const paths = await import('../tools/brain/paths.mjs')
const { readJsonl } = await import('../tools/brain/json.mjs')
const { createBrainRunner } = await import('../tools/brain/runner.mjs')

const MIN = 60_000
const now = Date.now()
const fires = () => readJsonl(paths.alarmFiresPath())

// ① 平台关着：deliver 回 {ok:false, reason:'platform-off:qq'} → 如实记成没送到
{
  const a = alarms.create({ text: '该吃药了', dueAt: now + 1_000, now })
  ok('闹钟建好了', a.ok === true && Boolean(a.alarm?.id))

  const called = []
  const r = await alarms.catchUpAsync({
    now: now + 2_000,
    deliver: (p) => { called.push(p); return { ok: false, reason: 'platform-off:qq' } },
  })
  ok('deliver 被调用了', called.length === 1, String(called.length))
  ok('返回里 delivered 一行', r.delivered.length === 1)
  ok('该行 delivered=false', r.delivered[0]?.delivered === false)
  ok('该行记下 lastFailReason', r.delivered[0]?.lastFailReason === 'platform-off:qq', String(r.delivered[0]?.lastFailReason))
  const row = fires().find((f) => f.alarmId === a.alarm.id)
  ok('fires 落盘也是 delivered=false', row?.delivered === false)
  ok('fires 落盘带 lastFailReason', row?.lastFailReason === 'platform-off:qq', String(row?.lastFailReason))
  ok('投递失败仍然推进状态（不无限重发）', alarms.list().find((x) => x.id === a.alarm.id)?.state === 'fired')
}

// ② 旧的 deliver 约定还要能用：返回 true / undefined = 送到，false = 没送到
{
  const b = alarms.create({ text: '旧约定 true', dueAt: now + 3_000, now })
  const c = alarms.create({ text: '旧约定 false', dueAt: now + 3_000, now })
  const r = await alarms.catchUpAsync({
    now: now + 4_000,
    deliver: (p) => (p.alarm?.id === b.alarm.id ? true : undefined),
  })
  const rowB = r.delivered.find((x) => x.alarmId === b.alarm.id)
  const rowC = r.delivered.find((x) => x.alarmId === c.alarm.id)
  ok('deliver 返回 true 记成送达', rowB?.delivered === true)
  ok('deliver 返回 undefined 也记成送达（向后兼容）', rowC?.delivered === true)
  ok('送达的行不带 lastFailReason', !rowB?.lastFailReason && !rowC?.lastFailReason)
}

// ③ runner.tick 永不抛：没有 feiyuMjs、没有 deliver、配置也读得到
{
  const runner = createBrainRunner({ log: () => {} })
  const r = await runner.tick().catch((e) => ({ crash: String(e) }))
  ok('tick 不抛', !r.crash, JSON.stringify(r).slice(0, 120))
  ok('tick 返回 ok', r.ok === true)
  runner.stop()
  const r2 = await runner.tick()
  ok('stop 之后 tick 空转', r2.ok === false && r2.reason === 'stopped')
}

// ④ 任务队列：认领 → 执行 → 回写，并作为一条 action 事件进脑
{
  const enq = taskqueue.enqueue({ kind: 'backup', args: ['--days', '1'], note: '夜间备份', now })
  ok('任务入队', enq.ok !== false && Boolean(enq.task?.id || enq.id), JSON.stringify(enq).slice(0, 100))

  const ran = []
  const runner = createBrainRunner({
    log: () => {},
    runCli: async (argv, timeoutMs) => { ran.push({ argv, timeoutMs }); return '{"ok":true,"rows":3}' },
  })
  const r = await runner.pollTasks()
  ok('认领了任务', r.claimed >= 1, String(r.claimed))
  ok('按白名单展开 argv', ran.length === 1 && ran[0].argv.join(' ') === 'backup --days 1', JSON.stringify(ran[0]?.argv))
  const done = taskqueue.history(20).find((t) => t.id === (enq.task?.id || enq.id))
  ok('回写了结果（log 里 ok:true）', Boolean(done) && done.ok === true, JSON.stringify(done).slice(0, 120))
  ok('回写了 stdout 尾巴', /rows/.test(String(done?.result || '')), String(done?.result || '').slice(0, 60))
  runner.stop()
}

// ⑤ 未知 kind 不执行命令，直接判失败（白名单是铁律）
{
  const tq = await import('../tools/brain/taskqueue.mjs')
  const bad1 = tq.enqueue({ kind: 'rm-rf', args: ['/'], now })
  // enqueue 本身可能就拒了；拒不了的话由 argvOf 兜
  const ran = []
  const runner = createBrainRunner({ log: () => {}, runCli: async (argv) => { ran.push(argv); return '' } })
  await runner.pollTasks()
  ok('未知 kind 没有被执行', ran.length === 0, JSON.stringify(ran))
  if (bad1.ok !== false) {
    const row = tq.history(20).find((t) => t.id === bad1.task?.id)
    ok('未知 kind 记为失败', Boolean(row) && row.ok === false, JSON.stringify(row).slice(0, 120))
  }
  runner.stop()
}

// ⑥ 执行器抛错也要回写失败，不能把租约挂死
{
  const enq = taskqueue.enqueue({ kind: 'tts', args: [], note: '念一句', now })
  const runner = createBrainRunner({ log: () => {}, runCli: async () => { throw new Error('合成超时') } })
  await runner.pollTasks()
  const row = taskqueue.history(20).find((t) => t.id === enq.task?.id)
  ok('执行抛错 → 记为失败', Boolean(row) && row.ok === false, JSON.stringify(row).slice(0, 120))
  ok('错误信息落库', /合成超时/.test(String(row?.error || '')), String(row?.error || '').slice(0, 60))
  runner.stop()
}

// ⑦ nodeBin：不回退 process.execPath（Electron 跑不了脚本）；子进程必须有 error 监听
{
  const src = fs.readFileSync(new URL('../tools/brain/runner.mjs', import.meta.url), 'utf8')
  ok('runner 的 nodeBin 不回退 process.execPath', !/opts\.nodeBin\s*\|\|\s*process\.execPath/.test(src))
  ok('spawnChild 在 nodeBin 为空时直接返回 false', /if \(!feiyuMjs \|\| !nodeBin\) return false/.test(src))
  ok('子进程挂了 error 监听', /p\.on\('error'/.test(src))
  const sch = fs.readFileSync(new URL('../lib/scheduler.js', import.meta.url), 'utf8')
  ok('scheduler 只传 NODE_BIN，不回退 process.execPath', !/nodeBin:\s*NODE_BIN\s*\|\|\s*process\.execPath/.test(sch))

  // 行为：没有真 node 时，夜间任务到点也不起子进程（不会留下 nightlyStarting 卡死）
  const logs = []
  const runner = createBrainRunner({ log: (m) => logs.push(String(m)), feiyuMjs: path.join(tmp, 'nope-feiyu.mjs'), nodeBin: '' })
  await runner.tick().catch(() => {})
  ok('nodeBin 为空时不起夜间子进程', !logs.some((m) => m.includes('夜间任务到点 → 起子进程')), logs.join(' | ').slice(0, 120))
  runner.stop()
}

console.log(`\nbrain-runner-test: ${bad ? '✗ ' + bad + ' 项没过' : '✓ 全部通过'}`)
process.exit(bad ? 1 : 0)
