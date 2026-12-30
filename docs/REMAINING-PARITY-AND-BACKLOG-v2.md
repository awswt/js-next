# 《将神》剩余对齐差异与专属任务/数据解码补齐排期总账（v2）

- **基线日期**：2026-12-29
- **主仓库与基线提交**：`E:\google\workspace\js\js-next`，`main` HEAD `a1b9e2c12e6ad5ef4f2faff952944a330ba39bcc`（`merge(wave-6b): 合并 feat/wave-6b-pve-dungeons 至 main`）
- **波次合并现状（相对 v1 有更新）**：
  - 已合入 `main`：Wave R5 相关修复（含 `04b60e8` 等）、Wave 6A（合并提交 `01c5db9`）、Wave 6B（合并提交 `a1b9e2c`）。
  - **未合入 `main`**：Wave 6C 分支 `feat/wave-6c-guild-city`（worktree `E:\google\workspace\js\worktrees\wave-6c`，HEAD `adccaf6f220403c7b636fc6a8ddfb1d7abd9c544`）。
- **Wave 6C 审查状态**：2026-12-29 独立只读审查结论为 **BLOCKED（P0 = 2、P1 = 6、P2 = 10，共 18 项）**，否定了分支自带审计的 `PASS`。完整证据见 `E:\google\workspace\js\js-next\audit\bugs\2026-12-29-phase10-wave6c-bugfix-review-audit.md`（注：该报告目前在主仓为未跟踪文件，提交归档后方可通过仓库相对链接稳定访问）。
- **与 v1 的关系**：本文件是 [`REMAINING-PARITY-AND-BACKLOG.md`](./REMAINING-PARITY-AND-BACKLOG.md)（下称 v1）的专项增补与勘误，**不删除 v1、不替代 v1 的完整排期总账**。v1 中未被本文件提及的 33 项里其余阶段 7 远期项继续沿用 v1；凡 v1 与本文件冲突之处（特别是专属任务范围与 Ch.17 奖励映射），**以本文件经 ZigZag 解码和 C# 源码交叉验证的结论为准**。

---

## 〇、最高执行纪律：解码种子与代码补偿必须「同 PR 原子切换」

2026-12-29 已把 `js-origin` 的表 JSON / SQLite 修好为解码后的逻辑值，但当前 `js-next` 服务端和部分提取脚本里仍保留着针对**旧未解码值**写的补偿逻辑。后续实施本文件任何条目时必须遵守：

> **严禁「只换 seed 不改代码补偿」或「只删代码补偿不换 seed」。数据种子替换与补偿代码删除必须在同一个 PR 内原子完成，并用基于解码后原表的独立期望断言验收。**

实测会立即发生的两类事故：

1. **对 `general_quests` 只换已解码种子、不删旧补偿**：
   - `hero-systems.ts` 现在按 `(quest.condition1 ?? 1) * 2` 查 `general_quest_conditions`（`:1982`、`:3141`）。新种子 `general_quest_conditions.id` 已是连续的 `1..15`；仍乘 2 后会去查 `id = 16, 20, …, 30`，从第 8 个任务开始直接抛「任务条件配置缺失」。
   - `describeGeneralQuestCondition`（`packages/shared/src/formulas/wp9-hero-systems.ts:640`）现在对 `param1` 做了 `/ 2`。新种子 `param1` 已是 `3000 / 5000 / 7000`；再除 2 会错误变成要求缴纳 `1500 / 2500 / 3500` 橙魂。
2. **对迷宫只换已解码种子、不跑新版脚本判断**：旧版 `build-trial-maze.py` 硬编码 `_zz` 会把已解码坐标（如 `x = -4`）再解码一次变成 `2`，棋盘直接错乱（`main` 上的脚本已修好，但未合并分支 worktree 里仍是旧版，见 `D-07`）。

---

## 一、v1 条目更正与状态更新

| v1 位置 | v1 原表述 | 核查后的真实结论（证据） | 处理 |
| --- | --- | --- | --- |
| §二「数据修复 · Ch.17 至尊任务 `id=6` 奖励映射」 | 「映射孙尚香并支持重复转碎片」，已在 `wave-r5` 提交 | **映射依据是未解码值**：`premium_quests` 的 `id` 列是 ZigZag，raw `id = 6` 解码后是 **`id = 3`**（明月线第 3 步），其 `award_param` raw `422` 解码为 **`211` = 明月仙子**（`award_treasure` 缺省 = `0` = 将领），根本不是孙尚香。「孙尚香」是当年把未解码的 `422` 去撞 `army_templates#422`（兵种名孙尚香）得出的错误联想（兵种 `idarmy_template = 422` 恰好对应 `general_templates#3003` 孙尚香）。该硬编码现已存在于 `main` 的 `apps/server/src/services/hero-systems.ts:1504`（注释见 `:1497-1499`）。 | 作废「孙尚香 + 重复转碎片」目标，改由本文件 **`P-02`** 按真实「明月第 3 步送 211 明月仙子」重做。 |
| §四 Wave 6C「67 明月任务与赵云专属任务」 | 仅把高级招募的明月/赵云线当作 Wave 6C 专属任务全貌 | 范围漏项：原版除 `PremiumUI` 高级招募的 2 条线外，还有独立的 **`general_quests` 神将专属任务链（3 位神将各 5 步）+ 9 部「橙将幻境」副本**。同时 `WAVE-6C-TASK-LIST.md:113` 明确要求「若 `hero-systems.ts` 已实现则改为对齐缺口而非新建」，但 `hero-systems.ts` 已有 WP21 橙将/至尊任务链路，6C 仍新建了平行的 `services/wave6c-premium-quests.ts`、`routes/wave6c-premium-quests.ts` 与 `player_premium_quests` 状态。 | v1 该条拆分为本文件的「遗漏域 A（§三）」与「遗漏域 B（§四）」分别收口。 |
| §二 / §四 中 Wave 6A、6B 的排期状态 | 待开工 / 分支进行中 | 6A 已合入（`01c5db9`），6B 已合入（`a1b9e2c`）。因此 6A/6B 种子里的未解码数值问题属于**已合入 `main` 的线上种子修正与存量兼容**，不再是未开工的新建任务。 | 归入本文件 **§五（`D-02`～`D-04`）** 并按存量兼容处理。 |
| 真源口径「551 表 JSON 与 `_decoded_tables.pkl` 一致」 | 默认两边都是同一数值 | 自 2026-12-29 起，`js-origin` 的 JSON 与 `tables.sqlite` 是**已解码逻辑值**；`raw_assets/_decoded_tables.pkl` 仍是**未解码 varint 缓存**（551 张表在两边各自用同一 `DataFormat` 规则解码后仍 551/551 相等）。 | 下游脚本不得混用「pkl 读法」与「新 JSON 读法」的数值补偿。 |

---

## 二、本次已完成基线（2026-12-29 已落地，非待办）

以下工作已完成并实测通过，列出供下游实施时确认环境基线，**不要重复排期**：

1. **导出器修复与全量重导（`js-origin`）**：
   - `js-origin/scripts/07_decode_tables.py` 已改为从 `source/dbdata/**/db_*.cs` 的 `[ProtoMember DataFormat]` 注解按 protobuf tag 解析编码格式（覆盖 576 个类、3,564 个字段位，含嵌套子表），其中 `ZigZag` 字段位 1,048 个（全部为 `int`/`long`），`TwosComplement` 1,818 个（`uint`/`ulong`），`FixedSize` 99 个（`float`），`Default` 599 个（`bool`/`string`/`List`）。与 `all_fields.json` 的 tag 集合和字段名强一致，错配即拒绝导出。
   - 已重导 `extracted/tables/device/*.json`（551 张、209,428 行）、`extracted/tables/apk/*.json`（551 张、175,988 行）与 `extracted/tables/tables.sqlite`（双版本 + `records_fts`），更新 `_meta/tables_report.json`。
   - 新增 `_meta/table_schema/field_data_formats.json`（字段格式映射）与 `extracted/tables/manifest.json`（`zigzagDecoded: true`），补充 `extracted/tables/README.md`，同步 `README.md` / `NAVIGATION.md` / `docs/ARCHITECTURE.md` 说明。
2. **导出正确性硬校验**（结果存档于备份目录 `verification_report.json`）：
   - 直接从原始 `.bytes` 逐字段独立往返校验：两版本共 **3,261,439 个字段**（含 **649,272 个 ZigZag 值**）重新编码后与原 wire varint **100% 相等，0 失败**；非 ZigZag 字段相对旧备份 **0 变化**；int32/uint32 值域 **0 越界**。
   - SQLite 全量 **385,416 行**与 JSON **0 不一致**，FTS 行数 `209,428` 与 device 行数一致；APK 与 device 差异表数仍为 **67**；`vs_raw_pkl`（两边同规则解码后比）为 **551 全等 / 0 差异**；连续两次运行 1,102 个 JSON 字节哈希 100% 一致（幂等）。
3. **旧产物备份**：重导前的未解码 JSON、`tables.sqlite`、报告共 220.04 MB 完整保存在 `E:\google\workspace\js\temp\tables-raw-backup-20261229`，内含全量验收与下游对照 `verification_report.json`。
4. **迷宫脚本防二次解码**：`js-next/scripts/extract/build-trial-maze.py` 已改为按源目录上级 `manifest.json` 判断是否跳过 `_zz`，在「旧 raw 输入」和「新解码输入」两种情况下产物均与 `main` 已提交的 `data/tables/seed/trial-maze.json` **字节级一致**（SHA-256 `5b48a821d05cc0912a02f6908a47645916a7c3ef11fd64815f9b5f333ce91f93`）。该脚本修改当前在 `main` 工作区**未提交**（`git status` 显示 `M scripts/extract/build-trial-maze.py`），后续 commit 时请一并提交，不要丢弃。

---

## 三、遗漏域 A：神将专属任务链（`general_quests`）与专属「橙将幻境」

这是 v1 完全未列出的独立武将专属任务体系，也是玩家在主界面通过神将招募图标进入的「神将专属任务」。

### 3.1 原版真源与精确规则（全部为解码后数值）

#### A. 三位神将、三条各 5 步的专属任务链

原表 `general_quests` 共 15 行（`id = 1..15`），`general_templates` 中 `special_quest > 0`（且 `active`）的武将**有且仅有以下 3 位**（`GeneralQuestUI.cs:109` 以 `active && special_quest > 0` 筛选专属页武将）：

| 目标神将（模板 `idgeneral`） | 第 1 步前置（`condition_type=2` 拥有武将） | 第 2～4 步专属幻境（`condition_type=3` 战役 ID） | 第 5 步（`final: true`） | 终奖（`general_quest_rewards`） | 前 4 步过程奖励 |
| --- | --- | --- | --- | --- | --- |
| **212 关圣帝君**（`color=5`） | 模板 **67 关羽**（`hero_gen_67`） | 《千里走单骑》`258` → 《青龙偃月斩》`259` → 《大义春秋》`260` | 缴纳 **3000 橙魂**（`param0=40, param1=3000`） | `param0 = 212`（`treasure_type` 缺省 = 0 = 将领）→ 直接获得 **212 关圣帝君** | `treasure_type=18`（声望）× 1000 / 2000 / 2000 / 2000 |
| **247 二郎真君**（`color=5`） | 模板 **15 杨戬**（`hero_gen_15`） | 《二郎神传·逆天》`343` → 《二郎神传·绝情》`344` → 《二郎神传·救赎》`345` | 缴纳 **5000 橙魂** | `param0 = 247` → 直接获得 **247 二郎真君** | `treasure_type=8`（经验值）× 200000（每步） |
| **1220 斗姆元君**（`color=5`） | 模板 **277 金灵圣母**（`hero_gen_277`） | 《斗姆元君·七曜星君》`723` → 《斗姆元君·诸天星宿》`725` → 《斗姆元君·亿万星辰之力》`726`（任务 `name` 省略了「斗姆元君·」前缀） | 缴纳 **7000 橙魂** | `param0 = 1220` → 直接获得 **1220 斗姆元君** | `treasure_type=4`（钱币）× 500000（每步） |

