# 3D 资产压缩、分档与按需加载规范（Wave A2 定稿）

> 适用：`apps/client/public/assets/vfx/**` 及后续 3D 武将/场景 GLB 接入（Phase 11-B）。
> 工具链：`@gltf-transform/cli@4.5.1`（`optimize`，零新增 Draco/Meshopt 解码依赖）。包管理 `pnpm`。
> 红线：**严禁把 `art/unified_upgrade_runs` 全量原始 GLB（124.99 MB）直接入库/进 APK**；任何新增 3D 资产必须先过本规范与 `wave-a2-vfx-sfx.test.ts` 体积/VFX 门禁。

## 1. 压缩口径（`optimize`）

| 参数 | 取值 | 说明 |
| --- | --- | --- |
| `--compress` | `false` | 禁用 Draco / Meshopt（移动端不引入额外 decoder） |
| `--texture-compress` / `--texture-size` | `webp` / `256` | 粒子/贴图统一 WebP 256，文件名保持原引用 |
| `--join` / `--flatten` / `--instance` / `--palette` / `--simplify` | `false` | 保留骨骼、节点动画与原始层级语义 |
| 保留 meta | `mainClip,hasDissolveAlpha,clips,materials,particleSystems,legacyParticles,trails,nodeTransformClips,particleTexFileMap` | 由原始 `unity_meta.json` 精简，供运行期材质/粒子/动画重建 |

- 单文件压缩示例：`node node_modules/@gltf-transform/cli/bin/cli.js optimize <src.glb> <dst.glb> --compress false --texture-compress webp --texture-size 256 --join false --flatten false --instance false --palette false --simplify false`
- 实测压缩率：`skill_fx` 84 套原始 GLB 15.63 MB（16,393,144 B）→ 4.28 MB（4,484,684 B，−72.6%），精简 meta 1.36 MB（1,430,740 B）；单套 0.5 s 左右。

## 2. 资产落盘命名与预算

| 目录 | 命名 | 当前规模（Wave A2 完成时） | 预算 / 门禁 |
| --- | --- | --- | --- |
| `public/assets/vfx/upgraded_pro/` | `<stem>__<stem>.glb` + `.meta.json` | 34 GLB + 34 meta，14.20 MB（68 文件；LFS） | 核心档既有 34 套，不扩表 |
| `public/assets/vfx/skill_fx/` | `<stem>__<stem>.glb` + `<stem>__<stem>.meta.json` + 聚合 `manifest.json` | 84 GLB + 84 meta + manifest = 169 文件，5.69 MB（GLB 4.28 MB + meta 1.36 MB + manifest 52.5 KB；LFS） | `maxFiles=84`、`budgetMb=10`；测试锁死 169 文件（`manifest.entries.length * 2 + 1`）且 GLB 合计 < 6 MB |
| `public/assets/vfx/upgraded_particles/` | `pt_<sha1(bytes)前12位>.png`（按内容寻址去重） | 96 文件，5.29 MB（新增 60 张；原 36 张） | 只随被选中的技能特效增量引入 |
| `public/assets/vfx/catalog/` | `tier-core.ndjson`(2)、`tier-tiered.ndjson`(116)、`tier-cdn.ndjson`(662) | 3 文件，217.3 KB（222,509 B） | 仅索引，不含 GLB；`tiered` 覆盖已内置的 32 条 `upgraded_pro` + 84 条 `skill_fx`，`cdn` 档 662 条与内置资产严格互斥、永不打包 |
| `public/assets/vfx/` 合计 | — | 30.84 MB（`public/assets` 总计 229.77 MB） | Debug APK 实测约 240.9 MB，较 Wave A1 234.50 MB +6.4 MB |

> 780 条完整原始目录（`batch-vfx-catalog.generated.json`，780 条）保持只读，不在本波次改写；`original_motion_fx_baked` 与 `unified_upgrade_runs` 原始产物仍在仓库外 `raw_assets/`、`art/` 下，不入 Git。

### 2.1 Wave R2 战场 / 灵兽 GLB 分档（2026-12-26）

| 目录 | 规模 | 压缩口径 | 预算 / 门禁 |
| --- | --- | --- | --- |
| `public/assets/models/spirit_beasts/*.glb`（10 只灵兽） | 10 GLB，2.90 MiB | `optimize` WebP 512 | 核心内置 |
| `public/assets/models/spirit_beasts/ui/*.glb`（1..5 阶 UI 真龙） | 5 GLB，0.34 MiB | `optimize` WebP 512 | 核心内置，无孤儿模型 |
| `public/assets/models/battle_scenes/battle/*.glb`（通用战场） | 23 GLB，5.67 MiB | `optimize` WebP 256 | 核心内置 |
| `public/assets/models/battle_scenes/campaign/*.glb`（核心章节） | 12 GLB，4.59 MiB | `optimize` WebP 256 | 核心内置 |
| **核心内置 GLB 合计** | **50 GLB，14,150,036 B（13.49 MiB）；另 manifest 12,764 B** | 禁用 Draco/Meshopt | 单文件 ≤1 MiB（实测最大 734,912 B），核心 GLB 总计 ≤15 MiB；`wave-r2-battle-assets.test.ts` 锁死 |
| 仓库外 `art/asset_cdn/models/battle_scenes/campaign/*.glb` | 51 GLB，32,826,884 B（31.31 MiB） | `optimize` WebP 256 | **仅进 `manifest.cdnCampaigns`，不得落 `public/assets`**；设置 `VITE_BATTLE_SCENE_CDN_BASE` 后按章节加载，未配置时回退通用战场 |

