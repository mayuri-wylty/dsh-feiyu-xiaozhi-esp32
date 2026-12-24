// 结构化 Config Diff 计算器与高风险变更标注器（M3）。
import { GUARD_MODES } from './config-store.js'

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v)
}

function deepEqual(a, b) {
  if (Object.is(a, b)) return true
  if (typeof a !== typeof b || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false
    return true
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a)
    const kb = Object.keys(b)
    if (ka.length !== kb.length) return false
    for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k) || !deepEqual(a[k], b[k])) return false
    return true
  }
  return false
}

/** 根据 JSON Path 与目标值判定风险等级。 */
export function classifyDiffRisk(dotPath, before, after) {
  if (dotPath === 'guard.mode' && after === 'live') {
    return { risk: 'high', reason: '外发总闸切换为实发模式（live），消息将直接对外发出' }
  }
  if (dotPath === 'guard.dryRun' && before !== false && after === false) {
    return { risk: 'high', reason: '关闭干跑模式（dryRun=false），外发限制放宽' }
  }
  if (dotPath === 'web.selfUpgrade' && after === true) {
    return { risk: 'high', reason: '开启自我升级权限（web.selfUpgrade=true）' }
  }
  if (dotPath === 'freedom.enabled' && after === true) {
    return { risk: 'high', reason: '开启完全自由自主调度（freedom.enabled=true）' }
  }
  if (dotPath.startsWith('platforms.') || dotPath.startsWith('quota.') || dotPath === 'night.windows' || (dotPath === 'share.enabled' && after === true)) {
    return { risk: 'medium', reason: '变更平台开关、配额或夜间作息策略' }
  }
  return { risk: 'low', reason: '' }
}

/**
 * 递归计算 patch 相对于 currentCfg 的结构化 Diff 列表（不修改任何对象）。
 * @returns {Array<{path:string, before:any, after:any, risk:'low'|'medium'|'high', reason:string}>}
 */
export function computeConfigDiff(currentCfg = {}, patch = {}, prefix = '') {
  const diffs = []
  if (!isPlainObject(patch)) return diffs
  for (const [k, after] of Object.entries(patch)) {
    const dotPath = prefix ? `${prefix}.${k}` : k
    const before = isPlainObject(currentCfg) ? currentCfg[k] : undefined
    if (isPlainObject(after)) {
      diffs.push(...computeConfigDiff(isPlainObject(before) ? before : {}, after, dotPath))
    } else if (!deepEqual(before, after)) {
      const { risk, reason } = classifyDiffRisk(dotPath, before, after)
      diffs.push({ path: dotPath, before: before === undefined ? null : before, after, risk, reason })
    }
  }
  return diffs
}

/** 深合并 patch 到目标配置副本（数组整体替换，对象递归合并），并自动同步 guard.mode ↔ guard.dryRun。 */
export function applyConfigPatch(baseCfg = {}, patch = {}) {
  const merge = (a, b) => {
    const out = isPlainObject(a) ? { ...a } : {}
    for (const [k, v] of Object.entries(b || {})) {
      out[k] = isPlainObject(v) ? merge(out[k], v) : (Array.isArray(v) ? JSON.parse(JSON.stringify(v)) : v)
    }
    return out
  }
  const next = merge(baseCfg, patch)
  if (isPlainObject(patch.guard)) {
    next.guard = isPlainObject(next.guard) ? next.guard : {}
    if (typeof patch.guard.mode === 'string' && GUARD_MODES.includes(patch.guard.mode)) {
      next.guard.mode = patch.guard.mode
      next.guard.dryRun = patch.guard.mode === 'dryRun'
    } else if (typeof patch.guard.dryRun === 'boolean' && patch.guard.mode === undefined) {
      next.guard.mode = patch.guard.dryRun ? 'dryRun' : 'live'
    }
    // 安全总闸切回「演练」时，若本次未显式改抖音静默开关，联动将抖音收为静默，杜绝“假总闸”
    if ((next.guard.mode === 'dryRun' || next.guard.dryRun === true) && patch.douyin?.watch?.silent === undefined) {
      next.douyin = merge(next.douyin, { watch: { silent: true } })
    }
  }
  return next
}
