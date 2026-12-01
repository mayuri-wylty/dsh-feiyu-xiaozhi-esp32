// ESP32 通道 · 管线公共件（T20-T22）
//
// 三个管线（echo / asr / qa）共用的底层工具，全部无全局状态、每会话一份：
//   · createPrerollBuffer   固定容量环形预滚缓冲（VAD 只给时间点，音频要自己留）
//   · createDownlinkFramer  重采样 → 1440 点切帧 → 按帧时长节流 → Opus 编码 → ctx.sendBinary
//   · createSerialQueue     串行 async 队列（保证音频帧/句子不并发打乱顺序）
//   · createTurnController  每轮 AbortController，转发会话轮次 signal
//
// 契约见 lib/esp32/contracts.js（AUDIO / Esp32SessionContext / Esp32SessionPipeline）。

import { AUDIO } from '../contracts.js'
import { OpusDownlinkEncoder } from '../audio/opus.js'
import { resamplePcm } from '../audio/resample.js'

export const UPLINK_RATE = AUDIO.uplink.sampleRate
export const DOWNLINK_RATE = AUDIO.downlink.sampleRate
export const DOWNLINK_FRAME_SAMPLES = AUDIO.downlink.samplesPerFrame

export const messageOf = (error) =>
  error && typeof error.message === 'string' ? error.message : String(error ?? '')

export function isAbortError(error) {
  return error?.name === 'AbortError' || error?.code === 'ABORT_ERR'
}

export const msToSamples = (ms, sampleRate) =>
  Math.round(((Number(ms) || 0) * sampleRate) / 1000)

export const samplesToMs = (samples, sampleRate) => (samples * 1000) / sampleRate

/**
 * 固定容量环形 PCM 缓冲。
 *
 * VAD 只报告 speech_start / speech_end 的时间点，不保存音频；管线必须自己留一段
 * 预滚音频，才能在 speech_end 时按 atMs 裁出完整语音。容量固定（默认 maxSpeechMs
 * + 余量），写满后覆盖最旧样本，内存有界。
 *
 * 绝对样本序号从 0 开始单调递增；`slice(start, end)` 用绝对序号取区间，
 * 超出保留窗口的部分自动裁剪。
 *
 * @param {{sampleRate?: number, capacityMs?: number}} [options]
 */
export function createPrerollBuffer({ sampleRate = UPLINK_RATE, capacityMs = 32_000 } = {}) {
  const rate = Number(sampleRate)
  const capacity = Math.max(1, Math.ceil((rate * Math.max(1, Number(capacityMs) || 1)) / 1000))
  const buf = new Int16Array(capacity)
  let write = 0 // 下一个写入位置（= total % capacity）
  let total = 0 // 累计写入样本数

  return {
    get capacity() {
      return capacity
    },
    get totalSamples() {
      return total
    },
    /** 当前保留窗口的起始绝对序号。 */
    get oldestSample() {
      return Math.max(0, total - capacity)
    },
    push(pcm) {
      if (!(pcm instanceof Int16Array) || pcm.length === 0) return
      for (let i = 0; i < pcm.length; i++) {
        buf[write] = pcm[i]
        write = (write + 1) % capacity
        total += 1
      }
    },
    /**
     * 取绝对序号区间 [startSample, endSample) 的 PCM 副本。
     * 区间被裁剪到当前保留窗口内；空区间返回空数组。
     */
    slice(startSample, endSample) {
      const oldest = Math.max(0, total - capacity)
      const s = Math.max(Math.floor(startSample), oldest)
      const e = Math.min(Math.floor(endSample), total)
      if (!(e > s)) return new Int16Array(0)
      const out = new Int16Array(e - s)
      for (let a = s; a < e; a++) out[a - s] = buf[a % capacity]
      return out
    },
    clear() {
      write = 0
      total = 0
      buf.fill(0)
    },
  }
}

