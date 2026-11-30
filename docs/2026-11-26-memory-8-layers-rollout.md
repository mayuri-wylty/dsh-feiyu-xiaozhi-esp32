# 8 层记忆：灰度、开关与回滚

- 日期：2026-11-26
- 配套设计：[2026-11-26-memory-8-layers-design.md](2026-11-26-memory-8-layers-design.md)
- 适用版本：`mem4/*` 合并之后

---

## 1. 上线前检查

```bash
node tools/run-tests.mjs brain      # 33 套（契约/L1/隐私/八层/e2e/性能）
node tools/feiyu.mjs brain doctor --no-prompt
node tools/feiyu.mjs brain migrate --dry
node tools/feiyu.mjs brain migrate --verify
node tools/feiyu.mjs brain livecheck
```

`migrate --dry` 必须 **零写入**：`~/.feiyu-ai/brain/` 不应出现新目录。
`migrate` 之后旧文件的 sha1 必须不变（命令会打印 `✓ 旧文件 sha1 未变`）。

## 2. 首次迁移

```bash
node tools/feiyu.mjs mem backup                 # 先备份旧数据 + 已有脑
node tools/feiyu.mjs brain migrate --dry        # 盘点：多少行、多少微信联系人
node tools/feiyu.mjs brain migrate              # 只读旧文件，单向搬进 L1
node tools/feiyu.mjs brain migrate --verify     # 对账：缺失/重复/微信隔离
node tools/feiyu.mjs brain doctor --no-prompt
```

- 迁移可断点续跑：`--limit N` 每次只搬 N 条。
- `verify` 不通过就先别切 live；把输出里的缺失 id 贴出来排查。
- 迁移与 `wechat-tail` 对同一行会收敛到同一个 ep（确定性 id 已去 proc）。

## 3. 灰度顺序

| 阶段 | 配置 | 读路径 | 出口条件 |
|---|---|---|---|
| **影子**（默认） | `brain.mode='shadow'`、`compat.mode='dual'` | 旧装配 | 3 天：raw 覆盖 ≥99%，微信标签零违规，死信 0，10 万条 perf 达标 |
| **主人私聊 live** | `brain.mode='live'`、`livePlatforms=['qq','douyin-dm','esp32']`、`ownerIds=[...]` | 主人私聊新装配，群仍旧 | 7 天：`brain eval` Recall@6 ≥0.87，prompt ≤5650，零隐私泄漏 |
| **群聊逐群 live** | `liveGroups=['<群号>']` | 该群新装配 | 单群观察 3 天，再开下一个 |
| **面板** | 无需配置 | 只读 | 「大肥鱼 · 记忆」8 个 tab 有数据/空态 |
| **向量实验** | `layers.vector=true`、`vector.weight>0` | 检索加一路 | `brain eval` 不降才保留 |

`brain livecheck --strict` 是 live 的硬门：主人名单为空、微信行标签不合规、
已开层没有产物、提示词超预算，任一项都会拦下。

## 4. 开关（全部可热改）

```js
brain: {
  enabled: true,
  mode: 'shadow',              // off | shadow | live
  compat: { mode: 'dual' },    // legacy | dual | brain
  layers: {
    raw: true, daily: true, monthly: true, lexicon: true,
    kag: true, vector: false, review: true, dream: true, alarms: true,
  },
  wechat: { mode: 'audience', autoTail: true, pollSec: 15, crossContact: false, ownerSeesAllContacts: true },
  privacy: { requireOwnerIdsForLive: true, groupSeesOwnerPrivate: false },
  nightly: { enabled: true, at: '04:30', maxCatchUpDays: 7 },
  alarms: { channel: 'qq-owner' },   // 只往主人 QQ 私聊投递；CLI alarm check 只打印
}
```

- 关某一层：只停那一层，其他层照常；已生成的文件不删。
- 夜间任务默认顺序由 `brain.nightly.order` 控制；L3 月志吃当天的日故事，L4 词典/实体/话题、L5 KAG 都从 L1 增量重建，向量层默认关。
- `layers.vector=false` 时 `vector/*` 全部 no-op，`recall` 排序不变。
- `wechat.mode='off'` 回到 v3 的"入口拒收"（事件直接丢弃，不落盘）。
- `compat.mode='legacy'` 只读旧文件；`'brain'` 只读脑；`'dual'` 双写双读去重。

## 5. 回滚

按"从读路径到写路径"的顺序回：

```bash
# 1) 停止新装配接管（立即生效）
#    feiyu.config.json → brain.compat.mode = "legacy"
#    （或 brain.enabled = false，完全回到旧行为）

# 2) 如果想连影子写入也停：brain.mode = "off"

# 3) 数据回滚：旧文件从未被改写，无需恢复；只想回退某一层就删对应目录
rm -rf ~/.feiyu-ai/brain/story        # 回退日故事
rm -rf ~/.feiyu-ai/brain/journal      # 回退月志
rm -rf ~/.feiyu-ai/brain/index        # 回退词典/话题/向量
rm -rf ~/.feiyu-ai/brain/dream        # 回退梦境
rm -rf ~/.feiyu-ai/brain/alarm        # 回退闹钟
```

L1（`raw/` + `ep/`）是唯一真相源，**不要删**；它只追加，回滚读路径不需要动它。

## 6. 日常运维

| 时间 | 任务 | 命令 |
|---|---|---|
| 每 15s | 微信 tail 跟读 | **qq-server 启动时自动拉起**（`brain.wechat.autoTail`，默认开）；跟完立刻 ingest。手动排查用 `brain wechat-tail --once` / `--status`，不需要再起第二个常驻循环 |
| 每分钟 | 事件消费 + 闹钟补投 | `brain tick`（含 `recoverRaw` 节流）；qq-server 心跳用 `catchUpAsync` 投 `qq-owner` 通道 |
| 04:30 | 夜间任务 | `brain nightly --catch-up`：日故事 → 月志 → 复习 → 巩固 → 梦境 → 词典/话题 → KAG（向量层显式开启才跑） |
| 每周 | 备份 + 校验 | `mem backup` → `mem verify --dir <备份目录>` |
| 按需 | 导出人读版 | `mem export`（episode/fact/intent 一份 JSONL） |

qq-server 心跳与宿主调度器都会在 `nightly.at`（默认 04:30）后触发 `brain nightly --catch-up`；
两侧撞车由 nightly 的跨进程锁裁决，只跑一次。睡眠跨天由 `catchUp()` 补，
最多补 `brain.nightly.maxCatchUpDays` 天，不重复跑同一天；失败的一天会记 `ok:false`，不自动重试。

## 7. 观测

```bash
node tools/feiyu.mjs brain doctor --no-prompt   # 八层健康度 + 数字
node tools/feiyu.mjs brain livecheck --strict   # 上线硬门
node tools/feiyu.mjs brain review               # 待复习
node tools/feiyu.mjs brain story --day 2026-11-26
node tools/feiyu.mjs brain journal --tail 12
node tools/feiyu.mjs brain dream
node tools/feiyu.mjs brain nightly --status
node tools/feiyu.mjs alarm list
```

关键指标（`brain/meta/metrics.json`）：`eventsIn` / `eventsLost` / `episodesIn` /
`episodesDup` / `episodesDeferred` / `episodesRecovered` / `promptChars` /
`promptTrimmed`。`eventsLost > 0` 或 `episodesDeferred > 0` 持续增长时，先看
`brain/inbox/.dead/` 与 `brain/inbox/.attempts.json`。
