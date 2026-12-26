# 《将神》全量玩法与资产差异审查 — Wave 5：3D 建筑、动作语音、特效、音频与场景表现审查报告

- **审查日期**：2026-12-25
- **审查分支**：`audit/full-gameplay-parity-20261225`（零生产代码修改）
- **审查方式**：全量人工直读源码与资产清单（零脚本扫描，直接逐行核对 `apps/client`、`packages/shared` 与 `E:\google\workspace\js\raw_assets`）
- **对比基准**：原版 APK（`raw_assets/apk/base.apk`，解包统计 `raw_assets/original_motion_fx/export_summary.json`、`raw_assets/original_motion_fx_baked/manifest.json`、`raw_assets/_legacy_audio/`）vs 重制版 `js-next`

---

## 1. 核查结论总览（资产/表现层 S0–S2 差异）

| 编号 | 级别 | 领域 | 差异摘要 | 原版基准 | 当前 `js-next` 实态 |
|---|---|---|---|---|---|
| **W5-01** | **S0** | 3D 主城建筑 | 主城 3D 建筑严重残缺 + 原版建筑特效贴图语义错配 | `capital0` 128 个 AssetBundle、1,387 网格、442 动画；WP12 27 张主城配置表；至少 8 组主城建筑特效图（主角府邸/洞天/封神台/炼宝室/灵气池/商铺/特产集市/土地） | `public/assets/models/capital/` 仅 **6 座建筑 GLB**（主殿/兵营/银库/灵泉/铁匠铺/聚贤馆）+ 5 个装饰小件；其余建筑 0 模型、0 岛屿占位；`CapitalOriginalFxLayer.tsx:30-37` 将 `dongtian` 错贴到 `BARRACKS`、`fengshentai` 错贴到 `RECRUIT_HALL`、`shangpu` 错贴到 `BANK` |
| **W5-02** | **S0** | 动作语音 (VO) | 角色动作语音、大招喊话、招募/点击语音为 **0%** | 原版/现代手游武将动作与绝技语音体系 | `public/assets/audio/` 下仅 `bgm_v2` 和 `sfx_v2`，**0 语音目录、0 语音文件**；`AudioManager.ts:37` 与 `audio-settings.ts:10-19` 仅有 `bgm`/`battleSfx`/`uiSfx` 3 通道，**无 voice 通道**；`hero-audio-profiles.ts` 仅映射 8 普攻+10 爆发通用音效+微调 `pitchScale` |
| **W5-03** | **S0** | 音频/技能音效 | 原版 88 个技能音效 MP3 拷入磁盘但**完全未接入播放**；全量 BGM/SFX 均为 Python 合成音 | 原版 `battle_sound` 88 个真实音效 MP3 + `bgm_capital.mp3` + `bgm_campaign.mp3` + `ui_sound` 3 个；`skill_sounds` 291 条配置 | `cues.ts:177-198` 定义了 `resolveSkillSoundPaths` 但 `soundPlanForHeroAction`（`cues.ts:288-382`）**从未调用**，88 个原版 MP3 沦为死文件；`bgm_v2/manifest.json:3` 与 `sfx_v2/manifest.json:3` 证实所有在播 BGM（9 首）与 SFX（38 首）均为 `procedural-synth`（Python `numpy/scipy` 离线程序化合成）；`AudioManager.ts:556-558` 的经典 BGM 未切入 |
| **W5-04** | **S0** | 战斗/技能特效 | 战斗 3D/2D 特效相对原版严重缩水，且零绑定原版技能动画表 | 原版 `battle` 850 包、3,197 `AnimationClip`、1,267 `ParticleSystem`、692 旧粒子发射器、314 `TrailRenderer`；`original_motion_fx_baked/glb` 已烘焙 **3,533 个 GLB / 15,800 clips** | `public/assets/vfx/original_pro/` 仅接入 **34 个 GLB**；`OriginalFxProPlayer.ts:75-93` 仅绑定 **17 名**武将签名特效；`hero-vfx-profiles.ts:5-29` 将 395 将/3,307 技能压扁为 **9 种普攻 + 13 种大招**模板，且 L76 显式忽略 `_skillName`；`OriginalParticlePulsePlayer.ts:13-19` 仅 6 张 2D 贴图；零读取 `battle-parity.json` 的 `skill_animations`/`skill_animation_overrides`/`troop_animations` |
| **W5-05** | **S0** | 3D 战斗灵兽演出 | 战斗回放与 3D 舞台**完全忽略 `round.spiritActions`**，灵兽 0 模型/0 演出/血量失真 | 原版灵兽开场/回合施法动画、特效与战报同步 | `playback.ts:54-62`（`flattenActions`）、`playback.ts:251-290`（`computeUnitStats`）、`battle-timeline.ts:272-282`（`buildBattlePlaybackTimeline`）全部只遍历 `round.actions`，**完全跳过 `round.spiritActions`**；`BattleStage.tsx` 无任何灵兽渲染节点；灵兽伤害/治疗导致回放中途血条与终局不一致，结算统计漏计灵兽贡献 |
| **W5-06** | **S1** | 3D 武将骨骼动作 | 395 武将全员统一 15 骨骼批处理通用动作，未用原版独立骨架与动作 | `original_motion_fx_baked/manifest.json` 含 **496 个原版蒙皮骨架 GLB**（362 个含独立骨骼动作，如 `zhaoyun01@stand/jump/damage/dead/attack01`，36–47 骨骼） | `models-manifest.json:6-18` 显示全部 395 武将均由 `tools_3d/rig_and_animate_blender.py` 统一绑定 **15 骨骼人形骨架** + 5 个通用程序化剪辑（`idle/attack/ultimate/hit/die`）；`hero3d-animator.ts:28-31` 仅 13 核心将有程序化兜底姿势 |
| **W5-07** | **S1** | 战斗场景/关卡地貌 | 420 关战役 + 全 PvE/PvP 共用 **1 套** 3D 浮空石台（仅换雾色） | 原版 `campaign` 103 包、1,956 网格、953 动画、**10 套 Skybox**；多地形战场 | `BattleArena.tsx` 与 `BattleStage.tsx:627-634` 全游戏仅有 1 个八角汉白玉浮空平台，仅按章节段（1–24/25–56/57–70/71+）改 4 组背景/雾色十六进制值 |
| **W5-08** | **S1** | Live2D 立绘运行时 | 策略表优先 `live2d`，但 Live2D 运行时为**空壳（0 SDK 接入）** | `hero-visual-policy.json:4` 配置 `stage: ["live2d", "portrait2d", "model3d"]` | `hero-live2d-runtime.ts:21-45` 无任何模块调用 `registerHeroLive2DRuntime`，未安装 Cubism/Pixi Live2D SDK，运行时恒返回 `runtime-not-installed` 并静默降级为静态 2D 立绘 |
| **W5-09** | **S2** | 岛屿/灵兽生物模型 | 浮空岛奇遇灵兽全部硬编码写实灰狼 `wolf_hd.glb` | 原版多物种灵兽/瑞兽体系（青龙/白虎/朱雀/玄武/麒麟等） | `CityEventNode.tsx:187` 对所有 `BEAST` 事件硬编码加载 `models/creatures/wolf_hd.glb`；`public/assets/models/creatures/` 仅 6 个通用动物 GLB（狼/蝴蝶/鹤/鹰/东方龙） |
| **W5-10** | **S2** | UI 重构入口回归 | 银库快捷入口跳转 `workshop` 页签丢失 | `BuildingModal.tsx:47` 银库点击「前往坊市」传入 `initialTab: 'workshop'` | `ModalHost.tsx:44-64`（`mapLegacyShopTab`）未映射 `'workshop'`，直接落入 `default: 'featured'` |

