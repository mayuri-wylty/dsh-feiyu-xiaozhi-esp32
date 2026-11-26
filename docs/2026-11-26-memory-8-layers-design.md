# 8 层记忆：统一、复用与落地（设计）

- 日期：2026-11-26
- 状态：已批准，T0 契约层已入库
- 基线：`feat/esp32-channel`
- 执行计划：DAG T0–T25，五条 Agent Teams 泳道（见提交信息与计划文件）

---

## 1. 为什么做

大肥鱼现在有**两代记忆同时在跑**：

| | legacy | brain v3 |
|---|---|---|
| 写 | 每条消息写 `episodes.jsonl` / `qq/` / `wechat/<wxid>/` | `brain/inbox` → `brain/ep` |
| 读 | **默认生产读路径** | 仅 qq / douyin-dm / esp32 私聊 live |
| 覆盖 | 全通道 | ESP32、B站、抖音动作不进；微信入口直接拒收 |

后果：同一段对话写两遍、只读一套；`touchStrength`、`entities.json`、`wins.json` 有定义无写者；
面板读错巩固游标；live 装配丢旧槽且没有 owner/群门。

本次不是再建第三套，而是**把两代收敛成一套**，并按 8 层记忆架构补齐缺失层。

## 2. 目标与非目标

**目标**

1. brain 成为唯一真相源；`tools/lib/memory.mjs` 退化为同名 API facade。
2. 8 层全部落地：L1 原文、L2 日故事、L3 月志、L4 词树、L5 KAG/向量、L6 复习、L7 梦境、L8 闹钟。
3. 微信全部纳入统一脑，跨联系人硬隔离；主人可跨通道回忆。
4. 设置面板新增「大肥鱼 · 记忆」页，吸收旧「记忆库」卡。
5. 每层独立 kill switch，旧数据冻结可回滚。

**非目标**

- 不新增 npm/pip 运行时依赖（只允许 `ws`、`opusscript`）。
- 不改 DSH agent 循环、不改 ESP32 固件协议、不做多租户。
- 不默认启用向量检索；不删除任何旧数据。

## 3. 目标形态

```
五个通道（QQ / 微信 / 抖音 / B站 / ESP32）
        │  memory.remember() / brain.onEvent()
        ▼
brain 事件总线（inbox，两阶段消费）
        │
        ▼
brain/raw/YYYY-MM-DD.jsonl       ← L1 原文（不可变，可溯源）
brain/ep/YYYY-MM.jsonl           ← L1 情景（gist/情绪/显著度/实体/vis）
        │
        ├─ L2 story/YYYY-MM-DD.json       日故事（thread → bullet → epIds）
        ├─ L3 journal/YYYY-MM.jsonl       月志（压缩前读末尾 40 行）
        ├─ L4 index/{terms,topics,entities} + topic-links
        ├─ L5 kag/graph.json + index/vector/*（可选，默认关）
        ├─ L6 sem/strength.json           艾宾浩斯间隔
        ├─ L7 dream/YYYY-MM-DD.md + items.jsonl
        └─ L8 alarm/{alarms.json,fires.jsonl} + self/wins.json
        │
        ▼
memory.mjs（同名 API facade）→ 各通道提示词
        │
        └─ 旧 episodes.jsonl / qq/ / wechat/（冻结，只读兼容，可回滚）
```

## 4. 八层映射

