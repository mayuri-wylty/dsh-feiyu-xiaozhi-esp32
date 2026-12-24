import { useState } from '../lib/react.js'
import { ChannelCard, DangerZone, Field, FreeBrowse, NumberField, Segmented, Toggle } from '../components/Primitives.jsx'

export function BiliCard({ draft, setDraft, save, enabled, busy, onToggle, conn, cx }) {
  const setK = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }))
  return (
    <ChannelCard
      id="fy-card-bilibili"
      title="B站"
      state={conn?.state}
      statusTitle={conn?.summary}
      enabled={enabled}
      busy={busy}
      onToggle={onToggle}
      actions={<button type="button" className="fy-btn sm" onClick={() => cx.setCkOpen(!cx.ckOpen)}>Cookie 登录</button>}
    >
      <Field label="状态">
        <span style={{ fontSize: 12.5, color: 'var(--fy-ink-2)' }}>{conn?.summary || '未检测'}</span>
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
      <Field label="分享 (@ 你)">
        <Toggle on={draft.shareOn} name="shareOn" label="B站分享" onChange={(v) => { setK('shareOn', v); save({ share: { enabled: v } }, '分享开关已保存') }} />
      </Field>
      <NumberField label="最低分" suffix="分" value={draft.shareMinScore} onChange={(v) => setK('shareMinScore', v)} onCommit={(n) => save({ share: { minScore: n } }, '最低分已保存')} />
      <NumberField label="每天分享上限" suffix="次/天" value={draft.shareDaily} onChange={(v) => setK('shareDaily', v)} onCommit={(n) => save({ quota: { shareDaily: n } }, '分享上限已保存')} />
      <FreeBrowse
        label="自由刷"
        enabled={draft.biliFreeRoam}
        unlimited={draft.biliUnlimited}
        maxVideos={draft.biliMaxVideos}
        maxMinutes={draft.biliMaxMinutes}
        onChange={(k, v) => setK({ enabled: 'biliFreeRoam', unlimited: 'biliUnlimited', maxVideos: 'biliMaxVideos', maxMinutes: 'biliMaxMinutes' }[k], v)}
        onSave={(p) => save({ bilibili: { freeRoam: p } }, 'B站自由刷已保存')}
      />
      <DangerZone title="活人感 · 写通道（弹幕/动态/点赞/投币）" active={draft.dykDanmaku || draft.dykDyn || draft.dykLike || draft.dykCoin || draft.dykImg || draft.dykReplies}>
        <Field label="弹幕"><Toggle on={draft.dykDanmaku} name="dykDanmaku" onChange={(v) => { setK('dykDanmaku', v); save({ bilibili: { danmaku: { enabled: v } } }) }} /></Field>
        <Field label="动态"><Toggle on={draft.dykDyn} name="dykDyn" onChange={(v) => { setK('dykDyn', v); save({ bilibili: { dynamic: { enabled: v } } }) }} /></Field>
        <Field label="点赞"><Toggle on={draft.dykLike} name="dykLike" onChange={(v) => { setK('dykLike', v); save({ bilibili: { react: { like: v } } }) }} /></Field>
        <Field label="投币"><Toggle danger on={draft.dykCoin} name="dykCoin" onChange={(v) => { setK('dykCoin', v); save({ bilibili: { react: { coin: v } } }) }} /></Field>
        <Field label="图片评论"><Toggle on={draft.dykImg} name="dykImg" onChange={(v) => { setK('dykImg', v); save({ bilibili: { imageComment: { enabled: v } } }) }} /></Field>
        <Field label="回评论"><Toggle on={draft.dykReplies} name="dykReplies" onChange={(v) => { setK('dykReplies', v); save({ bilibili: { replies: { enabled: v } } }) }} /></Field>
        <Field label="鱼圈社交"><Toggle on={draft.dykFish} name="dykFish" onChange={(v) => { setK('dykFish', v); save({ bilibili: { fishCircle: { enabled: v } } }) }} /></Field>
        <Field label="关注 UP"><Toggle on={draft.dykFollow} name="dykFollow" onChange={(v) => { setK('dykFollow', v); save({ bilibili: { follow: { enabled: v } } }) }} /></Field>
      </DangerZone>
    </ChannelCard>
  )
}

