import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { getConnectorToken, resetConnectorToken } from '../lib/connector-auth.js'
import { createConnectorDispatcher } from '../lib/connector-dispatcher.js'
import {
  registerConnectorRoutes,
  getConnectorHealthSummary,
  clearConnectorHeartbeats,
} from '../lib/routes/connector.js'
import { replaceOutboxDb, ackOutboxItem, closeAllStateDbs } from '../core/infra/state-db.js'
import { createOutbox } from '../core/infra/outbox.js'
import { processQqEvent } from '../core/brain/qq-decision.mjs'
import { translateInbound, sendOutboxItem, connectorRequest } from '../connectors/qq/index.mjs'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-conn-proto-'))
const DB_PATH = path.join(TMP, 'feiyu-state.sqlite')
const TOKEN = resetConnectorToken('test-connector-secret-token-v5')

const routes = new Map()
const inboundEvents = []
registerConnectorRoutes((p, h) => routes.set(p, h), {
  dbPath: DB_PATH,
  onInbound: (ev) => inboundEvents.push(ev),
})

function makeReq({ method = 'GET', url = '/', host = '127.0.0.1:3080', remoteAddress = '127.0.0.1', token, body = '' } = {}) {
  const headers = { host }
  if (token !== undefined) headers['x-feiyu-connector-token'] = token
  const handlers = {}
  const req = {
    method,
    url,
    headers,
    socket: { remoteAddress },
    on(ev, fn) { (handlers[ev] ||= []).push(fn); return req },
    destroy() {},
  }
  setImmediate(() => {
    if (body) for (const fn of handlers.data || []) fn(Buffer.from(body))
    for (const fn of handlers.end || []) fn()
  })
  return req
}

function makeRes() {
  const res = {
    statusCode: 0,
    headers: {},
    body: '',
    writeHead(code, h) { res.statusCode = code; res.headers = h || {} },
    end(b) { res.body = b === undefined ? '' : String(b) },
  }
  return res
}

async function call(rawUrl, opts = {}) {
  const pathname = new URL(rawUrl, 'http://127.0.0.1').pathname
  const handler = routes.get(pathname)
  assert.ok(handler, `missing route ${pathname}`)
  const res = makeRes()
  await handler(makeReq({ url: rawUrl, ...opts }), res)
  return { status: res.statusCode, json: JSON.parse(res.body) }
}

test('N21 connector protocol: 无 Token / 错 Token / 非回环全部拒绝', async () => {
  const rNo = await call('/dsh-feiyu/api/connector/inbound', { method: 'POST', body: '{}' })
  assert.equal(rNo.status, 401)
  const rBad = await call('/dsh-feiyu/api/connector/outbox', { method: 'GET', token: 'wrong' })
  assert.equal(rBad.status, 403)
  const rLan = await call('/dsh-feiyu/api/connector/heartbeat', {
    method: 'POST',
    host: '192.168.1.10:3080',
    remoteAddress: '192.168.1.10',
    token: getConnectorToken(),
    body: '{}',
  })
  assert.equal(rLan.status, 403)
  // P2-1 Fail-Closed: socket.remoteAddress 缺失或为空时必须拒绝
  const rNoRemote = await call('/dsh-feiyu/api/connector/heartbeat', {
    method: 'POST',
    host: '127.0.0.1:3080',
    remoteAddress: '',
    token: getConnectorToken(),
    body: '{}',
  })
  assert.equal(rNoRemote.status, 403)
})

