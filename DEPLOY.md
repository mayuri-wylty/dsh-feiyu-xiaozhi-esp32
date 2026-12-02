# 部署与依赖清单（dsh-feiyu v0.4.0）

> 这份文档回答一个问题：**要复现这只大肥鱼，需要装什么、什么版本、放在哪、怎么验证**。
> 装起来的最短路径是两条命令（见下一节）；后面的章节是逐组件的版本与来源，`setup` 装不了的部分照表自己装。

---

## 〇、先跑这两条命令

```powershell
node tools/feiyu.mjs setup     # 查缺什么，只装缺的（NapCat / 抖音 / 微信环境）
node tools/feiyu.mjs doctor    # 装完立刻看还有什么没就绪
```

- `setup` 幂等：已经装好的段落一秒跳过；`--dry-run` 只查不装，`--json` 给机器读。
  它不重写安装逻辑，只是探测之后按需调用 `scripts/setup-deps.ps1`（下载、SHA256 校验、解压越界检查、venv、联接都在那边）。
- `doctor` 与设置面板首屏**共用同一份诊断**（`lib/doctor`）：`--json` 输出的条目形状与 `GET /api/doctor` 完全一致（`id/source/severity/title/detail/checkedAt/stale/fix` + `counts` + `fixable`）。
- 命令行看不到的只有**通道进程 / ESP32 网关 / 防火墙**三项 —— 它们的实时状态只存在于宿主进程里。`doctor` 会把它们列在 `notProbed` 里明说「没查」，不会编一条「进程没在跑」出来。
- 一键修复（重启通道、放行防火墙、从 `.bak` 恢复配置、建数据目录）在面板首屏点，命令行只读。
- 扫码登录、粘贴 Cookie 这些必须人来做：`setup` 结尾会把它们逐条列出来，`doctor` 也会把它们标成「需要人来做」。

面板里的引导（首次配置向导）与「待处理」清单是同一份数据的两个入口：向导按平台走「选平台 → 填必填 → 测试 → 启用」，待处理清单是体检结果。

---

## 一、最小可用集（只聊天，不做语音/生图/视频）

| 组件 | 版本 | 用途 | 位置 / 获取 |
|---|---|---|---|
| **DSH 桌面端** | `0.2.1-rc.2`（`@deepseek-ai/dsh-desktop-runtime`） | 宿主：会话、系统提示、设置面板、模型 | 官方安装包 |
| **Node.js** | `v24.21.0` | 工具链运行时（DSH 自带一份同版本） | DSH 运行时自带：`~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/` |
| **DeepSeek API** | `deepseek-chat`（`https://api.deepseek.com/v1`） | QQ / 抖音私信 / 微信 的实时对话 | 充值后填 `llm.api_key` |
| **B站凭据** | Cookie（`SESSDATA` + `bili_jct` + `buvid3`） | B站刷视频/评论 | 浏览器 F12 → Application → Cookies |
| **本插件** | `0.4.0` | 就是本仓库 | `dsh plugin --profile desktop add "link:<本仓库路径>"` |

装完即可用：B站刷视频、QQ 聊天（无表情包/无语音）、记忆、面板。

---

## 二、QQ 通道（NapCat）

| 组件 | 版本 | 说明 |
|---|---|---|
| **QQNT 客户端** | `9.9.20-36330`（内置 `qqnt.json` 目标 `9.9.22-40990`） | NapCat 注入宿主 |
| **NapCatQQ** | **`NapCat.Onebot 4.18.41`**（OneBot **v11**） | 通过 `NapCatWinBootHook.dll` + `NapCatWinBootMain.exe` 注入 |
| 启动方式 | `deps\napcat-old\start-napcat-standalone.bat`（独立版，不需要管理员）；旧注入版走计划任务 `DSH-Feiyu-NapCat` | 插件按 `qq.napcat_dir` 自动挑启动器，面板「启动 QQ 服务」就是它 |
| HTTP 上报 | `http://127.0.0.1:8080/onebot`，`messagePostFormat=array` | qq-server 的入口 |
| 验证 | `curl http://127.0.0.1:3000/get_version_info` | 应返回 `"app_version":"4.18.41"` |

> NapCat 挂了的表现：`/health` 里 `napcat.ok=false`、`qq-server.log` 每 30s 报「网关不通」。
> 修复：面板首屏的待处理清单会报「QQ 开关开着，但进程没在跑」，点「重启 QQ 通道」即可；命令行等价物是重新运行那个启动脚本。

