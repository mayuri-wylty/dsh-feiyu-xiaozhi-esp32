// 形象渲染页 —— 逐帧驱动 Live2D，并把每帧 PNG POST 回本机静态服务。
//
// 关键点（与 pixi-live2d-display 0.4.0 的实现绑定，升级依赖前要重新确认）：
//   · Live2DModel 的 update(dt) 只累加 deltaTime / elapsedTime；
//     真正的 internalModel.update(dt, elapsedTime) 发生在 renderer 渲染时（_render）。
//   · 因此逐帧循环 = model.update(dtMs) → renderer.render(stage) → canvas.toBlob。
//   · 自动 ticker 必须停掉（autoUpdate:false + PIXI.Ticker.shared.stop() + app.stop()），
//     否则帧数/时长不可控。
//   · 参数覆盖挂在 internalModel 的 beforeModelUpdate 事件上：它在动作/表情/物理/姿态
//     全部更新之后、coreModel.update() 之前触发，此时写参数才会被这一帧采用。
//
// 页面参数（query string）：
//   mode=model|shape   model=模型地址  width/height=逻辑尺寸  resolution=超采样倍数
//   zoom=缩放  xOffset/yOffset=逻辑像素偏移  background=#rrggbb

(function () {
  'use strict'

  const params = new URLSearchParams(location.search)
  const MODE = params.get('mode') === 'shape' ? 'shape' : 'model'
  const WIDTH = Math.max(24, Number(params.get('width')) || 120)
  const HEIGHT = Math.max(24, Number(params.get('height')) || 120)
  const RESOLUTION = Math.max(1, Math.min(4, Number(params.get('resolution')) || 2))
  const ZOOM = Math.max(0.2, Math.min(4, Number(params.get('zoom')) || 1))
  const X_OFFSET = Number(params.get('xOffset')) || 0
  const Y_OFFSET = Number(params.get('yOffset')) || 0
  const BACKGROUND = params.get('background') || '#ffffff'
  const MODEL_URL = params.get('model') || '/model/Hiyori.model3.json'

  function parseColor(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex))
    if (!m) return 0xffffff
    return parseInt(m[1], 16)
  }

  let app = null
  let model = null
  let shape = null
  let modelInfo = null
  let currentParams = {}
  let injectedExpression = false

  /** 把当前情绪的参数覆盖写进 core model（在 beforeModelUpdate 里调用）。 */
  function applyParams() {
    if (!model || !Object.keys(currentParams).length) return
    const core = model.internalModel && model.internalModel.coreModel
    if (!core || typeof core.setParameterValueById !== 'function') return
    for (const id of Object.keys(currentParams)) {
      const value = Number(currentParams[id])
      if (!Number.isFinite(value)) continue
      try {
        core.setParameterValueById(id, value)
      } catch (err) {
        // 模型没有这个参数名时不要中断渲染，交给 console 方便排查映射文件。
        console.warn('[avatar-page] 参数写入失败：' + id + '（' + (err && err.message) + '）')
      }
    }
  }

  /** 创建 pixi 应用：固定逻辑尺寸 + resolution 超采样（canvas 实际像素 = 尺寸 × resolution）。 */
  function createApp() {
    app = new PIXI.Application({
      width: WIDTH,
      height: HEIGHT,
      resolution: RESOLUTION,
      antialias: true,
      backgroundAlpha: 1,
      backgroundColor: parseColor(BACKGROUND),
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
      autoStart: false,
    })
    // pixi v6 的 Application 可能仍共享 Ticker；手动停掉，帧只由我们驱动。
    try { app.stop() } catch (_) {}
    try { PIXI.Ticker.shared.stop() } catch (_) {}
    document.body.appendChild(app.view)
    return app
  }

  function motionDefinitions() {
    const manager = model && model.internalModel && model.internalModel.motionManager
    return manager && manager.definitions ? manager.definitions : {}
  }

  function expressionDefinitions() {
    const manager = model && model.internalModel && model.internalModel.motionManager
    const expr = manager && manager.expressionManager
    return (expr && expr.definitions) || []
  }

  /**
   * 启动动作；请求的组不存在时回退 Idle / 第一个组。
   * 给了 index 就固定用第 index 段，否则库里会随机抽（每次渲染结果都不一样）。
   */
  async function startMotion(name, index) {
    const groups = Object.keys(motionDefinitions())
    if (!name) return { requested: '', applied: false, group: null, fallback: false, reason: '映射未指定 motion' }
    if (!groups.length) return { requested: name, applied: false, group: null, fallback: false, reason: '模型没有动作组' }
    const group = groups.includes(name) ? name : (groups.includes('Idle') ? 'Idle' : groups[0])
    const hasIndex = Number.isInteger(index) && index >= 0
    try {
      const ok = hasIndex ? await model.motion(group, index) : await model.motion(group)
      return {
        requested: name,
        applied: !!ok,
        group,
        index: hasIndex ? index : null,
        fallback: group !== name,
        reason: ok ? '' : (hasIndex ? `组 "${group}" 没有第 ${index} 段动作` : `组 "${group}" 没有可用动作`),
      }
    } catch (err) {
      return { requested: name, applied: false, group, index: hasIndex ? index : null, fallback: group !== name, reason: String((err && err.message) || err) }
    }
  }

  /** 应用表情；模型没有表情定义时返回原因，不阻断渲染。 */
  async function applyExpression(name) {
    if (!name) return { requested: '', applied: false, reason: '映射未指定 expression' }
    const defs = expressionDefinitions()
    if (!defs.length) return { requested: name, applied: false, reason: '模型没有表情（expressions）' }
    const names = defs.map(function (d) { return d && (d.Name || d.name) }).filter(Boolean)
    if (names.length && !names.includes(name)) {
      return { requested: name, applied: false, reason: '模型没有表情 "' + name + '"' }
    }
    try {
      const ok = await model.expression(name)
      return { requested: name, applied: !!ok, reason: ok ? '' : '表情切换失败' }
    } catch (err) {
      return { requested: name, applied: false, reason: String((err && err.message) || err) }
    }
  }

  /** 停掉上一情绪的动作/表情（物理与呼吸继续，保证每帧仍有细微变化）。 */
  function resetEmotionState() {
    if (!model) return
    currentParams = {}
    const manager = model.internalModel && model.internalModel.motionManager
    try { manager && manager.stopAllMotions && manager.stopAllMotions() } catch (_) {}
    const expr = manager && manager.expressionManager
    try { expr && expr.resetExpression && expr.resetExpression() } catch (_) {}
  }

  /** 把一帧 PNG POST 给 render.mjs 的静态服务。 */
  async function postFrame(emotion, index) {
    const blob = await new Promise(function (resolve) {
      app.view.toBlob(function (b) { resolve(b) }, 'image/png')
    })
    if (!blob) throw new Error('canvas.toBlob 返回空（WebGL 上下文可能已丢失）')
    const url = '/frame?emotion=' + encodeURIComponent(emotion) + '&index=' + index
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'image/png' }, body: blob })
    if (!res.ok) throw new Error('帧写盘失败（HTTP ' + res.status + '）：' + (await res.text()).slice(0, 200))
  }

  /** 逐帧渲染：帧数由调用方算好（round(fps * durationMs / 1000)）。 */
  async function renderEmotion(options) {
    if (!app) throw new Error('渲染器尚未初始化')
    const opts = options || {}
    const emotion = String(opts.emotion || opts.name || 'neutral')
    const fps = Math.max(1, Number(opts.fps) || 12)
    const frames = Math.max(2, Math.floor(Number(opts.frames) || Math.round(fps * 2.5)))
    const dt = 1000 / fps
    const result = {
      ok: true,
      emotion,
      fps,
      frames,
      width: app.view.width,
      height: app.view.height,
      motion: { requested: '', applied: false, reason: 'shape 模式' },
      expression: { requested: '', applied: false, reason: 'shape 模式' },
      paramsApplied: 0,
    }

    if (MODE === 'shape') {
      shape = new PIXI.Graphics()
      shape.beginFill(0xff5a8a, 1).drawCircle(0, 0, Math.min(WIDTH, HEIGHT) * 0.28).endFill()
      shape.beginFill(0x3a7bfd, 1).drawRect(-WIDTH * 0.12, -HEIGHT * 0.12, WIDTH * 0.24, HEIGHT * 0.24).endFill()
      shape.x = WIDTH / 2
      shape.y = HEIGHT / 2
      app.stage.addChild(shape)
      for (let i = 1; i <= frames; i++) {
        const phase = (i - 1) / frames
        shape.rotation = phase * Math.PI * 2
        shape.scale.set(0.8 + 0.25 * Math.sin(phase * Math.PI * 2))
        app.renderer.render(app.stage)
        await postFrame(emotion, i)
      }
      app.stage.removeChild(shape)
      shape.destroy({ children: true })
      shape = null
      return result
    }

    if (!model) throw new Error('模型尚未加载')

    resetEmotionState()
    currentParams = Object.assign({}, opts.params || {})
    result.paramsApplied = Object.keys(currentParams).length
    if (!injectedExpression) {
      // beforeModelUpdate：动作/物理之后、coreModel.update() 之前，参数覆盖在这里生效。
      model.internalModel.on('beforeModelUpdate', applyParams)
      injectedExpression = true
    }

    result.motion = await startMotion(opts.motion, opts.motionIndex)
    result.expression = await applyExpression(opts.expression)
    if (opts.expression && !result.expression.applied) {
      console.warn('[avatar-page] 表情未应用：' + result.expression.reason)
    }
    if (opts.motion && !result.motion.applied) {
      console.warn('[avatar-page] 动作未应用：' + result.motion.reason)
    }

    for (let i = 1; i <= frames; i++) {
      // 只累加时间；internalModel.update 在 render 时执行（见文件头注释）。
      model.update(dt)
      app.renderer.render(app.stage)
      await postFrame(emotion, i)
    }
    return result
  }

  /** 模型加载：尺寸适配 + 关闭自动更新 + 记录可用的动作/表情组。 */
  async function initModel() {
    if (!window.PIXI || !PIXI.live2d || !PIXI.live2d.Live2DModel) {
      throw new Error('PIXI.live2d 未就绪：pixi-live2d-display 脚本加载失败')
    }
    if (typeof window.Live2DCubismCore === 'undefined') {
      throw new Error('Live2D Cubism Core 未加载：请先运行 avatar setup --accept-live2d-license')
    }
    createApp()
    model = await PIXI.live2d.Live2DModel.from(MODEL_URL, {
      autoUpdate: false,
      autoInteract: false,
      // 失败交给外层 catch，拿到中文原因
    })
    model.anchor.set(0.5, 0.5)
    app.stage.addChild(model)

    const internal = model.internalModel
    const ow = internal.originalWidth || internal.width || 1
    const oh = internal.originalHeight || internal.height || 1
    const fit = Math.min(WIDTH / ow, HEIGHT / oh) * ZOOM
    model.scale.set(fit)
    model.position.set(WIDTH / 2 + X_OFFSET, HEIGHT / 2 + Y_OFFSET)

    // elapsedTime 从 0 开始，动作时间轴只随我们喂的 dt 前进（不碰系统墙钟）。
    model.elapsedTime = 0
    model.deltaTime = 0

    const groups = Object.keys(motionDefinitions())
    const expressions = expressionDefinitions()
      .map(function (d) { return d && (d.Name || d.name) })
      .filter(Boolean)

    modelInfo = {
      mode: 'model',
      modelUrl: MODEL_URL,
      width: WIDTH,
      height: HEIGHT,
      resolution: RESOLUTION,
      canvasWidth: app.view.width,
      canvasHeight: app.view.height,
      originalWidth: ow,
      originalHeight: oh,
      scale: fit,
      motionGroups: groups,
      expressions: expressions,
    }

    // 先空跑一帧，确保 WebGL 纹理/上下文就绪，再交给 render.mjs 轮询。
    app.renderer.render(app.stage)
  }

  async function init() {
    if (MODE === 'shape') {
      createApp()
      modelInfo = {
        mode: 'shape',
        width: WIDTH,
        height: HEIGHT,
        resolution: RESOLUTION,
        canvasWidth: app.view.width,
        canvasHeight: app.view.height,
      }
    } else {
      await initModel()
    }
    window.__avatarInfo = modelInfo
    window.avatarRenderer = {
      info: modelInfo,
      renderEmotion,
      // 调试用：取当前画布一帧 dataURL（不写盘）
      snapshot: function () { return app ? app.view.toDataURL('image/png') : '' },
    }
    window.__avatarReady = true
  }

  init().catch(function (err) {
    window.__avatarError = String((err && err.message) || err)
  })
})()
