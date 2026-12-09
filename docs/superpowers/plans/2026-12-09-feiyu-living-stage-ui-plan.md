# 大肥鱼（dsh-feiyu）前端视觉与交互全面升维执行计划 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: 本计划采用 **DAG 依赖调度 + Claude Code Agent Teams 混排模式** 执行（单波次内无依赖任务由独立 Agent Team 在隔离 `git worktree` 中并行实现与交叉评审，波次间由 Coordinator 按 DAG 顺序合并、重建 `client.js` 并跑全量测试门禁）。单任务内部亦可用 `superpowers:subagent-driven-development` 或 `superpowers:executing-plans` 逐项推进。步骤以 `- [ ]` 复选框追踪。

**Goal:** 在零后端路由改动与零外部运行期依赖前提下，新增「大肥鱼 · 生命中枢（Living Stage）」沉浸式主舞台（支持窗口内全屏展开与只读体验展示态），将现有「大肥鱼」设置页整理升级为 Bento 模块化工作台与 `Ctrl+K` 命令舱，并同套视觉语言升维「大肥鱼 · 记忆」页。

**Architecture:** 先在 Wave 0 将单体样式 `18-css.js` 拆分为 5 个零冲突分片并建立设计系统 Token、动效物理工具 `19-motion.js` 与支持 `wbGroup`/`bento`/指针高光的原子组件；随后在 Wave 1 启动 **5 支互斥文件边界的 Claude Code Agent Teams** 并行开发（全局命令舱、设置工作台卡片层、生命中枢数据与视觉核、生命中枢检视舱与控制坞、记忆图谱升维）；Wave 2 并行完成设置页与生命中枢双总装及三槽位注册；Wave 3 由 5 位高级设计师视角组成的联合评审团队执行双主题视觉走查、视口溢出门禁、基线重冻与手册收口。

**Tech Stack:** 原生 React 18（仅 `require("react")` 注入的 `{ useState, useEffect, useCallback, useRef }` 与 `react.Fragment`）、原生 CSS Custom Properties / `@container` / `@keyframes`、原生 HTML5 Canvas 2D、内联 SVG、Node.js `>=24`、`scripts/build-client.mjs`、`test/ui-shots/`（无头 Edge）。

**Spec:** `docs/superpowers/specs/2026-12-09-feiyu-living-stage-ui-design.md`

---

## Global Constraints

- 客户端工厂内**仅允许 `require("react")`**；全量源码严禁使用 `useMemo`、`useLayoutEffect`、`createPortal` 或第三方运行期依赖。
- 非 `@raw` 片段顶层**只允许声明语句与 `__test.X = X;`**；禁止修改 `00-shell.js` 与 `99-footer.js`；产物 `client.js` 必须由 `node scripts/build-client.mjs` 生成且 `--check` 通过。
- `useStyles()` **唯一定义在 `src/client/20-primitives.js`**，由 `18-css-99-bundle.js` 仅负责拼装 `const CSS = ...`，保持页面仅注入单个 `<style id="dsh-feiyu/client">` 标签。
- **零文字噪音铁律**：布局自解释，禁止冗余辅助说明段落与状态赘词；`FeiyuSection` 序列化树严禁出现子串 `fy-hint`、`fy-sw-desc`、`fy-sub`、`fy-grid`（新类名统一前缀 `fy-bento-*` / `fy-wb-*` / `fy-cmd-*` / `fy-stage-*` / `fy-ma-*`）；必要说明全部收进可聚焦 `<Tip>`（`aria-describedby` + 隐藏态 `display:none`）。
- **既有设置页 DOM 与测试契约**：`.fy-panel` 自身为 CSS Grid + `@container` 容器（**不得加外层行 `div`**），直接子序保持 `Pending < Wizard < StatusBar < (.fy-check) < 5 ChannelCards (fy-ch-bili, fy-ch-douyin, fy-qq, fy-wechat, fy-esp32) < 4 GeneralCards (主人, 大脑, 音色, 角色设定) < 完全自由 < 实验功能 < 作息`；`.fy-switch` 严格维持 **40 个**（26 具名含 `singOn` + 9 不限 + 5 卡头）；打开设置页**绝不预拉 `/memory/v2`**。
- **精确类名与正则守卫**：`Toggle`、`Segmented`、`StatusDot`、`ChannelCard`、`.fy-mp-item`、`.fy-mp-id`、`MemoryPage` 概览 `.fy-chip` 保持精确类名与直接文本子节点；`MemoryPage` / `MemDrawer` 内任何属性（含 SVG `d` 路径）**严禁出现 `/L[1-8]/`**（SVG 直线命令一律写 `L 12 12` 带空格或相对 `l`）；保留 `client-memory.mjs:457-459` 与 `client-render.mjs:1001` 断言的 4 条压缩 CSS 规则。
- **双主题与宿主防御**：基于 `--dsw-alias-*` 叠加浅/深双主题光学 Token；所有 `window.addEventListener`、`window.matchMedia`、`requestAnimationFrame`、`document.visibilityState` 须做存在性守卫；严禁回显任何密钥或 Token 明文；演示模式严禁发起任何 `POST` 写请求。
- **后端零改动**：不修改 `lib/index.js` 与 `lib/routes/**`，保持 33 条宿主路由契约快照零变动。

---

## Review Focus

1. **演示态防误写污染（Demo Mode Zero-Mutation）**：在生命中枢开启「演示态」后点击演练/真发、平台热开关、推送形象包或自主观看，必须零 `POST` 请求、不改写配置并弹出「演示态：不写入真实配置」提示（由 **T08 `test/client-stage.mjs`** 钉死）。
2. **宿主最小桩与降级环境崩溃（Missing Browser APIs & Reduced Motion）**：在无 `matchMedia` / `addEventListener` / `requestAnimationFrame` / Canvas `2d` 上下文或启用 `prefers-reduced-motion: reduce` 时，生命核自动退化为高质感 SVG 光晕核，且组件卸载/隐藏即取消全部动画帧与监听器（由 **T01 `test/client-motion.mjs`** 与 **T08 `test/client-stage.mjs`** 钉死）。
3. **分类过滤切换丢草稿与隐藏目标跳转（Draft Preservation & Filtered Jump）**：设置页输入草稿未失焦保存时切换分类坞再切回，原输入内容不得丢失；按 `Ctrl+K` 跳转被过滤隐藏的卡片时，必须自动恢复「全部」视图再滚动并脉冲高亮目标卡（由 **T07 `test/client-workbench.mjs`** 钉死）。
4. **局部接口失败与冷启动空态（Partial Failure & Cold-Start Resilience）**：新装机无频道在线、`/memory/v2` 或 `/brain` 返回 500、`/doctor` 回 `200 {ok:false}` 含阻断项时，生命中枢绝不白屏，单块就地降级可重试且医生阻断项可原地快修（由 **T08 `test/client-stage.mjs`** 钉死）。
5. **窄屏 360px 横向溢出与记忆页 `L[1-8]` 冲突（Viewport Overflow & SVG Path Safety）**：`stage` / `settings` / `memory` 三页在 `360 / 420 / 768 / 1100` 均须 `scrollWidth <= viewportWidth`，且记忆页 SVG 话题星云/溯源抽屉绝不触发 `client-memory.mjs` 的 `/L[1-8]/` 断言（由 **T06 `test/client-memory.mjs`** 与 **T09 `shoot.mjs --measure`** 钉死）。

---

## DAG 调度拓扑与 Claude Code Agent Teams 混排架构

