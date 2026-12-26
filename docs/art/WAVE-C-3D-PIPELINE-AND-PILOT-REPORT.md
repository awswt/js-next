# Wave C（轨道 3）3D 离线压缩管线与云霄/美猴王/孟获试点报告

> 对应分支：`feat/wave-c-3d-pipeline-pilot`（worktree：`E:\google\workspace\js\worktrees\wave-c-3d-pipeline-pilot`）
> 压缩工具：`@gltf-transform/cli@4.5.1 optimize`（零 Draco / Meshopt，保留骨骼、蒙皮与节点动画，贴图统一 WebP 512）
> 复现脚本：[`apps/client/scripts/compress-3d-upgrade-assets.mjs`](../../apps/client/scripts/compress-3d-upgrade-assets.mjs)
> 结构化数据：[`docs/art/wave-c-3d-pipeline-report.json`](./wave-c-3d-pipeline-report.json)

## 1. 全量离线压缩与体积测算（仓外 staging，未提前塞入 Git LFS）

> 压缩产物暂存于仓外 `E:\google\workspace\js\art\unified_upgrade_runs\_compressed_staging\`，严守串行红线：待阶段 2（4×4 坐标与灵兽回放）和阶段 3（主角 3 进阶形态 + 53 将入表）合入后再按分档批量入库。

| 资产域 | 批次数 / 文件数 | 原始体积 | 压缩后体积 | 降幅 | 失败数 |
| --- | --- | --- | --- | --- | --- |
| 核心战场与杂项场景（`batch_05c_scenes_and_misc_fx`） | 33 套 GLB | 149.43 MB | 12.69 MB | −91.5% | 0 |
| 征战章节场景（`batch_07b_campaign_fx`） | 63 套 GLB | 563.47 MB | 48.69 MB | −91.4% | 0 |
| **场景合计** | **96 套 GLB** | **712.90 MB** | **61.38 MB** | **−91.4%** | **0** |
| 武将共享骨架（`_shared_rigs`，覆盖 405 武将映射） | 136 套 GLB | 201.89 MB | 82.18 MB | −59.3% | 0 |

说明：`batch_02_female_heroes`（49）、`batch_02b_protagonist_forms`（10）、`batch_03_male_heroes`（346）合计 405 个目录存放的是 2D 升级头像与立绘（不含 GLB），3D 骨骼模型实际去重集中在 `_shared_rigs/` 共 136 套。

## 2. 3 名试点武将真机原型（用户当前上阵阵容：云霄、美猴王、孟获）

| 武将 | `heroId` | 真实骨架 `stem` | 骨数（最大单 Skin） | 原始 / 压缩体积 | 动画映射（`idle / attack / ultimate / hit / die`） | 契约状态 |
| --- | --- | --- | --- | --- | --- | --- |
| 云霄 | `hero_gen_276` | `swordmaster03` | 21 骨（8 clips） | 363 KB → 227 KB（−37.5%） | `stand / attack01 / attack02 / damage / dead` | 就绪 |
| 美猴王 | `hero_gen_3007` | `monkey01b` | 35 骨（7 clips） | 707 KB → 439 KB（−37.8%） | `stand / attack01 / attack02 / damage / dead` | 就绪 |
| 孟获 | `hero_gen_90` | `beastrider01b` | 30 骨（7 clips，3 skins） | 1,200 KB → 495 KB（−58.8%） | `stand / attack01 / attack02 / damage / dead` | 就绪 |

- **试点合计**：`2.22 MB → 1.13 MB`（−48.9%），全部落盘于 `apps/client/public/assets/models/heroes_pilot/`，单文件均 ≤ 1 MB。
- **A/B 切换开关**：默认对这 3 名试点武将启用；URL 加 `?pilot3d=0` 或 `localStorage.setItem('js_pilot_3d', '0')` 可立即回退 15 骨基线对比。

## 3. 提前排雷发现的 4 类高危问题（已修复或登记清单）

1. **孟获 `beastrider01b` 的 `clips[0]` 是 `dead`**：旧 `HeroGlbCache.ts` 在找不到 `idle` 时会盲目回退 `animations[0]`，导致孟获站场时循环播放死亡躺倒动画。已引入 `HERO_GLB_CLIP_ALIASES` 别名表修复（`stand -> idle`、`attack01 -> attack`、`attack02/04 -> ultimate`、`damage/blow -> hit`、`dead -> die`）。
2. **新旧模型比例与接地原点差异悬殊**：云霄与美猴王根节点带 `0.01` 缩放（世界高约 `0.017m`），孟获原始包围盒高达 `12.87m` 且最低点在 `-5.71m`。已在 `HeroGlbCache.ts` 新增 `normalizeHeroGlbInstance`（首帧骨骼顶点采样包围盒，统一缩放到目标身高并精确接地至 `Y=0`）。
3. **显存与 Mixer 缓存回收**：在 `BattleUnitNode.tsx` 卸载清理中补齐 `mixer.uncacheRoot(mixer.getRoot())`，并增加 `analyzeHeroGlbSkeleton` 估算单实例 GPU 贴图显存；在 `hero3d-animator.ts` 增加 `computeGlbActionTimeScale` 将原版不同长度 clip 安全对齐到动作节奏（钳制 `0.55..2.2`）。
4. **全量 Wave A4 前置风险清单**（完整明细见 JSON 报告）：
   - **13 个不完整骨架**：0 动画（`cy`、`heroine03`、`jinjiaob`、`yinjiaob`、`zhaoyun02`）；仅 `dead`（`hero1`、`hero1_black`、`heroine01`）；缺 `idle`/`hit`/`die`（`duezhenren`、`honghaierb`、`julinshen`、`nvwa`）；非标准动画且无蒙皮（`huluwa7`，影响 7 名武将）。
   - **17 个超 1 MB 骨架**（最高 `jtc` 2.00 MB、`kqmw` 1.81 MB、`zl` 1.75 MB）：建议 Wave A4 阶段对超预算骨架改用 WebP 256 或归入 `cdn` 分档按需拉取。
