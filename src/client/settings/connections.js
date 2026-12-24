import { useCallback, useEffect, useRef, useState } from '../lib/react.js'
import { api, apiRetry } from '../lib/api.js'

export const CONN_API = {
  list: '/connections',
  check: '/connections/check',
  qrcode: '/qq/qrcode',
  douyinLogin: '/douyin/login',
  cookie: '/cookie',
}

export const CONN_LABELS = { bilibili: 'B站', douyin: '抖音', qq: 'QQ', wechat: '微信', esp32: 'ESP32' }

export function deriveConnections(raw, platforms) {
  const r = raw && typeof raw === 'object' ? raw : {}
  const row = (id, state, summary) => ({ id, label: CONN_LABELS[id], state, summary })
  const out = []

  const b = r.bilibili || {}
  if (b.loggedIn === true) out.push(row('bilibili', 'ok', '已登录' + (b.name ? '：' + b.name : '') + (b.mid ? '（' + b.mid + '）' : '')))
  else if (b.loggedIn === false) out.push(row('bilibili', 'warn', '未登录或 cookie 失效' + (b.error ? '：' + b.error : '')))
  else out.push(row('bilibili', 'unknown', '未检测' + (b.configured === false ? '（还没填 cookie）' : '')))

  const d = r.douyin || {}
  const dl = d.login || {}
  if (dl.state === 'waiting') out.push(row('douyin', 'warn', '等待扫码登录'))
  else if (d.loggedIn === true) out.push(row('douyin', 'ok', '已登录' + (d.nickname ? '：' + d.nickname : '')))
  else if (d.loggedIn === false) {
    const why = d.error || (dl.state === 'error' ? dl.error : '')
    out.push(row('douyin', d.configured && why ? 'warn' : 'off', '未登录' + (why ? '：' + why : '')))
  } else out.push(row('douyin', 'unknown', '未检测'))

  const q = r.qq || {}
  if (!r.qq) out.push(row('qq', 'unknown', '未检测'))
  else if (!(q.gateway && q.gateway.ok)) out.push(row('qq', 'off', '网关未启动'))
  else if (q.loggedIn === true) out.push(row('qq', 'ok', '已登录：' + (q.nickname || '') + (q.uin ? '（' + q.uin + '）' : '')))
  else if (q.loggedIn === false) out.push(row('qq', 'warn', '网关在线但未登录' + (q.error ? '：' + q.error : '')))
  else out.push(row('qq', 'unknown', '未检测'))

  const w = r.wechat || {}
  out.push(!r.wechat ? row('wechat', 'unknown', '未检测') : w.alive ? row('wechat', 'ok', '运行中') : row('wechat', 'off', '未运行'))

  const e = r.esp32 || {}
  const espOn = platforms && typeof platforms.esp32 === 'boolean' ? platforms.esp32 : e.enabled !== false
  if (espOn === false) out.push(row('esp32', 'off', '网关已停'))
  else if (e.running === true) out.push(row('esp32', 'ok', '通道运行中' + (Array.isArray(e.devices) ? '，在线设备 ' + e.devices.length : '')))
  else if (e.running === false || e.enabled !== undefined) out.push(row('esp32', 'warn', '未运行'))
  else out.push(row('esp32', 'unknown', '未检测'))
  return out
}

