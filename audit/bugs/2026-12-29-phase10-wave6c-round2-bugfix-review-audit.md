# Phase 10 / Wave 6C 第二轮代码审查报告（bugfix-review-loop · 只读复核）

- **复审日期**：2026-12-29
- **审查对象**：`E:\google\workspace\js\worktrees\wave-6c`（分支 `feat/wave-6c-guild-city`，HEAD = `7aea7d8adebcab20992646558125d9ba01ce79a9`，提交 `fix(wave-6c): 修复阶段审计缺陷并补全真实入口与幂等语义`）
- **本次复审的增量 diff**：`adccaf6..7aea7d8`（41 files changed，+3713 / −1517）；整支相对 `main`（`a1b9e2c`，merge-base 同）共 76 files
- **上一轮报告**：`E:\google\workspace\js\js-next\audit\bugs\2026-12-29-phase10-wave6c-bugfix-review-audit.md`（P0 = 2，P1 = 6，P2 = 10，共 18 项）
- **权威数据基线**：`E:\google\workspace\js\js-origin\extracted\tables\device\*.json`（2026-12-29 10:34 重导、已做 ZigZag 解码）。本轮逐字段复核 `data/tables/seed/wave6c-premium-quests.json` 的 4 张表与原表完全一致（9 / 2 / 3 / 6 行逐字段 `==`）。
- **审查模式**：只读复核（用户要求「只给落地报告，不修改代码」）。按 `bugfix-review-loop` §4 覆盖正确性 / 简化 / 设计适配性与需求边界三视角；未改任何业务代码、未提交 Git，仅新增本报告。
- **用户明确排除项（本轮不列为问题）**：`apps/server` 的 `wp9-hero-systems.json` 仍是旧版 `premium_quests` 数值，与 6C 新真源数值不同；两边通过同一 `row.id` 领奖键（`wp9_claims('premium_general_quest', rowId)`）保证不重复发奖。按用户指示，该遗留**不在本报告中展开**。

---

## 一、复审结论

- 一审 18 项：**16 项确认修复通过**；**2 项部分修复并留下残余问题**（P1-2、P1-6）。
- 本轮另发现：**1 项可复现的新增测试失败（P2）**、**1 项修复方案引入的兼容性风险（P2 观察）**、若干清理项（P3）。
- 总评：**有条件通过**。一审的两处 P0（主城驱怪不可达、赵云线末步双路死锁）、跨系统消费账本污染（P1-1）、巡查未购限次（P1-4）、同盟捐献错埋点（P1-5）等主要阻断均已真正闭环，且大多补齐了走真实接口的正反测试；但 **R2-1（P1）紫将里程碑资格判定与原版 `color >= 4` 不等价** 必须在合入前修正，R2-2 / R2-3 建议同批修复。

| 本轮编号 | 级别 | 关联一审项 | 一句话 |
| --- | --- | --- | --- |
| R2-1 | **P1** | 一审 P1-2 残余 | `ELIGIBLE_GENERAL_QUALITIES` 把 `PURPLE` 也算作「紫品及以上」，与 `PremiumUI.cs` 的 `color >= 4` 不等价：原版 color=3（重制版 `PURPLE`，48 名、含明月）被多算，里程碑可提前领取 |
| R2-2 | **P2** | 一审 P1-6 残余 | 战魂兑换特训符 `recordQuestEvent({ conditionType: 39 })` 未按任务粒度过滤，一次兑换同时推进/完成国家任务 `#3003 进贡历练`（应只对应 `#2006 历练兑换`） |
| R2-3 | **P2** | 本轮新增 | `wave6c-capital-monsters-ui.test.tsx:796` 新增用例在测试内动态 `import('../scenes/capital/CapitalScene')`，默认 5000ms 超时下**稳定失败**（单 worker / `-t` 单跑均 5.3–5.6s 超时） |
| R2-4 | **P2**（观察） | 一审 P1-3 修复方案副作用 | 与 WP21 共用 `wp9_claims` 后，玩家若已在 WP21 领过某行或交替领取，6C 线会在该步被 `EVENT_ALREADY_CLAIMED` 永久卡住（`step` 不前进，无对账/跳过机制） |
| R2-5 | **P3** | 清理 | 死导出 `premiumDateKey` / `PREMIUM_DAY_MS`；`player_premium_quests.claimed_at` 恒 0 的无消费读写；残留失效 `// ref:` 路径与过期注释 |

---

## 二、一审 18 项逐项复核表

