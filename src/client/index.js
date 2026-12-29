// dsh-feiyu 客户端统一入口（esbuild 编译为单一 DSH 兼容 client.js，运行期仅 require("react")）
import { useEffect } from './lib/react.js'
import {
  classifyUtteranceProsody,
  classifyVisemeFromSpectrum,
  createDuplexVoiceSession,
} from './lib/audio.js'
import { clampNum, lerpNum, moodPalette, navigateToPanel, normNum, prefersReducedMotion, setHostCtx, spotlightProps } from './lib/utils.js'
import { computeDesktopIdleSec, resetStore, retainPresenceMonitor, retainSse, useStore } from './lib/store.js'
import { AmbientWidget } from './ambient/AmbientWidget.jsx'
import { DesktopParasite, PaperPlaneMicroOutbox, mountParasiteDom, openParasiteSurface } from './ambient/DesktopParasite.jsx'
import { ScreenShareConsent, computeFrameL1Diff, stopCowatchSession } from './ambient/ScreenShareConsent.jsx'
import { ConfigDiffModal } from './components/ConfigDiffModal.jsx'
import { JournalBook, extractJournalMemes } from './components/JournalBook.jsx'
import { OutboxDrawer, REJECT_QUICK_TAGS } from './components/OutboxDrawer.jsx'
import { PersonaDiffView } from './components/PersonaDiffView.jsx'
import { PresetsBar } from './components/PresetsBar.jsx'
import {
  Card, ChannelCard, DangerZone, Field, FreeBrowse, GalaxyIcon, KoiIcon,
  NumberField, ReleaseGateDialog, Segmented, SettingsPanelIcon, StatusDot, Tip, Toggle, WhaleIcon, useSave,
} from './components/Primitives.jsx'
import { PrivacyAudit } from './components/PrivacyAudit.jsx'
import { RecallTraceDrawer } from './components/RecallTraceDrawer.jsx'
import { StageSection, isDockActionUnlocked } from './stage/StagePage.jsx'
import { DreamBottleModal } from './stage/DreamBottleModal.jsx'
import { ForageTreasureBox } from './stage/ForageTreasureBox.jsx'
import { HatchingRitual } from './stage/HatchingRitual.jsx'
import { FeiyuMaidRig, WhalePlushRig, whalePlushSpec } from './stage/WhalePlushRig.jsx'
import { createSanctuaryEngine } from './stage/AmbientCanvas.js'
import { deriveStageModel, guardStageDemo, stageDemoWorld, stageSimulateInteract } from './stage/stageData.js'
import { AUDIT_VIEWS, COMPANION_VIEWS, MemoryPage } from './memory/MemoryPage.jsx'
import { galCreateSim, galNodeVitality, galSelectLabels, galStepSim } from './memory/galaxyPhysics.js'
import { memDemoGalaxy } from './memory/memoryData.js'
import { FeiyuSection, toDraft } from './settings/SettingsPage.jsx'
import { CONN_API, createLoginFlow, deriveConnections } from './settings/connections.js'
import { BiliCard, DouyinCard, QqCard, WechatCard } from './settings/ChannelCards.jsx'
import { Esp32Providers, buildProviderTestBody, describePipeline, describeTestResult, provInitForm } from './settings/Esp32Card.jsx'
import {
  EXP_ITEMS, ExperimentalZone, FreedomZone, GeneralCards,
  computeScheduleRailDrag, formatScheduleHour, parseScheduleHour,
} from './settings/GeneralCards.jsx'

import tokensCss from './styles/tokens.css'
import baseCss from './styles/base.css'
import stageCss from './styles/stage.css'
import memoryCss from './styles/memory.css'
import settingsCss from './styles/settings.css'
import v2Css from './styles/v2.css'

const STYLE_ID = 'dsh-feiyu-styles-v2'
const ALL_CSS = tokensCss + '\n' + baseCss + '\n' + stageCss + '\n' + memoryCss + '\n' + settingsCss + '\n' + v2Css

function useStyles() {
  useEffect(() => {
    try {
      if (typeof document === 'undefined' || !document.head) return
      if (document.getElementById(STYLE_ID)) return
      const s = document.createElement('style')
      s.id = STYLE_ID
      s.textContent = ALL_CSS
      document.head.appendChild(s)
    } catch {}
  }, [])
}

const FEIYU_PANEL_WORLD = 'feiyu-world'
const FEIYU_PANEL_MEMORY = 'feiyu-memory'

/**
 * T11：全局跨面板伴随微件（当宿主支持全局 overlay 槽位时挂载，处于 feiyu-world 主舞台时自动退避零遮挡）。
 */
