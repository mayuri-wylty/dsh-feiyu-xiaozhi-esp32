# 大肥鱼（dsh-feiyu-xiaozhi-esp32）V2 全链路契约与协议冻结规范（M0）

> 状态：**FROZEN**（Wave 0 / M0 产出品，作为 Wave 1–4 全部后端、前端、固件与测试节点的唯一接口准绳）。

## 1. 外发总闸三态与 Staging Outbox

### 1.1 `guard.mode` 配置模型与向后兼容规则

在 `feiyu.config.json` 的 `guard` 区段新增三态总闸字段：

```json
{
  "guard": {
    "mode": "dryRun",
    "dryRun": true,
    "minGapSec": 25,
    "dupThreshold": 0.6,
    "banned": ["作为AI", "语言模型", "无法协助", "作为一个"]
  }
}
```

合法枚举值：`guard.mode ∈ { "dryRun", "staging", "live" }`。

**保守归一化规则（`normalizeGuardMode(cfg)`）**：
1. 若 `guard.mode` 为合法值且与旧 `guard.dryRun` 不冲突，直接采用 `guard.mode`。
2. 冲突保护（工程红线 #2）：若 `guard.mode === "live"` 且同时显式存在 `guard.dryRun === true`，判定为冲突，保守降级为 `"staging"`（严禁静默降级为 `"live"`）。
3. 若缺少 `guard.mode`：
   - 若旧 `guard.dryRun === false`，兼容映射为 `"live"`；
   - 其余情况（`dryRun === true`、未配置或配置损坏）一律回落为 `"dryRun"`。
4. 写入同步：通过设置页、预设引擎或 Config Diff 修改 `guard.mode` 时，同步维护 `guard.dryRun = (mode === "dryRun")`，保证旧 CLI 与脚本只读 `guard.dryRun` 时行为一致。

### 1.2 Staging Outbox 持久化格式

- 存储路径：`dataPath('outbox', 'queue.jsonl')`（默认 `~/.feiyu-ai/outbox/queue.jsonl`，测试期自动随 `FEIYU_DATA_DIR` 隔离）。
- 负反馈记录：`dataPath('outbox', 'rejections.jsonl')`（记录驳回原因与特征指纹，避免同类草稿重复入队）。
- 队列条目 Schema：

```json
{
  "id": "obx_<timestamp36>_<rand>",
  "createdAt": 1798105000000,
  "platform": "qq | wechat | bilibili | douyin | esp32",
  "targetId": "qq:123456",
  "targetLabel": "主人 (QQ)",
  "triggerSummary": "看到一条 B 站美食视频想分享",
  "draftText": "主人快看这条白饭测评！",
  "editedText": null,
  "status": "pending | approved | rejected | expired | sent",
  "expiresAt": 1798191400000,
  "recallTraceId": "trc_...",
  "rejectReason": "",
  "sentAt": null
}
```

- 默认 TTL：24 小时（可通过 `guard.outboxTtlMs` 配置）；读取或批量清理时自动将 `status === "pending" && now >= expiresAt` 标记为 `"expired"`。
- 幂等性：`approve` 仅允许从 `"pending"` 跃迁，已 `"sent"` / `"approved"` 的条目再次审批直接返回 `{ ok: true, idempotent: true, item }`，绝不重复外发。

### 1.3 Outbox HTTP API（Loopback 独占）

| 路径 | 方法 | 请求参数 | 响应结构 |
| :--- | :--- | :--- | :--- |
| `/dsh-feiyu/api/outbox` | `GET` | `?status=pending\|all&platform=...&limit=50` | `{ ok: true, mode, pendingCount, items: [...] }` |
| `/dsh-feiyu/api/outbox` | `POST` | `{ platform, targetId, targetLabel?, triggerSummary?, draftText, recallTraceId?, ttlMs? }` | `{ ok: true, item, pendingCount }` |
| `/dsh-feiyu/api/outbox/approve` | `POST` | `{ id, editedText? }` | `{ ok: true, item, delivered, idempotent?, pendingCount }` |
| `/dsh-feiyu/api/outbox/reject` | `POST` | `{ id, reason? }` | `{ ok: true, item, pendingCount }` |
| `/dsh-feiyu/api/outbox/batch` | `POST` | `{ action: "reject"\|"expire"\|"clear", ids?, platform?, reason? }` | `{ ok: true, affected, pendingCount }` |

---

## 2. 情景预设与 Config Diff 审批

### 2.1 四套内置情景预设（`lib/presets.js`）

| Preset ID | 名称 | 核心配置补丁 |
| :--- | :--- | :--- |
| `focus` | 专注免打扰 | `guard.mode="staging"`, `guard.dryRun=false`, `freedom.enabled=false`, `freedom.wakeEveryMin=180`, `diary.push=false` |
| `late_night` | 深夜树洞 | `guard.mode="staging"`, `guard.dryRun=false`, `night.windows=[{start:"22:00",end:"03:00",wakes:2}]`, `voice.volume=0.45`, `share.enabled=false` |
| `high_energy` | 高能冲浪 | `guard.mode="staging"`, `guard.dryRun=false`, `freedom.enabled=true`, `freedom.wakeEveryMin=45`, `quota.shareDaily=6`, `share.enabled=true` |
| `social_proxy` | 社恐代回 | `guard.mode="staging"`, `guard.dryRun=false`, `qq.replyStyle="brief-polite"`, `wechat.replyStyle="brief-polite"`, `share.enabled=false` |