```mermaid
flowchart LR
    subgraph W0["Wave 0 · 串行地基（必须先合入）"]
        T01["T01 设计系统 Token + CSS 分片 + 动效引擎 + 原子增强\nTeam Foundation"]
    end

    subgraph W1["Wave 1 · 5 路全并行（隔离 worktree，文件 100% 互斥）"]
        T02["T02 全局命令舱\nTeam Command"]
        T03["T03 设置页卡片层 + Bento 样式 + 向导/待处理\nTeam Workbench"]
        T04["T04 生命中枢：数据层 + 生命核 + 轨道 + 微星云\nTeam Visual-Core"]
        T05["T05 生命中枢：检视舱 + 触控坞 + 中枢样式\nTeam Tactile-HMI"]
        T06["T06 记忆图谱页升维 + 记忆样式\nTeam Memory-Atlas"]
    end

    subgraph W2["Wave 2 · 2 路并行总装（依赖 Wave 1 合入）"]
        T07["T07 设置页工作台总装 + 工作台测试\nTeam Workbench-Assembly"]
        T08["T08 生命中枢总装 + 三槽位注册 + 中枢测试\nTeam Stage-Assembly"]
    end

    subgraph W3["Wave 3 · 联合设计评审与收口门禁"]
        T09["T09 五设计师美学走查 + ui-shots 溢出/双主题基线\nDesign Review Council"]
        T10["T10 手册同步 + 全量测试与 E2E 终验\nQA Finisher"]
    end

    T01 --> T02
    T01 --> T03
    T01 --> T04
    T01 --> T05
    T01 --> T06

    T02 --> T07
    T03 --> T07

    T02 --> T08
    T04 --> T08
    T05 --> T08

    T06 --> T09
    T07 --> T09
    T08 --> T09
    T09 --> T10
```

### Agent Teams 编组与五位高级设计师职责映射

| 波次 | 任务 | Agent Team 编组（角色配对） | 对应设计师规范 | 独占文件边界（严禁越界修改） |
|---|---|---|---|---|
| Wave 0 | **T01** | `Team Foundation`（设计系统架构师 + 动效工程师） | 角色 1 视觉总监 + 角色 2 动效设计 | 删除 `18-css.js`；新建 `18-css-00-tokens.js`、`18-css-05-command.js`(空壳)、`18-css-10-settings.js`(迁入基线)、`18-css-20-stage.js`(空壳)、`18-css-30-memory.js`(迁入基线)、`18-css-99-bundle.js`、`19-motion.js`、`test/client-motion.mjs`；修改 `20-primitives.js`、`tools/run-tests.mjs`(仅追加 1 行) |
| Wave 1 | **T02** | `Team Command`（交互架构师 + 前端工程师） | 角色 3 信息架构 | `src/client/22-command-palette.js`、`src/client/18-css-05-command.js` |
| Wave 1 | **T03** | `Team Workbench`（工作流 UX 设计师 + 前端工程师） | 角色 3 信息架构 + 角色 1 光学卡片 | `src/client/18-css-10-settings.js`、`30-card-esp32.js`、`32-statusbar.js`、`34-cards-general.js`、`36-pending.js`、`38-cards-qq-wechat.js`、`40-cards-freedom.js`、`44-card-douyin.js`、`46-card-bili.js`、`62-pane-wizard.js`、`66-pane-experimental.js` |
| Wave 1 | **T04** | `Team Visual-Core`（动态视觉设计师 + 数据可视化工程师） | 角色 2 流体动效 + 角色 4 星图叙事 | `src/client/70-stage/00-stage-data.js`、`70-stage/10-biocore.js`、`70-stage/20-orbit.js`、`70-stage/40-nebula.js` |
| Wave 1 | **T05** | `Team Tactile-HMI`（工业触感设计师 + 前端工程师） | 角色 5 硬件触感 + 角色 1 玻璃层阶 | `src/client/70-stage/30-inspector.js`、`70-stage/50-dock.js`、`src/client/18-css-20-stage.js` |
| Wave 1 | **T06** | `Team Memory-Atlas`（数据可视化设计师 + 前端工程师） | 角色 4 记忆图谱与溯源 | `src/client/36-memory-page.js`、`src/client/18-css-30-memory.js` |
| Wave 2 | **T07** | `Team Workbench-Assembly`（IA 架构师 + QA 工程师） | 角色 3 端到端闭环 | `src/client/50-pane-feiyu.js`、`test/client-workbench.mjs` |
| Wave 2 | **T08** | `Team Stage-Assembly`（视觉总监 + 动效工程师 + QA） | 角色 1+2+4+5 舞台合体 | `src/client/70-stage/60-stage-page.js`、`src/client/60-pane-memory.js`、`test/client-smoke.mjs`、`test/client-stage.mjs` |
| Wave 3 | **T09** | `Design Review Council`（5 位设计师联合评审 Team） | 全部 5 位设计师交叉审计 | `test/ui-shots/fixtures.mjs`、`test/ui-shots/render-html.mjs`、`test/ui-shots/before/**`、`tools/run-tests.mjs`（确认登记齐全）及按评审单微调对应 CSS |
| Wave 3 | **T10** | `QA Finisher`（文档与发布门禁工程师） | 全量回归 | `docs/frontend-manual.md`、`client.js`（终态重建核验） |

### 争用文件与合并仲裁规则（Claude Code Agent Teams Coordinator 协议）

1. **`client.js`（生成产物）**：各 worktree 开发期可本地跑 `node scripts/build-client.mjs` 自测，**提交前不依赖人工手解 `client.js` 冲突**；Coordinator 合并每个 worktree 到主分支后统一执行 `node scripts/build-client.mjs` 重新生成并提交。
2. **`tools/run-tests.mjs`（串行登记）**：仅允许在主分支合并点串行追加条目——T01 合入时追加 `client-motion.mjs`；T07 合入时追加 `client-workbench.mjs`；T08 合入时追加 `client-stage.mjs`（Wave 2 中 T07 / T08 在各自 worktree 阶段直接运行 `node test/client-workbench.mjs` / `node test/client-stage.mjs` 验证，避免两分支同时修改 `tools/run-tests.mjs` 引发合并冲突）。
3. **跨 Team 协作消息规范**：Wave 1 中 `Team Visual-Core (T04)` 与 `Team Tactile-HMI (T05)` 的数据形状与 CSS 类名已在下方 **Interfaces** 区块精确钉死；如在开发期发现需微调字段名或类名，须通过 Team 消息通知 Coordinator 同步修订接口契约，严禁越界修改对方文件。

---

## 任务逐项明细

### Task 1 (T01): 设计系统 Token、CSS 分片架构、动效物理工具与原子原语增强

**Agent Team:** `Team Foundation`（Principal Design Systems Architect + Motion Engineer）
**Depends on:** —（Wave 0 串行起点）

**Files:**
- Delete: `src/client/18-css.js`
- Create: `src/client/18-css-00-tokens.js`
- Create: `src/client/18-css-05-command.js`
- Create: `src/client/18-css-10-settings.js`
- Create: `src/client/18-css-20-stage.js`
- Create: `src/client/18-css-30-memory.js`
- Create: `src/client/18-css-99-bundle.js`
- Create: `src/client/19-motion.js`
- Modify: `src/client/20-primitives.js`
- Create: `test/client-motion.mjs`
- Modify: `tools/run-tests.mjs`（仅在 `TESTS` 末尾追加 `'client-motion.mjs'`）