关联与防坑要点：

- **外键直接相等（已解码）**：`general_quests.condition1`（值 `1..15`）直接等于 `general_quest_conditions.id`（`1..15`）；`general_quests.condition2`/`condition3` 当前全为 `0`（`GeneralQuestUI.cs:26-28` 同时读取 `cond1/cond2/cond3` 三槽，NULL 时按 `check_quest_condition` 直接返回 `true`，见 `:247-252`）。`general_quest_conditions.condition_type`（`1/2/3`）与 `general_quest_condition_types.id`（解码后也是 `1/2/3`：`1 缴纳`、`2 拥有武将`、`3 通关进度`）**直接相等**。
- **武将模板 ID 映射 js-next `hero_gen_*`**：`data/tables/seed/heroes.json` 中 `hero_gen_67`（关羽）、`hero_gen_15`（杨戬）、`hero_gen_277`（金灵圣母）、`hero_gen_22`（明月）、`hero_gen_69`（赵云）、`hero_gen_211`（明月仙子）、`hero_gen_234`（赵子龙）、`hero_gen_212`（关圣帝君）、`hero_gen_247`（二郎真君）、`hero_gen_1220`（斗姆元君）**全部存在**。
- **品质字段口径陷阱**：67/15/277 在原表 `color = 4`、任务中文名写「招募紫将 XX」，但在 js-next 的 `heroes.json` 里这三条的 `quality` 字段是 **`GOLD`**（而 `hero_gen_22` 明月是 `PURPLE`，`212/247/1220` 是 `RED`）。实施前置拥有判定时**必须按模板 ID（`param0`）精确匹配**，绝不可按 `quality` 或原表 `color` 字符串过滤，否则会误判不满足。
- **链内前置 `prereq`**：`general_quests` 第 2～5 步 `prereq` 分别为前一步任务 `id`（1→2→3→4→5 等）；原版 `GeneralQuestUI.cs:31` 以 `Global.character_.gen_quests.Contains(temp.prereq)` 判断前置已完成。

#### B. 原版 `GeneralQuestUI.cs` 三类条件精确判定（`GeneralQuestUI.cs:247-298`）

| `condition_type` | 类型名 | 原版判定代码逻辑 | 说明 |
| --- | --- | --- | --- |
| `1`（缴纳） | `缴纳` | `param0` 对应角色货币/魂资源余额 `>= param1`：`4` → `money`（钱币）、`38` → `generalsoul_blue`（蓝魂）、`39` → `generalsoul_purple`（紫魂）、`40` → `generalsoul_orange`（橙魂）、`41` → `generalsoul_red`（红魂）；其它值返回 `false` | 客户端仅做按钮可点预判，实际扣费由服务端在 `0x17f` 处理时原子扣除 |
| `2`（拥有武将） | `拥有武将` | `form_generals_.ContainsKey(param0)` 或 `GeneralsOutSquad` 中存在 `item.id == param0`（`:278-288`） | 按 `param0` 模板 ID 判定；空条件对象返回 `true` |
| `3`（通关进度） | `通关进度` | 调用 `check_camp(param0, param1)`（`:291`）→ **`check_camp` 本体（`:221-238`）**：取战役 `idcamp = param0`，遍历 `campaign.troops_` 的所有 `troop`，要求每个 `troop` 满足 **`(value.data_.star_level & 2) != 0`**（第 2 星徽章位已点亮），全部满足才返回 `true`；`campaign == null` 返回 `false`；参数 `idtroop` 在函数体内未被使用 | **注意**：原版「所有挑战徽章」精确含义是「该战役下每个 troop 节点的 `star_level` 位掩码都含位 `2`」，不是「单场胜利」，也不要求 `1`/`4` 位（第 1、3 星）全部点亮 |

#### C. 9 部专属「橙将幻境」战役（`campaign_type = 13`）

- `campaign_types` 中 `id = 13` 的类型名与描述均为 **`橙将幻境`**（`fairy = true`）。
- `campaigns` 全表 858 行中 `idcampaign_type = 13` **恰好 9 部**（`troop_count` 为本次解码后的真实节点数）：

| 归属 | 战役 `id` | 战役名 | 真实 `troop_count`（节点数） |
| --- | --- | --- | --- |
| 关圣帝君（212） | 258 / 259 / 260 | 千里走单骑 / 青龙偃月斩 / 大义春秋 | 6 / 6 / 5 |
| 二郎真君（247） | 343 / 344 / 345 | 二郎神传·逆天 / 二郎神传·绝情 / 二郎神传·救赎 | 5 / 3 / 4 |
| 斗姆元君（1220） | 723 / 725 / 726 | 斗姆元君·七曜星君 / 斗姆元君·诸天星宿 / 斗姆元君·亿万星辰之力 | 8 / 6 / 3 |
| **合计** | **9 部** | — | **46 个 troop 节点** |

> 注：此前在未解码 JSON 上看到的 `troop_count` 12/12/10/… 是翻倍原值；上表 `6/6/5、5/3/4、8/6/3` 才是原版真实值。

#### D. 节点徽章、战役宝箱与跨链解锁机制

- **节点 3 星徽章与奖励**：`FairyBonusUI.cs:139-173` 按 `star_level` 位（`i = 0,1,2`）展示单节点（`m_troop`）各星徽章，奖励取自 `m_troop.bonuses` 中 `bonuse.star_level == i` 项；已达成位存于 `m_troop.data_.star_level` 位掩码。
- **战役顶部 3 档宝箱**：`FairyUI.cs:94-108` 循环 `num = 2,1,0`：若 `campaign.data_.star_level` 已含位 `(1 << num)` 显示已领取；若 `campaign.star_level` 未达成位 `(1 << num)` 点击弹出提示（文案 ID `323 + num`、格式文案 `326`）；若达成且未领，则发送 `CSFairyChest_0x40B(idcampaign, star_level = num)`（客户端 `Send(1035, ...)`，`FairyUI.cs:179-186`），回包置位 `campaign.data_.star_level |= (byte)(1 << star_level)` 并下发 `sCFairyChest_0x40B.bonuses` 展示奖励（`:189-206`）。
- **神将链开放与跨链解锁（`quest_gens`）**：
  - 登录包 `SCPlayerInfo.gens_finished` / `gens_notfinished` 填充客户端 `quest_gens` 字典（key 为神将模板 ID `212/247/1220`）。
  - 服务端新增下发任务链时推送 `SCGeneralQuestStart_0x17e`：`RootUI.cs:2637` 处理为 `quest_gens[id] = false`（开放但尚未完成）。
  - 客户端点击完成发送 `CSGeneralQuestFinish_0x17f`（端口 `383`，`GeneralQuestUI.cs:300-304`）；回包 `SCGeneralQuestFinish_0x17f` 含 `endgen`、`goldcost`、`cost`、`rewards` 等字段；处理 `endgen` 时客户端写入 `quest_gens[endgen] = true` 并把该链标记完成、解锁下一位神将。
  - `GeneralQuestUI` 仅对 `quest_gens.ContainsKey(212 / 247 / 1220)` 的神将显示入口（`GeneralQuestUI.cs:110` 等处）。
  - 主界面相关按钮 `ui_buttons`：`56 mg_guanyu`、`66 mg_yangjian`、`84 mg_doumuyuanjun`（另外 `73 premium_zhaozilong` 是高级招募赵子龙/赵云活动入口，属 §四范畴）。

### 3.2 当前代码现状与差距

| 环节 | 当前代码位置与行为 | 与原版差距 / 后果 |
| --- | --- | --- |
| 表加载与 15 行视图 | `main` `hero-systems.ts:1962-1983` 遍历 `data.tables.general_quests`（15 行），`:1982` 用 `conditionById.get((quest.condition1 ?? 1) * 2)`；`describeGeneralQuestCondition`（`packages/shared/src/formulas/wp9-hero-systems.ts:632-656`）对 `type=1` 用 `param1 / 2`，`type=2` 直接用 `param0`（未除 2） | 数据源 `wp9-hero-systems.json` 来自未解码的 pkl（见 `D-01`），前置武将模板错；换用已解码 JSON 后不删 `*2` 和 `/2` 会立即报错或数值减半 |
| 第 1 步前置拥有判定 | `hero-systems.ts:3253-3260` 按 `conditionInfo.param0` 拼 `hero_gen_{param0}` 查 `repos.heroes.findByPlayerAndTemplate` | 现查模板 **134（雷铜）/ 30（张桂芳）/ 554（不存在模板）**；玩家拥有真关羽 67 / 杨戬 15 反而不认，**斗姆元君链因 `hero_gen_554` 不存在而从第 1 步永久死锁**（后续 `prereq` 全卡） |
| 第 2～4 步幻境徽章判定 | `hero-systems.ts:3167-3225` 在任务接口内执行 `action === 'challenge'`：扣 10 体力 → `resolveHeroBattleStage(data, 'general_quest', String(quest.id))`（查不到则走 `fallbackTemplateId = hero_gen_{param0}` 随机守卫 fallback）→ 模拟一场战斗胜利后直接把 `progress` 写为 `requiredProgress`（硬编码为 `1`） | 完全没有接真实幻境副本和 `star_level & 2` 徽章；`hero_battle_stages` 里仅有的 6 行 `general_quest` 配置（`refId` `2,3,4,7,8,9`）使用的是未解码假战役 ID `516/518/520/686/688/690`（`stageKey` 如 `campaign:516:3`），斗姆对应的 `refId` `12/13/14` 完全未配 |
| 橙将幻境副本玩法入口 | `wp11-pve.json` 虽含 858 行 `campaigns`（含 9 部 `idcampaign_type=13`），但 `services/wp11-pve.ts:118-130` 只开放 7 种模式（`dummy`、`zhenyaota`、`trials`、`bagua`、`earthPavilion`、`sealMonster`、`lakeTemple`）；全工程非测试代码中的 `fairy` 全部是灵兽 `fairyId` | **玩家无法正常进入这 9 部专属幻境去推节点拿徽章**；无 `FairySelectUI`/`FairyUI`/`FairyBonusUI` 对应界面，无战役宝箱领取 |
| 跨链解锁 `quest_gens` | `hero-systems.ts:3143-3149` 仅按 `quest.prereq` 查 `repos.wp9.claims` 单链内前序是否已领；3 条链第 1 步 `prereq = 0` 全部同时开放 | 无 `quest_gens` 状态、无 `SCGeneralQuestStart` 开放语义、无完成终步 `endgen` 解锁下一位神将机制（HTTP 化本身符合本项目架构，不要求照搬 protobuf 协议号，但状态机要一致） |
| 链标题展示 | `hero-systems.ts:1516-1560` `WP21_ORANGE_QUEST_CHAINS` 把 212/247 的 `generalName` 写为 `'关羽'`/`'杨戬'`，混有第 4 条 `zhaozilong`（234，`source: 'premium_quests'`） | 212 的真名是「关圣帝君」、247 的真名是「二郎真君」，显示成前置紫将名容易误导玩家以为终奖是关羽/杨戬；同时混入 234 高级招募线导致两种体系混杂 |
| 6C 与上述代码的关系 | `git diff main feat/wave-6c-guild-city` 显示 6C **未修改 `hero-systems.ts`**，只在 `routes/heroes-growth.ts` 追加了 18 行并新增独立 `wave6c-premium-quests` 服务与路由 | 3 条神将链的问题全部留在 `main` 既有代码里，6C 没有去补，反而在同一面板（`Wp9HeroGrowthSections.tsx` 的 `Wp9OrangeQuestSection`）加了另一套入口 |

