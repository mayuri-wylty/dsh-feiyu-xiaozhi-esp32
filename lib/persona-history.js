// 人格演化历史快照、红绿行级 Diff 与一键 Revert（M4）。
// 快照落盘于 ~/.feiyu-ai/brain/persona-history/（自动随 FEIYU_DATA_DIR 隔离）。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dataPath, homePath } from '../runtime/lib/paths.mjs'

const MAX_VERSIONS = 50

export function defaultPersonaHistoryDir() {
  return dataPath('brain', 'persona-history')
}

export function defaultPersonaFile() {
  return homePath('.feiyu-ai', 'persona.md')
}

function sha1Short(text) {
  return crypto.createHash('sha1').update(String(text || ''), 'utf8').digest('hex').slice(0, 12)
}

function readIndex(dir) {
  try {
    const raw = fs.readFileSync(path.join(dir, 'index.json'), 'utf8').replace(/^\uFEFF/, '')
    const arr = raw.trim() ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

function writeAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    fs.writeFileSync(tmp, content, 'utf8')
    fs.renameSync(tmp, file)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch {}
    throw e
  }
}

/** 记录一份 persona 快照（若内容与最新快照 hash 相同且未强制，返回最新快照）。 */
export function snapshotPersona({ text = '', author = 'user', note = '', force = false, historyDir } = {}) {
  const dir = historyDir ?? defaultPersonaHistoryDir()
  const body = String(text ?? '')
  const hash = sha1Short(body)
  const index = readIndex(dir)
  if (!force && index.length > 0 && index[0].hash === hash) {
    return { created: false, version: index[0] }
  }
  const at = Date.now()
  const id = `pv_${at.toString(36)}_${crypto.randomBytes(2).toString('hex')}`
  const version = {
    id,
    at,
    author: String(author || 'user').slice(0, 40),
    note: String(note || '').slice(0, 160),
    hash,
    bytes: Buffer.byteLength(body, 'utf8'),
    preview: body.split('\n').find((l) => l.trim())?.slice(0, 80) || '',
  }
  writeAtomic(path.join(dir, `${id}.md`), body)
  index.unshift(version)
  const kept = index.slice(0, MAX_VERSIONS)
  writeAtomic(path.join(dir, 'index.json'), JSON.stringify(kept, null, 2) + '\n')
  return { created: true, version }
}

/** 列出人格演化历史快照。 */
export function listPersonaHistory({ limit = 30, historyDir, personaFile } = {}) {
  const dir = historyDir ?? defaultPersonaHistoryDir()
  const pFile = personaFile ?? defaultPersonaFile()
  let currentText = ''
  try { currentText = fs.readFileSync(pFile, 'utf8') } catch {}
  const lim = Math.max(1, Math.min(100, Math.trunc(Number(limit) || 30)))
  const versions = readIndex(dir).slice(0, lim)
  return {
    ok: true,
    currentHash: sha1Short(currentText),
    currentBytes: Buffer.byteLength(currentText, 'utf8'),
    versions,
  }
}

/** 按版本 id 读取文本（'current' 读取当前 persona.md）。 */
export function readPersonaVersion(versionId, { historyDir, personaFile } = {}) {
  const dir = historyDir ?? defaultPersonaHistoryDir()
  const pFile = personaFile ?? defaultPersonaFile()
  const id = String(versionId || '').trim()
  if (!id || id === 'current') {
    try { return { ok: true, id: 'current', text: fs.readFileSync(pFile, 'utf8') } }
    catch { return { ok: true, id: 'current', text: '' } }
  }
  const clean = id.replace(/[^a-zA-Z0-9_-]/g, '')
  const target = path.join(dir, `${clean}.md`)
  try {
    return { ok: true, id: clean, text: fs.readFileSync(target, 'utf8') }
  } catch {
    return { ok: false, code: 'E_NOT_FOUND', error: `未找到人格版本：${id}` }
  }
}

/**
 * 行级红绿 Diff（基于经典 LCS，保留行号）。
 * @returns {{ lines: Array<{type:'same'|'add'|'del', text:string, oldLine:number|null, newLine:number|null}>, stats: {added:number, removed:number, unchanged:number} }}
 */