---

## 2. 逐项源码与资产证据详情

### 2.1 [S0] 3D 主城建筑残缺与贴图错配（W5-01）
- **文件清点**：`apps/client/public/assets/models/capital/` 仅包含 11 个 GLB：
  - 6 座建筑：`main_hall.glb`、`barracks.glb`、`bank.glb`、`spirit_spring.glb`、`forge.glb`、`recruit_hall.glb`。
  - 5 个装饰小件：`arched_bridge.glb`、`bamboo_clump.glb`、`bronze_cauldron.glb`、`guardian_lions.glb`、`plum_blossom.glb`。
- **代码硬编码**：
  - `apps/client/src/scenes/capital/layout.ts:28-44`：`BUILDING_LAYOUT` 与 `BUILDING_ORDER` 仅定义这 6 座建筑坐标。
  - `apps/client/src/scenes/capital/BuildingNode.tsx:47-96, 253`：仅加载这 6 座建筑 GLB，地面光环层明确注释为“将 6 座建筑的淡金地面环合并”。
  - `apps/client/src/scenes/capital/CapitalOriginalFxLayer.tsx:30-37`：把原版主城 8 张建筑特效贴图中的 6 张硬套到当前 6 座建筑，出现多处语义错配：
    - `BARRACKS`（兵营）→ 套用 `ui_zhucheng_dongtian.webp`（原版**洞天**特效）
    - `RECRUIT_HALL`（聚贤馆）→ 套用 `ui_zhucheng_fengshentai.webp`（原版**封神台**特效）
    - `BANK`（银库）→ 套用 `ui_zhucheng_shangpu.webp`（原版**商铺**特效）
    - `public/assets/vfx/capital/` 中的 `ui_zhucheng_techanjishi.webp`（特产集市）、`ui_zhucheng_tu.webp`（土地/农田）甚至没有对应 3D 建筑可挂载。
