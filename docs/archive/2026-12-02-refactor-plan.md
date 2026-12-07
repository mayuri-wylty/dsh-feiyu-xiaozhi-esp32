# 大肥鱼插件：自动化 / 易用性 / 体验感 重构执行计划

> **【已归档 2026-12-07】T00～T13 已全部完成并合入，本文仅作记录。**

## Context

本仓库 `dsh-feiyu` 是 DSH 桌面端的陪伴角色插件：一套人格与八层记忆，服务 B站、QQ、微信、抖音、小智 ESP32 五个通道。功能广度已接近产品级，治理与上手体验仍是个人工具级（11-18 评审结论：综合约 6/10）。

2026-12-02 的评估确认了三个产品事实：

1. **从零到能用要 14 步手工流程**：装插件、改 JSON、拷 Cookie、注入 NapCat（要 UAC）、三个 Python venv、放行防火墙、构建烧录固件、做形象包。绝大多数步骤只有文档说明，没有工具支持。
2. **设置面板是一块 2910 行的单文件**：诊断信息大量藏在 `title` 悬停里，首次配置没有引导，失败后没有「下一步做什么」。
3. **高风险能力没有隔离**：唱歌/RVC、自我升级、自由上网与陪伴对话平级摆放；`selfUpgrade` 的提示词授权与执行闸门语义相反（`tools/lib/persona.mjs:420` 用 `!== false`，`tools/commands/web.mjs:209` 用 `=== true`）。

本次要把插件从「能跑」推进到「装得起来、看得懂、坏了能修」，并把高风险能力收进实验区。

## 进度总览（2026-12-02）

| 阶段 | 任务 | 状态 | 提交 |
|---|---|---|---|
| 第一批 | T00 验证基座 | ✅ 已完成 | `bbb39a1` |
| 第二批 | T01 面板拆分 | ✅ 已完成 | `29bb03b` |
| 第二批 | T02 测试接缝 | ✅ 已完成 | `caa859a` |
| 第二批 | T03 路由模块化 | ✅ 已完成 | `d5cf2a4` `ca92fcf` `f6033e4` |
| 第三批 | T04 配置服务 | ✅ 已完成 | `f809c36` |
| 第四批 | T05 诊断注册表 | ✅ 已完成 | `4f58f1e` |
| 第四批 | T06 CLI + 文档 | ✅ 已完成 | `907535d` |
| 第四批 | T07 首屏待处理 | ✅ 已完成（已合入） | `3632c2e` → `6846ae0` |
| 第四批 | T09 卡片去噪 | ✅ 已完成（已合入） | `b81591d` → `fae0a66` |
| 第四批 | T11 ESP32 宿主侧 | ✅ 已完成（已合入） | `fdad04a` → `4a97827` |
| 第四批 | T08 向导与修复面板 | ✅ 已完成（已合入） | `26092a6` → `0dad74a` |
| 第四批 | T10 实验区 | ✅ 已完成（已合入） | `0c014ba` → `93c62f1` |
| 收尾 | T12 CI 收口 | ✅ 已完成 | `8d7aa51` |
| 收尾 | T13 固件文档 | ✅ 已完成 | `4dd7d87` |

当前验证基线（T12 收口后）：**110 套 / 通过 105 / skip 5 / fail 0**；`node scripts/build-client.mjs --check` ✓（27 片段 / 4341 行）；`npm run test:e2e` 13/13；`--measure` 360/420/768/1100 无横向溢出；ui-shots 基线已按 T07–T10 全部合入后的面板重冻，`--compare` 逐字节相等。

## 已对齐的需求（采访结论，不再重议）

| 维度 | 决定 |
|---|---|
| 目标用户 | 以主人自己为主；第二个使用者必须能照文档装起来 |
| 部署机 | 本机是纯开发机：profile（`~/.dsh/profiles/desktop`）未装插件，无 SoVITS/NapCat/ffmpeg/ESP-IDF；dsh CLI **存在但不在 PATH**——`D:\APP\DSH\resources\runtime\cli\bin\dsh.cmd`（`dsh plugin --help` 实测可用）。之后要装到本机，所以本机安装与验证是计划的一部分 |
| 通道现状 | 最近没有任何通道在真实使用 → 主战场是首次配置与排障；运行期体验只能靠模拟设备验证 |
| 优先级 | A 自动化 / B 易用性 / C 体验感 同等重要，按依赖排序 |
| 面板 | **全面重构**：拆模块；首屏 = 待处理清单 + 状态总览，点进去就地修复；现有卡片保留为细节层 |
| 首次配置与排障 | **向导 + 一键修复**（防火墙、重启网关、重测连接、轮换令牌） |
| 高风险功能 | 唱歌/RVC、自我升级、自由上网移入「实验区」，默认关闭、显式解锁，但仍要整理打磨 |
| 前端风格 | 布局自己解释；删除不必要的辅助标签；必要说明用 tooltip |
| ESP32 | 只做宿主侧与诊断；固件改动只出设计与验证清单（本机无 ESP-IDF） |
| 交付方式 | DAG + Claude Code Agent Teams：每个任务一个独立 worktree，按依赖顺序合并 |

## 评估发现（证据摘要）

### 自动化
- 依赖安装有 `scripts/setup-deps.ps1`（NapCat / 抖音 / 微信 venv、配置合并），但脚本结尾自己列出 4 项「仍需手动」：抖音扫码、微信客户端登录、QQ 扫码、NapCat 的 OneBot 端口配置。
- 固件 OTA 地址以 `CONFIG_OTA_URL` 编译期写死（`main/ota.cc:59-67`；快照里没有任何代码写 `wifi.ota_url`，虽然读取时优先 NVS）；固件里没有 mDNS。换网络只能重烧。
- **令牌轮换不需要重烧，但需要「网关重启 + 设备断电重启」**：网关在构造时缓存配置（`lib/esp32/gateway.js:196`），改 token 对运行中的网关不可见；固件在 WS 连接时从 NVS 读 token（`websocket_protocol.cc:80-82`），只在开机走 OTA 时刷新 NVS（`main/ota.cc:203-222`、`main/application.cc:398-409`）。这个能力目前没有任何 UI 暴露。
- 固件连不上 OTA 时重试 10 次后放弃（`main/application.cc:481-528`），之后只能重启设备。诊断必须能区分「网关没起」「防火墙拦了」「IP 变了」。
- 配置写入有多个写者：`lib/index.js:166` 的 `writeCfgFile`、`tools/commands/focus.mjs:30` 的裸 `writeFileSync`、`tools/lib/config.mjs` 的 `saveEsp32Config`。宽松读会把坏 JSON 吞成 `{}` 再整份覆盖（`lib/index.js:153`）。

### 易用性
- 面板全部诊断靠 `title` 悬停：状态条摘要、状态点原因、自检详情、形象包不可用原因、白名单保存失败。
- 「测试连接」通过即自动设为主用（`client.js:906` 硬编码 `auto: true`），唯一线索是按钮 tooltip。
- 25+ 条 toast 文案、每行状态词（已配置/未配置/已加入/未检测/进程在跑）、DangerZone 计数器构成残余噪音。
- 首次配置没有引导；QQ/抖音/微信/ESP32 各自不同的登录方式散落在卡片里。
- 无 `<label htmlFor>` 关联、无 `aria-live`、无 `aria-describedby`，键盘可达性有限。
- 三套 client 测试（`client-general`、`client-qq-wechat`、`client-bili-douyin`）根本没登记进 `tools/run-tests.mjs`。

### 体验感
- ESP32：唤醒问候、逐句流式合成、情绪表情、打断只能按 BOOT 键（无 AEC）。
- 失败时人类得不到解释：设备连不上只在串口和面板「最近错误」里，主人不在电脑前就完全不知道。
- 主人获取通知的渠道只有 QQ（`sendOwnerQQ`），QQ 关着时闹钟如实记 `platform-off:qq`，没有替代通道。
- 短视频「需主人确认发布」在 README 里是承诺，面板里没有发布入口。

### 验证基座（2026-12-02 实测，**开工前必须先修**）

