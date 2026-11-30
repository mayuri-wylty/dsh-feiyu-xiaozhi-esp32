# 平台开关 + ESP32 形象 · 后端/前端契约（T0，Lead 独占修改）

范围：`tools/lib/platforms.mjs`（唯一权威）、`lib/channels.js`（生命周期）、`lib/index.js` 开关接线、
`client.js` 卡头开关与形象行、`lib/esp32/*`（MCP 与 assets 托管）、`tools/avatar/*`（渲染流水线）。

本文件是前端（A8/B6）与后端（A1–A7/B1–B5）并行开发的唯一接口依据。**任何一方改字段，先改本文件。**

## 通用规则
- 前缀 `/dsh-feiyu/api`；响应 `Content-Type: application/json`。
- 错误统一 `{ ok:false, error:string, code:string }`。
- 开关只有一个权威来源：`platforms.<key>`（5 个布尔值）。其它旧旗标迁移后一律不再读。
- **任何响应不得回显** token / cookie / 绝对路径。
- 时间戳一律毫秒 epoch。

错误码：`E_LOOPBACK` `E_BAD_REQUEST` `E_UNKNOWN_PLATFORM` `E_PLATFORM_OFF` `E_PLATFORM_BUSY`
`E_DEVICE_OFFLINE` `E_PACK_MISSING` `E_PACK_INVALID` `E_MCP_TIMEOUT` `E_NOT_CONFIGURED` `E_INTERNAL`

## 1. 平台键（`tools/lib/platforms.mjs`）

```js
PLATFORM_KEYS = ['bilibili', 'qq', 'wechat', 'douyin', 'esp32']   // 顺序即面板顺序
```

| key | 面板名 |
| --- | --- |
| `bilibili` | B站 |
| `qq` | QQ |
| `wechat` | 微信 |
| `douyin` | 抖音 |
| `esp32` | 小智 ESP32 |

- `platformOn(cfg, key) → boolean`：`typeof cfg.platforms?.[key] === 'boolean'` 时直接返回；否则按
  `legacyDerived(cfg, key)` 推导（未迁移的旧配置）。默认值除 `qq` / `wechat` 外均为 `true`。
- `legacyDerived(cfg, key)`：
  | key | 推导式 |
  | --- | --- |
  | bilibili | `cfg.platforms?.bilibili !== false && cfg.bilibili?.enabled !== false` |
  | qq | `cfg.platforms?.qq !== false && (cfg.qq?.startWithDsh === true \|\| cfg.platforms?.qq === true)` |
  | wechat | `cfg.platforms?.wechat !== false && cfg.wechat?.enabled !== false && (cfg.wechat?.startWithDsh === true \|\| cfg.platforms?.wechat === true)` |
  | douyin | `cfg.platforms?.douyin !== false && cfg.douyin?.enabled !== false` |
  | esp32 | `cfg.esp32?.enabled !== false` |
- `migratePlatforms(cfg) → { cfg, changed, changes, removed }` 纯函数，不碰磁盘：
  - `cfg.migrations.platforms2 === true` 时原样返回（`changed:false`）。
  - 否则把上表结果写进 `cfg.platforms.<key>`（**已存在布尔值时以它为准**），
    删除 `qq.startWithDsh` / `wechat.startWithDsh` / `douyin.dm.startWithDsh`，
    写入 `cfg.migrations.platforms2 = true`。
  - `freedom.startWithDsh` 不属于平台开关，**不动**。
  - 调用方（`lib/index.js`）在写盘前落一份 `feiyu.config.json.platforms2.bak`。
- `platformKeyOf(platformStr) → key|null`：

  | 输入 | 结果 |
  | --- | --- |
  | `bilibili` `bili` `b站` | `bilibili` |
  | `qq` `qzone` `qq-owner` | `qq` |
  | `wechat` `wx` `weixin` | `wechat` |
  | `douyin` `douyin-dm` `dy` | `douyin` |
  | `esp32` `xiaozhi` | `esp32` |
  | `tools` `self` `misc` `system` `cli` `alarm` `unknown` `` (空) | `null`（不受平台开关约束） |

## 2. `POST /platforms`

请求：`{ "key": "qq", "on": true }`

