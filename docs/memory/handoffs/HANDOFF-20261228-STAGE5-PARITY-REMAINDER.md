# 阶段 5 长尾追补交接单（2026-12-28 · 并行子代理 + 主代理整合）

> 范围：`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md` 阶段 5 中首轮 `v1.0.0-ts` 未收口的三项（14 全量武将同名去重、31/32 地宫/洞天协议深度、07–12 养成长尾）。三项按负责人 m03981 / m03805 指示并行开发、玩法一律按原版 `E:/google/workspace/js/js-origin` 源码对齐，主代理负责审计、整合、全量门禁与合入。

## 1. 结论

- 三项全部交付并由主代理聚焦审计后合入整合分支 `feat/stage5-parity-remainder`（基于 `origin/main fe776fd`，工作树 `E:/google/workspace/js/worktrees/wave-r5`）。
- 主代理审计修复 2 个阻断项：地宫新增的 6 处元宝消耗绕过累消流水（`129dbc6`）；合入后 `AdventurePanel.tsx` 原生表单控件违反 `ui-modernization-guard`、`battle-perf.test.ts` 武将 GLB 数量断言因去重下线 1 个脏模型而失败（`22b3769`）。
- 全量无缓存串行门禁复跑全绿：shared 34 文件 312 用例、server 54 文件 349 用例、client 78 文件 470 用例；shared/server/client/admin typecheck、shared/client/admin build、`check:webview-css` 通过（详见 §5）。
- `main` 工作树 `E:/google/workspace/js/js-next`（另一会话的 Wave 6 文档与 DB 工作）全程未触碰。

## 2. 提交图谱

| 分支（worktree） | 提交 | 说明 |
| --- | --- | --- |
| `feat/stage5-t6a9-wp10-original-parity`（`worktrees/wave-r5`） | `fc2e4e5`、`21a4ad7` | 07–12 养成长尾原版对齐（橙宝石摘除 + 法宝降级返还）+ 文档 |
| `feat/stage5-grave-cave-depth`（`worktrees/stage5-grave-cave-depth`） | `549a33c`、`d122536`、`129dbc6` | 地宫 12 协议 + 3D 战报回放 + 洞天加速/事件；主代理补累消流水修复 |
| `feat/stage5-hero-dedupe`（`worktrees/stage5-hero-dedupe`） | `613a070`、`0181fbc` | 全量武将同名去重（448→421）+ 存档映射迁移 + 文档 |
| `feat/stage5-parity-remainder`（`worktrees/wave-r5`，整合） | `0f30e23` | `merge: 合入阶段5剩余-地宫12协议与洞天加速事件`（文档冲突取整合方并手工合并） |
| 同上 | `9524d99` | `merge: 合入阶段5剩余-全量武将同名去重与存档迁移`（文档冲突取整合方并手工合并） |
| 同上 | `22b3769` | `fix(stage5): 地宫自动出征配置改用步进器与开关，模型数量预算随去重更新至 396` |
| 同上 | 本交接单所在文档提交 | 交付记录与状态收口（报告 §阶段 5、ROADMAP、MEMORY） |

各分项实现细节、验证记录与已知近似以三份分项交接单为准：
[`HANDOFF-20261228-STAGE5-T6A9-WP10-ORIGINAL-PARITY.md`](./HANDOFF-20261228-STAGE5-T6A9-WP10-ORIGINAL-PARITY.md)、
[`HANDOFF-20261228-STAGE5-GRAVE-CAVE.md`](./HANDOFF-20261228-STAGE5-GRAVE-CAVE.md)、
[`HANDOFF-20261228-STAGE5-HERO-DEDUPE.md`](./HANDOFF-20261228-STAGE5-HERO-DEDUPE.md)。

## 3. 交付摘要

### 3.1 07–12 养成长尾（`fc2e4e5`）

