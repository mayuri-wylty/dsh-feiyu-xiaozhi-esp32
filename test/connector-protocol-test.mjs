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
import { replaceOutboxDb, closeAllStateDbs } from '../core/infra/state-db.js'
import { createOutbox } from '../core/infra/outbox.js'
import { processQqEvent } from '../core/brain/qq-decision.mjs'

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

test.after(() => {
  closeAllStateDbs()
  fs.rmSync(TMP, { recursive: true, force: true })
})
