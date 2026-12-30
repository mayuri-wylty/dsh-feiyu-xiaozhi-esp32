# dsh-feiyu Post-V3 架构清债执行计划（Wave 0 + Wave 4–8 · DAG 编排）

> **基线日期**：2026-12-30  
> **适用仓库**：`dsh-feiyu`（`D:\AgentCode\project\dsh-feiyu-xiaozhi-esp32`）  
> **编排策略**：有向无环图（DAG）+ 写集合隔离（Disjoint Write-Set）+ 单节点原子验证与静态棘轮（Ratchet）  
> **核心原则**：不搞停产大重写；同一拓扑层内的并发节点严格保证修改文件集不相交，每个节点自带确定性验收命令与单 commit 回滚粒度。

---

## 1. 基线快照（实测指标）

| 指标 | 当前基线（2026-12-30） | 清债目标（Wave 8 收口后） |
| :--- | :--- | :--- |
| Git 跟踪文件总数 | `2,370`（含 `firmware/` 1,845 个） | `< 550` |
| 核心目录空 `catch {}`（`lib`+`src`+`tools`） | `590`（`lib` 224 / `src` 83 / `tools` 283） | 关键路径 `0` 裸吞错，总计 `< 120`（全部收敛至 `swallow()`） |
| `lib/` 同步 FS / `spawnSync` | `readFileSync` 49 / `writeFileSync` 24 / `spawnSync` 0 | 同步 FS `< 25`，`spawnSync` 保持 `0` |
| `tools/` 同步 FS / `spawnSync` | `readFileSync` 147 / `writeFileSync` 97 / `spawnSync` 17 | 常驻运行时（`qq-server` 等）`spawnSync = 0` |
| `.jsonl` 散落引用 vs `state-db` | `118` 处 `.jsonl` / `2` 处 `state-db` | 共享状态与记忆索引统一走 `feiyu-state.sqlite` |
| 单文件体积红线 | `StagePage.jsx` 1,000L、`gateway.js` 867L、`world.js` 816L、`qq-server.mjs` 1,452L | 新文件 `<= 500L`，核心上帝文件拆至 `< 450L` |
| 既有不变量（硬约束） | `client.js` 332.7 KiB (`< 450 KiB`)、67 条 exact 路由、零内联 webp、WCAG AA | 100% 保持绿灯 |

---

## 2. DAG 拓扑依赖图

```mermaid
flowchart TD
    T00["T00 · Wave 0<br/>封存 Wave 1-3 基线 commit"]

    %% Layer 1: 4 路并发（写集合完全隔离）
    T40["T40 · Wave 4<br/>新建 lib/ & src/ swallow 黑匣子"]
    T50["T50 · Wave 5<br/>冻结存储边界 + state-db 扩表"]
    T60["T60 · Wave 6<br/>解耦 firmware/ 的 6 处引用"]
    T70["T70 · Wave 7<br/>前端 StagePage.jsx 1000L 拆解"]

    %% Layer 2: 多路并发
    T41["T41 · Wave 4<br/>替换 lib/ P0 143 处空 catch + 诊断出口"]
    T42["T42 · Wave 4<br/>替换 src/ 37 处空 catch"]
    T43["T43 · Wave 4<br/>替换 tools/ 62 处空 catch"]
    T51["T51 · Wave 5<br/>打通 tools/brain & memory 接入 state-db"]
    T61["T61 · Wave 6<br/>剥离 firmware/ 出主仓 + 清理大二进制"]
    T62["T62 · Wave 6<br/>归位 douyin_interact.py & wechat/ 至 adapters/"]

    %% Layer 3: 收敛与拆解
    T52["T52 · Wave 5<br/>消灭 scheduler/config-store/qq-server 同步 IO"]
    T71["T71 · Wave 7<br/>后端上帝文件拆解 world/gateway/index"]

    %% Layer 4: 收编与分层
    T72["T72 · Wave 7<br/>新建 runtime/ 收编 tools/ + 迁移 lib/ 43 处引用"]
    T80["T80 · Wave 8<br/>run-tests.mjs 三档测试分层"]

    %% Layer 5: 终态棘轮门禁
    T81["T81 · Wave 8<br/>scripts/arch-lint.mjs 4 项静态棘轮接入 CI"]

    T00 --> T40 & T50 & T60 & T62 & T70

    T40 --> T41 & T42 & T43
    T70 --> T42
    T50 --> T51
    T60 --> T61

    T51 --> T52
    T41 --> T52 & T71
    T43 --> T52
    T62 --> T71

    T52 --> T72
    T71 --> T72
    T62 --> T72
    T61 --> T80
    T62 --> T80

    T42 --> T81
    T72 --> T81
    T80 --> T81
```