| 层 | 复用 | 新增 / 改造 |
|---|---|---|
| L1 原文 | `episode.mjs`、月分片、`seen-srcev`、`backfill.mjs` | `rawlog.mjs`、`episode-store.mjs`、两阶段消费、确定性 id、死信 |
| L2 日故事 | `qq-memory` 摘要 prompt、`consolidate.clusterEps` | `story.mjs`：thread/bullet/owner digest/unresolved，逐条带 epIds |
| L3 月志 | `consolidate.writeDiary` | `journal.mjs`：月分片 + 派生 md + `tailText(40)` |
| L4 词树 | `index-inv` 2-gram、`extractEntities` | `keywords.mjs`、`topics.mjs`、`entities.mjs`、topic-links |
| L5 KAG/向量 | `recall` 权重、`eval` 门禁 | `kag.mjs`、`vector/*`：hash 向量零依赖，默认 `weight:0` |
| L6 复习 | `strength.json`、`touchStrength` | `review.mjs`：SM-2 lite、stabilityDays/nextAt/lapses、夜间 decay |
| L7 梦境 | `consolidate` 的 cursor/done/规则、`schema`、`competence` | `dream.mjs`：replay→extract→reorganize→forget→narrate |
| L8 闹钟 | `selfwake`、`intents`、`competence`、`winsPath` | `alarms.mjs`、`wins.mjs`：首钟→做对的本本；巡更钟→todo |

## 5. 关键决定

### 5.1 写路径统一，`memory.mjs` API 不变

```
memory.remember(platform, chatId, userId, role, text, extra)
  → record.write
      → event.emit           （归一化 + vis 标签）
      → rawlog.append        （L1 原文，同步）
      → episode-store.append （L1 情景，同步）
```

同步落 raw + ep，保证同一轮 `recent()` 立刻可见；夜间任务只做派生层。
`compat.mode`：`dual`（双写旧 projection）→ `brain`（只写脑）→ `legacy`（回滚）。

### 5.2 隐私：写时定标签，读时按受众

事件 v2 带 `vis: { v, cls, aud }`：

- `cls = owner | contact | group | public`
- `aud` 令牌：`owner`、`public`、`chat:<platform>:<id>`、`group:<platform>:<id>`
- 判定：**交集非空即可见**。每条记忆的 aud 都含 `owner`，所以主人永远能回忆全部；
  联系人 B 的上下文只带 `chat:wechat:B`，结构上不可能看到联系人 A。

硬锁（代码不读配置也不能放开）：

- `crossContact: false` —— 微信第三方内容按联系人隔离生成 L2/L7，不跨人拼提示。
- `groupSeesOwnerPrivate: false` —— 主人私聊的 aud 只有 `owner`，群上下文拿不到。
- `ownerIds` 为空时 live **fail-closed**，退回 legacy 装配。

删除 `WECHAT_PHRASE`（“微信那边是另一个我在跑”），改为：
“微信上的人和事我记得，但那是别人的私事，不会在这儿说。”

### 5.3 事件不丢

现有 `event.consume` 先写游标再落 ep，崩溃即丢。改为：

1. `consume` 只读、不推进；
2. raw + ep 都成功后 `ack(file, lines)`；
3. 崩溃后重放由确定性 id + `seen-srcev` 去重；
4. `rawlog.recover()` 启动时补“有 raw、无 ep”的记录；
5. 坏事件 3 次后进 `inbox/.dead/`，`eventsLost++`。

### 5.4 性能

- 新增 `episode-store.mjs`：内存索引 + 增量 append，不再每条消息全量扫。
- `index-inv.mjs` 从全量重建改为增量更新。
- `recall` 候选 = 倒排命中 + 26h 近邻 + 当前 chat 尾部 40 条。
- 门禁（10 万条合成数据）：ingest ≤10ms/条、assemble p95 ≤150ms、recall ≤80ms。

### 5.5 提示词预算

私聊 5650 字、群聊 4800 字。新槽硬上限：story 180、lexicon 80、review 80、alarm 120、kag 600（默认关）。
月志只在梦境读，不进日常 prompt；旧 profile/summary/world/mood 折叠进现有槽，不重复注入。

### 5.6 灰度与回滚

- `brain.mode: off | shadow | live`；逐层 `brain.layers.*`。
- M1 只 shadow 写 raw/微信事件，读仍 legacy；M2 写 L2–L8、主人私聊切 live；M3 面板上线、群聊逐群切。
- 数据目录是新增的，删对应子目录即回退该层；旧文件字节不变。

## 6. 数据布局

