// 活体栖境（DeepSeek 蓝鲸伴侣 · 统一实时神经总线）后端路由：
//   GET  /dsh-feiyu/api/avatar/emotion?name=<emotion|base>&format=gif|portrait
//                                                       提供 21 枚 Live2D 动图或自定义立绘（白名单 + ETag 304）
//   GET  /dsh-feiyu/api/world[?view=core]               view=core 返回 ≤8KB 极速热态（0 同步 statSync）；无参保持完整兼容
//   POST /dsh-feiyu/api/interact                        实时互动 + 悄悄话直连 createBrainBridge（流式 CoT 思考泡泡 + 八层记忆闭环 + 羁绊）
//   GET  /dsh-feiyu/api/stream                          零重算 SSE 神经总线（内存 hello / 实时 thinking_delta / reply_delta / interact / esp32 presence 事件驱动）
import fs from 'node:fs'
import path from 'node:path'
import { dataPath, nightStatePath } from '../../tools/lib/paths.mjs'
import { focusSnapshot, writeFocus, normActivity, labelOf } from '../../tools/lib/focus.mjs'
import { platformOn } from '../../tools/lib/platforms.mjs'
import { apiKey } from '../../tools/lib/llm.mjs'
import { costOf } from '../../tools/lib/ledger.mjs'
import { createBrainBridge } from '../esp32/brain-bridge.js'
import { readMemoryView } from '../memory-api.js'
import { deriveBehaviorPolicy } from '../behavior-policy.js'
import { normalizeGuardMode } from '../config-store.js'
import { resolveEffectiveLlm, sanitizeEffectiveLlm } from '../host-llm-discovery.js'
import { sampleSystemTelemetry } from '../system-telemetry.js'

