// ESP32 形象包仓库（lib/esp32/avatar-store.js）测试
//
// 覆盖契约 §5.2 / §5.3 里宿主这一半：
//   ① 没产物 → packs:[] 且 ok:true（不是错误）
//   ② 清单合并：name / createdAt / spec 来自 manifest.json
//   ③ 坏包分得清：缺 srmodels、超 4 MB、格式坏 → ok:false 且错误可读
//   ④ 缺情绪只是 warning（固件会回退字形表情），不算坏包
//   ⑤ 清单坏了 → 对应的包置灰（ok:false），前端据此不可选
//   ⑥ resolvePack：非法 id / 不存在 / 合规 三态，对应 400 / 404 / 放行
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// ── 隔离：必须在 import 业务模块之前设置（paths.mjs 在导入时读取） ─────────────
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-esp32-avatar-store-'))
process.env.USERPROFILE = TMP
process.env.HOME = TMP
process.env.DSH_HOME = path.join(TMP, '.dsh')
process.env.FEIYU_CONFIG = path.join(TMP, 'feiyu.config.json')
process.env.FEIYU_DATA_DIR = path.join(TMP, '.feiyu-ai')
fs.mkdirSync(process.env.DSH_HOME, { recursive: true })
fs.mkdirSync(process.env.FEIYU_DATA_DIR, { recursive: true })
fs.writeFileSync(process.env.FEIYU_CONFIG, '{}')

const store = await import('../lib/esp32/avatar-store.js')
const { buildAssetsBin } = await import('../tools/avatar/pack.mjs')
const { FIRMWARE_EMOTIONS } = await import('../lib/esp32/contracts.js')

test.after(() => {
  try { fs.rmSync(TMP, { recursive: true, force: true }) } catch {}
})

const DIST = path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'dist')
const mkDist = () => fs.mkdirSync(DIST, { recursive: true })
const cleanDist = () => fs.rmSync(DIST, { recursive: true, force: true })

/** 一组合法条目：srmodels + 21 张表情 GIF（内容随便，只要格式对）。 */
function goodEntries({ emotions = FIRMWARE_EMOTIONS, srmodels = true } = {}) {
  const entries = []
  if (srmodels) entries.push({ name: 'srmodels.bin', data: Buffer.from('wake-word-model') })
  entries.push({ name: 'font_puhui_14_1.bin', data: Buffer.from('font') })
  for (const name of emotions) {
    entries.push({ name: `${name}.gif`, data: Buffer.from(`GIF89a:${name}`), width: 120, height: 120 })
  }
  return entries
}

function writePack(packId, entries) {
  mkDist()
  const buf = buildAssetsBin(entries)
  fs.writeFileSync(path.join(DIST, `${packId}.bin`), buf)
  return buf
}

const PACK_A = 'assets-0123456789abcdef'
const PACK_B = 'assets-fedcba9876543210'

// ① 没产物：ok:true + 空列表；ffmpeg 形状固定
{
  cleanDist()
  const out = store.listPacks()
  assert.equal(out.ok, true)
  assert.deepEqual(out.packs, [])
  assert.equal(typeof out.ffmpeg.found, 'boolean')
  assert.equal(typeof out.ffmpeg.path, 'string')
}

// ② 清单合并 + 按 createdAt 倒序
{
  cleanDist()
  writePack(PACK_A, goodEntries())
  writePack(PACK_B, goodEntries())
  // PACK_A 的 mtime 拨老一点：排序要按 createdAt（清单值优先，否则文件时间）倒序。
  fs.utimesSync(path.join(DIST, `${PACK_A}.bin`), 1_600_000_000, 1_600_000_000)
  fs.writeFileSync(path.join(DIST, 'manifest.json'), JSON.stringify({
    version: 1,
    packId: PACK_B,
    name: 'Hiyori 示例',
    file: `${PACK_B}.bin`,
    sizeBytes: 1234,
    createdAt: 1_731_400_000_000,
    spec: { width: 120, height: 120, fps: 12 },
    kept: ['srmodels', 'multinet_model'],
  }))
  const out = store.listPacks()
  assert.equal(out.packs.length, 2)
  assert.equal(out.packs[0].packId, PACK_B, '清单里的包排最前')
  const named = out.packs[0]
  assert.equal(named.name, 'Hiyori 示例')
  assert.equal(named.createdAt, 1_731_400_000_000)
  assert.equal(named.ok, true)
  assert.equal(named.emotions, 21)
  assert.deepEqual(named.missing, [])
  assert.deepEqual(named.spec, { width: 120, height: 120, fps: 12 })
  assert.ok(named.kept.includes('srmodels'))
  assert.ok(named.sizeBytes > 0)
  const other = out.packs.find((p) => p.packId === PACK_A)
  assert.equal(other.name, PACK_A, '没有清单条目时名字回退成 packId')
  // manifest.json 只记最近一包；没 sidecar 也没被它声明 = 来源不明，不能推
  assert.equal(other.ok, false)
  assert.ok(other.warnings.some((w) => w.includes('没有清单')))

  // 历史包靠同名 sidecar（assets-<sha16>.json）确认来源
  fs.writeFileSync(path.join(DIST, `${PACK_A}.json`), JSON.stringify({
    version: 1, packId: PACK_A, name: '旧包', file: `${PACK_A}.bin`, stockSource: 'file', createdAt: 1_700_000_000_000,
  }))
  const withSidecar = store.listPacks().packs.find((p) => p.packId === PACK_A)
  assert.equal(withSidecar.ok, true, 'sidecar 齐全的历史包应可推')
  assert.equal(withSidecar.name, '旧包')
  assert.equal(withSidecar.createdAt, 1_700_000_000_000)
}

