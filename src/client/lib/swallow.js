/**
 * 前端轻量吞错黑匣子（Wave 4 · T40）
 *
 * 将客户端被吞掉的非致命异常写入定长环形队列（默认 100 条），并挂载到
 * `globalThis.__FEIYU_ERRORS__` 以便开发者工具排查静默问题，不污染正式控制台。
 */

const CLIENT_RING_LIMIT = 100;

function getBucket() {
  const root = typeof globalThis !== 'undefined' ? globalThis : {};
  if (!Array.isArray(root.__FEIYU_ERRORS__)) {
    try {
      root.__FEIYU_ERRORS__ = [];
    } catch {
      return [];
    }
  }
  return root.__FEIYU_ERRORS__;
}

function formatMessage(err) {
  if (err == null) return 'unknown error';
  if (typeof err === 'string') return err.slice(0, 240);
  if (typeof err === 'object' && typeof err.message === 'string' && err.message.trim()) {
    return err.message.slice(0, 240);
  }
  return String(err).slice(0, 240);
}

/**
 * 记录前端吞错，永不向外抛错。
 * @param {string} scope
 * @param {unknown} err
 */
export function clientSwallow(scope, err) {
  try {
    const bucket = getBucket();
    const safeScope = typeof scope === 'string' && scope.trim() ? scope.trim().slice(0, 64) : 'client';
    if (bucket.length >= CLIENT_RING_LIMIT) {
      bucket.shift();
    }
    bucket.push({
      ts: new Date().toISOString(),
      scope: safeScope,
      message: formatMessage(err),
    });
  } catch {
    // 永不影响前端主流程
  }
}

export function getClientSwallowLog() {
  return getBucket().slice();
}

export function clearClientSwallowLog() {
  const bucket = getBucket();
  bucket.length = 0;
}
