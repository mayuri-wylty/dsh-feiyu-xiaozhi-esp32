# 固件边界：令牌、网络与重烧（设计与验证清单）

> 本文回答一个问题：**哪些事情改插件就能生效，哪些必须动固件、必须重烧，哪些只要给设备断电重启？**
> 结论来自本仓库内的固件快照 `firmware/xiaozhi-esp32/`（上游 `78/xiaozhi-esp32` 标签 `v2.6.0`，commit `4de00ae`）。
> 本机没有 ESP-IDF，所以这份文档是**按源码逐行核对**的结果，不是烧录实测；文末给出在有 ESP-IDF 的机器上逐条验证的清单。

---

## 0. 一张表说清楚

| 变化 | 需要做什么 | 为什么 |
|---|---|---|
| 换 `esp32.token` | 面板点「轮换令牌」→ **设备断电重启**（或通过 V2 Captive Portal 写入 NVS） | 默认固件在开机 OTA 时刷新 NVS；V2 固件支持 NVS/Captive Portal 运行期更新 |
| 电脑换局域网 IP / 换 Wi-Fi | V2 固件：**mDNS 自动发现 / Captive Portal 零代码配网**；V1 旧固件需重烧 | V2 新增宿主机 `_feiyu._tcp.local` mDNS 广播 + 固件 `mdns_client` / `config_nvs` / `captive_portal` 模块 |
| 网关端口（8765）改了 | V2 固件自动跟随 mDNS 端口或 Captive Portal 重配；V1 旧固件需重烧 | V2 端口随 mDNS TXT 与 NVS `feiyu_v2/port` 动态更新 |
| 插件升级、配置项、人格、记忆 | 重启桌面端 | 与固件无关 |
| 形象包（表情资源） | 面板推送，无需重烧、无需断电 | 宿主用 MCP 写 NVS `assets/download_url` 再发 `self.reboot`，设备自己重启后从网关下载 |
| 固件本身升级 | 重新构建并烧录 | 本插件在 OTA 响应里把 `firmware.url` 置空，不触发固件自升级 |

一句话：**升级至 V2 固件模块（`config_nvs` / `mdns_client` / `captive_portal`）后，换 IP 与换端口无需重烧固件；未升级的 V1 固件仍遵循旧边界。**

---

## 1. token 的生命周期

### 1.1 固件侧：什么时候读、什么时候写

| 环节 | 源码位置 | 行为 |
|---|---|---|
| 开机联网 → 激活任务 | `main/application.cc:317-342` | 进入 `kDeviceStateActivating` 后启动 `ActivationTask()` |
| 激活任务顺序 | `main/application.cc:397-412` | 检查形象包 → **`CheckNewVersion()`（这里请求 OTA）** → 初始化协议 |
| OTA 请求 | `main/ota.cc:59-69`、`ota.cc:92-105` | 读 NVS `wifi/ota_url`，无效或为空时退回 `CONFIG_OTA_URL` |
| 写入 `websocket` 段 | `main/ota.cc:203-222` | OTA 响应里的 `websocket` 对象逐键写进 NVS（`url` / `token` / `version`） |
| 建立 WS 时读 token | `main/protocols/websocket_protocol.cc:79-101` | 从 NVS 读 `websocket/token`，没有空格前缀就补 `Bearer ` |

关键点：**NVS 里的 token 只在开机那次 OTA 里被刷新。** 开机之后再怎么改网关的 token，设备手上的仍是旧值，直到下次上电走完 OTA。

### 1.2 宿主侧：轮换为什么必须重启网关

`lib/esp32/gateway.js` 在构造时把配置读进内存（`esp32.token`），运行中不重新读文件。所以：

1. 面板 `POST /dsh-feiyu/api/esp32/token` → 用 `config-store` 原子写入新 token（先留 `.bak`）；
2. 重启网关进程内的实例，新实例才会用新 token 校验 WS 的 `Authorization: Bearer`；
3. 设备端仍是旧 token → 下一次建连收到 401 → 必须**断电重启**让它开机 OTA 拿到新 token。

响应里只回 `tokenSet: true` 和「下一步」文案，**新旧 token 明文都不出现在任何响应、日志或文档里**（`test/esp32-token-test.mjs` 从 store 反查验证过）。

### 1.3 为什么轮换之后只能靠拔电

固件确实有一个 `self.reboot` 的 user-only MCP 工具（`main/mcp_server.cc:146-156`，最终 `esp_restart()`，`application.cc:1298-1312`），
推送形象包时宿主就是靠它让设备自己重启的。但**轮换这条路走不通**：MCP 跑在 WS 协议通道上，
新 token 一生效，设备用旧 token 建的连就被 401 挡在门外（`lib/esp32/gateway.js:94-106`），
宿主再也发不出工具调用。所以轮换之后，对使用者的动作只能是**拔电再插上**。

网关侧的「重启」和设备的「断电重启」是两件事，缺一个都不行：

