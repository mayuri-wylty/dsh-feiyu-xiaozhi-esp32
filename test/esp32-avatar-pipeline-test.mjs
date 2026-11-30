// B3：ESP32 形象流水线（setup / render / encode / pack / status）纯逻辑测试。
//
// 覆盖：
//   1. encode 的 ffmpeg 参数拼装（lanczos / palettegen / paletteuse bayer / -loop 0）；
//   2. setup 的 vendor 哈希校验（假文件，不联网）；
//   3. status 的汇总（缓存 / 21 个 GIF / 每个字节数与合规 / 包与清单）；
//   4. runPipeline 的阶段顺序与失败即停；
//   5. pack 的合成底包全链路（GIF → assets.bin → manifest），不碰网络与浏览器。
//
// 真实端到端（浏览器 + ffmpeg + Cubism Core + 模型）默认不跑：
//   · 环境自检测试会 skip 并写明缺什么；
//   · 需要手动验证时设置 FEIYU_AVATAR_E2E=1 再跑本文件。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { buildEncodeArgs, resolveFfmpeg, toFfmpegPath } from '../tools/avatar/encode.mjs'
import { sha256Buffer, verifyVendorFile, loadVendorLock } from '../tools/avatar/setup.mjs'
import {
  PIPELINE_STAGES,
  pack,
  runPipeline,
  statusReport,
  syntheticStock,
} from '../tools/avatar/index.mjs'
import { planEmotions, findChromeBinary } from '../tools/avatar/render.mjs'
import { buildAssetsBin, parseAssetsBin } from '../tools/avatar/pack.mjs'
import { config } from '../tools/lib/config.mjs'
import { dataPath } from '../tools/lib/paths.mjs'

const TEMP_DIRS = []
function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  TEMP_DIRS.push(dir)
  return dir
}
test.after(() => {
  for (const dir of TEMP_DIRS) {
    try { fs.rmSync(dir, { recursive: true, force: true }) } catch { /* 清理失败不影响结论 */ }
  }
})

/** 造一个结构合法的 2 帧循环 GIF（只给 inspectGif/checkGif 解析，不追求像素正确）。 */
function animatedGif(width = 120, height = 120) {
  const header = Buffer.from('GIF89a', 'latin1')
  const lsd = Buffer.alloc(7)
  lsd.writeUInt16LE(width, 0)
  lsd.writeUInt16LE(height, 2)
  lsd[4] = 0x80 // 有全局颜色表，2 项
  const gct = Buffer.from([0x00, 0x00, 0x00, 0xff, 0xff, 0xff])
  const loop = Buffer.from([
    0x21, 0xff, 0x0b,
    ...Buffer.from('NETSCAPE2.0', 'latin1'),
    0x03, 0x01, 0x00, 0x00, 0x00,
  ])
  const gce = Buffer.from([0x21, 0xf9, 0x04, 0x04, 0x0a, 0x00, 0x00, 0x00])
  const descriptor = Buffer.alloc(10)
  descriptor[0] = 0x2c
  descriptor.writeUInt16LE(width, 5)
  descriptor.writeUInt16LE(height, 7)
  const lzw = Buffer.from([0x02, 0x02, 0x44, 0x01, 0x00])
  const frame = Buffer.concat([gce, descriptor, lzw])
  return Buffer.concat([header, lsd, gct, loop, frame, frame, Buffer.from([0x3b])])
}

/** 把假 vendor 文件写进缓存并返回锁定条目。 */
function fakeVendor(cacheDir, file, content) {
  fs.mkdirSync(cacheDir, { recursive: true })
  fs.writeFileSync(path.join(cacheDir, file), content)
  return { file, bytes: Buffer.byteLength(content), sha256: sha256Buffer(Buffer.from(content)) }
}

test('buildEncodeArgs：lanczos → palettegen → paletteuse bayer → -loop 0', () => {
  const args = buildEncodeArgs({
    framesPattern: 'C:\\tmp\\frames\\neutral\\frame-%04d.png',
    outFile: 'C:\\tmp\\gif\\neutral.gif',
    width: 120,
    height: 120,
    fps: 12,
    colors: 64,
  })
  assert.equal(args[0], '-hide_banner')
  assert.ok(args.includes('-framerate'))
  assert.equal(args[args.indexOf('-framerate') + 1], '12')
  assert.equal(args[args.indexOf('-i') + 1], 'C:/tmp/frames/neutral/frame-%04d.png')
  const filter = args[args.indexOf('-filter_complex') + 1]
  assert.match(filter, /scale=120:120:flags=lanczos/)
  assert.match(filter, /palettegen=max_colors=64/)
  assert.match(filter, /paletteuse=dither=bayer/)
  assert.match(filter, /split\[a\]\[b\]/)
  assert.equal(args[args.indexOf('-loop') + 1], '0')
  assert.equal(args[args.length - 1], 'C:/tmp/gif/neutral.gif')
  assert.equal(toFfmpegPath('D:\\a\\b.png'), 'D:/a/b.png')
})

