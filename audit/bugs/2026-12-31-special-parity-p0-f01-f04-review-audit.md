# PARITY P0（F-01～F-04）复审与修复闭环记录

- 审计日期：2026-12-31
- 工作树：`E:\google\workspace\js\worktrees\parity-p0`（分支 `feat/parity-p0-f01-f04`，基线 `18d62f1`）
- 范围：F-01 名将试炼、F-02 活跃活动任务、F-03 强袭商店、F-04 珍宝阁
- 审查方式：主代理聚焦 diff 与真实入口验证；F-01、F-02 各由 1 个只读 reviewer 对照 `js-origin` 原版源码/表审查；F-03、F-04 由主代理直接复核。未递归派生 reviewer，总 review 子代理数未超过 3。
- 结论：**受控通过（不宣称完整原版 parity）**。本轮确认的越权领箱、体力绕过、挑战顺序、VIP 门槛、幂等缺失、BOSS 等级门槛、任务触发阈值、珍宝阁解锁死锁等缺陷均已修复并由测试覆盖。仍存在第五节列出的静态推断/规格冲突和已知 P2，应显式交接而非继续沿用上一版“PASS”结论。

## 一、上一轮基线修复（保留）

以下 6 项在上一版审计中已记录，本轮复核未发现回退或新阻断：

1. **活跃任务迁移重复**：`apps/server/src/services/quests.ts` 删除内联 `ensureActivityQuestTablesOnExec` 与 WeakMap，统一由 `apps/server/src/db/client.ts` 的 `ensureParityF02Schema` 建表；删除未使用的 `rewardsByQuest` 索引与 `QuestRewardRow` 导入。
2. **强袭商店发奖分叉**：`apps/server/src/services/wp13-assault-shop.ts` 删除 `applyOneGrant` / `rewardToGrantResponse`，购买发奖统一走 `applyRewards(repos, ctx.tables, playerId, [rewardGrantToReward(resolved.grant)], now)`。
3. **前端进度/目标口径漂移**：`packages/shared/src/schemas/quests-mail.schema.ts` 为 `ActivityQuestItemViewSchema` 增加 `target` 与 `batchBonus`；`apps/server/src/services/quests.ts` 返回 `target`（5/7/13 折算 99）与 `batchBonus`（19/20/21）；`WelfarePanel.tsx` 使用服务端批次、目标与奖励文案。
4. **强袭商店前端本地推算**：`Wp13AssaultShopPanel.tsx` 购买成功后删除本地状态 patch，重新拉取服务端最新积分、限购、等级锁定。
5. **试炼魔法数分散**：`packages/shared/src/schemas/trial.schema.ts` 增加 `TRIAL_MAX_LEVEL = 6`；试炼服务端与客户端复用该常量及 `rewardGrantToReward`，清理死代码。
6. **未用参数/死变量**：`trialRapid` 的 `input` 改为 `_input`；删除 `wp13-assault-shop.ts` 的 `byQuality` 与 `db/trial.schema.ts` 的 `boolType`。

## 二、本轮新确认并闭环修复的问题

### F-01 名将试炼

1. **[高] 未通关即可连领 5 档宝箱并触发 10 万经验**
   - 原实现：`claimTrialChest` 只判断 `chestGot >= 5`；1 级新号可直接连领 5 次，第 5 箱又直接发放 `server_open_trial_awards` 经验。
   - 原版证据：`TrialUI.cs:396` 仅 `trialinfo.chest_got < trialinfo.cur_level - 1` 时可领；`TrialLevelUI.cs:345-354` 在 3 支部队全灭后 `cur_level++` 并自动领当前层箱；`TrialUI.cs:175-188` 无手动领箱按钮。任务单 §4.3 要求“当前层经验宝箱”。
   - 修复：`apps/server/src/services/trial.ts:641-643` 增加 `chestGot >= curLevel - 1` 的 `PREREQUISITE_NOT_MET` 拒绝；`TrialPanel.tsx:140,205` 依同一门槛禁用按钮。
   - 测试：`apps/server/src/__tests__/parity-f01-trial.test.ts` 先断言 1 级领箱 400、无经验，再清 5 层逐档领箱；另测同 requestId 并发领箱只发一次、无 requestId 重复领当前层被拒。`apps/client/src/__tests__/trial-panel.test.tsx` 覆盖可领/不可领双向 UI。
