#!/usr/bin/env node
/**
 * T81 架构防反弹静态棘轮门禁（scripts/arch-lint.mjs）
 *
 * 强制守护 Post-V3 Wave 4–8 全部清债成果（只降不升）：
 *   1) 空 catch {} 棘轮（lib/ <= 105，src/ <= 50，core/ 纳入总计 <= 375）
 *   2) 同步阻塞红线（lib/ & core/ & qq-server.mjs 严禁 spawnSync / execSync；lib/ 同步 FS <= 80）
 *   3) 架构边界与单文件红线（lib/ 零反向 import tools/；core/ 零反向 import lib/|tools/；StagePage.jsx <= 250L；新文件 <= 500L）
 *   4) 核心交付不变量（client.js < 450 KiB、零内联 data:image/webp;base64,、Git 跟踪文件 < 600）
 */
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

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

function scanDir(dir) {
  const files = listCodeFiles(dir)
  let emptyCatch = 0
  let spawnSync = 0
  let execSyncCount = 0
  let syncFs = 0
  const over500 = []
  const badToolsImports = []

  for (const rel of files) {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8')
    const lines = text.split(/\r?\n/).length
    emptyCatch += (text.match(/\bcatch\s*(?:\([^)]*\))?\s*\{\s*\}/g) || []).length
    spawnSync += (text.match(/\bspawnSync\s*\(/g) || []).length
    execSyncCount += (text.match(/\bexecSync\s*\(/g) || []).length
    syncFs += (text.match(/\b(?:readFileSync|writeFileSync)\b/g) || []).length
    if (lines > 500) over500.push({ file: rel, lines })
    if (dir === 'lib' && /(?:from\s+|import\s*\(\s*)['"]\.\.(?:\/\.\.)*\/tools\//.test(text)) {
      badToolsImports.push(rel)
    }
    if (dir === 'core') {
      const re = /(?:\bfrom\s+|\bimport\s*\(\s*)['"](\.[^'"]+)['"]/g
      for (const m of text.matchAll(re)) {
        const res = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1]))
        if (res.startsWith('lib/') || res.startsWith('tools/') || res.startsWith('connectors/')) {
          badToolsImports.push(`${rel}->${res}`)
        }
      }
    }
  }
  return { count: files.length, emptyCatch, spawnSync, execSyncCount, syncFs, over500, badToolsImports }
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

const libStat = scanDir('lib')
const srcStat = scanDir('src')
const coreStat = scanDir('core')
const toolsStat = scanDir('tools')

// 1. 空 catch 棘轮（只降不升）
check(libStat.emptyCatch <= 105, `lib/ 空 catch 反弹：${libStat.emptyCatch} > 105`)
check(srcStat.emptyCatch <= 50, `src/ 空 catch 反弹：${srcStat.emptyCatch} > 50`)
const totalEmptyCatch = libStat.emptyCatch + srcStat.emptyCatch + coreStat.emptyCatch + toolsStat.emptyCatch
check(totalEmptyCatch <= 375, `全仓核心空 catch 反弹：${totalEmptyCatch} > 375`)

// 2. 同步阻塞红线
check(libStat.spawnSync === 0 && libStat.execSyncCount === 0, `lib/ 出现同步子进程：spawnSync=${libStat.spawnSync}, execSync=${libStat.execSyncCount}`)
check(coreStat.spawnSync === 0 && coreStat.execSyncCount === 0, `core/ 出现同步子进程：spawnSync=${coreStat.spawnSync}, execSync=${coreStat.execSyncCount}`)
check(libStat.syncFs <= 80, `lib/ 同步 FS 反弹：${libStat.syncFs} > 80`)
const qqServerText = fs.readFileSync(path.join(ROOT, 'tools/commands/qq-server.mjs'), 'utf8')
check(!/\bspawnSync\s*\(/.test(qqServerText), 'tools/commands/qq-server.mjs 严禁调用 spawnSync(')

// 3. 架构边界与单文件红线
check(libStat.badToolsImports.length === 0, `lib/ 出现反向依赖 tools/：${libStat.badToolsImports.join(', ')}`)
check(coreStat.badToolsImports.length === 0, `core/ 出现反向依赖：${coreStat.badToolsImports.join(', ')}`)
const stageLines = fs.readFileSync(path.join(ROOT, 'src/client/stage/StagePage.jsx'), 'utf8').split(/\r?\n/).length
check(stageLines <= 250, `StagePage.jsx 超出编排壳上限：${stageLines}L > 250L`)
for (const item of [...libStat.over500, ...srcStat.over500]) {
  if (!GRANDFATHER_OVER_500.has(item.file)) {
    failures.push(`新增/未豁免文件超过 500 行红线：${item.file} (${item.lines}L)`)
  }
}

// 4. 交付物与仓库体量不变量
const clientJsPath = path.join(ROOT, 'client.js')
const clientBytes = fs.statSync(clientJsPath).size
const clientText = fs.readFileSync(clientJsPath, 'utf8')
check(clientBytes < 450 * 1024, `client.js 超出 450 KiB 上限：${(clientBytes / 1024).toFixed(1)} KiB`)
check(!clientText.includes('data:image/webp;base64,'), 'client.js 出现内联 WebP base64')
const trackedCount = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean).length
check(trackedCount < 600, `Git 跟踪文件数反弹：${trackedCount} >= 600`)

if (failures.length) {
  console.error('✗ arch-lint 门禁失败：')
  for (const f of failures) console.error('  -', f)
  process.exit(1)
}

console.log(
  `✓ arch-lint 全部 4 项棘轮通过 ` +
  `(emptyCatch=${totalEmptyCatch} [lib=${libStat.emptyCatch},src=${srcStat.emptyCatch}], ` +
  `lib->tools=0, StagePage=${stageLines}L, client=${(clientBytes / 1024).toFixed(1)}KiB, tracked=${trackedCount})`,
)