test('resolveFfmpeg：显式路径 / avatar.ffmpeg / rvc.ffmpeg 的优先级与缺失时的行为', () => {
  const dir = tempDir('avatar-ffmpeg-')
  const fake = path.join(dir, 'ffmpeg.exe')
  fs.writeFileSync(fake, '')

  const hit = resolveFfmpeg({ avatar: { ffmpeg: fake } }, { probe: true, canRun: () => true })
  assert.equal(hit.found, true)
  assert.equal(hit.path, fake)
  assert.equal(hit.source, 'avatar.ffmpeg')

  const explicitFile = path.join(dir, 'ffmpeg-explicit.exe')
  fs.writeFileSync(explicitFile, '')
  const explicit = resolveFfmpeg({ avatar: { ffmpeg: fake } }, { explicit: explicitFile, probe: true, canRun: () => true })
  assert.equal(explicit.source, '--ffmpeg')
  assert.equal(explicit.path, explicitFile)

  const rvc = resolveFfmpeg({ rvc: { ffmpeg: fake } }, { probe: true, canRun: () => true })
  assert.equal(rvc.source, 'rvc.ffmpeg')

  const missing = resolveFfmpeg({}, { probe: true, canRun: () => false })
  assert.equal(missing.found, false)
  assert.ok(missing.candidates.some((line) => line.includes('PATH')))
  assert.ok(missing.candidates.some((line) => line.includes('avatar.cache')), '要尝试流水线缓存目录（avatar/cache/ffmpeg）')
})

test('verifyVendorFile：哈希正确 / 被篡改 / 文件缺失', () => {
  const cacheDir = tempDir('avatar-cache-')
  const vendor = fakeVendor(cacheDir, 'pixi.min.js', 'hello-pixi')
  assert.equal(verifyVendorFile(cacheDir, vendor).ok, true)

  // 同样长度、不同内容：确保走到 SHA-256 校验而不是大小校验
  fs.writeFileSync(path.join(cacheDir, 'pixi.min.js'), 'tamperedXX')
  const bad = verifyVendorFile(cacheDir, vendor)
  assert.equal(bad.ok, false)
  assert.equal(bad.present, true)
  assert.match(bad.reason, /SHA-256 不符/)

  const absent = verifyVendorFile(cacheDir, { file: 'nope.js', sha256: 'x' })
  assert.equal(absent.ok, false)
  assert.equal(absent.present, false)
  assert.match(absent.reason, /不存在/)
})

test('planEmotions：durationMs 取区间中点，帧数 = round(fps × 时长 / 1000)，--only 校验名字', () => {
  const mapping = {
    spec: { width: 120, height: 120, fps: 12, colors: 64, durationMs: [2000, 3000] },
    emotions: {
      neutral: { motion: 'Idle', expression: null, params: { ParamAngleX: 0 } },
      happy: { motion: '', expression: null, durationMs: 1500, fps: 10 },
    },
  }
  const all = planEmotions(mapping)
  assert.equal(all.length, 21)
  const neutral = all.find((item) => item.name === 'neutral')
  assert.equal(neutral.durationMs, 2500)
  assert.equal(neutral.frames, 30) // 12 × 2.5
  const happy = all.find((item) => item.name === 'happy')
  assert.equal(happy.durationMs, 1500)
  assert.equal(happy.frames, 15) // 10 × 1.5

  const only = planEmotions(mapping, { only: 'happy' })
  assert.equal(only.length, 1)
  assert.equal(only[0].name, 'happy')
  assert.throws(() => planEmotions(mapping, { only: 'not-an-emotion' }), /未知情绪/)
})

