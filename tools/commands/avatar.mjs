// avatar —— ESP32 形象包流水线（PC 端把 Live2D 预渲染成 21 个循环 GIF，再打进 assets bin）。
//
//   node feiyu.mjs avatar setup [--accept-live2d-license] [--force]
//   node feiyu.mjs avatar render [--only <emotion>] [--shape]
//   node feiyu.mjs avatar encode [--only <emotion>] [--ffmpeg <路径>]
//   node feiyu.mjs avatar pack [--stock <assets.bin> | --synthetic-stock]
//   node feiyu.mjs avatar status [--mapping <json>]
//
// 所有子命令都支持 --json（只输出一个 JSON 对象，日志静默）。
// 许可红线：Cubism Core 与示例模型只进本机缓存（dataPath('avatar/cache')），绝不入库。
import { setup } from '../../core/avatar/setup.mjs'
import { render } from '../../core/avatar/render.mjs'
import { encode, fmtSeam } from '../../core/avatar/encode.mjs'
import { pack, statusReport } from '../../core/avatar/index.mjs'

const noop = () => {}

function has(argv, name) {
  return argv.includes(name)
}

function arg(argv, name, fallback) {
  const i = argv.indexOf(name)
  if (i < 0) return fallback
  const value = argv[i + 1]
  return value === undefined || value.startsWith('--') ? fallback : value
}

