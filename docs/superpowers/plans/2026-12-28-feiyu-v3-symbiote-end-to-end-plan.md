# 大肥鱼（dsh-feiyu）V3「本机数字共生体」一次性端到端开发执行计划 Agent Execution Plan

> **For Autonomous Coding Agents（一次性推进到底执行宪章）**：
> 1. **一气呵成、严禁半途停顿**：本计划将锐评确认的全部修复项（Phase 1 止血去伪）与次世代新特性（Phase 2 活体多模态 + Phase 3 大脑进化与跨次元具身）编排为 **Wave 0 → Wave 5 共 14 个原子任务（T01–T14）**。编码 Agent 必须从 Wave 0 连续执行至 Wave 5 终验全绿，**严禁中途停下等待人工确认、严禁留下 `TODO` 占位或只弹 Toast 的假回调**。
> 2. **DAG 并行与单 Agent 顺序双模兼容**：若运行在支持子 Agent / Worktree 的环境（如 Claude Code Agent Teams / DSH Subagents），同一 Wave 内文件边界互斥的任务可并行开发，Wave 边界统一合并编译并跑测试；若为单 Agent 执行，按 `T01 → T14` 顺序逐项勾选推进。
> 3. **本机 Node 运行时路径发现**：本机系统 `PATH` 可能未暴露全局 `node`。执行构建与测试前先探测 `node -v`；若不可用，统一使用 DSH 内置 Node 运行时：`C:\Users\20323\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\node.exe`（下文简写为 `<NODE>`）。
> 4. **证据驱动结案**：每完成一个 Wave 必须执行 `<NODE> scripts/build-client.mjs` 与对应增量单测；Wave 5 结束时必须确保 `<NODE> scripts/build-client.mjs --check`、`<NODE> tools/run-tests.mjs` 与 `<NODE> test/esp32-sim/run.mjs` 全部零失败退出（退出码 `0`）。

- **Goal**：一次性根治 `dsh-feiyu` 现有 UI 浅色阴阳脸、舞台五层 HUD 拥堵遮挡、屏幕共赏断头路、宿主模型失忆退化正则复读机、羁绊空转、静态立绘无口型、作息轨假拖拽等全部病灶，并完整落地 **破壁透明伴随浮窗、分层五元音真口型立绘、本机硬件环境物理共鸣、真多模态屏幕陪看、桌面免按键全双工叹气感知语聊、好奇心夜间觅食宝贝匣、多模态昨夜梦境漂流瓶、星海新陈代谢与双层记忆导航、社交面具与 Outbox 改稿 Diff 自学习、桌面 ↔ ESP32 空间自动灵魂接力与物理触觉/鱼缸串门协议**。
- **Design Spec**：`docs/2026-12-28-feiyu-v3-critique-and-symbiote-design.md`
- **Tech Stack**：Node.js `>=24`（ESM / CJS 混合宿主插件）、原生 React 18（客户端仅允许 `require("react")`）、原生 CSS Custom Properties（OKLCH 校准双层语义变量 + `@container`）、HTML5 Canvas 2D + WebAudio API（FFT 共振峰分析 + 自适应 VAD）+ Document Picture-in-Picture API、esbuild 单文件打包管线（`scripts/build-client.mjs`）。

---

## Global Invariants & Regression Redlines（全局契约与零破坏红线）

任何代码改动违反以下任一红线均视为构建失败：

1. **客户端单文件零外部依赖契约**：
   - `src/client/**` 编译进 `client.js` 后，运行期工厂函数内**仅允许 `require("react")`**（由 `scripts/build-client.mjs:63-67` 强制拦截）。
   - `src/client/index.js` 中的 `__test` 对象**必须完整保留现有全部导出符号**（含 `PresetsBar`, `ConfigDiffModal`, `OutboxDrawer`, `JournalBook`, `PrivacyAudit`, `PersonaDiffView`, `RecallTraceDrawer`, `AmbientWidget`, `ScreenShareConsent`, `FeiyuSection`, `StageSection`, `MemoryPage`, `FeiyuMaidRig`, `WhalePlushRig`, `ALL_CSS` 等），新增 V3 组件与纯函数一律追加挂载至 `__test`。
2. **既有 DOM 选择器与正则禁区守卫**：
   - `ALL_CSS` 必须继续包含 `.fy-presets-bar`、`.fy-ambient-island`、`.fy-git-diff-box`、`.fy-stage.fy-world`、`.fy-switch`（由 `test/client-v2-test.mjs` 与 `test/client-render.mjs` 断言）。
   - `FeiyuSection` 渲染树中**严禁出现类名子串** `fy-hint`、`fy-sw-desc`、`fy-sub`、`fy-grid`。
   - `MemoryPage` 及其子组件渲染出的文本、属性与 SVG `d` 路径中**严禁出现匹配 `/L[1-8]/` 的字符序列**（SVG 直线命令必须写作带空格的 `L 12 24` 或小写相对坐标 `l 12 24`，严禁紧贴数字写 `L1`–`L8`，由 `test/client-memory.mjs:132` 钉死）。
   - 演示态（`demo === true`）下所有交互**严禁发出任何 `POST` 请求**。
3. **宿主路由顺序与信任栅栏铁律**：
   - `lib/index.js` 中既有 **前 58 条 exact 路由的注册顺序与路径严禁变动或删改**（由 `test/host-routes-test.mjs` 逐项比对）。
   - 所有 V3 新增路由必须统一封装在 `lib/routes/v3-symbiote.js`，并在 `lib/index.js` 的第 58 条路由（`registerWorldV2Routes` 末尾 `/dsh-feiyu/api/esp32/ambient`）**之后**挂载；每一条新路由都必须经过同一个 `route(pathname, handler)` 包装器以继承 `rejected(req, res)` 本机回环 + 宿主信任栅栏（fail-closed）与脱敏错误信封，同时**同步更新 `test/host-routes-test.mjs` 中的 `EXPECTED` 列表与路由总数断言**。
4. **唯一测试清单登记铁律**：
   - `tools/run-tests.mjs` 的 `TESTS` 数组是全仓库唯一测试注册表，`test/` 目录下任何未登记进 `TESTS` 的 `.mjs` 测试套件都会导致全量测试直接报错失败。每新增一个 `test/v3-*.mjs` 文件，必须在同一提交步内追加进 `tools/run-tests.mjs`。
