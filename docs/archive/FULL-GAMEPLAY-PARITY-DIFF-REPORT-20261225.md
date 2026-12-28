> **历史归档（2026-12-27）**：本文件为 2026-12-25 原始全量审查快照（阶段 0–4 与 R4-Art 已全部合入 main），仅保留作历史溯源参考，不再维护。最新精准剩余差异、未落地玩法清单与优化排期请以 [../REMAINING-PARITY-AND-BACKLOG.md](../REMAINING-PARITY-AND-BACKLOG.md) 和 [../ROADMAP.md](../ROADMAP.md) 为准。

# 《将神》全量玩法与资产差异性审查总报告（81 项原子单玩法独立分章 · 零混装零重复版）

- **审查日期**：2026-12-25 ~ 2026-12-26（排期路线修订：2026-12-26）
- **审查分支**：`audit/full-gameplay-parity-20261225`（严格只读审查，**0 行生产代码修改**）
- **拆分原则**：**严格禁止把不同玩法拼在同一章**。1 种独立玩法 / 1 个独立子系统 = 1 个独立编号章节（共 **81 章**），跨系统根因仅归口至唯一主责章节（**0 重复项**），后续修复可直接按编号精准派单。
- **当前差异汇总**：共 **109 条**（已有代码实证 Bug **69 个**：`47 S0 + 12 S1 + 10 S2`；原版 0% 未落地玩法/机制 **40 个 M0**）
- **全仓覆盖账本**：
  - 客户端 UI 面板（`apps/client/src/ui/panels/**/*.tsx`）：**83 / 83（100%）**
  - 服务端路由 / 服务：`routes/*.ts` **36 / 36（100%）**、`services/*.ts` **49 / 49（100%）**
  - 原版 APK 配置表（`raw_assets/_table_names.json`）：**574 / 574 张原版表（100%）**
  - 原版 APK Managed DLL 反编译（本机 `zword.exe` CIL 反编译 + .NET Metadata 反射）：`Assembly-CSharp.dll` **760 / 760 类（100%）** + 7 个核心方法 CIL 伪代码实测反编译；`pbdata.dll` **2,403 协议类（100% `CtoS` RPC 通读）**；`dbdata.dll` **1,194 数据类**
  - 核心引擎 / 3D / 音频 / 特效 / 战力组装层：**100% 直读**
