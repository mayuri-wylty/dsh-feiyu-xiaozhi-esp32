// run-tests —— 不依赖 npm 的测试跑轮（这台机器上 PATH 里没有 node/npm，
// `npm test` 跑不了，而她自己改完代码必须验证）。
//
//   node tools/run-tests.mjs            # 顺序跑全部套件，全绿退出 0
//   node tools/run-tests.mjs memory     # 只跑文件名含 "memory" 的
//
// 这里是唯一的套件清单（package.json 的 `test` 只调用本文件）：
// 含 client-* / 脑 / ESP32 通道与形象流水线全部套件，失败即停。
// 例外：test/esp32-tts-bench.mjs 是对比基准（默认要连 9880），不算套件，手动跑。
//
// 外部依赖缺失的套件标 SKIP 而不是 FAIL（见 REQUIRES）：条目**不删**，装好依赖自动恢复。
// SKIP 不影响退出码 —— 退出码只反映真正的失败。
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const TESTS = [
  'client-smoke.mjs',
  'client-render.mjs',
  'client-memory.mjs',
  'client-primitives.mjs',
  'client-general.mjs',
  'client-qq-wechat.mjs',
  'client-bili-douyin.mjs',
  'dag-ux-fixes-test.mjs',
  'stickers-test.mjs',
  'memory-test.mjs',
  'memory-recall-test.mjs',
  'memory-p0-test.mjs',
  'qq-human-test.mjs',
  'group-persona-test.mjs',
  'douyin-card-test.mjs',
  'card-match-test.mjs',
  'freedom-quota-test.mjs',
  'tts-sanitize-test.mjs',
  'focus-one-thing-test.mjs',
  'platforms-test.mjs',
  'cli-gate-test.mjs',
  'channels-test.mjs',
  'brain-runner-test.mjs',
  'tts-reftext-test.mjs',
  'voice-emotion-test.mjs',
  'web-shell-test.mjs',
  'recall-push-test.mjs',
  'imggen-test.mjs',
  'vision-test.mjs',
  'connections-qq-test.mjs',
  'connections-test.mjs',
  'connections-douyin-test.mjs',
  'ledger-test.mjs',
  'comment-engage-test.mjs',
  'reply-style-test.mjs',
  'memory-hygiene-test.mjs',
  'video-test.mjs',
  'produce-plan-test.mjs',
  'wanvid-test.mjs',
  // 脑（v3）：事件/巩固/装配/意图/隔离 —— 这五套挂了就别切 live
  'brain-contract-test.mjs',
  'brain-event-test.mjs',
  'brain-raw-test.mjs',
  'brain-ingest-atomic-test.mjs',
  'brain-compat-test.mjs',
  'brain-wechat-tail-test.mjs',
  'brain-platform-gate-test.mjs',
  'brain-migrate-test.mjs',
  'brain-alarm-test.mjs',
  'brain-keywords-test.mjs',
  'brain-topics-test.mjs',
  'brain-story-test.mjs',
  'brain-journal-test.mjs',
  'brain-review-test.mjs',
  'brain-vector-test.mjs',
  'brain-kag-test.mjs',
  'brain-dream-test.mjs',
  'brain-nightly-test.mjs',
  'brain-consolidate-test.mjs',
  'brain-prompt-test.mjs',
  'brain-prompt-layers-test.mjs',
  'brain-privacy-test.mjs',
  'brain-injection-test.mjs',
  'brain-panel-api-test.mjs',
  'brain-emit-coverage-test.mjs',
  'brain-backup-test.mjs',
  'brain-e2e-test.mjs',
  'brain-livecheck-test.mjs',
  'brain-eval-test.mjs',
  'brain-perf-test.mjs',
  'brain-intents-test.mjs',
  'brain-isolation-test.mjs',
  'brain-meta-test.mjs',
  'brain-claim-test.mjs',
  // ESP32 第五通道 + 形象流水线（B1–B6）：以前漏在这里，npm test 靠第二条命令补跑；
  // 现在统一收进来，单跑 `node tools/run-tests.mjs` 就是全量。
  'esp32-contract-test.mjs',
  'esp32-config-example-test.mjs',
  'esp32-settings-test.mjs',
  'esp32-gateway-test.mjs',
  'esp32-session-test.mjs',
  'esp32-host-test.mjs',
  'esp32-mcp-client-test.mjs',
  'esp32-selfcheck-test.mjs',
  'esp32-assets-serve-test.mjs',
  'esp32-providers-registry-test.mjs',
  'esp32-providers-api-test.mjs',
  'esp32-providers-test-test.mjs',
  'esp32-asr-test.mjs',
  'esp32-asr-volc-test.mjs',
  'esp32-audio-test.mjs',
  'esp32-vad-test.mjs',
  'esp32-sentence-test.mjs',
  'esp32-tts-test.mjs',
  'esp32-tts-cloud-test.mjs',
  'esp32-tts-stream-test.mjs',
  'esp32-tts-volc-test.mjs',
  'esp32-pipeline-wiring-test.mjs',
  'esp32-pipeline-asr-test.mjs',
  'esp32-pipeline-echo-test.mjs',
  'esp32-pipeline-qa-test.mjs',
  'esp32-brain-test.mjs',
  'esp32-avatar-gifcheck-test.mjs',
  'esp32-avatar-mapping-test.mjs',
  'esp32-avatar-pack-test.mjs',
  'esp32-avatar-store-test.mjs',
  'esp32-avatar-pipeline-test.mjs',
  'esp32-avatar-push-test.mjs',
  // 宿主路由契约（T03）：构造假 ctx 把插件 apply 一遍，钉死注册路径集合、
  // 信任栅栏与错误信封。搬迁 lib/routes/ 前后都必须绿。
  'host-routes-test.mjs',
  // 配置服务（T04）：坏 JSON / .bak / 恢复 / 锁 / 并发不丢更新 / 脱敏。
  // 全部走临时目录 + 真子进程，不碰真实配置。
  'config-store-test.mjs',
  // 医生（T05）：诊断注册表 + 修复白名单 + verify-by-reprobe + /api/doctor 两条路由。
  'doctor-test.mjs',
  // 命令行诊断（T06）：feiyu doctor 与面板同一形状、不假装宿主探针、只读；setup --dry-run 只查不装。
  'cli-doctor-test.mjs',
  'esp32-token-test.mjs',
  // 实验区 + 自我升级权限统一（T10）：单一 selfUpgradeAllowed()、默认关闭、开启需确认。
  'experimental-zone-test.mjs',
  // 光学 Token、动效物理工具与原子卡片契约（T01）
  'client-motion.mjs',
  // 设置页 Bento 工作台与 Ctrl+K 命令舱（T07）
  'client-workbench.mjs',
  // 「大肥鱼 · 生命中枢」沉浸主舞台与演示态零写守卫（T08）
  'client-stage.mjs',
  // Phase 2 活体栖境与记忆宇宙扩展路由（avatar/emotion、world、interact、stream、galaxy、self、alarm、review/touch）
  'world-routes-test.mjs',
  // 全栈升维路由（settings/bootstrap、world?view=core、voice/speak & listen、avatar/live2d 安全桥）
  'next-routes-test.mjs',
  // V2 演进核心测试套件（M1-M15）
  'v2-outbox-test.mjs',
  'v2-presets-diff-test.mjs',
  'v2-memory-privacy-test.mjs',
  'v2-handoff-ambient-test.mjs',
  'client-v2-test.mjs',
  // V3 共生体演进反例与契约测试套件（T01-T14）
  'v3-theme-and-llm-test.mjs',
  'v3-vision-and-stage-test.mjs',
  'v3-brain-and-outbox-test.mjs',
  'v3-esp32-and-parasite-test.mjs',
  // V3 第一性原理审查 10 项跨模块真闭环集成测试套件
  'v3-first-principles-loop-test.mjs',
  // 架构清淤与底座加固验收套件（client.js 立绘剥离 + 零 spawnSync + node:sqlite 收编）
  'v3-hardening-test.mjs',
  // Post-V3 DAG Wave 4-8 清债套件（T40 吞错黑匣子 + T50 brain_events 扩表）
  'swallow-test.mjs',
  'state-db-brain-test.mjs',
  // V5 架构治本测试套件（N20 SQLite v2 + N21 Connector 协议 + N22 Manifest 托管）
  'state-db-v5-test.mjs',
  'connector-protocol-test.mjs',
  'connector-manifest-test.mjs',
]

