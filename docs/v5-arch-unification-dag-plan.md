# dsh-feiyu V5 架构治本执行计划（Core 归位 · Connector 剥离 · 范围冻结 · 无人值守 DAG）

> **基线日期**：2026-12-30  
> **适用仓库**：`dsh-feiyu`（`D:\AgentCode\project\dsh-feiyu-xiaozhi-esp32`）  
> **基线分支**：`mem4/base`（V4 DAG 16/16 节点已完成，`arch-lint` 绿灯，`test:fast` 10/10 通过）  
> **执行模式**：**全自动无人值守连续执行（Zero-Checkpoint Continuous DAG）**

---

## 0. Agent 无人值守执行协议（MANDATORY）

阅读并执行本计划的 Agent **必须**严格遵守以下规则：

1. **禁止中途停顿与请示**：从 `N00` 启动后，一路连续推进至 `N52` 终态收口。**严禁**在任何 Layer 之间停下来向用户汇报进度、征求确认或询问“是否继续”。
2. **严格按拓扑层与写集合隔离调度**：
   - 同层并发节点（Layer 2 的 `N20/N21/N22`、Layer 4 的 `N40/N41/N42`、Layer 5 的 `N50/N51`）已保证 `write_set` 完全不相交，可直接并行执行或按序号连续执行。
   - 严禁越层修改未解锁节点的文件；严禁触碰当前节点 `write_set` 之外的业务代码。
3. **自动自愈与故障隔离（不中断流水线）**：
   - 每个节点执行完毕立即运行该节点的 `verify_cmd`。
   - 若验收失败：自主定位根因 → 修复 → 重跑验收，最多重试 **3 次**。
   - 若**核心阻塞节点**（`N00`、`N10`、`N20`、`N21`、`N22`、`N30`）3 次重试后仍失败：立刻回滚该节点改动，保留完整错误日志并终止后续依赖节点，最终输出失败根因报告。
   - 若**支线节点**（如 `N40`/`N41`/`N42` 中的某单一平台）3 次重试后仍失败：执行 `git checkout -- <node_write_set>` 干净回滚该节点，记录为 `DEFERRED_BLOCKER`，**继续执行其他无依赖节点直至 `N52` 收口**。
4. **原子提交策略**：每个 Layer 全部节点验收通过后，自动执行一次 `git add` + `git commit`（格式：`refactor(v5-dag): complete layer <L> (<node_ids>)`），禁止产生 `WIP` 或未验证的脏提交。
5. **不可妥协的全局硬约束**：
   - 严禁新增任何生产依赖（`package.json` `dependencies` 保持仅 `opusscript`、`ws`）。
   - 严禁破坏前端打包不变量（`client.js < 450 KiB`，零内联 `data:image/webp;base64,`，仅依赖宿主 `react`）。
   - 严禁新增 `spawnSync` / `execSync`（测试/构建脚本除外）。
   - 外发安全铁律不可动摇：所有平台外发必须继续经过 `outbox_items` 审稿状态机（仅 `status='approved'` 允许 Connector 拉取）。

---

## 1. 基线与终态验收指标

| 指标 | 当前基线（V4 终态） | V5 终态目标 |
| :--- | :--- | :--- |
| 虚假门面层 `runtime/` | `32` 文件 / `95` 行（纯 `export *` 中转） | **`0`（目录物理删除）** |
| 真实内核层 `core/` | 无（30,760 行业务塞在 `tools/` 中） | 物理收编 `brain/`、`lib/`、`avatar/`、`infra/`，且 **`core -> lib/tools/connectors = 0`** |
| 跨语言管道 `wechat-tail.mjs` | 依赖 `appendOnlyJsonl` 文件轮询 | **删除文件轮询，统一走 Local Connector HTTP 协议** |
| 三平台单体巨石 | `douyin_interact.py` 1,650L / `qq-server.mjs` 1,379L / `wechat_bot.py` 969L | 剥离至 `connectors/{wechat,douyin,qq}/`，含标准 `manifest.json`，单文件大幅瘦身且**零直接 import `core/`** |
| 空 `catch {}` 棘轮 | `369`（`lib=102, src=46`） | 核心底座 `state-db.js` / `channels.js` 清零，总上限锁死至新实测值 |
| 仓库工作区卫生 | 含 `Microsoft/`、`deps/napcat-old`、未忽略 `test/ui-shots/out/*.html` | 清理或纳入 `.gitignore`，`git ls-files < 600` |
| 路由与测试门禁 | 67 条路由 + `test:fast` 10/10 | 71 条路由（+4 Connector 端点）+ `test:fast` + 新增协议/DB 测试全绿 |

