// brain/runner —— 脑的心跳从 QQ 服务里搬出来，交给宿主调度器。
//
// 为什么要搬：这四件事（消费 inbox、补发闹钟、夜间任务、认领任务队列）原来全塞在
// qq-server 的 60 秒定时器里。于是「关掉 QQ 平台开关」= 微信跟读停了、闹钟没人投、
// 夜间任务不跑 —— 可这些跟 QQ 没有关系。平台开关要做到"关哪个就只停哪个"，
// 就必须把不属于 QQ 的部分从 QQ 进程里拿出来。
//
// 归位后：
//   · 心跳由 lib/scheduler.js 的 60 秒 tick 驱动（DSH 活着就跑，与任何平台开关无关）
//   · 闹钟投递是**注入**的 `deliver`：宿主自己判断 QQ 开关，关着就回 {ok:false, reason:'platform-off:qq'}
//     —— 如实记成"没送到"，而不是假装送到了
import { spawn } from 'node:child_process'

import * as brain from './index.mjs'
import * as alarms from './alarms.mjs'
import * as taskqueue from './taskqueue.mjs'
import * as nightly from './nightly.mjs'
import { config } from '../lib/config.mjs'

const NOOP = () => {}

/**
 * @param {object} opts
 * @param {string} [opts.feiyuMjs]  tools/feiyu.mjs 绝对路径（起子进程用）
 * @param {string} [opts.nodeBin]   真 node（DSH 是 Electron，process.execPath 不是 node）
 * @param {(msg:string)=>void} [opts.log]
 * @param {(payload:object)=>Promise<{ok:boolean,reason?:string}|boolean>|{ok:boolean}|boolean} [opts.deliver]
 * @param {(argv:string[])=>Promise<string>} [opts.runCli]  执行任务队列里的命令（默认 spawn feiyu.mjs）
 * @param {()=>number} [opts.now]
 */
