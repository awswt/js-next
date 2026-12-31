# PARITY-F05 · 驰援（营救）玩法子功能闭环（商店 / 资源兑换 / 刷新 / 购买次数 / 每日嘉奖 / 一键）落地任务单

- **来源**：`audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` §F-05（P1）
- **基线**：`js-next` `main` HEAD `4287106`（已含 `feat/backlog-v2-parity-closure`）
- **建议分支**：`feat/parity-f05-rescue`（独立 worktree；只改 `wp13-guild-nation.ts` rescue 段、`routes/wp13-guild-nation.ts` rescue 路由、`Wp13RescueSection.tsx` 与 rescue 专用 migration/schema）
- **原版查证真源**：`js-origin`（`origin_query.py table rescue_*`、`sem ui RescueUI`、`proto` 对应 `cs_rescue_*`）
- **预估改动面**：seed 复用（已有 7 张 rescue 表在 `wp13-guild-nation.json`）、共享公式 / schema 扩展、双栈迁移（rescue profile 扩列或新表）、服务端 5~6 个新接口、前端 rescue 面板扩展、测试

---

## 一、目标与范围

把 `RescueUI` 的完整循环补齐到 `js-next` wp13 救援（烽火驰援）：在现有「12 营每日挑战 + 每日嘉奖」基础上，接入原版 7 张 rescue 表对应子系统：驰援商店（`rescue_shop_items` 3,114 行）、信物资源兑换（`rescue_resource_templates`）、任务刷新 / 购买（`rescue_refresh_levelup_chances` / `rescue_settingss` / `rescue_quest_templates`）、重打（`refight`）、每日嘉奖（`rescue_daily_bonuss` 9 档）、奖励随机档位（`rescue_bonus_templates` 40 行）与一键完成（`one_click`）。

**不在本单范围**：不改 12 营模板本身（`rescue_quest_templates` / `rescue_quest_npcs` 已有基础实现）；不做跨服/国战相关其他玩法。

---

## 二、原版真源与规则（observed）

### 2.1 配置表（均已在 `wp13-guild-nation.json`，运行时 0 消费）

| 表 | 行数 | 字段与样例真值 |
| --- | ---: | --- |
| `rescue_quest_templates` | 12 | `{id:1, rescueid:1, troopid:1, battle_field:3}` … `id=12 troopid=12 battle_field=18`（已有消费） |
| `rescue_quest_npcs` | 24 | `questid / genrealid` 等（已有消费） |
| `rescue_shop_items` | 3,114（device；apk 131 行差异大） | 10 字段：`id, shopid, quality, cost_treasure_type, cost, treasure_type, param0, param1, purchase_limit, advertisement`；按 `shopid` 分为 **29 组**（实际取值 1、3、6–32，缺 2/4/5；其中 3 组 41 行、1 组 97 行、6 组 99 行、7/9 组各 100 行、8 组 101 行、10–32 组 101–123 行），必须按当前期 `shopid` 过滤展示；样例：`{id:50, shopid:3, cost_treasure_type:80, cost:100, treasure_type:4, param1:10000}`、`{id:51, shopid:3, cost_treasure_type:81, cost:50, treasure_type:4, param1:10000}`、`{id:52, shopid:3, cost_treasure_type:82, cost:25, treasure_type:4, param1:10000}` |
| `rescue_daily_bonuss` | 9 | `{id, rescueid, day, treasure_type, param1}`：`101 day1 type80×4000`、`102 day2 type81×2000`、`103 day3 type82×1000`、`104 day4 type83×200`、`105 day5 type81×3000`、`106 day6 type82×1500`、`107 day7 type83×300`、`108 day8 type83×300`、`109 day9 type83×300`（type 80~83 = `treasure_types` 绿色/蓝色/紫色/橙色信物） |
| `rescue_resource_templates` | 4 | 主键 `id_quality`：`{id_quality:1, treasure_type:80, vaule:1, quest_cost:100}`、`{2,81,2,150}`、`{3,82,4,250}`、`{4,83,20,300}`（`RescueUI.cs:1174-1181` 证实：资源兑换按相邻品质 `vaule` 比值 `template[q].vaule / template[q-1].vaule * times` 换算，即 `2:1 / 2:1 / 5:1`；`quest_cost` 用于买任务，非兑换消耗） |
| `rescue_settingss` | 1 | `{id:1, refight_free_times:2, refresh_free_times:3, one_click_vip_require:6, gold_refight:10, gold_refresh:60, gold_one_click:2000}` |
| `rescue_bonus_templates` | 40 | `{id, level, number, chance}`：如 `{1, level1, number:200, chance:30}`、`{2, level1, number:400, chance:40}`、`{3, level1, number:600, chance:30}` |
| `rescue_refresh_levelup_chances` | 10 | 主键 `id_levelup`（1..10），`chance` 分别为 `68, 15, 10, 1, 1, 1, 1, 1, 1, 1`（和=100） |
| `rescue_user_armys` | 184 | 已证实被 `RescureFormationUI.cs:55,72,1134` 读取（`Global.getTemplate("rescue_user_army", ...)`），用于驰援布阵助战/玩家武将模板 |