### 3.3 Backlog 任务卡（遗漏域 A）

#### `Q-01` · 修正 3 条神将专属任务链的条件解析与前置武将（P0 · 可与 6C 修复同批或先行修 `main`）

- **依赖**：与 `D-01`（`wp9-hero-systems` 相关种子解码重生成）**同 PR 原子完成**。
- **最小实现要求**：
  1. 重生成 `wp9-hero-systems.json` 中的 `general_quests` / `general_quest_conditions` / `general_quest_condition_types` / `general_quest_rewards`（来源改为已解码 `device/*.json` 或经共享 DataFormat 解码的表数据），清理 `hero_battle_stages` 中 6 行假 ID 的 `general_quest` 条目（`campaign:516:*` 等；其替代由 `Q-02` 真实幻境取代）。
  2. 删除 `hero-systems.ts:1982` 和 `:3141` 的 `(condition1 ?? 1) * 2`，改为 `row.id === quest.condition1`（并为 `condition2`/`condition3` 非 0 时预留同样直接查表的能力，判定逻辑对齐 `check_quest_condition` 的多条件全满足语义）。
  3. 修改 `wp9-hero-systems.ts:632-656` `describeGeneralQuestCondition`：`type=1` 的 `requiredProgress` 直接使用 `condition.param1`（**去掉 `/2`**），并按 `param0`（4 钱币、38 蓝魂、39 紫魂、40 橙魂、41 红魂）声明需要的货币/魂资源类型，不再写死「橙魂」；`type=3` 的文本直接读 `general_quest_condition_types`（`id` 与 `condition_type` 直接相等）或按战役名展示（如「获得幻境《千里走单骑》所有挑战徽章」）。
  4. `hero-systems.ts:3253-3260` 前置拥有判定按 `param0`（67/15/277）映射 `hero_gen_${canonicalizeHeroGid(param0)}` 查库，**禁止按 `quality` 过滤**；缴纳扣费按 `param0` 对应的钱币/蓝魂/紫魂/橙魂/红魂真实扣除（事务内原子扣，校验与发奖同一事务，重复领取由 claim 主键/唯一约束拦截）。
  5. 修正 `WP21_ORANGE_QUEST_CHAINS` 的展示名：212 →「关圣帝君」、247 →「二郎真君」、1220 →「斗姆元君」，并把 `zhaozilong`（234，`premium_quests`）从神将链数组中拆离到高级招募线模型（见 `P-02`），避免 UI 把 4 条混成同一类。
- **验收标准**：
  - 拥有 `hero_gen_67` 关羽可完成 `general_quests` 任务 1（原表任务名「招募紫将关羽」），仅拥有 `hero_gen_134` 雷铜不可通过；拥有 `hero_gen_15` 可通过任务 6；拥有 `hero_gen_277` 金灵圣母可通过任务 11。
  - 橙魂缴纳任务 5/10/15 分别要求并扣除 **3000 / 5000 / 7000** 橙魂，余额少 1 点拒绝且不扣费。
  - 终步奖励领取后玩家实际获得 `hero_gen_212` 关圣帝君 / `hero_gen_247` 二郎真君 / `hero_gen_1220` 斗姆元君（当前 `hero-systems.ts:3296-3303` 已按 `reward.param0` 调 `unlockGeneralTemplate`，在正确传入 `param0` 后即可保留）。
  - 测试断言直接写死解码后原表真值与对应 `C#` 行号注释，**禁止**通过测试 helper 从被测函数反向计算期望值，禁止直接 SQL 插入任务 claim 伪造前置（反锚定规则 `docs/AGENTS.md` §5.7）。

#### `Q-02` · 开放 9 部「橙将幻境」副本玩法与真实徽章进度（P1 · 建议 Wave 6C 收口后专项落地）

- **前置依赖**：`Q-01` 的条件读取契约；建议先确定幻境模块归属（扩展 `wp11-pve` 新增独立 `fairy` 模式族，或新建独立 `orange-fairy` 副本服务），不要把幻境塞进现有 7 种塔的 switch 里硬改。
- **原版依据**：`campaign_types.id = 13`（`橙将幻境`）；9 部战役 `258/259/260/343/344/345/723/725/726`（共 46 个 troop 节点）；`GeneralQuestUI.cs:221-238` `check_camp` 的 `(troop.data_.star_level & 2) != 0` 规则；`FairyBonusUI.cs:139-173` 单节点星级徽章与奖励；`campaign_troops`（解码后：`level`、`limit`、`limit_max`、`click_mode` 等均为真实值，例如 `limit` 非空值统一为 `-1` 不限次）及 `campaign_troop_armys`（`id` 已解码为真实值）提供敌方阵容与关卡参数。
- **最小实现要求**：
  1. 数据层：为这 9 部战役生成专用 seed（或从已解码源提取 `campaigns` + `campaign_troops` + `campaign_troop_armys` 子集），包含 46 个节点的真实敌方阵容、等级、星级与节点奖励；不再使用 `hero_battle_stages` 里 `campaign:516` 一类假 ID 配置。
  2. 玩法层：开放 9 部幻境地图列表与节点战斗（接入 `simulateBattle` 与真实布阵上下文），为每个玩家持久化每个战役 `troop` 的 `star_level` 位掩码与战役汇总星数，重复通关按原版规则更新星级位（至少保证 `star_level` 位掩码可正确推进且幂等）。46 个节点的难度与奖励以解码后 `campaign_troops` / `campaign_troop_*` 表为准。
  3. 任务联动：`general_quests` `id = 2,3,4,7,8,9,12,13,14`（`condition_type = 3`）的进度**直接由对应 `campaignId`（`condition.param0`）下全部 troop 的 `(star_level & 2) !== 0` 完成比例/布尔结果计算**（对齐 `check_camp`）；未达成全部 `star_level & 2` 时 `claim` 返回前置未完成错误。
  4. 清理伪路径：移除或停用 `hero-systems.ts:3167-3225` 任务面板内打一场假关卡就把 `progress` 拉满的 `challenge` 分支；任务面板点击「前往」改为跳转到对应橙将幻境战役界面（客户端路由/Modal 深链）。
- **验收标准**：9 部战役共 46 个节点全部可进入战斗并结算；测试覆盖「只把某战役部分节点 `star_level` 置为 `2` 时任务不可领」与「全部节点 `star_level` 置为 `2`（或含 `2` 的位掩码）时任务变为可领，领取发对过程奖励（声望 2000 / 经验 20 万 / 钱币 50 万）且解锁下一步 `prereq`」。

#### `Q-03` · 实现 `quest_gens` 神将链开放状态与 `endgen` 跨链解锁（P1 · 含待拍板输入）

- **原版依据**：登录包 `gens_finished` / `gens_notfinished` 与客户端 `quest_gens`；`SCGeneralQuestStart_0x17e` 下发新开放链（`RootUI.cs:2637`）；`CSGeneralQuestFinish_0x17f` 回包 `endgen` 解锁新链；UI 按 `quest_gens.ContainsKey` 显隐入口（`GeneralQuestUI.cs:110` 等）。
- **当前缺口**：`main` 无任何跨链开放表/字段，3 条链第 1 步全部同时开放；主界面按钮 56/66/84 无 `quest_gens` 过滤（核对 `MainUI` 对应按钮显隐逻辑后实现）。
- **待拍板 / 未知边界（必须遵守证据纪律，不得编造）**：
  - 静态表与客户端 DLL 里**没有**写明「初始默认开放哪一位神将」以及「完成某条链后 `endgen` 具体等于哪个神将 ID（例如 212 → 247 还是其它顺序）」——这两者在原包由服务端下发值（`gens_notfinished`、`SCGeneralQuestStart`、`SCGeneralQuestFinish.endgen`）决定。
  - **执行要求**：先检索仓库内是否存有 `SCPlayerInfo` 登录包抓包样本或 `SCGeneralQuestFinish_0x17f` 实测样本；若无样本，由产品拍板「初始开放集合」和「链解锁顺序（或全部同时开放）」，以显式配置表/常量写入文档与种子，并在注释里标明「产品拍板默认」，禁止未经声明直接假定顺序。
- **最小实现要求**：持久化玩家每条神将链状态（未开放 / 已开放未完成 / 已完成），与已完成任务 `claims` 一致；非 premium 的 `general_quest` 领奖接口在链未开放时拒绝；领取 `final: true` 终步（任务 5/10/15）时按配置返回 `endgen`（下一位神将 ID 或 `0` 表示无后续）并将下一条链置为已开放；前端任务面板与主界面 `mg_guanyu` / `mg_yangjian` / `mg_doumuyuanjun` 入口按该状态显隐。
- **验收标准**：链未开放时请求任务列表不可见（或明确置灰且不可领）、直接调 API 领取返回权限/前置拒绝；完成一条链终步后下一链自动开放且终奖神将已发放；重复领取终步幂等（第二次返回已领取，不重复发神将、不重复触发解锁）。

#### `Q-04` · 「幻境（Fairy）」统一入口框架与战役宝箱领取（P2 · 建议分层排期）

- **原版依据**：`FairySelectUI.cs:8-14` 枚举 4 个页签——外传幻境（`enumFairyType_Anecdote`）、武将/橙将幻境（`enumFairyType_General`）、节日幻境（`enumFairyType_Festival`）、活动幻境（`enumFairyType_Event`）；对应 `campaign_types` 的 `12`（外传幻境，`fairy: true`）、`13`（橙将幻境）、`14`（节日幻境，`fairy: true`）、`22`（活动幻境，`fairy: true`）。按 `wp11-pve.json` 中 `campaigns.idcampaign_type` 统计，这 4 类的战役数量分别为 **37 / 9 / 63 / 1** 部。宝箱机制见 `FairyUI.cs:94-108, 179-206`（3 个宝箱位、星数/进度位掩码、已领位掩码 `campaign.data_.star_level`）。
- **建议分层（供产品拍板）**：
  - **推荐最小闭环（本批建议范围）**：先落地 `FairySelectUI` 风格的幻境选择界面框架 + **「橙将幻境（13）」页签**（9 部，与 `Q-02` 同一入口），承载神将任务的「前往」跳转与战役进度/宝箱展示。
  - **后续扩展（需单独评估，不建议本批一次全开）**：外传幻境（12，37 部）、节日幻境（14，63 部）、活动幻境（22，1 部）。原因：节日幻境与历史节日活动时间强绑定（`campaign_festivals` / 活动窗口），一次性无窗口限制全开会破坏活动节奏；外传幻境可结合 `Q-02` 副本框架作为第二批。
