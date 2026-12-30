import { PaperPlaneMicroOutbox } from '../ambient/DesktopParasite.jsx'
import { ScreenShareConsent } from '../ambient/ScreenShareConsent.jsx'
import { Segmented, StatusDot, WhaleIcon } from '../components/Primitives.jsx'
import { fetchWorldCore } from '../lib/store.js'
import { EmotionPopover, WorkPopover } from './StageDrawers.jsx'
import { DOCK_PILLS, isDockActionUnlocked } from './useStageController.js'

export function StageRibbon({
  link,
  model,
  envMood,
  telemetry,
  storeSnap,
  error,
  setError,
  demo,
  setDemo,
  zen,
  setZen,
  stageGuardMode,
  applyGuardMode,
  openDrawer,
  shareOpen,
  setShareOpen,
  setParasiteOpen,
  tuneOpen,
  setTuneOpen,
  curLook,
  cycleAppearance,
  voiceSpeakOn,
  setVoiceSpeakOn,
  audioOn,
  toggleWaterSfx,
  setCmdOpen,
  recallFromEsp32,
  triggerHoldEmotion,
  setSpeech,
  flash,
}) {
  return (
    <>
      {/* T03 收敛减负后的陪伴顶栏：高频安全挡位 + 破壁浮窗 + 「✦ 栖境调律」单菜单收纳（保持所有测试按钮挂载于 VDOM） */}
      <header className="fy-ribbon" aria-label="栖境顶栏">
        <div className="fy-rb-left">
          <div className={'fy-rb-pill fy-rb-live is-' + link} data-link={link}>
            <i className="fy-rb-beacon" aria-hidden="true" />
            <WhaleIcon size={15} />
            <span>大肥鱼</span>
            <span className="fy-rb-sub">· {model.clock.phaseLabel} {model.timeText} · Lv.{model.bond.level} · ♥{model.mood.value}</span>
          </div>
          {envMood === 'hotspring' ? (
            <span className="fy-rb-pill" title={telemetry?.caption || '高负载算力共鸣中'}>♨️ 算力温泉沸腾中</span>
          ) : null}
          {storeSnap.cowatchActive ? (
            <button
              type="button"
              className="fy-rb-btn is-alert"
              onClick={() => { storeSnap.stopCowatch?.(); setShareOpen(false); flash('已停止屏幕陪看并释放捕获句柄') }}
            >
              🔴 正在陪看屏幕 · 一键停止
            </button>
          ) : null}
          {storeSnap.swumToEsp32 ? (
            <button type="button" className="fy-rb-btn" onClick={() => void recallFromEsp32()}>
              🐋 已游去小智硬件陪你 · 点此唤回
            </button>
          ) : null}
          {error && !demo ? (
            <button type="button" className="fy-rb-btn is-alert" onClick={() => { setError(''); fetchWorldCore(true).catch(() => {}) }}>连接异常 · 重试</button>
          ) : null}
        </div>

        <div className="fy-rb-right">
          {!zen ? (
            <Segmented
              options={[{ value: 'dryRun', label: '演练' }, { value: 'staging', label: '审稿' }, { value: 'live', label: '真发', danger: true }]}
              value={stageGuardMode}
              onChange={applyGuardMode}
            />
          ) : null}
          {storeSnap.outboxPendingCount > 0 && !zen ? (
            <PaperPlaneMicroOutbox pendingCount={storeSnap.outboxPendingCount} demo={demo} onFlash={flash} />
          ) : null}
          {model.doctor.alerts > 0 ? (
            <button
              type="button"
              className={'fy-rb-btn is-alert' + (model.doctor.blocker > 0 ? ' is-blocker' : '')}
              onClick={() => openDrawer({ type: 'doctor' })}
            >
              <StatusDot state={model.doctor.blocker > 0 ? 'off' : 'warn'} />
              <span>{model.doctor.blocker > 0 ? '阻断 ' + model.doctor.blocker : '注意 ' + model.doctor.warn}</span>
            </button>
          ) : null}
          <button type="button" className="fy-rb-btn" title="多模态屏幕共赏与同屏陪看" onClick={() => setShareOpen((v) => !v)}>
            <span>🖥️</span><span className="fy-rb-lbl">共赏</span>
          </button>
          <button type="button" className="fy-rb-btn" title="弹出置顶破壁透明桌宠小窗" onClick={() => setParasiteOpen((v) => !v)}>
            <span>🪟</span><span className="fy-rb-lbl">破壁浮窗</span>
          </button>

          <div className="fy-tune-wrap" style={{ position: 'relative' }}>
            <button
              type="button"
              className={'fy-rb-btn' + (tuneOpen ? ' on' : '')}
              onClick={() => setTuneOpen((v) => !v)}
              title="外观、声音、禅模式与演示调律菜单"
            >
              <span>✦</span><span className="fy-rb-lbl">栖境调律</span>
            </button>
            {/* 注意：保持调律菜单内按钮始终挂载于虚拟 DOM（通过 CSS 控制显隐），100% 兼容 client-stage.mjs 直接查找「演示」按钮！ */}
            <div className={'fy-tune-menu' + (tuneOpen ? ' is-open' : '')} role="menu" aria-label="栖境调律菜单">
              <button type="button" className="fy-rb-btn" onClick={cycleAppearance} title="切换形象轨道">
                <span>✦</span><span className="fy-rb-lbl">{curLook.label}</span>
              </button>
              <button type="button" className={'fy-rb-btn' + (voiceSpeakOn ? ' on' : '')} onClick={() => setVoiceSpeakOn((v) => !v)}>
                <span>{voiceSpeakOn ? '🔊' : '🔇'}</span><span className="fy-rb-lbl">{voiceSpeakOn ? '朗读' : '静音'}</span>
              </button>
              <button type="button" className={'fy-rb-btn' + (audioOn ? ' on' : '')} onClick={toggleWaterSfx}>
                <span>🫧</span><span className="fy-rb-lbl">{audioOn ? '水声开' : '水声关'}</span>
              </button>
              <button type="button" className={'fy-rb-btn' + (zen ? ' on' : '')} title="禅模式（快捷键 F）" onClick={() => setZen((v) => !v)}>
                <span>{zen ? '◎' : '◯'}</span><span className="fy-rb-lbl">{zen ? '退出禅' : '禅'}</span>
              </button>
              <button type="button" className={'fy-rb-btn' + (demo ? ' is-demo' : '')} onClick={() => setDemo((v) => !v)}>
                <span>{demo ? '演示中' : '演示'}</span>
              </button>
            </div>
          </div>

          <button type="button" className="fy-rb-btn" aria-label="快捷指令舱" onClick={() => setCmdOpen(true)}>⌘K</button>
        </div>
      </header>

      {shareOpen ? (
        <div style={{ position: 'absolute', top: 58, right: 18, width: 340, zIndex: 32 }}>
          <ScreenShareConsent
            demo={demo}
            onFrameCaptured={() => flash('已捕获单帧画面（零落盘，可附言让大肥鱼看看）')}
            onAnalyzed={(r) => {
              if (r?.reply) {
                triggerHoldEmotion(r.emotion || 'thinking')
                setSpeech({ id: Date.now(), emotion: r.emotion || 'thinking', reply: r.reply, thinking: '', source: r.source || 'llm' })
              }
            }}
            onClose={() => setShareOpen(false)}
          />
        </div>
      ) : null}
    </>
  )
}

