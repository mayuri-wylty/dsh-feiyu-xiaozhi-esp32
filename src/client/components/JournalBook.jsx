// 记忆图文手账 & 共同梗词典（M6）：按时间线与情感标签呈现记忆卡片，并自动萃取高频共同梗。
import { useMemo } from '../lib/react.js'
import { relTime } from '../lib/utils.js'

const EMOTION_TAGS = [
  { re: /白饭|吃|饿|美食|奶茶|咖啡/, label: '🍚 干饭日常' },
  { re: /代码|重构|bug|测试|架构|ESP32/i, label: '⚡ 一起肝活' },
  { re: /深夜|熬夜|晚安|困|梦/, label: '🌙 深夜树洞' },
  { re: /开心|哈哈|笑|可爱|喜欢|贴贴/, label: '✨ 高甜时刻' },
]

function detectTag(text) {
  const s = String(text || '')
  for (const t of EMOTION_TAGS) if (t.re.test(s)) return t.label
  return '🫧 碎碎念'
}

export function JournalBook({ items = [], onChatAbout }) {
  const memes = useMemo(() => {
    const freq = new Map()
    const tokenRe = /[「《【]([^」》】]{2,12})[」》】]|(白饭|大肥鱼|小智|蓝鲸|看海|熬夜|手冲咖啡|贴贴)/g
    for (const item of items) {
      const txt = String(item.summary || item.label || '')
      let m
      while ((m = tokenRe.exec(txt)) !== null) {
        const w = (m[1] || m[2] || '').trim()
        if (!w) continue
        freq.set(w, (freq.get(w) || 0) + 1)
      }
    }
    return [...freq.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([word, count]) => ({ word, count }))
  }, [items])

  return (
    <div className="fy-journal-wrap">
      <section className="fy-meme-dict">
        <div className="fy-section-title">共同梗词典</div>
        {memes.length === 0 ? (
          <div className="fy-empty-hint">聊得越多，你们专属的共同梗就会自动长在这里。</div>
        ) : (
          <div className="fy-meme-chips">
            {memes.map((m) => (
              <button
                key={m.word}
                type="button"
                className="fy-meme-chip"
                onClick={() => onChatAbout?.(m.word)}
                title="点击去世界页聊这个梗"
              >
                <span>#{m.word}</span>
                <span className="fy-meme-cnt">×{m.count}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="fy-journal-cards">
        <div className="fy-section-title">记忆手账（{items.length}）</div>
        {items.length === 0 ? (
          <div className="fy-empty-hint">暂无可展示的手账卡片。</div>
        ) : (
          <div className="fy-journal-grid">
            {items.slice(0, 48).map((it) => {
              const txt = String(it.summary || it.label || '')
              return (
                <article key={it.id} className="fy-journal-card">
                  <div className="fy-journal-head">
                    <span className="fy-badge">{detectTag(txt)}</span>
                    <span className="fy-muted">{it.platform || 'brain'} · {relTime(it.at)}</span>
                  </div>
                  <p className="fy-journal-body">{txt}</p>
                  <div className="fy-journal-foot">
                    <span className="fy-scope-tag">
                      {typeof it.scope === 'object' ? (it.scope?.label || it.scope?.kind || 'owner') : (it.scope || 'owner')}
                    </span>
                    <button type="button" className="fy-btn fy-btn-ghost fy-btn-xs" onClick={() => onChatAbout?.(txt)}>
                      去世界聊 →
                    </button>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