| 编号 | 一审核心问题 | 7aea7d8 修复证据（路径相对 `worktrees/wave-6c`） | 复核结论 |
| --- | --- | --- | --- |
| P0-1 | 主城怪物用原版大场景坐标漂在岛外，0/5 可见；无兜底入口、无好友助战入口 | `data/tables/seed/wave6c-capital-monsters.json` 5 行新增 `island_position` / `island_rotation`（原 `position`/`rotation` 保留）；`apps/server/src/services/wave6c-capital-monsters.ts:157-160,196-211` 优先下发浮岛锚点并 `degToRadVec3` 转弧度；`CapitalMonsterEntryButton.tsx` + `CapitalScene.tsx:219-223` HUD 入口；`ModalHost.tsx:87-103,432-455` 注册 `capital-monsters` 模态；`FriendCardView.tsx:137-144` + `capital-monsters-bus.ts` 好友「助战主城」入口；`wave6c-capital-monsters-ui.test.tsx:698-897` 几何/相机投影/HUD→ModalHost/好友入口行为断言 | ✅ 修复通过 |
| P0-2 | 赵云线末步（id18）`254` 进度当钱包 `trySpend` 恒 0 死锁；无 `gold_cost` 拒绝 | `wave6c-premium-quests.ts:528-584`（254/缺省改为只读校验 `repos.wp9.quests` questId 100999 `progress >= need_amount`，不扣进度；255 才扣 `premium_quest_points`）；`:646-652` `gold_cost` 缺省明确拒绝（非 0 元免费）；`wave6c-premium-quests.test.ts:515-667` 用真实玩法（聚魂 `soul/harvest`、WP21 真实战斗积分 70）通关明月 1..3 + 赵云 4..8 并领紫将；`:450-469` 负例 | ✅ 修复通过 |
| P1-1 | 非元宝金额写入 `player_consume_ledger` 污染消费返利 | `wp12-content.ts` 删除 3 处 `recordPlayerConsumeInTx`（购槽/特训符/兑换，见 diff）；`p97-monetization-events.ts:461` `buildWallet`、`:783` `consumeStatsInTx` 增加 `spendKind = 'gold'` 过滤（3 个消费门槛 2509/2555/2609 均走 `consumeStatsInTx`）；`wave6c-patrol.test.ts:759-842` 正反测试（兑换 10000 战魂 + 铜钱购槽不计消费、不可领档；元宝消费达档可领、重复领取 409） | ✅ 修复通过 |
| P1-2 | 紫将奖励解锁条件、逐档粒度、账号级次数全错、双线翻倍 | `wave6c-premium-quests.ts:354-396,679-724` 改为账号级 `wp9_claims('premium_purple_gen','1'/'2'/'3')` 逐档领取、与线通关解耦、两线共用、三档封顶；`wave6c-premium-quests.test.ts:775-844` 覆盖三档逐档（9/10/30 → 灵兽仙果 10 / 强化石 100 / 铭石 1000）、跨线、三档后拒绝。**但 `:57-58` 的 eligible quality 集合包含 `PURPLE`，与 `PremiumUI.cs:4372-4379` 的 `color >= 4` 不等价 → 见 R2-1** | ⚠️ **部分修复**（R2-1） |
| P1-3 | 平行重复实现 `premium_quests` 9 行，同表行最多重复领 3 次 | `wave6c-premium-quests.ts:419-440` `reserveClaim` 写 `wp9_claims('premium_general_quest', String(row.id))`（与 WP21 同一 claimKind/claimKey，SQLite/PG 均有唯一索引）；`advancePremiumQuest`（:612）/ `payPremiumQuestWithGold`（:653）先占键；`wave6c-premium-quests.test.ts:697-773` 双向去重（WP21 先领→6C 拒绝；6C 先领→WP21 拒绝，均不扣费不发奖） | ✅ 修复通过（附带观察 R2-4） |
| P1-4 | 未购槽位玩家被强加每日 1 次派发上限 | `wp12-content.ts:1618-1637` 仅 `purchased > 0` 才启用每日上限；`:2164-2170` `dailyLimitEnabled` / `dispatchesRemainingToday` 同步修正；`Wave6cPatrolSections.tsx:147-150` 文案；`wave6c-patrol.test.ts:362-440` 未购同日 3 次顺序派发成功、购 2 槽限 2 次、再购 4 槽恢复 | ✅ 修复通过 |
| P1-5 | 同盟捐献 GOLD 推进珠宝任务、一次捐完成师门+国家两套任务；测试反锚定 | `wp13-guild-nation.ts:1455-1466` 删除 `conditionType` 2/6/7 上报，只保留 `activityId: 20` 按次计数；`wave6c-quest-conditions.test.ts:250-315` 断言同盟捐铜钱/灵气/元宝后 2001/3001/2002/3002/2004/3004 进度 0、活跃行为计数 3 | ✅ 修复通过 |
| P1-6 | 「未覆盖 23→0」靠自证常量数组；type 39 被错标不可达；console.warn 副作用 | `quests.ts` 删除 `SNAPSHOT_DERIVED/EVENT_DRIVEN/UNREACHABLE` 三个常量与 `warnConditionTypeOnce`，`deriveQuestProgress` `default` 直接 `return 0`（diff）；`wp12-content.ts:2444-2450` `exchangeWp12TrainingTalisman` 同事务上报 `conditionType: 39, delta: costPaid`；`wave6c-condition-map.md` 更新为 12+23+3+2；测试 `wave6c-quest-conditions.test.ts:170-248` 走真实兑换接口断言 2003/2006 进度封顶 1000。**但 type 39 上报会同时推进 `#3003 进贡历练`（idquest_type=5 国家任务），测试未覆盖 → 见 R2-2** | ⚠️ **部分修复**（R2-2） |
| P2-1 | `date_key` 写成 epoch 天数 `"20453"` | `wave6c-premium-quests.ts:223` 与 `wave6c-guild-boss.ts:496` 改 `utcDay(now)`；测试 `wave6c-premium-quests.test.ts:669-695`、`wave6c-guild-boss.test.ts:298+` 断言 `/^\d{4}-\d{2}-\d{2}$/` 及跨日更新 | ✅ 修复通过 |
| P2-2 | 特训符门禁锁前读写绝对值、幂等键复用旧计数并吞冲突 | `wp12-content.ts:2074-2108` 新增 `runRawAffecting` / `decrementInventoryAtomic`（`quantity >= N` 条件式相对扣减）；`:2339-2395` 门禁内先 `players.findByIdForUpdate`，扣减校验影响行数；`wave6c-patrol.test.ts:687-741` 并发 2 请求仅 1 成功、库存不为负、账本为空 | ✅ 修复通过 |
| P2-3 | `guild-tasks` 丢 `resetPeriod`；`guild_boss_hits` 累计值配日切 claimKey；测试绕过 HTTP | `wave6c-guild.schema.ts:40-62` 新增 `GuildTaskResetPeriodSchema`（DAILY/WEEKLY/NONE，默认 DAILY）；`data/tables/seed/guild-tasks.json` 4 行补 `resetPeriod: DAILY`；`wp13-guild-nation.ts:720-760` 周期键（utcDay / ISO 周 / ALL）；`:761-861` 按 (metric, resetPeriod) 计算，`guild_boss_hits` 改读 `guild_boss_records.created_at`；`claimGuildTask:1560-1577` 用同一周期键；`wave6c-guild-tasks.test.ts:343-718` HTTP 闭环（自定义目录注入、DAILY/WEEKLY/NONE 时钟测试） | ✅ 修复通过 |
| P2-4 | `practiceReward` 死配置；道具描述谎称任务 2006 产出 | `wave6c-patrol.schema.ts`、`wave6c-patrol.json`、`wp12-content.ts` 删除 `practiceReward`/`sourceQuestId`；`items.json:1107` 描述改为「每日免费特训次数用完后消耗：每次练功房特训消耗 1 张特训符；可通过战魂兑换获得。」；`wave6c-patrol.test.ts:743-757` 断言 | ✅ 修复通过 |
| P2-5 | 黑市 `refreshHours` 不参与过期判断，<24h 产生过去时间 | `wp7-shops.ts:1016-1034` `blackMarketCycle`（`periodIndex = floor(now/periodMs)`，`expiresAt = periodStart + periodMs`，恒 `> now`），周期索引混入 seed 与 `stockId`；`wave6c-patrol.test.ts:1108+` `refreshHours=6` 跨周期换货/限购重置测试 | ✅ 修复通过 |
| P2-6 | UI 显示 `#255/#18` 枚举黑话、文案与扣费不符；`quest_lines` 44/138 绑错武将 | `wave6c-premium-quests.schema.ts:61-94` 步骤新增 `needKind/needLabel/awardKind/awardLabel`；`wave6c-premium-quests.ts:245-305` 采用共享 `resolveTreasureReward` 中文标签（紫魂/橙魂/强化石/声望…）；seed `quest_lines` 改 22（明月）/69（赵云）并由 `resolveLineDefs:165-170` 对照 `heroes.json` 名称强校验；`PremiumQuestPanel.tsx` 全部改用服务端标签 | ✅ 修复通过 |
| P2-7 | 特训符提示接口挂 Lv5 `city-patrol` 门禁，Lv1–4 被扣符无提示 | `routes/wp12-content.ts:225-229` 改 `requireAuth(ctx)`；`wave6c-patrol.test.ts:668-685` Lv1 玩家 GET 返回 200 且 `freeRemaining=3` | ✅ 修复通过 |
| P2-8 | 抽奖大样本容忍带 ±620 过宽，权重减半仍通过 | `wave6c-guild-lottery.test.ts:346-380` 容忍带改 `max(6σ, 期望×8%)`，并加两条变异自检（ratio 10→5、全命中一行必须被拒绝）；期望序列用测试侧独立 `mulberry32Ref` 不复用被测 `createSeededRng` | ✅ 修复通过 |
| P2-9 | 精确 JSX 源码字符串断言；`// ref:` 路径不存在/指向自写文档/被测输出 | 客户端测试改为真实渲染/行为断言（HUD 按钮→ModalHost、好友卡→模态、几何/相机投影、组件渲染输出等）；服务端 ref 改指原表/原版行号/任务单。**残留 1 处**：`wave6c-boss-and-premium-ui.test.tsx:126` 仍写 `// ref: data/tables/extracted/device/premium_quests.json`（本仓不存在 `data/tables/extracted/`）；`docs/plans/wave6c-condition-map.md:4` 同旧路径 | ✅ 修复通过（P3 残留，见 R2-5） |
| P2-10 | 好友助战超 5 次被抛 CONFLICT 拒战，与文案 20186 自相矛盾 | `wave6c-capital-monsters.ts:784-800,861-926` 超限仍可协助击杀（`rewardBlocked=true`、`message='协助击杀已达5次，不再获得奖励'`、`rewards=[]`）；schema 新增 `rewardBlocked/message`；`CapitalMonstersPanel.tsx` 文案与 `canAssistMonster` 改「存活即可协助」；`wave6c-capital-monsters.test.ts:804+` 第 6 次成功击杀不发奖断言 | ✅ 修复通过 |