2. **[高] 试炼战斗不校验、不扣玩家大体力**
   - 原版证据：`TrialLevelUI.cs:256` 战前 `Global.character_.stamina < 1` 拒绝；`:329` 结算固定 `character_.stamina--`；任务单 §2.3 写“消耗 1 体力”。
   - 修复：`apps/server/src/services/trial.ts:458,466` 校验 `player.stamina >= 1`（不足 `STAMINA_INSUFFICIENT`），事务内扣 `players.stamina` 1 点；失败与拒绝分支不扣资源。
   - 测试：大体力 0 被拒且试炼体力不扣；大体力 1 战斗后归零；跳过部队被拒也不扣两种体力。
3. **[高] 可跳部队挑战；原始行号被当作客户端局部部队编号**
   - 原版证据：`TrialLevelUI.cs:231` 只允许 `troop.idtroop == finish + 1`；`TrialCampaign.cs:45-47` 把三支部队重新编号为 1/2/3；`campaign_copy_troops` 中 `idtroop=0/1/8` 是原表行号，不是客户端顺序号。
   - 修复：`apps/server/src/services/trial.ts:515-522` 校验选定部队之前的部队全部 finished，否则 `PREREQUISITE_NOT_MET`；`:76-82` 在 seed 载入时按 `TrialCampaign.cs` 将各 stage 部队顺序编号 1/2/3，HTTP/持久化统一使用局部编号，保留种子原始数组顺序；`scripts/extract/build-trial.py` 注释说明 raw 行号与客户端重编号关系。
   - 测试：新测试跳过第二支部队返回 400 且敌军/体力不变；逐支部队通关后 `curLevel++`；战役视图断言 `troop.idtroop` 为 `[1,2,3]`；面板测试断言仅首个未完成部队可点。
4. **[高] 快速通关缺少 VIP≥4 与当前层约束**
   - 原版证据：`TrialUI.cs:140-165` 仅当前待通关槽 `i == cur_level - 1` 且 `VIPLEVEL >= 4` 可快速通关；VIP<5 扣 40 元宝，VIP≥5 免费。
   - 修复：`apps/server/src/services/trial.ts:669-706` 增加 `VIP < TRIAL_RAPID_VIP_MIN_LEVEL(4)` 拒绝、`curLevel > TRIAL_MAX_LEVEL` 及 `chestGot >= curLevel` 拒绝；`TrialPanel.tsx:142,215` 按 VIP/层数/领箱状态禁用并显示“40 元宝”或“免费”；`packages/shared/src/schemas/trial.schema.ts:19` 增常量。
   - 测试：VIP3 拒绝且不扣；VIP4 扣 40、写消费流水、扣大体力 4；VIP5 免费但仍扣大体力；第 5 层完成后拒绝新请求。
5. **[高] 试炼写接口无请求级幂等，重试可重复扣费/推进**
   - 修复：`apps/server/src/db/trial.schema.ts:47-52` 新增 `p9_trial_requests(player_id,request_id,response_json,created_at)`；`apps/server/src/services/trial.ts:163-190` 以 `scope:requestId`（battle/chest/rapid/boss/server-open 独立作用域）缓存响应；路由 `apps/server/src/routes/trial.ts` 的写接口均解析对应 strict schema 并传 `requestId`；`apps/client/src/net/trial-api.ts:44-66` 默认生成 `makeRequestId(...)`。
   - 测试：同 requestId 并发领箱、并发快速通关都只生效一次并返回同一响应；同 requestId 跨接口不串用缓存（rapid 后 battle 返回 battle 结构）；新 requestId 正常推进。
6. **[高] BOSS 试炼无前端入口、无段位门槛**
   - 原版证据：`TrialUI.cs:225-247` `cur_level > 5` 显示 BOSS 面板，`trial_rank > character_.level + 5` 拒绝；`:283-296` `callBoss` 使用 `bossid` 与 `troopid=0`；`:318-347` 胜利 `bosskilled=1`，失败冷却由服务端 SC 返回。
   - 修复：`apps/server/src/services/trial.ts:763-767` 增加“完成 5 层”与“段位 ≤ 主公等级+5”双重校验、已击杀拒绝；`:760,808` 给 BOSS 写接口接入 requestId 幂等；`TrialPanel.tsx:227-274` 增加 BOSS 面板、冷却/击杀禁用及 `bossBattle` 调用；`trial-api.ts` 新增 `bossBattle`。
   - 测试：未完成 5 层拒绝；段位超主公 5 级拒绝；达标后击杀成功、状态 `killed=true`、同 requestId 重放一致、新 requestId 再战 409；面板覆盖可打、冷却 60 秒禁用、已击杀禁用。
