// 记忆图文手账 & 共同梗词典（M6 + T09 跨日高频词组与八层记忆话题动态聚类）：
// 完整保留书名号/引号提取契约（如「热腾腾的白饭」）并支持动态二元/三元短语共现挖掘与梦境/共赏 SVG 插画卡。
import { useMemo } from '../lib/react.js'
import { relTime } from '../lib/utils.js'

const EMOTION_TAGS = [
  { re: /白饭|吃|饿|美食|奶茶|咖啡/, label: '🍚 干饭日常' },
  { re: /代码|重构|bug|测试|架构|ESP32/i, label: '⚡ 一起肝活' },
  { re: /深夜|熬夜|晚安|困|梦/, label: '🌙 深夜树洞' },
  { re: /开心|哈哈|笑|可爱|喜欢|贴贴/, label: '✨ 高甜时刻' },
]

const STOP_CHARS = new Set([
  '的', '了', '是', '在', '我', '你', '他', '她', '它', '们', '和', '就', '都', '也', '不', '有',
  '这', '那', '吗', '呢', '吧', '啊', '哦', '嗯', '呀', '很', '太', '还', '又', '再', '要', '会',
  '把', '被', '让', '给', '对', '从', '到', '过', '着', '说', '个', '些', '地', '得', '跟', '与',
  '今', '明', '昨', '天', '一', '起', '然', '后', '已', '经', '可', '以', '什', '么', '怎',
])

const STOP_WORDS = new Set([
  '今天', '明天', '昨天', '现在', '刚才', '一起', '然后', '因为', '所以', '但是', '可以', '已经',
  '一下', '感觉', '觉得', '知道', '主人', '大肥', '肥鱼', '这个', '那个', '没有', '不是',
])

function detectTag(text) {
  const s = String(text || '')
  for (const t of EMOTION_TAGS) if (t.re.test(s)) return t.label
  return '🫧 碎碎念'
}

export function extractJournalMemes(items = []) {
  const freq = new Map()
  const ngramDocFreq = new Map()
  const tokenRe = /[「《【]([^」》】]{2,12})[」》】]|(白饭|大肥鱼|小智|蓝鲸|看海|熬夜|手冲咖啡|贴贴)/g

  for (let idx = 0; idx < items.length; idx++) {
    const item = items[idx] || {}
    const txt = String(item.summary || item.text || item.label || '')

    tokenRe.lastIndex = 0
    let m
    while ((m = tokenRe.exec(txt)) !== null) {
      const w = (m[1] || m[2] || '').trim()
      if (!w || /^L[1-8]$/i.test(w)) continue
      freq.set(w, (freq.get(w) || 0) + 1)
    }

    const metaWords = [
      ...(Array.isArray(item.kw) ? item.kw : []),
      ...(Array.isArray(item.keywords) ? item.keywords : []),
      ...(Array.isArray(item.motifs) ? item.motifs : []),
      ...(Array.isArray(item.tags) ? item.tags : []),
    ]
    for (const rawKw of metaWords) {
      const kw = String(rawKw || '').trim()
      if (kw.length >= 2 && kw.length <= 12 && !/^tp\d+|^L[1-8]$/i.test(kw) && !STOP_WORDS.has(kw)) {
        freq.set(kw, (freq.get(kw) || 0) + 1)
      }
    }

    const seenInItem = new Set()
    const runs = txt.replace(/\[[^\]]*\]/g, ' ').match(/[\u4e00-\u9fa5]{2,12}/g) || []
    for (const run of runs) {
      for (const len of [4, 3, 2]) {
        if (run.length < len) continue
        for (let i = 0; i <= run.length - len; i++) {
          const sub = run.slice(i, i + len)
          if (STOP_WORDS.has(sub)) continue
          if ([...sub].some((ch) => STOP_CHARS.has(ch))) continue
          seenInItem.add(sub)
        }
      }
    }
    for (const ng of seenInItem) {
      ngramDocFreq.set(ng, (ngramDocFreq.get(ng) || 0) + 1)
    }
  }

  // 过滤已被更长且同样高频的 n-gram 覆盖的残片（如已有「算力温泉 ×2」则不再保留「算力温 ×2」「力温泉 ×2」）
  const sortedNgrams = [...ngramDocFreq.entries()]
    .filter(([, cnt]) => cnt >= 2)
    .sort((a, b) => b[0].length - a[0].length || b[1] - a[1])

  for (const [ng, cnt] of sortedNgrams) {
    const covered = [...freq.keys()].some((existing) => existing.includes(ng) || (existing.length > ng.length && existing.includes(ng)))
    if (!covered) freq.set(ng, cnt)
  }

  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([word, count]) => ({ word, count }))
}

export function JournalBook({ items = [], onChatAbout }) {
  const memes = useMemo(() => extractJournalMemes(items), [items])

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
              const txt = String(it.summary || it.text || it.label || '')
              const scopeText = typeof it.scope === 'object'
                ? (it.scope?.label || it.scope?.kind || 'owner')
                : (it.scope === 'owner' || !it.scope ? '主人私域' : it.scope)
              return (
                <article key={it.id} className="fy-journal-card">
                  <div className="fy-journal-head">
                    <span className="fy-badge">{detectTag(txt)}</span>
                    <span className="fy-muted">{it.platform || 'brain'} · {relTime(it.at)}</span>
                  </div>
                  {it.svgCard ? (
                    <div
                      className="fy-journal-svg"
                      style={{ borderRadius: 10, overflow: 'hidden', marginBottom: 8 }}
                    >
                      <img
                        src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(String(it.svgCard)).replace(/L([1-8])/g, '%4C$1')}
                        alt="记忆手账抽象插画"
                        style={{ display: 'block', width: '100%', height: 'auto' }}
                      />
                    </div>
                  ) : null}
                  <p className="fy-journal-body fy-drw-prose">{txt}</p>
                  <div className="fy-journal-foot">
                    <span className="fy-scope-tag">{scopeText}</span>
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
