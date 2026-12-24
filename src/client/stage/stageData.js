import { clampNum, moodPalette, pad2 } from '../lib/utils.js'

export const STAGE_DEMO_ANCHOR = 1796803200000
export const STAGE_DEMO_NOTICE = '演示态：不写入真实配置'

export const STAGE_CHANNELS = [
  { id: 'bilibili', label: 'B站' },
  { id: 'douyin', label: '抖音' },
  { id: 'qq', label: 'QQ' },
  { id: 'wechat', label: '微信' },
  { id: 'esp32', label: 'ESP32' },
]

export const STAGE_EMOTION_LABELS = {
  angry: '生气', confident: '自信', confused: '困惑', cool: '酷', crying: '大哭', delicious: '馋饭',
  embarrassed: '害羞', funny: '搞怪', happy: '开心', kissy: '飞吻', laughing: '大笑', loving: '爱心',
  neutral: '日常', relaxed: '悠闲', sad: '难过', shocked: '震惊', silly: '犯傻', sleepy: '犯困',
  surprised: '惊讶', thinking: '思考', winking: '眨眼',
}

export const STAGE_EMOTIONS = [
  { key: 'warm', label: '甜暖', emotions: ['happy', 'loving', 'kissy', 'winking', 'delicious', 'relaxed'] },
  { key: 'lively', label: '欢脱', emotions: ['laughing', 'funny', 'silly', 'confident', 'cool'] },
  { key: 'muse', label: '思考', emotions: ['thinking', 'confused', 'surprised', 'shocked', 'neutral'] },
  { key: 'blue', label: '委屈', emotions: ['sad', 'crying', 'angry', 'embarrassed', 'sleepy'] },
]

export const STAGE_ACTIVITIES = [
  { id: 'web', label: '自由上网' },
  { id: 'bilibili', label: '刷B站' },
  { id: 'douyin', label: '刷抖音' },
  { id: 'binge', label: '看番' },
  { id: 'rest', label: '歇着' },
  { id: 'off', label: '自由时间' },
]

export const STAGE_ESP_STATE_LABELS = {
  listening: '聆听中', speaking: '说话中', thinking: '思考中', connected: '待机在线', idle: '离线',
}

export const STAGE_EMOTION_HSL = {
  happy: [204, 88, 60], loving: [338, 82, 66], kissy: [326, 78, 66], winking: [196, 86, 58], delicious: [36, 92, 58],
  relaxed: [188, 70, 54], laughing: [200, 90, 60], funny: [192, 86, 58], silly: [264, 72, 66], confident: [228, 86, 62],
  cool: [200, 88, 56], thinking: [220, 84, 62], confused: [248, 64, 66], surprised: [194, 88, 58], shocked: [186, 84, 56],
  neutral: [224, 82, 62], embarrassed: [346, 78, 68], sad: [222, 60, 56], crying: [212, 72, 56], angry: [354, 82, 60],
  sleepy: [244, 58, 62],
}

export function stageIsEmotion(e) {
  return typeof e === 'string' && Object.prototype.hasOwnProperty.call(STAGE_EMOTION_HSL, e)
}

export function stageEmotionLabel(e) {
  return STAGE_EMOTION_LABELS[e] || STAGE_EMOTION_LABELS.neutral
}

export function emotionPalette(emotion) {
  const key = stageIsEmotion(emotion) ? emotion : 'neutral'
  const c = STAGE_EMOTION_HSL[key]
  return {
    emotion: key,
    h: c[0], s: c[1], l: c[2],
    accent: `hsl(${c[0]} ${c[1]}% ${c[2]}%)`,
    glow: `hsla(${c[0]} ${c[1]}% ${c[2]}% / 0.34)`,
  }
}