7. **[高] 开服试炼嘉奖被“领第 5 箱”即时发经验，`claimable` 永远为 false**
   - 原版证据：`TrialUI.cs:490-502` 仅记录 `trialawards[day]={finished:1}`；真正领取在 `PremiumUI.cs:6511-6554`（`cs_premium_trial_award` 成功后 `finished=2` 并结算）；任务单 §4.3 写“记录资格”。
   - 修复：`apps/server/src/services/trial.ts:615-622` 第 5 箱只记 `serverOpenAwardDays`；`:813-845` 新增 `claimTrialServerOpenAward`，校验资格/未领后发经验并写 `p9_trial_server_open_claims`；`getTrialState` 的 `serverOpen.claimable` 改为“有资格且尚未领取”；`routes/trial.ts:74-78` 新增 `POST /api/v1/trial/server-open/claim`；`packages/shared/src/schemas/trial.schema.ts:179,284-290` 增加请求/响应 schema；`TrialPanel.tsx:163` 增加领取按钮。
   - 测试：清 5 层、逐档领箱后经验不含 10 万且 `claimable=true`；独立领取返回 `{operate:0,day:1,exp:100000,claimed:true}`，经验增加、`claimable=false`；同 requestId 重放 200，新 requestId 再领 409。

### F-02 活跃活动任务

8. **[高] 星灵任务 id3 使用 seed 编码 `id` 作为阈值，氐宿三即过早完成**
   - 位置：`apps/server/src/services/main-hero.ts:474` 原为 `nextRow.id >= 33`。
   - 证据：`data/tables/seed/main-hero-progression.json` 中 `id=34,value=17` 是氐宿三；`id=66,value=33` 是心宿五；`id=70,value=35` 是心宿七。任务单该条为“升级星灵-青龙 5 层”；原版 `texts#30167` 文案写“青龙阶心宿 7 层”。
   - 修复：`apps/server/src/services/main-hero.ts:474,486` 改为按逻辑节点 `nextRow.value >= 33`，完成事件携带 `nodeValue`。
   - 测试：真实 `POST /api/v1/main-hero/star-tech/upgrade`：首次到 `nodeId=64`（心宿四/value32）任务进度仍 0；第二次到 `nodeId=66`（心宿五/value33）进度 1、可领并可领取；第三次继续升级进度仍为 1。
   - 说明：按任务单取 33；原版文案“心宿 7”对应 value35，见第五节待拍板项。
9. **[中] 验收测试失真：绕过真实入口并吞错**
   - 位置：`apps/server/src/__tests__/parity-f02-activity-quest.test.ts` 旧测试直接调用 `recordActivityQuestEvent` 合成 progress，并用 `emitSpecial(...'unused_flower_98').catch(()=>{})` 静默吞错，完全绕过主将升级错误阈值。
   - 修复：删除无效 `emitSpecial`/`unused_flower_98`；测试改为真实 HTTP 入口：送花未互为好友 403、双向关注后送 99 成功；5 次关注/取关推进 id1；真实星灵升级推进 id3；真实 `POST /api/v1/wp13/brawl/join` + `/fight` 推进 id6；各断言进度、可领与领取声望奖励。

### F-03 强袭商店

10. **复核无新增阻断（未改实现）**
    - 核对 `apps/server/src/services/wp13-assault-shop.ts`：state 以 `(player_id, season_key)` 隔离累计分/可消费分，购买只减可消费 `shop_score` 不改累计 `profile.score`；限购键含 `window_key`、`group_id`、`item_row_id`，跨组/窗口购买查询自然重置；购买持久化与 `p9_wp13_assault_shop_requests` requestId 回放；玩家行锁防并发重复购买；`Wp13AssaultShopPanel.tsx` 挂载于强袭界面并默认生成 requestId。
    - 保留的推断项：默认期 1、采用月度 `arenaSeasonKey` 作为窗口；原版 `assault_setting` 具体窗口/映射未在可用表中找到，见第五节。

### F-04 珍宝阁

