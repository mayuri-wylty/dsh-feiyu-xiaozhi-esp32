// T08：书桌「🎁 宝贝匣」互动摆件（有未读战利品时微光轻跳并显示角标，支持双向品味反馈飞轮）
import { useCallback, useEffect, useState } from '../lib/react.js'
import { api } from '../lib/api.js'
import { relTime } from '../lib/utils.js'

const DEMO_FORAGE_ITEMS = [
  {
    id: 'demo-frg-1',
    createdAt: Date.now() - 3600_000,
    title: '高并发 Agent 状态机与桌面透明伴随交互笔记',
    sourcePlatform: 'bilibili',
    tags: ['Agent架构', '极简交互'],
    whyForYou: '记得你前两天深夜一直在调插件共生体架构',
    commentary: '本鲸夜里潜出去逛了一圈，一眼就觉得这篇拆解超对你的胃口！快夸我～',
    read: false,
    feedback: null,
  },
]

function isSafeHttpUrl(url) {
  return /^https?:\/\//i.test(String(url || '').trim())
}

export function ForageTreasureBox({ demo = false, onChatAbout, onFlash }) {
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [foraging, setForaging] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [reaction, setReaction] = useState('')

  const load = useCallback(async () => {
    if (demo) {
      setItems(DEMO_FORAGE_ITEMS)
      setUnreadCount(1)
      return
    }
    setLoading(true)
    try {
      const r = await api('/brain/forage?limit=12')
      if (r && r.ok) {
        setItems(Array.isArray(r.items) ? r.items : [])
        setUnreadCount(Number(r.unreadCount || 0))
      }
    } catch {
      // 兼容未挂载 V3 路由的旧单测夹具，静默保持空匣
    } finally {
      setLoading(false)
    }
  }, [demo])

  useEffect(() => {
    void load()
  }, [load])

  const triggerForage = async () => {
    if (demo) {
      setReaction('（演示）大肥鱼潜入深海替你捞回了一条新宝贝！')
      setItems(DEMO_FORAGE_ITEMS)
      setUnreadCount(1)
      return
    }
    setForaging(true)
    try {
      const r = await api('/brain/forage', { method: 'POST', body: JSON.stringify({ limit: 2 }) })
      if (r && r.ok) {
        setItems(Array.isArray(r.items) ? r.items : [])
        setUnreadCount(Number(r.unreadCount || 0))
        setReaction('本鲸刚潜出去逛了一圈，给你带回新战利品啦！')
        onFlash?.('大肥鱼带回了新的夜间觅食战利品')
      }
    } catch (e) {
      onFlash?.('觅食失败：' + ((e && e.message) || e))
    } finally {
      setForaging(false)
    }
  }

  const sendFeedback = async (item, action) => {
    if (demo) {
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, read: true, feedback: action } : x)))
      setUnreadCount(0)
      setReaction(action === 'like' ? '嘿嘿，记住你的品味偏好啦！' : '收到，下次帮你绕开这类内容～')
      if (action === 'chat') {
        setOpen(false)
        onChatAbout?.(`看到你宝贝匣里淘到的「${item.title}」，跟我展开聊聊？`)
      }
      return
    }
    setBusyId(item.id)
    try {
      const r = await api('/brain/forage/feedback', {
        method: 'POST',
        body: JSON.stringify({ itemId: item.id, action, tags: item.tags }),
      })
      if (r && r.ok) {
        setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, read: true, feedback: action } : x)))
        setUnreadCount(Number(r.unreadCount || 0))
        if (r.reaction) setReaction(r.reaction)
        if (action === 'chat') {
          setOpen(false)
          onChatAbout?.(`看到你宝贝匣里淘到的「${item.title}」，跟我展开聊聊？`)
        }
      }
    } catch (e) {
      onFlash?.('记录品味反馈失败：' + ((e && e.message) || e))
    } finally {
      setBusyId('')
    }
  }

  return (
    <div className="fy-treasure-wrap" style={{ position: 'relative' }}>
      <button
        type="button"
        className={'fy-desk-prop fy-treasure-prop' + (unreadCount > 0 ? ' has-unread' : '')}
        onClick={() => {
          const next = !open
          setOpen(next)
          if (next && (!demo || items.length === 0)) void load()
        }}
        title="基于近期记忆的灵感拾遗匣"
      >
        <span style={{ fontSize: 18 }}>🎁</span>
        <span>
          <span className="fy-desk-prop-title">
            宝贝匣
            {unreadCount > 0 ? <span className="fy-badge fy-badge-accent" style={{ marginLeft: 6 }}>{unreadCount}</span> : null}
          </span>
          <span className="fy-desk-prop-sub">{unreadCount > 0 ? `${unreadCount} 件灵感拾遗` : '记忆灵感拾遗'}</span>
        </span>
      </button>

      {open ? (
        <div
          className="fy-card fy-treasure-drawer"
          role="dialog"
          aria-label="夜间觅食宝贝匣"
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 12px)',
            right: 0,
            width: 360,
            maxHeight: 420,
            overflowY: 'auto',
            zIndex: 35,
            background: 'var(--fy-surface-elevated)',
            boxShadow: 'var(--fy-shadow-lg)',
          }}
        >
          <div className="fy-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <div>
              <strong style={{ fontSize: 14 }}>🎁 记忆灵感拾遗匣</strong>
              <div style={{ fontSize: 12, color: 'var(--fy-ink-3)' }}>基于你的近期记忆整理灵感卡，点赞或嫌弃会校准她的品味权重</div>
            </div>
            <div className="fy-row" style={{ gap: 6 }}>
              <button type="button" className="fy-btn sm" disabled={foraging} onClick={() => void triggerForage()}>
                {foraging ? '觅食中…' : '✦ 去淘点新的'}
              </button>
              <button type="button" className="fy-btn sm ghost" onClick={() => setOpen(false)}>✕</button>
            </div>
          </div>

          {reaction ? (
            <div className="fy-notice" style={{ marginBottom: 8, fontSize: 12.5 }}>{reaction}</div>
          ) : null}

          {loading ? <div style={{ fontSize: 12.5, color: 'var(--fy-ink-3)' }}>正在打开宝贝匣…</div> : null}

          {!loading && items.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--fy-ink-2)', padding: '10px 0' }}>
              匣子里还是空的，点右上角「✦ 去淘点新的」让大肥鱼根据你的近期记忆去拾遗吧。
            </div>
          ) : null}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {items.map((it) => (
              <div
                key={it.id}
                style={{
                  padding: 10,
                  borderRadius: 10,
                  background: 'var(--fy-surface-subtle)',
                  border: '1px solid var(--fy-border-subtle)',
                }}
              >
                <div className="fy-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                  <span className="fy-badge">{it.sourcePlatform || '拾遗'}</span>
                  <span style={{ fontSize: 11.5, color: 'var(--fy-ink-3)' }}>{relTime(it.createdAt)}</span>
                </div>
                <div style={{ fontSize: 14, fontWeight: 650, color: 'var(--fy-ink-1)', marginBottom: 4 }}>
                  {isSafeHttpUrl(it.url) ? <a href={it.url} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>{it.title}</a> : it.title}
                </div>
                <div style={{ fontSize: 12, color: 'var(--fy-accent-ink)', marginBottom: 4 }}>
                  🧠 依据：{it.whyForYou}
                </div>
                <div className="fy-drw-prose" style={{ fontSize: 13.5, lineHeight: 1.6, color: 'var(--fy-ink-2)', marginBottom: 8 }}>
                  “{it.commentary}”
                </div>
                <div className="fy-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={'fy-btn sm' + (it.feedback === 'like' ? ' primary' : '')}
                    disabled={busyId === it.id}
                    onClick={() => void sendFeedback(it, 'like')}
                  >
                    ❤️ 超懂我
                  </button>
                  <button
                    type="button"
                    className="fy-btn sm"
                    disabled={busyId === it.id}
                    onClick={() => void sendFeedback(it, 'chat')}
                  >
                    💬 展开聊聊
                  </button>
                  <button
                    type="button"
                    className={'fy-btn sm ghost' + (it.feedback === 'dislike' ? ' danger' : '')}
                    disabled={busyId === it.id}
                    onClick={() => void sendFeedback(it, 'dislike')}
                  >
                    👋 下次别推
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