export function stagePhaseOf(hour) {
  const h = Math.floor(clampNum(hour, 0, 23.999))
  if (h >= 6 && h < 10) return { key: 'dawn', label: '刚醒迷糊' }
  if (h >= 10 && h < 11) return { key: 'morning', label: '晨间清醒' }
  if (h >= 11 && h < 13) return { key: 'lunch', label: '午饭时刻' }
  if (h >= 13 && h < 17) return { key: 'afternoon', label: '午后日常' }
  if (h >= 17 && h < 20) return { key: 'dinner', label: '晚饭时刻' }
  if (h >= 20 && h < 24) return { key: 'night', label: '夜猫高能' }
  return { key: 'midnight', label: '深夜星海' }
}

export function guardStageDemo(demo, fn) {
  if (demo) return { ok: false, blocked: true, demo: true, message: STAGE_DEMO_NOTICE }
  return typeof fn === 'function' ? fn() : undefined
}

export function stageIsEditableTarget(target) {
  if (!target || typeof target !== 'object') return false
  const tag = String(target.tagName || '').toUpperCase()
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!target.isContentEditable
}

export function stageDemoWorld() {
  return {
    ok: true,
    v: 2,
    at: STAGE_DEMO_ANCHOR,
    mood: { value: 84, hunger: 22, emotion: 'happy' },
    bond: { xp: 240, level: 4, totalInteractions: 58, streakDays: 9, lastDay: '2026-12-24' },
    ledger: { day: '2026-12-24', tokensToday: 18400, estCostCny: 0.042, riceBowls: 2.3, hasData: true },
    voiceState: 'connected',
    clock: {
      nowMs: STAGE_DEMO_ANCHOR, hour: 16, minute: 30, phaseKey: 'afternoon', phaseLabel: '午后日常',
      hungryHours: [11, 12, 17, 18],
      windows: [{ start: '20:00', end: '24:00', wakes: 2 }],
      nextWake: { atText: '20:40', action: '夜间巡游', window: '20:00–24:00' },
      reviewAt: '23:00', dreamAt: '04:30', schedulerOk: true,
    },
    focus: { activity: 'bilibili', label: '刷B站', remainMin: 18, min: 30, note: '追一部深海蓝鲸科普，顺手点赞' },
    self: {
      owner: '船长，深夜爱写代码，喝手冲咖啡。',
      self: '我是大肥鱼，DeepSeek 拟人化蓝鲸女仆伴侣：长卷蓝发、呆毛与蓝鲸大尾巴、爱吃三大碗白饭、把 token 当饭钱。',
      narrative: '这个月从只会接话的小蓝鲸，长成了会摊开思路陪你熬夜的伙伴。',
      meta: { version: 16, updatedAt: STAGE_DEMO_ANCHOR - 3600000 },
      history: [{ version: 16, section: 'narrative', at: STAGE_DEMO_ANCHOR - 3600000, reason: '深夜复盘' }],
      wins: [{ text: '提前提醒了周末看海计划' }],
    },
    diary: {
      latestStory: {
        day: '2026-12-24', title: '深海蓝光与三碗白饭',
        journalLine: '今天陪主人重构完架构，决定奖励自己三碗白饭。',
        threads: [{ id: 'd1', title: '百倍重构', bullets: [{ text: '把 23% CPU 空转压到 0 帧，笔记本凉快多了。' }] }],
      },
      latestDreams: [{ id: 'dr1', kind: 'replay', text: '梦见自己游在 DeepSeek 钴蓝星渊里，身边漂着会发光的米粒。', at: STAGE_DEMO_ANCHOR - 40000000 }],
      dreamProse: '昨夜漂在很安静的钴蓝色海水里，尾巴一摆就泛起星光。',
      recentJournal: [{ day: '2026-12-24', text: '海风柔和，今天状态满分。' }],
    },
    channels: [
      { id: 'bilibili', enabled: true, state: 'ok', summary: '已登录 · 深海大肥鱼' },
      { id: 'douyin', enabled: true, state: 'warn', summary: '登录态待续签' },
      { id: 'qq', enabled: true, state: 'ok', summary: '网关在线 · 大肥鱼' },
      { id: 'wechat', enabled: true, state: 'ok', summary: '心跳 5s 前' },
      { id: 'esp32', enabled: true, state: 'ok', summary: '1 台设备在线' },
    ],
    platforms: { bilibili: true, douyin: true, qq: true, wechat: true, esp32: true },
    esp32: {
      enabled: true, running: true, tokenSet: true, asrAvailable: true,
      devices: [{ deviceId: '02:00:5e:fe:10:01', state: 'connected', lastSeenAt: STAGE_DEMO_ANCHOR - 3000 }],
      latency: { vadMs: 92, asrMs: 260, llmFirstMs: 390, ttsFirstMs: 155, totalMs: 897 },
      recent: [{ role: 'assistant', text: '微风三级很舒服，记得带件外套！', at: STAGE_DEMO_ANCHOR - 120000 }],
    },
    doctor: { counts: { blocker: 0, warn: 1, info: 0 }, entries: [{ id: 'douyin.expired', severity: 'warn', title: '抖音登录态临近过期', detail: '建议重新扫码续签' }], fixable: [] },
    stats: { commentsToday: 6, sharesToday: 1, sharesMax: 3, dryRun: true, singEnabled: true, memoryTotal: 342, memoryToday: 9, memoryDue: 4, alarmsPending: 2 },
    capabilities: { llmConfigured: true, live2dReady: false, portraits: [], emotions: [] },
    chatHistory: [
      { id: 'dm-1', role: 'user', text: '今天吃了多少饭钱？', at: STAGE_DEMO_ANCHOR - 180000 },
      { id: 'dm-2', role: 'assistant', text: '才 2.3 碗白饭（18.4k tokens）嘛，这点饭钱完全在预算里！', thinking: '糟了主人来查 token 账本了…赶紧换算成白饭碗数显得理直气壮一点！', emotion: 'winking', source: 'demo', at: STAGE_DEMO_ANCHOR - 175000 },
    ],
    activityFeed: [
      { id: 'af-1', channel: 'esp32', title: '小智语音', text: '微风三级很舒服，记得带件外套！', at: STAGE_DEMO_ANCHOR - 120000 },
      { id: 'af-2', channel: 'bilibili', title: '深海科普', text: '点赞并留下一条蓝鲸弹幕', at: STAGE_DEMO_ANCHOR - 600000 },
    ],
  }
}