---

## 三、抖音通道

| 组件 | 版本 | 说明 |
|---|---|---|
| **Python** | `3.12.0`（独立 venv） | `<仓库>\deps\douyin\.venv\Scripts\python.exe`（`feiyu setup` 建好；路径由 `scripts/merge-feiyu-config.mjs` 写进配置） |
| **patchright** | `1.58.2` | 反检测版 Playwright，抖音用 `patchright.async_api` |
| **requests** | `2.32.3` | 下载/上传 |
| **loguru** | `0.7.3` | 日志 |
| **opencv-python** / **numpy** | venv 自带（numpy 1.x） | 视频帧处理 |
| **qrcode** / **segno** | venv 自带 | 扫码登录 |
| **social-auto-upload** | 本机包（`social_auto_upload`） | 抖音页面上传/互动骨架 |
| **Chrome** | `156.0.8078.47` | patchright 用它的内核；CDP 模式用 `--remote-debugging-port=9222` |

脚本：`douyin_interact.py`（子命令 `feed / comments / comment / reply / comment-reply / self-info / my-videos / dm-send / dm-read / dm-list / login / cdp-start`）

> 登录态：`~/.feiyu-ai/douyin-cookies.json`（`node tools/feiyu.mjs douyin login` 扫码生成）；自己的 `sec_uid` 由 `feiyu douyin self` 读出并缓存到 `~/.feiyu-ai/douyin-self.json`。

---

## 四、微信通道

| 组件 | 版本 | 说明 |
|---|---|---|
| **Python** | `3.12.0`（独立 venv） | `<仓库>\deps\wechat\.venv\Scripts\python.exe`（`feiyu setup` 建好，路径由 `scripts/merge-feiyu-config.mjs` 写进配置） |
| **微信 PC 客户端** | 4.x（UI 自动化） | — |
| **uiautomation** | `2.0.29` | 读窗口控件、点按输入 |
| **comtypes** | `1.4.17` + **pywin32** `312` | COM / 窗口句柄 |
| **psutil** | `7.2.2` | 进程探活 |
| **Pillow** | `13.0.0` | 图片消息 |

脚本：`wechat/wechat_bot.py`（本仓库自带副本；跑的是配置里 `wechat.script` 指的那份）

---

## 五、语音克隆（说话 / 语音条）

| 组件 | 版本 | 说明 |
|---|---|---|
| **GPT-SoVITS** | 当前实测 commit `59c4468`（见 `docs/REPRODUCE.md`；更早记录是 `b4570b8`） | 自己 clone 到任意位置（例：`<你的目录>\GPT-SoVITS`） |
| 关键依赖 | `numpy<2.0`、`librosa==0.10.2`、`pytorch-lightning>=2.4`、`gradio<5`、`ffmpeg-python` | 见 `requirements-tts.txt` |
| API 服务 | `api_v2.py` → `http://127.0.0.1:9880/tts` | 插件启动时自动拉起 + 每 60s 探活 |
| 零样本参考音 | `models\<音色名>\<音色名>.wav`（+ `prompt_text`/`prompt_lang`），路径填进 `voice.ref_audio_path` | 参考文本必须和音频说的一致（`selftest` 会核对） |
| 训练权重（可选） | `models\sunshine_girl\{sunshine_girl.ckpt, .pth}` | 训练过的音色，换成 `sovits_path`/`gpt_path` |
| 调用链 | `qq-server` 摇中语音 → `lib/tts.mjs` POST `/tts` → 得 wav → NapCat `record` 段发出 | 失败自动降级纯文字 |

发送段：`{ "type": "record", "data": { "file": "<wav>" } }`

---

## 六、唱歌（原创 / 翻唱）

**诚实说明**：GPT-SoVITS 是**说话**引擎，不是歌声合成（本机没装 SVC 引擎）。所以：

| 模式 | 实现 | 命令 |
|---|---|---|
| **原创** | 用 GPT-SoVITS 按"说唱/旋律"的节奏念白式合成 + WAV 拼接调音（`lib/sing.mjs` 自带 RIFF/PCM16 读写） | `feiyu sing "主题"` |
| **翻唱** | 真歌 → **yt-dlp** 取音轨 → **ffmpeg** 转 44.1k 双声道 → **RVC** 换她的音色 → ffmpeg 混回伴奏 | `feiyu sing cover "歌名"` |