// ③ 坏包：缺 srmodels / 超 4 MB / 格式坏
{
  cleanDist()
  writePack(PACK_A, goodEntries({ srmodels: false }))
  const noSrmodels = store.inspectPackFile(path.join(DIST, `${PACK_A}.bin`))
  assert.equal(noSrmodels.ok, false)
  assert.equal(noSrmodels.code, 'E_PACK_INVALID')
  assert.match(noSrmodels.error, /srmodels\.bin/)

  cleanDist()
  mkDist()
  const huge = Buffer.alloc(4 * 1024 * 1024 + 1)
  fs.writeFileSync(path.join(DIST, `${PACK_B}.bin`), huge)
  const tooBig = store.inspectPackFile(path.join(DIST, `${PACK_B}.bin`))
  assert.equal(tooBig.ok, false)
  assert.equal(tooBig.code, 'E_PACK_INVALID')
  assert.match(tooBig.error, /MB/)

  cleanDist()
  mkDist()
  fs.writeFileSync(path.join(DIST, `${PACK_A}.bin`), Buffer.from('not an assets bin at all'))
  const broken = store.inspectPackFile(path.join(DIST, `${PACK_A}.bin`))
  assert.equal(broken.ok, false)
  assert.equal(broken.code, 'E_PACK_INVALID')
  assert.match(broken.error, /格式/)
}

// ④ 缺情绪只是 warning
{
  cleanDist()
  const fewer = FIRMWARE_EMOTIONS.filter((e) => e !== 'sleepy' && e !== 'silly')
  writePack(PACK_A, goodEntries({ emotions: fewer }))
  fs.writeFileSync(path.join(DIST, `${PACK_A}.json`), JSON.stringify({
    version: 1, packId: PACK_A, name: '示例', file: `${PACK_A}.bin`, stockSource: 'file',
  }))
  const out = store.listPacks()
  const pack = out.packs.find((p) => p.packId === PACK_A)
  assert.equal(pack.ok, true, '缺情绪不影响可推送')
  assert.equal(pack.emotions, 19)
  assert.deepEqual(pack.missing.sort(), ['silly', 'sleepy'])
  assert.ok(pack.warnings.some((w) => w.includes('情绪')))
}

// ⑤ 清单坏了 → 被声明的包置灰
{
  cleanDist()
  writePack(PACK_A, goodEntries())
  fs.writeFileSync(path.join(DIST, 'manifest.json'), '{ 这不是 JSON')
  const out = store.listPacks()
  const pack = out.packs.find((p) => p.packId === PACK_A)
  // 清单坏了就不知道它声明了哪个包，为了不误推，一律置灰
  assert.equal(pack.ok, false)
  assert.ok(pack.warnings.some((w) => w.includes('manifest.json')))
}

// ⑤b 合成底包（--synthetic-stock）→ 置灰不可推：srmodels / 字体都是占位数据
{
  cleanDist()
  writePack(PACK_A, goodEntries())
  fs.writeFileSync(path.join(DIST, 'manifest.json'), JSON.stringify({
    version: 1, packId: PACK_A, name: '合成', file: `${PACK_A}.bin`, stockSource: 'synthetic',
  }))
  const pack = store.listPacks().packs[0]
  assert.equal(pack.ok, false, '合成底包不能可推')
  assert.ok(pack.warnings.some((w) => w.includes('合成底包')))
  assert.equal(store.resolvePack(PACK_A).code, 'E_PACK_INVALID')
}

