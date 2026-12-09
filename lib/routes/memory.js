// 记忆 / 脑 / 角色设定（面板用，基本只读）。
//
// 这些路由不跑 LLM、不写盘（persona 的 POST 只写 persona.md 一个文件）。
// 旧 /memory 保留兼容，面板已迁到 /memory/v2。
import fs from 'node:fs'
import path from 'node:path'
import { dataPath, homePath } from '../../tools/lib/paths.mjs'
import { consolidateCursorPath } from '../../tools/brain/paths.mjs'
import { readMemoryViewFromUrl } from '../memory-api.js'
import * as brainAlarms from '../../tools/brain/alarms.mjs'
import * as brainReview from '../../tools/brain/review.mjs'

/**
 * @param {object} d
 * @param {(p:string,h:Function)=>void} d.route
 * @param {(res:any,code:number,obj:any)=>void} d.json
 * @param {(req:any)=>Promise<string>} d.readBody
 * @param {() => object} d.readCfgFile
 */
export function registerMemoryRoutes({ route, json, readBody, readCfgFile }) {
  // 记忆摘要（最近对话 + 世界设定 + 主人事实）
  route('/dsh-feiyu/api/memory', async (req, res) => {
    const readJson = (p, f) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')) } catch { return f } }
    // QQ 有自己的记忆文件（~/.feiyu-ai/qq/episodes.jsonl），面板要一起读，否则 QQ 对话看不见
    let episodes = []
    for (const file of [dataPath('episodes.jsonl'), dataPath('qq', 'episodes.jsonl')]) {
      try {
        const rows = fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean)
          .map((l) => { try { return JSON.parse(l) } catch { return null } }).filter(Boolean)
        episodes = episodes.concat(rows)
      } catch {}
    }
    episodes.sort((a, b) => Number(a.ts || 0) - Number(b.ts || 0))
    const lore = readJson(dataPath('lore.json'), [])
    const facts = readJson(dataPath('facts.json'), [])
    const count = (v) => (Array.isArray(v) ? v.length : Object.keys(v || {}).length)
    json(res, 200, {
      ok: true,
      deprecated: true,
      note: '旧记忆接口，保留兼容；新面板请用 /dsh-feiyu/api/memory/v2',
      stats: { episodes: episodes.length, lore: count(lore), facts: count(facts), byPlatform: episodes.reduce((m, e) => { const p = String(e.platform || 'misc'); m[p] = (m[p] || 0) + 1; return m }, {}) },
      recent: episodes.slice(-30).map((e) => ({ role: e.role, text: e.text || e.content || '', chatId: e.chatId || '', platform: e.platform || '' })),
    })
  })

  // 八层记忆面板（T19，只读）：view=overview|timeline|story|journal|topics|episode|review|dream|alarms|galaxy|self
  // 只读、不跑 LLM、不写盘；参数 from/to/limit/q/day/month/state/id。
  route('/dsh-feiyu/api/memory/v2', async (req, res) => {
    if (req.method !== 'GET') { json(res, 405, { ok: false, error: '只读接口，只接受 GET' }); return }
    const out = readMemoryViewFromUrl(req.url, { mode: readCfgFile()?.brain?.mode || 'shadow' })
    json(res, out.ok ? 200 : (out.status || 400), out)
  })

  // 闹钟轻交互（新建 / 确认）：直接复用 tools/brain/alarms.mjs（支持中文自然时间如「明早九点」「20:30」）
  route('/dsh-feiyu/api/memory/alarm', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const b = JSON.parse(await readBody(req) || '{}')
    const act = String(b.action || '').trim().toLowerCase()
    if (act === 'ack') {
      const id = String(b.id || '').trim()
      if (!id) { json(res, 400, { ok: false, error: '缺少闹钟 id' }); return }
      const r = brainAlarms.ack(id, { evidence: ['ui-panel'] })
      json(res, r.ok ? 200 : 404, r)
      return
    }
    if (act === 'create') {
      const r = brainAlarms.create({
        text: String(b.text || ''),
        dueAt: b.dueAt ?? 0,
        cue: b.cue ?? null,
        channel: String(b.channel || ''),
      })
      json(res, r.ok ? 200 : 400, r)
      return
    }
    json(res, 400, { ok: false, error: '未知操作：仅支持 create / ack' })
  })

  // 记忆唤醒巩固（艾宾浩斯复习手动强化）：复用 tools/brain/review.mjs
  route('/dsh-feiyu/api/memory/review/touch', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const b = JSON.parse(await readBody(req) || '{}')
    const id = String(b.id || '').trim()
    if (!id) { json(res, 400, { ok: false, error: '缺少记忆 id' }); return }
    const grade = Math.max(1, Math.min(5, Math.round(Number(b.grade) || 4)))
    const r = brainReview.touch([id], { grade })
    json(res, 200, { ok: true, ...r })
  })

  // 脑（v3）只读状态：面板用，不跑 LLM、不写任何文件
  route('/dsh-feiyu/api/brain', async (req, res) => {
    const readJson = (p, f) => { try { return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')) } catch { return f } }
    const countJsonl = (p) => {
      try {
        const raw = fs.readFileSync(p, 'utf8')
        let n = 0
        for (const l of raw.split('\n')) if (l.trim()) n++
        return n
      } catch { return 0 }
    }
    const epDir = dataPath('brain', 'ep')
    let episodes = 0
    try {
      for (const f of fs.readdirSync(epDir)) if (/\.jsonl$/i.test(f)) episodes += countJsonl(path.join(epDir, f))
    } catch {}
    const facts = readJson(dataPath('brain', 'sem', 'facts.json'), {})
    const factRows = Object.values(facts || {}).flat().filter((x) => x && x.id)
    const intents = readJson(dataPath('brain', 'intent', 'intents.json'), [])
    const intentRows = Array.isArray(intents) ? intents : Object.values(intents || {})
    const cursor = readJson(consolidateCursorPath(), null)
    const metrics = readJson(dataPath('brain', 'meta', 'metrics.json'), { days: {} })
    const schemata = readJson(dataPath('brain', 'sem', 'schemata.json'), { items: [] })
    const competence = readJson(dataPath('brain', 'sem', 'competence.json'), { items: [] })
    const taskRows = (readJson(dataPath('brain', 'task', 'tasks.json'), { rows: [] }).rows) || []
    const dayKey = new Date().toLocaleDateString('sv-SE').replace(/-/g, '')
    const cfg = readCfgFile()
    json(res, 200, {
      ok: true,
      mode: cfg?.brain?.mode || 'shadow',
      episodes,
      facts: {
        total: factRows.length,
        active: factRows.filter((f) => f.status === 'active').length,
        noProv: factRows.filter((f) => !(f.prov || []).length).length,
      },
      intents: {
        total: intentRows.length,
        byState: intentRows.reduce((m, x) => { const s = String(x.state || '?'); m[s] = (m[s] || 0) + 1; return m }, {}),
      },
      consolidation: { lastRunAt: cursor?.lastRunAt || 0, processed: cursor?.processed || 0 },
      derived: {
        schemata: (schemata?.items || []).length,       // O6：够 30 天×5 次才有的规律
        competence: (competence?.items || []).length,   // O13：成功 3 次才算会
      },
      tasks: {
        queued: taskRows.filter((r) => r.state === 'queued').length,
        leased: taskRows.filter((r) => r.state === 'leased').length,
      },
      today: metrics?.days?.[dayKey] || {},
    })
  })

  // 角色设定（persona.md 读写）
  const personaFile = homePath('.feiyu-ai', 'persona.md')
  route('/dsh-feiyu/api/persona', async (req, res) => {
    if (req.method === 'GET') {
      let text = ''
      try { text = fs.readFileSync(personaFile, 'utf8') } catch {}
      json(res, 200, { ok: true, text })
      return
    }
    if (req.method === 'POST') {
      const body = JSON.parse(await readBody(req))
      fs.mkdirSync(path.dirname(personaFile), { recursive: true })
      fs.writeFileSync(personaFile, String(body.text || ''))
      json(res, 200, { ok: true })
      return
    }
    json(res, 405, { ok: false })
  })
}