- **范围豁免（按用户确认已移除）**：
  1. 2D 装备/物品 UI 图标、武将头像、角色立绘及 UI 性质贴图（用户独立升级 UI 美术）。
  2. **重构后的独立玩家商城、独立 GM 运营后台及礼包/充值/VIP/商业化运营活动**：均不涉及战斗，已从缺陷清单移除，旧入口与原版对应项的替代指向详见文末 **[附录：商城 / 礼包 / 充值重构替代与入口指向指引](#附录商城--礼包--充值重构替代与入口指向指引)**。
- **签收结论**：**不通过（NO-GO）**

---

## 零、修复总排期与零返工执行路线（2026-12-26 结合 DSH 实况重排）

> **重排背景（2026-12-26 纠偏说明）**：
> 1. **阶段 0 离线美术资产生产已全部完工（v2.1.0）**：`UNIFIED_ART_UPGRADE_PLAN.md` 已推进至 v2.1.0（16 批次 / 1,494 项全绿），非 `battle` 7 组 125 套、`batch_06` 86 套 GLB、6 名基础名将映射、28 张 UI 双轨 WebP、296 枚 P7 图标及 67 套坏 GLB 无损修复均已产出并由 DSH 在 Wave A0 完成基线提交（`ceff2e6` / `5282543` / `43b7c1d` / `de0d6fa`），当前 MuMu 12 Debug APK 基线体积已达 **244 MB**。
> 2. **修正 3 处结构性返工顺序**：
>    - **先解耦视听，后装强耦合 3D 资产**：让当前 DSH 会话平滑收尾 Wave A1，并紧接完成与逻辑解耦的 **技能 VFX（80）+ 原版 88 战斗 SFX（79）**；但 **暂停原 `HANDOFF` 中的 Wave A3（3D 战场与灵兽挂点）与 Wave A4 全量 405 武将 GLB 替换**，将其分别并入「战斗 4×4 坐标与灵兽回放改造（阶段 2）」与「主角进阶形态/53 将表补齐（阶段 3）」之后执行，彻底避免 `BattleStage.tsx` 二次推倒重写与 APK 体积爆棚。
>    - **发奖底层与安全/存档前置为第一地基**：原版 100 种 `treasure_types` 与实例掉落（03）阻塞后续所有养成、副本、任务与社交；鉴权/等级守卫/动态存档备份/封禁任务作弊口（75/76/77/67 作弊口）前置到阶段 1，避免后续每增删表都要返工补存档。
>    - **补齐原排期遗漏的全部 S0 章节，并对 40 个 M0 分级裁剪**：将此前漏排的 13/14/16/17/20–27/31–32/36/44–45/48/52–58/63–68 全部纳入明确波次，40 个 M0 按 `v1.0 必补 / v1.1 扩展 / v1.2+ 延后` 分层治理。
> 3. **执行与 Git 纪律（遵循 `docs/AGENTS.md` 第 6 节）**：每波次必须从 `main` 切出独立功能分支、单波自检本地提交、审计通过再合入 `main`；单个 DSH 会话控制在 1 个波次内，避免单会话跑数百步触发高频压缩与限流。

### 阶段 0（当前衔接 · Wave A1 收尾 + 解耦视听快赢）：不打断现有成果，立刻落地低耦合视听
- **已完成基线（Wave A0 · 已提交 `main`）**：
  - 296 枚 P7 升级图标（`ceff2e6`）、28 张 UI 双轨 WebP（`5282543`）、`UnityVfxRuntime.ts` + 34 核心特效 + 780 目录索引（`43b7c1d`）、v2.1.0 文档与交接单（`de0d6fa`）；MuMu 12（244 MB Debug APK）登录主城通过。
- **Wave A1（已完成 · 独立审计通过 + 3 项 P2 全部收口 · 合入 `main`）**：
  - **交付提交**：分支 `feat/art-integration-wave-a1`（`c908c06` + `2c23141`，P2 修复 `d95f0ad`），已完成 **43（主城现改部分）**：删除 5 张错配贴图并保留 3 张语义匹配贴图 + 其余 3 建筑程序化径向光环；接入 `batch_04` 四灵兽（白虎/混沌/瑞狮/上古异兽，4 个 GLB 共 2.21 MB 经 LFS 入库，按事件 id 确定性轮换）与 `stabilizeBeastMaterials` / 蒙皮包围盒修复；修复银库 `workshop -> market` 跳转；清除临时 `window.__capitalDebug`；审计复测 `typecheck` / `test`（59 文件 333 项）/ `build` 全绿，P2 收口后 `typecheck` / `test`（60 文件 346 项）/ `build` 再验全绿。
  - **3 项 P2 已全部修复收口（`d95f0ad`）**：(1) 新增 `city-event-metrics.ts`，`CityEventNode` 气泡锚点 `bubbleY` 与命中球在灵兽加载完成后切换为真实高度（如混沌 3.12m）；(2) `stabilizeBeastMaterials` 改为先克隆材质再转换（不污染缓存共享材质），卸载时执行 `disposeBeastRuntimeResources`（`stopAllAction` + `uncacheRoot` + 释放克隆材质）；(3) 新增 `DragGestureGuard`（`drag-gesture-guard.ts`）+ `CameraRig` window 级指针收尾与 window 捕获阶段 click 拦截，根除多指 size===1 分支、小幅往复位移与 HUD 奇遇快捷按钮上的拖拽误触穿透；真机拖拽复核一并纳入 Wave A2 APK 回归。
- **Wave A2（独立审计通过 · 2 P1 + 5 P2 全部收口 · 真机回归通过；分支 `feat/art-wave-a2-vfx-sfx`）**：
  - **84 套战斗技能特效（VFX，含主力阵容优先批次）**：生成 `skill_animations`/`battle_effects` 数据驱动索引 `skill-vfx-index.generated.json`（88.2 KB；现代技能 3307 → 命中 3105 → 动画 2858；有内置槽位技能 1622 / 动画 143；117 个内置资产），`dispatchSkillVfx` 按四槽 `handle/attack/fly/hit` 真实派发（裁剪未内置 `handle` 槽后自动清零孤儿 `attack` 延迟）；`bundle-skill-vfx.mjs` 以 `@gltf-transform/cli optimize`（禁 Draco/Meshopt，WebP 256）压缩 84 套主力优先技能特效入 `skill_fx`：原始 15.63 MB → GLB 4.28 MB + meta 1.36 MB（−72.6% GLB）；`OriginalFxProPlayer` 统一共享缓存避免 `upgraded_pro` 重复加载，并接入 `playbackSpeed` 与 1×/2×/3× 倍速同步；780 目录动态切分为 `tier-core`(2) / `tier-tiered`(116) / `tier-cdn`(662) 严格互斥。
  - **79 原版 88 战斗 SFX 与原版经典 BGM + 78 预留**：`skill-sfx-index.generated.json`（命中 1332 技能 / 180 条 `skill_animations` 音频行 / 62 个原版短名全部落盘，空 `skill_sounds` 行 110）；`cues.ts` 新增 `legacy.*` cue 与 `legacyBattleCuesForSkill`，`soundPlanForHeroAction` 仅命中真实 `skill_sounds` 时叠加；`AudioManager` 补齐经典 BGM 解锁同步、切后台暂停恢复、滑杆音量联动、淡入实例增益同步与 `resumeSceneBgm`，并在 `AudioControls.tsx` 接入「配乐风格」切换入口（现代配乐 / 主城怀旧 / 征战怀旧）；`playVoice`/`VOICE_BUS_RESERVATION` 预留 VO 总线。
  - **压缩规范与验证**：新增 [`art/ASSET-COMPRESSION-AND-LOADING-NORM.md`](./art/ASSET-COMPRESSION-AND-LOADING-NORM.md)；`typecheck` 0 错、全量 Vitest **61 文件 362 用例**全绿、Vite build 与 Debug APK 构建通过；MuMu 12 `127.0.0.1:16448` 真机实测主城 3 次连续拖拽 0 误触、精英关 3★ 大捷并捕获主力奥义 `ruyijingubang_cast`（200）与 `upgraded_pro` 0 重复请求、2× 倍速复战 0 错、「主公府邸 → 音画」切换捕获 `p7/audio/bgm_capital.mp3` / `bgm_campaign.mp3`（200）且 Android `AudioFlinger` 0 dB 正常输出。
- **Wave C（轨道 3 · 已完成并合入 `main` `1d1fdc5`，含审计收口 `6f777b8`）**：
  - **全量离线压缩管线与测算**：新增 `apps/client/scripts/compress-3d-upgrade-assets.mjs` 与 `docs/art/WAVE-C-3D-PIPELINE-AND-PILOT-REPORT.md` / `wave-c-3d-pipeline-report.json`，完成 96 套场景（712.90 MB → 61.38 MB，−91.4%；`batch_05c` 11.13 MB + `batch_07b` 50.25 MB）与 136 套共享骨架（201.89 MB → 82.18 MB，−59.3%）离线 WebP 512 压缩测算（产物暂存仓外 staging，严守串行红线未塞入 Git LFS），并输出 13 套坏骨架与 17 套超 1 MB 骨架风险清单。
  - **3 试点高骨数原型真机闭环**：云霄（`hero_gen_276`）、美猴王（`hero_gen_3007`）、孟获（`hero_gen_90`）3 套压缩 GLB（合计 1.13 MB，零 Draco/Meshopt，全 WebP）经 LFS 入库，补齐原版别名表（修复孟获 `clips[0]=dead` 躺尸）、待机首帧骨骼矩阵归一化与躯干网格防误排守卫、共享 GLB 缓存 GPU 资源 `dispose`，MuMu 12 冷刷新进战 3 个 GLB 全返回 200、0 报错、JS 堆 45.2 MB。
- **Wave D（轨道 4 · 已完成并合入 `main` `a7d9abb`，含审计收口 `5423c89` 与全局横屏锁框 `53793d2`）**：
  - **外围体验提前收口**：完成 **60（神将榜与月度宝箱单面板收口，招贤单入口确认）**、**61（切磋与头像设置页内部术语清零）**、**69（邮件/聊天/福利/活动本地时区统一，去 UTC 硬编码）**、**74（`SoonModal.tsx` 物理下线 + 游客开局自定义道号与随机起名，防沉迷 M0 仍延后）**。
  - **附录 B 新玩家商城补齐与全局 16:9 横屏画框**：`WanbaoMallPanel` 新增精选页盛典 7 入口直达与「礼令/招财」直达子页签，内置 CDK 兑换（中文奖励提示）、招财进宝、天神赐宝（含失败态容错）；`apps/admin` 的 `EventsPage` 新增 14 活动键快捷热覆盖回填；客户端 `App.tsx` / `ModalHost.tsx` / `FloatingDrawer.tsx` 全局锁定 16:9 横屏手游画框（独立后台不受影响）。已完成客户端、服务端单测、四包类型检查与浏览器端到端实测。

### 阶段 1（Wave R1 · 玩法第一地基：发奖资源底层 + 安全与存档基建）
> **依赖说明**：全服几乎所有养成、副本、任务、社交都卡在 03 发奖断层；安全/存档前置可为后续所有阶段提供可靠回滚与回归环境。
- **03 全服发奖与 100 种资源底层（最高优先 S0）**：
  - 贯通原版 100 种 `treasure_types` 与 629 种道具体系，扩展 `rewards.ts`、`wp11-pve.ts`、`p7-pve-towers.ts`、`mail.ts`、`quests.ts`、`wp12-content.ts`、`wp7-economy.ts`，支持发放装备/护符/法宝/宝石/符石实例与打造/附魔/玄铁/护符工具等专属材料，彻底消灭 `unmapped` 静默吞奖。
- **75 / 76 / 77 + 67 作弊口（底层安全与存档基建）**：
  - **76**：补齐全部 `/p7/*` 与 `/wp10/catalog` 鉴权中间件。
  - **75**：为 WP8/WP9/WP10/WP11 等高阶养成与 PVE 路由补齐服务端等级解锁硬锁。
  - **67（安全切口先封）**：先下线或门禁拦截 `routes/quests.ts` 的 `recordActivityByButton` 前端自报作弊口。
  - **77**：将 `services/backup.ts` 改为覆盖全量 WP7~P97 新表（或按 Schema 动态导出/导入），并修复 `tools/p9_5_original_parity_audit.py:922` 报错。

### 阶段 2（Wave R2 · 战斗底座统一 + 灵兽参战回放 + 3D 战场一次到位）
> **依赖说明**：必须先定死 4×4 坐标系与 `spiritActions` 演出协议，再挂载 3D 战斗场景与灵兽模型，保证 `BattleStage.tsx` 只改一次、零返工。
- **01 核心战斗引擎 + 04 布阵 + 05 阵容预设**：
  - 彻底统一 4×4 布阵 UI 与战斗引擎/3D 舞台坐标映射（消除前排变后排与排/列技能错打）；同步清理 WP15 预设/切磋与实时 PvP 的 3×3 硬编码槽位（04）；还原阵型原版解锁链路（04）。
  - 修复 `fatalGuardOnce` 100% 失效与特技/阵型双反击漏洞（01）。
  - 补齐 WP13 / WP14A / WP8 全线 3D 战斗回放（01）；修复 `activateFormationSet` 漏换 WP10 养成与 `godListSlotId` 不生效问题（05）。
- **02 战斗特技系统**：
  - 按原版 `specialitys`（1,415 条 / 104 种 `effectKind`）优先补齐实战高频 `effectKind` 与核心战斗特技，系统性抬升 25.5% 覆盖率，并通过确定性同 Seed 回归门禁。
- **23 灵兽参战与 3D 回放链路（战斗侧核心）**：
  - 补齐后端 12+ 战斗入口传入 `spiritBeasts`；修复引擎灵兽出手轮转与 `NO_DAMAGE_HERO` 三星漏检；打通客户端 `playback.ts` / `battle-timeline.ts` / `BattleStage.tsx` 对 `round.spiritActions` 的完整演出回放。
- **81（3D 战场与灵兽舞台挂点 · 原 Wave A3 并入此处执行）**：
  - 在已定型的 4×4 坐标系与 `spiritActions` 契约上，按章节懒加载替换单石台（接入经压缩的 `batch_05c` 23 套 + `batch_07b` 64 套战场场景），并挂载 `batch_04` 灵兽与 `batch_07c` 无损真龙模型，实机验收全链路 3D 战斗。

### 阶段 3（Wave R3 · 双轨清理、战力统一、养成与核心产出闭环 + 36–47 骨武将升级 · **已合入 `main 1c39ba7`，剩余深度对齐项已转入后续排期**）
> **依赖说明**：先清理旧双轨并统一战力聚合管道，再将「装备/护符/法宝/宝石/符石」与其核心上游产出副本「地宫/洞天/封魔」捆绑打通，最后在主角进阶形态与缺失 53 将补齐后一次性完成全量武将 3D/2D 资产升级。
> **收口状态（2026-12-27）**：已完成旧双轨剥离、统一战力管道与阶段 4 加成挂载点（`team-attribute-bonuses.ts`）、07–12 养成闭环、31/32/36 玩法闭环、13–17/20–27 核心养成与科技残卷闭环、36–47 骨与 2D 资产升级，以及 SQLite/PG 迁移清单与断点登记、洞天选将上限（3 名）前后端对齐和 16 个主角绝技效果补齐（`4470823`、`6f4b02a`、`1c39ba7`）；不阻塞阶段 4 的长尾深度对齐项已全部转入下方阶段 4 / 阶段 5 / M0-B 排期。
- **旧双轨物理下线与战力单一管道**：
  - 下线旧版 4 槽装备（07）、旧 Phase 5 护符（11）、旧 `p7-artifact-gem` 宝石与法宝（09/12）、旧 Phase 5 仙子（23）、旧 Phase 5 押镖（38，统一归口 WP14A `ConvoyPanel`）。
  - 统一 `computeWp10Bonuses` 与 `player-modifiers.ts` / `battle-context.ts` 战力聚合：修复护符自身 0 战力（11）、法宝 0 战力（12）、灵兽专精 820 级 0 战力（23），并预留主城拼图（46）/军团科技（48）/称号（68）统一挂载点。
- **07–12 养成闭环 + 31/32/36 上游 PVE 产出玩法同步打通**：
  - **31 地宫（皇陵探宝）**：恢复 23 冢战斗探索、开箱与护符/法宝材料掉落，消灭纯领奖假按钮。
  - **32 洞天福地 & 36 封魔**：恢复洞天派遣/研究闭环与封魔组队协作框架。
  - **07 装备 / 09 宝石 / 10 符石 / 11 护符 / 12 法宝**：依托 03 与 31 产出建立材料与实例获取闭环（玄铁炼化、宝石精华、护符工具、法宝材料），并按需落地 **M0-A 高价值养成闭环**（见下方 M0 分级）。
- **13–17 / 20–27 主角、武将、灵兽养成与科技闭环**：
  - **13 主角系统**：打通 `star_techs/require_practice` 解锁 3 进阶形态（`1002/1003/1004`）与 75% 天赋页，补齐实战主动绝技，清除 UI `（待接入）` 文案。
  - **14 / 15 / 16 / 17**：修复天赋突破与橙将任务假战斗、补齐 `heroes.json` 缺失 53 名武将（14）；解除将魂熔炉 16 将截断（15）；修复练功房升级与奇遇触发（16）；修复至尊任务发奖/文案与 3 张关联表写接口（17）。
  - **20 / 21 / 22 / 24 / 25 / 26 / 27**：神将录守卫战与橙魂限购（20）；神将试炼真实战斗（21）；将星去除 77 号将硬编码并补全结算（22）；灵兽升阶落库与龙仙界真敌/俸禄（23/24）；科技树消费兵书残卷打通 `scrolls` 闭环（25/26）；封神榜槽位材料规则（27）。
- **81（36–47 骨全量武将 GLB + 2D 立绘替换 · 原 Wave A4 并入此处执行）**：
  - 在 13 主角 3 进阶形态与 14 全量武将表就绪后，基于 `gltf-transform` 压缩与按需分包方案，完成 `models/heroes/`（36–47 骨 + `hero3d-animator.ts` 动作契约）与 `public/anime-heroes/` 2D 立绘/头像替换，同时保护 `p9-ui-icons.test.ts` SHA-256 锁定，清理或收口 Live2D 空壳（81）。

### 阶段 4（Wave R4 · 主城统一、军团国战实战化、社交任务与视听体验收口）
> **并行交付记录**：见 [`HANDOFF-20261227-WAVE-R4-PARALLEL-DONE.md`](memory/handoffs/HANDOFF-20261227-WAVE-R4-PARALLEL-DONE.md)（本地分支 `feat/wave-r4-city-social`，未合并/未推送）。46/48/68 的最终战力聚合与 65 终校仍待 R3；48 军团任务配置缺原版表、78 缺真实 VO 录音，均未伪造。
> **依赖说明**：在战斗、发奖与全量养成数值全部闭环后，推进大地图/大型多人、社交聚合、全服任务埋点与战力拆解终校。
- **43 剩余 / 44 / 45 / 46 主城系统统一**：
  - 打通 WP12 2D 主城建造与 3D 主城状态（44），补齐建造材料消耗与主城剩余 3D 建筑扩展（43 剩余）；**【已完成 · 分支 `r4-art` Wave R4-Art-3 `7de13a5`】** 已补齐 `wp12-content.json` 缺失的 14 块初始地块（39/39 模型全命中真实 3D GLB），新增外环 10 座原版仙坊经典建筑（聚魂台/御兽台/古灵气池/兵甲铺/铜器铺/镇库仓/霓裳乐坊/云津鱼塘/名士豪宅/青瓦民居，合计 0.76 MB），并收尾全岛灵气微尘与外环光环特效。
  - 接通巡查真实战斗（45）与主城拼图战力加成（46）。
- **80 / 81 美术资源全量升级与遗留缺陷收口（【已完成 · 分支 `r4-art` Wave R4-Art-1~6】）**：
  - **其余翻新特效与 63 套章节战场场景（80 / 81）**：`models/battle_scenes/` 已全量内置 87 文件（41.58 MB，含 `battle` 23 + `campaign` 63 套，`ffc5d7b`）；剩余 662 项 VFX 已全量压缩内置（`828c4b6`：491 个新 GLB 仅 44.89 MB、复用 101 个既有 GLB、70 个纯粒子、299 张去重粒子贴图 49.76 MB），`tier-core=2 / tier-tiered=778 / cdn=0`（780/780 本地全覆盖），技能特效命中由 `1622` 提升至 `2476/3360`。
  - **共享骨架真源修模（81）**：已于 Wave R4-Art-6 从原版 `.unity3d` 包无损重建 6 套骑兵/孙权骨架（含挂骨武器与 7–8 动画），为 3 套弓兵补回原版贴图，修正 `nezha01` 实体/混天绫/风火轮材质为 `OPAQUE` 并修复贴图绑定，从 `hero02` 向 `hero03` 移植 138 通道真实 `damage` 动作（`hero03` 恢复 `usable: true`），清空 `RUNTIME_EXCLUDED_RIG_STEMS`。
  - **主角 2D 立绘重绘与四形态 2D/3D 一致化（13 / 81）**：已于 Wave R4-Art-5（`2cee220`）借助 ComfyUI 精绘修复女主空白脸立绘与头像，并将男女主 1001–1004 共 8 张独立四形态立绘 WebP 接入 `hero-visuals.ts` 与 `MainHeroFormSection.tsx`。
  - **基础货币与独立道具图标补齐（03 / 81）**：已于 Wave R4-Art-4（`cb92b69`）借助 ComfyUI 现有工作流升级 13 枚原版货币图标并生成 15 枚无原图缺失道具图标（含 `copper`/`spirit` 复用），更新 `reward-display.ts` 与 `item\d+` 精确解析；修复 `wp12-content.json` 6 幅法宝 `iconKey` 改指已有独立图标 `item90072..item90123`；`p9-ui-icons.test.ts` 锁定的 32 枚图标零变动。Live2D `layer-rig-v1` 维持按需扩展现状。
- **48 / 52–58 军团、国战与大型多人实战化**：
  - 军团任务接入闭环、军团科技接入战力（48；注：经实查原版 571 张表与 `quests-parity.json` 中 `type=4` 为 0 条，原版无独立军团任务配置表，需策划补充自研配置或明确降级归口）。
  - 消灭国战/突袭/乱斗/营救/天梯假战斗，全面接入 `simulateBattle`、行军时间、消费入账与多部队阵型/计略写接口（52/53/54/55/56）；补齐组队战（57）与跨服打造（58）核心报名/战斗/商店写链路。
- **60–66 PVP 与社交收口**：
  - 合并 WP14B 与 WP15 好友双轨（63）；统一 WP9/WP14B/WP13 声望三轨（64）；实化 WP14B 助战/好友宝箱/每日冲榜/回归礼/金抽逻辑（66）；~~清理竞技场/招贤双套旧面板（60）与切磋设置页内部术语（61）~~（**已完成 · Wave D `main a7d9abb`**）。
  - **65 战力拆解与对比终校**：在所有养成/拼图/军团科技/称号加成全部入池后，统一对齐 WP15 战力拆解与实战总战力。
- **67 / 68 / 69 / 74 / 78 任务、称号、外围体验与角色 VO**：
  - 补全日常与主线任务全系统真实埋点（67，从 12/63 拉齐）；成就称号接入真实条件、有效期与战力加成（68）。
  - ~~统一邮件/聊天时区显示（69）；还原创角起名并移除 `SoonModal.tsx` 占位路由（74）~~（**69 与 74 占位弹窗下线/游客自定义道号已完成 · Wave D `main a7d9abb`，原版创角选将流程与防沉迷 M0 待后续**）；角色 VO 注册式音轨通道已落地（78，**通道就绪但原版包体无任何 VO 素材，核心武将语音需外部录制后挂接**）。

### 阶段 5（Wave R5 · 新玩家商城补齐、阶段 3 遗留数据/深度治理、性能 QA 门禁与 v1.0.0-ts 发版）
> **交付记录（已合入 `main` · `v1.0.0-ts`）**：见 [`HANDOFF-20261227-WAVE-R5-RMB-MALL.md`](memory/handoffs/HANDOFF-20261227-WAVE-R5-RMB-MALL.md)（分支 `feat/wave-r5-mall-release`，基于 `main f4847a7`，已由主代理完成聚焦 diff 审计并合入 `main`，随发版打标签 `v1.0.0-ts`）。已落地：附录 B 第 3 项 RMB 直购礼包配置框架（`5bd23f1`，支付关闭 fail-closed）、第 17 项至尊任务 `id=6` 武将奖励映射（`30dee76`）、第 13 项主角星灵科技修为扣费 + `army_stars` 760 行完整天赋表（`cc1286b`）、主城 DrawCall 治理（`fc8d94d`）、战场 DrawCall 治理（`f7df72e`）、社交面板拆分（`9a8767c`）、Chrome 110 CSS 产物门禁（`7e4af8e`）、UI 现代化守卫修复（`4cd77ea`）、全量无缓存串行门禁与 Release APK + MuMu 12 全链路实机终验（见 §10）。**阶段 5 长尾追补（2026-12-28，并行子代理 + 主代理整合，已由主代理聚焦审计并合入 `main`，见 [`HANDOFF-20261228-STAGE5-PARITY-REMAINDER.md`](memory/handoffs/HANDOFF-20261228-STAGE5-PARITY-REMAINDER.md)）**：07–12 养成长尾按原版对齐（橙宝石摘除 + 法宝降级返还，`fc2e4e5`）；14 全量武将同名去重清洗 + 存档映射迁移（`613a070`）；31/32 地宫 12 条原版协议 + 3D 战报回放 + 洞天元宝加速/突发事件（`549a33c` + `129dbc6`）；合入后修复 `22b3769`（地宫自动出征配置改用 `QuantityStepper`/`ToggleSwitch` 通过 UI 现代化门禁；武将 GLB 预算断言随 `hero_gen_278` 下线更新为 396）。历史分支清理与 `v1.0.0-ts` 标签是否移动仍需负责人确认（候选清单见交接单 §11）。
- **附录 B 新玩家商城 10 项遗漏补齐（10/10：9 项经 Wave D `main a7d9abb` 补齐入口与热控，第 3 项 RMB 直购礼包配置框架经 `feat/wave-r5-mall-release` `5bd23f1` 补齐）**：
  - 已在 `WanbaoMallPanel` / `FestivalHubPanel` 与 `apps/admin` 中补齐首充/首单、成长基金、累充累消、团购、SP/礼包武将、运营抽奖、节令活动、VIP 每日商店/权益表、限时商店与玩家侧 CDK/招财/天神赐宝入口及后台 14 活动键快捷覆盖；**第 3 项 RMB 直购礼包配置框架**已在 `feat/wave-r5-mall-release`（`5bd23f1`）落地：礼包支持 `rmb` 币种配置（单位：分），经 `mall_good` 支付订单下单与回调履约发奖并写入购买记录，保持 `PAYMENT_CHANNELS_ENABLED=false` fail-closed（未合并/未推送）。
- **阶段 3 转入的数据治理与长尾深度对齐（已完成，2026-12-28 长尾追补合入 `main`）**：
  - **14 全量武将表 448 将同名去重清洗（已完成，2026-12-28，`613a070`）**：以原版 `general_templates` 为唯一真源收口为 **421 将**（`hero_main` + 420 个 `hero_gen_<gid>`）。移除 12 个手写种子（`hero_guanyu/zhangfei/zhaoyun/zhugeliang/huangzhong/caocao/dianwei/zhangliao/zhouyu/sunshangxiang/lvbu/diaochan`）并映射到原版同将 canonical 行（`hero_gen_67/68/69/101/96/102/95/76/77/3003/86/99`）；清理 15 个原版占位/同品质脏行并映射到完整 canonical 行（`231→39`、`245→43`、`290→46`、`291→50`、`249→256`、`278→1119`、`279→209`、`280→1216`、`281→272`、`289→211`、`292→293`、`1219→1220`、`2018→1107`、`2021→1112`、`2024→1218`）；原版 23 组跨品质同名保留（清理后共 27 组同名、每组恰为不同品质 2 行，无同名同品质碰撞、无 `？？？` 占位）。同步重生成 421 份 design cards/音频/VFX 画像、394 份已产美术（visual-index 395 含主角女体）、27 条美术 alias、70 张 cutin、技能表（3360→3320）及 wp14a 映射（435 条 gid→canonical hero），并把旧资产按 canonical id 重命名。存量存档：启动迁移 `canonicalizePersistedHeroSaves` 在 SQLite/PG 事务内合并同名重复武将（保留高星/等级/经验并转移布阵/装备/神魂/天赋/宝石等全部 row-uuid 引用）、合并碎片/升级/英雄货币，并重写奖励/邮件/战报等 JSON 中的旧模板 id；备份恢复路径同样在入库前规范化旧备份行；奖励发放/通用解锁/至尊奖励/限定商店等写入入口统一 canonicalize。未新增 SQL migration（sqlite 最新仍 `0026`、pg 最新 `0024`）。详见 [`HANDOFF-20261228-STAGE5-HERO-DEDUPE.md`](memory/handoffs/HANDOFF-20261228-STAGE5-HERO-DEDUPE.md)。
  - **31/32 地宫与洞天协议深度对齐（已完成 · `549a33c` + `129dbc6`，已合入 `main`）**：在 23 冢战斗/开箱/掉落与洞天探索/派遣/研究闭环之上，按原版 `GraveChestUI` / `GraveChooseUI` / `GraveLevelUI` 与 `grave_*` 配表补齐地宫 12 条原版协议全链（读档/战役/逐阵战斗/购买次数/自动出征/投降/开宝箱/刷新宝箱/超级宝箱/活动宝箱/分解/一键拾取，含原版价格、VIP 购买上限、活动里程碑奖励）；地宫战斗返回标准 `battleReport` 并经 `campaign-store.startGraveBattle` 接入客户端 3D 战报回放；洞天新增元宝时间加速（`POST /p7/dongtian-grave/dongtian/speedup`）与确定性派遣突发事件（额外宝箱 / 守卫战）；所有地宫/洞天元宝消耗写入 `player_consume_ledger` 累消流水（`129dbc6`）。详见 [`HANDOFF-20261228-STAGE5-GRAVE-CAVE.md`](memory/handoffs/HANDOFF-20261228-STAGE5-GRAVE-CAVE.md)。
  - **07–12 养成长尾操作（已完成，`fc2e4e5`）**：按原版 `ArtifactDowngradeUI.cs` / `Artifact.cs` / `AmuletUI.cs` / `Gem.cs` 对齐。法宝降级重置为 Lv.1，累计 `GetCost(0, level)` 折算免费 90% / 消耗 10 元宝 100% 返还铜钱与灵石（原版强化石口径按 js-next 铜钱 + 灵石换算）；煌彩宝石（`color === 3`，模板 43）未镶嵌且背包内未镶嵌煌彩 ≥ 9 颗时可「橙宝石摘除」，免费按成长值 ×5、消耗 10 元宝按成长值 ×6.5 返还 `gem_shard`（不返还精华，成长值 0 不扣元宝），普通拆解不再允许煌彩。规则配置进 `wp10-equipment-tech.json`（`artifactDowngrade` / `orangeGemRemove`），共享报价 `getArtifactDowngradeQuote` / `getOrangeGemRemoveQuote` 与服务端 `POST /artifacts/:id/downgrade`、`POST /gems/:id/remove-orange` 及客户端双报价确认框同源（详见 `HANDOFF-20261228-STAGE5-T6A9-WP10-ORIGINAL-PARITY.md`）。
  - **13 主角星宿扣费与 760 行天赋表切换（已完成，`cc1286b`）**：星灵科技改为按 `star_techs.require_practice` 逐节点扣减修为余额（`player_main_hero_currencies.star_tech_level` 持久化，新增 sqlite `0026` / pg `0024` 迁移），形态解锁由星灵科技等级（Lv.70/84/98）判定；天赋页切换为 `army_stars` 760 行完整表（四形态各 190 星，含 `reqlevel` 与 `divine_soul` 门槛、`isall` 共鸣），主角属性按当前形态 + `isall` 结算（详见 handoff 文档 §6）。
  - **17 至尊任务 `id=6` 配表缺口（已完成，`30dee76`）**：`id=6` 原表缺 `award_treasure` 按 0=`general` 读取，`award_param=422` 经 `army_templates#422` 孙尚香映射到 `general_templates#3003`（`hero_gen_3003`）；`award_amount=2` 首份解锁武将本体、重复份折算碎片（`hero_fragment:hero_gen_3003`），`unappliedRewards` 清空；`premium_quest_news` / `premium_general_quests` / `purple_gen_frees` 写接口已在同服务补齐（详见 handoff 文档）。
- **全量性能与发布门禁（原 Wave A5 + P10 WP29）**：
  - **主城 `DrawCall <= 80`（已完成，`fc8d94d`）**：归一化 R4 地标/`wp12` GLB 材质 `alphaMode`（新增 `scripts/art/normalize-capital-glb-alpha.py`，仅改 JSON chunk）、静态网格合批 + InstancedMesh。默认城基线 **78**（天空 1 + 云海 3 + 浮空奇观 3 + 岛体地形 14 + 6 大建筑 16 + 原始光效 4 + R4 十座地标 23 + 平台底座 2 + 3 个事件 12），最轻灵兽 79、最重灵兽（混沌双网格）**80**；口径为 `renderer.info.render.calls`（主渲染 + 主光阴影 pass，后处理全屏 pass 与玩家自建 `wp12` 增量不计）。验收测试 `apps/client/src/__tests__/capital-perf.test.ts`。
  - **战场 `DrawCall <= 80`（已完成，`f7df72e`）**：单位阴影 / 底座 / 神环全部实例化（阴影 1 + 底座 1 + 神环 RED/GOD 2 桶，底座发光用 `instanceColor` 复刻品质色），槽位框 4 合 1（`instanceColor` 四色），透明双面材质统一 `forceSinglePass`（含 `HeroGlbCache` 对武将 GLB 的稳定化）。86 个真实战场 GLB 合批后最差 **19**；**典型 5v5（含 2 GOD）64**、**最差 8v8 全 GOD 77**、最重主角模型 `hero_main_female_mage.glb`（4 网格）+3 = **80**。验收测试 `apps/client/src/__tests__/battle-perf.test.ts`。
  - **超大前端面板拆分（起点，`9a8767c`）**：按 WP29「只拆高频维护 / 有 bug 的文件」原则，`SocialEventsPanel.tsx` 1093 → 49 行，拆为 `social-shared.ts`、`FriendCardView.tsx`、`FriendsSection.tsx`、`ChatSection.tsx`、`LotterySection.tsx`、`EventsSection.tsx`（导出与行为不变，定向测试 15/15）。其余超大面板（`WanbaoMallPanel` 1562、`Wp10EquipmentPanel` 1461、`Wp8ProgressionPanel` 1384、`ShopPanel` 1244、`Wp12ContentPanel` 1237 等）转入后续渐进拆分待办。
  - **Chrome 110 WebView 运行期内存与 CSS 兼容（已完成，`7e4af8e` + 真机）**：新增 `pnpm --filter @js/client check:webview-css`（`apps/client/scripts/check-webview-css.mjs`）扫描未加 `@supports` 保护的 `oklch()/oklab()/color-mix()`、`@starting-style`、`view-transition`、`text-wrap: balance`，当前 dist 0 违规（451 处 `color-mix` 全部在 `@supports` 内）；真机 WebView `110.0.5481.154.1` 上主城 / 征战 / 3D 战斗回放 / 结算 / 回放复播全链路通过，logcat 0 异常，PSS 主城 121,938 KB、结算后 140,383 KB、回放中 128,269 KB（改造前旧包主城基线 140,930 KB），同水平无异常。已知遗留：`[field-sizing:content]`（`seal-devil-group-panel.tsx:108`，Chrome 123+）旧 WebView 退化为单行输入，可接受。APK 包体不设硬上限（Release APK 495,651,174 字节，全部资源内置）。
  - **`models/heroes/` 旧版基线评估（结论：v1.0.0-ts 不能退场）**：397 个 GLB / 172.41 MB（长尾追补全量武将去重下线脏行 `hero_gen_278.glb` 后为 396 个 / 172.14 MB）；`hero-rig-index.generated.json` 统计 `copied 136 / usable 123 / unusable 13 / heroesMapped 280 / heroesUsable 265`，396 个武将含 `model3d`，其中 **131 个仅基线可用**（如 `hero_gen_117..122`、`hero_gen_1222..1225`），265 个有可用共享骨架的武将也仍以基线作最终回退（`resolveHeroGlbCandidates`：pilot → rig → baseline）；`HeroPreview3D.tsx` / `HeroGlbCache.ts` 直接读基线路径，另有 1 个 GLB 未被引用。待后续把 131 个仅基线武将迁到可用共享骨架后再退役。
  - **全量无缓存门禁（已完成）**：单包串行 `typecheck` / `vitest --maxWorkers=2` / `build`。`@js/shared` 33 passed | 1 skipped 文件、306 passed | 7 skipped 用例；`@js/server` 52 passed | 1 skipped 文件、338 passed | 4 skipped 用例；`@js/admin` typecheck + build 通过（无 test 脚本）；`@js/client` 首次全量暴露既有 `ui-modernization-guard` 2 项失败（`Wp13CrossServerSection.tsx` 原生 `<select>` + 工程黑话），经 `4cd77ea` 改为 `SelectMenu` 并改写文案后**全量重跑 78/78 文件、467/467 用例通过**，build 通过（仅既有 chunk 体积警告），`check:webview-css` 通过。**长尾追补合入后全量无缓存复跑（2026-12-28，串行、`--maxWorkers=2`）**：`@js/shared` 34 passed | 1 skipped 文件、312 passed | 7 skipped 用例；`@js/server` 54 passed | 1 skipped 文件、349 passed | 4 skipped 用例；`@js/client` 78/78 文件、470/470 用例（首次暴露 `ui-modernization-guard` 原生控件 1 项 + `battle-perf` 武将 GLB 397 预算断言 1 项，经 `22b3769` 修复后全绿）；shared/server/client/admin typecheck、shared/client/admin build 通过，`check:webview-css` 0 违规（`index-au96CIn6.css` 241.0 KB，guard 内 `color-mix` 452 处）。
  - **Release APK + MuMu 12 全链路实机终验（已完成）**：`cap sync android` + `assembleRelease` 产出 `app-release.apk`（495,651,174 字节，SHA-256 `E7F1C5FC99BD7ED508B3F0E7606CDB29B714D9565DD702EF1162F40E75F8232E`，已签名 `CN=Jiangshen Remake`），安装到 MuMu 12（`127.0.0.1:16448`，WebView 110）；独立验证库 `r5_device.sqlite` 上完成 登录 → 主城 → 第 1 章第 1 关（剧情跳过 → 3D 战斗回放 → 大捷 ★★★ → 回放 → 主城 1/420）→ 第 1 章第 2 关（大捷 ★★★ → 主城 2/420）→ 章节地图；截图与内存数据见 handoff §10。
  - **清理已合入历史分支与打正式 Release Tag（`v1.0.0-ts`）（部分完成）**：Release Tag `v1.0.0-ts` 已打在 `main` 的 Wave R5 合并提交并推送；分支清理按计划文档 §5 WP29 第 3 条需负责人二次确认（本轮只列出 `git branch --merged origin/main` 候选清单，未删除任何分支 / worktree）。

### 附：40 项 M0（原版 0% 未落地玩法）分级治理清单（防止拖垮 v1.0 主线）
- **M0-A（随阶段 2–3 顺手落地的高价值闭环，8 章）**：`01` 战斗冷却基础支持、`08` 装备附魔与挖矿采灵、`09` 宝石分解/培养/橙宝石摘除、`10` 符石开孔/镶嵌/合成、`11` 护符分解/替换、`12` 法宝锻造/进阶/降级、`25` 科技树队列/CD、`29` 主线战役扫荡托管（高频刚需）。
- **M0-B（v1.1 玩法资料片批次，22 章）**：`06` 洛书、`07` 装备批量锻造、`14` 修为兑换/考核/升阶、`15` 橙魂兑换、`18` 圣阶抽卡、`19` 武将互换、`22` 将星选将/刷新/复活、`27` 封神榜成就、`28` 神格采矿、`30` 外传与精英战役、`33` 镇妖塔体力/刷新、`34` 八卦塔药水/抽奖/必杀、`35` 地阁复活/必杀、`37` 大富翁与试炼迷宫、`39` 天界征战、`40` 镜湖神庙、`45` 巡查槽位购买、`47` 主城驱怪与好友助战、`49` 军团副本 Boss、`50` 军团神树、`51` 军团抽奖、`67` 明月/赵云专属任务。
- **M0-C（v1.2+ 远期外围与按需合规项，10 章）**：`41` 木人桩挑战、`42` 打坐冥想、`59` 跨服争霸竞猜、`62` 预设武将公平选将切磋、`63` 好友详情/装备/成就查看、`70` 全服战报管理与 URL 回放、`71` 俱乐部、`72` 点将台、`73` 小秘书、`74` 防沉迷系统（仅国内合规上架时开启）。

---

## 一、战斗与底层基础（01 ~ 06）

### 01. 核心战斗引擎
- ~~**S0 · 4×4 布阵 UI 与 3×3 战斗引擎/3D 舞台坐标错乱**：UI 按 4×4 有效格存 `slot` (`0..7`)，但引擎与 3D 舞台按 3×3 (`Math.floor(slot/3)`) 判定前后排，导致前排肉盾变后排、排/列技能全打错目标。~~  已在完成 (Wave R2阶段修复)
  - 证据：FormationGrid.tsx:76-105`, `formation-utils.ts:18-28`, `targeting.ts:12-14`, `engine.ts:163`, `battle-timeline.ts:12-31`
- **S0 · WP13 / WP14A / WP8 全线缺失 3D 战斗回放**：国战/突袭/乱斗/天梯/积分赛/营救 6 大战斗仅弹 Toast；世界地图占城/掠夺与押镖劫镖仅文字条；WP8 将星挑战仅存 `{won, rounds}`。
  - 证据：`Wp13*Section.tsx`, `WorldMapPanel.tsx:98-144`, `ConvoyPanel.tsx:14,124`, `Wp8ProgressionPanel.tsx:126`
- **S1 · `fatalGuardOnce` 免死天赋 100% 失效 + 双反击漏洞**：`battle-context.ts:120` 已传 `fatalGuardOnce: true`，但 `engine.ts:854` 只查 `targetTraits?.fatalGuard` 彻底忽略；特技反击与阵型反击分属两段校验可单次触发两次反击。
  - 证据：`Wp10EquipmentPanel.tsx:100,129`, `battle-context.ts:120`, `engine.ts:118-119, 346-356, 854, 944-962, 1058-1067`
- **M0 · 战斗冷却机制缺失**：原版 `battle_cds` 表全仓 0% 落地。
  - 证据：`raw_assets/_table_names.json` (`battle_cds`)

### 02. 战斗特技系统
- **S0 · 原版特技系统仅覆盖 25.5%**：104 种 `effectKind` 仅实现 28 种，1,415 条原版特技中 1,080 条无实战效果。
  - 证据：`packages/shared/src/battle/parity-effects.ts` (396L)

### 03. 发奖与 100 种资源底层体系
- **S0 · 全服发奖与原版 100 种资源 / 629 种道具体系底层断层**：`items.json` 仅 64 条基础道具，`rewards.ts`、`p7-pve-towers.ts`、`mail.ts` 均锁死只认这 64 条，导致全服副本/爬塔/邮件根本无法掉落或补发任何装备/护符/法宝/宝石/符石实例或专属材料；原版 100 种 `treasure_types`（含 60 种打造材料、附魔石、宝石精华 `cost_type=46`、玄铁、护符工具等）0% 贯通，`quests.ts` 错转/丢弃 ~85 种，`wp12-content.ts` 静默吞掉 `unmapped`，`wp7-economy.ts` 9 个类型标 `UNSUPPORTED`。
  - 证据：`data/tables/items.json`, `services/rewards.ts:124-129`, `services/wp11-pve.ts:106-113`, `services/p7-pve-towers.ts:74-81`, `services/mail.ts:101-105`, `services/quests.ts:180-227`, `services/wp12-content.ts:591,1247,1485`, `routes/wp7-economy.ts`

### 04. 布阵与阵法系统
- **S0 · 阵型解锁改用玩家等级投影**：偏离原版主线/科技解锁链路。
  - 证据：`formulas/formations.ts` (`design-projection:player_level`)
- **S1 · WP15 预设/切磋与实时 PvP 硬编码 3×3 旧槽位**：未接入 4×4 阵型模板与 `deploySlots` 上限。
  - 证据：`wp15/PresetTab.tsx:31,84`, `wp15/DuelTab.tsx:110`, `PvpPanel.tsx:98,104`

### 05. 阵容预设系统
- **S0 · 阵容预设漏换 WP10 养成与封神榜槽位**：`activateFormationSet` 只换旧版 P5 装备/护符与 P7 法宝，无视 WP10 装备/护符/法宝/宝石/符石，且 `godListSlotId` 保存后从不校验也不生效。
  - 证据：`services/formations.ts:340, 386-398, 538-579`

### 06. 洛书（阵核拼图）
- **M0 · 0% 落地**：`formation_core_initializations`, `formation_core_piece_infos`, `formation_core_piece_templates`, `formation_core_upgrades`, `formation_core_upgrade_resources`（5 表）在 `formations.ts` 明确写死 `LUOSHU_RESERVED_NOTE`（仅持久化预留，0 战斗加成与 UI）。
  - 证据：`services/formations.ts:38-39`, `raw_assets/_table_names.json`

---

## 二、装备、护符、法宝与镶嵌养成（07 ~ 12）

### 07. 装备系统
- **S0 · WP10 6 槽装备 0 产出闭环 + 玄铁炼化缺材料 + 与旧版 4 槽装备双轨冲突**：除创号白送外全文件无任何新增装备写接口，玄铁炼化无玄铁材料纯扣铜钱；旧版 4 槽装备（`HeroStagePanel`/`EquipmentPanel`）与新版 6 槽装备（`Wp10EquipmentPanel`）双轨并存导致属性重复叠加膨胀。
  - 证据：`services/wp10-equipment-tech.ts:341-492, 883-930`, `HeroStagePanel.tsx:75-80`, `EquipmentPanel.tsx:73`, `Wp10EquipmentPanel.tsx:34-41`
- **M0 · 原版装备批量锻造 0% 落地**：原版 `EquipmentForgeBatchUI`（`CSEquipmentBatchForge_0x385`, `Open_0x386`, `Choose_0x387` 与 `_character_batch_forge`）全缺。
  - 证据：原版 `Assembly-CSharp.dll` (`EquipmentForgeBatchUI`), `pbdata.dll` (`CSEquipmentBatchForge*`)

### 08. 装备附魔与挖矿采灵
- **M0 · 0% 落地**：`equipment_enchants`, `enchant_dig_awards`, `enchant_harvest_chances`, `enchant_harvest_golds`, `enchant_prices`, `enchant_times`（6 表）在 `wp10-equipment-tech.ts` 仅吐只读 catalog，0 附魔与挖矿采灵写接口/UI；原版含 `CSEquipmentEnchant_0x450` 及 `CSEnchantDigSliver/Gold/GoldMany/GoldNew/DragonProtect_0x339..0x340`。
  - 证据：`services/wp10-equipment-tech.ts:209-215`, 原版 `pbdata.dll` (`CSEnchantDig*`, `CSEquipmentEnchant_0x450`)

### 09. 宝石系统
- **S0 · WP10 宝石 0 产出闭环 + 与旧版 `p7-artifact-gem` 冲突**：除创号白送外无任何宝石掉落/合成产出写接口（且底层缺宝石精华 `cost_type=46` 贯通）；旧版 `p7-artifact-gem` 宝石链路未下线。
  - 证据：`services/wp10-equipment-tech.ts:1408-1520`, `routes/p7-artifact-gem.ts`
- **M0 · 宝石分解、宝石培养与橙宝石摘除 0% 落地**：原版含 `CSGemDisassembly_0x4D2`、`CSGemTrain_0x4D4` 与 `CSRemoveOrangeGem_0x3E0`。
  - 证据：原版 `pbdata.dll` (`CSGemDisassembly_0x4D2`, `CSGemTrain_0x4D4`, `CSRemoveOrangeGem_0x3E0`)

### 10. 符石系统
- **S0 · WP10 符石 0 产出闭环**：除创号白送外全文件无任何新增符石/符石掉落写接口。
  - 证据：`services/wp10-equipment-tech.ts:1521-1646`
- **M0 · 装备符石开孔、镶嵌、摘除、合成与一键升级全链缺失**：原版含 `CSEquipmentRunePlugin_0x388`, `Pullout_0x389`, `OpenSlot_0x38A`, `Fuse_0x38B`, `RapidUp_0x38C` 及 `high_stone_buy_templates`。
  - 证据：原版 `pbdata.dll` (`CSEquipmentRune*`), `raw_assets/_table_names.json` (`high_stone_buy_templates`)

### 11. 护符系统
- **S0 · WP10 护符自身 0 战力加成 + 缺锻造工具材料闭环**：护符兑换/开槽/神铸纯扣铜钱（缺原版 `amulet_forge_tool` 材料），且 `computeWp10Bonuses` 对护符自身阶位/品质/神铸/特技 **0 战力加成**（仅计算镶嵌其上的宝石）。
  - 证据：`services/wp10-equipment-tech.ts:159, 715-741, 1067-1144`
- **S1 · 旧版 Phase 5 护符路由与 WP10 护符双轨并存**：旧 `/amulets/*` 仍与新版 WP10 `/amulets/*` 共存。
  - 证据：`routes/phase5.ts:252-282`, `routes/wp10-equipment-tech.ts:194`
- **M0 · 护符分解与护符替换 0% 落地**：原版有 `AmuletDisassemblyUI`（`CSAmuletDisassembly_0x4D3`，已反编译 `OnGoldDisassembly` `0x060001A1`）与 `CSAmuletSwap_0x4D1`。
  - 证据：原版 `Assembly-CSharp.dll` (`AmuletDisassemblyUI`), `pbdata.dll` (`CSAmuletDisassembly_0x4D3`, `CSAmuletSwap_0x4D1`)

### 12. 法宝系统
- **S0 · WP10 法宝 100% 空气（0 战力加成）+ 0 材料获取闭环 + 与旧版 `p7-artifact-gem` 双轨冲突**：`computeWp10Bonuses` 接收 `input.artifacts` 但函数体内从未读取；升级/继承/制衡纯扣铜钱灵玉元宝，无任何法宝材料获取入口；旧版 `p7-artifact-gem` 神器/法宝路由并存。
  - 证据：`services/wp10-equipment-tech.ts:667, 686-768, 1231-1372`, `Wp10EquipmentPanel.tsx:730-869`, `services/p7-artifact-gem.ts:315-428`
- **M0 · 法宝锻造、进阶与降级重生 0% 落地**：`forgeLevel` 永远为 `0`，无任何锻造/进阶/降级写函数；原版含 `ArtifactForgeUI`（`CSArtifactForgeInit/Growup/WantForge_0x804..0x806`，已反编译 `growup` `0x06000280`）、进阶（`0x707/0x708`）及 `ArtifactDowngradeUI`（`CSArtifactDowngrade_0x32C`，已反编译 `0x06000272`）。
  - 证据：原版 `Assembly-CSharp.dll` (`ArtifactForgeUI`, `ArtifactDowngradeUI`), `pbdata.dll`

---

## 三、主角、武将、灵兽与科技养成（13 ~ 28）

### 13. 主角系统
- **S0 · 主角 3 进阶形态（`1002/1003/1004`）与 75% 天赋页永久锁死 + 主动绝技残缺**：因 `star_techs/require_practice` 未接入，正常游玩无法解锁进阶形态，导致 `upgradeMainHeroTalent` 拦截 570/760 星天赋；实战主动绝技仅 2 个（`2005/2006`），UI 直接向玩家暴露 `（待接入）`。
  - 证据：`services/main-hero.ts:4-7, 55, 218-224, 293-320`, `services/main-hero-talents.ts:126`, `MainHeroFormSection.tsx:39-41`, `battle-context.ts:87-89, 101-109`

### 14. 武将基础与养成
- **S0 · 天赋突破与橙将任务假战斗**：全构造 1 人 4 号位假敌人。
  - 证据：`services/hero-systems.ts:472-485, 930, 1050`
- **S1 · 武将表缺口**：`heroes.json` 395 名 vs 原版 448 名（缺 53 名）。
  - 证据：`data/tables/heroes.json`
- **M0 · 修为兑换、武将考核与卡牌升阶 0% 落地**：`CSPracticeExchange_0x35C/0x35D`, `CSPracticeMoneyExchange_0x3DF`, `general_tests`, `card_rank_ups`。
  - 证据：原版 `pbdata.dll`, `raw_assets/_table_names.json`

### 15. 将魂熔炉
- **S1 · 硬截断仅显示前 16 名武将**：拥有 >16 名武将时后续武将无法选将炼魂。
  - 证据：`apps/client/src/ui/panels/wp9/Wp9SoulPanel.tsx:75` (`heroes.slice(0, 16)`)
- **M0 · 橙魂兑换表缺失**：原版 `orange_soul_exchanges` 0% 落地。
  - 证据：`raw_assets/_table_names.json` (`orange_soul_exchanges`)

### 16. 练功房
- **S0 · 练功房加经验从不触发武将升级且 0 奇遇事件**：`handleTrainingAction` 加经验但从未触发升级逻辑，且 `training_events` 从未触发。
  - 证据：`services/hero-systems.ts:1485, 1538-1591`

### 17. 至尊任务与免费紫将
- **S0 · 至尊任务丢奖励 + 占位文案 + 3 张关联表仅只读**：`premium_quests` 未映射奖励进 `unappliedRewards` 不发放且展示 `原版精彩任务 #${row.desc}` 占位文案；`premium_quest_news` / `premium_general_quests` / `purple_gen_frees` 仅只读 0 写接口。
  - 证据：`services/hero-systems.ts:1938-1962, 2268-2281, 2502-2516`
  - 交付（2026-12-27，`feat/wave-r5-mall-release` `30dee76`）：至尊任务 `id=6` 原表缺 `award_treasure` 按 0=`general` 读取，`award_param=422` → `army_templates#422` 孙尚香 → `general_templates#3003`（`hero_gen_3003`）；`award_amount=2` 首份解锁武将本体、重复份自动折算碎片（`hero_fragment:hero_gen_3003`），`unappliedRewards` 清空；已拥有时两份全部转碎片。`premium_quest_news` / `premium_general_quests` / `purple_gen_frees` 写接口与 `premium_quests` 其余已定义 `award_treasure` 映射已在同服务补齐并有 E2E 覆盖。

### 18. 圣阶抽卡
- **M0 · 0% 落地**：原版 `GeneralShengJieLotteryUI`（`CSGeneralShengJieLottery_0x817`, `Resolve_0x816`, `Exchange_0x815`）全缺。
  - 证据：原版 `Assembly-CSharp.dll` (`GeneralShengJieLotteryUI`), `pbdata.dll`

### 19. 武将互换（转换）
- **M0 · 0% 落地**：原版 `GeneralSwitchUI`（`CSGeneralSwitch_0x3A9`, `SCSwitchGen_0x182`）全缺。
  - 证据：原版 `Assembly-CSharp.dll` (`GeneralSwitchUI`), `pbdata.dll`

### 20. 神将录
- **S0 · 神将录去玩法化**：不打 `enemyid` 守卫战直接白点激活；橙魂铜钱无限买。
  - 证据：`services/wp8-progression.ts:542-573, 1184-1298`

### 21. 神将试炼
- **S0 · 神将试炼 0 战斗直接领奖**：无任何战斗过程直接领取橙魂 + 技能点。
  - 证据：`services/wp8-progression.ts:1114-1146`

### 22. 将星系统
- **S0 · 将星培养错借 77 号将升级表 + 漏调结算**：硬编码借用 77 号将升级表且漏调 `settlePlayerState`。
  - 证据：`services/wp8-progression.ts:1184-1298`
- **S2 · 将星注入默认硬编码 `injectGeneralId = '77'`**。
  - 证据：`p7/Wp8ProgressionPanel.tsx:124`
- **M0 · 神将星级选将/刷新/复活机制 0% 落地**：`CSGeneralStarGenSelecte_0x70C`, `Refresh_0x70D`, `Revive_0x719`。
  - 证据：原版 `pbdata.dll` (`CSGeneralStar*`)

### 23. 灵兽参战与养成
- **S0 · 全服灵兽参战与 3D 回放全线断裂**：(1) 后端 12+ 战斗入口调用 `simulateBattle` 漏传或丢弃 `spiritBeasts`（主线敌方、WP11、镇妖塔/封魔/试炼、竞技场、迷宫守卫、押镖劫镖、WP15 切磋、世界地图占城/掠夺/资源点）；(2) 客户端回放完全丢弃 `round.spiritActions`（0 模型、0 施法动画、血条与结算失真）；(3) 引擎仅按 `(round-1)%len` 机械盲轮且 `NO_DAMAGE_HERO` 三星判定漏检灵兽伤害。
  - 证据：`playback.ts:54-62,251-290`, `battle-timeline.ts:272-282`, `BattleStage.tsx:693-723`, `engine.ts:1359`, `campaign-conditions.ts:43-56`, `routes/campaign.ts:191`, `routes/wp11-pve.ts`, `services/arena.ts:127-150,338-340`, `services/p7-pve-towers.ts:538-556,647-651,1001-1005,1131-1137`, `services/social.ts:313-325,494-498`, `services/wp15-social.ts:825-829,879-886`, `services/wp14a-godlist-world.ts:818-822,915-919,1009-1013,1635-1639`
- **S0 · 灵兽升阶假发奖**：`trainSpirit` 把 `reputation`/`enchantStone` 只塞进前端展示数组不入库。
  - 证据：`services/spirits.ts:550-551`
- **S1 · 灵兽专精（820 级）在战斗中 0 战力加成**。
  - 证据：`services/battle-context.ts:143-175`, `domain/player-modifiers.ts`
- **S1 · 旧版 Phase 5 仙子路由与新版灵兽双轨并存**：旧 `/fairies/*` 仍与新 WP3 `/spirits/*` 并存。
  - 证据：`routes/phase5.ts:252-282`, `routes/spirits.ts`

### 24. 龙仙界（灵兽飞升）
- **S0 · 龙仙界飞升伪敌人 + 俸禄漏发**：`challengeSpiritAscend` 无视原版敌军表按 `(stage*37+11)%len` 随机抓主线关凑数；`claimSpiritAscendSalary` 除龙灵/精魄外其余 `treasureType` 仅展示不落库。
  - 证据：`services/spirits.ts:953-964, 1061-1063`

### 25. 科技树
- **S0 · 科技树研究与兵书残卷脱节**：`researchTechNode` 完全不消费兵书残卷 `scrolls`。
  - 证据：`services/wp10-equipment-tech.ts:1702-1781`
- **M0 · 科技树研究队列与 CD 加速机制缺失**：`CSTechTreeUp_0x70E`, `CDClear_0x70F`, `QueueBuy_0x710`, `CDBuy_0x81C`。
  - 证据：原版 `pbdata.dll` (`CSTechTree*`)

### 26. 兵书抄录
- **S0 · 兵书抄录产出成为死资产**：WP8 `claimBookCopy` 产出的 `scrolls` 在全服无任何消费点。
  - 证据：`services/wp8-progression.ts:1408-1453`

### 27. 封神榜
- **S0 · 封神榜槽位升级纯扣铜钱灵气**：`upgradeGodSlot` 缺失原版 `god_list_slot/element` 材料与规则。
  - 证据：`services/wp14a-godlist-world.ts:436`
- **M0 · 封神榜成就 0% 落地**：原版 `GodListChengJiuUI`（`CSGodListChengJiuActive_0x81D`）。
  - 证据：原版 `Assembly-CSharp.dll` (`GodListChengJiuUI`), `pbdata.dll`

### 28. 神格采矿
- **M0 · 0% 落地**：原版 `DivinityUI` / `DivinityClearUI` / `DivinityHarvestUI`（`CSGodEnter/Battle/Harvest_0x4B0..0x4B2`，已通过 `zword.exe` 反编译 `cs_god_battle_0x4B1` `0x060009EC` 确认）。
  - 证据：原版 `Assembly-CSharp.dll` (`DivinityUI`), `pbdata.dll` (`CSGod*`)

---

## 四、PVE 副本与独立单人玩法（29 ~ 42）

### 29. 主线战役扫荡托管
- **M0 · 0% 落地**：原版 `CSCampaignAutoEnter/Start/Stop/Finish/Refresh_0x420..0x424` 全缺。
  - 证据：原版 `pbdata.dll` (`CSCampaignAuto*`)

### 30. 外传与精英战役
- **M0 · 0% 落地**：`campaign_copys`, `campaign_copy_categorys`, `campaign_copy_troops`, `campaign_copy_troop_armys`, `campaign_festivals`, `campaign_fk_bonuss`, `campaign_signs`, `anecdote_rewards`（8 表）及 `CSAnecdoteAuto*` 全缺；`campaign.ts` 仅支持主线 `stages.json`，UI 明确提示外传未开放。
  - 证据：`services/campaign.ts`, `CampaignStarAwardsModal.tsx:23,153`, `raw_assets/_table_names.json`, 原版 `pbdata.dll`

### 31. 地宫（皇陵探宝）
- **S0 · 23 冢被砍成每日点 10 下纯领奖假按钮**：0 战斗、0 地宫探索地图、0 护符/法宝材料掉落；原版有 `GraveLevelUI` (29m)、`GraveChestUI` (40m)、`GraveBonusUI` + **12 条完整协议**（`CSGraveLoadCampaign_0x341`, `Battle_0x342`, `Load_0x343`, `BuyTimes_0x344`, `Auto_0x345`, `Surrender_0x34D`, `OpenChest_0x34E`, `RefreshChest_0x34F`, `Disenchant_0x350`, `LootAll_0x351`, `SuperChest_0x35B`, `EventChest_0x3DC`），已反编译 `GraveLevelUI.OnAttack`（`0x06001730`）确认。
  - 证据：`routes/p7-systems.ts:168-250`, `AdventurePanel.tsx:807-908`, 原版 `Assembly-CSharp.dll`, `pbdata.dll`

### 32. 洞天福地
- **S0 · 14 境被砍成纯领奖假按钮**：仅保留点按钮领铜钱灵玉，0 部队派遣与流派研究玩法；原版含 `_character_dongtian`, `_character_dongtian_research` (`RESEARCH_STYLE`), `_character_dongtian_troop`。
  - 证据：`routes/p7-systems.ts:168-250`, `AdventurePanel.tsx:807-908`, 原版 `pbdata.dll` (`_character_dongtian*`)

### 33. 镇妖塔
- **M0 · 独立体力补充与刷新机制缺失**：原版 `CSZhenYaoTaAddTili_0x81A`, `Refresh_0x81B` 未落地（灵兽缺席归口 **23**，发奖断层归口 **03**）。
  - 证据：原版 `pbdata.dll` (`CSZhenYaoTa*`)

### 34. 八卦塔
- **M0 · 药水、抽奖与一击必杀机制缺失**：原版 `CSSkyTowerLotteryDraw_0x284`, `UsePotion_0x285`, `OneKillFight_0x2F1` 未落地。
  - 证据：原版 `pbdata.dll` (`CSSkyTower*`)

### 35. 地阁
- **M0 · 复活与一击必杀机制缺失**：原版 `CSEarthPavilionRevive_0x39B`, `OneKillBattle_0x3DD` 未落地。
  - 证据：原版 `pbdata.dll` (`CSEarthPavilion*`)

### 36. 封魔
- **S0 · 多人组队开房协作副本被砍成单人每日刷静态波次**：`challengeSealDevil` 简化为单人每日刷伤害；原版 `SealDevilUI` (52m) 为 **10 条协议驱动的多人组队开房副本**（`CSSealDevilGroupList_0x168`, `CreateGroup_0x16c`, `Join_0x16e`, `Leave_0x16f`, `SetGen_0x171`, `Fight_0x172`, `Invite_0x175`, `SetReady_0x17c`）。
  - 证据：`services/p7-pve-towers.ts:960-1043`, 原版 `Assembly-CSharp.dll` (`SealDevilUI`), `pbdata.dll`

### 37. 迷宫与试炼迷宫
- **M0 · 原版多地图大富翁迷宫 + 祭拜兑换 + 限时试炼迷宫 0% 落地**：`maze_*` (9 表) + `trial_maze_*` / `trial_battle_bonuss` (4 表) 共 13 表未落地；`services/social.ts:38` 简化为 4 种随机格子，缺失原版 `MazeUI` (102m)、`MazeMammonUI`、`MazeDiceUI`、`MazeChanceUI`、`MazeWorshipUI` 及 `CSTrialMazePlayerAction_0x2B1`。
  - 证据：`services/social.ts:38`, `raw_assets/_table_names.json`, 原版 `Assembly-CSharp.dll`, `pbdata.dll`

### 38. 押镖（护送）
- **S1 · 押镖系统双轨分裂**：`AdventurePanel` 走旧版 `phase5.ts` 简易 `/yabiao/*`，`ConvoyPanel` 走 WP14A 16 段护送 `/convoy/*`。
  - 证据：`AdventurePanel.tsx:34`, `wp14a/ConvoyPanel.tsx`, `routes/phase5.ts:433-471`

### 39. 天界征战
- **M0 · 0% 落地**：`heavens`, `heaven_campaigns`, `heaven_drops`（3 表）全仓 0 入口、0 后端实现。
  - 证据：`raw_assets/_table_names.json`

### 40. 镜湖神庙
- **M0 · 0% 落地**：原版 `treasure_types` 86-87（`laketemple_stamina`/`point`）及 6 条完整 C2S RPC（`CSLakeTempleEnter_0x73C`, `Battle_0x73D`, `Degrade_0x73E`, `Giveup_0x73F`, `BonusRefresh_0x744`, `OneKillBattle_0x749`）全仓 0% 实现。
  - 证据：原版 `pbdata.dll` (`CSLakeTemple*`)

### 41. 木人桩挑战
- **M0 · 0% 落地**：原版 `CSDummyChallengeInfo_0x264`, `Fight_0x265`, `GetReward_0x266`, `FastComplete_0x268` 全仓 0% 实现。
  - 证据：原版 `pbdata.dll` (`CSDummyChallenge*`)

### 42. 打坐冥想
- **M0 · 0% 落地**：原版 `MeditationUI`（`CSMeditationStart_0x15c`, `End_0x15b`，已反编译 `StartMeditation` `0x06001AD8` 确认）全仓 0% 实现。
  - 证据：原版 `Assembly-CSharp.dll` (`MeditationUI`), `pbdata.dll`

---

## 五、主城玩法（43 ~ 47）

### 43. 3D 主城场景与建筑
- **S0 · 3D 主城建筑严重残缺 + 特效贴图错配**：全岛仅 6 座建筑 GLB（原版 `capital0` 有 128 包 / 1,387 网格 / 442 动画），且把洞天/封神台/商铺贴图错贴到兵营/聚贤馆/银库。
  - 证据：`public/assets/models/capital/` (6 建筑), `layout.ts:28-44`, `BuildingNode.tsx:47-96`, `CapitalOriginalFxLayer.tsx:30-37`, `export_summary.json:166-198`
- **S2 · 浮空岛奇遇灵兽全部硬编码写实灰狼 `wolf_hd.glb`**，`models/creatures/` 仅 6 种通用动物 GLB。
  - 证据：`CityEventNode.tsx:187`, `public/assets/models/creatures/`
- **S2 · 银库快捷按钮跳转失效**：传 `initialTab: 'workshop'` 但 `ModalHost` 中 `mapLegacyShopTab` 未处理而回退 `'featured'`。
  - 证据：`BuildingModal.tsx:47`, `ModalHost.tsx:44-64`

### 44. 主城建设（WP12）
- **S0 · 2D 主城与 3D 主城割裂 + 建造缺材料**：WP12 另起一套 2D 主城建造/开地/生产系统，与 3D 六建筑 `CapitalScene` 及 `capital.ts` 100% 不互通；建造/升级纯扣铜钱（缺 `building_drawing/material`）。
  - 证据：`wp12/Wp12ContentPanel.tsx:69-70`, `routes/capital.ts`, `routes/wp12-content.ts:119-169`, `services/wp12-content.ts:978-984, 1032-1039`

### 45. 主城巡查
- **S0 · 巡查事件 0 次触发战斗**：虽返回 `fightDifficulty1/2`，但 `chooseWp12Patrol` **0 次触发战斗**直接发奖。
  - 证据：`services/wp12-content.ts:1305, 1312, 1460-1515`
- **M0 · 巡查槽位购买缺失**：原版 `buy_patrol_slots` 0% 落地。
  - 证据：`raw_assets/_table_names.json` (`buy_patrol_slots`)

### 46. 主城拼图
- **S1 · WP12 拼图在战斗中 0 战力加成**。
  - 证据：`services/battle-context.ts:143-175`, `domain/player-modifiers.ts`

### 47. 主城驱怪与好友助战打怪
- **M0 · 0% 落地**：原版 `BuildingMonsterUI`（`CSBuildingMonsterRefresh/Battle/Clear_0x48C..0x48E`, `CSBuildingQuestFinished_0x48B`, `CSBuildingMine/MineHavest_0x39E/0x39F`, `CSFriendMonsterBattle_0x4C1`, `CSFriendDemonBattle_0x4C2`，已反编译 `0x06000509` 确认）全仓 0% 实现。
  - 证据：原版 `Assembly-CSharp.dll` (`BuildingMonsterUI`), `pbdata.dll`

---

## 六、军团、国战与大型多人玩法（48 ~ 59）

### 48. 军团基础、任务与科技
- **S0 · 军团任务硬编码 4 个假任务**（未接入原版军团任务表与进度闭环）。
  - 证据：`services/wp13-guild-nation.ts:458-502`
- **S1 · WP13 军团科技在战斗中 0 战力加成**。
  - 证据：`services/battle-context.ts:143-175`, `domain/player-modifiers.ts`

### 49. 军团副本（Boss）
- **M0 · 0% 落地**：原版 `_guild_campaign_entity_boss` / `_guild_raid_battle_record` 全仓 0% 实现。
  - 证据：原版 `pbdata.dll` (`_guild_campaign*`)

### 50. 军团神树（摇钱树）
- **M0 · 0% 落地**：原版 `CSGuildTreeOpenUI_0x17a`, `Invite_0x267`, `CSTreeJoin_0x136`, `Summon_0x158` 全仓 0% 实现。
  - 证据：原版 `pbdata.dll` (`CSGuildTree*`, `CSTree*`)

### 51. 军团抽奖
- **M0 · 0% 落地**：原版 `CSGuildLottery_0x12e` 全仓 0% 实现。
  - 证据：原版 `pbdata.dll` (`CSGuildLottery_0x12e`)

### 52. 国战
- **S0 · 假战斗 + 无视行军时间 + 计略/事件纯只读**：0 次调 `simulateBattle`，攻城无视行军时间；`nation_cards` 计略与事件仅只读 0 写接口；原版 `NationUI` (91m) 含幻影召唤 (`NationPhantomCallUI`)、计略制卡 (`NationCardMakeUI`)、声望抽奖 (`0x379/0x37A`) 及跨服国战 (`CSCrossNation*`)。
  - 证据：`routes/wp13-guild-nation.ts`, `services/wp13-guild-nation.ts:1010-1128, 1351-1523`, 原版 `Assembly-CSharp.dll` (`NationUI`), `pbdata.dll`

### 53. 突袭（据点攻防）
- **S0 · 零校验 100% 必胜 + 消费不入账 + 缺多部队阵型复活**：`2488-2508` 零校验 100% 必胜且无视怪物表；买体力/双倍硬编码 50 金币且不入消费账本；原版有 `StrongHoldUI` (38m) & `StrongHoldFormationUI` (60m / 8 RPC 含多部队阵型与复活)。
  - 证据：`services/wp13-guild-nation.ts:2488-2606`, 原版 `Assembly-CSharp.dll` (`StrongHoldFormationUI`)

### 54. 乱斗
- **S0 · 假战斗**：0 次调 `simulateBattle`，固定系数几乎必胜。
  - 证据：`services/wp13-guild-nation.ts:1889-1946`

### 55. 营救
- **S0 · 去玩法化**：无视 `troopid` 与战斗，纯换铜钱灵气。
  - 证据：`services/wp13-guild-nation.ts:2874-2894`

### 56. 天梯与积分赛
- **S0 · 假战斗 + 缺跨服天梯**：0 次调 `simulateBattle`，且缺原版跨服天梯协议 (`CSCrossLadder*`)。
  - 证据：`services/wp13-guild-nation.ts:2173-2269`, 原版 `pbdata.dll` (`CSCrossLadder*`)

### 57. 组队战
- **S0 · 纯只读 0 写端点**：WP13 `Teamfight` 无任何报名/战斗/商店写接口；原版有 `TeamFightUI` (68m 含指挥/报名/商店 `CSTeamFightShopBuy_0x712`) 及跨服组队战 (`CSCrossTeamFight*`)。
  - 证据：`routes/wp13-guild-nation.ts`, `services/wp13-guild-nation.ts:3149-3202`, 原版 `Assembly-CSharp.dll` (`TeamFightUI`), `pbdata.dll`

### 58. 跨服争霸打造
- **S0 · 纯只读 0 写端点**：WP13 `Craft` 仅只读视图，缺原版 `CSCrossCraft*` / `CSWorldCraft*` 打造与参赛写链路。
  - 证据：`routes/wp13-guild-nation.ts`, `services/wp13-guild-nation.ts:3229-3318`, 原版 `pbdata.dll`

### 59. 跨服争霸竞猜（下注）
- **M0 · 0% 落地**：`craftworld_bets`, `craftworld_bet_bonuss`, `craftworld_bet_choices`, `craftworld_bet_point_params`（4 表）及 `CSWorldCraftPlayerSupport_0x639` / `SupportRank_0x638` 全缺。
  - 证据：`raw_assets/_table_names.json`, 原版 `pbdata.dll` (`CSWorldCraft*`)

---

## 七、PVP 与社交玩法（60 ~ 66）

### 60. 竞技场
- **【已完成 · Wave D `main a7d9abb`】S2 · 双套面板并存**：招贤已确认单入口收口至 `RecruitHallPanel.tsx`（含聚魂页签）；神将榜月度宝箱已内嵌至 `ArenaPanel.tsx`（`月度宝箱` 页签，右上角宝箱按钮原地切页不再跨窗弹第二套神将榜），`Wp13ArenaSection.tsx` 补充「前往神将榜挑战」直达入口并支持嵌入去重（灵兽缺席仍归口 **23**）。
  - 证据：`RecruitHallPanel.tsx` / `ArenaPanel.tsx` / `Wp13ArenaSection.tsx`

### 61. 普通切磋
- **【已完成 · Wave D `main a7d9abb`】S2 · 设置页泄露开发内部术语**：已清除 `OptionUI`、`IconUI`、`simple_duel_permission`、`icon_templates` 及后端实现术语，并通过单测与浏览器回归门禁。
  - 证据：`wp15/SettingsTab.tsx`, `wp15/DuelTab.tsx`, `PlayerHubPanel.tsx`

### 62. 预设武将公平选将切磋（Draft PvP）
- **M0 · 0% 落地**：原版 `PresetDuelUI`, `PresetDuelGeneralSelectUI`, `PresetDuelPrepareUI`（`CSPresetDuelInvite_0x2A7`, `CSPresetDuel_0x2A8`）全缺。
  - 证据：原版 `Assembly-CSharp.dll` (`PresetDuel*UI`), `pbdata.dll` (`CSPresetDuel*`)

### 63. 好友系统
- **S0 · 好友关系双轨分裂**：好友列表在 WP14B 与 WP15 各自独立建表、互不相通。
  - 证据：`services/wp14b-social-events.ts:193`, `services/wp15-social.ts:368-391`
- **M0 · 好友详情/武将装备/成就查看 0% 落地**：原版 `CSInspect_0x159`, `CSInspectGenInfo_0x15a`, `CSInspectAchievement_0x271`。
  - 证据：原版 `pbdata.dll` (`CSInspect*`)

### 64. 声望系统
- **S0 · 声望三轨割裂**：声望分散在 WP9 官职、WP14B 送花冲榜、WP13 国战 3 张孤立表，数值互不相通。
  - 证据：`services/hero-systems.ts:1075`, `services/wp14b-social-events.ts:756-760`, `services/wp13-guild-nation.ts:1351-1523`

### 65. 战力拆解与对比
- **S0 · 战力拆解失真**：WP15 战力拆解/对比漏传 WP8/WP9/WP10/封神榜加成导致总战力与实战严重不符。
  - 证据：`services/wp15-social.ts:1700-1833`

### 66. 社交活动（助战 / 好友抽奖 / 冲榜 / 回归礼 / 金抽）
- **S0 · WP14B 社交活动全线空心化**：`assistFriend` 对好友 0 协助、`upgradeFriendLotteryChest` 0 开箱接口、每日冲榜军团数据写死 `0`、回归礼不查离线时长、金抽借用周末抽奖表且 `grantClaim` 静默吞未映射奖励。
  - 证据：`services/wp14b-social-events.ts:929-1000, 1217-1254, 1594-1603, 1664, 1718, 2164, 2226, 2332-2373, 2883-2906`

---

## 八、任务与称号（67 ~ 68）

### 67. 日常与主线任务
- **S0 · 条件仅埋点 12/63 + 前端自报作弊口 + 0 紧急任务**：大量任务无法自然推进，且存在 `recordActivityByButton` 前端自报接口。
  - 证据：`routes/quests.ts:75-91`, `services/quests.ts:1043-1144`
- **M0 · 明月任务与赵云专属任务 0% 落地**：`CSMingyueQuest_0x365/0x367`、`CSZhaoyunQuest*`（`0x376/0x377/0x3B4/0x3B5/0x729`）。
  - 证据：原版 `pbdata.dll`

### 68. 成就称号
- **S0 · 称号系统空心化**：14 个成就称号全硬编码为竞技场排名，无视 `time_limit` 过期且 0 战力加成。
  - 证据：`services/quests.ts:1043-1144`, `domain/player-modifiers.ts`

---

## 九、外围功能、安全运维与 3D 视听（69 ~ 81）

### 69. 邮件系统
- **【已完成 · Wave D `main a7d9abb`】S2 · 时间戳时区不一致**：已新增 `formatTimeOfDay` / `formatMonthDayTime` 并统一 `MailModal`、`ChatDrawer`、`WelfarePanel`、`LiveOpsEventsPanel`、`SocialEventsPanel` 与 `ArenaPanel` 为本地时区显示，消除 UTC 硬编码（附件锁死 64 道具仍归口 **03**）。
  - 证据：`apps/client/src/lib/format.ts`, `MailModal.tsx`, `ChatDrawer.tsx`

### 70. 全服战报管理与 URL 回放
- **M0 · 0% 落地**：原版 `BattleReportMgrUI` / `BattleViewFromURL`（`CSBattleReportList/Save/Public/Show_0x260..0x263`, `battle_report_storages`）。
  - 证据：原版 `Assembly-CSharp.dll`, `pbdata.dll`, `raw_assets/_table_names.json`

### 71. 俱乐部（福利会）
- **M0 · 0% 落地**：原版 `ClubUI` (49m) 全仓 0% 实现。
  - 证据：原版 `Assembly-CSharp.dll` (`ClubUI`)

### 72. 点将台
- **M0 · 0% 落地**：原版 `DianJiangTaiUI` 全仓 0% 实现。
  - 证据：原版 `Assembly-CSharp.dll` (`DianJiangTaiUI`)

### 73. 小秘书
- **M0 · 0% 落地**：原版 `SecretaryUI` 全仓 0% 实现。
  - 证据：原版 `Assembly-CSharp.dll` (`SecretaryUI`)

### 74. 创角流程、占位弹窗与防沉迷
- **【部分完成 · Wave D `main a7d9abb`】S2 · 游客创角默认昵称硬编码 `'新手指挥官'`**：已在 `GuestAuthRequestSchema`、`routes/auth.ts` 与 `AuthModal.tsx` 支持游客开局可选自定义道号与随机起名（空白输入安全回退默认名），并通过客户端与服务端单测及浏览器实测；原版创角选将流程仍待后续补齐。
  - 证据：`packages/shared/src/schemas/api.schema.ts`, `apps/server/src/routes/auth.ts`, `apps/client/src/ui/panels/AuthModal.tsx`
- **【已完成 · Wave D `main a7d9abb`】S2 · `SoonModal.tsx` 占位弹窗仍在 `ModalHost.tsx` 路由注册**：已物理删除 `SoonModal.tsx` 与 `SoonModal.stories.tsx`，并从 `ui-store.ts`、`ui/index.ts`、`ModalHost.tsx` 彻底下线。
- **M0 · 防沉迷系统 0% 落地**：`anti_addicteds` 表全仓 0% 实现（延后至 v1.2+ 按需合规项）。
  - 证据：`raw_assets/_table_names.json` (`anti_addicteds`)

### 75. 等级解锁守卫
- **S1 · 高阶养成与高阶 PVE 路由普遍绕过等级解锁守卫**：WP8/WP9/WP10/WP11 均仅挂 `requireAuth`，1 级即可直调。
  - 证据：`routes/heroes-growth.ts:105`, `routes/p7-wp8-progression.ts:63`, `routes/wp10-equipment-tech.ts:105`, `routes/wp11-pve.ts:38`

### 76. 接口鉴权安全
- **S2 · 多个 `/p7/*` 与 `/wp10/catalog` 路由未挂鉴权中间件**：`GET /p7/quiz/questions`, `/p7/catalog`, `/p7/progression`, `/p7/guild-nation`, `/p7/pvp-coop`, `/wp10/catalog`。
  - 证据：`p7-quiz.ts:123`, `p7-artifact-gem.ts:54`, `p7-systems.ts:153-165`, `wp10-equipment-tech.ts:142`

### 77. 存档导出导入与运维脚本
- **S2 · 存档漏备份全部 WP7~P97 新表 + 旧审计脚本报错**：导入会丢失全部新系统进度；`p9_5_original_parity_audit.py:922` 运行报 `ValueError`。
  - 证据：`services/backup.ts:28-38, 227-233`, `tools/p9_5_original_parity_audit.py:922`

### 78. 角色动作语音（VO）
- **【部分完成 · Wave R4】S0 · VO 音轨通道就绪，原版语音素材为 0**：已落地显式注册表 `voice-cues.json`（当前 0 条 cue / 0 条绑定）、清单校验脚本、ID 解析与 `AudioManager` 真实 VO 通道（并发上限 2、失败熔断/缓存淘汰、倍速延迟、独立音量、切后台暂停、BGM 引用计数闪避），战斗帧独立触发 VO 计划；**核查原版 C# 与 APK：无语音系统/语音表，93 个音频片段全部为战斗/UI 音效与 BGM，不存在可还原的武将语音**，因此核心武将语音需外部录音并以清单绑定后接入，当前不声称语音内容完成，395 武将仍使用既有 SFX。
  - 证据：`apps/client/src/audio/voice-cues.json`, `apps/client/scripts/validate-voice-manifest.mjs`, `apps/client/src/audio/cues.ts`, `apps/client/src/audio/AudioManager.ts`, `apps/client/src/stores/battle-store.ts`, `raw_assets/original_motion_fx/export_summary.json`

### 79. 战斗音效（SFX）与原版 BGM
- **【已完成 · Wave A2 `main cdbd919`】S0 · 原版战斗音效与经典 BGM 接入**：已完成 `skill-sfx-index.generated.json`（命中 1332 技能 / 62 个原版短名落盘）、`cues.ts` `legacy.*` 叠加与 `AudioControls.tsx` 怀旧配乐切换，MuMu 12 真机验证通过。

### 80. 战斗技能特效（VFX）
- **【已完成 · Wave A2 `main cdbd919`】S0 · 主力阵容优先 84 套技能 VFX 接入**：已完成 `skill-vfx-index.generated.json` 四槽真实派发、`skill_fx` 压缩（−72.6% GLB）、共享缓存与倍速同步及 780 目录三档切分，MuMu 12 真机验证通过。

### 81. 3D 骨骼、战斗场景与 Live2D
- **【前置压缩管线与 3 试点已完成 · Wave C `main 1d1fdc5`；全量替换待阶段 2/3 收口】S1 · 3D 骨骼统一 15 骨 + 420 关单石台 + Live2D 空壳**：已完成 96 套场景与 136 套共享骨架离线压缩管线、风险清单及云霄/美猴王/孟获 3 名试点高骨数原型真机实测（HTTP 200、0 报错）；全量 3D 战场（Wave A3）与全量 405 武将（Wave A4）按串行红线留待阶段 2 与阶段 3 尾声落地。
  - 证据：`docs/art/WAVE-C-3D-PIPELINE-AND-PILOT-REPORT.md`, `apps/client/src/scenes/battle/hero3d/HeroGlbCache.ts`, `BattleStage.tsx:627-634`, `hero-live2d-runtime.ts:21-45`

---

## 附录：商城 / 礼包 / 充值重构替代、入口指引与新玩家商城遗漏审计（NO-GO）

> 以下原版/旧版商业化与充值相关模块均不涉及战斗，计划由重构后的 **独立玩家商城**（`apps/client/src/ui/panels/mall/PlayerMallPanel.tsx`，后端 `/api/v1/mall/*` 位于 `apps/server/src/routes/p10-player-mall.ts`）与 **独立 GM 运营后台**（`apps/admin/src/App.tsx`）统一承接，已从上方 81 章核心玩法缺陷清单中剥离。
>
> **⚠️ 独立审计结论（NO-GO）**：经逐文件比对新玩家商城 6 个页签 / 9 条路由 / 5 个热配置键与旧版 `p97-monetization-events.ts`、`p97-limited-shops.ts`、`p97-festivals.ts`、`shop.ts`、`cdk.ts` 及原版 APK 协议，**当前新玩家商城功能远小于旧版充值与礼包入口，存在 10 项明确遗漏**，尚未满足「新商城严格覆盖旧版全部充值入口」的验收标准。

### A. 旧版入口 → 新玩家商城 / GM 后台指向指引

| 原版 / 旧版模块（已移出 81 章清单） | 目标承接入口（玩家商城 / GM 后台） | 现有代码定位 | 当前覆盖状态 |
|---|---|---|---|
| 普通商城 / 礼包（WP7 `shop.ts`、P97 `p97-limited-shops.ts`、`ShopPanel`） | **玩家商城 → 礼包商城 (`goods`)** | `MallGoodsTab.tsx`, `POST /api/v1/mall/buy` (`routes/p10-player-mall.ts:34`) | **缺口极大**（仅 5 个游戏内货币包，无 RMB 直购/限时/武将直购） |
| 充值档位、首充、成长基金（`SCFund*`） | **玩家商城 → 充值中心 (`recharge`)** | `MallRechargeTab.tsx`, `GET /api/v1/mall/overview` (`routes/p10-player-mall.ts:29`) | **仅覆盖 6 档直充 + 首充双倍金币**（缺首充礼包、首单礼、成长基金） |
| 月卡 / 特权卡 | **玩家商城 → 特权卡 (`privilege`)** | `MallPrivilegeTab.tsx`, `POST /api/v1/mall/privilege/activate` & `/claim` (`routes/p10-player-mall.ts:40-50`) | **基本覆盖**（周卡/月卡金币开通与每日领奖，不支持 RMB 直购月卡） |
| 原版 VIP 特权、VIP 礼包、VIP 每日商店与充值流水 | **玩家商城 → VIP 流水 (`vip`)** + **GM 后台 → VIP 成长与权益** | `MallVipLedgerTab.tsx`, `GET /api/v1/mall/ledger` (`routes/p10-player-mall.ts:69`), `apps/admin/src/pages/VipConfigPage.tsx` | **纯只读流水**（缺 VIP 等级礼包、每日福利、每日商店、权益表） |
| 商业化运营活动（`p97-monetization-events.ts`）、节日充值宝箱 | **玩家商城 → 累充冠名 (`activity`)** + **GM 后台 → 活动与运营配置** | `MallActivityCrownTab.tsx`, `POST /api/v1/mall/crown/apply` (`routes/p10-player-mall.ts:80`), `EventsPage.tsx`, `OpsConfigPage.tsx` | **仅剩冠名申请**（缺累充宝箱、累消档位、累消抽奖、团购等） |
| 商业化抽奖 / 砸金蛋 | **玩家商城 → 砸金蛋 (`egg`)** | `MallEggTab.tsx`, `GET /api/v1/mall/egg/state` & `POST /api/v1/mall/egg/draw` (`routes/p10-player-mall.ts:52-67`) | **仅覆盖砸金蛋**（缺运营抽奖 `lottery/draw` 与 SP 武将抽奖） |
| 限时公告（`TimeLimitMessage`）与礼包兑换码 | **GM 后台 → 邮件与公告 / CDK 兑换码** | `MailAnnouncePage.tsx`, `CdkPage.tsx` | **后台有生成，玩家商城内无 CDK 兑换入口** |

### B. 新玩家商城遗漏的旧版充值 / 礼包能力清单（10 项 · Wave D `main a7d9abb` 后完成 9/10）

> **Wave D（`main a7d9abb`）更新说明**：`WanbaoMallPanel.tsx` 与 `FestivalHubPanel.tsx` 已取代旧 `PlayerMallPanel.tsx` / `ShopPanel.tsx` 成为主入口，并在精选推荐页接通盛典 7 入口与「礼令/招财」直达（内置 CDK 兑换、招财进宝、天神赐宝），`apps/admin` 的 `EventsPage.tsx` 已补齐 14 个活动键快捷热覆盖清单，客户端全局已锁定 16:9 横屏手游画框。**第 3 项 RMB 直购礼包配置框架** 已在 `5bd23f1` 补齐并随 `v1.0.0-ts` 合入 `main`。

| # | 遗漏能力 | 旧版代码 / 原版协议证据 | 现状与完成标记 |
|---|---|---|---|
| 1 | **首充礼包 & 首单奖励** | `POST /events/liveops/first-recharge/claim`, `/first-order/claim` (`routes/p97-monetization-events.ts:53-70`); 原版 `CSFirstRechargeAward_0x3A4`, `CSFirstOrderBonus_0x703` | **【已完成 · `main a7d9abb`】** `WanbaoMallPanel` 精选页已提供「首单献礼」直达 `FestivalHubPanel` 对应页签，浏览器实测通过 |
| 2 | **成长基金（多日/等级返利基金）** | `POST /events/liveops/funds/:fundId/activate`, `/claim` (`routes/p97-monetization-events.ts:72-92`); 原版 `SCFundBuy_0x71E`, `SCFundReturnGet_0x71D` | **【已完成 · `main a7d9abb`】** 精选页已提供「成长基金」直达 `FestivalHubPanel` 基金页签 |
| 3 | **RMB 直购礼包 & 活动专属礼包** | `POST /events/liveops/gift-bags/:bagId/purchase` (`routes/p97-monetization-events.ts:94-103`) | **【已完成 · `5bd23f1`，已合入 `main` / `v1.0.0-ts`】** 商城礼包配置新增 `rmb` 售价（单位：分）；`POST /api/v1/payments/orders` 新增商品类型 `mall_good`，按服务端配置定价、幂等下单，校验商城开关/上架时段/等级/限购后生成待支付订单；`POST /api/v1/payments/callback/fulfill` 在履约事务内发奖并写入 `player_mall_purchases`（重复回调幂等）；`PAYMENT_CHANNELS_ENABLED=false` 时下单 403、overview 显示 `PAYMENT_DISABLED_REASON`，`POST /api/v1/mall/buy` 拒绝 RMB 礼包；`mall-v2` / 旧 `mall` 面板与 `apps/admin` 配置编辑器同步支持 |
| 4 | **累充档位宝箱 / 累消档位 / 累消抽奖 / 消费次数奖** | `POST /events/liveops/recharge-activity/claim`, `/consume-activity/claim`, `/consume-lottery/draw`, `/cost-times/claim` (`routes/p97-monetization-events.ts:105-143`) | **【已完成 · `main a7d9abb`】** 精选页已提供「累充累消」直达 `FestivalHubPanel` 累充累消页签 |
| 5 | **限时团购（Groupon）** | `POST /events/liveops/groupon/join`, `/claim` (`routes/p97-monetization-events.ts:145-163`) | **【已完成 · `main a7d9abb`】** 精选页已提供「全服团购」直达 `FestivalHubPanel` 团购页签 |
| 6 | **SP 武将抽奖 / 礼包武将直购 / 单将直购** | `POST /events/liveops/sp-general/draw`, `/packgeneral/buy` (`routes/p97-monetization-events.ts:165-193`); 原版 `PackGeneralShopUI` (`0x81F`), `OneGeneralShopBuyUI` (`0x820`) | **【已完成 · `main a7d9abb`】** 精选页已提供「限时神将」直达 `FestivalHubPanel` 限时神将页签 |
| 7 | **商业化运营抽奖（非砸金蛋）** | `POST /events/liveops/lottery/draw` (`routes/p97-monetization-events.ts:175-183`) | **【已完成 · `main a7d9abb`】** 精选页已提供「皇彩轮盘」直达 `FestivalHubPanel` 抽奖页签（砸金蛋位于盛典鎏金砸蛋页） |
| 8 | **VIP 等级礼包 + VIP 每日福利 + VIP 每日商店 + 权益表** | `POST /vip/claim-level`, `/vip/claim-daily` (`routes/cdk.ts:36-45`); `GET/POST /shop/vip_daily`, `GET /vip/privileges` (`routes/shop.ts:75-91, 161-164`); 原版 `CSVIPDailyGiftGet_0x71C`, `CSVipGetReward/New_0x356/0x3AB`, `CSVipDailyShopBuy_0x3B3` | **【已完成 · `main a7d9abb`】** `WanbaoMallPanel`「特权」页签（`MallPrivilegeScrollView`）已接入 VIP 等级礼包、每日福利、每日商店与权益表 |
| 9 | **限时特惠商店 & 节日充值宝箱 / 圣诞商店** | `GET /shops/limited`, `POST /shops/limited/:shopKey/buy` (`routes/p97-limited-shops.ts:15-37`); `POST /events/festivals/christmas/recharge-claim`, `shop-purchase` (`routes/p97-festivals.ts:49-67`) | **【已完成 · `main a7d9abb`】** `WanbaoMallPanel` 独立「限时」页签承接限时特惠商店，精选页「节令活动」直达 `FestivalHubPanel` 节令活动页签 |
| 10 | **CDK 礼包兑换入口 & 招财 / 天神赐宝 / 神秘商店统一承接** | `POST /cdk/redeem` (`routes/cdk.ts:25`); `/exchange/wealth`, `/god-collect`, `/shop/mystery` (`routes/shop.ts:94-146`) | **【已完成 · `main a7d9abb`】** `WanbaoMallPanel`「兑换 → 招财·礼令」已完整内置 CDK 兑换（中文奖励提示）、招财进宝与天神赐宝，精选页「礼令/招财」可一键直达，且 `apps/admin` `EventsPage` 已提供 14 活动键快捷热覆盖清单，浏览器实测通过 |