- 用户自定义预设落盘：`dataPath('presets', 'custom.json')`。
- 回滚快照落盘：`dataPath('presets', 'snapshots.json')`（保留最近 20 次切换前的脱敏安全全量配置快照；写盘一律经 `lib/config-store.js` 的 `store.update()` 执行）。

### 2.2 结构化 Config Diff 格式

```json
{
  "path": "guard.mode",
  "before": "dryRun",
  "after": "live",
  "risk": "high",
  "reason": "将外发总闸切换为实发模式（live），消息将直接发出"
}
```

风险等级规则：
- `high`：`guard.mode` 切至 `"live"`、`guard.dryRun` 从 `true` 切至 `false`、`web.selfUpgrade` 切至 `true`、`freedom.enabled` 切至 `true`。
- `medium`：平台开关变更（`platforms.*`）、`quota.*` 放宽、`night.windows` 变更。
- `low`：其余参数微调。

### 2.3 Presets & Config Diff HTTP API（Loopback 独占）

| 路径 | 方法 | 请求参数 | 响应结构 |
| :--- | :--- | :--- | :--- |
| `/dsh-feiyu/api/presets` | `GET` | 无 | `{ ok: true, activeId, presets: [...], snapshots: [...] }` |
| `/dsh-feiyu/api/presets` | `POST` | `{ id, name, description?, patch }` | `{ ok: true, preset }` |
| `/dsh-feiyu/api/presets/preview` | `POST` | `{ id?, patch? }` | `{ ok: true, preset?, diff: [...], highRiskCount }` |
| `/dsh-feiyu/api/presets/apply` | `POST` | `{ id }` 或 `{ action: "rollback", snapshotId }` | `{ ok: true, snapshotId, appliedId?, diff }` |
| `/dsh-feiyu/api/config/diff/apply` | `POST` | `{ patch, previewOnly?: boolean }` | `{ ok: true, diff, highRiskCount, applied, snapshotId? }` |

---

## 3. ChannelAdapter 标准 SDK 与去硬编码

### 3.1 `VOICE_MODELS_DIR` 解析优先级

彻底移除 `lib/routes/settings.js` 中的 `D:/AI_Code/小智机器人/GPT-SoVITS/models` 硬编码，统一通过 `resolveVoiceModelsDir(cfg)` 解析：
1. `cfg?.voice?.modelsDir`（非空字符串）
2. `process.env.FEIYU_VOICE_MODELS_DIR`（非空字符串）
3. 兜底默认：`dataPath('voice-models')`（即 `~/.feiyu-ai/voice-models`）

目录不存在时返回空列表与友好提示 `modelsDirExists: false`，绝不抛错。

### 3.2 `ChannelAdapter` 统一接口（`lib/adapters/base.js` & `lib/adapters/*.js`）

```js
{
  key: 'bilibili' | 'douyin' | 'qq' | 'wechat' | 'esp32',
  displayName: string,
  capabilities: {
    outbound: boolean,
    staging: boolean,
    handoff: boolean,
    media: boolean,
  },
  healthCheck(cfg, ctx): Promise<{ ok: boolean, status: string, detail?: string }>,
  validateConfig(cfg): { ok: boolean, problems: string[] },
  send(payload, ctx): Promise<{ ok: boolean, mode: string, outboxId?: string, delivered?: boolean, reason?: string }>,
  maskSecrets(cfg): object,
}
```

---

## 4. 记忆 View-As 隐私审计、人格 Git Diff 与 Recall Trace

### 4.1 View-As Simulator

- 路由：`POST /dsh-feiyu/api/memory/simulate-view`
- 请求：`{ viewerPlatform: "bilibili"|"douyin"|"qq"|"wechat"|"esp32", viewerScope?: "owner"|"contact"|"group"|"public", viewerId?: string, query?: string, limit?: number }`
- 强约束：**必须直接调用 `tools/brain/privacy.mjs` 的生产过滤函数（`canSee` / `filterVisible` / `makeAudience`）** 对真实 L1/L2 记忆条目执行判定，严禁另写一套 mock 过滤逻辑。
- 响应：`{ ok: true, audienceCtx, totalScanned, visibleCount, redactedCount, visibleItems: [...], redactedItems: [...], blockedScopes: [...] }`

### 4.2 Persona Git Diff & Revert

- 快照目录：`dataPath('brain', 'persona-history')`
  - 索引：`index.json`（`[{ id, at, author, note, hash, bytes }]`）
  - 正文：`<id>.md`