- **战役宝箱的诚实边界**：原版宝箱奖励 `bonuses` 由服务端在 `SCFairyChest_0x40B` 回包下发（`FairyUI.cs:197-206`），客户端 `FairyUI.cs` 只负责判定领取状态、提示文案和发送请求，未在客户端直接给出每档宝箱奖励的物品表 ID 列表。**因此实施前必须先找到服务端奖励配置来源或由产品给出宝箱奖励表，严禁自行编造每档宝箱掉落。**
- **最小实现要求（先决条件满足后）**：按账号/角色记录 `campaign` 已领宝箱位掩码（对应 `campaign.data_.star_level`），3 个宝箱按 `num = 0,1,2` 与达成条件位 `1 << num` 校验（未达成返回未达成提示、已领取返回幂等拒绝）；发奖与置位同事务。UI 有 3 个宝箱槽位与未达成/可领/已领三态。

---

## 四、遗漏域 B：高级招募专属任务线（明月 / 赵云）与配套奖池

这部分对应 `PremiumUI` 中的「明月」与「赵云/赵子龙」活动任务。原版在此体系下**确实只有这 2 位武将**，不存在第 3 位同表武将被漏掉；当前问题是 `main` 和 6C 各做了一遍且都做错了。

### 4.1 解码后的原版配置真值

#### A. `premium_general_quests`（2 行，全部字段均为 ZigZag，现已解码）

| 解码后 `idgeneral_template` | 武将名（`general_templates` 真名） | `quest_startid`（起点表 key） | `quest_maxstep`（最大步计数） | 客户端对应变量与完成判断 |
| --- | --- | --- | --- | --- |
| **22** | **明月**（`color=3`） | **1** | **3** | `Global.character_.quest22`；`quest22 == 3` 完成（`PremiumUI.cs:4935`） |
| **69** | **赵云**（`color=4`） | **4** | **5** | `Global.character_.quest69`；`quest69 >= 5` 完成（`PremiumUI.cs:3128`、`:6008`、`:7765`） |

#### B. `premium_quests`（`premium_quest` 表，9 行，解码后 `id` 为连续 `1..9`）

以下为按 `db_premium_quest.cs` 的 `DataFormat` 精确解码后的值（`need_treasure`、`award_treasure` 是 TwosComplement 不除 2；`id`、`need_amount`、`award_param`、`award_amount`、`desc`、`friendship`、`gold_cost` 是 ZigZag 已还原；JSON 中缺省整数代表 `0`）：

| 解码 `id` | `need_treasure` × `need_amount` | `gold_cost`（元宝付费档，解码后） | `award_treasure` / `award_param` / `award_amount` | 归属与 `texts.json` 中文描述（`desc` 解码后） |
| --- | --- | --- | --- | --- |
| **1** | `4` × `100000`（钱币 10 万） | **50** | `18`（声望）× `500` | **明月 1**：`20625`「为明月购买一套新衣服。」（`friendship` 解码为 30） |
| **2** | `10` × `200`（强化石 200） | **100** | `8`（经验值）× `150000` | **明月 2**：`20626`「为明月打造全新的法器。」（`friendship` 20） |
| **3** | `39` × `6000`（紫魂 6000） | **1600** | **`award_treasure` 缺省 = `0`（武将），`award_param = 211`，`award_amount = 1`** → **送 211 明月仙子** | **明月 3**：`20627`「为明月修炼强大法术提供素材。」（`friendship` 10） |
| **4** | `255` × `70`（**无道具消耗哨兵**；数量参数 70，文案为 70 级） | **500** | `18`（声望）× `1000` | **赵云段**：`20855`「升级至#c=0000FF70级」（等级目标 70） |
| **5** | `need_treasure` 缺省 = `0` × `69`（`0` 在 `treasure_types` 是 `general` 将领类型，`69` 为模板 ID） | **500** | `18`（声望）× `1000` | **赵云段**：`20856`「招募#c=CC66FF赵云」（目标武将模板 69 赵云） |
| **6** | `10` × `3000`（强化石 3000） | **1000** | `18`（声望）× `5000` | **赵云段**：`20857`「交纳#c=FF00003000强化石」 |
| **7** | `40` × `2000`（橙魂 2000） | **2000** | **`award_treasure = 255`**（空哨兵，见下方规则）、`award_param`/`award_amount` 缺省 | **赵云段**：`20858`「交纳#c=FF80002000橙魂」（无额外道具奖励） |
| **8** | `255` × `70`（无道具消耗哨兵，参数 70） | 缺省（0） | **`award_treasure` 缺省 = `0`（武将），`award_param = 234`，`award_amount = 1`** → **送 234 赵子龙** | 赵云段核心大奖（`desc` 缺省） |
| **9** | `254` × `7`（特殊进度型计数，`need_amount = 7`） | 缺省（0） | `36`（法宝）× `award_param = 31`、`award_amount = 1` → **送 31 号法宝 1 件** | 赵云段后续档（`desc` 缺省） |

#### C. `premium_quest_new`（`premium_quest_news.json`）与免费/紫将表的区别（严禁混表）

1. **`premium_quest_news.json` 的真实身份是 `premium_quest_new` 表**（`DBProtoLoader.cs` 遍历 `_dts.premium_quest_news` 注册到运行时键 `"premium_quest_new"`），是**新版赵云任务步骤表**，不是新闻公告：
   - 共 **6 行**，解码后 `id` 为 **`4, 5, 6, 7, 8, 9`**（raw `id` 为 `8,10,12,14,16,18`），`need_*`、`award_*`、`gold_cost` 与 `premium_quest` 的 `id = 4..9` 行基本一致，**唯一差异在 `id = 6` 这一行**：`premium_quest` 的 `id=6` 奖励 `18`（声望）×5000，而 `premium_quest_new` 的 `id=6` 奖励 **`30`（铭石）× 5000**（`award_treasure=30` 是 TwosComplement 不除 2）。`desc` 文本两表一致。
   - 使用时机：当 `Global.isNewNewbieActivity` 为 `true` 时，赵云线查询 `premium_quest_new`（`PremiumUI.cs:2170, 3562, 8541`），否则查询 `premium_quest`（`:2175, 3562` 分支），key 为 `quest69 + quest_startid`（`quest69` 从 0 起，`quest_startid = 4`）。
2. **另外两张容易混淆的表**：
   - `purple_free_gens`（3 行）：免费紫将领取表（`main` 已挂 `/general-quests/purple-free-gen/claim`，`hero-systems.ts` 对应函数），**不是** `premium_purple_gens`。
   - `premium_purple_gens`（3 行）：`PremiumUI` 紫将将魂奖池（协议 `CSPremiumGen_0x338` 族），见 `P-05`。
3. **协议族**（`T6C-8` 列出的协议号正确，均为 `PremiumUI.cs` 内）：明月 `CSMingyueQuest_0x365`（`Send(869)`）/ `CSMingyueQuestGold_0x367`（`Send(871)`），赵云旧版 `0x376` / `0x377`、新版 `CSZhaoyunQuestNew_0x3B4` / `CSZhaoyunQuestGoldNew_0x3B5` / `CSZhaoyunQuestGoldNewer_0x729`。js-next 走 HTTP 接口可以保留，但业务语义需对齐。

### 4.2 条件与奖励哨兵的关键源码规则（用于消除 6C 死锁根因）

1. **`255`（`byte.MaxValue`）是 `_Treasure` 的空哨兵，绝不是货币或奖励类型**：
   - `source/Assembly-CSharp-firstpass/_Treasure.cs:71-77`：`make(byte idtreasure_type, ...)` 第一行赋 `type` 后，紧接着 `if (type == byte.MaxValue) { return; }` —— **遇到 255 直接返回空对象**，不查询 `treasure_types`、不生成任何奖励或资源。
   - 因此：
     - `award_treasure = 255`（第 7 行）= **该步无道具/资源奖励**（只推进步骤，不要因查不到 `treasure_types[255]` 抛错，更不要发伪造货币）。
     - `need_treasure = 255`（第 4、8 行）= **不需要扣除任何道具资源**（配合 `need_amount = 70` 与文案「升级至70级」走非道具条件分支）。6C 现在把 `need_treasure` 值拼成钱包键（`trySpend`）扣费，或用钱包 `premium_quest_progress` 代替进度，正是从这里开始全错。
2. **`treasure_types` 真实 ID 域是 `0..99` 连续 100 行**：`id = 0` 的行 `name = 'general'`、`desc = '将领'`（因 `id=0` 在 JSON 省略该 key）；`4` 钱币、`8` 经验值、`9` 灵兽仙果、`10` 强化石、`18` 声望、`30` 铭石、`36` 法宝、`38` 蓝魂、`39` 紫魂、`40` 橙魂、`41` 红魂。**`254` 与 `255` 都大于 99，从数学上就不属于 `treasure_types` 表行。**
3. **客户端条件预检 vs 服务端权威判定**：
   - `checkQuestNeed`（`PremiumUI.cs:5732-5746`）本地只预检 `need_treasure ∈ {4, 10, 39, 40}` 四种资源的数量是否 `>= need_amount`（`4` 钱币、`10` 强化石、`39` 紫魂、`40` 橙魂），其余值一律返回 `false`（不走资源充足判定）。
   - 武将拥有检查另有 `doHaveGeneral`（`PremiumUI.cs:5760-5792`：按 `general_origin` 查同 `origin` 且更高 `form` 的进阶形态一并算拥有，并检查 `form_generals_` 与 `GeneralsOutSquad`）；步进按钮状态还大量依赖 `quest69 == 0 / 1 / 4`、`VIP >= 7` 等分支（`:3128-3140, 3410-3470` 等）。
   - `need_treasure = 254` 仅出现在解码后 `id = 9` 行（`need_amount = 7`，奖 31 号法宝）：静态客户端没有把它当普通资源扣，对应特殊步/VIP 分支与协议回包推进，**服务端具体计数值（活动积分或付费累计等）由原版服务端判定**。
   - **执行要求**：`id = 4` 的 70 级与 `id = 5` 的赵云（模板 69）条件在 js-next 服务端是**可以直接且应当真实校验的**（读玩家等级、查背包武将/模板族拥有关系），因为数值与文案完全对应；而 `id = 9` 的 `254 × 7` 特殊进度不要自造钱包键 `premium_quest_progress` 硬扣——先核对 `CSZhaoyunQuestGoldNewer_0x729` / `SCZhaoyunQuest*` 回包字段及充值/活动进度来源（可用 `08_find.py --proto ZhaoyunQuest` 查字段），若静态协议样本不足则提交产品拍板计数来源并写入显式配置。元宝直领（`gold_cost`）仅在原表存在有效 `gold_cost` 的步骤开放；无 `gold_cost`（为 0）的末段行不要开放无门槛扣 0 元宝直领绕过，除非与原版对应按钮条件（VIP/步骤）一致。

### 4.3 当前代码问题清单（`main` 与 6C 共同病灶）