`node tools/run-tests.mjs` 在干净检出上 **6/101 挂**（T00 修好循环依赖前是 7 套：`recall-push` 是其中一个，修完后剩 6），`ui-shots` 完全跑不起来。计划里每个任务的完成标准都写着「跑全量测试」，在这条基线上绿灯不说明任何事。

> **T00 已完成（2026-12-02）**：真 bug 已修（新增叶子模块 `tools/brain/legacy-projector.mjs` 承载投影器，绕开 record ⇄ memory 的循环）；5 个环境套件已改为 `SKIP` 并打印安装方式；`voice-emotion-test` 的文本断言已换成行为断言；`ui-shots` 已能跑通并与重冻后的基线逐字节相等。当前基线：**101 套 / 通过 96 / skip 5 / fail 0**，退出码 0。

> **T04 之后（2026-12-02）**：基线推进到 **106 套 / 通过 101 / skip 5 / fail 0**（T02 登记 3 套孤儿套件、T03 加 `host-routes-test`、T04 加 `config-store-test`）。**T05 之后是 107 套 / 通过 102 / skip 5 / fail 0**（加了 `doctor-test`）。后续任务的「全量绿」以这个数字为准。

| 套件 | 症状 | 性质 |
|---|---|---|
| `recall-push-test` | `Cannot access '_project' before initialization`（`tools/brain/record.mjs:24` 被 `tools/lib/memory.mjs:112` 在模块初始化期调用） | **真 bug**，不是环境问题 |
| `voice-emotion-test` | 断言源码文本 `const ref = pool[0]`，源码早已改掉 | 过时的文本断言 |
| `card-match` / `comment-engage` / `reply-style` | 缺 `D:/social-auto-upload` 的 python | 环境依赖 |
| `video` / `wanvid` | 缺 ffmpeg | 环境依赖 |

`ui-shots` 三重问题：① React 来源不存在——README 写 `D:\AI_Code\_tmp_react`，而 `render-html.mjs` 实际算出来的是 `D:\AgentCode\_tmp_react`（`path.resolve(root,'..','..','_tmp_react')`），两个都没有；DSH 运行时也不带 react，`findReactBase()` 又不查仓库自己的 `node_modules`；② 基线 `before/baseline.html` 停在 `d6c15b9`，之后 `db680e6` 给 client.js 加了多设备推送选择器（`avatar-device`），DOM 已不同——`fixtures.mjs:223-225` 已喂两台设备，所以重跑就会渲染出选择器，CSS 字节对得上、DOM 对不上；③ 仓库 blob 是 LF、工作区是 CRLF（`core.autocrlf=true`，仓库里没有 `.gitattributes`），`client.js` 的 CSS 模板字面量里带着 CR 字节，而 `baseline.html` 是唯一 LF 文件——任何逐字节比较都会随检出方式漂移。

**另有覆盖盲区**（T03 已补）：`lib/index.js` 的宿主路由**零 HTTP 级测试**——没有任何测试构造 ctx 或 import `lib/index.js`。精确账目：**24 个 `route()` 调用点 → 25 条注册路径**（23 条静态 + 1 条循环展开成 `voice-tryall`/`sing` 两条；其中 24 条在 `/dsh-feiyu/api/` 下，另 1 条是 `/dsh-feiyu/` 静态页）。**T03 实测还漏算了连接中心的 4 条**（`connections`、`connections/check`、`qq/qrcode`、`douyin/login`），所以搬迁前是 29 条，T04 加 `/api/config/repair` 后是 30 条，T05 再加 `/api/doctor` 与 `/api/doctor/fix` 后是 **32 条**——`test/host-routes-test.mjs` 以 32 条为准。

## 方案

### 1. 面板：源码拆分 + 确定性拼接构建

- 新目录 `src/client/`，按**文件名排序自动拼接**（`00-shell.js`、`10-api.js`、`20-primitives.js`、`18-css.js`、`30-card-*.js`、`3*-cards-*.js`、`5*-pane-*.js`），避免共享索引文件成为合并热点。T01 实际落地时把顺序定为**原 `client.js` 的行序**（见任务简报 T01），因为三套按源码标记切片的测试还依赖它。
- `scripts/build-client.mjs` 输出 `header + body + footer`，body 每行统一前缀两个 tab。**不用 esbuild**：会引入 devDependency、产物跨版本不稳定，还可能引入 `process`/`global` shim 破坏「工厂内只允许 `require("react")`」的契约。
- 构建脚本必须做两项检查：**顶层重复声明**（`const|let|function|class` 撞名直接失败，现有 `API`/`CSS`/`Card` 等都在同一作用域）与**顶层可执行语句**（只在文件顺序确定时允许）。注意 `node --check` 本身就能抓出顶层重复声明（实测：给 `const API` 加一个同名声明，`node --check` 直接报 `Identifier 'API' has already been declared`），可以直接复用而不是自己写解析器。
- **`--check` 必须先归一化换行再比较**：仓库 blob 是 LF、工作区是 CRLF（`core.autocrlf=true`），CSS 模板字面量里的换行是**字面量内容**（会进 DOM 的 `<style>`），不能靠"统一 LF 输出"绕过——要么生成物里的模板字面量保持 LF、要么比较前对两侧都做 CRLF→LF，且规则写进构建脚本注释。否则 `--check` 在别人的检出上必然误报。
- `__test` 改为注册表：header 里 `const __test = {}`，各模块 `__test.X = X`，footer 里 `exports.__test = __test`，避免每条泳道都改同一段字面量。
- 加 `--check` 模式：内存中重新生成并与仓库里的 `client.js` 比较（按上一条归一化），漂移即测试失败。
- `package.json` 的 `exports["./client"]` 仍指向根 `client.js`；`files` 补上 `feiyu.config.example.json`、`docs/`、`scripts/`（README 与 DEPLOY 都引用），`src/client` 只开发用、不发布。

### 2. 宿主路由模块化

- 新增 `lib/routes/`：把 `lib/index.js` 里 24 个 `route()` 调用点（25 条注册路径）按域拆成 `config.js`、`connections.js`、`esp32.js`、`media.js`、`memory.js`、`doctor.js`，`lib/index.js` 只保留装配。
- 这是配置服务与 ESP32 任务能并行、不互相改同一个文件的前提。
- **搬迁前先补网**：这些路由目前零 HTTP 级测试。先写一个假 ctx（`{ get, webServer: { register }, effect, connection }`）把插件 `apply` 一遍，断言「注册的 (method, path) 集合（**25 条，含循环展开的 `voice-tryall`/`sing`**）+ 是否过信任栅栏 + 错误形状」与搬迁前逐条相等，作为 T03 的入场券与出场判据。没有这张网，"路径/方法/鉴权/错误形状完全不变"这句话无法验证。

### 3. 配置服务：单一权威

- 新模块 `lib/config-store.js`：严格读、临时文件 + rename 原子写、跨进程短临界区锁、每次写前 `.bak`、schema 校验、统一 `SECRET_PATHS`。
  - **不能复用 `tools/lib/lock.mjs`**：它是进程单实例锁（进程存活期间一直持有、失败返回 `null`、绑 `process.on('exit')` 释放），拿它做读-改-写临界区会让并发写静默失败（第二写者拿到 `null` 就直接放弃，丢更新且不报错）。需要独立的**短临界区**锁：`wx` 抢占 + 有界重试 + 超时放弃，或直接走 temp+rename 的 CAS 重试（读时记 mtime/hash，写前比对）。
- 宿主路由、`tools/commands/focus.mjs`、`tools/lib/config.mjs` 的 `saveEsp32Config` 全部改走它。
- **损坏配置的语义**：`GET /api/config` 返回 `200 { ok:false, code:'E_CONFIG_CORRUPT', configPath }`（让面板能渲染修复入口，而不是静默显示空配置）；`POST /api/config` 拒绝写入并返回 `409`。
  - ⚠️ 这与现有前端不兼容：`client.js` 的 `api()` 在 `data.ok === false` 时直接 throw（除非传 `opts.allowNotOk`）。T04 改后端的同时必须定好前端契约——要么面板对 `/config` 传 `allowNotOk: true` 并自己判 `code`，要么后端改用 `errors[]` 之外的形状；否则面板只会落进 catch，渲染不出修复入口。这一条写进 T04 的完成标准。
