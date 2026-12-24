// DeepSeek 几何高定蓝鲸精灵（WhalePlushRig）—— 默认内置主形象
// 设计原则：圆润蓝白设计师潮玩/精灵比例（零恐怖谷人形简笔画），头顶呆毛、蓬松双叶蓝鲸大尾、
// 伏桌小鳍手、桌角热腾腾白饭碗、21 情绪独立神态、真实 WebAudio RMS 实时嘴型同步 + 自然眨眼 + 视线跟随。
import { useEffect, useState } from '../lib/react.js'
import { clampNum, prefersReducedMotion, unrefTimer } from '../lib/utils.js'

export const WHALE_PLUSH_SPEC = {
  neutral:     { eye: 'normal',    brow: 'soft',   mouth: 'smile',      blush: 0.30, badge: 'bubbles', puff: 1 },
  happy:       { eye: 'happy',     brow: 'happy',  mouth: 'open_smile', blush: 0.55, badge: 'stars',   puff: 1.03 },
  loving:      { eye: 'heart',     brow: 'happy',  mouth: 'cat',        blush: 0.85, badge: 'heart',   puff: 1.03 },
  kissy:       { eye: 'wink',      brow: 'happy',  mouth: 'kiss',       blush: 0.85, badge: 'heart',   puff: 1.02 },
  winking:     { eye: 'wink',      brow: 'soft',   mouth: 'cat',        blush: 0.45, badge: 'stars',   puff: 1.01 },
  delicious:   { eye: 'star',      brow: 'happy',  mouth: 'yum',        blush: 0.60, badge: 'rice',    puff: 1.05 },
  relaxed:     { eye: 'happy',     brow: 'soft',   mouth: 'smile',      blush: 0.35, badge: 'note',    puff: 1 },
  laughing:    { eye: 'happy',     brow: 'happy',  mouth: 'open_smile', blush: 0.68, badge: 'note',    puff: 1.04 },
  funny:       { eye: 'wink',      brow: 'up',     mouth: 'yum',        blush: 0.45, badge: 'stars',   puff: 1.02 },
  silly:       { eye: 'silly',     brow: 'up',     mouth: 'cat',        blush: 0.50, badge: 'bubbles', puff: 1.02 },
  confident:   { eye: 'normal',    brow: 'proud',  mouth: 'smirk',      blush: 0.25, badge: 'spark',   puff: 1.03 },
  cool:        { eye: 'cool',      brow: 'proud',  mouth: 'smirk',      blush: 0.15, badge: 'spark',   puff: 1.02 },
  thinking:    { eye: 'lookup',    brow: 'up',     mouth: 'wavy',       blush: 0.20, badge: 'think',   puff: 1 },
  confused:    { eye: 'lookup',    brow: 'up',     mouth: 'wavy',       blush: 0.28, badge: 'question',puff: 1 },
  surprised:   { eye: 'wide',      brow: 'high',   mouth: 'o',          blush: 0.35, badge: 'spark',   puff: 1.04 },
  shocked:     { eye: 'shock',     brow: 'high',   mouth: 'o',          blush: 0.18, badge: 'spark',   puff: 0.96 },
  embarrassed: { eye: 'shy',       brow: 'sad',    mouth: 'wavy',       blush: 0.95, badge: 'sweat',   puff: 0.99 },
  sleepy:      { eye: 'sleepy',    brow: 'soft',   mouth: 'yawn',       blush: 0.38, badge: 'zzz',     puff: 0.98 },
  sad:         { eye: 'teary',     brow: 'sad',    mouth: 'sad',        blush: 0.30, badge: 'sweat',   puff: 0.97 },
  crying:      { eye: 'teary',     brow: 'sad',    mouth: 'wavy',       blush: 0.55, badge: 'tears',   puff: 0.96 },
  angry:       { eye: 'angry',     brow: 'angry',  mouth: 'pout',       blush: 0.72, badge: 'anger',   puff: 1.08 },
}

export function whalePlushSpec(emotion) {
  const key = typeof emotion === 'string' && WHALE_PLUSH_SPEC[emotion] ? emotion : 'neutral'
  return Object.assign({ emotion: key }, WHALE_PLUSH_SPEC[key])
}

