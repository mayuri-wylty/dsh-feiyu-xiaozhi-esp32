# 归档

这里的文档**不再维护**，只在需要追溯"当时为什么这么做"时翻。里面写的路径、命令、机器环境都是当时的，不要照着执行。现行文档见 [../README.md](../README.md)。

| 文档 | 当时是什么 | 为什么归档 |
|---|---|---|
| [HANDOFF.md](HANDOFF.md) | 2026-10-25 的项目交接书（含 40 余条「踩坑铁律」） | 路径与环境是上游作者机器的；功能清单已被根目录 README 取代。踩坑部分仍有参考价值 |
| [brain/](brain/) | 2026-10-29 的"脑"重构论证与方案（审计、设计、跨端一致、在场、最终方案、交接） | 方案已落地为 `tools/brain/` 与八层记忆；现行设计见 [../2026-11-26-memory-8-layers-design.md](../2026-11-26-memory-8-layers-design.md) |
| [2026-11-18-plugin-feature-design-review.md](2026-11-18-plugin-feature-design-review.md) | 8 维度并行评审的 100 条发现（230 KB） | 已归并为 [../2026-11-18-improvement-requirements.md](../2026-11-18-improvement-requirements.md)，本文只作证据 |
| [2026-12-02-refactor-plan.md](2026-12-02-refactor-plan.md) | 自动化/易用性重构的 DAG 执行计划（T00～T13） | 全部任务已完成并合入 |

`brain/` 内六份文档的先后关系：`BRAIN-AUDIT`（取证）→ `BRAIN-DESIGN`（器官设计）→ `BRAIN-UNITY`（跨端一致）→ `BRAIN-PRESENCE`（在场事故）→ `FEIYU-BRAIN-PLAN`（最终方案）+ `FEIYU-BRAIN-HANDOFF`（交接）。

## 已删除（需要时用 git 找回）

| 文件 | 删除原因 |
|---|---|
| `FIXLOG-2026-10-25.md` | 单日修复流水账，改动本身都在提交历史里 |
| `HANDOFF-2026-10-27-第19轮.md` | 一次性的"现在卡在哪"交接，写的是上游作者机器；其中的踩坑条目已在 `HANDOFF.md` §7 |
| `docs/2026-11-12-esp32-asr-tts-cloud-plan.md` | 已执行完的 DAG 任务拆分，设计结论都在同名 `-design.md` |

找回示例：`git log --diff-filter=D --follow -- FIXLOG-2026-10-25.md`，再 `git show <提交>^:FIXLOG-2026-10-25.md`。
