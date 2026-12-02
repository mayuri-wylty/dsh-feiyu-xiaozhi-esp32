// 诊断注册表（T05）—— 面板「待处理」清单与一键修复的唯一数据源。
//
// 三条原则：
//   ① **不重新实现探测**。每个探针只是把已有结果翻译成统一条目形状：
//      config-store 的读结果、channels.status()、esp32Host.status()、落盘的体检报告、
//      配置里显式写出来的依赖路径。新增探测 = 新增一个 probes/*.js，不改这里。
//   ② **条目形状固定**：{id, source, severity, title, detail, checkedAt, stale, fix?}。
//      `stale` 表示这条来自**落盘产物**而不是当场探测（体检报告就是），面板要显示它的时间。
//   ③ **修复只认白名单，成不成由重探决定**。fix(id) → preconditions → apply →
//      **verify 重跑全部探针、看这个 id 还在不在**。apply() 返回什么都不算数。
//      这条是计划里写死的契约：否则「点了修复、弹了成功、问题还在」会变成常态。
import { configProbe } from './probes/config.js'
import { dataDirProbe } from './probes/datadir.js'
import { depsProbe } from './probes/deps.js'
import { channelsProbe } from './probes/channels.js'
import { esp32Probe } from './probes/esp32.js'
import { esp32NetworkProbe } from './probes/esp32-network.js'
import { firewallProbe } from './probes/firewall.js'
import { bilibiliProbe } from './probes/bilibili.js'
import { selftestProbe } from './probes/selftest.js'
import { createFixes } from './fixes.js'

/** 探针顺序 = 面板里的展示顺序（先阻断项，后提示项）。 */
export const DEFAULT_PROBES = [
  configProbe,
  dataDirProbe,
  channelsProbe,
  esp32Probe,
  esp32NetworkProbe,
  firewallProbe,
  bilibiliProbe,
  depsProbe,
  selftestProbe,
]

const SEVERITY_RANK = { blocker: 0, warn: 1, info: 2 }
const SEVERITIES = new Set(['blocker', 'warn', 'info'])

export const E_UNKNOWN_FIX = 'E_UNKNOWN_FIX'
export const E_MANUAL_FIX = 'E_MANUAL_FIX'
export const E_PRECONDITION = 'E_PRECONDITION'
export const E_APPLY_FAILED = 'E_APPLY_FAILED'

/**
 * @param {object} opts
 * @param {Array} [opts.probes]   默认 DEFAULT_PROBES（测试可注入假的）
 * @param {Record<string,object>} [opts.fixes] 默认按 ctx 现建
 * @param {object} opts.ctx       探针与修复共用的依赖（store / channels / esp32Host / …）
 * @param {() => number} [opts.now]
 */
