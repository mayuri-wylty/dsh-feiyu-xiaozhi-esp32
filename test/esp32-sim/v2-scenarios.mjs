// V2 硬件与跨端仿真 E2E 场景（M13）：
// 覆盖 mDNS 服务公告、Ambient Totem 桌面常驻状态帧、双向 Handoff 与离线降级。
import assert from 'node:assert/strict'
import { buildMdnsAnnouncementPacket, buildMdnsTxt, createMdnsAdvertiser } from '../../lib/esp32/discovery.js'
import { buildAmbientFrame } from '../../lib/esp32/ambient-sync.js'
import { createHandoffBus } from '../../lib/handoff.js'

export function createV2Scenarios() {
  return [
    {
      name: 'V2-1 mDNS 服务公告与 TXT 契约',
      hooks: {},
      async run(scope) {
        const adv = createMdnsAdvertiser({ getIp: () => '192.168.1.88', getPort: () => 8765 })
        const txt = buildMdnsTxt({ port: 8765 })
        assert.ok(txt.includes('proto=xiaozhi-v2'))
        assert.ok(txt.includes('ws=/xiaozhi/v1/'))
        assert.ok(txt.includes('ota=/xiaozhi/ota/'))

        const pkt = buildMdnsAnnouncementPacket({ hostName: 'feiyu-host.local', port: 8765, ip: '192.168.1.88' })
        assert.ok(Buffer.isBuffer(pkt) && pkt.length > 32)
        assert.equal(adv.status().serviceType, '_feiyu._tcp.local')
        adv.stop()
        scope.trace?.mark('v2 mdns packet + txt ok')
      },
    },
    {
      name: 'V2-2 Ambient Totem 桌面常驻状态帧与夜间降亮度',
      hooks: {},
      async run(scope) {
        const dayFrame = buildAmbientFrame({
          mood: 'happy',
          activity: 'coding',
          bondLevel: 5,
          unreadOutboxCount: 1,
          now: new Date('2026-12-24T14:30:00'),
        })
        assert.equal(dayFrame.type, 'ambient_frame')
        assert.ok(dayFrame.brightnessHint >= 60)
        assert.equal(dayFrame.unreadOutboxCount, 1)
        assert.equal(dayFrame.clock, '14:30')

        const nightFrame = buildAmbientFrame({
          mood: 'sleepy',
          activity: 'sleep',
          bondLevel: 5,
          unreadOutboxCount: 0,
          now: new Date('2026-12-24T23:45:00'),
        })
        assert.equal(nightFrame.type, 'ambient_frame')
        assert.ok(nightFrame.brightnessHint <= 25)
        scope.trace?.mark('v2 ambient day/night frames ok')
      },
    },
    {
      name: 'V2-3 桌面 ↔ ESP32 双向 Handoff 与离线降级',
      hooks: {},
      async run(scope) {
        const events = []
        let online = false
        const bus = createHandoffBus({
          broadcast: (ev, data) => events.push({ ev, data }),
          getEsp32Host: () => ({
            status: () => ({ running: true, connectedDevices: online ? 1 : 0 }),
            sendHandoff: () => ({ ok: true }),
          }),
          getRecentChat: () => [{ role: 'user', text: '去客厅继续聊' }],
        })

        // 离线降级：绝不抛错，优雅保留桌面端
        const offlineRes = await bus.trigger({ direction: 'desktop_to_esp32', contextTurns: 4 })
        assert.equal(offlineRes.ok, true)
        assert.equal(offlineRes.delivered, false)
        assert.equal(offlineRes.fallbackReason, 'esp32_offline')

        // 在线续播
        online = true
        const onlineRes = await bus.trigger({ direction: 'desktop_to_esp32', contextTurns: 4 })
        assert.equal(onlineRes.ok, true)
        assert.equal(onlineRes.delivered, true)

        // 反向接力：ESP32 -> 桌面端
        const backRes = await bus.trigger({ direction: 'esp32_to_desktop', summary: '刚才客厅聊到一半' })
        assert.equal(backRes.ok, true)
        assert.equal(backRes.delivered, true)
        assert.ok(events.some((e) => e.ev === 'handoff:offer'))
        assert.ok(events.some((e) => e.ev === 'handoff:accepted'))
        scope.trace?.mark('v2 bidirectional handoff ok')
      },
    },
  ]
}