| 问题 | 位置（均在 `main` 或 6C 分支实证） | 后果 |
| --- | --- | --- |
| 422 硬编码奖孙尚香、468 跳过不发 | `main` `hero-systems.ts:1504`（`422: { templateId: 3003, label: '孙尚香' }`）与 `:1756-1757`（`row.award_param === 468` 跳过发奖）；6C `wave6c-premium-quests.ts:31, 338, 344-345` 原样照抄 | 明月第 3 步原版送 **211 明月仙子** 却发了孙尚香；赵云段第 `id=8` 行原版送 **234 赵子龙** 被完全吞掉 |
| `WP21_ORANGE_QUEST_CHAINS` 混入 `zhaozilong`（234）并跑 6 步 `premium_quests` | `main` `hero-systems.ts:1516+`、`:2540+`（`handlePremiumQuestAction`），HTTP 路由 `heroes-growth.ts` `/general-quests` | 把原版绑定 **69 赵云** 的活动线错挂到 **234 赵子龙** 名下（混淆了前置任务主体与终奖武将），并且拿未解码 9 行表跑错步骤 |
| 把 `premium_quest_new` 当「精彩活动新闻」逐行直领 | `main` `hero-systems.ts:2849-2862` `claimPremiumNews`（报错文案「精彩活动新闻不存在 / 该精彩活动新闻奖励已领取」），路由 `main` `heroes-growth.ts:500` `/general-quests/premium-news/claim`，客户端 `wp9-api.ts` `claimPremiumNews`（注释「精彩活动新闻领取」） | 允许玩家在脱离赵云线步进状态的情况下按行直接刷 `premium_quest_new` 的 `id`（当前 seed 还是 raw `8,10,12,14,16,18`），与赵云任务链完全脱节 |
| 6C 明月线绑定错误模板、步数与奖励全错 | 6C `services/wave6c-premium-quests.ts` 与 `wave6c-premium-quests.json`：`mingyue` 配 `general_template: 44`（raw 值，解码应为 `22`），切 raw `id` `2,4,6,8,10,12` 共 6 步；数值未除 2 | 明月模板错绑为 44（罗宣），步数从 3 步变成 6 步并侵入赵云段（4～6 步），扣费与奖励翻倍 |
| 6C 赵云线绑定错误模板与末步死锁 | 6C `zhaoyun` 配 `general_template: 138`（raw 值，解码应为 `69`），切 raw `id` `14,16,18` 等；末步 `need_treasure` 254 走钱包 `premium_quest_progress` 扣费（该钱包资源在生产无任何写入充值来源），`gold_cost` 原值缺省导致付费兜底也无法走（`:511` 拒付） | 赵云模板错绑为 138（俞步）；末步永久卡死，紫将奖池奖励不可领；测试靠 `grantCurrency` 直接 DB 写钱包注入掩盖（详见 6C 审查报告 P0-2 与反锚定分析） |
| 平行重复实现导致重叠步骤最多领 3 次 | `main` 已有 `/general-quests`（`hero-systems.ts:3116`）与 `handlePremiumQuestAction`（`:2540+`），6C 又新增 `/premium-quests/*` 与 `player_premium_quests` 独立进度表 | 同一条活动进度在不同服务里各记一套状态，同一奖励可被重复领取（上一轮审查实测重叠行最多领 3 次） |

### 4.4 Backlog 任务卡（遗漏域 B）

#### `P-01` · 收拢平行链路，统一在单一服务实现明月/赵云任务（P0 · Wave 6C 合入前必做）

- **落实契约**：`WAVE-6C-TASK-LIST.md:113` 已写明「若已实现则改为对齐缺口而非新建」。
- **最小实现要求**：
  - 删除（或重构为无独立存储的兼容适配层并最终删除）6C 新增的 `services/wave6c-premium-quests.ts`、`routes/wave6c-premium-quests.ts` 以及独立状态表 `player_premium_quests` 的独立读写路径；前端 `PremiumQuestPanel.tsx` 与 `premium-quests` modal 改为调用**统一的英雄任务/高级招募任务服务接口**。
  - 下线或合并 `main` 的 `handlePremiumQuestAction`（基于 `premium_quests` 的旧 WP21 分支）与 `WP21_ORANGE_QUEST_CHAINS` 中的 `zhaozilong` 伪链，保证「明月」「赵云/赵子龙」在数据库中只有一份步数状态（若需区分 `quest22` / `quest69` 两个计数器，在统一表中用明确的两条 line key `mingyue` / `zhaoyun` 存储，不再出现 `zhaozilong` 第三条平行状态）。
  - 同 PR 将相关 seed 换成已解码值（依赖 `D-01`），删除全部 `/2` 与 `*2` 补偿。
- **验收标准**：全工程对明月/赵云步进的写路径只有一条；同一账号在同一奖励上无论调用旧前端入口还是新前端入口，第二次请求均被幂等拒绝，不会出现跨路由重复领奖。

#### `P-02` · 按原版真值实现明月线（22，3 步）与赵云线（69，起点 4，奖 234）并清理错误映射（P0）

- **最小实现要求**：
  1. 删除 `hero-systems.ts:1504` 的 `422 -> 孙尚香(3003)` 映射及其注释，删除 `:1756-1757` 的 `468` 跳过逻辑，删除 6C 侧对应逻辑。发奖统一走解码后的通用规则：`award_treasure` 缺省或 `0` → 发武将（`award_param` 直接是 `general_templates` 模板 ID，如 `211`、`234`，映射到 `hero_gen_211` / `hero_gen_234` 入库并走重复武将转化规则，重复转化规则读既有 `wp8/wp9` 将魂转换实现，不自造硬编码碎片数）；`award_treasure = 255` → 不发道具只推进步数。
  2. **明月线**：绑定武将展示为 **22 明月**（UI 图标可参考原版 `generalR211` 展示橙将形态，但任务主体 `idgeneral_template` 是 22）；进度计数 `questStep` 对应 `quest22`（初始 0，上限 `quest_maxstep = 3`）；当前步表 key 按 `quest22 + quest_startid`（起点 1）映射到 `premium_quest` 解码后 `id` **`1, 2, 3`**：第 1 步耗 100,000 钱币发声望 500，第 2 步耗 200 强化石发经验 150,000，第 3 步耗 6,000 紫魂发 **`211` 明月仙子**；完成后状态为完成（`step = 3`）。元宝直领档对应 `gold_cost` 为 **50 / 100 / 1,600**（按原版 `cs_mingyue_quest_gold` 规则校验扣元宝并发当前步奖励）。
  3. **赵云线**：任务主体 `idgeneral_template = 69`（赵云），UI 奖励预览明确标出最高可得 **`234` 赵子龙**（解释清楚原版 `69 赵云` 是任务入口模板、`234 赵子龙` 是终奖橙将的关系，避免玩家误解）；进度计数对应 `quest69`（上限 `5`），表 key 为 `quest69 + 4`（即 `quest69 = 0..4` 对应解码 `id` **`4, 5, 6, 7, 8`**，另 `id = 9` 为后续/特殊档，其触发分支按 `PremiumUI.cs` 中 `quest69 == 4` 与 VIP 判断核对）。通过配置项（对应原版 `isNewNewbieActivity`）切换查 `premium_quest_new`（key `4..9`）或 `premium_quest`（key `4..9`），其中 `id = 6` 在两张表的奖励差异（声望 5000 vs 铭石 5000）必须忠实保留。
  4. **非道具步骤条件真实化**：`id = 4` 校验玩家角色等级 `>= 70`（`need_amount = 70`），不做资源扣除；`id = 5` 校验拥有 `hero_gen_69` 赵云（是否按 `doHaveGeneral` 同源进阶规则判定，建议按 `PremiumUI` 分支原文核对后确定并在代码注释写明行号）；`id = 6` 扣 `3,000` 强化石；`id = 7` 扣 `2,000` 橙魂且发奖走空奖励分支（正常推进不报错）；`id = 8` 发放 **`234` 赵子龙 × 1**；`id = 9` 的 `need_treasure = 254, need_amount = 7` 计数来源按 §4.2 第 3 条先核协议字段或由产品拍板后接入，严禁继续读不存在的钱包 `premium_quest_progress`。
- **验收标准**：明月线 3 步可顺序免费完成并获得 `hero_gen_211` 明月仙子（库存不出现因这条链发出的 `hero_gen_3003`）；赵云线 `quest69` 计数到 5 完成，`id = 8` 档能真实领到 `hero_gen_234` 赵子龙，`id = 7` 缴纳 2000 橙魂后不报错不扣错误货币且正常推进；等级不足 70 或未拥有赵云时对应步骤不可推进（付费档按其独立规则判断）；全部扣费/发奖/进度写入单事务且重复请求幂等。

#### `P-03` · 下线 `premium_quest_new` 的「精彩活动新闻」误用接口（P0）

- **最小实现要求**：
  - 移除 `claimPremiumNews`（`hero-systems.ts:2849` 起）或将其内部改写为调用 `P-02` 赵云线统一步进接口（推荐直接删除该函数与路由，前端改调赵云线接口），删除路由 `/general-quests/premium-news/claim`（`main` `heroes-growth.ts:500`）及客户端 `wp9-api.ts` 的 `claimPremiumNews` 方法与 UI 调用点。
  - 全仓搜索文案「精彩活动新闻」与键 `premium_news_claim` 一并清理；如有玩家存档已存在 `premium_news_claim` 的 `claims` 行，由于此前发的就是错误直领奖励，需评估是否需要兼容忽略（不要让这些旧 claim key 卡住新赵云线的正常领奖）。
- **验收标准**：`premium_quest_news`（即 `premium_quest_new`）数据只被赵云线按 `quest69` 步数读取，不存在按任意行 ID 单独直领的 HTTP 端点；全工程不再出现把该表称为「新闻」的代码与注释。

#### `P-04` · 修正 `premium_purple_gens` 紫将将魂奖池规则（P1 · Wave 6C 合入前）

- **原版依据**：`premium_purple_gens` 3 行解码后为 `{num:1, type:9, amount:10}`、`{num:2, type:10, amount:100}`、`{num:3, type:30, amount:1000}`（`num` 为 TwosComplement 1/2/3，`type`/`amount` 已 ZigZag 解码）。经 `treasure_types` 核实：`9` = **灵兽仙果**、`10` = **强化石**、`30` = **铭石**。6C 报告引用的「20 声望/200 兵种/2000 符石」源自未解码原值 `type` 18/20/60、`amount` 20/200/2000，在此一并更正。
- **原版领取规则**（`CSPremiumGen_0x338` 对应客户端逻辑，详见 6C 审查报告 P1 引用）：按玩家当前拥有的 `color >= 4` 武将数量与进度计数 `purple_gen_award` 比较，满足 `num > purple_gen_award` 条件时**每次只领取当前一档**并将 `purple_gen_award` 递增（`purple_gen_award++`），账号维度共 3 档，不可按明月/赵云两条线各领一整包。
- **最小实现要求**：重写 6C 该接口状态存储（不要挂在 `quest_lines` 两条线各存一份）：账号单字段 `purple_gen_award`（0～3）；领奖时计算当前符合条件的武将数，每次仅推进一档、发对应那一档奖励（仙果 10 / 强化石 100 / 铭石 1000），写幂等记录与背包库存；同步纠正测试（测试期望直接用 9/10/30 对应的真实背包项/货币，删除测试自证）。
- **验收标准**：多线调用共享同一进度，3 档共只能领 3 次；奖励数量与种类严格等于 10 仙果、100 强化石、1000 铭石；不产生重复货币入账。

#### `P-05` · 关闭 Wave 6C 审查报告中其余合入阻断项（P0/P1 · 直接引用既有报告）

