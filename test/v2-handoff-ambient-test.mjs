// V2 M8 + M10 + M11 + M12 单测：白饭预算策略、羁绊行为驱动、跨端呼吸接力、mDNS 包与氛围图腾帧。
import test from 'node:test'
import assert from 'node:assert/strict'

import { deriveRicePolicy, deriveBondBehavior } from '../lib/behavior-policy.js'
import { createHandoffBus } from '../lib/handoff.js'
import { buildMdnsTxt, buildMdnsAnnouncementPacket } from '../lib/esp32/discovery.js'
import { buildAmbientFrame } from '../lib/esp32/ambient-sync.js'

test('M8: 白饭预算余量驱动回复策略与舞台状态', () => {
  const full = deriveRicePolicy({ estCostCny: 0.5 }, { ledger: { dailyBudget: 3 } })
  assert.equal(full.mode, 'full')
  assert.equal(full.proactiveEnabled, true)

  // 余量 < 20% → 切省电轻聊模式
  const eco = deriveRicePolicy({ estCostCny: 2.6 }, { ledger: { dailyBudget: 3 } })
  assert.equal(eco.mode, 'eco')
  assert.equal(eco.stageHint, 'hungry')
  assert.equal(eco.proactiveEnabled, false)
  assert.ok(eco.maxReplyChars < full.maxReplyChars)

  // 预算耗尽 → 极简省电
  const dep = deriveRicePolicy({ estCostCny: 3.1 }, { ledger: { dailyBudget: 3 } })
  assert.equal(dep.mode, 'depleted')
  assert.equal(dep.stageHint, 'hungry_sleepy')
})

test('M8: 羁绊等级驱动解锁动作与问候频次', () => {
  const lv1 = deriveBondBehavior({ level: 1 })
  const lv6 = deriveBondBehavior({ level: 6 })
  const lv10 = deriveBondBehavior({ level: 10 })
  assert.equal(lv1.tier, 'acquaintance')
  assert.equal(lv6.tier, 'confidant')
  assert.ok(lv6.unlockedActions.includes('handoff'))
  assert.ok(lv10.unlockedActions.includes('ambient_totem'))
  assert.ok(lv10.greetingIntervalMin < lv1.greetingIntervalMin)
})

test('M10: 跨端呼吸接力（离线明确回退 + 在线成功接力）', async () => {
  const events = []
  let online = false
  const bus = createHandoffBus({
    getEsp32Host: () => ({ status: () => ({ running: online, connectedDevices: online ? 1 : 0 }) }),
    broadcast: (ev, data) => events.push({ ev, data }),
    getRecentChat: () => [{ role: 'user', text: '帮我查一下明天天气', at: 1 }, { role: 'assistant', text: '明天晴转多云，记得带外套', at: 2 }],
  })

  // 设备离线 → 不静默失败，明确回退原因
  const off = await bus.trigger({ direction: 'desktop_to_esp32' })
  assert.equal(off.ok, true)
  assert.equal(off.delivered, false)
  assert.equal(off.fallbackReason, 'esp32_offline')

  // 设备在线 → 成功接力并广播 handoff:accepted
  online = true
  const on = await bus.trigger({ direction: 'desktop_to_esp32', contextTurns: 2 })
  assert.equal(on.ok, true)
  assert.equal(on.delivered, true)
  assert.equal(on.payload.context.length, 2)
  assert.ok(events.some((e) => e.ev === 'handoff:accepted'))

  // ESP32 → 桌面长文推送
  const back = await bus.trigger({ direction: 'esp32_to_desktop', text: '这是一段很长的代码示例与链接' })
  assert.equal(back.ok, true)
  assert.equal(back.delivered, true)
})

test('M11+M12: mDNS 广播包与夜间降亮度氛围图腾帧', () => {
  const txt = buildMdnsTxt({ port: 8765 })
  assert.ok(txt.includes('ver=2'))
  assert.ok(txt.includes('port=8765'))
  const pkt = buildMdnsAnnouncementPacket({ ip: '192.168.1.10', port: 8765 })
  assert.ok(Buffer.isBuffer(pkt) && pkt.length > 40)

  const dayFrame = buildAmbientFrame({ mood: 'happy', bondLevel: 5, unreadOutboxCount: 2, now: new Date(2026, 11, 24, 14, 30) })
  assert.equal(dayFrame.type, 'ambient_frame')
  assert.equal(dayFrame.clock, '14:30')
  assert.equal(dayFrame.brightnessHint, 80)
  assert.equal(dayFrame.unreadOutboxCount, 2)

  const nightFrame = buildAmbientFrame({ mood: 'sleepy', bondLevel: 5, now: new Date(2026, 11, 24, 2, 15) })
  assert.equal(nightFrame.brightnessHint, 20)
})