test('pack：合成底包 → assets bin + manifest，21 个 GIF 与关键条目都保留', async () => {
  const root = tempDir('avatar-pack-')
  const gifDir = path.join(root, 'gif')
  fs.mkdirSync(gifDir, { recursive: true })
  const names = planEmotions({ spec: { fps: 12, durationMs: [2000, 3000] }, emotions: {} }).map((item) => item.name)
  for (const name of names) fs.writeFileSync(path.join(gifDir, `${name}.gif`), animatedGif())

  const result = await pack({ root, stock: 'synthetic', log: () => {} })
  assert.equal(result.ok, true)
  assert.match(result.packId, /^assets-[0-9a-f]{16}$/)
  assert.equal(result.file, `${result.packId}.bin`)
  assert.ok(fs.existsSync(result.path))
  assert.ok(result.sizeBytes <= 4 * 1024 * 1024)
  assert.equal(result.missing.length, 0)
  assert.equal(result.manifest.emotions.length, 21)
  assert.equal(result.manifest.stockSource, 'synthetic')
  assert.equal(result.manifest.name, 'Hiyori 示例', 'manifest.name 应取映射文件的 name')
  assert.ok(result.manifest.warnings.some((w) => w.includes('禁止推送')))
  assert.ok(result.kept.some((name) => name.startsWith('srmodels')))

  const parsed = parseAssetsBin(fs.readFileSync(result.path))
  assert.equal(parsed.ok, true, parsed.reason)
  const byName = new Map(parsed.entries.map((entry) => [entry.name, entry]))
  assert.ok(byName.has('srmodels.bin'))
  assert.ok(byName.has('font_puhui_14_1.bin'))
  for (const name of names) {
    assert.ok(byName.has(`${name}.gif`), `包里应有 ${name}.gif`)
    assert.deepEqual(byName.get(`${name}.gif`).data, fs.readFileSync(path.join(gifDir, `${name}.gif`)))
  }

  const manifest = JSON.parse(fs.readFileSync(result.manifestPath, 'utf8'))
  assert.equal(manifest.version, 1)
  assert.equal(manifest.sha256, result.sha256)
  assert.deepEqual(manifest.spec, { width: 120, height: 120, fps: 12, colors: 64, maxBytesPerGif: 131072 })

  // 合成底包绝不能留成 dist/stock.bin：否则下一次不带参数的 pack 会把它当真实底包
  const distStock = path.join(root, 'dist', 'stock.bin')
  assert.ok(!fs.existsSync(distStock), '合成底包不得写进 dist/stock.bin')
  assert.ok(fs.existsSync(path.join(root, 'dist', 'stock.synthetic.bin')), '合成底包单独留存')
  await assert.rejects(() => pack({ root, log: () => {} }), /缺少底包/, '没有真实底包时必须报错，不能悄悄用合成底包')

  // 旧版本留下的合成 stock.bin：内容一致就拒绝
  fs.writeFileSync(distStock, fs.readFileSync(path.join(root, 'dist', 'stock.synthetic.bin')))
  await assert.rejects(() => pack({ root, log: () => {} }), /是合成底包/)
})

test('pack：底包 index.json 指向 *.png 时改写成 *.gif（真实底包场景）', async () => {
  const root = tempDir('avatar-pack-png-')
  const gifDir = path.join(root, 'gif')
  fs.mkdirSync(gifDir, { recursive: true })
  const names = planEmotions({ spec: { fps: 12, durationMs: [2000, 3000] }, emotions: {} }).map((item) => item.name)
  for (const name of names) fs.writeFileSync(path.join(gifDir, `${name}.gif`), animatedGif())

  const index = Buffer.from(JSON.stringify({
    version: 1,
    srmodels: 'srmodels.bin',
    text_font: 'font_noto_sans_common_16_4.bin',
    emoji_collection: names.map((name) => ({ name, file: `${name}.png` })),
  }))
  const stockFile = path.join(root, 'stock.bin')
  fs.writeFileSync(stockFile, buildAssetsBin([
    { name: 'index.json', data: index },
    { name: 'srmodels.bin', data: Buffer.from('real-srmodels') },
    { name: 'font_noto_sans_common_16_4.bin', data: Buffer.from('real-font') },
    ...names.map((name) => ({ name: `${name}.png`, data: Buffer.from(`PNG:${name}`) })),
  ]))

  const result = await pack({ root, stockFile, log: () => {} })
  const parsed = parseAssetsBin(fs.readFileSync(result.path))
  const byName = new Map(parsed.entries.map((entry) => [entry.name, entry]))
  const newIndex = JSON.parse(byName.get('index.json').data.toString('utf8'))
  assert.equal(newIndex.emoji_collection.length, 21)
  assert.ok(newIndex.emoji_collection.every((item) => item.file === `${item.name}.gif`), 'index.json 必须改指 .gif')
  assert.equal(newIndex.srmodels, 'srmodels.bin')
  assert.deepEqual(byName.get('srmodels.bin').data, Buffer.from('real-srmodels'), '唤醒词模型字节不变')
  assert.deepEqual(byName.get('font_noto_sans_common_16_4.bin').data, Buffer.from('real-font'), '字体字节不变')
  assert.equal(result.manifest.stockSource, 'file')
  assert.ok(!result.warnings.some((w) => w.includes('未改写')), 'index.json 已改写，不应再提示未改写')
})