export function createBrainRunner(opts = {}) {
  const log = typeof opts.log === 'function' ? opts.log : NOOP
  const now = typeof opts.now === 'function' ? opts.now : Date.now
  const deliver = typeof opts.deliver === 'function' ? opts.deliver : null
  const feiyuMjs = String(opts.feiyuMjs || '')
  // 不回退 process.execPath：DSH 是 Electron，execPath 跑不了脚本；没传真 node 就不起子进程。
  const nodeBin = String(opts.nodeBin || '')
  const runCli = typeof opts.runCli === 'function' ? opts.runCli : defaultRunCli()

  let alarmBusy = false
  let taskBusy = false
  let nightlyStarting = false
  let nightlyCheckedAt = 0
  let stopped = false
  let consolidateStarting = false
  // 10 分钟的"已派发"标记定时器：stop() 时要能全部清掉，不能让它挂着宿主的事件循环。
  const timers = new Set()
  function later(ms, fn) {
    const t = setTimeout(() => { timers.delete(t); fn() }, ms)
    try { t.unref?.() } catch {}
    timers.add(t)
    return t
  }

  function cfg() { try { return config() } catch { return {} } }

  /** 起一个不阻塞的子进程跑 feiyu.mjs（夜间任务 / 巩固），返回是否起成。 */
  function spawnChild(args) {
    if (!feiyuMjs || !nodeBin) return false
    try {
      const p = spawn(nodeBin, [feiyuMjs, ...args],
        { detached: true, stdio: 'ignore', windowsHide: true })
      // 启动失败（ENOENT 等）走 error 事件而不是抛异常；不监听会变成未捕获异常，且 busy 标记要清掉。
      p.on('error', (e) => {
        log('[脑] 子进程出错：' + (e?.message ?? e))
        if (args[1] === 'nightly') nightlyStarting = false
        if (args[1] === 'consolidate') consolidateStarting = false
      })
      p.unref()
      return true
    } catch (e) {
      log('[脑] 子进程启动失败：' + (e?.message ?? e))
      return false
    }
  }

  /** 夜间任务：每 5 分钟才查一次 due（省得每分钟读文件）。 */
  function nightlyTick() {
    if (stopped || nightlyStarting) return
    const t = now()
    if (t - nightlyCheckedAt < 5 * 60_000) return
    nightlyCheckedAt = t
    try {
      const c = cfg()
      if (c.brain?.enabled === false) return
      if (!nightly.due({ now: t }).due) return
      if (!feiyuMjs || !nodeBin) return
      nightlyStarting = true
      log('[脑] 夜间任务到点 → 起子进程')
      if (!spawnChild(['brain', 'nightly', '--catch-up'])) nightlyStarting = false
      else later(10 * 60_000, () => { nightlyStarting = false })
    } catch (e) {
      nightlyStarting = false
      log('[脑] 夜间任务启动失败：' + (e?.message ?? e))
    }
  }

  /** 闹钟：到点/补投/巡更都走这一条；投递结果决定 delivered 真假。 */
  async function alarmTick(t) {
    if (alarmBusy) return null
    alarmBusy = true
    try {
      const r = await alarms.catchUpAsync({ now: t, deliver })
      const n = r.delivered.length + r.patrol.length
      if (n) {
        const failed = [...r.delivered, ...r.patrol].filter((x) => !x.delivered).length
        log(`[脑] ⏰ 闹钟投递 ${r.delivered.length} 条 · 巡更 ${r.patrol.length} 条` + (failed ? `（${failed} 条没送到）` : ''))
      }
      return r
    } catch (e) {
      log('[脑] 闹钟投递失败：' + (e?.message ?? e))
      return null
    } finally { alarmBusy = false }
  }

  /** 任务队列：脑出任务，这里认领并执行；结果回写 task-log 并进脑。 */
  async function pollTasks() {
    if (stopped || taskBusy) return { claimed: 0 }
    const c = cfg()
    if (c.brain?.task?.enabled === false) return { claimed: 0 }
    taskBusy = true
    let claimed = 0
    try {
      const maxN = Math.max(1, Number(c.brain?.task?.maxPerTick) || 1)
      for (let i = 0; i < maxN; i++) {
        const got = taskqueue.claim(`brain-runner:${process.pid}`)
        if (!got.ok) break
        claimed++
        const task = got.task
        const argv = taskqueue.argvOf(task)
        if (!argv) { taskqueue.complete(task.id, { ok: false, error: 'unknown-kind' }); continue }
        log(`[脑] 🧰 认领任务 ${task.id}：${argv.join(' ')}`)
        let out = ''
        let ok = false
        try {
          out = await runCli(argv, Number(task.ttlMs) || 30 * 60_000)
          ok = true
        } catch (e) {
          out = String(e?.message || e)
        }
        taskqueue.complete(task.id, { ok, result: String(out).slice(-1200), error: ok ? '' : String(out).slice(-300) })
        try {
          brain.onEvent({
            proc: 'brain-runner', platform: 'tools', chatId: 'tools', userId: 'self', role: 'assistant',
            text: `[任务 ${task.kind} ${ok ? '做完了' : '没做成'}] ${String(task.note || '').slice(0, 80)}`,
            act: 'action',
          })
        } catch {}
      }
    } catch (e) {
      log('[脑] 任务轮询异常：' + (e?.message ?? e))
    } finally { taskBusy = false }
    return { claimed }
  }

  /**
   * 一拍：消费 inbox + 补做意图 + 闹钟 + 夜间任务派发 + 任务队列。
   * **永不抛**（调度器 60 秒一次，一次异常不能让后面的 tick 全停）。
   */
  async function tick() {
    if (stopped) return { ok: false, reason: 'stopped' }
    const t = now()
    let bt = null
    try { bt = brain.tick(t) } catch (e) { log('[脑] 心跳异常：' + (e?.message ?? e)) }
    if (bt?.catchUp?.missed?.length) log(`[脑] 🧠 有 ${bt.catchUp.missed.length} 件答应过的事彻底错过了（转 missed）`)
    if (bt?.catchUp?.doing?.length) log(`[脑] 🧠 补做 ${bt.catchUp.doing.length} 件欠着的事：${bt.catchUp.doing.map((x) => x.object).join('，')}`)

    // 夜间任务关着、但脑说该巩固了 → 单独巩固一次（夜间任务开着时由它自己按 order 跑）
    try {
      const c = cfg()
      const nightlyOn = c.brain?.nightly?.enabled !== false
      if (!nightlyOn && bt?.shouldConsolidate && !consolidateStarting && nodeBin) {
        consolidateStarting = true
        log('[脑] 🧠 该巩固了 → 起子进程（不阻塞聊天）')
        if (!spawnChild(['brain', 'consolidate'])) consolidateStarting = false
        else later(10 * 60_000, () => { consolidateStarting = false })
      }
    } catch {}

    await alarmTick(t)
    try { nightlyTick() } catch (e) { log('[脑] 夜间检查异常：' + (e?.message ?? e)) }
    await pollTasks()
    return { ok: true, brain: bt }
  }

  function stop() {
    stopped = true
    for (const t of timers) { try { clearTimeout(t) } catch {} }
    timers.clear()
  }

  return { tick, pollTasks, alarmTick, nightlyTick, stop }
}

/** 默认执行器：spawn 真 node 跑 tools/feiyu.mjs，拿 stdout。 */
function defaultRunCli() {
  return async function run() {
    throw new Error('未注入 runCli：任务队列无法执行')
  }
}

/**
 * 造一个基于 child_process 的 runCli（宿主要传 feiyuMjs 与 nodeBin）。
 * 单独导出，方便测试注入假实现。
 */
export function makeRunCli({ nodeBin, feiyuMjs, timeoutDefault = 30 * 60_000 }) {
  return async function runCli(argv, timeoutMs = timeoutDefault) {
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const exec = promisify(execFile)
    try {
      const { stdout } = await exec(nodeBin, [feiyuMjs, ...argv], {
        encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 32 * 1024 * 1024,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      })
      return String(stdout || '')
    } catch (e) {
      const out = String(e?.stdout || '')
      if (out.includes('{')) return out
      throw e
    }
  }
}
