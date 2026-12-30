// 情景预设引擎与可回滚快照管理（M3）：
// 4 套内置情景预设（focus / late_night / high_energy / social_proxy）+ 用户自定义预设 + 原子写盘回滚。
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { dataPath } from '../runtime/lib/paths.mjs'
import { maskSecrets } from './config-store.js'
import { computeConfigDiff, applyConfigPatch } from './config-diff.js'

const MAX_SNAPSHOTS = 20

/** 4 套内置情景预设（均默认保持外发安全保守，不静默切至 live）。 */
export const BUILTIN_PRESETS = Object.freeze([
  {
    id: 'focus',
    name: '专注免打扰',
    icon: '🎯',
    description: '静音主动弹窗、外发切审稿队列（staging）、降低自主巡检频率',
    builtin: true,
    patch: {
      guard: { mode: 'staging', dryRun: false },
      freedom: { enabled: false, wakeEveryMin: 180 },
      diary: { push: false },
      share: { enabled: false },
    },
  },
  {
    id: 'late_night',
    name: '深夜树洞',
    icon: '🌙',
    description: '放宽夜间作息窗口、调低语音响度、关闭社交平台主动外发',
    builtin: true,
    patch: {
      guard: { mode: 'staging', dryRun: false },
      night: { windows: [{ start: '22:00', end: '03:00', wakes: 2 }] },
      voice: { volume: 0.45 },
      share: { enabled: false },
    },
  },
  {
    id: 'high_energy',
    name: '高能冲浪',
    icon: '⚡',
    description: '放开 B 站/抖音巡检与分享配额，进入高活跃互动节奏（仍保留审稿保护）',
    builtin: true,
    patch: {
      guard: { mode: 'staging', dryRun: false },
      freedom: { enabled: true, wakeEveryMin: 45 },
      quota: { shareDaily: 6 },
      share: { enabled: true },
    },
  },
  {
    id: 'social_proxy',
    name: '社恐代回',
    icon: '🫧',
    description: 'QQ/微信切审稿模式，生成礼貌简短回复草稿供你一键放行',
    builtin: true,
    patch: {
      guard: { mode: 'staging', dryRun: false },
      qq: { replyStyle: 'brief-polite' },
      wechat: { replyStyle: 'brief-polite' },
      share: { enabled: false },
    },
  },
])

function readJson(file, fallback) {
  try {
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')
    return raw.trim() ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8')
    fs.renameSync(tmp, file)
  } catch (e) {
    try { fs.unlinkSync(tmp) } catch {}
    throw e
  }
}

/**
 * 创建情景预设与 Config Diff 管理器。
 * @param {object} opts
 * @param {object} opts.store         lib/config-store.js 实例（唯一原子写盘入口）
 * @param {string} [opts.customPath]
 * @param {string} [opts.snapshotsPath]
 */
