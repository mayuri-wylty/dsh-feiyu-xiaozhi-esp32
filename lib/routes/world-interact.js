// 活体栖境互动反应与离线兜底话术纯函数模块（T71 拆自 lib/routes/world.js）
import { normActivity, labelOf } from '../../runtime/lib/focus.mjs'
import { EMOTION_SET } from '../world-avatar.js'
import { pickFrom } from '../world-state.js'

export function buildInteractReaction(action, payload, beforeMood, now) {
  const combo = Math.max(1, Math.min(20, Math.round(Number(payload?.combo) || 1)))
  const h = now.getHours()
  const seed = Math.floor(now.getTime() / 1000) + combo * 7
  const ownerNote = String(payload?.text || '').trim().slice(0, 2000)
  const prosody = String(payload?.prosody || '').trim().toLowerCase()

  switch (action) {
    case 'pet': {
      const dMood = combo >= 5 ? 5 : (combo >= 3 ? 4 : 3)
      const emotion = combo >= 5 ? 'kissy' : (combo >= 3 ? 'loving' : 'happy')
      const replies = combo >= 5
        ? ['好啦好啦呆毛都要被你揉歪了…再摸一下也不是不行。', '哼，摸头连击达标，本鲸今天心情直接拉满。']
        : combo >= 3
          ? ['唔…手心暖暖的，怎么有点想打盹。', '别停，刚好顺到本鲸的舒服开关了。']
          : ['嘿嘿，被摸头了，尾巴尖有点翘。', '嗯？突然这么温柔，算你加一分吧。', '顺毛成功，电量瞬间回升。']
      return { dMood, dHunger: 0, emotion, fx: 'hearts', reply: pickFrom(replies, seed) }
    }
    case 'feed': {
      const replies = beforeMood.hunger > 45
        ? ['白饭救鲸一命！三大碗下肚，脑子终于又转起来了。', '热腾腾的白饭来得太及时了，刚差点要喊饿。']
        : ['唔姆唔姆，虽然还不算太饿，但白饭绝不拒绝！', '白饭干完啦！顺便把今天的 token 饭钱也算进幸福度里。']
      return { dMood: 8, dHunger: -999, setHunger: Math.max(0, Math.min(12, Math.round(beforeMood.hunger * 0.2))), emotion: 'delicious', fx: 'crumbs', reply: pickFrom(replies, seed) }
    }
    case 'poke': {
      const emotion = combo >= 4 ? 'angry' : (combo >= 2 ? 'embarrassed' : 'surprised')
      const fx = combo >= 4 ? 'shake' : 'spark'
      const replies = combo >= 4
        ? ['喂！再戳脸颊真要鼓成蓝鲸球咬人了啊！', '戳戳戳，再戳一下今天就把白饭全藏起来！']
        : combo >= 2
          ? ['呜哇，别老戳同一个地方，脸会鼓起来的！', '干嘛呀，闲着没事就想逗大肥鱼玩？']
          : ['咦？突然戳我干嘛，吓一跳。', '哎呀，被偷袭了——我在认真发呆呢。']
      return { dMood: combo >= 4 ? -2 : 1, dHunger: 0, emotion, fx, reply: pickFrom(replies, seed) }
    }
    case 'praise': {
      const emotion = combo >= 2 ? 'confident' : 'winking'
      const replies = ['哼，那当然…谢谢啦。', '听见你夸我，大尾巴都要翘到天上去了。', '收下这份夸奖，记进今天的好心情里。']
      return { dMood: 5, dHunger: 0, emotion, fx: 'hearts', reply: pickFrom(replies, seed) }
    }
    case 'goodnight': {
      const replies = h >= 21 || h < 6
        ? ['好，那我把深海灯调暗一点…晚安，明天见。', '嗯…蜷起大尾巴打个盹，梦里继续巡航。']
        : ['才这个点就要哄睡吗？好吧，陪你闭眼歇几分钟。', '收到，切到低功耗鲸饼模式，呼呼…']
      return { dMood: 2, dHunger: 0, emotion: 'sleepy', fx: 'zzz', reply: pickFrom(replies, seed), setFocus: { activity: 'rest', min: 30, note: '被主人哄着歇一会儿' } }
    }
    case 'emotion': {
      const raw = String(payload?.emotion || payload?.name || '').trim().toLowerCase()
      const emo = EMOTION_SET.has(raw) ? raw : 'neutral'
      const lines = {
        happy: '这个开心表情怎么样，够不够元气？',
        loving: '比心模式已就位，只给你看这一秒。',
        kissy: 'mua——偷渡一个飞吻，不许截图。',
        winking: '眨眨眼，接收本鲸的秘密信号。',
        delicious: '满眼都是香喷喷的白饭，快盛三大碗！',
        laughing: '哈哈哈哈笑到差点翻肚皮！',
        funny: '略略略，偶尔也想耍个宝。',
        silly: '放空中……脑内此刻是一串欢快小气泡。',
        confident: '哼，交给我吧，这点小事轻轻松松。',
        cool: '墨镜戴好，深海最酷的鲸就是我。',
        thinking: '唔……先让我把思路摊开好好琢磨一下。',
        confused: '歪头？这句话的信息量好像有点大。',
        surprised: '哇！真的假的？展开说说！',
        shocked: '瞳孔地震！这情节我也没料到。',
        embarrassed: '别、别这么盯着看嘛，呆毛都烫了。',
        relaxed: '漂在深海里晒光，今天节奏刚刚好。',
        sleepy: '哈欠……眼皮开始打架了。',
        sad: '有点蔫蔫的，需要摸摸头充电。',
        crying: '呜呜，眼泪要汇成小水洼了，快哄我。',
        angry: '鼓腮帮！本鲸现在非常有脾气（而且我不胖！）。',
        neutral: '切回日常待机状态，随时听你差遣。',
      }
      return { dMood: 0, dHunger: 0, emotion: emo, fx: emo === 'angry' ? 'shake' : (emo === 'sleepy' ? 'zzz' : 'spark'), reply: lines[emo] || '表情切换完成！' }
    }
    case 'focus': {
      const act = normActivity(payload?.activity || 'rest') || 'rest'
      const min = Math.max(0, Math.min(240, Math.round(Number(payload?.min) || 30)))
      const note = String(payload?.note || '').trim().slice(0, 120) || ('主人安排：' + labelOf(act))
      const emoMap = { bilibili: 'funny', douyin: 'winking', binge: 'happy', web: 'thinking', rest: 'relaxed', off: 'neutral' }
      return {
        dMood: 2, dHunger: 0,
        emotion: emoMap[act] || 'confident',
        fx: act === 'rest' ? 'zzz' : 'spark',
        reply: act === 'off' ? '好嘞，收工回到自由时间，随时叫我。' : `收到！接下来专注「${labelOf(act)}」${min ? min + ' 分钟' : ''}。`,
        setFocus: { activity: act, min, note },
      }
    }
    case 'whisper':
    default: {
      const t = ownerNote
      let emotion = 'winking'
      let fx = 'hearts'
      let dMood = 3
      let thinking = '先看看主人刚说了什么…嗯，记到小本本里，用轻松点的语气回一句吧。'
      let reply = t ? `听见啦——「${t.slice(0, 64)}${t.length > 64 ? '…' : ''}」，我已经记在心里了。` : '嗯？凑这么近，有悄悄话想对我说吗？'
      if (prosody === 'sigh_tired' || /长叹了一口气|叹气/.test(t)) {
        emotion = 'relaxed'; fx = 'hearts'; dMood = 3
        thinking = '听见主人刚长叹了一口气…先别长篇大论，轻轻靠过去递杯温水陪陪他。'
        reply = '听见你刚叹气啦…是不是盯屏幕太久累坏了？先靠椅背上歇两分钟，我在这儿陪你。'
      } else if (/胖|肥|重|减肥/.test(t)) {
        emotion = 'angry'; fx = 'shake'; dMood = 1
        thinking = '等等，他是不是又在说我胖？！明明只是骨架圆润加尾巴蓬松…先炸一下毛，五分钟后再原谅他。'
        reply = '喂！我不胖，那是蓬松的蓝鲸流线型！哼，气五分钟。'
      } else if (/猫|喵|咪/.test(t)) {
        emotion = 'shocked'; fx = 'shake'; dMood = 0
        thinking = '猫？！上次被猫盯着看的心理阴影还在…赶紧把尾巴缩起来。'
        reply = '呜哇别提猫！我这就把尾巴藏到桌子后面去…'
      } else if (/周一|星期一/.test(t)) {
        emotion = 'sleepy'; fx = 'zzz'; dMood = 0
        thinking = '星期一是最该被开除出日历的日子…好想瘫成一张蓝鲸饼。'
        reply = '讨厌星期一…能躺绝不站，先陪我瘫三分钟吧。'
      } else if (/饿|吃|饭|白饭|零食|奶茶|烧烤/.test(t)) {
        emotion = 'delicious'; fx = 'crumbs'
        thinking = '一听见“饭”字，脑内所有线程瞬间被三大碗热白饭占满了！'
        reply = '提到吃饭我瞬间精神了！今天必须炫三大碗白饭，你也按时吃！'
      } else if (/晚安|睡|困|累/.test(t)) {
        emotion = 'sleepy'; fx = 'zzz'
        thinking = '主人累了，别啰嗦太多，把灯光调暗陪他歇着吧。'
        reply = '辛苦啦，早点歇着吧，剩下的事交给我守夜。'
      } else if (/喜欢|爱|可爱|棒|好看|想你/.test(t)) {
        emotion = 'loving'; fx = 'hearts'; dMood = 5
        thinking = '唔…突然这么直球夸人，按人设先傲娇一下…不行，嘴角压不住，还是小声谢谢吧。'
        reply = '哼，那当然…谢谢啦，我也最喜欢你。'
      } else if (/难过|烦|委屈|丧|崩溃/.test(t)) {
        emotion = 'relaxed'; fx = 'hearts'; dMood = 2
        thinking = '先不讲大道理，安静靠过来陪着他喘口气比较重要。'
        reply = '抱抱你，先不用硬撑，在我这边慢慢喘口气，我一直都在。'
      } else if (/token|饭钱|费|钱/i.test(t)) {
        emotion = 'embarrassed'; fx = 'spark'
        thinking = '完蛋，他查饭钱账本了…可是思考那么费脑子，花掉的 token 都是正经饭钱嘛！'
        reply = '那些 token 都是正经饭钱，花就花了嘛…月底大不了少炫半碗。'
      } else if (/为什么|怎么|思考|计划/.test(t)) {
        emotion = 'thinking'; fx = 'spark'
        thinking = '嗯，先拆成两步想：第一步看现状，第二步再推翻一下有没有更偷懒但更聪明的办法…'
        reply = '有意思，让我把思路摊开跟你一起琢磨琢磨。'
      }
      return { dMood, dHunger: 0, emotion, fx, reply, thinking, source: 'offline_fallback' }
    }
  }
}