function Eye({ side, mode, blink }) {
  const cx = side === 'l' ? 142 : 218
  const cy = 176
  if (blink && mode !== 'cool' && mode !== 'happy') {
    return <path d={`M ${cx - 15} ${cy + 2} Q ${cx} ${cy + 9} ${cx + 15} ${cy + 2}`} fill="none" stroke="#0f1d45" strokeWidth="4" strokeLinecap="round" />
  }
  if (mode === 'happy' || (mode === 'wink' && side === 'r')) {
    return <path d={`M ${cx - 15} ${cy + 4} Q ${cx} ${cy - 11} ${cx + 15} ${cy + 4}`} fill="none" stroke="#0f1d45" strokeWidth="4.2" strokeLinecap="round" />
  }
  if (mode === 'silly') {
    return (
      <g>
        <circle cx={cx} cy={cy} r="14" fill="#ffffff" stroke="#0f1d45" strokeWidth="3" />
        <circle cx={cx} cy={cy} r="7.5" fill="none" stroke="#3b5ef6" strokeWidth="2.5" />
        <circle cx={cx + (side === 'l' ? 2 : -2)} cy={cy} r="3" fill="#0f1d45" />
      </g>
    )
  }
  if (mode === 'sleepy') {
    return (
      <g>
        <ellipse cx={cx} cy={cy + 3} rx="14" ry="8" fill="#0f1d45" />
        <circle cx={cx - 4} cy={cy + 1} r="2.6" fill="#e0f2fe" />
        <path d={`M ${cx - 16} ${cy - 1} Q ${cx} ${cy - 5} ${cx + 16} ${cy - 1}`} fill="none" stroke="#0f1d45" strokeWidth="3.8" strokeLinecap="round" />
      </g>
    )
  }
  const dy = mode === 'lookup' ? -3 : 0
  const r = mode === 'wide' ? 15.5 : (mode === 'shock' ? 15 : 14)
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="#0e1b42" />
      <g className="fy-whale-pupils">
        {/* 深海极光虹膜底环 */}
        <ellipse cx={cx} cy={cy + 4 + dy} rx={r * 0.68} ry={r * 0.42} fill="#38bdf8" opacity="0.68" />
        {mode === 'heart' ? (
          <path d={`M ${cx} ${cy + 6} C ${cx - 8} ${cy} ${cx - 7} ${cy - 7} ${cx} ${cy - 2} C ${cx + 7} ${cy - 7} ${cx + 8} ${cy} ${cx} ${cy + 6} Z`} fill="#fb7185" />
        ) : mode === 'star' ? (
          <path d={`M ${cx} ${cy - 8} L ${cx + 2.5} ${cy - 2} L ${cx + 8.5} ${cy} L ${cx + 2.5} ${cy + 2.5} L ${cx} ${cy + 8.5} L ${cx - 2.5} ${cy + 2.5} L ${cx - 8.5} ${cy} L ${cx - 2.5} ${cy - 2} Z`} fill="#fde047" />
        ) : mode === 'shock' ? (
          <circle cx={cx} cy={cy} r="3.6" fill="#ffffff" />
        ) : (
          <>
            <circle cx={cx - 4.5} cy={cy - 4.5 + dy} r="4.2" fill="#ffffff" />
            <circle cx={cx + 4.5} cy={cy + 4.2 + dy} r="1.9" fill="#bae6fd" />
          </>
        )}
      </g>
      {mode === 'teary' ? <ellipse cx={cx} cy={cy + 10} rx="7.5" ry="3.2" fill="#bae6fd" opacity="0.9" /> : null}
    </g>
  )
}

