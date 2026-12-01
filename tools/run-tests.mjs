// run-tests —— 不依赖 npm 的测试跑轮（这台机器上 PATH 里没有 node/npm，
// `npm test` 跑不了，而她自己改完代码必须验证）。
//
//   node tools/run-tests.mjs            # 顺序跑全部套件，全绿退出 0
//   node tools/run-tests.mjs memory     # 只跑文件名含 "memory" 的
//
// 这里是唯一的套件清单（package.json 的 `test` 只调用本文件）：
// 含 client-* / 脑 / ESP32 通道与形象流水线全部套件，失败即停。
// 例外：test/esp32-tts-bench.mjs 是对比基准（默认要连 9880），不算套件，手动跑。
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
]

const filter = process.argv[2] || ''
const picked = filter ? TESTS.filter((t) => t.includes(filter)) : TESTS
if (!picked.length) {
  console.error(`没找到匹配「${filter}」的测试；可选：${TESTS.join(' / ')}`)
  process.exit(1)
}

// 测试要用同一份"真 node"（Electron 主进程里 process.execPath 不是 node）
const NODE = process.env.FEIYU_NODE || process.execPath
let bad = 0
for (const t of picked) {
  const file = path.join(HERE, '..', 'test', t)
  if (!fs.existsSync(file)) {
    console.log(`✗ ${t} —— 文件不存在`)
    bad++
    continue
  }
  const r = spawnSync(NODE, [file], { stdio: 'inherit', windowsHide: true, cwd: path.join(HERE, '..') })
  if (r.status === 0) console.log(`✓ ${t}`)
  else {
    console.log(`✗ ${t}（exit ${r.status ?? r.signal}）`)
    bad++
  }
}
console.log(bad ? `\n✗ ${bad}/${picked.length} 套没过` : `\n✓ 全部 ${picked.length} 套通过`)
process.exit(bad ? 1 : 0)