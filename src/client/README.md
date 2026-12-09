# src/client —— 设置面板源码

`client.js`（仓库根）是**生成物**，由 `scripts/build-client.mjs` 把本目录下的片段按
**文件名排序**拼接而成。改面板只改这里的片段，然后跑：

```bash
node scripts/build-client.mjs           # 重新生成 client.js
node scripts/build-client.mjs --check   # 只比对（提交前 / CI）
```

`npm run build:client` / `npm run check:client` 是同一件事的简写。

## 拼接规则

| 规则 | 说明 |
|---|---|
| 顺序 = 相对路径字典序 | 文件名编号就是顺序，**没有**共享索引文件；但顺序刻意保持原 `client.js` 的行序（见下） |
| 片段内不写模块体缩进 | 构建时统一补两个 tab；片段里的非空行从第 1 列开始 |
| `// @raw` 首行 | 该片段原样拼接、不再缩进（跨行模板字面量：CSS、文件头尾脚手架） |
| 片段之间插一个空行 | 片段末尾的空行会被剥掉 |
| 产物一律 LF | CSS 模板字面量的换行是字面量内容，产物不能随检出方式漂移；`--check` 两侧都先 CRLF→LF |
| 只允许声明 + `__test.X = X;` | 顶层出现别的可执行语句，构建直接失败（执行顺序取决于文件名排序，是改名地雷） |
| 顶层撞名直接失败 | 用 `vm.Script` 编译一遍，`Identifier 'API' has already been declared` 会原样抛出来 |

**为什么顺序还是原行序**：`test/client-general.mjs`、`test/client-bili-douyin.mjs` 按
`// ===== XxxCard =====` 标记在产物里切片，`test/esp32-settings-test.mjs` 按两 tab 缩进
切函数。重排不会改变行为，但会让这几套测试错位。T02 把接缝迁到 `__test` 之后，顺序就
只剩可读性意义；在那之前，加新文件请把编号插在语义相邻的位置，别把已有文件往后挤。

## 文件

| 文件 | 内容 |
|---|---|
| `00-shell.js` | `window.__ModuleLoader__.load` 头、`require("react")`、`__test` 注册表（`@raw`） |
| `10-api.js` | `/dsh-feiyu/api` 请求层与重试 |
| `15-utils.js` | 时间/深合并等纯工具 |
| `18-css-*.js` | CSS 模板字面量（`@raw`）：`00-tokens`、`05-command`、`10-settings`、`20-stage`、`30-memory`，`99-bundle` 聚合为 `CSS` |
| `20-primitives.js` | Field / NumberField / Toggle / Segmented / StatusDot / Tip / ChannelCard / DangerZone / FreeBrowse / useSave |
| `25-connections.js` | 连接中心（契约见 `docs/2026-11-12-connection-center-contract.md`） |
| `30-card-esp32.js` | 小智 ESP32 通道卡 + 云端 ASR/TTS 配置块 |
| `32-statusbar.js` | 顶部单行状态条 |
| `34-cards-general.js` | 主人 / 大脑 / 音色 / 角色设定 |
| `36-memory-page.js` | 「大肥鱼 · 记忆」页面装配（`MemoryPage`：三视角 HUD、快捷键、演示态） |
| `38-cards-qq-wechat.js` | QQ 卡 + 微信卡 |
| `40-cards-freedom.js` | 作息与「完全自由」总开关（DangerZone） |
| `42-cards-quota.js` | `QuotaRow` / `isZeroNum`（B站·抖音卡共用） |
| `44-card-douyin.js` | 抖音卡 |
| `46-card-bili.js` | B站卡 |
| `50-pane-feiyu.js` | 「大肥鱼」主面板装配 |
| `66-pane-experimental.js` | 实验功能（唱歌/RVC、自我升级、自由上网、人格进化；默认关闭、开启需确认） |
| `60-pane-memory.js` | 槽位注册 `apply()`：设置页 `settings.section`「大肥鱼」；会话页侧栏 `sidebar.panellist` + `main`：`feiyu-world`、`feiyu-memory` |
| `70-stage/*.js` | 「大肥鱼 · 世界」：`00-stage-data`（`useStageData`、SSE、演示态零写）、`10-biocore`（水面 Canvas 与水声合成）、`20-orbit`（水晶容器与五通道卫星）、`30-inspector`（通道抽屉、手账、表情衣橱）、`40-nebula`（左右信息翼）、`50-dock`（顶栏与控制坞）、`60-stage-page`（装配与快捷键） |
| `80-memory/*.js` | 「大肥鱼 · 记忆」：`00-memory-data`（演示星海、`useMemUniverse`）、`10-galaxy-physics`（纯物理，无 DOM）、`20-galaxy-canvas`（Canvas + SVG 降级）、`30-galaxy-inspector`、`40-chronicle-cinema`、`50-self-alarms` |
| `62-pane-wizard.js` | 配置向导 `WizardPanel`（四步流程、医生条目与修复、状态机） |
| `64-wizard/*.js` | 向导的分步片段：`00-platforms`（平台元数据与纯函数）、`10-step-platform`、`20-step-fields`、`30-step-test`、`40-step-enable`、`50-doctor` |
| `99-footer.js` | `exports.*` 与 `return module.exports`（`@raw`） |

## 测试怎么用

测试统一走 `client.js`（生成物）里的 `exports.__test`，不读源码文本。新增要暴露的东西：

1. 在**你自己**的片段末尾写 `__test.Foo = Foo;`（构建器认这一种顶层语句）；
2. 不要动 `00-shell.js` / `99-footer.js` —— 那是共享的脚手架。