- 本文不重复抄写报告全文，但声明以下项为 Wave 6C 合入 `main` 的前置硬阻断，关闭情况以代码与测试复核为准（**不接受分支自带 `audit/...wave6c-review-audit.md` 的 `PASS` 结论作为关闭证据**）：
  - **P0-1（T6C-3 主城驱怪）**：`CapitalMonstersLayer.tsx:161,197-198` 大场景坐标套浮岛比例与弧度/角度混用（初始与常规视角可见数为 0）、面板打开状态无菜单/HUD 兜底入口、好友助战入口未做。
  - **P1（消费账本污染可刷返利）**：6C 向 `player_consume_ledger` 写入非元宝数额（`practice` 1000×quantity、`copper` 100～800），而 P97 `consumeStatsInTx`（`p97-monetization-events.ts:768`）与 `claimConsumeRank`（`:2506-2507`）未按 `spendKind` 过滤，导致消费返利被白刷。
  - **P1（巡查/捐献/埋点等）**：未购巡查次数被压成每日 1 次、`donateGuild` 用元宝数量推进珠宝 `cost_gem` 并双推师门/国家任务（且测试反锚定）、T6C-9 以返回 0 的常量数组宣称 23→0 且把真实可达的 type 39 错标不可达。
  - **报告勘误同步**：审查报告内引用 `premium_general_quests` 44/138、`need_amount` 14、`premium_purple_gens` type 18/20/60 的文字按本文件解码后真值（22/69、need_amount 7、type 9/10/30）理解；**这些勘误不改变报告 P0/P1 的问题成立性与 BLOCKED 结论**。修复方关闭上述条目时可同步在报告末尾追加一段解码勘误说明。

---

## 五、遗漏域 C：ZigZag 未解码引发的数据种子、提取脚本与代码补偿链

上游 `js-origin` 的 JSON/SQLite 已经修好，但历史提取产物和部分游戏逻辑是建立在未解码数值之上的。**以下各任务都要求「提取脚本 + seed + 消费代码补偿 + 测试」在同一域内闭环修改**，不得只跑一遍脚本刷数据就交差。

### `D-01` · 重生成 `wp9-hero-systems.json` 中受污染的表并清理服务端补偿（P0 · 配合 `Q-01`/`P-02` 同 PR）

- **输入源问题**：`js-next/scripts/extract/build-wp9-hero-systems.py` 默认读取 `raw_assets/_decoded_tables.pkl`（`:6, 29, 198`），pkl 中所有 `int` 字段仍是未解码的 ZigZag 原值。
- **已实测在 `data/tables/seed/wp9-hero-systems.json` 中携带 raw 值的表**：
  - `premium_general_quests`：`idgeneral_template` 为 `138 / 44`（应为 `69 / 22`），`quest_startid` 为 `8 / 2`（应为 `4 / 1`），`quest_maxstep` 为 `10 / 6`（应为 `5 / 3`）。
  - `general_quest_conditions`：`id` 为 `2,4,…,30`（应为 `1..15`），`param0` 为 `134/516/…`（应为 `67/258/…`）；`condition_type` 为 TwosComplement `1/2/3`（本身正确）。
  - `general_quest_condition_types`：`id` 为 `2,4,6`（解码后应为 `1,2,3`）。
  - `general_quests`（`id`/`condition1` 为 TwosComplement，本身正确）与 `general_quest_rewards`（`param0`/`param1`/`idgeneral_quest` 均为 TwosComplement 原值正确，但奖励行 `id` 是 ZigZag raw `2,4,…,30`，解码后应为 `1..15`；当前代码按 `idgeneral_quest` 关联所以未爆雷，但 `id` 字段仍错）。
  - `premium_quests`（`id` `2..18` 应为 `1..9` 等）与 `premium_quest_news`（`id` `8..18` 应为 `4..9`）。
  - `premium_purple_gens`：`type` 为 `18/20/60`（应为 `9/10/30`），`amount` 翻倍。
  - `hero_battle_stages`：`kind = 'general_quest'` 6 行 `stageKey`/`resolvedCampaignId` 为 `516/518/520/686/688/690`（未解码，且缺斗姆 `refId` 12/13/14）——由 `Q-01`/`Q-02` 清理或替换，禁止继续当真实战役 ID 用。`hero_battle_stages` 中 `talent` 60 行与 `premium_quest` 9 行的 `refId`/`stageKey` 也需逐一检查是否同样来自未解码字段。
- **验收标准**：用本文件 §三、§四列出的解码后真值对重生成后的 seed 做精确断言；服务端 `hero-systems.ts`、`wp9-hero-systems.ts` 无任何残留 `*2` 或 `/2` 补丁；全量 `wp9` / `hero-systems` 相关单测基于新真值通过。

### `D-02` · 修为兑换（6A 已合入）seed 与下标消费逻辑对齐（P1）

- **实测差异**（`export-practice-exchange.mjs` 用旧 raw `device/` 与新解码 `device/` 分别隔离生成对比）：
  - `practice_exchanges`（51 行）与 `practice_money_exchanges`（460 行）新旧 **完全不变**。
  - `practice_exchange_golds`（10 行）字段变了：
    - 旧（现 `main` 已提交 seed）：`{times:2, gold:50}, {times:4, gold:100}, {times:6, gold:100}, …`
    - 新（解码后真值）：**`{times:1, gold:25}, {times:2, gold:50}, {times:3, gold:50}, …`**
  - `practice_exchange_rates`（10 行）字段变了：
    - 旧：`{id:2, rate:20}, {id:4, rate:60}, {id:6, rate:100}, …`
    - 新：**`{id:1, rate:10}, {id:2, rate:30}, {id:3, rate:50}, …`**
- **当前消费代码**：`apps/server/src/services/practice-exchange.ts:227, 234, 307, 313` 直接按数组下标索引 `pack.practice_exchange_rates[expUsed]` 和 `pack.practice_exchange_golds[daily.goldTimes]`。`tools/extractor/export-practice-exchange.mjs:3` 注释「客户端按数组下标 0-based 索引 golds/rates，而非 times/id」正是被旧 raw `id = 2,4,6…` 误导写下的（解码后 `times` 与 `id` 都是连续 `1,2,3…`）。
- **执行要求（先核实再改，不杜撰公式）**：
  - 原版 C# 静态反编译源码中未直接搜到完整字符串 `practice_exchange_rates`（客户端仅见 `MainUI.cs:4114` 读取 `practice_exchange` 等角色计数字段），说明原版可能通过字符串拼接表名、通用表访问器或服务端完成兑换计算。实施时须查原版 `CSPracticeExchange_0x35C/0x35D`、`CSPracticeMoneyExchange_0x3DF` 协议字段及 `source/Assembly-CSharp` 内 `practice` 面板代码（搜索 `practice_exchange_` 前缀拼接），确认原版是按 `times`/`id` 取第几档还是按下标、`rate`（10/30/50…）与 `gold`（25/50…）的单位与作用。
  - 确认后同步修改 `export-practice-exchange.mjs`（建议改为按 `times`/`id` 显式查找并输出显式排序，不再依赖模糊下标假设）、重生成 `practice-exchange.json`、修改 `practice-exchange.ts` 读取方式与 `wave6a` 修为兑换测试。
  - 修正 `tools/extractor/export-practice-exchange.mjs` 与 `export-divinity-mine.mjs` 的默认相对路径错误：当前 `DEFAULT_SOURCE_DIR` / `DEFAULT_ORIGIN` 从 `js-next` 出发写成 `../../js-origin/...` 会解析到 `E:\google\workspace\js-origin`（少退一级目录），应写绝对回退路径 `E:/google/workspace/js/js-origin/extracted/tables/device` 或正确的三级 `../../../js-origin/...`（按脚本所在 `tools/extractor` 推导 `ROOT` 后再 `../js-origin`，即 `path.resolve(ROOT, '../js-origin/extracted/tables/device')`）。

### `D-03` · 神格采矿（6A 已合入）seed 守军字段修正（P1）

- **实测差异**（`export-divinity-mine.mjs` 新旧产物对比，其余部分 `godYields`、`vipTemplates`、`campaignTroops`、`currencyId` 等全部相同）：
  - 旧 `godBonuss`（现 `main` 已提交 `data/tables/seed/divinity-mine.json`）：
    - `idtroop`: `0, 2, 4, 6, 8`；`levelDown`: `16, 12, 8, 4, 0`；`stone` 为 `50,50,50,50,150`；`stoneRank` 为 `10,10,10,10,30`。
  - 新解码后 `godBonuss`：
    - `idtroop`: **`0, 1, 2, 3, 4`**；`levelDown`: **`8, 6, 4, 2, 0`**；`stone` 与 `stoneRank` 不变。
- **根因**：`tools/extractor/export-divinity-mine.mjs:32-33` 注释「`god_bonuss` 下标 `i` 对应 `idtroop = 2*i`」也是未解码原值 `idtroop = 2,4,6` 造成的误推；解码后 `idtroop` 本来就是 `0,1,2,3,4`。
- **执行要求**：
  - 删除脚本里的错误注释与 `?? index * 2` 补偿（proto3 默认值 `0` 缺省用 `?? 0` 即可，因为第一行 `idtroop=0` 缺省），重生成 `divinity-mine.json`。
  - 检查神格采矿服务端对守军 `idtroop` 与 `levelDown` 的消费代码（搜索 `godBonuss` 引用）与 6A 测试：如果服务端之前也按 `2*i` 找守军，需要同步改成按表内真实 `idtroop`。
  - **存量存档兼容**：评估已进行中的矿区进度里保存的守军 `idtroop`（旧值可能是 0/2/4/6/8），给出映射（`old / 2`）或一次性重置矿区进度的迁移策略（见 §六拍板点 4），不可直接上线导致存档进度找不到对应守军。

### `D-04` · 外传与精英战役脚本（`build-anecdote-elite.py`）及 `anecdote-elite.json` 解码对齐（P1）

- **实测现象**：当前 `main` 的 `scripts/extract/build-anecdote-elite.py` 在旧备份 raw JSON 上运行 exit 0 且产物等于已提交 `data/tables/seed/anecdote-elite.json`（427 战役：anecdote 319 + elite 108；rewards 10）；但在**新的已解码 `device/*.json`** 上运行会 **exit 1 直接报错**：
  `ValueError: anecdote_rewards 370 award1: 未登记的 treasure_type=18，拒绝生成（避免静默发空奖）`
- **根因（脚本里按 raw 编码值硬编码了奖励类型与默认值表）**：
  - 原版 `anecdote_rewards` 表中的 `award1_type` / `award2_type` / `award3_type` 以及 `award*_param`、`days` 在 protobuf 里都是 **ZigZag** 字段。例如 `anecdote_rewards` 首行 raw `award1_type: 36, award2_type: 12, award3_type: 1, days: 20, award1_param: 6000` 解码后是 **`award1_type = 18`（声望）, `award2_type = 6`, `award3_type = -1`, `days = 10`, `award1_param = 3000`**。
  - 脚本作者当年拿未解码的 `36` 查 `treasure_types` 误以为是「36 法宝」，于是在 `scripts/extract/build-anecdote-elite.py:42-86` 把 `36` 写进了 `CURRENCY_TYPES`（`instance:artifact` 法宝），却**没有登记真正的 `18`（声望）**；所以一旦输入变成正确的解码值 `18`，脚本自己的兜底保护就抛出了未登记错误。同理 `MISSING_AMOUNT_DEFAULT` 里的 `6:500, 8:40000…` 和 `award*_type` 各键都是按 raw 值凑出来的集合。
  - 此外关卡/守军相关读取的 `campaigns.troop_count`（857 行减半）、`campaign_troops.level`（如 raw `142` → 真实 `71`）、`limit`（`1` → `-1` 不限次）/`limit_max`/`click_mode`/`treasure_count`/`practice`/`difficulty`、`campaign_troop_armys.id`（32935 行，例如 raw `1192` → 真实 `596`）、`campaign_drops.param0`/`param1` 也都是 ZigZag 字段，在旧 `anecdote-elite.json` 中以未解码值进入了 seed 的 `level`（等级）、奖励数量或排序键。