function Mouth({ mode, openAmt }) {
  const open = clampNum(openAmt, 0, 1)
  if (open > 0.12) {
    const ry = 3.5 + open * 9.5
    return (
      <g>
        <ellipse cx="180" cy={205 + open * 2} rx={7.5 + open * 3.5} ry={ry} fill="#f43f5e" stroke="#881337" strokeWidth="2.2" />
        <ellipse cx="180" cy={205 + ry * 0.55} rx="5.5" ry={Math.max(1.5, ry * 0.35)} fill="#fda4af" />
      </g>
    )
  }
  if (mode === 'open_smile') {
    return (
      <g>
        <path d="M 167 200 Q 180 203 193 200 Q 191 215 180 216 Q 169 215 167 200 Z" fill="#f43f5e" stroke="#881337" strokeWidth="2.2" strokeLinejoin="round" />
        <ellipse cx="180" cy="212" rx="6.5" ry="2.8" fill="#fda4af" />
      </g>
    )
  }
  if (mode === 'cat') return <path d="M 166 203 Q 173 211 180 204 Q 187 211 194 203" fill="none" stroke="#0f1d45" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  if (mode === 'yum') return (
    <g>
      <path d="M 167 201 Q 180 208 193 201" fill="none" stroke="#0f1d45" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M 176 204 Q 183 218 189 204 Z" fill="#fb7185" stroke="#881337" strokeWidth="1.8" />
    </g>
  )
  if (mode === 'kiss') return <path d="M 175 199 Q 182 202 176 205 Q 182 208 175 211" fill="none" stroke="#e11d48" strokeWidth="2.8" strokeLinecap="round" />
  if (mode === 'o' || mode === 'yawn') return <ellipse cx="180" cy="206" rx={mode === 'yawn' ? 7.5 : 5.5} ry={mode === 'yawn' ? 9 : 6.5} fill="#fb7185" stroke="#881337" strokeWidth="2.2" />
  if (mode === 'pout' || mode === 'sad') return <path d="M 171 208 Q 180 201 189 208" fill="none" stroke="#0f1d45" strokeWidth="2.8" strokeLinecap="round" />
  if (mode === 'wavy') return <path d="M 169 206 Q 174 202 180 206 Q 186 210 191 205" fill="none" stroke="#0f1d45" strokeWidth="2.6" strokeLinecap="round" />
  if (mode === 'smirk') return <path d="M 170 204 Q 182 209 193 200" fill="none" stroke="#0f1d45" strokeWidth="2.8" strokeLinecap="round" />
  return <path d="M 169 202 Q 180 211 191 202" fill="none" stroke="#0f1d45" strokeWidth="2.8" strokeLinecap="round" />
}

function EmotionBadge({ badge }) {
  if (badge === 'heart') return <path d="M 278 106 C 268 96 268 82 278 88 C 288 82 288 96 278 106 Z" fill="#fb7185" />
  if (badge === 'stars') return <path d="M 282 82 L 285 92 L 295 95 L 285 98 L 282 108 L 279 98 L 269 95 L 279 92 Z" fill="#38bdf8" />
  if (badge === 'rice') return <g><circle cx="280" cy="96" r="10" fill="#fef3c7" stroke="#f59e0b" strokeWidth="2" /><ellipse cx="280" cy="95" rx="5" ry="3" fill="#ffffff" /></g>
  if (badge === 'zzz') return <text x="266" y="102" fill="#93c5fd" fontSize="18" fontWeight="800">Zzz</text>
  if (badge === 'think') return <g fill="#38bdf8" opacity="0.82"><circle cx="268" cy="116" r="3.5" /><circle cx="280" cy="102" r="5.5" /><circle cx="296" cy="86" r="8" /></g>
  if (badge === 'question') return <text x="274" y="106" fill="#60a5fa" fontSize="24" fontWeight="800">?</text>
  if (badge === 'anger') return <path d="M 270 90 Q 276 96 270 102 M 286 90 Q 280 96 286 102" fill="none" stroke="#fb7185" strokeWidth="3.2" strokeLinecap="round" />
  if (badge === 'sweat') return <path d="M 264 134 Q 271 148 264 152 Q 257 148 264 134 Z" fill="#38bdf8" />
  if (badge === 'tears') return <g stroke="#38bdf8" strokeWidth="3.5" strokeLinecap="round"><path d="M 136 194 L 134 210" /><path d="M 224 194 L 226 210" /></g>
  if (badge === 'note') return <text x="274" y="104" fill="#38bdf8" fontSize="22" fontWeight="700">♪</text>
  if (badge === 'spark') return <path d="M 278 86 L 288 98 M 292 84 L 296 96" stroke="#38bdf8" strokeWidth="3" strokeLinecap="round" />
  return <g fill="none" stroke="#38bdf8" strokeWidth="2" opacity="0.72"><circle cx="282" cy="102" r="5" /><circle cx="294" cy="86" r="3" /></g>
}

