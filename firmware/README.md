# firmware

`xiaozhi-esp32/` 是上游 https://github.com/78/xiaozhi-esp32 的原样快照（MIT 许可，见其 `LICENSE`）。

| 项 | 值 |
| --- | --- |
| 上游标签 | `v2.6.0` |
| 上游 commit | `4de00aed740595a8713b01f8332b9b2cf30685bc`（`v2.6.0`，轻量标签） |
| 导出方式 | `git archive v2.6.0`，未做任何修改（仅行尾随本仓库转成 CRLF，见下） |

屏型、OTA 地址、唤醒词不改源码，由 `scripts-esp32/build-firmware.py` 在构建时注入。

本目录带一个 `.gitattributes`（`* -text`），收录时由本仓库添加、不属于上游，用来把快照按原样（CRLF 工作区）入库；除它之外目录内容与上游标签逐文件一致（按 blob SHA 比对，行尾归一化后无差异）。

**不要在本目录里直接构建**：本仓库路径若含中文或其他非 ASCII 字符，CMake 可能崩溃（0xC0000409）。把本目录复制到纯 ASCII 路径（如 `C:\esp32\xiaozhi-esp32`）再构建，构建产物（`build/`、`managed_components/`、`sdkconfig`）会写在那份副本里。构建与烧录步骤见 `docs/HARDWARE.md`。

升级固件时，用新的上游标签重新导出覆盖本目录（保留 `.gitattributes`），并同步更新上表与 `docs/REPRODUCE.md`。
