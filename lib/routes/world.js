// 活体栖境（Living Sanctuary）后端路由：
//   GET  /dsh-feiyu/api/avatar/emotion?name=<emotion>   提供本机 21 枚 Live2D 情绪动图（严格白名单，零路径穿越）
//   GET  /dsh-feiyu/api/world                           单次聚合全视口栖境快照（情绪/生物钟/专注/自我/手账/通道/ESP32/动态流）
//   POST /dsh-feiyu/api/interact                        实时互动引擎（摸头/喂鱼干/戳一戳/夸夸/悄悄话/试表情/换专注/哄睡）
//   GET  /dsh-feiyu/api/stream                          SSE 实时神经总线（首包 hello / 实时 interact / 15s heartbeat）
//
// 所有路由经由 lib/index.js 的 route() 注册，强制过回环校验 + connection.requestRejection（fail-closed）。
import fs from 'node:fs'
import path from 'node:path'
import { dataPath, nightStatePath } from '../../tools/lib/paths.mjs'
import { focusSnapshot, writeFocus, normActivity, labelOf } from '../../tools/lib/focus.mjs'
import { platformOn } from '../../tools/lib/platforms.mjs'
import { readMemoryView } from '../memory-api.js'

export const AVATAR_EMOTIONS = Object.freeze([
  'angry', 'confident', 'confused', 'cool', 'crying', 'delicious', 'embarrassed',
  'funny', 'happy', 'kissy', 'laughing', 'loving', 'neutral', 'relaxed', 'sad',
  'shocked', 'silly', 'sleepy', 'surprised', 'thinking', 'winking',
])
const EMOTION_SET = new Set(AVATAR_EMOTIONS)

const HUNGRY_HOURS = [11, 12, 17, 18]

function readJsonSafe(file, fallback) {
  try {
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    if (!raw.trim()) return fallback
    return JSON.parse(raw)
  } catch { return fallback }
}

function moodFile() {
  return dataPath('mood.json')
}

function readMoodState() {
  const j = readJsonSafe(moodFile(), null)
  return {
    value: Number.isFinite(Number(j?.value)) ? Math.round(Number(j.value)) : 62,
    hunger: Number.isFinite(Number(j?.hunger)) ? Math.round(Number(j.hunger)) : 0,
    updatedAt: j?.updatedAt ?? null,
    day: String(j?.day || ''),
  }
}

function writeMoodState(next) {
  const st = {
    value: Math.max(0, Math.min(100, Math.round(Number(next.value) || 0))),
    hunger: Math.max(0, Math.min(100, Math.round(Number(next.hunger) || 0))),
    updatedAt: new Date().toISOString(),
    day: next.day || new Date().toLocaleDateString('sv-SE'),
  }
  try {
    fs.mkdirSync(dataPath(), { recursive: true })
    const tmp = moodFile() + '.tmp.' + process.pid + '.' + Date.now()
    fs.writeFileSync(tmp, JSON.stringify(st, null, 2) + '\n')
    try { fs.renameSync(tmp, moodFile()) } catch {
      fs.writeFileSync(moodFile(), JSON.stringify(st, null, 2) + '\n')
      try { fs.rmSync(tmp, { force: true }) } catch {}
    }
  } catch {}
  return st
}

function clockPhase(now = new Date()) {
  const h = now.getHours()
  if (h >= 6 && h < 10) return { key: 'dawn', label: '刚醒迷糊' }
  if (h >= 10 && h < 11) return { key: 'morning', label: '晨间清醒' }
  if (h >= 11 && h < 13) return { key: 'lunch', label: '午饭时刻' }
  if (h >= 13 && h < 17) return { key: 'afternoon', label: '午后日常' }
  if (h >= 17 && h < 20) return { key: 'dinner', label: '晚饭时刻' }
  if (h >= 20 && h < 24) return { key: 'night', label: '夜猫高能' }
  return { key: 'midnight', label: '深夜星海' }
}

