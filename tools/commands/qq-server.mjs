// qq-server —— 向后兼容薄启动器（N42，硬红线 <= 80 行）
//
// 决策与分条逻辑已迁入 core/brain/qq-decision.mjs；
// 协议翻译进程已剥离至 connectors/qq/index.mjs。
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { config } from '../../core/lib/config.mjs'
import { platformOn } from '../../core/lib/platforms.mjs'
import { startBriefRefresher } from '../../core/lib/ledger.mjs'
import { getConnectorToken } from '../../lib/connector-auth.js'

export { splitBubbles, parseMessage } from '../../core/brain/qq-decision.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const CONNECTOR_ENTRY = path.resolve(HERE, '..', '..', 'connectors', 'qq', 'index.mjs')

export async function run(argv = []) {
  const cfg = config()
  if (!platformOn(cfg, 'qq')) {
    console.error('✗ QQ 平台开关关着（feiyu.config.json → platforms.qq = false）')
    process.exit(3)
  }
  if (cfg.ledger?.enabled !== false) startBriefRefresher(10, (m) => console.log('[feiyu] ' + m))
  const qqCfg = cfg.qq ?? {}
  const port = String(Number(argv[0]) || Number(qqCfg.port) || 8080)
  const env = {
    ...process.env,
    FEIYU_QQ_PORT: port,
    FEIYU_NAPCAT_HTTP: String(qqCfg.napcat_http || process.env.FEIYU_NAPCAT_HTTP || 'http://127.0.0.1:3000'),
    FEIYU_CONNECTOR_URL: String(process.env.FEIYU_CONNECTOR_URL || 'http://127.0.0.1:3080'),
    FEIYU_CONNECTOR_TOKEN: String(process.env.FEIYU_CONNECTOR_TOKEN || getConnectorToken()),
  }
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CONNECTOR_ENTRY, port], {
      cwd: path.dirname(CONNECTOR_ENTRY),
      env,
      stdio: 'inherit',
      windowsHide: true,
    })
    const stop = () => { try { child.kill() } catch {} }
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    child.on('error', reject)
    child.on('exit', (code) => {
      process.exitCode = code ?? 0
      resolve()
    })
  })
}
