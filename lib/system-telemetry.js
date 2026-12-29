// 本机硬件体征物理环境共鸣采集器（V3 T06）
//
// 基于 Node 原生 os.cpus() 差值与 os.freemem()/os.totalmem() + 当前本地小时段，
// 零外部进程开销输出深海栖境物理情绪：
//   · hotspring : CPU > 70%（算力温泉沸腾中，暖琥珀微光与轻快上升蒸汽泡）
//   · mist      : 内存占用 >= 86% 或外部标记断连（海雾轻浮）
//   · deepnight : 23:00–05:59（深夜静谧幽蓝水母微光）
//   · serene    : 日常平静巡航
import os from 'node:os'

function readCpuTimes() {
  const cpus = os.cpus() || []
  let idle = 0
  let total = 0
  for (const c of cpus) {
    const t = c?.times || {}
    const id = Number(t.idle || 0)
    const sum = Number(t.user || 0) + Number(t.nice || 0) + Number(t.sys || 0) + Number(t.irq || 0) + id
    idle += id
    total += sum
  }
  return { idle, total }
}

let prevCpuSnap = null
try { prevCpuSnap = readCpuTimes() } catch { prevCpuSnap = null }
let cachedTelemetry = { at: 0, value: null }

/**
 * 纯函数推导环境物理情绪（供单测与运行时共用）。
 * @param {{ cpuLoad: number, memRatio: number, hour?: number, offline?: boolean }} input
 */
export function deriveTelemetryMood({ cpuLoad = 0, memRatio = 0, hour = new Date().getHours(), offline = false } = {}) {
  const cpu = Math.max(0, Math.min(1, Number(cpuLoad) || 0))
  const mem = Math.max(0, Math.min(1, Number(memRatio) || 0))
  const h = ((Math.trunc(Number(hour) || 0) % 24) + 24) % 24

  if (cpu > 0.70) {
    return {
      cpuLoad: Math.round(cpu * 1000) / 1000,
      memRatio: Math.round(mem * 1000) / 1000,
      envMood: 'hotspring',
      caption: `算力温泉沸腾中（CPU ${Math.round(cpu * 100)}%）`,
    }
  }
  if (offline || mem >= 0.86) {
    return {
      cpuLoad: Math.round(cpu * 1000) / 1000,
      memRatio: Math.round(mem * 1000) / 1000,
      envMood: 'mist',
      caption: offline ? '深海薄雾 · 信号重连中' : `海平面微涨（内存 ${Math.round(mem * 100)}%）`,
    }
  }
  if (h >= 23 || h < 6) {
    return {
      cpuLoad: Math.round(cpu * 1000) / 1000,
      memRatio: Math.round(mem * 1000) / 1000,
      envMood: 'deepnight',
      caption: '深夜守夜 · 荧光水母巡航',
    }
  }
  return {
    cpuLoad: Math.round(cpu * 1000) / 1000,
    memRatio: Math.round(mem * 1000) / 1000,
    envMood: 'serene',
    caption: '深海静谧巡航',
  }
}

/**
 * 采样本机实时硬件体征（带 3s 轻量节流，零同步阻塞）。
 */
export function sampleSystemTelemetry(now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now) || Date.now()
  if (cachedTelemetry.value && nowMs >= cachedTelemetry.at && (nowMs - cachedTelemetry.at) < 3000) {
    return cachedTelemetry.value
  }

  let cpuLoad = 0
  try {
    const cur = readCpuTimes()
    if (prevCpuSnap && cur.total > prevCpuSnap.total) {
      const dTotal = cur.total - prevCpuSnap.total
      const dIdle = cur.idle - prevCpuSnap.idle
      cpuLoad = Math.max(0, Math.min(1, 1 - dIdle / dTotal))
    }
    prevCpuSnap = cur
  } catch {
    cpuLoad = 0
  }

  let memRatio = 0.5
  try {
    const total = os.totalmem()
    const free = os.freemem()
    if (total > 0) memRatio = Math.max(0, Math.min(1, (total - free) / total))
  } catch {}

  const hour = (now instanceof Date ? now : new Date(nowMs)).getHours()
  const out = deriveTelemetryMood({ cpuLoad, memRatio, hour })
  cachedTelemetry = { at: nowMs, value: out }
  return out
}
