// ESP32 闲置「桌面氛围图腾」帧构建与低频同步模块（M12）。
// 默认 30-60s 或状态变化时下发 ambient_frame，夜间作息自动降亮度。

/**
 * 构建符合 M0 冻结协议的 ESP32 氛围图腾帧。
 * @param {object} state
 */
export function buildAmbientFrame({
  mood = 'neutral',
  activity = 'idle',
  bondLevel = 1,
  unreadOutboxCount = 0,
  tickerText = '',
  now = new Date(),
  nightDimStart = 23,
  nightDimEnd = 7,
} = {}) {
  const d = now instanceof Date ? now : new Date(now)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const h = d.getHours()
  const isNight = nightDimStart > nightDimEnd
    ? (h >= nightDimStart || h < nightDimEnd)
    : (h >= nightDimStart && h < nightDimEnd)
  const brightnessHint = isNight ? 20 : 80

  const defaultTicker = unreadOutboxCount > 0
    ? `有 ${unreadOutboxCount} 条待审草稿 · Lv.${bondLevel}`
    : `羁绊 Lv.${bondLevel}`

  return {
    type: 'ambient_frame',
    mood: String(mood || 'neutral'),
    activity: String(activity || 'idle'),
    clock: `${hh}:${mm}`,
    tickerText: String(tickerText || defaultTicker).slice(0, 64),
    bondLevel: Math.max(1, Math.trunc(Number(bondLevel) || 1)),
    unreadOutboxCount: Math.max(0, Math.trunc(Number(unreadOutboxCount) || 0)),
    brightnessHint,
  }
}

/**
 * 创建氛围图腾同步器（低频心跳 + 按需推送）。
 */
export function createAmbientSync({
  getSnapshot = () => ({}),
  getOutboxPending = () => 0,
  pushToEsp32 = null,
  broadcast = () => {},
  intervalMs = 45_000,
} = {}) {
  let lastFrame = null
  let timer = null

  function computeFrame(overrides = {}) {
    const snap = getSnapshot() || {}
    const frame = buildAmbientFrame({
      mood: overrides.mood ?? snap.mood?.emotion ?? 'neutral',
      activity: overrides.activity ?? snap.focus?.activity ?? 'idle',
      bondLevel: overrides.bondLevel ?? snap.bond?.level ?? 1,
      unreadOutboxCount: overrides.unreadOutboxCount ?? getOutboxPending(),
      tickerText: overrides.tickerText ?? '',
    })
    lastFrame = frame
    return frame
  }

  async function push(overrides = {}) {
    const frame = computeFrame(overrides)
    broadcast('ambient:state', frame)
    let delivered = false
    if (typeof pushToEsp32 === 'function') {
      try {
        const r = await pushToEsp32(frame)
        delivered = Boolean(r?.ok !== false)
      } catch {
        delivered = false
      }
    }
    return { ok: true, frame, delivered }
  }

  function start() {
    if (timer) return
    timer = setInterval(() => { void push().catch(() => {}) }, intervalMs)
    timer.unref?.()
  }

  function stop() {
    if (timer) { clearInterval(timer); timer = null }
  }

  return {
    computeFrame,
    push,
    start,
    stop,
    lastFrame: () => lastFrame || computeFrame(),
  }
}