/**
 * 下行组帧器：任意采样率/长度的 PCM → 24k/1440 点 Opus 帧 → ctx.sendBinary。
 *
 * 跨调用保留不足一帧的残余样本（重采样器输出长度可能不是 1440 的整数倍，
 * TTS 的 chunk 边界也任意）。`flush()` 把残余补零成完整帧下发，避免丢尾音。
 *
 * 下发按 Opus 帧时长节流（frameSamples / sampleRate，通常 60ms）：固件解码队列只有
 * 约 20 包（约 1.2 秒），TTS 合成比实时快，若一口气发完会丢包断音。切好的帧先进
 * 发送队列，用单个 setTimeout 按时钟逐帧发送，最多领先播放进度 leadFrames 帧；
 * 队列超过 maxQueuedFrames 时 `ready()` 不 resolve，调用方据此反压 TTS 消费。
 * sendBinary 返回 false（socket 关闭/写失败）时清空队列，避免无界增长。
 *
 * @param {{
 *   ctx: import('../contracts.js').Esp32SessionContext,
 *   encoder?: {encode: Function, close?: Function},
 *   frameSamples?: number,
 *   sampleRate?: number,
 *   leadFrames?: number,
 *   maxQueuedFrames?: number,
 *   logger?: object,
 * }} options
 */
