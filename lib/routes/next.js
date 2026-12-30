// 全栈升维路由（4 条新路由，挂在既有 39 条之后，保持 100% 向前兼容与 fail-closed 回环鉴权）：
//   1. GET  /dsh-feiyu/api/settings/bootstrap  单请求聚合设置首屏（11 请求 → 1 请求）
//   2. POST /dsh-feiyu/api/voice/speak         浏览器原生语音直听/开口播报（复用现成 TTS 管线，输出 WAV）
//   3. POST /dsh-feiyu/api/voice/listen        浏览器麦克风语音识别（复用现成 ASR 管线，接收 16k/任意 PCM WAV）
//   4. GET  /dsh-feiyu/api/avatar/live2d       本机已授权 Live2D 缓存资产只读桥（严格白名单、零路径穿越、零入库）
import fs from 'node:fs'
import { swallow } from '../../core/infra/swallow.js'
import os from 'node:os'
import path from 'node:path'
import { dataPath, homePath } from '../../core/lib/paths.mjs'
import { maskSecrets, normalizeGuardMode, resolveVoiceModelsDir, E_CONFIG_CORRUPT } from '../config-store.js'
import { listPacks } from '../esp32/avatar-store.js'
import { buildProvidersView } from '../esp32/providers/http.js'
import { createTtsProviderFromConfig } from '../esp32/tts/fallback.js'
import { createAsrProviderFromConfig } from '../esp32/asr/fallback.js'
import { parsePcmWav, downmixToMono, writePcmWav } from '../esp32/audio/wav.js'
import { resamplePcm } from '../esp32/audio/resample.js'
import { sanitizeError as sanitizeEsp32Error } from '../esp32/host.js'
import { sanitizeForTts } from '../../core/lib/tts.mjs'
import { resolveEffectiveLlm, sanitizeEffectiveLlm } from '../host-llm-discovery.js'

const LIVE2D_MIME = Object.freeze({
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.moc3': 'application/octet-stream',
  '.moc': 'application/octet-stream',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.wasm': 'application/wasm',
})

const LIVE2D_ALLOWED_ROOTS = Object.freeze(['vendor', 'models'])
const MAX_AUDIO_BYTES = 4 * 1024 * 1024

function readJsonSafe(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) } catch { return fallback }
}

function readRawBody(req, limit = MAX_AUDIO_BYTES) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      const buf = Buffer.isBuffer(c) ? c : Buffer.from(c)
      size += buf.length
      if (size > limit) { reject(new Error('audio body too large')); req.destroy(); return }
      chunks.push(buf)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function concatInt16(chunks) {
  let total = 0
  for (const c of chunks) total += c.length
  const out = new Int16Array(total)
  let off = 0
  for (const c of chunks) { out.set(c, off); off += c.length }
  return out
}

function discoverLive2dManifest(cacheRoot) {
  const result = { ready: false, cubismCore: '', pixi: '', live2dDisplay: '', models: [] }
  try {
    const vendorDir = path.join(cacheRoot, 'vendor')
    const has = (rel) => {
      try { return fs.statSync(path.join(cacheRoot, rel)).isFile() } catch { return false }
    }
    if (has('vendor/live2dcubismcore.min.js')) result.cubismCore = 'vendor/live2dcubismcore.min.js'
    if (has('vendor/pixi.min.js')) result.pixi = 'vendor/pixi.min.js'
    if (has('vendor/pixi-live2d-display-cubism4.min.js')) result.live2dDisplay = 'vendor/pixi-live2d-display-cubism4.min.js'
    else if (has('vendor/pixi-live2d-display.min.js')) result.live2dDisplay = 'vendor/pixi-live2d-display.min.js'

    const modelsDir = path.join(cacheRoot, 'models')
    if (fs.existsSync(modelsDir)) {
      const walk = (dir, depth) => {
        if (depth > 3) return
        let entries = []
        try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
        for (const e of entries) {
          const full = path.join(dir, e.name)
          if (e.isDirectory()) walk(full, depth + 1)
          else if (/\.model3?\.json$/i.test(e.name)) {
            const rel = path.relative(cacheRoot, full).split(path.sep).join('/')
            result.models.push({ name: path.basename(dir), modelJson: rel })
          }
        }
      }
      walk(modelsDir, 0)
    }
    result.ready = Boolean(result.cubismCore && result.pixi && result.live2dDisplay && result.models.length > 0)
  } catch (_swErr) { swallow('next:1', _swErr) }
  return result
}