---

## 2. DAG 拓扑依赖图（6 层 · 12 节点）

```mermaid
flowchart TD
    %% Layer 0
    N00["N00 · Layer 0<br/>基线快照校验 + Tier 3 仓库卫生清理"]

    %% Layer 1 (全局 import 重写，独占写集)
    N10["N10 · Layer 1<br/>第一刀：物理迁出 core/ + 批量重写 import + 删除 runtime/"]

    %% Layer 2 (3 路并行，写集合严格隔离)
    N20["N20 · Layer 2<br/>SQLite schema_meta + 幂等/回执强类型列 + 清零 state-db 空 catch"]
    N21["N21 · Layer 2<br/>Local Connector Protocol 4 端点 + 启动期 Token 鉴权"]
    N22["N22 · Layer 2<br/>channels.js 支持 manifest 托管 + 环境变量注入 + 清零空 catch"]

    %% Layer 3 (汇聚挂载)
    N30["N30 · Layer 3<br/>lib/index.js 挂载 Connector 路由 + doctor 心跳聚合 + 路由契约更新"]

    %% Layer 4 (3 路并行，写集合严格隔离)
    N40["N40 · Layer 4<br/>第二刀-微信：迁入 connectors/wechat + 消灭 JSONL tail 管道"]
    N41["N41 · Layer 4<br/>第二刀-抖音：拆解 1650L 为纯执行器 connectors/douyin + core 决策"]
    N42["N42 · Layer 4<br/>第二刀-QQ：拆解 1379L 为薄翻译器 connectors/qq + core 决策"]

    %% Layer 5 (2 路并行 -> 终态收口)
    N50["N50 · Layer 5<br/>第三刀：落盘 docs/SCOPE_FREEZE.md + 更新 package.json files"]
    N51["N51 · Layer 5<br/>升级 scripts/arch-lint.mjs 为 V5 真实分层与棘轮门禁"]
    N52["N52 · Layer 5 (EXIT)<br/>全量验收（lint:arch + test:fast + check:client）+ 终态战报"]

    N00 --> N10
    N10 --> N20 & N21 & N22
    N20 & N21 & N22 --> N30
    N30 --> N40 & N41 & N42
    N40 & N41 & N42 --> N50 & N51
    N50 & N51 --> N52
```

- **关键路径**：`N00 → N10 → N21 → N30 → N41 → N51 → N52`（7 跳）
- **最大并发度**：Layer 2（3 路并行）、Layer 4（3 路并行）、Layer 5（2 路并行）

---

## 3. 节点级执行规格（Agent 直接照表执行）

### Layer 0：基线锁定与仓库卫生

#### `N00` · 基线校验与 Tier 3 卫生清理
- **depends_on**: `[]`
- **write_set**: `.gitignore`、工作区垃圾清理（`test/ui-shots/out/`、`Microsoft/`、`deps/napcat-old/`）
- **execution_steps**:
  1. 确认 `git status --porcelain` 干净，运行 `npm run test:fast` 验证起点绿灯。
  2. 将 `test/ui-shots/out/`、`Microsoft/`、`deps/napcat-old/` 追加至 `.gitignore`。
  3. 若 `test/ui-shots/out/` 中存在已被 Git 跟踪的文件，执行 `git rm -r --cached test/ui-shots/out/`。
  4. 检查根目录 `Microsoft/` 与 `deps/napcat-old/`：若确认非代码引用（`grep` 无引用），直接从工作区删除。
- **verify_cmd**: `npm run lint:arch && npm run test:fast`
- **commit**: `chore(v5-dag): complete layer 0 (N00 baseline hygiene cleanup)`

---

### Layer 1：第一刀 —— 物理归位 `core/` 并删除 `runtime/`

