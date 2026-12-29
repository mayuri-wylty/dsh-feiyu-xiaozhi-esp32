// 大肥鱼（DeepSeek 拟人化蓝鲸女仆形象）—— 6 套像素对齐内联 WebP 立绘
// 注：静态 WebP 已自带完整五官/表情/呆毛，不在外部强叠固定坐标矢量唇形或眨眼弧，
// 保持立绘整体呼吸、表情徽章、实时声纹环/声纹条、算力温泉暖雾与桌角白饭碗协同。
import { clampNum } from '../lib/utils.js'
import feiyuMaidDefault from '../assets/feiyu-maid-default.webp'
import feiyuMaidHappy from '../assets/feiyu-maid-happy.webp'
import feiyuMaidShy from '../assets/feiyu-maid-shy.webp'
import feiyuMaidAngry from '../assets/feiyu-maid-angry.webp'
import feiyuMaidSad from '../assets/feiyu-maid-sad.webp'
import feiyuMaidThinking from '../assets/feiyu-maid-thinking.webp'

export const FEIYU_MAID_SPRITES = {
  default:  feiyuMaidDefault,
  happy:    feiyuMaidHappy,
  shy:      feiyuMaidShy,
  angry:    feiyuMaidAngry,
  sad:      feiyuMaidSad,
  thinking: feiyuMaidThinking,
}