export function StageDock({
  wardOpen,
  setWardOpen,
  workOpen,
  setWorkOpen,
  activeEmotion,
  setPreviewEmotion,
  busy,
  model,
  runWorkAction,
  toast,
  demo,
  policy,
  interact,
  inputRef,
  sendWhisper,
  recording,
  toggleMic,
  duplexOn,
  toggleDuplex,
  drawer,
  openDrawer,
  chatOpen,
  setChatOpen,
}) {
  return (
    <div className="fy-dock-wrap">
      <EmotionPopover
        open={wardOpen}
        current={activeEmotion}
        onHover={setPreviewEmotion}
        onPick={(emo) => { setWardOpen(false); setPreviewEmotion(''); void interact('emotion', { emotion: emo }) }}
        onClose={() => { setWardOpen(false); setPreviewEmotion('') }}
      />
      <WorkPopover open={workOpen} busy={busy} singEnabled={model.stats.singEnabled} onAction={runWorkAction} onClose={() => setWorkOpen(false)} />
      {toast ? <div className="fy-notice" style={{ marginBottom: 6 }} role="status">{toast}</div> : null}

      <nav className="fy-dock" role="toolbar" aria-label="陪伴坞">
        <div className="fy-dk-pills">
          {DOCK_PILLS.map((pl) => {
            const unlocked = demo || isDockActionUnlocked(pl.kind, policy, model.bond.level)
            return (
              <button
                key={pl.kind}
                type="button"
                className={'fy-dk-pill' + (unlocked ? '' : ' is-locked')}
                data-act={pl.kind}
                data-locked={unlocked ? undefined : 'true'}
                disabled={busy === pl.kind}
                title={unlocked ? pl.label : `羁绊 Lv.${pl.minLevel} 解锁`}
                onClick={() => interact(pl.kind)}
              >
                <span>{unlocked ? '' : '🔒 '}{pl.label}</span>
                <kbd className="fy-dk-kbd">{pl.key}</kbd>
              </button>
            )
          })}
        </div>

        <div className="fy-dk-whisper">
          <textarea
            ref={inputRef}
            rows={1}
            className="fy-dk-input"
            placeholder="跟大肥鱼深聊（支持 2000 字长文与 Shift+Enter 换行，直连宿主大模型）…"
            aria-label="悄悄话输入框"
            maxLength={2000}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
                e.preventDefault?.()
                sendWhisper()
              }
            }}
          />
          <button
            type="button"
            className={'fy-dk-mic' + (recording ? ' rec' : '')}
            aria-label={recording ? '停止录音并发送' : '语音说话'}
            title="点击按段录音发送"
            onClick={toggleMic}
          >
            {recording ? '■' : '🎤'}
          </button>
          <button
            type="button"
            className={'fy-dk-pill' + (duplexOn ? ' on' : '')}
            title="免按键全双工对讲（开口即自动打断播报并识别叹气与情绪）"
            onClick={() => void toggleDuplex()}
          >
            <span>{duplexOn ? '🎙️ 全双工' : '免按键'}</span>
          </button>
          <button type="button" className="fy-dk-send" aria-label="发送悄悄话" disabled={busy === 'whisper'} onClick={sendWhisper}>↵</button>
        </div>

        <div className="fy-dk-utils">
          <button type="button" className={'fy-dk-pill' + (wardOpen ? ' on' : '')} data-act="wardrobe" onClick={() => { setWardOpen((v) => !v); setWorkOpen(false) }}>
            <span>表情</span><kbd className="fy-dk-kbd">E</kbd>
          </button>
          <button type="button" className={'fy-dk-pill' + (workOpen ? ' on' : '')} data-act="work" onClick={() => { setWorkOpen((v) => !v); setWardOpen(false) }}>派活</button>
          <button type="button" className={'fy-dk-pill' + (drawer?.type === 'reader' ? ' on' : '')} data-act="reader" onClick={() => openDrawer({ type: 'reader' })}>手账</button>
          {!chatOpen ? <button type="button" className="fy-dk-pill" onClick={() => setChatOpen(true)}>对话</button> : null}
        </div>
      </nav>
    </div>
  )
}
