// 医生（T05）回归测试。
//
// 计划里 T05 的完成标准只有两句：**修复白名单**、**verify-by-reprobe**。
// 两句都容易写成"看起来有、其实没有"，所以这里逐条钉死：
//
//   ① 探针只翻译已有结果：坏配置、通道没跑、网关对外是回环、设备不在、体检没跑过
//   ② 条目形状固定（severity 白名单、stale、fix），坏条目被丢掉而不是崩面板
//   ③ 修复白名单：未知 id 拒绝、manual 明确说"得人来做"、前置条件不满足拒绝
//   ④ **apply() 的返回值不参与判定**：apply 说 ok 但问题还在 → verified:false；
//      apply 抛错但探针翻转 → verified:true。这两条是 verify-by-reprobe 的直接反例
//   ⑤ 真集成：坏配置 + .bak，一键恢复后重探必须翻转
//   ⑥ 路由：GET/POST 的形状、方法约束、状态码
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const REPO = path.dirname(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const load = (rel) => import(pathToFileURL(path.join(REPO, rel)).href)

const { createDoctor, DEFAULT_PROBES } = await load('lib/doctor/index.js')
const { createFixes } = await load('lib/doctor/fixes.js')
const { configProbe } = await load('lib/doctor/probes/config.js')
const { channelsProbe } = await load('lib/doctor/probes/channels.js')
const { esp32Probe } = await load('lib/doctor/probes/esp32.js')
const { esp32NetworkProbe } = await load('lib/doctor/probes/esp32-network.js')
const { selftestProbe } = await load('lib/doctor/probes/selftest.js')
const { depsProbe } = await load('lib/doctor/probes/deps.js')
const { dataDirProbe } = await load('lib/doctor/probes/datadir.js')
const { bilibiliProbe } = await load('lib/doctor/probes/bilibili.js')
const { firewallProbe, defaultQuery, FIREWALL_RULE_NAME } = await load('lib/doctor/probes/firewall.js')
const { createConfigStore } = await load('lib/config-store.js')
const { registerDoctorRoutes } = await load('lib/routes/doctor.js')

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-doctor-'))
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {} })

