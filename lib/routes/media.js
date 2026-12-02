// 媒体与自主活动：观看日报 / 自主观看 / 复盘 / B站静默刷 / 音色试听 / 逐个试听 / 唱歌。
//
// 全部是「面板点了才跑」的入口：多数 spawn 一个 feiyu.mjs 子进程就立刻返回，
// 长任务不阻塞 HTTP。nodeExe 为 null 时如实回 ok:false，不假装跑起来了。
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { nodeEnv } from '../node-runtime.js'

/**
 * @param {object} d
 * @param {(p:string,h:Function)=>void} d.route
 * @param {(res:any,code:number,obj:any)=>void} d.json
 * @param {(req:any)=>Promise<string>} d.readBody
 * @param {() => object} d.readCfgFile
 * @param {string|null} d.nodeExe          真 node；null = 未找到运行时
 * @param {string} d.dshHome
 * @param {string} d.feiyuMjs
 * @param {string} d.pluginRoot
 * @param {(args:any[],opts:any,cb:Function)=>any} d.execNode
 * @param {() => Array<object>} d.listVoices
 */
export function registerMediaRoutes({
  route, json, readBody, readCfgFile, nodeExe, dshHome, feiyuMjs, pluginRoot, execNode, listVoices,
}) {
  route('/dsh-feiyu/api/report', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    if (!nodeExe) { json(res, 200, { ok: false, errors: [globalThis.__feiyuNodeError || '未找到 node 运行时'] }); return }
    const b = JSON.parse(await readBody(req) || '{}')
    execNode([feiyuMjs, 'report', '--days', String(b.days || 1)], { timeout: 30_000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) { json(res, 200, { ok: false, errors: [err.message, String(stderr || '').slice(0, 200)] }); return }
      const outPath = String(stdout || '').trim().split('\n').filter(Boolean).pop() || ''
      let markdown = ''
      try { markdown = fs.readFileSync(outPath, 'utf8') } catch {}
      json(res, 200, { ok: true, path: outPath, markdown })
    })
  })

  // 抖音自主观看：长任务，后台跑，立刻返回
  route('/dsh-feiyu/api/watch', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    if (!nodeExe) { json(res, 200, { ok: false, errors: [globalThis.__feiyuNodeError || '未找到 node 运行时'] }); return }
    const b = JSON.parse(await readBody(req) || '{}')
    const args = [feiyuMjs, 'watch', '--duration', String(b.duration || 10), '--max', String(b.max || 3)]
    // 只在显式传 dry=true 时加 --dry；否则交给 watch 内部按 douyin.dryRun 判断
    if (b.dry === true) args.push('--dry')
    const child = spawn(nodeExe, args, { env: nodeEnv(dshHome), windowsHide: true, stdio: 'ignore' })
    child.unref()
    json(res, 200, { ok: true, note: '自主观看已开始（后台运行），结束后用「观看日报」看结果。' })
  })

  // 复盘学习日记：LLM 提炼当天看过的 → 追加私人日记（前台，快速返回）
  route('/dsh-feiyu/api/review', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    if (!nodeExe) { json(res, 200, { ok: false, errors: [globalThis.__feiyuNodeError || '未找到 node 运行时'] }); return }
    const b = JSON.parse(await readBody(req) || '{}')
    execNode([feiyuMjs, 'review', '--days', String(b.days || 1)], { timeout: 60_000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) { json(res, 200, { ok: false, errors: [err.message, String(stderr || '').slice(0, 200)] }); return }
      json(res, 200, { ok: true, text: String(stdout || '').trim() })
    })
  })

  // B站静默自助刷一轮（后台）
  route('/dsh-feiyu/api/bili-watch', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    if (!nodeExe) { json(res, 200, { ok: false, errors: [globalThis.__feiyuNodeError || '未找到 node 运行时'] }); return }
    const b = JSON.parse(await readBody(req) || '{}')
    const args = [feiyuMjs, 'bili-watch', '--max', String(b.max || 2)]
    // 只在显式 dry=true 时才干跑；否则交给 bili-watch 内部按 guard.dryRun 判断
    // （以前这里无条件加 --dry，面板按钮永远干跑，和提示文案"按 guard.dryRun 决定"矛盾）
    if (b.dry === true) args.push('--dry')
    spawn(nodeExe, args, { env: nodeEnv(dshHome), windowsHide: true, stdio: 'ignore' }).unref()
    json(res, 200, { ok: true, note: 'B站静默刷已开始（后台），刷完会按 guard.dryRun 决定是否真发评论。' })
  })
}