| 组件 | 版本 | 位置 |
|---|---|---|
| **RVC（Retrieval-based-Voice-Conversion-WebUI）** | 自行部署 | 自己 clone 到任意位置（例：`<你的目录>\RVC`） |
| Python | `3.12.0`（RVC 自己的 venv，路径填进 `rvc.python`） | — |
| **torch / torchaudio** | `2.7.1+cu128` | CUDA 12.8 |
| **faiss-cpu** | `1.15.1` | 检索索引 |
| **librosa** | `0.10.2.post1` | 特征 |
| **numpy** | `1.26.4` | — |
| **soundfile** | `0.14.0` | 读写 |
| **praat-parselmouth** | `0.4.7` | F0 |
| **yt-dlp** | `2026.10.21` | 取源歌 |
| **ffmpeg** | `7.1+`（GPT-SoVITS runtime 自带，或系统安装） | 路径填进 `rvc.ffmpeg` / `video.ffmpeg`，或放进 PATH |
| **ffprobe** | RVC 自带 | 与 ffmpeg 同目录 |
| 她的音色模型 | RVC `assets\weights\<名字>.pth`（训练产物，各轮次 `_e50/_e100/…`） | v2 40k |
| 底模 | `assets\pretrained_v2\{f0G40k,f0D40k,f0G48k,f0D48k}.pth` | RVC 预训练 |

产物落在她的工作目录，可直接发 QQ（`sendQQ` 用 NapCat `record` 段）。

---

## 七、生图 / 表情包

| 用途 | 模型 / 服务 | 版本或标识 | 归属 |
|---|---|---|---|
| **形象锁定编辑**（表情包、视频分镜） | `Qwen/Qwen-Image-Edit-2509` | 硅基流动 API | `imageGen.model` |
| **兜底文生图**（不进图库） | `flux`（Pollinations） | `image.pollinations.ai` | 免费、无需 key |
| **视觉理解**（看图说话、判断形象是否一致） | `Qwen/Qwen3-VL-8B-Instruct` | 硅基流动 API | `vision.model` |
| 参考图上传（Pollinations 需要公网 URL） | `tmpfiles.org` API | — | 60 分钟过期自动重传 |
| 本地文字贴纸 | Pillow 画的 PNG | `tools/lib/sticker_render.py` | 不联网 |

**根本形象链**：`~/.feiyu-ai/sticker-ref.jpg` + `sticker-refs/ref-{哭,举手,得意,微笑}.jpg`（按文案情绪自动挑）→ 硅基 `images/generations`（`image: <dataURI>`）→ 存 `~/.feiyu-ai/stickers/<标签>/sf-*.jpg`

规则（写进代码了）：

- `sf-*` = 硅基 + 参考图 → **只发这种**
- `px-*` = Pollinations 兜底 → **永不入库、永不发送**
- `pickSticker()` 过滤 `px-`；`autoTag()` 认不出情绪只在「开心/无语/比心」里选

成本参考：`≈¥0.25/张`（1024px，带中文气泡）。

---

## 八、做视频（produce 投稿包）

| 环节 | 实现 | 依赖 |
|---|---|---|
| 1. 策划 | DeepSeek `deepseek-chat` 出脚本/分镜 | `llm` |
| 2. 配图 | 硅基 `Qwen-Image-Edit-2509`（锁她的形象）× N 张 | `imageGen` |
| 3. 旁白 | GPT-SoVITS `/tts` 念旁白（她的音色） | `voice` |
| 4. 成片 | **ffmpeg** 图片序列 + 音频 → mp4 | `video.ffmpeg`（留空则用 `rvc.ffmpeg`，再退到 PATH） |
| 5. 落地 | `~/.feiyu-ai/douyin-posts/<日期-标题>/`（`img-*.jpg` + `narration.wav` + `video.mp4` + 文案） | — |
| 6. 发布 | **她不能自己发** —— 成片等你在面板点发布 | 设计如此 |

```bash
node tools/feiyu.mjs produce ["主题"]     # 每天有额度（douyin.produce.dailyMax）
```

---

## 九、上网（她自己的手脚）