#### `N10` · 物理迁移内核、重写全仓引用并删除 `runtime/`
- **depends_on**: `["N00"]`
- **write_set**: `core/**`、`lib/**`、`tools/**`、`test/**`、`package.json`、删除 `runtime/**`
- **execution_steps**:
  1. 创建 `core/` 及 `core/infra/`，使用 `git mv` 保留历史：
     - `git mv tools/lib core/lib`
     - `git mv tools/brain core/brain`
     - `git mv tools/avatar core/avatar`
     - `git mv lib/state-db.js core/infra/state-db.js`
     - `git mv lib/swallow.js core/infra/swallow.js`
  2. 编写临时脚本（放于 `$TEMP` 或执行后立即删除）扫描 `core/`、`lib/`、`tools/`、`test/`、`scripts/` 全部 `.js/.mjs/.cjs` 文件，精确重写所有静态/动态 `import`：
     - 任何指向 `runtime/{lib,brain,avatar}/...` 的路径 → 对应相对路径 `core/{lib,brain,avatar}/...`
     - 原 `tools/` 内指向 `./lib/`、`../lib/`、`./brain/`、`../brain/`、`./avatar/`、`../avatar/` 的路径 → 指向 `core/` 对应路径
     - 原指向 `lib/state-db.js`、`./state-db.js`、`lib/swallow.js`、`./swallow.js` 的路径 → 指向 `core/infra/state-db.js` 与 `core/infra/swallow.js`
     - 确保 `core/` 内部零反向 import `lib/` 或 `tools/`（若存在零星反向引用，抽离公共常量/工具至 `core/lib/` 消除环）。
  3. 执行 `git rm -r runtime/` 物理删除 `runtime/` 目录。
  4. 更新 `package.json` 的 `files` 数组：用 `"core"` 替换 `"runtime"`。
  5. 临时放宽或同步更新 `scripts/arch-lint.mjs` 中对 `runtime` 目录的扫描（使 Layer 1 验收可通过；完整 V5 棘轮在 `N51` 固化）。
- **verify_cmd**: `node tools/run-tests.mjs --tier=fast && node test/host-routes-test.mjs`
- **commit**: `refactor(v5-dag): complete layer 1 (N10 physical core/ unification, remove runtime/)`

---

### Layer 2：协议与基础设施底座（3 路并行 · 写集合隔离）

#### `N20` · SQLite Schema 显性化与 `state-db` 空 catch 清零
- **depends_on**: `["N10"]`
- **write_set**: `core/infra/state-db.js`、`test/state-db-v5-test.mjs`
- **execution_steps**:
  1. 在 `core/infra/state-db.js` 新增 `schema_meta(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)` 表及幂等迁移函数 `runMigrations(db)`（当前目标版本 `v2`）。
  2. 为 `brain_events` 增补列（使用 `ALTER TABLE` 幂等判断 `PRAGMA table_info`）：
     - `event_id TEXT`（并建唯一索引 `CREATE UNIQUE INDEX IF NOT EXISTS idx_brain_events_event_id ON brain_events(event_id) WHERE event_id IS NOT NULL`）
     - `actor TEXT NOT NULL DEFAULT ''`
     - `session_id TEXT NOT NULL DEFAULT ''`
  3. 为 `outbox_items` 增补列：
     - `external_msg_id TEXT NOT NULL DEFAULT ''`
     - `retry_count INTEGER NOT NULL DEFAULT 0`
     - `last_error TEXT NOT NULL DEFAULT ''`
  4. 导出新辅助函数：`insertBrainEventIdempotent(ev)`、`claimApprovedOutbox(platform, limit)`、`ackOutboxItem(id, result)`。
  5. 将 `core/infra/state-db.js` 内所有裸 `catch {}`（含原第 99 行 `cached.close()`）全部替换为 `swallow('state-db', e)`。
  6. 新增 `test/state-db-v5-test.mjs` 覆盖老库自动迁移、`event_id` 幂等去重、`outbox` 拉取与 `ack` 状态流转。
- **verify_cmd**: `node test/state-db-v5-test.mjs && node test/state-db-brain-test.mjs`