### 2.2 客户端链路（`Assembly-CSharp-firstpass/RescueUI.cs`，1,465 行；`RescureFormationUI.cs`）

- 读取 `rescue_bonus_template` / `rescue_quest_template` / `rescue_resource_template` / `rescue_settings`（见 `sem ui RescueUI`）。
- 协议方法（`cs_*`）：
  - `cs_rescue_quest_refresh(bool isgold)`：刷新任务/关卡，免费次数用完后花金币；发 `Send(1843, ...)`（`RescueUI.cs:520,573,1021,1255-1262`）
  - `cs_rescue_quest_buy(qualityid)`（`:560`）：按品质购买救援任务 / 次数（对应 `rescue_refresh_levelup_chances` 的品质概率，`inferred`）
  - `cs_rescue_oneclick()`（`:586`）：一键完成全部（VIP 达到 `one_click_vip_require=6` 或花 `gold_one_click=2000` 金币）
  - `cs_rescue_quest_enter(questId)`（`:696-715,1213-1220`；`Send(1841, ...)` = 0x731）：进入关卡战斗
  - `cs_rescue_daily_bonus_get()`（`:783`）：领取每日驰援嘉奖（`rescue_daily_bonuss` 9 档）
  - `cs_rescue_shop_buy(itemid)`（`:899`）：驰援商店购买
  - `cs_rescue_resource_exchange(quality, times)`（`:1181`）：信物资源兑换（按 `rescue_resource_templates` 的 `id_quality / treasure_type / vaule / quest_cost`）
- `rescue_settingss` 数值：免费重打 2 次、免费刷新 3 次、一键 VIP 门槛 6、金币重打 10、金币刷新 60、金币一键 2000。
- 未证实：`cs_rescue_quest_buy` / `cs_rescue_resource_exchange` 的参数方向（`qualityid` 是目标品质还是消耗品质）与概率抽取算法、每日嘉奖的 day 递增规则（按通关数/连续天数），需以 `RescueUI.cs` 对应方法原文 + 抓包核对后写入实现注释（`inferred` 标注）。

---

## 三、当前 js-next 基线（observed）

- `apps/server/src/services/wp13-guild-nation.ts:4867-4904` `buildRescueStateTx`：仅用 `rescue_quest_templates` + `rescue_quest_npcs` 生成 12 关；**奖励预览硬编码**为 `COPPER 400+id*100`、`SPIRIT 3+id/3`（:4891-4894），未走 `rescue_bonus_templates` / `rescue_daily_bonuss`。
- `challengeRescueQuest`（:4917-5003）：每次用 `buildWp13GuardUnits` 生成敌人 + `simulateBattle`，胜利发硬编码奖励 + 信物（`rescueTokenForQuest` / `rescueTokenGain` 自定规则），**无** `rescue_quest_templates.battle_field` 的实际阵型/关卡等级映射校验（等级 `player.level + questId/3` 为自定）。
- `claimRescueDaily`（:5005-…）：仅「今日通关任意一关后可领一次」，具体奖励需核对（大概率硬编码，未读 `rescue_daily_bonuss` 9 档）。
- `routes/wp13-guild-nation.ts:350-363`：仅 `/wp13/rescue/state`、`/wp13/rescue/quests/:questId/challenge`、`/wp13/rescue/claim-daily` 三条。
- 前端 `apps/client/src/ui/panels/wp13/Wp13RescueSection.tsx`：只渲染 12 关 + 每日嘉奖按钮 + 信物说明；无商店 / 兑换 / 刷新 / 一键。
- 7 张 rescue 表中除 `rescue_quest_templates` / `rescue_quest_npcs` 外全部运行时 0 引用（`git grep` 仅 `scripts/extract/build-wp13-guild.py`）。
- `packages/shared/src/schemas/wp13-guild-nation.schema.ts:43` 有 `rescue_exchange` 字面量但无处理逻辑。

