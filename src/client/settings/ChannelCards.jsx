import { useRef, useState } from '../lib/react.js'
import { unrefTimer } from '../lib/utils.js'
import { ChannelCard, DangerZone, Field, FreeBrowse, NumberField, Segmented, Toggle } from '../components/Primitives.jsx'

function useCardSave(save) {
  const [saved, setSaved] = useState(false)
  const timerRef = useRef(0)
  const saveWithReceipt = async (patch, msg) => {
    const ok = await (save ? save(patch, msg) : Promise.resolve(true))
    if (ok !== false) {
      setSaved(true)
      clearTimeout(timerRef.current)
      timerRef.current = unrefTimer(setTimeout(() => setSaved(false), 1600))
    }
    return ok
  }
  return [saved, saveWithReceipt]
}

export function BiliCard({ draft, setDraft, save, enabled, busy, onToggle, conn, cx }) {
  const [saved, cardSave] = useCardSave(save)
  const setK = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }))
  return (
    <ChannelCard
      id="fy-card-bilibili"
      title="B站"
      state={conn?.state}
      statusTitle={conn?.summary}
      enabled={enabled}
      savedBadge={saved}
      forceOpen={Boolean(cx && cx.ckOpen)}
      busy={busy}
      onToggle={onToggle}
      actions={<button type="button" className="fy-btn sm" onClick={() => cx.setCkOpen(!cx.ckOpen)}>Cookie 登录</button>}
    >
      <Field label="状态">
        <span style={{ fontSize: 13, color: 'var(--fy-ink-2)' }}>{conn?.summary || '未检测'}</span>
        <button type="button" className="fy-btn sm" disabled={cx.busy === 'check:bilibili'} onClick={() => cx.check('bilibili')}>重新检测</button>
      </Field>
      {cx && cx.ckOpen ? (
        <div className="fy-drw-card" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <input className="fy-input" type="password" autoComplete="off" placeholder="SESSDATA" value={cx.ck.sessdata} onChange={(e) => cx.setCk(Object.assign({}, cx.ck, { sessdata: e.target.value }))} />
          <input className="fy-input" type="password" autoComplete="off" placeholder="bili_jct (32位)" value={cx.ck.bili_jct} onChange={(e) => cx.setCk(Object.assign({}, cx.ck, { bili_jct: e.target.value }))} />
          <input className="fy-input" type="password" autoComplete="off" placeholder="buvid3（可选）" value={cx.ck.buvid3} onChange={(e) => cx.setCk(Object.assign({}, cx.ck, { buvid3: e.target.value }))} />
          <div className="fy-row">
            <button type="button" className="fy-btn primary sm" disabled={cx.busy === 'cookie'} onClick={cx.saveCookie}>保存 Cookie</button>
            <button type="button" className="fy-btn sm" onClick={() => cx.setCkOpen(false)}>取消</button>
          </div>
        </div>
      ) : null}
      <Field label="分享 (@ 你)" tip="看到高分视频时转发并 @ 主人，受下方最低分与每日上限限制">
        <Toggle on={draft.shareOn} name="shareOn" label="B站分享" onChange={(v) => { setK('shareOn', v); void cardSave({ share: { enabled: v } }, v ? '已开启 B站分享' : '已关闭 B站分享') }} />
      </Field>
      <NumberField label="最低分" suffix="分" tip="内容综合评分阈值（满分 20 分），达到该分值才会分享给主人" value={draft.shareMinScore} onChange={(v) => setK('shareMinScore', v)} onCommit={(n) => void cardSave({ share: { minScore: n } }, '最低分已保存')} />
      <NumberField label="每天分享上限" suffix="次/天" tip="每天最多向主人分享的条数，防止刷屏" value={draft.shareDaily} onChange={(v) => setK('shareDaily', v)} onCommit={(n) => void cardSave({ quota: { shareDaily: n } }, '分享上限已保存')} />
      <FreeBrowse
        label="自由刷"
        enabled={draft.biliFreeRoam}
        unlimited={draft.biliUnlimited}
        maxVideos={draft.biliMaxVideos}
        maxMinutes={draft.biliMaxMinutes}
        onChange={(k, v) => setK({ enabled: 'biliFreeRoam', unlimited: 'biliUnlimited', maxVideos: 'biliMaxVideos', maxMinutes: 'biliMaxMinutes' }[k], v)}
        onSave={(p) => void cardSave({ bilibili: { freeRoam: p } }, 'B站自由刷已保存')}
      />
      <DangerZone title="活人感 · 写通道（弹幕/动态/点赞/投币）" active={draft.dykDanmaku || draft.dykDyn || draft.dykLike || draft.dykCoin || draft.dykImg || draft.dykReplies || draft.dykFish || draft.dykFollow}>
        <Field label="弹幕"><Toggle on={draft.dykDanmaku} name="dykDanmaku" onChange={(v) => { setK('dykDanmaku', v); void cardSave({ bilibili: { danmaku: { enabled: v } } }, v ? '已开启 B站弹幕互动' : '已关闭 B站弹幕互动') }} /></Field>
        <Field label="动态"><Toggle on={draft.dykDyn} name="dykDyn" onChange={(v) => { setK('dykDyn', v); void cardSave({ bilibili: { dynamic: { enabled: v } } }, v ? '已开启 B站动态发布' : '已关闭 B站动态发布') }} /></Field>
        <Field label="点赞"><Toggle on={draft.dykLike} name="dykLike" onChange={(v) => { setK('dykLike', v); void cardSave({ bilibili: { react: { like: v } } }, v ? '已开启 B站自动点赞' : '已关闭 B站自动点赞') }} /></Field>
        <Field label="投币" tip="会真实消耗账号硬币"><Toggle danger on={draft.dykCoin} name="dykCoin" onChange={(v) => { setK('dykCoin', v); void cardSave({ bilibili: { react: { coin: v } } }, v ? '已开启 B站投币' : '已关闭 B站投币') }} /></Field>
        <Field label="图片评论"><Toggle on={draft.dykImg} name="dykImg" onChange={(v) => { setK('dykImg', v); void cardSave({ bilibili: { imageComment: { enabled: v } } }, v ? '已开启 B站图片评论' : '已关闭 B站图片评论') }} /></Field>
        <Field label="回评论"><Toggle on={draft.dykReplies} name="dykReplies" onChange={(v) => { setK('dykReplies', v); void cardSave({ bilibili: { replies: { enabled: v } } }, v ? '已开启 B站回复评论' : '已关闭 B站回复评论') }} /></Field>
        <Field label="鱼圈社交" tip="允许在 B 站同好动态与评论区进行低频互动"><Toggle on={draft.dykFish} name="dykFish" onChange={(v) => { setK('dykFish', v); void cardSave({ bilibili: { fishCircle: { enabled: v } } }, v ? '已开启鱼圈社交' : '已关闭鱼圈社交') }} /></Field>
        <Field label="关注 UP"><Toggle on={draft.dykFollow} name="dykFollow" onChange={(v) => { setK('dykFollow', v); void cardSave({ bilibili: { follow: { enabled: v } } }, v ? '已开启自动关注 UP' : '已关闭自动关注 UP') }} /></Field>
      </DangerZone>
    </ChannelCard>
  )
}

