# 3D 资产压缩、全量内置与运行期按需释放规范（R4-Art 定稿）

> 适用范围：`apps/client/public/assets/vfx/**`、`public/assets/models/**` 及后续新增 3D 场景/角色/特效资产。
> 压缩工具：`@gltf-transform/cli@4.5.1`（`optimize`，**禁用 Draco / Meshopt**，移动端零额外解码依赖）。
> 策略更新（2026-12-27）：经用户拍板取消 APK 体积硬上限，**全部 16 批次翻新资产（含 63 套章节战场、23 套通用战场与 780/780 套翻新 VFX）已全量压缩内置入包**；客户端运行期严格执行「按需解码加载 + 退场 `dispose` 释放 + 共享资源防误释放」策略，保护 WebView 110 显存稳定。

---

## 1. 压缩参数口径（`optimize`）

| 参数 | 取值 | 说明 |
| --- | --- | --- |
| `--compress` | `false` | 禁用 Draco / Meshopt，不引入额外解码器 |
| `--texture-compress` | `webp` | 统一 WebP 贴图压缩（VFX/场景默认 `256`，角色骨架/灵兽默认 `512`） |
| `--join` / `--flatten` / `--instance` / `--palette` / `--simplify` | `false` | 100% 保留原版骨骼、蒙皮权重、节点动画与原始层级语义 |
| 伴随元数据 `.meta.json` | 精简保留 | 保留 `mainClip`、`hasDissolveAlpha`、`clips`、`materials`、`particleSystems`、`legacyParticles`、`trails`、`nodeTransformClips`、`particleTexFileMap` |

单文件压缩命令示例：
```powershell
node node_modules/@gltf-transform/cli/bin/cli.js optimize <src.glb> <dst.glb> `
  --compress false --texture-compress webp --texture-size 256 `
  --join false --flatten false --instance false --palette false --simplify false
```

---

## 2. 当前实盘资产目录与规模（2026-12-27 实测）

| 目录（`apps/client/public/assets/`） | 内容说明 | 实测规模（Git LFS） | 运行期加载策略 |
| --- | --- | --- | --- |
| `models/battle_scenes/battle/` | 通用战场场景（`batch_05c`） | 23 文件，5.67 MB | 按战斗模式动态按需加载，退战 `dispose` |
| `models/battle_scenes/campaign/` | 全部章节战场场景（`batch_07b`） | 63 文件，35.90 MB（总计 87 文件 41.58 MB） | 按当前章节动态按需加载，退战 `dispose` |
| `models/spirit_beasts/` | 10 只原版灵兽真龙 + 5 套 UI 真龙 | 15 文件，3.23 MB | 按上阵/预览灵兽懒加载 |
| `models/capital/` | 6 主殿地标 + 25 WP12 建筑 + 14 初始地块 + 10 外环景观建筑等 | 61 文件，11.57 MB | 主城分级加载，共享材质标记保护 |
| `models/beasts/` | 主城 4 只骨骼奇遇灵兽（白虎/混沌/瑞狮/异兽） | 4 文件，2.21 MB | 仅在对应奇遇点存在时加载，卸载时清理克隆材质与 Mixer |
| `models/heroes_rigs/` | 全量 36–47 骨去重共享骨架（9 套缺陷骨架已全部无损修复） | 136 文件，81.91 MB | `RUNTIME_EXCLUDED_RIG_STEMS` 已清空；按本场出战阵容懒加载 |
| `models/heroes_pilot/` | Wave C 3 试点高骨数原型（云霄/美猴王/孟获） | 4 文件，1.14 MB | 保留对照 |
| `models/heroes/` | 旧版 15 骨武将基线（历史遗留） | 397 文件，172.41 MB | **阶段 5 评估退场**（共享骨架全绿后可择机清理瘦身） |
| `vfx/upgraded_pro/` | 核心 34 套技能特效（GLB + meta） | 68 文件，14.20 MB | 核心档，战前共享缓存加载 |
| `vfx/skill_fx/` | 首批 84 套高频技能特效（GLB + meta + manifest） | 169 文件，5.69 MB | 随本场技能列表预热懒加载 |
| `vfx/all_fx/` | R4-Art-2 全量补齐的其余翻新 VFX（GLB + meta） | 1,154 文件，68.09 MB | 随本场技能与事件按需加载 |
| `vfx/upgraded_particles/` | 去重 2× 粒子贴图（`pt_<sha1前12>.png`） | 395 文件，55.05 MB | 按内容寻址去重复用 |
| `vfx/catalog/` | 780 套完整目录分片索引 | 3 文件，0.21 MB | `tier-core`: 2 行、`tier-tiered`: 778 行、`tier-cdn`: **0 行**（780/780 全部本地内置） |

> 2026-12-27 实测全量内置后的 Android Debug APK 体积约 **481.24 MB**；MuMu 12 真机实测关键资源 25/25 HTTP 200、Console Error 0。

---

## 3. 数据驱动索引与共享骨架导入门禁

1. **禁止手写中文技能名映射**：`apps/client/scripts/build-skill-media-index.mjs` 读取 `skills.json`（3,360 行）、`battle-parity.json`（`skill_animations` / `skill_sounds`）与已内置 VFX/SFX 磁盘资产，自动生成 `skill-vfx-index.generated.json` 与 `skill-sfx-index.generated.json`。R4-Art-2 全量内置后，技能 VFX 命中提升至 **2,476 / 3,360**。
2. **共享骨架防退化门禁**：`08d5c5b` 已加固共享骨架导入校验，包含**零贴图白坯拦截、根节点散架检测与 SHA-256 完整性校验**，任何回退或坏骨在单测阶段即被拦下。
3. **共享缓存防误释放**：客户端 `asset-registry.ts` 通过 `markSharedAsset` / `markSharedMaterial` 保护共享 GLB 与 PBR 材质，切换战斗或卸载事件节点时仅释放实例独占材质与 `AnimationMixer` 缓存（`stopAllAction` + `uncacheRoot`）。

---

## 4. 常用重建与校验命令

```powershell
cd E:\google\workspace\js\js-next
# 重建技能 VFX / SFX 数据索引与 780 目录分档索引
node apps/client/scripts/build-skill-media-index.mjs
node apps/client/scripts/build-vfx-tiers.mjs

# 专项资产与 VFX / 场景门禁（遵守单包限流规范）
pnpm --filter @js/client typecheck
pnpm --filter @js/client exec vitest run src/__tests__/wave-a2-vfx-sfx.test.ts src/__tests__/wave-r2-battle-assets.test.ts src/__tests__/vfx-resilience.test.ts --maxWorkers=10
pnpm --filter @js/client build
```