export const WHALE_PLUSH_SPEC = {
  neutral:     { sprite: 'default',  eye: 'normal',    brow: 'soft',   mouth: 'smile',      blush: 0.30, badge: 'bubbles',  puff: 1,    tilt: 0,    tint: '' },
  happy:       { sprite: 'happy',    eye: 'happy',     brow: 'happy',  mouth: 'open_smile', blush: 0.55, badge: 'stars',    puff: 1.03, tilt: -1.0, tint: 'brightness(1.03)' },
  loving:      { sprite: 'happy',    eye: 'heart',     brow: 'happy',  mouth: 'cat',        blush: 0.85, badge: 'heart',    puff: 1.03, tilt: -1.4, tint: 'brightness(1.03) saturate(1.05)' },
  kissy:       { sprite: 'shy',      eye: 'wink',      brow: 'happy',  mouth: 'kiss',       blush: 0.85, badge: 'heart',    puff: 1.02, tilt: 1.2,  tint: 'brightness(1.02) saturate(1.04)' },
  winking:     { sprite: 'happy',    eye: 'wink',      brow: 'soft',   mouth: 'cat',        blush: 0.45, badge: 'stars',    puff: 1.01, tilt: 1.0,  tint: '' },
  delicious:   { sprite: 'happy',    eye: 'star',      brow: 'happy',  mouth: 'yum',        blush: 0.60, badge: 'rice',     puff: 1.04, tilt: -0.8, tint: 'brightness(1.04) saturate(1.05)' },
  relaxed:     { sprite: 'default',  eye: 'happy',     brow: 'soft',   mouth: 'smile',      blush: 0.35, badge: 'note',     puff: 1,    tilt: -0.6, tint: '' },
  laughing:    { sprite: 'happy',    eye: 'happy',     brow: 'happy',  mouth: 'open_smile', blush: 0.68, badge: 'note',     puff: 1.04, tilt: 1.2,  tint: 'brightness(1.04)' },
  funny:       { sprite: 'happy',    eye: 'wink',      brow: 'up',     mouth: 'yum',        blush: 0.45, badge: 'stars',    puff: 1.02, tilt: 1.6,  tint: '' },
  silly:       { sprite: 'happy',    eye: 'silly',     brow: 'up',     mouth: 'cat',        blush: 0.50, badge: 'bubbles',  puff: 1.02, tilt: -1.8, tint: '' },
  confident:   { sprite: 'default',  eye: 'normal',    brow: 'proud',  mouth: 'smirk',      blush: 0.25, badge: 'spark',    puff: 1.03, tilt: 0.8,  tint: 'contrast(1.03) saturate(1.04)' },
  cool:        { sprite: 'default',  eye: 'cool',      brow: 'proud',  mouth: 'smirk',      blush: 0.15, badge: 'spark',    puff: 1.02, tilt: 1.0,  tint: 'contrast(1.04) saturate(1.05)' },
  thinking:    { sprite: 'thinking', eye: 'lookup',    brow: 'up',     mouth: 'wavy',       blush: 0.20, badge: 'think',    puff: 1,    tilt: 1.4,  tint: '' },
  confused:    { sprite: 'thinking', eye: 'lookup',    brow: 'up',     mouth: 'wavy',       blush: 0.28, badge: 'question', puff: 1,    tilt: -1.8, tint: '' },
  surprised:   { sprite: 'thinking', eye: 'wide',      brow: 'high',   mouth: 'o',          blush: 0.35, badge: 'spark',    puff: 1.04, tilt: 0,    tint: 'brightness(1.04)' },
  shocked:     { sprite: 'thinking', eye: 'shock',     brow: 'high',   mouth: 'o',          blush: 0.18, badge: 'spark',    puff: 0.97, tilt: -1.2, tint: 'contrast(1.04) saturate(0.95)' },
  embarrassed: { sprite: 'shy',      eye: 'shy',       brow: 'sad',    mouth: 'wavy',       blush: 0.95, badge: 'sweat',    puff: 0.99, tilt: -1.4, tint: '' },
  sleepy:      { sprite: 'thinking', eye: 'sleepy',    brow: 'soft',   mouth: 'yawn',       blush: 0.38, badge: 'zzz',      puff: 0.98, tilt: 1.8,  tint: 'brightness(0.94) saturate(0.92)' },
  sad:         { sprite: 'sad',      eye: 'teary',     brow: 'sad',    mouth: 'sad',        blush: 0.30, badge: 'sweat',    puff: 0.98, tilt: -1.0, tint: 'brightness(0.95) saturate(0.92)' },
  crying:      { sprite: 'sad',      eye: 'teary',     brow: 'sad',    mouth: 'wavy',       blush: 0.55, badge: 'tears',    puff: 0.97, tilt: -1.4, tint: 'brightness(0.94) saturate(0.92)' },
  angry:       { sprite: 'angry',    eye: 'angry',     brow: 'angry',  mouth: 'pout',       blush: 0.72, badge: 'anger',    puff: 1.04, tilt: 1.0,  tint: 'contrast(1.03) saturate(1.05)' },
}

export function whalePlushSpec(emotion) {
  const key = typeof emotion === 'string' && WHALE_PLUSH_SPEC[emotion] ? emotion : 'neutral'
  return Object.assign({ emotion: key }, WHALE_PLUSH_SPEC[key])
}

