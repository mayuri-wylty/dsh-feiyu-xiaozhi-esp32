import { clientSwallow } from './swallow.js'
// WebAudio 深海水声合成 + 双频带五元音真口型播放器 + 自适应 VAD 全双工打断与叹气声学情绪感知

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5]

function audioCtor() {
  if (typeof AudioContext !== 'undefined') return AudioContext
  if (typeof window !== 'undefined' && window.webkitAudioContext) return window.webkitAudioContext
  return null
}

/**
 * 双频带五元音共振峰口型纯函数解算器（V3 T06）：
 * - 低频带 F1 (250–900Hz) 映射下颌张口度
 * - 中高频带 F2 (900–2800Hz) 映射嘴角展唇度
 * @param {Uint8Array|number[]} freqBins AnalyserNode.getByteFrequencyData 频谱数组
 * @param {number} [sampleRate=24000]
 * @param {number} [rmsLevel=0]
 * @returns {{ level: number, viseme: 'rest'|'a'|'i'|'u'|'e'|'o', f1: number, f2: number }}
 */
export function classifyVisemeFromSpectrum(freqBins, sampleRate = 24000, rmsLevel = 0) {
  const bins = freqBins && freqBins.length ? freqBins : []
  if (!bins.length) {
    return { level: 0, viseme: 'rest', f1: 0, f2: 0 }
  }
  const fftSize = bins.length * 2
  const binHz = Math.max(1, Number(sampleRate || 24000) / fftSize)

  let f1Sum = 0, f1Cnt = 0
  let f2Sum = 0, f2Cnt = 0
  for (let i = 1; i < bins.length; i++) {
    const hz = i * binHz
    const val = Math.max(0, Math.min(255, Number(bins[i]) || 0)) / 255
    if (hz >= 250 && hz <= 900) {
      f1Sum += val
      f1Cnt++
    } else if (hz > 900 && hz <= 2800) {
      f2Sum += val
      f2Cnt++
    }
  }
  const f1 = f1Cnt ? f1Sum / f1Cnt : 0
  const f2 = f2Cnt ? f2Sum / f2Cnt : 0
  const energy = Math.max(Number(rmsLevel) || 0, f1 * 0.85 + f2 * 0.55)

  if (energy < 0.045 || (f1 < 0.05 && f2 < 0.05)) {
    return { level: 0, viseme: 'rest', f1: Math.round(f1 * 1000) / 1000, f2: Math.round(f2 * 1000) / 1000 }
  }

  let viseme = 'e'
  if (f1 >= 0.42 && f2 >= 0.26) {
    viseme = 'a'
  } else if (f2 >= 0.36 && f2 > f1 * 1.18) {
    viseme = 'i'
  } else if (f1 >= 0.38 && f2 < 0.26) {
    viseme = 'o'
  } else if (f1 < 0.38 && f2 < 0.22) {
    viseme = 'u'
  } else {
    viseme = 'e'
  }

  return {
    level: Math.min(1, Math.round(energy * 1000) / 1000),
    viseme,
    f1: Math.round(f1 * 1000) / 1000,
    f2: Math.round(f2 * 1000) / 1000,
  }
}

/**
 * 声学副语言情绪特征提取纯函数（V3 T07）：
 * 识别无词长叹气（sigh_tired）、快语速高能量（rapid_excited）、夜间轻声细语（gentle_low）与常规语调（normal）。
 * @param {Float32Array|number[]} samples 单声道归一化 [-1, 1] 采样
 * @param {number} [sampleRate=16000]
 */