// T80 三档测试分层（fast < 15s 核心契约 / integration 跨模块与状态迁移 / hardware ESP32与重型媒体）
const FAST_SUITES = new Set([
  'client-stage.mjs',
  'swallow-test.mjs',
  'state-db-brain-test.mjs',
  'state-db-v5-test.mjs',
  'connector-protocol-test.mjs',
  'connector-manifest-test.mjs',
  'v3-theme-and-llm-test.mjs',
  'v3-vision-and-stage-test.mjs',
  'v3-brain-and-outbox-test.mjs',
  'v3-esp32-and-parasite-test.mjs',
  'v3-first-principles-loop-test.mjs',
  'v3-hardening-test.mjs',
  'host-routes-test.mjs',
])
const HARDWARE_RE = /(esp32|audio|video|wanvid|avatar|sovits|tts|rvc|asr|ui-shots)/i

const rawArg = process.argv[2] || ''
let picked = TESTS
if (rawArg.startsWith('--tier=')) {
  const tier = rawArg.slice('--tier='.length).trim().toLowerCase()
  if (tier === 'fast') picked = TESTS.filter((t) => FAST_SUITES.has(t))
  else if (tier === 'hardware') picked = TESTS.filter((t) => !FAST_SUITES.has(t) && HARDWARE_RE.test(t))
  else if (tier === 'integration') picked = TESTS.filter((t) => !FAST_SUITES.has(t) && !HARDWARE_RE.test(t))
  else {
    console.error(`未知测试分层「${tier}」，可选：fast / integration / hardware`)
    process.exit(1)
  }
} else if (rawArg) {
  picked = TESTS.filter((t) => t.includes(rawArg))
}
if (!picked.length) {
  console.error(`没找到匹配「${rawArg}」的测试；可选：${TESTS.join(' / ')}`)
  process.exit(1)
}

