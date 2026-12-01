# 小智 ESP32 屏幕形象：能不能上 Live2D

本文回答一个具体问题：**能不能让设备屏幕显示 Live2D 形象？** 以及本仓库为此做了什么。

一句话结论：
**设备端实时跑 Live2D 不可行；在电脑上把模型预渲染成 21 种情绪的循环动图、再推给设备，可行且固件零改动。**（注意：动图是首尾相接的循环播放，不是严格意义上的无缝循环；编码时会挑接缝最小的一段，但回跳仍存在，见 §2。）

---

## 1. 结论与依据

### 1.1 不可行：设备端实时 Live2D

| 理由 | 依据 |
| --- | --- |
| Cubism 运行时要 GPU / OpenGL ES | Live2D Cubism SDK for Native 依赖 OpenGL ES 2.0；ESP32-S3 没有 GPU，也没有可用的 GL 实现 |
| 算力不够 | 模型每帧要做网格变形 + 蒙皮 + 纹理混合，ESP32-S3 单核 240 MHz、无 FPU 向量加速，做不到 30 fps |
| 屏幕带宽不够 | 本板是 ST7735 128×160 SPI3 @ 40 MHz；满屏刷新约 41 KB/帧，实测 15–20 fps 已是上限，再叠实时渲染没有余量 |
| 内存不够 | 8 MB PSRAM 装得下模型贴图，但逐帧变形缓冲 + 双缓冲在 PSRAM 上跑不动 |

要逼近这个效果，只能让**服务端逐帧推流**（把每帧编码成 JPEG 走 WebSocket），那会把整条语音链路的带宽和延迟吃掉，不在本次范围。

### 1.2 可行：预渲染动图（本仓库采用）

固件本来就会播 GIF 表情，我们只是把「表情」换成「形象」：

| 已有能力 | 位置 |
| --- | --- |
| 情绪 → 表情图：`LcdDisplay::SetEmotion()` 查 `emoji_collection` | `main/display/lcd_display.cc:1178` |
| 表情图来自 assets 分区：`emoji_collection` 由 `index.json` + 文件组成 | `main/assets.cc:338-365` |
| 资源只在开机时应用：`CheckAssetsVersion()` | `main/application.cc:400`（调用点 `:388`） |
| 下载要求 `Content-Length`，超过分区容量直接拒 | `main/assets.cc:517-536` |
| 在线改下载地址：`self.assets.set_download_url`（只写 NVS，不重启） | `main/mcp_server.cc:319` |
| 在线重启：`self.reboot` | `main/mcp_server.cc:132` |
| 服务端已按情绪下发 21 个固件表情名 | `lib/esp32/contracts.js` 的 `FIRMWARE_EMOTIONS` |

所以整条路是：**PC 上渲染 → GIF → 打包成 assets bin → 面板一键推到设备 → 设备重启后自动下载并生效。**

### 1.3 做不到的（明确写在前面）

- **口型同步**：GIF 是定长循环，跟语音对齐需要逐帧服务端推流。
- **实时动作/视线跟随**：同上。
- **更高分辨率**：受屏幕与 SPI 带宽限制，本板定格 120×120。

---

## 2. 形象长什么样

- 120×120，12 fps，2–3 秒一循环，64 色全局调色板。
- 循环是「播完跳回第一帧」，不可能做到严格无缝。做法是：`render` 每种情绪多渲 1 秒导入帧（12 fps 即 12 帧，可用 `--lead` 调，`--lead 0` 关掉），`encode` 把整段帧解码成灰度、在**所有**长度等于目标帧数的窗口里挑「末帧→首帧帧差」最小的那段，再用 `trim` 截出来编码。接缝倍数会打在 encode 日志和 `avatar encode` 的汇总里（如 `接缝 帧差 3.24（5.7× 相邻帧）`）。
- 不开窗口时实测接缝是相邻帧中位数的 1.7–31.3 倍（中位 5.2 倍），动作幅度大的情绪回跳最明显；开窗口后同样的情绪能明显压下来（`thinking` 从 30.7× 降到 5.7×），但回跳不会消失。
- 取景由映射的 `spec.zoom` / `spec.xOffset` / `spec.yOffset` 控制：`zoom` 1 是整只模型缩进 120×120，脸只有十几个像素、表情看不出来；示例映射用 `zoom: 3, yOffset: 105` 把头部顶满画面。换成自己的模型时按比例改。
- `render` 会在每个情绪目录写一份 `.render-meta.json`（fps / durationMs / 目标帧数 / 导入帧数），方便核对「渲了多少帧、编码该取多少帧」。
- 21 个文件，对应 `FIRMWARE_EMOTIONS` 的 21 个名字：
  `neutral happy laughing funny sad angry crying loving embarrassed surprised shocked thinking winking cool relaxed delicious kissy confident sleepy silly confused`