**Interfaces:**
- Consumes: `src/client/00-shell.js`（`react`, `h`, `useState`, `useEffect`, `useCallback`, `useRef`, `__test`）
- Produces:
  - CSS 片段常量（`@raw`）：`CSS_TOKENS`, `CSS_COMMAND`, `CSS_SETTINGS`, `CSS_MEMORY`, `CSS_STAGE`，由 `18-css-99-bundle.js` 聚合为 `const CSS = [CSS_TOKENS, CSS_COMMAND, CSS_SETTINGS, CSS_MEMORY, CSS_STAGE].join("\n");`
  - `src/client/19-motion.js` 导出（并注册到 `__test`）：
    - `clampNum(v: number, min: number, max: number) -> number`
    - `lerpNum(a: number, b: number, t: number) -> number`
    - `prefersReducedMotion() -> boolean`（安全守卫 `window.matchMedia`）
    - `spotlightProps() -> { onPointerMove: (e) => void, onPointerLeave: (e) => void }`（仅更新 `e.currentTarget.style.setProperty('--mx', ...)` / `'--my'`，不触发 React 重渲染，节流且在无 `getBoundingClientRect` 时静默空操作）
    - `moodPalette(value: number, hunger: number) -> { hue: number, accent: string, glow: string, pulseSec: number, label: string }`
  - `src/client/20-primitives.js` 增强接口（100% 向后兼容既有调用）：
    - `useStyles()` 保留在本文件作为唯一定义
    - `Card(props)`: 新增可选 `id`, `wbGroup`（写入 `data-wb-group`）, `bento`（写入 `data-bento`，如 `"half"` / `"full"`），绑定 `spotlightProps()`；根 `className` 仍严格为 `"fy-card"`
    - `ChannelCard(props)`: 新增可选 `wbGroup`（默认 `"channels"`）, `bento`（默认 `"half"`），绑定 `spotlightProps()`；根 `className` 严格保持 `"fy-card fy-channel"`

- [ ] **Step 1: 编写 `test/client-motion.mjs` 失败测试**

在 `test/client-motion.mjs` 中编写断言（加载 `client.js` 的 `exports.__test`）：
```js
// 1. 断言 clampNum / lerpNum 边界与 NaN 处理
// 2. 断言 prefersReducedMotion() 在无 window.matchMedia 时安全返回 false，匹配 reduce 时返回 true
// 3. 断言 spotlightProps().onPointerMove 在 mock target 上写入 --mx / --my 像素值，缺 getBoundingClientRect 时不抛错
// 4. 断言 moodPalette(15, 80) / moodPalette(65, 20) / moodPalette(95, 10) 返回合法 hue/accent/glow/pulseSec/label
// 5. 断言 Card({ title: '测试', wbGroup: 'core', bento: 'half' }) 保留 className==='fy-card' 且带 data-wb-group='core'、data-bento='half'
// 6. 断言仅注入单一 <style id="dsh-feiyu/client">，且包含 --fy-ease-spring 与 @media (prefers-reduced-motion: reduce)
```

- [ ] **Step 2: 运行测试确认初始失败**

Run: `node test/client-motion.mjs`
Expected: FAIL（`__test.moodPalette` / `__test.spotlightProps` 未定义）

- [ ] **Step 3: 拆分 `18-css.js` 为 5 个 `@raw` 样式片段 + `18-css-99-bundle.js`**

- 删除 `src/client/18-css.js`。
- `18-css-00-tokens.js`（首行 `// @raw`）：定义 `const CSS_TOKENS = \`...\`;`，完整声明「Abyssal Bioluminescence × Optical Glass」双主题变量（浅色瓷白光学 + `@media (prefers-color-scheme: dark)` / `[data-theme="dark"]` / `.dark` 深海黑曜石发光，优先级兜底 `--dsw-alias-*`）、弹簧缓动（`--fy-ease-spring` / `--fy-ease-expo` / `--fy-ease-snappy`）、全局关键帧（卡片入场 `fy-enter`、呼吸脉冲 `fy-pulse`、光环保存 `fy-flash`、雷达扫掠 `fy-radar`）、指针高光 `.fy-card::before`、阻尼 `.fy-switch`、滑动 `.fy-seg`、呼吸 `.fy-dot-*`、玻璃 `.fy-tip-pop`、以及 `@media (prefers-reduced-motion: reduce)` 降级规则。**必须保留** `select.fy-input{width:250px;min-width:0;max-width:100%}`（供 `client-render.mjs:1001` 断言）。
- `18-css-05-command.js`（首行 `// @raw`）：初始占位 `const CSS_COMMAND = \`/* command palette styles - owned by T02 */\`;`。
- `18-css-10-settings.js`（首行 `// @raw`）：先完整迁入原 `18-css.js` 中设置页/状态条/待处理/向导/实验区相关规则，保证 Wave 0 零回归。
- `18-css-20-stage.js`（首行 `// @raw`）：初始占位 `const CSS_STAGE = \`/* living stage styles - owned by T05 */\`;`。
- `18-css-30-memory.js`（首行 `// @raw`）：先完整迁入原 `18-css.js` 中 `.fy-mp*` 规则（**严格保留** `@media (max-width:640px){` 下的 3 条压缩格式规则供 `client-memory.mjs:457-459` 断言）。
- `18-css-99-bundle.js`（普通片段，不含 `useStyles`）：仅包含 `const CSS = [CSS_TOKENS, CSS_COMMAND, CSS_SETTINGS, CSS_MEMORY, CSS_STAGE].join("\n");`。

- [ ] **Step 4: 实现 `src/client/19-motion.js` 并增强 `src/client/20-primitives.js`**

- 在 `src/client/19-motion.js` 实现上述 5 个函数并挂到 `__test`。
- 在 `src/client/20-primitives.js` 保留唯一 `useStyles()`；为 `Card` 与 `ChannelCard` 透传 `data-wb-group`、`data-bento`、`id` 与 `spotlightProps()`（不改任何既有 `className` 精确值）。
- 在 `tools/run-tests.mjs` 的 `TESTS` 末尾追加 `'client-motion.mjs'`。

- [ ] **Step 5: 构建并运行全量测试验证 Wave 0 绿灯**

Run: `node scripts/build-client.mjs; node scripts/build-client.mjs --check; node tools/run-tests.mjs`
Expected: `build-client --check` ✓；`run-tests.mjs` 111 套（通过 106 / skip 5 / fail 0）。

- [ ] **Step 6: 提交 Wave 0**

```powershell
git add src/client/ client.js test/client-motion.mjs tools/run-tests.mjs
git commit -m "feat(client): split CSS chunks, add optical tokens and motion primitives (T01)"
```

---

### Task 2 (T02): 全局 `Ctrl+K / ⌘K` 瞬时命令舱

**Agent Team:** `Team Command`（IA & Productivity UX Designer + Frontend Engineer）
**Depends on:** T01（Wave 1 并行）

**Files:**
- Create: `src/client/22-command-palette.js`
- Modify: `src/client/18-css-05-command.js`

**Interfaces:**
- Consumes: `react`, `h`, `useState`, `useEffect`, `useCallback`, `useRef`, `__test`；`18-css-00-tokens.js` 的玻璃与弹簧 Token
- Produces（挂到 `__test`）：
  - `filterCommands(commands: Array<CmdItem>, query: string) -> Array<CmdItem>`
    - `CmdItem` 契约：`{ id: string, title: string, group: string, keywords?: string[], shortcut?: string, danger?: boolean, badge?: string, disabled?: boolean, run: () => void }`
  - `CommandPalette(props: { open: boolean, onClose: () => void, commands: Array<CmdItem>, placeholder?: string, title?: string })`
    - 特性：仅在 `open === true` 时渲染毛玻璃模态层（`role="dialog"`, `aria-modal="true"`, `aria-label`）；支持 `ArrowDown` / `ArrowUp` 切换选中、`Enter` 执行并关闭、`Esc` 关闭、点击遮罩关闭；零 `.fy-switch`、零违禁类名（全部用 `.fy-cmd-*`）；严格只使用白名单 4 个 hooks 且在 `open === false` 时返回 `null` 之前完成全部 hook 调用（防止扁平 `hookIndex` 移位）。