11. **[高] 解锁用的 `craft_match` 在生产路径恒为 1，`open_time>=3` 商品永久锁死**
    - 位置：`apps/server/src/services/hero-treasure.ts` `readSnapshot` 原 `SELECT MAX(idcraft) FROM p9_wp13_craft_contexts`。`apps/server/src/services/wp13-guild-nation.ts:6046` 的 `ensureCraftSeasonTx` 固定插入 `idcraft=1`，没有递增来源；`hero_shops` 100 行最低 `open_time=3`；旧测试直接 SQL 注入 `idcraft=10` 绕过真实来源。
    - 原版证据：`ChestRoomUI.cs:175` 比较角色 `craft_match >= hero_shop.open_time`；`LoginUI.cs:1148` 从 `SCPlayerInfo` 写回角色 `craft_match`；`Character.cs:1089` `hero_token_time=craft_match`；`craft_match` 是跨服争霸届次而非客户端计数。
    - 修复：`apps/server/src/services/hero-treasure.ts:118-127` 改为 `SELECT COALESCE(MAX(idcraft),1) AS m, COUNT(DISTINCT season_key) AS seasons FROM p9_wp13_craft_contexts`，取 `Math.max(1,floor(m),floor(seasons))`，保留已有较大 `idcraft` 并以真实不同赛季数回退；注释明确这是推断映射、待产品确认。
    - 测试：`apps/server/src/__tests__/parity-f04-hero-treasure.test.ts` 新增真实路径：在 2013-06/07/08 分别调用真实 `getCraftState` 生成 3 个 season_key；新注册 guest 保持有效 JWT；`GET /api/v1/wp13/hero-treasure/state` 得 `craftMatch=3`、`item1(openTime=3)` 为 `BUYABLE/unlocked=true`；`POST /buy` 成功、token 扣 1、宝石 +1。
    - 其余复核：`gemSlotUsed` 按 `equipped_amulet_id IS NULL` 计与 `Character.cs:1627-1638` 一致；`CalcServerOpenDays` 浮点与整数 Getdays 比较等价；购买表主键加玩家行锁满足“每件终身一次/并发一次”。

## 三、验证结果（本轮最终工作树）

- `pnpm --filter @js/shared build`：通过（修改 shared schema 后已重建，server 测试解析到最新 dist）。
- 串行 typecheck：`pnpm --filter @js/shared typecheck`、`pnpm --filter @js/server typecheck`、`pnpm --filter @js/client typecheck` 均通过。
- shared 全量：`pnpm exec vitest run --maxWorkers=10` → 43 passed / 1 skipped；360 passed / 7 skipped。
- server 受影响 4 文件：F-01 `parity-f01-trial.test.ts` 15/15；F-02 6/6；F-03 6/6；F-04 10/10（分文件串行执行）。
- server 全量：`pnpm exec vitest run --maxWorkers=10` → 96 files：92 passed / 3 skipped / **1 failed**；716 tests：702 passed / 13 skipped / 1 failed（失败项见第四节，为既有基线）。`cdk-vip` 因 admin 构建产物存在已通过。
- client 全量：`pnpm exec vitest run --maxWorkers=10` → 110 files / 767 tests 全通过。
- `git diff --check`：通过；未 commit / push。

## 四、既有基线失败（与本分支无关）

- `apps/server/src/__tests__/wp9-hero-systems.e2e.test.ts:133` 期望 `bond.activeBonuses.percentage.defPct === 2`，实得 `0`。
- 本分支未修改 `wp9-hero-systems` 相关源码；fresh `@js/shared build` 后按 `packages/shared/src/formulas/wp9-hero-systems.ts:102-118`（type 4 = 固定 ATK、type 10 = 暴击率）执行，与旧测试断言（type 4 → defPct、type 10 → 固定 ATK）漂移。建议单独对照 `FormGeneral.cs:665-678` / `Equipment.cs:407-460` 复核后处理，不在本次范围修改。

## 五、未消除的推断 / 规格冲突 / 已知缺口（需交接拍板）

### F-01 名将试炼