#### `N21` · Local Connector Protocol 4 端点与启动期鉴权
- **depends_on**: `["N10"]`
- **write_set**: `lib/connector-auth.js`、`lib/routes/connector.js`、`test/connector-protocol-test.mjs`
- **execution_steps**:
  1. 新建 `lib/connector-auth.js`：使用 `node:crypto.randomBytes(24).toString('hex')` 生成进程级一次性 `connectorToken`，提供 `getConnectorToken()` 与恒定时间比对中间件 `verifyConnectorToken(req)`（校验请求头 `X-Feiyu-Connector-Token` + 复用 Loopback 校验）。
  2. 新建 `lib/routes/connector.js`，实现 4 个标准端点工厂 `registerConnectorRoutes(registerRoute, deps)`：
     - `POST /dsh-feiyu/api/connector/inbound`：校验 `{ platform, event_id, kind, sender, content, media, ts, raw_ref }`，调用 `insertBrainEventIdempotent()` 入库，返回 `{ ok: true, deduplicated: boolean }` 并触发可选 `onInbound(event)` 回调。
     - `GET /dsh-feiyu/api/connector/outbox`：读取 `?platform=<p>&limit=<n>`（默认 5，上限 20），只返回 `status='approved'` 的待发任务。
     - `POST /dsh-feiyu/api/connector/outbox/ack`：接收 `{ id, ok, external_msg_id, error }`，更新 `outbox_items` 状态（成功置 `sent`，失败递增 `retry_count` 并记录 `last_error`）。
     - `POST /dsh-feiyu/api/connector/heartbeat`：接收 `{ platform, pid, state, account, last_error }`，更新内存心跳表 `connectorHeartbeats`（暴露 `getConnectorHealthSummary()` 供 doctor 消费）。
  3. 新增 `test/connector-protocol-test.mjs`：覆盖无 Token 401/403 拒绝、幂等入站、仅拉取 `approved` 任务、`ack` 成功/失败更新、心跳健康快照。
- **verify_cmd**: `node test/connector-protocol-test.mjs`

#### `N22` · `channels.js` 支持 Manifest 托管与空 catch 清零
- **depends_on**: `["N10"]`
- **write_set**: `lib/connector-manifest.js`、`lib/channels.js`、`test/connector-manifest-test.mjs`
- **execution_steps**:
  1. 新建 `lib/connector-manifest.js`：扫描 `connectors/*/manifest.json`，校验必填字段 `{ name, platform, runtime: "node"|"python", entry, args?, env?, health_timeout_ms? }`，返回规范化描述对象，并自动构造子进程启动环境变量（注入 `FEIYU_CONNECTOR_URL`、`FEIYU_CONNECTOR_TOKEN`、`FEIYU_DATA_DIR`）。
  2. 扩展 `lib/channels.js`：支持将外部 Connector manifest 注册为标准 `Channel`（复用现有的 3 分钟退避、开关驱动启停、`probe` 不抢占三不变量），同时保留现有手动注册通道的向后兼容。
  3. 将 `lib/channels.js` 内的裸 `catch {}` 替换为 `swallow('channels', e)`。
  4. 新增 `test/connector-manifest-test.mjs` 验证 manifest 解析、环境变量注入与非法 manifest 拦截。
- **verify_cmd**: `node test/connector-manifest-test.mjs`

- **Layer 2 Commit**: `refactor(v5-dag): complete layer 2 (N20 state-db v2, N21 connector protocol, N22 manifest channels)`

---

### Layer 3：汇聚挂载与路由契约更新

#### `N30` · 挂载 Connector 路由与 Doctor 心跳聚合
- **depends_on**: `["N20", "N21", "N22"]`
- **write_set**: `lib/index.js`、`lib/routes/doctor.js`、`test/host-routes-test.mjs`
- **execution_steps**:
  1. 在 `lib/index.js` 注册 `registerConnectorRoutes(...)`，将其 4 条路由接入与其余 67 条路由完全一致的 Loopback 信任围栏。
  2. 在 `lib/routes/doctor.js` 的诊断响应中增加 `connectors: getConnectorHealthSummary()` 字段。
  3. 更新 `test/host-routes-test.mjs`：将 Exact Route Set 断言从 67 条精确更新为 71 条（新增 4 条 `/dsh-feiyu/api/connector/*` 路由，保持零重复校验）。
- **verify_cmd**: `node test/host-routes-test.mjs && npm run test:fast`
- **commit**: `feat(v5-dag): complete layer 3 (N30 mount connector routes & doctor telemetry)`

---

### Layer 4：第二刀 —— 三平台物理剥离（3 路并行 · 写集合隔离）

