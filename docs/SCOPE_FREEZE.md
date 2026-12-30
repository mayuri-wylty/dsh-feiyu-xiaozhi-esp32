# dsh-feiyu 范围冻结契约（V5 · Scope Freeze）

> **生效日期**：2026-12-30  
> **适用基线**：V5 架构治本终态（`core/` 归位 · `runtime/` 清除 · `connectors/` 剥离）

---

## 三层演进冻结矩阵

### Tier 1 —— 核心生命体（允许持续迭代）
- `core/brain/`：八层记忆、巩固、意图、梦境、社交决策内核（`qq-decision.mjs`、`douyin-decision.mjs`）
- `core/lib/`：统一配置、人格装配、情绪、LLM 双协议直连、记忆索引、护栏
- `core/infra/`：SQLite 状态库（`state-db.js` v2）、吞错黑匣子（`swallow.js`）、`outbox.js`、`config-store.js`
- `src/client/stage/`：主舞台与前端交互体验（`StagePage.jsx <= 250L`，`client.js < 450 KiB`）
- `lib/esp32/`：硬件语音与触觉共生网关

**允许改动**：核心人格/记忆体验升级、性能优化、安全加固、可观测性改进。  
**禁止改动**：严禁向 `core/` 引入任何单一平台的特判分支、RPA 选择器或直接 import `lib/` / `tools/` / `connectors/`。

### Tier 2 —— 可插拔外部渠道（冻结玩法）
- `connectors/wechat/`：微信 4.x UI 自动化适配器 + Local Connector Protocol 客户端
- `connectors/douyin/`：抖音 RPA 执行器（`rpa_actions.py`）+ 纯协议 `worker.py`
- `connectors/qq/`：NapCat OneBot v11 ↔ Local Connector Protocol 薄翻译器（`index.mjs <= 350L`）

**冻结规则**：
- **仅允许**修复平台协议/页面选择器失效与稳定性缺陷。
- **严禁**新增平台专属业务玩法、严禁绕过 `outbox_items`（`status='approved'`）私自外发、严禁直接 import `core/` / `lib/` / `tools/`。
- 所有渠道统一通过 `manifest.json` + Local Connector Protocol 4 端点（`inbound` / `outbox` / `outbox/ack` / `heartbeat`）接入宿主。

### Tier 3 —— 遗产与仓库卫生（只减不增）
- 严禁将大体积快照、二进制包、本地 venv、浏览器目录或临时 HTML/PNG 产物提交至 Git（如 `deps/`、`Microsoft/`、`test/ui-shots/out/`、`firmware/xiaozhi-esp32/`）。
- `git ls-files` 硬上限 `< 600`。
- `runtime/` 已物理删除，禁止重新引入纯透传门面层。
- `package.json` `dependencies` 保持仅 `opusscript`、`ws`，禁止新增生产依赖。

---

## 自动化守护门禁

所有冻结规则由 `scripts/arch-lint.mjs`（V5 6 项硬门禁）在每次 `test:fast` 与提交前自动校验，任何反弹将直接阻断退出码。
