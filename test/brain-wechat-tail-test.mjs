// V5 N40 回归测试：wechat-tail 已迁移至 Local Connector Protocol，所有文件轮询入口保持 no-op 兼容契约。
import assert from 'node:assert/strict'
import * as tail from '../core/brain/wechat-tail.mjs'

let bad = 0
const ok = (name, pass, detail = '') => {
  if (!pass) bad++
  console.log(`${pass ? '  ✓' : '  ✗'} ${name}${detail ? ' —— ' + detail : ''}`)
}

const p = tail.poll({ now: 1767000000000 })
ok('poll 返回 skipped:true 且 reason=migrated-to-connector-protocol', p.ok === true && p.skipped === true && p.reason === 'migrated-to-connector-protocol', JSON.stringify(p))
ok('pump 同样是 no-op', tail.pump({ now: 1767000000000 }).emitted === 0)
const st = tail.autoStart({})
ok('autoStart 不再启动文件轮询定时器', st.started === false && st.reason === 'migrated-to-connector-protocol', JSON.stringify(st))
ok('autoStatus 返回 running:false', tail.autoStatus().running === false)
ok('autoStop 返回 stopped:false', tail.autoStop().stopped === false)
const info = tail.status()
ok('status 标明 source=connector 且 enabled=false', info.enabled === false && info.source === 'connector' && info.totalPending === 0)
ok('safeName 与路径导出保持兼容', tail.safeName('a/b:c') === 'a_b_c' && typeof tail.cursorPath('x') === 'string')

console.log(bad ? `\n✗ ${bad} 项没过` : '\n✓ 全部通过')
process.exit(bad ? 1 : 0)
