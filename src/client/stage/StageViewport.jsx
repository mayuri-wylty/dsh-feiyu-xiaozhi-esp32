import { StatusDot } from '../components/Primitives.jsx'
import { AvatarStage } from './AvatarStage.jsx'
import { ForageTreasureBox } from './ForageTreasureBox.jsx'
import { STAGE_CHANNELS, STAGE_ESP_STATE_LABELS, stageEmotionLabel } from './stageData.js'

export function StageViewport({
  chatOpen,
  setChatOpen,
  chatList,
  demo,
  levelUpBanner,
  liveThinking,
  liveReply,
  liveFallback,
  activeEmotion,
  previewEmotion,
  appearance,
  model,
  speaking,
  mouthOpen,
  viseme,
  telemetry,
  swumToEsp32,
  fedPulse,
  riceSub,
  drawer,
  storeSnap,
  speakText,
  interact,
  openDrawer,
  setDreamOpen,
  setTraceId,
  setTraceOpen,
  prefillWhisper,
  flash,
}) {
  return (
    <>
      {/* 左侧轻透明实时对话流（15–16px 舒适阅读字阶 + 离线兜底诚实角标） */}
      {chatOpen && chatList.length > 0 ? (
        <aside className="fy-chat-float" aria-label="近期对话">
          <div className="fy-chat-head">
            <span>深海悄悄话（统一记忆）</span>
            <button type="button" className="fy-btn sm ghost" onClick={() => setChatOpen(false)}>收起</button>
          </div>
          <div className="fy-chat-list">
            {chatList.slice(-10).map((m) => (
              <div key={m.id} className={'fy-chat-msg ' + (m.role === 'user' ? 'user' : 'assistant')}>
                {m.thinking ? <div className="fy-chat-cot">💭 {m.thinking}</div> : null}
                <div className="fy-drw-prose">{m.text}</div>
                {m.source === 'offline_fallback' ? (
                  <div style={{ fontSize: 11.5, color: 'var(--fy-status-warn-fg)', marginTop: 4 }}>
                    ⚠ 离线轻聊兜底（{m.fallbackReason || '未连通大模型'}）
                  </div>
                ) : null}
                {m.role !== 'user' && !demo ? (
                  <button type="button" className="fy-speech-play" onClick={() => speakText(m.text, m.emotion)}>▶ 朗读</button>
                ) : null}
              </div>
            ))}
          </div>
        </aside>
      ) : null}

      {/* 中央环境叙事主舞台 */}
      <main className="fy-sanctuary-body">
        <div className="fy-thought-stack">
          {levelUpBanner ? (
            <div className="fy-notice" role="status">{levelUpBanner}</div>
          ) : null}
          {liveThinking ? (
            <div className="fy-cot-bubble" role="status" aria-label="大肥鱼思考过程">
              <span className="fy-cot-dot" />
              <span><b>思路摊开：</b>{liveThinking}</span>
            </div>
          ) : null}
          {liveReply ? (
            <div className="fy-speech" role="status">
              <div className="fy-speech-meta">
                <span className="fy-speech-emo">{stageEmotionLabel(activeEmotion)}</span>
                <span>· {model.focus.label}</span>
                {liveFallback ? (
                  <span className="fy-badge" style={{ color: 'var(--fy-status-warn-fg)', background: 'var(--fy-status-warn-bg)' }}>
                    离线轻聊兜底
                  </span>
                ) : null}
                {!demo ? (
                  <>
                    <button type="button" className="fy-speech-play" onClick={() => speakText(liveReply, activeEmotion)}>
                      {speaking ? '● 播报中' : '▶ 听她说'}
                    </button>
                    <button type="button" className="fy-speech-play" onClick={() => { setTraceId(storeSnap.lastRecallTrace?.id || ''); setTraceOpen(true) }}>
                      🧠 溯源
                    </button>
                  </>
                ) : null}
              </div>
              <div className="fy-drw-prose">{liveReply}</div>
            </div>
          ) : null}
        </div>

        <AvatarStage
          emotion={activeEmotion}
          previewEmotion={previewEmotion}
          mode={appearance}
          portraits={model.capabilities.portraits || []}
          live2dReady={!!model.capabilities.live2dReady}
          speaking={speaking}
          mouthOpen={mouthOpen}
          viseme={viseme}
          telemetry={telemetry}
          swumAway={swumToEsp32}
          voiceState={model.voiceState}
          fedPulse={fedPulse}
          onPet={(combo) => interact('pet', { combo })}
          onPoke={(combo) => interact('poke', { combo })}
        />

        {/* 环境叙事书桌台面：白饭饭钱碗 · 五感海螺 · 梦境漂流瓶 · 好奇心宝贝匣 · 小智硬件摆件 */}
        <section className="fy-desk-shelf" aria-label="书桌互动台面">
          <button type="button" className="fy-desk-prop" onClick={() => interact('feed')} title="今日 Token 饭钱与饥饿度，点我给大肥鱼添白饭">
            <span style={{ fontSize: 18 }}>🍚</span>
            <span>
              <span className="fy-desk-prop-title">白饭饭钱</span>
              <span className="fy-desk-prop-sub">{riceSub}</span>
            </span>
          </button>

          <div className="fy-desk-shells" aria-label="五感通道">
            {STAGE_CHANNELS.map((c) => {
              const st = model.channels.find((x) => x.id === c.id) || { state: 'idle', enabled: false }
              const active = drawer && drawer.type === 'channel' && drawer.id === c.id
              return (
                <button
                  key={c.id}
                  type="button"
                  className={'fy-shell-btn' + (active ? ' on' : '')}
                  data-channel={c.id}
                  onClick={() => openDrawer({ type: 'channel', id: c.id })}
                >
                  <StatusDot state={st.state} />
                  <span>{c.label}</span>
                </button>
              )
            })}
          </div>

          <button type="button" className="fy-desk-prop" onClick={() => setDreamOpen(true)} title="打捞大肥鱼昨夜凝结的多模态梦境漂流瓶">
            <span style={{ fontSize: 18 }}>🍾</span>
            <span>
              <span className="fy-desk-prop-title">梦境漂流瓶</span>
              <span className="fy-desk-prop-sub">昨夜深海梦札</span>
            </span>
          </button>

          <ForageTreasureBox demo={demo} onChatAbout={prefillWhisper} onFlash={flash} />

          <button type="button" className="fy-desk-prop" onClick={() => openDrawer({ type: 'channel', id: 'esp32' })} title="查看小智 ESP32 语音状态与链路耗时">
            <span className={'fy-voice-bars' + (model.voiceState === 'speaking' || speaking ? ' active' : '')} aria-hidden="true">
              <i /><i /><i /><i />
            </span>
            <span>
              <span className="fy-desk-prop-title">小智语音</span>
              <span className="fy-desk-prop-sub">{STAGE_ESP_STATE_LABELS[model.voiceState] || '离线'}</span>
            </span>
          </button>
        </section>
      </main>
    </>
  )
}
