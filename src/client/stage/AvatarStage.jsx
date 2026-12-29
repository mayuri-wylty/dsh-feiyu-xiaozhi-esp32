// 三轨无缝形象舞台（AvatarStage）
//   Track 1（默认）：大肥鱼 DeepSeek 拟人化蓝鲸女仆活体立绘（五元音真口型 + 自然眨眼 + 弹簧呆毛）
//   Track 2：2.5D 本地自定义立绘
//   Track 3：桌面 GPU 60fps Live2D
import { useEffect, useRef, useState } from '../lib/react.js'
import { API, api } from '../lib/api.js'
import { clampNum, unrefTimer } from '../lib/utils.js'
import { FeiyuMaidRig } from './WhalePlushRig.jsx'

function loadScriptOnce(src) {
  if (typeof document === 'undefined') return Promise.reject(new Error('no dom'))
  const existing = document.querySelector(`script[data-fy-src="${src}"]`)
  if (existing) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = src
    s.async = true
    s.setAttribute('data-fy-src', src)
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('加载失败：' + src))
    document.head.appendChild(s)
  })
}

function Live2DWebCanvas({ mouthOpen, viseme, emotion, onFallback }) {
  const canvasRef = useRef(null)
  const modelRef = useRef(null)

  useEffect(() => {
    let alive = true
    let app = null
    ;(async () => {
      try {
        const mf = await api('/avatar/live2d?manifest=1')
        if (!alive || !mf || !mf.ready || !mf.models?.length) {
          if (alive && onFallback) onFallback()
          return
        }
        await loadScriptOnce(API + '/avatar/live2d?file=' + encodeURIComponent(mf.cubismCore))
        await loadScriptOnce(API + '/avatar/live2d?file=' + encodeURIComponent(mf.pixi))
        await loadScriptOnce(API + '/avatar/live2d?file=' + encodeURIComponent(mf.live2dDisplay))
        if (!alive || !canvasRef.current || !window.PIXI?.live2d?.Live2DModel) {
          if (alive && onFallback) onFallback()
          return
        }
        app = new window.PIXI.Application({
          view: canvasRef.current,
          width: 360,
          height: 300,
          backgroundAlpha: 0,
          antialias: true,
        })
        const url = API + '/avatar/live2d?file=' + encodeURIComponent(mf.models[0].modelJson)
        const model = await window.PIXI.live2d.Live2DModel.from(url)
        if (!alive) { model.destroy(); return }
        const scale = Math.min(340 / model.width, 280 / model.height)
        model.scale.set(scale)
        model.x = (360 - model.width) / 2
        model.y = 300 - model.height + 16
        app.stage.addChild(model)
        modelRef.current = model
      } catch {
        if (alive && onFallback) onFallback()
      }
    })()
    return () => {
      alive = false
      modelRef.current = null
      try { app && app.destroy(false, { children: true }) } catch {}
    }
  }, [])

  useEffect(() => {
    try {
      const core = modelRef.current?.internalModel?.coreModel
      if (core && typeof core.setParameterValueById === 'function') {
        core.setParameterValueById('ParamMouthOpenY', clampNum(mouthOpen, 0, 1))
        const form = viseme === 'i' ? 0.8 : (viseme === 'u' || viseme === 'o' ? -0.6 : 0)
        core.setParameterValueById('ParamMouthForm', form)
      }
    } catch {}
  }, [mouthOpen, viseme, emotion])

  return <canvas ref={canvasRef} className="fy-live2d-canvas" width={360} height={300} />
}