- [ ] **Step 1: 编写 `src/client/22-command-palette.js` 纯函数与组件**

实现 `filterCommands`（不区分大小写匹配 `title` / `group` / `keywords`，按标题前缀命中优先排序）与 `CommandPalette`（挂 `__test.filterCommands = filterCommands; __test.CommandPalette = CommandPalette;`）。键盘 `Ctrl+K / Meta+K` 监听由宿主页面或组件内安全守卫（`typeof window !== "undefined" && typeof window.addEventListener === "function"`）完成。

- [ ] **Step 2: 编写 `src/client/18-css-05-command.js` 高质感光学玻璃样式**

定义 `.fy-cmd-backdrop`（毛玻璃淡入）、`.fy-cmd-box`（居中悬浮玻璃舱，弹簧缩放入场，`max-width: min(560px, calc(100vw - 24px))`）、`.fy-cmd-input`、`.fy-cmd-list`、`.fy-cmd-item.active`（生物蓝发光高亮底条）、`.fy-cmd-kbd`（微机械键帽徽章），浅/深双主题自适应且窄屏 360px 零溢出。

- [ ] **Step 3: 构建并运行既有客户端套件自检**

Run: `node scripts/build-client.mjs; node scripts/build-client.mjs --check; node tools/run-tests.mjs client`
Expected: `build-client --check` ✓；全部 `client-*` 套件 0 fail。

- [ ] **Step 4: 提交 T02（本 worktree）**

```powershell
git add src/client/22-command-palette.js src/client/18-css-05-command.js
git commit -m "feat(client): add optical CommandPalette with keyboard navigation (T02)"
```

---

### Task 3 (T03): 设置页工作台卡片层、Bento 样式与向导/待处理视觉升级

**Agent Team:** `Team Workbench`（IA & Productivity UX Designer + Design Systems Engineer）
**Depends on:** T01（Wave 1 并行，与 T02/T04/T05/T06 零文件冲突）

**Files:**
- Modify: `src/client/18-css-10-settings.js`
- Modify: `src/client/30-card-esp32.js`
- Modify: `src/client/32-statusbar.js`
- Modify: `src/client/34-cards-general.js`
- Modify: `src/client/36-pending.js`
- Modify: `src/client/38-cards-qq-wechat.js`
- Modify: `src/client/40-cards-freedom.js`
- Modify: `src/client/44-card-douyin.js`
- Modify: `src/client/46-card-bili.js`
- Modify: `src/client/62-pane-wizard.js`
- Modify: `src/client/66-pane-experimental.js`

**Interfaces:**
- Consumes: `Card(wbGroup, bento)`, `ChannelCard(wbGroup, bento)`, `spotlightProps()`, `18-css-00-tokens.js`
- Produces:
  - 所有设置卡片带精确分组与网格跨度标记（不改变根 `className` 与文本节点契约）：
    - `PendingPanel` / `WizardPanel` / `StatusBar`：`data-wb-group="always"`、`data-bento="full"`
    - `BiliCard` / `DouyinCard` / `QqCard` / `WechatCard`：`wbGroup: "channels"`, `bento: "half"`
    - `Esp32Card`：`wbGroup: "channels"`, `bento: "full"`
    - `GeneralCards`: 主人 (`wbGroup: "core", bento: "half"`), 大脑 (`wbGroup: "core", bento: "half"`), 音色 (`wbGroup: "core", bento: "full"`), 角色设定 (`wbGroup: "core", bento: "full"`)
    - `FreedomZone`: 完全自由 (`data-wb-group="freedom", data-bento="half"`), 作息 (`wbGroup: "freedom", bento: "full"`)
    - `ExperimentalZone`: (`data-wb-group="freedom", data-bento="half"`)
  - `WizardPanel(props)` 新增可选受控触发 prop：`openSeq?: number`（当 `openSeq > 0` 变化时展开向导，供 T07 命令舱「展开配置向导」联动）
  - `18-css-10-settings.js` 提供 `.fy-panel` 的 `container-type: inline-size`、`display: grid`、非对称双列 Bento（`@container fy-panel (min-width: 760px)`）、黏性 `.fy-wb-nav` 分类坞、分类隐藏规则 `.fy-panel[data-wb-cat="channels"] > [data-wb-group]:not([data-wb-group="channels"]):not([data-wb-group="always"]){display:none}`（同推 `core` / `freedom`）、以及目标卡定位脉冲 `.fy-card-locate`。

- [ ] **Step 1: 为所有设置卡片补充 `wbGroup` / `bento` 属性与 `WizardPanel.openSeq`**

- 逐文件为 `30-card-esp32.js`、`34-cards-general.js`、`36-pending.js`、`38-cards-qq-wechat.js`、`40-cards-freedom.js`、`44-card-douyin.js`、`46-card-bili.js`、`66-pane-experimental.js` 补上 `wbGroup` / `bento` 属性（**严禁**改动任何 `data-key`、开关个数、卡片标题纯文本、或 `fy-channel` 顺序）。
- 在 `32-statusbar.js` 为 `.fy-statusbar` 补 `data-wb-group="always"` 与 `data-bento="full"`（保留 `title={info}` 含 `"生物钟 运行中"`、5 个 `.fy-sb-dot`、`['演练','真发']` 及 `"体检"` 纯文本按钮）。
- 在 `62-pane-wizard.js` 为根 `.fy-wizard` 补 `data-wb-group="always"`、`data-bento="full"`，新增 `openSeq` prop（`useEffect` 在 `openSeq > 0` 时 `setOpen(true)`），并升级四步步骤条视觉结构（不破坏既有 `.fy-wizard-step` / `.on` / `.done` 断言）。
- 在 `36-pending.js` 升级「一切正常」为空闲翠绿呼吸脉冲紧凑行，有条目时左侧附加语义发光边条。

- [ ] **Step 2: 重写 `src/client/18-css-10-settings.js` 实现 Bento 工作台、双列自适应与光学卡片动效**

- `.fy-panel` 启用 `container-type: inline-size; container-name: fy-panel; display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px;`。
- 在 `@container fy-panel (min-width: 760px)` 下：`grid-template-columns: repeat(2, minmax(0, 1fr));`，默认所有直属子元素 `grid-column: 1 / -1;`，仅 `[data-bento="half"]` 占单列（`grid-column: span 1`），且双列卡内 `.fy-field` 输入框 `flex: 1 1 120px; width: auto; max-width: 100%;`、`.fy-label` `min-width: 76px;`，确保 760px 容器零溢出。
- 编写黏性分类坞 `.fy-wb-nav`、`.fy-wb-pill`、`.fy-wb-pill.on`、`.fy-wb-badge`、定位高亮 `.fy-card-locate` 关键帧、光学待处理脉冲与四步轨道连线样式。
- **严禁**引入任何包含 `fy-grid` / `fy-sub` / `fy-hint` / `fy-sw-desc` 的类名！

- [ ] **Step 3: 构建并验证全部既有客户端与 ESP32 设置测试 0 回归**

Run: `node scripts/build-client.mjs; node scripts/build-client.mjs --check; node tools/run-tests.mjs client; node test/esp32-settings-test.mjs`
Expected: 全部通过，0 fail。

- [ ] **Step 4: 提交 T03（本 worktree）**

