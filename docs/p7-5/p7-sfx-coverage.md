# P1-1: `sfx_v2` 音效池与客户端调用覆盖率报告

- 清单路径：`apps/client/public/assets/audio/sfx_v2/manifest.json`
- 清单事件数：`events` = **38**，`aliases` = **1**，`legacyAliases` = **18**，`missing` = **0**
- 客户端 `SFX_CATALOG` 注册事件数：**42**（缺失磁盘 MP3 文件：**0**，未在 `sfx_v2/manifest.json` 注册的 `sfx_v2` key：**0**）
- 客户端直接 `playSfx('...')` 字面量唯一 key 数：**2**（未注册于 `SFX_CATALOG`：**0**）

结论：客户端 `SFX_CATALOG` 全部事件与静态调用 100% 指向真实落盘的 MP3 资产，`sfx_v2` 音效池完整可用。
