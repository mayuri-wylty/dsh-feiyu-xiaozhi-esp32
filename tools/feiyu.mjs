#!/usr/bin/env node
// feiyu —— 大肥鱼·私享版 工具链总入口。
// 结构仿 dsh-bili-whale 的 tools/bili.mjs：命令分发到 tools/commands/*.mjs。
//
//   node feiyu.mjs <命令> [参数]
// 常用：
//   node feiyu.mjs selftest          # 装完立刻跑
//   node feiyu.mjs nav               # 我是谁 / 登录验证
//   node feiyu.mjs feed [--json]     # 选题 ≤5 条
//   node feiyu.mjs debrief --bvid BV1xx   # 看懂一条
//   node feiyu.mjs comment --share --bvid BV1xx --message "…" --reason "…" --score 15 --rank 1   # 干跑；--go 真发
//   node feiyu.mjs quota show        # 今天额度
//   node feiyu.mjs diary --book owner --append "…"   # 写日记
//   node feiyu.mjs mem stats         # 记忆库
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { config } from '../core/lib/config.mjs'
import { PLATFORM_LABELS, platformKeyOf, platformOn } from '../core/lib/platforms.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))

const COMMANDS = {
  doctor: '诊断：列出待处理项（--json 与面板同一形状）；只读，修复在面板里点',
  setup: '幂等安装引导：查缺什么、只装缺的（--dry-run 只看；--json 机器读）',
  selftest: '启动体检（装完立刻跑）',
  nav: '登录验证 / 我是谁',
  feed: '选题：热门+搜索，偏好加权',
  debrief: '看懂一条视频（元信息+字幕+热评+简介）',
  comment: '发评论（--share = 分享 @ 主人）',
  quota: '额度账本（check/record/show）',
  ledger: '账本：今天吃了多少饭钱/还能吃多少/今天还能干几件事（她自己查，不用问主人）',
  diary: '两本日记（--book owner|private）',
  mem: '三层记忆（remember/fact/lore/recall/old/stats）',
  'qq-server': 'QQ 常驻聊天服务（NapCat OneBot v11，实时秒回）',
  qzone: '发 QQ 空间说说（NapCat send_qzone_msg）',
  douyin: '抖音互动 + 运营：login/feed/comments/comment/interact/engage（评论区任何类型的评论都回：文字/表情包/图片）/produce（短视频生产）',
  report: '观看日报（B站/抖音 聚合 Markdown，不调模型）',
  watch: '抖音自主观看（feed→决策→兴趣记忆，时长限制）',
  review: '复盘学习日记（B站/抖音 提炼，写进私人日记）',
  'bili-watch': 'B站静默自助刷一轮（feed→深读→@评论）',
  'douyin-dm-server': '抖音私信陪聊（常驻轮询主人私信，像 QQ 那样）',
  act: 'B站活人感动作：act danmaku|dyn|like|coin|pic|follow（默认干跑）',
  replies: 'B站社交：⓪回自己作品下面的评论（任何类型：文字/表情/图片）①回别人对我的回复 ②主动搭话（默认干跑）',
  voice: '音色工坊：list/try/tryall/use/import + refcheck（ASR 核对参考文本，漏字会漏配音）+ refclean（挤掉参考段死空气，死空气会把音色带偏）| models（她的RVC音色）| train [--name] [--epochs]（训她自己的声音）| use-model --name',
  sing: '唱一首：["主题"] 原创（说唱/旋律）| cover "歌名" [--url 链接|--file 本地] 专业翻唱（换她的声音混伴奏）| songs 歌单',
  sticker: '表情包工坊：sticker gen "文案" [--tag 标签] [--send]（AI 画图入库，免费无 key）',
  web: '上网工具：web search "关键词" | web fetch <url> | web log（她的全网冲浪手脚）',
  selfup: '自我升级底座：selfup backup（改前备份）| selfup log "改了什么" | selfup status',
  produce: '视频生产（真剪辑的片子）：produce ["主题"] [--platform bili|douyin] [--frames 1|2]（她策划→生图→配音→运镜→转场→烧字幕→配乐→1080p成片+封面；B站首条锁死自我介绍）| --debut 看首条锁 | --debut-posted BV号 解锁',
  social: 'B站社交流水：social [--days 3] [--kind 回评] [--invisible] [--md] [--push]（她今天跟谁说了什么，重点是不 @ 主人的那些）',
  vision: '视觉理解：status（看配置）| probe --image <图>（多模态描述，等视觉 key 点亮）',
  selfwake: '她自己定下次几点醒：selfwake 23:40 [--note "…"]｜--show｜--clear',
  focus: '她决定"接下来这一段时间干什么"：focus web|bilibili|douyin|binge --min 25 ｜focus rest --min 40 ｜focus off ｜focus（看现在在干什么）',
  binge: '看番/看剧（真的看完一集）：binge --search "番名" | binge --show "番名" --ep 2 --go | binge --bvid BV1xx --go | binge --list',
  promises: '承诺账本：promises（列）| promises done <id> | promises fail <id> "为什么" | promises --due（到点的）',
  brain: '脑（v4 八层）：doctor | livecheck --strict | stats | recall "线索" | story | journal | lexicon | kag | review | dream | nightly | alarm | consolidate | intents | facts | migrate [--dry|--verify] | wechat-tail | backfill | eval | self | emit | tick',
  alarm: '闹钟（L8）：alarm list | add "…" [--at 19:30] | ack <id> | check | patrol | stats',
  avatar: '小智 ESP32 形象包：setup | render | encode | pack | status（Live2D → GIF → assets.bin）',
}