### 关键路径（Critical Path）与并发度
- **关键路径**：`T00 → T50 → T51 → T52 → T72 → T81`（共 6 跳，决定整体收口周期）。
- **最大并发度**：Layer 1 可 **5 路并行**（`T40`、`T50`、`T60`、`T62`、`T70`），Layer 2 可 **6 路并行**（`T41`、`T42`、`T43`、`T51`、`T61` 独立推进），前提是严格遵守各节点的 `write_set` 隔离。

---

## 3. 分层节点执行规格（Execution Spec）

### Layer 0：Pre-Flight 屏障

#### `[T00]` 封存 Wave 1–3 基线（Wave 0）
- **前置依赖**：无
- **写集合**：当前 21 个未提交文件（`git status` 全部变更）
- **执行动作**：
  1. 复核 `git diff --stat`，确认无误提交的临时文件或敏感密钥。
  2. 运行全量基线门禁。
  3. 单独 commit：`chore(v3): commit post-v3 hardening waves 1-3 baseline`。
- **验收门禁**：
  ```powershell
  node scripts/build-client.mjs --check
  node tools/run-tests.mjs v3-
  node test/host-routes-test.mjs
  git status --short
  ```
- **回滚策略**：无（本节点本身即回滚锚点）。

---

### Layer 1：5 路零冲突并发扇出

#### `[T40]` 建立吞错黑匣子基础设施（Wave 4）
- **前置依赖**：`T00`
- **写集合**：`lib/swallow.js`（新建）、`src/client/lib/swallow.js`（新建）、`test/swallow-test.mjs`（新建）
- **执行动作**：
  1. 实现 `lib/swallow.js`：`swallow(scope, err, meta)` 写入定长环形缓冲（200 条）与按 `scope` 聚合计数表，提供 `getSwallowSummary()` 与 `resetSwallowStats()`；支持 `FEIYU_DEBUG_SWALLOW=1` 节流打印。
  2. 实现 `src/client/lib/swallow.js`：前端轻量封装，写入 `window.__FEIYU_ERRORS__` 环形数组（上限 100 条）。
  3. 编写单元测试覆盖环形淘汰、计数聚合与空/非 Error 对象容错。
- **验收门禁**：`node test/swallow-test.mjs`

#### `[T50]` 冻结 SQLite vs JSONL 边界与 `state-db` 扩表（Wave 5）
- **前置依赖**：`T00`
- **写集合**：`lib/state-db.js`、`test/state-db-brain-test.mjs`（新建）
- **执行动作**：
  1. 明确数据边界：共享状态/队列/记忆索引一律进 `feiyu-state.sqlite`；跨语言单向管道（如 `wechat_bot.py` → `wechat-tail.mjs`）保留为只追加 JSONL。
  2. 在 `lib/state-db.js` 现有 4 张表（`kv_state`、`outbox_items`、`forage_items`、`journal_entries`）基础上新增 `brain_events` 表及幂等迁移函数，保持 `FEIYU_DATA_DIR` 隔离与 WAL + `busy_timeout=5000`。
- **验收门禁**：`node test/state-db-brain-test.mjs && node test/v3-hardening-test.mjs`

#### `[T60]` 解耦 `firmware/xiaozhi-esp32` 的 6 处引用（Wave 6）
- **前置依赖**：`T00`
- **写集合**：`lib/esp32/contracts.js`、`lib/esp32/mcp-client.js`、`lib/esp32/tts/sovits-sentence.js`、`tools/avatar/pack.mjs`、`test/esp32-avatar-pack-test.mjs`、`test/esp32-gateway-test.mjs`
- **执行动作**：
  1. 审查上述 6 个文件中所有 `firmware/` 与 `xiaozhi-esp32` 路径/常量引用。
  2. 将硬编码相对路径统一改为 `process.env.FEIYU_FIRMWARE_DIR` 解析；缺失外部固件目录时，相关测试优雅 skip 或使用最小内联 fixture。
- **验收门禁**：`node test/esp32-avatar-pack-test.mjs && node test/esp32-gateway-test.mjs`

