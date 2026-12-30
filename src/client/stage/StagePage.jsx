import { fetchWorldCore } from '../lib/store.js'
import { navigateToPanel } from '../lib/utils.js'
import { DesktopParasite } from '../ambient/DesktopParasite.jsx'
import { CommandPalette } from '../components/CommandPalette.jsx'
import { OutboxDrawer } from '../components/OutboxDrawer.jsx'
import { ReleaseGateDialog } from '../components/Primitives.jsx'
import { RecallTraceDrawer } from '../components/RecallTraceDrawer.jsx'
import { DreamBottleModal } from './DreamBottleModal.jsx'
import { HatchingRitual } from './HatchingRitual.jsx'
import { StageDock, StageRibbon } from './StageControls.jsx'
import { StageDrawer } from './StageDrawers.jsx'
import { StageViewport } from './StageViewport.jsx'
import { isDockActionUnlocked, useStageController } from './useStageController.js'

export { isDockActionUnlocked }

export function StageSection({ allCss = '' }) {
  const c = useStageController()

  return (
    <div
      className={'fy-stage fy-world' + (c.drawer ? ' has-drawer' : '') + (c.zen ? ' is-zen' : '')}
      data-zen={c.zen ? 'true' : undefined}
      data-env-mood={c.envMood}
      style={{ '--world-accent': c.model.mood.emoPalette.accent, '--world-glow': c.model.mood.emoPalette.glow }}
      onClick={(e) => {
        if (e.target === e.currentTarget && c.engRef.current) {
          const r = e.currentTarget.getBoundingClientRect()
          c.engRef.current.splash(e.clientX - r.left, e.clientY - r.top)
        }
      }}
    >
      <canvas ref={c.canvasRef} className="fy-world-canvas" aria-hidden="true" />

      <StageRibbon
        link={c.link}
        model={c.model}
        envMood={c.envMood}
        telemetry={c.telemetry}
        storeSnap={c.storeSnap}
        error={c.error}
        setError={c.setError}
        demo={c.demo}
        setDemo={c.setDemo}
        zen={c.zen}
        setZen={c.setZen}
        stageGuardMode={c.stageGuardMode}
        applyGuardMode={c.applyGuardMode}
        openDrawer={c.openDrawer}
        shareOpen={c.shareOpen}
        setShareOpen={c.setShareOpen}
        setParasiteOpen={c.setParasiteOpen}
        tuneOpen={c.tuneOpen}
        setTuneOpen={c.setTuneOpen}
        curLook={c.curLook}
        cycleAppearance={c.cycleAppearance}
        voiceSpeakOn={c.voiceSpeakOn}
        setVoiceSpeakOn={c.setVoiceSpeakOn}
        audioOn={c.audioOn}
        toggleWaterSfx={c.toggleWaterSfx}
        setCmdOpen={c.setCmdOpen}
        recallFromEsp32={c.recallFromEsp32}
        triggerHoldEmotion={c.triggerHoldEmotion}
        setSpeech={c.setSpeech}
        flash={c.flash}
      />

      <StageViewport
        chatOpen={c.chatOpen}
        setChatOpen={c.setChatOpen}
        chatList={c.chatList}
        demo={c.demo}
        levelUpBanner={c.levelUpBanner}
        liveThinking={c.liveThinking}
        liveReply={c.liveReply}
        liveFallback={c.liveFallback}
        activeEmotion={c.activeEmotion}
        previewEmotion={c.previewEmotion}
        appearance={c.appearance}
        model={c.model}
        speaking={c.speaking}
        mouthOpen={c.mouthOpen}
        viseme={c.viseme}
        telemetry={c.telemetry}
        swumToEsp32={c.storeSnap.swumToEsp32}
        fedPulse={c.fedPulse}
        riceSub={c.riceSub}
        drawer={c.drawer}
        storeSnap={c.storeSnap}
        speakText={c.speakText}
        interact={c.interact}
        openDrawer={c.openDrawer}
        setDreamOpen={c.setDreamOpen}
        setTraceId={c.setTraceId}
        setTraceOpen={c.setTraceOpen}
        prefillWhisper={c.prefillWhisper}
        flash={c.flash}
      />

      <StageDock
        wardOpen={c.wardOpen}
        setWardOpen={c.setWardOpen}
        workOpen={c.workOpen}
        setWorkOpen={c.setWorkOpen}
        activeEmotion={c.activeEmotion}
        setPreviewEmotion={c.setPreviewEmotion}
        busy={c.busy}
        model={c.model}
        runWorkAction={c.runWorkAction}
        toast={c.toast}
        demo={c.demo}
        policy={c.policy}
        interact={c.interact}
        inputRef={c.inputRef}
        sendWhisper={c.sendWhisper}
        recording={c.recording}
        toggleMic={c.toggleMic}
        duplexOn={c.duplexOn}
        toggleDuplex={c.toggleDuplex}
        drawer={c.drawer}
        openDrawer={c.openDrawer}
        chatOpen={c.chatOpen}
        setChatOpen={c.setChatOpen}
      />

      <StageDrawer
        drawer={c.drawer}
        model={c.model}
        busy={c.busy}
        onClose={() => c.setDrawer(null)}
        onTogglePlatform={c.togglePlatform}
        onFixDoctor={c.fixDoctor}
        onSetFocus={(act) => c.interact('focus', { activity: act, min: 30 })}
        onRunAction={c.runWorkAction}
        onOpenMemory={() => navigateToPanel('feiyu-memory')}
        onOpenDreamBottle={() => { c.setDrawer(null); c.setDreamOpen(true) }}
      />

      {c.showHatching ? (
        <HatchingRitual
          open={true}
          demo={c.demo}
          onPlayChime={(n) => c.synthRef.current?.chime(n)}
          onComplete={async () => {
            c.setHatchDismissed(true)
            await fetchWorldCore(true).catch(() => {})
            c.engRef.current?.burst('levelup')
            c.flash('🐋 大肥鱼破壳成功！欢迎来到你们的共生深海栖境')
          }}
          onClose={() => c.setHatchDismissed(true)}
        />
      ) : null}

      <DesktopParasite
        open={c.parasiteOpen}
        demo={c.demo}
        allCss={allCss}
        emotion={c.activeEmotion}
        viseme={c.viseme}
        speaking={c.speaking}
        mouthOpen={c.mouthOpen}
        duplexOn={c.duplexOn}
        onToggleDuplex={() => void c.toggleDuplex()}
        onWhisper={(txt) => c.interact('whisper', { text: txt })}
        onClose={() => c.setParasiteOpen(false)}
        onFlash={c.flash}
      />

      <DreamBottleModal
        open={c.dreamOpen}
        demo={c.demo}
        speaking={c.speaking}
        onSpeak={(prose, emo) => void c.speakText(prose, emo || 'sleepy')}
        onClose={() => c.setDreamOpen(false)}
        onFlash={c.flash}
      />

      <RecallTraceDrawer open={c.traceOpen} traceId={c.traceId} onClose={() => c.setTraceOpen(false)} />
      <OutboxDrawer open={c.outboxOpen} demo={c.demo} onClose={() => c.setOutboxOpen(false)} onFlash={c.flash} />
      <ReleaseGateDialog open={c.gateOpen} busy={c.busy === 'gate'} onCancel={() => c.setGateOpen(false)} onConfirm={c.confirmGoLive} />
      <CommandPalette open={c.cmdOpen} items={c.cmdItems} onClose={() => c.setCmdOpen(false)} onSelect={(it) => it.run && it.run()} />
    </div>
  )
}