function deriveEmotion(moodSt, hour, focusAct, recentOverride) {
  if (recentOverride && recentOverride.emotion && EMOTION_SET.has(recentOverride.emotion) && (Date.now() - recentOverride.at) < 45_000) {
    return recentOverride.emotion
  }
  if (focusAct === 'rest') return 'relaxed'
  if (hour >= 1 && hour < 6) return 'sleepy'
  if (moodSt.hunger >= 68) return 'delicious'
  if (moodSt.value >= 84) return 'happy'
  if (moodSt.value >= 72) return 'winking'
  if (moodSt.value <= 28) return 'sad'
  if (moodSt.value <= 42) return 'sleepy'
  if (focusAct === 'bilibili' || focusAct === 'douyin' || focusAct === 'binge') return 'funny'
  if (focusAct === 'web') return 'thinking'
  return 'neutral'
}

function pickFrom(arr, seed) {
  if (!arr.length) return ''
  return arr[Math.abs(seed) % arr.length]
}

function listAvailableEmotions() {
  const gifDir = dataPath('avatar', 'gif')
  const avail = []
  for (const name of AVATAR_EMOTIONS) {
    try {
      const st = fs.statSync(path.join(gifDir, name + '.gif'))
      if (st.isFile() && st.size > 0) avail.push(name)
    } catch {}
  }
  return avail
}

function computeNextWake(plan, windows, nowMs) {
  const slots = Array.isArray(plan?.slots) ? plan.slots : (Array.isArray(plan?.wakes) ? plan.wakes : [])
  const upcoming = slots
    .map((s) => {
      if (typeof s === 'number') return { atMs: s, action: '生物钟唤醒', window: '' }
      const at = Number(s?.at || s?.atMs || Date.parse(String(s?.time || s?.iso || ''))) || 0
      return { atMs: at, action: String(s?.action || s?.kind || '生物钟唤醒'), window: String(s?.window || '') }
    })
    .filter((s) => s.atMs > nowMs)
    .sort((a, b) => a.atMs - b.atMs)
  if (upcoming.length) {
    const u = upcoming[0]
    const d = new Date(u.atMs)
    const pad = (n) => String(n).padStart(2, '0')
    return { atMs: u.atMs, atText: `${pad(d.getHours())}:${pad(d.getMinutes())}`, action: u.action, window: u.window }
  }
  const first = Array.isArray(windows) && windows[0]
  if (first && first.start) {
    return { atMs: 0, atText: String(first.start), action: '下个作息窗口', window: `${first.start}–${first.end || '24:00'}` }
  }
  return null
}