export function computeLineDiff(fromText = '', toText = '') {
  const a = String(fromText ?? '').replace(/\r\n/g, '\n').split('\n')
  const b = String(toText ?? '').replace(/\r\n/g, '\n').split('\n')
  if (a.length === 1 && a[0] === '') a.pop()
  if (b.length === 1 && b[0] === '') b.pop()

  const n = a.length
  const m = b.length
  // 限制矩阵维度防极端大文件占内存（最大 400 万格 ≈ 16MB）；超限时降级为 O(n+m) 首尾公共前缀/后缀线性 Diff
  const MAX_LCS_CELLS = 4_000_000
  if (n * m > MAX_LCS_CELLS) {
    let prefix = 0
    while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++
    let suffix = 0
    while (suffix < (n - prefix) && suffix < (m - prefix) && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++
    const lines = []
    for (let k = 0; k < prefix; k++) lines.push({ type: 'same', text: a[k], oldLine: k + 1, newLine: k + 1 })
    const delEnd = n - suffix
    const addEnd = m - suffix
    for (let k = prefix; k < delEnd; k++) lines.push({ type: 'del', text: a[k], oldLine: k + 1, newLine: null })
    for (let k = prefix; k < addEnd; k++) lines.push({ type: 'add', text: b[k], oldLine: null, newLine: k + 1 })
    for (let k = 0; k < suffix; k++) {
      const oi = delEnd + k
      const ni = addEnd + k
      lines.push({ type: 'same', text: a[oi], oldLine: oi + 1, newLine: ni + 1 })
    }
    return {
      lines,
      stats: { added: addEnd - prefix, removed: delEnd - prefix, unchanged: prefix + suffix },
      fallbackLinear: true,
    }
  }

  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }

  const lines = []
  let i = 0
  let j = 0
  let added = 0
  let removed = 0
  let unchanged = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      lines.push({ type: 'same', text: a[i], oldLine: i + 1, newLine: j + 1 })
      unchanged++
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      lines.push({ type: 'del', text: a[i], oldLine: i + 1, newLine: null })
      removed++
      i++
    } else {
      lines.push({ type: 'add', text: b[j], oldLine: null, newLine: j + 1 })
      added++
      j++
    }
  }
  while (i < n) {
    lines.push({ type: 'del', text: a[i], oldLine: i + 1, newLine: null })
    removed++
    i++
  }
  while (j < m) {
    lines.push({ type: 'add', text: b[j], oldLine: null, newLine: j + 1 })
    added++
    j++
  }
  return { lines, stats: { added, removed, unchanged } }
}

/** 对比两个版本（支持 from=某版本, to=current 或另一版本）。 */
export function diffPersona({ from, to = 'current', historyDir, personaFile } = {}) {
  const a = readPersonaVersion(from, { historyDir, personaFile })
  if (!a.ok) return a
  const b = readPersonaVersion(to, { historyDir, personaFile })
  if (!b.ok) return b
  const { lines, stats } = computeLineDiff(a.text, b.text)
  return { ok: true, from: a.id, to: b.id, lines, stats }
}

/** 一键回滚至指定版本，并落盘 revert 审计快照。 */
export function revertPersona({ versionId, historyDir, personaFile } = {}) {
  const dir = historyDir ?? defaultPersonaHistoryDir()
  const pFile = personaFile ?? defaultPersonaFile()
  const target = readPersonaVersion(versionId, { historyDir: dir, personaFile: pFile })
  if (!target.ok) return target
  if (target.id === 'current') {
    return { ok: false, code: 'E_BAD_REQUEST', error: '请指定历史 versionId，不能回滚到 current' }
  }
  writeAtomic(pFile, target.text)
  const snap = snapshotPersona({
    text: target.text,
    author: 'revert',
    note: `回滚至版本 ${target.id}`,
    force: true,
    historyDir: dir,
  })
  return {
    ok: true,
    restoredVersionId: target.id,
    newVersionId: snap.version.id,
    text: target.text,
  }
}