```powershell
git add src/client/18-css-10-settings.js src/client/30-card-esp32.js src/client/32-statusbar.js src/client/34-cards-general.js src/client/36-pending.js src/client/38-cards-qq-wechat.js src/client/40-cards-freedom.js src/client/44-card-douyin.js src/client/46-card-bili.js src/client/62-pane-wizard.js src/client/66-pane-experimental.js
git commit -m "feat(client): upgrade settings cards to Bento workbench styling and wizard openSeq (T03)"
```

---

### Task 4 (T04): 生命中枢核心数据层、60fps 流体生命核、五感轨道拓扑与记忆微星云

**Agent Team:** `Team Visual-Core`（Staff Motion Designer + Staff Data Visualization Engineer）
**Depends on:** T01（Wave 1 并行，与 T02/T03/T05/T06 零文件冲突）

**Files:**
- Create: `src/client/70-stage/00-stage-data.js`
- Create: `src/client/70-stage/10-biocore.js`
- Create: `src/client/70-stage/20-orbit.js`
- Create: `src/client/70-stage/40-nebula.js`

**Interfaces:**
- Consumes: `api`, `apiRetry`, `deriveConnections`, `PLATFORMS`, `memoryView`, `clockOf`, `whenText`, `short`, `clampNum`, `lerpNum`, `prefersReducedMotion`, `moodPalette`, `spotlightProps`, `Tip`, `StatusDot`
- Produces（全部挂到 `__test`）：
  - `STAGE_DEMO_SNAPSHOT`: 纯内存高拟真演示快照（包含丰满的 `status`、`connections`、`platforms`、`doctor`、`esp32`、`esp32Log`、`avatar`、`memoryOverview`、`topics`、`brain`，永不写盘）
  - `deriveStageModel(rawState, demoMode: boolean) -> StageModel`（纯函数）：
    - `{ demoMode, mood: { value, hunger, palette }, schedulerOk, dryRun, todayStats: { comments, shares, sharesMax }, channels: Array<{ id, label, enabled, state, summary, detail }>, qqQr: { dataUrl, ageSec } | null, doctor: { blocker, warn, info, entries, fixable }, esp32: { running, devices, latency, recent, packs, otaUrl, tokenSet, lastError }, memory: { mode, counts, topics, brain } }`
  - `useStageData()` Hook：聚合软读 `/config`（`allowNotOk: true`）、`/status`、`/services`、`/connections`、`/doctor`（`allowNotOk: true`）、`/esp32/status`、`/esp32/avatar`、`/memory/v2?view=overview`、`/memory/v2?view=topics&limit=50`、`/brain`；当 ESP32 有在线设备时再按需拉取 `/esp32/log?device=<id>&limit=20`；当 `connections.qq.qr.exists` 为真时按需拉取 `/qq/qrcode`（JSON `{ dataUrl, ageSec }`）挂入 `model.qqQr`；返回 `{ raw, loading, errs, reload, reloadDoctor, applyLocalPatch }`
  - `BioCoreCanvas(props: { mood, schedulerOk, dryRun, demoMode, activeChannel, onPulse })`：
    - 原生 `<canvas>` 60fps 流体生物光晕核（3 相干 Lissajous 能量叶 + 28 浮游微粒 + 呼吸脉冲环 + 指针引力涟漪 + 点击能量波纹）；
    - `document.visibilityState === "hidden"` 或 unmount 时取消 `requestAnimationFrame`；
    - SSR / 无 `getContext("2d")` / `prefersReducedMotion()` 时渲染同等美感的高精度内联 `<svg className="fy-biocore-svg">` 回退核。
  - `OrbitTopology(props: { channels, selectedId, dryRun, onSelect })`：
    - 五感几何轨道（SVG 光弧连线 + `stroke-dashoffset` 流动光点 + 5 枚交互轨道节点，选中态高亮光环，支持键盘焦点与 `<Tip>` 摘要，窄屏自动流式折算为弧形节点栏零溢出）。
  - `MemoryNebula(props: { memory, onPickTopic, selectedTopicId })`：
    - 径向力平衡预排布 SVG 交互星云（最多展示 14 枚核心话题星点，节点半径按 `epCount` 归一化，悬停/聚焦亮起关键词与情景计数 Tooltip 并点亮关联连线；空态呈现柔和「静谧深海 · 等待记忆凝聚」微光星轨）。

- [ ] **Step 1: 实现 `src/client/70-stage/00-stage-data.js`**

编写 `STAGE_DEMO_SNAPSHOT`、`deriveStageModel`（覆盖冷启动全空、部分接口报错、完整在线、演示态四种输入）与 `useStageData`（每项接口独立 `.catch` 记录局部 `errs[key]`，绝不互相拖垮）。挂载 `__test.STAGE_DEMO_SNAPSHOT`、`__test.deriveStageModel`。

- [ ] **Step 2: 实现 `src/client/70-stage/10-biocore.js`**

编写 60fps Canvas 物理渲染循环与 SVG 降级分支；完整实现 `devicePixelRatio` 清晰度缩放、`visibilitychange` 暂停/恢复、卸载清理、指针磁吸交互与点击波纹回调。挂载 `__test.BioCoreCanvas`。

- [ ] **Step 3: 实现 `src/client/70-stage/20-orbit.js` 与 `src/client/70-stage/40-nebula.js`**

- `20-orbit.js` 实现五感轨道 SVG 辐射弧 + 5 个可键盘聚焦通道节点（`data-stage-ch={id}`，`aria-pressed`），绑定 `onSelect(id)`。挂载 `__test.OrbitTopology`。
- `40-nebula.js` 实现纯确定性径向布局函数 `layoutNebulaNodes(topics, w, h)`（不依赖随机 `Math.random()`，确保 `ui-shots` 逐字节可复现！）与交互式 SVG 记忆星云组件。挂载 `__test.layoutNebulaNodes`、`__test.MemoryNebula`。

- [ ] **Step 4: 构建并验证语法与既有测试零回归**

Run: `node scripts/build-client.mjs; node scripts/build-client.mjs --check; node tools/run-tests.mjs client`
Expected: `build-client --check` ✓；全部 `client-*` 套件 0 fail。

- [ ] **Step 5: 提交 T04（本 worktree）**

```powershell
git add src/client/70-stage/00-stage-data.js src/client/70-stage/10-biocore.js src/client/70-stage/20-orbit.js src/client/70-stage/40-nebula.js
git commit -m "feat(stage): add stage data model, 60fps BioCore, OrbitTopology and MemoryNebula (T04)"
```

---

### Task 5 (T05): 生命中枢焦点检视舱、触控控制坞与中枢专属样式

**Agent Team:** `Team Tactile-HMI`（Senior Tactile & Hardware HMI Designer + Frontend Engineer）
**Depends on:** T01（Wave 1 并行，与 T02/T03/T04/T06 零文件冲突）

**Files:**
- Create: `src/client/70-stage/30-inspector.js`
- Create: `src/client/70-stage/50-dock.js`
- Modify: `src/client/18-css-20-stage.js`

