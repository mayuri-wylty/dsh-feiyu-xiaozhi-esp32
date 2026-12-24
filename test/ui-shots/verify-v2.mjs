// 真机 Headless Edge + 真实 React 18.3.1 全视口双主题截图 + CDP P4/P5/P6 实时性能验证器
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT = path.join(ROOT, 'test', 'ui-shots', 'out', 'v2-verify')
fs.mkdirSync(OUT, { recursive: true })

const BROWSER = [
  process.env.UI_SHOTS_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].filter(Boolean).find((p) => fs.existsSync(p))
if (!BROWSER) { console.error('找不到 Edge/Chrome'); process.exit(2) }

const reactJs = fs.readFileSync(path.join(ROOT, 'node_modules/react/umd/react.production.min.js'), 'utf8')
const reactDomJs = fs.readFileSync(path.join(ROOT, 'node_modules/react-dom/umd/react-dom.production.min.js'), 'utf8')
const clientJs = fs.readFileSync(path.join(ROOT, 'client.js'), 'utf8')

// 合成 260 节点 / 600 边记忆星海夹具 + 完整栖境/设置夹具（零外网、零真实写）
function buildStressGalaxy() {
  const topics = ['深海蓝鲸', '白饭与饭钱', '深夜重构', '小智语音', '周末看海', '开源灵感', '咖啡笔记', '音乐翻唱'].map((name, i) => ({
    id: 'tp-' + i, kind: 'topic', label: name, epCount: 16 - i, kw: [name], strength: 1,
  }))
  const plats = ['bilibili', 'qq', 'wechat', 'douyin', 'esp32', 'desktop']
  const nodes = [...topics]
  const edges = []
  const now = Date.now()
  for (let i = 0; i < 220; i++) {
    const tp = topics[i % topics.length]
    const id = 'ep-' + i
    nodes.push({
      id, kind: 'episode', label: tp.label + ' #' + i, summary: '关于' + tp.label + '的互动记忆片段 #' + i,
      at: now - i * 3600_000, day: '2026-12-24', platform: plats[i % plats.length],
      salience: 0.3 + (i % 7) * 0.1, strength: i % 9 === 0 ? 0.42 : 0.9, due: i % 9 === 0, topics: [tp.id],
    })
    edges.push({ from: id, to: tp.id, kind: 'topic' })
    if (i > 0 && i % 3 === 0) edges.push({ from: id, to: 'ep-' + (i - 1), kind: 'relates' })
  }
  for (let i = 0; i < 24; i++) {
    const id = 'f-' + i
    nodes.push({ id, kind: 'fact', label: '偏好记录 #' + i, conf: 0.85, epIds: ['ep-' + (i * 5)], strength: 1 })
    edges.push({ from: id, to: 'ep-' + (i * 5), kind: 'evidence' })
  }
  for (let i = 0; i < 8; i++) {
    const id = 'd-' + i
    nodes.push({ id, kind: 'dream', label: '蓝鲸梦境 #' + i, text: '梦见深海蓝光与白饭星辰', at: now - i * 86400_000, conf: 0.8, prov: ['ep-' + (i * 10)], strength: 1 })
    edges.push({ from: id, to: 'ep-' + (i * 10), kind: 'dream-prov' })
  }
  return { nodes, edges, stats: { totalNodes: nodes.length, totalEdges: edges.length, episodes: 342, today: 9, due: 4, alarms: 2, mode: 'live' } }
}

const STRESS_GALAXY = buildStressGalaxy()

