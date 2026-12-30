// brain/backup —— 备份 / 导出 / 校验（T23）。
//
// 记忆是这台机器上唯一"删了就没了"的东西。备份必须满足：
//   · 整目录拷走（raw/ep/story/journal/index/sem/dream/alarm/self），锁文件除外；
//   · manifest 里带每个文件的 sha1，恢复后能逐个核对；
//   · 只读源目录，绝不移动/改写。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { BRAIN, rawDir } from './paths.mjs'
import { dataPath } from '../lib/paths.mjs'
import { dayKey } from './clock.mjs'
import * as store from './episode-store.mjs'
import * as facts from './facts.mjs'
import * as intents from './intents.mjs'

const SKIP = /(^|[\\/])\.dead([\\/]|$)|(^|[\\/])\.attempts\.json$|(^|[\\/])lock-[^\\/]*\.lock$|\.tmp$/

function sha1(file) {
  try { return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex') } catch { return '' }
}

function walk(dir, base = dir, out = []) {
  let ents = []
  try { ents = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
  for (const ent of ents) {
    const p = path.join(dir, ent.name)
    const rel = path.relative(base, p)
    if (SKIP.test(p)) continue
    if (ent.isDirectory()) walk(p, base, out)
    else {
      const info = (() => { try { return fs.statSync(p) } catch { return null } })()
      if (info) out.push({ rel: rel.split(path.sep).join('/'), size: info.size, file: p })
    }
  }
  return out
}

/**
 * 全量备份。默认写到 ~/.feiyu-ai/backups/brain-YYYYMMDD-HHMMSS/。
 * @returns {{ok:boolean, dir?:string, files?:number, bytes?:number, error?:string}}
 */
export function backup({ dest = '', now = Date.now() } = {}) {
  try {
    if (!fs.existsSync(BRAIN())) return { ok: false, error: 'brain 目录不存在（还没开始写记忆？）' }
    const root = dest ? path.resolve(dest) : dataPath('backups')
    const stamp = `${dayKey(now)}-${String(new Date(now).getHours()).padStart(2, '0')}${String(new Date(now).getMinutes()).padStart(2, '0')}${String(new Date(now).getSeconds()).padStart(2, '0')}`
    const dir = path.join(root, `brain-${stamp}`)
    fs.mkdirSync(dir, { recursive: true })
    const files = walk(BRAIN())
    for (const f of files) {
      const to = path.join(dir, f.rel.split('/').join(path.sep))
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.copyFileSync(f.file, to)
    }
    const manifest = {
      v: 1,
      createdAt: now,
      source: BRAIN(),
      files: files.length,
      bytes: files.reduce((n, f) => n + f.size, 0),
      hashes: Object.fromEntries(files.map((f) => [f.rel, sha1(f.file)])),
    }
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 1))
    return { ok: true, dir, files: manifest.files, bytes: manifest.bytes }
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) }
  }
}

/** 核对一份备份（文件齐不齐、sha1 对不对）。 */
export function verify({ dir = '' } = {}) {
  try {
    const root = path.resolve(String(dir || ''))
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'))
    const missing = []
    const mismatched = []
    let checked = 0
    for (const [rel, hash] of Object.entries(manifest.hashes || {})) {
      const file = path.join(root, rel.split('/').join(path.sep))
      if (!fs.existsSync(file)) { missing.push(rel); continue }
      if (hash && sha1(file) !== hash) mismatched.push(rel)
      checked++
    }
    return { ok: missing.length === 0 && mismatched.length === 0, checked, missing, mismatched, manifest }
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e), checked: 0, missing: [], mismatched: [] }
  }
}

/**
 * 导出成一份可读 JSONL（给人工复盘 / 迁移到别处）。
 * 每行带 kind：episode | fact | intent。
 */
export function exportAll({ out = '', now = Date.now() } = {}) {
  try {
    const file = out ? path.resolve(out) : dataPath('exports', `brain-${dayKey(now)}.jsonl`)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const lines = [JSON.stringify({ kind: 'header', v: 1, at: now, source: BRAIN() })]
    let n = 0
    for (const ep of store.all()) { lines.push(JSON.stringify({ kind: 'episode', row: ep })); n++ }
    for (const f of facts.all()) lines.push(JSON.stringify({ kind: 'fact', row: f }))
    for (const x of intents.all()) lines.push(JSON.stringify({ kind: 'intent', row: x }))
    fs.writeFileSync(file, lines.join('\n') + '\n')
    return { ok: true, file, episodes: n, lines: lines.length }
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) }
  }
}

/** 数据目录概况（doctor / CLI 用）。 */
export function stats() {
  const files = walk(BRAIN())
  return {
    files: files.length,
    bytes: files.reduce((n, f) => n + f.size, 0),
    rawDays: (() => { try { return fs.readdirSync(rawDir()).filter((f) => f.endsWith('.jsonl')).length } catch { return 0 } })(),
  }
}
