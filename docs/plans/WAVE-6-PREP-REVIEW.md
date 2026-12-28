# Wave 6 前置核查报告（6A / 6B 任务单实测复核）

- **核查对象**：主仓 `js-next` 工作区未提交的 `docs/plans/WAVE-6A-TASK-LIST.md`、`docs/plans/WAVE-6B-TASK-LIST.md`（2026-12-27 23:36 版；本分支以**基线拷贝**收录，未改一字）
- **核查基线**：`main` `f4847a7`；原版真源 `E:\google\workspace\js\js-origin`（551 张 device 表 + `source/` 反编译源码）
- **核查人**：DSH（阶段 6 前置补充，分支 `docs/wave-6-prep`）
- **结论**：6A/6B 引用的 **48 张带数字的配置表行数 0 偏差、65 个协议类文件全部存在、代码基线描述属实**，可开工；但有 **7 项需在开工前修订**，其中 **R1 / R4 / R7 为阻塞级**（过时、并行冲突、迁移号撞车）。

---

## 一、实测通过项

### 1.1 配置表行数（device 目录，逐表核对）

| 归属 | 表（实测行数） |
|---|---|
| 6A · 主线托管 | `campaigns` 858、`campaign_troops` 5210、`campaign_troop_drops` 5314 |
| 6A · 修为兑换 | `practice_exchanges` 51、`practice_exchange_golds` 10、`practice_exchange_rates` 10、`practice_money_exchanges` 460 |
| 6A · 武将互换 | `general_templates` 448 |
| 6A · 神格采矿 | `god_yields` 48、`god_bonuss` 5 |
| 6A · 橙魂兑换 | `orange_soul_exchanges` 2 |
| 6A · 圣阶抽卡 | `general_shengjie_bags` 110、`general_shengjie_lotterys` 1、`general_shengjie_lottery_costs` 5、`general_shengjie_sets` 4 |
| 6A · 将星 | `general_star_params` 1、`general_star_refresh_costs` 16、`general_star_challenge_costs` 4、`general_star_exp_ratios` 8 |
| 6A · 封神榜成就 | `god_list_chengjius` 216 |
| 6A · 纠偏 | `general_tests`、`card_rank_ups` 确实**不存在** |
| 6B · 镇妖塔 | `zhenyaota_bounss` 200、`zhenyaota_templates` 201 |
| 6B · 八卦塔 | `skytower_templates` 5、`skytower_settings` 1、`skytower_basic_drops` 90、`skytower_reward_chest_items` 432、`skytower_lottery_remove_costs` 10、`skytower_spirit_beasts` 50、`skytower_challenge_times_buys` 3 |
| 6B · 地阁 | `earthpavilion_rewards` 63、`earthpavilion_spirit_beasts` 5 |
| 6B · 镜湖神庙 | `lake_temple_bonuss` 1000、`lake_temple_condition_templates` 78、`lake_temple_condition_types` 6、`lake_temple_troop_categorys` 36、`lake_temple_army_specs` 13 |
| 6B · 地宫/洞天 | `graves` 23、`dongtians` 14、`grave_buy_prices` / `grave_chest_chances` / `grave_chest_costs` / `grave_superchest_costs` / `grave_event_bonuss` / `grave_event_chest_costs` 均存在 |
| 6B · 外传精英 | `anecdote_rewards` 10、`campaign_copys` 911、`campaign_copy_categorys` 118、`campaign_copy_troops` 1396、`campaign_copy_troop_armys` 10198 |
| 6B · 迷宫 | `trial_maze_infos` 46、`trial_maze_settings` 46、`trial_maze_schedules` 1、`maze_layout_templates` 1342、`maze_block_assets` 11、`maze_bg_assets` 32、`maze_template_block_settings` 262、`maze_object_settings` 96、`maze_resources` 133、`maze_resource_items` 632、`maze_worship_exchanges` 93、`maze_worship_infos` 8 |
| 6B · 天界征战 | `heavens` 2、`heaven_campaigns` 13、`heaven_drops` 8 |