**Interfaces:**
- Consumes: `react`, `h`, `useState`, `Toggle`, `Segmented`, `StatusDot`, `Tip`, `spotlightProps`, `short`, `whenText`, `18-css-00-tokens.js`
- Produces（全部挂到 `__test`）：
  - `ChannelInspector(props: { model, selectedId, busy, onTogglePlatform, onChannelAction, onPushAvatar, onDoctorFix, doctorOpen, onToggleDoctor })`：
    - 平滑展示当前选中通道的专属操控：平台热开关、实时登录/运行态、专属动作（B站：静默刷/重测；抖音：开始看/重测；QQ：重启 QQ / `model.qqQr && model.qqQr.dataUrl` 存在时以 `<img className="fy-conn-qr" src={model.qqQr.dataUrl}>` 预览二维码；微信：重启微信；小智 ESP32：自检、**VAD→ASR→LLM 首字→TTS 首帧 分段发光延迟瀑布条**、最近对话气泡流、可用形象包计数与一键推送按钮）；
    - 当 `doctorOpen === true` 时原地展开医生待处理快修面板（复用 `onDoctorFix(id)` 走重探验证闭环）。
  - `VitalHeader(props: { model, errs, onOpenDoctor, onOpenCommand, fullscreen, onToggleFullscreen, demoMode, onToggleDemo })`：
    - 顶部极简生命体征脉搏条：情绪波形徽标 + 数值（含 Tooltip）、饥饿度微弧指示、今日评论/分享计数、阻断项红点快显按钮、`演示态` 切换钮（开启时亮琥珀指示环）、`Ctrl+K` 按钮与窗口内全屏切换按钮（`F`）。
  - `CommandDock(props: { model, busy, onToggleDryRun, onSelftest, onQuickAction, onRefresh, onOpenCommand })`：
    - 底部悬浮玻璃触控控制坞：左侧「演练｜真发」物理机械感安全拨闸 + 体检雷达扫描钮；中部高频动作胶囊（`刷 B站`、`看抖音`、`今日日报`、`写复盘`、`试听音色`）；右侧刷新与命令舱入口。
  - `18-css-20-stage.js`（`@raw`）：`const CSS_STAGE = \`...\`;`，包含 `.fy-stage` 容器查询响应式布局（宽屏双列核心舞台 + 检视舱 + 记忆星云，窄屏优雅单列流）、`.fy-stage-fullscreen`（`position: fixed; inset: 0; z-index: 9999; overflow: auto;` 且在全屏态下禁用祖先 `transform`/`filter` 避免包含块劫持）、生物光晕核、轨道流光、延迟瀑布发光条、微星云与悬浮控制坞全部浅/深双主题样式。

- [ ] **Step 1: 实现 `src/client/70-stage/30-inspector.js`**

编写 `LatencyWaterfall`（纯数据计算各阶段占比，渲染分段发光条 + Tooltip 精确 ms 值）与 `ChannelInspector`（覆盖 5 通道 + 医生快修抽屉，零冗余说明文字）。挂载 `__test.LatencyWaterfall`、`__test.ChannelInspector`。

- [ ] **Step 2: 实现 `src/client/70-stage/50-dock.js`**

编写 `VitalHeader` 与 `CommandDock`（带 `aria-pressed`、`aria-label` 与可聚焦 `<Tip>`，体检按钮在 `busy === "selftest"` 时切入雷达脉冲态）。挂载 `__test.VitalHeader`、`__test.CommandDock`。

- [ ] **Step 3: 编写 `src/client/18-css-20-stage.js`**

实现全套「生命中枢」浅/深双主题样式、`@container fy-stage` 响应式布局（360/420/768/1100 与全屏态均零横向溢出）、轨道动画、瀑布发光条、以及 `prefers-reduced-motion: reduce` 静默回退。

- [ ] **Step 4: 构建并验证语法与既有测试零回归**

Run: `node scripts/build-client.mjs; node scripts/build-client.mjs --check; node tools/run-tests.mjs client`
Expected: `build-client --check` ✓；全部 `client-*` 套件 0 fail。

- [ ] **Step 5: 提交 T05（本 worktree）**

```powershell
git add src/client/70-stage/30-inspector.js src/client/70-stage/50-dock.js src/client/18-css-20-stage.js
git commit -m "feat(stage): add ChannelInspector, VitalHeader, CommandDock and stage optical CSS (T05)"
```

---

### Task 6 (T06): 「大肥鱼 · 记忆」只读页美学与交互升维

**Agent Team:** `Team Memory-Atlas`（Staff Data Visualization & Narrative Designer + Frontend Engineer）
**Depends on:** T01（Wave 1 并行，与 T02/T03/T04/T05 零文件冲突）

**Files:**
- Modify: `src/client/36-memory-page.js`
- Modify: `src/client/18-css-30-memory.js`

**Interfaces:**
- Consumes: `memoryView`, `api`, `clockOf`, `whenText`, `short`, `localToday`, `localMonth`, `spotlightProps`, `18-css-00-tokens.js`
- Produces: 增强后的 `MemoryPage`（100% 保持原 8 Tab 懒加载、空态、错误重试、`MemDrawer` 六级溯源与全部 `test/client-memory.mjs` 契约）
- **铁律核查清单（动手前必看）**：
  - 概览区 `modeChip` 保持精确 `className="fy-chip"` 且保留原生 `title={modeTip}`；`联想` Tab 保留 `title`；除 `影子模式` 与 `复习间隔` 两个 `.fy-chip` 外，其他 `.fy-chip` 不加 `title`；
  - `.fy-mp-item`、`.fy-mp-id`、`.fy-mp-tab` 保持精确类名与直接文本子节点；
  - 全文件（含任何新增 SVG `d` 属性）**严禁出现 `/L[1-8]/`**（路径直线一律写 `L 10 20` 带空格或小写 `l`）；
  - `18-css-30-memory.js` 保留 `client-memory.mjs:457-459` 断言的 3 条 `@media (max-width:640px){...}` 压缩格式规则。

- [ ] **Step 1: 升级 `src/client/36-memory-page.js` 可视化组件**

- 「话题」视图：在话题列表上方新增确定性径向 SVG **话题星云图（`MemTopicAtlas`）**（节点大小映射 `epCount`，悬停高亮该话题节点与关键词；**所有 SVG `d` 指令使用 `M x y L x y` 带空格格式**）。
- 「复习」视图：为每条记忆行内增加**艾宾浩斯记忆强度发光渐变进度条（`.fy-mp-strength-bar`）**（宽度 = `Math.round(strength * 100) + "%"`，低强度琥珀/珊瑚提醒、高强度生物青发光）。
- 「时间线 / 日故事 / 梦 / 闹钟」：增加平滑卡片层阶、指针高光与时间轴视觉脊线（保持原有 `.fy-mp-day`、`.fy-mp-item`、`.fy-mp-row` 结构）。
- 「溯源抽屉（`MemDrawer`）」：增加左侧垂直荧光脊线与层级指示节点，保持原有缩进类 `.fy-mp-trace-ep` / `.fy-mp-trace-story` / `.fy-mp-trace-topic` 与 ID 跳转按钮。

- [ ] **Step 2: 升级 `src/client/18-css-30-memory.js` 双主题光学样式**

采用与生命中枢一致的深海光学玻璃美学重塑 `.fy-mp*` 视觉层次、Tab 发光下划线、强度能量条、话题星云与毛玻璃抽屉；严格保留 3 条移动端压缩规则，360/420/768/1100 零溢出。

- [ ] **Step 3: 构建并运行 `client-memory.mjs` 与全部客户端测试**

Run: `node scripts/build-client.mjs; node scripts/build-client.mjs --check; node test/client-memory.mjs; node tools/run-tests.mjs client`
Expected: `client-memory.mjs` 与全部 `client-*` 套件 100% 通过（0 fail）。

- [ ] **Step 4: 提交 T06（本 worktree）**

```powershell
git add src/client/36-memory-page.js src/client/18-css-30-memory.js
git commit -m "feat(memory): elevate MemoryPage with topic atlas, strength bars and luminous trace drawer (T06)"
```

---

### Task 7 (T07): 设置页工作台总装与工作台交互测试

**Agent Team:** `Team Workbench-Assembly`（Principal IA Designer + QA Engineer）
**Depends on:** T02, T03（Wave 2 并行，在 T02/T03 合入主分支后创建 worktree）

**Files:**
- Modify: `src/client/50-pane-feiyu.js`
- Create: `test/client-workbench.mjs`