test('N21 connector protocol: inbound 幂等入库 + outbox 仅拉 approved + ack + heartbeat', async () => {
  clearConnectorHeartbeats()
  replaceOutboxDb([
    { id: 'c-pend', status: 'pending', platform: 'wechat', createdAt: 1, draftText: '不能拉' },
    { id: 'c-appr', status: 'approved', platform: 'wechat', createdAt: 2, draftText: '可以拉' },
  ], { dbPath: DB_PATH })

  const payload = JSON.stringify({
    platform: 'wechat',
    event_id: 'wx:evt:1',
    kind: 'message',
    sender: 'wxid_demo',
    content: 'hi',
    ts: 1767000000000,
  })
  const in1 = await call('/dsh-feiyu/api/connector/inbound', { method: 'POST', token: TOKEN, body: payload })
  assert.equal(in1.status, 200)
  assert.equal(in1.json.deduplicated, false)
  assert.equal(inboundEvents.length, 1)

  const in2 = await call('/dsh-feiyu/api/connector/inbound', { method: 'POST', token: TOKEN, body: payload })
  assert.equal(in2.status, 200)
  assert.equal(in2.json.deduplicated, true)
  assert.equal(inboundEvents.length, 1)

  const out1 = await call('/dsh-feiyu/api/connector/outbox?platform=wechat&limit=5', { method: 'GET', token: TOKEN })
  assert.equal(out1.status, 200)
  assert.deepEqual(out1.json.items.map((x) => x.id), ['c-appr'])

  const ackFail = await call('/dsh-feiyu/api/connector/outbox/ack', {
    method: 'POST',
    token: TOKEN,
    body: JSON.stringify({ id: 'c-appr', ok: false, error: 'rate limit' }),
  })
  assert.equal(ackFail.status, 200)
  assert.equal(ackFail.json.retry_count, 1)
  assert.equal(ackFail.json.last_error, 'rate limit')

  const ackOk = await call('/dsh-feiyu/api/connector/outbox/ack', {
    method: 'POST',
    token: TOKEN,
    body: JSON.stringify({ id: 'c-appr', ok: true, external_msg_id: 'wx-msg-99' }),
  })
  assert.equal(ackOk.status, 200)
  assert.equal(ackOk.json.status, 'sent')
  assert.equal(ackOk.json.external_msg_id, 'wx-msg-99')

  const out2 = await call('/dsh-feiyu/api/connector/outbox?platform=wechat&limit=5', { method: 'GET', token: TOKEN })
  assert.equal(out2.json.items.length, 0)

  const hb = await call('/dsh-feiyu/api/connector/heartbeat', {
    method: 'POST',
    token: TOKEN,
    body: JSON.stringify({ platform: 'wechat', pid: 4321, state: 'running', account: 'demo-wx', last_error: '' }),
  })
  assert.equal(hb.status, 200)
  const summary = getConnectorHealthSummary()
  assert.equal(summary.total, 1)
  assert.equal(summary.online, 1)
  assert.equal(summary.platforms.wechat.healthy, true)
  assert.equal(summary.platforms.wechat.pid, 4321)
})

test('N21+P0 端到端闭环: inbound -> dispatcher 决策入 outbox(pending) -> approve(queued) -> outbox 拉取 -> ack(sent)', async () => {
  const prevDataDir = process.env.FEIYU_DATA_DIR
  const e2eDir = path.join(TMP, 'e2e')
  const e2eDb = path.join(e2eDir, 'feiyu-state.sqlite')
  fs.mkdirSync(e2eDir, { recursive: true })
  process.env.FEIYU_DATA_DIR = e2eDir
  try {
    const outbox = createOutbox({
      filePath: path.join(e2eDir, 'queue.jsonl'),
      rejectionsPath: path.join(e2eDir, 'rejections.jsonl'),
      deliver: async () => ({ ok: true, queued: true, delivered: false }),
    })
    const seenSse = []
    const dispatcher = createConnectorDispatcher({
      outbox,
      readCfgFile: () => ({ platforms: { qq: true, douyin: true } }),
      broadcast: (eventName, payload) => seenSse.push({ eventName, payload }),
      qqProcessor: (ev, opts) => processQqEvent(ev, { ...opts, chatFn: async () => ({ content: '收到啦主人！' }) }),
    })

    const e2eRoutes = new Map()
    let pendingDispatch = Promise.resolve()
    registerConnectorRoutes((p, h) => e2eRoutes.set(p, h), {
      dbPath: e2eDb,
      onInbound: (ev) => { pendingDispatch = dispatcher.dispatch(ev) },
    })

    const callE2e = async (rawUrl, opts = {}) => {
      const pathname = new URL(rawUrl, 'http://127.0.0.1').pathname
      const res = makeRes()
      await e2eRoutes.get(pathname)(makeReq({ url: rawUrl, token: TOKEN, ...opts }), res)
      return { status: res.statusCode, json: JSON.parse(res.body) }
    }

    const inRes = await callE2e('/dsh-feiyu/api/connector/inbound', {
      method: 'POST',
      body: JSON.stringify({
        platform: 'qq',
        event_id: 'qq:p:e2e-1',
        kind: 'private_message',
        sender: '10001',
        content: '在吗？',
        ts: 1767000100000,
        raw_ref: { message_type: 'private', user_id: '10001', self_id: '99999', message_id: 'e2e-1' },
      }),
    })
    assert.equal(inRes.status, 200)
    assert.equal(inRes.json.deduplicated, false)
    await pendingDispatch
    assert.equal(seenSse.length, 1)
    assert.equal(seenSse[0].eventName, 'connector:inbound')

    // 入站后草稿进入 pending，审稿前 Connector 绝不能拉取到
    const pendingList = outbox.list({ status: 'pending', platform: 'qq' }).items
    assert.equal(pendingList.length, 1)
    assert.equal(pendingList[0].draftText, '收到啦主人！')
    const beforeApprove = await callE2e('/dsh-feiyu/api/connector/outbox?platform=qq&limit=5', { method: 'GET' })
    assert.equal(beforeApprove.json.items.length, 0)

    // 审稿 approve 返回 queued:true，状态保持 approved 供 Connector 拉取
    const appRes = await outbox.approve(pendingList[0].id)
    assert.equal(appRes.ok, true)
    assert.equal(appRes.queued, true)
    assert.equal(appRes.delivered, false)
    assert.equal(appRes.item.status, 'approved')

    const claimed = await callE2e('/dsh-feiyu/api/connector/outbox?platform=qq&limit=5', { method: 'GET' })
    assert.equal(claimed.json.items.length, 1)
    assert.equal(claimed.json.items[0].id, pendingList[0].id)

    const ackRes = await callE2e('/dsh-feiyu/api/connector/outbox/ack', {
      method: 'POST',
      body: JSON.stringify({ id: pendingList[0].id, ok: true, external_msg_id: 'qq-msg-777' }),
    })
    assert.equal(ackRes.status, 200)
    assert.equal(ackRes.json.status, 'sent')
    assert.equal(ackRes.json.external_msg_id, 'qq-msg-777')

    const afterAck = await callE2e('/dsh-feiyu/api/connector/outbox?platform=qq&limit=5', { method: 'GET' })
    assert.equal(afterAck.json.items.length, 0)
  } finally {
    if (prevDataDir === undefined) delete process.env.FEIYU_DATA_DIR
    else process.env.FEIYU_DATA_DIR = prevDataDir
  }
})