5. **测试隔离铁律**：
   - 所有单元测试必须将 `FEIYU_CONFIG`、`FEIYU_DATA_DIR`、`DSH_HOME`、`USERPROFILE` / `HOME` 指向 `os.tmpdir()` 下的独立临时目录，严禁污染本机真实的 `C:\Users\20323\.dsh` 或 `~/.feiyu-ai` 数据。

---

## DAG Wave 拓扑总览

```mermaid
flowchart LR
    subgraph W0["Wave 0 · 视觉止血与大脑免配直通"]
        T01["T01 OKLCH 双层语义 Token 与字号阶梯重构"]
        T02["T02 宿主/Magpie 模型自动发现与长对话解锁"]
    end

    subgraph W1["Wave 1 · 舞台降噪、伪功能闭环与设置交互真落地"]
        T03["T03 破壳唤醒引导 + 羁绊真解锁 + 舞台空间降噪"]
        T04["T04 ScreenShare 真多模态看图与单窗口低频陪看"]
        T05["T05 24h 作息轨真鼠标拖拽 + 未启用通道折叠 + 保存回执"]
    end

    subgraph W2["Wave 2 · 活体立绘、硬件环境共鸣与桌面全双工语聊"]
        T06["T06 五元音共振峰真口型 + 自然眨眼立绘 + 本机遥测共鸣"]
        T07["T07 桌面 WebAudio VAD 全双工打断与叹气声学情绪感知"]
    end

    subgraph W3["Wave 3 · 大脑 V3：觅食、梦境漂流瓶、星海代谢与审稿自学习"]
        T08["T08 好奇心夜间觅食宝贝匣与双向品味权重引擎"]
        T09["T09 昨夜梦境漂流瓶 + 星海艾宾浩斯代谢 + 记忆双层导航"]
        T10["T10 关系社交面具矩阵 + Outbox 改稿 Diff 偏好自学习"]
    end

    subgraph W4["Wave 4 · 破壁透明桌宠与小智 ESP32 跨次元具身"]
        T11["T11 全局伴随槽位 + Document PiP 破壁桌宠 + 纸飞机微审稿"]
        T12["T12 桌面↔ESP32 空间自动灵魂接力 + 物理触觉 + 鱼缸串门"]
    end

    subgraph W5["Wave 5 · 契约对齐、反例压测与全量门禁收口"]
        T13["T13 V3 四大反例测试套件 + host-routes 快照对齐"]
        T14["T14 client.js 构建幂等校验 + 全量测试 + E2E + 文档收口"]
    end

    T01 --> T03
    T01 --> T04
    T01 --> T05
    T02 --> T03
    T02 --> T04
    T03 --> T06
    T04 --> T07
    T05 --> T08
    T06 --> T11
    T07 --> T11
    T08 --> T10
    T09 --> T11
    T10 --> T11
    T11 --> T12
    T12 --> T13
    T13 --> T14
```

---

## Wave 0 · 视觉系统止血与宿主大脑免配直通

### T01：OKLCH 双层语义 Color Tokens、消灭浅色阴阳脸与 1.25 字号阶梯升级

- **目标文件**：
  - 修改 `src/client/styles/tokens.css`
  - 修改 `src/client/styles/v2.css`
  - 修改 `src/client/styles/base.css`
  - 修改 `src/client/styles/stage.css`
  - 修改 `src/client/styles/memory.css`
  - 修改 `src/client/styles/settings.css`
- **精确实施要求**：
  - [ ] **补齐两层架构语义变量（`tokens.css`）**：在 `:root`（浅色默认）、`@media (prefers-color-scheme: dark)` 与 `html[data-theme="dark"], .dark` 中完整对齐以下语义 Token（严禁任何组件引用未声明变量）：
    - 表面层级：`--fy-surface-0`（画布底）、`--fy-surface-1`（卡片底）、`--fy-surface-elevated`（弹窗/抽屉实体抬升层，浅色 `#ffffff`，深色 `#111d38`）、`--fy-surface-subtle`（次级内嵌块，浅色 `#f5f8ff`，深色 `rgba(148, 184, 255, 0.06)`）、`--fy-surface-glass`、`--fy-surface-well`、`--fy-backdrop`（模态遮罩）。
    - 文本与状态语义：`--fy-ink-1`、`--fy-ink-2`、`--fy-ink-3`、`--fy-on-accent`（强调色按钮前景 `#ffffff`）、`--fy-status-ok-bg / --fy-status-ok-fg`、`--fy-status-warn-bg / --fy-status-warn-fg`、`--fy-status-danger-bg / --fy-status-danger-fg`、`--fy-diff-add-bg / --fy-diff-add-fg`、`--fy-diff-del-bg / --fy-diff-del-fg`。确保浅色与深色下所有前景与背景实测 WCAG 对比度 `>= 4.5:1`（浅色微染冷钴蓝灰，消除死黑阴影）。
    - 字号阶梯变量：定义 `--fy-fs-xs: 12px`、`--fy-fs-sm: 13px`、`--fy-fs-base: 15px`、`--fy-fs-read: 16px`（手账/梦境/自我认知/长叙事阅读专用）、`--fy-fs-md: 20px`、`--fy-fs-lg: 25px`、`--fy-fs-xl: 31px`，并启用 `font-optical-sizing: auto`。
  - [ ] **彻底重写 `v2.css` 硬编码暗黑样式**：
    - 将 `v2.css` 中全部 `var(--fy-bg-elevated, #141a24)` 替换为 `var(--fy-surface-elevated)`；
    - 将 `rgba(255, 255, 255, 0.02/0.03/0.04)` 替换为 `var(--fy-surface-subtle)` 或 `var(--fy-surface-1)`；
    - 将 `.fy-btn-primary` 改为 `background: var(--fy-accent); border-color: var(--fy-accent); color: var(--fy-on-accent);`（消灭浅色下 `#e0f2fe` 白底白字）；
    - 将 `.fy-ambient-island`、`.fy-island-pill`、`.fy-island-panel` 的硬编码 `rgba(15, 23, 36, ...)` 改为 `var(--fy-surface-elevated)` + `var(--fy-border-strong)` + `var(--fy-shadow-lg)` + `color: var(--fy-ink-1)`，浅色冰瓷通透、深色深海沉稳；
    - 将 `.fy-badge-*`、`.fy-risk-banner`、`.fy-pdiff-line`、`.fy-git-line` 的硬编码荧光色全部替换为双主题可读的 `--fy-status-*` 与 `--fy-diff-*` 语义变量。
  - [ ] **排版可读性与等宽数字治理**：
    - 将手账正文（`.fy-journal-body`、`StageDrawers.jsx` 日故事/梦境/我是谁、`MemoryPage.jsx` 记忆详情与时光胶片正文）字号提升至 `15px–16px`（`line-height: 1.6`，限制阅读行宽 `62ch` 左对齐）；
    - 对好感度、等级、白饭碗数、Token 计数、延迟毫秒数、时间与百分比全面加上 `font-variant-numeric: tabular-nums`；
    - 为所有按钮、开关、输入框、分段控件补齐清晰的 `:focus-visible` 键盘焦点环。