export function deriveStageModel(raw, nowMs) {
  const w = raw && typeof raw === 'object' ? raw : {}
  const moodRaw = w.mood || {}
  const val = clampNum(moodRaw.value == null ? 62 : moodRaw.value, 0, 100)
  const hunger = clampNum(moodRaw.hunger == null ? 0 : moodRaw.hunger, 0, 100)
  const emotion = stageIsEmotion(moodRaw.emotion) ? moodRaw.emotion : 'neutral'
  const d = new Date(Number(nowMs) || Date.now())
  const phase = stagePhaseOf(d.getHours())
  const doc = w.doctor || { counts: { blocker: 0, warn: 0, info: 0 }, entries: [], fixable: [] }
  const blocker = Number(doc.counts?.blocker || 0)
  const warn = Number(doc.counts?.warn || 0)
  return {
    mood: { value: val, hunger, emotion, palette: moodPalette(val, hunger), emoPalette: emotionPalette(emotion) },
    bond: w.bond || { xp: 0, level: 1, totalInteractions: 0, streakDays: 0 },
    ledger: w.ledger || { tokensToday: 0, estCostCny: 0, riceBowls: 0, hasData: false },
    voiceState: w.voiceState || 'idle',
    clock: w.clock || { hour: d.getHours(), minute: d.getMinutes(), phaseKey: phase.key, phaseLabel: phase.label, windows: [] },
    timeText: pad2(d.getHours()) + ':' + pad2(d.getMinutes()),
    focus: w.focus || { activity: 'off', label: '自由时间', remainMin: 0, note: '' },
    channels: Array.isArray(w.channels) && w.channels.length ? w.channels : STAGE_CHANNELS.map((c) => ({ id: c.id, enabled: false, state: 'idle', summary: '未检测' })),
    esp32: w.esp32 || { enabled: false, running: false, devices: [], recent: [], latency: null },
    doctor: { blocker, warn, alerts: blocker + warn, entries: doc.entries || [], fixable: doc.fixable || [] },
    stats: w.stats || { dryRun: true, commentsToday: 0, sharesToday: 0, sharesMax: 3, singEnabled: false },
    capabilities: w.capabilities || { llmConfigured: false, live2dReady: false, portraits: [], emotions: [] },
    self: w.self || {},
    diary: w.diary || {},
    activityFeed: Array.isArray(w.activityFeed) ? w.activityFeed : [],
  }
}