export function createDoctor({ probes = DEFAULT_PROBES, fixes, ctx = {}, now = Date.now } = {}) {
  const fixesTable = fixes ?? createFixes(ctx)
  // 探针自带的修复说明（B站 cookie、体检……）：它们不在白名单表里，
  // 只用来告诉面板「这一步得人来做」。记下来，fix(id) 才能回 E_MANUAL_FIX
  // 而不是 E_UNKNOWN_FIX —— 否则面板上明明有按钮，一点却是「不在白名单里」。
  const declaredFixes = new Map()

  /** 把探针产出的原始条目补齐成固定形状；坏条目直接丢掉（宁可少报，不可崩面板）。 */
  function normalize(raw, probe, checkedAt) {
    if (!raw || typeof raw !== 'object') return null
    const id = String(raw.id ?? '').trim()
    if (!id) return null
    const severity = SEVERITIES.has(raw.severity) ? raw.severity : 'warn'
    const entry = {
      id,
      source: String(raw.source ?? probe.id ?? 'doctor'),
      severity,
      title: String(raw.title ?? id),
      detail: String(raw.detail ?? ''),
      checkedAt,
      // 落盘产物（体检报告）必须标 stale；当场探测的一律 false
      stale: raw.stale === true,
    }
    if (raw.platform) entry.platform = String(raw.platform)
    // 修复入口：白名单优先（它有 apply），探针自带的（只有说明）兜底
    const fix = fixesTable[id] ?? raw.fix
    if (fix) {
      entry.fix = {
        kind: fix.kind === 'auto' || fix.kind === 'elevated' ? fix.kind : 'manual',
        label: String(fix.label ?? '处理'),
        why: String(fix.why ?? ''),
      }
      if (fix.pendingNote) entry.fix.pendingNote = String(fix.pendingNote)
      // 探针自己声明的、不在白名单里的入口 → 记成 manual，供 fix() 如实回答
      if (!fixesTable[id] && raw.fix) {
        declaredFixes.set(id, { kind: 'manual', label: entry.fix.label, why: entry.fix.why })
      }
    }
    return entry
  }

  /**
   * 跑全部探针。单个探针抛错不拖垮其它探针 —— 它自己变成一条 warn 条目，
   * 这样「医生本身坏了」也是看得见的，而不是空清单（空清单看起来像"一切正常"）。
   */
  async function snapshot() {
    const checkedAt = now()
    const entries = []
    const errors = []
    for (const probe of probes) {
      let rows
      try {
        rows = await probe.run(ctx)
      } catch (e) {
        const text = String(e?.message ?? e).slice(0, 300)
        errors.push({ probe: probe.id, error: text })
        rows = [{
          id: `doctor.probe.${probe.id}`,
          source: probe.id,
          severity: 'warn',
          title: `诊断项「${probe.id}」执行失败`,
          detail: text,
        }]
      }
      for (const raw of Array.isArray(rows) ? rows : []) {
        const entry = normalize(raw, probe, checkedAt)
        if (entry) entries.push(entry)
      }
    }
    // 稳定排序：severity 优先，同级别保持探针声明顺序
    entries.sort((a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9))
    return {
      ok: entries.every((e) => e.severity !== 'blocker'),
      checkedAt,
      counts: {
        blocker: entries.filter((e) => e.severity === 'blocker').length,
        warn: entries.filter((e) => e.severity === 'warn').length,
        info: entries.filter((e) => e.severity === 'info').length,
      },
      entries,
      ...(errors.length ? { probeErrors: errors } : {}),
    }
  }

  /**
   * 执行一次修复，然后**重跑全部探针**验证。
   *
   * 返回的 `verified` 只看「这个 id 还在不在」，不看 apply() 说了什么：
   *   verified:true  → 条目已消失（面板可以把它划掉）
   *   verified:false → 还在（面板保留条目，并把新的 detail 显示出来）
   *
   * @param {string} id 条目 id
   * @returns {Promise<object>}
   */
  async function fix(id) {
    const key = String(id ?? '').trim()
    // 白名单之外，探针可能自带一条「只能人来做」的说明（B站 cookie、体检）。
    // 它也算已知 id —— 回 E_MANUAL_FIX，而不是「不在白名单里」。
    const spec = fixesTable[key] ?? declaredFixes.get(key)
    if (!spec) {
      return { ok: false, code: E_UNKNOWN_FIX, id: key, error: `不在修复白名单里：${key || '(空)'}` }
    }
    if (spec.kind !== 'auto' && spec.kind !== 'elevated') {
      // manual：告诉面板"这一步得人来做"，不是错误
      return {
        ok: false,
        code: E_MANUAL_FIX,
        id: key,
        manual: true,
        fix: { kind: 'manual', label: spec.label, why: spec.why },
      }
    }

    let precondition = { ok: true }
    if (typeof spec.preconditions === 'function') {
      try { precondition = spec.preconditions() ?? { ok: true } } catch (e) {
        precondition = { ok: false, error: String(e?.message ?? e).slice(0, 300) }
      }
    }
    if (precondition?.ok === false) {
      return { ok: false, code: E_PRECONDITION, id: key, error: String(precondition.error ?? '前置条件不满足') }
    }

    let applied
    try {
      applied = await spec.apply()
    } catch (e) {
      applied = { ok: false, error: String(e?.message ?? e).slice(0, 300) }
    }
    // 注意：applied 只用于「apply 自己抛了没」这一句日志，不参与判定
    const applyError = applied && applied.ok === false ? String(applied.error ?? '') : ''

    // ── 验证：重跑探针，看这个 id 还在不在 ──────────────────────────────
    const after = await snapshot()
    const still = after.entries.find((e) => e.id === key) ?? null
    const verifiedAt = after.checkedAt
    if (!still) {
      return { ok: true, id: key, verified: true, verifiedAt, entry: null }
    }
    // 提权类修复要人点 UAC：重探没翻转是**预期**，不是失败。如实说「等确认」。
    if (spec.kind === 'elevated' && !applyError) {
      return {
        ok: false,
        code: E_APPLY_FAILED,
        id: key,
        verified: false,
        pending: true,
        verifiedAt,
        error: spec.pendingNote || '已请求提权，确认 UAC 后生效',
        entry: still,
      }
    }
    return {
      ok: false,
      code: E_APPLY_FAILED,
      id: key,
      verified: false,
      verifiedAt,
      error: applyError || '修复已执行，但重探后问题仍在',
      entry: still,
    }
  }

  /** 当前白名单（面板据此决定哪些条目显示「一键修复」按钮）。 */
  function fixableIds() {
    return Object.entries(fixesTable)
      .filter(([, f]) => f.kind === 'auto' || f.kind === 'elevated')
      .map(([id]) => id)
  }

  return { snapshot, fix, fixableIds, fixes: fixesTable }
}