#### `N40` · 微信剥离为 `connectors/wechat/` 并消灭 JSONL tail 管道
- **depends_on**: `["N30"]`
- **write_set**: `connectors/wechat/**`、`core/brain/wechat-tail.mjs`、`lib/adapter-paths.js`、删除 `adapters/wechat/**`
- **execution_steps**:
  1. 创建 `connectors/wechat/manifest.json`（`platform: "wechat"`, `runtime: "python"`, `entry: "wechat_bot.py"`）。
  2. 将 `adapters/wechat/wechat_bot.py` 迁移至 `connectors/wechat/wechat_bot.py`，新增轻量化标准库 `urllib.request` 客户端模块 `connectors/wechat/connector_client.py`：
     - 收到新消息直接 `POST /dsh-feiyu/api/connector/inbound`（不再写 JSONL 文件）。
     - 轮询 `GET /dsh-feiyu/api/connector/outbox?platform=wechat`，发送后调用 `ack`。
     - 每 30s 上报 `heartbeat`。
  3. 清理 `core/brain/wechat-tail.mjs` 的文件轮询逻辑（保留极简兼容导出或标记为 no-op 并移除调用方），从 `STORAGE_BOUNDARY_POLICY.appendOnlyJsonl` 中移除 `wechat_tail_pipe`。
  4. 更新 `lib/adapter-paths.js` 指向 `connectors/wechat/` 并删除旧 `adapters/wechat/`。
- **verify_cmd**: `python3 -m py_compile connectors/wechat/wechat_bot.py connectors/wechat/connector_client.py && node tools/run-tests.mjs --tier=fast`（Windows 下若无 `python3` 自动回退 `python -m py_compile`）

#### `N41` · 抖音 1,650L 拆解为纯执行器 `connectors/douyin/` + `core` 决策
- **depends_on**: `["N30"]`
- **write_set**: `connectors/douyin/**`、`core/brain/douyin-decision.mjs`、`tools/commands/douyin-dm-server.mjs`、删除 `adapters/douyin/**`
- **execution_steps**:
  1. 创建 `connectors/douyin/manifest.json`（`platform: "douyin"`, `runtime: "python"`, `entry: "worker.py"`）。
  2. 将原 `adapters/douyin/douyin_interact.py`（1,650L）按“手脚 vs 大脑”拆解迁移至 `connectors/douyin/`：
     - `connectors/douyin/rpa_actions.py`：纯浏览器/页面采集与动作执行。
     - `connectors/douyin/worker.py`：只负责调用 `rpa_actions` 采集事件上报 `POST /api/connector/inbound`，拉取 `GET /api/connector/outbox?platform=douyin` 执行评论/私信发送并 `ack`，每 30s `heartbeat`。
  3. 将原混杂的 Prompt 构造、评论/私信内容生成、情绪与记忆联动逻辑归位至 `core/brain/douyin-decision.mjs`。
  4. 瘦身 `tools/commands/douyin-dm-server.mjs` 为调用 `core/brain/douyin-decision.mjs` 的薄入口，删除 `adapters/douyin/`。
- **verify_cmd**: `python -m py_compile connectors/douyin/worker.py connectors/douyin/rpa_actions.py && node tools/run-tests.mjs --tier=fast`

#### `N42` · QQ 1,379L 拆解为薄翻译器 `connectors/qq/` + `core` 决策
- **depends_on**: `["N30"]`
- **write_set**: `connectors/qq/**`、`core/brain/qq-decision.mjs`、`tools/commands/qq-server.mjs`
- **execution_steps**:
  1. 创建 `connectors/qq/manifest.json`（`platform: "qq"`, `runtime: "node"`, `entry: "index.mjs"`）。
  2. 将 `tools/commands/qq-server.mjs`（1,379L）一分为二：
     - `connectors/qq/index.mjs`（**硬红线 ≤ 350 行**，严禁 import `core/`）：只做 NapCat WebSocket 事件 ↔ Local Connector Protocol（`inbound` / `outbox` / `ack` / `heartbeat`）的双向协议翻译。
     - `core/brain/qq-decision.mjs`：承接 QQ 对话回复、语音/表情触发、主动搭话与群聊冷却策略，消费 `brain_events` 并写入 `outbox_items`。
  3. 将 `tools/commands/qq-server.mjs` 改为向后兼容的薄启动器（≤ 80 行，委托启动 `connectors/qq/index.mjs`），严禁出现 `spawnSync`。
- **verify_cmd**: `node --check connectors/qq/index.mjs && node --check core/brain/qq-decision.mjs && node --check tools/commands/qq-server.mjs && node tools/run-tests.mjs --tier=fast`

