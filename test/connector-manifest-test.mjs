import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import {
  validateConnectorManifest,
  loadConnectorManifests,
  buildConnectorEnv,
} from '../lib/connector-manifest.js'
import { persistConnectorToken, resolveConnectorTokenFile } from '../lib/connector-auth.js'
import { createChannelRegistry } from '../lib/channels.js'

test('N22 connector-manifest: 解析有效 manifest、拦截非法与路径穿越', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-manifest-'))
  try {
    const validDir = path.join(dir, 'qq')
    fs.mkdirSync(validDir, { recursive: true })
    fs.writeFileSync(path.join(validDir, 'manifest.json'), JSON.stringify({
      name: 'qq-connector',
      platform: 'qq',
      runtime: 'node',
      entry: 'index.mjs',
      args: ['--ws'],
      env: { FOO: 'bar' },
      health_timeout_ms: 45000,
    }))
    const badDir = path.join(dir, 'bad')
    fs.mkdirSync(badDir, { recursive: true })
    fs.writeFileSync(path.join(badDir, 'manifest.json'), JSON.stringify({
      name: 'bad-connector',
      platform: 'bad',
      runtime: 'ruby',
      entry: '../escape.rb',
    }))

    const loaded = loadConnectorManifests({ connectorsDir: dir })
    assert.equal(loaded.manifests.length, 1)
    assert.equal(loaded.errors.length, 1)
    assert.equal(loaded.manifests[0].platform, 'qq')

    const traversal = validateConnectorManifest({ name: 'x', platform: 'x', runtime: 'node', entry: '../a.js' }, validDir)
    assert.equal(traversal.ok, false)

    const env = buildConnectorEnv(loaded.manifests[0], {
      connectorUrl: 'http://127.0.0.1:3080/',
      connectorToken: 'tok-xyz',
      dataDir: 'C:/tmp/feiyu-data',
      baseEnv: { PATH: 'C:/bin' },
    })
    assert.equal(env.FEIYU_CONNECTOR_URL, 'http://127.0.0.1:3080')
    assert.equal(env.FEIYU_CONNECTOR_TOKEN, 'tok-xyz')
    assert.equal(env.FEIYU_CONNECTOR_TOKEN_FILE, path.join(path.resolve('C:/tmp/feiyu-data'), '.connector-token'))
    assert.equal(env.FEIYU_DATA_DIR, 'C:/tmp/feiyu-data')
    assert.equal(env.FOO, 'bar')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('N22 channels: registerManifestChannel 复用开关驱动启停并注入 env', async () => {
  const spawns = []
  let cfg = { platforms: { qq: true } }
  const reg = createChannelRegistry({
    readCfg: () => cfg,
    writeCfg: (next) => { cfg = next },
    channels: {},
    log: () => {},
  })
  const fakeChild = {
    pid: 999,
    exitCode: null,
    signalCode: null,
    on() {},
    kill() { fakeChild.exitCode = 0 },
  }
  const r = reg.registerManifestChannel({
    name: 'qq-connector',
    platform: 'qq',
    runtime: 'node',
    entry: 'index.mjs',
  }, {
    dir: path.resolve('connectors/qq'),
    connectorUrl: 'http://127.0.0.1:3080',
    connectorToken: 'tok-test',
    dataDir: '/tmp/data',
    spawn: (bin, args, opts) => {
      spawns.push({ bin, args, opts })
      return fakeChild
    },
  })
  assert.equal(r.ok, true)
  const rec1 = await reg.reconcile('qq', { force: true })
  assert.equal(rec1.running, true)
  assert.equal(spawns.length, 1)
  assert.equal(spawns[0].opts.env.FEIYU_CONNECTOR_TOKEN, 'tok-test')

  cfg = { platforms: { qq: false } }
  const rec2 = await reg.reconcile('qq')
  assert.equal(rec2.action, 'stopped')
  assert.equal(rec2.running, false)
})

test('N22+P0 真实仓库 connectors/ 加载与宿主自定义通道并存', () => {
  const real = loadConnectorManifests()
  assert.equal(real.errors.length, 0, JSON.stringify(real.errors))
  assert.deepEqual(real.manifests.map((m) => m.platform), ['douyin', 'qq', 'wechat'])

  let customStartCalled = false
  const reg = createChannelRegistry({
    readCfg: () => ({ platforms: { qq: true, wechat: false, douyin: false } }),
    writeCfg: () => {},
    channels: {
      qq: {
        running: () => false,
        start: () => { customStartCalled = true; return { ok: true } },
        stop: () => ({ ok: true }),
      },
    },
    connectorManifests: real.manifests,
    log: () => {},
  })
  assert.deepEqual(reg.listManifests().map((m) => m.platform).sort(), ['douyin', 'qq', 'wechat'])
  return reg.reconcile('qq', { force: true }).then(() => {
    assert.equal(customStartCalled, true, '自定义宿主通道不得被 manifest 覆盖')
  })
})

test('P1-3 persistConnectorToken 落盘与 channels.dispose 清理 manifest 子进程', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feiyu-tok-dispose-'))
  try {
    const tokenFile = resolveConnectorTokenFile(dir)
    const written = persistConnectorToken('fresh-secret-token-123', { dataDir: dir })
    assert.equal(written, tokenFile)
    assert.equal(fs.readFileSync(tokenFile, 'utf8'), 'fresh-secret-token-123')

    let killed = 0
    const fakeChild = {
      pid: 4321,
      exitCode: null,
      signalCode: null,
      on() {},
      kill() { killed += 1; fakeChild.exitCode = 0 },
    }
    const reg = createChannelRegistry({
      readCfg: () => ({ platforms: { qq: true } }),
      writeCfg: () => {},
      channels: {},
      log: () => {},
    })
    reg.registerManifestChannel({
      name: 'qq-connector',
      platform: 'qq',
      runtime: 'node',
      entry: 'index.mjs',
    }, {
      dir: path.resolve('connectors/qq'),
      connectorUrl: 'http://127.0.0.1:3080',
      connectorToken: 'fresh-secret-token-123',
      tokenFile,
      dataDir: dir,
      spawn: () => fakeChild,
    })
    const rec = await reg.reconcile('qq', { force: true })
    assert.equal(rec.running, true)
    const disp = await reg.dispose()
    assert.equal(disp.ok, true)
    assert.equal(disp.stopped, 1)
    assert.equal(killed, 1)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