function buildInteractReaction(action, payload, beforeMood, now) {
  const combo = Math.max(1, Math.min(20, Math.round(Number(payload?.combo) || 1)))
  const h = now.getHours()
  const seed = Math.floor(now.getTime() / 1000) + combo * 7
  const ownerNote = String(payload?.text || '').trim().slice(0, 140)

  switch (action) {
    case 'pet': {
      const dMood = combo >= 5 ? 5 : (combo >= 3 ? 4 : 3)
      const emotion = combo >= 5 ? 'kissy' : (combo >= 3 ? 'loving' : 'happy')
      const replies = combo >= 5
        ? ['好啦好啦头发都被你揉乱了…不过再摸一下也不是不行！', '哼哼，摸头连击达标，本鱼今天的心情直接拉满啦。']
        : combo >= 3
          ? ['唔…手心暖暖的，怎么越来越上头了。', '别停别停，正好摸到本鱼的舒服开关了！']
          : ['嘿嘿，被摸头了，耳朵尖有点热。', '嗯？今天突然这么温柔，算你加一分。', '顺毛成功，本鱼电量瞬间回升。']
      return { dMood, dHunger: 0, emotion, fx: 'hearts', reply: pickFrom(replies, seed) }
    }
    case 'feed': {
      const replies = beforeMood.hunger > 45
        ? ['咔嚓咔嚓——救鱼一命！脑子终于重新开始转了。', '小鱼干来得太及时了，差点就要去翻冰箱了！']
        : ['唔姆唔姆，虽然还不算太饿，但主人喂的绝不拒绝！', '香脆小鱼干签收成功，幸福度直接起飞。']
      return { dMood: 8, dHunger: -999, setHunger: Math.max(0, Math.min(12, Math.round(beforeMood.hunger * 0.2))), emotion: 'delicious', fx: 'crumbs', reply: pickFrom(replies, seed) }
    }
    case 'poke': {
      const emotion = combo >= 4 ? 'angry' : (combo >= 2 ? 'embarrassed' : 'surprised')
      const fx = combo >= 4 ? 'shake' : 'spark'
      const replies = combo >= 4
        ? ['喂！再戳脸颊真要炸毛咬人了啊！', '戳戳戳，再戳一下今天就把你的小鱼干全收缴！']
        : combo >= 2
          ? ['呜哇，别老戳同一个地方啦，脸会鼓起来的！', '干嘛呀，是不是闲着没事就想逗鱼玩？']
          : ['咦？突然戳我干嘛！吓一跳。', '哎呀，被偷袭了——我在认真发呆呢。']
      return { dMood: combo >= 4 ? -2 : 1, dHunger: 0, emotion, fx, reply: pickFrom(replies, seed) }
    }
    case 'praise': {
      const emotion = combo >= 2 ? 'confident' : 'winking'
      const replies = ['那是当然，也不看看是谁养出来的大肥鱼！', '哼哼，听见你夸我，尾巴尖都要翘到天上去了。', '收下这份夸奖，顺便记进今天的好心情里。']
      return { dMood: 5, dHunger: 0, emotion, fx: 'hearts', reply: pickFrom(replies, seed) }
    }
    case 'goodnight': {
      const replies = h >= 21 || h < 6
        ? ['好，那本鱼把灯光调暗一点…晚安，明天见。', '嗯…钻进水波里打个盹，梦里继续巡航。']
        : ['才这个点就要哄睡吗？好吧，陪你闭眼歇几分钟。', '收到，先切到低功耗打盹模式，呼呼…']
      return { dMood: 2, dHunger: 0, emotion: 'sleepy', fx: 'zzz', reply: pickFrom(replies, seed), setFocus: { activity: 'rest', min: 30, note: '被主人哄着歇一会儿' } }
    }
    case 'emotion': {
      const raw = String(payload?.emotion || payload?.name || '').trim().toLowerCase()
      const emo = EMOTION_SET.has(raw) ? raw : 'neutral'
      const lines = {
        happy: '这个开心表情怎么样，够不够元气？',
        loving: '比心模式已就位，只给你看这一秒。',
        kissy: 'mua——偷渡一个飞吻，不许截图！',
        winking: '眨眨眼，接收本鱼的秘密信号。',
        delicious: '满眼都是好吃的，快交出小鱼干！',
        laughing: '哈哈哈哈笑到差点在水里翻肚皮！',
        funny: '略略略，偶尔也想耍个宝。',
        silly: '放空中……脑内此刻是一片欢快的小气泡。',
        confident: '交给我吧，这点小事轻轻松松。',
        cool: '墨镜戴好，深海最酷的鱼就是我。',
        thinking: '唔……让本鱼好好琢磨一下这件事。',
        confused: '歪头？这句话的信息量好像有点大。',
        surprised: '哇！真的假的？展开说说！',
        shocked: '瞳孔地震！这情节我也没料到。',
        embarrassed: '别、别这么盯着看嘛，怪不好意思的。',
        relaxed: '漂在水面上晒太阳，今天节奏刚刚好。',
        sleepy: '哈欠……眼皮开始打架了。',
        sad: '有点蔫蔫的，需要摸摸头充电。',
        crying: '呜呜，眼泪要汇成小水洼了，快哄我。',
        angry: '鼓腮帮！本鱼现在非常有脾气。',
        neutral: '已切回日常待机状态，随时听你差遣。',
      }
      return { dMood: 0, dHunger: 0, emotion: emo, fx: emo === 'angry' ? 'shake' : (emo === 'sleepy' ? 'zzz' : 'spark'), reply: lines[emo] || '表情切换完成！' }
    }
    case 'focus': {
      const act = normActivity(payload?.activity || 'rest') || 'rest'
      const min = Math.max(0, Math.min(240, Math.round(Number(payload?.min) || 30)))
      const note = String(payload?.note || '').trim().slice(0, 120) || ('主人安排：' + labelOf(act))
      const emoMap = { bilibili: 'funny', douyin: 'winking', binge: 'happy', web: 'thinking', rest: 'relaxed', off: 'neutral' }
      return {
        dMood: 2, dHunger: 0,
        emotion: emoMap[act] || 'confident',
        fx: act === 'rest' ? 'zzz' : 'spark',
        reply: act === 'off' ? '好嘞，收工回到自由时间，随时等你叫我。' : `收到！接下来专注「${labelOf(act)}」${min ? min + ' 分钟' : ''}。`,
        setFocus: { activity: act, min, note },
      }
    }
    case 'whisper':
    default: {
      const t = ownerNote
      let emotion = 'winking'
      let fx = 'hearts'
      let dMood = 3
      let reply = t ? `听见啦——「${t.slice(0, 28)}${t.length > 28 ? '…' : ''}」，我已经悄悄记在心里了。` : '嗯？凑这么近，是不是有悄悄话想对我说？'
      if (/饿|吃|饭|鱼干|零食|奶茶|烧烤/.test(t)) {
        emotion = 'delicious'; fx = 'crumbs'; reply = '一提到吃的本鱼眼睛就亮了！记得按时吃饭，也分我一点！'
      } else if (/晚安|睡|困|累/.test(t)) {
        emotion = 'sleepy'; fx = 'zzz'; reply = '辛苦啦，早点歇着吧，剩下的事情交给我守夜。'
      } else if (/喜欢|爱|可爱|棒|好看|想你/.test(t)) {
        emotion = 'loving'; fx = 'hearts'; dMood = 5; reply = '唔…突然说这种话犯规啦！本鱼脸都红透了，我也最喜欢你。'
      } else if (/难过|烦|委屈|丧|崩溃/.test(t)) {
        emotion = 'relaxed'; fx = 'hearts'; dMood = 2; reply = '抱抱你，先不用硬撑，在水边慢慢喘口气，我一直都在。'
      } else if (/歌|唱|音乐/.test(t)) {
        emotion = 'happy'; fx = 'notes'; reply = '想听我唱歌啦？点开下面派活菜单就能让我为你唱一首哦♪'
      } else if (/哈哈|笑|搞笑|梗/.test(t)) {
        emotion = 'laughing'; fx = 'spark'; reply = '哈哈哈哈被你逗笑了，快再多讲两句！'
      } else if (/为什么|怎么|思考|计划/.test(t)) {
        emotion = 'thinking'; fx = 'spark'; reply = '嗯嗯，这个点子有意思，让本鱼顺着这条线索一起想想。'
      }
      return { dMood, dHunger: 0, emotion, fx, reply }
    }
  }
}