- 原版依据：`ArtifactDowngradeUI.cs`（`GetCost(0, level)`、免费 `cost*9/10`、元宝 `10` 走 `ConsumeUI.setConsume(10, 17)` 后全额、`level=1`）；`AmuletUI.cs` / `Gem.cs`（`gem_type==7` 煌彩；未镶嵌且背包同类型 >8 颗可摘除；免费 `grow_value*5` 碎片、元宝 `10` 走 `ConsumeUI.setConsume(10, 41)` 得 `(int)(grow_value*6.5)` 碎片、`essence_count=0`）。
- js-next 对齐口径：煌彩 = `getGemColor(tables, templateId) === 3`（唯一模板 43）；`grow_value` 取 gem 累计成长值（`grow2..grow{level}` 阈值之和 + 当前 `exp`）；原版「强化石」按既有升级口径折算为铜钱（`stones`）+ 灵石（`ceil(stones/20)` 逐级累计）；原版 10 元宝对应 js-next `gold`。
- 规则进表：`data/tables/seed/wp10-equipment-tech.json` → `tables.artifactDowngrade {freeReturnRate:0.9, paidReturnRate:1.0, goldCost:10}`、`tables.orangeGemRemove {freeShardRate:5, paidShardRate:6.5, goldCost:10, minOwnedCount:9}`；Zod 校验（`Wp10TablesSchema` 及 catalog `artifact.downgrade` / `gem.orangeRemove`）。
- 共享公式：`getArtifactDowngradeQuote(upgrades, config, currentLevel)`（累计到当前等级、`targetLevel:1`、免费/全额两套）、`resolveArtifactDowngradeRefund`、`getGemGrowthValue`、`getOrangeGemRemoveQuote`、`WP10_ORANGE_GEM_COLOR`。
- 服务端：`downgradeArtifact(..., useGold)` 重置 Lv.1、按 quote 发放铜钱/灵石、元宝走 `chargePlayer`（写 `p97Consume.recordGold`，`productKind:'wp10_artifact_downgrade'`）；普通 `disassembleGem` 拒绝煌彩（409）；新增 `removeOrangeGem`（校验煌彩、已卸下、背包未镶嵌煌彩 ≥ `minOwnedCount`、元宝扣费 `wp10_orange_gem_remove`、发 `gem_shard`、成长值为 0 时元宝消耗为 0）；路由 `POST /artifacts/:id/downgrade {useGold?}`、`POST /gems/:id/remove-orange {useGold}`。
- 客户端：`wp10-equipment-api` 增 `useGold` 与 `gemRemoveOrange`；`Wp10EquipmentPanel` 法宝降级 / 宝石拆解改为选择弹层（免费 vs 元宝，展示两种报价，煌彩显示「摘除」并按未镶嵌计数置灰），testid `wp10-artifact-downgrade-dialog/free/paid`、`wp10-orange-remove-dialog/free/paid`。

### 3.2 31/32 地宫 · 洞天协议深度（`549a33c` + `129dbc6`）

- 新增 `apps/server/src/services/p7-grave-ops.ts`：原版地宫配表加载 + 13 个操作（`getGraveStatus`、`loadGraveCampaign`、`battleGraveTroop`、`buyGraveTimes`、`autoGraveExpedition`、`surrenderGrave`、`openGraveChest`、`refreshGraveChests`、`openGraveSuperChest`、`openGraveEventChest`、`disenchantGravePocketItem`、`lootAllGravePocket`、`speedupDongtianDispatch`）；`routes/p7-systems.ts` 13 条新路由（`adventureGuard`、事务、`ctx.nextSeed()`）；`p7-dongtian-grave.ts` 日上限计入 `buytimes`、确定性派遣事件（`<0.2 EXTRA_CHEST`、`<0.4 GUARD_BATTLE`，否则 `NONE`）；3 对新表运行时幂等 DDL（`p7_grave_info`、`p7_grave_campaign`、`p7_dongtian_dispatch_events`，不新增 drizzle 迁移文件）。
- 协议覆盖（12/12）：0x341/0x343 读档与战役、0x342 逐阵战斗（标准 `battleReport`）、0x344 买次数、0x345 自动出征、0x34D 投降、0x34E 开宝箱、0x34F 刷新宝箱、0x35B 超级宝箱、0x3DC 活动宝箱（单抽/十连 + 里程碑）、0x350 分解、0x351 一键拾取；洞天元宝加速 `POST /p7/dongtian-grave/dongtian/speedup` 与派遣事件。
- 客户端：`campaign-store` 增 `grave` 战斗来源与 `startGraveBattle`（接入 3D 战斗回放，结束回冒险面板）；`AdventurePanel` 地宫军情/战役/宝箱/口袋/自动出征/加速与事件提示；`p7-grave-api` 13 个方法。
- 主代理修复 `129dbc6`：`recordGraveGoldSpend` 统一 6 处元宝扣费（买次数 / 自动买次数 / 刷新宝箱 / 超级宝箱 / 活动宝箱 / 洞天加速），每处写入 `player_consume_ledger`（`productKind` 区分 `p7_grave_buy_times` 等），测试断言流水 `[400, 600]`。

