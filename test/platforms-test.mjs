// 平台开关（platforms.mjs）回归测试
//
// 要防的回归：
//   ① 旧配置里三个旗标互相覆盖，迁移后必须折算成一个确定的布尔值，且**只能跑一次不出错**
//   ② `platformOn` 在没有 `platforms.<key>` 时也要答得上来（现场升级、面板没打开过）
//   ③ 命令行/记忆闸门靠 `platformKeyOf` 认平台，`tools` / `self` / `misc` 必须放行
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const REPO = path.dirname(new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
const {
  PLATFORM_KEYS, PLATFORM_LABELS, platformKeyOf, legacyDerived, platformOn, migratePlatforms,
} = await import(pathToFileURL(path.join(REPO, 'tools', 'lib', 'platforms.mjs')).href)

let pass = 0, fail = 0
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${extra ? ' — ' + extra : ''}`) }
}

// ① 常量：五个平台，顺序即面板顺序，标签齐全
ok('五个平台键', PLATFORM_KEYS.length === 5 && PLATFORM_KEYS.join(',') === 'bilibili,qq,wechat,douyin,esp32')
ok('每个键都有标签', PLATFORM_KEYS.every((k) => typeof PLATFORM_LABELS[k] === 'string' && PLATFORM_LABELS[k]))

// ② platformKeyOf：别名、chatId 前缀、不受管来源
const aliasCases = [
  ['bilibili', 'bilibili'], ['bili', 'bilibili'], ['B站', 'bilibili'],
  ['qq', 'qq'], ['qzone', 'qq'], ['qq-owner', 'qq'],
  ['douyin', 'douyin'], ['douyin-dm', 'douyin'],
  ['wechat', 'wechat'], ['wx', 'wechat'],
  ['esp32', 'esp32'],
  ['qq:123456', 'qq'], ['wechat:filehelper', 'wechat'], ['douyin-dm:123', 'douyin'],
  ['tools', null], ['self', null], ['misc', null], ['', null], [null, null], [undefined, null], ['system', null],
]
for (const [input, want] of aliasCases) {
  ok(`platformKeyOf(${JSON.stringify(input)}) === ${JSON.stringify(want)}`, platformKeyOf(input) === want, String(platformKeyOf(input)))
}

// ③ platformOn 缺省语义：没迁移的旧配置也要给答案
ok('空配置：B站默认开', platformOn({}, 'bilibili') === true)
ok('空配置：抖音默认开', platformOn({}, 'douyin') === true)
ok('空配置：ESP32 默认开', platformOn({}, 'esp32') === true)
ok('空配置：QQ 默认关（要扫码登录，不能自作主张连着）', platformOn({}, 'qq') === false)
ok('空配置：微信默认关', platformOn({}, 'wechat') === false)
ok('platforms.bilibili=false → 关', platformOn({ platforms: { bilibili: false } }, 'bilibili') === false)
ok('platforms.esp32=false 压过 esp32.enabled', platformOn({ platforms: { esp32: false }, esp32: { enabled: true } }, 'esp32') === false)
ok('esp32.enabled=false 旧旗标仍生效', platformOn({ esp32: { enabled: false } }, 'esp32') === false)
ok('qq.startWithDsh=true → 开', platformOn({ qq: { startWithDsh: true } }, 'qq') === true)
ok('platforms.qq=true 压过缺省', platformOn({ platforms: { qq: true } }, 'qq') === true)
ok('platforms.qq=false 压过 startWithDsh', platformOn({ platforms: { qq: false }, qq: { startWithDsh: true } }, 'qq') === false)
ok('bilibili.enabled=false 旧旗标仍生效', platformOn({ bilibili: { enabled: false } }, 'bilibili') === false)

// ④ legacyDerived 与 platformOn（无显式布尔时）逐项一致
for (const key of PLATFORM_KEYS) {
  const cfgs = [
    {},
    { platforms: { [key]: false } },
    { platforms: { [key]: true } },
    { qq: { startWithDsh: true }, wechat: { startWithDsh: true } },
  ]
  ok(`legacyDerived 与 platformOn 一致（${key}）`,
    cfgs.every((c) => !(typeof c.platforms?.[key] === 'boolean') ? legacyDerived(c, key) === platformOn(c, key) : platformOn(c, key) === c.platforms[key]))
}

// ⑤ 迁移：旧旗标 → 五个布尔值，startWithDsh 退役
const legacy = {
  platforms: { qq: true },
  qq: { startWithDsh: true, port: 8080 },
  wechat: { enabled: true, startWithDsh: true },
  douyin: { enabled: true, dm: { enabled: true, startWithDsh: true } },
  bilibili: { enabled: true },
  esp32: { enabled: true },
  freedom: { startWithDsh: true, enabled: true },
}
const m1 = migratePlatforms(legacy)
ok('迁移：本次有变化', m1.changed === true && m1.already === false)
ok('迁移：五个键都是布尔', PLATFORM_KEYS.every((k) => typeof m1.cfg.platforms[k] === 'boolean'))
ok('迁移：B站开', m1.cfg.platforms.bilibili === true)
ok('迁移：QQ 开（platforms.qq:true）', m1.cfg.platforms.qq === true)
ok('迁移：微信开（startWithDsh）', m1.cfg.platforms.wechat === true)
ok('迁移：抖音开', m1.cfg.platforms.douyin === true)
ok('迁移：ESP32 开', m1.cfg.platforms.esp32 === true)
ok('迁移：qq.startWithDsh 已删除', !('startWithDsh' in (m1.cfg.qq || {})))
ok('迁移：wechat.startWithDsh 已删除', !('startWithDsh' in (m1.cfg.wechat || {})))
ok('迁移：douyin.dm.startWithDsh 已删除', !('startWithDsh' in (m1.cfg.douyin?.dm || {})))
ok('迁移：freedom.startWithDsh 保留', m1.cfg.freedom?.startWithDsh === true)
ok('迁移：其它字段没丢', m1.cfg.qq?.port === 8080 && m1.cfg.douyin?.dm?.enabled === true)
ok('迁移：盖了戳', m1.cfg.migrations?.platforms2 === true)
ok('迁移：removed 列出三条', m1.removed.sort().join(',') === 'douyin.dm.startWithDsh,qq.startWithDsh,wechat.startWithDsh')
ok('迁移：不动原对象', legacy.qq.startWithDsh === true && legacy.platforms.qq === true)

// ⑥ 幂等：再跑一次什么都不变
const m2 = migratePlatforms(m1.cfg)
ok('重复迁移：already=true', m2.already === true)
ok('重复迁移：changed=false', m2.changed === false)
ok('重复迁移：platforms 不变', JSON.stringify(m2.cfg.platforms) === JSON.stringify(m1.cfg.platforms))

// ⑦ 即便戳丢了，推导值也收敛到同一结果
const noStamp = JSON.parse(JSON.stringify(m1.cfg)); delete noStamp.migrations
const m3 = migratePlatforms(noStamp)
ok('戳丢了也收敛', JSON.stringify(m3.cfg.platforms) === JSON.stringify(m1.cfg.platforms))

// ⑧ 显式布尔优先：面板已经写过 platforms.qq=false，旧旗标不能再把它翻回来
const m4 = migratePlatforms({ platforms: { qq: false }, qq: { startWithDsh: true } })
ok('显式 false 优先于 startWithDsh', m4.cfg.platforms.qq === false)

// ⑨ 默认关的两个平台：只写 enabled 不够，缺 startWithDsh 就还是关
const m5 = migratePlatforms({ qq: { enabled: true }, wechat: { enabled: true } })
ok('qq.enabled 单独不点亮开关', m5.cfg.platforms.qq === false)
ok('wechat.enabled 单独不点亮开关', m5.cfg.platforms.wechat === false)

// ⑩ 坏输入不炸
for (const bad of [null, undefined, 0, 'x', []]) {
  const r = migratePlatforms(bad)
  ok(`坏输入 ${JSON.stringify(bad)} 不炸`, r && typeof r.cfg === 'object' && PLATFORM_KEYS.every((k) => typeof r.cfg.platforms[k] === 'boolean'))
}

console.log(`\nplatforms-test: ${pass} 通过, ${fail} 失败`)
process.exit(fail ? 1 : 0)