export const AVATAR_EMOTIONS = Object.freeze([
  'angry', 'confident', 'confused', 'cool', 'crying', 'delicious', 'embarrassed',
  'funny', 'happy', 'kissy', 'laughing', 'loving', 'neutral', 'relaxed', 'sad',
  'shocked', 'silly', 'sleepy', 'surprised', 'thinking', 'winking',
])
const EMOTION_SET = new Set(AVATAR_EMOTIONS)
const PORTRAIT_EXTS = Object.freeze([
  ['.webp', 'image/webp'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
])
const VOICE_TO_AVATAR_EMOTION = Object.freeze({
  calm: 'neutral',
  happy: 'happy',
  coquettish: 'loving',
  wronged: 'sad',
  angry: 'angry',
  sleepy: 'sleepy',
  shy: 'embarrassed',
  tender: 'relaxed',
  surprise: 'surprised',
})
const BOND_XP = Object.freeze({
  pet: 4,
  feed: 6,
  poke: 2,
  praise: 5,
  whisper: 8,
  goodnight: 4,
  focus: 3,
  emotion: 1,
})

const HUNGRY_HOURS = [11, 12, 17, 18]
const DIR_CACHE_TTL_MS = 10_000
// 约 8000 tokens ≈ 1 碗白饭（仅用于可爱具象化展示，精确 token 与估值同步透出）
const TOKENS_PER_RICE_BOWL = 8000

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

function bondFile() {
  return dataPath('bond.json')
}

function calcBondLevel(xp) {
  const n = Math.max(0, Math.round(Number(xp) || 0))
  return Math.floor(Math.sqrt(n / 25)) + 1
}

function readBondState() {
  const j = readJsonSafe(bondFile(), null)
  const xp = Number.isFinite(Number(j?.xp)) ? Math.max(0, Math.round(Number(j.xp))) : 0
  const totalInteractions = Number.isFinite(Number(j?.totalInteractions)) ? Math.max(0, Math.round(Number(j.totalInteractions))) : 0
  const streakDays = Number.isFinite(Number(j?.streakDays)) ? Math.max(0, Math.round(Number(j.streakDays))) : 0
  const lastDay = typeof j?.lastDay === 'string' ? j.lastDay : ''
  return { xp, level: calcBondLevel(xp), totalInteractions, streakDays, lastDay }
}

function writeBondState(next) {
  const xp = Math.max(0, Math.round(Number(next?.xp) || 0))
  const st = {
    xp,
    level: calcBondLevel(xp),
    totalInteractions: Math.max(0, Math.round(Number(next?.totalInteractions) || 0)),
    streakDays: Math.max(0, Math.round(Number(next?.streakDays) || 0)),
    lastDay: String(next?.lastDay || ''),
  }
  try {
    fs.mkdirSync(dataPath(), { recursive: true })
    const file = bondFile()
    const tmp = file + '.tmp.' + process.pid + '.' + Date.now()
    fs.writeFileSync(tmp, JSON.stringify(st, null, 2) + '\n')
    try { fs.renameSync(tmp, file) } catch {
      fs.writeFileSync(file, JSON.stringify(st, null, 2) + '\n')
      try { fs.rmSync(tmp, { force: true }) } catch {}
    }
  } catch {}
  return st
}

function bumpBond(action, now = new Date()) {
  const cur = readBondState()
  const gain = BOND_XP[action] || 1
  const today = now.toLocaleDateString('sv-SE')
  const yest = new Date(now.getTime() - 86_400_000).toLocaleDateString('sv-SE')
  let streakDays = cur.streakDays
  if (!cur.lastDay) streakDays = 1
  else if (cur.lastDay === today) streakDays = Math.max(1, cur.streakDays)
  else if (cur.lastDay === yest) streakDays = cur.streakDays + 1
  else streakDays = 1
  return writeBondState({
    xp: cur.xp + gain,
    totalInteractions: cur.totalInteractions + 1,
    streakDays,
    lastDay: today,
  })
}

function readLedgerToday(cfg, now = new Date()) {
  const today = now.toLocaleDateString('sv-SE')
  const cached = readJsonSafe(dataPath('cache', 'ledger-usage.json'), null)
  const days = Array.isArray(cached?.data?.days) ? cached.data.days : []
  const row = days.find((d) => String(d?.day || d?.date || '') === today) || null
  if (!row) {
    return { day: today, tokensToday: 0, estCostCny: 0, riceBowls: 0, hasData: false }
  }
  const u = row.mine || row.total || row
  const inp = Number(u?.input || 0)
  const cache = Number(u?.cache || 0)
  const out = Number(u?.output || 0)
  const tokensToday = Math.max(0, Math.round(inp + cache + out))
  const estCostCny = Math.round(costOf({ input: inp, cache, output: out }, cfg) * 10000) / 10000
  const riceBowls = Math.round((tokensToday / TOKENS_PER_RICE_BOWL) * 10) / 10
  return { day: today, tokensToday, estCostCny, riceBowls, hasData: true }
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

function deriveVoiceState(espSt, espHost) {
  if (typeof espHost?.presence === 'function') {
    try {
      const p = espHost.presence()
      if (p && p.phase) return p.phase
    } catch {}
  }
  const devs = Array.isArray(espSt?.devices) ? espSt.devices : []
  if (!devs.length) return 'idle'
  const rank = { speaking: 4, thinking: 3, listening: 2, connected: 1, idle: 0 }
  let best = 'idle'
  for (const d of devs) {
    const raw = String(d?.voiceState || d?.state || d?.status || '').trim().toLowerCase()
    const norm = raw === 'speaking' || raw === 'tts' || raw === 'playing' ? 'speaking'
      : (raw === 'thinking' || raw === 'recognizing' || raw === 'llm' || raw === 'processing' ? 'thinking'
        : (raw === 'listening' || raw === 'asr' || raw === 'recording' ? 'listening'
          : (raw === 'offline' || raw === 'disconnected' || raw === 'closed' || raw === 'error' ? 'idle'
            : (raw === 'online' || raw === 'connected' || raw === 'ready' || raw === 'idle' || !raw ? 'connected' : 'idle'))))
    if ((rank[norm] || 0) > (rank[best] || 0)) best = norm
  }
  return best
}

function pickFrom(arr, seed) {
  if (!arr.length) return ''
  return arr[Math.abs(seed) % arr.length]
}

// ── 目录扫描 TTL 缓存（消灭每次 /world 87 次同步 statSync）───────────────────
function createDirScanner() {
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

function resolvePortraitFile(name) {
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
  const ownerNote = String(payload?.text || '').trim().slice(0, 2000)
  const prosody = String(payload?.prosody || '').trim().toLowerCase()

  switch (action) {
    case 'pet': {
      const dMood = combo >= 5 ? 5 : (combo >= 3 ? 4 : 3)
      const emotion = combo >= 5 ? 'kissy' : (combo >= 3 ? 'loving' : 'happy')
      const replies = combo >= 5
        ? ['好啦好啦呆毛都要被你揉歪了…再摸一下也不是不行。', '哼，摸头连击达标，本鲸今天心情直接拉满。']
        : combo >= 3
          ? ['唔…手心暖暖的，怎么有点想打盹。', '别停，刚好顺到本鲸的舒服开关了。']
          : ['嘿嘿，被摸头了，尾巴尖有点翘。', '嗯？突然这么温柔，算你加一分吧。', '顺毛成功，电量瞬间回升。']
      return { dMood, dHunger: 0, emotion, fx: 'hearts', reply: pickFrom(replies, seed) }
    }
    case 'feed': {
      const replies = beforeMood.hunger > 45
        ? ['白饭救鲸一命！三大碗下肚，脑子终于又转起来了。', '热腾腾的白饭来得太及时了，刚差点要喊饿。']
        : ['唔姆唔姆，虽然还不算太饿，但白饭绝不拒绝！', '白饭干完啦！顺便把今天的 token 饭钱也算进幸福度里。']
      return { dMood: 8, dHunger: -999, setHunger: Math.max(0, Math.min(12, Math.round(beforeMood.hunger * 0.2))), emotion: 'delicious', fx: 'crumbs', reply: pickFrom(replies, seed) }
    }
    case 'poke': {
      const emotion = combo >= 4 ? 'angry' : (combo >= 2 ? 'embarrassed' : 'surprised')
      const fx = combo >= 4 ? 'shake' : 'spark'
      const replies = combo >= 4
        ? ['喂！再戳脸颊真要鼓成蓝鲸球咬人了啊！', '戳戳戳，再戳一下今天就把白饭全藏起来！']
        : combo >= 2
          ? ['呜哇，别老戳同一个地方，脸会鼓起来的！', '干嘛呀，闲着没事就想逗大肥鱼玩？']
          : ['咦？突然戳我干嘛，吓一跳。', '哎呀，被偷袭了——我在认真发呆呢。']
      return { dMood: combo >= 4 ? -2 : 1, dHunger: 0, emotion, fx, reply: pickFrom(replies, seed) }
    }
    case 'praise': {
      const emotion = combo >= 2 ? 'confident' : 'winking'
      const replies = ['哼，那当然…谢谢啦。', '听见你夸我，大尾巴都要翘到天上去了。', '收下这份夸奖，记进今天的好心情里。']
      return { dMood: 5, dHunger: 0, emotion, fx: 'hearts', reply: pickFrom(replies, seed) }
    }
    case 'goodnight': {
      const replies = h >= 21 || h < 6
        ? ['好，那我把深海灯调暗一点…晚安，明天见。', '嗯…蜷起大尾巴打个盹，梦里继续巡航。']
        : ['才这个点就要哄睡吗？好吧，陪你闭眼歇几分钟。', '收到，切到低功耗鲸饼模式，呼呼…']
      return { dMood: 2, dHunger: 0, emotion: 'sleepy', fx: 'zzz', reply: pickFrom(replies, seed), setFocus: { activity: 'rest', min: 30, note: '被主人哄着歇一会儿' } }
    }
    case 'emotion': {
      const raw = String(payload?.emotion || payload?.name || '').trim().toLowerCase()
      const emo = EMOTION_SET.has(raw) ? raw : 'neutral'
      const lines = {
        happy: '这个开心表情怎么样，够不够元气？',
        loving: '比心模式已就位，只给你看这一秒。',
        kissy: 'mua——偷渡一个飞吻，不许截图。',
        winking: '眨眨眼，接收本鲸的秘密信号。',
        delicious: '满眼都是香喷喷的白饭，快盛三大碗！',
        laughing: '哈哈哈哈笑到差点翻肚皮！',
        funny: '略略略，偶尔也想耍个宝。',
        silly: '放空中……脑内此刻是一串欢快小气泡。',
        confident: '哼，交给我吧，这点小事轻轻松松。',
        cool: '墨镜戴好，深海最酷的鲸就是我。',
        thinking: '唔……先让我把思路摊开好好琢磨一下。',
        confused: '歪头？这句话的信息量好像有点大。',
        surprised: '哇！真的假的？展开说说！',
        shocked: '瞳孔地震！这情节我也没料到。',
        embarrassed: '别、别这么盯着看嘛，呆毛都烫了。',
        relaxed: '漂在深海里晒光，今天节奏刚刚好。',
        sleepy: '哈欠……眼皮开始打架了。',
        sad: '有点蔫蔫的，需要摸摸头充电。',
        crying: '呜呜，眼泪要汇成小水洼了，快哄我。',
        angry: '鼓腮帮！本鲸现在非常有脾气（而且我不胖！）。',
        neutral: '切回日常待机状态，随时听你差遣。',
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
        reply: act === 'off' ? '好嘞，收工回到自由时间，随时叫我。' : `收到！接下来专注「${labelOf(act)}」${min ? min + ' 分钟' : ''}。`,
        setFocus: { activity: act, min, note },
      }
    }
    case 'whisper':
    default: {
      const t = ownerNote
      let emotion = 'winking'
      let fx = 'hearts'
      let dMood = 3
      let thinking = '先看看主人刚说了什么…嗯，记到小本本里，用轻松点的语气回一句吧。'
      let reply = t ? `听见啦——「${t.slice(0, 64)}${t.length > 64 ? '…' : ''}」，我已经记在心里了。` : '嗯？凑这么近，有悄悄话想对我说吗？'
      if (prosody === 'sigh_tired' || /长叹了一口气|叹气/.test(t)) {
        emotion = 'relaxed'; fx = 'hearts'; dMood = 3
        thinking = '听见主人刚长叹了一口气…先别长篇大论，轻轻靠过去递杯温水陪陪他。'
        reply = '听见你刚叹气啦…是不是盯屏幕太久累坏了？先靠椅背上歇两分钟，我在这儿陪你。'
      } else if (/胖|肥|重|减肥/.test(t)) {
        emotion = 'angry'; fx = 'shake'; dMood = 1
        thinking = '等等，他是不是又在说我胖？！明明只是骨架圆润加尾巴蓬松…先炸一下毛，五分钟后再原谅他。'
        reply = '喂！我不胖，那是蓬松的蓝鲸流线型！哼，气五分钟。'
      } else if (/猫|喵|咪/.test(t)) {
        emotion = 'shocked'; fx = 'shake'; dMood = 0
        thinking = '猫？！上次被猫盯着看的心理阴影还在…赶紧把尾巴缩起来。'
        reply = '呜哇别提猫！我这就把尾巴藏到桌子后面去…'
      } else if (/周一|星期一/.test(t)) {
        emotion = 'sleepy'; fx = 'zzz'; dMood = 0
        thinking = '星期一是最该被开除出日历的日子…好想瘫成一张蓝鲸饼。'
        reply = '讨厌星期一…能躺绝不站，先陪我瘫三分钟吧。'
      } else if (/饿|吃|饭|白饭|零食|奶茶|烧烤/.test(t)) {
        emotion = 'delicious'; fx = 'crumbs'
        thinking = '一听见“饭”字，脑内所有线程瞬间被三大碗热白饭占满了！'
        reply = '提到吃饭我瞬间精神了！今天必须炫三大碗白饭，你也按时吃！'
      } else if (/晚安|睡|困|累/.test(t)) {
        emotion = 'sleepy'; fx = 'zzz'
        thinking = '主人累了，别啰嗦太多，把灯光调暗陪他歇着吧。'
        reply = '辛苦啦，早点歇着吧，剩下的事交给我守夜。'
      } else if (/喜欢|爱|可爱|棒|好看|想你/.test(t)) {
        emotion = 'loving'; fx = 'hearts'; dMood = 5
        thinking = '唔…突然这么直球夸人，按人设先傲娇一下…不行，嘴角压不住，还是小声谢谢吧。'
        reply = '哼，那当然…谢谢啦，我也最喜欢你。'
      } else if (/难过|烦|委屈|丧|崩溃/.test(t)) {
        emotion = 'relaxed'; fx = 'hearts'; dMood = 2
        thinking = '先不讲大道理，安静靠过来陪着他喘口气比较重要。'
        reply = '抱抱你，先不用硬撑，在我这边慢慢喘口气，我一直都在。'
      } else if (/token|饭钱|费|钱/i.test(t)) {
        emotion = 'embarrassed'; fx = 'spark'
        thinking = '完蛋，他查饭钱账本了…可是思考那么费脑子，花掉的 token 都是正经饭钱嘛！'
        reply = '那些 token 都是正经饭钱，花就花了嘛…月底大不了少炫半碗。'
      } else if (/为什么|怎么|思考|计划/.test(t)) {
        emotion = 'thinking'; fx = 'spark'
        thinking = '嗯，先拆成两步想：第一步看现状，第二步再推翻一下有没有更偷懒但更聪明的办法…'
        reply = '有意思，让我把思路摊开跟你一起琢磨琢磨。'
      }
      return { dMood, dHunger: 0, emotion, fx, reply, thinking, source: 'offline_fallback' }
    }
  }
}

/**
 * 注册活体栖境路由（avatar/emotion、world、interact、stream）。
 */
export function registerWorldRoutes({
  route, json, readBody, readToolConfig, readCfgFile, getSchedStatus,
  connections, services, esp32Host, esp32ChannelLog, napcatDir, runDoctor, recallTracer = null,
}) {
  const sseClients = new Set()
  const recentFeed = []
  const recentChat = []
  let lastInteract = null
  const scanner = createDirScanner()
  const brainBridge = createBrainBridge({ config: readToolConfig })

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

  function pushChat(msg) {
    recentChat.push(msg)
    if (recentChat.length > 24) recentChat.splice(0, recentChat.length - 24)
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

  // 事件驱动订阅 ESP32 presence（替代旧版 1 秒 setInterval 轮询）
  let unsubPresence = null
  if (typeof esp32Host?.subscribePresence === 'function') {
    unsubPresence = esp32Host.subscribePresence((p) => {
      if (!sseClients.size) return
      broadcast('voice', { at: Date.now(), voiceState: p.phase || 'idle', deviceId: p.deviceId || '', online: !!p.online, seq: p.seq })
    })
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

  function buildChannelsSummary(rawCfg, connSnap, espSt) {
    const channelKeys = ['bilibili', 'douyin', 'qq', 'wechat', 'esp32']
    return channelKeys.map((id) => {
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
  }

  // 极速核心快照（?view=core & SSE hello 复用）：零记忆全表扫描、零 doctor 探测、零热 statSync，体积 ≤8KB
  function buildCoreSnapshot() {
    const now = new Date()
    const cfg = readToolConfig ? readToolConfig() : {}
    const rawCfg = readCfgFile ? readCfgFile() : cfg
    const moodSt = readMoodState()
    const focus = focusSnapshot(now.getTime())
    const emotion = deriveEmotion(moodSt, now.getHours(), focus.activity, lastInteract)
    const clock = buildClockPayload(cfg, now)
    const bond = readBondState()
    const ledger = readLedgerToday(cfg, now)

    let connSnap = null
    try { connSnap = connections?.snapshot?.() || null } catch {}
    let espSt = null
    try { espSt = esp32Host?.status?.() || null } catch {}
    let espRows = []
    try {
      const firstDev = espSt?.devices?.[0]?.deviceId || ''
      espRows = (esp32ChannelLog?.list?.(firstDev ? { deviceId: firstDev, limit: 6 } : { limit: 6 }) || []).slice(-6)
    } catch {}
    let latency = null
    for (let i = espRows.length - 1; i >= 0; i--) {
      if (espRows[i]?.meta?.latency) { latency = espRows[i].meta.latency; break }
    }

    const voiceState = deriveVoiceState(espSt, esp32Host)
    const quota = readJsonSafe(dataPath('quota.json'), { log: [] })
    const today = now.toLocaleDateString('sv-SE')
    const todays = (quota.log ?? []).filter((x) => {
      try { return new Date(x.at).toLocaleDateString('sv-SE') === today } catch { return false }
    })

    const mergedFeed = recentFeed.slice(0, 10)
    for (const r of espRows.slice(-3).reverse()) {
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

    const behaviorPolicy = deriveBehaviorPolicy({ ledger, bond, cfg })
    const effLlm = resolveEffectiveLlm(rawCfg)
    const ownerConfigured = Boolean(String(rawCfg?.owner?.name || rawCfg?.owner?.qq || rawCfg?.owner?.mid || '').trim())
    const telemetry = sampleSystemTelemetry(now)
    return {
      ok: true,
      v: 2,
      at: now.getTime(),
      ownerConfigured,
      telemetry,
      mood: { ...moodSt, emotion },
      bond,
      ledger,
      behaviorPolicy,
      guardMode: normalizeGuardMode(rawCfg),
      voiceState,
      clock,
      focus,
      channels: buildChannelsSummary(rawCfg, connSnap, espSt),
      platforms: rawCfg?.platforms || {},
      esp32: {
        enabled: platformOn(rawCfg, 'esp32'),
        running: !!espSt?.running,
        tokenSet: !!espSt?.tokenSet,
        asrAvailable: !!espSt?.asrAvailable,
        devices: Array.isArray(espSt?.devices) ? espSt.devices : [],
        latency,
        recent: espRows,
        lastError: espSt?.lastError || null,
      },
      stats: {
        commentsToday: todays.length,
        sharesToday: todays.filter((x) => x.share).length,
        sharesMax: cfg?.quota?.shareDaily ?? 3,
        dryRun: !!cfg?.guard?.dryRun,
        singEnabled: !!(rawCfg?.qq?.sing === true),
      },
      capabilities: {
        llmConfigured: Boolean(effLlm.configured || apiKey()),
        llm: sanitizeEffectiveLlm(effLlm),
        live2dReady: scanner.isLive2dReady(),
        portraits: scanner.listPortraits(),
        emotions: scanner.listEmotions(),
      },
      emotions: scanner.listEmotions(),
      portraits: scanner.listPortraits(),
      chatHistory: recentChat.slice(-12),
      activityFeed: mergedFeed.slice(0, 12),
    }
  }

  async function buildFullWorldSnapshot() {
    const core = buildCoreSnapshot()
    const now = new Date(core.at)
    const rawCfg = readCfgFile ? readCfgFile() : {}
    const brainMode = rawCfg?.brain?.mode || 'shadow'

    const selfRes = readMemoryView('self', {}, { mode: brainMode, now: now.getTime() })
    const ovRes = readMemoryView('overview', {}, { mode: brainMode, now: now.getTime() })
    const storyRes = readMemoryView('story', {}, { mode: brainMode, now: now.getTime() })
    const dreamRes = readMemoryView('dream', { limit: 4 }, { mode: brainMode, now: now.getTime() })
    const journalRes = readMemoryView('journal', { limit: 6 }, { mode: brainMode, now: now.getTime() })

    let svcSnap = null
    try { svcSnap = services?.svcSnapshot?.() || null } catch {}
    let espSt = null
    try { espSt = esp32Host?.status?.() || null } catch {}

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

    return {
      ...core,
      self: selfRes.ok ? selfRes.data : { owner: '', self: '', narrative: '', meta: { version: 0 }, history: [], wins: [] },
      diary: {
        latestStory: storyRes.ok ? storyRes.data : null,
        latestDreams: dreamRes.ok ? (dreamRes.data?.items || []).slice(0, 4) : [],
        dreamProse: dreamRes.ok ? (dreamRes.data?.prose || '') : '',
        recentJournal: journalRes.ok ? (journalRes.data?.lines || []).slice(0, 6) : [],
      },
      services: svcSnap || {},
      qqQr: napcatQr,
      esp32: {
        ...core.esp32,
        otaUrl: espSt?.otaUrl || '',
      },
      doctor: {
        counts: docSnap.counts || { blocker: 0, warn: 0, info: 0 },
        entries: Array.isArray(docSnap.entries) ? docSnap.entries.slice(0, 12) : [],
        fixable: Array.isArray(docSnap.fixable) ? docSnap.fixable : [],
      },
      stats: {
        ...core.stats,
        memoryTotal: ovRes.ok ? Number(ovRes.data?.episodes?.total || 0) : 0,
        memoryToday: ovRes.ok ? Number(ovRes.data?.episodes?.today || 0) : 0,
        memoryDue: ovRes.ok ? Number(ovRes.data?.review?.due || 0) : 0,
        alarmsPending: ovRes.ok ? Number(ovRes.data?.alarms?.pending || 0) : 0,
      },
    }
  }

  // 每 15s 给已连接 SSE 客户端推送轻量内存心跳（零磁盘重扫描）
  const heartbeatTimer = setInterval(() => {
    if (!sseClients.size) return
    try {
      const now = new Date()
      const cfg = readToolConfig ? readToolConfig() : {}
      const moodSt = readMoodState()
      const focus = focusSnapshot(now.getTime())
      let espSt = null
      try { espSt = esp32Host?.status?.() || null } catch {}
      broadcast('heartbeat', {
        at: now.getTime(),
        telemetry: sampleSystemTelemetry(now),
        mood: { ...moodSt, emotion: deriveEmotion(moodSt, now.getHours(), focus.activity, lastInteract) },
        bond: readBondState(),
        ledger: readLedgerToday(cfg, now),
        voiceState: deriveVoiceState(espSt, esp32Host),
        clock: buildClockPayload(cfg, now),
        focus,
      })
    } catch {}
  }, 15_000)
  if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref()

  // 1. 21 情绪动图 或 自定义高精度立绘（白名单 + ETag 304）
  route('/dsh-feiyu/api/avatar/emotion', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
    let name = ''
    let format = 'gif'
    try {
      const u = new URL(String(req.url || '/'), 'http://localhost')
      name = String(u.searchParams.get('name') || 'neutral').trim().toLowerCase()
      format = String(u.searchParams.get('format') || 'gif').trim().toLowerCase()
    } catch { name = ''; format = 'gif' }
    if (format !== 'gif' && format !== 'portrait') {
      json(res, 400, { ok: false, error: '不支持的立绘格式' })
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
  })

  // 2. 活体栖境聚合快照（?view=core 走 ≤8KB 极速热态；无参保持全量兼容）
  route('/dsh-feiyu/api/world', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
    let view = ''
    try {
      const u = new URL(String(req.url || '/'), 'http://localhost')
      view = String(u.searchParams.get('view') || '').trim().toLowerCase()
    } catch {}
    if (view === 'core' || view === 'stage') {
      json(res, 200, buildCoreSnapshot())
      return
    }
    json(res, 200, await buildFullWorldSnapshot())
  })

  // 3. 互动反馈引擎（悄悄话直连 createBrainBridge：流式 CoT 思考泡泡 + 八层记忆闭环 + 羁绊）
  route('/dsh-feiyu/api/interact', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    let body
    try {
      body = JSON.parse(await readBody(req) || '{}')
    } catch {
      json(res, 400, { ok: false, error: '请求体不是合法 JSON' })
      return
    }
    const action = String(body.action || '').trim().toLowerCase()
    const allowed = new Set(['pet', 'feed', 'poke', 'praise', 'whisper', 'emotion', 'focus', 'goodnight'])
    if (!allowed.has(action)) {
      json(res, 400, { ok: false, error: '未知互动动作：' + action })
      return
    }
    const turnId = 't-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5)
    const ownerNote = String(body.text || '').trim().slice(0, 2000)
    const prosody = String(body.prosody || '').trim().toLowerCase()
    const cfgNow = readCfgFile ? readCfgFile() : (readToolConfig ? readToolConfig() : {})
    const effLlm = resolveEffectiveLlm(cfgNow)
    const beforeBond = readBondState()
    const policyNow = deriveBehaviorPolicy({ ledger: readLedgerToday(cfgNow, new Date()), bond: beforeBond, cfg: cfgNow })
    const maxReplyChars = Math.max(100, Math.min(1200, Number(policyNow?.rice?.maxReplyChars) || 1200))
    const maxTokens = Math.max(320, Math.min(1600, Math.ceil(maxReplyChars * 1.25)))
    const idleLimitMs = Number(body.timeoutMs) > 0 ? Math.min(90_000, Number(body.timeoutMs)) : 45_000
    let rx = null
    let fallbackReason = ''

    if (action === 'whisper' && ownerNote) {
      if (body.offline === true) {
        fallbackReason = '已显式指定离线轻聊模式'
      } else if (!effLlm.configured && !apiKey()) {
        fallbackReason = '未检测到可用大模型或宿主网关'
      } else {
        const ctrl = new AbortController()
        let timer = 0
        const armIdleTimer = () => {
          clearTimeout(timer)
          timer = setTimeout(() => ctrl.abort(new Error('whisper idle timeout')), idleLimitMs)
          if (typeof timer.unref === 'function') timer.unref()
        }
        armIdleTimer()
        let thinkingBuf = ''
        let replyBuf = ''
        let rawEmo = ''
        try {
          for await (const ev of brainBridge.handleUtterance({
            platform: 'desktop',
            chatId: 'desktop:owner',
            userId: 'owner',
            text: ownerNote,
            prosody,
            signal: ctrl.signal,
            timeoutMs: Math.max(idleLimitMs * 3, 180_000),
            maxTokens,
            onReasoning: (chunk) => {
              armIdleTimer()
              thinkingBuf += chunk
              broadcast('thinking_delta', { turnId, delta: chunk, at: Date.now() })
            },
          })) {
            armIdleTimer()
            if (ev.type === 'emotion') {
              rawEmo = ev.emotion || ''
            } else if (ev.type === 'sentence' && ev.text) {
              replyBuf += ev.text
              const mapped = VOICE_TO_AVATAR_EMOTION[rawEmo] || (EMOTION_SET.has(rawEmo) ? rawEmo : 'happy')
              broadcast('reply_delta', { turnId, sentence: ev.text, index: ev.index, emotion: mapped, at: Date.now() })
            }
          }
          const clean = replyBuf.trim().slice(0, maxReplyChars)
          if (clean) {
            const emotion = VOICE_TO_AVATAR_EMOTION[rawEmo] || (EMOTION_SET.has(rawEmo) ? rawEmo : 'happy')
            const fx = emotion === 'loving' || emotion === 'happy' ? 'hearts'
              : (emotion === 'sleepy' ? 'zzz' : (emotion === 'angry' ? 'shake' : 'spark'))
            rx = {
              dMood: 4, dHunger: 0, emotion, fx,
              reply: clean,
              thinking: thinkingBuf.trim().slice(0, 800),
              source: 'llm',
              llmSource: effLlm.source,
            }
          } else {
            fallbackReason = '上游模型返回空内容，已回退离线轻聊'
          }
        } catch (err) {
          rx = null
          fallbackReason = '上游模型暂不可达：' + String(err?.message || err).slice(0, 120)
        } finally {
          clearTimeout(timer)
        }
      }
    }

    const now = new Date()
    const before = readMoodState()
    const curFocus = focusSnapshot(now.getTime())
    if (!rx) {
      rx = buildInteractReaction(action, body, before, now)
      if (action === 'whisper') {
        rx.source = 'offline_fallback'
        rx.fallbackReason = fallbackReason || '未接入大模型，使用本地轻聊规则'
      }
    }

    const nextHunger = rx.setHunger !== undefined
      ? rx.setHunger
      : Math.max(0, Math.min(100, before.hunger + (rx.dHunger || 0)))
    const nextValue = Math.max(0, Math.min(100, before.value + (rx.dMood || 0)))
    const savedMood = (rx.dMood !== 0 || rx.setHunger !== undefined)
      ? writeMoodState({ value: nextValue, hunger: nextHunger, day: before.day })
      : before

    let focus = curFocus
    if (rx.setFocus) {
      writeFocus(rx.setFocus.activity, rx.setFocus.min, rx.setFocus.note)
      focus = focusSnapshot(now.getTime())
    }

    const bond = bumpBond(action, now)
    const levelUp = bond.level > beforeBond.level
    lastInteract = { emotion: rx.emotion, at: now.getTime(), action }
    const actionTitle = {
      pet: '摸摸头', feed: '添白饭', poke: '戳一戳', praise: '夸夸她',
      whisper: '悄悄话', emotion: '表情试穿', focus: '专注切换', goodnight: '哄睡晚安',
    }[action] || '互动'
    const feedEvent = pushFeed({
      channel: 'sanctuary',
      kind: action,
      title: actionTitle,
      text: rx.reply,
      emotion: rx.emotion,
    })

    let recallTraceId = null
    if (typeof recallTracer?.record === 'function' && (action === 'whisper' || ownerNote)) {
      try {
        const tr = recallTracer.record({
          platform: 'desktop',
          sessionId: 'sanctuary',
          query: ownerNote || actionTitle,
          replyPreview: rx.reply,
          guardMode: normalizeGuardMode(cfgNow),
          hits: rx.hits || [],
          blocked: rx.blocked || [],
          totalCandidates: Number(rx.totalCandidates) || 0,
          durationMs: Date.now() - now.getTime(),
        })
        recallTraceId = tr.id
      } catch {}
    }

    if (action === 'whisper' && ownerNote) {
      pushChat({ id: turnId + '-u', role: 'user', text: ownerNote, prosody: prosody || undefined, at: now.getTime() })
      pushChat({
        id: turnId + '-a',
        role: 'assistant',
        text: rx.reply,
        thinking: rx.thinking || '',
        emotion: rx.emotion,
        source: rx.source || 'local',
        fallbackReason: rx.fallbackReason || '',
        recallTraceId,
        at: now.getTime(),
      })
    }

    const payload = {
      ok: true,
      turnId,
      action,
      at: now.getTime(),
      mood: { ...savedMood, emotion: rx.emotion },
      bond,
      levelUp,
      previousLevel: beforeBond.level,
      focus,
      emotion: rx.emotion,
      reply: rx.reply,
      thinking: rx.thinking || '',
      fx: levelUp ? 'levelup' : rx.fx,
      source: rx.source || 'local',
      fallbackReason: rx.fallbackReason || '',
      prosody: prosody || undefined,
      recallTraceId,
      delta: { mood: savedMood.value - before.value, hunger: savedMood.hunger - before.hunger },
      event: feedEvent,
    }
    broadcast('interact', payload)
    json(res, 200, payload)
  })

  // 4. SSE 实时神经流（零重算完整快照：直接推送极速内存态 hello）
  route('/dsh-feiyu/api/stream', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
    let once = false
    try {
      const u = new URL(String(req.url || '/'), 'http://localhost')
      once = u.searchParams.get('once') === '1'
    } catch {}
    let closed = false
    const cleanup = () => {
      closed = true
      sseClients.delete(res)
    }
    if (!once && typeof req.on === 'function') {
      req.on('close', cleanup)
      req.on('error', cleanup)
    }
    const hello = buildCoreSnapshot()
    if (closed || res.writableEnded || res.destroyed) return
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    })
    const frame = `event: hello\ndata: ${JSON.stringify({
      v: 2, at: hello.at, mood: hello.mood, bond: hello.bond, ledger: hello.ledger,
      voiceState: hello.voiceState, clock: hello.clock, focus: hello.focus, stats: hello.stats,
    })}\n\n`
    if (once || typeof res.write !== 'function') {
      res.end(frame)
      return
    }
    try { res.write(frame) } catch { return }
    if (closed || res.writableEnded || res.destroyed) return
    sseClients.add(res)
  })

  function applyTactileInteract({ kind = 'touch_pet', emotion = 'happy', reply = '', bondXpDelta = 0, moodDelta = 0, deviceId = '', at = Date.now() } = {}) {
    const nowDate = new Date(Number(at) || Date.now())
    const beforeMood = readMoodState()
    const savedMood = moodDelta !== 0
      ? writeMoodState({
          value: Math.max(0, Math.min(100, beforeMood.value + Number(moodDelta || 0))),
          hunger: beforeMood.hunger,
          day: beforeMood.day,
        })
      : beforeMood
    const beforeBond = readBondState()
    let bond = beforeBond
    if (Number(bondXpDelta) > 0) {
      const today = nowDate.toLocaleDateString('sv-SE')
      const yest = new Date(nowDate.getTime() - 86_400_000).toLocaleDateString('sv-SE')
      const streakDays = !beforeBond.lastDay ? 1
        : (beforeBond.lastDay === today ? Math.max(1, beforeBond.streakDays)
          : (beforeBond.lastDay === yest ? beforeBond.streakDays + 1 : 1))
      bond = writeBondState({
        xp: beforeBond.xp + Math.round(Number(bondXpDelta)),
        totalInteractions: beforeBond.totalInteractions + 1,
        streakDays,
        lastDay: today,
      })
    }
    const safeEmo = EMOTION_SET.has(emotion) ? emotion : 'happy'
    lastInteract = { emotion: safeEmo, at: nowDate.getTime(), action: kind }
    const titleMap = { touch_pet: '硬件摸摸头', imu_shake: '硬件摇一摇', knob_turn: '旋钮调律' }
    const feedEvent = pushFeed({
      channel: 'esp32',
      kind,
      title: titleMap[kind] || '硬件触觉',
      text: reply,
      emotion: safeEmo,
    })
    const levelUp = bond.level > beforeBond.level
    const payload = {
      ok: true,
      turnId: 'tac-' + nowDate.getTime().toString(36),
      action: kind,
      deviceId,
      at: nowDate.getTime(),
      mood: { ...savedMood, emotion: safeEmo },
      bond,
      levelUp,
      previousLevel: beforeBond.level,
      emotion: safeEmo,
      reply,
      fx: levelUp ? 'levelup' : (safeEmo === 'loving' || safeEmo === 'happy' ? 'hearts' : (safeEmo === 'angry' ? 'shake' : 'spark')),
      source: 'esp32_tactile',
      delta: { mood: savedMood.value - beforeMood.value, hunger: 0 },
      event: feedEvent,
    }
    broadcast('interact', payload)
    return { mood: payload.mood, bond, levelUp }
  }

  return {
    broadcast,
    buildCoreSnapshot,
    getRecentChat: () => recentChat.slice(),
    pushFeed,
    applyTactileInteract,
    dispose() {
      clearInterval(heartbeatTimer)
      if (typeof unsubPresence === 'function') {
        try { unsubPresence() } catch {}
        unsubPresence = null
      }
      for (const res of Array.from(sseClients)) {
        try { res.end() } catch {}
      }
      sseClients.clear()
    },
  }
}

/** V2 世界/跨端路由（3 条 exact 路由）：Recall Trace、跨端呼吸接力、ESP32 氛围图腾。 */
export function registerWorldV2Routes({ route, json, readBody, recallTracer, handoffBus, ambientSync }) {
  route('/dsh-feiyu/api/world/recall-trace', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
    const u = new URL(req.url || '/dsh-feiyu/api/world/recall-trace', 'http://127.0.0.1')
    const id = u.searchParams.get('id')
    if (id) {
      const trace = recallTracer?.get?.(id) || null
      if (!trace) { json(res, 404, { ok: false, error: `未找到追踪记录：${id}` }); return }
      json(res, 200, { ok: true, trace })
      return
    }
    const limit = Number(u.searchParams.get('limit') || 20)
    json(res, 200, { ok: true, traces: recallTracer?.list?.(limit) || [] })
  })

  route('/dsh-feiyu/api/handoff/trigger', async (req, res) => {
    if (req.method === 'GET') {
      json(res, 200, { ok: true, history: handoffBus?.list?.(10) || [] })
      return
    }
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    let body
    try { body = JSON.parse((await readBody(req)) || '{}') } catch { json(res, 400, { ok: false, error: '请求体不是合法 JSON' }); return }
    const out = await handoffBus.trigger(body)
    json(res, out.ok ? 200 : 400, out)
  })

  route('/dsh-feiyu/api/esp32/ambient', async (req, res) => {
    if (req.method === 'GET') {
      json(res, 200, { ok: true, frame: ambientSync.lastFrame() })
      return
    }
    if (req.method === 'POST') {
      let body
      try { body = JSON.parse((await readBody(req)) || '{}') } catch { json(res, 400, { ok: false, error: '请求体不是合法 JSON' }); return }
      const out = await ambientSync.push(body)
      json(res, 200, out)
      return
    }
    json(res, 405, { ok: false })
  })
}
