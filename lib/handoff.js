// 跨端呼吸接力总线（M10）：桌面端 ↔ ESP32 双向会话上下文接力。
import crypto from 'node:crypto'

/**
 * @param {object} [opts]
 * @param {() => object} [opts.getEsp32Host]
 * @param {(event:string, data:object) => void} [opts.broadcast]
 * @param {() => Array<object>} [opts.getRecentChat]
 */
export function createHandoffBus(opts = {}) {
  const getEsp32Host = typeof opts.getEsp32Host === 'function' ? opts.getEsp32Host : () => null
  const broadcast = typeof opts.broadcast === 'function' ? opts.broadcast : () => {}
  const getRecentChat = typeof opts.getRecentChat === 'function' ? opts.getRecentChat : () => []
  const history = []

  async function trigger({
    direction = 'desktop_to_esp32',
    sessionId = 'feiyu',
    contextTurns = 4,
    text = '',
    summary = '',
  } = {}) {
    const dir = String(direction || '').trim()
    if (dir !== 'desktop_to_esp32' && dir !== 'esp32_to_desktop') {
      return { ok: false, code: 'E_BAD_REQUEST', error: 'direction 仅支持 desktop_to_esp32 或 esp32_to_desktop' }
    }
    const turns = Math.max(1, Math.min(12, Math.trunc(Number(contextTurns) || 4)))
    const recent = getRecentChat().slice(-turns)
    const handoffId = `hnd_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`
    const cleanText = String(text || recent.at(-1)?.text || '').trim().slice(0, 2000)
    const cleanSummary = String(summary || (recent.length ? `接力最近 ${recent.length} 轮对话` : '跨端接力')).slice(0, 240)
    const payload = {
      handoffId,
      direction: dir,
      sessionId: String(sessionId || 'feiyu'),
      summary: cleanSummary,
      text: cleanText,
      context: recent.map((m) => ({ role: m.role || 'assistant', text: String(m.text || '').slice(0, 300), at: m.at || 0 })),
      at: Date.now(),
    }

    broadcast('handoff:offer', payload)

    let delivered = false
    let fallbackReason = null
    if (dir === 'desktop_to_esp32') {
      const host = getEsp32Host()
      const status = host?.status?.() || {}
      const deviceCount = Array.isArray(status.devices)
        ? status.devices.length
        : Number(status.connectedDevices ?? status.connections ?? 0)
      const online = Boolean(status.running && (deviceCount > 0 || status.deviceOnline === true))
      if (!online) {
        delivered = false
        fallbackReason = 'esp32_offline'
      } else if (typeof host?.sendHandoff === 'function') {
        try {
          const r = await host.sendHandoff(payload)
          delivered = Boolean(r?.ok !== false)
          if (!delivered) fallbackReason = String(r?.reason || 'esp32_send_failed')
        } catch (e) {
          delivered = false
          fallbackReason = String(e?.message ?? e).slice(0, 120)
        }
      } else {
        // 网关在线但固件未声明 sendHandoff 扩展时，保留 offer 事件并视为已下发队列
        delivered = true
      }
    } else {
      // esp32_to_desktop：通过 SSE 推至桌面端舞台与微件即视为送达
      delivered = true
    }

    const record = { ...payload, delivered, fallbackReason }
    history.unshift(record)
    if (history.length > 30) history.length = 30

    if (delivered) {
      broadcast('handoff:accepted', { handoffId, direction: dir, status: 'delivered', at: Date.now() })
    }

    return { ok: true, handoffId, direction: dir, delivered, fallbackReason, payload }
  }

  function list(limit = 10) {
    return history.slice(0, Math.max(1, Math.min(30, Number(limit) || 10)))
  }

  return { trigger, list }
}
