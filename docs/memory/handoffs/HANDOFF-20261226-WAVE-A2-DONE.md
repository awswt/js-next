# HANDOFF — Wave A2 技能 VFX 目录接线 + 原版 88 战斗 SFX + 经典 BGM 交付（2026-12-26）

> 对应 [`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](../../FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md) 阶段 0 之 **Wave A2**（Ch.80 + Ch.79 + 3D 资产压缩规范），承接 [`HANDOFF-20261226-WAVE-A1-DONE.md`](./HANDOFF-20261226-WAVE-A1-DONE.md)。
> 分支 `feat/art-wave-a2-vfx-sfx` ｜ 代码与资产提交 `9b59cf8` ｜ 文档提交见本文件所在提交 ｜ **本地已提交，待独立审计（Gemini）后合入 `main`；未 push 远端**。

## 1. 交付状态

| 项 | 状态 | 摘要 |
| --- | --- | --- |
| Ch.80 技能级 VFX 目录接线 | ✅ 完成 | 数据驱动 `skill-vfx-index`（1591 技能 / 139 动画 / 113 内置资产）；`dispatchSkillVfx` 四槽真实派发；80 套压缩 GLB 进 `skill_fx` 档并懒加载；未就绪回退核心特效 |
| Ch.79 原版 88 战斗 SFX + 经典 BGM | ✅ 完成 | `legacy.*` 音效计划接入 `soundPlanForHeroAction`（1332 技能 / 180 动画 / 62 原版短名全落盘）；`AudioManager` 支持 `legacy.*` 增益、`playClassicBgm('campaign'\|'capital')`（`p7/audio/bgm_*.mp3`）并与 `bgm_v2` 场景互斥；预留 Ch.78 VO 总线 `playVoice` / `VOICE_BUS_RESERVATION` |
| 3D 资产压缩与按需加载规范 | ✅ 完成 | 新增 [`docs/art/ASSET-COMPRESSION-AND-LOADING-NORM.md`](../../art/ASSET-COMPRESSION-AND-LOADING-NORM.md)；`skill_fx` 80 套 13.69 MB → GLB 4.19 MB + meta 1.35 MB（−69.4% GLB） |
| 门禁自测 | ✅ 全绿 | `typecheck` 0 错；全量 Vitest 61 文件 359 用例通过；Vite 生产构建成功；Debug APK 组装成功并冷启动 |
| 独立审计与合入 `main` | ⏭ 待办 | 本文档提交后交 Gemini 独立审计；通过后再将 `feat/art-wave-a2-vfx-sfx` 合入 `main` |
| 真机战斗内 VFX/SFX 运行期目击 | ⚠ 未完成（环境阻塞） | 测试账号粮草 5/120、出战需 8，`出征/再战` 按钮置灰，战斗未能进入；仅有冷启动 + 主城渲染 + 征战地图/关卡面板导航实证 |
| 主城连续拖拽防误触真机复核 | ⚠ 未执行 | Wave A1 遗留的真实机回归项，本轮未做拖拽输入；建议与战斗内目击一并由人工在有粮草账号补测 |

## 2. 改动清单（`9b59cf8`，234 文件 / +3091 −12）

### 2.1 生成脚本与索引
- 新增 `apps/client/scripts/build-skill-media-index.mjs`：读 `data/tables/seed/battle-parity.json`（`skill_animations` 540 / `skill_sounds` 291）、`skills.json`（3307）、`batch-vfx-catalog.generated.json`（780）与磁盘 `upgraded_pro` / `skill_fx`，生成：
  - `apps/client/src/scenes/battle/vfx/skill-vfx-index.generated.json`（102.6 KB）：`stats`（modernSkills 3307、mappedToOriginal 3105、resolvedAnimations 2858、skillsWithBundledFx 1591、animationsWithBundledFx 139、droppedUnbundledSlots 1692）、`assets`（113 stem：core 33 + skill 80）、`skills`、`names`、`animations`（四槽 `h/a/f/i` → `{s,d,dur}`）。
  - `apps/client/src/audio/skill-sfx-index.generated.json`（62.2 KB）：`stats`（skillsWithSfx 1332、animationsWithSfx 180、distinctSoundNames 62、missingOnDisk 0、emptySkillSoundRows 110）、`rows`（`h/a/f/i` → `{n,d}`）。
  - 规则：`skill_<num>` → 原版 `skills.id`；命名技能仅按原版 `skills.name` 精确匹配（213/415 命中）；`winds_07→winds_06` 别名、`'-'` 静音不入索引；未命中不臆造。
- 新增 `apps/client/scripts/bundle-skill-vfx.mjs`：按技能引用频次选 stem → 调 `@gltf-transform/cli@4.5.1 optimize`（`--compress false --texture-compress webp --texture-size 256 --join false --flatten false --instance false --palette false --simplify false`，禁用 Draco/Meshopt）→ 校验 GLB 头与动画保留 → 写 `public/assets/vfx/skill_fx/<stem>__<stem>.glb` + `.meta.json` + 粒子 `pt_<sha1前12>.png`（内容寻址去重）→ 预算门禁（`--max-files 80 --budget-mb 10`，支持 `--dry-run`/`--force`）→ `skill_fx/manifest.json`（entries/totals/budgets）。
- 新增 `apps/client/scripts/build-vfx-tiers.mjs` 与 `public/assets/vfx/catalog/`：`tier-core.ndjson`（2）、`tier-tiered.ndjson`（32）、`tier-cdn.ndjson`（746），共 217.3 KB。

### 2.2 运行时接线
- 重写 `apps/client/src/scenes/battle/vfx/vfx-catalog.ts`（377 行）：**删除**旧会话人工中文技能名 `SKILL_VFX_BINDINGS` 与旧 `dispatchSkillVfx(skillName, actionType)`；新增 `resolveSkillVfxAnimationId(skillId, skillName)`、`dispatchSkillVfx(skillId, skillName)`（返回 `{animationId, cues:[{role, stem, asset, delayMs, durationSec}]}`，未命中返回 `null`）、`findSkillVfxAssetByGlbPath`、`collectSkillVfxAssets`、`skillVfxIndexStats`、`skillVfxBundledAssetCount`；保留 780 目录查询与 `loadVfxTier/findCatalogEntryInTier/resetVfxTierCache` 等既有 API。
- `apps/client/src/scenes/battle/vfx/OriginalFxProPlayer.ts`：`spawnSkillCatalog(skillId, skillName, actionType, profile, actorX/Y/Z, centerX/Y/Z, rotY, qualityScale): boolean` 按真实派发播放；`preloadForSkills`、`spawnCatalogAsset`、`loadCatalogFxAsset`（支持 `upgraded_pro` 与 `skill_fx`）；`SKILL_FX_ROLE_STYLE` 定义 handle/attack/fly/hit 四槽颜色、半径、抬升、时长与 HDR；资源未就绪返回 `false` 由调用方当帧回退。
- `apps/client/src/scenes/battle/BattleVfxLayer.tsx`：prop 改为 `skillQueries?: readonly SkillVfxQuery[]`（修复旧半成品 TS1128 多余 `}`），挂载后 120ms `preloadForSkills`；两处调用补 `action.skillId` 首参；`catalogNormalHit/catalogUltHit` 为 false 时保留 `spawnNormal/spawnUlt` 回退。
- `apps/client/src/scenes/battle/BattleStage.tsx`：从 `report.rounds[].actions[]` 去重收集本场 `{skillId, skillName}` 以 `skillQueries` 传入 `BattleVfxLayer`。
- `apps/client/src/audio/cues.ts`：`ScheduledSfxCue.name` 扩为 `SfxCueName = SfxName | \`legacy.${string}\``；新增 `LEGACY_SFX_GAIN=0.8`、`resolveSkillSfxAnimationId`、`legacySfxSourceFromCueName`、`legacyBattleCuesForSkill(skillId, skillName)`（按 `skill_animations` 时间：handle 0ms、attack `skill_handle_time`、fly `skill_fly_effect_start_time`、hit `skill_hit_delay_time`；角色增益 h0.82/a0.9/f0.86/i0.92；无字段返回 `[]`，不追加 `chop_03` 兜底）；`soundPlanForHeroAction` 在 `STUN_SKIP`/`DEFEATED_BY_DOT` 早退之后追加 legacy cues；新增 `CLASSIC_BGM_CATALOG={campaign:'p7/audio/bgm_campaign.mp3', capital:'p7/audio/bgm_capital.mp3'}`、`ClassicBgmTrack`、`VoiceLineCue`、`VOICE_BUS_RESERVATION={bus:'voice', channel:'battle', maxConcurrent:2}`。
- `apps/client/src/audio/AudioManager.ts`：`sfxHowls` 键扩为 `SfxCueName`，`sfxGainFor` / `ensureSfxHowl` 支持 `legacy.*` → `sfx_v2/<名>.mp3`；`AudioSnapshot.classicBgmTrack`；新增 `playClassicBgm(track)`（进入即淡出停止 `bgm_v2` 场景曲并置 `bgmTrack=null`，`setScene` 恢复 `bgm_v2` 时自动停经典 BGM）、`stopClassicBgm`、`playVoice(cue)`（`voiceHowls` 池，受 `battleSfxVolume×volumeScale` 控制，未解锁时排队待解锁同步）；`dispose` 卸载新增 Howl。