- **原版差距**：`raw_assets/original_motion_fx/export_summary.json:166-198` 显示原版 `capital0` 包含 **128 个 AssetBundle、1,387 个 Mesh、442 个 AnimationClip、575 张 Texture2D、67 个 ParticleSystem**；WP12 主城配置表共 27 张 / 147 行。当前 3D 浮空岛仅具“6 建筑雏形”，大量原版城池功能建筑（城墙、市场、农田、粮仓、书院、封神台、洞天、灵兽殿、特产集市、议事厅等）在 3D 场景中完全缺席。

### 2.2 [S0] 动作语音 (VO) 全面缺失（W5-02）
- **目录核查**：`apps/client/public/assets/audio/` 仅存在 `bgm_v2/`（10 文件）与 `sfx_v2/`（127 文件），**无任何 `voice/`、`vo/` 或角色台词音频**。
- **音频架构核查**：
  - `apps/client/src/audio/audio-settings.ts:10-19` & `AudioManager.ts:37`：仅定义 `bgm`、`battleSfx`、`uiSfx` 三个音量通道，缺少 `voice` 通道与 Ducking（语音压低 BGM）机制。
  - `apps/client/src/audio/hero-audio-profiles.ts:1-93`：395 名武将仅被映射到 8 个普攻起手音（`cast.blade/spear/bow/fan/halberd/twin/dance/decree`）+ 10 个元素爆发音 + `pitchScale`（0.94–1.08），其中 `motifId`、`ultimateBurstId`、`personaPalette` 仅为未参与语音播放的元数据字符串。
  - `apps/client/src/ui/panels/HeroStagePanel.tsx`：切换武将、突破、升星、点击立绘均无任何角色语音触发。

