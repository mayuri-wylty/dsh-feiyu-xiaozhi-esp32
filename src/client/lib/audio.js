// WebAudio 深海水声合成 + 浏览器原生语音播报（含实时 RMS 口型包络）+ 麦克风 16k PCM WAV 录制

const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880, 1046.5]

function audioCtor() {
  if (typeof AudioContext !== 'undefined') return AudioContext
  if (typeof window !== 'undefined' && window.webkitAudioContext) return window.webkitAudioContext
  return null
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
      try { c.resume() } catch {}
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
  const guard = (fn) => () => { try { const c = ready(); if (c) fn(c) } catch {} }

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
      if (ctx && typeof ctx.close === 'function') { try { ctx.close() } catch {} }
      ctx = null; master = null
    },
  }
}

// ── 浏览器原生语音播放器（带实时 RMS 振幅包络回调，驱动大肥鱼真实嘴型开合）─────
export function createVoicePlayer() {
  let ctx = null
  let currentSrc = null
  let raf = 0

  const stop = (onLevel, onEnd) => {
    if (raf && typeof cancelAnimationFrame === 'function') {
      try { cancelAnimationFrame(raf) } catch {}
    }
    raf = 0
    if (currentSrc) {
      try { currentSrc.stop() } catch {}
      try { currentSrc.disconnect() } catch {}
      currentSrc = null
    }
    if (onLevel) onLevel(0)
    if (onEnd) onEnd()
  }

  return {
    supported: () => audioCtor() !== null,
    async playWav(arrayBuffer, { onLevel, onStart, onEnd } = {}) {
      stop(onLevel)
      const C = audioCtor()
      if (!C) throw new Error('当前环境不支持 WebAudio')
      if (!ctx) ctx = new C()
      if (ctx.state === 'suspended') await ctx.resume()
      const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0))
      const src = ctx.createBufferSource()
      src.buffer = decoded
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      src.connect(analyser)
      analyser.connect(ctx.destination)
      currentSrc = src
      const buf = new Uint8Array(analyser.fftSize)
      if (onStart) onStart()

      const tick = () => {
        if (currentSrc !== src) return
        analyser.getByteTimeDomainData(buf)
        let sum = 0
        for (let i = 0; i < buf.length; i++) {
          const v = (buf[i] - 128) / 128
          sum += v * v
        }
        const rms = Math.min(1, Math.sqrt(sum / buf.length) * 4.2)
        if (onLevel) onLevel(rms)
        if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(tick)
      }
      if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(tick)

      return new Promise((resolve) => {
        src.onended = () => {
          if (currentSrc === src) {
            currentSrc = null
            if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
            raf = 0
            if (onLevel) onLevel(0)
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
      if (ctx && typeof ctx.close === 'function') { try { ctx.close() } catch {} }
      ctx = null
    },
  }
}

// ── 浏览器端 16kHz PCM16 WAV 麦克风录制（零依赖，直对接 POST /api/voice/listen）──
function encodeWav16(samples, sampleRate) {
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

  return {
    supported: () => typeof navigator !== 'undefined' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && audioCtor() !== null,
    isRecording: () => active,
    async start() {
      if (active) return
      const C = audioCtor()
      if (!C || !navigator?.mediaDevices?.getUserMedia) throw new Error('当前环境不支持麦克风录音')
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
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
    },
    async stop() {
      if (!active) return null
      active = false
      try { proc && proc.disconnect() } catch {}
      try { stream && stream.getTracks().forEach((t) => t.stop()) } catch {}
      try { ctx && ctx.close() } catch {}
      proc = null; stream = null; ctx = null
      let total = 0
      for (const c of chunks) total += c.length
      const merged = new Float32Array(total)
      let off = 0
      for (const c of chunks) { merged.set(c, off); off += c.length }
      chunks = []
      return encodeWav16(merged, rate)
    },
  }
}