- **自动领箱 vs 显式领箱**：原版清完 3 支部队后 `cur_level++` 并自动 `cs_trial_chest()`；当前保留任务单 §4.3 的“领取当前层宝箱”手动按钮，并用服务端同门槛防止越权。奖励内容与门槛已按原版校验，但交互时序仍是已知简化。
- **BOSS 关卡与冷却**：`campaigns#125` 为“晋级挑战”，但 `campaign_copy_categorys` 与 `campaign_copy_troops` 对 idcampaign=125 均 0 行；当前服务端 `bossId` 默认 125，匹配不到时回退当日 `cats[4]` 的 difficulty5 主将，并为失败写死 `bossCd = nowSec + 60`。`TrialUI.cs:283-347` 只证明客户端传 `bossid`、冷却来自 `SC` 返回值，无法确认真实值；属于待补表/抓包推断项。
- **BOSS 战使用 stage 全部 troop 构建敌军**：当前以 `stage.troops.map(...)` 组军，原版 `callBoss` 传 `troopid=0` 的语义因缺 BOSS 静态配置无法核准；上述 BOSS 测试覆盖的是当前实现的门槛/幂等，不等同于完整原版 BOSS 数值。
- **试炼战斗经验**：`apps/server/src/services/trial.ts:467` 使用 `Math.floor(evalTrialFormula('4*l*5*l', min(5,curLevel))/10)`；`/10` 与预览 `TrialSeed.bonusLevels` 的取用无原版静态证据（`SCTrialBattle.exp` 由服务端下发），保留待确认。
- **每日 5 槽生成与任务单 §4.4**：`dailySlotCategories` 按玩家+日期哈希从可用分类池挑 5 个分类（`trial.ts:258-275`）；原版 `TrialInfo.setParam` 只接收服务端下发 5 槽，客户端没有“60 分类浏览器”。任务单要求的“5 战役页签 + 60 分类选择”未实现，且可能超出原版 UI 设计；当前面板只渲染 5 槽。需明确以原版为准（保留 5 槽，并补真实服务端排期/配置）还是保留任务单扩展；分类池 55+ 对玩家不可直达。

### F-02 活跃活动任务

- **id3 阈值口径**：本次按任务单“青龙 5 层”取 `value >= 33`；原版 `texts#30167` 写“青龙阶心宿 7 层”（value35）。需产品/任务表确认采用 5 层还是 7 层。
- **id9「击杀复仇魔王」未接线**：原版 `DemonScript.cs` 的家园复仇魔王在 js-next 尚无玩法实现，保留 `specialEvent: 'revenge_demon_kill'` 事件未触发，已在 `docs/plans/PARITY-F02-ACTIVITY-QUEST-TASK-LIST.md` 第九节记录。
- **PG 并发覆盖仍缺**：现有全量测试环境未设置 `TEST_DATABASE_URL`，PG 分支保持 skipped；本轮补齐了真实 HTTP 入口与 SQLite 并发用例，但任务单 §6 要求的 PG 双栈并发实测仍需在可用 PG 环境单独跑签。

### F-03 强袭商店

- **期次/窗口推断**：默认期 1 为任务单方案 A 允许；窗口采用既有强袭月度 `arenaSeasonKey`（`windowKey` 为 `${seasonKey}:g${groupId}`），原版 `assault_setting.start_time/end_time+86400` 的具体静态映射/表在可用数据中未找到。跨组、跨窗口的限购与积分隔离已按当前窗口键验证，但窗口切换边界未被原版配置证实。

### F-04 珍宝阁

- **`craft_match` 映射为推断**：原版值是 `SCPlayerInfo` 下发的跨服争霸届次；js-next 赛季上下文固定写 `idcraft=1`，本轮用 `COUNT(DISTINCT season_key)` 保底回退以解除永久锁死，已有 `idcraft` 较大时仍优先。该映射不是原版字段语义，需产品确认/补真实届次来源。
- **`gem_slot_max` 未扩容**：原版 `Character.gem_slot_max = 16 + gem_slot * 4`（`Character.cs:3682-3685`）；js-next 固定 16（`packages/shared/src/formulas/hero-treasure.ts:5-6` 注释），任务单范围内未移植 `gem_slot` 扩容，满槽判断会在 16 封顶，属于已知功能缺口。
- **`hero_token` 无产出途径**：全仓仅见货币映射/购买消耗，没有产出口；任务单已记录需运营/充值途径补发，当前不应视作可自然获取。

### 既有 P2（未处理，非阻断）

- rv-simplify #9：部分未消费导出/别名/重复路由未清理。
- rv-simplify #13：`apps/server/src/routes/trial.ts` 的 GET campaign 路由仍借用 `TrialBattleRequestSchema` 校验 query 中的 `idtroop`。
- rv-simplify #14：三份同构 raw SQL 构造器未合并。
- 上述 P2 与第四节 wp9 既有失败项均不在本轮修复范围，保持显式留档。