### 2.3 资产与测试
- 新增 `public/assets/vfx/skill_fx/` 161 文件（80 GLB + 80 meta + manifest，5.33 MB，全部 Git LFS 指针入库）；`upgraded_particles/` 新增 58 张 `pt_*.png`（目录共 94 文件 5.05 MB）；`catalog/` 3 个 NDJSON（LFS）。
- 新增 `apps/client/src/__tests__/wave-a2-vfx-sfx.test.ts`：13 个用例，覆盖索引口径、113 资产落盘成对、压缩批次无 Draco/Meshopt 且动画保留 ≥60/80、四槽派发（`skill_zhaoyun_ult`/「七进七出」→ anim 2010 → `physcial_luanwu` 1.5s；`skill_huangzhong_normal`/「百步穿杨」→ anim 2013 → `duomingjujicast` handle 0ms + `duomingjuji` fly 700ms；`skill_gen_ult_2` → anim 2453 → core `qiankunquan_do`）、未映射核心名将不臆造、`collectSkillVfxAssets` 去重、`OriginalFxProPlayer` 无浏览器/未就绪/`dispose` 安全、SFX 索引与 88 legacy manifest 口径、`legacyBattleCuesForSkill`（2013 → `care_01` 2000ms + `thunder_07` 500ms；2010 → `chop_03` 120ms）、`soundPlanForHeroAction` 叠加与早退不变、经典 BGM 与 VO 预留接口互斥。