function resolveSafeLive2dFile(cacheRoot, relRaw) {
  const rel = String(relRaw || '').trim().replace(/\\/g, '/')
  if (!rel || rel.startsWith('/') || rel.includes('\0') || rel.includes('..')) return null
  const firstSeg = rel.split('/')[0]
  if (!LIVE2D_ALLOWED_ROOTS.includes(firstSeg)) return null
  const ext = path.extname(rel).toLowerCase()
  const mime = LIVE2D_MIME[ext]
  if (!mime) return null

  const rootResolved = path.resolve(cacheRoot)
  const target = path.resolve(rootResolved, rel)
  if (!target.startsWith(rootResolved + path.sep)) return null
  try {
    const realRoot = fs.realpathSync(rootResolved)
    const realTarget = fs.realpathSync(target)
    if (!realTarget.startsWith(realRoot + path.sep)) return null
    const st = fs.statSync(realTarget)
    if (!st.isFile() || st.size <= 0 || st.size > 32 * 1024 * 1024) return null
    return { file: realTarget, mime, etag: `W/"${st.size}-${Math.trunc(st.mtimeMs)}"` }
  } catch {
    return null
  }
}

export function registerNextRoutes({
  route, json, readBody, store, listVoices, readToolConfig, getSchedStatus,
  wechatBeatPath, napcatDir, connections, services, esp32Host, getPipelineHealth,
  getSpeechToText, runDoctor, getPresets,
}) {
  const personaFile = homePath('.feiyu-ai', 'persona.md')
  const bakAvailable = () => { try { return fs.existsSync(store.bakFile) } catch { return false } }

  // 1. 设置工作台单请求启动聚合（11 路请求合并为 1 路，彻底消灭重复 /connections 与 /config）
  route('/dsh-feiyu/api/settings/bootstrap', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
    const snap = store.readLenient()
    const voiceModelsDir = resolveVoiceModelsDir(snap.cfg)
    const voiceModelsDirExists = (() => { try { return !!voiceModelsDir && fs.existsSync(voiceModelsDir) } catch { return false } })()
    const safeCfg = snap.corrupt ? null : maskSecrets(snap.cfg)
    const llmDiscovery = sanitizeEffectiveLlm(resolveEffectiveLlm(snap.cfg || {}))
    if (safeCfg) {
      safeCfg.guard = { ...(safeCfg.guard || {}), mode: normalizeGuardMode(snap.cfg) }
      safeCfg.llmDiscovery = llmDiscovery
    }
    const configResp = snap.corrupt
      ? {
          ok: false,
          code: snap.code || E_CONFIG_CORRUPT,
          error: snap.error || '配置文件损坏',
          configPath: store.configPath,
          bakAvailable: bakAvailable(),
        }
      : { ok: true, config: safeCfg, llmDiscovery, voices: listVoices(snap.cfg), voiceModelsDir, voiceModelsDirExists, configPath: store.configPath }

    let persona = ''
    try { persona = fs.readFileSync(personaFile, 'utf8') } catch (_swErr) { swallow('next:2', _swErr) }

    const cfg = readToolConfig ? readToolConfig() : (snap.cfg || {})
    const quota = readJsonSafe(dataPath('quota.json'), { log: [] })
    const today = new Date().toLocaleDateString('sv-SE')
    const todays = (quota.log ?? []).filter((x) => {
      try { return new Date(x.at).toLocaleDateString('sv-SE') === today } catch { return false }
    })
    const mood = readJsonSafe(dataPath('mood.json'), { value: 62, hunger: 0 })
    let wxBeat = null
    try { wxBeat = JSON.parse(fs.readFileSync(wechatBeatPath, 'utf8')) } catch (_swErr) { swallow('next:3', _swErr) }
    let rvcVoice = ''
    try { rvcVoice = String(JSON.parse(fs.readFileSync(path.join(os.homedir(), '.feiyu-ai', 'rvc-voice.json'), 'utf8')).current || '') } catch (_swErr) { swallow('next:4', _swErr) }
    let napcatQr = null
    try {
      const qrPath = path.join(napcatDir(), 'cache', 'qrcode.png')
      const st = fs.statSync(qrPath)
      const age = Date.now() - st.mtimeMs
      if (age < 15 * 60_000) napcatQr = { path: qrPath, ageSec: Math.round(age / 1000) }
    } catch (_swErr) { swallow('next:5', _swErr) }

    const status = {
      ok: true,
      today,
      scheduler: getSchedStatus ? getSchedStatus() : { ok: false },
      sharesToday: todays.filter((x) => x.share).length,
      sharesMax: cfg.quota?.shareDaily ?? 3,
      commentsToday: todays.length,
      mood: { value: Math.round(Number(mood.value) || 0), hunger: Math.round(Number(mood.hunger) || 0) },
      dryRun: !!cfg.guard?.dryRun,
      guardMode: normalizeGuardMode(cfg),
      selftestPassed: fs.existsSync(dataPath('selftest-passed.json')),
      ownerSet: !!(cfg.owner?.mid && cfg.owner?.name),
      wxBeat,
      napcatQr,
      rvcVoice,
      configPath: store.configPath,
    }

    let connSnap = null
    try { connSnap = connections?.snapshot?.() || null } catch (_swErr) { swallow('next:6', _swErr) }
    let svcSnap = null
    try { svcSnap = services?.svcSnapshot?.() || null } catch (_swErr) { swallow('next:7', _swErr) }
    let espSt = null
    try {
      const rawSt = esp32Host?.status?.() || null
      if (rawSt) {
        const rotatedAt = Number(cfg?.esp32?.tokenRotatedAt || 0)
        const devices = Array.isArray(rawSt.devices) ? rawSt.devices : []
        const reconnected = rotatedAt > 0 && devices.some((d) => Number(d?.lastSeenAt || 0) > rotatedAt)
        espSt = { ...rawSt, tokenRotatedAt: rotatedAt, pendingDeviceReboot: rotatedAt > 0 && !reconnected }
      }
    } catch (_swErr) { swallow('next:8', _swErr) }
    let health = null
    try { health = getPipelineHealth?.() || null } catch (_swErr) { swallow('next:9', _swErr) }
    let providers = null
    try { providers = buildProvidersView({ esp32: cfg.esp32, health }) } catch (_swErr) { swallow('next:10', _swErr) }
    let avatar = { ok: true, packs: [] }
    try { avatar = listPacks() } catch (_swErr) { swallow('next:11', _swErr) }
    let doctor = { counts: { blocker: 0, warn: 0, info: 0 }, entries: [], fixable: [] }
    try { if (typeof runDoctor === 'function') doctor = (await runDoctor()) || doctor } catch (_swErr) { swallow('next:12', _swErr) }
    let presets = null
    try { if (typeof getPresets === 'function') presets = getPresets() || null } catch (_swErr) { swallow('next:13', _swErr) }

    json(res, 200, {
      ok: true,
      at: Date.now(),
      configResp,
      llmDiscovery,
      persona,
      status,
      services: svcSnap || {},
      connections: connSnap || {},
      doctor,
      esp32: { status: espSt, providers, avatar },
      presets,
    })
  })

  // 2. 浏览器原生语音直听/开口播报（无需发 QQ 手机，直接返回 audio/wav 给 WebAudio 播放与口型同步）
  route('/dsh-feiyu/api/voice/speak', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    let body
    try { body = JSON.parse(await readBody(req) || '{}') } catch {
      json(res, 400, { ok: false, error: '请求体不是合法 JSON' })
      return
    }
    const rawText = String(body.text || '主人，这是我现在的声音，好听吗？').trim().slice(0, 260)
    const text = sanitizeForTts(rawText) || rawText
    if (!text) { json(res, 400, { ok: false, error: '文本不能为空' }); return }
    const emotion = String(body.emotion || 'neutral').trim().toLowerCase()

    // 若指定了试听音色（name 或 ref_audio_path），传给 SoVITS 覆盖项
    const voiceOv = {}
    if (body.ref_audio_path) voiceOv.ref_audio_path = String(body.ref_audio_path)
    if (body.prompt_text) voiceOv.prompt_text = String(body.prompt_text)
    if (!voiceOv.ref_audio_path && body.voiceName) {
      try {
        const curCfg = readToolConfig ? readToolConfig() : (store.readLenient().cfg || null)
        const hit = listVoices(curCfg).find((v) => v.name === String(body.voiceName))
        if (hit) {
          voiceOv.ref_audio_path = hit.ref_audio_path
          if (hit.prompt_text) voiceOv.prompt_text = hit.prompt_text
        }
      } catch (_swErr) { swallow('next:14', _swErr) }
    }

    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(new Error('TTS timeout')), 15_000)
    if (typeof timer.unref === 'function') timer.unref()
    try {
      const providerOpts = {}
      if (voiceOv.ref_audio_path) {
        providerOpts.sovits = { refAudioPath: voiceOv.ref_audio_path, promptText: voiceOv.prompt_text || '' }
        providerOpts.sovitsStream = { refAudioPath: voiceOv.ref_audio_path, promptText: voiceOv.prompt_text || '' }
      }
      const tts = createTtsProviderFromConfig(providerOpts)
      const pcmChunks = []
      let sampleRate = 24000
      for await (const chunk of tts.stream(text, { emotion, signal: ctrl.signal })) {
        if (chunk?.pcm instanceof Int16Array && chunk.pcm.length > 0) {
          if (Number(chunk.sampleRate) > 0) sampleRate = Number(chunk.sampleRate)
          pcmChunks.push(chunk.pcm)
        }
      }
      if (!pcmChunks.length) {
        json(res, 503, { ok: false, error: '语音合成返回空音频，请检查本地 GPT-SoVITS 或云端语音配置' })
        return
      }
      const wav = Buffer.from(writePcmWav(concatInt16(pcmChunks), sampleRate, 1))
      res.writeHead(200, {
        'Content-Type': 'audio/wav',
        'Content-Length': String(wav.length),
        'Cache-Control': 'no-store',
        'X-Feiyu-Voice-Provider': String(tts.id || 'tts'),
      })
      res.end(wav)
    } catch (e) {
      json(res, 503, { ok: false, error: sanitizeEsp32Error(e) || '语音服务不可用' })
    } finally {
      clearTimeout(timer)
    }
  })

  // 3. 浏览器麦克风语音转写（支持声学叹气事件 X-Feiyu-Prosody: sigh_tired 无词共情闭环）
  route('/dsh-feiyu/api/voice/listen', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    let wavBuf
    let prosody = String(req.headers?.['x-feiyu-prosody'] || '').trim().toLowerCase()
    try {
      const ct = String(req.headers?.['content-type'] || '').toLowerCase()
      const raw = await readRawBody(req, MAX_AUDIO_BYTES)
      if (ct.includes('application/json')) {
        const parsed = JSON.parse(raw.toString('utf8') || '{}')
        if (parsed.prosody && !prosody) prosody = String(parsed.prosody).trim().toLowerCase()
        const b64 = String(parsed.wavBase64 || '').trim()
        if (!b64) { json(res, 400, { ok: false, error: '缺少 wavBase64 音频数据' }); return }
        wavBuf = Buffer.from(b64, 'base64')
      } else {
        wavBuf = raw
      }
    } catch (e) {
      json(res, 400, { ok: false, error: String(e?.message || e).slice(0, 160) })
      return
    }
    if (!wavBuf || wavBuf.length < 44) {
      json(res, 400, { ok: false, error: '音频数据过短或不是合法 WAV' })
      return
    }
    let parsed
    try {
      parsed = parsePcmWav(wavBuf)
    } catch (e) {
      json(res, 400, { ok: false, error: String(e?.message || e).slice(0, 160) })
      return
    }
    let pcm = downmixToMono(parsed.pcm, parsed.channels)
    let sampleRate = parsed.sampleRate
    if (sampleRate !== 16000) {
      pcm = resamplePcm(pcm, sampleRate, 16000)
      sampleRate = 16000
    }
    const durationMs = Math.round((pcm.length / Math.max(1, sampleRate)) * 1000)
    const isValidSigh = prosody === 'sigh_tired' && durationMs >= 850
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(new Error('ASR timeout')), 15_000)
    if (typeof timer.unref === 'function') timer.unref()
    try {
      const asr = createAsrProviderFromConfig({
        speechToText: typeof getSpeechToText === 'function' ? getSpeechToText() : null,
      })
      const out = await asr.transcribe({ pcm, sampleRate, signal: ctrl.signal })
      let text = typeof out === 'string' ? out.trim() : String(out?.text || '').trim()
      let isSighEvent = false
      if (!text && isValidSigh) {
        text = '[声学感知：主人刚对着屏幕长叹了一口气]'
        isSighEvent = true
      }
      json(res, 200, { ok: true, text, prosody: prosody || 'normal', isSighEvent, durationMs, provider: asr.id })
    } catch (e) {
      if (isValidSigh) {
        json(res, 200, {
          ok: true,
          text: '[声学感知：主人刚对着屏幕长叹了一口气]',
          prosody: 'sigh_tired',
          isSighEvent: true,
          durationMs,
          provider: 'prosody-acoustic',
        })
        return
      }
      json(res, 503, { ok: false, error: sanitizeEsp32Error(e) || '语音识别服务不可用' })
    } finally {
      clearTimeout(timer)
    }
  })

  // 4. 本机已授权 Live2D 缓存只读桥（严格白名单，绝不入库专有资源，解锁桌面端 60fps Live2D）
  route('/dsh-feiyu/api/avatar/live2d', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
    const cacheRoot = dataPath('avatar', 'cache')
    let fileParam = ''
    let manifest = false
    try {
      const u = new URL(String(req.url || '/'), 'http://localhost')
      fileParam = String(u.searchParams.get('file') || '').trim()
      manifest = u.searchParams.get('manifest') === '1' || !fileParam
    } catch { manifest = true }

    if (manifest) {
      json(res, 200, { ok: true, ...discoverLive2dManifest(cacheRoot) })
      return
    }
    const found = resolveSafeLive2dFile(cacheRoot, fileParam)
    if (!found) {
      // 非法路径返回 400，合法白名单但不存在返回 404
      const suspicious = fileParam.includes('..') || fileParam.startsWith('/') || !LIVE2D_ALLOWED_ROOTS.includes(fileParam.replace(/\\/g, '/').split('/')[0])
      json(res, suspicious ? 400 : 404, { ok: false, error: suspicious ? '非法 Live2D 路径' : '未找到 Live2D 资源' })
      return
    }
    const inm = String(req.headers?.['if-none-match'] || '').trim()
    if (inm && inm === found.etag) {
      res.writeHead(304, { ETag: found.etag, 'Cache-Control': 'no-cache' })
      res.end()
      return
    }
    let buf
    try { buf = fs.readFileSync(found.file) } catch { json(res, 404, { ok: false, error: '读取失败' }); return }
    res.writeHead(200, {
      'Content-Type': found.mime,
      'Content-Length': String(buf.length),
      ETag: found.etag,
      'Cache-Control': 'public, max-age=3600',
    })
    res.end(buf)
  })
}