test('statusReport：缓存齐全 / 21 个 GIF 合规 / 包与清单摘要', async () => {
  const root = tempDir('avatar-status-')
  const cacheDir = path.join(root, 'cache')
  const pixi = fakeVendor(cacheDir, 'pixi.min.js', 'fake-pixi')
  const live2d = fakeVendor(cacheDir, 'cubism4.min.js', 'fake-live2d')
  fs.writeFileSync(path.join(cacheDir, 'live2dcubismcore.min.js'), 'fake-core')
  fs.mkdirSync(path.join(cacheDir, 'models', 'Fake'), { recursive: true })
  fs.writeFileSync(path.join(cacheDir, 'models', 'Fake', 'Fake.model3.json'), '{"FileReferences":{"Moc":"Fake.moc3"}}')
  const lockFile = path.join(root, 'vendor.lock.json')
  fs.writeFileSync(
    lockFile,
    JSON.stringify({
      version: 1,
      vendors: {
        pixi: { name: 'pixi.js', version: '6.5.10', ...pixi },
        'pixi-live2d-display': { name: 'pixi-live2d-display', version: '0.4.0', ...live2d },
      },
      cubismCore: { file: 'live2dcubismcore.min.js' },
      model: { name: 'Fake', dir: 'models/Fake', entry: 'Fake.model3.json' },
    }),
  )

  const gifDir = path.join(root, 'gif')
  fs.mkdirSync(gifDir, { recursive: true })
  const names = planEmotions({ spec: { fps: 12, durationMs: [2000, 3000] }, emotions: {} }).map((item) => item.name)
  for (const name of names) fs.writeFileSync(path.join(gifDir, `${name}.gif`), animatedGif())

  // 真实底包：用合成底包重建一份内容不同的（校验和合法），避开合成底包识别
  const parsedStock = parseAssetsBin(syntheticStock())
  const stockBuffer = buildAssetsBin(parsedStock.entries.map((entry) => ({
    name: entry.name,
    data: Buffer.concat([entry.data, Buffer.from('real-stock')]),
    width: entry.width,
    height: entry.height,
  })))
  fs.mkdirSync(path.join(root, 'cache'), { recursive: true })
  fs.writeFileSync(path.join(root, 'cache', 'stock.bin'), stockBuffer)
  const packed = await pack({ root, log: () => {} })
  const report = statusReport({ root, lockFile, cfg: {} })
  assert.equal(report.ok, true)
  assert.equal(report.cache.complete, true)
  assert.equal(report.gifs.expected, 21)
  assert.equal(report.gifs.count, 21)
  assert.equal(report.gifs.valid, 21)
  assert.equal(report.gifs.totalBytes, names.length * animatedGif().length)
  for (const item of report.gifs.items) {
    assert.equal(item.present, true)
    assert.equal(item.valid, true, `${item.name}: ${item.issues.join('；')}`)
    assert.ok(item.bytes > 0)
  }
  assert.equal(report.pack.present, true)
  assert.equal(report.pack.ok, true)
  assert.equal(report.pack.manifest.packId, packed.packId)
  assert.equal(report.pack.manifest.emotions, 21)
  assert.equal(report.pack.manifest.stockSource, 'file')
  assert.equal(report.ready, true)
  assert.ok(fs.existsSync(path.join(root, 'dist', 'stock.bin')), '真实底包要留存 dist/stock.bin')
  assert.ok(!fs.existsSync(path.join(root, 'dist', 'stock.synthetic.bin')))

  // 换成合成底包：status 必须判为不可推送
  await pack({ root, stock: 'synthetic', log: () => {} })
  const syntheticReport = statusReport({ root, lockFile, cfg: {} })
  assert.equal(syntheticReport.pack.ok, false)
  assert.ok(syntheticReport.pack.issues.some((issue) => issue.includes('合成底包')))
  assert.equal(syntheticReport.ready, false)

  // 弄坏一个 GIF：status 必须点名且 ready=false
  fs.writeFileSync(path.join(gifDir, 'neutral.gif'), Buffer.from('not a gif'))
  const broken = statusReport({ root, lockFile, cfg: {} })
  const neutral = broken.gifs.items.find((item) => item.name === 'neutral')
  assert.equal(neutral.present, true)
  assert.equal(neutral.valid, false)
  assert.equal(broken.gifs.valid, 20)
  assert.equal(broken.ready, false)
})