export function createPresetManager({ store, customPath, snapshotsPath } = {}) {
  if (!store) throw new Error('createPresetManager 缺少 store')
  const customFile = customPath ?? dataPath('presets', 'custom.json')
  const snapFile = snapshotsPath ?? dataPath('presets', 'snapshots.json')

  function readCustomPresets() {
    const arr = readJson(customFile, [])
    return Array.isArray(arr) ? arr.filter((x) => x && typeof x === 'object' && x.id && x.patch) : []
  }

  function allPresets() {
    const custom = readCustomPresets().map((x) => ({ ...x, builtin: false }))
    return [...BUILTIN_PRESETS, ...custom]
  }

  function findPreset(id) {
    return allPresets().find((p) => p.id === String(id || '').trim()) || null
  }

  function readSnapshots() {
    const arr = readJson(snapFile, [])
    return Array.isArray(arr) ? arr : []
  }

  function saveSnapshot(beforeCfg, reason) {
    const list = readSnapshots()
    const id = `snap_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`
    list.unshift({
      id,
      at: Date.now(),
      reason: String(reason || 'preset'),
      // 快照文件落盘供回滚使用；对外接口返回时统一脱敏，不返回 config 原文
      config: JSON.parse(JSON.stringify(beforeCfg || {})),
    })
    writeJsonAtomic(snapFile, list.slice(0, MAX_SNAPSHOTS))
    return id
  }

  function detectActiveId(cfg) {
    for (const p of allPresets()) {
      const diff = computeConfigDiff(cfg, p.patch)
      if (diff.length === 0) return p.id
    }
    return null
  }

  function list() {
    const snap = store.readLenient()
    const cfg = snap.cfg || {}
    const presets = allPresets()
    const activeId = detectActiveId(cfg)
    const snapshots = readSnapshots().map((s) => ({ id: s.id, at: s.at, reason: s.reason }))
    return { ok: true, activeId, presets, snapshots }
  }

  function saveCustom({ id, name, description = '', icon = '✨', patch } = {}) {
    const cleanId = String(id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '')
    if (!cleanId) return { ok: false, code: 'E_BAD_REQUEST', error: '预设 id 不能为空且仅支持字母/数字/_/-' }
    if (BUILTIN_PRESETS.some((p) => p.id === cleanId)) {
      return { ok: false, code: 'E_CONFLICT', error: `内置预设 ${cleanId} 不可覆盖` }
    }
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      return { ok: false, code: 'E_BAD_REQUEST', error: 'patch 必须是对象' }
    }
    const preset = {
      id: cleanId,
      name: String(name || cleanId).trim().slice(0, 40),
      icon: String(icon || '✨').slice(0, 8),
      description: String(description || '').slice(0, 160),
      builtin: false,
      patch,
    }
    const custom = readCustomPresets().filter((x) => x.id !== cleanId)
    custom.push(preset)
    writeJsonAtomic(customFile, custom)
    return { ok: true, preset }
  }

  /** 预览变更（严格只读，不写盘）。 */
  function preview({ id, patch } = {}) {
    const preset = id ? findPreset(id) : null
    if (id && !preset) return { ok: false, code: 'E_NOT_FOUND', error: `未找到预设：${id}` }
    const targetPatch = preset ? preset.patch : patch
    if (!targetPatch || typeof targetPatch !== 'object' || Array.isArray(targetPatch)) {
      return { ok: false, code: 'E_BAD_REQUEST', error: '缺少预设 id 或合法 patch' }
    }
    const cfg = store.readLenient().cfg || {}
    const diff = computeConfigDiff(cfg, targetPatch)
    const highRiskCount = diff.filter((d) => d.risk === 'high').length
    return { ok: true, preset: preset ? { id: preset.id, name: preset.name, description: preset.description } : null, diff, highRiskCount }
  }

  /** 原子应用预设或自定义 patch，并在应用前自动保存可回滚快照。 */
  function apply({ id, patch, reason } = {}) {
    const preset = id ? findPreset(id) : null
    if (id && !preset) return { ok: false, code: 'E_NOT_FOUND', error: `未找到预设：${id}` }
    const targetPatch = preset ? preset.patch : patch
    if (!targetPatch || typeof targetPatch !== 'object' || Array.isArray(targetPatch)) {
      return { ok: false, code: 'E_BAD_REQUEST', error: '缺少预设 id 或合法 patch' }
    }
    let snapshotId = null
    let diff = []
    store.update((cfg) => {
      diff = computeConfigDiff(cfg, targetPatch)
      if (!diff.length) return false
      snapshotId = saveSnapshot(cfg, reason || (preset ? `preset:${preset.id}` : 'config-diff'))
      const prevToken = cfg?.esp32?.token
      const next = applyConfigPatch(cfg, targetPatch)
      if (typeof prevToken === 'string' && prevToken) {
        next.esp32 = { ...(next.esp32 || {}), token: prevToken }
      }
      return next
    })
    return {
      ok: true,
      appliedId: preset?.id || null,
      snapshotId,
      diff,
      highRiskCount: diff.filter((d) => d.risk === 'high').length,
      config: maskSecrets(store.readLenient().cfg),
    }
  }

  /** 按 snapshotId 一键回滚至应用前状态。 */
  function rollback(snapshotId) {
    const sid = String(snapshotId || '').trim()
    if (!sid) return { ok: false, code: 'E_BAD_REQUEST', error: '缺少 snapshotId' }
    const target = readSnapshots().find((s) => s.id === sid)
    if (!target) return { ok: false, code: 'E_NOT_FOUND', error: `未找到回滚快照：${sid}` }
    let diff = []
    store.update((cfg) => {
      const prevToken = cfg?.esp32?.token
      const restored = JSON.parse(JSON.stringify(target.config || {}))
      if (typeof prevToken === 'string' && prevToken) {
        restored.esp32 = { ...(restored.esp32 || {}), token: prevToken }
      }
      diff = computeConfigDiff(cfg, restored)
      return restored
    })
    return {
      ok: true,
      restoredSnapshotId: sid,
      diff,
      config: maskSecrets(store.readLenient().cfg),
    }
  }

  return { list, saveCustom, preview, apply, rollback }
}