### 2.3 [S0] 88 个原版战斗音效成死文件 & 全量合成音（W5-03）
- **原版音频资产核查**：
  - `E:\google\workspace\js\raw_assets\_legacy_audio\battle_sound\` 含 **88 个** 原版 APK 战斗音效 MP3（`chop_00..07`、`damage_01..08`、`hittarget_00..09`、`recover_01..07`、`special_01..18`、`thunder_01..07`、`winds_01..06`、`dragon_01`、`roar_01`、`magic_01..03` 等），这些文件**已经被拷贝**到 `apps/client/public/assets/audio/sfx_v2/`。
  - `E:\google\workspace\js\raw_assets\_legacy_audio\` 还含 `bgm_capital/bgm_capital.mp3`、`bgm_campaign/bgm_campaign.mp3`、`ui_sound/{notify,pass,pickup}.mp3`，这些文件未同步进 `public/assets/audio/`。
- **代码断链证据**：
  - `apps/client/src/audio/cues.ts:177-198` 实现了 `resolveSkillSoundPaths(skillId)`（读取 291 条 `skill_sounds` 映射表，其中 111 条为空回退 `chop_03`）。
  - **但是** `apps/client/src/audio/cues.ts:288-382`（`soundPlanForHeroAction`）**从头到尾未调用 `resolveSkillSoundPaths`**！实战中每次普攻/大招只播放 `battle_cast_*` 和 `battle_burst_*` 共 18 个合成音效，导致 88 个原版 APK 战斗音效全部闲置。
  - `apps/client/public/assets/audio/bgm_v2/manifest.json:3` 与 `sfx_v2/manifest.json:3,9` 明确标注 `"generatedBy": "procedural-synth"`（由 `tools_audio/sfx/synth_sfx.py` 与 `tools_audio/bgm/` 使用 Python `numpy/scipy` 离线数学合成），听感单薄且与原版真实录音/器乐配乐差异显著。
  - `apps/client/src/audio/AudioManager.ts:556-558` 虽然保留了 `getClassicBgmTrackUrl`，但播放管线始终只走 9 条 `bgm_v2` 合成音轨。

### 2.4 [S0] 战斗特效大幅缩水与原版烘焙资产闲置（W5-04）
- **原版体量**：`raw_assets/original_motion_fx/export_summary.json:92-128` 记载原版 `battle` 目录有 **850 个 AssetBundle、6,090 个 Mesh、3,197 个 AnimationClip、1,267 个 ParticleSystem、692 个 EllipsoidParticleEmitter、314 个 TrailRenderer**；`raw_assets/original_motion_fx_baked/manifest.json` 已经将全 APK 烘焙为 **3,533 个 GLB（含 15,800 个动画剪辑、195,348 条动画通道）** 存放在 `raw_assets/original_motion_fx_baked/glb/`。
- **当前 `js-next` 实态**：
  - `apps/client/public/assets/vfx/original_pro/` 仅接入 **34 个 GLB**（不足已烘焙 3,533 个的 **1%**）。
  - `apps/client/src/scenes/battle/vfx/OriginalFxProPlayer.ts:75-93` 仅给 **17 名武将** 配置了 8 套 `HERO_SIGNATURE_BINDINGS`；其余 378 名武将全部走通用模板。
  - `apps/client/src/scenes/battle/vfx/hero-vfx-profiles.ts:5-29, 76` 将 395 武将、3,307 个技能压扁为 **9 种普攻特效 (`HeroNormalVfxKind`) + 13 种大招特效 (`HeroUltVfxKind`)**，函数签名第 2 参数 `_skillName` 被显式忽略（不同技能只要是同一武将就放完全一样的特效）。
  - `apps/client/src/scenes/battle/vfx/OriginalParticlePulsePlayer.ts:13-19` 仅复用 6 张 2D 贴图（`blastwave/rageSpark/baguaRune/healOrb/energyOrb/stunRing`）。
  - 整个客户端渲染层 **零读取** `battle-parity.json` 中的 `skill_animations`、`skill_animation_overrides`、`troop_animations` 映射表。

### 2.5 [S0] 灵兽战斗回放与 3D 舞台完全隐身（W5-05）
- `apps/client/src/battle/playback.ts:54-62`（`flattenActions`）只遍历 `round.actions`，**完全忽略 `round.spiritActions`**。
- `apps/client/src/battle/playback.ts:251-290`（`computeUnitStats`）同样只统计 `round.actions`，**漏计灵兽造成的全部伤害与治疗**。
- `apps/client/src/scenes/battle/battle-timeline.ts:272-282`（`buildBattlePlaybackTimeline`）只展平 `roundFrame.actions`，**从未回放 `roundFrame.spiritActions`**。
- `apps/client/src/scenes/battle/BattleStage.tsx:693-723` 仅渲染 `BattleUnitNode`（武将单位）、`BattleTelegraphLayer` 与 `BattleVfxLayer`，**无任何灵兽 3D 模型/立绘/施法演出节点**。
- **后果**：服务端战斗引擎在每回合开始执行的 `spiritActions`（伤害、治疗、护盾、加减怒）在客户端 3D 回放中完全不可见，且会造成回放过程中单位血条/怒气与终局快照脱节。

### 2.6 [S1] 3D 武将动作同质化、场景单一化与 Live2D 空壳（W5-06 ~ W5-10）
- **动作同质化**：`apps/client/public/assets/models/models-manifest.json:6-18` 表明 395 个武将 GLB 均为 Hunyuan3D-2 静模经 `tools_3d/rig_and_animate_blender.py` 批量套用同一套 **15 骨骼简化人形骨架**与 5 个通用程序化动画（`idle/attack/ultimate/hit/die`），无原版坐骑/武器差异化动作（原版 `original_motion_fx_baked/manifest.json` 已有 496 个 36–47 骨骼原版蒙皮骨架与 362 组独立动作包）。
- **场景单一化**：`BattleStage.tsx:627-634` + `BattleArena.tsx` 全游戏 420 关战役、通天塔、竞技场、国战共用同一座八角浮空平台，仅切换 4 档背景/雾色，而原版 `campaign` 有 103 个场景包、1,956 个网格、10 个 Skybox。
- **Live2D 空壳**：`hero-visual-policy.json:4` 把 `live2d` 排在武将舞台第 1 优先级，但 `hero-live2d-runtime.ts:21-45` 的 `loaders` Map 永远为空（全局零注册），实际永远降级为静态 2D 立绘。
- **岛屿灵兽单一化**：`CityEventNode.tsx:187` 硬编码 `models/creatures/wolf_hd.glb`。
- **UI 重构路由回归**：`BuildingModal.tsx:47` 银库按钮传 `{ type: 'shop', initialTab: 'workshop' }`，`ModalHost.tsx:44-64` 未识别 `'workshop'` 而回退到 `'featured'`。
