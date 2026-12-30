#!/usr/bin/env node
/**
 * V5 架构治本硬门禁（scripts/arch-lint.mjs · N51）
 *
 * 强制守护 6 项 V5 真实分层与防反弹棘轮：
 *   1) 零空气层：断言 runtime/ 目录不存在
 *   2) 严格单向 DAG：
 *      - core/ 严禁 import lib/、tools/、connectors/
 *      - lib/ 严禁 import tools/、connectors/
 *      - connectors/ 严禁 import core/、lib/、tools/
 *   3) 零同步阻塞：core/、lib/、connectors/、tools/commands/qq-server.mjs 严禁 spawnSync / execSync；lib/ 同步 FS <= 80
 *   4) 空 catch {} V5 新棘轮：总上限 360（实测 355 + 5，严格低于 V4 的 375），且 state-db.js / channels.js === 0
 *   5) 单文件红线：StagePage.jsx <= 250L，connectors/qq/index.mjs <= 350L，tools/commands/qq-server.mjs <= 80L，未豁免新文件 <= 500L
 *   6) 交付物与卫生红线：client.js < 450 KiB、零内联 data:image/webp;base64,、git ls-files < 600
 */
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const IMPORT_SPEC_RE = /(?:\bfrom\s+|\bimport\s*\(\s*|^[ \t]*import\s+)['"](\.[^'"]+)['"]/gm
const EMPTY_CATCH_RE = /\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g

function listCodeFiles(dir) {
  const base = path.join(ROOT, dir)
  if (!fs.existsSync(base)) return []
  const out = []
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name)
      if (ent.isDirectory()) walk(full)
      else if (/\.(js|mjs|cjs|jsx|ts|tsx)$/.test(ent.name)) {
        out.push(path.relative(ROOT, full).replace(/\\/g, '/'))
      }
    }
  }
  walk(base)
  return out
}

function scanDir(dir, forbiddenTargets = []) {
  const files = listCodeFiles(dir)
  let emptyCatch = 0
  let spawnSync = 0
  let execSyncCount = 0
  let syncFs = 0
  const over500 = []
  const badImports = []

  for (const rel of files) {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    const lines = text.split(/\r?\n/).length
    emptyCatch += (text.match(EMPTY_CATCH_RE) || []).length
    spawnSync += (text.match(/\bspawnSync\s*\(/g) || []).length
    execSyncCount += (text.match(/\bexecSync\s*\(/g) || []).length
    syncFs += (text.match(/\b(?:readFileSync|writeFileSync)\b/g) || []).length
    if (lines > 500) over500.push({ file: rel, lines })
    if (forbiddenTargets.length) {
      for (const m of text.matchAll(IMPORT_SPEC_RE)) {
        const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1]))
        if (forbiddenTargets.some((prefix) => resolved.startsWith(prefix))) {
          badImports.push(`${rel}->${resolved}`)
        }
      }
    }
  }
  return { count: files.length, emptyCatch, spawnSync, execSyncCount, syncFs, over500, badImports }
}

function countFileEmptyCatch(rel) {
  const text = fs.readFileSync(path.join(ROOT, rel), 'utf8')
  return (text.match(EMPTY_CATCH_RE) || []).length
}

// 存量超 500 行白名单（只减不增；任何不在表内的新文件超 500L 即拦停）
const GRANDFATHER_OVER_500 = new Set([
  'lib/esp32/gateway.js',
  'lib/esp32/session.js',
  'lib/esp32/host.js',
  'lib/index.js',
  'lib/routes/world.js',
  'lib/scheduler.js',
  'lib/esp32/tts/sovits-stream.js',
  'core/infra/host-llm-discovery.js',
  'src/client/lib/audio.js',
  'src/client/memory/MemoryPage.jsx',
  'src/client/settings/GeneralCards.jsx',
  'src/client/stage/useStageController.js',
])

const failures = []
const check = (cond, msg) => {
  if (!cond) failures.push(msg)
}

// 1. 零空气层
check(!fs.existsSync(path.join(ROOT, 'runtime')), 'runtime/ 目录必须保持物理删除')

// 扫描目录与单向依赖边界
const coreStat = scanDir('core', ['lib/', 'tools/', 'connectors/'])
const coreInfraStat = scanDir('core/infra')
const libStat = scanDir('lib', ['tools/', 'connectors/'])
const connectorsStat = scanDir('connectors', ['core/', 'lib/', 'tools/'])
const srcStat = scanDir('src')
const toolsStat = scanDir('tools')

// 2. 严格单向 DAG
check(coreStat.badImports.length === 0, `core/ 出现非法依赖：${coreStat.badImports.join(', ')}`)
check(libStat.badImports.length === 0, `lib/ 出现非法依赖：${libStat.badImports.join(', ')}`)
check(connectorsStat.badImports.length === 0, `connectors/ 出现非法依赖：${connectorsStat.badImports.join(', ')}`)