export function createDownlinkFramer({
  ctx,
  encoder,
  frameSamples = DOWNLINK_FRAME_SAMPLES,
  sampleRate = DOWNLINK_RATE,
  leadFrames = 2,
  maxQueuedFrames = 10,
  logger,
} = {}) {
  if (!ctx || typeof ctx.sendBinary !== 'function') {
    throw new TypeError('createDownlinkFramer: 需要带 sendBinary 的 ctx')
  }
  const enc = encoder ?? new OpusDownlinkEncoder()
  const ownsEncoder = !encoder
  const frameSize = Math.max(1, Math.floor(frameSamples))
  let pending = new Int16Array(0)
  let sentFrames = 0
  let closed = false

  function append(pcm) {
    if (pcm.length === 0) return
    const next = new Int16Array(pending.length + pcm.length)
    next.set(pending, 0)
    next.set(pcm, pending.length)
    pending = next
  }

  const frameMs = (frameSize * 1000) / Math.max(1, Number(sampleRate) || DOWNLINK_RATE)
  const lead = Math.max(1, Math.floor(leadFrames) || 1)
  const queue = [] // 已切好、等待节流发送的 PCM 帧
  let timer = null
  let baseAt = 0 // 当前连续播放段的时间基准
  let slot = 0 // 本段已发送帧数；第 n 帧（从 0 计）应在 baseAt + (n - lead + 1) * frameMs 之后发，即开头连发 lead 帧
  let waiters = [] // ready()/drained() 的等待者

  const clock = () => performance.now()

  function settle() {
    if (waiters.length === 0) return
    const rest = []
    for (const w of waiters) {
      if (closed || queue.length <= w.limit) w.resolve()
      else rest.push(w)
    }
    waiters = rest
  }

  function stopTimer() {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  function clearQueue() {
    queue.length = 0
    stopTimer()
    settle()
  }

  /** @returns {'sent' | 'skip' | 'fail'} skip=编码失败丢帧；fail=发送被拒（需停发） */
  function emit(frame) {
    if (closed) return 'fail'
    let packet
    try {
      packet = enc.encode(frame)
    } catch (error) {
      logger?.warn?.('下行 Opus 编码失败，丢弃该帧', { error: messageOf(error) })
      return 'skip'
    }
    const ok = ctx.sendBinary(packet)
    if (!ok) return 'fail'
    sentFrames += 1
    return 'sent'
  }

  /** 发出所有到点的帧；未到点则挂一个 timer 等下一帧，不阻塞事件循环。 */
  function pump() {
    if (closed) return
    while (queue.length > 0) {
      const dueIn = baseAt + (slot - lead + 1) * frameMs - clock()
      if (dueIn > 1) {
        if (timer === null) {
          timer = setTimeout(() => {
            timer = null
            pump()
          }, Math.ceil(dueIn))
        }
        settle()
        return
      }
      const result = emit(queue.shift())
      if (result === 'sent') slot += 1
      else if (result === 'fail') {
        // socket 已关闭/写失败：停发并清队列，残余样本也不再积压
        pending = new Int16Array(0)
        clearQueue()
        return
      }
    }
    stopTimer()
    settle()
  }

  function enqueue(frame) {
    if (queue.length === 0 && timer === null) {
      // 队列空且设备端已播完（或首帧）：重新对齐时间基准，让前 lead 帧立即发出
      const t = clock()
      if (t > baseAt + slot * frameMs) {
        baseAt = t
        slot = 0
      }
    }
    queue.push(frame)
  }

  function drain() {
    while (pending.length >= frameSize) {
      // 拷贝出来：pending 之后可能被 append 重新分配，但 subarray 视图仍指向旧缓冲
      enqueue(pending.slice(0, frameSize))
      pending = pending.subarray(frameSize)
    }
    pump()
  }

  function waitUntil(limit) {
    if (closed || queue.length <= limit) return Promise.resolve()
    return new Promise((resolve) => {
      waiters.push({ limit, resolve })
    })
  }

  return {
    /**
     * 追加一块 PCM。fromRate 与目标采样率不同时先做多相 FIR 重采样。
     * @returns {number} 本次重采样后的样本数
     */
    push(pcm, fromRate = sampleRate) {
      if (closed || !(pcm instanceof Int16Array) || pcm.length === 0) return 0
      const rate = Number(fromRate) || sampleRate
      const resampled = rate === sampleRate ? pcm : resamplePcm(pcm, rate, sampleRate)
      append(resampled)
      drain()
      return resampled.length
    },
    /** 把残余样本补零成完整帧下发（pad=false 时直接丢弃）。 */
    flush({ pad = true } = {}) {
      if (closed || pending.length === 0) return 0
      if (!pad) {
        pending = new Int16Array(0)
        return 0
      }
      const frame = new Int16Array(frameSize)
      frame.set(pending)
      pending = new Int16Array(0)
      enqueue(frame)
      pump()
      return 1
    },
    /** 丢弃残余样本与未发队列（打断/新轮次）。 */
    reset() {
      pending = new Int16Array(0)
      clearQueue()
    },
    /** 发送队列不超过 maxQueuedFrames 时 resolve；TTS 消费方据此反压。reset/close 也会 resolve。 */
    ready() {
      return waitUntil(maxQueuedFrames)
    },
    /** 队列里的帧全部发给 socket 后 resolve（用于 tts stop 排在尾音之后）。reset/close 也会 resolve。 */
    drained() {
      return waitUntil(0)
    },
    close() {
      if (closed) return
      closed = true
      pending = new Int16Array(0)
      clearQueue()
      if (ownsEncoder) {
        try {
          enc.close?.()
        } catch { /* 释放失败不影响会话 */ }
      }
    },
    get pendingSamples() {
      return pending.length
    },
    get queuedFrames() {
      return queue.length
    },
    get sentFrames() {
      return sentFrames
    },
  }
}

/**
 * 串行 async 队列：同一时刻只跑一个任务，按入队顺序执行。
 * 任务抛错只影响该任务的返回 promise，不阻塞后续任务。
 */
export function createSerialQueue() {
  let tail = Promise.resolve()
  let pending = 0
  return {
    enqueue(fn) {
      pending += 1
      const run = tail.then(() => fn())
      tail = run.then(
        () => {
          pending -= 1
        },
        () => {
          pending -= 1
        },
      )
      return run
    },
    get pending() {
      return pending
    },
    async drain() {
      await tail
    },
  }
}

/**
 * 每轮一个 AbortController，并把会话轮次 signal 的 abort 转发进来。
 * 这样管线既能响应设备 abort，也能在 onClose / 新轮次时主动取消在途任务。
 */
export function createTurnController() {
  let controller = null
  let detach = null

  function release() {
    if (detach) {
      try {
        detach()
      } catch { /* 忽略 */ }
      detach = null
    }
  }

  return {
    /** 开始新一轮；externalSignal 为会话轮次 signal（可为 null）。 */
    begin(externalSignal) {
      this.end('superseded')
      controller = new AbortController()
      if (externalSignal) {
        if (externalSignal.aborted) {
          controller.abort(externalSignal.reason)
        } else {
          const onAbort = () => controller?.abort(externalSignal.reason)
          externalSignal.addEventListener('abort', onAbort, { once: true })
          detach = () => externalSignal.removeEventListener('abort', onAbort)
        }
      }
      return controller.signal
    },
    /** 结束当前轮次（幂等）。 */
    end(reason = 'turn_end') {
      release()
      if (controller && !controller.signal.aborted) {
        try {
          controller.abort(reason)
        } catch { /* 忽略 */ }
      }
      controller = null
    },
    get signal() {
      return controller?.signal ?? null
    },
    get aborted() {
      return controller ? controller.signal.aborted : true
    },
  }
}