- 每个 ≤ 128 KB，21 个合计 ≤ 2.7 MB，整包 ≤ 4 MB（assets 分区 8 MB，要留余量给唤醒词模型和字体）。
- 纯色背景（默认白），不用二值透明——LCD 上是白底，透明反而出白边。

单个 GIF 解码内存约 `5 × 宽 × 高` ≈ 72 KB，PSRAM 不是瓶颈。

---

## 3. 渲染流水线（`tools/avatar/`）

```powershell
node tools/feiyu.mjs avatar setup --accept-live2d-license   # 拉依赖 + Cubism Core + 示例模型
node tools/feiyu.mjs avatar render                          # 21 种情绪逐帧渲染（PNG）
node tools/feiyu.mjs avatar encode                          # PNG → GIF（ffmpeg）
node tools/feiyu.mjs avatar pack                            # GIF → assets bin + manifest
node tools/feiyu.mjs avatar status                          # 看现在有什么、合不合规
```

- 依赖与模型缓存在 `~/.feiyu-ai/avatar/cache/`，产物在 `~/.feiyu-ai/avatar/dist/`，**都不进 git**。
- 渲染用无头 Chrome + CDP（复用仓库已有的 `ws`，不引入新依赖），独立的临时 `--user-data-dir` 与随机调试端口，**不碰抖音在用的 9222**。
- 编码用 ffmpeg（`avatar.ffmpeg` → `rvc.ffmpeg` → `~/.feiyu-ai/avatar/cache/ffmpeg/` → PATH 依次找）。
- 情绪映射在 `tools/avatar/emotions.example.json`，键必须正好是 21 个固件表情名。缺的键会回退到 `neutral` 并给出警告。

### 3.1 许可（重要）

| 组件 | 许可 | 处理 |
| --- | --- | --- |
| Live2D Cubism Core | 专有 | **只在 `--accept-live2d-license` 时从官方地址下载到本机缓存；绝不入库、绝不随包分发** |
| 示例模型（Hiyori） | Free Material License | 只下到缓存；只有渲染出的 GIF 离开本机 |
| pixi.js 6.5.10 / pixi-live2d-display 0.4.0 | MIT | 从 jsDelivr 拉，SHA-256 记在 `tools/avatar/vendor.lock.json` |
| ffmpeg（静态构建） | LGPL / GPL（视构建） | 只解压到 `~/.feiyu-ai/avatar/cache/ffmpeg/`，不入库、不随包分发 |

换成自己的模型：把模型目录放进 `~/.feiyu-ai/avatar/cache/models/`，改 `avatar.model` 指向它，再按模型实际的 motion / expression 名改映射文件。

---

## 4. 在线推送

面板 → 小智 ESP32 卡片 → 「形象」行 → 选包 → 「推送到设备」。

后台顺序（`lib/esp32/`）：

1. 确认设备在线（离线时按钮就是灰的）。
2. `initialize`（尽力而为，失败不阻断）。
3. `self.assets.set_download_url` —— 只写 NVS，设备当场不会变。
4. `self.reboot` —— 重启后 `CheckAssetsVersion()` 读 NVS 里的地址去下载。
5. 下载完成后自动应用，再重启一次进入正常状态。