#### `[T62]` 归位 Python 适配器至 `adapters/`（Wave 6）
- **前置依赖**：`T00`
- **写集合**：`adapters/douyin/douyin_interact.py`（移动自根目录）、`adapters/wechat/wechat_bot.py`（移动自 `wechat/`）、`lib/adapter-paths.js`（新建）、`package.json`、以及引用该路径的 10+7 处调用方（`lib/connections-douyin.js`、`scripts/merge-feiyu-config.mjs`、`tools/commands/douyin*.mjs`、`tools/commands/watch.mjs`、`tools/commands/selftest.mjs`、`tools/lib/speechfix.mjs`、`tools/brain/assemble.mjs`、`tools/brain/migrate.mjs`、`tools/brain/wechat-tail.mjs`、`lib/index.js`、`tools/run-tests.mjs` 及 5 个相关测试）
- **执行动作**：
  1. `git mv douyin_interact.py adapters/douyin/douyin_interact.py` 与 `git mv wechat adapters/wechat`。
  2. 新增 `lib/adapter-paths.js` 提供 `resolveDouyinScript()` / `resolveWechatDir()`，统一替代散落的路径拼接，并把 `adapters` 加入 `package.json` 的 `files`。
- **验收门禁**：`node test/comment-engage-test.mjs && node test/reply-style-test.mjs && node test/brain-migrate-test.mjs`

#### `[T70]` 前端 `StagePage.jsx` 千行拆解（Wave 7）
- **前置依赖**：`T00`
- **写集合**：`src/client/stage/StagePage.jsx`、`src/client/stage/StageViewport.jsx`（新建）、`src/client/stage/StageControls.jsx`（新建）、`src/client/stage/useStageController.js`（新建）、`client.js`
- **执行动作**：
  1. 将 1,000 行（44.8 KB）的 `StagePage.jsx` 按职责拆为：容器编排（`< 250L`）、舞台立绘/动效视图、语音/快捷交互控件、状态与副作用 Hook。
  2. 重新构建 `client.js`，确保 bundle 体积与视觉行为零回归。
- **验收门禁**：`node scripts/build-client.mjs && node scripts/build-client.mjs --check && node test/client-stage.mjs`

---

### Layer 2：吞错收敛、存储打通与仓库物理瘦身

#### `[T41]` 替换 `lib/` P0 143 处空 `catch {}` 并接入诊断出口（Wave 4）
- **前置依赖**：`T40`
- **写集合**：`lib/services.js`(42)、`lib/index.js`(35)、`lib/scheduler.js`(22)、`lib/esp32/gateway.js`(16)、`lib/routes/world.js`(14)、`lib/routes/next.js`(14)
- **执行动作**：
  1. 将 6 个核心文件的裸 `catch {}` 统一替换为 `catch (err) { swallow('module:op', err); }`，不改变原有控制流。
  2. 在既有健康/状态返回体中挂载 `swallowedErrors: getSwallowSummary()`（不新增路由，守住 67 条 exact 路由契约）。
- **验收门禁**：`node test/host-routes-test.mjs && node tools/run-tests.mjs v3-`

#### `[T42]` 替换 `src/` 37 处空 `catch {}`（Wave 4）
- **前置依赖**：`T40`、`T70`
- **写集合**：`src/client/lib/audio.js`(20)、`src/client/lib/store.js`(17)、`client.js`
- **执行动作**：将音频引擎与前端 Store 的裸 `catch {}` 接入 `src/client/lib/swallow.js` 并重新构建 `client.js`。
- **验收门禁**：`node scripts/build-client.mjs --check && node test/client-stage.mjs`

#### `[T43]` 替换 `tools/` 高频运行时 62 处空 `catch {}`（Wave 4）
- **前置依赖**：`T40`
- **写集合**：`tools/commands/qq-server.mjs`(22)、`tools/lib/imggen.mjs`(15)、`tools/lib/bili-write.mjs`(14)、`tools/commands/web.mjs`(11)
- **执行动作**：接入 `lib/swallow.js`（或轻量化 CLI 透传封装），消除多平台静默吞错黑洞。
- **验收门禁**：`node tools/run-tests.mjs`（受影响套件）