**统计**：18 项中 **16 项修复通过**，**2 项部分修复**（P1-2 → R2-1；P1-6 → R2-2）。

---

## 三、本轮发现详述

### 【R2-1】P1（P1-2 残余）：紫将里程碑「紫品及以上」判定把 `PURPLE` 算入，与原版 `color >= 4` 不等价，门槛低一档

**位置**
- `apps/server/src/services/wave6c-premium-quests.ts:57-58`
  ```ts
  /** 原版武将品质 color>=4：重制版 quality 枚举 PURPLE/GOLD/RED/GOD（seed/heroes.json）。 */
  const ELIGIBLE_GENERAL_QUALITIES = new Set(['PURPLE', 'GOLD', 'RED', 'GOD']);
  ```
- 同文件 `:361-366` `buildMilestone`：`repos.heroes.listByPlayer(playerId)` 逐条查 `tables.heroesById.get(hero.templateId).quality`，命中 `ELIGIBLE_GENERAL_QUALITIES` 即 `owned += 1`
- 同文件 `:392` `canClaim: nextTier !== null && owned > claimedTiers`；`:700-705` 领取前 `ownedEligibleGenerals <= claimedTiers` 拒绝

**原版与数据事实（逐条可复核）**
1. 原版 `js-origin/source/Assembly-CSharp/PremiumUI.cs:4372-4379` `cs_premium_gen()`：
   `foreach (FormGeneral value in Global.character_.form_generals_.Values) { if (value.template.color >= 4 && value.idgeneral_template != 0) num++; }`，仅当 `num > purple_gen_award` 才发 `CSPremiumGen_0x338`（一次一档）。
2. 原版 `general_templates.json` 与重制版 `data/tables/seed/heroes.json` 的 `quality` 是按颜色一一对应的（全量 448 → 421 条交叉统计，逐档完整命中，无混杂）：

   | 原版 `color` | 重制版 `quality` | 交叉条数 | 样例 |
   | ---: | --- | ---: | --- |
   | 1 | BLUE | 234 | hero_gen_23 清风 |
   | **3** | **PURPLE** | **48** | **hero_gen_22「明月」color=3 → quality=PURPLE** |
   | **4** | **GOLD** | **64** | hero_gen_69「赵云」color=4 → quality=GOLD；hero_gen_67 关羽、hero_gen_68 张飞 |
   | 5 | RED | 3 | hero_gen_212 关圣帝君、hero_gen_247 二郎真君、hero_gen_1220 斗姆元君 |
   | 7 | GOD | 70 | hero_gen_211 明月仙子、hero_gen_234 赵子龙 |

   即原版 `color >= 4` 对应重制版 **`GOLD / RED / GOD`**（137 名），**不含 `PURPLE`（原版 color 3，48 名）**。