**Interfaces:**
- Consumes: `CommandPalette` / `filterCommands`（T02）、`WizardPanel({ openSeq })` 与各卡 `data-wb-group` / `data-bento`（T03）、`Tip`（T01）
- Produces:
  - 升级后的 `FeiyuSection`：
    - 根 `.fy-panel` 挂载 `data-wb-cat={wbCat}`（默认 `"all"`）；
    - Hero 抬头右侧新增精简 `Ctrl+K` 唤醒胶囊按钮 + `<Tip>` 侧栏入口指引（指向左栏「大肥鱼 · 生命中枢」）；
    - Hero 下方挂载黏性分类坞 `.fy-wb-nav`（`全部`、`通道 · 5`、`核心 · 4`、`自由与作息 · 3`，通过真实 `cx.raw`/`platforms` 计算异常红点微徽标，**零 `.fy-switch`**）；
    - `WizardPanel` 接入 `openSeq={wizardOpenSeq}`；
    - `.fy-panel` **最末尾**挂载 `CommandPalette`（注册全部设置卡跳转定位 + 展开向导 + 体检/刷新/演练真发/B站静默刷/抖音开始看/日报/复盘/试听动作；跳转卡时自动 `setWbCat("all")`、平滑滚动并添加短暂 `.fy-card-locate` 脉冲高亮）；
    - 绑定全局 `Ctrl+K / ⌘K` 监听（安全守卫 `window.addEventListener`）。

- [ ] **Step 1: 编写 `test/client-workbench.mjs` 失败测试**

覆盖以下断言（含 Review Focus #3）：
1. 初始渲染 `data-wb-cat === "all"`，分类坞 4 个胶囊齐备，总 `.fy-switch` 仍严格为 40 个，且零 `/memory/v2` 请求。
2. 点击分类胶囊切至 `"channels"` / `"core"` / `"freedom"` 时，仅改变 `data-wb-cat`，全部卡片保持挂载，**修改主人称呼草稿后切换分类再切回，未保存草稿内容完整保留**。
3. 点击 `Ctrl+K` 按钮打开命令舱 → 过滤 `"ESP32"` 仅返回匹配项 → 触发跳转命令后 `data-wb-cat` 自动恢复为 `"all"`。
4. 在命令舱触发「展开配置向导」命令后，`WizardPanel` 进入展开态。
5. 命令舱在缺 `window.addEventListener` 的测试环境中渲染与关闭不抛错。

- [ ] **Step 2: 运行测试确认初始失败**

Run: `node test/client-workbench.mjs`
Expected: FAIL（`FeiyuSection` 尚无分类坞与命令舱）

- [ ] **Step 3: 改造 `src/client/50-pane-feiyu.js` 完成工作台总装**

按上述接口实现分类坞、命令舱指令注册表、脉冲定位高亮与 `wizardOpenSeq` 联动（严守 `.fy-panel` 直接子序与尾部挂载 `CommandPalette` 规则）。

- [ ] **Step 4: 构建并运行 `client-workbench.mjs` 与既有全部 `client-*` 套件**

Run: `node scripts/build-client.mjs; node scripts/build-client.mjs --check; node test/client-workbench.mjs; node test/client-render.mjs; node test/client-smoke.mjs; node test/client-general.mjs; node test/client-qq-wechat.mjs; node test/client-bili-douyin.mjs`
Expected: 全部 PASS（0 fail）。

- [ ] **Step 5: 提交 T07（本 worktree；Coordinator 合并后追加登记 `client-workbench.mjs` 至 `tools/run-tests.mjs`）**

```powershell
git add src/client/50-pane-feiyu.js test/client-workbench.mjs
git commit -m "feat(settings): assemble Bento workbench nav and Ctrl+K CommandPalette (T07)"
```

---

### Task 8 (T08): 「大肥鱼 · 生命中枢」总装、三槽位注册与全场景测试

**Agent Team:** `Team Stage-Assembly`（Principal Design Systems Architect + Motion Engineer + QA Engineer）
**Depends on:** T02, T04, T05（Wave 2 并行，在 T02/T04/T05 合入主分支后创建 worktree）

**Files:**
- Create: `src/client/70-stage/60-stage-page.js`
- Modify: `src/client/60-pane-memory.js`
- Modify: `test/client-smoke.mjs`
- Create: `test/client-stage.mjs`

**Interfaces:**
- Consumes: `CommandPalette`（T02）、`useStageData` / `deriveStageModel` / `BioCoreCanvas` / `OrbitTopology` / `MemoryNebula`（T04）、`ChannelInspector` / `VitalHeader` / `CommandDock`（T05）、`useStyles`（T01）
- Produces:
  - `LivingStagePage` & `StageSection`（挂 `__test.LivingStagePage`、`__test.StageSection`）：
    - 整合顶部 `VitalHeader`、主舞台（`BioCoreCanvas` + `OrbitTopology`）、右侧/下方 `ChannelInspector` + `MemoryNebula`、底部悬浮 `CommandDock` 及尾部 `CommandPalette`；
    - 支持 `fullscreen` 窗口内全屏沉浸态（`.fy-stage-fullscreen`，`F` 键切换、`Esc` 退出，输入焦点在表单内时忽略 `F` 快捷键）；
    - 支持 `demoMode` 纯前端只读体验展示态：**当 `demoMode === true` 时拦截所有写动作（演练/真发、平台开关、推送形象包、自主活动、医生修复），弹出「演示态：不写入真实配置」轻提示并保证零 `POST` 网络调用**。
  - `src/client/60-pane-memory.js` 的 `apply(ctx)` 注册 3 个 `settings.section` 槽位：
    - `order: 459`, `id: "dsh-feiyu-stage"`, `label: () => "大肥鱼 · 生命中枢"`, 组件 `StageSection`
    - `order: 460`, `id: "dsh-feiyu"`, `label: () => "大肥鱼"`, 组件 `FeiyuSection`
    - `order: 461`, `id: "dsh-feiyu-memory"`, `label: () => "大肥鱼 · 记忆"`, 组件 `MemorySection`

- [ ] **Step 1: 编写 `test/client-stage.mjs` 失败测试并更新 `test/client-smoke.mjs` 三槽位断言**

`test/client-stage.mjs` 覆盖以下断言（含 Review Focus #1, #2, #4）：
1. 正常数据态渲染：生命核、五感轨道 5 节点、默认选中通道的 `ChannelInspector`、记忆星云、底部控制坞全部渲染且无错误。
2. 选中 ESP32 节点：渲染延迟瀑布（VAD/ASR/LLM/TTS）与最近对话气泡、显示可用形象包数并可触发 `POST /esp32/avatar/push`。
3. **演示态零写守卫**：切入 `demoMode === true` 后依次触发「真发」切换、平台热开关、推送形象包、开始看抖音——断言 `postCalls.length === 0` 且界面显示演示态轻提示与指示标识。
4. **全屏态切换**：点击全屏按钮给根节点附加 `.fy-stage-fullscreen`，再次点击或 `Esc` 移除。
5. **局部接口失败与冷启动降级**：`/memory/v2` 与 `/brain` 返回 500、`/doctor` 返回 `200 {ok:false, entries:[{severity:'blocker', ...}]}` 时整页不白屏、可展开医生快修并保留重试入口。
6. **无 Canvas / reduced-motion 回退**：`prefers-reduced-motion: reduce` 或无 `getContext` 时渲染 `.fy-biocore-svg` 回退核不抛错。
- 同步更新 `test/client-smoke.mjs`：断言 `registered.length === 3`、`stage (459) < settings (460) < memory (461)`，并对 `StageSection` 做一次首屏冒烟渲染。