响应 `200`：
```jsonc
{
  "ok": true,
  "platforms": { "bilibili": true, "qq": true, "wechat": false, "douyin": true, "esp32": true },
  "services":  { "qq": { "running": true, "pid": 1234 }, "…": {} },
  "errors": []
}
```
- `key` 不在 `PLATFORM_KEYS` → `400 E_UNKNOWN_PLATFORM`。
- `on` 非布尔 → `400 E_BAD_REQUEST`（不做 `"false"` 之类的宽松解析；面板必须发布尔）。
- 写盘先于拉起：开关状态落盘成功才动进程。写盘失败 → `500 E_INTERNAL`，进程不受影响。
- `on:true` 拉起失败时**开关仍然是 `true`**（看门狗会在 3 分钟退避后重试），失败原因进 `errors`，
  此时 `ok:true`（开关动作本身成功）。只有参数/写盘错误才是 `ok:false`。
- 幂等：已开再开、已关再关都不报错。

## 3. `services` 增补

`GET /services` 的 `services` 对象新增 `esp32: { running: boolean, enabled: boolean }`
（`enabled` 来自 `platforms.esp32`，`running` 来自网关实际状态）。

`POST /services` 新增 `target:"esp32"`：`action` 为 `start|stop|restart`，等价于把开关置 `true|false|true`
并立刻 `reconcile`。响应结构不变。

## 4. `POST /services` 的 `platforms` 语义（不变项）
`POST /api/config` 的 `platforms` 白名单保持不变（深合并），但面板**不再**用它切平台开关。

## 5. ESP32 形象包

### 5.1 产物与清单（`tools/avatar/`）
渲染产物放在 `dataPath('avatar')`：
```
avatar/
  cache/            # 依赖、Cubism Core、示例模型（不入库、不外发）
  frames/<emotion>/ # 中间 PNG
  gif/<emotion>.gif # 21 个
  dist/
    stock.bin              # 真实底包（回滚用；合成底包绝不写这里）
    stock.synthetic.bin    # --synthetic-stock 的合成底包（禁止推真机）
    assets-<sha16>.bin     # 形象包
    assets-<sha16>.json    # 每包一份 sidecar 清单（来源 / 情绪 / 规格）
    manifest.json          # 最近一次打包的清单（兼容旧读取方）
```
`manifest.json`：
```jsonc
{
  "version": 1,
  "packId": "assets-1a2b3c4d5e6f7a8b",
  "name": "Hiyori 示例",
  "file": "assets-1a2b3c4d5e6f7a8b.bin",
  "sizeBytes": 2874311,
  "sha256": "…",
  "createdAt": 1731400000000,
  "spec": { "width": 120, "height": 120, "fps": 12, "colors": 64, "maxBytesPerGif": 131072 },
  "emotions": [ { "name": "neutral", "bytes": 84512 } ],
  "kept": ["srmodels.bin", "multinet_model.bin", "font_puhui_*"]
}
```
- `emotions` 必须覆盖 `lib/esp32/contracts.js` 的 `FIRMWARE_EMOTIONS` 全部 21 项，缺项时 `pack` 直接用
  底包里的原表情（固件自动回退到字形，不报错），并在清单里记 `missing:[…]`。
- `sizeBytes` ≤ 4 MB（assets 分区 8 MB，需留余量给其它条目）。
- 打包时会把底包 `index.json` 里 `emoji_collection` 的文件引用改成 `<name>.gif`（仅限本次有 GIF 的情绪）；没有 GIF 的情绪保留底包原引用，固件继续显示原表情。
- `stockSource` 为 `synthetic` 的包（`--synthetic-stock`）不能推真机：`srmodels` / 字体是占位数据。
- `assets-<sha16>.json` 与 `manifest.json` 同形状；目录里的每个包都应有 sidecar，
  否则来源不明，面板与推送接口都会拒绝。

### 5.2 `GET /esp32/avatar`
```jsonc
{
  "ok": true,
  "packs": [
    { "packId": "assets-1a2b3c4d5e6f7a8b", "name": "Hiyori 示例", "sizeBytes": 2874311,
      "emotions": 21, "missing": [], "createdAt": 1731400000000, "ok": true, "warnings": [] }
  ],
  "ffmpeg": { "found": true, "path": "…" }
}
```
- 无产物时 `packs: []`，`ok:true`（不是错误）。
- 清单损坏 / 缺少 sidecar、合成底包、清单与文件名不一致 → `ok:false, warnings:[原因]`，前端置灰不可选。

