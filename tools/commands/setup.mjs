// setup —— 幂等引导：先查「缺什么」，只装缺的，最后把「仍需人来做」列清楚。
//
//   node feiyu.mjs setup              # 查 → 装缺的 → 跑 doctor
//   node feiyu.mjs setup --dry-run    # 只查，不装（--json 可机器读）
//   node feiyu.mjs setup --force      # 重新下载/解压（透传给 setup-deps.ps1）
//
// 两条纪律：
//   ① **不重写安装逻辑**。下载、SHA256 校验、解压越界检查、venv、junction 全在
//      scripts/setup-deps.ps1 里；这里只做「探测 + 决定传哪些 -SkipXxx + 汇总」。
//      重写一遍就等于有两份会各自漂移的安装脚本。
//   ② **已经装好的不重装**。setup-deps.ps1 本身幂等，但 pip/chromium 每次都要跑一遍；
//      这里按目录探测直接传 -SkipXxx，装好的部分一秒跳过。
//
// 这个命令不碰密钥、不登录任何账号 —— 扫码/粘贴 cookie 必须人来做（见结尾清单）。
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { configPath, dataPath } from '../../core/lib/paths.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.join(HERE, '..', '..')
const INSTALLER = path.join(REPO, 'scripts', 'setup-deps.ps1')

const exists = (p) => { try { return fs.existsSync(p) } catch { return false } }
const repoPath = (...parts) => path.join(REPO, ...parts)

/** 能在本机自检的部分（setup-deps.ps1 负责装）。 */
const SECTIONS = [
  {
    key: 'napcat',
    label: 'QQ 网关 NapCat（注入版 + 独立版）',
    unlocks: 'QQ 通道',
    skipFlag: '-SkipNapCat',
    installed: () => exists(repoPath('deps', 'napcat', 'napcat', 'NapCatWinBootMain.exe'))
      && exists(repoPath('deps', 'napcat-old', 'node.exe')),
    hint: '装完还要：扫码登录 QQ、在 onebot11_<QQ号>.json 里启用 127.0.0.1:3000',
  },
  {
    key: 'douyin',
    label: '抖音环境（patchright + Chromium）',
    unlocks: '抖音通道',
    skipFlag: '-SkipDouyin',
    installed: () => exists(repoPath('deps', 'douyin', '.venv', 'Scripts', 'python.exe')),
    hint: '装完还要：node feiyu.mjs douyin login（扫码）',
  },
  {
    key: 'wechat',
    label: '微信环境（wechatauto-replica）',
    unlocks: '微信通道',
    skipFlag: '-SkipWeChat',
    installed: () => exists(repoPath('deps', 'wechat', '.venv', 'Scripts', 'python.exe')),
    hint: '装完还要：先在 PC 版微信客户端登录',
  },
]

/** 只读盘上的用户配置（不吃 DEFAULTS 里写死的本机路径）。 */
function readUserConfig() {
  try {
    const raw = fs.readFileSync(configPath, 'utf8').replace(/^﻿/, '')
    const cfg = JSON.parse(raw)
    return cfg && typeof cfg === 'object' && !Array.isArray(cfg) ? cfg : {}
  } catch { return {} }
}

function probePython() {
  for (const [exe, args, note] of [
    ['py', ['-3.12', '-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)'], 'py -3.12'],
    ['python', ['-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)'], 'python'],
  ]) {
    const r = spawnSync(exe, args, { timeout: 10_000, windowsHide: true })
    if (r.status === 0) return { ok: true, detail: `找到了 ${note}（3.10+）` }
  }
  return { ok: false, detail: '没找到 3.10+ 的 Python —— 装一个（推荐 3.12）并加进 PATH' }
}

function probeFfmpeg() {
  const user = readUserConfig()
  const configured = String(user?.video?.ffmpeg ?? user?.rvc?.ffmpeg ?? '').trim()
  if (configured) return { ok: exists(configured), detail: configured }
  const r = spawnSync('ffmpeg', ['-version'], { timeout: 8000, windowsHide: true })
  return { ok: r.status === 0, detail: r.status === 0 ? 'PATH 里有' : '不在 PATH，也没在配置里写 video.ffmpeg' }
}

function probeSovits() {
  const user = readUserConfig()
  const cmd = String(user?.voice?.sovitsCmd ?? '').trim()
  const script = String(user?.voice?.sovitsScript ?? '').trim()
  if (!cmd && !script) return { ok: false, detail: '配置里没写 voice.sovitsCmd / voice.sovitsScript（没装语音就不必管）' }
  const missing = [cmd, script].filter((p) => p && !exists(p))
  return { ok: missing.length === 0, detail: missing.length ? `路径不存在：${missing.join('；')}` : '路径都在' }
}

function collect({ requiredPython }) {
  const sections = SECTIONS.map((s) => ({ ...s, ok: s.installed() }))
  const python = probePython()
  const ffmpeg = probeFfmpeg()
  const sovits = probeSovits()
  return {
    sections,
    python: { ...python, required: requiredPython && !python.ok },
    ffmpeg,
    sovits,
    missingSections: sections.filter((s) => !s.ok),
  }
}