## 3. 验证证据（本轮实测）

- `pnpm --filter @js/client typecheck` ✅ `tsc -p tsconfig.json --noEmit` 0 错误。
- `pnpm --filter @js/client exec vitest run` ✅ **61 个测试文件 / 359 个用例全通过**（wave-a2-vfx-sfx 13 用例；含既有 `audio.test.ts`、`vfx-profiles.test.ts`、`vfx-resilience.test.ts` 均未回归；耗时 10.01s）。
- `pnpm --filter @js/client build` ✅ Vite 6.4.6 生产构建 13.36s 成功；仅既有 >500 kB chunk 提示。
- `pnpm --filter @js/client android:apk` ✅ `BUILD SUCCESSFUL in 4s`；APK `apps/client/android/app/build/outputs/apk/debug/app-debug.apk` **240.16 MB（251,822,816 B，2026-12-26 15:08:33）**，较 Wave A1 的 234.50 MB 仅 +5.66 MB；APK 内确认 161 个 `assets/public/assets/vfx/skill_fx/*`、94 个 `upgraded_particles/*`、3 个 `catalog/*`。
- MuMu 12 调试实例 `127.0.0.1:16448`（BRA-AL00 / Android 12 / 1080×1920）：`adb install -r` **Success（7.1s）** → `am force-stop` + `am start -n com.jiangshen.game/.MainActivity` 冷启动成功，主城正常渲染（kinder Lv52），logcat 无 `Capacitor/Console` / `Uncaught` / `TypeError` / `GLTFLoader` 错误；点「征战」进入第 32 章「闻太师西征」地图并打开第 3 关「我乃黄花山老大邓忠！」详情面板；第 3/5 关均显示「粮草不足，需要 8」（当前 ⚡5/120）且「战力偏低」，`出征/再战` 按钮置灰未进入战斗，随后返回主城。
- 仓库外截图证据（`E:\google\workspace\js\art\verify_shots\`）：`a2_launch_boot.png`（冷启动主城）、`a2_campaign.png`（第 5 关面板）、`a2_stage3_panel.png`（第 3 关面板）、`a2_back_capital.png`（返回主城）。

## 4. 未完成项 / 已知边界（供审计与后续会话）

1. **战斗内运行期目击未完成**：测试账号粮草不足（5/120，需 8）无法进入战斗，`skill_fx` GLB 加载、四槽 VFX 播放、`legacy.*` 技能音效、经典 BGM 切换与 VO 总线的真机实际听看均尚未目击；请审计或下一会话用粮草充足账号/测试后在 MuMu 12 上补测（建议优先打一场含 `skill_zhaoyun_ult` 或 `skill_huangzhong_normal` 的战斗并抓 logcat 中 `skill_fx/*.glb`、`audio/sfx_v2/*.mp3` 请求）。
2. **主城拖拽防误触真机复核未执行**（Wave A1 P2 遗留回归项）；本轮未向主城发送拖拽/双指手势，留待同一轮人工真机回归。
3. **覆盖边界**：780 目录中仅 80 套进入 `skill_fx` 压缩档，其余 746 套只在 `tier-cdn.ndjson` 索引中，不打包；139 条动画有内置 VFX 槽，未内置槽位 1692 个被安全丢弃（由核心 VFX 档案兜底）；改名后的核心名将技能（如 `skill_guanyu_ult`「武圣·青龙横斩」、`skill_main_normal`「破空斩」）无表数据对应，显式不派发。
4. **`chop_03` 兜底差异**：`resolveSkillSoundPaths` 对空 `skill_sounds` 行仍回退 `chop_03`（保持旧测试口径）；`legacyBattleCuesForSkill` 不为无音频字段的动画追加 `chop_03`（避免对空行误播）。
5. **经典 BGM 不入 `BGM_CATALOG`**：为保持 `audio.test.ts` 对 `BGM_CATALOG` 必须以 `audio/bgm_v2/` 开头的既有断言，经典曲目经独立 `CLASSIC_BGM_CATALOG` + `classicBgmTrack` 通道接入。
6. **未做 3 试点武将骨骼/压缩验证**（Wave A2 可选项），留给 Phase 11-B 阶段 3 前评估；未修改任何服务端权威数值/协议；未 push 远端。

## 5. 下一步

1. **交 Gemini 独立审计**：`feat/art-wave-a2-vfx-sfx`（`9b59cf8` + 本文档提交）；通过后合入 `main`（本地）。
2. **人工真机补测**：粮草充足账号进战斗目击 80 套 `skill_fx` 中命中的特效与 `legacy.*` 音效/经典 BGM；顺带完成主城连续拖拽/双指缩放防误触复核。
3. **转 Phase 11-B 阶段 1**：按 `FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md` 第零章推进 Ch.03 发奖底层（100 种 `treasure_types`）→ Ch.75/76/77/67 安全与存档基建；原 Wave A3/A4 继续冻结至阶段 2/3 尾声，不抢跑。