export function DouyinCard({ draft, setDraft, save, enabled, busy, onToggle, conn, cx }) {
  const setK = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }))
  const waiting = cx.login && cx.login.state === 'waiting'
  return (
    <ChannelCard
      id="fy-card-douyin"
      title="抖音"
      state={conn?.state}
      statusTitle={conn?.summary}
      enabled={enabled}
      busy={busy}
      onToggle={onToggle}
      actions={waiting
        ? <button type="button" className="fy-btn sm danger" onClick={cx.cancelDouyin}>取消扫码</button>
        : <button type="button" className="fy-btn sm primary" onClick={cx.startDouyin}>扫码登录</button>}
    >
      <Field label="状态">
        <span style={{ fontSize: 12.5, color: 'var(--fy-ink-2)' }}>{conn?.summary || '未检测'}</span>
        <button type="button" className="fy-btn sm" disabled={cx.busy === 'check:douyin'} onClick={() => cx.check('douyin')}>重新检测</button>
      </Field>
      <Field label="静默模式"><Toggle on={draft.douyinSilent} name="douyinSilent" onChange={(v) => { setK('douyinSilent', v); save({ douyin: { watch: { silent: v } } }) }} /></Field>
      <Field label="分享给主人"><Toggle on={draft.douyinShare} name="douyinShare" onChange={(v) => { setK('douyinShare', v); save({ douyin: { shareToOwner: v } }) }} /></Field>
      <Field label="自主评论"><Toggle on={draft.douyinAutoComment} name="douyinAutoComment" onChange={(v) => { setK('douyinAutoComment', v); save({ douyin: { autoComment: v } }) }} /></Field>
      <Field label="私信陪聊"><Toggle on={draft.douyinDm} name="douyinDm" onChange={(v) => { setK('douyinDm', v); save({ douyin: { dm: { enabled: v } } }) }} /></Field>
      <NumberField label="每次条数" suffix="条/轮" value={draft.douyinCount} onChange={(v) => setK('douyinCount', v)} onCommit={(n) => save({ douyin: { maxPerRun: n } })} />
      <FreeBrowse
        label="自由刷"
        enabled={draft.douyinFreeRoam}
        unlimited={draft.douyinUnlimited}
        maxVideos={draft.douyinMaxVideos}
        maxMinutes={draft.douyinMaxMinutes}
        onChange={(k, v) => setK({ enabled: 'douyinFreeRoam', unlimited: 'douyinUnlimited', maxVideos: 'douyinMaxVideos', maxMinutes: 'douyinMaxMinutes' }[k], v)}
        onSave={(p) => save({ douyin: { freeRoam: p } }, '抖音自由刷已保存')}
      />
      <DangerZone title="风控项（评论 @ 通知）" active={draft.douyinAt}>
        <Field label="评论 @ 通知"><Toggle danger on={draft.douyinAt} name="douyinAt" onChange={(v) => { setK('douyinAt', v); save({ douyin: { atMention: v } }) }} /></Field>
      </DangerZone>
    </ChannelCard>
  )
}

export function QqCard({ draft, setDraft, save, enabled, busy, onToggle, conn, cx, onRestart }) {
  const setK = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }))
  return (
    <ChannelCard
      id="fy-card-qq"
      title="QQ"
      state={conn?.state}
      statusTitle={conn?.summary}
      enabled={enabled}
      busy={busy}
      onToggle={onToggle}
      actions={<button type="button" className="fy-btn sm" onClick={onRestart}>重启 QQ</button>}
    >
      <Field label="状态">
        <span style={{ fontSize: 12.5, color: 'var(--fy-ink-2)' }}>{conn?.summary || '未检测'}</span>
        <button type="button" className="fy-btn sm" onClick={() => cx.check('qq')}>重新检测</button>
        <button type="button" className="fy-btn sm" onClick={cx.loadQr}>刷新二维码</button>
      </Field>
      {cx.qr && cx.qr.exists && cx.qr.dataUrl ? (
        <div className="fy-row"><img src={cx.qr.dataUrl} alt="NapCat 二维码" style={{ width: 150, height: 150, borderRadius: 10, background: '#fff' }} /></div>
      ) : null}
      <Field label="主动搭话"><Toggle on={draft.qqProactive} name="qqProactive" onChange={(v) => { setK('qqProactive', v); save({ qq: { proactive: { enabled: v } } }) }} /></Field>
      <NumberField label="每日上限" suffix="条/天" value={draft.qqProactiveMax} onChange={(v) => setK('qqProactiveMax', v)} onCommit={(n) => save({ qq: { proactive: { dailyMax: n } } })} />
      <NumberField label="最小间隔" suffix="分钟" value={draft.qqProactiveGap} onChange={(v) => setK('qqProactiveGap', v)} onCommit={(n) => save({ qq: { proactive: { minGapMin: n } } })} />
    </ChannelCard>
  )
}

export function WechatCard({ draft, setDraft, save, enabled, busy, onToggle, conn, onRestart }) {
  const setK = (k, v) => setDraft(Object.assign({}, draft, { [k]: v }))
  return (
    <ChannelCard
      id="fy-card-wechat"
      title="微信"
      state={conn?.state}
      statusTitle={conn?.summary}
      enabled={enabled}
      busy={busy}
      onToggle={onToggle}
      actions={<button type="button" className="fy-btn sm" onClick={onRestart}>重启微信</button>}
    >
      <Field label="状态"><span style={{ fontSize: 12.5, color: 'var(--fy-ink-2)' }}>{conn?.summary || '未检测'}</span></Field>
      <Field label="节奏档位">
        <Segmented
          options={[{ value: 'very_slow', label: '很慢' }, { value: 'steady', label: '稳' }, { value: 'fast', label: '快' }, { value: 'off', label: '秒回', danger: true }]}
          value={draft.wxRhythm}
          onChange={(v) => { setK('wxRhythm', v); save({ wechat: { rhythm: v } }, '节奏已保存（重启微信生效）') }}
        />
      </Field>
      <NumberField label="合并窗口" suffix="秒" value={draft.wxMerge} onChange={(v) => setK('wxMerge', v)} onCommit={(n) => save({ wechat: { merge_window_sec: n } })} />
      <NumberField label="上下文条数" suffix="条" value={draft.wxContext} onChange={(v) => setK('wxContext', v)} onCommit={(n) => save({ wechat: { context_n: n } })} />
      <Field label="自己判断该不该接"><Toggle on={draft.wxSkip} name="wxSkip" onChange={(v) => { setK('wxSkip', v); save({ wechat: { smart_skip: v } }) }} /></Field>
    </ChannelCard>
  )
}
