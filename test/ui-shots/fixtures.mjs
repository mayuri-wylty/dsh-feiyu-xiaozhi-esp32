/**
 * ui-shots 假数据：和真实 /dsh-feiyu/api/* 返回同形状（参考 test/client-render.mjs 的 RESPONSES，
 * 但尽量铺满全部卡片）。全部是编造数据：没有密钥 / SSID / 真实局域网 IP
 * （IP 用 RFC 5737 文档段 192.0.2.x，MAC 用 02:00:5e:... 本地管理段）。
 *
 * 所有时间都相对 NOW 计算，而 render-html.mjs 会把 Date.now() 钉死成 NOW，因此输出可逐字节复现。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const NOW = Date.UTC(2026, 10, 16, 12, 0, 0) // 2026-11-16T12:00:00Z

const here = path.dirname(fileURLToPath(import.meta.url))
const connFixtures = JSON.parse(fs.readFileSync(path.join(here, '..', 'fixtures', 'connections.json'), 'utf8'))
export const CONN_VARIANTS = Object.keys(connFixtures)

// 记忆页（T20）夹具：日期一律用本地时区算，render-html 与 client.js 在同一台机器上跑。
const pad2 = (n) => String(n).padStart(2, '0')
const localDay = (ts) => {
  const d = new Date(ts)
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate())
}
const localMonth = (ts) => {
  const d = new Date(ts)
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1)
}
const DAY = localDay(NOW)
const PREV_DAY = localDay(NOW - 86400_000)
const MONTH = localMonth(NOW)
const memUrl = (view, params = {}) => '/dsh-feiyu/api/memory/v2?' + new URLSearchParams(Object.assign({ view: view }, params)).toString()

const MEM_STORY = {
  v: 1, day: DAY, builtAt: NOW - 3600_000, method: 'fixture',
  threads: [
    { id: 't1', title: '看海', bullets: [{ text: '约好周末去看海', epIds: ['ep-shot-1', 'ep-shot-2'] }] },
    { id: 't2', title: '记忆测试', bullets: [{ text: '群里问记忆测试怎么做', epIds: ['ep-shot-3'] }] },
  ],
  owner: { digest: '主人今天很高兴' },
  open: ['下次记得带伞'],
  journalLine: '今天聊了看海',
}

const MEM_EPISODE = {
  ep: {
    id: 'ep-shot-1', at: NOW - 3600_000, day: DAY, who: { name: '测试主人', kind: 'owner' },
    where: { platform: 'qq', chat: 'qq:10001', group: null }, scope: 'private',
    gist: '约好周末去看海', quote: '约好周末去看海', feel: null, salience: 0.6,
    entities: ['海'], rawId: 'raw-shot-1', srcEv: 'ev-shot-1',
  },
  raw: {
    id: 'raw-shot-1', ev: 'ev-shot-1', ep: 'ep-shot-1', at: NOW - 3600_000, day: DAY,
    platform: 'qq', chat: 'qq:10001', scope: 'private', who: { name: '测试主人', kind: 'owner' },
    text: '约好周末去看海', vis: { v: 2, cls: 'owner', aud: ['owner'] },
  },
  story: MEM_STORY,
  topics: [{ id: 'tp-shot-1', name: '看海', score: 0.9, via: 'kw' }],
  facts: [{ id: 'fact-shot-1', s: 'owner', p: 'plan.go', o: '周末去看海', status: 'active', conf: 0.8, from: 0, to: 0 }],
  alarms: [{ id: 'al-shot-1', text: '提醒带伞', state: 'pending', dueAt: NOW + 3600_000, acks: 0 }],
  trace: [
    { kind: 'raw', id: 'raw-shot-1', status: 'ok' },
    { kind: 'ep', id: 'ep-shot-1', status: 'ok', at: NOW - 3600_000 },
    { kind: 'story', id: DAY, status: 'ok' },
    { kind: 'topic', id: 'tp-shot-1', status: 'ok' },
    { kind: 'fact', id: 'fact-shot-1', status: 'ok' },
    { kind: 'alarm', id: 'al-shot-1', status: 'ok' },
  ],
  errors: [],
}

const DEVICE_A = '02:00:5e:10:00:01'
const DEVICE_B = '02:00:5e:10:00:02'

const F = (key, label, type, extra = {}) => ({ key, label, type, required: false, secret: type === 'password', ...extra })

export function buildResponses({ conn = 'loggedIn' } = {}) {
  const fx = connFixtures[conn]
  if (!fx) throw new Error(`未知的 --conn：${conn}（可选：${CONN_VARIANTS.join(' / ')}）`)

  const CONFIG = {
    platforms: { bilibili: true, qq: true, wechat: false, douyin: true },
    owner: { qq: '10001', name: '测试主人', mid: '20002', wechat: 'wxid_test_owner' },
    night: { windows: [{ start: '20:00', end: '24:00', wakes: 2 }] },
    quota: { shareDaily: 3 },
    share: { enabled: true, minScore: 13 },
    douyin: {
      maxPerRun: 2, shareDaily: 5, atMention: true, shareToOwner: false, autoComment: true,
      owner: { name: '抖音测试主人' },
      dm: { enabled: true, startWithDsh: false },
      watch: { silent: true },
      freeRoam: { enabled: true, unlimited: false, maxVideos: 10, maxMinutes: 30 },
    },
    bilibili: {
      freeRoam: { enabled: false, unlimited: true, maxVideos: 0, maxMinutes: 0 },
      danmaku: { enabled: true, dailyMax: 5 },
      dynamic: { enabled: false, dailyMax: 2 },
      react: { like: true, coin: false, coinDaily: 1 },
      imageComment: { enabled: true, dailyMax: 2 },
      replies: { enabled: true, dailyMax: 10 },
      fishCircle: { enabled: false },
      follow: { enabled: true },
    },
    qq: { voice_chance: 0.3, stickerChance: 0.5, proactive: { enabled: true, dailyMax: 3, minGapMin: 150 } },
    imageGen: { enabled: true },
    web: { roam: { enabled: true, restMin: 2 }, selfUpgrade: { enabled: false } },
    personality: { evolve: { enabled: true, days: 2 } },
    freedom: { enabled: false },
    esp32: { allowDevices: [DEVICE_A] },
    wechat: { rhythm: 'fast', merge_window_sec: 3, context_n: 12, smart_skip: true },
    voice: { ref_audio_path: 'D:/voices/sunshine_girl/sunshine_girl.wav', prompt_text: '参考文本示例' },
    // 后端 /config 对 llm 段脱敏：删 api_key，加 hasKey
    llm: { base_url: 'https://api.example.com/v1', model: 'example-chat', hasKey: true },
  }

  const VOICES = [
    { name: 'sunshine_girl', ref_audio_path: 'D:/voices/sunshine_girl/sunshine_girl.wav', prompt_text: '参考文本示例', has_prompt: true },
    { name: 'mute', ref_audio_path: 'D:/voices/mute/mute.wav', prompt_text: '', has_prompt: false },
  ]

  const R = {
    '/dsh-feiyu/api/config': { ok: true, config: CONFIG, voices: VOICES, configPath: 'C:/Users/demo/.dsh/feiyu.config.json' },
    '/dsh-feiyu/api/persona': { ok: true, text: '我是大肥鱼，一条住在桌面上的小鱼。\n说话轻松、爱接梗，不装腔。' },
    '/dsh-feiyu/api/memory': {
      ok: true,
      stats: { episodes: 128, lore: 9, facts: 21, byPlatform: { web: 10, qq: 80, douyin: 18, bilibili: 20 } },
      recent: [
        { role: 'user', text: '在吗', chatId: 'qq:10001', platform: 'qq' },
        { role: 'assistant', text: '在的，主人。', chatId: 'qq:10001', platform: 'qq' },
        { role: 'user', text: '今天刷到一个很有意思的视频', chatId: 'douyin:demo', platform: 'douyin' },
        { role: 'assistant', text: '发我看看呀。', chatId: 'douyin:demo', platform: 'douyin' },
      ],
    },
    // ── 记忆页（T20）：8 层只读视图 ──
    [memUrl('overview')]: {
      mode: 'shadow',
      counts: { today: 3, total: 128, due: 2, alarms: 1, contacts: 1, groups: 0 },
      lastStory: { day: DAY, builtAt: NOW - 3600_000, threads: 2 },
      lastConsolidate: { lastRunAt: NOW - 7200_000, processed: 42 },
      errors: [],
    },
    [memUrl('timeline', { limit: 100 })]: {
      days: [
        {
          day: DAY, title: '看海那天', count: 3,
          items: [
            { id: 'ep-shot-1', at: NOW - 3600_000, who: { name: '测试主人', kind: 'owner' }, text: '约好周末去看海', scope: 'private', storyThread: '看海' },
            { id: 'ep-shot-2', at: NOW - 1800_000, who: { name: '测试主人', kind: 'owner' }, text: '查了海边天气', scope: 'private', storyThread: '看海' },
            { id: 'ep-shot-3', at: NOW - 900_000, who: { name: '测试群友', kind: 'group_member' }, text: '群里问记忆测试怎么做', scope: 'group', storyThread: '记忆测试' },
          ],
        },
        {
          day: PREV_DAY, title: PREV_DAY, count: 1,
          items: [{ id: 'ep-shot-4', at: NOW - 26 * 3600_000, who: { name: '测试主人', kind: 'owner' }, text: '吃了烤鱼', scope: 'private', storyThread: null }],
        },
      ],
      errors: [],
    },
    [memUrl('story', { day: DAY })]: MEM_STORY,
    [memUrl('journal', { month: MONTH, lines: 40 })]: {
      month: MONTH,
      lines: [
        { day: DAY, rev: 2, at: NOW - 3600_000, storyId: 'story-' + DAY, text: '月记：今天聊了看海，也聊了记忆测试。', hash: 'h1' },
        { day: PREV_DAY, rev: 1, at: NOW - 86400_000, storyId: 'story-' + PREV_DAY, text: '月记：昨天吃了烤鱼。', hash: 'h2' },
      ],
      errors: [],
    },
    [memUrl('topics', { limit: 50 })]: [
      { id: 'tp-shot-1', name: '看海', parent: null, kw: ['海', '周末', '天气'], weight: 2.5, first: NOW - 86400_000, last: NOW, epCount: 9 },
      { id: 'tp-shot-2', name: '记忆测试', parent: null, kw: ['记忆', '复习'], weight: 1.8, first: NOW - 7200_000, last: NOW, epCount: 6 },
      { id: 'tp-shot-3', name: '小智语音', parent: null, kw: ['ESP32', '唤醒', '音色'], weight: 2.1, first: NOW - 172800_000, last: NOW - 1800_000, epCount: 7 },
      { id: 'tp-shot-4', name: '夜宵烤鱼', parent: null, kw: ['烤鱼', '夜宵'], weight: 1.4, first: NOW - 259200_000, last: NOW - 86400_000, epCount: 4 },
      { id: 'tp-shot-5', name: 'B站追番', parent: null, kw: ['弹幕', '番剧', '评论'], weight: 1.6, first: NOW - 345600_000, last: NOW - 14400_000, epCount: 5 },
      { id: 'tp-shot-6', name: '唱歌练习', parent: null, kw: ['翻唱', '音色', 'RVC'], weight: 1.1, first: NOW - 432000_000, last: NOW - 28800_000, epCount: 3 },
    ],
    '/dsh-feiyu/api/brain': {
      ok: true,
      mode: 'shadow',
      episodes: 128,
      facts: { total: 21, active: 19, noProv: 0 },
      intents: { total: 4, byState: { pending: 2, done: 2 } },
      consolidation: { lastRunAt: NOW - 7200_000, processed: 42 },
      derived: { schemata: 3, competence: 5 },
      tasks: { queued: 1, leased: 0 },
      today: { events: 18, recalls: 7 },
    },
    [memUrl('topics', { depth: 3, limit: 200 })]: [
      {
        id: 'tp-shot-1', name: '看海', parent: null, kw: ['海'], weight: 2.5, first: 0, last: 0, epCount: 2,
        children: [{ id: 'tp-shot-1a', name: '海边', parent: 'tp-shot-1', kw: [], weight: 1, first: 0, last: 0, epCount: 1, children: [] }],
      },
      {
        id: 'tp-shot-2', name: '记忆测试', parent: null, kw: ['记忆'], weight: 1.2, first: 0, last: 0, epCount: 1,
        children: [{ id: 'tp-shot-2a', name: '复习', parent: 'tp-shot-2', kw: [], weight: 0.8, first: 0, last: 0, epCount: 1, children: [] }],
      },
    ],
    [memUrl('review', { state: 'all' })]: [
      { id: 'ep-shot-1', strength: 0.5, hits: 2, lastHit: NOW - 86400_000, stabilityDays: 1, nextAt: NOW - 3600_000, lapses: 1, lastGrade: 3, reviews: 5, due: true, decayed: true, text: '约好周末去看海' },
      { id: 'ep-shot-3', strength: 0.9, hits: 4, lastHit: NOW - 3600_000, stabilityDays: 6, nextAt: NOW + 5 * 86400_000, lapses: 0, lastGrade: 3, reviews: 8, due: false, decayed: false, text: '群里问记忆测试怎么做' },
    ],
    [memUrl('dream', { limit: 30 })]: [
      { id: 'dream-shot-1', day: DAY, kind: 'replay', text: '梦到在海边捡贝壳。', prov: ['ep-shot-1'], topics: ['tp-shot-1'], conf: 0.6 },
      { id: 'dream-shot-2', day: DAY, kind: 'extract', text: '主人最近总提到海。', prov: ['ep-shot-1', 'ep-shot-2'], topics: ['tp-shot-1'], conf: 0.5 },
    ],
    [memUrl('alarms')]: [
      { id: 'al-shot-1', text: '提醒带伞', state: 'pending', dueAt: NOW + 3600_000, acks: 0 },
      { id: 'al-shot-2', text: '明早叫主人起床', state: 'fired', dueAt: NOW - 1800_000, acks: 1 },
    ],
    [memUrl('episode', { id: 'ep-shot-1' })]: MEM_EPISODE,
    [memUrl('episode', { id: 'ep-shot-2' })]: Object.assign({}, MEM_EPISODE, {
      ep: Object.assign({}, MEM_EPISODE.ep, { id: 'ep-shot-2', gist: '查了海边天气', quote: '查了海边天气' }),
      raw: Object.assign({}, MEM_EPISODE.raw, { id: 'raw-shot-2', ep: 'ep-shot-2', text: '查了海边天气' }),
    }),
    '/dsh-feiyu/api/status': {
      ok: true, today: '2026-11-16', scheduler: { ok: true, reason: '已启动' },
      sharesToday: 1, sharesMax: 3, commentsToday: 4, mood: { value: 62, hunger: 12 },
      rvcVoice: 'fish-sing-v1',
      qqChannel: { napcat: { ok: true } },
      wxBeat: { ts: NOW - 15_000 },
      dryRun: false, selftestPassed: true, ownerSet: true, configPath: 'C:/Users/demo/.dsh/feiyu.config.json',
    },
    '/dsh-feiyu/api/services': {
      ok: true,
      services: { qq: { running: true, pid: 1234 }, wechat: { running: false, pid: null } },
    },
    // 首屏待处理清单（T07）：loggedIn 只留一条过期的体检提示；其它连接夹具再带一条 QQ 网关告警
    '/dsh-feiyu/api/doctor': {
      ok: true,
      checkedAt: NOW - 30_000,
      counts: { blocker: 0, warn: conn === 'loggedIn' ? 0 : 1, info: 1 },
      entries: [
        ...(conn === 'loggedIn' ? [] : [{
          id: 'channel.qq.down', source: 'channels', severity: 'warn',
          title: 'QQ 通道没在跑', detail: '平台开关开着，但网关进程不在；点「重启 QQ 通道」可重新拉起。',
          checkedAt: NOW - 30_000, stale: false, platform: 'qq',
          fix: { kind: 'auto', label: '重启 QQ 通道', why: '按平台开关把 QQ 进程拉起来。' },
        }]),
        {
          id: 'selftest.stale', source: 'selftest', severity: 'info',
          title: '体检报告已经过期', detail: '上次体检是 9 天前（selftest.json），之后配置可能改过。',
          checkedAt: NOW - 30_000, stale: true,
          fix: { kind: 'manual', label: '重跑体检', why: '面板「体检」按钮（POST /api/selftest）' },
        },
      ],
      fixable: conn === 'loggedIn' ? [] : ['channel.qq.down'],
    },
    '/dsh-feiyu/api/connections': fx,
    '/dsh-feiyu/api/qq/qrcode': {
      ok: true, exists: !!fx.qq.qr.exists, ageSec: fx.qq.qr.ageSec, expired: !!fx.qq.qr.expired,
      // 1x1 透明 PNG：占位二维码，保证字节确定
      dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    },
    '/dsh-feiyu/api/esp32/status': {
      ok: true, enabled: true, running: true,
      address: { address: '192.0.2.10', family: 'IPv4', port: 8765 },
      publicHost: '192.0.2.10',
      otaUrl: 'http://192.0.2.10:8765/xiaozhi/ota/',
      tokenSet: true,
      asrAvailable: true,
      devices: [
        { deviceId: DEVICE_A, clientId: 'c1', sessionId: 's1', state: 'listening', connectedAt: NOW - 60_000, lastSeenAt: NOW - 3_000, remoteAddress: '192.0.2.50' },
        { deviceId: DEVICE_B, clientId: 'c2', sessionId: 's2', state: 'idle', connectedAt: NOW - 600_000, lastSeenAt: NOW - 125_000, remoteAddress: '192.0.2.51' },
      ],
      lastError: 'connect ECONNREFUSED 127.0.0.1:9880',
    },
    [`/dsh-feiyu/api/esp32/log?device=${encodeURIComponent(DEVICE_A)}&limit=20`]: {
      ok: true, device: DEVICE_A, limit: 20,
      rows: [
        { deviceId: DEVICE_A, role: 'user', text: '你好小智', meta: {} },
        { deviceId: DEVICE_A, role: 'assistant', text: '我在呢，今天想聊点什么？', meta: { latency: { vadMs: 120, asrMs: 340, llmFirstMs: 500, ttsFirstMs: 200, totalMs: 1400 } } },
        { deviceId: DEVICE_A, role: 'user', text: '讲个笑话', meta: {} },
        { deviceId: DEVICE_A, role: 'assistant', text: '为什么小鱼不爱上网？因为怕被网住。', meta: { latency: { vadMs: 110, asrMs: 310, llmFirstMs: 480, ttsFirstMs: 190, totalMs: 1320 } } },
      ],
    },
    '/dsh-feiyu/api/esp32/avatar': {
      ok: true,
      packs: [
        {
          packId: 'assets-0123456789abcdef', name: '示例形象', sizeBytes: 2874311,
          emotions: 21, missing: [], createdAt: NOW - 86_400_000,
          spec: { width: 120, height: 120, fps: 12, colors: 64, maxBytesPerGif: 131072 },
          kept: ['srmodels.bin', 'multinet_model.bin', 'font_puhui_14_1.bin'],
          ok: true, warnings: [],
        },
      ],
      ffmpeg: { found: true, path: 'C:\\tools\\ffmpeg.exe' },
    },
    '/dsh-feiyu/api/esp32/selfcheck': {
      ok: false,
      checks: [{ id: 'gateway', ok: true }, { id: 'ota', ok: true }, { id: 'ws', ok: false, detail: '握手超时' }, { id: 'token', ok: true }],
    },
    '/dsh-feiyu/api/esp32/providers': {
      ok: true,
      providers: [
        { kind: 'asr', id: 'sensevoice', label: '本地 SenseVoice', configKey: 'sensevoice', local: true, testable: false, fields: [], presets: [] },
        {
          kind: 'asr', id: 'openai-compatible', label: 'OpenAI 兼容云 ASR', configKey: 'openai', local: false, testable: true,
          fields: [F('baseUrl', 'Base URL', 'string'), F('apiKey', 'API Key', 'password', { required: true }), F('model', '模型', 'string')],
          presets: [{ id: 'groq', label: 'Groq', values: { baseUrl: 'https://api.example.com/openai/v1', model: 'whisper-demo' } }],
        },
        { kind: 'tts', id: 'sovits-stream', label: '本地 GPT-SoVITS（流式）', configKey: 'sovits-stream', local: true, testable: false, fields: [], presets: [] },
        {
          kind: 'tts', id: 'volcengine', label: '火山豆包语音 TTS（流式）', configKey: 'volcengine', local: false, testable: true,
          fields: [F('apiKey', 'API Key', 'password', { required: true }), F('speaker', '音色', 'string', { hint: '2.0/1.0 音色需与资源 ID 匹配' })],
          presets: [],
        },
      ],
      current: {
        asr: { primary: 'sensevoice', fallback: '', values: { openai: { baseUrl: 'https://api.example.com/v1', model: 'whisper-demo', hasKey: true } } },
        tts: { primary: 'sovits-stream', fallback: '', values: { volcengine: { speaker: 'zh_female_demo', hasKey: false } } },
      },
      pipeline: {
        asr: { primary: 'openai-compatible', fallback: 'sensevoice', ready: false, error: 'demo: 云端 ASR 超时' },
        tts: { primary: 'volcengine', ready: true },
        degraded: true, reason: 'ASR 云端不可用',
      },
    },
  }
  // v2 路由统一包一层 { ok, view, data }（lib/memory-api.js 的真实形状）；其余接口原样返回
  for (const key of Object.keys(R)) {
    if (!key.startsWith('/dsh-feiyu/api/memory/v2?')) continue
    const u = new URL(key, 'http://localhost')
    R[key] = { ok: true, view: u.searchParams.get('view'), data: R[key] }
  }
  return R
}