- [ ] **Step 2: 运行测试确认初始失败**

Run: `node test/client-stage.mjs`
Expected: FAIL（`StageSection` 尚未实现）

- [ ] **Step 3: 实现 `src/client/70-stage/60-stage-page.js` 并更新 `src/client/60-pane-memory.js`**

实现 `LivingStagePage`、`StageSection` 及 `apply(ctx)` 三槽位注册；全屏与快捷键监听均加存在性守卫与卸载清理。

- [ ] **Step 4: 构建并运行 `client-stage.mjs`、`client-smoke.mjs` 与全部客户端测试**

Run: `node scripts/build-client.mjs; node scripts/build-client.mjs --check; node test/client-stage.mjs; node test/client-smoke.mjs; node test/client-render.mjs; node test/client-memory.mjs`
Expected: 全部 PASS（0 fail）。

- [ ] **Step 5: 提交 T08（本 worktree；Coordinator 合并后追加登记 `client-stage.mjs` 至 `tools/run-tests.mjs`）**

```powershell
git add src/client/70-stage/60-stage-page.js src/client/60-pane-memory.js test/client-smoke.mjs test/client-stage.mjs
git commit -m "feat(stage): assemble LivingStagePage and register 3 DSH settings sections (T08)"
```

---

### Task 9 (T09): 五设计师联合美学走查、`ui-shots` 三页双主题扩展与视口溢出门禁

**Agent Team:** `Design Review Council`（5 位高级 UI/UX 设计师角色联合走查 + 视觉 QA）
**Depends on:** T06, T07, T08（Wave 3 串行收口，在 Wave 2 全部合并至主分支且 `client.js` 已重建后运行）

**Files:**
- Modify: `test/ui-shots/fixtures.mjs`
- Modify: `test/ui-shots/render-html.mjs`
- Modify: `tools/run-tests.mjs`（核对 `client-motion.mjs`、`client-workbench.mjs`、`client-stage.mjs` 均已登记，零未登记套件）
- Update: `test/ui-shots/before/**`（重冻确定性 HTML 与桌面/窄屏视觉截图基线）
- Polish（按联合走查发现微调）: `src/client/18-css-*.js`

**Interfaces:**
- Consumes: 合并重建后的完整 `client.js`
- Produces:
  - `test/ui-shots/render-html.mjs` 支持 `--view stage|settings|memory`，桌面容器宽幅适配为 `stage: 1060px`、`settings/memory: 920px`
  - `test/ui-shots/fixtures.mjs` 新增 `/dsh-feiyu/api/brain` 与 `/dsh-feiyu/api/qq/qrcode` 确定性夹具

- [ ] **Step 1: 扩展 `test/ui-shots/fixtures.mjs` 与 `test/ui-shots/render-html.mjs`**

在 `fixtures.mjs` 补齐 `/dsh-feiyu/api/brain` 固定时间戳夹具；在 `render-html.mjs` 支持 `--view stage`（渲染 `dsh-feiyu-stage` 槽位）并调整 `.ui-shot-shell` 宽幅，确保 `missing` URL 列表为空。

- [ ] **Step 2: 生成三页 HTML 并执行 4 宽度横向溢出门禁（Review Focus #5）**

Run:
```powershell
node test/ui-shots/render-html.mjs --view stage --out stage
node test/ui-shots/render-html.mjs --view settings --out settings
node test/ui-shots/render-html.mjs --view memory --out memory
node test/ui-shots/shoot.mjs --html test/ui-shots/out/stage.html --measure
node test/ui-shots/shoot.mjs --html test/ui-shots/out/settings.html --measure
node test/ui-shots/shoot.mjs --html test/ui-shots/out/memory.html --measure
```
Expected: 3 个视图在 `360 / 420 / 768 / 1100` 共 12 个视口全部退出码 `0`（零横向溢出）。

- [ ] **Step 3: 生成浅色 + 深色双主题截图并执行五设计师联合视觉走查**

Run:
```powershell
node test/ui-shots/shoot.mjs --html test/ui-shots/out/stage.html --out test/ui-shots/out/stage-light.png --width 1100
node test/ui-shots/shoot.mjs --html test/ui-shots/out/stage.html --out test/ui-shots/out/stage-dark.png --width 1100 --theme dark
node test/ui-shots/shoot.mjs --html test/ui-shots/out/stage.html --out test/ui-shots/out/stage-narrow.png --width 420 --theme dark
node test/ui-shots/shoot.mjs --html test/ui-shots/out/settings.html --out test/ui-shots/out/settings-light.png --width 1100
node test/ui-shots/shoot.mjs --html test/ui-shots/out/settings.html --out test/ui-shots/out/settings-dark.png --width 1100 --theme dark
node test/ui-shots/shoot.mjs --html test/ui-shots/out/memory.html --out test/ui-shots/out/memory-dark.png --width 1100 --theme dark
```
- 逐张读图核查 5 位设计师验收标准：① 浅/深双主题对比度与光学通透度；② 零冗余文字噪音；③ Bento 对齐与视觉呼吸感；④ 轨道/星云/瀑布条清晰无重叠；⑤ 窄屏 420px 层次整齐。发现任何视觉瑕疵立即微调 `18-css-*.js` 并重跑 Step 2–3，直至全部达标。

- [ ] **Step 4: 重冻 `test/ui-shots/before/` 基线并提交 T09**

按更新后的终态重冻 `test/ui-shots/before/baseline.html`、`desktop.png`、`narrow.png`（及 `stage-baseline.html`），确保 `--compare` 逐字节一致。

```powershell
git add test/ui-shots/ src/client/ client.js tools/run-tests.mjs
git commit -m "test(ui-shots): extend stage view, pass 4-width measure and freeze new visual baseline (T09)"
```

---

### Task 10 (T10): 操作手册同步与最终全量回归验收

**Agent Team:** `QA Finisher`
**Depends on:** T09（Wave 3 终态门禁）

**Files:**
- Modify: `docs/frontend-manual.md`

**Interfaces:**
- Consumes: 终态代码与全部测试套件
- Produces: 与新三页完全对齐的 `docs/frontend-manual.md` 与最终验收基线报告

- [ ] **Step 1: 更新 `docs/frontend-manual.md`**

按正式、清晰、简洁的中文更新手册：
- 第 2 章「进入面板」更新为三个左栏入口（`大肥鱼 · 生命中枢`、`大肥鱼`、`大肥鱼 · 记忆`）；
- 新增章节说明「大肥鱼 · 生命中枢」的操作方式（生命核、五感轨道、ESP32 链路瀑布、记忆微星云、底部控制坞、`F`/`Esc` 窗口内全屏沉浸展开、以及只读「演示态」预览开关的边界）；
- 更新第 3.5 节设置页布局（黏性分类导航坞、桌面端双列分组卡片、`Ctrl+K` 快捷命令舱）；
- 更新第 6.6 节记忆页的新增可视化能力（话题星云、记忆强度条、溯源脊线）。

- [ ] **Step 2: 运行最终全量验收门禁**

Run:
```powershell
node scripts/build-client.mjs --check
node tools/run-tests.mjs
npm run test:e2e
node test/host-routes-test.mjs
```
Expected:
- `build-client.mjs --check` ✓
- `tools/run-tests.mjs`：**113 套 / 通过 108 / skip 5 / fail 0**（含未登记测试检测通过）
- `npm run test:e2e`：13/13 PASS
- `test/host-routes-test.mjs`：33 条宿主路由快照全部 PASS

- [ ] **Step 3: 最终提交 T10**

```powershell
git add docs/frontend-manual.md
git commit -m "docs(frontend): document Living Stage, Bento workbench and Memory Atlas (T10)"
```