// 3. 零同步阻塞
check(coreStat.spawnSync === 0 && coreStat.execSyncCount === 0, `core/ 出现同步子进程：spawnSync=${coreStat.spawnSync}, execSync=${coreStat.execSyncCount}`)
check(libStat.spawnSync === 0 && libStat.execSyncCount === 0, `lib/ 出现同步子进程：spawnSync=${libStat.spawnSync}, execSync=${libStat.execSyncCount}`)
check(connectorsStat.spawnSync === 0 && connectorsStat.execSyncCount === 0, `connectors/ 出现同步子进程：spawnSync=${connectorsStat.spawnSync}, execSync=${connectorsStat.execSyncCount}`)
check(libStat.syncFs <= 80, `lib/ 同步 FS 反弹：${libStat.syncFs} > 80`)
const qqServerText = fs.readFileSync(path.join(ROOT, 'tools/commands/qq-server.mjs'), 'utf8')
check(!/\b(?:spawnSync|execSync)\s*\(/.test(qqServerText), 'tools/commands/qq-server.mjs 严禁调用 spawnSync/execSync')

// 4. 空 catch V5 新棘轮（实测 355 + 5 = 360，严格低于 V4 的 375）
const stateDbEmpty = countFileEmptyCatch('core/infra/state-db.js')
const channelsEmpty = countFileEmptyCatch('lib/channels.js')
check(stateDbEmpty === 0, `core/infra/state-db.js 空 catch 必须为 0：${stateDbEmpty}`)
check(channelsEmpty === 0, `lib/channels.js 空 catch 必须为 0：${channelsEmpty}`)
check(libStat.emptyCatch <= 90, `lib/ 空 catch 反弹：${libStat.emptyCatch} > 90`)
check(srcStat.emptyCatch <= 50, `src/ 空 catch 反弹：${srcStat.emptyCatch} > 50`)
const totalEmptyCatch = coreStat.emptyCatch + libStat.emptyCatch + srcStat.emptyCatch + toolsStat.emptyCatch + connectorsStat.emptyCatch
check(totalEmptyCatch <= 360, `全仓核心空 catch 反弹：${totalEmptyCatch} > 360`)

// 5. 单文件红线
const stageLines = fs.readFileSync(path.join(ROOT, 'src/client/stage/StagePage.jsx'), 'utf8').split(/\r?\n/).length
const qqConnLines = fs.readFileSync(path.join(ROOT, 'connectors/qq/index.mjs'), 'utf8').split(/\r?\n/).length
const qqSrvLines = qqServerText.split(/\r?\n/).length
check(stageLines <= 250, `StagePage.jsx 超出上限：${stageLines}L > 250L`)
check(qqConnLines <= 350, `connectors/qq/index.mjs 超出上限：${qqConnLines}L > 350L`)
check(qqSrvLines <= 80, `tools/commands/qq-server.mjs 超出上限：${qqSrvLines}L > 80L`)
for (const item of [...libStat.over500, ...srcStat.over500, ...connectorsStat.over500, ...coreInfraStat.over500]) {
  if (!GRANDFATHER_OVER_500.has(item.file)) {
    failures.push(`新增/未豁免文件超过 500 行红线：${item.file} (${item.lines}L)`)
  }
}

// 6. 交付物与仓库体量红线
const clientJsPath = path.join(ROOT, 'client.js')
const clientBytes = fs.statSync(clientJsPath).size
const clientText = fs.readFileSync(clientJsPath, 'utf8')
check(clientBytes < 450 * 1024, `client.js 超出 450 KiB 上限：${(clientBytes / 1024).toFixed(1)} KiB`)
check(!clientText.includes('data:image/webp;base64,'), 'client.js 出现内联 WebP base64')
const trackedCount = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean).length
check(trackedCount < 600, `Git 跟踪文件数反弹：${trackedCount} >= 600`)

if (failures.length) {
  console.error('✗ arch-lint (V5) 门禁失败：')
  for (const f of failures) console.error('  -', f)
  process.exit(1)
}

console.log(
  `✓ arch-lint (V5) 全部 6 项硬门禁通过 ` +
  `(emptyCatch=${totalEmptyCatch}/360 [core=${coreStat.emptyCatch},lib=${libStat.emptyCatch},src=${srcStat.emptyCatch},tools=${toolsStat.emptyCatch},conn=${connectorsStat.emptyCatch},stateDb=0,channels=0], ` +
  `DAG=0, StagePage=${stageLines}L, qqConn=${qqConnLines}L, qqSrv=${qqSrvLines}L, client=${(clientBytes / 1024).toFixed(1)}KiB, tracked=${trackedCount})`,
)
