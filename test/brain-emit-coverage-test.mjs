// 跨通道写入覆盖（T17）：五个通道的动作都要进 L1，平台/受众标签正确，live 无主人名单时 fail-closed。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-brain-emit-'))
process.env.FEIYU_DATA_DIR = tmp
process.env.USERPROFILE = tmp
process.env.HOME = tmp
process.env.DSH_HOME = path.join(tmp, '.dsh')
process.env.FEIYU_CONFIG = path.join(tmp, 'feiyu.config.json')
process.env.FEIYU_BRAIN_MIRROR = '0'

let bad = 0
const ok = (name, pass, detail = '') => {
  if (!pass) bad++
  console.log(`${pass ? '  ✓' : '  ✗'} ${name}${detail ? ' —— ' + detail : ''}`)
}

const memory = await import('../tools/lib/memory.mjs')
const brain = await import('../tools/brain/index.mjs')
const event = await import('../tools/brain/event.mjs')
const episode = await import('../tools/brain/episode.mjs')
const rawlog = await import('../tools/brain/rawlog.mjs')
const paths = await import('../tools/brain/paths.mjs')

const setCfg = (brainCfg = {}) => fs.writeFileSync(process.env.FEIYU_CONFIG, JSON.stringify({ brain: brainCfg }))

/* 每个通道都写一条：B站看视频、抖音刷到、QQ 主人、ESP32 说话、微信联系人（tail 走 emit） */
setCfg({ ownerIds: ['1'], mode: 'shadow' })

memory.remember('bilibili', 'bilibili:BV1', 'up', 'event', '看了一个做菜视频')
memory.remember('douyin', 'douyin:123', 'author', 'event', '刷到一条猫猫视频')
memory.remember('qq', 'qq:1', '1', 'user', '主人说话', { isOwner: true })
const esp = brain.onEvent({ proc: 'esp32', platform: 'esp32', chatId: 'esp32:owner', userId: 'owner', role: 'user', text: '小智你好', isOwner: true })
const wx = event.emit({ proc: 'wechat-tail-a', platform: 'wechat', chatId: 'wxid_A', userId: 'wxid_A', role: 'user', text: '联系人A说话' })
episode.ingest({ limit: 50 })

ok('ESP32 事件被接受', esp.ok === true, JSON.stringify(esp.reason || ''))
ok('微信 tail 事件被接受', wx.ok === true, JSON.stringify(wx.reason || ''))

const eps = episode.allEpisodes()
const byText = (re) => eps.find((e) => re.test(String(e.quote || '')))
const bili = byText(/做菜视频/)
const dy = byText(/猫猫视频/)
const qq = byText(/主人说话/)
const espEp = byText(/小智你好/)
const wxEp = byText(/联系人A说话/)

ok('B站动作进 L1', Boolean(bili) && bili.where.platform === 'bilibili', bili?.where?.platform)
ok('B站是公开受众', bili?.vis?.cls === 'public' && bili.vis.aud.includes('public'), JSON.stringify(bili?.vis))
ok('抖音动作进 L1', Boolean(dy) && dy.where.platform === 'douyin', dy?.where?.platform)
ok('抖音私信归主人', dy?.vis?.cls === 'owner', JSON.stringify(dy?.vis))
ok('QQ 主人私聊归主人', qq?.vis?.cls === 'owner' && qq.where.chat === 'qq:1', JSON.stringify(qq?.vis))
ok('ESP32 进 L1 且归主人', Boolean(espEp) && espEp.where.platform === 'esp32' && espEp.vis?.cls === 'owner', JSON.stringify(espEp?.vis))
ok('微信进 L1 且归该联系人', Boolean(wxEp) && wxEp.vis?.cls === 'contact' && wxEp.vis.aud.includes('chat:wechat:wxid_A'), JSON.stringify(wxEp?.vis))

ok('每条情景都有 raw（可溯源）', eps.length >= 5 && eps.every((e) => e.rawId), `${eps.length}`)
const rawText = fs.readdirSync(paths.rawDir()).map((f) => fs.readFileSync(path.join(paths.rawDir(), f), 'utf8')).join('')
ok('raw 里有五个通道的原话', ['做菜视频', '猫猫视频', '主人说话', '小智你好', '联系人A说话'].every((t) => rawText.includes(t)))
void rawlog

/* live 门：没有主人名单 → 即使 mode=live 也不接管（fail-closed） */
setCfg({ mode: 'live', ownerIds: [], livePlatforms: ['qq'] })
ok('live 无主人名单 → fail-closed', brain.liveFor({ platform: 'qq', chatId: 'qq:1' }) === false)
setCfg({ mode: 'live', ownerIds: ['1'], livePlatforms: ['qq'] })
ok('live 有主人名单且平台匹配 → 接管', brain.liveFor({ platform: 'qq', chatId: 'qq:1' }) === true)
ok('live 平台不匹配 → 不接管', brain.liveFor({ platform: 'douyin', chatId: 'douyin:1' }) === false)

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
