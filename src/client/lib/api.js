export const API = '/dsh-feiyu/api'

export const PLATFORMS = [
  ['bilibili', 'B站'],
  ['qq', 'QQ'],
  ['wechat', '微信'],
  ['douyin', '抖音'],
  ['esp32', '小智 ESP32'],
]

export async function api(path, init, opts) {
  const r = await fetch(API + path, Object.assign({
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
  }, init || {}))
  const text = await r.text()
  let data = {}
  try {
    data = text ? JSON.parse(text) : {}
  } catch {
    throw new Error(r.status + ' 非 JSON 响应：' + text.slice(0, 120))
  }
  if (!r.ok || (data.ok === false && !(opts && opts.allowNotOk))) {
    const err = new Error(
      data.error
      || (Array.isArray(data.errors) && data.errors.length ? data.errors.join('；') : '')
      || ('HTTP ' + r.status),
    )
    err.status = r.status
    err.code = data.code
    err.data = data
    throw err
  }
  return data
}

const RETRY_DELAYS = [1000, 2000, 4000, 8000, 16000]
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export async function apiRetry(path, init) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await api(path, init)
    } catch (e) {
      if (!e || e.status !== 429 || attempt >= RETRY_DELAYS.length) throw e
      await sleep(RETRY_DELAYS[attempt])
    }
  }
}

export async function apiAudio(path, body) {
  const r = await fetch(API + path, {
    method: 'POST',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  })
  const ct = String(r.headers?.get?.('content-type') || '').toLowerCase()
  if (!r.ok || ct.includes('application/json')) {
    const text = await r.text().catch(() => '')
    let msg = 'HTTP ' + r.status
    try { const j = JSON.parse(text); if (j && j.error) msg = j.error } catch {}
    const err = new Error(msg)
    err.status = r.status
    throw err
  }
  const buf = await r.arrayBuffer()
  return {
    buffer: buf,
    provider: r.headers?.get?.('x-feiyu-voice-provider') || 'tts',
  }
}