### 3.3 14 全量武将同名去重 + 存档迁移（`613a070`）

- `data/tables/seed/heroes.json` 448→421（`hero_main` + 420 个 `hero_gen_<gid>`；BLUE 235 / PURPLE 48 / GOLD 64 / RED 3 / GOD 71）；12 手写种子 + 15 脏行映射到 canonical 行（`data/tables/seed/hero-dedupe-map.json`，TS 帮助 `packages/shared/src/heroes/canonical-hero-id.ts`）；23 组原版跨品质同名保留（清理后 27 组，均跨品质）。
- 重生成 design cards 421、音频/VFX 画像 421、已产美术 394、visual-index 395、alias 27、cutin 70、rig 279、models 394、skills 3320、wp14a 映射 435；旧资产 `git mv` 到 canonical id，删除脏行 `hero_gen_278.glb/webp`。
- 迁移 `apps/server/src/db/hero-id-migration.ts`：`migrateDatabase` 事务内 `canonicalizePersistedHeroSaves`（SQLite/PG 双方言），合并重复武将并转移布阵/装备/神魂/天赋/宝石等引用、合并碎片/升级/英雄货币、rewrite 全表 `_json/_ids` 文本列中的旧 id；备份恢复 `canonicalizeBackupRows`；奖励入口 `mergeRewards` canonicalize。幂等可重复执行。

## 4. 主代理审计记录

- 分项实现由子代理提交后，主代理逐项核对原版源码（见 §3.1 原版依据）与仓库既有约定（元宝消费写 `p97Consume.recordGold`、UI 现代化门禁零原生控件、变长长行用 `apply_patch` 精确合并文档冲突）。
- 审计发现（地宫元宝消耗未写累消流水）已修复 `129dbc6` 并复审 6 处调用点；复审后无新增阻断项。
- 合并后全量门禁暴露的 2 处失败均为合成分支交互问题，已在 `22b3769` 修复并全量重跑：
  - `AdventurePanel.tsx` 自动出征配置原用 1 个 `<input type="number">` + 3 个 `<input type="checkbox">`（子代理分支单测未覆盖 UI 现代化门禁）→ 改为 `QuantityStepper`（关闭滑轨与「最大」以适配紧凑条）+ 3 个 `ToggleSwitch`，保留 `p7-grave-auto-config/-times/-buy/-sell/-sellblue` testid 与联动逻辑（勾选「含蓝」自动打开「卖白绿」）。
  - `battle-perf.test.ts` 断言 `heroFiles.length === 397`、单图元 395 个；去重下线 `hero_gen_278.glb` 后为 396 / 394 → 更新断言与注释。
- 文档合并：报告 §阶段 5 交付记录行与 ROADMAP 追补行发生冲突，取整合侧后手工并入三份分项最终表述（421 将统计、地宫 12 协议、橙宝石/法宝规则与提交号）。

## 5. 全量无缓存门禁复跑（整合分支，单包串行，`--maxWorkers=2`）

| 包 | typecheck | 测试 | build |
| --- | --- | --- | --- |
| `@js/shared` | 通过 | 34 passed \| 1 skipped 文件；312 passed \| 7 skipped 用例 | 通过（先 build 再供下游 typecheck） |
| `@js/server` | 通过 | 54 passed \| 1 skipped 文件；349 passed \| 4 skipped 用例（跳过项为 `postgres.integration` 需 `TEST_DATABASE_URL`） | — |
| `@js/client` | 通过 | 78 passed 文件；470 passed 用例（`22b3769` 后全量重跑） | 通过（仅既有 chunk 体积警告） |
| `@js/admin` | 通过 | 无 test 脚本 | 通过（仅既有 chunk 体积警告） |