test('P0-1 + P2-2 + P2-3: 并发 ack 防 Lost Update、clear 保护 approved、异步 rejection 兜底、对象型 sender 归一化', async () => {
  const prevDataDir = process.env.FEIYU_DATA_DIR
  const raceDir = path.join(TMP, 'race')
  const raceDb = path.join(raceDir, 'feiyu-state.sqlite')
  fs.mkdirSync(raceDir, { recursive: true })
  process.env.FEIYU_DATA_DIR = raceDir
  try {
    let releaseDeliver = null
    const deliverStarted = new Promise((resolve) => {
      // 稍后在 deliverFn 里 resolve
      globalThis.__feiyuRaceStarted = resolve
    })
    const outbox = createOutbox({
      filePath: path.join(raceDir, 'queue.jsonl'),
      rejectionsPath: path.join(raceDir, 'rejections.jsonl'),
      deliver: async () => {
        globalThis.__feiyuRaceStarted?.()
        await new Promise((resolve) => { releaseDeliver = resolve })
        return { ok: true, queued: true, delivered: false }
      },
    })

    const itemRace = outbox.enqueue({ platform: 'qq', targetId: 'qq:10001', draftText: '并发竞态消息' })
    const itemKeep = outbox.enqueue({ platform: 'qq', targetId: 'qq:10002', draftText: '待派发保护消息' })
    const itemRej = outbox.enqueue({ platform: 'qq', targetId: 'qq:10003', draftText: '可清理驳回消息' })
    outbox.reject(itemRej.id, { reason: '测试驳回' })

    // 在 itemRace.approve() await deliverFn 期间：
    // 1) Connector 抢先完成了 itemRace 的 ack(sent)
    // 2) 新消息入队 + batch('clear') 清理终态
    const approvePromise = outbox.approve(itemRace.id)
    await deliverStarted
    const ackRes = ackOutboxItem(itemRace.id, { ok: true, external_msg_id: 'qq-race-999' }, { dbPath: raceDb })
    assert.equal(ackRes.status, 'sent')
    outbox.enqueue({ platform: 'qq', targetId: 'qq:10004', draftText: '窗口期新草稿' })

    releaseDeliver()
    const finalApprove = await approvePromise
    assert.equal(finalApprove.ok, true)
    assert.equal(finalApprove.item.status, 'sent', 'approve 返回 queued:true 时绝不得把已被 ack 的 sent 覆写回 approved')
    assert.equal(finalApprove.item.external_msg_id, 'qq-race-999')
    assert.equal(outbox.get(itemRace.id).status, 'sent')

    // 将 itemKeep 置为 approved，然后 batch('clear') 必须同时保护 pending 和 approved
    const keepOutbox = createOutbox({
      filePath: path.join(raceDir, 'queue.jsonl'),
      rejectionsPath: path.join(raceDir, 'rejections.jsonl'),
      deliver: async () => ({ ok: true, queued: true, delivered: false }),
    })
    const keepApp = await keepOutbox.approve(itemKeep.id)
    assert.equal(keepApp.item.status, 'approved')
    const cleared = keepOutbox.batch({ action: 'clear' })
    assert.equal(cleared.ok, true)
    assert.equal(keepOutbox.get(itemKeep.id)?.status, 'approved', 'batch clear 绝不能误删 approved 待派发任务')
    assert.equal(keepOutbox.get(itemRej.id), null, '已驳回终态应正常清理')

    // P2-2: 异步 onInbound reject 不得导致路由崩溃或产生未处理拒绝
    const rejRoutes = new Map()
    registerConnectorRoutes((p, h) => rejRoutes.set(p, h), {
      dbPath: raceDb,
      onInbound: async () => { throw new Error('async boom') },
    })
    const rejRes = makeRes()
    await rejRoutes.get('/dsh-feiyu/api/connector/inbound')(makeReq({
      method: 'POST',
      url: '/dsh-feiyu/api/connector/inbound',
      token: TOKEN,
      body: JSON.stringify({ platform: 'qq', event_id: 'qq:p:async-err', content: 'boom' }),
    }), rejRes)
    assert.equal(rejRes.statusCode, 200)
    await new Promise((r) => setImmediate(r))

    // P2-3: 对象型 sender 不产生 "[object Object]"
    const seen = {}
    const objDispatcher = createConnectorDispatcher({
      outbox: keepOutbox,
      readCfgFile: () => ({ platforms: { qq: true, douyin: true } }),
      douyinDecider: async (arg) => { seen.ownerKey = arg.ownerKey; return { reply: '收到啦' } },
      douyinEnqueuer: (arg) => { seen.targetLabel = arg.targetLabel; return { id: 'dy-1' } },
      qqProcessor: async (ev) => { seen.qqSender = ev.sender; return { ok: true } },
    })
    await objDispatcher.dispatch({ platform: 'douyin', content: '你好', sender: { id: 'dy_42', name: '小明' }, raw_ref: { sec_uid: 'sec_1' } })
    assert.equal(seen.ownerKey, 'dy_42')
    assert.equal(seen.targetLabel, '小明')
    await objDispatcher.dispatch({ platform: 'qq', content: 'hi', sender: { id: '10001', name: '小白' }, raw_ref: { user_id: '10001' } })
    assert.equal(seen.qqSender, '10001')
  } finally {
    delete globalThis.__feiyuRaceStarted
    if (prevDataDir === undefined) delete process.env.FEIYU_DATA_DIR
    else process.env.FEIYU_DATA_DIR = prevDataDir
  }
})