---

## 四、落地方案

### 4.1 数据 / Schema

- 复用 `wp13-guild-nation.json` 的 rescue 表；在 `packages/shared/src/schemas/wp13-guild-nation.schema.ts` 为 7 张表补显式 Zod schema（length 校验：3114 / 40 / 9 / 10 / 4 / 1 / 184，注意 `rescue_shop_items` device 3114 行与 apk 131 行的差异，seed 以 device 为准）。
- 新增共享公式 `packages/shared/src/formulas/wp13-rescue.ts`：
  - `resolveRescueDailyBonus(rows, { clearedCount | dayIndex })`：按 `rescue_daily_bonuss` 返回当日/当档奖励（`treasure_type` 80-83 → `rescue_token_green/blue/purple/orange` 钱包信物，`param1` 数量）；
  - `resolveRescueResourceExchange(rows, quality, times)`：按 `RescueUI.cs:1174-1181` 实测公式，校验 `quality ∈ {2,3,4}`，按相邻品质 `vaule` 比值 `rows[quality].vaule / rows[quality-1].vaule * times` 换算信物（2:1 / 2:1 / 5:1；`quest_cost` 用于买任务，不用于资源兑换）；
  - `resolveRescueShopBuy(rows, itemId, { shopId, tokens, boughtInPeriod })`：必须先按当期 `shopId`（29 组之一）过滤，再校验 `cost_treasure_type ∈ {80..83}` 信物余额、`cost`、`purchase_limit`（若有）；
  - `resolveRescueRefresh(settings, usedFree, isGold)`：免费 3 次后 `gold_refresh=60` 金币；`resolveRescueOneClick(settings, vipLevel)`：`vip >= 6` 免费否则 2000 金币；`resolveRefight`：免费 2 次后 10 金币；
  - 奖励随机档位：`pickRescueBonus(bonusTemplates, level, rng)` 按 `chance` 权重（40 行，按 `level` 分组，需先核对 level 对应含义）。

### 4.2 数据库（双栈）

在现有 `p9_wp13_rescue_profiles`（按 `player_id + date_key`）基础上扩展列/新增表（SQLite `00XX_*` / PG `00XX_*`，按最新号顺延）：

- 扩列：`refresh_free_used` int、`refight_free_used` int、`day_streak`/`daily_day` int（每日嘉奖档位推进）、`one_click_used` bool、`shop_bought_json`（itemId→count）、`exchange_counts_json`；
- 新表 `p9_wp13_rescue_purchases`（`player_id, item_id, date_key/period_key, count, created_at`，唯一索引防并发超限）；
- 或沿用现有 `tokens_json` 保存 80-83 信物余额（当前已存在 `parseRescueTokens`）。

### 4.3 服务端（`services/wp13-guild-nation.ts` rescue 段扩展 + `routes/wp13-guild-nation.ts`）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/wp13/rescue/state`（扩展返回） | 增加 `settings`（免费/金币参数）、`shop`（`rescue_shop_items` 按 `shopid/quality` 分组 + 已购）、`resourceExchange`（4 档）、`dailyBonusTier`、`refreshFreeRemaining`、`refightFreeRemaining`、`oneClick` 可用态 |
| POST | `/wp13/rescue/quests/refresh` | body `{ isGold?: boolean }`：免费 3 次用完后扣 `gold_refresh=60` 金币（写消费账本），重新生成当日任务；返回新 state |
| POST | `/wp13/rescue/quests/buy` | body `{ qualityId: 1..4 }`：按 `rescue_refresh_levelup_chances` 规则购买/升级任务品质（需核对字段）；扣对应信物/金币 |
| POST | `/wp13/rescue/quests/:questId/refight` | 重打已通关关卡：免费 2 次后扣 10 金币；产出走 `rescue_bonus_templates` |
| POST | `/wp13/rescue/one-click` | 一键完成：VIP≥6 免费否则扣 2000 金币；按剩余关卡结算并标记 cleared（幂等） |
| POST | `/wp13/rescue/daily-bonus`（替换原 `/claim-daily` 或并存） | 按 `rescue_daily_bonuss` 9 档发对应信物；每日一次幂等 |
| POST | `/wp13/rescue/shop/buy` | body `{ itemId }`：按 `rescue_shop_items` 扣 `cost_treasure_type` 信物（80-83），发 `treasure_type/param0/param1`；校验 `purchase_limit` |
| POST | `/wp13/rescue/resource-exchange` | body `{ qualityId, times }`：按 `rescue_resource_templates` 消耗/产出信物 |