- 只重启网关 → 设备拿旧 token 连 → 401；
- 只断电重启设备 → 设备走 OTA 拿到的还是旧 token（网关没换）→ 能连上，但轮换没发生。

> 设计余地：轮换顺序目前是「写新 token → 重启网关」（`lib/routes/esp32-token.js:47-65`）。如果改成
> 「写新 token → 先用旧连接发 `self.reboot` → 等设备断开 → 重启网关」，设备就能自己重启、自己走 OTA，
> 主人不必走到设备跟前拔电。代价是时序更脆（重启窗口内 OTA 必须已经可用），所以这一版没有做。

> 注意：重连不等于重新激活。断网恢复（`main/application.cc:344-360`）只关闭音频通道并更新状态栏，**不重跑 `ActivationTask()`**，所以 token 不会因为「网断了一下又好了」而刷新。只有真正上电（或软重启）才会重新走 OTA。

---

## 2. 地址与端口：为什么必须重烧

### 2.1 OTA 地址是编译期常量

`main/Kconfig.projbuild:3-9` 定义 `CONFIG_OTA_URL`，默认值指向上游服务；本仓库的 `scripts-esp32/build-firmware.py` 在构建时把它替换成 `http://<本机局域网 IP>:8765/xiaozhi/ota/`。

运行期只读 NVS 的 `wifi/ota_url`，而**快照里没有任何代码写这个键**（全仓只有 `ota.cc:61` 一处 `GetString("ota_url")`）。也就是说：

- 换 IP / 换端口 → 只能重新构建并烧录；
- 即使将来某个版本写了 `ota_url`，也必须是合法 URL（`wifi_config::IsValidOtaUrl`，`ota.cc:62`），否则固件会忽略它并退回 `CONFIG_OTA_URL`。

### 2.2 V2 mDNS 自动发现与 NVS/Captive Portal 演进

V2 已在宿主机侧新增 `lib/esp32/discovery.js`（广播 `_feiyu._tcp.local` / `feiyu-host.local`），并在 `firmware/xiaozhi-esp32/main/` 新增 `mdns_client.h/.cc`、`config_nvs.h/.cc`、`captive_portal.h/.cc` 以及桌面环境图腾 `display/ambient_totem.h/.cc` 与全双工打断控制器 `audio/barge_in.h/.cc`（均已注册进 `CMakeLists.txt`）。当开启 `mdns` 组件并烧录 V2 固件后，更换局域网 IP 或端口将通过 mDNS 自动回写 NVS `wifi/ota_url` 并重连，无需再重烧固件。

### 2.3 失败后的表现

`main/application.cc:481-528`：OTA 连不上时重试 **10 次**，间隔从 10 秒起翻倍（10/20/40/…/2560 秒，
全走完约 85 分钟），每次失败都会在屏幕上弹一次 ERROR。超过上限就 `return`，但
`ActivationTask()` 仍会继续 `InitializeProtocol()`（`application.cc:397-412`）；此时 OTA 没回来，
NVS 里也没有 `websocket` 段，`InitializeProtocol` 会退回 MQTT（`application.cc:570-584`），
而 MQTT endpoint 同样为空 → 协议启动失败、不报错，设备照样进 idle（`application.cc:361-395`）。
也就是说：**屏幕看起来「正常待机」、甚至还会播一声「就绪」提示音，其实什么通道都没连上**
（`protocol_->Start()` 的返回值在 `application.cc:763` 被忽略，MQTT 分支 `report_error=false` 不置错误）。
只有串口日志和面板的最近错误能看出来。此后不会自动恢复 —— 必须重启设备，且网关必须已经在编译进固件的那条地址上可用。

所以「设备连不上」的三种真因，面板侧要能分开（`lib/doctor/probes/esp32.js` / `esp32-network.js`）：

| 现象 | 真因 | 处方 |
|---|---|---|
| 网关没起 | 通道关闭或端口被占 | 面板一键启动 / 换端口后**重烧** |
| 防火墙拦了 8765 | 入站规则缺失 | 面板一键放行（需管理员） |
| IP 变了 | 设备上的 OTA 地址已过期 | 面板给出当前 IP + 「重新构建」提示，**必须重烧** |

`esp32.network.changed` 探针比较的是 **`/24` 网段**而不是 IP 相等：设备与电脑是两台机器，`board.ip` 与 `publicHost` 永远不会相等；同网段说明还能通，跨网段才报警。

---

## 3. 形象包：唯一「不用重烧、也不用手动断电」的资源

形象包**不走 OTA 响应**：`lib/esp32/gateway.js` 的 OTA JSON 只有 `firmware` / `websocket` / `server_time` 三段，
固件 `main/ota.cc` 里也没有任何 assets 分支。换形象包走的是 MCP 工具链：

1. 宿主 `pushAssets`（`lib/esp32/host.js:516-615`，面板入口 `POST /dsh-feiyu/api/esp32/avatar/push`）
   依次发 `initialize` → `self.assets.set_download_url({url})` → `self.reboot`；
