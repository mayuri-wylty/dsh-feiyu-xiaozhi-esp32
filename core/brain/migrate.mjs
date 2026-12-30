// brain/migrate —— 旧记忆单向搬进 L1（T3）：盘点 → 迁移 → 核对。
//
// 旧数据有三种放法（都是 tools/lib/memory.mjs 写的，本模块一律只读）：
//   · <data>/episodes.jsonl + episodes-YYYY-MM.jsonl      主文件（B站/抖音/早期 QQ）
//   · <data>/qq/episodes*.jsonl                           QQ 独立记忆空间
//   · <data>/wechat/<wxid>/episodes*.jsonl                Python 按联系人存
//   · <data>/wechat/episodes.jsonl                        Python share 混合流（可选，按 chatId 分流）
//
// 三条原则：
//   1. 旧文件一个字节都不改；迁移前后做 sha1 校验，写进报告（旧数据可回滚）；
//   2. 每行走 wire.normalizeLoose → wire.normalize；proc/msgId 与旧 backfill 保持兼容，
//      ep id 确定性 → 重复跑、和已有 backfill 结果并存都不翻倍；
//   3. 迁移量可能很大，直接 makeEpisode + rawlog.append + episode-store.append 落 L1，
//      不经过 inbox（否则一次迁移会把 inbox 塞爆）。
//
// 微信：保留 contact 标签（wire.normalize 在写入时打），主人名单只从 config.brain.ownerIds 读。
// per-contact 文件的 chatId 以目录名（safe(wxid)）为准；根目录混合流按 row.chatId 分流。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dataPath } from '../lib/paths.mjs'
import { config } from '../lib/config.mjs'
import { readJsonl, fileInfo, shortHash, listFiles } from './json.mjs'
import { epDir } from './paths.mjs'
import * as wire from './wire.mjs'
import * as visibility from './visibility.mjs'
import * as episode from './episode.mjs'
import * as store from './episode-store.mjs'
import * as rawlog from './rawlog.mjs'
import { bump } from './metrics.mjs'

const EP_RE = /^episodes(?:-\d{4}-\d{2})?\.jsonl$/i

/* ── 盘点：把"旧行"变成带来源信息的 entry ─────────────────────────── */

function rootsOf(roots) {
  const list = Array.isArray(roots) && roots.length ? roots : [dataPath('.')]
  return list.map((r) => path.resolve(String(r)))
}

/** 已知的四类旧文件；不递归别的目录（别把凭据/日志当记忆读）。 */
function filesUnder(root) {
  const out = []
  const seen = new Set()
  const add = (file, kind, wxid = '') => {
    const abs = path.resolve(file)
    if (seen.has(abs)) return
    if (!fileInfo(abs).exists) return
    seen.add(abs)
    out.push({ file: abs, kind, wxid })
  }
  for (const f of listFiles(root, EP_RE)) add(path.join(root, f), 'legacy')
  for (const f of listFiles(path.join(root, 'qq'), EP_RE)) add(path.join(root, 'qq', f), 'qq')
  for (const f of listFiles(path.join(root, 'wechat'), EP_RE)) add(path.join(root, 'wechat', f), 'wechat-root')
  let dirs = []
  try {
    dirs = fs.readdirSync(path.join(root, 'wechat'), { withFileTypes: true })
      .filter((e) => e.isDirectory()).map((e) => e.name).sort()
  } catch {}
  for (const wxid of dirs) {
    for (const f of listFiles(path.join(root, 'wechat', wxid), EP_RE)) {
      add(path.join(root, 'wechat', wxid, f), 'wechat-contact', wxid)
    }
  }
  return out
}

/** 读 JSONL 并数坏行（盘点要如实报告，readJsonl 会把坏行静默跳过）。 */
function readAll(file) {
  let raw = ''
  try { raw = fs.readFileSync(file, 'utf8') } catch { return { rows: [], bad: 0 } }
  if (raw.charCodeAt(0) === 0xFEFF) raw = raw.slice(1)
  const rows = []
  let bad = 0
  for (const line of raw.split('\n')) {
    const s = line.trim()
    if (!s) continue
    try {
      const r = JSON.parse(s)
      if (r && typeof r === 'object' && !Array.isArray(r)) rows.push(r)
      else bad++
    } catch { bad++ }
  }
  return { rows, bad }
}

