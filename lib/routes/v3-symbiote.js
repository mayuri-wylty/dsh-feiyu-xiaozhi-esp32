// V3 共生体演进统一扩展路由（9 条 exact 路由，挂载在 V2 之后，100% 经过宿主 loopback 信任栅栏）：
//   1. POST     /dsh-feiyu/api/vision/analyze
//   2. GET/POST /dsh-feiyu/api/brain/forage
//   3. POST     /dsh-feiyu/api/brain/forage/feedback
//   4. GET      /dsh-feiyu/api/brain/dream-bottle
//   5. POST     /dsh-feiyu/api/brain/dream-bottle/synthesize
//   6. GET/POST /dsh-feiyu/api/social/masks
//   7. GET/POST /dsh-feiyu/api/outbox/learned-rules
//   8. GET/POST /dsh-feiyu/api/esp32/presence-report
//   9. POST     /dsh-feiyu/api/esp32/tactile
import { analyzeScreenFrame, VisionPayloadError } from '../vision-cowatch.js'
import { listForageBox, recordForageFeedback, runCuriosityForage } from '../brain-forager.js'
import { getLatestDreamBottle, saveDreamBottleToJournal, synthesizeDreamBottle } from '../dream-bottle.js'
import { listMaskBindings, setMaskBinding } from '../social-masks.js'
import { listLearnedRules, updateLearnedRule } from '../outbox-learner.js'
import { resolveEffectiveLlm } from '../host-llm-discovery.js'
import { chat as realLlmChat } from '../../runtime/lib/llm.mjs'
import * as panel from '../../runtime/brain/panel-api.mjs'

const VISION_HTTP_LIMIT = 6 * 1024 * 1024

function readLargeJsonBody(req, limitBytes = VISION_HTTP_LIMIT) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    let aborted = false
    req.on('data', (c) => {
      if (aborted) return
      size += c.length
      if (size > limitBytes) {
        aborted = true
        try { req.destroy?.() } catch {}
        const err = new VisionPayloadError(413, '画面体积过大（请控制在 2.5MB 以内）', 'E_IMAGE_TOO_LARGE')
        reject(err)
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      if (aborted) return
      const raw = Buffer.concat(chunks).toString('utf8')
      try {
        resolve(JSON.parse(raw || '{}'))
      } catch {
        reject(new VisionPayloadError(400, '请求体不是合法 JSON', 'E_BAD_JSON'))
      }
    })
    req.on('error', reject)
  })
}

async function parseJson(req, res, readBody, json) {
  try {
    return JSON.parse((await readBody(req)) || '{}')
  } catch {
    json(res, 400, { ok: false, error: '请求体不是合法 JSON' })
    return null
  }
}