- 面板保存失败要回滚草稿（当前只弹 toast，草稿保留错误值）。

### 4. 诊断注册表 + 一键修复

- 新目录 `lib/doctor/`，聚合现有探针，**不重新实现探测**：`selftest`（`tools/commands/selftest.mjs`）、ESP32 自检（`lib/esp32/selfcheck.js`）、连接中心（`lib/connections.js`）、`/status` 与 `/services`（`lib/index.js:422-480,1118`）、端口探活（`portHealthy`）、依赖探测（Python venv、NapCat、ffmpeg、Chrome、ESP-IDF）、配置校验、网络变化（OTA 请求里的 `board.ip` 与当前 LAN IP 对比）。
- 条目形状：`{id, source, severity, title, detail, checkedAt, stale, fix?: {kind: 'auto'|'elevated'|'manual', label, why}}`。`stale` 必须有：`/selftest` 会起一个 90 秒子进程。
- 修复契约：按 id 白名单 → `preconditions()` → `apply()` → **`verify()` 重跑原探针**。面板只在 `verify()` 翻转时清掉条目，并显示 `verify` 的时间戳；绝不采信 `apply()` 的返回值。
  - `auto`：重启通道进程、重建网关、补数据目录、补配置段、从 `.bak` 恢复。
  - `elevated`：防火墙规则（`Start-Process -Verb RunAs`，现有模式见 `lib/index.js:1183`），用 `-DisplayName "feiyu-esp32"` 做幂等键，用非提权的 `Get-NetFirewallRule` 验证。
  - `manual`：B站 Cookie、NapCat 扫码、设备断电重启、路由器固定 IP。

### 5. 向导与实验区

- 向导按平台分组：选平台 → 填必填 → 测试 → 启用；每步显示医生给出的阻塞项。
- 实验区：唱歌/RVC、自我升级、自由上网、人格进化归入「实验」分组，默认关闭，首次开启需确认。
- 修正 `selfUpgrade`：新增唯一 `selfUpgradeAllowed(cfg)`，同时驱动提示词（`tools/lib/persona.mjs`）与执行闸门（`tools/commands/web.mjs`）；关闭时提示词不含授权句。
- 删除冗余文案；必要解释改为可聚焦 tooltip（`aria-describedby` + 键盘可触发），不只用 `title`。

### 6. 自动化工具与文档

- `feiyu doctor`（人类可读 + `--json`）、`feiyu setup`（幂等引导，复用 `setup-deps.ps1` 的能力）。
- `scripts/setup-deps.ps1` 增加依赖探测与「缺什么」摘要；文档从「14 步」改为「一条命令 + 向导」。
- `scripts/dev-install.ps1`：定位 DSH 运行时、`dsh plugin add link:`、重启提示、跑 doctor。
- 同时清掉安装性硬编码：`lib/index.js:542`（音色目录）、`lib/index.js:1296`（SoVITS 路径）、`lib/connections-douyin.js:11`（抖音 venv）、`tools/lib/persona.mjs:423`（会把本机路径写进提示词）。

## 任务 DAG

| ID | 任务 | 依赖 | 独占文件 | 完成标准 | 验证 |
|---|---|---|---|---|---|
| T00 | **验证基座修复** ✅ | — | `tools/brain/record.mjs`、`tools/brain/legacy-projector.mjs`、`tools/lib/memory.mjs`、`tools/lib/owner-facts.mjs`、`test/recall-push-test.mjs`、`test/voice-emotion-test.mjs`、`test/ui-shots/**`、`tools/run-tests.mjs`、`package.json` | **0 fail**（5 个环境依赖套件显式 `SKIP` 并打印原因与安装方式，不是删）；`ui-shots` 能跑通且基线可复现 | `node tools/run-tests.mjs`（`fail 0`）`&& node test/ui-shots/render-html.mjs --out base2 --compare test/ui-shots/before/baseline.html`（逐字节相等） |
| T01 | 面板拆分 + 确定性构建 + 面板注册表 ✅ | T00 | `client.js`(生成物)、`src/client/**`、`scripts/build-client.mjs`、`package.json` | ✅ `--check` 通过（换行已归一化）；现有套件 + `ui-shots` 基线通过 | `node scripts/build-client.mjs --check && node tools/run-tests.mjs client` |
| T02 | 测试接缝迁移 + 登记孤儿套件 ✅ | T01 | `test/client-*.mjs`、`test/esp32-settings-test.mjs`、`test/ui-shots/render-html.mjs`、`tools/run-tests.mjs` | ✅ 不再有标记/缩进切片；三套孤儿测试已登记 | `node tools/run-tests.mjs` |
| T03 | 宿主路由模块化 ✅ | T00 | `lib/routes/**`、`lib/index.js`、`lib/services.js`、`test/host-routes-test.mjs` | ✅ 先产出路由契约快照测试（**实际 29 条**：24 个调用点 + 循环展开 + 连接中心 4 条），搬迁后快照不变 | `node test/host-routes-test.mjs && node tools/run-tests.mjs` |
| T04 | 配置服务 ✅ | T01,T03 | `lib/config-store.js`、`lib/routes/settings.js`、`lib/routes/esp32.js`、`lib/index.js`、`lib/services.js`、`tools/commands/focus.mjs`、`tools/commands/voice.mjs`、`tools/lib/config.mjs`、`src/client/50-pane-feiyu.js`、`test/config-store-test.mjs` | ✅ 损坏 JSON 有结构化返回**且前端能渲染修复入口**；并发写不丢更新；保存失败回滚草稿 | ✅ 新增 `config-store-test`（72 条）+ 坏配置全流程 + 5 个前端子用例 |
| T05 | 诊断注册表 + `/api/doctor(/fix)` ✅ | T03,T04 | `lib/doctor/**`、`lib/routes/doctor.js`、`lib/index.js`（仅装配 + 两行 import）、`test/host-routes-test.mjs`、`tools/run-tests.mjs` | ✅ 8 个探针只翻译现有结果；修复白名单 18 条（auto 7 / elevated 2 / manual 9）；成功只认 verify-by-reprobe | ✅ 新增 `test/doctor-test.mjs`（99 条，含「apply 撒谎」「apply 抛错但探针翻转」两个反例）+ 路由快照 30→32 + 真实 apply 上下文里的坏配置一键修复 |
| T06 | `feiyu doctor`/`setup` + 依赖探测 + 文档 ✅ | T05 | `tools/commands/doctor.mjs`、`setup.mjs`、`tools/feiyu.mjs`、`DEPLOY.md`、`README.md`、`docs/REPRODUCE.md`、`docs/esp32-channel-manual.md` | `feiyu doctor --json` 可被面板消费 | 本机按新文档走一遍最小安装 |
| T07 | 面板壳 + 待处理面板 ✅ | T01,T02,**T05** | `src/client/00-shell.js`、`src/client/32-statusbar.js`、`src/client/36-pending.js`（新建） | 首屏「待处理 + 状态总览」；卡片仍挂载 | 渲染测试覆盖三态 |
| T08 | 向导与修复面板 ✅ | T01,T02,T05 | `src/client/62-pane-wizard.js`、`src/client/64-wizard/*.js` | ✅ 修复 → 重探 → 清除 | UI 测试覆盖三种失败路径 |
| T09 | 卡片去噪与 tooltip ✅ | T01,T02 | `src/client/3*-cards-*.js`、`src/client/4*-card-*.js`、`src/client/20-primitives.js` | ✅ 删除冗余文案；tooltip 键盘可达 | 行为断言不变 |
| T10 | 实验区 + selfUpgrade 统一 ✅ | T04,T09 | `tools/lib/config.mjs`、`tools/lib/persona.mjs`、`tools/commands/web.mjs`、`src/client/66-pane-experimental.js` | ✅ 单一 `selfUpgradeAllowed()`；默认关闭 | 两条权限测试 |
| T11 | ESP32 宿主侧 ✅ | T03,T05 | `lib/esp32/host.js`、`gateway.js`、`lib/routes/esp32-token.js`、`lib/doctor/probes/esp32-network.js` | 令牌轮换（含网关重启与设备断电提示）；网络变化告警 | `npm run test:e2e`；轮换后旧 token 401 |
| T12 | CI 收口 + 基线重冻结 ✅ | T02,T06,T07–T11 | `tools/run-tests.mjs`、`test/ui-shots/before/**`、`.github/workflows/ci.yml` | ✅ 单一清单；未登记文件检测；Windows CI | 截图人工复核 |
| T13 | 固件设计与验证清单（仅文档）✅ | — | `docs/firmware-*.md` | ✅ 说明 token/网络/重烧边界 | 逐行核对 `firmware/xiaozhi-esp32/` 源码 |

