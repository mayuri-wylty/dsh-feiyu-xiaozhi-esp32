// 探针：配置文件本身能不能用（坏 JSON / 字段类型不对 / 读不出来）。
//
// 不重新实现读盘：直接问 lib/config-store.js 的 readLenient()/validate()。
// 坏配置必须报成 blocker —— 宽松读 + 写回 = 清空主人的全部配置（T04 堵的就是这个）。
export const configProbe = {
  id: 'config',
  source: 'lib/config-store.js',
  ids: ['config.corrupt', 'config.schema', 'config.unreadable'],
  async run(ctx) {
    const store = ctx.store
    if (!store) return []
    const snap = store.readLenient()

    if (snap.corrupt) {
      const bak = ctx.bakAvailable?.() ? '；有备份，可以一键恢复' : '；没有备份（.bak 不存在）'
      if (snap.code === 'E_CONFIG_CORRUPT') {
        return [{
          id: 'config.corrupt',
          source: 'config-store',
          severity: 'blocker',
          title: '配置文件不是合法 JSON',
          detail: `${store.configPath}${bak}`,
        }]
      }
      return [{
        id: 'config.unreadable',
        source: 'config-store',
        severity: 'blocker',
        title: '配置文件读不出来',
        detail: `${store.configPath}（${snap.error || snap.code || '未知原因'}）`,
      }]
    }

    try {
      store.validate(snap.cfg)
    } catch (e) {
      const problems = Array.isArray(e?.problems) && e.problems.length ? e.problems.join('；') : String(e?.message ?? e)
      return [{
        id: 'config.schema',
        source: 'config-store',
        severity: 'warn',
        title: '配置里有字段类型不对',
        detail: problems,
      }]
    }
    return []
  },
}
