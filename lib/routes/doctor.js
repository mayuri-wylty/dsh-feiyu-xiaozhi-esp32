// 诊断路由：GET /api/doctor（待处理清单）+ POST /api/doctor/fix（一键修复）。
//
// 两条注册，顺序被 test/host-routes-test.mjs 钉死（排在 /api/config/repair 之后）。
//
// GET 是**纯读**：不 spawn 体检子进程、不动设备。面板首屏轮询它。
// POST 的契约（计划 §4）：白名单 → preconditions → apply → **verify 重跑原探针**。
// 响应里的 verified 是唯一判据 —— apply() 的返回值不参与。
import { createDoctor } from '../doctor/index.js'
import { getSwallowSummary } from '../../core/infra/swallow.js'
import { getConnectorHealthSummary } from './connector.js'

/**
 * @param {object} d
 * @param {(p:string,h:Function)=>void} d.route
 * @param {(res:any,code:number,obj:any)=>void} d.json
 * @param {(req:any)=>Promise<string>} d.readBody
 * @param {() => object} d.doctorCtx   探针依赖（store / channels / esp32Host / readToolConfig / …）
 */
export function registerDoctorRoutes({ route, json, readBody, doctorCtx }) {
  // 懒建：探针要读的是「此刻的」store / channels / esp32Host，注册时它们可能还没装配完。
  // 只建一次 —— 探针与修复表都是无状态的，按请求重建只会白白重读配置。
  let doctor = null
  const getDoctor = () => (doctor ??= createDoctor({ ctx: doctorCtx() }))

  route('/dsh-feiyu/api/doctor', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false, code: 'E_BAD_REQUEST', error: 'method' }); return }
    const d = getDoctor()
    const snap = await d.snapshot()
    json(res, 200, { ...snap, fixable: d.fixableIds(), swallowedErrors: getSwallowSummary(), connectors: getConnectorHealthSummary() })
  })

  route('/dsh-feiyu/api/doctor/fix', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false, code: 'E_BAD_REQUEST', error: 'method' }); return }
    let body
    try { body = JSON.parse(await readBody(req) || '{}') } catch {
      json(res, 400, { ok: false, code: 'E_BAD_REQUEST', error: '请求体不是合法 JSON' })
      return
    }
    const id = String(body?.id ?? '').trim()
    if (!id) { json(res, 400, { ok: false, code: 'E_BAD_REQUEST', error: 'id 不能为空' }); return }

    const out = await getDoctor().fix(id)
    // 状态码只表达「这次请求怎么处理」：
    //   未知 id / 前置条件不满足 = 400（请求本身不对）
    //   manual = 200（不是错误，是"得人来做"）
    //   elevated 且还在等 UAC = 202（已受理，尚未生效）
    //   修复执行了但没修好 = 409（不是服务器故障，是问题还在）
    //   重探翻转 = 200
    const status = out.code === 'E_UNKNOWN_FIX' || out.code === 'E_PRECONDITION'
      ? 400
      : out.code === 'E_MANUAL_FIX' ? 200
        : out.pending ? 202
          : out.verified ? 200 : 409
    json(res, status, out)
  })

  return {
    async snapshot() {
      const d = getDoctor()
      const snap = await d.snapshot()
      return { ...snap, fixable: d.fixableIds(), swallowedErrors: getSwallowSummary(), connectors: getConnectorHealthSummary() }
    },
  }
}