```
raw/YYYY-MM-DD.jsonl                 {id,ev,ep,at,day,platform,chat,scope,who,text,vis,src}
ep/YYYY-MM.jsonl                     现有 + {rawId,day,vis}
story/YYYY-MM-DD.json                {v,day,builtAt,method,input,threads[],owner,open,journalLine}
journal/YYYY-MM.jsonl                {day,rev,at,storyId,hash,text}
journal/YYYY-MM.md                   派生
index/terms.json                     {v,builtAt,docs,terms:{term:{df,tf,first,last,kind}},stop}
index/topics.json                    {v,nodes:[{id,name,parent,kw,weight,first,last,epCount}]}
index/topic-links.jsonl              {topicId,epId,score,via,at}
index/entities.json                  {v,items:[{id,kind,name,aliases,first,last,mentions,epIds}]}
index/vector/YYYY-MM.jsonl           可选：{id,kind,vec(base64 int8),dim,model,at}
kag/graph.json                       可选：{nodes,edges,updatedAt}
sem/strength.json                    {strength,hits,lastHit,stabilityDays,nextAt,lapses,lastGrade,reviews}
dream/YYYY-MM-DD.md + items.jsonl    {id,day,kind,text,prov,topics,conf}
alarm/alarms.json                    {items:[{id,text,cue,action,verify,channel,state,...}]}
alarm/fires.jsonl                    {id,at,kind,delivered,evidence}
self/wins.json                       {items:[{id,at,source,ref,text,evidence,prov}]}
```

## 7. 契约（T0 已入库）

```js
// wire.mjs —— 纯函数，不落盘
EVENT_VERSION = 2
makeEventId({proc,platform,chatId,msgId,at,text}) -> string
normalize(input, {ownerIds, now, wechat}) -> {ok:true,event}|{ok:false,reason}
normalizeLoose(row, {proc,now}) -> input      // 旧 episodes.jsonl / 旧 brain 情景行

// visibility.mjs —— 无依赖
VIS_VERSION = 2
contextOf({platform,chatId,groupId,isGroup,isOwner,userId,ownerIds}) -> {cls,ids,id,platform}
audienceOfEvent(ev) -> {v,cls,aud}
allowed(item, ctx) -> boolean                  // 交集非空；旧行按 scope+会话兜底
filter(items, ctx) -> items
```

后续模块签名见执行计划 §5；任何跨泳道的签名改动必须先改 T0 契约并跑 `test/brain-contract-test.mjs`。

## 8. 验收

```bash
node test/brain-contract-test.mjs
node tools/run-tests.mjs
node tools/feiyu.mjs brain doctor --no-prompt
node tools/feiyu.mjs brain migrate --dry
node tools/feiyu.mjs brain eval
node tools/feiyu.mjs brain livecheck --strict
```

人工验收：

1. 面板「大肥鱼 · 记忆」8 个 tab 均有数据/空态；故事 bullet 能追到原文 ep。
2. 微信联系人 A 的暗号：B 的对话、QQ 群、ESP32 都回忆不出；主人私聊问 A 的事可以答。
3. ESP32 说一句话：raw/ep、次日故事、闹钟都有记录。
4. 睡眠跨过首钟 2 小时：补投一次；跨过 30 小时：只发一次巡更 + todo。
5. 关闭 `layers.dream` 后 `brain dream` 不写文件、不报错；重开可续跑。

## 9. 风险

| 风险 | 对策 |
|---|---|
| 生产微信 bot 在 `D:/wechat-bot/`，仓库只是副本 | Node tail 读 `~/.feiyu-ai/wechat/<wxid>/episodes.jsonl`；不改生产 Python |
| 跨联系人/群聊泄漏 | 写时 vis、读时默认拒绝 + 隐私矩阵/注入测试 |
| 事件丢失 | 两阶段消费 + raw recover + 确定性 id + 死信 |
| 10 万条后性能塌 | episode-store 增量索引 + perf 门禁 |
| 提示词超预算 | 新槽上限 + 折叠旧槽 + `assemble.measure()` |
| 旧数据误删 | backfill 只读；旧文件字节校验；删 brain 子目录回滚 |
