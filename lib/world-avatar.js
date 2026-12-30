// 活体栖境立绘与动图托管（从 lib/routes/world.js 拆出）：
//   · 21 情绪动图（format=gif）
//   · 用户自定义立绘（format=portrait，白名单 + ETag 304）
//   · 内置 6 套蓝鲸女仆 WebP 立绘（format=maid，白名单 + ETag 304 + 强缓存，彻底剥离 client.js 内联）
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { dataPath } from '../runtime/lib/paths.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const MAID_ASSETS_DIR = path.join(HERE, '..', 'src', 'client', 'assets')

export const AVATAR_EMOTIONS = Object.freeze([
  'angry', 'confident', 'confused', 'cool', 'crying', 'delicious', 'embarrassed',
  'funny', 'happy', 'kissy', 'laughing', 'loving', 'neutral', 'relaxed', 'sad',
  'shocked', 'silly', 'sleepy', 'surprised', 'thinking', 'winking',
])
export const EMOTION_SET = new Set(AVATAR_EMOTIONS)

export const MAID_SPRITES = Object.freeze(['default', 'happy', 'shy', 'angry', 'sad', 'thinking'])
export const MAID_SPRITE_SET = new Set(MAID_SPRITES)

export const PORTRAIT_EXTS = Object.freeze([
  ['.webp', 'image/webp'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
])

const DIR_CACHE_TTL_MS = 10_000

// ── 目录扫描 TTL 缓存（消灭每次 /world 87 次同步 statSync）───────────────────
export function createDirScanner() {
  let gifCache = { dir: '', at: 0, list: [] }
  let portraitCache = { dir: '', at: 0, list: [] }
  let live2dCache = { dir: '', at: 0, ready: false }

  function listEmotions() {
    const dir = dataPath('avatar', 'gif')
    const now = Date.now()
    if (gifCache.dir === dir && (now - gifCache.at) < DIR_CACHE_TTL_MS) return gifCache.list
    const avail = []
    try {
      const entries = new Set(fs.readdirSync(dir).map((f) => f.toLowerCase()))
      for (const name of AVATAR_EMOTIONS) {
        if (entries.has(name + '.gif')) avail.push(name)
      }
    } catch {}
    gifCache = { dir, at: now, list: avail }
    return avail
  }

  function listPortraits() {
    const dir = dataPath('avatar', 'portraits')
    const now = Date.now()
    if (portraitCache.dir === dir && (now - portraitCache.at) < DIR_CACHE_TTL_MS) return portraitCache.list
    const avail = []
    try {
      const entries = new Set(fs.readdirSync(dir).map((f) => f.toLowerCase()))
      for (const name of ['base', ...AVATAR_EMOTIONS]) {
        if (PORTRAIT_EXTS.some(([ext]) => entries.has(name + ext))) avail.push(name)
      }
    } catch {}
    portraitCache = { dir, at: now, list: avail }
    return avail
  }

  function isLive2dReady() {
    const dir = dataPath('avatar', 'cache')
    const now = Date.now()
    if (live2dCache.dir === dir && (now - live2dCache.at) < DIR_CACHE_TTL_MS) return live2dCache.ready
    let ready = false
    try {
      const vendor = new Set(fs.readdirSync(path.join(dir, 'vendor')).map((f) => f.toLowerCase()))
      const hasCore = vendor.has('live2dcubismcore.min.js') && vendor.has('pixi.min.js')
        && (vendor.has('pixi-live2d-display-cubism4.min.js') || vendor.has('pixi-live2d-display.min.js'))
      const models = fs.existsSync(path.join(dir, 'models')) ? fs.readdirSync(path.join(dir, 'models')) : []
      ready = hasCore && models.length > 0
    } catch {}
    live2dCache = { dir, at: now, ready }
    return ready
  }

  return { listEmotions, listPortraits, isLive2dReady }
}

export function resolvePortraitFile(name) {
  const dir = dataPath('avatar', 'portraits')
  for (const [ext, mime] of PORTRAIT_EXTS) {
    const file = path.join(dir, name + ext)
    try {
      const st = fs.statSync(file)
      if (st.isFile() && st.size > 0) {
        return { file, mime, etag: `W/"${st.size}-${Math.trunc(st.mtimeMs)}"` }
      }
    } catch {}
  }
  return null
}

export function resolveMaidSpriteFile(name) {
  if (!MAID_SPRITE_SET.has(name)) return null
  const file = path.join(MAID_ASSETS_DIR, `feiyu-maid-${name}.webp`)
  try {
    const st = fs.statSync(file)
    if (st.isFile() && st.size > 0) {
      return { file, mime: 'image/webp', etag: `W/"maid-${name}-${st.size}-${Math.trunc(st.mtimeMs)}"` }
    }
  } catch {}
  return null
}

export function handleAvatarEmotionRequest(req, res, json) {
  if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
  let name = ''
  let format = 'gif'
  try {
    const u = new URL(String(req.url || '/'), 'http://localhost')
    name = String(u.searchParams.get('name') || 'neutral').trim().toLowerCase()
    format = String(u.searchParams.get('format') || 'gif').trim().toLowerCase()
  } catch { name = ''; format = 'gif' }

  if (format !== 'gif' && format !== 'portrait' && format !== 'maid') {
    json(res, 400, { ok: false, error: '不支持的立绘格式' })
    return
  }

  if (format === 'maid') {
    if (!MAID_SPRITE_SET.has(name)) {
      json(res, 400, { ok: false, error: '不支持的内置立绘名称' })
      return
    }
    const found = resolveMaidSpriteFile(name)
    if (!found) { json(res, 404, { ok: false, error: '未找到内置立绘：' + name }); return }
    const inm = String(req.headers?.['if-none-match'] || '').trim()
    if (inm && inm === found.etag) {
      res.writeHead(304, { ETag: found.etag, 'Cache-Control': 'public, max-age=86400' })
      res.end()
      return
    }
    let buf = null
    try { buf = fs.readFileSync(found.file) } catch {}
    if (!buf || !buf.length) { json(res, 404, { ok: false, error: '未找到内置立绘：' + name }); return }
    res.writeHead(200, {
      'Content-Type': found.mime,
      'Content-Length': String(buf.length),
      ETag: found.etag,
      'Cache-Control': 'public, max-age=86400',
    })
    res.end(buf)
    return
  }

  if (format === 'portrait') {
    if (name !== 'base' && !EMOTION_SET.has(name)) {
      json(res, 400, { ok: false, error: '不支持的立绘名称' })
      return
    }
    const found = resolvePortraitFile(name)
    if (!found) { json(res, 404, { ok: false, error: '未找到自定义立绘：' + name }); return }
    const inm = String(req.headers?.['if-none-match'] || '').trim()
    if (inm && inm === found.etag) {
      res.writeHead(304, { ETag: found.etag, 'Cache-Control': 'no-cache' })
      res.end()
      return
    }
    let buf = null
    try { buf = fs.readFileSync(found.file) } catch {}
    if (!buf || !buf.length) { json(res, 404, { ok: false, error: '未找到自定义立绘：' + name }); return }
    res.writeHead(200, {
      'Content-Type': found.mime,
      'Content-Length': String(buf.length),
      ETag: found.etag,
      'Cache-Control': 'no-cache',
    })
    res.end(buf)
    return
  }

  if (!EMOTION_SET.has(name)) { json(res, 400, { ok: false, error: '不支持的情绪名称' }); return }
  const gifFile = dataPath('avatar', 'gif', name + '.gif')
  let buf = null
  try { buf = fs.readFileSync(gifFile) } catch {}
  if (!buf || !buf.length) { json(res, 404, { ok: false, error: '该情绪动图尚未生成：' + name }); return }
  res.writeHead(200, {
    'Content-Type': 'image/gif',
    'Content-Length': String(buf.length),
    'Cache-Control': 'public, max-age=3600',
  })
  res.end(buf)
}