### T02：DSH 宿主 & Magpie 本地网关模型自动发现与长对话解锁

- **目标文件**：
  - 新建 `lib/host-llm-discovery.js`
  - 修改 `tools/lib/llm.mjs`
  - 修改 `lib/routes/world.js`
  - 修改 `lib/routes/next.js`
  - 修改 `src/client/stage/StagePage.jsx`
  - 修改 `src/client/settings/GeneralCards.jsx`
- **精确实施要求**：
  - [ ] **实现宿主模型零配置自动发现（`lib/host-llm-discovery.js`）**：
    - 按优先级解析可用 LLM 通道：① 环境变量 `DEEPSEEK_API_KEY / LLM_API_KEY` → ② `feiyu.config.json` 中显式配置的 `llm.api_key` → ③ 自动解析 `DSH_HOME`（默认 `~/.dsh`）下的 `profiles/desktop/cordis.patch.yml` 与 `settings.yaml` 中的 `llm-pi-ai.providers` 及 `agent-default-model`：
      - 支持无第三方 YAML 库的轻量缩进解析器提取 `baseURL`（如 `http://127.0.0.1:3425/v1`）、`api` 类型（优先选 `openai-completions` 兼容的 provider/model，如 `deepseek/deepseek-flash`、`group/deepseek` 或 `chatgpt/*`；若仅存在 `anthropic-messages` 则支持 `/v1/messages` 协议透明适配）、`apiKeyEnv`（从 `process.env[apiKeyEnv]` 或 `~/.dsh/.env`、本机回环免密网关探测读取）。
    - 导出 `resolveEffectiveLlm(cfg, dshHome)` 返回 `{ configured: boolean, source: 'env' | 'feiyu_config' | 'dsh_host', providerName, baseUrl, model, apiKey, protocol: 'openai' | 'anthropic' }`，缓存 TTL `15s`，绝不向前端暴露任何密钥明文。
  - [ ] **升级 `tools/lib/llm.mjs`**：
    - 接入 `resolveEffectiveLlm`：当 `feiyu.config.json` 未手填 `api_key` 时无缝使用自动发现的宿主/Magpie 模型；
    - 增加 `anthropic-messages` 流式与非流式协议兼容分支（支持 `thinking` 块通过 `opts.onReasoning` 流式透传），确保无论宿主默认挂的是 Claude 还是 DeepSeek/OpenAI 路由组都能直接对话。
  - [ ] **解除 `whisper` 悄悄话的荒谬枷锁并消灭静默假装大模型（`lib/routes/world.js` & `StagePage.jsx`）**：
    - 将 `StagePage.jsx:612` 与 `world.js:802` 的悄悄话输入上限从 `200` 字提升至 `2000` 字，回复上限从 `240` 字提升至 `1200` 字（受 `behaviorPolicy.rice.maxReplyChars` 动态调节，白饭充足时支持完整深度长聊）；
    - 将 `/interact` 流式首包/总超时从 `12_000ms` 提升至 `45_000ms`（收到任意 `thinking_delta` 或 `reply_delta` 即重置空闲计时器），防止推理模型思考稍长就被强杀；
    - 当真实 LLM 未配置或上游调用失败退回 `buildInteractReaction` 本地规则兜底时，返回 `source: 'offline_fallback'` 与可读 `fallbackReason`，前端气泡右上角显式标注轻量状态签 `离线轻聊 · 点此一键接入宿主大脑`（点击可一键保存宿主网关绑定或跳转大脑卡片），彻底终结“拿 9 条正则偷偷糊弄用户”的黑盒体验。
  - [ ] **设置页「大脑」卡片增强（`GeneralCards.jsx`）**：
    - 清晰展示当前生效大脑来源（例如 `✓ 已自动复用 DSH 宿主网关：DeepSeek V4.1 Flash @ 127.0.0.1:3425`），并提供「一键测试对话连通性」按钮，无需用户重复粘贴 Key。

---

## Wave 1 · 舞台空间降噪、伪功能闭环与设置交互真落地

### T03：舞台空间彻底降噪、破壳唤醒仪式与羁绊等级真解锁

- **目标文件**：
  - 修改 `src/client/stage/StagePage.jsx`
  - 修改 `src/client/stage/StageDrawers.jsx`
  - 新建 `src/client/stage/HatchingRitual.jsx`
  - 修改 `src/client/styles/stage.css`
  - 修改 `lib/routes/world.js`
- **精确实施要求**：
  - [ ] **消除舞台悬浮 HUD 打架与抽屉遮挡**：
    - 在 `StagePage.jsx` 中：当右侧任何抽屉打开（`drawer || traceOpen || outboxOpen`）时，自动隐藏右下角 `AmbientWidget`（且在 Wave 4 将其升级为跨页全局伴随与独立 PiP 破壁窗，主舞台内不再重复堆叠同功能胶囊）；
    - 将顶栏右侧低频工具（`演示`、`禅`、`朗读`、`外观切换`）在常规窄/中屏或默认态收敛进一个清爽的 `✦ 栖境调律` 胶囊菜单（保留高频的三态安全闸、异常告警徽章与 `⌘K`），让中央舞台真正留出纯粹的深海呼吸感；
    - 左侧对话流 `.fy-chat-float` 默认改为极简半透明无框消息流（无对话时完全隐形，有新消息轻柔浮现，支持一键展开历史）。
  - [ ] **首次认主「深海鲸蛋破壳唤醒仪式」（`HatchingRitual.jsx`）**：
    - 当真实模式下 `!model.ownerConfigured && model.bond.totalInteractions === 0`（注意：若测试夹具未显式置 `ownerConfigured: false`，默认视为已破壳以保持 `test/client-stage.mjs` 100% 兼容；仅当用户主动点击指令舱「重温破壳仪式」或全新空白配置首次进入且点击舞台顶部轻量「🥚 唤醒认主」提示卡时展开）提供 3 步沉浸式对话认主：
      1. 轻敲微光鲸蛋（播放水波涟漪与清脆破壳音）；
      2. 告诉她怎么称呼你（直接落盘 `owner.name`）；
      3. 选择陪伴节奏预设（安静陪伴 / 审稿共创 / 夜猫冲浪，原子调用 `/presets/apply`），30 秒零表单完成初始化。
  - [ ] **接通羁绊等级（`BOND_TIERS`）真实渐进解锁与升级仪式**：
    - 在 `StagePage.jsx` 读取 `rawWorld?.behaviorPolicy?.bond`（若旧测试夹具无 `behaviorPolicy` 字段，默认全部动作可用以保向后兼容）；
    - 当存在 `behaviorPolicy.bond.unlockedActions` 时，未达等级的进阶动作按钮显示柔和锁标与解锁提示（如 `Lv.3 解锁戳戳/晚安`、`Lv.6 解锁专注派活与无感接力`），同时在顶栏羁绊胶囊悬停展示当前称号（`初见幼鱼 → 贴贴搭档 → 灵魂共鸣 → 深海羁绊`）、距下一级进度条与专属口头禅；
    - 当 `/interact` 返回的 `bond.level` 高于上一帧等级时，舞台触发金色星尘 `levelup` 粒子爆发与大肥鱼专属升级贺词语音。