#### `[T51]` 打通 `tools/brain/` 与记忆链路接入 `state-db.js`（Wave 5）
- **前置依赖**：`T50`
- **写集合**：`tools/brain/paths.mjs`(21 处 `.jsonl`)、`tools/brain/event.mjs`(5)、`tools/lib/memory.mjs`(10)、`lib/dream-bottle.js`(7)、`lib/outbox-learner.js`(5)、`lib/routes/memory.js`(4)
- **执行动作**：
  1. 将上述模块中对共享状态与事件流的 `.jsonl` 读写切换为 `lib/state-db.js` 事务 API。
  2. 首次启动自动导入历史 `.jsonl`（幂等、一次性迁移），保留原文件只读备份不删除。
- **验收门禁**：`node tools/run-tests.mjs v3- && node test/state-db-brain-test.mjs`

#### `[T61]` 剥离 `firmware/xiaozhi-esp32` 与重型静态资产（Wave 6）
- **前置依赖**：`T60`
- **写集合**：`firmware/xiaozhi-esp32/`（移出主仓改为独立 repo 或 submodule）、`.gitmodules`（若用 submodule）、`.gitignore`、`test/ui-shots/before/`
- **执行动作**：
  1. 将 `firmware/xiaozhi-esp32` 从主仓普通目录剥离（保留 `docs/firmware-boundaries.md` 说明独立拉取方式）。
  2. 将 `test/ui-shots/before/*.png`（736 KB）与 `baseline.html`（300 KB）改为本地生成或外置基线包，从 Git 跟踪列表移除。
- **验收门禁**：`git ls-files | Measure-Object -Line`（目标 `< 550`）且 `node tools/run-tests.mjs v3-` 全绿。

---

### Layer 3：同步阻塞清零与后端上帝文件拆分

#### `[T52]` 消灭高频同步 IO 与常驻进程 `spawnSync`（Wave 5）
- **前置依赖**：`T51`、`T41`、`T43`
- **写集合**：`lib/scheduler.js`(15 同步 IO)、`lib/config-store.js`(10)、`tools/commands/qq-server.mjs`(17 同步 IO/spawn)
- **执行动作**：
  1. `lib/config-store.js` 改为内存读缓存 + 异步临时文件原子 rename 写。
  2. `lib/scheduler.js` 热路径全面改用 `fs/promises`。
  3. `tools/commands/qq-server.mjs` 彻底移除 `spawnSync`，改用异步 `execFile`，避免语音/图片转换阻塞 QQ 事件循环。
- **验收门禁**：`node tools/run-tests.mjs v3-` + 静态断言 `qq-server.mjs` `spawnSync === 0`。

#### `[T71]` 后端三大上帝文件拆分（Wave 7）
- **前置依赖**：`T41`、`T62`
- **写集合**：`lib/routes/world.js`(816L)、`lib/esp32/gateway.js`(867L)、`lib/index.js`(711L) 及对应拆分出的子模块
- **执行动作**：
  1. `lib/routes/world.js` 拆分为 `world-feed.js`、`world-interact.js` 与路由注册壳（每文件 `< 350L`）。
  2. `lib/esp32/gateway.js` 分离协议帧编解码与连接状态机。
  3. `lib/index.js` 分离插件装配生命周期与业务路由挂载。
- **验收门禁**：`node test/host-routes-test.mjs && node test/esp32-gateway-test.mjs && node tools/run-tests.mjs v3-`

---

### Layer 4：运行时收编与测试分层

#### `[T72]` 新建 `runtime/` 收编 `tools/` 常驻业务（Wave 7）
- **前置依赖**：`T52`、`T71`、`T62`
- **写集合**：`runtime/platforms/`、`runtime/brain/`、`runtime/avatar/`（迁自 `tools/`）、原 `tools/` 薄 shim、以及 `lib/` 中 43 处引用 `tools/` 的文件、`package.json`
- **执行动作**：
  1. 将常驻业务模块（`qq-server.mjs`、`douyin.mjs`、`douyin-dm-server.mjs`、`bili-write.mjs`、`brain/*`、`avatar/*`）迁入 `runtime/`。
  2. 第一阶段在原 `tools/` 路径保留 1 行 `export * from '../../runtime/...'` 兼容 shim，分批将 `lib/` 43 处引用切到 `runtime/`。
  3. 全部测试全绿后删除 shim，`tools/` 回归纯 CLI/自检/测试运行器职责，并将 `runtime` 加入 `package.json` 的 `files`。
- **验收门禁**：`node tools/run-tests.mjs` + 静态断言 `lib/` 对 `tools/` 引用数 `=== 0`。

