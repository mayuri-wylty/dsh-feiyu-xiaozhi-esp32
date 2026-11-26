// brain/livecheck —— 切 live 之前的硬门（T18）。
//
// 它不跑 LLM、不写盘，只回答一个问题：**现在把 QQ 交给新装配，会不会说错人/说超预算**。
// strict 模式多查两件"没有就不许上线"的事：主人名单、各层产物可见。
import fs from 'node:fs'
import { config } from '../lib/config.mjs'
import * as store from './episode-store.mjs'
import * as visibility from './visibility.mjs'
import * as event from './event.mjs'
import { measure } from './assemble.mjs'
import {
  storyDir, monthJournalDir, semDir, dreamDir, alarmsPath, termsPath,
} from './paths.mjs'

function ok(id, name, pass, detail = '', level = 'error') {
  return { id, name, ok: Boolean(pass), detail: String(detail || ''), level }
}

export function run({ strict = false, now = Date.now() } = {}) {
  const cfg = config()
  const b = cfg.brain || {}
  const checks = []
  const mode = String(b.mode || 'shadow')

  checks.push(ok('mode', '模式合法', ['off', 'shadow', 'live'].includes(mode), mode))
  checks.push(ok('privacy', '隐私硬锁未被改开', b.wechat?.crossContact === false && b.privacy?.groupSeesOwnerPrivate === false,
    `crossContact=${b.wechat?.crossContact} / groupSeesOwnerPrivate=${b.privacy?.groupSeesOwnerPrivate}`))

  const owners = Array.isArray(b.ownerIds) ? b.ownerIds.filter(Boolean) : []
  checks.push(ok('owners', '主人名单', owners.length > 0 || !strict, owners.length ? `${owners.length} 个` : '空（live 会 fail-closed）',
    strict ? 'error' : 'warn'))

  /* 微信行：全部带联系人标签，且抽检跨联系人不可见 */
  const eps = store.all()
  const wx = eps.filter((e) => /wechat|wx/.test(String(e.where?.platform || '')))
  const badWx = wx.filter((e) => e.scope !== 'group'
    && (e.vis?.cls !== 'contact' || !Array.isArray(e.vis?.aud) || !e.vis.aud.includes(`chat:wechat:${e.where?.chat}`)))
  checks.push(ok('wx-label', '微信行都带联系人标签', badWx.length === 0, `${wx.length} 行 / 不合规 ${badWx.length}`))

  const a = wx.find((e) => e.scope !== 'group')
  const other = wx.find((e) => e.scope !== 'group' && e.where?.chat !== a?.where?.chat)
  const crossOk = !a || !other || visibility.allowed(a, visibility.contextOf({ platform: 'wechat', chatId: other.where.chat })) === false
  checks.push(ok('cross', '跨联系人不可见（抽检）', crossOk))

  const group = eps.find((e) => e.scope === 'group')
  const ownerPrivate = eps.find((e) => e.scope === 'private' && e.vis?.cls === 'owner' && e.where?.platform !== 'wechat')
  const groupLeak = group && ownerPrivate && visibility.allowed(ownerPrivate, visibility.contextOf({
    platform: group.where.platform, chatId: group.where.chat, groupId: group.where.group || group.where.chat, isGroup: true,
  }))
  checks.push(ok('group', '群聊看不到主人私聊（抽检）', !groupLeak))

  checks.push(ok('backlog', '事件积压', event.backlog() < 200, `${event.backlog()} 条`))
  const dead = event.deadCount()
  checks.push(ok('dead', '死信为零', dead === 0, `${dead} 条`))

  /* 提示词预算：私聊/群聊各量一次 */
  for (const [id, isGroup] of [['budget-private', false], ['budget-group', true]]) {
    try {
      const m = measure({ platform: 'qq', chatId: isGroup ? 'qq:livecheck-group' : 'qq:livecheck', userId: 'livecheck', isGroup })
      const cap = isGroup
        ? Number(b.budget?.promptCharsGroup || 4800)
        : Number(b.budget?.promptChars || 5650)
      checks.push(ok(id, isGroup ? '群聊提示词预算' : '私聊提示词预算', m.chars <= cap, `${m.chars}/${cap}`))
    } catch (e) {
      checks.push(ok(id, '提示词预算可测量', false, String((e && e.message) || e)))
    }
  }

  /* 各层产物：strict 下要求"开着的层看得见文件"，shadow 阶段只提示 */
  const layers = b.layers || {}
  const has = (dir) => { try { return fs.readdirSync(dir).length > 0 } catch { return false } }
  const layerChecks = [
    ['daily', '日故事', has(storyDir())],
    ['monthly', '月志', has(monthJournalDir())],
    ['lexicon', '词典', (() => { try { return fs.existsSync(termsPath()) } catch { return false } })()],
    ['review', '复习表', (() => { try { return fs.existsSync(semDir() + '/strength.json') } catch { return false } })()],
    ['dream', '梦境', has(dreamDir())],
    ['alarms', '闹钟', (() => { try { return fs.existsSync(alarmsPath()) } catch { return false } })()],
  ]
  for (const [id, name, present] of layerChecks) {
    const enabled = layers[id] !== false
    checks.push(ok(`layer-${id}`, `${name}层`, !enabled || present || !strict, present ? '有产物' : '还没有产物',
      enabled && strict ? 'error' : 'warn'))
  }

  const errors = checks.filter((c) => !c.ok && c.level === 'error')
  const warns = checks.filter((c) => !c.ok && c.level === 'warn')
  return {
    ok: errors.length === 0,
    strict: Boolean(strict),
    mode,
    checks,
    errors: errors.length,
    warns: warns.length,
    at: now,
  }
}