**争用文件裁决**：`client.js` 只由构建生成，合并后重建；`package.json` 先归 T00（加 `devDependencies` 里的 react/react-dom，仅供 ui-shots）、再归 T01（`files`/`exports`/构建脚本入口）；`lib/index.js` 归 T03，其余任务只在 `lib/routes/` 加文件；`tools/run-tests.mjs` 按 **T00 → T02 → T03（只追加一行 `host-routes-test`）→ T05/T11（各追加自己的一行）→ T12** 的顺序串行改，谁在自己分支里要登记新套件，就等前一个合入后再 append，不重排清单；`tools/lib/config.mjs` 先 T04 后 T10；`tools/feiyu.mjs` 归 T06；`ui-shots/before/**` 先由 T00 重冻一次（修好 React 与陈旧基线），T12 在所有面板泳道合入后再冻一次。

**文档归属拆开**（T06 不再独占 `docs/**`）：`docs/frontend-manual.md` 由面板泳道各自更新自己改到的章节（T07 首屏/状态条、T08 向导、T09 卡片、T10 实验区），T06 负责 `DEPLOY.md`/`README.md`/`docs/REPRODUCE.md`/`docs/esp32-channel-manual.md`，T13 负责 `docs/firmware-*.md`。

合并顺序：第一批 `T00`（必须最先、单独合入）；第二批 `T01 → T02` 与 `T03` 可并行；`T04` 等 `T01`+`T03`，`T05` 等 `T04`；之后 `T06/T07/T08/T09/T10/T11` 并行（T07/T08 等 T05，T10 等 T04+T09），`T12` 最后，`T13` 随时可做。

## 任务简报（给执行 agent）

每个任务开独立 worktree，只改「独占文件」；跨任务需要的改动写进交付说明。

**T00** ✅ 已完成（2026-12-02），实际做法记录如下，供 T01 起的泳道参照。三件事各自独立、可单独回退：
① **修真 bug**：循环依赖是 `record.mjs` → `owner-facts.mjs:11` → `memory.mjs:14` → `record.mjs`。当 `record.mjs` 先被加载时，它的依赖链在 record 的**模块体还没执行**时就跑到了 `memory.mjs:112` 的 `brainRecord.setLegacyProjector(...)`，此时 `let _project` 仍在 TDZ → 崩。**`let` 换 `var` 不够**：那样不再抛错，但 record 自己的 `var _project = null` 会在依赖求值之后执行，把刚注入的投影器覆盖成 `null`，dual 模式静默失效。**实际采用的做法**：把投影器搬进新的叶子模块 `tools/brain/legacy-projector.mjs`（零 import，必然被完整求值后才返回），`record.mjs` 从它读 `projectLegacy()`，`memory.mjs` 向它注入。比「惰性安装」更简单，且不依赖任何调用时序。**新增断言**（`test/recall-push-test.mjs` ①b）：dual 模式下新记录仍落旧文件 `qq/episodes.jsonl`，且保留 `kind:push` —— 防止「修好崩溃、丢了投影」。
② **环境套件标 skip** ✅：`tools/run-tests.mjs` 新增 `REQUIRES` 表（套件 → 缺失依赖的探测函数），缺依赖时打印 `SKIP：缺 <什么>` + 安装方式并计为 skip，**条目一条没删**。探测的是 `D:/social-auto-upload/.venv/Scripts/python.exe`、`D:/social-auto-upload/douyin_interact.py`、`ffmpeg`（PATH 或 `D:/rvc/bin/ffmpeg.exe`）。`voice-emotion-test` 的 `/const ref = pool\[0\]/` 文本断言已换成行为断言：同一句话在 candidates=1/3/默认三种情况下拿到的 `ref_audio_path`/`prompt_text` 必须相同（候选只换采样运气，不换嗓子）。
③ **修 ui-shots** ✅：`findReactBase()` 的候选列表第一位改成仓库根（`<root>/node_modules`），`npm i -D react@18 react-dom@18` 已落进 `devDependencies`（仅测试用，不进 `files`，不影响「构建零依赖」）。`before/baseline.html` 已用当前 `client.js` 重冻（现在含 `avatar-device` 多设备选择器），落盘前统一 CRLF→LF；`render-html.mjs` 新增 `--compare <基线>`：脚本内逐字节比对，两侧都先归一化换行，不一致时打印首个差异的行号、偏移与上下文并退出 1。`desktop.png`/`narrow.png` 已一并重截。实测 `--measure` 在 360/420/768/1100 四个宽度都无横向溢出。

**T01** ✅ 已完成（2026-12-02，`29bb03b`），实际做法记录如下：
- `client.js` 切成 `src/client/` 下 **18 个片段**，`scripts/build-client.mjs` 按文件名排序拼回。片段内不写模块体缩进（构建统一补两 tab）；`// @raw` 首行的片段（`00-shell.js`、`18-css.js`、`99-footer.js`）原样拼接。产物**一律 LF**：CSS 模板字面量的换行是字面量内容，不能随 `core.autocrlf` 漂移；`--check` 两侧先 CRLF→LF 再比（实测在 LF 与 CRLF 两种检出下都通过）。
- 两道闸门都实测过：加一个 `const API = ...` 撞名片段 → `Identifier 'API' has already been declared`（复用 `vm.Script` 编译，不自写解析器）；加一行 `doSomething();` → 报「顶层可执行语句」并指出文件名与行号。
- `__test` 改注册表：`00-shell.js` 建 `const __test = {}`，各片段末尾 `__test.X = X;`（构建器只认这一种顶层语句），`99-footer.js` 统一 `exports.__test = __test`。产物与旧文件的差异因此只有 28 行新增 / 6 行删除，全是注册表相关。
- **拼接顺序刻意保持原行序**（`00-shell → 10-api → 15-utils → 18-css → 20-primitives → 25-connections → 30-card-esp32 → 32-statusbar → 34-cards-general → 36-memory-page → 38-cards-qq-wechat → 40-cards-freedom → 42-cards-quota → 44-card-douyin → 46-card-bili → 50-pane-feiyu → 60-pane-memory → 99-footer`）。原因：`test/client-general.mjs` 与 `test/client-bili-douyin.mjs` 按 `// ===== XxxCard =====` 标记在**产物**里切片，`test/esp32-settings-test.mjs` 按两 tab 缩进切函数——重排不改行为但会让这三套错位（实测重排后 client-general 的 api 路径集合、client-bili-douyin 的 QuotaRow 段落都找不到）。T02 把接缝迁到 `__test` 后，顺序就只剩可读性意义。
- `package.json`：`files` 补 `feiyu.config.example.json`/`docs`/`scripts`，新增 `build:client`/`check:client`；`exports["./client"]` 仍指向根 `client.js`。`src/client/README.md` 记录了拼接规则与「新代码怎么注册 `__test`」。
- 验证：`--check` ✓；`node tools/run-tests.mjs` → 101 套 / 通过 96 / skip 5 / fail 0；`ui-shots --compare` 与基线逐字节相等；七套 client 测试（含三套未登记的）全绿。

**T02** ✅ 已完成（2026-12-02），实际做法记录如下：