- 同步脚本：`node scripts/art/sync-wave-r2-battle-assets.mjs [upgradeRunsDir] [cdnOutDir]`；核心档与 CDN 档严格互斥，未入册 GLB 自动清理。
- `BattleSceneBackdrop` 仅在战斗回放中动态 import 单套场景；`assets/asset-registry.ts` 通过 `markSharedAsset` / `markSharedMaterial` 保护缓存 GLB 与主城共享 PBR 材质，避免退出战斗误释放。

## 3. 数据驱动索引（禁止手写技能名映射）

- `apps/client/scripts/build-skill-media-index.mjs` 读取 `data/tables/seed/skills.json`（3307 行）、`battle-parity.json`（`skill_animations` 540 行 / `skill_sounds` 291 行）、`batch-vfx-catalog.generated.json` 与磁盘上已内置 VFX 资产，生成：
  - `apps/client/src/scenes/battle/vfx/skill-vfx-index.generated.json`（88.2 KB / 90,335 B）：现代技能 → 原版 `skill_animations.id` → 四槽 `h/a/f/i`（`handle / attack / fly / hit`）`{stem, 延迟ms, 持续秒}`，仅保留资产已内置的槽位（且丢弃未内置 `handle` 槽后自动清零孤儿 `attack` 延迟，避免空等 2–2.5s）。
  - `apps/client/src/audio/skill-sfx-index.generated.json`（62.2 KB）：同动画 → 四槽 `{原版音效短名, 延迟ms}`。
- 覆盖实测（生成期固化）：现代技能 3307 → 命中 3105 → 解析动画 2858；有内置 VFX 槽的技能 1622 / 动画 143；未内置槽位 1661 丢弃；内置资产 117 stem（core 33 + skill 84）。SFX：命中技能 1332 / 动画 180 / 62 个原版短名（全部落盘），空 `skill_sounds` 行 110。
- 唯一合法关联：`skill_<num>` → 原版 `skills.id`；415 个命名技能（`skill_<hero>_*`、`skill_gen_*`）只按原版 `skills.name` 精确匹配（命中 213 个，含 `skill_zhaoyun_ult`→「七进七出」、`skill_huangzhong_normal`→「百步穿杨」）。**禁止中文名正则或手工错配表**；未命中的核心名将技能（如 `skill_guanyu_ult`「武圣·青龙横斩」）走核心 VFX 档案兜底，不臆造。

## 4. 分档与按需加载

1. **core 档**：34 个既有核心特效（`upgraded_pro`），由 `HERO_SIGNATURE_BINDINGS`/核心档案在战前加载。
2. **skill 档**：84 个压缩后的高频技能特效（`skill_fx`，含 `apps/client/scripts/skill-vfx-hero-priority.json` 指定的主力阵容优先批次），**懒加载**——`BattleStage` 从 `report.rounds[].actions[]` 收集本场 `{skillId, skillName}` 传入 `BattleVfxLayer`，后者 `preloadForSkills` 预热；首次命中经 `OriginalFxProPlayer.spawnSkillCatalog` → `loadCatalogFxAsset` 加载 GLB+meta；未就绪返回 `false`，当帧回退 `spawnNormal/spawnUlt` 核心特效，加载完成后下一帧接棒。dispose 时清空队列/缓存（`resetVfxTierCache`、`catalogFxCache`）。
3. **cdn 档**：780 目录中其余 662 条未打包条目只存在于 `tier-cdn.ndjson`（与 `core` 2 条、`tiered` 116 条严格互斥），通过 `loadVfxTier('cdn')` 按需拉取（不预取、不进 APK）；新增 `skill_fx` 资产落册一律先入 `bundle-skill-vfx.mjs` 的引用频次排序 + 预算门禁，再重跑 `build-skill-media-index.mjs` 与 `build-vfx-tiers.mjs`。
4. 粒子去重：`particleTexFileMap` 的每个值映射为 `pt_<sha1前12>.png`，跨技能同内容只存一份。

## 5. 复现/校验命令

```powershell
cd E:\google\workspace\js\js-next
# 1) 压缩 84 套技能特效（同时支持 --name=val 与 --name val；预算门禁通过后再写粒子贴图；--force 支持满额重建）
node apps/client/scripts/bundle-skill-vfx.mjs --max-files 84 --budget-mb 10
# 2) 重建 VFX / SFX 两套数据索引（数据表或资产变动后必跑）
node apps/client/scripts/build-skill-media-index.mjs
# 3) 重建 780 目录分档 NDJSON（动态扫描 upgraded_pro + skill_fx，保持三片互斥）
node apps/client/scripts/build-vfx-tiers.mjs
# 4) 门禁
pnpm --filter @js/client typecheck
pnpm --filter @js/client exec vitest run src/__tests__/wave-a2-vfx-sfx.test.ts
pnpm --filter @js/client exec vitest run          # 全量 61 文件 362 用例
pnpm --filter @js/client build                    # Vite 生产构建
pnpm --filter @js/client android:apk              # Debug APK（约 240.9 MB）
```

## 6. 后续武将/场景 3D 资产（含最多 3 试点武将）

- 沿用同一 `optimize` 参数与「先测体积、后入 LFS」流程；单套 GLB 目标 ≤ 1 MB（当前 `skill_fx` 84 套压缩后中位 46.7 KB、最大 `zhao_longbo` 174.0 KB；原始未压缩最大 `jinguangzhen_cast` 1.60 MB；Wave R2 核心战场最大 `chapter_chibi.glb` 717.7 KB）。
- 新增任何包体资产须同步更新 `wave-a2-vfx-sfx.test.ts` 或对应专项测试的预算断言；未过门禁不得合入。
- 违反红线（裸 GLB 入库 / 启用 Draco/Meshopt / 手写中文技能名映射）由 `game-reviewer` 或独立审计直接打回。