test('syntheticStock：能被 parseAssetsBin 解析，且带 21 个表情 + 关键条目', () => {
  const buffer = syntheticStock()
  const parsed = parseAssetsBin(buffer)
  assert.equal(parsed.ok, true, parsed.reason)
  const names = parsed.entries.map((entry) => entry.name)
  for (const name of ['index.json', 'srmodels.bin', 'multinet_model.bin', 'font_puhui_14_1.bin']) {
    assert.ok(names.includes(name), `合成底包应包含 ${name}`)
  }
  assert.equal(names.filter((name) => name.endsWith('.gif')).length, 21)
})

test('runPipeline：按 setup → render → encode → pack 顺序执行，失败即停', async () => {
  const calls = []
  const deps = {
    setup: async () => { calls.push('setup'); return { ok: true } },
    render: async () => { calls.push('render'); return { ok: true } },
    encode: async () => { calls.push('encode'); return { ok: true } },
    pack: async () => { calls.push('pack'); return { ok: true } },
  }

  const result = await runPipeline({ stages: ['pack', 'encode', 'render', 'setup'], deps })
  assert.deepEqual(calls, PIPELINE_STAGES)
  assert.deepEqual(result.stages.map((stage) => stage.stage), PIPELINE_STAGES)
  assert.equal(result.ok, true)

  calls.length = 0
  const failing = {
    ...deps,
    render: async () => {
      calls.push('render')
      throw new Error('浏览器起不来')
    },
  }
  await assert.rejects(
    () => runPipeline({ stages: ['setup', 'render', 'encode'], deps: failing }),
    (err) => {
      assert.match(err.message, /阶段 render 失败/)
      assert.match(err.message, /浏览器起不来/)
      assert.equal(err.stage, 'render')
      return true
    },
  )
  assert.deepEqual(calls, ['setup', 'render'])

  await assert.rejects(() => runPipeline({ stages: ['setup', 'unknown'], deps }), /未知流水线阶段/)
})

// ── 真实环境自检：缺什么就 skip 并写明缺什么（不联网、不启动浏览器）────────────

function e2eMissing() {
  const missing = []
  const cacheDir = path.join(dataPath('avatar'), 'cache')
  try {
    const lock = loadVendorLock()
    for (const vendor of Object.values(lock.vendors)) {
      if (!verifyVendorFile(cacheDir, vendor).ok) missing.push(vendor.name || vendor.file)
    }
    if (!verifyVendorFile(cacheDir, { file: lock.cubismCore.file }).ok) missing.push('Cubism Core（需 setup --accept-live2d-license）')
    const modelEntry = path.join(cacheDir, lock.model.dir, lock.model.entry)
    if (!fs.existsSync(modelEntry)) missing.push(`示例模型 ${lock.model.name}`)
  } catch (err) {
    missing.push(`依赖锁定表（${err?.message ?? err}）`)
  }
  if (!findChromeBinary({ cfg: (() => { try { return config() } catch { return {} } })() })) {
    missing.push('Chrome / Edge（Chromium）')
  }
  try {
    const ffmpeg = resolveFfmpeg(config())
    if (!ffmpeg.found) missing.push('ffmpeg')
  } catch {
    missing.push('ffmpeg')
  }
  return missing
}

const E2E_MISSING = e2eMissing()

test('端到端环境自检（缺什么就跳什么）', { skip: E2E_MISSING.length ? `缺少：${E2E_MISSING.join('、')}` : false }, () => {
  assert.deepEqual(E2E_MISSING, [])
})

test(
  '真实 E2E：render（neutral）→ encode → pack',
  {
    skip:
      process.env.FEIYU_AVATAR_E2E !== '1'
        ? '需要显式设置 FEIYU_AVATAR_E2E=1（会启动浏览器并调用 ffmpeg）'
        : E2E_MISSING.length
          ? `缺少：${E2E_MISSING.join('、')}`
          : false,
    timeout: 15 * 60_000,
  },
  async () => {
    const { render } = await import('../tools/avatar/render.mjs')
    const { encode } = await import('../tools/avatar/encode.mjs')
    const rendered = await render({ only: 'neutral', log: () => {} })
    assert.equal(rendered.emotions.length, 1)
    assert.ok(rendered.emotions[0].frames >= 2)
    const encoded = await encode({ only: 'neutral', log: () => {} })
    assert.equal(encoded.gifs.length, 1)
    assert.equal(encoded.gifs[0].looped, true)
    const packed = await pack({ stock: 'synthetic', log: () => {} })
    assert.ok(packed.sizeBytes > 0)
  },
)
