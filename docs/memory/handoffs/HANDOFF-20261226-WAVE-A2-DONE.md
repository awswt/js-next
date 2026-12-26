# HANDOFF — Wave A2 技能 VFX 目录接线 + 原版 88 战斗 SFX + 经典 BGM 交付（2026-12-26）

> 对应 [`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](../../FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md) 阶段 0 之 **Wave A2**（Ch.80 + Ch.79 + 3D 资产压缩规范），承接 [`HANDOFF-20261226-WAVE-A1-DONE.md`](./HANDOFF-20261226-WAVE-A1-DONE.md)。
> 分支 `feat/art-wave-a2-vfx-sfx` ｜ 首版实现提交 `9b59cf8`（234 文件 / +3091 −12）｜ 主力阵容覆盖补强与真机战斗回归见 §6（本地提交，HEAD）｜ **本地已提交，待独立审计（Gemini）后合入 `main`；未 push 远端**。

## 1. 交付状态

| 项 | 状态 | 摘要 |
| --- | --- | --- |
| Ch.80 技能级 VFX 目录接线 | ✅ 完成 | 数据驱动 `skill-vfx-index`（1622 技能 / 143 动画 / 117 内置资产）；`dispatchSkillVfx` 四槽真实派发；84 套压缩 GLB 进 `skill_fx` 档并懒加载；未就绪回退核心特效 |
| Ch.79 原版 88 战斗 SFX + 经典 BGM | ✅ 完成 | `legacy.*` 音效计划接入 `soundPlanForHeroAction`（1332 技能 / 180 动画 / 62 原版短名全落盘）；`AudioManager` 支持 `legacy.*` 增益、`playClassicBgm('campaign'\|'capital')`（`p7/audio/bgm_*.mp3`）并与 `bgm_v2` 场景互斥；预留 Ch.78 VO 总线 `playVoice` / `VOICE_BUS_RESERVATION` |
| 3D 资产压缩与按需加载规范 | ✅ 完成 | 新增 [`docs/art/ASSET-COMPRESSION-AND-LOADING-NORM.md`](../../art/ASSET-COMPRESSION-AND-LOADING-NORM.md)；`skill_fx` 84 套原始 GLB 15.63 MB → GLB 4.28 MB + meta 1.36 MB（−72.6% GLB） |
| 门禁自测 | ✅ 全绿 | `typecheck` 0 错；全量 Vitest 61 文件 360 用例通过；Vite 生产构建成功；Debug APK 第二轮重建 240.69 MB 并安装冷启动 |
| 独立审计与合入 `main` | ⏭ 待办 | 本文档提交后交 Gemini 独立审计；通过后再将 `feat/art-wave-a2-vfx-sfx` 合入 `main` |
| 真机战斗内 VFX/SFX 运行期目击 | ✅ 完成（第二轮，240.69 MB APK） | 第33章·第2关「十绝阵·前·险道伏兵」3★ 大捷（2 回合，8/8 存活，0 损）；CDP 抓包 169 个已完成请求，含 `skill_fx` 4 套 GLB（`cast_poison` / `judubaofa` / `hengdao_dao` / `hengdaoduanjiang`）+ 13 个 `sfx_v2/*.mp3`；截图目击「剧毒爆发」与奥义「横刀断江」技能级 VFX 释放 |
| 主城连续拖拽防误触真机复核 | ⚠ 未执行 | Wave A1 遗留的真实机回归项，本轮未做拖拽/双指输入；建议人工补测 |

## 2. 改动清单（`9b59cf8`，234 文件 / +3091 −12）

### 2.1 生成脚本与索引
- 新增 `apps/client/scripts/build-skill-media-index.mjs`：读 `data/tables/seed/battle-parity.json`（`skill_animations` 540 / `skill_sounds` 291）、`skills.json`（3307）、`batch-vfx-catalog.generated.json`（780）与磁盘 `upgraded_pro` / `skill_fx`，生成：
  - `apps/client/src/scenes/battle/vfx/skill-vfx-index.generated.json`（约 105.3 KB，当前 107,851 B）：`stats`（modernSkills 3307、mappedToOriginal 3105、resolvedAnimations 2858、animationsWithAnyEffect 2591、skillsWithBundledFx 1622、animationsWithBundledFx 143、droppedUnbundledSlots 1661）、`assets`（117 stem：core 33 + skill 84）、`skills`、`names`、`animations`（四槽 `h/a/f/i` → `{s,d,dur}`）。
  - `apps/client/src/audio/skill-sfx-index.generated.json`（约 62.2 KB，当前 63,729 B）：`stats`（skillsWithSfx 1332、animationsWithSfx 180、distinctSoundNames 62、missingOnDisk 0、emptySkillSoundRows 110）、`rows`（`h/a/f/i` → `{n,d}`）。
  - 规则：`skill_<num>` → 原版 `skills.id`；命名技能仅按原版 `skills.name` 精确匹配（213/415 命中）；`winds_07→winds_06` 别名、`'-'` 静音不入索引；未命中不臆造。
- 新增 `apps/client/scripts/bundle-skill-vfx.mjs`：按技能引用频次选 stem → 调 `@gltf-transform/cli@4.5.1 optimize`（`--compress false --texture-compress webp --texture-size 256 --join false --flatten false --instance false --palette false --simplify false`，禁用 Draco/Meshopt）→ 校验 GLB 头与动画保留 → 写 `public/assets/vfx/skill_fx/<stem>__<stem>.glb` + `.meta.json` + 粒子 `pt_<sha1前12>.png`（内容寻址去重）→ 预算门禁（现 `--max-files 84 --budget-mb 10`，支持 `--dry-run`/`--force`）→ `skill_fx/manifest.json`（entries/totals/budgets）。
- 新增 `apps/client/scripts/skill-vfx-hero-priority.json`（§6）：`rosterHeroIds` 10 名当前在线主力武将，bundle 脚本把这些武将 ULTIMATE 技能经原版 `skills→skill_animations` 四槽引用、且 `art/unified_upgrade_runs` 有 `upgraded.glb` 源的 `battle_effects` stem 置于候选队首，其余仍按引用热度排序。
- 新增 `apps/client/scripts/build-vfx-tiers.mjs` 与 `public/assets/vfx/catalog/`：`tier-core.ndjson`（2）、`tier-tiered.ndjson`（32）、`tier-cdn.ndjson`（746），共 217.3 KB。

### 2.2 运行时接线
- 重写 `apps/client/src/scenes/battle/vfx/vfx-catalog.ts`（377 行）：**删除**旧会话人工中文技能名 `SKILL_VFX_BINDINGS` 与旧 `dispatchSkillVfx(skillName, actionType)`；新增 `resolveSkillVfxAnimationId(skillId, skillName)`、`dispatchSkillVfx(skillId, skillName)`（返回 `{animationId, cues:[{role, stem, asset, delayMs, durationSec}]}`，未命中返回 `null`）、`findSkillVfxAssetByGlbPath`、`collectSkillVfxAssets`、`skillVfxIndexStats`、`skillVfxBundledAssetCount`；保留 780 目录查询与 `loadVfxTier/findCatalogEntryInTier/resetVfxTierCache` 等既有 API。
- `apps/client/src/scenes/battle/vfx/OriginalFxProPlayer.ts`：`spawnSkillCatalog(skillId, skillName, actionType, profile, actorX/Y/Z, centerX/Y/Z, rotY, qualityScale): boolean` 按真实派发播放；`preloadForSkills`、`spawnCatalogAsset`、`loadCatalogFxAsset`（支持 `upgraded_pro` 与 `skill_fx`）；`SKILL_FX_ROLE_STYLE` 定义 handle/attack/fly/hit 四槽颜色、半径、抬升、时长与 HDR；资源未就绪返回 `false` 由调用方当帧回退。
- `apps/client/src/scenes/battle/BattleVfxLayer.tsx`：prop 改为 `skillQueries?: readonly SkillVfxQuery[]`（修复旧半成品 TS1128 多余 `}`），挂载后 120ms `preloadForSkills`；两处调用补 `action.skillId` 首参；`catalogNormalHit/catalogUltHit` 为 false 时保留 `spawnNormal/spawnUlt` 回退。
- `apps/client/src/scenes/battle/BattleStage.tsx`：从 `report.rounds[].actions[]` 去重收集本场 `{skillId, skillName}` 以 `skillQueries` 传入 `BattleVfxLayer`。
- `apps/client/src/audio/cues.ts`：`ScheduledSfxCue.name` 扩为 `SfxCueName = SfxName | \`legacy.${string}\``；新增 `LEGACY_SFX_GAIN=0.8`、`resolveSkillSfxAnimationId`、`legacySfxSourceFromCueName`、`legacyBattleCuesForSkill(skillId, skillName)`（按 `skill_animations` 时间：handle 0ms、attack `skill_handle_time`、fly `skill_fly_effect_start_time`、hit `skill_hit_delay_time`；角色增益 h0.82/a0.9/f0.86/i0.92；无字段返回 `[]`，不追加 `chop_03` 兜底）；`soundPlanForHeroAction` 在 `STUN_SKIP`/`DEFEATED_BY_DOT` 早退之后追加 legacy cues；新增 `CLASSIC_BGM_CATALOG={campaign:'p7/audio/bgm_campaign.mp3', capital:'p7/audio/bgm_capital.mp3'}`、`ClassicBgmTrack`、`VoiceLineCue`、`VOICE_BUS_RESERVATION={bus:'voice', channel:'battle', maxConcurrent:2}`。
- `apps/client/src/audio/AudioManager.ts`：`sfxHowls` 键扩为 `SfxCueName`，`sfxGainFor` / `ensureSfxHowl` 支持 `legacy.*` → `sfx_v2/<名>.mp3`；`AudioSnapshot.classicBgmTrack`；新增 `playClassicBgm(track)`（进入即淡出停止 `bgm_v2` 场景曲并置 `bgmTrack=null`，`setScene` 恢复 `bgm_v2` 时自动停经典 BGM）、`stopClassicBgm`、`playVoice(cue)`（`voiceHowls` 池，受 `battleSfxVolume×volumeScale` 控制，未解锁时排队待解锁同步）；`dispose` 卸载新增 Howl。

### 2.3 资产与测试
- 新增 `public/assets/vfx/skill_fx/`：首版 80 套 → 补强后 **169 文件（84 GLB + 84 meta + manifest，共 5.69 MB；manifest 52,485 B；GLB 4.28 MB + meta 1.36 MB，全部 Git LFS 指针入库）**；`upgraded_particles/` 共 96 文件 5.29 MB（新增 60 张 `pt_*.png`）；`catalog/` 3 个 NDJSON（LFS）。
- 新增 `apps/client/src/__tests__/wave-a2-vfx-sfx.test.ts`（14 个用例）：覆盖索引口径、117 资产落盘成对且 `skill_fx` 文件数 === `manifest.entries.length * 2 + 1`、压缩批次无 Draco/Meshopt 且动画保留 ≥60/84、四槽派发（`skill_zhaoyun_ult`/「七进七出」→ anim 2010 → `physcial_luanwu` 1.5s；`skill_huangzhong_normal`/「百步穿杨」→ anim 2013 → `duomingjujicast` handle 0ms + `duomingjuji` fly 700ms；`skill_gen_ult_2` → anim 2453 → core `qiankunquan_do`）、主力阵容优先批次（`skill_gen_ult_3007`/「如意金箍棒」→ 2829 → attack `ruyijingubang_cast`；`skill_gen_ult_57`/「声东击西」→ 2476 → fly `sheng_dong`；`skill_gen_ult_157`/「猛虎下山」→ 2210 → fly `menghuxiashan_hit1`；按 `skillId` 与按中文名等价）、未映射核心名将不臆造、`collectSkillVfxAssets` 去重、`OriginalFxProPlayer` 无浏览器/未就绪/`dispose` 安全、SFX 索引与 88 legacy manifest 口径、`legacyBattleCuesForSkill`（2013 → `care_01` 2000ms + `thunder_07` 500ms；2010 → `chop_03` 120ms）、`soundPlanForHeroAction` 叠加与早退不变、经典 BGM 与 VO 预留接口互斥。

## 3. 验证证据（本轮实测）

- `pnpm --filter @js/client typecheck` ✅ `tsc -p tsconfig.json --noEmit` 0 错误。
- `pnpm --filter @js/client exec vitest run` ✅ **61 个测试文件 / 360 个用例全通过**（wave-a2-vfx-sfx 14 用例；含既有 `audio.test.ts`、`vfx-profiles.test.ts`、`vfx-resilience.test.ts` 均未回归）。
- `pnpm --filter @js/client build` ✅ Vite 6.4.6 生产构建成功（13.36s）；仅既有 >500 kB chunk 提示。
- `pnpm --filter @js/client android:apk` ✅ 第二轮重建 `BUILD SUCCESSFUL`；APK `apps/client/android/app/build/outputs/apk/debug/app-debug.apk` **240.69 MB（252,381,679 B，2026-12-26 15:31:56）**，较 Wave A1 的 234.50 MB +6.19 MB（首轮 80 套版 240.16 MB / 251,822,816 B 已由本轮取代）；APK 内确认 169 个 `assets/public/assets/vfx/skill_fx/*`、96 个 `upgraded_particles/*`、3 个 `catalog/*`。
- MuMu 12 调试实例 `127.0.0.1:16448`（BRA-AL00 / Android 12 / 1080×1920）：
  - `adb install -r` **Success** → `am force-stop` + `am start -n com.jiangshen.game/.MainActivity` 冷启动成功（pid 8109），主城正常渲染（kinder Lv.54，战力 119,641，粮草 86/120）。
  - 点「征战」进入**第 33 章·第 2 关「十绝阵·前·险道伏兵」**（需 6 粮草，按钮可用）→ 点「出征」进入战斗；自动至战斗结束：**大捷 3★、2 回合、8/8 存活、敌方 0 存活、我方生命 96%**；奖励 `COPPER 27152 / PLAYER_EXP 1380 / HERO_EXP 1058 / SPIRIT 307`。
  - WebView DevTools 经 `adb forward tcp:9333 localabstract:webview_devtools_remote_8109` → CDP `Network` 全程抓包（`art/verify_shots/a2_r3_net_events.ndjson`，169 条 finished）：**`skill_fx` 8 条 = 4 套 GLB + 配套 meta**（`cast_poison`、`judubaofa`、`hengdao_dao`、`hengdaoduanjiang`）；`upgraded_pro` 40 条；`upgraded_particles` 15 条；`audio/sfx_v2/*.mp3` **13 个**（`battle_cast_bow/spear/fan/decree/halberd`、`battle_death`、`winds_04`、`recover_01`、`battle_burst_wind/star`、`battle_block`、`battle_hit_heavy`、`chop_03`）。
  - `/api/v1/campaign/challenge` 回包（`a2_r3_body_12.json`，battleReport 2 回合 14 动作）含敌方 `skill_gen_ult_78`「剧毒爆发」（ULTIMATE_SKILL）与 `mh_skill_2006`「横刀断江」（ULTIMATE_SKILL），与上述 `skill_fx` 加载一一对应。
  - 逐帧截图（`art/verify_shots/a2_r3_fight_*.png`）：`a2_r3_fight_15.png` 目击「剧毒爆发」技能级特效释放（第 2 回合，暴击 -3243/-4453）；`a2_r3_fight_16.png` 目击奥义「云策·横刀断江」技能级特效释放（巨环 + 光柱 + 紫色伤害 -7627/-7453）。logcat 应用错误级（`*:E`，`--pid=8109`）筛 `Capacitor/Console|Uncaught|TypeError|ReferenceError|GLTFLoader|skill_fx|skill_anim` **0 条命中**。
  - 仓库外截图/证据（`E:\google\workspace\js\art\verify_shots\`）：`a2_r3_home.png`（冷启动主城）、`a2_r3_campaign.png`（第33章第2关面板）、`a2_r3_fight_01..16.png`、`a2_r3_after.png`、`a2_r3_net_events.ndjson`、`a2_r3_body_12.json`、`a2_r3_summary.txt`；首轮证据 `a2_launch_boot.png`、`a2_campaign.png`、`a2_stage3_panel.png`、`a2_back_capital.png` 仍保留。

## 4. 未完成项 / 已知边界（供审计与后续会话）

1. **战斗内实际听感未人工听辨**：网络栈已证实战斗中加载 13 个 `sfx_v2/*.mp3`（legacy 音效路径使能），但未做音频输出听辨；经典 BGM `playClassicBgm` 的 `p7/audio/bgm_*.mp3` 在捕获脚本挂载前已加载、本轮 CDP 记录未覆盖；Ch.78 VO 总线仅有接口与单测预留，无真实 VO 数据。
2. **主城拖拽防误触真机复核未执行**（Wave A1 P2 遗留回归项）；本轮未向主城发送拖拽/双指手势，留待人工真机回归。
3. **覆盖边界**：780 目录中仅 84 套进入 `skill_fx` 压缩档，其余 696 套只在 `tier-cdn.ndjson` 索引中，不打包；143 条动画有内置 VFX 槽，未内置槽位 1661 个被安全丢弃（由核心 VFX 档案兜底）；改名后的核心名将技能（如 `skill_guanyu_ult`「武圣·青龙横斩」、`skill_main_normal`「破空斩」）无表数据对应，显式不派发。
4. **`chop_03` 兜底差异**：`resolveSkillSoundPaths` 对空 `skill_sounds` 行仍回退 `chop_03`（保持旧测试口径）；`legacyBattleCuesForSkill` 不为无音频字段的动画追加 `chop_03`（避免对空行误播）。
5. **经典 BGM 不入 `BGM_CATALOG`**：为保持 `audio.test.ts` 对 `BGM_CATALOG` 必须以 `audio/bgm_v2/` 开头的既有断言，经典曲目经独立 `CLASSIC_BGM_CATALOG` + `classicBgmTrack` 通道接入。
6. **未做 3 试点武将骨骼/压缩验证**（Wave A2 可选项），留给 Phase 11-B 阶段 3 前评估；未修改任何服务端权威数值/协议；未 push 远端。

## 5. 下一步

1. **交 Gemini 独立审计**：`feat/art-wave-a2-vfx-sfx`（`9b59cf8` + 覆盖补强提交 + 本文档提交）；通过后合入 `main`（本地）。
2. **人工真机补测（轻量）**：实际听辨战斗 `legacy.*` 音效与主城经典 BGM 切换；顺带完成主城连续拖拽/双指缩放防误触复核。
3. **转 Phase 11-B 阶段 1**：按 `FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md` 第零章推进 Ch.03 发奖底层（100 种 `treasure_types`）→ Ch.75/76/77/67 安全与存档基建；原 Wave A3/A4 继续冻结至阶段 2/3 尾声，不抢跑。

## 6. 第二轮补强（同日）：主力阵容覆盖补齐与真机战斗回归

- **动机**：首轮 80 套按引用热度选 stem，真机战力主力（美猴王、张奎、孙坚等现代 `skill_gen_ult_*` 命名技能）的奥义因 `skill_animations` 四槽指向的 GLB 热度较低而未被选中，实际战斗仍由核心 VFX 兜底。新增 `apps/client/scripts/skill-vfx-hero-priority.json`（10 名主力 `rosterHeroIds`），由 `bundle-skill-vfx.mjs` 优先排入候选队首，再按热度补足。
- **新增 4 套 GLB（+4 meta）**：`ruyijingubang_cast`（美猴王「如意金箍棒」`skill_gen_ult_3007` → 原版动画 2829 → attack 槽；其 hit 槽为纯粒子无 `upgraded.glb` 源，按口径丢弃）、`sheng_dong`（张奎「声东击西」`skill_gen_ult_57` → 动画 2476 → fly 槽）、`menghuxiashan_hit1`（孙坚「猛虎下山」`skill_gen_ult_157` → 动画 2210 → fly 槽）、`jinghuazhiyan`（动画 2204 等 11 个技能共用）。新增 2 张去重粒子贴图 `pt_3814aff9cf17.png`、`pt_65e639751eee.png`。
- **索引与批次**：`bundle-skill-vfx.mjs --max-files 84 --budget-mb 10` 重跑 → `manifest.json` totals（entries 84、rawBytes 16,393,144、glbBytes 4,484,684、metaBytes 1,430,740）；重建 `skill-vfx-index.generated.json`：`skillsWithBundledFx` 1591→**1622**、`animationsWithBundledFx` 139→**143**、`droppedUnbundledSlots` 1692→**1661**、内置资产 113→**117**（core 33 + skill 84）；`skill_fx` 文件数 161→**169**。
- **测试**：`wave-a2-vfx-sfx.test.ts` 增加 1 个用例（主力阵容优先批次，测 3 名主力奥义命中与路径存在、按名/按 id 等价），并将文件数断言改为由 manifest 动态推导；全量 359→**360** 用例通过。
- **真机回归**：重新 Vite build → cap sync → `android:apk`（240.69 MB）→ MuMu 12（127.0.0.1:16448）安装冷启动 → 第33章第2关实打一场（详见 §3）。结论：**技能级 VFX 数据链路在真机战斗实证成立**——敌方奥义「剧毒爆发」与「横刀断江」分别触发 `skill_fx` 的 4 套 GLB 加载并在画面呈现；`legacy.*` 音效资源 13 个被请求。此前「粮草不足无法进战斗」的环境阻塞已解除。