function EmotionBadge({ badge }) {
  if (badge === 'heart') {
    return (
      <g className="fy-maid-badge">
        <path d="M 276 82 C 266 72 266 58 276 64 C 286 58 286 72 276 82 Z" fill="#fb7185" />
        <path d="M 296 62 C 291 57 291 50 296 53 C 301 50 301 57 296 62 Z" fill="#fda4af" />
      </g>
    )
  }
  if (badge === 'stars') {
    return (
      <g className="fy-maid-badge">
        <path d="M 282 54 L 285 64 L 295 67 L 285 70 L 282 80 L 279 70 L 269 67 L 279 64 Z" fill="#38bdf8" />
        <path d="M 262 84 L 264 90 L 270 92 L 264 94 L 262 100 L 260 94 L 254 92 L 260 90 Z" fill="#7dd3fc" />
      </g>
    )
  }
  if (badge === 'rice') {
    return (
      <g className="fy-maid-badge">
        <circle cx="280" cy="70" r="11" fill="#fef3c7" stroke="#f59e0b" strokeWidth="2" />
        <ellipse cx="280" cy="69" rx="5.5" ry="3.2" fill="#ffffff" />
      </g>
    )
  }
  if (badge === 'zzz') {
    return <text className="fy-maid-badge" x="266" y="76" fill="#93c5fd" fontSize="19" fontWeight="800">Zzz</text>
  }
  if (badge === 'think') {
    return (
      <g className="fy-maid-badge" fill="#38bdf8" opacity="0.88">
        <circle cx="268" cy="94" r="3.6" />
        <circle cx="280" cy="80" r="5.5" />
        <circle cx="296" cy="64" r="8" />
      </g>
    )
  }
  if (badge === 'question') {
    return <text className="fy-maid-badge" x="274" y="82" fill="#60a5fa" fontSize="25" fontWeight="800">?</text>
  }
  if (badge === 'anger') {
    return (
      <path
        className="fy-maid-badge"
        d="M 270 64 Q 276 70 270 76 M 286 64 Q 280 70 286 76 M 272 62 Q 278 68 284 62 M 272 78 Q 278 72 284 78"
        fill="none" stroke="#fb7185" strokeWidth="3" strokeLinecap="round"
      />
    )
  }
  if (badge === 'sweat') {
    return <path className="fy-maid-badge" d="M 268 88 Q 276 104 268 109 Q 260 104 268 88 Z" fill="#38bdf8" />
  }
  if (badge === 'tears') {
    return (
      <g className="fy-maid-badge" fill="#38bdf8">
        <path d="M 268 84 Q 275 98 268 103 Q 261 98 268 84 Z" />
        <path d="M 284 96 Q 290 108 284 112 Q 278 108 284 96 Z" opacity="0.8" />
      </g>
    )
  }
  if (badge === 'note') {
    return <text className="fy-maid-badge" x="274" y="80" fill="#38bdf8" fontSize="23" fontWeight="700">♪</text>
  }
  if (badge === 'spark') {
    return <path className="fy-maid-badge" d="M 276 62 L 286 74 M 292 60 L 296 72 M 270 78 L 280 82" stroke="#38bdf8" strokeWidth="3" strokeLinecap="round" />
  }
  return (
    <g className="fy-maid-badge" fill="none" stroke="#38bdf8" strokeWidth="2" opacity="0.72">
      <circle cx="282" cy="78" r="5" />
      <circle cx="294" cy="62" r="3" />
    </g>
  )
}

