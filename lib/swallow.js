/**
 * 轻量吞错黑匣子（Wave 4 · T40）
 *
 * 用于替代裸 `catch {}`：不改变原有降级/兜底控制流，但将每次被吞掉的异常记录到
 * 固定容量环形缓冲与按 scope 聚合的计数表中，供健康面板与自检定位静默故障。
 *
 * 环境变量：
 * - `FEIYU_DEBUG_SWALLOW=1`：开启按 scope 节流的 stderr 诊断输出（默认每 scope 10s 最多 1 次）。
 */

const DEFAULT_RING_LIMIT = 200;
const DEBUG_THROTTLE_MS = 10_000;

let ringLimit = DEFAULT_RING_LIMIT;
/** @type {Array<{ ts: string, scope: string, message: string, code: string | null, meta?: Record<string, unknown> }>} */
let ring = [];
/** @type {Map<string, { count: number, firstAt: string, lastAt: string, lastMessage: string, lastCode: string | null }>} */
const scopeStats = new Map();
/** @type {Map<string, number>} */
const lastDebugAt = new Map();
let totalCount = 0;

function extractErrorInfo(err) {
  if (err == null) {
    return { message: 'unknown error', code: null };
  }
  if (typeof err === 'string') {
    return { message: err.slice(0, 300), code: null };
  }
  if (typeof err === 'object') {
    const rawMsg = typeof err.message === 'string' && err.message.trim()
      ? err.message
      : String(err);
    const code = typeof err.code === 'string' || typeof err.code === 'number'
      ? String(err.code)
      : null;
    return { message: rawMsg.slice(0, 300), code };
  }
  return { message: String(err).slice(0, 300), code: null };
}

function sanitizeMeta(meta) {
  if (!meta || typeof meta !== 'object') return undefined;
  const out = {};
  let keys = 0;
  for (const [k, v] of Object.entries(meta)) {
    if (keys >= 6) break;
    if (v === undefined) continue;
    if (typeof v === 'string') out[k] = v.slice(0, 120);
    else if (typeof v === 'number' || typeof v === 'boolean' || v === null) out[k] = v;
    else out[k] = String(v).slice(0, 120);
    keys += 1;
  }
  return keys > 0 ? out : undefined;
}

/**
 * 记录一次被吞掉的非致命异常，永不向调用方抛错。
 *
 * @param {string} scope - 模块与操作标识，例如 `"services:stopQQ"`
 * @param {unknown} err - 捕获到的异常
 * @param {Record<string, unknown>} [meta] - 可选附加上下文（最多保留 6 个标量字段）
 */
export function swallow(scope, err, meta) {
  try {
    const safeScope = typeof scope === 'string' && scope.trim() ? scope.trim().slice(0, 80) : 'unknown';
    const nowMs = Date.now();
    const ts = new Date(nowMs).toISOString();
    const { message, code } = extractErrorInfo(err);
    const cleanMeta = sanitizeMeta(meta);

    totalCount += 1;
    const entry = cleanMeta ? { ts, scope: safeScope, message, code, meta: cleanMeta } : { ts, scope: safeScope, message, code };
    if (ring.length >= ringLimit) {
      ring.shift();
    }
    ring.push(entry);

    const prev = scopeStats.get(safeScope);
    if (prev) {
      prev.count += 1;
      prev.lastAt = ts;
      prev.lastMessage = message;
      prev.lastCode = code;
    } else {
      scopeStats.set(safeScope, {
        count: 1,
        firstAt: ts,
        lastAt: ts,
        lastMessage: message,
        lastCode: code,
      });
    }

    if (process.env.FEIYU_DEBUG_SWALLOW === '1') {
      const last = lastDebugAt.get(safeScope) || 0;
      if (nowMs - last >= DEBUG_THROTTLE_MS) {
        lastDebugAt.set(safeScope, nowMs);
        process.stderr.write(`[feiyu:swallow] ${safeScope}${code ? ` (${code})` : ''}: ${message}\n`);
      }
    }
  } catch {
    // 黑匣子自身绝对不可抛错影响主流程
  }
}

/**
 * 获取吞错汇总快照，供健康/诊断路由返回。
 *
 * @param {{ recentLimit?: number, topScopes?: number }} [opts]
 */
export function getSwallowSummary(opts = {}) {
  const recentLimit = Math.max(0, Math.min(Number(opts.recentLimit ?? 20) || 0, ringLimit));
  const topScopesLimit = Math.max(0, Math.min(Number(opts.topScopes ?? 20) || 0, 100));

  const scopes = Array.from(scopeStats.entries())
    .map(([scope, stat]) => ({ scope, ...stat }))
    .sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt))
    .slice(0, topScopesLimit);

  return {
    total: totalCount,
    uniqueScopes: scopeStats.size,
    ringSize: ring.length,
    ringLimit,
    topScopes: scopes,
    recent: recentLimit > 0 ? ring.slice(-recentLimit) : [],
  };
}

/**
 * 重置统计与环形缓冲（主要用于单测隔离；可选调整环形容量）。
 *
 * @param {{ limit?: number }} [opts]
 */
export function resetSwallowStats(opts = {}) {
  if (Number.isInteger(opts.limit) && opts.limit >= 1 && opts.limit <= 5000) {
    ringLimit = opts.limit;
  } else if (opts.limit === undefined) {
    ringLimit = DEFAULT_RING_LIMIT;
  }
  ring = [];
  scopeStats.clear();
  lastDebugAt.clear();
  totalCount = 0;
}
