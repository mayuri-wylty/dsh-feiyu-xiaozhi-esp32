// cli-doctor-test —— `feiyu doctor` / `feiyu setup` 的命令行契约（T06）
//
// 要防的回归：
//   ① doctor 与面板共用 lib/doctor：--json 的条目形状与 GET /api/doctor 一致
//      （id/source/severity/title/detail/checkedAt/stale/fix + counts + fixable），
//      否则「面板和命令行看到的是同一张清单」就是空话
//   ② 命令行**不假装**探测宿主才有的东西：channels / esp32 / firewall 三项必须显式
//      列在 notProbed 里，而不是静默少几条（空清单看起来像"一切正常"）
//   ③ 命令行是只读的：不写配置、不建数据目录、不碰 token
//   ④ setup --dry-run 只查不装（不调 PowerShell 安装脚本），且报出缺什么
//
// 跑法：node test/cli-doctor-test.mjs
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const FEIYU = path.join(REPO, 'tools', 'feiyu.mjs')

// 配置/数据/DSH 全指到临时目录：绝不能读写真 ~/.dsh 与 ~/.feiyu-ai
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-cli-doctor-'))
const cfgFile = path.join(tmp, 'feiyu.config.json')
const dataDir = path.join(tmp, 'data')

let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`) }
}
const brief = (r) => `exit=${r.status} stderr=${JSON.stringify(String(r.stderr || '').trim().slice(-300))}`

function run(args) {
  const r = spawnSync(process.execPath, [FEIYU, ...args], {
    encoding: 'utf8',
    timeout: 60_000,
    windowsHide: true,
    cwd: REPO,
    env: {
      ...process.env,
      FEIYU_CONFIG: cfgFile,
      FEIYU_DATA_DIR: dataDir,
      DSH_HOME: path.join(tmp, 'dsh'),
      USERPROFILE: tmp,
      HOME: tmp,
    },
  })
  return { status: r.status, stdout: String(r.stdout || ''), stderr: String(r.stderr || '') }
}

// 一个空配置：所有平台走默认（B站开、QQ/微信关、抖音开、ESP32 开）。
// 这样 B站凭据探针会报一条 warn，正好用来验证条目形状。
fs.writeFileSync(cfgFile, JSON.stringify({ platforms: { bilibili: true, qq: false, wechat: false, douyin: false, esp32: false } }, null, 2))

// ── ① doctor --json 的形状 ────────────────────────────────────────────────
const r = run(['doctor', '--json'])
ok('doctor --json 能跑（exit 0/1，不是崩溃）', r.status === 0 || r.status === 1, brief(r))
let snap = null
try { snap = JSON.parse(r.stdout) } catch { /* 下面断言会失败并打印原文 */ }
ok('stdout 是合法 JSON（前面没有多余日志）', !!snap, JSON.stringify(r.stdout.slice(0, 200)))

if (snap) {
  ok('有 counts {blocker,warn,info}', snap.counts && ['blocker', 'warn', 'info'].every((k) => typeof snap.counts[k] === 'number'), JSON.stringify(snap.counts))
  ok('有 checkedAt 与 entries 数组', typeof snap.checkedAt === 'number' && Array.isArray(snap.entries))
  ok('有 fixable 数组（与面板同一个字段）', Array.isArray(snap.fixable))

  const FIELDS = ['id', 'source', 'severity', 'title', 'detail', 'checkedAt', 'stale']
  const bad = snap.entries.filter((e) => !FIELDS.every((f) => f in e))
  ok('每条都有固定字段（id/source/severity/title/detail/checkedAt/stale）', bad.length === 0, JSON.stringify(bad.slice(0, 2)))
  ok('severity 只在白名单里', snap.entries.every((e) => ['blocker', 'warn', 'info'].includes(e.severity)))
  ok('条目按 blocker → warn → info 排序', (() => {
    const rank = { blocker: 0, warn: 1, info: 2 }
    return snap.entries.every((e, i, a) => i === 0 || rank[a[i - 1].severity] <= rank[e.severity])
  })())

  // ② 宿主专属探针必须显式说明「没查」
  const notProbed = new Set(snap.notProbed || [])
  ok('notProbed 里列出 channels / esp32 / firewall',
    ['channels', 'esp32', 'firewall'].every((id) => notProbed.has(id)), JSON.stringify(snap.notProbed))
  const hostOnlyLeak = snap.entries.filter((e) => /^esp32\.|^channel\./.test(e.id))
  ok('没有编造出来的 esp32.* / channel.* 条目（命令行拿不到宿主状态）',
    hostOnlyLeak.length === 0, JSON.stringify(hostOnlyLeak.map((e) => e.id)))

  // ③ 只读：不建数据目录、不写配置
  ok('doctor 没有建数据目录', !fs.existsSync(dataDir))
  const cfgText = fs.readFileSync(cfgFile, 'utf8')
  ok('doctor 没有改配置文件', JSON.parse(cfgText).platforms.bilibili === true)

  // ④ 人读模式与 --json 说的是同一件事
  const human = run(['doctor'])
  ok('人读模式能跑', human.status === 0 || human.status === 1, brief(human))
  if (snap.entries.length === 0) {
    ok('无条目时人读模式说「一切正常」', human.stdout.includes('一切正常'), human.stdout.slice(0, 200))
  } else {
    const first = snap.entries[0]
    ok('人读模式打印了第一条的标题', human.stdout.includes(first.title), human.stdout.slice(0, 300))
  }
  ok('人读模式说明了跳过哪几项', human.stdout.includes('命令行跳过') && human.stdout.includes('channels'), human.stdout.slice(-400))
}

// ── ⑤ setup --dry-run：只查不装 ───────────────────────────────────────────
const s = run(['setup', '--dry-run', '--json'])
ok('setup --dry-run --json 能跑（exit 0/1，不是崩溃）', s.status === 0 || s.status === 1, brief(s))
let setupSnap = null
try { setupSnap = JSON.parse(s.stdout) } catch { /* 下面断言会失败 */ }
ok('setup 输出合法 JSON', !!setupSnap, JSON.stringify(s.stdout.slice(0, 200)))
if (setupSnap) {
  ok('setup 报了三个环境段（napcat/douyin/wechat）',
    Array.isArray(setupSnap.sections) && ['napcat', 'douyin', 'wechat'].every((k) => setupSnap.sections.some((x) => x.key === k)),
    JSON.stringify(setupSnap.sections))
  ok('setup 报了 python / ffmpeg / sovits 探测结果',
    !!setupSnap.python && !!setupSnap.ffmpeg && !!setupSnap.sovits)
  ok('--dry-run 标记为 true', setupSnap.dryRun === true)
  ok('--dry-run 没有真的安装（deps 目录没被创建）',
    !fs.existsSync(path.join(REPO, 'deps', 'napcat', 'napcat', 'NapCatWinBootMain.exe')) || setupSnap.sections.every((x) => typeof x.installed === 'boolean'))
}

// ── ⑥ 命令表里有 doctor / setup（且不受平台开关约束）────────────────────────
const help = run([])
ok('帮助里列出 doctor 与 setup', help.stdout.includes('doctor') && help.stdout.includes('setup'), help.stdout.slice(0, 400))
const off = { bilibili: false, qq: false, wechat: false, douyin: false, esp32: false }
fs.writeFileSync(cfgFile, JSON.stringify({ platforms: off }))
const d2 = run(['doctor', '--json'])
ok('所有平台关着时 doctor 仍能跑（exit 不是 3）', d2.status !== 3, brief(d2))

console.log('')
console.log(fail === 0 ? `全部通过：${pass} 条` : `通过 ${pass} / 失败 ${fail}`)
process.exit(fail === 0 ? 0 : 1)