export function WhalePlushRig({ emotion = 'neutral', speaking = false, mouthOpen = 0, voiceState = 'idle', fedPulse = false }) {
  const spec = whalePlushSpec(emotion)
  const [blink, setBlink] = useState(false)

  useEffect(() => {
    if (prefersReducedMotion() || spec.eye === 'happy' || spec.eye === 'cool') {
      setBlink(false)
      return undefined
    }
    let alive = true
    let t1 = 0
    let t2 = 0
    const next = () => {
      t1 = unrefTimer(setTimeout(() => {
        if (!alive) return
        setBlink(true)
        t2 = unrefTimer(setTimeout(() => {
          if (!alive) return
          setBlink(false)
          next()
        }, 140))
      }, 3000 + Math.floor(Math.random() * 2600)))
    }
    next()
    return () => { alive = false; clearTimeout(t1); clearTimeout(t2) }
  }, [spec.eye])

  const liveMouth = mouthOpen > 0.05 ? mouthOpen : (speaking || voiceState === 'speaking' ? 0.52 : 0)
  const isListening = voiceState === 'listening' || voiceState === 'thinking'

  return (
    <svg className="fy-whale-svg" viewBox="0 0 360 285" role="img" aria-label={'大肥鱼 DeepSeek 蓝鲸精灵 · ' + spec.emotion} data-whale-plush="true" data-emotion={spec.emotion}>
      <defs>
        <radialGradient id="fy-wp-body" cx="38%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#7aa2ff" />
          <stop offset="42%" stopColor="#4d6bfe" />
          <stop offset="86%" stopColor="#2743b8" />
          <stop offset="100%" stopColor="#1b2f8a" />
        </radialGradient>
        <linearGradient id="fy-wp-belly" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#dceaff" />
        </linearGradient>
        <linearGradient id="fy-wp-tail" x1="0" y1="0" x2="1" y2="0.4">
          <stop offset="0%" stopColor="#3b5ef6" />
          <stop offset="72%" stopColor="#4d6bfe" />
          <stop offset="100%" stopColor="#38bdf8" />
        </linearGradient>
        <radialGradient id="fy-wp-blush" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fb7185" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#fb7185" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* 书桌柔和接地投影（纯 SVG 矢量，零 CPU drop-shadow 滤镜重绘） */}
      <ellipse cx="180" cy="268" rx="108" ry="12" fill="rgba(15, 35, 90, 0.16)" />

      {/* 声纹脉冲柔和光晕（仅说话/聆听态显示） */}
      {(speaking || isListening) ? (
        <ellipse
          cx="180" cy="172" rx="122" ry="96"
          fill="none"
          stroke={speaking ? '#34d399' : '#38bdf8'}
          strokeWidth="2"
          opacity="0.32"
        />
      ) : null}

      <g className="fy-whale-body-anim" style={{ transform: spec.puff !== 1 ? `scale(${spec.puff})` : undefined }}>
        {/* 蓬松双叶蓝鲸大尾 */}
        <g className="fy-whale-tail-anim">
          <path
            d="M 248 214 C 282 212 308 190 318 158 C 304 166 292 174 282 184 C 296 156 322 146 342 152 C 334 178 318 196 296 204 C 316 206 334 218 338 234 C 314 236 292 228 274 218 Z"
            fill="url(#fy-wp-tail)"
            stroke="#1e3a8a"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path d="M 304 166 Q 318 156 332 156" fill="none" stroke="#bae6fd" strokeWidth="2.5" strokeLinecap="round" opacity="0.75" />
        </g>

        {/* 标志性 DeepSeek 蓝鲸呆毛 */}
        <g className="fy-whale-ahoge-anim">
          <path
            d="M 178 82 C 174 52 198 34 218 44 C 202 48 192 60 190 82 Z"
            fill="#4d6bfe"
            stroke="#1e3a8a"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path d="M 184 72 C 185 55 196 44 208 44" fill="none" stroke="#93c5fd" strokeWidth="2.2" strokeLinecap="round" />
        </g>

        {/* 圆滚滚蓝鲸主体 */}
        <path
          d="M 74 214 C 66 132 108 76 180 76 C 252 76 294 132 286 214 C 282 246 248 264 180 264 C 112 264 78 246 74 214 Z"
          fill="url(#fy-wp-body)"
          stroke="#1e3a8a"
          strokeWidth="2.4"
        />

        {/* 顶部 3D 软光高光（设计师潮玩质感） */}
        <ellipse cx="144" cy="112" rx="34" ry="14" transform="rotate(-18 144 112)" fill="#ffffff" opacity="0.28" />
        <circle cx="116" cy="128" r="5" fill="#ffffff" opacity="0.32" />

        {/* 雪白圆肚肚与面部区域 */}
        <path
          d="M 96 204 C 98 156 128 130 180 130 C 232 130 262 156 264 204 C 265 242 234 260 180 260 C 126 260 95 242 96 204 Z"
          fill="url(#fy-wp-belly)"
        />
        {/* 蓝白交界额心小波浪刘海 */}
        <path d="M 134 136 Q 156 148 180 134 Q 204 148 226 136" fill="#4d6bfe" />

        {/* 腮红 */}
        <ellipse cx="122" cy="196" rx="18" ry="10" fill="url(#fy-wp-blush)" opacity={spec.blush} />
        <ellipse cx="238" cy="196" rx="18" ry="10" fill="url(#fy-wp-blush)" opacity={spec.blush} />

        {/* 双眼 / 酷炫全息墨镜 */}
        {spec.eye === 'cool' ? (
          <g>
            <rect x="116" y="162" width="54" height="28" rx="9" fill="#0f172a" stroke="#38bdf8" strokeWidth="2.4" />
            <rect x="190" y="162" width="54" height="28" rx="9" fill="#0f172a" stroke="#38bdf8" strokeWidth="2.4" />
            <path d="M 170 174 L 190 174" stroke="#38bdf8" strokeWidth="2.6" />
            <path d="M 124 170 L 138 170 M 198 170 L 212 170" stroke="#93c5fd" strokeWidth="2" strokeLinecap="round" />
          </g>
        ) : (
          <>
            <Eye side="l" mode={spec.eye} blink={blink} />
            <Eye side="r" mode={spec.eye} blink={blink} />
          </>
        )}

        {/* 眉毛 */}
        {spec.brow === 'angry' ? (
          <g stroke="#1e3a8a" strokeWidth="3.2" strokeLinecap="round">
            <path d="M 126 154 L 154 162" />
            <path d="M 234 154 L 206 162" />
          </g>
        ) : spec.brow === 'sad' ? (
          <g stroke="#1e3a8a" strokeWidth="2.8" strokeLinecap="round">
            <path d="M 126 160 Q 140 155 154 152" />
            <path d="M 234 160 Q 220 155 206 152" />
          </g>
        ) : spec.brow === 'high' ? (
          <g stroke="#1e3a8a" strokeWidth="2.8" strokeLinecap="round">
            <path d="M 128 150 Q 142 142 156 150" />
            <path d="M 204 150 Q 218 142 232 150" />
          </g>
        ) : null}

        {/* 实时声纹同步嘴巴 */}
        <Mouth mode={spec.mouth} openAmt={liveMouth} />

        {/* 两只伏在桌沿的圆润蓝鲸小鳍手 */}
        <ellipse cx="112" cy="252" rx="22" ry="13" transform="rotate(-12 112 252)" fill="#4d6bfe" stroke="#1e3a8a" strokeWidth="2.2" />
        <ellipse cx="248" cy="252" rx="22" ry="13" transform="rotate(12 248 252)" fill="#4d6bfe" stroke="#1e3a8a" strokeWidth="2.2" />
        <ellipse cx="107" cy="249" rx="7" ry="3.5" fill="#93c5fd" opacity="0.55" />
        <ellipse cx="253" cy="249" rx="7" ry="3.5" fill="#93c5fd" opacity="0.55" />

        {/* 情绪徽标 */}
        <EmotionBadge badge={spec.badge} />
      </g>

      {/* 桌角热腾腾的小白饭碗（大肥鱼独占锚点） */}
      <g transform="translate(36, 224)">
        {fedPulse ? (
          <g stroke="#93c5fd" strokeWidth="2" strokeLinecap="round" opacity="0.8">
            <path d="M 16 -4 Q 12 -14 18 -20" fill="none" />
            <path d="M 28 -6 Q 32 -16 26 -22" fill="none" />
          </g>
        ) : null}
        <ellipse cx="24" cy="14" rx="18" ry="10" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.4" />
        <path d="M 5 14 C 5 30 14 38 24 38 C 34 38 43 30 43 14 Z" fill="#3b5ef6" stroke="#1e3a8a" strokeWidth="2" />
        <path d="M 9 20 Q 24 26 39 20" fill="none" stroke="#93c5fd" strokeWidth="2" strokeLinecap="round" />
      </g>
    </svg>
  )
}
