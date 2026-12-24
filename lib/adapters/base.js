// ChannelAdapter 标准基类（M1）：统一五平台通道的能力声明、配置校验、健康检查、脱敏与外发总闸拦截。
import { maskSecrets as maskConfigSecrets, normalizeGuardMode } from '../config-store.js'

/**
 * 统一通道适配器基类。
 * 子类或工厂实例须提供：key, displayName, capabilities, healthCheck, validateConfig, deliver。
 */
export class ChannelAdapter {
  /**
   * @param {object} spec
   * @param {string} spec.key
   * @param {string} spec.displayName
   * @param {{outbound?:boolean, staging?:boolean, handoff?:boolean, media?:boolean}} [spec.capabilities]
   * @param {(cfg:object, ctx?:object) => (object|Promise<object>)} [spec.healthCheck]
   * @param {(cfg:object) => {ok:boolean, problems:string[]}} [spec.validateConfig]
   * @param {(payload:object, ctx?:object) => Promise<{ok:boolean, delivered?:boolean, reason?:string, msgId?:string}>} [spec.deliver]
   */
  constructor(spec = {}) {
    if (!spec.key) throw new Error('ChannelAdapter 缺少 key')
    this.key = String(spec.key)
    this.displayName = String(spec.displayName || spec.key)
    this.capabilities = Object.freeze({
      outbound: Boolean(spec.capabilities?.outbound ?? true),
      staging: Boolean(spec.capabilities?.staging ?? true),
      handoff: Boolean(spec.capabilities?.handoff ?? false),
      media: Boolean(spec.capabilities?.media ?? false),
    })
    this._healthCheck = typeof spec.healthCheck === 'function' ? spec.healthCheck : null
    this._validateConfig = typeof spec.validateConfig === 'function' ? spec.validateConfig : null
    this._deliver = typeof spec.deliver === 'function' ? spec.deliver : null
  }

  /** 健康检查：返回标准化 { ok, status, detail? } */
  async healthCheck(cfg = {}, ctx = {}) {
    if (this._healthCheck) {
      const r = await this._healthCheck(cfg, ctx)
      return { ok: Boolean(r?.ok), status: String(r?.status || (r?.ok ? 'ready' : 'unavailable')), detail: r?.detail ? String(r.detail) : '' }
    }
    const on = cfg?.platforms?.[this.key] === true
    return { ok: on, status: on ? 'enabled' : 'disabled', detail: '' }
  }

  /** 配置校验：返回 { ok, problems } */
  validateConfig(cfg = {}) {
    const problems = []
    if (cfg && typeof cfg !== 'object') problems.push('配置必须是对象')
    if (this._validateConfig) {
      const r = this._validateConfig(cfg)
      if (Array.isArray(r?.problems)) problems.push(...r.problems)
    }
    return { ok: problems.length === 0, problems }
  }

  /**
   * 统一外发入口：强制经过 guard.mode（dryRun | staging | live）三态总闸。
   * - dryRun：只记日志不真发
   * - staging：拦截写入 Outbox 审稿队列并触发 SSE 广播
   * - live：直接调用平台 deliver 投递
   */
  async send(payload = {}, ctx = {}) {
    const cfg = ctx.cfg ?? (typeof ctx.readConfig === 'function' ? ctx.readConfig() : {})
    const mode = ctx.ignoreGuard === true ? 'live' : normalizeGuardMode(cfg)
    const text = String(payload?.text ?? payload?.draftText ?? '').trim()
    if (!text) return { ok: false, mode, delivered: false, reason: 'empty-text' }

    if (mode === 'dryRun') {
      return { ok: true, mode: 'dryRun', delivered: false, reason: 'guard:dryRun' }
    }

    if (mode === 'staging' && this.capabilities.staging) {
      if (!ctx.outbox || typeof ctx.outbox.enqueue !== 'function') {
        return { ok: false, mode: 'staging', delivered: false, reason: 'outbox-unavailable' }
      }
      const item = ctx.outbox.enqueue({
        platform: this.key,
        targetId: String(payload.targetId || `${this.key}:default`),
        targetLabel: String(payload.targetLabel || this.displayName),
        triggerSummary: String(payload.triggerSummary || `${this.displayName} 主动外发`),
        draftText: text,
        recallTraceId: payload.recallTraceId ? String(payload.recallTraceId) : undefined,
        ttlMs: payload.ttlMs,
      })
      return { ok: true, mode: 'staging', delivered: false, outboxId: item.id, item }
    }

    if (!this._deliver) {
      return { ok: false, mode: 'live', delivered: false, reason: `deliver-not-implemented:${this.key}` }
    }
    const res = await this._deliver({ ...payload, text }, ctx)
    return {
      ok: Boolean(res?.ok),
      mode: 'live',
      delivered: Boolean(res?.delivered ?? res?.ok),
      msgId: res?.msgId ? String(res.msgId) : undefined,
      reason: res?.reason ? String(res.reason) : undefined,
    }
  }

  /** 脱敏：复用 config-store 唯一权威脱敏表，绝不泄露凭据。 */
  maskSecrets(cfg = {}) {
    return maskConfigSecrets(cfg)
  }
}