### T04：打通 `ScreenShareConsent` 真·多模态看图吐槽与单窗口低频陪看闭环

- **目标文件**：
  - 新建 `lib/vision-cowatch.js`
  - 新建 `lib/routes/v3-symbiote.js`（首条 V3 路由：`/dsh-feiyu/api/vision/analyze`）
  - 修改 `src/client/ambient/ScreenShareConsent.jsx`
  - 修改 `src/client/ambient/AmbientWidget.jsx`
  - 修改 `src/client/stage/StagePage.jsx`
- **精确实施要求**：
  - [ ] **后端多模态视觉分析与记忆闭环（`lib/vision-cowatch.js`）**：
    - 实现 `analyzeScreenFrame({ imageDataUrl, prompt, mode: 'single' | 'cowatch', saveToJournal })`：
      - 严格校验 `imageDataUrl` 必须为 `data:image/(jpeg|png|webp);base64,` 且解码体积 `<= 2.5MB`（超限返回 `413 { ok: false, error: '画面体积过大' }`）；
      - **零原图落盘铁律**：图像 Buffer 仅在当次请求内存中构造 OpenAI Vision（`image_url`）或 Anthropic Vision（`source: { type: 'base64' }`）多模态消息发送给 `resolveEffectiveLlm` 选中的多模态模型（看 `.dsh/settings.yaml` 中所有模型均声明了 `input: [text, image]`！）；请求结束立即丢弃引用；
      - 生成角色人设口吻的实时看图回应（识别代码报错、UI 布局、番剧字幕或网页内容）与情绪标签，写入共享记忆（仅记录文字摘要如 `[屏幕共赏] 陪主人看了…`，绝不存原图路径），并通过 SSE `interact` 广播驱动舞台立绘立刻开口吐槽！
      - 若 `saveToJournal === true`，生成一张轻量 SVG 抽象色卡缩略摘要与批注写入当日手账。
  - [ ] **前端真·屏幕共赏与单窗口陪看循环（`ScreenShareConsent.jsx`）**：
    - 彻底消灭原先“拍完只弹 Toast”的假回调！拍下单帧后展示缩略预览 + 一句话附言输入框（默认占位：`直接发给她看，或问问她画面里哪里有问题…`）+ `🐋 让大肥鱼看看` 主按钮 + `🎬 开启同屏陪看（每 20s 画面变化时自动吐槽）` 切换开关；
    - 在「同屏陪看模式」开启期间：保持当前 `MediaStream` 句柄，每 `20s` 在 `64×36` 离屏小画布计算一次平均亮度帧差（L1 像素差 `< 6%` 视为画面静止，跳过请求省 Token！），仅在画面发生实质切换时抽一帧送 `/vision/analyze`，顶栏常驻醒目红点 `🔴 正在陪看屏幕 · 一键停止`，组件卸载或点击停止立即 `track.stop()` 释放全部句柄。

### T05：24 小时作息轨真指针拖拽、未启用通道渐进折叠与全量保存反馈补齐

- **目标文件**：
  - 修改 `src/client/settings/GeneralCards.jsx`
  - 修改 `src/client/settings/ChannelCards.jsx`
  - 修改 `src/client/components/Primitives.jsx`
  - 修改 `src/client/styles/settings.css`
- **精确实施要求**：
  - [ ] **实现 24 小时作息轨真实鼠标/触控拖拽（`GeneralCards.jsx` `FreedomZone`）**：
    - 在 `.fy-sched-rail` 上实现完整的 Pointer Events 三态拖拽（使用 `setPointerCapture` 保证拖出轨道外依然顺滑跟手）：
      - 拖拽**左把手**（`.fy-sched-handle-start`）：实时调整 `nightStart`（按 30 分钟刻度磁吸对齐，支持跨零点如 `22:00–02:00`）；
      - 拖拽**右把手**（`.fy-sched-handle-end`）：实时调整 `nightEnd`；
      - 按住**中间色带主体**水平拖动：保持窗口时长不变，整体平移起止时间；
      - 点击轨道空白处：以点击时刻为中心快速定位窗口；松手（`onPointerUp`）时原子调用 `save(...)` 落盘并弹出 `作息窗口已更新：XX:XX–XX:XX` 反馈，同时保留原有键盘左右方向键无障碍微调。
  - [ ] **未启用通道卡渐进折叠降噪（兼顾 `test/client-render.mjs` 40 个 `.fy-switch` DOM 契约！）**：
    - **关键兼容技巧**：`test/client-render.mjs` 会统计渲染树中的 `.fy-switch` 数量与子节点顺序，因此**不得用条件分支卸载子节点**，而是为 `ChannelCard` 增加折叠样式态 `is-collapsed`（当 `!enabled && !manualExpanded` 时，卡片头部仅显示通道名、状态点、开启开关与 `展开预配 ▾` 按钮，卡片主体 `.fy-card-body` 通过 CSS 折叠收起；一旦点击开启开关或点 `展开预配`，丝滑展开全部配置项）！这样既让首屏高度直降 60%、清爽无压迫，又 100% 保持虚拟 DOM 树节点契约不破！
  - [ ] **补齐所有静默开关的轻量保存回执**：
    - 检查 `ChannelCards.jsx` 中所有未传 `okMsg` 的 `save(...)` 调用（如弹幕、动态、点赞、投币、静默模式、分享、主动搭话、智能跳过等），统一补齐简洁人话回执（并在所在卡片右上角浮现 `1.6s` 的柔和 `✓ 已保存` 微标，不刷屏打断操作）。