#### `[T80]` `tools/run-tests.mjs` 三档分层（Wave 8）
- **前置依赖**：`T61`、`T62`
- **写集合**：`tools/run-tests.mjs`、`package.json`
- **执行动作**：
  1. 将 155 个测试文件显式划分为三档：
     - `test:fast`：纯单测与契约门禁（目标 `< 15s`）
     - `test:integration`：SQLite 状态迁移、队列、多平台模拟
     - `test:hardware`：ESP32 模拟音频与 UI 12 视口回归
  2. 在 `package.json` 注册对应 npm scripts。
- **验收门禁**：`npm run test:fast`（耗时 `< 15s` 且 100% 通过）。

---

### Layer 5：终态防反弹门禁

#### `[T81]` 上线 `scripts/arch-lint.mjs` 静态棘轮（Wave 8）
- **前置依赖**：`T42`、`T72`、`T80`
- **写集合**：`scripts/arch-lint.mjs`（新建）、`tools/run-tests.mjs`、`package.json`
- **执行动作**：
  1. 实现 `scripts/arch-lint.mjs`，以配置文件或内置基线强制锁定 4 条只降不升的棘轮：
     - **空 `catch {}` 棘轮**：`lib/` + `src/` + `runtime/` 总数不得高于当前实测基线；
     - **同步阻塞红线**：`lib/` 与 `runtime/` 严禁 `spawnSync` / `execSync`，同步 FS 数量不得反弹；
     - **单文件行数红线**：新文件 `<= 500L`，存量超限白名单只减不增；
     - **核心不变量聚合**：`client.js < 450 KiB`、零内联 `webp` base64、67 条路由集合无重复、`lib/` 零反向依赖 `tools/`。
  2. 接入 `npm run test:fast` 与 CI 工作流。
- **验收门禁**：`node scripts/arch-lint.mjs && npm run test:fast`

---

## 4. 机器可读 DAG 清单（供 Agent / 调度器直接解析）