export function registerV3SymbioteRoutes({
  route,
  json,
  readBody,
  readCfgFile,
  broadcast = () => {},
  spatialHandoff = null,
}) {
  // 1. T04：多模态屏幕共赏与单窗口低频陪看（零原图落盘，超 2.5MB 回 413）
  route('/dsh-feiyu/api/vision/analyze', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    let body
    try {
      body = await readLargeJsonBody(req, VISION_HTTP_LIMIT)
    } catch (err) {
      const rawStatus = err instanceof VisionPayloadError ? err.statusCode : 400
      const code = Number.isInteger(rawStatus) && rawStatus >= 100 && rawStatus <= 599 ? rawStatus : 400
      json(res, code, { ok: false, code: err?.code || (code === 413 ? 'E_IMAGE_TOO_LARGE' : 'E_BAD_VISION_PAYLOAD'), error: String(err?.message || '视觉请求读取失败') })
      return
    }
    try {
      const cfg = typeof readCfgFile === 'function' ? readCfgFile() : {}
      const out = await analyzeScreenFrame({
        imageDataUrl: body?.imageDataUrl,
        prompt: body?.prompt,
        mode: body?.mode || 'single',
        saveToJournal: Boolean(body?.saveToJournal),
        cfg,
        broadcast,
      })
      json(res, 200, out)
    } catch (err) {
      if (err instanceof VisionPayloadError) {
        json(res, err.statusCode || 400, { ok: false, code: err.code, error: err.message })
        return
      }
      json(res, 500, { ok: false, error: String(err?.message ?? err) })
    }
  })

  // 2. T08：好奇心夜间觅食宝贝匣列表与主动触发
  route('/dsh-feiyu/api/brain/forage', async (req, res) => {
    if (req.method === 'GET') {
      const u = new URL(req.url || '/dsh-feiyu/api/brain/forage', 'http://127.0.0.1')
      const limit = Number(u.searchParams.get('limit') || 20)
      const unreadOnly = u.searchParams.get('unreadOnly') === '1'
      json(res, 200, listForageBox({ limit, unreadOnly }))
      return
    }
    if (req.method === 'POST') {
      const body = await parseJson(req, res, readBody, json)
      if (!body) return
      const cfg = typeof readCfgFile === 'function' ? readCfgFile() : {}
      let memoryOverview = body.memoryOverview || null
      if (!memoryOverview) {
        try {
          const topicRes = panel.topics({ depth: 1, limit: 8 })
          const tlRes = panel.timeline({ limit: 8, audienceCtx: 'owner' })
          const topicNodes = Array.isArray(topicRes) ? topicRes : (topicRes?.topics || [])
          const topics = topicNodes.map((t) => ({ label: t.name || t.label || t.id })).filter((x) => x.label)
          const tlItems = (Array.isArray(tlRes?.items)
            ? tlRes.items
            : (Array.isArray(tlRes?.days) ? tlRes.days.flatMap((d) => d.items || []) : [])
          ).slice().reverse()
          const facts = tlItems.map((ep) => ({ summary: ep.summary || ep.text || '' })).filter((x) => x.summary)
          if (topics.length || facts.length) memoryOverview = { topics, facts }
        } catch {}
      }
      const eff = resolveEffectiveLlm(cfg)
      const llmFn = eff.configured && body.offline !== true
        ? async ({ title, tags, whyForYou }) => realLlmChat([
            { role: 'system', content: '你是大肥鱼（拟人化蓝鲸女仆伙伴），刚在夜间替主人淘到一条他可能感兴趣的内容。请用亲昵灵动的一两句话（70字以内）写下你的推荐锐评，不要带markdown。' },
            { role: 'user', content: `标题：${title}\n标签：${(tags || []).join('、')}\n关联依据：${whyForYou}` },
          ], { max_tokens: 160, timeoutMs: 12_000 })
        : null
      const out = await runCuriosityForage({
        cfg,
        memoryOverview,
        recentBiliDouyinLog: body.recentBiliDouyinLog || null,
        llm: llmFn,
        limit: Number(body.limit || 2),
      })
      json(res, 200, { ...out, note: `大肥鱼潜入深海带回了 ${out.created?.length || 0} 件新宝贝` })
      return
    }
    json(res, 405, { ok: false })
  })

  // 3. T08：宝贝匣品味反馈（like +0.35 / chat +0.20 / dislike -0.45）
  route('/dsh-feiyu/api/brain/forage/feedback', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const body = await parseJson(req, res, readBody, json)
    if (!body) return
    const out = recordForageFeedback({
      itemId: body.itemId,
      action: body.action,
      tags: body.tags,
    })
    json(res, out.ok ? 200 : 400, out)
  })

  // 4. T09：获取最新昨夜梦境漂流瓶
  route('/dsh-feiyu/api/brain/dream-bottle', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
    const out = await getLatestDreamBottle()
    json(res, 200, out)
  })

  // 5. T09：即时凝结新梦境明信片或按 bottleId 收藏进图文手账
  route('/dsh-feiyu/api/brain/dream-bottle/synthesize', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const body = await parseJson(req, res, readBody, json)
    if (!body) return
    if (body.action === 'save_journal') {
      const saved = saveDreamBottleToJournal({ bottleId: body.bottleId })
      json(res, saved.ok ? 200 : 404, saved)
      return
    }
    const cfg = typeof readCfgFile === 'function' ? readCfgFile() : {}
    const eff = resolveEffectiveLlm(cfg)
    const llmFn = eff.configured && body.offline !== true
      ? async ({ motifs, day }) => realLlmChat([
          { role: 'system', content: '你是大肥鱼（拟人化蓝鲸女仆伙伴）。请把以下 3 个意象在夜间深海潜意识里碰撞重组，写一段第一人称的温柔梦呓散文（100–160 字，不要 markdown）。' },
          { role: 'user', content: `日期：${day}\n梦境意象：${(motifs || []).join(' × ')}` },
        ], { max_tokens: 240, timeoutMs: 15_000 })
      : null
    const out = await synthesizeDreamBottle({
      motifs: Array.isArray(body.motifs) ? body.motifs : null,
      memories: Array.isArray(body.memories) ? body.memories : null,
      llm: llmFn,
      save: body.save !== false,
    })
    json(res, 200, out)
  })

  // 6. T10：社交关系面具查询与联系人绑定
  route('/dsh-feiyu/api/social/masks', async (req, res) => {
    if (req.method === 'GET') {
      json(res, 200, listMaskBindings())
      return
    }
    if (req.method === 'POST') {
      const body = await parseJson(req, res, readBody, json)
      if (!body) return
      const out = setMaskBinding({
        platform: body.platform,
        targetId: body.targetId,
        maskId: body.maskId,
      })
      json(res, out.ok ? 200 : 400, out)
      return
    }
    json(res, 405, { ok: false })
  })

  // 7. T10：Outbox 自学习社交红线查询与启停管理
  route('/dsh-feiyu/api/outbox/learned-rules', async (req, res) => {
    if (req.method === 'GET') {
      const u = new URL(req.url || '/dsh-feiyu/api/outbox/learned-rules', 'http://127.0.0.1')
      const platform = u.searchParams.get('platform') || ''
      const targetId = u.searchParams.get('targetId') || ''
      const enabledOnly = u.searchParams.get('enabledOnly') === '1'
      const items = listLearnedRules({ platform, targetId, enabledOnly })
      json(res, 200, { ok: true, items, total: items.length })
      return
    }
    if (req.method === 'POST') {
      const body = await parseJson(req, res, readBody, json)
      if (!body) return
      const out = updateLearnedRule({
        id: body.id,
        enabled: body.enabled,
        deleteRule: Boolean(body.delete),
      })
      json(res, out.ok ? 200 : (out.code === 'E_NOT_FOUND' ? 404 : 400), out)
      return
    }
    json(res, 405, { ok: false })
  })

  // 8. T12：桌面端与小智 ESP32 空间存在感知自动灵魂接力上报
  route('/dsh-feiyu/api/esp32/presence-report', async (req, res) => {
    if (!spatialHandoff) {
      json(res, 503, { ok: false, error: '空间感知接力未就绪' })
      return
    }
    if (req.method === 'GET') {
      json(res, 200, { ok: true, ...spatialHandoff.snapshot() })
      return
    }
    if (req.method === 'POST') {
      const body = await parseJson(req, res, readBody, json)
      if (!body) return
      const out = await spatialHandoff.reportPresence(body)
      json(res, 200, out)
      return
    }
    json(res, 405, { ok: false })
  })

  // 9. T12：小智 ESP32 物理触觉事件（touch_pet / imu_shake / knob_turn）
  route('/dsh-feiyu/api/esp32/tactile', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    if (!spatialHandoff) {
      json(res, 503, { ok: false, error: '空间触觉服务未就绪' })
      return
    }
    const body = await parseJson(req, res, readBody, json)
    if (!body) return
    const out = spatialHandoff.handleTactile(body)
    json(res, out.ok ? 200 : 400, out)
  })
}