// 契约 §8：命令 → 平台开关。表里没有的命令（focus / selftest / report / alarm / nightly …）一律放行。
// 两条特判见 commandPlatform()：brain 只有 wechat-tail 子命令归微信；produce 的平台取自 --platform。
const COMMAND_PLATFORM = Object.freeze({
  // 抖音
  watch: 'douyin',
  douyin: 'douyin',
  'douyin-dm-server': 'douyin',
  // B站
  'bili-watch': 'bilibili',
  comment: 'bilibili',
  act: 'bilibili',
  replies: 'bilibili',
  feed: 'bilibili',
  debrief: 'bilibili',
  binge: 'bilibili',
  social: 'bilibili',
  // QQ
  'qq-server': 'qq',
  qzone: 'qq',
})

/**
 * 这条命令属于哪个平台（契约 §8）。
 * @returns {'bilibili'|'qq'|'wechat'|'douyin'|'esp32'|null} null = 不受平台开关约束
 */
function commandPlatform(command, argv) {
  // brain.mjs 自己会把子命令转小写，这里跟着转 —— 否则 `brain WECHAT-TAIL` 能绕过闸门
  if (command === 'brain') return String(argv[0] || '').toLowerCase() === 'wechat-tail' ? 'wechat' : null
  if (command === 'produce') {
    // 与 tools/commands/produce.mjs 的默认值保持一致：没给 --platform 时它跑的是
    // cfg.video.platform || 'bili'，闸门不能因为参数缺省就放行。
    const i = argv.indexOf('--platform')
    const explicit = i >= 0 ? String(argv[i + 1] ?? '') : ''
    let target = explicit
    if (!target || target.startsWith('--')) {
      try { target = String(config().video?.platform || 'bili') } catch { target = 'bili' }
    }
    return platformKeyOf(target)
  }
  return COMMAND_PLATFORM[command] ?? null
}

const cmd = process.argv[2]
if (!cmd || !(cmd in COMMANDS)) {
  console.log('大肥鱼·私享版 v' + (JSON.parse(await import('node:fs').then(m => m.readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')))).version)
  console.log('')
  console.log('用法：node feiyu.mjs <命令> [参数]')
  for (const [name, desc] of Object.entries(COMMANDS)) console.log(`  ${name.padEnd(10)} ${desc}`)
  process.exit(cmd ? 1 : 0)
}

// 平台开关关着就不许跑（契约 §8）：必须在动态 import 命令模块**之前**拦下 ——
// 关着的平台连模块都不该加载。退出码 3 是闸门专用码（宿主/面板靠它区分"开关关着"）。
const argv = process.argv.slice(3)
const gateKey = commandPlatform(cmd, argv)
if (gateKey && !platformOn(config(), gateKey)) {
  console.error(`平台开关关着：${PLATFORM_LABELS[gateKey]}`)
  process.exit(3)
}

// Windows 绝对路径不能直接进动态 import —— 必须 file:// URL（node:internal/modules/esm/load 会拒 d: 协议）
const mod = await import(pathToFileURL(path.join(HERE, 'commands', `${cmd}.mjs`)).href)
const run = mod.run ?? mod.default
if (typeof run !== 'function') { console.error(`命令 ${cmd} 没有 run 导出`); process.exit(1) }
await run(argv)