2. `self.assets.set_download_url` 是 user-only 工具，**只写 NVS** `assets/download_url`（`main/mcp_server.cc:333-341`），
   不下载、不应用；
3. 设备重启后，`Application::Initialize` 发现该键非空就**跳过**本机的 `CheckAssetsVersion()`
   （`main/application.cc:101-108`，注释写明「待完成的更新必须先做完」）；等联网后
   `ActivationTask()`（`application.cc:397-412`）再调一次，这时才真正下载；
4. `CheckAssetsVersion`（`application.cc:414-479`）先 `EraseKey("download_url")` 再 GET 下载，
   写分区后 `assets.Apply()`；`Assets::Download` 要求 HTTP 200 且 `Content-Length` 非 0
   （`main/assets.cc:495-522`），所以网关路由必须带长度（`gateway.js:342-409`）。

因此：

- 换表情 / 换形象包 → 面板推送即可，**不用重烧、不用手动拔电**（设备会被 `self.reboot` 自己重启一次）；
- `download_url` 在下载前就被清掉，它是一条**一次性指令**，不是「已下载」标记：同一台设备可以反复推，
  不需要清记录、不需要恢复出厂；反过来，下载失败后也不会自动重试，必须重新推一次；
- 固件升级不走本插件：OTA 响应里 `firmware.url` 是空串。`ota.cc:249-275` 只有在 `version` 与 `url`
  **都是字符串**时才比版本，空串不会触发下载（`IsNewVersionAvailable` 也判不出新版本）；
- 旁路提醒：固件自己还注册了 `self.upgrade_firmware`（`main/mcp_server.cc:159-180`），
  任何能调 MCP 的客户端都能让它从任意 URL 刷机 —— 这也是 OTA/WS 端点只能留在局域网内的原因之一。

---

## 4. 安全红线（固件侧同样适用）

- token 只出现在：NVS 的 `websocket/token`、WS 的 `Authorization` 头。**不进串口日志**（`gateway.js` 的日志与错误响应都不回显）。
- OTA 响应里的 token 是明文（固件要用），所以 OTA 端点只应在局域网内可达；不要把 8765 映射到公网。
- WS 鉴权是 timing-safe 比较（`lib/esp32/gateway.js:94-106`），空 token 一律拒绝。

---

## 5. 验证清单（在有 ESP-IDF 的机器上执行）

本机没有 ESP-IDF，以下每一条都需要真机。按顺序做，每步记下实际结果。

### 5.1 构建与烧录

- [ ] 用 `scripts-esp32/build-firmware.py --firmware <克隆> --ota-url http://<IP>:8765/xiaozhi/ota/` 构建，确认 `sdkconfig` 里 `CONFIG_OTA_URL` 是给定值（不是上游默认）。
- [ ] 烧录后串口日志出现 OTA 请求，且请求打到本机 8765（面板网关日志能看到 `GET /xiaozhi/ota/`）。
- [ ] 设备进入 idle，面板「在线设备数」≥ 1。

### 5.2 令牌轮换

- [ ] 面板点「轮换令牌」，确认响应只有 `tokenSet: true`，没有任何 token 明文。
- [ ] 不重启设备，对设备说话 → 建连失败（401），面板/串口能看到鉴权失败，而不是「没反应」。
- [ ] 给设备断电重启 → 开机 OTA 拿到新 token → 能正常对话。
- [ ] 用旧 token 手工发 WS upgrade → 401（模拟器已覆盖这条，见 `test/esp32-sim/run.mjs`）。

### 5.3 网络变化

- [ ] 电脑换一个网段（或改 `publicHost`）→ 面板出现 `esp32.network.changed` 告警，给出当前 IP。
- [ ] 按告警重新构建并烧录 → 告警消失。
- [ ] 同网段内换 IP（如 DHCP 续租）→ 不应误报（探针比 `/24`）。

### 5.4 网关重启

- [ ] 面板重启网关后，设备无需重启即可重连（token 未变）。
- [ ] 网关端口被占用时，面板报「端口被占」而不是「设备连不上」。

### 5.5 形象包

- [ ] 面板推送新形象包 → 设备自己重启（`self.reboot`）后表情变化，全程不重烧、不手动拔电。
- [ ] 推送后串口能看到 `download_url` 被读取、HTTP GET 打到网关 `/xiaozhi/assets/assets-<16hex>.bin`，且网关日志里有 `Content-Length`。
- [ ] 对同一台设备再推一次（不同包）→ 仍然生效（`download_url` 是每次下载前清掉的一次性指令）。
- [ ] 故意让包 URL 返回 404 → 固件告警 `DOWNLOAD_ASSETS_FAILED`、回退内置资源、不崩溃。

---

## 6. 相关文档

- 部署与依赖：`DEPLOY.md`
- 从零复现：`docs/REPRODUCE.md`
- 通道操作手册：`docs/esp32-channel-manual.md`
- 硬件接线与屏型：`docs/HARDWARE.md`
- 构建/烧录脚本：`scripts-esp32/build-firmware.py`、`scripts-esp32/flash-firmware.ps1`