所有接口事务内完成、单日唯一/幂等、并发锁保护；金币消耗必须走既有元宝/金币消费与账本规则（不得污染非元宝 `spendKind`）。

### 4.4 前端（`apps/client/src/ui/panels/wp13/Wp13RescueSection.tsx`）

- 增加「驰援商店」子区（按 shopid/quality 分组、信物余额、兑换按钮）、「信物兑换」4 档、「刷新 / 一键 / 重打」按钮与剩余次数、「每日嘉奖」档位展示。
- 顶部信物货币展示改用 `treasure_types` 80-83 名称图标（绿/蓝/紫/橙信物），替换目前 `TOKEN_LABEL` 自定文案（如不一致）。
- API 客户端 `wp13-api.ts` 增加对应 6~8 个方法。

---

## 五、验收标准（字面值反锚定）

1. `/wp13/rescue/state` 的 `dailyBonus`/`settings` 字面值：`settings = { refightFreeTimes: 2, refreshFreeTimes: 3, oneClickVipRequire: 6, goldRefight: 10, goldRefresh: 60, goldOneClick: 2000 }`；商店按当前期 `shopid`（29 组之一，严禁全量吐 3,114 件）返回，对 `shopid=3` 下 `id=50` 断言 `{ shopid:3, cost_treasure_type:80, cost:100, treasure_type:4, param1:10000 }`；`resourceExchange` 4 档 `{1,80,1,100},{2,81,2,150},{3,82,4,250},{4,83,20,300}`（均附 `// ref: js-origin device/rescue_*.json`）。
2. 每日嘉奖按 `rescue_daily_bonuss` 发信物：day1 → 绿色信物 4000、day2 → 蓝色信物 2000、day4 → 橙色信物 200（字面断言）；同一日第二次领取返回已领取。
3. 免费刷新 3 次后第 4 次扣 60 金币（写入消费/审计），金币不足返回 `INSUFFICIENT_RESOURCES`；免费重打 2 次后第 3 次扣 10 金币；VIP<6 一键扣 2000 金币，VIP≥6 免费。
4. 商店购买 `id=50`：需 100 绿色信物；余额不足返回 `INSUFFICIENT_RESOURCES`；发奖 10000 钱币；限购商品达上限后拒绝；并发双请求不超扣。
5. 资源兑换按相邻品质 `vaule` 比例校验（`quality=2` 为 `2/1=2` 倍、`quality=3` 为 `4/2=2` 倍、`quality=4` 为 `20/4=5` 倍，对齐 `RescueUI.cs:1174-1181`）。
6. `challengeRescueQuest` 奖励改为按表真值（`rescue_bonus_templates` / `rescue_daily_bonuss`），删除硬编码的 `400 + id * 100` 奖励预览与 `rescueTokenGain` 自定规则（或保留为过渡但必须标注 TODO 且不得进测试期望）。
7. 三包串行门禁 + 反锚定合规。

---

## 六、待拍板 / 风险

- `rescue_bonus_templates.level` 对应关系（关卡 level / 玩家等级段）与 `chance` 的抽取口径。
- `rescue_refresh_levelup_chances` 字段与 `cs_rescue_quest_buy(qualityid)` 的准确语义（读取 `RescueUI.cs` 对应方法原文核对）。
- `rescue_daily_bonuss.day` 的推进条件（当日第 N 关？连续天数？）需核对 `RescueUI` 或产品。
- `rescue_shop_items` 的 `shopid` 取值（实际为 1、3、6–32，缺 2/4/5）与当期期数映射、`advertisement` 字段展示语义。
- `rescue_user_armys` 是否需要接入阵列（旧版 `RescureFormationUI` 可能用于守军阵容）。

---

## 七、实施步骤与门禁

1. 先 `origin_query.py table rescue_refresh_levelup_chances --all-fields`、`Read` `RescueUI.cs` 的 `cs_rescue_*` 方法与 `OnGUI` 关键分支（单方法 40~150 行），补齐 §6 口径。
2. 先写 shared 公式 + 字面单测 → DB 迁移 → 服务端接口 → 前端面板。
3. 门禁：`packages/shared` / `apps/server` / `apps/client` 逐包 `typecheck` 与 `vitest run`（`--maxWorkers=16` 串行）；消费账本测试覆盖非元宝过滤规则。