test('P1-3 + P1-4: QQ at_me/reply_id 入站透传、富媒体/气泡出站与 editedText 覆盖、403 自动重读 Token 文件', async () => {
  const prevDataDir = process.env.FEIYU_DATA_DIR
  const dir = path.join(TMP, 'qq-parity')
  fs.mkdirSync(dir, { recursive: true })
  process.env.FEIYU_DATA_DIR = dir
  try {
    // 1) 入站 OneBot 数组消息：正确提取 at_me / reply_id / marks
    const inboundArr = translateInbound({
      post_type: 'message',
      message_type: 'group',
      self_id: 99999,
      user_id: 10001,
      group_id: 555666,
      message_id: 778899,
      time: 1767000200,
      message: [
        { type: 'reply', data: { id: '445566' } },
        { type: 'at', data: { qq: '99999' } },
        { type: 'text', data: { text: ' 帮我看看这句' } },
        { type: 'face', data: { id: 12 } },
      ],
    })
    assert.equal(inboundArr.raw_ref.at_me, true)
    assert.equal(inboundArr.raw_ref.reply_id, '445566')
    assert.ok(inboundArr.raw_ref.marks.includes('【引用回复了一条消息】'))
    assert.ok(inboundArr.raw_ref.marks.includes('【QQ表情】'))

    // CQ 字符串消息兜底解析
    const inboundCq = translateInbound({
      post_type: 'message',
      message_type: 'group',
      self_id: 99999,
      user_id: 10002,
      group_id: 555666,
      message_id: 778900,
      message: '[CQ:reply,id=-1234][CQ:at,qq=99999] 在嘛',
    })
    assert.equal(inboundCq.raw_ref.at_me, true)
    assert.equal(inboundCq.raw_ref.reply_id, '-1234')

    // 2) processQqEvent -> outbox -> sendOutboxItem：未改稿按 voiceParts -> bubbles -> sticker 发送
    const outbox = createOutbox({
      filePath: path.join(dir, 'queue.jsonl'),
      rejectionsPath: path.join(dir, 'rejections.jsonl'),
      deliver: async () => ({ ok: true, queued: true, delivered: false }),
    })
    const res = await processQqEvent(inboundArr, {
      outbox,
      chatFn: async () => ({ content: '第一句在这儿！第二句也给你听～' }),
    })
    assert.equal(res.ok, true)
    const stored = outbox.get(res.outboxId)
    assert.ok(Array.isArray(stored.meta?.bubbles) && stored.meta.bubbles.length >= 1)

    const richCalls = []
    const richItem = {
      id: 'rich-1',
      targetId: 'qq-group:555666',
      draftText: '总文案',
      meta: {
        voiceParts: ['C:\\tmp\\voice1.wav'],
        bubbles: ['第一条气泡', '第二条气泡'],
        sticker: 'C:\\tmp\\happy.png',
      },
    }
    const richSend = await sendOutboxItem(richItem, {
      bubbleDelayMs: 0,
      callApi: async (action, payload) => {
        richCalls.push({ action, payload })
        return { ok: true, external_msg_id: String(richCalls.length) }
      },
    })
    assert.equal(richSend.ok, true)
    assert.equal(richSend.external_msg_id, '4')
    assert.deepEqual(
      richCalls.map((c) => `${c.action}:${c.payload.message[0].type}`),
      ['send_group_msg:record', 'send_group_msg:text', 'send_group_msg:text', 'send_group_msg:image'],
    )
    assert.equal(richCalls[0].payload.message[0].data.file, 'file:///C:/tmp/voice1.wav')
    assert.equal(richCalls[3].payload.message[0].data.file, 'file:///C:/tmp/happy.png')

    // 3) 人工改稿 editedText 必须优先覆盖旧草稿 meta（不发旧 voiceParts / bubbles / sticker）
    const editedCalls = []
    const editedSend = await sendOutboxItem(
      { ...richItem, editedText: '人工定稿内容' },
      {
        bubbleDelayMs: 0,
        callApi: async (action, payload) => {
          editedCalls.push({ action, payload })
          return { ok: true, external_msg_id: 'ed-1' }
        },
      },
    )
    assert.equal(editedSend.ok, true)
    assert.equal(editedCalls.length, 1)
    assert.deepEqual(editedCalls[0].payload.message, [{ type: 'text', data: { text: '人工定稿内容' } }])

    // 4) 403 Token 漂移自恢复：重读 FEIYU_CONNECTOR_TOKEN_FILE 后重试一次成功
    const tokenFile = path.join(dir, '.connector-token')
    fs.writeFileSync(tokenFile, 'new-host-token', 'utf8')
    let curToken = 'stale-token'
    const seenTokens = []
    const recovery = await connectorRequest('GET', '/dsh-feiyu/api/connector/outbox?platform=qq', undefined, {
      baseUrl: 'http://127.0.0.1:3080',
      tokenFile,
      getToken: () => curToken,
      setToken: (t) => { curToken = t },
      fetchFn: async (_url, init) => {
        const t = init.headers['X-Feiyu-Connector-Token']
        seenTokens.push(t)
        if (t !== 'new-host-token') {
          return { ok: false, status: 403, text: async () => JSON.stringify({ error: 'forbidden' }) }
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, items: [] }) }
      },
    })
    assert.equal(recovery.ok, true)
    assert.deepEqual(seenTokens, ['stale-token', 'new-host-token'])
    assert.equal(curToken, 'new-host-token')
  } finally {
    if (prevDataDir === undefined) delete process.env.FEIYU_DATA_DIR
    else process.env.FEIYU_DATA_DIR = prevDataDir
  }
})

test.after(() => {
  closeAllStateDbs()
  fs.rmSync(TMP, { recursive: true, force: true })
})
