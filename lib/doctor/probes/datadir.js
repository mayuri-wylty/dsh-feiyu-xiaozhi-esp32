// 探针：数据目录在不在、能不能写（凭据 / 账本 / 记忆 / 情绪都住这里）。
//
// ⚠️ 这是 GET /api/doctor 的一部分，**不能在读接口里写文件**：面板首屏会轮询它。
// 所以「在不在」用 stat，「能不能写」用 access(W_OK)，都不产生副作用。
// 目录真的不存在时给一条 info + auto 修复（mkdir），而不是当场建。
import fs from 'node:fs'

export const dataDirProbe = {
  id: 'dataDir',
  source: 'tools/lib/paths.mjs',
  ids: ['dataDir.missing', 'dataDir.unwritable'],
  async run(ctx) {
    const dir = ctx.dataDir
    if (!dir) return []
    let st
    try {
      st = fs.statSync(dir)
    } catch (e) {
      if (e?.code === 'ENOENT') {
        return [{
          id: 'dataDir.missing',
          source: 'paths',
          severity: 'info',
          title: '数据目录还没建',
          detail: `${dir} —— 第一次保存凭据/记忆时会自动建；也可以现在建好。`,
        }]
      }
      return [{
        id: 'dataDir.unwritable',
        source: 'paths',
        severity: 'warn',
        title: '数据目录访问不了',
        detail: `${dir}（${e?.message ?? e}）`,
      }]
    }
    if (!st.isDirectory()) {
      return [{
        id: 'dataDir.unwritable',
        source: 'paths',
        severity: 'blocker',
        title: '数据目录路径不是目录',
        detail: `${dir} 是个文件，凭据/记忆写不进去。`,
      }]
    }
    try {
      fs.accessSync(dir, fs.constants.W_OK)
    } catch (e) {
      return [{
        id: 'dataDir.unwritable',
        source: 'paths',
        severity: 'blocker',
        title: '数据目录不可写',
        detail: `${dir}（${e?.message ?? e}）—— 她的记忆与凭据都写不进去。`,
      }]
    }
    return []
  },
}