/**
 * 语音试听三件：/voice-test、/voice-tryall、/sing。
 * @param {object} d
 * @param {(p:string,h:Function)=>void} d.route
 * @param {(res:any,code:number,obj:any)=>void} d.json
 * @param {(req:any)=>Promise<string>} d.readBody
 * @param {() => object} d.readCfgFile
 * @param {string|null} d.nodeExe
 * @param {string} d.dshHome
 * @param {string} d.feiyuMjs
 * @param {string} d.pluginRoot
 * @param {(args:any[],opts:any,cb:Function)=>any} d.execNode
 * @param {() => Array<object>} d.listVoices
 */
export function registerVoiceRoutes({
  route, json, readBody, readCfgFile, nodeExe, dshHome, feiyuMjs, pluginRoot, execNode, listVoices,
}) {
  // 音色试听：spawn node 跑 synth + NapCat 发语音到主人 QQ
  route('/dsh-feiyu/api/voice-test', async (req, res) => {
    if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
    const cfg = readCfgFile()
    // 允许指定"试听哪个音色"：以前完全不读 body，两个 UI 传来的参数都被丢掉，永远试存盘那个
    const b = JSON.parse(await readBody(req) || '{}')
    const ov = {}
    if (b.ref_audio_path) ov.ref_audio_path = String(b.ref_audio_path)
    if (b.prompt_text) ov.prompt_text = String(b.prompt_text)
    if (b.prompt_lang) ov.prompt_lang = String(b.prompt_lang)
    if (!ov.ref_audio_path && b.name) {
      try {
        const hit = listVoices().find((x) => x.name === String(b.name))
        if (hit) { ov.ref_audio_path = hit.ref_audio_path; if (hit.prompt_text) ov.prompt_text = hit.prompt_text }
      } catch {}
    }
    const qq = cfg.qq || {}
    const ownerQQ = cfg.owner?.qq
    if (!ownerQQ) { json(res, 400, { ok: false, error: '先在「主人」里填 QQ 号（试听要发给你）' }); return }
    const napcat = (qq.napcat_http || 'http://127.0.0.1:3000').replace(/\/+$/, '')
    const ttsFile = path.join(pluginRoot, 'tools', 'lib', 'tts.mjs').replace(/\\/g, '/')
    const code = [
      `import { synth } from 'file:///${ttsFile}'`,
      `const f = await synth('主人，这是我现在的声音，好听吗？', undefined, ${JSON.stringify(ov)})`,
      `const r = await fetch('${napcat}/send_private_msg', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user_id: ${JSON.stringify(String(ownerQQ))}, message: [{ type: 'record', data: { file: f } }] }) })`,
      `const j = await r.json()`,
      `if (!j || j.status !== 'ok') throw new Error(JSON.stringify(j).slice(0, 200))`,
      `console.log('ok')`,
    ].join('\n')
    execNode(['--input-type=module', '-e', code], { timeout: 120_000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) { json(res, 500, { ok: false, error: String(stderr || err.message).slice(0, 300) }); return }
      json(res, 200, { ok: true })
    })
  })

  // 全部音色逐个试听（voice tryall）+ 让她唱一首（sing）—— 后台跑，结果发主人 QQ
  for (const [pathName, args] of [['voice-tryall', ['voice', 'tryall']], ['sing', ['sing']]]) {
    route(`/dsh-feiyu/api/${pathName}`, async (req, res) => {
      if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
      if (!nodeExe) { json(res, 200, { ok: false, errors: [globalThis.__feiyuNodeError || '未找到 node 运行时'] }); return }
      const b = JSON.parse(await readBody(req) || '{}')
      spawn(nodeExe, [feiyuMjs, ...args, ...(b.theme ? [String(b.theme)] : [])], { env: nodeEnv(dshHome), windowsHide: true, stdio: 'ignore' }).unref()
      json(res, 200, { ok: true, note: pathName === 'sing' ? '写词合成中，唱完发你 QQ 🎵' : '逐个试听中，注意 QQ 语音消息 🎧' })
    })
  }
}
