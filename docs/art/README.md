# 美术与音频文档统一管理（`docs/art/`）

> 本目录是「美术 + 音频」方向的**唯一权威文档入口（SSOT）**，位于 `E:\google\workspace\js\js-next\docs\art\`。不再在 `E:\google\workspace\js\art\` 维护重复 `.md` 副本。

## 1. 现行文档索引

| 文档 | 定位 | 效力说明 |
| --- | --- | --- |
| [UNIFIED_ART_UPGRADE_PLAN.md](UNIFIED_ART_UPGRADE_PLAN.md) | **当前首要执行基线**：原版 3D 武将/灵兽/战斗特效/2D 立绘与 UI 图标「极致原模翻新」全自动管线与批次验收记录 | 现行生产唯一执行规范（覆盖早期 Hunyuan3D 重建方案，见 `ADR-20261226-05`） |
| [ART_SEMI_AUTO_REFINEMENT_SPEC.md](ART_SEMI_AUTO_REFINEMENT_SPEC.md) | 质量红线、分产线独立审批账本（D-04）、7.5 头身清透东方仙侠画风裁决（D-06）与机检门禁 | 现行质量与画风治理基线（3D 产线已衔接至 `UNIFIED_ART_UPGRADE_PLAN.md`） |
| [art-bible.md](art-bible.md) | 美术圣经：视觉总锚、品阶权重阶梯、命名规范与三渲二审美标准 | 上游美学基线（早期 Hunyuan3D/15 骨重建条目已由原模翻新方案演进替代） |
| [sound-bible.md](sound-bible.md) | 声音圣经：甲方案「玉磬开声 · 金铁落拍 · 丝弦收尾」、混音组与预算 | 上游音频基线 |
| [hero-visual-pipeline.md](hero-visual-pipeline.md) | 客户端视觉资产导入契约、选型/降级逻辑与运行包 Schema | 现行工程接入规范 |
| [../audio/sfx_v2_README.md](../audio/sfx_v2_README.md) | `sfx_v2` 音效包（已扩充至 126 条）与复验脚本说明 | 现行音效工程说明 |

- **上游项目文档**：[`../ART_DIRECTION.md`](../ART_DIRECTION.md)（含 2026-12-25「象牙宣纸 × 琉璃星穹」UI 双轨视觉令牌）、[`../DESIGN.md`](../DESIGN.md)。
- **已归档历史文档**（只读参考）：[`../archive/art/STATUS_REPORT.md`](../archive/art/STATUS_REPORT.md)、[`../archive/art/AUDIT_2026-12-18_美术音频资产独立审计.md`](../archive/art/AUDIT_2026-12-18_美术音频资产独立审计.md)、[`../archive/art/DSH_ART_V2_KICKOFF_HANDOFF.md`](../archive/art/DSH_ART_V2_KICKOFF_HANDOFF.md)。

## 2. 管理规则

1. **单一真相源**：新增或修订美术/音频规范一律在 `js-next/docs/art/` 内提交，禁止在父目录 `E:\google\workspace\js\art\` 复制同名文档。
2. **索引不写易变数字**：本 README 仅维护文档定位与效力关系，具体批次进度与版本号以各正文为准。
3. **证据留痕**：验收与审计只认可可复现命令、退出码、对比图与真机实测结果，严禁把自动机检通过（`AUTO_PASS`）等同于最终视觉签收。