### 1.2 协议类（65 个，文件全部存在）

`js-origin/source/pbdata/game/net/data/{CtoS,StoC}/<协议名>.cs` 全部命中，覆盖 6A 的 `CSCampaignAuto*_0x420..0x424`、`CSPracticeExchange*_0x35C/0x35D/0x3DF`、`CSGeneralSwitch_0x3A9`、`CSGod*_0x4B0..0x4B2`、`CSGodListChengJiuActive_0x81D`、`CSGeneralShengJie*_0x814..0x817`、`CSGeneralStar*_0x70A..0x70D/0x719`，以及 6B 的镇妖塔/八卦塔/地阁/镜湖/地宫/外传/迷宫全部协议。

### 1.3 代码基线（在 `f4847a7` 上实测）

| 6A/6B 的说法 | 实测 | 结论 |
|---|---|---|
| `routes/campaign.ts` 仅瞬时扫荡，无挂机队列 | 仅 `GET /campaign/stages`、`POST /campaign/challenge`、`POST /campaign/sweep` 三端点 | ✔ 属实 |
| `applyWp11ModeAction` 仅支持 `sealMonster` inspire/refresh 与 `bagua` buy_attempts | `WP11_MODE_ACTIONS = ['inspire','buy_attempts','refresh']`，分支与描述一致 | ✔ 属实 |
| `p7-pve-towers.ts` 已有 `lottery/remove` 与 `lottery/draw`（双轨提醒成立） | 两路由均存在 | ✔ 属实 |
| `resolveShengjieCard` 被写成「批量升阶」、`exchangeShengjieCard` 被写成「拆卡换灵力」 | `resolveShengjieCard` 为吞同名卡批量升阶；`exchangeShengjieCard` 用 `general_shengjie_sets.disassemble_num` 折算灵力 | ✔ 属实（缺口描述成立） |
| `p7-systems.ts` 已有地宫/洞天基础端点 | `/p7/dongtian-grave/state`、`/explore`、`/chest/claim`、`/dongtian/dispatch`、`/dongtian/claim` 均存在 | ✔ 属实 |

---

## 二、必须修订项（R1–R7）

> 本分支不改 6A/6B 正文（避免与 Antigravity 主仓编辑冲突），修订意见列于此；请 Antigravity 在主仓就地修订。

### R1（阻塞 · 过时）6A 的 D2 / `T6A-10` 已被 wave-r5 交付

- **位置**：6A L24、L29、L133
- **事实**：`feat/wave-r5-mall-release` 的 `cc1286b` 已交付「主角星灵科技改为 level 驱动并扣 `require_practice`」与 `army_stars` 760 行天赋表（23 files，+8213/-395；新增 SQLite `apps/server/drizzle/0026_wave_r5_main_hero_star_tech_level.sql` 与 PG `apps/server/drizzle-pg/0024_wave_r5_main_hero_star_tech_level.sql`）。6A L29「是否切换 760 行原版 `army_stars`」与 L133「改造 `main-hero-star-progression.ts` 与 `main-hero-talents.ts`」均已完成。
- **建议改文**：
  - L29 整条替换为：「**D2（Ch.13）已交付**：主角星宿修为扣费与 760 行 `army_stars` 由 `feat/wave-r5-mall-release`（`cc1286b`）交付；本波次只做验收复核，不重复开发。」
  - L133 改为：「`T6A-10`（复核项，不写新逻辑）：wave-r5 合入 `main` 后回归『修为产出（`T6A-2` 兑换）→ 星灵科技/天赋消耗』闭环与余额不足拒绝。」
  - `T6A-2` 开发要求追加一条：「修为货币与 `main-hero-star-progression.ts` 的 `require_practice` 共用同一余额与账本。」
  - 若 wave-r5 尚未合入 `main` 即启动 6A：`T6A-10` 保持「合入后复核」定位，不单独开发。