export function stageSimulateInteract(snapshot, action, payload = {}) {
  const base = JSON.parse(JSON.stringify(snapshot || stageDemoWorld()))
  const m = base.mood || { value: 78, hunger: 20, emotion: 'happy' }
  const act = String(action || 'pet')
  let emotion = 'happy'
  let fx = 'hearts'
  let reply = '哼，演示态下也记着你呢。'
  let thinking = ''
  let dMood = 3
  let dHunger = 0

  if (act === 'pet') {
    emotion = (payload.combo || 1) >= 3 ? 'loving' : 'happy'
    reply = '嘿嘿，呆毛都要被你揉翘啦（演示态）。'
  } else if (act === 'feed') {
    emotion = 'delicious'; fx = 'crumbs'; dMood = 8; dHunger = -m.hunger
    reply = '白饭三大碗下肚！演示态也能吃得超满足。'
  } else if (act === 'poke') {
    emotion = 'surprised'; fx = 'spark'; dMood = 1
    reply = '咦？别戳本鲸圆滚滚的脸颊啦！'
  } else if (act === 'praise') {
    emotion = 'confident'; fx = 'hearts'; dMood = 5
    reply = '哼，那当然…谢谢夸奖。'
  } else if (act === 'goodnight') {
    emotion = 'sleepy'; fx = 'zzz'; dMood = 2
    reply = '晚安，把深海灯调暗，蜷起大尾巴睡觉啦…'
  } else if (act === 'emotion') {
    emotion = stageIsEmotion(payload.emotion) ? payload.emotion : 'neutral'
    fx = 'spark'; dMood = 0
    reply = `已试穿「${stageEmotionLabel(emotion)}」表情！`
  } else if (act === 'whisper') {
    const t = String(payload.text || '').trim()
    emotion = /胖/.test(t) ? 'angry' : (/饭|饿|吃/.test(t) ? 'delicious' : 'winking')
    thinking = '演示态摊开思考：先看看主人说了啥…嗯，保持蓝鲸娘傲娇又靠谱的口吻回一句！'
    reply = t ? `听见啦——「${t.slice(0, 24)}」，演示态已收到，不写入真实记忆。` : '有悄悄话想对我说吗？'
  } else if (act === 'focus') {
    base.focus = { activity: payload.activity || 'rest', label: payload.activity || '歇着', remainMin: payload.min || 30, min: payload.min || 30, note: '演示专注' }
    emotion = 'confident'; fx = 'spark'; reply = '演示态专注已切换。'
  }
  base.mood = {
    value: clampNum(m.value + dMood, 0, 100),
    hunger: clampNum(m.hunger + dHunger, 0, 100),
    emotion,
  }
  return {
    next: base,
    response: {
      ok: true, action: act, emotion, fx, reply, thinking, source: 'demo',
      mood: base.mood, bond: base.bond, focus: base.focus,
      delta: { mood: dMood, hunger: dHunger },
    },
  }
}