- **接缝全部迁到 `__test`，不再切产物文本**。七套 client 测试现在都只 `require('client.js')` 后取 `exports.__test`，没有一处按 `// ===== Xxx =====` 标记或两 tab 缩进切函数。`src/client/` 的文件顺序因此只剩可读性意义（T01 刻意保留的原行序不再是约束）。
- **字段保真改成行为比对**：`client-general.mjs`、`client-qq-wechat.mjs` 把旧版（`git show 171d079:client.js`）在内存里补一行 `exports.__old = {...}` 后 `vm.runInThisContext` 真跑，新旧两侧用同一套极小 hooks 运行时与同一个驱动（开关/单选/输入/下拉/按钮各触发一遍），逐集合比较「渲染期读到的 draft 键 / `setDraft` 写入键 / `save` 叶子路径 / 服务回调 / api 路径」。`client-bili-douyin.mjs` 沿用冻结副本 `test/fixtures/client-old-cards.txt` 的同一驱动。断言强度用故意改坏验证过（漏掉 `owner.qq`、`genReview`、`wechat.rhythm`、翻转 `isZeroNum('0')` 都会红）。
- **断言意图没有降级**：`client-render.mjs` 的 `31 + 8 + 1 - 1`（39 个开关）改成遍历计数——按「具名设置项（`data-key`）25 个 + NumberField 的「不限」开关（个数由 `.fy-unl` 容器数推出）9 个 + 卡头平台开关 5 个」三类分别断言，并断言三类之和等于总数、每个卡头恰有一个平台开关；`toDraft` 键数改成 59 键集合比对（`client-general` 与 `client-bili-douyin` 各一份）。`client-primitives.mjs` 的 FreeBrowse 段把旧夹具切片换成了旧侧契约常量（读/写/路径/回调/文案），并注明冻结副本的真跑比对归 `client-bili-douyin.mjs`。
- **CSS 断言改读注入的 `<style>`**：`client-memory.mjs`、`client-render.mjs` 的窄屏规则正则改为对 `styleTags[0].textContent` 断言，不再读源码文件。
- **三套孤儿套件已登记**：`tools/run-tests.mjs` 在 `client-primitives.mjs` 之后追加 `client-general.mjs`、`client-qq-wechat.mjs`、`client-bili-douyin.mjs`（只追加，不重排）。
- 验证：`node tools/run-tests.mjs` → **104 套 / 通过 99 / skip 5 / fail 0**；`node scripts/build-client.mjs --check` ✓；`node test/ui-shots/render-html.mjs --out base2 --compare test/ui-shots/before/baseline.html` → 与基线逐字节相等。

**T03** ✅ 已完成（2026-12-02，`d5cf2a4` 入场券 → `ca92fcf` 形状快照 → `f6033e4` 搬迁），实际做法记录如下：
- **先补网再搬**：`test/host-routes-test.mjs` 构造假 ctx（`{ get, connection, webServer: { register }, sessionController, effect }`）把插件 `apply` 一遍，把注册顺序、路径、`kind` 逐条写死。搬迁前后同一份清单都绿 —— 这就是「路径/方法/鉴权/错误形状完全不变」的可验证形式。
- **实际是 29 条不是 25 条**：原计划的 24 个 `route()` 调用点之外，`registerConnectionRoutes()` 自己还注册了 4 条（`connections`、`connections/check`、`qq/qrcode`、`douyin/login`），所以搬迁前是 **24 + 1（循环展开的 `voice-tryall`/`sing`）+ 4 = 29 条**。T04 再加 `/api/config/repair` 后是 30 条（见 T04）。
- **按域拆成 6 个文件**：`lib/routes/esp32.js`（网关 7 条 + 云端 provider 2 条，后者在 T04 改了 persist 接线）、`status.js`（status/cookie/selftest）、`media.js`（report/watch/review/bili-watch/voice-test/voice-tryall/sing）、`memory.js`（memory/memory-v2/brain/persona）、`platforms.js`（platforms/services）、`settings.js`（静态页/config，T04 起多一条 repair）。`lib/index.js` 从 1200+ 行降到 487 行，只剩装配；进程生命周期（`qqProc`/`wechatProc`/`freeRoamProc`…、`focusTick`、`resetOnExitToggles`）搬进 `lib/services.js`（414 行）。
- `rejected()`（非回环 → 403 `只接受本机回环访问`；栅栏缺失 → 503 fail-closed）与 `route()` 包装（`try/catch` → 500 `{ok:false,error}`）原样复用，没重写。
- 快照测试除了注册清单，还钉了三样：每条路由都真的过信任栅栏、`requestRejection` 的返回码原样透传且不写响应体、只读路由的顶层键与搬迁前一致（`/status` 14 键、`/services` 8 个进程槽等）。
- 验证：`node test/host-routes-test.mjs` 11/11；`node tools/run-tests.mjs` → **105 套 / 通过 100 / skip 5 / fail 0**。

**T04** ✅ 已完成（2026-12-02），实际做法记录如下：
- **新模块 `lib/config-store.js`**（322 行）：严格读（坏 JSON / 读盘失败**抛错**，绝不当 `{}` 写回）、短临界区锁（`wx` 抢占 + 有界重试 + 10s 过期，`LOCK_TIMEOUT_MS=2000`）、临时文件 + rename 原子写、**写前把上一份合法配置留成 `.bak`**（坏文件不覆盖 `.bak`）、schema 校验、统一 `SECRET_PATHS`（`llm`/`imageGen`/`vision`/`ledger` 的 key + `esp32.token` + provider 密钥，后者从注册表推导不手抄）。没复用 `tools/lib/lock.mjs` —— 那是进程单实例锁，第二写者会静默放弃、丢更新。
- **所有写者收口**：`lib/routes/settings.js`、`lib/routes/esp32.js` 的 providers persist、`lib/index.js`（平台开关迁移 / 完全自由自启 / 退出复位）、`lib/services.js` 的 `focusTick`（有 store 走锁，无 store 退回旧读写对，供测试）、`tools/commands/focus.mjs`、`tools/lib/config.mjs` 的 `saveEsp32Config`、`tools/commands/voice.mjs`（`voice use` / `refclean --use`）。`lib/channels.js` 未动（本来就是严格读 + 出错拒写）。顺带删掉两处自造备份：`.esp32-providers.bak`、`.platforms2.bak` —— 统一由 store 的 `.bak` 负责。
- **坏配置语义**：`GET /api/config` → 200 `{ok:false, code:'E_CONFIG_CORRUPT', configPath, bakAvailable}`；`POST` → 409（坏文件原样不动）；新增 `POST /api/config/repair` → `store.repairFromBackup()`（坏文件留档 `.corrupt.<ts>`，`.bak` 本身保留），没有备份 / 备份也坏 → 409 `E_CONFIG_READ` / `E_CONFIG_CORRUPT`。锁冲突 → 503 `retryable:true`，schema 不过 → 400 + `problems[]`。
- **前端契约（计划里点名的阻塞项）**：`load()` 对 `/config` 传 `{ allowNotOk: true }` 并自己判 `j.ok === false`，渲染「配置文件损坏 / 配置读不出来」+ 文件路径 + 「从备份恢复 / 重新读取」（无备份时按钮禁用并说明）。`repairConfig()` 失败如实报错，不假装成功。
- **保存失败回滚草稿**：`cfgRef` 记住最近一次成功落盘的配置；`save()` 失败时把 patch 合进 `cfgRef` 算出受影响字段（`toDraft` 前后差异），只回滚这些键，不碰主人正在输入的其它内容。
- **验证**：新增 `test/config-store-test.mjs`（72 条：坏 JSON、`.bak`、恢复、抢锁、**真子进程并发写不丢更新**、脱敏）；`test/host-routes-test.mjs` 扩到 30 条并新增坏配置全流程（GET/POST/repair/无备份）；`test/client-render.mjs` 新增 5 个坏配置子用例（渲染修复入口、点击 POST repair、恢复后正常面板、无备份禁用、草稿回滚）；`test/esp32-sim/volc-scenarios.mjs` 的 persist 夹具改走 config-store（否则测的是旧实现）。全量 **106 套 / 通过 101 / skip 5 / fail 0**，`--check` ✓（18 片段 / 3039 行），`npm run test:e2e` 10/10。