export function DouyinCard({ draft, setDraft, save, enabled, busy, onToggle, conn, cx }) {
  const [saved, cardSave] = useCardSave(save)
  const setK = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }))
  const waiting = cx.login && cx.login.state === 'waiting'
  return (
    <ChannelCard
      id="fy-card-douyin"
      title="抖音"
      state={conn?.state}
      statusTitle={conn?.summary}
      enabled={enabled}
      savedBadge={saved}
      busy={busy}
      onToggle={onToggle}
      actions={waiting
        ? <button type="button" className="fy-btn sm danger" onClick={cx.cancelDouyin}>取消扫码</button>
        : <button type="button" className="fy-btn sm primary" onClick={cx.startDouyin}>扫码登录</button>}
    >
      <Field label="状态">
        <span style={{ fontSize: 13, color: 'var(--fy-ink-2)' }}>{conn?.summary || '未检测'}</span>
        <button type="button" className="fy-btn sm" disabled={cx.busy === 'check:douyin'} onClick={() => cx.check('douyin')}>重新检测</button>
      </Field>
      <Field label="静默模式" tip="开启后仅浏览记录，不发出评论或点赞；切回全局「演练」时会自动同步开启"><Toggle on={draft.douyinSilent} name="douyinSilent" onChange={(v) => { setK('douyinSilent', v); void cardSave({ douyin: { watch: { silent: v } } }, v ? '已开启抖音静默模式' : '已关闭抖音静默模式') }} /></Field>
      <Field label="分享给主人" tip="通过抖音私信将优质视频分享给上方填写的抖音昵称"><Toggle on={draft.douyinShare} name="douyinShare" onChange={(v) => { setK('douyinShare', v); void cardSave({ douyin: { shareToOwner: v } }, v ? '已开启抖音分享给主人' : '已关闭抖音分享给主人') }} /></Field>
      <NumberField label="每次条数" suffix="条/轮" value={draft.douyinCount} onChange={(v) => setK('douyinCount', v)} onCommit={(n) => void cardSave({ douyin: { maxPerRun: n } }, '抖音单轮观看条数已保存')} />
      <FreeBrowse
        label="自由刷"
        enabled={draft.douyinFreeRoam}
        unlimited={draft.douyinUnlimited}
        maxVideos={draft.douyinMaxVideos}
        maxMinutes={draft.douyinMaxMinutes}
        onChange={(k, v) => setK({ enabled: 'douyinFreeRoam', unlimited: 'douyinUnlimited', maxVideos: 'douyinMaxVideos', maxMinutes: 'douyinMaxMinutes' }[k], v)}
        onSave={(p) => void cardSave({ douyin: { freeRoam: p } }, '抖音自由刷已保存')}
      />
      <DangerZone title="写通道与风控项（自主评论 / 私信 / @ 通知）" active={draft.douyinAutoComment || draft.douyinDm || draft.douyinAt}>
        <Field label="自主评论" tip="在观看的视频下真实发布评论，受账号风控限制"><Toggle on={draft.douyinAutoComment} name="douyinAutoComment" onChange={(v) => { setK('douyinAutoComment', v); void cardSave({ douyin: { autoComment: v } }, v ? '已开启抖音自主评论' : '已关闭抖音自主评论') }} /></Field>
        <Field label="私信陪聊" tip="自动回复抖音私信消息"><Toggle on={draft.douyinDm} name="douyinDm" onChange={(v) => { setK('douyinDm', v); void cardSave({ douyin: { dm: { enabled: v } } }, v ? '已开启抖音私信陪聊' : '已关闭抖音私信陪聊') }} /></Field>
        <Field label="评论 @ 通知" tip="高风控：评论时 @ 主人账号，易触发新号限流"><Toggle danger on={draft.douyinAt} name="douyinAt" onChange={(v) => { setK('douyinAt', v); void cardSave({ douyin: { atMention: v } }, v ? '已开启抖音评论 @ 通知' : '已关闭抖音评论 @ 通知') }} /></Field>
      </DangerZone>
    </ChannelCard>
  )
}