function printSummary(state) {
  console.log('── 本机已装 / 还缺什么 ──')
  console.log(`  ✓ Node.js v${process.versions.node}（本命令正在用它跑）`)
  for (const s of state.sections) {
    console.log(`  ${s.ok ? '✓' : '✗'} ${s.label}${s.ok ? '' : ` —— 解锁「${s.unlocks}」`}`)
    if (!s.ok) console.log(`      ${s.hint}`)
  }
  console.log(`  ${state.python.ok ? '✓' : '✗'} Python：${state.python.detail}`)
  console.log(`  ${state.ffmpeg.ok ? '✓' : '✗'} ffmpeg：${state.ffmpeg.detail}（可选）`)
  console.log(`  ${state.sovits.ok ? '✓' : '✗'} GPT-SoVITS：${state.sovits.detail}（可选）`)
  console.log('')
}

/** 装完/跳过之后，仍然只能由人完成的步骤。 */
function printManualSteps(state) {
  const rows = []
  if (!state.sections.find((s) => s.key === 'napcat').ok) rows.push('QQ：setup 装好 NapCat 之后，运行 scripts\\napcat\\start-napcat-standalone.bat 扫码登录')
  if (!exists(dataPath('credentials.json'))) rows.push('B站：浏览器登录鱼的号 → F12 → Application → Cookies，把 SESSDATA / bili_jct / buvid3 填进面板的 B站 卡片')
  if (!exists(dataPath('douyin-cookies.json'))) rows.push('抖音：node feiyu.mjs douyin login（扫码；环境装好之后）')
  rows.push('QQ 首次登录后：在 deps\\napcat-old\\napcat\\config\\onebot11_<QQ号>.json 启用 127.0.0.1:3000 的 HTTP 服务')
  rows.push('微信：先在 PC 版微信客户端登录，再启动微信通道')
  console.log('── 仍需你手动完成（无法自动化）──')
  for (const r of rows) console.log(`  · ${r}`)
  console.log('')
}

export async function run(argv = []) {
  const dryRun = argv.includes('--dry-run') || argv.includes('--check')
  const json = argv.includes('--json')
  const force = argv.includes('--force')

  if (process.platform !== 'win32') {
    console.error('setup 只支持 Windows（NapCat / venv / junction 都依赖 Windows 环境）。')
    process.exit(1)
  }
  if (!exists(INSTALLER)) {
    console.error(`找不到安装脚本：${INSTALLER}`)
    process.exit(1)
  }

  // 抖音/微信缺的时候才要求 Python —— 只开 QQ 的人不需要装 Python
  const needPython = SECTIONS.some((s) => s.key !== 'napcat' && !s.installed())
  const state = collect({ requiredPython: needPython })

  if (json) {
    console.log(JSON.stringify({
      ok: state.missingSections.length === 0 && (!state.python.required || state.python.ok),
      dryRun,
      sections: state.sections.map((s) => ({ key: s.key, installed: s.ok, unlocks: s.unlocks })),
      python: state.python,
      ffmpeg: state.ffmpeg,
      sovits: state.sovits,
    }, null, 2))
    process.exit(state.missingSections.length === 0 ? 0 : 1)
  }

  printSummary(state)

  if (state.python.required) {
    console.error('缺少 Python —— 抖音/微信环境装不了。先装 Python 3.12 并加进 PATH，再跑一次 setup。')
    process.exit(1)
  }

  if (!state.missingSections.length) {
    console.log('环境齐了，不需要安装。')
  } else if (dryRun) {
    console.log(`--dry-run：会安装 ${state.missingSections.map((s) => s.label).join('、')}。去掉 --dry-run 才会真的装。`)
    console.log('')
    printManualSteps(state)
    process.exit(1)
  } else {
    const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', INSTALLER]
    for (const s of state.sections) if (s.ok) args.push(s.skipFlag)
    if (force) args.push('-Force')
    console.log(`运行安装脚本：powershell ${args.slice(3).join(' ')}`)
    console.log('')
    const r = spawnSync('powershell.exe', args, { stdio: 'inherit', cwd: REPO })
    if (r.error) { console.error(`安装脚本起不来：${r.error.message}`); process.exit(1) }
    if (r.status !== 0) {
      console.error(`安装脚本退出码 ${r.status} —— 照上面的报错处理，然后重跑 setup（已装好的部分会跳过）。`)
      process.exit(r.status || 1)
    }
  }

  printManualSteps(state)

  // 装完立刻用同一套探针复检 —— 不另写一份「装好了没有」的判断
  console.log('── 复检（与面板同一套探针）──')
  console.log('')
  const d = spawnSync(process.execPath, [path.join(REPO, 'feiyu.mjs'), 'doctor'], { stdio: 'inherit', cwd: REPO })
  process.exit(d.status ?? 0)
}