**T05** ✅ 已完成（2026-12-02），实际做法记录如下：
- **注册表 `lib/doctor/index.js`**：`createDoctor({probes, fixes, ctx, now})` → `snapshot()` 逐个跑探针（单个抛错只落一条 `doctor.probe.<id>` warn + 记进 `probeErrors`，不让整张清单崩），归一化成固定形状 `{id, source, severity, title, detail, checkedAt, stale, fix?}`，按 blocker→warn→info 稳定排序，返回 `{ok, checkedAt, counts, entries, probeErrors?}`。`severity` 只认 `blocker|warn|info`，其它一律折成 `warn`；`stale` 在归一化里保留（自检报告是落盘产物，不是实时探针）。
- **8 个探针只翻译、不重探**：`config`（`store.readLenient()`，坏配置→`config.corrupt` blocker，detail 只说路径和有没有 `.bak`，不回显坏文件内容）、`datadir`（`statSync` + `accessSync(W_OK)`，**绝不 mkdir**——`GET /api/doctor` 被首屏轮询，只读接口不许有副作用）、`channels`（`channels.status()`）、`esp32`（`esp32Host.status()`，错误文本过 `sanitizeError`）、`firewall`（非提权 `Get-NetFirewallRule`，30 秒查询缓存 + `clearFirewallCache()`）、`bilibili`（`loadCred`）、`deps`（只读**用户配置原文**）、`selftest`（读落盘报告，7 天以上标 `stale`）。
- **两个「会天天报假警报」的坑**：① **开机宽限 `BOOT_GRACE_MS = 90_000`**——`reconcileAll()` 挂载后 12 秒才第一次对齐、spawn 到端口就绪又要几秒，这段时间报「进程没跑」会让人一开面板看见一片红；宽限内只在 `status().error` / `lastError` 已置位时才报。`startedAt` 由 `doctorCtx` 传进来。② **`deps` 探针不能读合并了 `DEFAULTS` 的配置**——`tools/lib/config.mjs` 的 `DEFAULTS` 里写死了开发机的 `D:/AI_Code/小智机器人/GPT-SoVITS/...`，合并读会在没装语音的机器上天天报「路径不存在」；改成只读 `store.readLenient().cfg`，主人没写过这一行就当他没配（测试里专门有一条：只有 `DEFAULTS` 有、用户文件没有的路径**不报**）。
- **修复白名单 18 条**（`lib/doctor/fixes.js`）：auto 7（`config.corrupt` 从 `.bak` 恢复、三个 `channel.*.down` 走 `reconcile(force)`、`esp32.gateway.down` / `esp32.token.unset`、`dataDir.missing`）、elevated 2（`esp32.firewall.missing` / `.disabled`，`Start-Process -Verb RunAs` + `-EncodedCommand`，`-DisplayName 'feiyu-esp32'` 做幂等键）、manual 9。**`apply()` 的返回值不参与判定**：`fix(id)` → `preconditions()` → `apply()`（try/catch 只留错误文本）→ **`snapshot()` 重跑全部探针**，看这个 id 还在不在。
- **HTTP 映射**（`lib/routes/doctor.js`）：未知 id / 前置条件不过 → 400；manual → 200 + `E_MANUAL_FIX`（带 label/why）；elevated 已发 UAC 但还没翻转 → **202 + `pending:true` + `pendingNote`**（UAC 要人等，不能报成失败）；执行了但重探仍在 → 409 `E_APPLY_FAILED`；重探翻转 → 200 `verified:true` + `verifiedAt`。`GET` 顺带返回 `fixable`（只有 auto/elevated）。
- **探针自带的 manual 入口也算已知 id**：`bilibili.cred.*` 与 `selftest.*` 的说明写在探针里、不在白名单表里。注册表会把它们记下来（`declaredFixes`），`fix(id)` 回 `E_MANUAL_FIX` 而不是 `E_UNKNOWN_FIX` —— 否则面板上明明画了按钮，一点却是「不在白名单里」。它们**不进 `fixableIds`**（面板不会给它们挂「一键修复」）。
- **路由注册懒建**：探针要读的是「此刻的」store / channels / esp32Host，注册时它们可能还没装配完，所以 `getDoctor()` 在第一次请求时才 `createDoctor`。
- **验证**：新增 `test/doctor-test.mjs`（99 条，自建 harness）。关键反例：`apply` 谎报 `{ok:true}` 但探针不翻转 → `verified:false`；`apply` 抛错但探针翻转 → `verified:true`（证明唯一判据是重探）。另有开机宽限三态、坏配置真实 `apply` 全流程（`.corrupt.*` 留档、`.bak` 保留、无备份时 `E_PRECONDITION`）、路由 405/400/未知 id。`test/host-routes-test.mjs` 快照 30→32 条，新增两条 HTTP 级医生测试。全量 **107 套 / 通过 102 / skip 5 / fail 0**，`--check` ✓（18 片段 / 3039 行）。

**T06** ✅ 已完成（2026-12-02，`907535d`），实际做法记录如下：
- **`tools/commands/doctor.mjs`**：`createDoctor({probes, fixes, ctx})` 的一个调用方 —— 探针、修复白名单、排序、`counts` 全来自 `lib/doctor`，没有第二份诊断逻辑。`--json` 输出 `{...snapshot, fixable, notProbed}`，与 `GET /api/doctor` 同一个条目形状，面板/脚本可直接吃。
- **命令行拿不到宿主对象，就不假装拿到**：`channels.status()` / `esp32Host.status()` 只存在于宿主进程；这三条探针（`channels` / `esp32` / `firewall`）在命令行版本里不跑，并把 id 列进 `notProbed`。硬凑一个「进程没在跑」正是 T05 踩过的假警报坑（空清单看起来像「一切正常」同理）。`startedAt: 0`（命令行不受 90 秒开机宽限影响），`fixes` 里去掉必须由宿主执行的那 7 条。
- **只读**：不建数据目录（`dataDir` 探针用 `stat`/`access`）、不写配置、不碰 token；一键修复仍只在面板里点，命令行只打印「面板里可一键修复 / 需要人来做」。
- **`tools/commands/setup.mjs`**：只做「探测 → 传 `-SkipXxx` → 汇总」，安装逻辑仍是 `scripts/setup-deps.ps1`（SHA256、zip-slip 检查、venv、junction 一份）。已装的段落一秒跳过；`--dry-run` 只查不装；`--json` 机器读；结尾列出只能人做的扫码/粘 cookie，最后调 `doctor.mjs` 复检（不另写一份「装好了没有」）。Python 只在抖音/微信缺时才要求。
- **文档**：`DEPLOY.md` 新增「〇、先跑这两条命令」，第十一节从「10 步手工」改成「一条命令 + 面板向导」，顺手改掉过时的 NapCat 修复方式（`schtasks` → 面板待处理清单）与写死的 `D:\...` 路径（GPT-SoVITS/RVC/ffmpeg/微信/抖音都改成 `<仓库>` 或配置键）；`README.md` §4.1.1 补 setup/doctor、§七 改测试命令；`docs/REPRODUCE.md` 安装顺序重排（setup 与 doctor 进流程，自检两条并跑）；`docs/esp32-channel-manual.md` 去掉写死的本机路径与「当前登录号」这类一次性事实，并说明命令行 doctor 不查网关。
- **验证**：新增 `test/cli-doctor-test.mjs`（23 条）—— `--json` 形状与面板一致（字段、severity 白名单、排序、`fixable`）、`notProbed` 必须含三项且**不得**出现编造的 `esp32.*` / `channel.*` 条目、只读（不建目录不改配置）、人读模式说同一件事、`setup --dry-run` 不装、帮助里有两条命令、平台全关也不被闸门拦。全量 **108 套 / 通过 103 / skip 5 / fail 0**；`--check` ✓（18 片段 / 3039 行）。

**T07** ✅ 已完成（2026-12-02，`3632c2e`，合入 `6846ae0`），实际做法记录如下：
- **`src/client/36-pending.js`**（新建）：`PendingPanel` 挂在状态条之前，首屏就是「待处理清单 + 状态总览」；条目按 `/api/doctor` 的 `severity` 渲染（阻断/注意/提示），只有 `fixable` 里的 id 挂「一键修复」按钮，其余显示「需手动：」。`stale` 条目带「落盘报告」标记。空清单显示「一切正常」。
- **三态 + 四种修复结果**（`test/client-render.mjs`）：有 blocker / 只有 warn·info / 全部正常；修复按钮 200 verified（重拉清单、条目消失）、202 pending（提示等 UAC、条目保留）、400（显示前置条件原因）、409（用响应里的 `entry` 更新说明）。doctor 404 时降级、不拖垮整页。
- **卡片全部保持挂载**，只改顺序与可见性；状态点仍来自真实探针，修复成功后 `onFixed: loadLive` 刷新。
- **一个前端坑写进交付记录**：`/api/doctor` 有 blocker 时回 `200 {ok:false}`，前端必须 `allowNotOk` 放行 —— 与 `/config` 坏配置、`/selftest` 红项同一个坑（`api()` 见到 `ok:false` 直接 throw，会把「有待处理项」误判成请求失败）。
- **验证**：`--check` ✓（19 片段 / 3289 行）；`--measure` 在 360/420/768/1100 无横向溢出；`docs/frontend-manual.md` 3.5 页面布局改五块、第 4 章改「首屏：待处理清单与状态条」。