export function QqCard({ draft, setDraft, save, enabled, busy, onToggle, conn, cx, onRestart }) {
  const [saved, cardSave] = useCardSave(save)
  const setK = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }))
  return (
    <ChannelCard
      id="fy-card-qq"
      title="QQ"
      state={conn?.state}
      statusTitle={conn?.summary}
      enabled={enabled}
      savedBadge={saved}
      busy={busy}
      onToggle={onToggle}
      actions={<button type="button" className="fy-btn sm" onClick={onRestart}>重启 QQ</button>}
    >
      <Field label="状态">
        <span style={{ fontSize: 13, color: 'var(--fy-ink-2)' }}>{conn?.summary || '未检测'}</span>
        <button type="button" className="fy-btn sm" onClick={() => cx.check('qq')}>重新检测</button>
        <button type="button" className="fy-btn sm" onClick={cx.loadQr}>刷新二维码</button>
      </Field>
      {cx.qr && cx.qr.exists && cx.qr.dataUrl ? (
        <div className="fy-row"><img src={cx.qr.dataUrl} alt="NapCat 二维码" style={{ width: 150, height: 150, borderRadius: 10, background: '#fff' }} /></div>
      ) : null}
      <Field label="主动搭话" tip="安静超过最小间隔后主动联系主人，遵守宁可沉默不刷屏原则"><Toggle on={draft.qqProactive} name="qqProactive" onChange={(v) => { setK('qqProactive', v); void cardSave({ qq: { proactive: { enabled: v } } }, v ? '已开启 QQ 主动搭话' : '已关闭 QQ 主动搭话') }} /></Field>
      <NumberField label="每日上限" suffix="条/天" value={draft.qqProactiveMax} onChange={(v) => setK('qqProactiveMax', v)} onCommit={(n) => void cardSave({ qq: { proactive: { dailyMax: n } } }, 'QQ 每日搭话上限已保存')} />
      <NumberField label="最小间隔" suffix="分钟" tip="两次主动搭话之间至少间隔的分钟数" value={draft.qqProactiveGap} onChange={(v) => setK('qqProactiveGap', v)} onCommit={(n) => void cardSave({ qq: { proactive: { minGapMin: n } } }, 'QQ 搭话间隔已保存')} />
    </ChannelCard>
  )
}