- **Layer 4 Commit**: `refactor(v5-dag): complete layer 4 (N40-N42 extract wechat/douyin/qq to connectors/)`

---

### Layer 5：第三刀 —— 范围冻结、V5 真棘轮与终态总验收

#### `N50` · 落盘范围冻结契约与包清单更新
- **depends_on**: `["N40", "N41", "N42"]`
- **write_set**: `docs/SCOPE_FREEZE.md`、`package.json`
- **execution_steps**:
  1. 编写 `docs/SCOPE_FREEZE.md`，明确冻结规则：
     - **Tier 1（核心生命体，允许迭代）**：`core/brain`、`core/lib/memory`、`core/infra/state-db`、`src/client/stage`、`lib/esp32`。
     - **Tier 2（可插拔外部渠道，冻结玩法）**：`connectors/*`（只修平台接口失效，严禁往 `core/` 添加单一平台特判字段）。
     - **Tier 3（遗产与卫生，只减不增）**：禁止大体积快照、二进制、临时目录入库。
  2. 更新 `package.json` `files`：新增 `"connectors"`，移除已空的 `"adapters"`（若 `adapters/` 已空则物理删除）。
- **verify_cmd**: `node -e "const p=JSON.parse(require('fs').readFileSync('package.json','utf8')); if(!p.files.includes('core')||!p.files.includes('connectors')||p.files.includes('runtime')) process.exit(1)"`

#### `N51` · 升级 `scripts/arch-lint.mjs` 为 V5 真实架构棘轮
- **depends_on**: `["N40", "N41", "N42"]`
- **write_set**: `scripts/arch-lint.mjs`
- **execution_steps**:
  1. 固化以下 **6 项 V5 硬门禁**：
     - **零空气层**：断言 `runtime/` 目录不存在。
     - **严格单向 DAG**：
       - `core/` 严禁 import `lib/`、`tools/`、`connectors/`；
       - `lib/` 严禁 import `tools/`、`connectors/`；
       - `connectors/` 严禁 import `core/`、`lib/`、`tools/`（强制只走 HTTP Connector Protocol）。
     - **零同步阻塞**：`core/`、`lib/`、`connectors/`、`tools/commands/qq-server.mjs` 严禁 `spawnSync` / `execSync`。
     - **空 `catch {}` 新棘轮**：以当前最新实测总数向上取整 `+5` 作为新硬上限（严格低于 V4 的 `375`），且强制 `core/infra/state-db.js` 与 `lib/channels.js` 空 `catch === 0`。
     - **单文件红线**：`StagePage.jsx <= 250L`，`connectors/qq/index.mjs <= 350L`，未豁免新文件 `<= 500L`。
     - **交付物红线**：`client.js < 450 KiB`，零内联 `data:image/webp;base64,`，`git ls-files < 600`。
- **verify_cmd**: `node scripts/arch-lint.mjs`

#### `N52` · 全量终态验收与自动战报（EXIT NODE）
- **depends_on**: `["N50", "N51"]`
- **write_set**: `[]`（只读验收 + 最终提交）
- **execution_steps**:
  1. 依次执行：
     - `npm run lint:arch`
     - `npm run test:fast`
     - `npm run check:client`
     - `node test/host-routes-test.mjs`
     - `node test/state-db-v5-test.mjs`
     - `node test/connector-protocol-test.mjs`
     - `node test/connector-manifest-test.mjs`
  2. 提交 Layer 5 commit：`refactor(v5-dag): complete layer 5 (N50 scope freeze, N51 v5 arch-lint, N52 final verification)`。
  3. 汇总输出最终战报（仅在此处结束时输出一次）：包含每层 commit SHA、基线 vs 终态指标对比表、所有测试通过率、以及任何 `DEFERRED_BLOCKER`（若有）。
- **verify_cmd**: `npm run lint:arch && npm run test:fast && npm run check:client`

---

## 4. 一键喂给 Agent 的启动指令模板

```text
请严格阅读并执行 docs/v5-arch-unification-dag-plan.md 中的全部 DAG 节点（N00 -> N52）。
遵循第 0 节“全自动无人值守执行协议”：中途不设任何人工检查点、不要停下来汇报或询问确认，按拓扑层自动推进并完成每层验证与原子 commit，遇到单节点失败自动自愈（最多 3 次）或按规则回滚隔离，直至 N52 全部验收通过后一次性输出最终战报。
```