**T11** ✅ 已完成（2026-12-02，`fdad04a`，合入 `4a97827`），实际做法记录如下：
- **`POST /dsh-feiyu/api/esp32/token`**（`lib/routes/esp32-token.js`）：写新 token → 重启网关 → 返回 `nextStep` 提示「设备断电重启才会读新 token」。写配置失败回 `500 E_TOKEN_WRITE_FAILED` 且**不重启**；重启失败回 `500 E_RESTART_FAILED` 且带 `tokenSet:true`；平台关着回 `200` 带 `restarted:false`。**任何响应都不含新旧 token 明文**（测试从 store 反查验证）。
- **`lib/doctor/probes/esp32-network.js`**：`esp32.network.changed`（warn，manual 处方）。设备与电脑是两台机器，`board.ip` 与 `publicHost` 不可能相等，所以比的是 **`/24` 网段**；回环 / 169.254 / 非法 IP 跳过，交给现有 `esp32.publicHost` 探针。`DEFAULT_PROBES` 8 → 9，`doctor-test` 的数量断言同步改。
- **模拟器三个新场景**（`test/esp32-sim/run.mjs`）：轮换后旧 token 401 且连接不建立；重启后新 token 可连并完成 hello；`board.ip` 换网段触发告警（同网段不报）。`npm run test:e2e` 10 → 13。
- **合并冲突只有一处**：`tools/run-tests.mjs` 的串行 append（T06 的 `cli-doctor-test` 与 T11 的 `esp32-token-test`），按计划保留顺序、两条都留；`client.js` 合并后重新构建（`--check` ✓ 19 片段 / 3289 行）。全量 **109 套 / 通过 104 / skip 5 / fail 0**。

**T09** ✅ 已完成（2026-12-02，`b81591d`，合入 `fae0a66`），实际做法记录如下：
- **删掉的冗余文案**：大脑卡 API Key 的「已配置/未配置」、云端 ASR/TTS 密钥的「已保存/未配置」、ESP32 Token 分项的「已配置」后缀、在线设备的英文状态词（listening/idle）、「已加入」按钮（加入后消失，白名单 chip 即成员列表）、QQ 的「进程在跑/进程没跑」、DangerZone 的「已开 N 项」计数、形象推送目标的「（空闲）」后缀。真实状态信息没删，只是换成更省的表达（placeholder、状态点、chip）。
- **键盘可达 tooltip**：新增 `Tip` 原语与 `StatusDot` 的 `tip` 模式；触发元素是真实 `<button>`（「?」）或 `tabIndex=0` 的状态点，带 `aria-describedby` 指向常驻 DOM 的 `role="tooltip"` 气泡，`:hover` / `:focus-within` 显隐，失焦即收；原生 `title` 只作鼠标兜底。覆盖卡头状态原因、自检 detail、Token 配置态、设备状态、白名单读写失败、ASR 不可用、形象包详情、推送重启说明、QQ 网关 UAC、LLM 环境变量、云端字段 hint、测试连接副作用。
- **顺带补的可访问性基础**：`Field` 支持 `htmlFor`（数字框/配额行自动生成稳定 id），折叠组/DangerZone 补 `aria-controls`，动态提示补 `role="status"`/`role="alert"`，白名单保存失败加 `aria-invalid` + sr-only alert，英文 aria-label 换成可读中文。
- **测试改的是断言形式，不是放宽**：`title` 断言 → `aria-describedby` 指向 `role=tooltip` 且文本匹配；「已加入」→ 按钮消失 + 白名单 chip 存在；「已开 4/8」→ 组头无 summary 元素 + `.on` 开关计数；`client-primitives` 新增 `Field`/`StatusDot`/`Tip` 结构测试。
- **合并冲突（T09 从 `56d8108` 切出，不含 T07/T11）**：`src/client/18-css.js` 两边都在 CSS 末尾追加（T07 待处理清单、T09 tooltip），两段都保留；`docs/frontend-manual.md` 保留 T07 的五块布局与第 4 章标题、并入 T09 的 3.5.2 提示气泡，自由度区按 T09 去掉「已开项数」；`client.js` 一律由构建重建，不手合。
- **验证**：全量 **109 套 / 通过 104 / skip 5 / fail 0**；`--check` ✓（19 片段 / 3383 行）。未做真实 DSH 界面目检，验证来自 DOM 级测试。

**T08** ✅ 已完成（2026-12-02，`26092a6`，合入 `0dad74a`），实际做法记录如下：
- **`src/client/62-pane-wizard.js` + `src/client/64-wizard/*.js`**（新建 6 个片段）：向导挂在待处理清单下方，收起时只占一行「按向导配置」，展开后四步 —— 选平台 → 填必填 → 测试 → 启用。每个平台的前置条件与字段表在 `00-platforms.js` 里集中声明，步骤文件只负责渲染当前步。
- **失败不丢已填内容**：测试步失败时停在原步、保留输入并显示 doctor 给出的阻塞项；启用步只在测试通过后可点。`50-doctor.js` 让向导直接吃 `/api/doctor` 的条目，医生条目可以在向导里就地修复（修复 → 重探 → 条目消失）。
- **测试**：`test/client-render.mjs` 新增 239 行，覆盖三条失败路径（必填缺失、测试不通过、启用前有阻断项），并断言失败后输入值仍在。
- **合并冲突**：`18-css.js` 两边都在末尾追加（T09 tooltip、T08 向导），两段都保留；`docs/frontend-manual.md` 布局改六块（待处理 → 向导 → 状态条 → 卡片 → 通用 → 自由度），第 4 章标题改为「待处理清单、配置向导与状态条」；`client.js` 重建（26 片段 / 4255 行）。
- **验证**：全量 109 套 / 104 过 / 5 skip / 0 fail。

**T10** ✅ 已完成（2026-12-02，`0c014ba`，合入 `93c62f1`），实际做法记录如下：
- **单一权限函数**：`tools/lib/config.mjs` 导出 `selfUpgradeAllowed(cfg)`，默认关闭、只有显式解锁才为真。`tools/lib/persona.mjs` 的提示词授权句与 `tools/commands/web.mjs` 的执行闸门都只调它 —— 修掉了原来 `persona.mjs` 用 `!== false`、`web.mjs` 用 `=== true` 的语义相反（提示词说「可以自我升级」而闸门拒绝，或反过来）。关闭时提示词不含授权句。
- **实验区**：`src/client/66-pane-experimental.js`（新建）把唱歌/RVC、自我升级、自由上网、人格进化收进「实验功能」分组，默认全关；首次开启弹二次确认块，写清风险。`40-cards-freedom.js` 相应瘦身，自由度区变成「完全自由」总开关 + 「实验功能」分区 + 作息。
- **测试**：`test/experimental-zone-test.mjs`（40 条）—— 开启时提示词含授权且闸门放行、关闭时不含授权且闸门拒绝；实验区默认关闭、解锁后可见、四项都有常驻 tooltip 风险说明。
- **合并冲突**：`18-css.js` 保留 T08 向导样式并追加 T10 二次确认块；`frontend-manual.md` 六块布局保留向导一行，自由度区改为「完全自由」总开关 + 「实验功能」分区；`client.js` 重建（27 片段 / 4334 行）。
- **验证**：全量 110 套 / 105 过 / 5 skip / 0 fail；`npm run test:e2e` 13/13。