- **执行要求**：
  - 让 `build-anecdote-elite.py` 读取已解码的 `device/*.json`（无需再手工 zigzag，只需保留未解码旧源兼容或直接切死到新解码源并在文档注明）。
  - 用脚本先**打印重生成全量数据里实际出现的 `treasure_type`（解码后）种类与 `amount` 分布**，再按真实 `treasure_types`（`0..99`）重写 `WALLET_TYPES` / `ITEM_TYPES` / `CURRENCY_TYPES` / `MISSING_AMOUNT_DEFAULT`（补上真实声望 `18` 等；缺省数量的保底默认值也应按同类型真实解码后数量中位数重新取，不能沿用 raw 翻倍后的数）。
  - 检查 `campaign_troop_armys.id` 是否只用于排序（若是，排序顺序一般不变，但仍要核对）以及 `campaign_drops.param0/param1` 是否进入奖励参数。
  - 重生成 `anecdote-elite.json`（怪物等级、奖励类型和数量都会变为真实解码值），同步 `services/anecdote-elite.ts` 对奖励类型的解析与现有 6B 外传/精英战役测试（注意 Wave 6B 刚合入 `main`，属已上线玩法种子修正）。
- **验收标准**：脚本在已解码源上 exit 0 无未登记类型报错；seed 中不再出现「缴纳 X 却给翻倍数量」或「奖励声望错发法宝」；外传 319 部与精英 108 部的怪物 `level` 等于解码后对应 `campaign_troops.level` 真实值（可抽查若干非 0 关卡对照 `js-origin` 新 JSON）。

### `D-05` · 从 `_decoded_tables.pkl` 直读的其余提取脚本全家族治理（P1/P2 · 按域分批独立 PR）

- **风险面**：`raw_assets/_decoded_tables.pkl` 仍是未解码缓存。`js-next/scripts/extract/` 下以下已核实的脚本直接以它为输入，若其读取的字段是 `int`（ZigZag 列），不经处理导出的数值就是真实值的 2 倍或 ID 翻倍：

  `build-battle-parity.py`、`build-campaign-parity.py`、`build-formations-parity.py`、`build-p97-creation.py`、`build-p97-festivals.py`、`build-p97-limited-shops.py`、`build-p97-monetization-events.py`、`build-quests-parity.py`、`build-spirits-ascend-enemies.py`、`build-spirits-parity.py`、`build-wp10-equipment-tech.py`、`build-wp11-pve.py`、`build-wp12-content.py`、`build-wp13-guild.py`、`build-wp14a-godlist-world.py`、`build-wp14b-social-events.py`、`build-wp15-social.py`、`build-wp8-progression.py`（`build-wp9-hero-systems.py` 已在 `D-01` 单列）。

  另有 `tools/extractor/` 下的 `extract_tables.py`（生成 git 忽略的 `data/tables/extracted/*.json` 中间产物）、`extract_wp7_shops_economy.py`、`extract_p7_pve_towers.py`、`extract_p7_scenarios.py`、`sync_full_heroes.py` 等同样读 pkl。

- **整改原则（不要一次性重刷全部 seed）**：
  1. **提供唯一共享解码入口**：新增一个 js-next 提取脚本公共模块（如 `scripts/extract/lib/origin_tables.py`），优先直接读取 `js-origin/extracted/tables/device/*.json`（已解码，且有 `manifest.json` 可验证）；若必须读 pkl，则用 `js-origin/_meta/table_schema/field_data_formats.json` + `prop_types_map.json` 对 pkl 字段按字段名统一执行一次 `ZigZag` 解码，并显式断言源文件编码标记，绝不允许同一进程里重复解码。
  2. **逐域审计差异再落地**：每个脚本先分别在「旧 pkl」和「解码后源」生成到临时文件，输出字段级 diff 报告；只有确认服务端/客户端消费逻辑同步适配后才合入 seed。特别点名 `scripts/extract/build-wp11-pve.py:991-1004` **已经写了局部 `zigzag()` 补偿**——该脚本若切到已解码源，必须删掉这段手动 `zigzag` 否则二次解码（其余字段此前又未解码，需逐字段核对为什么它只解码了部分字段）。
  3. **同步更新 Zod Schema 的 `source` 字面量校验**：`packages/shared/src/schemas/` 中多处 schema 写死了 `source: z.literal('raw_assets/_decoded_tables.pkl')`（已实测如 `p97-limited-shops.schema.ts:52`、`p97-monetization-events.schema.ts:327`、`wp11-pve.schema.ts:361`，以及 `wp15-social.schema.ts:218` 的 `sourceFile: z.literal('_decoded_tables.pkl')`）。把数据源切到 `js-origin/extracted/tables/device` 后，生成 JSON 的 `source` 字段值会变，**必须同步修改这些 schema literal 和对应 seed 的 `meta.source`**，否则 seed 加载时会被 Zod 直接拒绝。
- **验收标准**：每个迁移脚本都有「新旧输入 diff 摘要 + 只含预期字段变化」的 PR 说明；schema 校验、对应域单测与静态检查通过。

### `D-06` · 清理基于未解码原值写入的错误注释、文档与 schema 描述（P2）

- **必须清理的错误事实陈述（防止下游把注释当契约继续复制）**：
  - `apps/server/src/services/hero-systems.ts:1497-1499`（「`award_param=422` 在 general_templates 没有对应行…故映射到 3003 孙尚香」）与 `:1756-1757`（「模板目录没有 #468」）。
  - 6C `wave6c-premium-quests.ts:345`（「原版 468 仅用于弹窗展示…不产生资产」）。
  - `tools/extractor/export-practice-exchange.mjs:3`（「按数组下标索引而非 times/id」）与 `export-divinity-mine.mjs:32`（「下标 i 对应 idtroop=2*i」）。
  - 测试与代码中硬编码 `condition1 * 2`、`param1 / 2` 的注释，以及把 `premium_quest_news` 解释为「新闻」的所有注释（`wp9-api.ts` 等）。
- **不改的项**：仅做行数统计的 schema 计数测试（如 `packages/shared/src/schemas/wp12-content.test.ts:92` 断言 `building_quests` 14 行）不受数值解码影响，保持不动。

### `D-07` · worktree 分支脚本副本同步与垃圾分支清理（P2）

- **已核实事实**：
  - `worktrees/wave-6a`（分支 HEAD `4e14bee`，已合入 `main`）与 `worktrees/wave-6b`（`7846490`，已合入 `main`）里的 `scripts/extract/build-trial-maze.py` 是各自分支合并前的旧版本（不含本次防二次解码逻辑）。
  - 未合入分支 `worktrees/wave-6c`（`adccaf6`）里的 `build-trial-maze.py` 也是硬编码 `_zz` 的旧版本；且 6C 若直接 rebase 到已更新的 `main`，会同时遇到 `main` 的 `hero-systems.ts` 与 6C 的 `wave6c-premium-quests.ts` 冲突（这正是 `P-01` 要解决的合并冲突本质）。
- **执行要求**：
  - 先把 `main` 上已改好的 `scripts/extract/build-trial-maze.py`（当前未提交）正式提交到 `main`（按用户授权执行 commit，本任务本身未擅自 commit）。
  - 6C 修复分支在 rebase / merge 新 `main` 时以 `P-01` 的单一服务收敛为准，不要在 worktree 中跑旧版 `build-trial-maze.py`。
  - 6A、6B 已合入 `main`，按团队分支清理流程归档或删除其旧 worktree 前先确认无未提交改动，避免旧脚本误用。

---

## 六、边界澄清（确认「不遗漏 / 无需补」的相邻项）与待产品拍板清单

### 6.1 已核实无需当作缺失补做的项（防止下游过度开发）

| 项 | 核查结论（证据） |
| --- | --- |
| 天界征战 `heaven-campaigns`（v1 第 39 项） | 实测 `build-heaven-campaigns.py` 在旧 raw 输入与新解码输入下产物**完全一致**，已提交 seed 也不受本次解码修正影响。后续其它扩展按原排期走，不列入解码返工。 |
| 神将任务单链内 `prereq` 顺序 | `main` `hero-systems.ts:3143-3149` 检查前置任务 `claims` 已领取，与原版 `GeneralQuestUI.cs:31` `gen_quests.Contains(temp.prereq)` 语义一致；当前坏的是第 1 步拥有模板 ID 和幻境进度，不是 `prereq` 本身。 |
| 神将终奖神将本体类型映射 | `general_quest_rewards.param0` 是 TwosComplement（212/247/1220 未被翻倍），`hero-systems.ts:3296-3303` 已调 `unlockGeneralTemplate` 发放对应神将——只要前置条件修正能走到这一步，终奖本体逻辑可保留。 |
| 营救任务 `rescue_quest_*` | 属于 WP13 军团/国家玩法（`wp13-guild-nation.ts:4770+` 已有实现），不是神将专属任务链。 |
| 建筑任务 `building_quests`（14 行） | 原包 `open_level` 全部为 `999`（原版本身就未开放），保留表存在与行数校验即可，不需要补业务任务线。 |
| `special_event = 1` 的 69 位活动武将 | 它们只是不进普通卡池和图鉴（`GeneralRecruitUI.cs:319` / `GeneralBookUI.cs:579`）的活动专属武将标签，**并不人人都有专属任务链**。原包 `general_quests` 只有 3 位、`premium_general_quests` 只有 2 位。这 69 位武将的获取应走活动兑换/活动商店/专属幻境掉落（如已有 `/p7/divine-general/exchange`、6A 的 `orange_soul_exchanges`），不要把它们脑补成 69 条任务线去硬编码。 |
| 普通 `quests.json` 的 8 类任务 | 主线(1，116 条)、紧急(2，15 条)、师门(3，6 条)、国家(5，5 条)、教学(7，17 条)共 159 条，属主线/日常任务域，与神将专属任务链（`general_quests`）分开处理；其中涉及 6C 埋点 `condition_type` 的缺口已列在 6C 审查报告 T6C-9（见 `P-05`）。 |

### 6.2 必须由产品拍板（或先补抓包证据）才能定稿的 4 个点