export function classifyUtteranceProsody(samples, sampleRate = 16000) {
  const len = samples ? samples.length : 0
  const sr = Math.max(1000, Number(sampleRate) || 16000)
  const durationMs = Math.round((len / sr) * 1000)
  if (!len || durationMs < 120) {
    return { prosody: 'normal', durationMs, rms: 0, zcr: 0 }
  }

  let sqSum = 0
  let firstSq = 0
  let secondSq = 0
  const half = Math.floor(len / 2)
  let zeroCrossings = 0
  let prev = Number(samples[0]) || 0

  const frameWin = Math.max(160, Math.floor(sr * 0.04))
  let activeBursts = 0
  let inBurst = false

  for (let i = 0; i < len; i++) {
    const s = Number(samples[i]) || 0
    const sq = s * s
    sqSum += sq
    if (i < half) firstSq += sq
    else secondSq += sq
    if ((s >= 0 && prev < 0) || (s < 0 && prev >= 0)) zeroCrossings++
    prev = s
  }

  for (let off = 0; off + frameWin <= len; off += frameWin) {
    let fSq = 0
    for (let j = 0; j < frameWin; j++) {
      const v = Number(samples[off + j]) || 0
      fSq += v * v
    }
    const fRms = Math.sqrt(fSq / frameWin)
    if (fRms > 0.09 && !inBurst) {
      activeBursts++
      inBurst = true
    } else if (fRms < 0.05) {
      inBurst = false
    }
  }

  const rms = Math.sqrt(sqSum / len)
  const firstRms = half > 0 ? Math.sqrt(firstSq / half) : rms
  const secondRms = (len - half) > 0 ? Math.sqrt(secondSq / (len - half)) : rms
  const zcr = zeroCrossings / len
  const burstsPerSec = activeBursts / Math.max(0.2, len / sr)

  // 长叹气：时长 > 900ms，气流摩擦高过零率 + 能量单调衰减，或极低能量慢呼气
  const isBreathDecay = durationMs >= 900 && zcr >= 0.075 && secondRms <= firstRms * 0.88 && rms < 0.16
  const isExhaustedLow = durationMs >= 1050 && rms >= 0.012 && rms <= 0.038 && burstsPerSec <= 2.2
  if (isBreathDecay || isExhaustedLow) {
    return { prosody: 'sigh_tired', durationMs, rms, zcr }
  }
  if (rms >= 0.14 && burstsPerSec >= 3.6) {
    return { prosody: 'rapid_excited', durationMs, rms, zcr }
  }
  if (rms < 0.062) {
    return { prosody: 'gentle_low', durationMs, rms, zcr }
  }
  return { prosody: 'normal', durationMs, rms, zcr }
}

export function createHydroSynth() {
  let ctx = null
  let master = null
  let on = false

  const ensure = () => {
    if (ctx) return ctx
    const C = audioCtor()
    if (!C) return null
    try {
      ctx = new C()
      master = ctx.createGain()
      master.gain.value = 0.08
      master.connect(ctx.destination)
    } catch { ctx = null; master = null }
    return ctx
  }
  const ready = () => {
    if (!on) return null
    const c = ensure()
    if (!c || !master) return null
    if (c.state === 'suspended' && typeof c.resume === 'function') {
      try { c.resume() } catch (_swErr) { clientSwallow('audio:1', _swErr) }
    }
    return c
  }
  const tone = (c, type, f0, f1, dur, peak, delay, dest) => {
    const t = c.currentTime + (delay || 0)
    const osc = c.createOscillator()
    const g = c.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(f0, t)
    if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur)
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + Math.min(0.012, dur * 0.3))
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    osc.connect(g)
    g.connect(dest || master)
    osc.start(t)
    osc.stop(t + dur + 0.04)
  }
  const guard = (fn) => () => { try { const c = ready(); if (c) fn(c) } catch (_swErr) { clientSwallow('audio:2', _swErr) } }

  return {
    supported: () => audioCtor() !== null,
    isEnabled: () => on,
    setEnabled(v) { on = !!v; return on ? !!ready() : false },
    droplet: guard((c) => { tone(c, 'sine', 420, 1180, 0.055, 0.85) }),
    chime(step) {
      const n = Math.floor(Number(step) || 0)
      const f = PENTATONIC[((n % PENTATONIC.length) + PENTATONIC.length) % PENTATONIC.length]
      guard((c) => {
        tone(c, 'triangle', f, f, 0.85, 0.5)
        tone(c, 'sine', f * 2, f * 2, 0.45, 0.16, 0.004)
      })()
    },
    purr: guard((c) => { tone(c, 'triangle', 118, 96, 0.65, 0.45) }),
    pop: guard((c) => { tone(c, 'sine', 300, 880, 0.018, 0.55) }),
    destroy() {
      on = false
      if (ctx && typeof ctx.close === 'function') { try { ctx.close() } catch (_swErr) { clientSwallow('audio:3', _swErr) } }
      ctx = null; master = null
    },
  }
}