**面板收尾修正**（`eff4fd1`）：T09 的 tooltip 用 `visibility:hidden` 隐藏，绝对定位气泡仍计入 `scrollWidth`，卡在右边缘的「?」把 360px 页面撑到 513px（T10 的交付说明也提到了这条遗留）。改成 `display:none`（被 `aria-describedby` 引用的隐藏节点仍参与描述计算），窄屏下气泡右对齐并限宽。`--measure` 360/420/768/1100 全部通过。

**T06** 先读 `tools/feiyu.mjs`、`scripts/setup-deps.ps1`、`DEPLOY.md`、`docs/REPRODUCE.md`、`docs/esp32-channel-manual.md`。CLI 与面板共用 `lib/doctor`；文档不写死本机路径与 IP。

**T07** 先读 `client.js:1338-1387,2452-2875`、T05 产出的 `/api/doctor` 响应形状、`docs/frontend-manual.md` 首屏相关章节。`00-shell.js`/`05-statusbar.js`/`40-panes/10-pending.js` 是**你要新建**的文件，不在现有代码里。状态点仍来自真实探针；待处理项来自 `/api/doctor`；无待处理时显示「一切正常」；卡片保持挂载、只改顺序与可见性。

**T08** 先读 T07 产物、`docs/frontend-manual.md` 第 3/5/8 章。向导只做「选平台 → 填必填 → 测试 → 启用」；失败保留已填内容。

**T09** 先读 `client.js` 中全部 `title=`（`grep -n 'title:' client.js`）、T01 产出的 `src/client/` 目录结构、`src/client/20-primitives.js`。`cards/**` 由 T01 拆分时产生，T09 只在已拆出的文件上改。不删真实状态信息，只改呈现；tooltip 支持键盘聚焦（`aria-describedby` + `focus`/`blur`，不只用 `title`）。

**T10** 先读 `tools/lib/config.mjs:111-130`、`tools/lib/persona.mjs:415-423`、`tools/commands/web.mjs:127-215`、`client.js:2160-2275`。一个布尔量同时驱动提示词与执行闸门。

**T11** 先读 `lib/esp32/gateway.js:196,214-226`、`host.js:382-425,490-577`、`main/ota.cc:59-67,203-222`、`main/application.cc:481-528`。轮换流程必须包含：写新 token → 重启网关 → 提示设备断电重启；IP 变化只做检测与处方。**`test/esp32-sim/run.mjs` 现有场景只有 hello / 401 / listen→stt / 下行时序 / 打断，没有令牌轮换、网络变化、网关重启**——T11 必须自己把这三条加进模拟器（轮换后旧 token 得 401、重启后新 token 可连、`board.ip` 变化触发告警），否则计划里那句「`npm run test:e2e` 覆盖轮换/网络/重启」是空话。

**T12** 运行时校验「磁盘测试文件 vs 已登记文件」；CI 只跑无硬件套件；基线只在所有面板泳道合入后重冻结一次，附截图。

**T12** ✅ 已完成（2026-12-02，`8d7aa51`），实际做法记录如下：
- **未登记检测**：`tools/run-tests.mjs` 启动时扫 `test/` 下的 `*-test.mjs` 与 `client-*.mjs`（`esp32-tts-bench.mjs` 不算套件），凡是不在 `TESTS` 里就逐个列名并计入失败 —— 以前三套 client 测试就是这样长期没跑。计数里单列「未登记 N」，不混进「失败」。
- **Windows CI**（`.github/workflows/ci.yml`）：`windows-latest` + Node 24，`npm ci` 后三道门 —— `build-client --check`、全量套件（缺 `social-auto-upload` / ffmpeg 的套件按 `REQUIRES` 自动 SKIP，不算失败）、`npm run test:e2e`（模拟设备，不需要硬件）。
- **基线重冻结**：在所有面板泳道（T07 待处理、T08 向导、T09 tooltip、T10 实验区）合入后的树上重新渲染，CRLF→LF 后落盘 `before/baseline.html`，`desktop.png` / `narrow.png` 一并重截。`--compare` 逐字节相等，`--measure` 360/420/768/1100 无溢出。
- **不在 CI 里做的**：截图与像素级基线比对（需要本机 Edge/Chrome 与固定字体渲染）、`--measure` 溢出检查 —— 都留在本机命令，README 已写明。

**T13** 只写文档：token 在 NVS 的刷新时机、OTA URL 的编译期约束、无 mDNS、换网络必须重烧。

**T13** ✅ 已完成（2026-12-02，`4dd7d87`），产出 `docs/firmware-boundaries.md`，全部结论逐行核对 `firmware/xiaozhi-esp32/`（v2.6.0 / `4de00ae`）：
- **token**：只在开机 `ActivationTask → CheckNewVersion → Ota::CheckVersion` 时写 NVS `websocket` 段（`ota.cc:203-222`），WS 建连只读不写（`websocket_protocol.cc:79-101`）；断网重连不重跑激活（`application.cc:344-359`）。轮换要「写新 token → 重启网关 → 设备断电重启」三步，因为网关构造时缓存配置（`gateway.js:199`）。
- **为什么不能靠 MCP 远程重启设备**：固件有 `self.reboot`（`mcp_server.cc:146-156`），但新 token 生效后旧连接被 401 挡住，宿主发不出工具调用。文档里记了「先 reboot 再切 token」的设计余地，本版没做。
- **地址/端口**：`CONFIG_OTA_URL` 是 Kconfig 编译期常量（`Kconfig.projbuild:3-9`），NVS `wifi/ota_url` 全仓只有一处读、零处写；无 mDNS（全仓 grep 为空）。失败重试 10 次（10 秒起翻倍，约 85 分钟）后 `return`，协议退到 MQTT 且 endpoint 为空 → 启动失败但不报错，屏幕照样进 idle。
- **形象包**：更正了草稿里的错误结论。形象包**不走 OTA 响应**（`ota.cc` 无 assets 分支），走 MCP：`self.assets.set_download_url` 只写 NVS `assets/download_url`（`mcp_server.cc:333-341`）→ `self.reboot` → 开机时 `Initialize` 看到该键非空就先跳过、联网后 `ActivationTask` 再下载并 `EraseKey`。所以它是**一次性指令**，可反复推，不需要重烧或恢复出厂。
- **安全**：固件还注册了 `self.upgrade_firmware`（`mcp_server.cc:159-180`），任何 MCP 客户端都能远程刷机 —— 这是 OTA/WS 只能留局域网的又一条理由。
- 文档末尾是 5 组真机验证清单（构建烧录 / 令牌轮换 / 网络变化 / 网关重启 / 形象包），本机无 ESP-IDF，未实测。

## 验证

1. **静态**：先过 T00 的门槛——`node tools/run-tests.mjs` 输出 **`fail 0`**（T00–T13 全部完成并合入：当前 **110 套 / 通过 105 / skip 5 / fail 0**；开工前是 6/101 挂且 ui-shots 跑不起来，见「验证基座」）；`node scripts/build-client.mjs --check`。
2. **面板**：`node test/ui-shots/render-html.mjs --out after` + 基线比对；`node test/ui-shots/shoot.mjs --measure` 检查 360/420/768/1100 无横向溢出；人工过一遍首屏、向导、实验区。
3. **模拟设备**：`npm run test:e2e`（T11 已补齐令牌轮换 / 网关重启 / 网络变化三组，当前 13/13）。
4. **本机安装**：`dsh plugin --profile desktop add "link:<本仓库路径>"` 装进 DSH，`node tools/feiyu.mjs setup` 备环境，`node tools/feiyu.mjs doctor` 看清单，按面板向导走一遍最小配置（只开大脑 + 一个通道），确认面板状态真实。
5. **真机清单**（交给主人在有 ESP-IDF 的机器执行）：烧录 v2.6.0 → 配网 → 网关在线 → 令牌轮换后设备断电重启并自动重连 → 形象包推送 → 21 个表情。

## 不做

- 不改固件源码（本机无 ESP-IDF）；只出设计与验证清单。
- 不做多用户/多租户安装向导。
- 不引入向量库、不改八层记忆的数据模型。
- 不重写 QQ/微信/抖音的传输实现，只统一它们的配置与诊断入口。
- 不引入构建依赖（esbuild/rollup 等），构建脚本保持零依赖。