| 组件 | 版本/端点 | 说明 |
|---|---|---|
| 搜索引擎 | Bing（`cn.bing.com`）+ DuckDuckGo（`html.duckduckgo.com`） | 双源兜底，抓不到就换 |
| 网页抓取 | `fetch` + 本地代理 | Clash `http://127.0.0.1:7897` |
| 常驻进程 | `feiyu.mjs web roam`（`web.roam.enabled`） | 完全自由开着时死了自动拉起（60s） |
| 记忆 | 搜索/读页/写小说/自我升级 全部 `remember(platform=web)` | 面板可见、可作为她的"行为记忆" |

---

## 十、端口一览

| 端口 | 谁 | 必需 |
|---|---|---|
| `8080` | `qq-server`（OneBot 上报入口） | QQ 通道 |
| `8095` | `douyin-dm-server`（抖音私信陪聊） | 抖音私信 |
| `3000` | NapCat HTTP | QQ 通道 |
| `9880` | GPT-SoVITS `api_v2.py` | 语音 / 唱歌 / 视频旁白 / ESP32 下行 |
| `8765` | feiyu ESP32 网关（小智 OTA + WebSocket，插件进程内） | 小智 ESP32 通道 |
| `9222` | Chrome CDP（可选，抖音真发评论用） | 可选 |
| `7897` | Clash / 系统代理 | 生图兜底、上网 |
| `65466` | DSH Web GUI（每次重启会变） | — |

---

## 十一、安装顺序（一条命令 + 向导）

```powershell
# 0) 前置：DSH 桌面端 + Node 24（DSH 自带）+ Python 3.12（只有抖音/微信环境需要）

# 1) 装插件（<本仓库路径> 换成你 clone 到的地方）
dsh plugin --profile desktop add "link:<本仓库路径>"
#    重启 DSH → 设置里出现「🐟 大肥鱼」

# 2) 装本地环境：查缺什么、只装缺的（NapCat / 抖音 / 微信，可重复跑）
node tools/feiyu.mjs setup --dry-run    # 先看会装什么
node tools/feiyu.mjs setup

# 3) 打开面板，首屏「待处理」清单就是剩下的步骤
#    每条都写着「需要人来做」还是「面板里可一键修复」；向导按平台走「选平台 → 填必填 → 测试 → 启用」
#    - B站：粘 SESSDATA / bili_jct / buvid3
#    - QQ：扫码登录 NapCat，再在 onebot11_<QQ号>.json 启用 127.0.0.1:3000
#    - 抖音：node tools/feiyu.mjs douyin login 扫码
#    - 微信：先在 PC 版微信客户端登录
#    - 大脑：填 llm.api_key

# 4) 复查：命令行与面板同一套探针
node tools/feiyu.mjs doctor

# 5) 完整体检（真打一次 B站 nav，最长约 90 秒）
node tools/feiyu.mjs selftest
```

可选组件（语音 / 唱歌 / 生图 / 视频 / ESP32）各自的版本与来源见上面第二～九节；装好后 `doctor` 会自动把它们纳入清单，缺路径的条目会直接告诉你配置里该改哪个键。

验证清单（一条条打勾即可）：

```powershell
node tools/feiyu.mjs doctor                   # 没有 blocker
node tools/feiyu.mjs doctor --json            # 机器可读，与面板 /api/doctor 同形状
node tools/feiyu.mjs selftest                 # 全绿
curl http://127.0.0.1:8080/health             # napcat.ok=true
curl http://127.0.0.1:8095/health             # failStreak=0
curl http://127.0.0.1:8765/xiaozhi/ota/       # ESP32 网关返回 OTA JSON（WS 才校验 Bearer token）
node tools/feiyu.mjs mem stats                # episodes/facts/lore 都有数
node tools/feiyu.mjs mem recallall --chat qq:<你的号>   # 跨通道记忆块能装配出来
npm test                                      # 全量套件（缺外部依赖的会标 SKIP 并打印装法）
```

---

## 十二、模型/服务一览（改配置时对照）