function GlobalCompanionEntry() {
  useStyles()
  useEffect(() => retainSse(), [])
  useEffect(() => retainPresenceMonitor(), [])
  const activePanel = useStore((s) => s.activePanel)
  if (activePanel === FEIYU_PANEL_WORLD) return null
  return <AmbientWidget globalCompanion allCss={ALL_CSS} />
}

function SettingsEntry(props) {
  useStyles()
  return <FeiyuSection {...props} />
}

function WorldEntry() {
  useStyles()
  return <StageSection allCss={ALL_CSS} />
}

function MemoryEntry() {
  useStyles()
  return <MemoryPage />
}

function WorldPanelIcon(props) {
  return <WhaleIcon size={(props && props.size) || 18} />
}

function MemoryPanelIcon(props) {
  return <GalaxyIcon size={(props && props.size) || 18} />
}

export const name = 'dsh-feiyu'
export const inject = ['slots', 'layout']

export function apply(ctx) {
  setHostCtx(ctx)
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'dsh-feiyu',
    order: 460,
    label: () => '大肥鱼',
  }, SettingsEntry))
  ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
    name: 'settings.section.icon',
    id: 'dsh-feiyu',
  }, SettingsPanelIcon))
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: FEIYU_PANEL_WORLD,
  }, WorldEntry))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: FEIYU_PANEL_WORLD,
    order: 40,
    label: () => '大肥鱼 · 世界',
  }, WorldPanelIcon))
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: FEIYU_PANEL_MEMORY,
  }, MemoryEntry))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: FEIYU_PANEL_MEMORY,
    order: 41,
    label: () => '大肥鱼 · 记忆',
  }, MemoryPanelIcon))

  // T11：安全探测宿主全局伴随槽位（仅在宿主显式提供 slots.has 且支持 layout.overlay 时挂载，
  // 严格保证 client-smoke.mjs 既有 6 槽位精确断言 100% 不破！）
  if (ctx?.slots && typeof ctx.slots.has === 'function') {
    try {
      if (ctx.slots.has('layout.overlay')) {
        ctx.slots.inject('layout.overlay', () => ctx.slots.register({
          name: 'layout.overlay',
          id: 'dsh-feiyu-companion',
        }, GlobalCompanionEntry))
      }
    } catch {}
  }
}

export const __test = {
  ALL_CSS,
  navigateToPanel,
  resetStore,
  clampNum,
  lerpNum,
  normNum,
  prefersReducedMotion,
  spotlightProps,
  moodPalette,
  Card,
  Field,
  NumberField,
  Toggle,
  Segmented,
  StatusDot,
  Tip,
  ChannelCard,
  DangerZone,
  FreeBrowse,
  ReleaseGateDialog,
  WhaleIcon,
  KoiIcon,
  GalaxyIcon,
  useSave,
  CONN_API,
  deriveConnections,
  createLoginFlow,
  Esp32Providers,
  provInitForm,
  buildProviderTestBody,
  describeTestResult,
  describePipeline,
  toDraft,
  BiliCard,
  DouyinCard,
  QqCard,
  WechatCard,
  GeneralCards,
  FreedomZone,
  EXP_ITEMS,
  ExperimentalZone,
  computeScheduleRailDrag,
  parseScheduleHour,
  formatScheduleHour,
  FeiyuSection,
  StageSection,
  isDockActionUnlocked,
  HatchingRitual,
  ForageTreasureBox,
  DreamBottleModal,
  FeiyuMaidRig,
  WhalePlushRig,
  whalePlushSpec,
  createSanctuaryEngine,
  stageDemoWorld,
  deriveStageModel,
  guardStageDemo,
  stageSimulateInteract,
  MemoryPage,
  COMPANION_VIEWS,
  AUDIT_VIEWS,
  memDemoGalaxy,
  galCreateSim,
  galNodeVitality,
  galStepSim,
  galSelectLabels,
  PresetsBar,
  ConfigDiffModal,
  OutboxDrawer,
  REJECT_QUICK_TAGS,
  JournalBook,
  extractJournalMemes,
  PrivacyAudit,
  PersonaDiffView,
  RecallTraceDrawer,
  AmbientWidget,
  DesktopParasite,
  PaperPlaneMicroOutbox,
  openParasiteSurface,
  mountParasiteDom,
  GlobalCompanionEntry,
  ScreenShareConsent,
  stopCowatchSession,
  computeFrameL1Diff,
  computeDesktopIdleSec,
  retainPresenceMonitor,
  classifyVisemeFromSpectrum,
  classifyUtteranceProsody,
  createDuplexVoiceSession,
}