export function WechatCard({ draft, setDraft, save, enabled, busy, onToggle, conn, onRestart }) {
  const [saved, cardSave] = useCardSave(save)
  const setK = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }))
  return (
    <ChannelCard
      id="fy-card-wechat"
      title="微信"
      state={conn?.state}
      statusTitle={conn?.summary}
      enabled={enabled}
      savedBadge={saved}
      busy={busy}
      onToggle={onToggle}
      actions={<button type="button" className="fy-btn sm" onClick={onRestart}>重启微信</button>}
    >
      <Field label="状态"><span style={{ fontSize: 13, color: 'var(--fy-ink-2)' }}>{conn?.summary || '未检测'}</span></Field>
      <Field label="节奏档位" tip="控制模拟人类打字与停顿的回复节奏；「秒回」风控较高。修改后需点右上角「重启微信」生效">
        <Segmented
          options={[{ value: 'very_slow', label: '很慢' }, { value: 'steady', label: '稳' }, { value: 'fast', label: '快' }, { value: 'off', label: '秒回', danger: true }]}
          value={draft.wxRhythm}
          onChange={(v) => { setK('wxRhythm', v); void cardSave({ wechat: { rhythm: v } }, '节奏已保存（重启微信生效）') }}
        />
      </Field>
      <NumberField label="合并窗口" suffix="秒" tip="同一联系人连续发多条消息时，等待多少秒合并成一条再回复" value={draft.wxMerge} onChange={(v) => setK('wxMerge', v)} onCommit={(n) => void cardSave({ wechat: { merge_window_sec: n } }, '微信合并窗口已保存')} />
      <NumberField label="上下文条数" suffix="条" tip="每次生成微信回复时携带的最近对话条数（按联系人严格隔离）" value={draft.wxContext} onChange={(v) => setK('wxContext', v)} onCommit={(n) => void cardSave({ wechat: { context_n: n } }, '微信上下文条数已保存')} />
      <Field label="自己判断该不该接" tip="开启后遇到无需回复的寒暄或结束语会自动保持沉默"><Toggle on={draft.wxSkip} name="wxSkip" onChange={(v) => { setK('wxSkip', v); void cardSave({ wechat: { smart_skip: v } }, v ? '已开启微信智能跳过寒暄' : '已关闭微信智能跳过寒暄') }} /></Field>
    </ChannelCard>
  )
}