**影响**
- `ownedEligibleGenerals` 虚高：把 `PURPLE` 一级（48 名武将，含 3 步明月线可得的 211 系与主角初期常见将）全部计入。举反例：只拥有 1 名 `PURPLE`（例如明月，原版 color=3）的新号，`owned=1 > claimedTiers=0` → `canClaim=true`，可领第 1 档（灵兽仙果 ×10）；原版 `color >= 4` 时 `num=0`，应该 **不可领**。
- 三档门槛依次都被放宽一档；对 `ownedEligibleGenerals` 的展示也向玩家给出与规则不符的人数。
- **测试为何没拦住**：`wave6c-premium-quests.test.ts:775-844` 只验证「拥有 ≥3 名武将时可逐档领完三档、两线共用、三档后拒绝」，没有「仅 BLUE/PURPLE（无 GOLD+）时 `canClaim=false`、`claim` 返回 `PREREQUISITE_NOT_MET`」的负向用例；`wave6c-boss-and-premium-ui.test.tsx` 仅用 mock `ownedEligibleGenerals` 验证 UI 文案，不覆盖真实判定。
- 文档同错：`docs/plans/WAVE-6C-TASK-LIST.md` 附录 A.2 也写成 `quality PURPLE/GOLD/RED/GOD`，修复时须同步。

**最小修复建议**
- `ELIGIBLE_GENERAL_QUALITIES` 改为 `new Set(['GOLD', 'RED', 'GOD'])`（或直接以原版 `color >= 4` 判定，避免二次枚举名漂移）；修注释、附录 A.2 与 `packages/shared/src/schemas/wave6c-premium-quests.schema.ts:112` 的注释。
- 补负向测试：新号（或只有 BLUE/PURPLE 武将的账号）`GET state` `ownedEligibleGenerals` 不含 PURPLE、`canClaim=false`；`POST /:line/claim` 返回 `PREREQUISITE_NOT_MET` 且不写 `wp9_claims`；拥有第 1 名 GOLD 后可领第 1 档。

---

### 【R2-2】P2（P1-6 残余）：历练兑换上报 `conditionType: 39` 未按任务粒度过滤，一次兑换同时完成国家任务 `#3003 进贡历练`

**位置**
- `apps/server/src/services/wp12-content.ts:2444-2450`（`exchangeWp12TrainingTalisman` 事务内）：
  ```ts
  await recordQuestEvent(repos, ctx.tables, playerId, { conditionType: 39, delta: costPaid, now });
  ```
- `apps/server/src/services/quests.ts:908-921` `recordQuestEvent`：对 `index.parity.quests` 只按 `def.condition_type !== conditionType` 过滤，对该类型下**所有** `idquest_type` 的任务行统一 `upsertProgress` 累加 `delta`（封顶 target）。

**原表/数据依据（重导后）**
- `js-origin/extracted/tables/device/quests.json` 中 `condition_type = 39` 共 3 条：
  - `#2003`（`idquest_type: 3` 师门任务）`向师门捐献1000历练`
  - `#2006`（`idquest_type: 3` 师门任务）`用1000历练向师门换取特训符。` ← 与本次兑换动作真正对应
  - **`#3003`（`idquest_type: 5` 国家任务）`向国家捐献1000历练`** ← 与兑换无关