/**
 * 注册活体栖境路由（avatar/emotion、world、interact、stream）。
 * 返回 { dispose }，在宿主插件卸载时关闭所有 SSE 长连接与心跳定时器。
 */
export function registerWorldRoutes({
  route, json, readBody, readToolConfig, readCfgFile, getSchedStatus,
  connections, services, esp32Host, esp32ChannelLog, napcatDir, runDoctor,
}) {
  const sseClients = new Set()
  const recentFeed = []
  let lastInteract = null

  function pushFeed(item) {
    const entry = {
      id: 'ev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5),
      at: Date.now(),
      channel: String(item.channel || 'sanctuary'),
      kind: String(item.kind || 'interact'),
      title: String(item.title || '').slice(0, 60),
      text: String(item.text || '').slice(0, 180),
      emotion: String(item.emotion || ''),
    }
    recentFeed.unshift(entry)
    if (recentFeed.length > 30) recentFeed.length = 30
    return entry
  }

  function broadcast(eventName, data) {
    if (!sseClients.size) return
    const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`
    for (const res of Array.from(sseClients)) {
      try {
        if (res.writableEnded || res.destroyed) { sseClients.delete(res); continue }
        res.write(payload)
      } catch {
        sseClients.delete(res)
      }
    }
  }

  function buildClockPayload(cfg, now) {
    const ph = clockPhase(now)
    const plan = readJsonSafe(nightStatePath, null)
    const windows = Array.isArray(cfg?.night?.windows) ? cfg.night.windows : [{ start: '20:00', end: '24:00', wakes: 1 }]
    return {
      nowMs: now.getTime(),
      hour: now.getHours(),
      minute: now.getMinutes(),
      phaseKey: ph.key,
      phaseLabel: ph.label,
      hungryHours: HUNGRY_HOURS,
      windows,
      nextWake: computeNextWake(plan, windows, now.getTime()),
      reviewAt: '23:00',
      dreamAt: '04:30',
      schedulerOk: !!getSchedStatus?.()?.ok,
    }
  }

  async function buildWorldSnapshot() {
    const now = new Date()
    const cfg = readToolConfig ? readToolConfig() : {}
    const rawCfg = readCfgFile ? readCfgFile() : cfg
    const moodSt = readMoodState()
    const focus = focusSnapshot(now.getTime())
    const emotion = deriveEmotion(moodSt, now.getHours(), focus.activity, lastInteract)
    const clock = buildClockPayload(cfg, now)

    // 今日额度与统计
    const quota = readJsonSafe(dataPath('quota.json'), { log: [] })
    const today = now.toLocaleDateString('sv-SE')
    const todays = (quota.log ?? []).filter((x) => {
      try { return new Date(x.at).toLocaleDateString('sv-SE') === today } catch { return false }
    })

    // 自我画像、梦境、日故事、记忆概览（严格只读）
    const brainMode = rawCfg?.brain?.mode || 'shadow'
    const selfRes = readMemoryView('self', {}, { mode: brainMode, now: now.getTime() })
    const ovRes = readMemoryView('overview', {}, { mode: brainMode, now: now.getTime() })
    const storyRes = readMemoryView('story', {}, { mode: brainMode, now: now.getTime() })
    const dreamRes = readMemoryView('dream', { limit: 4 }, { mode: brainMode, now: now.getTime() })
    const journalRes = readMemoryView('journal', { limit: 6 }, { mode: brainMode, now: now.getTime() })

    // 通道 + 服务 + ESP32 + 医生
    let connSnap = null
    try { connSnap = connections?.snapshot?.() || null } catch {}
    let svcSnap = null
    try { svcSnap = services?.svcSnapshot?.() || null } catch {}
    let espSt = null
    try { espSt = esp32Host?.status?.() || null } catch {}
    let espRows = []
    try {
      const firstDev = espSt?.devices?.[0]?.deviceId || ''
      espRows = (esp32ChannelLog?.list?.(firstDev ? { deviceId: firstDev, limit: 12 } : { limit: 12 }) || []).slice(-12)
    } catch {}
    let latency = null
    for (let i = espRows.length - 1; i >= 0; i--) {
      if (espRows[i]?.meta?.latency) { latency = espRows[i].meta.latency; break }
    }

    let docSnap = { counts: { blocker: 0, warn: 0, info: 0 }, entries: [], fixable: [] }
    try {
      if (typeof runDoctor === 'function') docSnap = (await runDoctor()) || docSnap
    } catch {}

    let napcatQr = null
    try {
      const qrPath = path.join(napcatDir(), 'cache', 'qrcode.png')
      const st = fs.statSync(qrPath)
      const age = Date.now() - st.mtimeMs
      if (age < 15 * 60_000) napcatQr = { ageSec: Math.round(age / 1000) }
    } catch {}

    const platforms = rawCfg?.platforms || {}
    const channelKeys = ['bilibili', 'douyin', 'qq', 'wechat', 'esp32']
    const channels = channelKeys.map((id) => {
      const enabled = platformOn(rawCfg, id)
      const c = connSnap?.[id] || null
      let state = !enabled ? 'idle' : (c?.ok ? 'ok' : (c?.state || 'warn'))
      if (id === 'esp32') {
        state = !enabled ? 'idle' : (espSt?.running ? (espSt.tokenSet && espSt.asrAvailable ? 'ok' : 'warn') : 'off')
      }
      return {
        id,
        enabled,
        state,
        summary: String(c?.summary || c?.detail || (enabled ? (state === 'ok' ? '运行正常' : '待关注') : '未开启')).slice(0, 100),
      }
    })

    // 合并动态流（互动缓冲 + ESP32 最近语音）
    const mergedFeed = recentFeed.slice(0, 14)
    for (const r of espRows.slice(-4).reverse()) {
      mergedFeed.push({
        id: 'esp-' + String(r.at || r.ts || Math.random()),
        at: Number(r.at || r.ts) || Date.now(),
        channel: 'esp32',
        kind: 'voice',
        title: r.role === 'assistant' ? '小智回复' : '主人语音',
        text: String(r.text || '').slice(0, 120),
        emotion: '',
      })
    }
    mergedFeed.sort((a, b) => Number(b.at || 0) - Number(a.at || 0))

    return {
      ok: true,
      at: now.getTime(),
      mood: { ...moodSt, emotion },
      clock,
      focus,
      self: selfRes.ok ? selfRes.data : { owner: '', self: '', narrative: '', meta: { version: 0 }, history: [], wins: [] },
      diary: {
        latestStory: storyRes.ok ? storyRes.data : null,
        latestDreams: dreamRes.ok ? (dreamRes.data?.items || []).slice(0, 4) : [],
        dreamProse: dreamRes.ok ? (dreamRes.data?.prose || '') : '',
        recentJournal: journalRes.ok ? (journalRes.data?.lines || []).slice(0, 6) : [],
      },
      channels,
      platforms,
      services: svcSnap || {},
      qqQr: napcatQr,
      esp32: {
        enabled: platformOn(rawCfg, 'esp32'),
        running: !!espSt?.running,
        tokenSet: !!espSt?.tokenSet,
        asrAvailable: !!espSt?.asrAvailable,
        otaUrl: espSt?.otaUrl || '',
        devices: Array.isArray(espSt?.devices) ? espSt.devices : [],
        latency,
        recent: espRows,
        lastError: espSt?.lastError || null,
      },
      doctor: {
        counts: docSnap.counts || { blocker: 0, warn: 0, info: 0 },
        entries: Array.isArray(docSnap.entries) ? docSnap.entries.slice(0, 12) : [],
        fixable: Array.isArray(docSnap.fixable) ? docSnap.fixable : [],
      },
      stats: {
        commentsToday: todays.length,
        sharesToday: todays.filter((x) => x.share).length,
        sharesMax: cfg?.quota?.shareDaily ?? 3,
        dryRun: !!cfg?.guard?.dryRun,
        singEnabled: !!(rawCfg?.qq?.sing === true),
        memoryTotal: ovRes.ok ? Number(ovRes.data?.episodes?.total || 0) : 0,
        memoryToday: ovRes.ok ? Number(ovRes.data?.episodes?.today || 0) : 0,
        memoryDue: ovRes.ok ? Number(ovRes.data?.review?.due || 0) : 0,
        alarmsPending: ovRes.ok ? Number(ovRes.data?.alarms?.pending || 0) : 0,
      },
      emotions: listAvailableEmotions(),
      activityFeed: mergedFeed.slice(0, 16),
    }
  }

  // 每 15s 给已连接 SSE 客户端推送轻量心跳（不唤醒 LLM，不写盘）
  const heartbeatTimer = setInterval(() => {
    if (!sseClients.size) return
    try {
      const now = new Date()
      const cfg = readToolConfig ? readToolConfig() : {}
      const moodSt = readMoodState()
      const focus = focusSnapshot(now.getTime())
      broadcast('heartbeat', {
        at: now.getTime(),
        mood: { ...moodSt, emotion: deriveEmotion(moodSt, now.getHours(), focus.activity, lastInteract) },
        clock: buildClockPayload(cfg, now),
        focus,
      })
    } catch {}
  }, 15_000)
  if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref()

  // 1. 真实 21 情绪动图（严格白名单）
  route('/dsh-feiyu/api/avatar/emotion', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
    let name = ''
    try {
      const u = new URL(String(req.url || '/'), 'http://localhost')
      name = String(u.searchParams.get('name') || 'neutral').trim().toLowerCase()
    } catch { name = '' }
    if (!EMOTION_SET.has(name)) {
      json(res, 400, { ok: false, error: '不支持的情绪名称' })
      return
    }
    const gifFile = dataPath('avatar', 'gif', name + '.gif')
    let buf = null
    try { buf = fs.readFileSync(gifFile) } catch {}
    if (!buf || !buf.length) {
      json(res, 404, { ok: false, error: '该情绪动图尚未生成：' + name })
      return
    }
    res.writeHead(200, {
      'Content-Type': 'image/gif',
      'Content-Length': String(buf.length),
      'Cache-Control': 'public, max-age=3600',
    })
    res.end(buf)
  })

  // 2. 活体栖境聚合快照
  route('/dsh-feiyu/api/world', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
    json(res, 200, await buildWorldSnapshot())
  })

  // 3. 互动反馈引擎（写 mood.json / feiyu-focus.json + SSE 广播）
  route('/dsh-feiyu/api/interact', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const body = JSON.parse(await readBody(req) || '{}')
    const action = String(body.action || '').trim().toLowerCase()
    const allowed = new Set(['pet', 'feed', 'poke', 'praise', 'whisper', 'emotion', 'focus', 'goodnight'])
    if (!allowed.has(action)) {
      json(res, 400, { ok: false, error: '未知互动动作：' + action })
      return
    }
    const now = new Date()
    const before = readMoodState()
    const rx = buildInteractReaction(action, body, before, now)

    const nextHunger = rx.setHunger !== undefined
      ? rx.setHunger
      : Math.max(0, Math.min(100, before.hunger + (rx.dHunger || 0)))
    const nextValue = Math.max(0, Math.min(100, before.value + (rx.dMood || 0)))
    const savedMood = (rx.dMood !== 0 || rx.setHunger !== undefined)
      ? writeMoodState({ value: nextValue, hunger: nextHunger, day: before.day })
      : before

    let focus = focusSnapshot(now.getTime())
    if (rx.setFocus) {
      writeFocus(rx.setFocus.activity, rx.setFocus.min, rx.setFocus.note)
      focus = focusSnapshot(now.getTime())
    }

    lastInteract = { emotion: rx.emotion, at: now.getTime(), action }
    const actionTitle = {
      pet: '摸摸头', feed: '喂小鱼干', poke: '戳一戳', praise: '夸夸她',
      whisper: '悄悄话', emotion: '表情试穿', focus: '专注切换', goodnight: '哄睡晚安',
    }[action] || '互动'
    const feedEvent = pushFeed({
      channel: 'sanctuary',
      kind: action,
      title: actionTitle,
      text: rx.reply,
      emotion: rx.emotion,
    })

    const payload = {
      ok: true,
      action,
      at: now.getTime(),
      mood: { ...savedMood, emotion: rx.emotion },
      focus,
      emotion: rx.emotion,
      reply: rx.reply,
      fx: rx.fx,
      delta: { mood: savedMood.value - before.value, hunger: savedMood.hunger - before.hunger },
      event: feedEvent,
    }
    broadcast('interact', payload)
    json(res, 200, payload)
  })

  // 4. SSE 实时神经流
  route('/dsh-feiyu/api/stream', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
    let once = false
    try {
      const u = new URL(String(req.url || '/'), 'http://localhost')
      once = u.searchParams.get('once') === '1'
    } catch {}
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    })
    const hello = await buildWorldSnapshot()
    const frame = `event: hello\ndata: ${JSON.stringify({ at: hello.at, mood: hello.mood, clock: hello.clock, focus: hello.focus, stats: hello.stats })}\n\n`
    if (once || typeof res.write !== 'function') {
      res.end(frame)
      return
    }
    try { res.write(frame) } catch { return }
    sseClients.add(res)
    const cleanup = () => { sseClients.delete(res) }
    if (typeof req.on === 'function') {
      req.on('close', cleanup)
      req.on('error', cleanup)
    }
  })

  return {
    dispose() {
      clearInterval(heartbeatTimer)
      for (const res of Array.from(sseClients)) {
        try { res.end() } catch {}
      }
      sseClients.clear()
    },
  }
}