// ── 浏览器原生语音播放器（带实时 RMS 振幅 + 30fps 五元音共振峰 viseme 解算）─────
export function createVoicePlayer() {
  let ctx = null
  let currentSrc = null
  let activeHooks = null
  let activeResolve = null
  let raf = 0

  const stop = (onLevel, onEnd, onViseme) => {
    if (raf && typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(raf) } catch (_swErr) { clientSwallow('audio:4', _swErr) }
    }
    raf = 0
    const hooks = activeHooks
    const resFn = activeResolve
    activeHooks = null
    activeResolve = null
    if (currentSrc) {
      try { currentSrc.onended = null } catch (_swErr) { clientSwallow('audio:5', _swErr) }
      try { currentSrc.stop() } catch (_swErr) { clientSwallow('audio:6', _swErr) }
      try { currentSrc.disconnect() } catch (_swErr) { clientSwallow('audio:7', _swErr) }
      currentSrc = null
    }
    const lvCb = onLevel || hooks?.onLevel
    const vsCb = onViseme || hooks?.onViseme
    const endCb = onEnd || hooks?.onEnd
    if (lvCb) lvCb(0)
    if (vsCb) vsCb({ level: 0, viseme: 'rest', f1: 0, f2: 0 })
    if (endCb) endCb()
    if (resFn) resFn()
  }

  return {
    supported: () => audioCtor() !== null,
    isPlaying: () => Boolean(currentSrc),
    async playWav(arrayBuffer, { onLevel, onViseme, onStart, onEnd } = {}) {
      stop()
      const C = audioCtor()
      if (!C) throw new Error('当前环境不支持 WebAudio')
      if (!ctx) ctx = new C()
      if (ctx.state === 'suspended') await ctx.resume()
      const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0))
      const src = ctx.createBufferSource()
      src.buffer = decoded
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 1024
      analyser.smoothingTimeConstant = 0.65
      src.connect(analyser)
      analyser.connect(ctx.destination)
      currentSrc = src
      activeHooks = { onLevel, onViseme, onEnd }

      const timeBuf = new Uint8Array(analyser.fftSize)
      const freqBuf = new Uint8Array(analyser.frequencyBinCount)
      let lastVisemePush = 0
      if (onStart) onStart()

      const tick = () => {
        if (currentSrc !== src) return
        analyser.getByteTimeDomainData(timeBuf)
        let sum = 0
        for (let i = 0; i < timeBuf.length; i++) {
          const v = (timeBuf[i] - 128) / 128
          sum += v * v
        }
        const rms = Math.min(1, Math.sqrt(sum / timeBuf.length) * 4.2)
        if (onLevel) onLevel(rms)
        if (onViseme) {
          const now = Date.now()
          if (now - lastVisemePush >= 32) {
            lastVisemePush = now
            analyser.getByteFrequencyData(freqBuf)
            onViseme(classifyVisemeFromSpectrum(freqBuf, ctx.sampleRate || 24000, rms))
          }
        }
        if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(tick)
      }
      if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(tick)

      return new Promise((resolve) => {
        activeResolve = resolve
        src.onended = () => {
          if (currentSrc === src) {
            currentSrc = null
            activeHooks = null
            activeResolve = null
            if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
            raf = 0
            if (onLevel) onLevel(0)
            if (onViseme) onViseme({ level: 0, viseme: 'rest', f1: 0, f2: 0 })
            if (onEnd) onEnd()
          }
          resolve()
        }
        src.start(0)
      })
    },
    stop: () => stop(),
    destroy() {
      stop()
      if (ctx && typeof ctx.close === 'function') { try { ctx.close() } catch (_swErr) { clientSwallow('audio:8', _swErr) } }
      ctx = null
    },
  }
}

// ── 浏览器端 16kHz PCM16 WAV 编码与降采样 ──────────────────────────────────────
export function downsampleTo16k(samples, inputRate) {
  const sr = Number(inputRate) || 16000
  if (sr === 16000 || !samples?.length) return samples
  const ratio = sr / 16000
  const outLen = Math.max(1, Math.floor(samples.length / ratio))
  const out = new Float32Array(outLen)
  for (let i = 0; i < outLen; i++) {
    const srcIdx = Math.min(samples.length - 1, Math.floor(i * ratio))
    out[i] = samples[srcIdx]
  }
  return out
}

