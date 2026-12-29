// T12：小智 ESP32 空间感知自动跨屏灵魂游动 & 物理触觉事件状态机（lib/esp32/spatial-handoff.js）
// 桌面连续闲置 >= 阈值（默认 180s）且 ESP32 上报唤醒/按键/存在/RSSI 增强时自动触发 desktop_to_esp32；
// 主人在桌面重新敲击键鼠时自动触发 esp32_to_desktop 游回主舞台；原生处理 touch_pet / imu_shake / knob_turn 触觉反馈。

export const TACTILE_KINDS = new Set(['touch_pet', 'imu_shake', 'knob_turn'])

export function createSpatialHandoffManager(opts = {}) {
  const handoffBus = opts.handoffBus || null
  const getConfig = typeof opts.getConfig === 'function' ? opts.getConfig : () => ({})
  const broadcast = typeof opts.broadcast === 'function' ? opts.broadcast : () => {}
  const onHandoffSummary = typeof opts.onHandoffSummary === 'function' ? opts.onHandoffSummary : () => {}
  const sendToDevice = typeof opts.sendToDevice === 'function' ? opts.sendToDevice : () => false
  const onTactileInteract = typeof opts.onTactileInteract === 'function' ? opts.onTactileInteract : null
  const now = typeof opts.now === 'function' ? opts.now : Date.now
  const defaultIdleSec = Number(opts.idleThresholdSec) > 0 ? Number(opts.idleThresholdSec) : 180

  const pendingTimers = new Set()

  const state = {
    activePlane: 'desktop', // 'desktop' | 'esp32'
    desktopIdleSec: 0,
    lastDesktopActiveAt: now(),
    lastEsp32SignalAt: 0,
    lastEsp32DeviceId: '',
    lastHandoffAt: 0,
    lastDirection: null,
    handoffSummary: '',
    handoffConsumed: false,
    shakeCount: 0,
    lastShakeAt: 0,
    lastAlarmEsp32At: 0,
    alarmAckedAt: 0,
  }

  function resolveThreshold() {
    const cfg = getConfig() || {}
    const custom = Number(cfg?.esp32?.spatialIdleSec)
    return Number.isFinite(custom) && custom >= 10 ? custom : defaultIdleSec
  }

  function isAutoEnabled(override) {
    if (typeof override === 'boolean') return override
    const cfg = getConfig() || {}
    return cfg?.esp32?.spatialHandoff !== false
  }

  async function migrateToEsp32({ deviceId = '', signal = 'wake', inActiveTurn = false } = {}) {
    const ts = now()
    let handoffRes = null
    // 当用户已开始对着小智说话（inActiveTurn === true），不再调 handoffBus.trigger 下发冗余 sendDeviceFeedback 帧打断当前识别
    if (!inActiveTurn && handoffBus && typeof handoffBus.trigger === 'function') {
      handoffRes = await handoffBus.trigger({
        direction: 'desktop_to_esp32',
        contextTurns: 4,
      })
    }
    const ctxTurns = Array.isArray(handoffRes?.payload?.context) ? handoffRes.payload.context : []
    const summaryText = ctxTurns.length
      ? ctxTurns.map((m) => `${m.role === 'user' ? '主人' : '大肥鱼'}：${String(m.text || '').slice(0, 80)}`).join(' / ')
      : (handoffRes?.payload?.summary || '主人刚从电脑桌起身来到小智旁边')

    state.activePlane = 'esp32'
    state.lastHandoffAt = ts
    state.lastDirection = 'desktop_to_esp32'
    state.handoffSummary = summaryText
    state.handoffConsumed = false
    onHandoffSummary(summaryText)

    const ev = {
      activePlane: 'esp32',
      direction: 'desktop_to_esp32',
      swumToEsp32: true,
      deviceId: deviceId || state.lastEsp32DeviceId || '',
      signal,
      summary: summaryText,
      caption: '🐋 已游去小智硬件陪你',
      handoffId: handoffRes?.handoffId || null,
      at: ts,
    }
    broadcast('spatial_handoff', ev)
    return { ok: true, migrated: true, ...ev }
  }

  async function migrateToDesktop({ reason = 'keyboard_active' } = {}) {
    const ts = now()
    let handoffRes = null
    if (handoffBus && typeof handoffBus.trigger === 'function') {
      handoffRes = await handoffBus.trigger({
        direction: 'esp32_to_desktop',
        contextTurns: 4,
      })
    }
    state.activePlane = 'desktop'
    state.desktopIdleSec = 0
    state.lastDesktopActiveAt = ts
    state.lastHandoffAt = ts
    state.lastDirection = 'esp32_to_desktop'
    state.handoffSummary = ''
    state.handoffConsumed = true
    onHandoffSummary('')

    const ev = {
      activePlane: 'desktop',
      direction: 'esp32_to_desktop',
      swumToEsp32: false,
      reason,
      caption: '🐋 大肥鱼已游回桌面舞台陪你',
      handoffId: handoffRes?.handoffId || null,
      at: ts,
    }
    broadcast('spatial_handoff', ev)
    return { ok: true, migrated: true, ...ev }
  }

  /**
   * 接收桌面端活跃/闲置秒数上报，或设备侧空间存在信号。
   */
  async function reportPresence(report = {}) {
    const ts = now()
    const auto = isAutoEnabled(report.autoEnabled)
    const threshold = resolveThreshold()

    // 1. 若带了桌面活跃恢复信号（active === true 或 desktopIdleSec === 0）
    if (report.desktopActive === true || (report.desktopIdleSec !== undefined && Number(report.desktopIdleSec) < 5)) {
      state.desktopIdleSec = Math.max(0, Number(report.desktopIdleSec) || 0)
      state.lastDesktopActiveAt = ts
      if (state.activePlane === 'esp32' && auto) {
        return migrateToDesktop({ reason: report.reason || 'desktop_resumed' })
      }
      return { ok: true, migrated: false, activePlane: state.activePlane, desktopIdleSec: state.desktopIdleSec }
    }

    // 2. 更新桌面连续闲置时长
    if (report.desktopIdleSec !== undefined) {
      state.desktopIdleSec = Math.max(0, Number(report.desktopIdleSec) || 0)
    }

    // 3. 若带了 ESP32 端触发信号（wake / button / pir / rssi_boost / tactile）
    if (report.esp32Signal || report.esp32Active === true) {
      state.lastEsp32SignalAt = ts
      state.alarmAckedAt = ts
      if (report.deviceId) state.lastEsp32DeviceId = String(report.deviceId)
    }

    const esp32Recent = state.lastEsp32SignalAt > 0 && (ts - state.lastEsp32SignalAt) <= 45_000
    if (auto && state.activePlane === 'desktop' && state.desktopIdleSec >= threshold && esp32Recent) {
      return migrateToEsp32({
        deviceId: report.deviceId || state.lastEsp32DeviceId,
        signal: String(report.esp32Signal || 'esp32_presence'),
        inActiveTurn: Boolean(report.inActiveTurn),
      })
    }

    return {
      ok: true,
      migrated: false,
      activePlane: state.activePlane,
      desktopIdleSec: state.desktopIdleSec,
      thresholdSec: threshold,
    }
  }

  /**
   * 处理硬件物理触觉事件：touch_pet / imu_shake / knob_turn
   */
  function handleTactile({ kind = 'touch_pet', intensity = 1, deviceId = '' } = {}) {
    const k = String(kind || '').trim().toLowerCase()
    if (!TACTILE_KINDS.has(k)) {
      return { ok: false, code: 'E_BAD_REQUEST', error: `不支持的触觉事件类型：${kind}` }
    }
    const ts = now()
    state.lastEsp32SignalAt = ts
    state.alarmAckedAt = ts
    if (deviceId) state.lastEsp32DeviceId = String(deviceId)

    const lvl = Math.max(0.2, Math.min(3, Number(intensity) || 1))
    let emotion = 'happy'
    let reply = ''
    let bondXpDelta = 0
    let moodDelta = 0

    if (k === 'touch_pet') {
      state.shakeCount = 0
      emotion = lvl >= 1.8 ? 'loving' : 'happy'
      bondXpDelta = 6
      moodDelta = 4
      reply = emotion === 'loving'
        ? '唔～被你这样轻轻摸头，本鲸幸福得都要冒粉红泡泡啦！'
        : '嘿嘿，感受到你的手心温度啦，蹭蹭你～'
    } else if (k === 'imu_shake') {
      if (ts - state.lastShakeAt <= 8000) state.shakeCount += 1
      else state.shakeCount = 1
      state.lastShakeAt = ts
      if (state.shakeCount >= 2 || lvl >= 2) {
        emotion = 'angry'
        moodDelta = -2
        reply = '呜哇别摇啦！（鼓起腮帮子抗议）脑子里的深海水母都要被你晃晕成一锅粥啦！'
      } else {
        emotion = 'confused'
        moodDelta = -1
        reply = '咦？怎么突然天旋地转的……主人在晃我嘛？'
      }
    } else {
      emotion = 'thinking'
      bondXpDelta = 2
      moodDelta = 1
      reply = '咔哒咔哒～在帮我调深海电台的波段嘛？'
    }

    // 向在线 ESP32 设备下发表情与简短语音文本回执
    const deviceDelivered = Boolean(sendToDevice({
      deviceId,
      emotion,
      text: reply,
      kind: k,
    }))

    let worldUpdate = null
    if (onTactileInteract) {
      try {
        worldUpdate = onTactileInteract({ kind: k, emotion, reply, bondXpDelta, moodDelta, deviceId, at: ts })
      } catch {}
    }

    const payload = {
      ok: true,
      kind: k,
      emotion,
      reply,
      shakeCount: state.shakeCount,
      bondXpDelta,
      moodDelta,
      deviceDelivered,
      ...(worldUpdate && typeof worldUpdate === 'object' ? { world: worldUpdate } : {}),
      at: ts,
    }
    broadcast('esp32:tactile', payload)
    return payload
  }

  function markAlarmConfirmed() {
    state.alarmAckedAt = now()
  }

  /**
   * 双级海浪晨间闹钟：优先向在线 ESP32 轻柔唤醒，等待 confirmWindowMs（默认 90s）无按键/语音确认再走 QQ 补发。
   */
  async function deliverTwoStageAlarm(payload, { isEsp32Online, sendEsp32Wake, fallbackDeliver, confirmWindowMs = 90_000 } = {}) {
    const online = typeof isEsp32Online === 'function' ? Boolean(isEsp32Online()) : false
    if (!online || typeof sendEsp32Wake !== 'function') {
      return typeof fallbackDeliver === 'function' ? fallbackDeliver(payload) : { ok: false, reason: 'no-fallback' }
    }
    const firedAt = now()
    state.lastAlarmEsp32At = firedAt
    const text = String(payload?.text || '早安呀，海面亮起来啦，该起床活动一下啦～')
    const sent = await Promise.resolve(sendEsp32Wake({ text, emotion: 'relaxed' })).catch(() => false)
    if (!sent) {
      return typeof fallbackDeliver === 'function' ? fallbackDeliver(payload) : { ok: false, reason: 'esp32-wake-failed' }
    }
    if (confirmWindowMs <= 0) {
      return { ok: true, channel: 'esp32-primary' }
    }
    const timer = setTimeout(() => {
      pendingTimers.delete(timer)
      if (state.alarmAckedAt >= firedAt) return
      if (typeof fallbackDeliver === 'function') {
        void Promise.resolve(fallbackDeliver(payload)).catch(() => {})
      }
    }, confirmWindowMs)
    pendingTimers.add(timer)
    timer.unref?.()
    return { ok: true, channel: 'esp32-primary', fallbackWindowMs: confirmWindowMs }
  }

  function dispose() {
    for (const t of pendingTimers) {
      clearTimeout(t)
    }
    pendingTimers.clear()
  }

  function consumeHandoffSummary({ maxAgeMs = 30 * 60_000 } = {}) {
    if (!state.handoffSummary || state.handoffConsumed) return ''
    if (state.activePlane !== 'esp32') return ''
    if (maxAgeMs > 0 && state.lastHandoffAt > 0 && (now() - state.lastHandoffAt) > maxAgeMs) {
      state.handoffConsumed = true
      return ''
    }
    const summary = state.handoffSummary
    state.handoffConsumed = true
    return summary
  }

  function snapshot() {
    return { ...state, thresholdSec: resolveThreshold(), autoEnabled: isAutoEnabled() }
  }

  return {
    reportPresence,
    handleTactile,
    markAlarmConfirmed,
    deliverTwoStageAlarm,
    migrateToEsp32,
    migrateToDesktop,
    consumeHandoffSummary,
    snapshot,
    dispose,
  }
}