---

## Wave 2 · 参数化 2.5D 活体立绘、硬件环境共鸣与桌面全双工语聊

### T06：五元音共振峰真口型 + 自然眨眼活体立绘引擎与本机硬件环境物理共鸣

- **目标文件**：
  - 修改 `src/client/lib/audio.js`
  - 修改 `src/client/stage/WhalePlushRig.jsx`
  - 修改 `src/client/stage/AvatarStage.jsx`
  - 修改 `src/client/stage/AmbientCanvas.js`
  - 修改 `src/client/stage/StagePage.jsx`
  - 新建 `lib/system-telemetry.js`
  - 修改 `lib/routes/world.js`
- **精确实施要求**：
  - [ ] **WebAudio 双频带五元音口型解算器（`src/client/lib/audio.js`）**：
    - 升级 `createVoicePlayer().playWav(buffer, callbacks)`：在 `AnalyserNode`（`fftSize = 256`）上除计算总 RMS `level` 外，同步统计低频段（`250–900Hz`，对应张口度 F1）与中高频段（`900–2800Hz`，对应展唇度 F2）能量比，实时解算当前口型元音枚举 `viseme: 'rest' | 'a' | 'i' | 'u' | 'e' | 'o'` 并通过 `onViseme({ level, viseme, f1, f2 })` 回调以 `~30fps` 节流推送；停止播放立即归零为 `'rest'`。
  - [ ] **分层活体女仆立绘（`WhalePlushRig.jsx` & `AvatarStage.jsx`）**：
    - 在保持 `FeiyuMaidRig` / `WhalePlushRig` 全部既有 props 与 `data-whale-plush="true"` 兼容的前提下，新增 `viseme` 与 `telemetry` 支持：
      - **自然眨眼状态机**：在激活或悬停/伴随态下，启动轻量定时器每 `3.2s–6.0s` 触发 `140ms` 自然眨眼过渡（支持偶发双眨眼），静置后台隐藏标签页时自动挂起零功耗；
      - **面部锚点动态五元音唇形与腮红层**：校准 6 张内置女仆立绘的面部基准锚点，在前景精细 SVG 层根据 `viseme` 绘制柔和贴合二次元画风的 `a`（圆润张口）、`i`（横向微笑展唇）、`u`（聚拢小口）、`e`（半开）、`o`（惊讶圆口）动态口型与随好感度呼吸的双颊柔光红晕，真正实现“字字对口型开口说话”；
      - **弹簧物理呆毛与尾巴微摆**：鼠标快速划过头部或连击摸头时，顶层呆毛光效与音符粒子按阻尼弹簧曲线回弹。
  - [ ] **本机硬件体征物理环境共鸣（`lib/system-telemetry.js` + `AmbientCanvas.js`）**：
    - `lib/system-telemetry.js` 利用 Node 原生 `os.cpus()` 差值计算本机实时 CPU 负载率、`os.freemem() / os.totalmem()` 计算内存压力、结合当前小时段输出 `{ cpuLoad, memRatio, envMood: 'hotspring' | 'deepnight' | 'mist' | 'serene', caption }`，随 `/world?view=core` 与 15s SSE `heartbeat` 零开销下发；
    - `AmbientCanvas.js` 根据 `envMood` 切换环境粒子物理：`hotspring`（CPU > 70% 时底部泛起暖琥珀微光与轻快上升蒸汽泡，顶栏状态胶囊温柔提示 `算力温泉沸腾中`）、`deepnight`（深夜幽蓝慢速荧光水母）、`mist`（断连或高内存水位时浮起柔光薄雾）。

### T07：桌面端免按键 VAD 全双工语聊（含 Barge-in 打断与叹气声学情绪感知）

- **目标文件**：
  - 修改 `src/client/lib/audio.js`
  - 修改 `src/client/stage/StagePage.jsx`
  - 修改 `lib/routes/next.js`
  - 修改 `lib/routes/world.js`
  - 修改 `lib/esp32/brain-bridge.js`
- **精确实施要求**：
  - [ ] **前端自适应 VAD + 全双工打断 + 声学副语言特征提取（`src/client/lib/audio.js`）**：
    - 新增 `createDuplexVoiceSession({ onSpeechStart, onUtteranceWav, onLevel, silenceMs = 680, minSpeechMs = 280 })`：
      - 动态校准环境底噪均值（前 `400ms` 自适应噪声门限），当人声连续超过门限 `120ms` 立即触发 `onSpeechStart()` —— 若此时 `playerRef` 正在播报大肥鱼的 TTS 语音，**立即硬打断停止当前播报（Barge-in）** 并切入聆听态；
      - 当语句结束静音达 `680ms` 时，自动将本段 16kHz 单声道 PCM 封装为 WAV，并同步计算本段音频的**声学情绪特征 `prosody`**：
        - `sigh_tired`（持续 `>900ms`、过零率高而能量呈平滑单调衰减的无词长叹气，或极低能量慢速语音）；
        - `rapid_excited`（高能量密度、短停顿快语速）；
        - `gentle_low`（轻声细语，夜间低音量对话）；
        - `normal`（常规语调）。
  - [ ] **后端声学情绪注入大脑（`lib/routes/next.js` & `world.js` & `brain-bridge.js`）**：
    - `/voice/listen` 返回 ASR 文本的同时，若检测到纯叹气（ASR 无文本但前端 `X-Feiyu-Prosody: sigh_tired` 且时长达标），不报错丢弃，而是转化为特殊感知事件 `[声学感知：主人刚对着屏幕长叹了一口气]` 送入 `/interact`；
    - `/interact` 接收 `prosody` 字段并在组装上下文时注入一条极简副语言提示（如 `（听觉线索：主人此刻语调明显疲惫叹气，请先温柔共情安抚，不要长篇说教）`），并在陪伴坞麦克风旁提供「免按键对讲（全双工）」一键开关。

---

## Wave 3 · 大脑 V3：好奇心夜间觅食、梦境漂流瓶、星海新陈代谢与审稿自学习

### T08：好奇心驱动的「夜间觅食宝贝匣」与双向品味对齐飞轮

- **目标文件**：
  - 新建 `lib/brain-forager.js`
  - 新建 `src/client/stage/ForageTreasureBox.jsx`
  - 修改 `lib/routes/v3-symbiote.js`（新增 `GET /dsh-feiyu/api/brain/forage`、`POST /dsh-feiyu/api/brain/forage/feedback`）
  - 修改 `src/client/stage/StagePage.jsx`