```yaml
dag_version: "1.0"
project: "dsh-feiyu"
plan_doc: "docs/v4-arch-debt-plan.md"
critical_path: ["T00", "T50", "T51", "T52", "T72", "T81"]

nodes:
  - id: T00
    wave: 0
    layer: 0
    title: "Commit Wave 1-3 hardening baseline"
    depends_on: []
    write_set: ["<current-working-tree>"]
    verify_cmd: "node scripts/build-client.mjs --check && node tools/run-tests.mjs v3- && node test/host-routes-test.mjs"
    status: pending

  - id: T40
    wave: 4
    layer: 1
    title: "Create lib/swallow.js and src/client/lib/swallow.js"
    depends_on: ["T00"]
    write_set: ["lib/swallow.js", "src/client/lib/swallow.js", "test/swallow-test.mjs"]
    verify_cmd: "node test/swallow-test.mjs"
    status: pending

  - id: T50
    wave: 5
    layer: 1
    title: "Freeze SQLite vs JSONL boundary and add brain_events table"
    depends_on: ["T00"]
    write_set: ["lib/state-db.js", "test/state-db-brain-test.mjs"]
    verify_cmd: "node test/state-db-brain-test.mjs && node test/v3-hardening-test.mjs"
    status: pending

  - id: T60
    wave: 6
    layer: 1
    title: "Decouple 6 firmware/xiaozhi-esp32 path references"
    depends_on: ["T00"]
    write_set:
      - "lib/esp32/contracts.js"
      - "lib/esp32/mcp-client.js"
      - "lib/esp32/tts/sovits-sentence.js"
      - "tools/avatar/pack.mjs"
      - "test/esp32-avatar-pack-test.mjs"
      - "test/esp32-gateway-test.mjs"
    verify_cmd: "node test/esp32-avatar-pack-test.mjs && node test/esp32-gateway-test.mjs"
    status: pending

  - id: T62
    wave: 6
    layer: 1
    title: "Move douyin_interact.py and wechat/ into adapters/ with adapter-paths.js"
    depends_on: ["T00"]
    write_set: ["adapters/**", "lib/adapter-paths.js", "package.json", "lib/connections-douyin.js", "scripts/merge-feiyu-config.mjs"]
    verify_cmd: "node test/comment-engage-test.mjs && node test/reply-style-test.mjs && node test/brain-migrate-test.mjs"
    status: pending

  - id: T70
    wave: 7
    layer: 1
    title: "Split 1000-line StagePage.jsx into viewport/controls/controller"
    depends_on: ["T00"]
    write_set: ["src/client/stage/StagePage.jsx", "src/client/stage/StageViewport.jsx", "src/client/stage/StageControls.jsx", "src/client/stage/useStageController.js", "client.js"]
    verify_cmd: "node scripts/build-client.mjs && node scripts/build-client.mjs --check && node test/client-stage.mjs"
    status: pending

  - id: T41
    wave: 4
    layer: 2
    title: "Replace 143 P0 empty catches in lib/ and expose swallowedErrors"
    depends_on: ["T40"]
    write_set: ["lib/services.js", "lib/index.js", "lib/scheduler.js", "lib/esp32/gateway.js", "lib/routes/world.js", "lib/routes/next.js"]
    verify_cmd: "node test/host-routes-test.mjs && node tools/run-tests.mjs v3-"
    status: pending

  - id: T42
    wave: 4
    layer: 2
    title: "Replace 37 empty catches in src/client/lib/"
    depends_on: ["T40", "T70"]
    write_set: ["src/client/lib/audio.js", "src/client/lib/store.js", "client.js"]
    verify_cmd: "node scripts/build-client.mjs --check && node test/client-stage.mjs"
    status: pending

  - id: T43
    wave: 4
    layer: 2
    title: "Replace 62 empty catches in tools/ runtime hotspots"
    depends_on: ["T40"]
    write_set: ["tools/commands/qq-server.mjs", "tools/lib/imggen.mjs", "tools/lib/bili-write.mjs", "tools/commands/web.mjs"]
    verify_cmd: "node tools/run-tests.mjs v3-"
    status: pending

  - id: T51
    wave: 5
    layer: 2
    title: "Migrate tools/brain & memory JSONL writers to state-db.js"
    depends_on: ["T50"]
    write_set: ["tools/brain/paths.mjs", "tools/brain/event.mjs", "tools/lib/memory.mjs", "lib/dream-bottle.js", "lib/outbox-learner.js", "lib/routes/memory.js"]
    verify_cmd: "node tools/run-tests.mjs v3- && node test/state-db-brain-test.mjs"
    status: pending

  - id: T61
    wave: 6
    layer: 2
    title: "Extract firmware/xiaozhi-esp32 out of main repo and prune binary snapshots"
    depends_on: ["T60"]
    write_set: ["firmware/xiaozhi-esp32/**", ".gitignore", "test/ui-shots/before/**"]
    verify_cmd: "node tools/run-tests.mjs v3-"
    status: pending

  - id: T52
    wave: 5
    layer: 3
    title: "Eliminate sync IO and spawnSync in scheduler, config-store, qq-server"
    depends_on: ["T51", "T41", "T43"]
    write_set: ["lib/scheduler.js", "lib/config-store.js", "tools/commands/qq-server.mjs"]
    verify_cmd: "node tools/run-tests.mjs v3-"
    status: pending

  - id: T71
    wave: 7
    layer: 3
    title: "Split backend god files: world.js, gateway.js, index.js"
    depends_on: ["T41", "T62"]
    write_set: ["lib/routes/world.js", "lib/esp32/gateway.js", "lib/index.js"]
    verify_cmd: "node test/host-routes-test.mjs && node test/esp32-gateway-test.mjs && node tools/run-tests.mjs v3-"
    status: pending

  - id: T72
    wave: 7
    layer: 4
    title: "Consolidate tools/ runtimes into runtime/ and migrate 43 lib/ imports"
    depends_on: ["T52", "T71", "T62"]
    write_set: ["runtime/**", "tools/**", "lib/**", "package.json"]
    verify_cmd: "node tools/run-tests.mjs"
    status: pending

  - id: T80
    wave: 8
    layer: 4
    title: "Tier 155 tests into test:fast, test:integration, test:hardware"
    depends_on: ["T61", "T62"]
    write_set: ["tools/run-tests.mjs", "package.json"]
    verify_cmd: "npm run test:fast"
    status: pending

  - id: T81
    wave: 8
    layer: 5
    title: "Add scripts/arch-lint.mjs 4-way ratchet gate to npm test"
    depends_on: ["T42", "T72", "T80"]
    write_set: ["scripts/arch-lint.mjs", "tools/run-tests.mjs", "package.json"]
    verify_cmd: "node scripts/arch-lint.mjs && npm run test:fast"
    status: pending
```
