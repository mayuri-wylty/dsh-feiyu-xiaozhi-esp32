import { useState } from '../lib/react.js'
import { StatusDot, Toggle } from '../components/Primitives.jsx'
import { STAGE_ACTIVITIES, STAGE_CHANNELS, STAGE_EMOTIONS, STAGE_EMOTION_LABELS, STAGE_ESP_STATE_LABELS } from './stageData.js'
import { relTime } from '../lib/utils.js'

export function EmotionPopover({ open, current, onPick, onHover, onClose }) {
  const [group, setGroup] = useState('all')
  if (!open) return null
  const list = group === 'all'
    ? STAGE_EMOTIONS.flatMap((g) => g.emotions)
    : ((STAGE_EMOTIONS.find((g) => g.key === group) || STAGE_EMOTIONS[0]).emotions)
  return (
    <div className="fy-popover" role="dialog" aria-label="21 表情衣橱" data-popover="wardrobe">
      <div className="fy-row" style={{ justifyContent: 'space-between' }}>
        <div className="fy-row" style={{ gap: 4 }}>
          <button type="button" className={'fy-btn sm' + (group === 'all' ? ' primary' : '')} onClick={() => setGroup('all')}>全部</button>
          {STAGE_EMOTIONS.map((g) => (
            <button key={g.key} type="button" className={'fy-btn sm' + (g.key === group ? ' primary' : '')} onClick={() => setGroup(g.key)}>{g.label}</button>
          ))}
        </div>
        <button type="button" className="fy-btn sm ghost" onClick={onClose}>✕</button>
      </div>
      <div className="fy-ward-grid">
        {list.map((emo) => (
          <button
            key={emo}
            type="button"
            data-emotion={emo}
            className={'fy-ward-cell' + (current === emo ? ' on' : '')}
            onMouseEnter={() => onHover && onHover(emo)}
            onMouseLeave={() => onHover && onHover('')}
            onClick={() => onPick && onPick(emo)}
          >
            <span>{STAGE_EMOTION_LABELS[emo] || emo}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function WorkPopover({ open, busy, singEnabled, focusLocked = false, onAction, onClose }) {
  if (!open) return null
  const item = (kind, label, opts, disabled) => (
    <button key={kind} type="button" className="fy-btn" style={{ justifyContent: 'flex-start', width: '100%' }} disabled={!!disabled || !!busy} onClick={() => onAction && onAction(kind, opts)}>
      {busy === kind ? label + '…' : label}
    </button>
  )
  return (
    <div className="fy-popover" style={{ width: 'min(268px, calc(100% - 24px))' }} role="dialog" aria-label="派活" data-popover="work">
      <div className="fy-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <strong style={{ fontSize: 14 }}>派活{focusLocked ? '（Lv.6 解锁进阶专注意图）' : ''}</strong>
        <button type="button" className="fy-btn sm ghost" onClick={onClose}>✕</button>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {item('bili-watch', 'B站静默刷一轮', {})}
        {item('douyin-watch', '抖音开始看 10 分钟', { duration: 10 })}
        {item('forage-now', '🎁 替我去夜间淘点好东西', {})}
        {item('sing', '唱一首（实验）', {}, !singEnabled)}
        {item('report', '生成今日观看日报', { days: 1 })}
      </div>
    </div>
  )
}

export function StageDrawer({
  drawer,
  model,
  busy,
  onClose,
  onTogglePlatform,
  onFixDoctor,
  onSetFocus,
  onRunAction,
  onOpenMemory,
  onOpenDreamBottle,
}) {
  const [tab, setTab] = useState('story')
  if (!drawer) return null

  // 1. 通道控制台 & ESP32 延迟瀑布 & 诊断快修
  if (drawer.type === 'channel' || drawer.type === 'doctor') {
    const chId = drawer.id || 'esp32'
    const chMeta = STAGE_CHANNELS.find((c) => c.id === chId) || { id: chId, label: chId }
    const ch = (model.channels || []).find((c) => c.id === chId) || { id: chId, enabled: false, state: 'idle', summary: '' }
    const lat = model.esp32?.latency || null
    const latTotal = lat ? Math.max(1, Number(lat.totalMs) || ((lat.vadMs || 0) + (lat.asrMs || 0) + (lat.llmFirstMs || 0) + (lat.ttsFirstMs || 0))) : 0

    return (
      <aside className="fy-drawer" role="dialog" aria-label={drawer.type === 'doctor' ? '诊断与快修' : chMeta.label + ' 控制台'}>
        <div className="fy-drw-head">
          <div className="fy-row">
            {drawer.type === 'channel' ? <StatusDot state={ch.state} /> : null}
            <span>{drawer.type === 'doctor' ? '系统诊断与快修' : chMeta.label + ' · 通道控制台'}</span>
          </div>
          <div className="fy-row">
            {drawer.type === 'channel' ? (
              <Toggle on={!!ch.enabled} disabled={!!busy} label={chMeta.label + ' 开关'} onChange={(v) => onTogglePlatform && onTogglePlatform(chId, v)} />
            ) : null}
            <button type="button" className="fy-btn sm ghost" aria-label="关闭抽屉" onClick={onClose}>✕</button>
          </div>
        </div>
        <div className="fy-drw-body">
          {drawer.type === 'channel' ? (
            <div className="fy-drw-card">
              <div style={{ fontSize: 12, color: 'var(--fy-ink-2)', marginBottom: 4 }}>实时状态</div>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{ch.summary || (ch.enabled ? '运行中' : '未开启')}</div>
            </div>
          ) : null}

          {drawer.type === 'channel' && chId === 'esp32' ? (
            <div className="fy-drw-card">
              <div className="fy-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <strong style={{ fontSize: 13 }}>小智语音舱 · 链路遥测</strong>
                <span style={{ fontSize: 12, color: 'var(--fy-accent-2)' }}>{STAGE_ESP_STATE_LABELS[model.voiceState] || model.voiceState}</span>
              </div>
              {lat ? (
                <>
                  <div className="fy-num" style={{ fontSize: 12.5, color: 'var(--fy-ink-2)' }}>总耗时 <b>{latTotal}ms</b></div>
                  <div className="fy-lat-bar" aria-label="语音链路延迟瀑布">
                    <span style={{ width: `${((lat.vadMs || 0) / latTotal) * 100}%`, background: '#38bdf8' }} />
                    <span style={{ width: `${((lat.asrMs || 0) / latTotal) * 100}%`, background: '#818cf8' }} />
                    <span style={{ width: `${((lat.llmFirstMs || 0) / latTotal) * 100}%`, background: '#f472b6' }} />
                    <span style={{ width: `${((lat.ttsFirstMs || 0) / latTotal) * 100}%`, background: '#34d399' }} />
                  </div>
                  <div className="fy-lat-legend">
                    <span>VAD {lat.vadMs || 0}ms</span>
                    <span>ASR {lat.asrMs || 0}ms</span>
                    <span>LLM {lat.llmFirstMs || 0}ms</span>
                    <span>TTS {lat.ttsFirstMs || 0}ms</span>
                  </div>
                </>
              ) : (
                <div style={{ fontSize: 12.5, color: 'var(--fy-ink-3)' }}>暂无近期硬件语音对话记录</div>
              )}
              {(model.esp32?.recent || []).slice(-4).map((r, i) => (
                <div key={i} style={{ marginTop: 8, paddingTop: 6, borderTop: '1px solid var(--fy-border-subtle)', fontSize: 13, lineHeight: 1.5 }}>
                  <span style={{ color: 'var(--fy-accent-ink)', fontWeight: 600 }}>{r.role === 'assistant' ? '她' : '主人'}：</span>
                  <span>{r.text}</span>
                </div>
              ))}
            </div>
          ) : null}

          <div className="fy-drw-card">
            <div style={{ fontSize: 13, fontWeight: 650, marginBottom: 8 }}>诊断条目（{model.doctor.entries.length}）</div>
            {model.doctor.entries.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--fy-status-ok-fg)' }}>✓ 当前无阻断或告警事项</div>
            ) : model.doctor.entries.map((e) => (
              <div key={e.id} className={'fy-doc-row-card sev-' + (e.severity || 'info')} style={{ marginBottom: 6 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{e.title}</div>
                  {e.detail ? <div style={{ fontSize: 12, color: 'var(--fy-ink-2)', marginTop: 2 }}>{e.detail}</div> : null}
                </div>
                {e.fix && e.fix.kind === 'auto' ? (
                  <button type="button" className="fy-btn sm primary" disabled={!!busy} onClick={() => onFixDoctor && onFixDoctor(e.id)}>一键修复</button>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      </aside>
    )
  }

  // 2. 手账 / 生物钟与专注抽屉（升级为 15–16px 舒适阅读字号阶梯）
  return (
    <aside className="fy-drawer" role="dialog" aria-label="手账与生物钟">
      <div className="fy-drw-head">
        <span>手账 · 生物钟与专注</span>
        <button type="button" className="fy-btn sm ghost" aria-label="关闭抽屉" onClick={onClose}>✕</button>
      </div>
      <div className="fy-drw-tabs">
        {[['story', '今日手账'], ['clock', '生物钟与专注'], ['self', '我是谁'], ['feed', '动态流']].map(([k, lbl]) => (
          <button key={k} type="button" className={'fy-drw-tab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>{lbl}</button>
        ))}
      </div>
      <div key={tab} className="fy-drw-body fy-view-pane">
        {tab === 'clock' ? (
          <>
            <div className="fy-drw-card">
              <div style={{ fontSize: 12, color: 'var(--fy-ink-2)' }}>当前生物钟</div>
              <div className="fy-num" style={{ fontSize: 22, fontWeight: 750, margin: '4px 0' }}>{model.timeText} · {model.clock.phaseLabel}</div>
              <div className="fy-num" style={{ fontSize: 12.5, color: 'var(--fy-ink-2)' }}>
                下次唤醒：{model.clock.nextWake?.atText || '按窗口随机'} · 复盘 {model.clock.reviewAt || '23:00'} · 梦境 {model.clock.dreamAt || '04:30'}
              </div>
            </div>
            <div className="fy-drw-card">
              <div className="fy-num" style={{ fontSize: 13, fontWeight: 650, marginBottom: 8 }}>当前专注：{model.focus.label} {model.focus.remainMin ? `（剩 ${model.focus.remainMin} 分）` : ''}</div>
              <div className="fy-row">
                {STAGE_ACTIVITIES.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    className={'fy-btn sm' + (model.focus.activity === a.id ? ' primary' : '')}
                    disabled={!!busy}
                    onClick={() => onSetFocus && onSetFocus(a.id)}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : tab === 'self' ? (
          <>
            <div className="fy-drw-card">
              <div style={{ fontSize: 12.5, color: 'var(--fy-accent-ink)', fontWeight: 650, marginBottom: 4 }}>关于自己</div>
              <div className="fy-drw-prose">{model.self.self || '还没有写下自我描述'}</div>
            </div>
            <div className="fy-drw-card">
              <div style={{ fontSize: 12.5, color: 'var(--fy-accent-ink)', fontWeight: 650, marginBottom: 4 }}>眼中的主人</div>
              <div className="fy-drw-prose">{model.self.owner || '正在慢慢了解主人…'}</div>
            </div>
            <div className="fy-drw-card">
              <div style={{ fontSize: 12.5, color: 'var(--fy-accent-ink)', fontWeight: 650, marginBottom: 4 }}>近期关系叙事</div>
              <div className="fy-drw-prose">{model.self.narrative || '—'}</div>
            </div>
            <button type="button" className="fy-btn primary" onClick={onOpenMemory}>打开记忆星海深潜 ↗</button>
          </>
        ) : tab === 'feed' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {model.activityFeed.length === 0 ? (
              <div className="fy-drw-card" style={{ color: 'var(--fy-ink-3)' }}>暂无近期跨平台动态</div>
            ) : model.activityFeed.map((ev) => (
              <div key={ev.id} className="fy-drw-card">
                <div className="fy-row" style={{ justifyContent: 'space-between', marginBottom: 3 }}>
                  <strong style={{ fontSize: 13 }}>{ev.title || ev.channel}</strong>
                  <span className="fy-num" style={{ fontSize: 11.5, color: 'var(--fy-ink-3)' }}>{relTime(ev.at)}</span>
                </div>
                {ev.text ? <div style={{ fontSize: 13.5, lineHeight: 1.55, color: 'var(--fy-ink-2)' }}>{ev.text}</div> : null}
              </div>
            ))}
          </div>
        ) : (
          <>
            <div className="fy-drw-card">
              <div className="fy-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                <strong style={{ fontSize: 14 }}>{model.diary.latestStory?.title || '今日日故事'}</strong>
                <button type="button" className="fy-btn sm" disabled={!!busy} onClick={() => onRunAction && onRunAction('review', { days: 1 })}>复盘日记</button>
              </div>
              <div className="fy-drw-prose">
                {model.diary.latestStory?.journalLine || '今天的故事正在发生…'}
              </div>
            </div>
            <div className="fy-drw-card">
              <div className="fy-row" style={{ justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontSize: 12.5, color: 'var(--fy-accent-ink)', fontWeight: 650 }}>昨夜梦境</span>
                {onOpenDreamBottle ? (
                  <button type="button" className="fy-btn sm ghost" onClick={onOpenDreamBottle}>🍾 打开梦境漂流瓶</button>
                ) : null}
              </div>
              <div className="fy-drw-prose">
                {model.diary.dreamProse || model.diary.latestDreams?.[0]?.text || '昨晚睡得很沉，没有做梦。'}
              </div>
            </div>
          </>
        )}
      </div>
    </aside>
  )
}