const isWxPlatform = (p) => p === 'wechat' || p === 'wx'

/** 一行旧数据的逻辑身份：平台/会话以文件位置为准（per-contact 目录最权威）。 */
function entryOf(src, row) {
  let platform = String(row.platform || row.where?.platform || '').toLowerCase()
  if (!platform) {
    const inferred = wire.platformOf(row.chatId)
    platform = inferred !== 'misc' ? inferred : ''
  }
  if (src.kind === 'wechat-contact') platform = 'wechat'
  // 旧 backfill 对缺平台的行一律按 qq 处理（平台进 id，保持一致才能对得上老数据）
  if (!platform) platform = src.kind === 'wechat-root' ? 'wechat' : 'qq'
  let chatId = String(row.chatId ?? row.where?.chat ?? '')
  if (src.kind === 'wechat-contact') chatId = `wechat:${src.wxid}`
  else if (!chatId && isWxPlatform(platform) && row.wxid) chatId = `wechat:${row.wxid}`

  const ts = Number(row.ts ?? row.at ?? row.time) || 0
  const text = String(row.text ?? row.content ?? row.summary ?? row.gist ?? row.quote ?? '').trim()
  const role = String(row.role || 'user')
  const ok = Boolean(ts) && Boolean(text)
  return {
    file: src.file, kind: src.kind, wxid: src.wxid || '',
    row, platform, chatId, ts, text, role,
    isWechat: isWxPlatform(platform),
    ok,
    reason: !ts ? 'no-ts' : !text ? 'empty-text' : '',
  }
}

/** 逻辑重复键：Python 的 share 流和 per-contact 文件是同一句话写两遍（ts 可能差几毫秒）。 */
function sigOf(e) {
  return `${e.platform}|${e.chatId}|${e.role}|${e.text}|${Math.floor(e.ts / 5000)}`
}

/** 内部盘点：返回每个物理文件 + 去重后的逻辑行。 */
export function inventory({ roots } = {}) {
  const dirs = rootsOf(roots)
  const files = []
  const fileSeen = new Set()
  for (const root of dirs) {
    for (const f of filesUnder(root)) {
      if (fileSeen.has(f.file)) continue
      fileSeen.add(f.file)
      files.push(f)
    }
  }

  let bytes = 0, parsedRows = 0, badLines = 0
  const pending = []
  for (const f of files) {
    bytes += fileInfo(f.file).size
    const got = readAll(f.file)
    parsedRows += got.rows.length
    badLines += got.bad
    for (const row of got.rows) pending.push(entryOf(f, row))
  }

  // 先收 per-contact 的签名（权威副本），再从混合流里剔掉重复拷贝。
  const wxSeen = new Set()
  for (const e of pending) if (e.ok && e.kind === 'wechat-contact') wxSeen.add(sigOf(e))
  const entries = []
  let duplicates = 0, invalid = 0
  for (const e of pending) {
    if (!e.ok) { invalid++; entries.push(e); continue }
    if (e.isWechat && e.kind !== 'wechat-contact') {
      const sig = sigOf(e)
      if (wxSeen.has(sig)) { duplicates++; continue }
      wxSeen.add(sig)
    }
    entries.push(e)
  }
  const kept = entries.filter((e) => e.ok).length
  return { roots: dirs, files, entries, kept, parsedRows, badLines, duplicates, invalid, bytes }
}

/* ── 旧行 → normalizeLoose 的输入 ─────────────────────────────────── */

/** 群聊行的"昵称：正文"前缀拆回 name（旧 memory 把昵称拼进了正文）。 */
function splitGroupPrefix(text) {
  const m = /^([^\s：:]{1,12})[：:]\s*([\s\S]+)$/.exec(String(text || ''))
  return m ? { name: m[1], body: m[2] } : { name: '', body: String(text || '') }
}

/**
 * 旧行 → normalizeLoose 的 source（msgId 与旧 backfill 完全兼容：
 * `legacy:${ts}|${platform}|${chatId}|${role}|${text前80}` 的 16 位短哈希）。
 */