function makeLiveHtml() {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Feiyu V2 Live Verify</title>
<style>
html,body{margin:0;padding:0;height:100%;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC",sans-serif;background:#f4f8ff;color:#0f172a}
html[data-theme=dark],html[data-theme=dark] body{background:#050a17;color:#eef4ff}
#app{display:flex;width:100%;height:100%}
#side{width:184px;flex:none;background:#0d1424;color:#dce6f8;padding:12px 10px;display:flex;flex-direction:column;gap:6px;border-right:1px solid rgba(148,184,255,.14)}
#side button{height:34px;border-radius:10px;border:1px solid rgba(148,184,255,.16);background:rgba(255,255,255,.04);color:#e6eefc;text-align:left;padding:0 10px;font-size:12.5px;cursor:pointer}
#side button.on{background:#3b5ef6;border-color:#3b5ef6;color:#fff}
#main{flex:1;min-width:0;height:100%;overflow:auto}
body.no-side #side{display:none}
</style>
</head><body>
<div id="app">
  <aside id="side">
    <div style="font-size:11.5px;opacity:.65;padding:2px 6px 6px">DSH 宿主（实机验证）</div>
    <button data-entry="stage">大肥鱼 · 世界</button>
    <button data-entry="memory">大肥鱼 · 记忆</button>
    <button data-entry="settings">大肥鱼 · 设置</button>
    <button data-entry="exit">退出面板</button>
  </aside>
  <div id="main"></div>
</div>
<script>
const qs = new URLSearchParams(location.search);
const theme = qs.get('theme') || 'dark';
document.documentElement.setAttribute('data-theme', theme);
if (qs.get('noside') === '1') document.body.classList.add('no-side');

// 性能与请求探针（真实计数）
window.__metrics = { requests: [], sseCount: 0, sseActive: 0, rafCalls: 0, errors: [] };
window.addEventListener('error', (e) => window.__metrics.errors.push(String(e.message || e)));
const origRaf = window.requestAnimationFrame.bind(window);
window.__nativeRAF = origRaf;
window.requestAnimationFrame = (cb) => { window.__metrics.rafCalls++; return origRaf(cb); };

const NOW = Date.now();
const STRESS_GALAXY = ${JSON.stringify(STRESS_GALAXY)};
const WORLD_CORE = {
  ok: true, v: 2, at: NOW,
  mood: { value: 86, hunger: 18, emotion: 'happy' },
  bond: { xp: 260, level: 4, totalInteractions: 64, streakDays: 11 },
  ledger: { day: '2026-12-24', tokensToday: 18400, estCostCny: 0.042, riceBowls: 2.3, hasData: true },
  voiceState: 'listening',
  clock: { nowMs: NOW, hour: 16, minute: 35, phaseKey: 'afternoon', phaseLabel: '午后日常', windows: [{ start: '20:00', end: '24:00', wakes: 2 }], nextWake: { atText: '20:40' }, reviewAt: '23:00', dreamAt: '04:30', schedulerOk: true },
  focus: { activity: 'bilibili', label: '刷B站', remainMin: 18, min: 30, note: '追一部深海蓝鲸科普' },
  channels: [
    { id: 'bilibili', enabled: true, state: 'ok', summary: '已登录 · 深海大肥鱼' },
    { id: 'douyin', enabled: true, state: 'warn', summary: '登录态待续签' },
    { id: 'qq', enabled: true, state: 'ok', summary: '网关在线 · 大肥鱼' },
    { id: 'wechat', enabled: true, state: 'ok', summary: '心跳 5s 前' },
    { id: 'esp32', enabled: true, state: 'ok', summary: '1 台设备在线' },
  ],
  platforms: { bilibili: true, douyin: true, qq: true, wechat: true, esp32: true },
  esp32: { enabled: true, running: true, tokenSet: true, asrAvailable: true, devices: [{ deviceId: '02:00:5e:10:00:01', state: 'listening', lastSeenAt: NOW - 3000 }], latency: { vadMs: 92, asrMs: 260, llmFirstMs: 390, ttsFirstMs: 155, totalMs: 897 }, recent: [{ role: 'assistant', text: '微风三级很舒服，记得带件外套！', at: NOW - 60000 }] },
  doctor: { counts: { blocker: 0, warn: 1, info: 0 }, entries: [{ id: 'douyin.expired', severity: 'warn', title: '抖音登录态待续签', detail: '建议重新扫码' }], fixable: [] },
  stats: { dryRun: true, commentsToday: 7, sharesToday: 1, sharesMax: 3, singEnabled: true, memoryTotal: 342, memoryToday: 9, memoryDue: 4, alarmsPending: 2 },
  capabilities: { llmConfigured: true, live2dReady: false, portraits: [], emotions: [] },
  chatHistory: [
    { id: 'c1', role: 'user', text: '今天吃了多少饭钱？', at: NOW - 120000 },
    { id: 'c2', role: 'assistant', text: '才 2.3 碗白饭（18.4k tokens）嘛，这点饭钱完全在预算里！', thinking: '糟了主人来查 token 账本了…赶紧换算成白饭碗数显得理直气壮一点！', emotion: 'winking', at: NOW - 115000 },
  ],
  activityFeed: [
    { id: 'f1', channel: 'esp32', title: '小智语音', text: '微风三级很舒服，记得带件外套！', at: NOW - 60000 },
    { id: 'f2', channel: 'bilibili', title: '深海科普', text: '点赞并留下一条蓝鲸弹幕', at: NOW - 300000 },
  ],
};
const SETTINGS_BOOT = {
  ok: true, at: NOW,
  configResp: {
    ok: true,
    config: {
      platforms: { bilibili: true, douyin: true, qq: true, wechat: false, esp32: true },
      owner: { qq: '10001', name: '船长', mid: '20002', wechat: 'wxid_owner' },
      night: { windows: [{ start: '20:00', end: '24:00', wakes: 2 }] },
      quota: { shareDaily: 3 },
      douyin: { maxPerRun: 2, shareDaily: 5, autoComment: true, dm: { enabled: true }, watch: { silent: true }, owner: { name: '船长' } },
      qq: { voice_chance: 0.3, stickerChance: 0.5, proactive: { enabled: true, dailyMax: 3, minGapMin: 150 } },
      voice: { ref_audio_path: 'sunshine_girl.wav' },
      llm: { base_url: 'https://api.deepseek.com/v1', model: 'deepseek-reasoner', hasKey: true },
      wechat: { rhythm: 'fast', merge_window_sec: 3, context_n: 12, smart_skip: true },
      guard: { dryRun: true },
      esp32: { allowDevices: ['02:00:5e:10:00:01'] },
    },
    voices: [{ name: 'sunshine_girl', ref_audio_path: 'sunshine_girl.wav', prompt_text: '你好', has_prompt: true }],
  },
  persona: '我是大肥鱼，DeepSeek 拟人化的蓝鲸伴侣。圆滚滚、蓝白配色、爱吃三大碗白饭，把 token 当饭钱。',
  status: { ok: true, dryRun: true, scheduler: { ok: true } },
  services: { qq: { running: true }, wechat: { running: false } },
  connections: {
    bilibili: { loggedIn: true, name: '深海大肥鱼', mid: '123456' },
    douyin: { loggedIn: true, nickname: '深海大肥鱼' },
    qq: { gateway: { ok: true }, loggedIn: true, nickname: '大肥鱼', uin: '10001' },
    wechat: { alive: true },
    esp32: { enabled: true, running: true, devices: [{ deviceId: '02:00:5e:10:00:01' }] },
  },
  doctor: { counts: { blocker: 0, warn: 0, info: 1 }, entries: [{ id: 'selftest.stale', severity: 'info', title: '体检报告已过期', detail: '上次体检是 9 天前' }], fixable: [] },
  esp32: {
    status: { ok: true, enabled: true, running: true, tokenSet: true, asrAvailable: true, otaUrl: 'http://192.0.2.10:8765/xiaozhi/ota/', devices: [{ deviceId: '02:00:5e:10:00:01', lastSeenAt: NOW - 4000 }] },
    providers: { providers: [{ kind: 'asr', id: 'sensevoice', label: '本地 SenseVoice', local: true, fields: [] }, { kind: 'tts', id: 'volcengine', label: '火山豆包 TTS', local: false, testable: true, configKey: 'volcengine', fields: [{ key: 'apiKey', label: 'API Key', secret: true, type: 'password', required: true }] }], current: { asr: { primary: 'sensevoice' }, tts: { primary: 'volcengine', values: { volcengine: { hasKey: true } } } }, pipeline: { asr: { primary: 'sensevoice', ready: true }, tts: { primary: 'volcengine', fallback: 'sovits-stream', ready: true } } },
    avatar: { ok: true, packs: [{ packId: 'assets-0123456789abcdef', name: '深海蓝鲸形象包', ok: true }] },
  },
};

window.fetch = async (url, init) => {
  const m = String((init && init.method) || 'GET').toUpperCase();
  window.__metrics.requests.push({ method: m, url: String(url) });
  const u = String(url);
  const ok = (obj) => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(obj), json: async () => obj });
  if (u.includes('/world')) return ok(WORLD_CORE);
  if (u.includes('/settings/bootstrap')) return ok(SETTINGS_BOOT);
  if (u.includes('/memory/v2?view=galaxy')) return ok({ ok: true, view: 'galaxy', data: STRESS_GALAXY });
  if (u.includes('/memory/v2?view=overview')) return ok({ ok: true, view: 'overview', data: { episodes: { total: 342, today: 9 }, review: { due: 4 }, alarms: { pending: 2 } } });
  if (u.includes('/memory/v2?view=timeline')) return ok({ ok: true, view: 'timeline', data: { items: STRESS_GALAXY.nodes.filter(n => n.kind === 'episode').slice(0, 30) } });
  if (u.includes('/memory/v2?view=self')) return ok({ ok: true, view: 'self', data: { self: '我是大肥鱼，DeepSeek 拟人化蓝鲸伴侣。', narrative: '最近一个月和你一起把系统升维了 100 倍。' } });
  if (u.includes('/memory/v2?view=alarms')) return ok({ ok: true, view: 'alarms', data: { items: [{ id: 'a1', text: '晚上八点记得吃晚饭', state: 'pending' }] } });
  if (u.includes('/interact')) return ok({ ok: true, action: 'pet', emotion: 'loving', reply: '嘿嘿，被摸头了，尾巴尖开心晃动！', thinking: '被主人摸头了，保持傲娇还是直接开心？算了，直接开心吧！', fx: 'hearts', mood: { value: 90, hunger: 18, emotion: 'loving' }, bond: WORLD_CORE.bond, delta: { mood: 4, hunger: 0 }, event: { id: 'ev-live-1', channel: 'sanctuary', title: '摸头', text: '嘿嘿', at: Date.now() } });
  return ok({ ok: true });
};

window.EventSource = class MockES {
  constructor(url) {
    this.url = url; this._l = {};
    window.__metrics.sseCount++; window.__metrics.sseActive++;
    setTimeout(() => {
      const fns = this._l.hello || [];
      for (const fn of fns) fn({ data: JSON.stringify({ v: 2, at: Date.now(), mood: WORLD_CORE.mood, bond: WORLD_CORE.bond, ledger: WORLD_CORE.ledger, voiceState: 'listening', clock: WORLD_CORE.clock, focus: WORLD_CORE.focus, stats: WORLD_CORE.stats }) });
    }, 10);
  }
  addEventListener(k, fn) { (this._l[k] ||= []).push(fn); }
  close() { if (!this._closed) { this._closed = true; window.__metrics.sseActive--; } }
};

window.__ModuleLoader__ = { load(spec) { window.__feiyuSpec = spec; } };
</script>
<script>${reactJs}</script>
<script>${reactDomJs}</script>
<script>${clientJs}</script>
<script>
const slots = {};
const mod = window.__feiyuSpec.factory((n) => { if (n === 'react') return window.React; throw new Error('bad req ' + n); });
let currentEntry = qs.get('view') || 'stage';
const root = window.ReactDOM.createRoot(document.getElementById('main'));
function renderEntry(e) {
  currentEntry = e;
  document.querySelectorAll('#side button').forEach(b => b.classList.toggle('on', b.dataset.entry === e));
  if (e === 'stage') root.render(window.React.createElement(slots['main:feiyu-world']));
  else if (e === 'memory') root.render(window.React.createElement(slots['main:feiyu-memory']));
  else if (e === 'settings') root.render(window.React.createElement(slots['settings.section:dsh-feiyu']));
  else root.render(null);
}
mod.apply({
  slots: {
    inject(_n, fn) { fn(); },
    register(meta, Comp) { slots[meta.name + ':' + (meta.key || meta.id)] = Comp; return () => {}; },
  },
  layout: { selectPanel(id) { if (id === 'feiyu-world') renderEntry('stage'); else if (id === 'feiyu-memory') renderEntry('memory'); } },
});
document.querySelectorAll('#side button').forEach(b => b.addEventListener('click', () => renderEntry(b.dataset.entry)));
window.__renderEntry = renderEntry;
renderEntry(currentEntry);
</script>
</body></html>`
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(makeLiveHtml())
})

await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
const baseUrl = `http://127.0.0.1:${port}/live.html`

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-v2-edge-'))
const debugPort = 19222 + Math.floor(Math.random() * 1000)
const proc = spawn(BROWSER, [
  '--headless=new',
  `--remote-debugging-port=${debugPort}`,
  '--no-first-run',
  '--window-size=1284,760',
  '--force-device-scale-factor=1',
  '--user-data-dir=' + profile,
  'about:blank',
], { stdio: 'ignore' })

async function waitCdp() {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${debugPort}/json/list`)
      const list = await r.json()
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      if (page) return page.webSocketDebuggerUrl
    } catch {}
    await new Promise((r) => setTimeout(r, 150))
  }
  throw new Error('Edge CDP 启动超时')
}

const wsUrl = await waitCdp()
const ws = new WebSocket(wsUrl)
await new Promise((r) => ws.once('open', r))

let cid = 0
const pending = new Map()
ws.on('message', (raw) => {
  const m = JSON.parse(String(raw))
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id)
    pending.delete(m.id)
    if (m.error) rej(new Error(m.error.message))
    else res(m.result)
  }
})
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++cid
  pending.set(id, { res, rej })
  ws.send(JSON.stringify({ id, method, params }))
})

await send('Page.enable')
await send('Runtime.enable')
await send('Performance.enable')

const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
  return r.result?.value
}

async function capture(name, url, width = 1284, height = 760, waitMs = 1200) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url })
  await new Promise((r) => setTimeout(r, waitMs))
  const overflow = await evalJs(`(() => { const m = document.getElementById('main'); return { scrollW: m.scrollWidth, clientW: m.clientWidth, overflowX: Math.max(0, m.scrollWidth - m.clientWidth), errors: window.__metrics.errors, reqs: window.__metrics.requests.length }; })()`)
  const shot = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(shot.data, 'base64'))
  return overflow
}

const report = { clientBytes: Buffer.byteLength(clientJs), shots: {}, perf: {} }

try {
  // 1. 全矩阵双主题 + 窄屏（360 / 420 / 768 / 1100）真机截图
  report.shots['stage-dark-1100'] = await capture('stage-dark-1100', `${baseUrl}?view=stage&theme=dark`, 1284, 760, 1200)
  report.shots['stage-light-1100'] = await capture('stage-light-1100', `${baseUrl}?view=stage&theme=light`, 1284, 760, 1000)
  report.shots['stage-dark-420'] = await capture('stage-dark-420', `${baseUrl}?view=stage&theme=dark&noside=1`, 420, 760, 900)
  report.shots['stage-dark-360'] = await capture('stage-dark-360', `${baseUrl}?view=stage&theme=dark&noside=1`, 360, 760, 900)
  report.shots['memory-dark-1100'] = await capture('memory-dark-1100', `${baseUrl}?view=memory&theme=dark`, 1284, 760, 1800)
  report.shots['memory-light-1100'] = await capture('memory-light-1100', `${baseUrl}?view=memory&theme=light`, 1284, 760, 1500)
  // 切到时光胶片截图，验证无 HUD 遮挡
  await evalJs(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('时光胶片')); if (b) b.click(); })()`)
  await new Promise((r) => setTimeout(r, 700))
  report.shots['memory-timeline-light'] = await evalJs(`(() => { const m = document.getElementById('main'); return { scrollW: m.scrollWidth, clientW: m.clientWidth, overflowX: Math.max(0, m.scrollWidth - m.clientWidth), errors: window.__metrics.errors }; })()`)
  {
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(OUT, 'memory-timeline-light.png'), Buffer.from(shot.data, 'base64'))
  }
  report.shots['settings-dark-1100'] = await capture('settings-dark-1100', `${baseUrl}?view=settings&theme=dark`, 1284, 760, 900)
  report.shots['settings-light-1100'] = await capture('settings-light-1100', `${baseUrl}?view=settings&theme=light`, 1284, 760, 900)
  report.shots['settings-dark-768'] = await capture('settings-dark-768', `${baseUrl}?view=settings&theme=dark&noside=1`, 768, 760, 800)
  report.shots['settings-dark-360'] = await capture('settings-dark-360', `${baseUrl}?view=settings&theme=dark&noside=1`, 360, 760, 800)

  // 2. P4 真实静置能效测试（静置 3s 后测 10s 主线程 TaskDuration 与 rAF 回调数，等比换算 60s）
  await send('Emulation.setDeviceMetricsOverride', { width: 1284, height: 760, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: `${baseUrl}?view=stage&theme=dark` })
  await new Promise((r) => setTimeout(r, 3000))
  const m0 = await send('Performance.getMetrics')
  const raf0 = await evalJs('window.__metrics.rafCalls')
  await new Promise((r) => setTimeout(r, 10000))
  const m1 = await send('Performance.getMetrics')
  const raf1 = await evalJs('window.__metrics.rafCalls')
  const task0 = (m0.metrics.find((x) => x.name === 'TaskDuration')?.value || 0) * 1000
  const task1 = (m1.metrics.find((x) => x.name === 'TaskDuration')?.value || 0) * 1000
  report.perf.p4Idle10s = {
    rafCallbacks10s: raf1 - raf0,
    taskDurationMs10s: Math.round((task1 - task0) * 10) / 10,
    cpuPercent: Math.round(((task1 - task0) / 10000) * 10000) / 100,
    projected60sTaskMs: Math.round((task1 - task0) * 6 * 10) / 10,
  }

  // 3. P5 各视图首屏请求数
  await send('Page.navigate', { url: `${baseUrl}?view=settings&theme=dark` })
  await new Promise((r) => setTimeout(r, 800))
  report.perf.p5Settings = await evalJs('({ count: window.__metrics.requests.length, urls: window.__metrics.requests.map(r => r.method + " " + r.url) })')

  // 4. P6 20 轮 世界→记忆→设置→退出 资源与请求测试
  await send('Page.navigate', { url: `${baseUrl}?view=stage&theme=dark` })
  await new Promise((r) => setTimeout(r, 500))
  report.perf.p6 = await evalJs(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    for (let i = 0; i < 20; i++) {
      window.__renderEntry('stage'); await wait(40);
      window.__renderEntry('memory'); await wait(40);
      window.__renderEntry('settings'); await wait(40);
      window.__renderEntry('exit'); await wait(20);
    }
    return { totalRequests: window.__metrics.requests.length, sseCreated: window.__metrics.sseCount, sseActive: window.__metrics.sseActive, errors: window.__metrics.errors };
  })()`)

  fs.writeFileSync(path.join(OUT, 'report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))
} finally {
  try { ws.close() } catch {}
  try { proc.kill() } catch {}
  server.close()
  try { fs.rmSync(profile, { recursive: true, force: true }) } catch {}
}