### 5.3 `POST /esp32/avatar/push`
请求：`{ "deviceId": "aa:bb:…", "packId": "assets-1a2b3c4d5e6f7a8b" }`（`deviceId` 省略 = 唯一在线设备）
```jsonc
{ "ok": true, "stage": "reboot", "url": "http://<publicHost>:8765/xiaozhi/assets/assets-1a2b3c4d5e6f7a8b.bin",
  "steps": [ { "step": "online", "ok": true }, { "step": "initialize", "ok": true },
             { "step": "serve", "ok": true, "sizeBytes": 2874311 },
             { "step": "set_download_url", "ok": true }, { "step": "reboot", "ok": true } ] }
```
- 设备不在线 → `409 E_DEVICE_OFFLINE`；`deviceId` 有歧义 → `409 E_DEVICE_OFFLINE`，`error` 说明有几台在线。
- 包不存在 → `404 E_PACK_MISSING`；包校验不过（缺 `srmodels.bin` / 超 4 MB / 无清单 / 合成底包）→ `400 E_PACK_INVALID`。
- `stage` 取最后一个成功步骤名；任一步失败 → `ok:false`，`stage` 为失败步骤名，`code` 为
  `E_MCP_TIMEOUT`（设备不回包）或 `E_INTERNAL`。
- **不主动推送**：只有本路由被调用才动设备。

### 5.4 设备侧下载（网关，不是本插件 webServer）
`GET http://<publicHost>:<esp32.port>/xiaozhi/assets/assets-<16 hex>.bin`
- 只放行 `^assets-[0-9a-f]{16}\.bin$`，其余（含 `..`、绝对路径、URL 编码穿越）一律 `404`。
- 必须带 `Content-Length`（固件 `assets.cc` 缺它直接判失败）。
- 内容为流式读盘，不整块进内存。

## 6. MCP 调用约定（`lib/esp32/mcp-client.js`）
- JSON-RPC 2.0 over 设备 WebSocket。`id` 从 1 递增，`pending: Map<id, {resolve,reject,timer}>`。
- 默认超时 8000 ms；连接关闭时把未完成的调用全部 reject（`E_MCP_TIMEOUT` / `connection closed`）。
- 推送顺序固定：`initialize`（尽力而为，失败不阻断）→ `tools/call self.assets.set_download_url` →
  `tools/call self.reboot`。
- `self.assets.set_download_url` 只写 NVS，**必须**跟一次 `self.reboot` 才生效（资源只在开机时应用）。

## 7. 前端约定（`client.js`）
- `PLATFORMS` 扩为 5 项：`[["bilibili","B站"],["qq","QQ"],["wechat","微信"],["douyin","抖音"],["esp32","小智 ESP32"]]`，
  不再有第三个元素（`"restart"`）。
- 切换开关只发**一次** `POST /platforms`，用响应里的 `platforms` 与 `services` 覆盖本地状态；
  不额外发 `/services`，不再写 `/api/config`。
- 卡头不显示「已启用 / 未启用」文字；状态点 `title` 里写具体原因（如「未运行」）。
- 形象行：`形象` 标签 + 包下拉 + `推送到设备` 按钮；按钮在设备离线时 `disabled`，原因写 `title`。
- 不新增折叠分组、不加段落说明。

## 8. 命令行闸门（`tools/feiyu.mjs`）
- 命令 → 平台：`watch`/`douyin`/`douyin-dm-server` → `douyin`；`bili-watch`/`comment`/`act`/`replies`/
  `feed`/`debrief`/`binge`/`social` → `bilibili`；`qq-server`/`qzone` → `qq`；`brain wechat-tail` → `wechat`；
  `produce --platform X` → `platformKeyOf(X)`。
- 平台关着时打印 `平台开关关着：<面板名>` 到 stderr，退出码 **3**。

## 9. 脑侧写入闸门
- `record.write` / `event.emit` 遇到关闭平台返回 `{ ok:false, reason:'platform-off' }`。
- `memory.remember` 收到 `platform-off` **不回退**到 `legacyRemember`（旧文件也不能写）。
- `brain wechat-tail` 平台关着时跳过本轮，游标不动。

## 10. 迁移与退出语义
- `platforms.<key>` **跨重启保持**；退出时不再复位。
- 退出时仍复位的只有：`bilibili.freeRoam.enabled`、`douyin.freeRoam.enabled`、`web.roam.enabled`、
  `freedom.enabled`（后者按 `freedom.startWithDsh`）。