- **理由**：避免与 wave-r5 在同一文件、同一语义上重复开发，产生合并冲突或双份扣费逻辑。

### R2（措辞 · 自相矛盾）6A §二 标题与正文冲突

- **位置**：6A L24 与 L26
- **现文**：L24「开工前必须拍板的 2 项产品规则」；L26「若尚未定稿，严禁卡住 `T6A-1`~`T6A-8`，直接顺延至 Wave 6C」。
- **建议改文**：L24 →「## 二、产品规则（不阻塞主线；未定稿项顺延 Wave 6C）」；L26 保留。
- **理由**：标题「必须拍板」与正文「严禁卡住」语义相反，易被后续执行者误读为阻塞门。

### R3（命名 · 撞车）6B 批次名与任务编号撞名；`T6B-5` 混合两个玩法

- **位置**：6B L16、L19、L26、L90、L75
- **现文**：批次称 `6B-1` / `6B-2`，任务项为 `T6B-1`..`T6B-8`；「6B-2 批次」与 `T6B-2`（八卦塔）同形。
- **建议改文**：L16「第一批（Batch-A：既有副本原版协议深度补齐 · 5 项）」、L19「第二批（Batch-B：三大全新独立副本 · 3 项）」、L26 / L90 标题同步；分支名 `feat/wave-6b1-pve-depth` / `feat/wave-6b2-new-dungeons` 可保留。
- `T6B-5` 拆为 `T6B-5a`（地宫：3D 回放 + 12 协议）与 `T6B-5b`（洞天：加速 + 突发事件），验收标准分列。
- **理由**：同名导致评审/审计引用歧义；一项两玩法无法按单一验收门关闭。

### R4（阻塞 · 并行冲突）`CampaignPanel.tsx` 被 6A 与 6B 同时点名修改

- **位置**：6A L44（改 `CampaignPanel.tsx` / `StageBriefingDrawer.tsx` 加托管条）；6B L102（「在 `CampaignPanel.tsx`（仅增入口标签）或独立 `AnecdotePanel.tsx`」）；6B L137 禁改清单未含 `CampaignPanel.tsx`。
- **裁定建议**：`ui/panels/CampaignPanel.tsx` 与 `ui/panels/StageBriefingDrawer.tsx` 归 **6A 独占**；6B `T6B-6` 外传/精英入口只走独立 `apps/client/src/ui/panels/p7/AnecdotePanel.tsx`，由 `PveTowersPanel.tsx` 或 `ModalHost.tsx` 注册进入，**不改 `CampaignPanel.tsx`**。
- 6B L137 禁改清单追加：`ui/panels/CampaignPanel.tsx`、`ui/panels/StageBriefingDrawer.tsx`。
- **理由**：两波并行时同一前端文件双向改写必冲突；6B 文档自身已给出独立面板备选，取之即可。

### R5（措辞）`T6A-7` 的 `general_star_params` 描述易误读为 10 行

- **位置**：6A L115
- **现文**：「`general_star_params`（10 轮 `max_round=10`、免费复活 4 次、元宝复活 40）」
- **事实**：该表 1 行：`id=2, challenge_free_times=2, challenge_times=8, max_round=10, class_count=12, revive_free_times=4, revive_gold_cost=40`。
- **建议改文**：「`general_star_params`（1 行参数：`max_round=10, revive_free_times=4, revive_gold_cost=40, challenge_free_times=2, challenge_times=8, class_count=12`）」。

### R6（缺项）`T6B-8` 未列协议名，且原版无对应 CS*/SC* 类

