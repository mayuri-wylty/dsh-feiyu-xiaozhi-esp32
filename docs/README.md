# 文档索引

仓库根目录只放三份：[README.md](../README.md)（项目总览）、[DEPLOY.md](../DEPLOY.md)（部署与依赖清单）、`AGENTS.template.md`（运行时模板，由 `lib/scheduler.js` 读取，不是给人看的文档）。其余文档都在这里。

## 按场景找文档

| 我想… | 看这个 |
|---|---|
| 装环境、复现一套能跑的机器 | [REPRODUCE.md](REPRODUCE.md)（版本总表）→ [../DEPLOY.md](../DEPLOY.md)（各通道依赖与装法） |
| 接硬件、烧固件 | [HARDWARE.md](HARDWARE.md) → [firmware-boundaries.md](firmware-boundaries.md)（哪些改动要重烧） |
| 日常使用 ESP32 语音终端 | [esp32-channel-manual.md](esp32-channel-manual.md) |
| 使用设置面板 | [frontend-manual.md](frontend-manual.md) |
| 给设备屏幕换形象 | [ESP32-AVATAR.md](ESP32-AVATAR.md) |
| 查某个版本改了什么 | [CHANGELOG.md](CHANGELOG.md) |

## 设计与契约（改对应模块前先读）

| 文档 | 内容 |
|---|---|
| [2026-11-12-connection-center-contract.md](2026-11-12-connection-center-contract.md) | 连接中心前后端契约（`lib/connections*.js`、面板连接中心卡） |
| [2026-11-30-platforms-avatar-contract.md](2026-11-30-platforms-avatar-contract.md) | 平台开关与 ESP32 形象包契约 |
| [2026-11-12-esp32-asr-tts-cloud-design.md](2026-11-12-esp32-asr-tts-cloud-design.md) | ESP32 云端 ASR/TTS 可配置设计 |
| [2026-11-26-memory-8-layers-design.md](2026-11-26-memory-8-layers-design.md) | 八层统一记忆设计 |
| [2026-11-26-memory-8-layers-rollout.md](2026-11-26-memory-8-layers-rollout.md) | 八层记忆的灰度、开关与回滚 |

## 实测记录（被代码注释引用，别删）

| 文档 | 内容 |
|---|---|
| [spikes.md](spikes.md) | 第五通道 Spike 结论（`publicHost` 选网卡规则见 §A3） |
| [esp32-tts-bench.md](esp32-tts-bench.md) | TTS provider 首包延迟对比；流式默认值的依据 |
| [../scripts-esp32/env.md](../scripts-esp32/env.md) | 2026-11-10 环境快照（`REPRODUCE.md` 的版本取自这里） |

## 待办

| 文档 | 内容 |
|---|---|
| [2026-11-18-improvement-requirements.md](2026-11-18-improvement-requirements.md) | 改进需求清单 R-01～R-20。其中一部分已被 12-02 重构覆盖，尚未逐项核对完成状态 |

## 归档

已完成或已被取代的历史材料，见 [archive/README.md](archive/README.md)。
