// doctor —— 诊断：把 lib/doctor 的待处理清单在命令行里打印出来。
//
//   node feiyu.mjs doctor          # 人读
//   node feiyu.mjs doctor --json   # 机器读（与面板 GET /api/doctor 同一形状）
//
// 两条纪律：
//   ① **不重新实现探测**。这里只是 createDoctor() 的一个调用方：探针、修复白名单、
//      排序、counts 全部来自 lib/doctor，和面板走同一份代码、同一个条目形状。
//   ② **只跑命令行看得到的探针**。通道进程与 ESP32 网关的活状态只存在于宿主进程
//      （channels.status() / esp32Host.status()）；命令行进程里拿不到。硬凑一个
//      「进程没跑」的判断只会造出「QQ 明明在回话，doctor 说它没在跑」这种假警报 ——
//      T05 已经为此踩过一次坑。所以这三项直接不跑，并在输出里如实说明。
//
// 命令行是**只读**的：不做一键修复（修复要重探宿主里的通道/网关，只有面板能做）。
// 需要修的时候，条目上的 fix 文案就是面板里那个按钮的名字。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDoctor, DEFAULT_PROBES } from '../../lib/doctor/index.js'
import { createFixes } from '../../lib/doctor/fixes.js'
import { createConfigStore } from '../../lib/config-store.js'
import { config } from '../../core/lib/config.mjs'
import { configPath, dataDir, dataPath } from '../../core/lib/paths.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(fs.readFileSync(path.join(HERE, '..', '..', 'package.json'), 'utf8'))

/**
 * 只存在于宿主进程里的探针：命令行看不到，也不该假装看到。
 * 对应 lib/doctor/probes/{channels,esp32,firewall}.js。
 */
const HOST_ONLY_PROBE_IDS = new Set(['channels', 'esp32', 'firewall'])

/** 修复入口里需要宿主进程的那几条：命令行不给「一键修复」的承诺。 */
const HOST_ONLY_FIX_IDS = new Set([
  'channel.qq.down',
  'channel.wechat.down',
  'channel.douyin.down',
  'esp32.gateway.down',
  'esp32.token.unset',
  'esp32.firewall.missing',
  'esp32.firewall.disabled',
])

const SEVERITY_LABEL = { blocker: '阻断', warn: '注意', info: '提示' }

/** 命令行的探针依赖：与 lib/index.js 的 doctorCtx 同源，缺的只有宿主对象。 */
function cliContext() {
  const store = createConfigStore({ configPath })
  return {
    store,
    readToolConfig: config,
    dataDir: dataDir,
    selftestPassedPath: dataPath('selftest-passed.json'),
    bakAvailable: () => {
      try { return fs.existsSync(store.bakFile) } catch { return false }
    },
    // 0 = 不在开机宽限里。命令行是一次性体检，不是「宿主刚起来」，
    // 不该因为 90 秒宽限把真问题藏起来。
    startedAt: 0,
  }
}

/** 命令行版本的修复白名单：去掉必须由宿主进程执行的那些。 */
function cliFixes(ctx) {
  const all = createFixes(ctx)
  return Object.fromEntries(Object.entries(all).filter(([id]) => !HOST_ONLY_FIX_IDS.has(id)))
}

function buildDoctor() {
  const ctx = cliContext()
  return createDoctor({
    probes: DEFAULT_PROBES.filter((p) => !HOST_ONLY_PROBE_IDS.has(p.id)),
    fixes: cliFixes(ctx),
    ctx,
  })
}

/** 只在命令行里出现的说明：为什么不查这几项、去哪儿查。 */
function printNotProbed(skipped) {
  console.log(`命令行跳过：${skipped.join(' / ')}`)
  console.log('  通道进程、ESP32 网关、防火墙的实时状态只存在于宿主进程里 —— 命令行这边')
  console.log('  拿不到，编一个「没在跑」只会造出假警报。看这三项：DSH 设置里的「大肥鱼」面板。')
}

const timeText = (ms) => new Date(ms).toLocaleString('zh-CN', { hour12: false })

export async function run(argv = []) {
  const json = argv.includes('--json')
  const doctor = buildDoctor()
  const snap = await doctor.snapshot()
  const fixable = doctor.fixableIds()
  const skipped = DEFAULT_PROBES.filter((p) => HOST_ONLY_PROBE_IDS.has(p.id)).map((p) => p.id)

  if (json) {
    // 与 GET /api/doctor 同一形状（面板能直接吃）；多出的 notProbed 明确告诉消费方
    // 「这几项命令行没查」—— 空清单不能被读成「一切正常」。
    console.log(JSON.stringify({ ...snap, fixable, notProbed: skipped }, null, 2))
    process.exit(snap.ok ? 0 : 1)
  }

  const { counts, entries } = snap
  console.log(`大肥鱼·诊断 v${pkg.version}`)
  console.log(`配置：${configPath}`)
  console.log(`检查时间：${timeText(snap.checkedAt)}`)
  console.log('')

  if (!entries.length) {
    console.log('══════════ 一切正常，没有待处理项 ══════════')
  } else {
    console.log(`阻断 ${counts.blocker} · 注意 ${counts.warn} · 提示 ${counts.info}`)
    console.log('')
    for (const e of entries) {
      const tag = SEVERITY_LABEL[e.severity] ?? e.severity
      console.log(`[${tag}] ${e.title}`)
      if (e.detail) console.log(`       ${e.detail.replace(/\n/g, '\n       ')}`)
      if (e.fix) {
        // 命令行是只读的：白名单里的自动修复也只能在面板里点
        const how = fixable.includes(e.id) ? '面板里可一键修复' : '需要人来做'
        console.log(`       → ${e.fix.label}（${how}）${e.fix.why ? '：' + e.fix.why : ''}`)
      }
      if (e.stale) console.log('       （这条来自上次落盘的体检报告，不是此刻的探测）')
      console.log('')
    }
    if (counts.blocker) console.log('有阻断项 —— 先修它们，其余多半会跟着消失。')
  }

  if (snap.probeErrors?.length) {
    console.log('')
    console.log('探针自身出错（医生坏了也要看得见）：')
    for (const p of snap.probeErrors) console.log(`  ${p.probe}: ${p.error}`)
  }

  console.log('')
  printNotProbed(skipped)
  console.log('需要修的时候：打开 DSH 设置里的「大肥鱼」面板，首屏就是这张清单，')
  console.log('带按钮的条目可以直接点（命令行只读，不代替你改任何东西）。')
  process.exit(snap.ok ? 0 : 1)
}