// ── 清单自检：磁盘上的测试文件必须都已登记 ──────────────────────────────────
// 以前三套 client 测试就是因为「写在 test/ 里但没人登记」长期不跑。这里把
// 「文件存在但清单里没有」变成一条明确警告并计入失败，避免再长出孤儿套件。
// 只认 test/ 下一层的 *-test.mjs 与 client-*.mjs；基准/工具（esp32-tts-bench、ui-shots）不算套件。
const TEST_DIR = path.join(HERE, '..', 'test')
const isSuiteFile = (f) => /^(client-.+|.+-test)\.mjs$/.test(f) && f !== 'esp32-tts-bench.mjs'
const onDisk = fs.existsSync(TEST_DIR) ? fs.readdirSync(TEST_DIR).filter(isSuiteFile).sort() : []
const unregistered = onDisk.filter((f) => !TESTS.includes(f))
if (unregistered.length) {
  console.log(`✗ 有 ${unregistered.length} 个测试文件没登记进 TESTS（写在 test/ 里但永远不会跑）：`)
  for (const f of unregistered) console.log(`    ${f}`)
  console.log('    把它们加进本文件的 TESTS 数组，或确认它们不是套件后改名/删除。')
}

// ── 外部依赖探测 ────────────────────────────────────────────────────────────
// 这些套件测的是真东西（抖音的 python 交互层、ffmpeg 渲染），依赖不在机器上时
// 它们必然红，但红得没有信息量 —— 那会让"全量绿"这个信号失效。所以缺依赖就 SKIP，
// 打印缺什么、怎么装。装好后无需改代码，自动恢复成正常跑。
const SOCIAL_PY = 'D:/social-auto-upload/.venv/Scripts/python.exe'
const SOCIAL_MODULE = 'D:/social-auto-upload/douyin_interact.py'

