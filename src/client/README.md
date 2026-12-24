# `src/client/` — 大肥鱼（DeepSeek 拟人化蓝鲸伴侣）前端工程源码

本目录采用现代 **ESM + JSX + 原生 CSS** 模块化开发，由根目录 [`scripts/build-client.mjs`](../../scripts/build-client.mjs) 通过 `esbuild` 编译并压缩为单一 DSH 兼容产物 [`client.js`](../../client.js)（运行期仅 `require("react")`，零额外运行时依赖）。

## 目录结构

```
src/client/
  index.js                 # DSH 插件入口（slots/layout 注册 + 单一 <style> 注入 + __test 导出）
  lib/
    jsx-shim.js            # 编译期 React.createElement / Fragment 垫片
    react.js               # React Hooks 导出封装
    api.js                 # /dsh-feiyu/api/* JSON 与 WAV 音频请求工具
    audio.js               # WebAudio 水声合成 + 真实 RMS 嘴型同步播放器 + 16k WAV 麦克风录音器
    store.js               # 跨槽位全局共享 Store（世界/记忆/设置热缓存 + 单例 SSE 宽限复用）
    utils.js               # 物理插值、情绪色板、主题探测、宿主跳转等工具
  styles/
    tokens.css             # 深海钴蓝 × 冰瓷双主题光学 Token（WCAG AA 4.5:1+）
    base.css               # 原子控件、开关、分段器、Tooltip、二次确认弹窗与命令舱
    stage.css              # 「大肥鱼 · 世界」环境叙事舞台、零静置功耗动效与 360–1100px 容器查询
    memory.css             # 「大肥鱼 · 记忆」天文星图、时光胶片与自我画像样式
    settings.css           # 「大肥鱼 · 设置」两层紧凑工作台与 Bento 网格
  components/
    Primitives.jsx         # WhaleIcon / Card / ChannelCard / Toggle / Segmented / DangerZone / ReleaseGateDialog
    CommandPalette.jsx     # ⌘K / Ctrl+K 全局快捷命令舱
  stage/
    WhalePlushRig.jsx      # Track 1 默认形象：大肥鱼 DeepSeek 拟人化蓝鲸女仆立绘（21 情绪 + 声纹光晕 + 白饭碗）
    AvatarStage.jsx        # 三轨形象舞台（女仆立绘 / 2.5D 自定义立绘 / 桌面 GPU Live2D）
    AmbientCanvas.js       # 零静置功耗按需唤醒水面粒子画布（静置 0 rAF）
    StageDrawers.jsx       # 21 表情衣橱、派活、通道抽屉（含 ESP32 延迟瀑布）与手账抽屉
    StagePage.jsx          # 「大肥鱼 · 世界」主页面
    stageData.js           # 21 情绪定义、演示快照与零写守卫
  memory/
    galaxyPhysics.js       # 确定性力导向物理（自动冷却休眠）+ 四象限防重叠标签算法
    GalaxyCanvas.jsx       # Canvas 2D 高清星图（支持拖拽、缩放、点击与 4 种引力场）
    MemoryPage.jsx         # 「大肥鱼 · 记忆」星海 / 时光胶片 / 自我与提醒 + 跨屏“拉去世界聊”
    memoryData.js          # 演示星海数据与零写守卫
  settings/
    connections.js         # 五通道连接状态与扫码/Cookie 登录流
    ChannelCards.jsx       # B站 / 抖音 / QQ / 微信通道卡片
    Esp32Card.jsx          # 小智 ESP32 通道卡与云端 ASR/TTS（Esp32Providers）
    GeneralCards.jsx       # 主人 / 大脑 / 音色（含浏览器原地试听）/ 角色设定 / 自由与实验区
    WizardPanel.jsx        # 分步配置向导
    SettingsPage.jsx       # 「大肥鱼 · 设置」单请求聚合（/settings/bootstrap）工作台
```

## 构建与校验命令

```bash
# 重新编译 client.js
node scripts/build-client.mjs

# 校验 client.js 与 src/client/ 一致（CI 与发布必跑）
node scripts/build-client.mjs --check

# 运行全量 115 套自动化测试
node tools/run-tests.mjs

# 运行 ESP32 无硬件模拟端到端测试（13 场景）
node test/esp32-sim/run.mjs

# 运行真机 Headless Edge 双主题多视口截图与 CDP P4/P5/P6 性能基准
node test/ui-shots/verify-v2.mjs
```