- 每次 `POST /dsh-feiyu/api/persona` 保存前/后自动落盘新版本快照。
- 路由：
  - `GET /dsh-feiyu/api/memory/persona/history?limit=30` → `{ ok: true, currentHash, versions: [...] }`
  - `GET /dsh-feiyu/api/memory/persona/diff?from=<id>&to=<id|current>` → `{ ok: true, from, to, lines: [{ type: "same"|"add"|"del", text, oldLine?, newLine? }], stats: { added, removed, unchanged } }`
  - `POST /dsh-feiyu/api/memory/persona/revert` (`{ versionId }`) → 恢复 `persona.md` 并写入一条 `author: "revert"` 审计快照，返回 `{ ok: true, restoredVersionId, newVersionId, text }`

### 4.3 Recall Trace（大脑神经追踪器）

- 环形缓存：最多保留最近 `100` 条记录（内存 + 轻量落盘 `dataPath('brain', 'recall-traces.json')`）。
- 记录结构：
  `{ id, at, platform, sessionId, query, presetId, guardMode, hits: [{ id, text, score, scope, source }], blocked: [{ id, scope, reason }], totalCandidates, durationMs }`
- 路由：`GET /dsh-feiyu/api/world/recall-trace?id=<traceId>&limit=20`
  - 带 `id` 返回单条详情 `{ ok: true, trace }`（不存在返回 404）；
  - 不带 `id` 返回最近列表 `{ ok: true, traces: [...] }`。

---

## 5. SSE v3、跨端呼吸接力（Handoff）与 ESP32 协议

### 5.1 SSE v3 事件（`/dsh-feiyu/api/stream`）

在保留既有 `hello`、`world`、`interact`、`esp32`、`thinking_delta`、`reply_delta` 事件的基础上，新增 5 类 V2 事件：
- `outbox:updated`：`{ pendingCount, latest?, action }`
- `handoff:offer`：`{ handoffId, direction, summary, text, sessionId, at }`
- `handoff:accepted`：`{ handoffId, direction, status, at }`
- `recall:trace`：`{ traceId, platform, hitCount, blockedCount, at }`
- `ambient:state`：`{ type: "ambient_frame", mood, activity, clock, tickerText, bondLevel, unreadOutboxCount, brightnessHint }`

### 5.2 跨端呼吸接力（Handoff）

- 路由：`POST /dsh-feiyu/api/handoff/trigger`
- 请求：`{ direction: "desktop_to_esp32" | "esp32_to_desktop", sessionId?: string, contextTurns?: number, text?: string, summary?: string }`
- 响应：`{ ok: true, handoffId, direction, delivered, fallbackReason?, payload }`
- 设备离线处理：`desktop_to_esp32` 时若 ESP32 离线，不静默失败，返回 `{ ok: true, delivered: false, fallbackReason: "esp32_offline", payload }` 并在桌面端提示。

### 5.3 ESP32 氛围图腾帧 & mDNS 规范

- **氛围图腾帧**（WS JSON 下发 & `/dsh-feiyu/api/esp32/ambient` 查询/推送）：
  ```json
  {
    "type": "ambient_frame",
    "mood": "happy",
    "activity": "idle",
    "clock": "20:30",
    "tickerText": "白饭充足 · 羁绊 Lv.3",
    "bondLevel": 3,
    "unreadOutboxCount": 1,
    "brightnessHint": 80
  }
  ```
- **mDNS 服务广播**（Host 端 `lib/esp32/discovery.js` + 固件端 `mdns_client.*`）：
  - 服务类型：`_feiyu._tcp.local`
  - 主机名：`feiyu-host.local`
  - TXT 记录：`ver=2`, `port=<esp32Port>`, `ws=/xiaozhi/v1/`, `ota=/xiaozhi/ota/`, `proto=xiaozhi-v2`
- **NVS 命名空间**（固件端 `config_nvs.*`）：`feiyu_cfg`，键：`host_ip`、`host_port`、`token`、`wifi_ssid`、`wifi_pass`、`barge_in_aec`。

---

## 6. 路由注册快照清单（共 57 条 Exact 路由）

前 43 条沿用 V1 顺序零改动；以下 14 条按顺序追加挂载于 `lib/index.js`，**全部经过 `rejected(req, res)`（本机回环 + DSH 信任栅栏 fail-closed）**：

44. `/dsh-feiyu/api/outbox`
45. `/dsh-feiyu/api/outbox/approve`
46. `/dsh-feiyu/api/outbox/reject`
47. `/dsh-feiyu/api/outbox/batch`
48. `/dsh-feiyu/api/presets`
49. `/dsh-feiyu/api/presets/preview`
50. `/dsh-feiyu/api/presets/apply`
51. `/dsh-feiyu/api/config/diff/apply`
52. `/dsh-feiyu/api/memory/simulate-view`
53. `/dsh-feiyu/api/memory/persona/history`
54. `/dsh-feiyu/api/memory/persona/diff`
55. `/dsh-feiyu/api/memory/persona/revert`
56. `/dsh-feiyu/api/world/recall-trace`
57. `/dsh-feiyu/api/handoff/trigger`
58. `/dsh-feiyu/api/esp32/ambient`

> 注：实际为 43 + 15 = **58 条 exact 路由**，将在 `M15` 精确同步至 `test/host-routes-test.mjs` 的 `EXPECTED` 快照数组。
