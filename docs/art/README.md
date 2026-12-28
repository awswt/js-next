# 美术与音频文档统一管理（`docs/art/`）

> 本目录是「美术 + 音频」方向的**唯一权威文档入口（SSOT）**，位于 `E:\google\workspace\js\js-next\docs\art\`。不再在 `E:\google\workspace\js\art\` 维护重复 `.md` 副本。

## 1. 现行文档索引

| 文档 | 定位 | 效力说明 |
| --- | --- | --- |
| [UNIFIED_ART_UPGRADE_PLAN.md](UNIFIED_ART_UPGRADE_PLAN.md) | 离线原模翻新生产方案（v2.1.0，16 批次 / 1,494 项已全部完工） | 现行离线生产参考规范（覆盖早期 Hunyuan3D 重建方案，见 `ADR-20261226-05`） |
| [ASSET-COMPRESSION-AND-LOADING-NORM.md](ASSET-COMPRESSION-AND-LOADING-NORM.md) | **现行 3D/VFX 压缩、全量内置与运行期按需释放规范**（R4-Art 定稿） | 现行入包、共享骨架门禁与显存回收唯一工程规范 |
| [hero-visual-pipeline.md](hero-visual-pipeline.md) | 客户端视觉资产导入契约、选型/降级逻辑与运行包 Schema | 现行工程接入规范 |
| [ART_SEMI_AUTO_REFINEMENT_SPEC.md](ART_SEMI_AUTO_REFINEMENT_SPEC.md) | 质量红线、分产线独立审批账本（D-04）与区分男女 7.5 头身东方仙侠画风裁决（D-06） | 现行画风与审批治理基线 |
| [../3D-ASSET-UPGRADE-SOP.md](../3D-ASSET-UPGRADE-SOP.md) | 3D 美术资产精细化升级落地 SOP（v1.1：对账分桶、贴图哈希去重与档位预算、12 项回归、索引重建） | 待执行工程 SOP，已对齐现行压缩规范与 ADR-20261226-05；开工前须在 `docs/plans/` 落任务单 |
| [art-bible.md](art-bible.md) | 美术圣经：视觉总锚、品阶权重阶梯与战场三渲二可读性标准 | 上游美学参考（早期 15 骨 / Hunyuan3D / 全员丝袜高跟条款已由原模翻新与 D-06 替代） |
| [sound-bible.md](sound-bible.md) | 声音圣经：甲方案「玉磬开声 · 金铁落拍 · 丝弦收尾」、混音组与预算 | 上游音频设计基线 |
| [../audio/sfx_v2_README.md](../audio/sfx_v2_README.md) | `sfx_v2` 音效包（126 条，含原版 88 战斗音效）声学设计与复验说明 | 现行音效工程说明 |

- **上游项目文档**：[`../ART_DIRECTION.md`](../ART_DIRECTION.md)、[`../DESIGN.md`](../DESIGN.md)、[`../REMAINING-PARITY-AND-BACKLOG.md`](../REMAINING-PARITY-AND-BACKLOG.md)。
- **已归档历史文档**（只读参考）：[`../archive/art/STATUS_REPORT.md`](../archive/art/STATUS_REPORT.md)、[`../archive/art/AUDIT_2026-12-18_美术音频资产独立审计.md`](../archive/art/AUDIT_2026-12-18_美术音频资产独立审计.md)、[`../archive/art/DSH_ART_V2_KICKOFF_HANDOFF.md`](../archive/art/DSH_ART_V2_KICKOFF_HANDOFF.md)。

## 2. 管理规则

1. **单一真相源**：新增或修订美术/音频规范一律在 `js-next/docs/art/` 内提交，禁止在父目录 `E:\google\workspace\js\art\` 复制同名文档。
2. **索引不写易变进度**：本 README 仅维护文档定位与效力关系，具体运行期实盘规模以 [`ASSET-COMPRESSION-AND-LOADING-NORM.md`](ASSET-COMPRESSION-AND-LOADING-NORM.md) 为准。
3. **证据留痕**：验收与审计只认可可复现命令、退出码、对比图与真机实测结果，严禁把自动机检通过等同于最终视觉签收。