`pnpm --filter @js/client run check:webview-css`：通过（`index-au96CIn6.css` 241.0 KB，guard 内 `color-mix` 452 处）。日志位于项目外 `C:\Users\Administrator\Documents\Codex\2026-12-27\te-2\work\logs\r5_final_*.log`，不入库。

## 6. 未验证 / 已知近似 / 遗留

- **未重新打包 Android APK、未在 MuMu 12 实机回归本轮三项增量**：`v1.0.0-ts` 的 Release APK（495,651,174 字节，SHA-256 `E7F1C5FC…F8232E`）基于 `fe776fd` 构建与验收；本轮为纯服务端/数据/前端 TS 增量，全量自动化门禁与 `vite build` 已过，但去重后的资产重命名、地宫 3D 回放与宝石/法宝弹层尚未经真机目击验收，发新版 APK 前应补一轮 MuMu 12 冒烟。
- **PostgreSQL 实际迁移未跑**：迁移 SQL 走 drizzle `sql` 参数化（`?` 由 `buildParameterizedSql` 转 drizzle 占位），双方言路径 typecheck 通过、SQLite 全量 349 用例实测通过；无 `TEST_DATABASE_URL` 的 PG integration 4 项照旧跳过。
- **启动迁移开销**：`canonicalizePersistedHeroSaves` 每次启动遍历所有表并扫描 `_json/_ids` 列（幂等但非零成本）；如后续库容增大可加一次性标记表优化（未做）。
- **地宫已知近似（沿用分项交接单 §5）**：自动出征 `autosell` 仅回显 `qo/soldCount=0`（聚合奖励无品质字段）；刷新宝箱以 `chestTimes>=3 && 本轮 5 槽全开` 等价原版 UI 门槛，实现为重掷本轮 5 槽且 `chestTimes` 不变；超级宝箱奖励 = `chestRewards×2` + 宝石/护符实例（原版无独立奖励表）；守卫战事件与洞天加速定价（`max(1, ceil(remainingSec/60))` 元宝）为 p7 补充规则（原版无对应协议类）；活动里程碑类型 91 映射通用货币 `treasure_91_1402`；3D 敌方外观按 `HERO_VISUAL_CATALOG` 名称匹配，未命中回退 `hero_main`。
- **武将迁移后仍保留的兼容项**：`apps/client/src/lib/p7-assets.ts` 旧种子技能图标映射保留作旧配置兼容（新 `skills.json` 已无旧技能）；4 张 GOLD cutin（`hero_gen_101/102/77/86`）与 `hero_gen_3003` 无 cutin 由 `PRESERVED_CUTIN_ART_IDS` / `NO_CUTIN_ART_IDS` 显式声明。
- **`models/heroes/`**：去重后 396 个 GLB / 172.14 MB；131 名武将仅基线可用，仍不能退役。
- **分支清理**：未删除任何分支 / worktree；候选清单见 `HANDOFF-20261227-WAVE-R5-RMB-MALL.md` §11，需负责人确认。
- **`v1.0.0-ts` 标签**：仍指向 `fe776fd`（`bdd9eae`），未强制移动已推送标签；是否将追补纳入同一标签或另打新标签待负责人决定。
- **其余阶段 5 已知后续**：超大前端面板（`WanbaoMallPanel`、`Wp10EquipmentPanel`、`Wp8ProgressionPanel`、`ShopPanel`、`Wp12ContentPanel`）仍待渐进拆分。

## 7. 合入状态

- `origin/main` 基线 `fe776fd`；整合分支 `feat/stage5-parity-remainder` 已含全部三项交付、2 个合并提交、修复提交、文档提交；经临时发布分支 `release/r5-parity-merge`（自 `origin/main` 创建）以 `--no-ff` 合入并推送 `main`，同时推送三条分项分支与整合分支；临时发布分支用后删除。`v1.0.0-ts` 标签未动。
