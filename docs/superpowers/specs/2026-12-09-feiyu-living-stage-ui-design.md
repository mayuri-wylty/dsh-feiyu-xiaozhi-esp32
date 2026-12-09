# 大肥鱼（dsh-feiyu）前端视觉与交互全面升维设计规格书

> 日期：2026-12-09
> 状态：待审阅（审阅通过后即按配套 DAG 执行计划开工）
> 范围：纯前端与静态验证体系（`src/client/**`、`client.js`、`test/client-*.mjs`、`test/ui-shots/**`、`tools/run-tests.mjs`、`docs/frontend-manual.md`）；**零后端路由新增或破坏性变更**。

---

## 1. 意图与目标（Intent & Why）

「大肥鱼（dsh-feiyu）」是一款运行于 DeepSeek Harness（DSH）桌面端的跨平台陪伴角色插件，具备统一的人格、情绪、饥饿度、生物钟作息、八层可溯源记忆，以及 B站、抖音、QQ、微信、小智 ESP32 实体语音终端五大感官通道。

现有前端在 T00–T12 阶段已完成功能模块化、首屏诊断清单、四步配置向导与文字去噪，但其视觉与交互仍停留在「扁平工具表单」形态：主设置页为 16 张卡片从上到下平铺的超长单列，记忆页为纯文本与标签堆叠，缺乏空间层次、生命感、实时状态联动与高质感动效。

本次升级旨在同步达成两项目标：

1. **极致好用（效率与秩序）**：将既有设置页重组为清晰的模块化工作台，让用户无需漫长滚动即可直达诊断、五通道、灵魂配置与安全实验区，并通过全局快捷指令舱实现秒级检索与操控；
2. **极致惊艳（视觉与动效标杆）**：新增「大肥鱼 · 生命中枢」作为插件的沉浸式主舞台，并同套视觉语言焕新「大肥鱼 · 记忆」，让用户打开即感受到「这是一个活着的赛博陪伴生命体」，同时支持窗口内一键全屏展开，成为兼具高频实用价值与顶级 UI/UX 展示效果的旗舰界面。

### 1.1 目标（Goals）

- 新增 DSH 设置左栏首个入口 **「大肥鱼 · 生命中枢」**（`id: "dsh-feiyu-stage"`, `order: 459`），提供动态深海生物光晕核、五感轨道拓扑、ESP32 实时链路延迟瀑布与对话流、交互式记忆微星云、悬浮触控控制坞、窗口内全屏沉浸展开及只读「体验展示」预览模式。
- 全面优化整理既有 **「大肥鱼」主设置页**（`id: "dsh-feiyu"`, `order: 460`）：引入黏性胶囊分类导航坞、桌面端非对称 Bento 网格布局、指针追踪光学高光边框、弹簧微交互控件与 `Ctrl+K / ⌘K` 全局命令舱。
- 同步焕新既有 **「大肥鱼 · 记忆」只读页**（`id: "dsh-feiyu-memory"`, `order: 461`）：升级为视觉统一的记忆图谱空间，引入话题径向/星云可视化、日故事胶片卡片流、艾宾浩斯强度发光条与荧光脉络溯源抽屉。
- 严格遵循 **「布局自解释 + 必要说明收进 Tooltip」** 原则：界面零冗长说明段落与冗余辅助标签，所有必要解释通过键盘可达（`aria-describedby` + `:hover` / `:focus-within`）的气泡提示呈现。
- 完整复用现有 33 条后端 API 契约与 110 套测试防线，且在 360px / 420px / 768px / 1100px 视口及全屏模式下均无横向溢出，完整适配 DSH 浅色与深色双主题。

### 1.2 非目标（Non-Goals）

