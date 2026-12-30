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