- **精确实施要求**：
  - [ ] **好奇心觅食与品味画像引擎（`lib/brain-forager.js`）**：
    - 维护 `~/.feiyu-ai/brain/taste-profile.json`（记录各话题标签权重 `weights: Record<string, number>`，初始 `1.0`，点喜欢 `+0.35`，点无感 `-0.45`，支持衰减归一）与 `~/.feiyu-ai/brain/forage-box.jsonl`；
    - 实现 `runCuriosityForage({ cfg, memoryOverview, recentBiliDouyinLog, llm })`：
      - 从八层记忆近期高权重 `topics / facts` 与 B站/抖音自主浏览记录（或主动触发的“去替我淘点好东西”）中挑选匹配主人当前关注点的内容条目，由大脑生成大肥鱼口吻的**「觅食推荐批注」**（含：`whyForYou` 关联了哪条记忆、`commentary` 角色锐评、`sourcePlatform`、`url / title`、`tags`）；
      - 若在纯离线/测试环境无外部爬虫返回，可基于现有观看日志与记忆话题合成真实可核验的觅食整理卡，绝不报错崩溃。
  - [ ] **书桌「宝贝匣」互动摆件（`ForageTreasureBox.jsx`）**：
    - 在世界页 `.fy-desk-shelf` 书桌台面上放置「🎁 宝贝匣」（有未读战利品时微光轻跳并显示数量角标）；
    - 点击展开精致卡片抽屉：展示她替你淘到的内容、关联的过往记忆依据，以及 `❤️ 超懂我`、`💬 展开聊聊`、`👋 下次别推` 三个即时反馈动作，点击后实时更新品味权重并给出角色娇憨回应。

### T09：多模态「昨夜梦境漂流瓶」、记忆星海新陈代谢与双层记忆页重构

- **目标文件**：
  - 新建 `lib/dream-bottle.js`
  - 修改 `src/client/memory/GalaxyCanvas.jsx`
  - 修改 `src/client/memory/MemoryPage.jsx`
  - 修改 `src/client/components/JournalBook.jsx`
  - 新建 `src/client/stage/DreamBottleModal.jsx`
  - 修改 `lib/routes/v3-symbiote.js`（新增 `GET /dsh-feiyu/api/brain/dream-bottle`、`POST /dsh-feiyu/api/brain/dream-bottle/synthesize`）
- **精确实施要求**：
  - [ ] **多模态「昨夜梦境漂流瓶」（`lib/dream-bottle.js` & `DreamBottleModal.jsx`）**：
    - 读取八层记忆 `dream` 层最近一次梦境（并支持手动点击“凝结今夜梦境”即时基于最近跨平台记忆碎片合成）：
      - 抽取 2–3 个跨平台记忆意象（如“白天的代码重构” × “深夜的热白饭” × “深海发光水鲸”），生成一段富有画面感的第一人称梦呓散文；
      - 基于意象种子确定性生成一张**高审美深海超现实 SVG 艺术插画明信片**（渐变星云、几何光轨、剪影意象与日期印章，注意所有 SVG `path` 的 `L` 命令必须带空格 `L x y`，严防触发 `/L[1-8]/`！）；
      - 在弹窗内支持点击 `🔊 听她讲梦话` 直接调用 `/voice/speak`（`emotion: 'sleepy'`）合成迷糊睡意语音并驱动口型，支持一键收藏进图文手账。
  - [ ] **记忆星海艾宾浩斯新陈代谢与共同梗真聚类（`GalaxyCanvas.jsx` & `JournalBook.jsx`）**：
    - `GalaxyCanvas.jsx`：依据节点的 `strength`（复习巩固强度 `0.1–1.0`）与 `at` 时间衰减动态计算星体发光半径、不透明度与轨道离心漂移——快要遗忘的旧琐事星体柔和变暗退居星系外缘（带微弱琥珀待唤醒脉冲环），被反复提及或刚点击“唤醒巩固”的记忆星体明亮聚拢在核心恒星带；
    - `JournalBook.jsx`：在保留原有书名号提取兼容（确保 `test/client-v2-test.mjs:62` `热腾腾的白饭` 100% 通过！）的基础上，新增基于八层记忆 `topics / keywords` 与跨日高频二元/三元短语共现的动态共同梗聚类算法，让真实聊天中反复出现的专属词自动长成可点击的 `#共同梗` 徽章。
  - [ ] **记忆页 6 Tab 减负重构为双层清晰心智（`MemoryPage.jsx`）**：
    - 将顶栏原本拥挤的 6 个平级按钮重组为：**主视角「记忆与手账」**（包含 `星海视图 | 时光胶片 | 图文手账 | 自我与提醒` 4 个感性陪伴子镜头）与右侧独立的**「🛡️ 脑科学审计」**模式切换键（点入后切换为 `隐私防火墙 | 人格进化史 | 社交分寸规则` 开发者审计工作台），同时完整保留键盘快捷键 `1–6` 直达任意子视图的向后兼容性。

### T10：社交关系面具矩阵（Relationship Masks）与 Outbox 改稿 Diff 自学习闭环

- **目标文件**：
  - 新建 `lib/social-masks.js`
  - 新建 `lib/outbox-learner.js`
  - 修改 `lib/outbox.js`
  - 修改 `lib/routes/outbox.js`
  - 修改 `lib/routes/v3-symbiote.js`（新增 `GET/POST /dsh-feiyu/api/social/masks`、`GET/POST /dsh-feiyu/api/outbox/learned-rules`）
  - 修改 `tools/brain/assemble.mjs`
  - 修改 `src/client/components/OutboxDrawer.jsx`
  - 修改 `src/client/components/PrivacyAudit.jsx`