/**
 * 旧行指纹（与旧 backfill、wechat-tail 共用同一套规则）。
 * 同一行微信历史无论先 migrate 还是先 tail，都必须落到同一个 ep —— 否则历史会被导入两遍。
 */
export function legacyFingerprintOf({ ts = 0, platform = '', chatId = '', role = '', text = '' } = {}) {
  return shortHash(
    `${Number(ts) || 0}|${String(platform || '')}|${String(chatId || '')}|${String(role || '')}|${String(text || '').trim().slice(0, 80)}`,
    16,
  )
}

export function looseOf(e) {
  const row = e.row || {}
  // 哈希与旧 backfill 的指纹规则一致：平台用原始字段（缺省记空串），text 优先取旧字段。
  const hashText = String(row.text || row.summary || e.text).trim()
  const hashPlat = String(row.platform || '').toLowerCase() || (e.kind === 'wechat-contact' ? 'wechat' : '')
  const hashChat = e.kind === 'wechat-contact' ? e.chatId : String(row.chatId || '')
  const hash = legacyFingerprintOf({ ts: e.ts, platform: hashPlat, chatId: hashChat, role: row.role || '', text: hashText })
  const isGroup = row.isGroup === true || row.scope === 'group' || Boolean(row.where?.group)
  const g = isGroup ? splitGroupPrefix(e.text) : { name: '', body: e.text }
  return {
    ...row,
    platform: e.platform,
    chatId: e.chatId,
    userId: String(row.userId ?? row.who?.id ?? ''),
    role: e.role,
    text: g.body,
    isGroup,
    groupId: String(row.groupId ?? row.where?.group ?? ''),
    // 旧微信行永远不标 isOwner：主人对 A 说的话也只属于 A 的会话
    isOwner: e.isWechat ? false : (row.isOwner === true || row.who?.kind === 'owner'),
    name: String(row.name ?? g.name ?? row.who?.name ?? ''),
    msgId: `legacy:${hash}`,
    kind: String(row.kind || row.act || ''),
    at: e.ts,
    quote: String(row.quote || ''),
    // 旧行里若混进别的 ev，不能让它盖掉确定性 id（迁移必须可重放）
    ev: '',
  }
}

function ctxOf(cfg) {
  const b = cfg.brain || {}
  return {
    ownerIds: (Array.isArray(b.ownerIds) ? b.ownerIds : []).map(String).filter(Boolean),
    wechat: b.wechat?.mode === 'off' || b.wechat?.mode === false
      ? 'off'
      : 'audience',
  }
}

function normalizeEntry(e, { cfg, now, proc = 'backfill' }) {
  const ctx = ctxOf(cfg)
  const loose = wire.normalizeLoose(looseOf(e), { proc, now })
  const n = wire.normalize(loose, { ownerIds: ctx.ownerIds, wechat: ctx.wechat, now })
  if (!n.ok) return { ok: false, reason: n.reason }
  return {
    ok: true,
    ev: n.event,
    epId: episode.epIdOf(n.event),
    platform: n.event.where.platform,
    chat: n.event.where.chat,
  }
}

/* ── 迁移 ─────────────────────────────────────────────────────────── */