- 不修改宿主后端路由列表（[lib/index.js](file:///d:/AgentCode/project/dsh-feiyu-xiaozhi-esp32/lib/index.js) 及 `lib/routes/*.js` 维持 33 条路由快照不变）。
- 不引入任何第三方前端运行期依赖（不引入 Framer Motion / Three.js / D3 / Tailwind / 外部 CDN 字体或图标库）。
- 不搭建独立于 DSH 之外的外部浏览器 Web 服务（避免触发宿主 `connection.requestRejection` 鉴权拦截）。
- 不改变既有配置读写、脱敏规则、修复重探验证（verify-by-reprobe）或安全二次确认语义。

### 1.3 反向目标（Anti-Goals：出现即判失败）

- **文字噪音回潮**：重新引入灰字解释段落、状态冗余词或 `.fy-hint` / `.fy-sw-desc` / `.fy-sub` / `.fy-grid` 类名。
- **华而不实 / 性能劣化**：高频重渲染导致输入框掉帧、未在隐藏/卸载时停止 `requestAnimationFrame`、或未尊重 `prefers-reduced-motion: reduce`。
- **破坏既有功能与测试基线**：破坏 `FeiyuSection` 的 40 开关分类结构、五通道卡顺序与 `id`、坏配置修复流程、保存失败草稿回滚、或密钥永不回显红线。
- **演示态污染真实数据**：在「体验展示」预览模式下向后端发起任何写请求，或未明确标识当前处于演示预览态导致用户误判真实连接状态。
- **单主题偏科**：仅在深色模式下好看、浅色模式下对比度不足或发光发脏（必须双主题均达到高对比度与通透质感）。

---

## 2. 硬性技术约束（Constraints）

| 维度 | 约束细则 | 来源依据 |
|---|---|---|
| 运行期注入 | 客户端工厂内**仅允许 `require("react")`**；构建产物保持根路径 `client.js` | `scripts/build-client.mjs`、`test/client-smoke.mjs` |
| React Hook 白名单 | 全量源码仅使用 `{ useState, useEffect, useCallback, useRef }` 与 `react.Fragment`（禁用 `useMemo`、`useLayoutEffect`、`createPortal`），确保与所有极简 React 测试桩兼容 | `test/client-smoke.mjs`、`test/client-render.mjs`、`test/client-memory.mjs` |
| 拼接构建规则 | `src/client/**` 按相对路径字典序拼接；非 `@raw` 片段顶层只允许声明语句与 `__test.X = X;`；产物统一 LF 换行；无顶层标识符重名 | `scripts/build-client.mjs` |
| 宿主槽位契约 | 仅注册 `settings.section` 槽位：顺序严格为 `459 (dsh-feiyu-stage) < 460 (dsh-feiyu) < 461 (dsh-feiyu-memory)` | `src/client/60-pane-memory.js`、已对齐选项 1 |
| 主题与无障碍 | 基于 `--dsw-alias-*` 宿主变量叠加自定义语义 Token；所有交互控件支持键盘 Tab 聚焦、`Enter`/`Space` 触发、`Esc` 收起、Tooltip 使用 `aria-describedby` 且隐藏态为 `display:none` | `src/client/18-css.js`、`docs/frontend-manual.md` |
| 既有设置页 DOM 契约 | `FeiyuSection` 根为 `.fy-panel`（自身直接作为 CSS Grid + `@container` 容器，**不得包裹额外行 `div`**），直接子序严格保留 `Pending < Wizard < StatusBar < (.fy-check) < 5 ChannelCards (fy-ch-bili, fy-ch-douyin, fy-qq, fy-wechat, fy-esp32) < 4 GeneralCards (主人, 大脑, 音色, 角色设定) < 完全自由 < 实验功能 < 作息`；`.fy-switch` 严格维持 **40 个**（26 具名含 `singOn` + 9 不限 + 5 卡头），禁止在导航/命令舱新增 `.fy-switch`；打开设置页时**不得预拉 `/memory/v2`** | `test/client-render.mjs`、`test/client-smoke.mjs` |
| 类名与字符串防冲突契约 | ① `FeiyuSection` 序列化树中禁止出现子串 `fy-hint`、`fy-sw-desc`、`fy-sub`、`fy-grid`（新类名统一用 `fy-bento-*` / `fy-wb-*` / `fy-stage-*`）；② `Toggle`、`Segmented`、`StatusDot`、`ChannelCard`、`.fy-mp-item`、`.fy-mp-id`、`MemoryPage` 概览 `.fy-chip` 保持既有精确类名与直接文本子节点（视觉升级通过既有类名样式、`data-*` 属性与 CSS `::before`/`::after` 实现）；③ `MemoryPage` 及 `MemDrawer` 内任意属性（含 SVG `d` 路径）禁止出现 `/L[1-8]/`（SVG 直线指令一律写 `L 12 12` 带空格或相对 `l`）；④ 保留 `client-memory.mjs` 与 `client-render.mjs` 断言的 4 条关键压缩 CSS 规则 | `test/client-render.mjs`、`test/client-memory.mjs`、`test/client-primitives.mjs` |
| 宿主环境防御 | `CommandPalette` 始终渲染在 `.fy-panel` 最末尾以维持扁平 `hookIndex` 稳定；所有 `window.addEventListener`、`window.matchMedia`、`requestAnimationFrame`、`document.visibilityState` 调用均做 `typeof ... === 'function'` 安全守卫 | `test/client-render.mjs`、`test/client-smoke.mjs` |
| 视口溢出闸门 | `test/ui-shots/shoot.mjs --measure` 在 `360 / 420 / 768 / 1100` 四个宽度对 `stage`、`settings`、`memory` 三个视图均满足 `scrollWidth <= viewportWidth` | `test/ui-shots/shoot.mjs` |
| 测试登记铁律 | 任意新增 `test/client-*.mjs` 必须同步登记至 `tools/run-tests.mjs` 的 `TESTS` 数组 | `tools/run-tests.mjs` 未登记检测 |

---

## 3. 备选方案与已拍板决策（Approaches）

### 3.1 新页面核心定位（已确认：方案 A）

- **方案 A（已选）——「大肥鱼 · 生命中枢（Living Stage）」**：以活体生命核、五感轨道拓扑、实时声光链路、轻量记忆脉动星云与触控控制坞为核心，兼顾高频日常操控与顶级视觉展示；同步将既有设置页重组为模块化工作台、焕新记忆页。
- **方案 B（弃选）——「神经记忆剧场」**：仅升维只读记忆可视化，缺少五通道控制与日常排障联动，实用频次偏低。
- **方案 C（弃选）——「硬件拟物声光工坊」**：强依赖 ESP32 实体开发板与本地语音服务，未接硬件时页面核心区域易常驻空态。

### 3.2 托管与页面关系（已确认：选项 1）

- **选项 1（已选）——三页协同 + 窗口内一键全屏沉浸展开**：在 DSH 设置左栏注册 `459 生命中枢`、`460 设置`、`461 记忆` 三个原生 `settings.section` 槽位；中枢内提供一键全视口展开（`position: fixed; inset: 0`，`F` 切换 / `Esc` 退出），彻底规避外部浏览器被宿主 `requestRejection` 鉴权拦截的问题。
- **选项 2（弃选）——双页整合**：合并记忆页需重写既有记忆槽位契约且单页状态过重。
- **选项 3（弃选）——主界面独立侧栏槽位**：仓库未验证非 `settings.section` 槽位，存在宿主版本耦合风险。

### 3.3 由设计团队代为拍板的默认视觉与工程决定（可按需调整）

> 以下决定在用户授权“直接出方案”后由我们按最高标准拟定，如你有不同偏好，开工前一句话即可调整：

1. **视觉美学方向**：采用 **「深海生物荧光 × 精密光学玻璃（Abyssal Bioluminescence × Optical Glass）」**——与“大肥鱼”角色意象天然契合。深色主题呈深海黑曜石玻璃 + 生物荧光青/电光靛蓝/珊瑚警示红；浅色主题呈晨雾瓷白光学玻璃 + 清澈海蓝/极细折射高光描边，确保双主题通透且克制。
2. **体验展示预览开关**：仅在「生命中枢」右上角提供一个紧凑的 **「演示态」切换按钮**（带 Tooltip 说明），默认关闭（展示 100% 真实后端数据）；开启后在纯前端内存注入丰满的模拟实时生命数据（活跃五通道、ESP32 语音对话波形、记忆星云），并亮起柔和的琥珀脉冲环标识，**绝不触发任何写接口**。
3. **CSS 模块化拆分策略**：将原单体 `src/client/18-css.js` 拆分为 5 个零冲突片段（`18-css-00-tokens.js`、`18-css-10-settings.js`、`18-css-20-stage.js`、`18-css-30-memory.js`、`18-css-99-bundle.js`），让多条 Agent Team 泳道可完全并行编写样式而不产生合并冲突。
4. **设置页分组而不拆树**：主设置页顶部新增黏性胶囊分类导航（`全部 / 通道 / 核心 / 自由`）与 `Ctrl+K` 命令舱，默认选中「全部」（`.fy-panel` 自身启用 `container-type: inline-size` 与 CSS Grid 非对称双列 Bento，**不引入任何外层行包裹 `div`**，DOM 顺序与视觉顺序及 Tab 顺序完全一致）；切换分类时通过根容器 `data-wb-cat` 属性配合各卡片上的 `data-wb-group` 标记显隐非目标卡片，**保持所有卡片始终挂载、草稿永不丢失、且 100% 满足既有 DOM 顺序与 40 开关测试契约**。
5. **既有测试演进策略**：除 `test/client-smoke.mjs` 需同步更新槽位注册数（2 → 3：`459 < 460 < 461`）并追加生命中枢冒烟验证外，其余既有客户端测试套件（`client-render.mjs`、`client-memory.mjs`、`client-primitives.mjs`、`client-general.mjs`、`client-qq-wechat.mjs`、`client-bili-douyin.mjs`、`esp32-settings-test.mjs`）**保持零降级原样通过**（所有视觉增强通过既有精确类名、`data-*` 属性、CSS 变量与伪元素承载，且保留 4 条测试断言的压缩 CSS 规则与 `MemoryPage` 原生 `title` 契约）。

---

## 4. 五位高级 UI/UX 设计师角色体系与设计规范

为落实「多种高级 UI/UX 设计师参与设计」，本规格书将整套体验拆解为五位专家角色的明确设计准则；在后续 Agent Teams 执行阶段，每条泳道均需对照对应设计师准则进行设计与验收。

### 角色 1：视觉总监 & 设计系统架构师（Principal Design Systems Architect）

- **色彩与景深系统（`18-css-00-tokens.js`）**：
  - 定义 3 层表面 Token：`--fy-bg-canvas`、`--fy-bg-glass`（含 `backdrop-filter: blur(14px) saturate(140%)`）、`--fy-bg-elevated`。
  - 定义语义状态色与光晕 Token：
    - 生命青（健康 / 在线）：`--fy-ok: #22c58b` / `--fy-ok-glow`
    - 生物蓝（主交互 / 聚焦）：`--fy-accent: #3b82f6` / `--fy-accent-cyan: #06b6d4`
    - 琥珀光（注意 / 演示态 / 演练）：`--fy-warn: #e5a024`
    - 珊瑚红（异常 / 真发 / 危险区）：`--fy-danger: #e54d4d`
  - **双主题自适应**：默认使用浅色高透瓷白光学体系；通过 `@media (prefers-color-scheme: dark)` 与宿主深色类选择器（`[data-theme="dark"]`, `.dark`）自动切换至深海黑曜石发光体系，同时保留 `--dsw-alias-*` 优先级兜底。
- **光学边框与指针高光（Pointer Spotlight）**：
  - 所有核心卡片支持轻量指针坐标追踪（`--mx`, `--my` 通过 `onPointerMove` 节流写入卡片自身 CSS 变量，不触发 React 重渲染），在卡片边沿与顶面形成 220px 半径的极微光学折射高光。
- **排印与信息密度**：
  - 所有数字、耗时（ms）、计数、时间戳强制 `font-variant-numeric: tabular-nums`。
  - 严格执行 **零冗余说明原则**：禁止大段灰字说明，图标/状态点/色带/空间位置本身即语义；必要边界说明一律收进 `<Tip>` 可聚焦气泡。

### 角色 2：动效与物理交互设计师（Staff Motion & Micro-Interaction Designer）

- **统一物理缓动与节奏 Token**：
  - `--fy-ease-spring: cubic-bezier(0.34, 1.56, 0.64, 1)`（开关拨动、胶囊切换、微弹反馈）
  - `--fy-ease-expo: cubic-bezier(0.16, 1, 0.3, 1)`（抽屉展开、全屏展开、轨道切换）
  - `--fy-ease-snappy: cubic-bezier(0.2, 0, 0, 1)`（悬浮高光、按压回弹）
- **核心 60fps 动态生命核（`BioCoreCanvas`）**：
  - 基于原生 HTML5 `<canvas>`（高 DPI `devicePixelRatio` 适配），绘制多层有机流体光晕（3 个相干 Lissajous 能量叶 + 28 枚深海发光浮游微粒 + 情绪呼吸脉冲环）。
  - **真实数据驱动物理参数**：
    - `mood.value`（0–100）决定光晕主色相（低沉深靛 → 舒展海青 → 雀跃霓虹青蓝）与浮游速度；
    - `mood.hunger`（0–100）决定呼吸周期频率与核心微颤幅度；
    - `scheduler.ok` 控制外层生物钟刻度环的平滑扫掠；
    - `dryRun` 为演练时外环为虚线光流，切换「真发」时亮起细锐珊瑚脉冲边缘；
    - 指针悬停时产生引力微偏与涟漪扩散，点击生命核触发一圈能量波纹与情绪回应微脉冲。
  - **性能与无障碍守护**：页面不可见（`document.visibilityState === 'hidden'`）或组件卸载时立即取消 `requestAnimationFrame`；在 `prefers-reduced-motion: reduce` 或 SSR/无 Canvas 环境下优雅回退为静态/低频高精度 SVG 矢量光晕核。
- **微交互编排**：
  - 页面与分组切入采用交错入场（Stagger 35ms/卡，总时长 ≤ 320ms）。
  - `Toggle` 开关具备弹性压扁拉伸（squish-stretch）与开启态微发光；`Segmented` 具备平滑滑动指示底块；保存成功时的 `.fy-flash` 升级为绿青光环扩散。

### 角色 3：信息架构与工作流设计师（Principal IA & Productivity UX Designer）

- **主设置页模块化工作台重构（`FeiyuSection`）**：
  - **顶部双层黏性指挥栏**：
    - 第一层：精炼 Hero 抬头（呼吸微光徽标 + 「大肥鱼 · 私享版」+ 快捷 `Ctrl+K` 唤醒胶囊按钮 + 侧栏入口提示 Tooltip，注明可从左侧「大肥鱼 · 生命中枢」进入沉浸舞台——因宿主 `slots` 不提供跨槽位编程跳转 API，不伪造失效跳转按钮）。
    - 第二层：黏性**工作台分类坞（`.fy-wb-nav`）**：`全部`、`通道 · 5`、`核心 · 4`、`自由与作息 · 3` 四个胶囊标签，带滑动高亮指示与异常红点徽章；切换时原地通过根容器 `data-wb-cat` 过滤展示，表单草稿零丢失。
  - **桌面端非对称 Bento 网格（`@container fy-panel (min-width: 760px)`，`.fy-panel` 自身为双列 Grid）**：
    - 全宽通栏（`grid-column: 1 / -1`）：Hero、分类坞、待处理脉冲面板、配置向导、状态条、`.fy-check`、`.fy-notice`、小智 ESP32 通道卡、音色卡、角色设定卡、作息卡；
    - 语义成对双列并排（严格保持既有 DOM 顺序，Tab 顺序与视觉顺序 100% 一致）：**B站 + 抖音**（内容双平台）、**QQ + 微信**（即时通讯双平台）、**主人 + 大脑（LLM）**（身份与核心引擎）、**完全自由 + 实验功能**（高风险双安全区）；
    - 双列卡内输入框采用自适应弹性宽度（`flex: 1 1 130px; min-width: 0; max-width: 100%`），确保 760px 容器及 360px/420px 窄屏单列下均零挤压、零横向溢出。
  - **全局 `Ctrl+K / ⌘K` 瞬时命令舱（`CommandPalette`，按宿主视图注册命令表）**：
    - **在设置页内**：模糊搜索任意已挂载通道/设置卡并自动切回「全部」+ 平滑滚动 + 脉冲定位框高亮；通过 `wizardOpenSeq` 受控计数 prop 展开 `WizardPanel`；一键执行「体检 / 刷新 / 切换演练真发 / B站静默刷 / 抖音开始看 / 生成日报 / 写复盘 / 音色试听」。
    - **在生命中枢内**：模糊搜索并选中 5 通道进入 `ChannelInspector`、切换全屏沉浸（`F`）或演示预览态、快速展开医生快修抽屉，以及执行上述同类实时动作（不列出未挂载的设置项，避免跨槽位空操作）。
    - 支持 `↑ / ↓` 键盘导航、`Enter` 执行、`Esc` 关闭；在 `FeiyuSection` 中固定渲染于 `.fy-panel` 最末尾以保证测试扁平 `hookIndex` 稳定。
  - **待处理清单 & 配置向导视觉精炼**：
    - 无待处理项时折叠为一行克制的翠绿「一切正常」呼吸脉冲条；有阻断/注意项时以左侧发光语义色条与紧凑修复按钮呈现。
    - 配置向导升级为可视化 4 步进度轨道（带连线完成光效与平台卡片选中微浮起）。

### 角色 4：数据可视化与叙事体验设计师（Staff Data Visualization & Narrative Designer）

- **生命中枢 · 五感轨道拓扑（`OrbitTopology`）**：
  - 采用精准几何 SVG + 绝对定位交互节点，将 **B站、抖音、QQ、微信、小智 ESP32** 环绕布置在生命核轨道上（宽屏为环形辐射拓扑，窄屏自动流式折算为优雅弧形节点坞，绝不溢出）。
  - 每条连接线携带流动能量点（CSS `stroke-dashoffset` 动画）：在线常青流光、异常红色快闪、休眠虚线静默、演练态琥珀虚流。
  - 点击任意通道节点，右侧/下方 **焦点检视舱（`ChannelInspector`）** 通过平滑展开动效呈现该通道的专属实时操控：
    - 平台热开关（直连 `POST /platforms`）+ 真实登录态与一键操作（B站重测、抖音开始看/扫码、QQ 二维码预览与重启、微信重启、ESP32 自检、可用形象包计数与一键推送 `POST /esp32/avatar/push`）；
    - 选中 ESP32 时直接显示**实时语音链路耗时瀑布（VAD → ASR → LLM 首字 → TTS 首帧）分段发光条**与最新语音对话气泡流。
- **生命中枢 · 记忆脉动微星云（`MemoryNebula`）**：
  - 拉取 `/api/memory/v2?view=overview`、`/api/memory/v2?view=topics` 与 `/api/brain`，绘制轻量化交互星云（SVG 节点 + 力平衡预排布连线，节点半径映射情景数 `epCount`，悬停亮起关键词 Tooltip 与相关连线高亮，展示今日记忆、待复习、待办闹钟与脑运行模式）。
- **记忆页（`MemoryPage`）同套美学升维**：
  - 完整保留 8 个只读 Tab（时间线 / 日故事 / 月记 / 话题 / 联想 / 复习 / 梦 / 闹钟）与全部懒加载、空态、错误重试契约；
  - 视觉与交互全面重做：
    - 顶部概览升级为玻璃态指标胶囊矩阵（模式脉冲灯 + 核心计数）；
    - 「话题」与「联想」视图新增**可点击/悬停高亮的矢量星云与发光树连线**（同时保留完整结构文本以保证可读性与测试兼容）；
    - 「复习」视图为每条记忆绘制**艾宾浩斯记忆强度发光渐变能量条**与到期脉动标识；
    - 「溯源抽屉（`MemDrawer`）」升级为毛玻璃侧滑舱，用垂直荧光脊线串联「原文 → 情景 → 故事 → 话题 / 事实 / 闹钟」六级溯源节点，支持点击任意 ID 沿光线跳转。

### 角色 5：工业触感与硬件联动设计师（Senior Tactile & Hardware HMI Designer）

- **生命中枢 · 底部悬浮触控控制坞（`CommandDock`）**：
  - 精密微机械风格玻璃浮条，按左/中/右三段自然分工（零多余文字说明，动作即意图）：
    - **左侧安全域**：物理阻尼感「演练｜真发」双态安全拨闸（切「真发」时呈现受控珊瑚红警示光晕）+ 一键「体检」扫描按钮（执行中触发环形雷达波纹）；
    - **中部快捷行动域**：高频一键动作胶囊（`刷 B站`、`看抖音`、`今日日报`、`写复盘`、`试听音色`、`Ctrl+K`）；
    - **右侧视角域**：刷新按钮、`演示态` 预览开关、以及 **窗口内一键全屏沉浸展开（`F` / `Esc`）** 按钮。
- **生命中枢顶部迷你脉搏条（`VitalHeader`）**：
  - 紧凑呈现：生命态一句话情绪象限徽标（无需写“情绪值”三字标签，用波形图标 + 数值 + 悬停 Tooltip 自解释）、饥饿度微弧进度、今日评论/分享能量点、以及医生阻断项红点快显（点击原地展开快速一键修复抽屉）。

---

## 5. 模块架构与文件布局（无冲突并行边界）

### 5.1 CSS 拆分结构（替换单体 `src/client/18-css.js`）

| 文件 | 性质 | 负责范围 |
|---|---|---|
| `src/client/18-css-00-tokens.js` | `@raw` | 全局双主题 Token、弹簧缓动、关键帧库、光学卡片/指针高光、Tooltip、基础原子控件样式 |
| `src/client/18-css-05-command.js` | `@raw` | 全局 `Ctrl+K / ⌘K` 瞬时命令舱遮罩、模糊检索列表与快捷键徽章样式 |
| `src/client/18-css-10-settings.js` | `@raw` | 设置页 Bento 网格、黏性分类导航坞、状态条、待处理脉冲、四步向导、通道卡与危险区样式 |
| `src/client/18-css-20-stage.js` | `@raw` | 生命中枢全画布布局、生物光晕核、五感轨道拓扑、焦点检视舱、延迟瀑布条、微星云、悬浮控制坞、全屏沉浸态 |
| `src/client/18-css-30-memory.js` | `@raw` | 记忆页指标胶囊、胶片日故事流、话题星云与发光树、艾宾浩斯强度能量条、荧光脊线溯源抽屉 |
| `src/client/18-css-99-bundle.js` | 普通片段 | **仅**拼装 `const CSS = CSS_TOKENS + "\n" + CSS_COMMAND + "\n" + CSS_SETTINGS + "\n" + CSS_MEMORY + "\n" + CSS_STAGE;`（`useStyles()` 唯一归属保持在 `20-primitives.js`，杜绝重复定义） |

> 说明：删除旧 `src/client/18-css.js`，所有样式集中由 `18-css-99-bundle.js` 聚合后由 `20-primitives.js` 的 `useStyles()` 一次性注入 `<style id="dsh-feiyu/client">`，保持单一 `<style>` 标签契约不变（兼容 `test/client-memory.mjs` 与 `test/client-render.mjs` 对 `styleTags[0].textContent` 的断言）。

### 5.2 新增组件与改造目录结构

```text
src/client/
├── 00-shell.js                  # 保持不动（仅 require("react")，4 个 hooks）
├── 10-api.js                    # 保持不动
├── 15-utils.js                  # 保持不动（或补充纯函数 clamp / spotlightProps）
├── 18-css-00-tokens.js          # [新建] 设计系统 Token + 动效关键帧 + 原子样式
├── 18-css-05-command.js         # [新建] 全局命令舱样式（独立分片，零冲突）
├── 18-css-10-settings.js        # [新建] 设置工作台 & 卡片样式
├── 18-css-20-stage.js           # [新建] 生命中枢专属样式（含全屏沉浸态）
├── 18-css-30-memory.js          # [新建] 记忆图谱页专属样式
├── 18-css-99-bundle.js          # [新建] 仅聚合 const CSS（useStyles 留在 20-primitives.js）
├── 19-motion.js                 # [新建] 指针高光 spotlightProps、reducedMotion 守卫、纯数学物理插值工具
├── 20-primitives.js             # [增强] Card 支持 data-wb-group / data-bento 属性与指针高光；阻尼 Toggle / Segmented / StatusDot / Tip（保持精确类名与单一 useStyles）
├── 22-command-palette.js        # [新建] 全局 Ctrl+K / ⌘K 瞬时命令舱组件（设置页与生命中枢按注册表共用）
├── 30-card-esp32.js             # [微调] 透传 data-wb-group="channels" data-bento="full"
├── 32-statusbar.js              # [增强] 光学胶囊状态条 + 快捷交互微动效（保持 5 点 + 演练|真发 + 体检 + 生物钟文案契约）
├── 34-cards-general.js          # [微调] 为主人/大脑/音色/角色设定卡片补充 data-wb-group="core" 与 data-bento 标记
├── 36-memory-page.js            # [升维] 话题星云可视化（SVG 路径遵守 L 后加空格规则）、艾宾浩斯发光条、荧光脊线溯源抽屉
├── 36-pending.js                # [增强] 诊断脉冲条与无待处理态精简呼吸条（标注 data-wb-group="always"）
├── 38-cards-qq-wechat.js        # [微调] 为 QQ/微信通道卡补充 data-wb-group="channels" data-bento="half"
├── 40-cards-freedom.js          # [微调] 为完全自由/作息卡片补充 data-wb-group="freedom" 与 data-bento 标记
├── 44-card-douyin.js            # [微调] 为抖音卡补充 data-wb-group="channels" data-bento="half"
├── 46-card-bili.js              # [微调] 为 B站卡补充 data-wb-group="channels" data-bento="half"
├── 50-pane-feiyu.js             # [重构] 黏性分类坞 + Bento 容器 + wizardOpenSeq 联动 + 尾部挂 CommandPalette（保持直接子序与 40 开关契约）
├── 60-pane-memory.js            # [更新] 注册 3 个槽位：459 生命中枢 / 460 大肥鱼 / 461 大肥鱼 · 记忆
├── 62-pane-wizard.js            # [增强] 支持外部 openSeq 受控展开 + 视觉升级四步进度轨道
├── 66-pane-experimental.js      # [微调] 为实验功能卡补充 data-wb-group="freedom" data-bento="half"
├── 70-stage/                    # [新建] 「大肥鱼 · 生命中枢」全部子模块
│   ├── 00-stage-data.js         # 聚合拉取 + 演示模式纯内存夹具 + 派生指标纯函数
│   ├── 10-biocore.js            # 60fps Canvas 流体生命核（带 SVG 降级与磁吸交互）
│   ├── 20-orbit.js              # 五感轨道拓扑 + 流动能量弧
│   ├── 30-inspector.js          # 焦点通道检视舱 + ESP32 延迟瀑布与对话流 + 医生快修
│   ├── 40-nebula.js             # 轻量记忆脉动星云（SVG 交互节点 + 关联高亮）
│   ├── 50-dock.js               # 顶部 VitalHeader + 底部悬浮触控控制坞 + 全屏/演示切换
│   └── 60-stage-page.js         # LivingStagePage 总装 + StageSection 入口
└── 99-footer.js                 # 保持不动
```

### 5.3 状态与数据流边界

1. **生命中枢的数据拉取策略**：
   - 仅当用户进入「大肥鱼 · 生命中枢」槽位时挂载拉取：并发软读 `/config`（`allowNotOk: true`）、`/status`、`/services`、`/connections`、`/doctor`（`allowNotOk: true`）、`/esp32/status`、`/esp32/avatar`、`/memory/v2?view=overview`、`/memory/v2?view=topics&limit=50`、`/brain`（查询参数与 `test/ui-shots/fixtures.mjs` 精确对齐）。
   - 条件按需拉取：ESP32 有在线设备时拉取 `/esp32/log?device=<id>&limit=20`；QQ 连接响应存在未登录二维码（`qq.qr.exists`）时展示 `/dsh-feiyu/api/qq/qrcode` 预览。单项接口失败独立降级，绝不白屏。
   - **演示模式（`demoMode`）隔离铁律**：`demoMode === true` 时渲染层读取 `STAGE_DEMO_SNAPSHOT`（纯内存常量），所有写按钮在演示模式下仅触发本地动效预览并弹出轻提示「演示态：不写入真实配置」，绝不调用 `POST /api/*`。
2. **设置页绝不预拉记忆**：`FeiyuSection` 保持原铁律，绝不请求 `/memory/v2` 或 `/brain`（满足 `test/client-render.mjs:207` 断言）。
3. **测试注册表暴露规范**：所有新增纯函数与核心组件在各自片段末尾通过 `__test.X = X;` 暴露，供单元测试直接驱动，禁止任何文件修改 `00-shell.js` 或 `99-footer.js`。

---

## 6. 质量与验证标准（Acceptance & Verification）

1. **构建一致性**：`node scripts/build-client.mjs --check` 零漂移通过，无顶层语句违规与变量重名。
2. **全量测试 0 失败**：`node tools/run-tests.mjs` 全部既有 110 套 + 新增 3 套（`client-stage.mjs`、`client-workbench.mjs`、`client-motion.mjs`）全部通过，且无未登记测试文件。
3. **无溢出视口检查**：`test/ui-shots/render-html.mjs` 扩展支持 `--view stage|settings|memory`，同步在 `fixtures.mjs` 补齐 `/dsh-feiyu/api/brain` 夹具并将桌面容器宽度扩展至适配 Bento 与全画布中枢的合理宽幅（`settings/memory` `920px`，`stage` `1060px`）；对三个视图分别在 `360 / 420 / 768 / 1100` 四个宽度执行 `shoot.mjs --measure` 全部退出码 0。
4. **双主题视觉截图复核**：通过无头 Edge 生成 `stage / settings / memory` 三页在浅色与深色两套主题下的桌面端（1100px）与窄屏（420px）截图并重冻 `test/ui-shots/before/` 基线。
5. **手册同步**：更新 [docs/frontend-manual.md](file:///d:/AgentCode/project/dsh-feiyu-xiaozhi-esp32/docs/frontend-manual.md)，补全「大肥鱼 · 生命中枢」、设置页工作台分类与 `Ctrl+K` 命令舱、全屏展开与演示预览模式的操作说明。

---

## 7. 留给执行工程师（Builder）的自由度

- Canvas 生命核粒子数量、贝塞尔波形系数、微星云径向布局算法的具体数学常数可按视觉美感与 60fps 帧率实测微调；
- 卡片 Bento 网格的具体列宽比例与响应式断点微调（在满足 360/420/768/1100 零溢出前提下）由执行端把控；
- 快捷命令舱内的命令排序与模糊匹配权重可按直觉优化，但须覆盖规格书列出的全部核心入口与动作。