export function createLoginFlow(opts) {
  const call = opts.call
  const onState = opts.onState
  const schedule = opts.schedule || setTimeout
  const clear = opts.clear || clearTimeout
  const intervalMs = opts.intervalMs || 2000
  let timer = null; let dead = false; let gen = 0
  const halt = () => { gen++; if (timer != null) { clear(timer); timer = null } }
  const errState = (e) => ({ state: 'error', error: (e && e.message) || String(e) })
  const arm = (g) => {
    timer = schedule(async () => {
      timer = null
      if (dead || g !== gen) return
      let r
      try { r = await call(CONN_API.douyinLogin) } catch (e) { r = errState(e) }
      if (dead || g !== gen) return
      onState(r)
      if (r.state === 'waiting') arm(g)
    }, intervalMs)
  }
  return {
    watch() { if (dead) return; halt(); arm(gen) },
    async start() {
      if (dead) return; halt(); const g = gen
      let r
      try { r = await call(CONN_API.douyinLogin, { method: 'POST', body: JSON.stringify({ action: 'start' }) }) } catch (e) { r = errState(e) }
      if (dead || g !== gen) return
      onState(r)
      if (r.state === 'waiting') arm(g)
    },
    async cancel() {
      halt()
      let r
      try { r = await call(CONN_API.douyinLogin, { method: 'POST', body: JSON.stringify({ action: 'cancel' }) }) } catch (e) { r = errState(e) }
      if (!dead) onState(r)
    },
    stop() { dead = true; halt() },
  }
}

export function useConnections(initialRaw) {
  const [raw, setRaw] = useState(initialRaw || null)
  const [busy, setBusy] = useState('')
  const [qr, setQr] = useState(null)
  const [login, setLogin] = useState(null)
  const [ck, setCk] = useState({ sessdata: '', bili_jct: '', buvid3: '' })
  const [ckOpen, setCkOpen] = useState(false)
  const [msg, setMsg] = useState(null)
  const flowRef = useRef(null)
  const alive = useRef(true)

  const seed = useCallback((j) => {
    if (!j || !alive.current) return
    setRaw(j)
    const dl = j.douyin && j.douyin.login
    if (dl) {
      setLogin(dl)
      if (dl.state === 'waiting' && flowRef.current) flowRef.current.watch()
    }
  }, [])

  const loadQr = useCallback(async () => {
    try { const q = await api(CONN_API.qrcode); if (alive.current) setQr(q) } catch {}
  }, [])

  const load = useCallback(async () => {
    try {
      const j = await apiRetry(CONN_API.list)
      if (!alive.current) return
      seed(j)
      if (j.qq && j.qq.qr && j.qq.qr.exists) loadQr()
    } catch {}
  }, [seed, loadQr])

  if (!flowRef.current) {
    flowRef.current = createLoginFlow({
      call: api,
      onState: (r) => { if (alive.current) { setLogin(r); if (r && r.state === 'ok') load() } },
    })
  }

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; flowRef.current.stop() }
  }, [])

  const check = async (target) => {
    setBusy('check:' + target); setMsg(null)
    try {
      const j = await api(CONN_API.check, { method: 'POST', body: JSON.stringify({ target }) })
      if (!alive.current) return
      setRaw((prev) => Object.assign({}, prev || {}, { [target]: j.result || (prev || {})[target] }))
      if (target === 'qq') loadQr()
    } catch (e) { if (alive.current) setMsg({ err: true, text: CONN_LABELS[target] + ' 检测失败：' + ((e && e.message) || e) }) }
    finally { if (alive.current) setBusy('') }
  }

  const saveCookie = async () => {
    setBusy('cookie'); setMsg(null)
    try {
      const r = await api(CONN_API.cookie, { method: 'POST', body: JSON.stringify({ sessdata: ck.sessdata.trim(), bili_jct: ck.bili_jct.trim(), buvid3: ck.buvid3.trim() }) })
      if (!alive.current) return
      setCk({ sessdata: '', bili_jct: '', buvid3: '' })
      setCkOpen(false)
      setMsg({ err: false, text: r.detail || 'B站 Cookie 已保存' })
      await load()
    } catch (e) { if (alive.current) setMsg({ err: true, text: 'Cookie 保存失败：' + ((e && e.message) || e) }) }
    finally { if (alive.current) setBusy('') }
  }

  return { raw, seed, load, loadQr, qr, login, ck, setCk, ckOpen, setCkOpen, busy, msg, check, saveCookie, startDouyin: () => flowRef.current.start(), cancelDouyin: () => flowRef.current.cancel() }
}