const exists = (p) => { try { return fs.existsSync(p) } catch { return false } }
/** 在 PATH 或常见安装位置找可执行文件（不真的执行，只判断存在）。 */
function onPath(bin) {
  const dirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean)
  const exts = String(process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';')
  for (const d of dirs) for (const e of ['', ...exts]) {
    if (exists(path.join(d, bin + e.toLowerCase())) || exists(path.join(d, bin + e))) return true
  }
  return false
}
const hasFfmpeg = () => ['D:/rvc/bin/ffmpeg.exe'].some(exists) || onPath('ffmpeg')
const hasSocialPy = () => exists(SOCIAL_PY)

/** 套件 → 缺失时打印的 {缺什么, 怎么装}。返回 null 表示依赖齐了。 */
const REQUIRES = {
  'card-match-test.mjs': () => hasSocialPy() ? null : {
    what: 'social-auto-upload 的 python',
    how: `python -m venv D:/social-auto-upload/.venv && D:/social-auto-upload/.venv/Scripts/pip install -r D:/social-auto-upload/requirements.txt（或设 FEIYU_PY 指向已有解释器）`,
  },
  'comment-engage-test.mjs': () => exists(SOCIAL_MODULE) ? null : {
    what: 'D:/social-auto-upload/douyin_interact.py',
    how: '克隆 social-auto-upload 到 D:/social-auto-upload（这些断言读的是它的源码）',
  },
  'reply-style-test.mjs': () => exists(SOCIAL_MODULE) ? null : {
    what: 'D:/social-auto-upload/douyin_interact.py',
    how: '克隆 social-auto-upload 到 D:/social-auto-upload（这些断言读的是它的源码）',
  },
  'video-test.mjs': () => hasFfmpeg() ? null : {
    what: 'ffmpeg',
    how: '装 ffmpeg 并放进 PATH，或放 D:/rvc/bin/ffmpeg.exe，或在配置里设 video.ffmpeg',
  },
  'wanvid-test.mjs': () => hasFfmpeg() ? null : {
    what: 'ffmpeg',
    how: '装 ffmpeg 并放进 PATH，或放 D:/rvc/bin/ffmpeg.exe，或在配置里设 video.ffmpeg',
  },
}

// 测试要用同一份"真 node"（Electron 主进程里 process.execPath 不是 node）
const NODE = process.env.FEIYU_NODE || process.execPath
let bad = unregistered.length ? unregistered.length : 0
let skipped = 0
for (const t of picked) {
  const file = path.join(HERE, '..', 'test', t)
  if (!fs.existsSync(file)) {
    console.log(`✗ ${t} —— 文件不存在`)
    bad++
    continue
  }
  const missing = REQUIRES[t]?.()
  if (missing) {
    console.log(`- ${t} —— SKIP：缺 ${missing.what}`)
    console.log(`    ${missing.how}`)
    skipped++
    continue
  }
  const r = spawnSync(NODE, [file], { stdio: 'inherit', windowsHide: true, cwd: path.join(HERE, '..') })
  if (r.status === 0) console.log(`✓ ${t}`)
  else {
    console.log(`✗ ${t}（exit ${r.status ?? r.signal}）`)
    bad++
  }
}
const ran = picked.length - skipped
const failedSuites = bad - unregistered.length
const tally = [`通过 ${ran - failedSuites}`, ...(skipped ? [`skip ${skipped}`] : []),
  ...(failedSuites ? [`失败 ${failedSuites}`] : []),
  ...(unregistered.length ? [`未登记 ${unregistered.length}`] : [])].join(' / ')
console.log(bad ? `\n✗ ${bad}/${picked.length + unregistered.length} 套没过（${tally}）` : `\n✓ 全部 ${picked.length} 套通过（${tally}）`)
process.exit(bad ? 1 : 0)