export function FeiyuMaidRig({
  emotion = 'neutral',
  speaking = false,
  mouthOpen = 0,
  viseme = 'rest',
  voiceState = 'idle',
  fedPulse = false,
  telemetry = null,
}) {
  const spec = whalePlushSpec(emotion)
  const spriteSrc = FEIYU_MAID_SPRITES[spec.sprite] || FEIYU_MAID_SPRITES.default
  const liveMouth = clampNum(mouthOpen > 0.05 ? mouthOpen : (speaking || voiceState === 'speaking' ? 0.52 : 0), 0, 1)
  const isListening = voiceState === 'listening' || voiceState === 'thinking'
  const showRiceSteam = spec.emotion === 'delicious' || fedPulse
  const isHotSpring = telemetry?.envMood === 'hotspring'

  const effectiveViseme = viseme && viseme !== 'rest'
    ? viseme
    : (liveMouth > 0.62 ? 'a' : (liveMouth > 0.34 ? 'e' : (liveMouth > 0.12 ? 'u' : 'rest')))

  const bodyTransform = spec.puff !== 1 || spec.tilt !== 0
    ? `scale(${spec.puff}) rotate(${spec.tilt}deg)`
    : undefined

  return (
    <div
      className="fy-maid-rig"
      role="img"
      aria-label={'大肥鱼 DeepSeek 蓝鲸女仆 · ' + spec.emotion}
      data-whale-plush="true"
      data-feiyu-maid="true"
      data-emotion={spec.emotion}
      data-sprite={spec.sprite}
      data-viseme={effectiveViseme}
    >
      {/* 接地柔影 + 说话/聆听声纹环 + 算力温泉暖雾光晕 */}
      <svg className="fy-maid-fx fy-maid-fx-back" viewBox="0 0 360 320" aria-hidden="true">
        <ellipse cx="176" cy="306" rx="94" ry="10" fill="rgba(15, 35, 90, 0.22)" />
        {isHotSpring ? (
          <ellipse cx="176" cy="284" rx="112" ry="26" fill="rgba(251, 146, 60, 0.18)" />
        ) : null}
        {(speaking || isListening) ? (
          <ellipse
            cx="176" cy="176" rx={116 + liveMouth * 12} ry={124 + liveMouth * 8}
            fill="none"
            stroke={speaking ? '#34d399' : '#38bdf8'}
            strokeWidth={speaking ? 2.4 : 2}
            opacity={speaking ? 0.36 + liveMouth * 0.25 : 0.3}
          />
        ) : null}
      </svg>

      {/* 大肥鱼 DeepSeek 拟人化蓝鲸女仆差分立绘主体（保持 .fy-maid-body-anim 零内联 transform 契约！） */}
      <div className="fy-maid-body-anim">
        <div className="fy-maid-pet-layer">
          <div className="fy-maid-pose" style={bodyTransform ? { transform: bodyTransform } : undefined}>
            <img
              className="fy-maid-img"
              src={spriteSrc}
              alt={'大肥鱼 DeepSeek 蓝鲸女仆 · ' + spec.emotion}
              draggable={false}
              style={spec.tint ? { filter: spec.tint } : undefined}
            />
          </div>
        </div>
      </div>

      {/* 前景氛围层：情绪徽章、实时 RMS 声纹条与桌角白饭碗 */}
      <svg className="fy-maid-fx fy-maid-fx-front" viewBox="0 0 360 320" aria-hidden="true">
        <EmotionBadge badge={spec.badge} />

        {/* 说话态实时 RMS 声纹条 */}
        {liveMouth > 0.08 ? (
          <g className="fy-maid-voice-ring" transform="translate(274, 154)">
            <rect x="0" y={10 - liveMouth * 10} width="4" height={6 + liveMouth * 20} rx="2" fill="#34d399" />
            <rect x="8" y={6 - liveMouth * 12} width="4" height={12 + liveMouth * 24} rx="2" fill="#38bdf8" />
            <rect x="16" y={10 - liveMouth * 8} width="4" height={6 + liveMouth * 16} rx="2" fill="#4d6bfe" />
          </g>
        ) : null}

        {/* 桌角标志性白饭碗（喂饭 / 馋饭 / 算力温泉蒸饭时冒热气） */}
        <g transform="translate(36, 256)" opacity={showRiceSteam || isHotSpring ? 1 : 0.88}>
          {(showRiceSteam || isHotSpring) ? (
            <g fill="none" stroke={isHotSpring ? '#fdba74' : '#bae6fd'} strokeWidth="2.2" strokeLinecap="round" opacity="0.9">
              <path d="M 16 -4 Q 12 -14 17 -22" />
              <path d="M 28 -6 Q 24 -16 29 -25" />
              <path d="M 40 -4 Q 36 -14 41 -22" />
            </g>
          ) : null}
          <ellipse cx="28" cy="14" rx="22" ry="11" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.6" />
          <path d="M 4 14 Q 6 36 28 36 Q 50 36 52 14 Z" fill="#eff6ff" stroke="#2563eb" strokeWidth="2" />
          <path d="M 12 22 Q 28 27 44 22" fill="none" stroke="#4d6bfe" strokeWidth="2" strokeLinecap="round" />
        </g>
      </svg>
    </div>
  )
}

export const WhalePlushRig = FeiyuMaidRig