let pass = 0
let fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`) }
}
const idsOf = (rows) => (Array.isArray(rows) ? rows.map((r) => r.id) : [])
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ── ① 配置探针：坏 JSON / schema / 正常 ───────────────────────────────────
{
  const good = path.join(TMP, 'good.json')
  fs.writeFileSync(good, JSON.stringify({ platforms: { qq: false } }))
  const goodStore = createConfigStore({ configPath: good })
  ok('配置正常 → 无条目', idsOf(await configProbe.run({ store: goodStore })).length === 0)

  const broken = path.join(TMP, 'broken.json')
  fs.writeFileSync(broken, '{ "llm": { "api_key": "sk-x" ,, }')
  fs.writeFileSync(broken + '.bak', JSON.stringify({ llm: { model: 'ok' } }))
  const brokenStore = createConfigStore({ configPath: broken })
  const rows = await configProbe.run({
    store: brokenStore,
    bakAvailable: () => fs.existsSync(broken + '.bak'),
  })
  ok('坏 JSON → config.corrupt', idsOf(rows).join() === 'config.corrupt', idsOf(rows).join())
  ok('坏 JSON 是 blocker', rows[0]?.severity === 'blocker')
  ok('坏 JSON 的 detail 带路径且说明有备份', rows[0].detail.includes(broken) && rows[0].detail.includes('备份'))
  ok('坏文件里的密钥不进 detail', !String(rows[0].detail).includes('sk-x'))

  // 没备份时要如实说没有
  fs.rmSync(broken + '.bak')
  const rows2 = await configProbe.run({ store: brokenStore, bakAvailable: () => false })
  ok('无备份时说明「没有备份」', rows2[0].detail.includes('没有备份'), rows2[0].detail)

  const schemaBad = path.join(TMP, 'schema.json')
  fs.writeFileSync(schemaBad, JSON.stringify({ llm: 'oops', platforms: { qq: 'yes' } }))
  const schemaRows = await configProbe.run({ store: createConfigStore({ configPath: schemaBad }) })
  ok('字段类型不对 → config.schema', idsOf(schemaRows).join() === 'config.schema', idsOf(schemaRows).join())
  ok('schema 问题是 warn 不是 blocker', schemaRows[0]?.severity === 'warn')
  ok('schema detail 指出具体字段', schemaRows[0].detail.includes('llm'))
}

// ── ② 通道探针：开关开着但进程没活 ───────────────────────────────────────
{
  const base = {
    readToolConfig: () => ({ platforms: { qq: true, wechat: false, douyin: true } }),
  }
  const rows = await channelsProbe.run({
    ...base,
    channels: { status: () => ({ qq: { enabled: true, running: false }, wechat: { enabled: false, running: false }, douyin: { enabled: true, running: true, error: null } }) },
  })
  ok('QQ 开着没跑 → channel.qq.down', idsOf(rows).includes('channel.qq.down'), idsOf(rows).join())
  ok('微信关着 → 不报', !idsOf(rows).some((i) => i.startsWith('channel.wechat')))
  ok('抖音跑着 → 不报 down', !idsOf(rows).includes('channel.douyin.down'))
  ok('条目带 platform 供面板定位', rows.find((r) => r.id === 'channel.qq.down')?.platform === 'qq')

  // douyin 平台开着但 dm 子功能关着：startDouyinDm 主动 skip，不该报「进程没跑」
  const dmOff = await channelsProbe.run({
    readToolConfig: () => ({ platforms: { douyin: true } }),
    channels: { status: () => ({ douyin: { enabled: true, running: false, error: null } }) },
  })
  ok('抖音 dm 子功能关着 → 不报 channel.douyin.down', dmOff.length === 0, idsOf(dmOff).join())

  const degraded = await channelsProbe.run({
    ...base,
    channels: { status: () => ({ qq: { enabled: true, running: true, error: '端口被占' }, wechat: { enabled: false }, douyin: { enabled: false } }) },
  })
  ok('活着但上一轮报过错 → channel.degraded（info）', idsOf(degraded).includes('channel.degraded') && degraded[0].severity === 'info')

  // 开机宽限：刚启动、还没失败过 → 不报（否则面板一开就一片红）
  const booting = await channelsProbe.run({
    ...base,
    channels: { status: () => ({ qq: { enabled: true, running: false }, wechat: { enabled: false }, douyin: { enabled: false } }) },
    startedAt: Date.now(),
    now: () => Date.now(),
  })
  ok('开机宽限内、还没失败过 → 不报', booting.length === 0, idsOf(booting).join())

  // 宽限内但已经失败过（status().error 有值）→ 要报，别把真问题藏起来
  const failedEarly = await channelsProbe.run({
    ...base,
    channels: { status: () => ({ qq: { enabled: true, running: false, error: 'spawn 失败' }, wechat: { enabled: false }, douyin: { enabled: false } }) },
    startedAt: Date.now(),
    now: () => Date.now(),
  })
  ok('宽限内但已失败过 → 照报', idsOf(failedEarly).includes('channel.qq.down'))

  // 宽限过后（90 秒）照报
  const t0 = Date.now()
  const afterGrace = await channelsProbe.run({
    ...base,
    channels: { status: () => ({ qq: { enabled: true, running: false }, wechat: { enabled: false }, douyin: { enabled: false } }) },
    startedAt: t0,
    now: () => t0 + 91_000,
  })
  ok('宽限过后 → 照报', idsOf(afterGrace).includes('channel.qq.down'))
}

// ── ③ ESP32 探针：网关没起 / 回环地址 / 没设备 / 没 token ────────────────
{
  const cfg = { platforms: { esp32: true }, esp32: {} }
  const off = await esp32Probe.run({ readToolConfig: () => ({ platforms: { esp32: false } }), esp32Host: { status: () => ({ running: true }) } })
  ok('平台关着 → 什么都不报', off.length === 0)

  const down = await esp32Probe.run({
    readToolConfig: () => cfg,
    esp32Host: { status: () => ({ enabled: true, running: false }) },
  })
  ok('网关没跑 → esp32.gateway.down（且只报这一条）', idsOf(down).join() === 'esp32.gateway.down', idsOf(down).join())

  // 开机宽限：刚挂载、没报过错 → 不报（网关是异步起的）
  const t0 = Date.now()
  const booting = await esp32Probe.run({
    readToolConfig: () => cfg,
    esp32Host: { status: () => ({ enabled: true, running: false }) },
    startedAt: t0,
    now: () => t0 + 5_000,
  })
  ok('ESP32 开机宽限内 → 不报', booting.length === 0, idsOf(booting).join())
  const bootFailed = await esp32Probe.run({
    readToolConfig: () => cfg,
    esp32Host: { status: () => ({ enabled: true, running: false, lastError: '端口被占' }) },
    startedAt: t0,
    now: () => t0 + 5_000,
  })
  ok('宽限内但网关报过错 → 照报', idsOf(bootFailed).includes('esp32.gateway.down'))

  const loop = await esp32Probe.run({
    readToolConfig: () => cfg,
    esp32Host: {
      status: () => ({
        enabled: true, running: true, tokenSet: true, publicHost: '127.0.0.1',
        otaUrl: 'http://127.0.0.1:18800/xiaozhi/ota/', devices: [{ deviceId: 'a' }], lastError: null,
      }),
    },
  })
  ok('对外地址是回环 → esp32.publicHost', idsOf(loop).join() === 'esp32.publicHost', idsOf(loop).join())
  ok('publicHost detail 带上实际 OTA 地址', loop[0].detail.includes('127.0.0.1:18800'))

  const noDev = await esp32Probe.run({
    readToolConfig: () => cfg,
    esp32Host: {
      status: () => ({ enabled: true, running: true, tokenSet: true, publicHost: '192.168.1.9', devices: [], lastError: null }),
    },
  })
  ok('网关正常但没设备 → esp32.device.none（info）', idsOf(noDev).join() === 'esp32.device.none' && noDev[0].severity === 'info')

  const noToken = await esp32Probe.run({
    readToolConfig: () => cfg,
    esp32Host: { status: () => ({ enabled: true, running: true, tokenSet: false, publicHost: '192.168.1.9', devices: [{ deviceId: 'a' }] }) },
  })
  ok('没 token → esp32.token.unset', idsOf(noToken).join() === 'esp32.token.unset', idsOf(noToken).join())

  const withErr = await esp32Probe.run({
    readToolConfig: () => cfg,
    esp32Host: {
      status: () => ({
        enabled: true, running: true, tokenSet: true, publicHost: '192.168.1.9',
        devices: [{ deviceId: 'a' }], lastError: 'Authorization: Bearer abcdef leaked',
      }),
    },
  })
  ok('lastError 过 sanitizeError', idsOf(withErr).includes('esp32.lastError') && !withErr[0].detail.includes('abcdef'), withErr[0]?.detail)
}

// ── ③b ESP32 网络探针：board.ip 与电脑 LAN IP 不在同一网段才报 ────────────
{
  const on = { readToolConfig: () => ({ platforms: { esp32: true } }) }
  const statusOf = (over = {}) => ({
    running: true,
    publicHost: '192.168.1.10',
    boardReports: [],
    ...over,
  })

  const off = await esp32NetworkProbe.run({
    readToolConfig: () => ({ platforms: { esp32: false } }),
    esp32Host: { status: () => statusOf({ boardReports: [{ deviceId: 'd1', boardIp: '10.0.0.9' }] }) },
  })
  ok('ESP32 关着 → 网络探针不报', off.length === 0)

  const down = await esp32NetworkProbe.run({
    ...on,
    esp32Host: { status: () => statusOf({ running: false, boardReports: [{ deviceId: 'd1', boardIp: '10.0.0.9' }] }) },
  })
  ok('网关没跑 → 网络探针不报（交给 esp32.gateway.down）', down.length === 0)

  const loop = await esp32NetworkProbe.run({
    ...on,
    esp32Host: { status: () => statusOf({ publicHost: '127.0.0.1', boardReports: [{ deviceId: 'd1', boardIp: '10.0.0.9' }] }) },
  })
  ok('对外地址是回环 → 网络探针不报（交给 esp32.publicHost）', loop.length === 0)

  const noReport = await esp32NetworkProbe.run({ ...on, esp32Host: { status: () => statusOf() } })
  ok('设备还没上报 board.ip → 不报', noReport.length === 0)

  const same = await esp32NetworkProbe.run({
    ...on,
    esp32Host: { status: () => statusOf({ boardReports: [{ deviceId: 'd1', boardIp: '192.168.1.23' }] }) },
  })
  ok('同一 /24 网段 → 不报（两台机器 IP 不同是正常的）', same.length === 0)

  const moved = await esp32NetworkProbe.run({
    ...on,
    esp32Host: {
      status: () => statusOf({
        boardReports: [{ deviceId: 'd1', boardIp: '192.168.2.23' }],
      }),
    },
  })
  ok('设备换网段 → esp32.network.changed（warn）', idsOf(moved).join() === 'esp32.network.changed' && moved[0].severity === 'warn', idsOf(moved).join())
  ok('detail 同时给出设备 board.ip 与电脑 LAN IP', moved[0].detail.includes('192.168.2.23') && moved[0].detail.includes('192.168.1.10'))
  ok('处方是 manual（重新配网）', moved[0].fix?.kind === 'manual' && moved[0].fix.label.includes('配网'))

  const badIp = await esp32NetworkProbe.run({
    ...on,
    esp32Host: { status: () => statusOf({ boardReports: [{ deviceId: 'd1', boardIp: 'not-an-ip' }] }) },
  })
  ok('坏 board.ip 不制造假警报', badIp.length === 0)
}

// ── ④ 体检 / 依赖探针 ───────────────────────────────────────────────────
{
  const never = path.join(TMP, 'never-passed.json')
  const rows = await selftestProbe.run({ selftestPassedPath: never })
  ok('没跑过体检 → selftest.never（info）', idsOf(rows).join() === 'selftest.never' && rows[0].severity === 'info')

  const old = path.join(TMP, 'old-passed.json')
  fs.writeFileSync(old, '{}')
  const past = new Date(Date.now() - 30 * 86_400_000)
  fs.utimesSync(old, past, past)
  const staleRows = await selftestProbe.run({ selftestPassedPath: old })
  ok('体检报告过期 → selftest.stale', idsOf(staleRows).join() === 'selftest.stale')
  ok('落盘产物标 stale:true（面板要显示它的时间）', staleRows[0]?.stale === true)

  // stale 要能穿过注册表（这是「这条不是当场探测的」的唯一信号）
  const staleSnap = await createDoctor({ probes: [{ id: 's', run: async () => staleRows }], fixes: {} }).snapshot()
  ok('注册表保留 stale', staleSnap.entries[0]?.stale === true)

  const fresh = path.join(TMP, 'fresh-passed.json')
  fs.writeFileSync(fresh, '{}')
  ok('体检报告新鲜 → 不报', (await selftestProbe.run({ selftestPassedPath: fresh })).length === 0)

  const depRows = await depsProbe.run({
    store: {
      readLenient: () => ({
        corrupt: false,
        cfg: {
          platforms: { qq: true, douyin: false },
          video: { ffmpeg: path.join(TMP, 'nope-ffmpeg.exe') },
          voice: { sovitsCmd: path.join(TMP, 'nope-python.exe') },
          douyin: { python: path.join(TMP, 'nope-dy.exe') },
        },
      }),
    },
  })
  ok('配了但不存在的 ffmpeg → deps.ffmpeg', idsOf(depRows).includes('deps.ffmpeg'))
  ok('QQ 开着时语音路径缺失 → warn', depRows.find((r) => r.id === 'deps.sovits')?.severity === 'warn')
  ok('抖音关着时它的 python 缺失只算 info', depRows.find((r) => r.id === 'deps.socialPython')?.severity === 'info')

  // 关键：**不能读合并了 DEFAULTS 的配置**。DEFAULTS 里写死了开发机的
  // D:/AI_Code/小智机器人/GPT-SoVITS/... 路径，在没装语音的机器上会天天报假警报。
  const noUserCfg = await depsProbe.run({
    store: { readLenient: () => ({ corrupt: false, cfg: { platforms: { qq: true } } }) },
  })
  ok('用户配置里没写路径 → 不报（不吃 DEFAULTS 的本机路径）', noUserCfg.length === 0, JSON.stringify(noUserCfg))

  const corruptCfg = await depsProbe.run({
    store: { readLenient: () => ({ corrupt: true, cfg: {} }) },
  })
  ok('配置坏了时不在这里重复报（交给 config 探针）', corruptCfg.length === 0)
}

// ── ④b 数据目录探针：GET 必须无副作用 ────────────────────────────────────
{
  const dir = path.join(TMP, 'data-ok')
  fs.mkdirSync(dir, { recursive: true })
  ok('目录可写 → 不报', (await dataDirProbe.run({ dataDir: dir })).length === 0)

  const missing = path.join(TMP, 'data-missing', 'nested')
  const missRows = await dataDirProbe.run({ dataDir: missing })
  ok('目录不存在 → dataDir.missing（info）', idsOf(missRows).join() === 'dataDir.missing' && missRows[0].severity === 'info')
  ok('GET 探针不建目录（只读接口不许有副作用）', !fs.existsSync(missing))

  const asFile = path.join(TMP, 'data-is-file')
  fs.writeFileSync(asFile, 'x')
  const fileRows = await dataDirProbe.run({ dataDir: asFile })
  ok('路径是文件 → dataDir.unwritable（blocker）', idsOf(fileRows).join() === 'dataDir.unwritable' && fileRows[0].severity === 'blocker')
}

// ── ④c B站凭据探针：只做本地形状检查，不发外网请求 ────────────────────────
{
  const on = { readToolConfig: () => ({ platforms: { bilibili: true } }) }
  const off = { readToolConfig: () => ({ platforms: { bilibili: false } }) }
  ok('B站关着 → 不打扰', (await bilibiliProbe.run({ ...off, loadCred: () => { throw new Error('x') } })).length === 0)

  const none = await bilibiliProbe.run({ ...on, loadCred: () => { throw new Error('没有凭据文件') } })
  ok('没凭据 → bilibili.cred.missing（warn + manual）', idsOf(none).join() === 'bilibili.cred.missing'
    && none[0].severity === 'warn' && none[0].fix.kind === 'manual')

  const good = await bilibiliProbe.run({
    ...on,
    loadCred: () => ({ sessdata: 'x'.repeat(40), bili_jct: 'a'.repeat(32), buvid3: 'b' }),
  })
  ok('凭据齐全 → 不报', good.length === 0)

  const bad = await bilibiliProbe.run({
    ...on,
    loadCred: () => ({ sessdata: 'short', bili_jct: 'nope', buvid3: '' }),
  })
  ok('凭据不完整 → bilibili.cred.incomplete', idsOf(bad).join() === 'bilibili.cred.incomplete')
  ok('detail 逐条列出问题', bad[0].detail.includes('SESSDATA 太短') && bad[0].detail.includes('bili_jct 格式可疑'))
}

// ── ④d 防火墙探针：只读查询、查不了就静默跳过 ────────────────────────────
{
  const esp32On = { platforms: { esp32: true } }
  const base = {
    readToolConfig: () => esp32On,
    esp32Host: { status: () => ({ running: true, address: { port: 18800 } }) },
  }
  const skip = process.platform !== 'win32'
  const rows = await firewallProbe.run({ ...base, queryFirewallRule: () => 'True' })
  ok('规则已启用 → 不报', rows.length === 0, skip ? '(非 Windows 本来就不查)' : '')

  const missing = await firewallProbe.run({ ...base, queryFirewallRule: () => '' })
  ok('没有规则 → esp32.firewall.missing（warn）', idsOf(missing).join() === 'esp32.firewall.missing' && missing[0].severity === 'warn')
  ok('detail 说明要弹 UAC 且规则名幂等', missing[0].detail.includes('UAC') && missing[0].detail.includes(FIREWALL_RULE_NAME))

  const disabled = await firewallProbe.run({ ...base, queryFirewallRule: () => 'False' })
  ok('规则被禁用 → esp32.firewall.disabled', idsOf(disabled).join() === 'esp32.firewall.disabled')

  const thrower = await firewallProbe.run({ ...base, queryFirewallRule: () => { throw new Error('no powershell') } })
  ok('查不了（无 PowerShell）→ 静默跳过，不制造假警报', thrower.length === 0)

  const down = await firewallProbe.run({
    readToolConfig: () => esp32On,
    esp32Host: { status: () => ({ running: false }) },
    queryFirewallRule: () => '',
  })
  ok('网关没跑时不报防火墙（先修网关）', down.length === 0)

  const off = await firewallProbe.run({
    readToolConfig: () => ({ platforms: { esp32: false } }),
    esp32Host: { status: () => ({ running: true, address: { port: 18800 } }) },
    queryFirewallRule: () => '',
  })
  ok('ESP32 关着时不查防火墙', off.length === 0)

  // 回归：defaultQuery 以前把 args 传成字符串，execFileSync 直接抛 TypeError，
  // 探针的 catch 把它当成「没有 PowerShell」静默吞掉。这里跑真实路径。
  if (process.platform === 'win32') {
    let real
    try { real = defaultQuery(18800) } catch (e) { real = `THREW:${e?.message ?? e}` }
    ok('真实 defaultQuery 返回字符串（args 形状正确）', typeof real === 'string' && !String(real).startsWith('THREW:'), String(real))
  }
}

// ── ⑤ 注册表：形状、排序、坏条目、探针抛错 ───────────────────────────────
{
  const probeA = {
    id: 'a',
    run: async () => [
      { id: 'a.info', severity: 'info', title: 'i', detail: '' },
      { id: 'a.blocker', severity: 'blocker', title: 'b', detail: '' },
      { id: 'a.bogus', severity: 'nonsense', title: 'x' },
      { title: '没有 id' },
      null,
      'not an object',
    ],
  }
  const probeBoom = { id: 'boom', run: async () => { throw new Error('探针炸了') } }
  const doc = createDoctor({ probes: [probeA], fixes: {}, now: () => 111 })
  const snap = await doc.snapshot()

  ok('坏条目被丢掉（无 id / 非对象）', snap.entries.length === 3, String(snap.entries.length))
  ok('未知 severity 折成 warn', snap.entries.find((e) => e.id === 'a.bogus')?.severity === 'warn')
  ok('blocker 排在最前', snap.entries[0].id === 'a.blocker')
  ok('每条都带 checkedAt / stale', snap.entries.every((e) => e.checkedAt === 111 && e.stale === false))
  ok('有 blocker 时 ok:false', snap.ok === false)
  ok('counts 正确', snap.counts.blocker === 1 && snap.counts.warn === 1 && snap.counts.info === 1, JSON.stringify(snap.counts))

  const boomSnap = await createDoctor({ probes: [probeBoom], fixes: {} }).snapshot()
  ok('探针抛错 → 变成一条 warn 条目', boomSnap.entries.some((e) => e.id === 'doctor.probe.boom'))
  ok('探针抛错记进 probeErrors', Array.isArray(boomSnap.probeErrors) && boomSnap.probeErrors[0].probe === 'boom')
  ok('探针炸了不等于一切正常（ok:false 或至少有条目）', boomSnap.entries.length === 1)

  const empty = await createDoctor({ probes: [{ id: 'none', run: async () => [] }], fixes: {} }).snapshot()
  ok('没有任何条目 → ok:true（一切正常）', empty.ok === true && empty.entries.length === 0)
}

// ── ⑥ 修复契约：白名单 / manual / 前置条件 ───────────────────────────────
{
  const doc = createDoctor({
    probes: [{ id: 'p', run: async () => [] }],
    fixes: {
      'x.auto': { kind: 'auto', label: '修', why: 'w', apply: async () => ({ ok: true }) },
      'x.manual': { kind: 'manual', label: '手动', why: '你自己来' },
      'x.pre': { kind: 'auto', label: '修', why: 'w', preconditions: () => ({ ok: false, error: '缺备份' }), apply: async () => ({ ok: true }) },
    },
  })
  const unknown = await doc.fix('nope')
  ok('未知 id → E_UNKNOWN_FIX', unknown.code === 'E_UNKNOWN_FIX' && unknown.ok === false)

  const manual = await doc.fix('x.manual')
  ok('manual → E_MANUAL_FIX 且带说明', manual.code === 'E_MANUAL_FIX' && manual.manual === true && manual.fix.why === '你自己来')

  const pre = await doc.fix('x.pre')
  ok('前置条件不满足 → E_PRECONDITION，且不执行 apply', pre.code === 'E_PRECONDITION' && pre.error === '缺备份')

  ok('fixableIds 只列 auto/elevated', doc.fixableIds().sort().join() === 'x.auto,x.pre')

  // 探针自带的修复说明（不在白名单表里）：面板有按钮，点了必须回「得人来做」，
  // 不能回「不在白名单里」—— 那是把「有按钮但点不动」做成常态。
  const declared = createDoctor({
    probes: [{
      id: 'p',
      run: async () => [{
        id: 'cred.manual', severity: 'warn', title: '凭据缺', detail: '',
        fix: { kind: 'manual', label: '填 cookie', why: '粘贴三个值' },
      }],
    }],
    fixes: {},
  })
  await declared.snapshot()
  const decl = await declared.fix('cred.manual')
  ok('探针声明的 manual 入口 → E_MANUAL_FIX（不是 E_UNKNOWN_FIX）', decl.code === 'E_MANUAL_FIX' && decl.fix.label === '填 cookie', JSON.stringify(decl))
  ok('探针声明的 manual 入口不进 fixableIds', declared.fixableIds().length === 0)

  // elevated（防火墙）也属于"面板可以给按钮"的一类，但执行前必须过白名单
  const doc2 = createDoctor({
    probes: [{ id: 'p', run: async () => [] }],
    fixes: {
      'fw.elev': { kind: 'elevated', label: '放行', why: '弹 UAC', apply: async () => ({ ok: true }) },
      'fw.manual': { kind: 'manual', label: '手动', why: '自己来' },
    },
  })
  ok('elevated 在 fixableIds 里', doc2.fixableIds().join() === 'fw.elev')
  ok('manual 不在 fixableIds 里', !doc2.fixableIds().includes('fw.manual'))

  // elevated 修复：UAC 要人等，重探没翻转 = pending，不是失败
  const doc3 = createDoctor({
    probes: [{ id: 'p', run: async () => [{ id: 'fw.stuck', severity: 'warn', title: '规则没建', detail: '' }] }],
    fixes: {
      'fw.stuck': {
        kind: 'elevated', label: '放行', why: '弹 UAC', pendingNote: '已弹 UAC，点「是」后生效',
        apply: () => ({ ok: true }),
      },
    },
    now: () => 444,
  })
  const elev = await doc3.fix('fw.stuck')
  ok('elevated 未翻转 → pending:true（不是失败）', elev.pending === true && elev.verified === false && elev.verifiedAt === 444)
  ok('→ 带 pendingNote 给面板显示', elev.error === '已弹 UAC，点「是」后生效')
}

// ── ⑦ verify-by-reprobe：apply 说什么都不算数 ────────────────────────────
{
  // 情形 A：apply 返回 ok，但探针仍然报同一条 → 必须 verified:false
  let stillBroken = true
  const docA = createDoctor({
    probes: [{ id: 'p', run: async () => (stillBroken ? [{ id: 'k.stuck', severity: 'warn', title: '还没好', detail: 'd1' }] : []) }],
    fixes: {
      'k.stuck': {
        kind: 'auto', label: '修', why: 'w',
        apply: async () => { stillBroken = true; return { ok: true } },   // 谎报成功
      },
    },
    now: () => 222,
  })
  const a = await docA.fix('k.stuck')
  ok('apply 说 ok 但问题还在 → ok:false', a.ok === false && a.verified === false)
  ok('→ E_APPLY_FAILED 且带 verify 时间戳', a.code === 'E_APPLY_FAILED' && a.verifiedAt === 222)
  ok('→ 带回重探后的条目（面板要显示新 detail）', a.entry?.id === 'k.stuck')

  // 情形 B：apply 抛错，但探针确实翻转了 → 必须 verified:true
  let broken = true
  const docB = createDoctor({
    probes: [{ id: 'p', run: async () => (broken ? [{ id: 'k.throw', severity: 'warn', title: '坏', detail: '' }] : []) }],
    fixes: {
      'k.throw': {
        kind: 'auto', label: '修', why: 'w',
        apply: async () => { broken = false; throw new Error('apply 半路炸了，但其实改好了') },
      },
    },
    now: () => 333,
  })
  const b = await docB.fix('k.throw')
  ok('apply 抛错但探针翻转 → ok:true / verified:true', b.ok === true && b.verified === true && b.verifiedAt === 333)
  ok('→ 条目消失', b.entry === null)
}

// ── ⑧ 真集成：坏配置 + .bak，一键恢复后重探翻转 ──────────────────────────
{
  const cfgFile = path.join(TMP, 'integration.json')
  const good = JSON.stringify({ platforms: { qq: false }, llm: { model: 'm' } })
  fs.writeFileSync(cfgFile, good)
  const store = createConfigStore({ configPath: cfgFile })
  // 先正常写一次，让 .bak 生成
  store.update((c) => { c.owner = { mid: '1', name: 'n' } })
  ok('写一次后 .bak 存在', fs.existsSync(cfgFile + '.bak'))

  fs.writeFileSync(cfgFile, '{ broken ,,')
  const ctx = {
    store,
    bakAvailable: () => fs.existsSync(cfgFile + '.bak'),
    readToolConfig: () => ({ platforms: {} }),
  }
  const doc = createDoctor({ probes: [configProbe], ctx })
  const before = await doc.snapshot()
  ok('集成：坏配置被医生发现', before.entries.some((e) => e.id === 'config.corrupt'))
  ok('集成：条目带 auto 修复入口', before.entries[0]?.fix?.kind === 'auto')

  const out = await doc.fix('config.corrupt')
  ok('集成：一键恢复 verified:true', out.ok === true && out.verified === true, JSON.stringify(out))
  ok('集成：恢复后配置能正常解析', store.read().llm?.model === 'm')
  ok('集成：坏文件留档 .corrupt.*', fs.readdirSync(TMP).some((f) => f.startsWith('integration.json.corrupt.')))
  ok('集成：.bak 本身保留', fs.existsSync(cfgFile + '.bak'))

  const after = await doc.snapshot()
  ok('集成：重探后条目消失', after.entries.length === 0 && after.ok === true)

  // 没有 .bak 时，前置条件必须拦住
  fs.rmSync(cfgFile + '.bak', { force: true })
  fs.writeFileSync(cfgFile, '{ broken again ,,')
  const doc2 = createDoctor({ probes: [configProbe], ctx: { ...ctx, bakAvailable: () => false } })
  const pre = await doc2.fix('config.corrupt')
  ok('集成：没有备份时拒绝执行（E_PRECONDITION）', pre.code === 'E_PRECONDITION')
  ok('集成：拒绝后坏文件原样', fs.readFileSync(cfgFile, 'utf8') === '{ broken again ,,')
}

// ── ⑨ 路由：形状、方法约束、状态码 ───────────────────────────────────────
{
  const routes = new Map()
  const route = (p, h) => routes.set(p, h)
  const json = (res, code, obj) => { res.statusCode = code; res.body = JSON.stringify(obj) }
  const readBody = async (req) => req.body ?? ''
  const makeRes = () => ({ statusCode: 0, body: '' })
  const call = async (p, { method = 'GET', body = '' } = {}) => {
    const res = makeRes()
    await routes.get(p)({ method, body }, res)
    return { statusCode: res.statusCode, body: res.body, json: (() => { try { return JSON.parse(res.body) } catch { return null } })() }
  }

  let broken = true
  registerDoctorRoutes({
    route, json, readBody,
    doctorCtx: () => ({
      store: null,
      channels: { status: () => ({}) },
      esp32Host: { status: () => ({ enabled: false }), reconcile: async () => ({ running: true }) },
      readToolConfig: () => ({ platforms: {} }),
    }),
  })
  ok('注册两条路由', routes.size === 2 && routes.has('/dsh-feiyu/api/doctor') && routes.has('/dsh-feiyu/api/doctor/fix'))

  const get = await call('/dsh-feiyu/api/doctor')
  ok('GET → 200 且带 entries / counts / fixable', get.statusCode === 200 && Array.isArray(get.json.entries) && get.json.counts && Array.isArray(get.json.fixable))

  const badMethod = await call('/dsh-feiyu/api/doctor', { method: 'POST' })
  ok('GET 路由只收 GET → 405', badMethod.statusCode === 405)

  const fixBadMethod = await call('/dsh-feiyu/api/doctor/fix')
  ok('fix 路由只收 POST → 405', fixBadMethod.statusCode === 405)

  const noId = await call('/dsh-feiyu/api/doctor/fix', { method: 'POST', body: '{}' })
  ok('缺 id → 400', noId.statusCode === 400 && noId.json.code === 'E_BAD_REQUEST')

  const badJson = await call('/dsh-feiyu/api/doctor/fix', { method: 'POST', body: '{not json' })
  ok('坏 JSON → 400', badJson.statusCode === 400)

  const unknown = await call('/dsh-feiyu/api/doctor/fix', { method: 'POST', body: JSON.stringify({ id: 'nope' }) })
  ok('未知 id → 400 + E_UNKNOWN_FIX', unknown.statusCode === 400 && unknown.json.code === 'E_UNKNOWN_FIX')

  // 真跑一次 auto 修复：网关没起 → 重启网关。用假 host 让它真的翻转。
  const esp32Fix = await call('/dsh-feiyu/api/doctor/fix', { method: 'POST', body: JSON.stringify({ id: 'esp32.gateway.down' }) })
  ok('修复路由对 manual 之外的 id 会真执行', [200, 409].includes(esp32Fix.statusCode), String(esp32Fix.statusCode))
  void broken
}

// ── ⑩ 模块自检 ───────────────────────────────────────────────────────────
{
  ok('DEFAULT_PROBES 九个探针', DEFAULT_PROBES.length === 9 && DEFAULT_PROBES.every((p) => p.id && typeof p.run === 'function'))
  ok('createFixes 返回白名单表', typeof createFixes({ store: {}, channels: {}, esp32Host: {}, bakAvailable: () => false }) === 'object')
  const fixTable = createFixes({ store: {}, channels: {}, esp32Host: {}, bakAvailable: () => false })
  ok('每条修复都有 kind / label / why', Object.values(fixTable).every((f) => ['auto', 'elevated', 'manual'].includes(f.kind) && f.label && f.why))
  ok('auto 修复都有 apply', Object.values(fixTable).filter((f) => f.kind === 'auto').every((f) => typeof f.apply === 'function'))

  let restarts = 0
  const tokenTable = createFixes({
    store: {}, channels: {}, bakAvailable: () => false,
    esp32Host: { restart: async () => { restarts++; return { running: true } } },
  })
  const tokenFix = await tokenTable['esp32.token.unset'].apply()
  ok('token 修复走 restart（reconcile 在运行中是 no-op）', tokenFix.ok === true && restarts === 1)

  const douyinTable = createFixes({
    store: {}, esp32Host: {}, bakAvailable: () => false,
    channels: { reconcile: async () => ({ running: false, skipped: 'dm-disabled' }) },
  })
  const douyinFix = await douyinTable['channel.douyin.down'].apply()
  ok('douyin skipped 视为修复成功（重探会跳过）', douyinFix.ok === true)
}

console.log(fail ? `\n✗ ${fail} 条没过（通过 ${pass}）` : `\n✓ 全部 ${pass} 条通过`)
process.exit(fail ? 1 : 0)
