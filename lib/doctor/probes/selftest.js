// 探针：体检报告（tools/commands/selftest.mjs 的产物）有没有、过期没有。
//
// 不在这里 spawn 那个 90 秒子进程 —— 医生接口要秒回。真正的体检仍走
// POST /api/selftest（既有路由），医生只读它的落盘结果。
import fs from 'node:fs'
import path from 'node:path'

/** 体检结果超过这个时间就当「过时」：配置改过之后，旧报告不再可信。 */
export const SELFTEST_STALE_MS = 7 * 24 * 60 * 60_000

export const selftestProbe = {
  id: 'selftest',
  source: 'tools/commands/selftest.mjs',
  ids: ['selftest.never', 'selftest.stale'],
  async run(ctx) {
    const file = ctx.selftestPassedPath
    if (!file) return []
    let st
    try { st = fs.statSync(file) } catch {
      return [{
        id: 'selftest.never',
        source: 'selftest',
        severity: 'info',
        title: '还没跑过完整体检',
        detail: '体检会真打一次 B站 nav、核对凭据与依赖，最长约 90 秒。装完或换账号后跑一次。',
        fix: { kind: 'manual', label: '跑一次体检', why: '面板「体检」按钮（POST /api/selftest）' },
      }]
    }
    const age = Date.now() - st.mtimeMs
    if (age > SELFTEST_STALE_MS) {
      return [{
        id: 'selftest.stale',
        source: 'selftest',
        severity: 'info',
        // 落盘产物：这条说的是「上次体检的结论」，不是此刻的探测结果
        stale: true,
        title: '体检报告已经过期',
        detail: `上次体检是 ${Math.round(age / 86_400_000)} 天前（${path.basename(file)}），之后配置可能改过。`,
        fix: { kind: 'manual', label: '重跑体检', why: '面板「体检」按钮（POST /api/selftest）' },
      }]
    }
    return []
  },
}