function numArg(argv, name) {
  const value = arg(argv, name)
  const num = Number(value)
  return Number.isFinite(num) ? num : undefined
}

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`)
}

function humanSetup(result) {
  console.log('[avatar setup] 缓存目录：' + result.cacheDir)
  for (const vendor of result.vendors) {
    console.log(`  ✓ ${vendor.name || vendor.key} ${vendor.version || ''}（${vendor.bytes} 字节，SHA-256 ${String(vendor.sha256).slice(0, 16)}…）`)
  }
  if (result.cubismCore.skipped) {
    console.log('  · Live2D Cubism Core：未下载（专有许可，需 --accept-live2d-license）')
  } else if (result.cubismCore.ok) {
    console.log(`  ✓ Live2D Cubism Core（${result.cubismCore.bytes} 字节，仅本机缓存，LICENSE-NOTICE.txt 已写入）`)
  }
  if (result.model?.ok) {
    console.log(`  ✓ 示例模型 ${result.model.cached ? '（已缓存）' : ''}：${result.model.dir}（${result.model.files?.length ?? 0} 个文件）`)
  }
  for (const warning of result.warnings || []) console.log('  ! ' + warning)
  console.log('[avatar setup] 完成')
}

function humanRender(result) {
  console.log(`[avatar render] 模式：${result.mode}，浏览器：${result.chrome}`)
  console.log(`[avatar render] 帧目录：${result.framesRoot}（${result.framesTotal} 帧，${result.bytesTotal} 字节）`)
  for (const emotion of result.emotions) {
    const motion = emotion.motion?.applied
      ? `动作 ${emotion.motion.group}${emotion.motion.fallback ? '（回退）' : ''}`
      : emotion.motion?.reason || '无动作'
    const expr = emotion.expression?.requested
      ? (emotion.expression.applied ? `表情 ${emotion.expression.requested}` : `表情未应用：${emotion.expression.reason}`)
      : '无表情'
    const frameNote = Number.isInteger(emotion.gifFrames) && Number.isInteger(emotion.leadFrames)
      ? `${String(emotion.frames).padStart(3)} 帧（GIF ${emotion.gifFrames} + 导入 ${emotion.leadFrames}）`
      : `${String(emotion.frames).padStart(3)} 帧`
    console.log(`  ${emotion.name.padEnd(12)} ${frameNote}  ${motion}  ${expr}`)
  }
}

function humanEncode(result) {
  console.log(`[avatar encode] ffmpeg：${result.ffmpeg.path}（${result.ffmpeg.source}）`)
  for (const gif of result.gifs) {
    const window = gif.window || {}
    const seam = window.trimmed ? `  接缝 ${fmtSeam(window)}` : ''
    console.log(`  ${gif.name.padEnd(12)} ${String(gif.bytes).padStart(7)} 字节  ${gif.frames} 帧  循环=${gif.looped}${seam}`)
  }
  console.log(`[avatar encode] 合计 ${result.totalBytes} 字节 → ${result.gifRoot}`)
}

function humanPack(result) {
  console.log(`[avatar pack] 包：${result.path}`)
  console.log(`  packId=${result.packId}  ${result.sizeBytes} 字节  sha256=${result.sha256.slice(0, 16)}…`)
  console.log(`  替换 ${result.replaced.length} 个条目（含 index.json），新增 ${result.added.length} 个，保留 ${result.kept.length} 个底包条目`)
  if (result.missing.length) console.log(`  缺 ${result.missing.length} 个 GIF：${result.missing.join(', ')}`)
  for (const warning of result.warnings || []) console.log('  ! ' + warning)
  if (result.stockSource?.type === 'synthetic') {
    console.log('  ⚠ 合成底包：只能验证流水线，禁止推送到真实设备！')
  }
}

export function humanStatus(report) {
  const cache = report.cache || {}
  console.log(`[avatar status] 缓存：${cache.complete ? '齐全' : '不齐全'}（${cache.dir || '?'}）`)
  // 锁定表缺失/损坏时 statusReport 只给 cache.error，vendors / cubismCore / model 都是空的，
  // 这里必须逐项兜底，否则 avatar status 会抛 TypeError 而不是告诉用户原因。
  if (cache.error) console.log(`  ✗ ${cache.error}`)
  for (const vendor of cache.vendors || []) {
    console.log(`  ${vendor.ok ? '✓' : '✗'} ${vendor.name || vendor.key}${vendor.version ? ' ' + vendor.version : ''}：${vendor.ok ? `${vendor.bytes} 字节` : vendor.reason}`)
  }
  if (cache.cubismCore) {
    console.log(`  ${cache.cubismCore.ok ? '✓' : '✗'} Cubism Core：${cache.cubismCore.ok ? `${cache.cubismCore.bytes} 字节（仅本机缓存）` : cache.cubismCore.reason}`)
  }
  if (cache.model) {
    console.log(`  ${cache.model.present ? '✓' : '✗'} 示例模型 ${cache.model.name}：${cache.model.entry}${cache.model.files ? `（${cache.model.files} 个文件）` : ''}`)
  }

  for (const warning of report.mappingWarnings || []) console.log('  ! ' + warning)

  const gifs = report.gifs
  console.log(`[avatar status] GIF：${gifs.count}/${gifs.expected} 个，合规 ${gifs.valid} 个，合计 ${gifs.totalBytes} 字节（${gifs.dir}）`)
  for (const item of gifs.items) {
    if (!item.present) {
      console.log(`  ✗ ${item.name.padEnd(12)} 缺失`)
      continue
    }
    console.log(`  ${item.valid ? '✓' : '✗'} ${item.name.padEnd(12)} ${String(item.bytes).padStart(7)} 字节  ${item.frames} 帧  ${item.valid ? '合规' : item.issues.join('；')}`)
  }

  const pack = report.pack
  if (!pack.present) {
    console.log('[avatar status] 形象包：没有 manifest.json')
  } else {
    const m = pack.manifest || {}
    console.log(
      `[avatar status] 形象包：${pack.ok ? '✓' : '✗'} ${m.file || '(未知文件)'}  ${m.sizeBytes ?? '?'} 字节  ` +
        `${m.emotions ?? 0} 个情绪${m.missing?.length ? `（缺 ${m.missing.length}）` : ''}  ` +
        `底包=${m.stockSource || '?'}  ${m.name || ''}`,
    )
    for (const issue of pack.issues) console.log('  ✗ ' + issue)
    for (const warning of pack.warnings || []) console.log('  ! ' + warning)
  }

  console.log(`[avatar status] ffmpeg：${report.ffmpeg.found ? `${report.ffmpeg.path}（${report.ffmpeg.source}）` : '未找到'}`)
  console.log(`[avatar status] 就绪：${report.ready ? '是（可推送）' : '否'}`)
}

export async function run(argv = []) {
  const sub = argv[0]
  const json = has(argv, '--json')
  const log = json ? noop : console.log
  const base = {
    mappingPath: arg(argv, '--mapping'),
    root: arg(argv, '--root'),
  }
  // undefined 不要覆盖各模块默认值
  for (const key of Object.keys(base)) if (base[key] === undefined) delete base[key]

  try {
    if (sub === 'setup') {
      const result = await setup({
        ...base,
        acceptLive2dLicense: has(argv, '--accept-live2d-license'),
        force: has(argv, '--force'),
        log,
      })
      if (json) printJson(result)
      else humanSetup(result)
      return
    }

    if (sub === 'render') {
      const result = await render({
        ...base,
        only: arg(argv, '--only'),
        shape: has(argv, '--shape'),
        chrome: arg(argv, '--chrome'),
        modelPath: arg(argv, '--model'),
        width: numArg(argv, '--width'),
        height: numArg(argv, '--height'),
        resolution: numArg(argv, '--resolution'),
        zoom: numArg(argv, '--zoom'),
        xOffset: numArg(argv, '--x-offset'),
        yOffset: numArg(argv, '--y-offset'),
        lead: numArg(argv, '--lead'),
        log,
      })
      if (json) printJson(result)
      else humanRender(result)
      return
    }

    if (sub === 'encode') {
      const result = await encode({
        ...base,
        only: arg(argv, '--only'),
        ffmpeg: arg(argv, '--ffmpeg'),
        width: numArg(argv, '--width'),
        height: numArg(argv, '--height'),
        colors: numArg(argv, '--colors'),
        log,
      })
      if (json) printJson(result)
      else humanEncode(result)
      return
    }

    if (sub === 'pack') {
      const stock = arg(argv, '--stock')
      const result = await pack({
        ...base,
        stockFile: stock && stock !== 'synthetic' ? stock : undefined,
        stock: has(argv, '--synthetic-stock') ? 'synthetic' : stock,
        name: arg(argv, '--name'),
        log,
      })
      if (json) printJson(result)
      else humanPack(result)
      return
    }

    if (sub === 'status') {
      const report = statusReport({
        ...base,
        ffmpeg: arg(argv, '--ffmpeg'),
      })
      if (json) printJson(report)
      else humanStatus(report)
      return
    }

    console.error('用法：node tools/feiyu.mjs avatar setup|render|encode|pack|status [--json]')
    console.error('  setup   [--accept-live2d-license] [--force]   拉 pixi / Cubism Core / 示例模型到本机缓存')
    console.error('  render  [--only <emotion>] [--shape] [--zoom <倍数>] [--x-offset <px>] [--y-offset <px>] [--lead <帧>]')
    console.error('                                                逐帧渲染 PNG（--shape 用几何图形验证链路；--lead 0 关掉接缝导入帧）')
    console.error('  encode  [--only <emotion>] [--ffmpeg <路径>]  PNG → 循环 GIF（ffmpeg）')
    console.error('  pack    [--stock <bin> | --synthetic-stock]  GIF → assets bin + manifest')
    console.error('  status  [--mapping <json>] [--ffmpeg <路径>]   缓存 / GIF / 包 / ffmpeg 一览')
    process.exitCode = 1
  } catch (err) {
    const message = String(err?.message ?? err)
    if (json) printJson({ ok: false, error: message, stage: err?.stage ?? null })
    else console.error(`✗ ${message}`)
    process.exitCode = 1
  }
}