| 配置键 | 当前值 | 作用 | 换掉会怎样 |
|---|---|---|---|
| `llm.model` | `deepseek-v4.1-flash-1017` | 所有实时对话 | 关掉 `params.enable_thinking` 会慢 3~14 倍 |
| `llm.base_url` | `https://maas.qianwenaiapi.com/compatible-mode/v1` | OpenAI 兼容端点 | 可换任何兼容服务（含本地 vLLM）；主挂自动落 `llm.fallback` |
| `vision.model` | `qwen3-vl-plus` | 看图（表情包形象校验、图片消息理解） | 换更强的 VL 更准；主挂自动落 `vision.fallback` |
| `imageGen.model` | `Qwen/Qwen-Image-Edit-2509`（另有三段兜底：`imageGen.qwen.model` → Pollinations） | 锁形象生图 | 换成纯文生图会丢形象一致性 |
| `imageGen.refImage` | `~/.feiyu-ai/sticker-ref.jpg` | 根本形象 | 换图 = 换她的长相 |
| `voice.sovits_url` | `http://127.0.0.1:9880/tts` | 说话 | — |
| `voice.ref_audio_path` | 空（自己填） | 零样本参考音 | 换音色 |
| `voice.prompt_text` | 参考音的原话 | GPT-SoVITS 需要 | 必须与参考音一致 |
| `rvc.ffmpeg` | 空（自己填） | 翻唱/视频合成 | 换成系统 ffmpeg 也行 |
| `rvc.python` | 空（自己填） | RVC 推理 | — |
| `web.proxy` | `http://127.0.0.1:7897` | 生图兜底/上网 | 国内直连会被墙（实测 HTTP 000） |

---

## 十三、常见失败与真因

| 现象 | 真因 | 处置 |
|---|---|---|
| 表情包出来不是鲸鱼娘 | 硅基失败走了 Pollinations 兜底 | 看 `~/.feiyu-ai/imggen.log`；`sf-` 才是根本形象 |
| 语音没声音 | GPT-SoVITS 9880 没起 | 插件会自动拉；或手动 `python api_v2.py` |
| 翻唱跑一半失败 | yt-dlp 取不到源 / ffmpeg 路径不对 | `feiyu sing cover "歌名" --url <直链>` 绕开搜索 |
| 生图 502 / 超时 | 硅基额度或网络 | 会回落 Pollinations（只作临时图，不入库） |
| 抖音评论"发成功"却没内容 | 新号在**别人**视频下回复被审核吞 | 先在自己作品下互动；或等号养起来 |
| 抖音私信不回 | `failStreak` 上升 / 抓不到新消息 | `curl 8095/health`，看 `douyin-dm.log` 里「主人：」 |
| 完全自由不动 | ① 摇号没中 ② 模型额度 429 | `feiyu-freedom.json` / 会话最后几帧 |
| QQ 服务在跑却不回 | NapCat 掉了（`napcat.ok=false`） | `schtasks /Run /TN "DSH-Feiyu-NapCat"` |
| ESP32 连不上网关 | ① 防火墙没放行 8765 ② `esp32.enabled=false` ③ 板子 OTA_URL 里的 IP 不是本机 WLAN 地址 | 管理员加防火墙规则；`curl 127.0.0.1:8765/xiaozhi/ota/` 自测；设置页看 `publicHost` |
| ESP32 WS 401 | 板子 token 与 `feiyu.config.json` 的 `esp32.token` 不一致（改过配置/换过机器） | 设置页复制新 OTA URL 重新烧录，或把 token 写进固件配置 |
| ESP32 有转写没回复 | ASR 可用但 TTS 挂了（9880 没起） | 看通道日志 `ttsFirstMs` 缺失；起 GPT-SoVITS |
| ESP32 完全没声音 | `asrAvailable=false` 时 qa 管线降级为 echo（只回声不回答） | 确认 voice-input bundle 已启用、SenseVoice 模型已缓存 |
| ESP32 播放中打断不了 | 板子无 AEC，播放期间不上行音频 | 用唤醒词或 BOOT 键打断（走标准 `abort`），不是 bug |

---

## 十四、磁盘占用参考（本机实测）

| 目录 | 大小 | 说明 |
|---|---|---|
| GPT-SoVITS 目录 | 数 GB | 含 runtime + 底模 |
| RVC 目录 | 数 GB | torch cu128 + 底模 + 她的 .pth |
| `deps\douyin` | 数百 MB | patchright + venv + 本地 Chromium |
| `~/.feiyu-ai` | 数十 MB | 记忆 / 表情 / 日记 / 凭据 |
| `~/.dsh/sessions` | 随聊天增长 | 她的会话（完全自由痕迹） |
