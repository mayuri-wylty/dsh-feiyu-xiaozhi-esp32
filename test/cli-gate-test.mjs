// cli-gate-test —— 命令行平台闸门（契约 §8）
//
// 要防的回归：
//   ① 平台开关关着时，feiyu.mjs 在动态 import 命令模块之前就退出码 3（关着的平台一行代码都不跑）
//   ② 平台开着时闸门不能误杀 —— 用必然快速退出的命令验证，不真把 qq-server / 微信机器人拉起来
//   ③ produce 按 --platform 认平台（platformKeyOf），web 之类不受管
//   ④ 绕过 feiyu.mjs 直接调 douyin-dm-server.mjs 也拦得住
//   ⑤ 不受管命令（focus / selftest）在任意开关下都不出现退出码 3
//
// 跑法：node test/cli-gate-test.mjs
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const FEIYU = path.join(REPO, 'tools', 'feiyu.mjs')
const DM_SERVER = path.join(REPO, 'tools', 'commands', 'douyin-dm-server.mjs')

// 配置/数据/DSH 全指到临时目录：绝不能读写真 ~/.dsh 与 ~/.feiyu-ai
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-cli-gate-'))
const cfgFile = path.join(tmp, 'feiyu.config.json')
const writeCfg = (cfg) => fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2))

const OFF = { bilibili: false, qq: false, wechat: false, douyin: false, esp32: false }
const ON = { bilibili: true, qq: true, wechat: true, douyin: true, esp32: true }

function run(args, { script = FEIYU, timeout = 30000 } = {}) {
  const r = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    cwd: REPO,
    env: {
      ...process.env,
      FEIYU_CONFIG: cfgFile,
      FEIYU_DATA_DIR: path.join(tmp, 'data'),
      DSH_HOME: path.join(tmp, 'dsh'),
      USERPROFILE: tmp,
      HOME: tmp,
    },
  })
  return { status: r.status, stdout: String(r.stdout || ''), stderr: String(r.stderr || '') }
}

let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`) }
}
const brief = (r) => `exit=${r.status} stderr=${JSON.stringify(r.stderr.trim().slice(-200))}`

// ① 契约 §8 的命令 → 平台：关着就 exit 3，并报出对应面板名（每个映射都验一遍，防键名写错）
writeCfg({ platforms: OFF })
const gated = [
  ['watch', '抖音'], ['douyin', '抖音'], ['douyin-dm-server', '抖音'],
  ['bili-watch', 'B站'], ['comment', 'B站'], ['act', 'B站'], ['replies', 'B站'],
  ['feed', 'B站'], ['debrief', 'B站'], ['binge', 'B站'], ['social', 'B站'],
  ['qq-server', 'QQ'], ['qzone', 'QQ'],
]
for (const [command, label] of gated) {
  const r = run([command])
  ok(`${command} 关着 → exit 3 且 stderr 含「平台开关关着：${label}」`,
    r.status === 3 && r.stderr.includes(`平台开关关着：${label}`), brief(r))
}

// ② brain 只有 wechat-tail 子命令受微信开关管
let r = run(['brain', 'wechat-tail', '--status'])
ok('brain wechat-tail 关着 → exit 3 且报微信',
  r.status === 3 && r.stderr.includes('平台开关关着：微信'), brief(r))
r = run(['brain', 'stats'])
ok('brain stats（非 wechat-tail）不受管 → 不是 exit 3', r.status !== 3, brief(r))

// ③ produce：平台取自 --platform（platformKeyOf）；web 不属于任何平台，放行
r = run(['produce', '--platform', 'douyin'])
ok('produce --platform douyin 关着 → exit 3',
  r.status === 3 && r.stderr.includes('平台开关关着：抖音'), brief(r))
r = run(['produce', '--platform', 'web', '--debut'])
ok('produce --platform web 不受管 → 放行（--debut 立即退出 0）', r.status === 0, brief(r))
// 不带 --platform 时按 produce.mjs 的真实默认平台（video.platform || bili）拦
writeCfg({ platforms: OFF })
r = run(['produce', '--debut'])
ok('produce 不带 --platform（默认 bili）关着 → exit 3',
  r.status === 3 && r.stderr.includes('平台开关关着：B站'), brief(r))
writeCfg({ platforms: { ...OFF, bilibili: true } })
r = run(['produce', '--debut'])
ok('produce 不带 --platform、B站开着 → 放行（--debut 立即退出 0）', r.status === 0, brief(r))

// ④ 开着时闸门必须放行。用必然快速退出的命令，绝不真起服务：
//    · qzone：缺 --content → 命令自己 exit 2（11-30 起不再读退役的 qq.enabled）
//    · douyin-dm-server：没配 owner.sec_uid → 命令自己 exit 1
writeCfg({ platforms: { ...OFF, qq: true } })
r = run(['qzone'])
ok('qq 开着 → qzone 放行（缺 --content 自己 exit 2，不是 3）', r.status === 2, brief(r))

writeCfg({ platforms: { ...OFF, douyin: true } })
r = run(['douyin-dm-server'])
ok('douyin 开着 → douyin-dm-server 放行（命令自己 exit 1，不是 3）', r.status === 1, brief(r))
r = run(['produce', '--platform', 'douyin', '--debut'])
ok('produce --platform douyin 开着 → 放行（--debut 立即退出 0）', r.status === 0, brief(r))

// ⑤ 绕过 feiyu.mjs 直接调实现文件：douyin-dm-server 自己也要拦
writeCfg({ platforms: OFF })
r = run(['--port', '9999'], { script: DM_SERVER })
ok('直接调 douyin-dm-server.mjs（抖音关着）→ exit 3 且报抖音',
  r.status === 3 && r.stderr.includes('平台开关关着：抖音'), brief(r))

// ⑥ 不受管命令：任意开关下都不能出现退出码 3
for (const [name, platforms] of [['全关', OFF], ['全开', ON]]) {
  writeCfg({ platforms })
  r = run(['focus'])
  ok(`focus 不受管（${name}）→ exit 0`, r.status === 0, brief(r))
  r = run(['selftest', '--json'], { timeout: 120000 })
  ok(`selftest --json 不受管（${name}）→ 不是 exit 3`, r.status !== 3, brief(r))
}

console.log(`\ncli-gate-test: ${pass} 通过, ${fail} 失败`)
process.exit(fail ? 1 : 0)