export function encodeWav16(samples, sampleRate) {
  const len = samples.length
  const buf = new ArrayBuffer(44 + len * 2)
  const view = new DataView(buf)
  const w = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)) }
  w(0, 'RIFF')
  view.setUint32(4, 36 + len * 2, true)
  w(8, 'WAVE')
  w(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  w(36, 'data')
  view.setUint32(40, len * 2, true)
  for (let i = 0; i < len; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return new Uint8Array(buf)
}

export function createMicRecorder() {
  let stream = null
  let ctx = null
  let proc = null
  let chunks = []
  let rate = 16000
  let active = false
  let abortedStart = false

  return {
    supported: () => typeof navigator !== 'undefined' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && audioCtor() !== null,
    isRecording: () => active,
    async start() {
      if (active) return
      abortedStart = false
      const C = audioCtor()
      if (!C || !navigator?.mediaDevices?.getUserMedia) throw new Error('当前环境不支持麦克风录音')
      const gotStream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
      if (abortedStart) {
        try { gotStream.getTracks().forEach((t) => t.stop()) } catch (_swErr) { clientSwallow('audio:9', _swErr) }
        return
      }
      stream = gotStream
      try {
        ctx = new C()
        rate = ctx.sampleRate || 48000
        const src = ctx.createMediaStreamSource(stream)
        proc = ctx.createScriptProcessor(4096, 1, 1)
        chunks = []
        proc.onaudioprocess = (ev) => {
          if (!active) return
          const ch = ev.inputBuffer.getChannelData(0)
          chunks.push(new Float32Array(ch))
        }
        src.connect(proc)
        proc.connect(ctx.destination)
        active = true
      } catch (e) {
        try { stream.getTracks().forEach((t) => t.stop()) } catch (_swErr) { clientSwallow('audio:10', _swErr) }
        try { ctx && ctx.close() } catch (_swErr) { clientSwallow('audio:11', _swErr) }
        stream = null; ctx = null; proc = null
        throw e
      }
    },
    async stop() {
      abortedStart = true
      if (!active) return null
      active = false
      try { proc && proc.disconnect() } catch (_swErr) { clientSwallow('audio:12', _swErr) }
      try { stream && stream.getTracks().forEach((t) => t.stop()) } catch (_swErr) { clientSwallow('audio:13', _swErr) }
      try { ctx && ctx.close() } catch (_swErr) { clientSwallow('audio:14', _swErr) }
      proc = null; stream = null; ctx = null
      let total = 0
      for (const c of chunks) total += c.length
      const merged = new Float32Array(total)
      let off = 0
      for (const c of chunks) { merged.set(c, off); off += c.length }
      chunks = []
      const pcm16k = downsampleTo16k(merged, rate)
      const prosodyInfo = classifyUtteranceProsody(pcm16k, 16000)
      const wav = encodeWav16(pcm16k, 16000)
      wav.prosody = prosodyInfo.prosody
      wav.durationMs = prosodyInfo.durationMs
      return wav
    },
  }
}

/**
 * 桌面端免按键自适应 VAD 全双工语聊会话（V3 T07）：
 * - 前 400ms 动态校准环境底噪门限
 * - 连续 >120ms 人声立即触发 onSpeechStart()（驱动 Barge-in 秒停 TTS 播报）
 * - 尾静音达 680ms 自动封装 16kHz WAV 并携带声学副语言 prosody 特征回调
 */
export function createDuplexVoiceSession({
  onSpeechStart,
  onUtteranceWav,
  onLevel,
  isOutputPlaying,
  silenceMs = 680,
  minSpeechMs = 280,
  maxSpeechMs = 25_000,
} = {}) {
  let stream = null
  let ctx = null
  let proc = null
  let running = false
  let abortedStart = false

  let calibMs = 0
  let calibSum = 0
  let calibFrames = 0
  let noiseFloor = 0.012

  let speaking = false
  let aboveMs = 0
  let silentMs = 0
  let speechMs = 0
  let preRoll = []
  let speechChunks = []

  const flushUtterance = (rate) => {
    if (speechMs >= minSpeechMs && speechChunks.length > 0) {
      let total = 0
      for (const c of speechChunks) total += c.length
      const merged = new Float32Array(total)
      let off = 0
      for (const c of speechChunks) { merged.set(c, off); off += c.length }
      const pcm16k = downsampleTo16k(merged, rate)
      const prosodyInfo = classifyUtteranceProsody(pcm16k, 16000)
      const wav = encodeWav16(pcm16k, 16000)
      onUtteranceWav?.({
        wav,
        prosody: prosodyInfo.prosody,
        durationMs: prosodyInfo.durationMs,
        stats: prosodyInfo,
      })
    }
    speaking = false
    aboveMs = 0
    silentMs = 0
    speechMs = 0
    speechChunks = []
  }

  return {
    supported: () => typeof navigator !== 'undefined' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && audioCtor() !== null,
    isRunning: () => running,
    async start() {
      if (running) return
      abortedStart = false
      const C = audioCtor()
      if (!C || !navigator?.mediaDevices?.getUserMedia) throw new Error('当前环境不支持全双工麦克风')
      const gotStream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      if (abortedStart) {
        try { gotStream.getTracks().forEach((t) => t.stop()) } catch (_swErr) { clientSwallow('audio:15', _swErr) }
        return
      }
      stream = gotStream
      try {
        ctx = new C()
        const rate = ctx.sampleRate || 48000
        const src = ctx.createMediaStreamSource(stream)
        proc = ctx.createScriptProcessor(2048, 1, 1)

        calibMs = 0; calibSum = 0; calibFrames = 0; noiseFloor = 0.012
        speaking = false; aboveMs = 0; silentMs = 0; speechMs = 0
        preRoll = []; speechChunks = []
        running = true

        proc.onaudioprocess = (ev) => {
          if (!running) return
          const ch = ev.inputBuffer.getChannelData(0)
          const frame = new Float32Array(ch)
          const frameMs = (frame.length / rate) * 1000
          let sq = 0
          for (let i = 0; i < frame.length; i++) sq += frame[i] * frame[i]
          const rms = Math.sqrt(sq / Math.max(1, frame.length))
          onLevel?.(Math.min(1, rms * 5))

          if (calibMs < 400) {
            calibMs += frameMs
            calibSum += rms
            calibFrames++
            noiseFloor = Math.max(0.008, Math.min(0.05, calibSum / calibFrames))
            preRoll.push(frame)
            if (preRoll.length > 4) preRoll.shift()
            return
          }

          const baseThreshold = Math.max(0.018, noiseFloor * 2.35)
          const playingOut = typeof isOutputPlaying === 'function' ? Boolean(isOutputPlaying()) : false
          const threshold = playingOut ? baseThreshold * 2.2 : baseThreshold
          if (rms >= threshold) {
            silentMs = 0
            aboveMs += frameMs
            if (!speaking) {
              preRoll.push(frame)
              if (preRoll.length > 5) preRoll.shift()
              if (aboveMs >= 120) {
                speaking = true
                speechChunks = preRoll.slice()
                preRoll = []
                speechMs = aboveMs
                onSpeechStart?.()
              }
            } else {
              speechChunks.push(frame)
              speechMs += frameMs
              if (speechMs >= maxSpeechMs) flushUtterance(rate)
            }
          } else if (speaking) {
            speechChunks.push(frame)
            silentMs += frameMs
            speechMs += frameMs
            if (silentMs >= silenceMs || speechMs >= maxSpeechMs) {
              flushUtterance(rate)
            }
          } else {
            aboveMs = Math.max(0, aboveMs - frameMs * 0.5)
            preRoll.push(frame)
            if (preRoll.length > 4) preRoll.shift()
            noiseFloor = noiseFloor * 0.992 + rms * 0.008
          }
        }

        src.connect(proc)
        proc.connect(ctx.destination)
      } catch (e) {
        try { stream.getTracks().forEach((t) => t.stop()) } catch (_swErr) { clientSwallow('audio:16', _swErr) }
        try { ctx && ctx.close() } catch (_swErr) { clientSwallow('audio:17', _swErr) }
        stream = null; ctx = null; proc = null; running = false
        throw e
      }
    },
    stop() {
      abortedStart = true
      if (!running) return
      running = false
      try { proc && proc.disconnect() } catch (_swErr) { clientSwallow('audio:18', _swErr) }
      try { stream && stream.getTracks().forEach((t) => t.stop()) } catch (_swErr) { clientSwallow('audio:19', _swErr) }
      try { ctx && ctx.close() } catch (_swErr) { clientSwallow('audio:20', _swErr) }
      proc = null; stream = null; ctx = null
      speaking = false; speechChunks = []; preRoll = []
    },
  }
}