// ⑥ resolvePack 三态
{
  cleanDist()
  assert.equal(store.resolvePack('../../etc/passwd').code, 'E_BAD_REQUEST')
  assert.equal(store.resolvePack('assets-xxx').code, 'E_BAD_REQUEST')
  assert.equal(store.resolvePack('').code, 'E_BAD_REQUEST')

  const missing = store.resolvePack(PACK_A)
  assert.equal(missing.ok, false)
  assert.equal(missing.code, 'E_PACK_MISSING')

  writePack(PACK_A, goodEntries())
  // 推送前必须有清单（sidecar 或 manifest.json），否则来源不明
  assert.equal(store.resolvePack(PACK_A).code, 'E_PACK_INVALID')
  fs.writeFileSync(path.join(DIST, `${PACK_A}.json`), JSON.stringify({
    version: 1, packId: PACK_A, name: '示例', file: `${PACK_A}.bin`, stockSource: 'file',
  }))
  const good = store.resolvePack(PACK_A)
  assert.equal(good.ok, true)
  assert.equal(good.name, '示例')
  assert.equal(good.packId, PACK_A)
  assert.equal(good.file, `${PACK_A}.bin`)
  assert.ok(good.sizeBytes > 0)
  assert.ok(fs.existsSync(good.path))

  cleanDist()
  writePack(PACK_B, goodEntries({ srmodels: false }))
  const bad = store.resolvePack(PACK_B)
  assert.equal(bad.ok, false)
  assert.equal(bad.code, 'E_PACK_INVALID')
}

// ⑦ 目录不存在也安全（cleanDist 之后）
{
  cleanDist()
  assert.deepEqual(store.listPacks().packs, [])
  assert.equal(store.resolvePack(PACK_A).code, 'E_PACK_MISSING')
  assert.equal(store.isPackId(PACK_A), true)
  assert.equal(store.isPackId('assets-0123456789ABCDEF'), false, '大写不算合法 id')
}

// ⑧ 打包后重新渲染/编码过 → 包过期，面板置灰（对比 manifest 里的每个 GIF 指纹）
{
  const crypto = await import('node:crypto')
  const GIF_DIR = path.join(process.env.FEIYU_DATA_DIR, 'avatar', 'gif')
  const sha = (s) => crypto.createHash('sha256').update(s).digest('hex')
  const writeGifs = (suffix) => {
    fs.mkdirSync(GIF_DIR, { recursive: true })
    for (const name of FIRMWARE_EMOTIONS) {
      fs.writeFileSync(path.join(GIF_DIR, `${name}.gif`), `GIF89a:${name}${suffix}`)
    }
  }
  const manifestWith = (suffix, extra = {}) => ({
    version: 1,
    packId: PACK_A,
    name: '过期测试',
    file: `${PACK_A}.bin`,
    stockSource: 'file',
    emotions: FIRMWARE_EMOTIONS.map((name) => ({ name, sha256: sha(`GIF89a:${name}${suffix}`) })),
    ...extra,
  })

  cleanDist()
  writePack(PACK_A, goodEntries())
  writeGifs('')
  fs.writeFileSync(path.join(DIST, `${PACK_A}.json`), JSON.stringify(manifestWith('')))
  const fresh = store.resolvePack(PACK_A)
  assert.equal(fresh.ok, true, '指纹一致时应放行')

  // 重编码了一个 GIF，但没重新 pack
  fs.writeFileSync(path.join(GIF_DIR, 'happy.gif'), 'GIF89a:happy-v2')
  const stale = store.resolvePack(PACK_A)
  assert.equal(stale.ok, false)
  assert.equal(stale.code, 'E_PACK_INVALID')
  assert.match(stale.error, /过期/)

  const listed = store.listPacks().packs.find((p) => p.packId === PACK_A)
  assert.equal(listed.ok, false)
  assert.ok(listed.warnings.some((w) => w.includes('过期')))

  // 旧清单没有 sha256：无法判断，不能误报过期
  fs.writeFileSync(path.join(DIST, `${PACK_A}.json`), JSON.stringify({
    version: 1, packId: PACK_A, name: '旧格式', file: `${PACK_A}.bin`, stockSource: 'file',
  }))
  assert.equal(store.resolvePack(PACK_A).ok, true)
  fs.rmSync(GIF_DIR, { recursive: true, force: true })
}

// ⑨ --shape 占位帧打的包 → 置灰（设备上只有色块）
{
  cleanDist()
  writePack(PACK_A, goodEntries())
  fs.writeFileSync(path.join(DIST, `${PACK_A}.json`), JSON.stringify({
    version: 1, packId: PACK_A, name: '占位', file: `${PACK_A}.bin`, stockSource: 'file', framesMode: 'shape',
  }))
  const pack = store.listPacks().packs.find((p) => p.packId === PACK_A)
  assert.equal(pack.ok, false)
  assert.ok(pack.warnings.some((w) => w.includes('色块')))
  const resolved = store.resolvePack(PACK_A)
  assert.equal(resolved.ok, false)
  assert.match(resolved.error, /色块/)
}