- `quests-parity.json` 中 3003 的 reward：`questRewards` id 10113 `reward_type: 19`（原版 `treasure_types` 19 = `nation_reputation` 军衔值）。
- 兑换比 `wave6c-patrol.json` `trainingTalisman.exchange`：1000 战魂 → 1 张特训符；`target = ceil(2000/2) = 1000`。因此一次 `quantity=1` 兑换即可把 2003/2006/**3003** 三者同时推到 `progress=1000 → COMPLETE → claimable`。

**影响**
- 玩家用 1000 战魂换特训符（师门行为）会**同时白拿「国家任务·进贡历练」的奖励**（军衔值），与本轮 P1-5 批评的「同盟捐献 → 同时完成师门+国家任务」是同一类归属错误；原版 3003 需「向国家捐献 1000 历练」才应推进。
- 与 P1-5 修复不对称：同盟捐献的错埋点删掉了，但 39 的全局上报把 3003 又带上了。
- **测试为何没拦住**：`wave6c-quest-conditions.test.ts:170-248` 断言了 2003/2006 完成，负向只检查了 2001/2002/2004 为 0（`:241-244`），恰好没查 3003；实际上同文件 `fetchQuests` 能取到 3003（同文件的师门/国家任务测试都取到 3001/3002/3004），却未断言。

**最小修复建议**
- 给 `recordQuestEvent` 增加可选的 quest 粒度过滤（如 `questIds?: number[]` 或 `idquestType?: number`），`exchangeWp12TrainingTalisman` 只上报 `#2006`（`questIds: [2006]` 或 `idquestType: 3` 中再排除捐献类）；不要把 39 的全局广播当「已接通」。
- 或拆成明确语义：`#2006` 兑换在 `exchangeWp12TrainingTalisman` 上报；`#2003/#3003`（师门/国家捐献历练）待对应捐献接口落地再接。
- 补测试：`quantity=1` 兑换后 `#3003` 进度保持 0 / 不可领；仅 `#2006` 达 1000 COMPLETE；并同步更新 `wave6c-condition-map.md` 的 39 行（当前写「事件埋点」并列出 3 个任务）。

---

### 【R2-3】P2（新增）：客户端新增用例动态导入 `CapitalScene` 在默认 5000ms 超时下稳定失败

**位置**
- `apps/client/src/__tests__/wave6c-capital-monsters-ui.test.tsx:796-800`：
  ```ts
  it('主城场景模块导出同一 HUD 入口组件（CapitalScene 复用，不另造入口）', async () => {
    const sceneModule = await import('../scenes/capital/CapitalScene');
    expect(sceneModule.CapitalMonsterEntryButton).toBe(CapitalMonsterEntryButton);
    expect(typeof sceneModule.CapitalScene).toBe('function');
  });
  ```
- `apps/client/vite.config.ts` 未配置 `test.testTimeout`，使用 Vitest 默认 **5000ms**。

**实测证据（本机复现 3 次）**
- 4 文件并行跑（`--maxWorkers=4`）：`wave6c-capital-monsters-ui.test.tsx` 33 tests | 1 failed，即本用例 `Test timed out in 5000ms`（耗时 5337ms）；其余 32 条通过；另外 3 个客户端 wave6c 测试文件全过（总计 77 passed / 1 failed）。
- 单 worker 复跑整文件（`--maxWorkers=1`）：仍 `1 failed | 32 passed`，本用例 5576ms 超时。
- 仅跑本用例（`-t "主城场景模块导出同一 HUD 入口组件"`）：仍 `Test timed out in 5000ms`（整次 5.59s）。
- 原因：`CapitalScene` 动态导入会首次加载 three.js / R3F / 场景组件图，模块转换+求值在本机约 5.3–5.6s，超过默认 5s；与并发负载无关（单跑同样失败）。生成的文件/用例通过是大概率成立（导出确实存在），但**在当前环境是一条稳定的红测**。

**最小修复建议**
- 二选一：① 给该用例加显式超时（`it('...', async () => {...}, 20_000)`，同仓库其它重模块用例惯例）；② 把该断言改为顶部静态 `import { CapitalScene, CapitalMonsterEntryButton } from '../scenes/capital/CapitalScene'`（成本计入 collect，不占 5s 用例配额），或去掉对整场景模块的动态导入断言（该用例仅验证导出同一组件，也可由 `CapitalScene.tsx:42-44` 的 `export { CapitalMonsterEntryButton }` 静态检查/直接导入组件代替）。
- 另：本轮服务端 8 文件并行跑也出现「每个文件首条用例 30s 默认超时」（详见第四节），虽单 worker 全部通过，但说明**首测超时余量对机器负载敏感**；建议给这些含 `createTestApp` 的首条用例显式放宽超时（如 60s），避免全量 `--maxWorkers=10` 时偶发红。

---

### 【R2-4】P2（观察，一审 P1-3 修复方案副作用）：与 WP21 共用 claim 账本后，已被 WP21 领过的行会让 6C 线永久卡在当前步

**位置与链路**
- `wave6c-premium-quests.ts:609-613`：`advancePremiumQuest` 读 `state.step` → 取 `def.steps[state.step]` → `reserveClaim(..., CLAIM_KIND_GENERAL, String(row.id))`；若该 `row.id` 已在 `wp9_claims('premium_general_quest', rowId)`（由 WP21 `POST /api/v1/general-quests` → `hero-systems.ts:2540-2571` `handlePremiumQuestAction` 写入）→ 抛 `EVENT_ALREADY_CLAIMED`（`reserveClaim:437-439`），**`state.step` 永远不前进**。
- WP21 旧链是 main 上已存在、玩家可达的入口（`routes/heroes-growth.ts:491-514` `POST /general-quests`），并非测试专用。

**触发场景（确定性）**
1. 老玩家此前用 WP21 领过原表行（如 row 2），之后打开 6C 明月线：`step=0` → `advance` row 1 成功（若 row 1 未领）；下一步 row 2 → `EVENT_ALREADY_CLAIMED` → 卡在 `step=1`；`completed` 永不为 true。
2. 玩家交错领取：6C 领 1、2 → WP21 领 3 → 6C 领第 3 步（row 3）被拒 → 明月线永远停在 2/3。
3. 反向：WP21 领 1..8 后 6C `zhaoyun` 永远卡在 step 0。

**影响**：不造成重复发奖（去重是对的），但 6C 的「明月/赵云任务线可完整推进到 `quest_maxstep`」验收对新老混合玩家不成立；界面会显示「当前第 2 步」且每次点击报「该奖励已领取，不可重复领取」，无任何客服/产品层面的出路。严格说这是修复方案（共享 claim 键）留下的状态机不一致，而不是一审原问题本身。

**最小修复建议**
- 在 `advancePremiumQuest` / `payPremiumQuestWithGold` 推进前，对 `row.id` 先查 `wp9_claims('premium_general_quest', rowId)`：若已存在（即前入口已发过奖），**跳过扣费与发奖，仅 `state.step += 1` 写入进度**（视为该步已完成），并在响应/状态里标记为「已在前入口领取」；或提供一次性 `sync` 接口。
- 或者最简：在 `state` 响应中返回 `blockedByLegacyClaim` 并允许前端「同步已完成步骤」。
- 补测试：WP21 领过 row 1 的玩家，6C `state` 可推进（不重复发奖、不扣费）到 row 2。

---

### 【R2-5】P3（清理项，不阻塞）

1. **死导出**：`wave6c-premium-quests.ts:726-732` 的 `premiumDateKey(now)` 与 `PREMIUM_DAY_MS` 全仓（`git grep -E 'premiumDateKey|PREMIUM_DAY_MS' apps packages`）零引用；注释「保留 DAY_MS 常量供未来周期任务引用」属于无消费方代码，应按 `bugfix-review-loop` §3 清理（连 `DAY_MS` 常量如无其它用也可删）。
2. **`player_premium_quests.claimed_at` 恒 0 冗余读写**：P1-2 改为 `wp9_claims('premium_purple_gen', num)` 后，`QuestRowState.claimedAt`（`:185`）、`readLineState` 读 `claimed_at`（`:195,211`）、`writeLineState` 写 `claimed_at`（`:232-239`）没有任何路径再将其置非 0；属于契约列仍在但代码层已死的读写（可保留列不动，仅清理代码内字段或注明语义）。
3. **残留失效 `// ref:` 路径**：`apps/client/src/__tests__/wave6c-boss-and-premium-ui.test.tsx:126` 仍写 `// ref: data/tables/extracted/device/premium_quests.json ...`（本仓无 `data/tables/extracted/`，正确路径为 `js-origin/extracted/tables/device/premium_quests.json` 或 `data/tables/seed/wave6c-premium-quests.json`）；`docs/plans/wave6c-condition-map.md:4` 同样引用 `data/tables/extracted/device/quest_condition_types.json`。P2-9 的收尾项。
4. **过期注释**：`packages/shared/src/schemas/wave6c-guild.schema.ts:24-25` 仍描述 `guild_boss_hits：... guild_boss_damage.hits 合计（... date_key ...）`，而同文件实现（`wp13-guild-nation.ts:828-858`）已改读 `guild_boss_records.created_at`；注释与实现不一致（不影响功能，易误导后来者）。
5. **`docs/plans/wave6c-condition-map.md:33-35` 的 2/6/7 行「未接通」描述**与 P1-5 修复一致 ✓；但 39 行仍写「事件埋点」并列出 2003/2006/3003 三个（见 R2-2 的文档更正）。

---

## 四、实测验证证据（严格串行、未并发跑门禁）

按 `docs/AGENTS.md` §5.6「禁止 typecheck / test / build 并发，必须单包串行且 `--maxWorkers <= 10`」执行。日志均在仓库外 `%TEMP%\wave6c-round2-gates\`，worktree `git status --porcelain=v1` 结束为空（0 修改）。

### 4.1 构建与类型检查（顺序执行）

| 顺序 | 包 / 命令 | 结果 | 耗时 |
| --- | --- | --- | --- |
| A | `pnpm --filter @js/shared build` | rc=0 通过 | 80.9s |
| B1 | `pnpm --filter @js/shared typecheck` | rc=0 通过 | 75.5s |
| B2 | `pnpm --filter @js/server typecheck` | rc=0 通过 | 130.3s |
| B3 | `pnpm --filter @js/client typecheck` | rc=0 通过 | 154.5s |

### 4.2 服务端定向测试（8 个 wave6c 文件，共 66 条用例）

| 运行方式 | 结果 | 说明 |
| --- | --- | --- |
| `vitest run <8 files> --maxWorkers=10` | **58 passed / 8 failed** | 8 条失败**全部是每个文件的首条用例** `Test timed out in 30000ms`（8/8），**0 条断言失败**；`collect 4665.12s`（每个 worker 收集 ~466s） |
| `vitest run <8 files> --maxWorkers=4` | **59 passed / 7 failed** | 同样 7 条均为文件首条用例 30s 超时（第 8 个 quest-conditions 过了），0 断言失败；`collect 2159.76s` |
| 单 worker `wave6c-quest-conditions.test.ts` | **4/4 通过**（126.6s，首条 12.0s） | 证明 30s 超时是并行收集/首测争抢导致，不是逻辑失败 |
| 单 worker `wave6c-premium-quests.test.ts` | **8/8 通过**（137.4s，首条 12.1s，总 tests 28.0s） | 关键 P0-2/P1-2/P1-3/P2-1/P2-6 验证文件 |
| 单 worker `wave6c-patrol.test.ts` | **14/14 通过**（166.8s，首条 19.6s，总 tests 27.9s） | 关键 P1-1/P1-4/P2-2/P2-4/P2-5/P2-7 验证文件 |
| `--maxWorkers=4 --testTimeout=120000`（剩余 5 文件：capital-monsters / guild-boss / guild-lottery / guild-tasks / guild-tree） | **5 files passed / 40 tests passed**（0 failed） | 放宽首测超时后 100% 通过（Duration 466.53s，collect 1242.02s，tests 180.32s） |

**汇总**：服务端 8 个 wave6c 文件 66 条用例在足够超时余量下 **66/66 全部通过**（单 worker 跑 26 条：quest-conditions 4 + premium-quests 8 + patrol 14；`--maxWorkers=4 --testTimeout=120000` 跑剩余 5 文件 40 条）；两次默认 30s 超时的并行跑中，**除 7–8 条文件首测超时外无任何断言失败**。

**归因**：本机当时 CPU 有其它常驻 Node/服务进程持续占用，多 worker 并行 `collect`/首测被拉长（单文件独立 collect ~102–132s，4 worker 合计 collect 2159s 即单 worker ~540s，约 4–5 倍）；首条用例通常包含 `createTestApp()` 首次装载全部表数据，冷启动本身 12–20s，被争抢放大到 >30s。所有此类失败均只发生在文件首条用例，同文件其余用例（含同样需要 app 的用例）均通过。

### 4.3 客户端定向测试（4 个 wave6c 文件，共 78 条用例）

| 运行方式 | 结果 | 说明 |
| --- | --- | --- |
| `vitest run <4 files> --maxWorkers=4` | **77 passed / 1 failed** | 唯一失败为 `wave6c-capital-monsters-ui.test.tsx:796`「主城场景模块导出同一 HUD 入口组件」`Test timed out in 5000ms`（5337ms）→ **R2-3** |
| 单 worker `wave6c-capital-monsters-ui.test.tsx` | 32 passed / 1 failed | 同一用例 5576ms 超时（仍失败） |
| 单 worker `-t "主城场景模块导出同一 HUD 入口组件"` | 0 passed / 1 failed（32 skipped） | 仍 5.59s 超时 → **不是负载问题，稳定复现** |

### 4.4 补充运行记录

- 剩余 5 个服务端文件用 `--maxWorkers=4 --testTimeout=120000`：`Test Files 5 passed (5)`、`Tests 40 passed (40)`、`Duration 466.53s (transform 13.38s, collect 1242.02s, tests 180.32s, prepare 52.28s)`，0 failed（日志 `%TEMP%\wave6c-round2-gates\C1f-server-remaining5-timeout120.log`）。
- 未跑三包全量 Vitest（机器负载/时间限制）；上一轮全量记录见一审报告第五节（服务端 482 passed / 4 skipped；客户端 2 个失败为 `ws.test.ts` CloseEvent 环境问题与 `wave-a2-vfx-sfx` 满载偶发超时）。本轮修改面（`p97-monetization-events.ts` 的 ledger 过滤、`quests.ts` 删除常量与 warn、`hero-systems.ts` 仅导出改 `export`、`wp13-guild-nation.ts`、`wp7-shops.ts`）可能影响其它 e2e（如 `p97-monetization-events.e2e.test.ts`、`wp9-hero-systems.e2e.test.ts`、`wp13-guild-nation.e2e.test.ts`、`quests*.test.ts`），建议修复方按原门禁跑三包全量确认。

---

## 五、核对通过 / 做得好的部分（确认修复或未误伤）

1. **新真源修正彻底**：`wave6c-premium-quests.json` 4 张表与 2026-12-29 10:34 重导的 `js-origin/extracted/tables/device/{premium_quests,premium_general_quests,premium_purple_gens,premium_quest_news}.json` 逐字段 `==`（9/2/3/6 行）；`quest_lines` 22/69 并与 `heroes.json` 名称校验（`resolveLineDefs:165-170`）；旧错值（44/138、非连续步距、`type 18/20/60`）全部清除；文档附录 A 已改写。
2. **P0-2 的真实链路测试**：`wave6c-premium-quests.test.ts:515-667` 不直接写钱包：用真实 `soul/harvest` 拿 6000 紫魂（60 次限定模式 9）、`admin/grant` 合法运营通道准备货币/道具、`WP21 真实活动战斗` 累计 70 积分（跨日恢复体力后完成赵云 8），验证 4-8 元宝档、无元宝档禁用、两线完成与紫将领取、重复推进拒绝；测试还断言 `wp9_claims` 恰好 8 条 `premium_general_quest`。
3. **P0-1 的真实行为测试替代源码字符串**：`wave6c-capital-monsters-ui.test.tsx:698-756` 用 `three` `PerspectiveCamera`（真实 fov 46、位置 0,7.55,22.2、lookAt 0,2.45,0）在 16:9 与 4:3 断言 5 个 `island_position` 锚点 NDC 在视锥内；`:715-736` 断言 5 点都在 `ISLAND_RADIUS=11.5` 内、高度 0、按角度 → 弧度、与全部建筑/席位/事件点占地保持 >0.3 间距；`:770-895` 断言 HUD 按钮点击 → `useUiStore` → `ModalHost` 真实渲染 overlay/panel，以及好友卡片按钮→模态携带 `initialFriendId` → ModalHost 面板参数契约；`wave6c-capital-monsters.test.ts:282-320` 断言服务端下发 `island_position`、rotation 弧度、在岛内且避让 18 个占地。
4. **P1-1 深度防御**：除 6C 三处非元宝写入全部移除（diff 确认 `wp12-content.ts` 不再 import `recordPlayerConsumeInTx`）外，下游 `buildWallet` / `consumeStatsInTx` 统一按 `spendKind='gold'` 过滤（3 个消费门槛 `claimConsumeRank`/消费抽奖/消费次数均经 `consumeStatsInTx`）；`wave6c-patrol.test.ts:759-842` 用真实 liveops state/claim 端点正向验证「非元宝不计、元宝达 200 可领第 1 档、重复领 409」。
5. **P1-3 去重**：SQLite 与 PG 的 `wp9_claims` 均有 `(player_id, claim_kind, claim_key)` 唯一索引（`wp9-hero-systems.schema.ts:199,383`）；`reserveClaim` 用 `ON CONFLICT DO NOTHING` + 回查 id 归属，与 WP21 完全同键同值（`String(row.id)`）；双向测试均证明不重复扣费/发奖。且 `advancePremiumQuest` / `payPremiumQuestWithGold` 先锁 `players` 行（`findByIdForUpdate`）再 `reserveClaim`，同玩家并发安全。
6. **P1-4/P1-5/P1-6/P2-x 的测试质量**：P2-3 resetPeriod 测试用真实 HTTP 时钟覆盖 DAILY 跨日归零、WEEKLY 按 ISO 周（2026-W53 → 2027-W01）、NONE 终身一次（含 `AL:`、`YYYY-Www:` claimKey 断言）；P2-5 黑市 `refreshHours=6` 跨周期换货/旧 stockId 不可购；P2-8 容忍带 6σ + 变异自检（ratio 减半、全命中都必须被拒绝）；P2-10 第 6 次协助 `won=true / rewardBlocked=true / rewards=[] / monster defeated` 且 `assists` 计数 6。
7. **未误伤（复核确认）**：
   - `questTargetFromCondition` 的 `ceil(param1/2)` 仍正确：`quests-parity.json` 存的是旧未解码 raw（`#2003/#2006/#3003` 的 `condition_param1=2000`），重导后的 `js-origin quests.json` 为 `1000`，换算结果一致。
   - `wave6c-patrol.json` `buyPatrolSlots` 仍是 `slot 2/4/6/8`（与重导 `buy_patrol_slots.json` 一致，未因任务单括号误写而误改）。
   - `recordQuestEvent` 对 type 39 的 `delta = costPaid`（1000×quantity）按 `target` 封顶（`quests.ts:918-920`），二次兑换不超发（测试 219-239 覆盖）；按 `refresh_type` 周期键处理、已领任务跳过。
   - `wp7-shops` 黑市 `blackMarketCycle` 24h 周期 `floor(now/86400000)` 与 UTC 日切等价；`refreshHours` 非 24 时 `expiresAt = periodStart + periodMs > now` 恒成立；`stockId` 包含 `periodIndex` 使限购计数自动换新（同一 UTC 日内、不同 6h 周期亦换新）。

---

## 六、已排除 / 不列入本轮的问题

1. **（用户指示排除）`wp9-hero-systems.json` 旧版 `premium_quests` 数据与 6C 新真源数值差异**——按用户明确指示不列入、不展开；两边通过同一 `row.id` 的 `wp9_claims('premium_general_quest', rowId)` 去重。
2. `recordQuestEvent` 的 type 39 触发 #2003/#2006 两个师门任务：`#2006` 是兑换本体，`#2003`（向师门捐献历练）在同一师门上下文下是否算同义，留给产品确认；本报告只把 **`#3003`（国家任务）** 列为确定的 R2-2 问题。
3. `wave6c-quest-conditions.test.ts` 引用 `data/tables/extracted/device/quest_condition_types.json`（文档顶部 `wave6c-condition-map.md:4`）旧路径已记录在 R2-5；不作为新的功能问题。
4. WP21 的 `handlePremiumQuestAction` 行为（旧数据、旧进度）本身未改、未引入回归——本轮只把与 6C 共存产生的状态机卡步作为 R2-4 观察。
5. 本轮**不重复**列出一审已确认无误的项目（ZigZag、`buyPatrolSlots` 2/4/6/8、`player_friend_monster_assists` 等预建表契约），见一审报告第六/七节。

---

## 七、建议的最小修复顺序（复审门禁）

1. **R2-1（P1，必须）**：`ELIGIBLE_GENERAL_QUALITIES` 改为 `['GOLD','RED','GOD']`；同步注释/文档；补「仅有 BLUE/PURPLE 不可领」负向测试。
2. **R2-2（P2）**：`recordQuestEvent` 支持任务粒度过滤，兑换只报 `#2006`；补「兑换不推进 #3003」断言。
3. **R2-3（P2）**：给 `wave6c-capital-monsters-ui.test.tsx:796` 加显式超时（`, 20_000`）或改静态导入；服务端文件首条用例亦建议显式放宽超时，降低并行门禁偶发红。
4. **R2-4（P2 观察）**：`advancePremiumQuest` 对已存在于 `wp9_claims` 的行做「已领跳过、只推进 step 不再发奖」；或明确接受限制并 UI 提示。
5. **R2-5（P3）**：删除 `premiumDateKey`/`PREMIUM_DAY_MS` 与 `claimed_at` 死读写；修正残留失效 ref 路径/过期注释。

**复审门槛**：修复后按 `docs/AGENTS.md` §5.6 串行跑 `@js/shared build` + 三包 `typecheck` + 三包全量 Vitest（`--maxWorkers=10`，注意本轮观察到的首测 30s / 默认 5s 超时余量问题），对本报告 5 项给出通过/反驳证据；不要修改或绕过既有断言来迁就实现。

---

## 八、修复记录（2026-12-29 第三轮，用户授权直接修复 R2-1～R2-5）

用户确认排除 `wp9-hero-systems.json` 旧版数据遗留并授权直接修复后，在 `worktrees/wave-6c` 工作区落地以下修复（**未 commit**，工作区改动 11 个文件）。

| 编号 | 状态 | 修复内容 | 涉及文件 |
| --- | --- | --- | --- |
| R2-1 | 已修复 | `ELIGIBLE_GENERAL_QUALITIES` 改为 `GOLD/RED/GOD`（剔除 PURPLE）；`buildMilestone` 跳过 `hero.isMainHero`（对照 `PremiumUI.cs:4372-4378` 发现原版 `idgeneral_template != 0` 亦不计主角 `hero_main`，修复时一并收口）；同步 schema/任务清单注释。新增用例：新号初始可计 2 名（主角不计）→ 真实招募新 PURPLE 不增加计数 → 领完 1/2 档后第 3 档 `PREREQUISITE_NOT_MET` 且不写 claim `'3'` → 对照组再获 1 名 GOLD/RED/GOD 后可领第 3 档。 | `apps/server/src/services/wave6c-premium-quests.ts`、`packages/shared/src/schemas/wave6c-premium-quests.schema.ts`、`docs/plans/WAVE-6C-TASK-LIST.md`、`apps/server/src/__tests__/wave6c-premium-quests.test.ts` |
| R2-2 | 已修复 | `QuestEventInput` 新增可选 `questIds?: readonly number[]`（缺省保持按类型广播）；`exchangeWp12TrainingTalisman` 传 `questIds: [2006]`，只定向「用历练换取特训符」；更新条件映射文档 39 行与语义说明。测试改为仅 `#2006` COMPLETE，`#2003/#3003` 首兑/二兑/失败负向全过程进度恒 0。 | `apps/server/src/services/quests.ts`、`apps/server/src/services/wp12-content.ts`、`docs/plans/wave6c-condition-map.md`、`apps/server/src/__tests__/wave6c-quest-conditions.test.ts` |
| R2-3 | 已修复 | `wave6c-capital-monsters-ui.test.tsx:796` 用例第三参加 `20_000` 显式超时（本机单跑该用例 14.55s 通过）。 | `apps/client/src/__tests__/wave6c-capital-monsters-ui.test.tsx` |
| R2-4 | 已修复 | `advancePremiumQuest` / `payPremiumQuestWithGold` 在 `wp9_claims` 已有同 `(premium_general_quest, row.id)` 行时跳过该行：不扣费/不扣元宝、不写消费账本、不发奖、不记 `goldPaid`，仅 `step+1`；其余路径不变。原「WP21 先领行 2 后 6C 拒绝」用例改写为两条用例：advance 跳步（不扣强化石/不报错/step=2）、元宝档跳步（goldSpent=0/rewards=[]/goldPaid=false）并验证下一步恢复正常扣费发奖。 | `apps/server/src/services/wave6c-premium-quests.ts`、`apps/server/src/__tests__/wave6c-premium-quests.test.ts` |
| R2-5 | 已修复 | 删除死导出 `premiumDateKey`/`PREMIUM_DAY_MS`/`DAY_MS`；移除 `QuestRowState.claimedAt` 与 `player_premium_quests.claimed_at` 读写（契约列保留，DEFAULT 0）；修正客户端测试 ref 路径与 `wave6c-condition-map.md` 真源路径；更新 `wave6c-guild.schema.ts` `guild_boss_hits` 过期注释。 | `apps/server/src/services/wave6c-premium-quests.ts`、`apps/client/src/__tests__/wave6c-boss-and-premium-ui.test.tsx`、`docs/plans/wave6c-condition-map.md`、`packages/shared/src/schemas/wave6c-guild.schema.ts` |

### 8.1 修复后验证（严格串行；日志 `%TEMP%\wave6c-round3-fix\`）

- `@js/shared build` rc=0；`@js/shared`、`@js/server`、`@js/client` typecheck 均 rc=0。
- `wave6c-quest-conditions.test.ts` 单 worker：**4/4 通过**（93.00s）。
- `wave6c-premium-quests.test.ts` 单 worker：**10/10 通过**（97.97s；新增 R2-1 用例首次因招募需主公 Lv.10 解锁、且途中可能顺带抽到新可计武将导致计数期望偏差，补 `PLAYER_EXP` 并按实抽可计武将精确对账后通过）。
- `wave6c-patrol.test.ts` 单 worker：**14/14 通过**（93.59s，确认 wp12-content 兑换链路无回归）。
- `wave6c-capital-monsters-ui.test.tsx` 单 worker：**33/33 通过**（48.31s），原 R2-3 失败用例 14.55s 通过（< 20s 超时），不再误红。
- `git diff --check` rc=0；改动 11 files（+223 / −79，含测试与文档）。

### 8.2 备注 / 未覆盖

- 未跑三包全量 Vitest（时间/负载限制）；本轮只跑与修改面直接相关的 4 个定向文件（server 3 + client 1）。
- R2-4 改变了旧行为（原 `EVENT_ALREADY_CLAIMED` 拒绝 → 现在已领行跳步成功），属本轮授权修复内容；若产品更希望「拒绝 + 引导」需另行确认。
- 修复未提交 Git（未 commit / 未 push）。