export function AvatarStage({
  emotion = 'neutral',
  previewEmotion = '',
  mode = 'plush',
  portraits = [],
  live2dReady = false,
  speaking = false,
  mouthOpen = 0,
  viseme = 'rest',
  voiceState = 'idle',
  fedPulse = false,
  telemetry = null,
  swumAway = false,
  onPet,
  onPoke,
}) {
  const shown = previewEmotion || emotion
  const [combo, setCombo] = useState({ n: 0, at: 0 })
  const [wobble, setWobble] = useState(0)
  const [petting, setPetting] = useState(false)
  const [imgErr, setImgErr] = useState({})
  const [l2dFailed, setL2dFailed] = useState(false)
  const petRef = useRef({ down: false, lx: 0, ly: 0, travel: 0, moved: 0, combo: 0, at: 0 })
  const pokeRef = useRef({ n: 0, at: 0 })

  useEffect(() => {
    if (!combo.n) return undefined
    const t = unrefTimer(setTimeout(() => setCombo({ n: 0, at: 0 }), 2200))
    return () => clearTimeout(t)
  }, [combo.at])

  useEffect(() => {
    if (!wobble) return undefined
    const t = unrefTimer(setTimeout(() => setWobble(0), 460))
    return () => clearTimeout(t)
  }, [wobble])

  const portraitName = portraits.includes(shown) && !imgErr[shown]
    ? shown
    : (portraits.includes('base') && !imgErr.base ? 'base' : '')

  const activeTrack = mode === 'live2d' && live2dReady && !l2dFailed
    ? 'live2d'
    : (mode === 'portrait' && portraitName ? 'portrait' : 'plush')

  const onMove = (e) => {
    try {
      const el = e.currentTarget
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) return
      const nx = clampNum((e.clientX - r.left) / r.width - 0.5, -0.5, 0.5)
      const ny = clampNum((e.clientY - r.top) / r.height - 0.5, -0.5, 0.5)
      el.style.setProperty('--look-x', (nx * 9).toFixed(1) + 'px')
      el.style.setProperty('--look-y', (ny * 7).toFixed(1) + 'px')
    } catch {}
  }

  const onLeave = (e) => {
    try {
      e.currentTarget.style.setProperty('--look-x', '0px')
      e.currentTarget.style.setProperty('--look-y', '0px')
    } catch {}
  }

  const firePet = (e) => {
    const P = petRef.current
    const now = Date.now()
    if (now - P.at > 2200) P.combo = 0
    P.combo = Math.min(P.combo + 1, 9)
    P.at = now
    setCombo({ n: P.combo, at: now })
    if (onPet) onPet(P.combo, e)
  }

  const firePoke = (e) => {
    const K = pokeRef.current
    const now = Date.now()
    if (now - K.at > 2600) K.n = 0
    K.n = Math.min(K.n + 1, 6)
    K.at = now
    setWobble(now)
    if (onPoke) onPoke(K.n, e)
  }

  const isActive = speaking || voiceState === 'speaking' || petting || !!wobble || fedPulse || combo.n > 0

  return (
    <div
      className={
        'fy-performer-wrap'
        + (isActive ? ' is-active' : '')
        + (petting ? ' is-petting' : '')
        + (wobble ? ' is-wobble' : '')
        + (swumAway ? ' is-swum-away' : '')
      }
      data-avatar-track={activeTrack}
      data-emotion={shown}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
    >
      <div className="fy-performer-aura" aria-hidden="true" />
      {combo.n > 1 ? <div key={'combo-' + combo.n} className="fy-combo">摸头 ×{combo.n}</div> : null}

      {activeTrack === 'live2d' ? (
        <Live2DWebCanvas mouthOpen={mouthOpen} viseme={viseme} emotion={shown} onFallback={() => setL2dFailed(true)} />
      ) : activeTrack === 'portrait' ? (
        <img
          className="fy-portrait-img"
          src={API + '/avatar/emotion?name=' + encodeURIComponent(portraitName) + '&format=portrait'}
          alt={'大肥鱼 · ' + shown}
          onError={() => setImgErr((prev) => Object.assign({}, prev, { [portraitName]: true }))}
        />
      ) : (
        <FeiyuMaidRig
          emotion={shown}
          speaking={speaking}
          mouthOpen={mouthOpen}
          viseme={viseme}
          voiceState={voiceState}
          fedPulse={fedPulse}
          telemetry={telemetry}
          ahogeBounce={petting || combo.n > 0}
        />
      )}

      {/* 上半区揉搓摸头 */}
      <button
        type="button"
        className="fy-hit-head"
        aria-label="摸摸大肥鱼的头"
        onPointerDown={(e) => {
          petRef.current = { down: true, lx: e.clientX || 0, ly: e.clientY || 0, travel: 0, moved: 0, combo: petRef.current.combo, at: petRef.current.at }
          setPetting(true)
        }}
        onPointerMove={(e) => {
          const P = petRef.current
          if (!P.down) return
          const d = Math.hypot((e.clientX || 0) - P.lx, (e.clientY || 0) - P.ly)
          P.lx = e.clientX || 0; P.ly = e.clientY || 0; P.travel += d; P.moved += d
          if (P.travel >= 34) { P.travel = 0; firePet(e) }
        }}
        onPointerUp={(e) => {
          const P = petRef.current
          if (!P.down) return
          P.down = false; setPetting(false)
          if (P.moved < 8) firePet(e)
        }}
        onPointerCancel={() => { petRef.current.down = false; setPetting(false) }}
        onClick={(e) => { if (!e || e.detail === 0) firePet(e) }}
      />

      {/* 下半区戳脸互动 */}
      <button type="button" className="fy-hit-body" aria-label="戳一戳大肥鱼" onClick={firePoke} />
    </div>
  )
}