- **精确实施要求**：
  - [ ] **关系图谱社交面具（`lib/social-masks.js`）**：
    - 支持按 `(platform, targetId)` 或平台默认级别匹配 5 类社交面具：`owner_intimate`（主人私聊：完全放飞、可撒娇可吐槽）、`close_friend`（熟人好友：自然活泼）、`polite_work`（职场/长辈：克制礼貌、禁用颜文字与自称“本鲸”）、`group_witty`（群聊：简短接梗、绝不刷屏、硬锁主人私域）、`public_comment`（B站/抖音公开区：有梗有礼、严防引战）。
    - 在 `tools/brain/assemble.mjs` 组装系统提示词时自动挂载对应面具的语气、句长与禁忌约束。
  - [ ] **Outbox 人工改稿 Diff 自动提炼社交分寸（`lib/outbox-learner.js` & `OutboxDrawer.jsx`）**：
    - 当 `outbox.approve(id, { editedText })` 中 `editedText` 与原 `draftText` 存在实质修改，或 `outbox.reject(id, { reason, tag })` 带有分类标签时，自动运行确定性特征对比器（结合可选异步 LLM 归纳）：
      - 对比删减率（如字数压缩 `>35%` → 提炼规则 `对该对象回复需更精炼，控制在 N 字以内`）；
      - 对比标点/颜文字/口癖删改（如删掉了波浪号 `～`、颜文字或“本鲸/主人” → 提炼规则 `对该对象禁止使用撒娇语气词与角色自称`）；
      - 对比称呼替换（如把“你”改为“您/王老师” → 锁定该联系人专属称呼偏好）；
    - 提炼出的规则原子写入 `~/.feiyu-ai/outbox/learned-rules.jsonl`（含 `id, platform, targetId, ruleText, enabled: true, sourceOutboxId, createdAt`），后续向同一 `platform / targetId` 生成回复时自动作为高优先级 `Few-Shot / 社交红线` 注入！
    - `OutboxDrawer.jsx` 升级：驳回旁提供一键快捷原因胶囊（`太啰嗦` / `语气太熟` / `不该接话` / `隐私敏感`），改稿放行成功后提示 `✓ 已放行，并记住你对该联系人的语气微调`，抽屉顶部可一键展开查看/启停已学会的社交分寸规则。

---

## Wave 4 · OS 破壁透明伴随桌宠与小智 ESP32 跨次元具身协同

### T11：跨面板全局伴随槽位 + Document PiP 破壁透明桌宠 + 纸飞机微审稿

- **目标文件**：
  - 新建 `src/client/ambient/DesktopParasite.jsx`
  - 修改 `src/client/ambient/AmbientWidget.jsx`
  - 修改 `src/client/index.js`
  - 修改 `src/client/styles/v2.css`
- **精确实施要求**：
  - [ ] **真·全局伴随挂载（`src/client/index.js` & `AmbientWidget.jsx`）**：
    - 在 `src/client/index.js` 的 `apply(ctx)` 中探测宿主可用全局槽位（如 `sidebar.footer`、`layout.overlay` 或安全的全局浮动根节点守卫：当用户不在 `feiyu-world` 主舞台时在角落安静呈现迷你伴随胶囊，切入 `feiyu-world` 主舞台后自动退避合并进顶栏「🪟 破壁浮窗」按钮，彻底解决以前“在世界页叠床架屋挡抽屉、切走写代码反而消失”的本末倒置问题）。
  - [ ] **Document Picture-in-Picture 破壁置顶桌宠窗（`DesktopParasite.jsx`）**：
    - 提供「🪟 弹出桌面伴随小窗」按钮：
      - 优先调用现代 Chromium / Electron 内核原生支持的 `window.documentPictureInPicture.requestWindow({ width: 300, height: 360 })`，将 `ALL_CSS` 同步注入子窗 `<head>`，渲染一只永远置顶在 VS Code / 浏览器上方的灵动大肥鱼（含实时眨眼/口型立绘、本机算力温泉微光、一句话快捷悄悄话输入、免按键语聊开关）；
      - 若当前运行环境不支持 `documentPictureInPicture`，平滑回退为 `window.open` 独立极简伴随小窗或页面内可自由拖拽停靠磁吸的迷你桌宠浮窗（绝不报错崩溃）。
  - [ ] **纸飞机零打断微审稿**：
    - 当 `outboxPendingCount > 0` 时，破壁小窗/全局伴随胶囊中的大肥鱼头顶浮现可点击的折纸飞机气泡 `✈️ N 条待审`；点击直接在浮窗内展开最新一条待审草稿的两行编辑框，点 `✓ 放行` 或 `✕ 驳回` 原地完成审批并触发 `outbox-learner` 学习，全程零页面跳转。

### T12：小智 ESP32 空间感知自动灵魂接力、物理触觉反馈与局域网鱼缸串门协议

- **目标文件**：
  - 新建 `lib/esp32/spatial-handoff.js`
  - 新建 `lib/esp32/fishbowl-social.js`
  - 修改 `lib/handoff.js`
  - 修改 `lib/esp32/gateway.js`
  - 修改 `lib/esp32/host.js`
  - 修改 `lib/routes/v3-symbiote.js`（新增 `POST /dsh-feiyu/api/esp32/presence-report`、`POST /dsh-feiyu/api/esp32/tactile`、`GET/POST /dsh-feiyu/api/fishbowl/peers`）
  - 修改 `src/client/stage/StagePage.jsx`
- **精确实施要求**：
  - [ ] **空间感知自动跨屏灵魂游动（`lib/esp32/spatial-handoff.js`）**：
    - 前端 `StagePage.jsx` / 全局伴随层监听键鼠活跃与 `document.visibilityState`，当桌面连续闲置达到可配阈值（默认 `180s`，且开启了自动空间接力开关）定期上报轻量 `desktopIdleSec`；
    - 当桌面处于闲置态且 ESP32 设备端上报语音唤醒、按键、人体存在传感器触发或 RSSI 显著增强时，`spatial-handoff` 自动执行 `desktop_to_esp32` 无感灵魂迁移（将桌面最近 4 轮未完话题摘要注入 ESP32 `brainBridge` 会话，SSE 广播 `spatial_handoff` 事件让桌面立绘播放向屏幕侧边游出潜入深海的过渡动效，显示 `🐋 已游去小智硬件陪你`）；反之当主人在桌面重新敲击键盘说话时，自动触发 `esp32_to_desktop` 游回桌面舞台！
  - [ ] **硬件物理触觉事件与双级海浪晨间闹钟（`lib/esp32/gateway.js` & `host.js`）**：
    - 在 ESP32 WebSocket JSON 消息协议中原生支持设备上报 `{ type: 'tactile', kind: 'touch_pet' | 'imu_shake' | 'knob_turn', intensity }`（同时暴露 HTTP `/dsh-feiyu/api/esp32/tactile` 供面板与模拟器测试）：
      - `touch_pet`：等同真实摸头，增加羁绊 XP 与心情值，下发 `loving/happy` 硬件表情与温柔短语音；
      - `imu_shake`：连续摇晃触发 `confused → angry` 鼓腮帮抗议表情与吐槽语音；
    - 闹钟触发增强：当存在在线 ESP32 设备时，到期闹钟优先向 ESP32 下发轻柔渐强唤醒问候与表情，若 `90s` 内无任何语音/按键确认再按原逻辑补发 QQ 提醒。
  - [ ] **局域网多小智「鱼缸串门」脱敏社交协议（`lib/esp32/fishbowl-social.js`）**：
    - 默认关闭（需在设置开启「允许局域网鱼缸串门」）；开启后基于本地 UDP/mDNS 或显式配对地址发现同网段友邻大肥鱼实例，交换卡片严格经过 `view-as.js` 的 `public` 公开域隐私防火墙清洗（**100% 物理阻断任何 `owner` 私域与 `wechat` 联系人记忆**，仅允许交换公开观看趣事或自定义角色名片），串门记录自动生成一张「今日新认识的鱼友」卡片记入手账。

