// 探针：B站凭据文件的形状（不联网）。
//
// 只做本地检查：文件在不在、三个字段有没有、bili_jct 是不是 32 位十六进制。
// 「cookie 到底还有没有效」必须真打一次 nav —— 那是 POST /api/selftest 的事，
// 医生接口要秒回，不在这里发外网请求。
//
// 复用 tools/lib/cred.mjs 的 loadCred / looksLikeJct，不重写解析。
import { loadCred, looksLikeJct, CRED_PATH } from '../../../runtime/lib/cred.mjs'
import { platformOn } from '../../../runtime/lib/platforms.mjs'

export const bilibiliProbe = {
  id: 'bilibili',
  source: 'tools/lib/cred.mjs',
  ids: ['bilibili.cred.missing', 'bilibili.cred.incomplete'],
  async run(ctx) {
    const cfg = (() => { try { return ctx.readToolConfig?.() ?? {} } catch { return {} } })()
    // B站关着就不打扰（凭据留着没坏处）
    if (!platformOn(cfg, 'bilibili')) return []

    // 读凭据可注入（测试用；默认走真实路径）
    const readCred = typeof ctx.loadCred === 'function' ? ctx.loadCred : loadCred
    let cred
    try {
      cred = readCred()
    } catch (e) {
      return [{
        id: 'bilibili.cred.missing',
        source: 'cred',
        severity: 'warn',
        title: '还没有 B站 凭据',
        detail: `${CRED_PATH} —— 浏览器登录鱼的号，F12 → Application → Cookies 复制 SESSDATA / bili_jct / buvid3。`,
        fix: { kind: 'manual', label: '填 B站 cookie', why: '面板连接中心的 B站 卡片里粘贴三个值。' },
      }]
    }

    const problems = []
    if (!cred.sessdata) problems.push('SESSDATA 空着')
    else if (cred.sessdata.length < 20) problems.push(`SESSDATA 太短（${cred.sessdata.length} 位，大概只复制到一半）`)
    if (!cred.bili_jct) problems.push('bili_jct 空着')
    else if (!looksLikeJct(cred.bili_jct)) problems.push(`bili_jct 格式可疑（${cred.bili_jct.length} 位，应为 32 位十六进制）`)
    if (!cred.buvid3) problems.push('buvid3 空着（可选，建议带上）')

    if (!problems.length) return []
    return [{
      id: 'bilibili.cred.incomplete',
      source: 'cred',
      severity: 'warn',
      title: 'B站 凭据不完整',
      detail: problems.join('；'),
      fix: { kind: 'manual', label: '重新填 B站 cookie', why: 'SESSDATA 与 bili_jct 必须来自同一个账号、同一次登录。' },
    }]
  },
}