| 编号 | 待拍板事项 | 为什么代码/静态表定不了 | 建议默认方案 |
| --- | --- | --- | --- |
| 决策 1 | 神将链初始开放哪一位、`endgen` 解锁顺序 | 静态表没有，由服务端登录包 `gens_finished/gens_notfinished` 与 `SCGeneralQuestFinish` 回包 `endgen` 运行时下发 | 先搜仓库抓包样本；无样本则建议默认顺序「关圣帝君(212) → 二郎真君(247) → 斗姆元君(1220)」并显式写入配置注释标明「产品拍板默认，非原包静态值」（或者产品选择 3 条全开） |
| 决策 2 | `need_treasure = 254, need_amount = 7`（`premium_quest`/`premium_quest_new` `id=9` 行，奖 31 号法宝）的真实进度计数来源 | 客户端 `checkQuestNeed` 不处理 254，`_Treasure.make` 也不映射 254；按钮走 `quest69 == 4` / `VIP >= 7` 特殊分支，计数值由服务端维护 | 先查 `CSZhaoyunQuestGoldNewer_0x729` 与回包字段定义（`source/pbdata`）及充值/活动计数表；查不到则由产品指定计数口径（如 VIP 活动积分或付费进度）进配置，**不沿用 6C 虚构的 `premium_quest_progress` 钱包键** |
| 决策 3 | 幻境（Fairy）4 页签是否近期全部开放 + 战役 3 档宝箱奖励数值表 | 节日幻境 63 部与历史节日活动窗口强绑定；宝箱 `bonuses` 由服务端回包下发，静态客户端未见宝箱奖励明细配置映射 | 本批只做 `FairySelectUI` 框架 + 9 部橙将幻境；宝箱奖励需产品给表或查服务端配置后再开宝箱按钮（可先只做进度与徽章展示，宝箱按钮置灰标「敬请期待」或在奖励来源确认后同步开启） |
| 决策 4 | 6A/6B 已上线种子数值改回真实解码值后的**存量玩家存档迁移与补偿** | `main` 已上线 `anecdote-elite`（等级翻倍）、`divinity-mine`（守军 `idtroop` 为 0/2/4/6/8、`levelDown` 翻倍）、`practice-exchange`（rate/gold 翻倍）等种子，玩家可能已有进度、冷却或通关记录 | 推荐按域给迁移方案：`divinity-mine` 旧 `idtroop` 存量的 `2i` 映射回 `i`（或一次性重置矿区进度+发放合理补偿）；`anecdote-elite` 已通关记录按 `campaignId` 保留（只改关卡等级数值，不回收玩家已领奖励）；`practice-exchange` 当日已兑换次数保留计数、次日按新表生效 |

**决策 4 补充口径（数据治理 P2-21 / P2-23）：**
- 神格采矿：矿区当日进度随版本升级重置（按 `date_key` 日切，旧 `idtroop` 6/8 请求安全落空，不保留跨版本进度）。
- 头像默认值：`p9_wp15_profiles` 的 `icon_id` / `owned_icon_ids_json` 默认值 `1000/1001`（原 `2000/2002`）仅对新服/新玩家建表默认生效，存量库旧行不自动迁移；如运营需要另行补幂等迁移。

---

## 七、建议实施顺序与验收门禁

### 7.1 分批推进顺序（严格按依赖与风险排序）

1. **第一批：修复并解锁 Wave 6C 合入 `main`（P0 阻断批次）**
   - 前置准备：提交 `main` 上已验证的 `build-trial-maze.py` 防二次解码更新；备份/确认 6C 分支工作区干净。
   - 在 6C 修复分支（rebase 到包含解码基线的 `main`）上**同 PR 原子完成**：
     - `D-01`（`wp9-hero-systems` 任务/至尊相关表解码重生成）+ `Q-01`（3 条神将链条件与前置模板修正）；
     - `P-01`（收拢平行链路，废弃 6C 独立 `wave6c-premium-quests` 状态与路由）+ `P-02`（明月 22 三步送 211、赵云 69 起点 4 送 234/法宝 31、清理 422/468 错误硬编码）+ `P-03`（下线 `claimPremiumNews` 新闻直领）；
     - `P-04`（`premium_purple_gens` 单账号逐档、按 9/10/30 发奖）+ `P-05`（关闭 6C 审查报告其余 P0/P1：P0-1 主城驱怪、消费账本污染、巡查/捐献/埋点与反锚定测试）。
   - 若本批希望最小化 6C 范围，也可把 `Q-01`（修 `main` 神将链条件）单独先合入一个 `main` 修复 PR，再让 6C rebase——两种路径二选一，**不允许 `main` 神将链条件与 6C 平行链各改一半长期并存**。
   - 合并门槛：审查报告复审结果从 `BLOCKED` 变为 `PASS`（由独立只读复审出具，不能由修复方自证），然后才允许合并进 `main`。

2. **第二批：补齐「橙将幻境」与跨链解锁玩法闭环（P1 玩法批次）**
   - 先决：拍板「决策 1」（`endgen` 顺序）与「决策 3」（是否做宝箱及奖励来源）。
   - 顺序：`Q-02`（9 部橙将幻境 46 节点可玩 + `star_level & 2` 徽章进度接入神将链）→ `Q-03`（`quest_gens` 开放状态与 `endgen` 解锁）→ `Q-04`（按拍板范围落地 `FairySelectUI` 框架与战役宝箱）。
   - 建议独立分支 `feat/wave-6d-divine-quest-fairy`（名称建议，正式立项时按团队命名规范），不与 6C 收尾混在一起做大包。

3. **第三批：已上线与周边 pkl 种子的解码治理（P1/P2 按域独立 PR）**
   - 先拍板「决策 4」（存量迁移与补偿策略）。
   - 按域逐个独立 PR 推进（每个 PR 只改一个玩法域，带 diff 报告与迁移脚本）：
     1. `D-03`（神格采矿 `divinity-mine`）——差异面最小（只改 `idtroop` 和 `levelDown`），适合先做样板；
     2. `D-02`（修为兑换 `practice-exchange`）——需先查 `rate`/`times` 公式；
     3. `D-04`（外传/精英战役 `anecdote-elite`）——差异面大（等级、奖励类型映射重建）；
     4. `D-05`（其余 pkl 直读脚本逐个审计迁移 + `field_data_formats.json` 共享解码模块）+ `D-06`（清理错误注释）+ `D-07`（worktree 清理收尾）。

### 7.2 通用验收与测试纪律（强制）

- **反锚定（`docs/AGENTS.md` §5.7）**：
  - 测试期望值必须直接来自**解码后原表原值**或 C# 源码明确公式，写在断言字面量中（并附来源注释：文件名 + 解码后行 `id` + 字段，或 C# 文件与行号）。
  - **禁止**以下方式让测试通过：
    - 用 `grantCurrency` 或直接 SQL `INSERT/UPDATE` 往钱包/进度表写生产逻辑永远不会产出的数值（6C 的 `premium_quest_progress` 钱包注入即前车之鉴）；
    - 测试断言调用被测服务自己的 helper 算出期望值再断言相等（自证循环）；
    - 把当前实现的错误输出复制进快照当基准（先核对原版证据再更新快照）。
- **数值源优先级**：新增/重写测试时优先直接读 `js-origin/extracted/tables/device/*.json`（已解码真源）核对关键行，或在测试头部固化经核对的原表快照常量并注明来源行。
- **事务与幂等**：所有「扣资源 / 推进步数 / 发奖（含武将、法宝、货币）/ 写 claim 记录」必须在同一数据库事务内完成，接口层带唯一约束或幂等键；重复请求返回已领取结果且不重复变更资产。
- **门禁命令**（严格遵守 `docs/AGENTS.md` §5.6 单包串行要求，Vitest 并发上限按当前仓库规定 `--maxWorkers=10` 以内，各包逐个跑，不三包并行）：
  - 三包 `typecheck`（`packages/shared`、`apps/server`、`apps/client`）全部 exit 0；
  - `packages/shared`、`apps/server`、`apps/client` 各包 `vitest run` 串行执行；若出现 `CloseEvent is not defined`（此前实测 Node v22.23.2 下 `ws.test.ts` 在 `main` 零 diff 同样报错的环境问题）或满载偶发超时，必须**单独复跑该文件确认**，并如实记录「基线环境问题 / 复跑通过」，不得隐瞒或修改无关测试凑绿；
  - 改动涉及 Python 提取脚本时，用 `E:\google\workspace\js\.venv\Scripts\python.exe -m py_compile <脚本>` 校验语法，并执行两次生成确认**字节级幂等**。

---

## 附：本文引用的关键文件与证据索引

- 主仓文档：
  - `docs/REMAINING-PARITY-AND-BACKLOG.md`（v1 原总账）
  - `docs/plans/WAVE-6C-TASK-LIST.md`（`T6C-8` 原文在 `:110-120`，「对齐而非新建」原则在 `:113`）
  - `docs/plans/WAVE-6-PRODUCT-DECISIONS.md`（D3/D4 为巡查槽位与军团任务拍板，与本文件神将专属任务链无冲突；军团任务仍为自研 `guild-tasks.json` 方案，不要与神将专属任务混为一谈）
  - `docs/AGENTS.md`（§3.1 审计报告规范、§5.6 串行门禁、§5.7 测试反锚定）
  - `audit/bugs/2026-12-29-phase10-wave6c-bugfix-review-audit.md`（6C BLOCKED 详细报告，当前未跟踪）
- 主仓代码：
  - `apps/server/src/services/hero-systems.ts`（`WP21_ORANGE_QUEST_CHAINS:1516`、`422` 映射 `:1504`、`468` 跳过 `:1756`、条件 `(condition1)*2` `:1982`/`:3141`、`claimPremiumNews:2849`、`handleGeneralQuestAction:3116`、`param0` 查武将 `:3253-3260`、终奖发神将 `:3296-3303`）
  - `packages/shared/src/formulas/wp9-hero-systems.ts`（`describeGeneralQuestCondition:632-656`、`resolveHeroBattleStage` 按 `refId` 匹配 `:685`）
  - `apps/server/src/routes/heroes-growth.ts`（`/general-quests` `:460`/`:475`、`premium-news/claim` `:500`、`premium-chain/activate` `:524`、`purple-free-gen/claim` `:548`）
  - `apps/server/src/services/wp11-pve.ts`（7 种副本模式 `case` 在 `:118-130`）
  - `apps/server/src/services/practice-exchange.ts`（`rates`/`golds` 下标读取 `:227, 234, 307, 313`）
  - 提取脚本：`scripts/extract/build-wp9-hero-systems.py`、`scripts/extract/build-trial-maze.py`、`scripts/extract/build-anecdote-elite.py`、`scripts/extract/build-heaven-campaigns.py`、`tools/extractor/export-divinity-mine.mjs`、`tools/extractor/export-practice-exchange.mjs`
- 原版真源（`E:\google\workspace\js\js-origin`）：
  - 已解码表：`extracted/tables/device/*.json`（及 `apk/*.json`、`tables.sqlite`），格式标记 `extracted/tables/manifest.json`，字段编码 `_meta/table_schema/field_data_formats.json`，导出脚本 `scripts/07_decode_tables.py`
  - 字段编码注解：`source/dbdata/game/net/data/StoC/db_premium_quest.cs`、`db_premium_quest_new.cs`、`db_premium_general_quest.cs`、`db_general_quest.cs`、`db_general_quest_condition.cs`、`db_general_quest_condition_type.cs`、`db_general_quest_reward.cs`、`db_premium_purple_gen.cs`
  - C# 逻辑：`source/Assembly-CSharp/GeneralQuestUI.cs`（条件判定 `:247-298`、`check_camp` `:221-238`、`prereq` `:31`、`0x17f` 发送 `:300-304`）、`PremiumUI.cs`（`checkQuestNeed` `:5732-5746`、`doHaveGeneral` `:5760-5792`、步数判断 `:3128-3140`/`:3410-3470`/`:4935`）、`FairyUI.cs`（宝箱 `:94-108` 与 `:179-206`）、`FairyBonusUI.cs`（节点星级徽章 `:139-173`）、`FairySelectUI.cs`（4 页签枚举 `:8-14`）、`RootUI.cs`（`SCGeneralQuestStart_0x17e` 处理 `:2637`）
  - 宝物类型对象：`source/Assembly-CSharp-firstpass/_Treasure.cs:71-77`（`type == 255` 空哨兵直接 return）
