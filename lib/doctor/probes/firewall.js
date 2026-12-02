// 探针：Windows 防火墙有没有放行 ESP32 网关端口。
//
// 这是「网关起来了、设备还是连不上」最常见的第三个原因（前两个是 IP 变了、设备没上电）。
// 判断只用**非提权**的 Get-NetFirewallRule —— 提权只发生在「一键修复」那一刻。
//
// 规则用 -DisplayName 'feiyu-esp32' 做幂等键：重复执行不会堆出第二条规则。
// 非 Windows / 没有 PowerShell 时整条探针静默跳过（不是故障，只是查不了）。
import { execFileSync } from 'node:child_process'
import { platformOn } from '../../../tools/lib/platforms.mjs'

export const FIREWALL_RULE_NAME = 'feiyu-esp32'

/** 默认执行器：只读查询，不带提权。测试可注入。 */
function defaultQuery(port) {
  const ps = [
    '-NoProfile', '-NonInteractive', '-Command',
    `$r = Get-NetFirewallRule -DisplayName '${FIREWALL_RULE_NAME}' -ErrorAction SilentlyContinue;`,
    `if ($r) { $r | Select-Object -First 1 -ExpandProperty Enabled }`,
  ].join(' ')
  const out = execFileSync('powershell.exe', ps, { encoding: 'utf8', windowsHide: true, timeout: 8000 })
  return String(out ?? '').trim()
}

const canCheck = () => process.platform === 'win32'

// PowerShell 一次要 200~500ms，而 GET /api/doctor 会被面板首屏轮询。
// 缓存 30 秒：够快，且「修完再看」最多等 30 秒（提权修复发出时会 clearFirewallCache 立刻作废）。
const QUERY_TTL_MS = 30_000
const queryCache = new Map()   // port → { at, value }

function cachedQuery(port, query) {
  const hit = queryCache.get(port)
  if (hit && Date.now() - hit.at < QUERY_TTL_MS) return hit.value
  const value = query(port)
  queryCache.set(port, { at: Date.now(), value })
  return value
}

/** 修复之后要立刻重查：否则 30 秒内 verify 会读到旧结论。 */
export function clearFirewallCache() {
  queryCache.clear()
}

export const firewallProbe = {
  id: 'firewall',
  source: 'Windows Firewall',
  ids: ['esp32.firewall.missing', 'esp32.firewall.disabled'],
  async run(ctx) {
    if (!canCheck()) return []
    let cfg
    try { cfg = ctx.readToolConfig?.() ?? {} } catch { cfg = {} }
    if (!platformOn(cfg, 'esp32')) return []

    // 网关没在监听时，防火墙不是当前问题（先修网关）
    let status
    try { status = ctx.esp32Host?.status?.() ?? {} } catch { status = {} }
    if (status.running !== true) return []

    const port = Number(status.address?.port ?? cfg.esp32?.port ?? 0)
    if (!Number.isFinite(port) || port <= 0) return []

    const query = typeof ctx.queryFirewallRule === 'function' ? ctx.queryFirewallRule : defaultQuery
    let enabled
    try {
      // 注入了 query（测试）就直接调，不缓存；生产路径走 30 秒缓存
      enabled = typeof ctx.queryFirewallRule === 'function' ? query(port) : cachedQuery(port, query)
    } catch (e) {
      // 查不了（没 PowerShell / 被策略禁）不是故障：静默跳过，别制造假警报
      return []
    }

    if (!enabled) {
      return [{
        id: 'esp32.firewall.missing',
        source: 'firewall',
        severity: 'warn',
        title: `防火墙没有放行网关端口 ${port}`,
        detail: `设备从局域网连 ${port} 会被 Windows 防火墙拦掉。一键修复会弹一次 UAC，注册一条名为 ${FIREWALL_RULE_NAME} 的入站规则（之后不再需要授权）。`,
      }]
    }
    if (String(enabled).toLowerCase() !== 'true') {
      return [{
        id: 'esp32.firewall.disabled',
        source: 'firewall',
        severity: 'warn',
        title: `防火墙规则 ${FIREWALL_RULE_NAME} 被禁用了`,
        detail: `规则存在但 Enabled=${enabled}。一键修复会把它重新启用（要弹一次 UAC）。`,
      }]
    }
    return []
  },
}