设备侧下载地址：`http://<publicHost>:<esp32.port>/xiaozhi/assets/assets-<16 位 hex>.bin`
网关只放行 `^assets-[0-9a-f]{16}\.bin$`，其余（含路径穿越）一律 404，并保证带 `Content-Length`。

推送时设备会显示下载进度屏，**首次约 10 秒**，属正常现象。

### 4.1 没有设备时，底包从哪来

底包必须包含真实的 `srmodels.bin` 与字体，合成底包只能验证流水线。没有设备时，可以从官方固件发布包里取：

1. 在 [xiaozhi-esp32 Releases](https://github.com/78/xiaozhi-esp32/releases) 下载与本机固件**同一 esp-sr 版本**的 `bread-compact-wifi-lcd` 包。本仓库固件快照（commit `c435f99`）锁的是 `espressif/esp-sr ==2.4.7`，对应 `v2.5.2`。
2. 解压出的 `merged-binary.bin` 是整片 Flash 镜像；assets 分区从 `0x800000` 开始，长度 = 头部第 3 个 u32（小端）`payload_len` + 12：

```python
import struct, pathlib
raw = pathlib.Path("merged-binary.bin").read_bytes()
part = raw[0x800000:]
_, _, payload_len = struct.unpack_from("<III", part, 0)
pathlib.Path("stock.bin").write_bytes(part[:12 + payload_len])
```

3. 把 `stock.bin` 放到 `~/.feiyu-ai/avatar/cache/stock.bin`，再跑 `avatar pack`。

唤醒词「大肥鱼」是固件里的 `CONFIG_CUSTOM_WAKE_WORD` 配置（MultiNet 运行时匹配），不在 `srmodels.bin` 里；只要底包的 esp-sr 版本与固件一致，推送后唤醒词不受影响。

---

## 5. 出问题怎么恢复

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 推送后设备开机卡在检查资源 | 下载中断（断电 / Wi-Fi 掉 / 中途重启），assets 分区被写坏 | 接 USB，用下面的命令把包直接写进分区 |
| 推完唤醒词「大肥鱼」失效 | 包里的 `srmodels.bin` / `multinet_model.bin` 丢了 | 重跑 `avatar pack`（它会保留底包里的这些条目）；推送侧也会拒绝缺 `srmodels.bin` 的包 |
| 某个情绪不显示动图 | 该情绪缺 GIF | 固件自动回退到字形表情，不会报错；补齐后重新打包推送 |

USB 恢复（只写 assets 分区，不动固件、不动 NVS 里的 Wi-Fi）：

```powershell
pwsh -File scripts-esp32\flash-firmware.ps1 -Port COM3 -AssetsOnly D:\path\assets-1a2b3c4d5e6f7a8b.bin
```

不带路径、只给 `-AssetsOnlyDefault` 时，它会去 `~/.feiyu-ai/avatar/dist/` 取最新的 `assets-*.bin`；两个参数都不给就是整片烧录（按 `build/flash_args` 逐分区写，不动 NVS），需要 `-Firmware`。

真实底包 `dist/stock.bin` 是打包时自动留下的。想回到出厂表情，就用同一条 USB 命令把它写回 assets 分区：

```powershell
pwsh -File scripts-esp32\flash-firmware.ps1 -Port COM3 -AssetsOnly ~/.feiyu-ai/avatar/dist/stock.bin
```

面板只列 `assets-<16 位 hex>.bin`，`stock.bin` 不在列表里，所以回滚只能走 USB。用 `--synthetic-stock` 验证流水线时只会写 `dist/stock.synthetic.bin`，面板会把合成包置灰、拒绝推送。

---

## 6. 相关文档

| 文档 | 内容 |
| --- | --- |
| `docs/2026-11-30-platforms-avatar-contract.md` | 平台开关与形象包的后端/前端契约 |
| `docs/HARDWARE.md` | 硬件清单、接线、屏型与烧录 |
| `docs/esp32-channel-manual.md` | 设备日常使用与故障排查 |
| `firmware/README.md` | 固件来源与构建 |