- **位置**：6B L121–L131
- **事实**：`source/` 中仅检索到 heaven 的 db 结构（`_heaven`、`_heaven_campaign`、`_heaven_drop`、`_character_heaven`、`_character_heaven_troop`、`_character_heaven_troop_army` 及 `db_*`），未发现 `CS*Heaven*` 协议类。
- **建议改文**：`T6B-8`「原版真源」补一行：「协议：原版源码未检索到 `CS*Heaven*` 类，仅 `db_character_heaven*` 状态结构；本项 REST 路由为自研设计。」
- **理由**：避免执行者按「补协议」口径去翻不存在的协议类。

### R7（阻塞 · 迁移号撞车）6A / 6B 建议的迁移号已被 wave-r5 占用

- **位置**：6A L141（建议 `0026_wave_6a_growth.sql`）、6B L139（建议 `0027_wave_6b_pve.sql`）
- **事实**：`feat/wave-r5-mall-release` 已新增 SQLite `apps/server/drizzle/0026_wave_r5_main_hero_star_tech_level.sql`、PG `apps/server/drizzle-pg/0024_wave_r5_main_hero_star_tech_level.sql`。`main` 基线：SQLite 最新 `0025`，PG 最新 `0023`；wave-r5 合入后：SQLite 最新 `0026`，PG 最新 `0024`。
- **建议改文**：

  | 波次 | SQLite（`apps/server/drizzle/`） | PG（`apps/server/drizzle-pg/`） |
  |---|---|---|
  | 6A | `0027_wave_6a_growth.sql` | `0025_wave_6a_growth.sql` |
  | 6B | `0028_wave_6b_pve.sql` | `0026_wave_6b_pve.sql` |
  | 6C | `0029_wave_6c_guild_city.sql` | `0027_wave_6c_guild_city.sql` |

  并注明「先合入方占号，后合入方顺延；两目录分别续号，不共用序号」。

---

## 三、需在主仓补的链接（主仓 `ROADMAP.md` / `REMAINING-PARITY-AND-BACKLOG.md` 为脏文件，本分支不改）

建议由 Antigravity 在主仓补：

1. `docs/ROADMAP.md` 阶段 6 表新增一行：
   `| 6C | 巡查槽位/特训符/黑市、主城驱怪、军团任务/Boss/神树/抽奖、明月与赵云专属任务、condition_type 埋点 | 见 [WAVE-6C-TASK-LIST.md](./plans/WAVE-6C-TASK-LIST.md) | 待 6A/6B 收口后排期 |`
2. `docs/REMAINING-PARITY-AND-BACKLOG.md` 顶部新增：
   `- 阶段 6 前置核查与产品拍板：[WAVE-6-PREP-REVIEW.md](./plans/WAVE-6-PREP-REVIEW.md)、[WAVE-6-PRODUCT-DECISIONS.md](./plans/WAVE-6-PRODUCT-DECISIONS.md)`
3. `WAVE-6A-TASK-LIST.md` / `WAVE-6B-TASK-LIST.md` 按 R1–R7 就地修订。

---

## 四、复核命令（可重跑）

```powershell
$py = 'E:\google\workspace\js\.venv\Scripts\python.exe'
# 1) 表行数抽查（示例：6A 修为兑换 4 表）
& $py -c "import json;b=r'E:\google\workspace\js\js-origin\extracted\tables\device';print({n:len(json.load(open(b+'\\'+n+'.json',encoding='utf-8'))) for n in ['practice_exchanges','practice_exchange_golds','practice_exchange_rates','practice_money_exchanges']})"
# 2) 协议类文件存在性（示例）
Test-Path 'E:\google\workspace\js\js-origin\source\pbdata\game\net\data\CtoS\CSCampaignAutoStart_0x421.cs'
# 3) 6A 声称的 sweep 三端点
Select-String -Path apps/server/src/routes/campaign.ts -Pattern "app\.(get|post)\('/campaign"
# 4) wave-r5 迁移号占用
git -C E:\google\workspace\js\js-next ls-tree -r --name-only feat/wave-r5-mall-release -- apps/server/drizzle apps/server/drizzle-pg | Select-String "0026|0024"
```