---

## Wave 5 · 契约对齐、反例压测与全量门禁收口

### T13：编写 V3 四大反例测试套件并同步宿主路由快照

- **目标文件**：
  - 新建 `test/v3-theme-and-llm-test.mjs`
  - 新建 `test/v3-vision-and-stage-test.mjs`
  - 新建 `test/v3-brain-and-outbox-test.mjs`
  - 新建 `test/v3-esp32-and-parasite-test.mjs`
  - 修改 `test/host-routes-test.mjs`
  - 修改 `tools/run-tests.mjs`
- **精确实施要求（双生挑刺与反例驱动）**：
  - [ ] **`test/v3-theme-and-llm-test.mjs`**：
    - 静态解析 `ALL_CSS`：提取所有 `var(--fy-[a-z0-9-]+)` 引用，断言 **100% 在 `tokens.css` 的 `:root` 与深色块中有明确定义**（零幽灵变量！断言 `--fy-bg-elevated` 彻底清零）；
    - 解析浅色与深色语义配对（`--fy-surface-1 / --fy-surface-elevated` 对 `--fy-ink-1 / --fy-ink-2`、`--fy-accent` 对 `--fy-on-accent`），用 WCAG 相对亮度公式实测对比度断言全部 `>= 4.5`；
    - 构造临时 `.dsh/settings.yaml` 与 `cordis.patch.yml` 夹具测试 `resolveEffectiveLlm`：验证空 `feiyu.config.json` 下自动发现 Magpie `openai-completions` 与 `anthropic-messages` 通道、超长 `1800` 字悄悄话不断尾、上游超时/断网时显式返回 `source: 'offline_fallback'` 而非伪装正常 LLM。
  - [ ] **`test/v3-vision-and-stage-test.mjs`**：
    - 验证 `ScreenShareConsent` 捕获单帧后点击分析真实发起 `POST /dsh-feiyu/api/vision/analyze`、超大 `>2.5MB` 非法 payload 被 `413/400` 拦截、磁盘目录零图像文件残留；
    - 验证 `FreedomZone` 24h 作息轨指针拖拽计算（左把手、右把手、跨零点 `22:00–02:00`、整段平移、30 分钟刻度吸附）；
    - 验证羁绊 `Lv.1 → Lv.3 → Lv.6` 动作解锁态与升级事件、五元音 `viseme` 频谱分类纯函数与 `FeiyuMaidRig` 动态唇形 SVG 渲染无报错。
  - [ ] **`test/v3-brain-and-outbox-test.mjs`**：
    - 验证 `brain-forager` 觅食卡片生成与点击 `like / dislike` 后 `taste-profile.json` 权重单调变化；
    - 验证 `dream-bottle` SVG 明信片生成且输出字符串**零匹配 `/L[1-8]/`**；
    - 验证 `MemoryPage` 双层视角切换与 `1–6` 快捷键兼容；
    - 验证 `outbox-learner` 在人工删减字数、去除颜文字、修改称呼并 `approve` 后自动落盘对应的社交分寸规则，且在下一轮 `social-masks` Prompt 组装中真实生效；验证并发重复 `approve` 幂等不重复写入规则。
  - [ ] **`test/v3-esp32-and-parasite-test.mjs`**：
    - 验证 `DesktopParasite` 在有/无 `documentPictureInPicture` 桩环境下均可安全渲染与销毁、纸飞机微审稿可原地放行/驳回；
    - 验证 `spatial-handoff` 在桌面闲置 + ESP32 活跃信号下自动触发 `desktop_to_esp32` 并在键盘恢复活跃时触发 `esp32_to_desktop`；
    - 验证 ESP32 `touch_pet` / `imu_shake` 触觉事件状态流转，以及 `fishbowl-social` 串门卡片在混入 `owner` 私聊与 `wechat` 敏感记忆时 **100% 拦截零泄漏**。
  - [ ] **同步路由契约与测试注册表**：
    - 将 `lib/routes/v3-symbiote.js` 注册的所有新路由按精确注册顺序追加到 `test/host-routes-test.mjs` 的 `EXPECTED` 数组末尾并更新路由总数断言（同时验证每条新路由对非回环 IP 均严格返回 `403`）；
    - 将上述 4 个新测试文件名追加到 `tools/run-tests.mjs` 的 `TESTS` 列表末尾。

### T14：前端产物构建幂等校验、全量测试终验与文档收口

- **目标文件**：
  - 重新生成 `client.js`
  - 修改 `docs/v2-contracts.md`（追加 V3 共生体扩展路由与数据结构契约小节）
  - 修改 `docs/frontend-manual.md`（同步双层记忆页、破壁伴随小窗、真屏幕共赏、全双工语聊与宝贝匣/梦境漂流瓶操作说明）
- **终验命令清单（必须全部绿灯退出 `0`）**：
  - [ ] 执行前端编译与逐字节幂等检查：
    ```powershell
    & "<NODE>" scripts/build-client.mjs
    & "<NODE>" scripts/build-client.mjs --check
    ```
  - [ ] 执行新增 V3 专项测试套件快速核验：
    ```powershell
    & "<NODE>" tools/run-tests.mjs v3-
    & "<NODE>" tools/run-tests.mjs host-routes
    & "<NODE>" tools/run-tests.mjs client-
    ```
  - [ ] 执行全仓库 130+ 套件完整回归与 ESP32 模拟设备端到端测试：
    ```powershell
    & "<NODE>" tools/run-tests.mjs
    & "<NODE>" test/esp32-sim/run.mjs
    ```
  - [ ] 执行 `git status` 与 `git diff` 自审：确认无任何临时测试垃圾文件残留、无任何密钥明文入库、`client.js` 与 `src/client/**` 完全一致后输出完整交付证据报告。