function sha1Of(file) {
  try { return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex') } catch { return '' }
}

function shaMap(files) {
  const map = new Map()
  for (const f of files) map.set(f, sha1Of(f))
  return map
}

/**
 * 迁移（默认 dryRun：只看不写）。
 * @param {{dryRun?:boolean, limit?:number, now?:number, roots?:string[]}} opts
 * @returns {object} 报告（含旧文件 sha1 前后对比）
 */
export function run({ dryRun = true, limit = 50000, now = Date.now(), roots } = {}) {
  const t0 = Date.now()
  const cfg = config()
  const inv = inventory({ roots })
  const before = shaMap(inv.files.map((f) => f.file))

  const report = {
    dryRun: Boolean(dryRun),
    at: now,
    roots: inv.roots,
    files: inv.files.length,
    parsedRows: inv.parsedRows,
    rows: inv.kept,
    duplicates: inv.duplicates,
    invalid: inv.invalid,
    badLines: inv.badLines,
    migrated: 0,
    skipped: 0,
    rejected: 0,
    rejectedWechat: 0,
    limitReached: false,
    byPlatform: {},
    oldFiles: [],
    oldFilesChanged: false,
    elapsedMs: 0,
  }

  // limit 只数"新落 L1"的行：已存在/坏行不计，否则 --limit 小 + 断点续跑会永远卡在同一批老行上
  const max = Math.max(1, Number(limit) || 50000)
  let written = 0
  for (const e of inv.entries) {
    if (written >= max) { report.limitReached = true; break }
    if (!e.ok) { report.rejected++; continue }
    const n = normalizeEntry(e, { cfg, now })
    if (!n.ok) {
      report.rejected++
      if (n.reason === 'wechat-isolated') report.rejectedWechat++
      continue
    }
    if (dryRun) {
      if (store.has(n.epId)) report.skipped++
      else {
        written++
        report.migrated++
        report.byPlatform[n.platform] = (report.byPlatform[n.platform] || 0) + 1
      }
      continue
    }
    if (store.has(n.epId)) { report.skipped++; continue }

    const ep = episode.makeEpisode(n.ev, { recentGists: [] })
    ep.meta = {
      ...(ep.meta || {}),
      backfill: true,
      legacyFile: path.basename(e.file),
      legacyKind: e.kind,
    }
    const rawId = rawlog.append(n.ev, ep)
    if (!rawId) { report.rejected++; continue }
    ep.rawId = rawId
    if (!store.append(ep)) { report.skipped++; continue }
    written++
    report.migrated++
    report.byPlatform[n.platform] = (report.byPlatform[n.platform] || 0) + 1
  }

  const after = shaMap(inv.files.map((f) => f.file))
  report.oldFiles = inv.files.map((f) => ({
    file: f.file,
    sha1: before.get(f.file) || '',
    bytes: fileInfo(f.file).size,
    unchanged: before.get(f.file) === after.get(f.file),
  }))
  report.oldFilesChanged = report.oldFiles.some((f) => !f.unchanged) || before.size !== after.size
  report.elapsedMs = Date.now() - t0
  if (!dryRun && report.migrated) bump('episodesImported', report.migrated)
  return report
}

/* ── 核对 ─────────────────────────────────────────────────────────── */

/**
 * 旧行 vs 新 L1：按 platform+chat 对比、缺失 id、重复 id、微信联系人隔离抽查。
 * @returns {{ok:boolean, old:object, brain:object, missing:object, duplicates:object,
 *            chats:Array, wechat:object}}
 */
export function verify({ now = Date.now(), roots } = {}) {
  const cfg = config()
  const inv = inventory({ roots })

  const expected = new Map()   // epId -> {platform, chat}
  let rejected = 0, rejectedWechat = 0
  for (const e of inv.entries) {
    if (!e.ok) continue
    const n = normalizeEntry(e, { cfg, now })
    if (!n.ok) {
      rejected++
      if (n.reason === 'wechat-isolated') rejectedWechat++
      continue
    }
    if (!expected.has(n.epId)) expected.set(n.epId, { platform: n.platform, chat: n.chat })
  }

  const all = store.all()
  const have = new Set(all.map((ep) => ep.id))
  const missing = [...expected.keys()].filter((id) => !have.has(id))

  const chatKey = (platform, chat) => `${platform || ''}|${chat || ''}`
  const splitKey = (k) => {
    const i = k.indexOf('|')
    return { platform: k.slice(0, i), chat: k.slice(i + 1) }
  }
  const inc = (map, k) => map.set(k, (map.get(k) || 0) + 1)

  const oldBy = new Map()
  for (const x of expected.values()) inc(oldBy, chatKey(x.platform, x.chat))
  const newBy = new Map()
  for (const ep of all) inc(newBy, chatKey(ep.where?.platform, ep.where?.chat))

  const keys = [...new Set([...oldBy.keys(), ...newBy.keys()])].sort()
  const chats = keys.map((k) => {
    const { platform, chat } = splitKey(k)
    const oldN = oldBy.get(k) || 0
    const newN = newBy.get(k) || 0
    return { platform, chat, old: oldN, new: newN, ok: newN >= oldN }
  })

  // 重复 id：store 读侧会按 id 去重，所以这里直接扫 ep 分片
  const counts = new Map()
  for (const f of listFiles(epDir(), /^\d{4}-\d{2}\.jsonl$/)) {
    for (const row of readJsonl(path.join(epDir(), f))) {
      if (!row?.id) continue
      counts.set(String(row.id), (counts.get(String(row.id)) || 0) + 1)
    }
  }
  const dups = [...counts].filter(([, n]) => n > 1)

  // 微信隔离抽查：每个联系人会话里的 ep 必须带自己的 chat token，且不带别人的
  // 平台可能是 wechat 或兼容写法 wx —— token 必须按实际平台算，不能硬编码 wechat。
  const wxChats = new Map()   // `${platform}|${chat}` -> {platform, chat}
  const addWxChat = (platform, chat) => {
    if (!chat) return
    wxChats.set(`${platform}|${chat}`, { platform, chat })
  }
  for (const e of inv.entries) {
    if (!e.ok) continue
    if (e.kind === 'wechat-contact') addWxChat('wechat', `wechat:${e.wxid}`)
    else if (e.isWechat) addWxChat(e.platform, e.chatId)
  }
  const tokenOf = new Map([...wxChats].map(([k, x]) => [k, visibility.chatToken(x.platform, x.chat)]))
  const wxRows = []
  for (const key of [...wxChats.keys()].sort()) {
    const { platform, chat } = wxChats.get(key)
    const eps = store.byChat(chat)
    const own = tokenOf.get(key)
    const others = [...tokenOf].filter(([k]) => k !== key).map(([, t]) => t)
    const bad = eps.filter((ep) => {
      const aud = Array.isArray(ep.vis?.aud) ? ep.vis.aud.map(String) : []
      return !aud.includes(own) || !aud.includes(visibility.OWNER)
    }).map((ep) => ep.id)
    const leaked = eps.filter((ep) => {
      const aud = Array.isArray(ep.vis?.aud) ? ep.vis.aud.map(String) : []
      return aud.some((t) => others.includes(t))
    }).map((ep) => ep.id)
    wxRows.push({ platform, chat, eps: eps.length, token: own, ok: bad.length === 0 && leaked.length === 0, bad, leaked })
  }
  const wechatOk = wxRows.every((r) => r.ok)

  return {
    ok: missing.length === 0 && dups.length === 0 && wechatOk,
    at: now,
    old: {
      rows: inv.kept,
      parsedRows: inv.parsedRows,
      invalid: inv.invalid,
      duplicates: inv.duplicates,
      byChat: Object.fromEntries(oldBy),
    },
    brain: {
      rows: all.length,
      byChat: Object.fromEntries(newBy),
    },
    expected: { ids: expected.size, rejected, rejectedWechat },
    missing: { count: missing.length, ids: missing.slice(0, 20) },
    duplicates: { count: dups.length, ids: dups.slice(0, 10).map(([id, n]) => ({ id, n })) },
    chats,
    wechat: { ok: wechatOk, contacts: wxRows },
  }
}

/** 盘点摘要（CLI / 面板用）。 */
export function scan({ roots } = {}) {
  const inv = inventory({ roots })
  const byPlatform = {}
  const byChat = {}
  for (const e of inv.entries) {
    if (!e.ok) continue
    byPlatform[e.platform] = (byPlatform[e.platform] || 0) + 1
    const key = e.chatId || `${e.platform}:`
    byChat[key] = (byChat[key] || 0) + 1
  }
  const wechatContacts = [...new Set(
    inv.entries.filter((e) => e.kind === 'wechat-contact').map((e) => e.wxid),
  )].sort()
  return {
    roots: inv.roots,
    files: inv.files.map((f) => f.file),
    rows: inv.kept,
    byPlatform,
    byChat,
    wechatContacts,
    bytes: inv.bytes,
    parsedRows: inv.parsedRows,
    duplicates: inv.duplicates,
    invalid: inv.invalid,
    badLines: inv.badLines,
  }
}

export { EP_RE as LEGACY_FILE_RE }
