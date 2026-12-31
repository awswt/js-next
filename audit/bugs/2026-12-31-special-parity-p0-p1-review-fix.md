# 2026-12-31 专项 · PARITY P0（F-01～F-04）与 P1（F-05～F-06）复审与自动修复

- **审计日期**：2026-12-31
- **专项说明**：用户指定按 `bugfix-review-loop` 复审当前 P0/P1 阶段工作树改动并自动修复；子代理审核 P0，主代理审核 P1
- **审计模式**：独立只读复审 + 主代理核实后最小修复 + 定向回归验证；**未 commit / 未 push**
- **目标范围**：
  - **P1**：`E:\google\workspace\js\js-next`（`main`，F-05/F-06 已合入 `14ffed2`，改动面 `39094a5..14ffed2` 共 30 文件）；主代理审查并在 `main` 工作区落地修复
  - **P0**：`E:\google\workspace\js\worktrees\parity-p0`（分支 `feat/parity-p0-f01-f04`，`HEAD aec9dfc`，基线 `18d62f1`，79 文件）；OrganizerAgent 子代理审查并在该工作区落地修复
- **原版查证**：`js-origin` skill `origin_query.py`（`sem`/`table`/`proto`/`code`）+ 单方法 `Read`；未直读 `extracted/`、`tables.sqlite` 或大文件
- **问题统计**：P1 确认并修复 7 项（高 2 / 中 4 / 低 1）；P0 确认并修复 12 项（中高 2 / 中 5 / 中低 4 / 文档确认 1）；新增技术债 TD-SRV-052、TD-SRV-053
- **最终结论**：**受控通过**（修复与定向回归已完成；未解决推断与产品待拍板项见第五节，PG 双栈实测与本轮无关的全量慢测超时不在本轮放行依据内）

---

## 一、P1（F-05 驰援 / F-06 国战子系统）发现与修复（`main` 工作区）

### 1. [高] 国家荣耀碎片集齐 / 整卡不发实际奖励
- 位置：`apps/server/src/services/wp13-nation-subsystems.ts:125`（`grantNationFameCompletedItem`）、`:492-537`、`:454-473`
- 根因：碎片达 `fragment_max` 只把 `finished` 置 1，整卡 `type0` 落入 `wp13RewardsFromTreasure` 空数组，实际未发武将/法宝；可见池 9 项为武将碎片（`idtreasure_type` 缺省 0，`param0=235/109/236/237/112/199/197/198/238`）、3 项为法宝碎片（`36`，`param0=30/29/34`）。
- 原版证据：`FameHallUI.cs:1201-1226`（集齐置 finished）、`:1257-1283`（回包 `bonus:Treasure`：type0 → `ShowSPGet_General(param0)`，type36 → `ShowSPGet_Artifact(param0)`）。
- 修复：集齐（`finished` false→true）按 `grantPremiumGeneralAward` 解锁武将（重复拥有按碎片约定折算）、type36 走 `grantWp10ArtifactInstance` 发法宝实例、其余走 `resolveOriginalTreasureReward`；整卡空奖励通道同样回落该函数；已满后再抽不重复发放。
- 测试：`wp13-nation-fame.e2e.test.ts` 新增「碎片集齐发武将 `hero:hero_gen_235`（淳于琼）且已满不重发」「法宝碎片集齐发 `wp10_artifact:30`（六韬）」。

### 2. [高] 驰援商店唯一武将卡商品 `id=84` 永远无法购买
- 位置：`apps/server/src/services/wp13-guild-nation.ts:5733`；`packages/shared/src/schemas/wp13-guild-nation.schema.ts:1022`
- 根因：`rescue_shop_items` 缺省 `treasure_type` 表示 0（=将领卡）；`resolveOriginalTreasureReward(0,1)` 返回 null，接口直接抛 `VALIDATION_ERROR`，而 state/UI 正常展示该商品。
- 原版证据：device `rescue_shop_items#84 {shopid:3, cost:8000, cost_treasure_type:83, param0:1205, param1:1}`；`RescueShopItemTemplate.cs:39` `_Treasure.make(type,param0,param1)`；`RescueUI.cs:1366-1371,1281` 将领展示；`hero_gen_1205`（虬首仙）存在于 `heroes.json`。
- 修复：`treasureType===0 && param0>0` 走 `grantPremiumGeneralAward` 解锁武将（重复按碎片折算）；行 schema `treasure_type` 允许缺省；补真实购买 e2e（扣 8000 橙信物、`player_heroes` 写入 `hero_gen_1205`）。

### 3. [中] wp13 种子与提取脚本不一致，重跑脚本会回滚 8 张 nation 表的修正
- 位置：`scripts/extract/build-wp13-guild.py:275,294,343-357`
- 根因：commit `9288a03` 直接修正了 `data/tables/seed/wp13-guild-nation.json` 的 8 张 nation 表（去 ZigZag 编码并重排），但未同步脚本；实测重跑脚本输出 8 表与已提交 seed 不一致（旧编码态）。
- 修复：脚本增加 `ZIGZAG_ENCODED_FIELDS`（8 表逐字段）+ 先解码后排序 + `nation_kill_bonuss` 按 `rank` 排序。
- 验证：`python -m py_compile` 通过；`build-wp13-guild.py --output <temp>` 与已提交 seed **JSON 全等 / meta 全等 / 差异表为空**（字节差异仅 Windows 写文本换行，非数据差异）。

### 4. [中] 驰援刷新在无可升星关卡时仍可空扣免费次数/金币
- 位置：`apps/server/src/services/wp13-guild-nation.ts:5495`
- 根因：已全通关或 1..10 满星时无候选，仍扣 60 金币或消耗免费次数且 `leveled_up` 为空。
- 原版证据：`RescueUI.cs:516,1004-1017,1042-1056` `IsFullStar()` 禁用升星按钮。
- 修复：刷新前计算可升星集合（未通关且 `bonusLevel < 12`），为空返回 `PREREQUISITE_NOT_MET`，不扣费不耗次数；补全通后刷新 400 且金币/剩余次数不变的断言。

### 5. [中] 国战个人击杀里程碑单次跨多档永久漏发低档
- 位置：`apps/server/src/services/wp13-guild-nation.ts:2427`；`packages/shared/src/formulas/wp13-nation-rewards.ts:72`（新增 `resolveReachedNationEventBonuses`）
- 根因：`resolveNationEventBonus` 只返回命中单一区间的一档；一次攻城跨越多个阈值时只发最高档并只记最高档 claim，低档永不补发。
- 修复：逐档返回 `param0 <= totalKills` 的已达成档位，逐档校验 claim、去重发放贡献/声望；补战利品声明（`event_bonus_claims` 多行）与积分同步。
- 测试：shared 新增跨档边界单测；server 新增 999999 预置击杀→单次攻城同时领 id7+id8（50+125=175，claims=[7,8]）。

### 6. [中] F-05 要求的 7 张驰援表行数锁定与显式行 schema 未接线（死代码）
- 位置：`packages/shared/src/schemas/wp13-guild-nation.schema.ts:59-86,1065`
- 根因：`WP13_RESCUE_TABLE_COUNTS` 与 `Rescue*RowSchema` 仅定义未消费，`Wp13CatalogSchema.tables` 为宽松 `z.record`，行数漂移不报错；且 `rescue_shop_items` 3114 行中 37 行缺省 `treasure_type`，原 schema 必填 `PosInt` 无法直接接线。
- 修复：`Wp13CatalogSchema.superRefine` 校验 7 表存在性、行数（3114/40/9/10/4/1/184）与逐行 schema（`treasure_type` 改非负可选），`WP13_RESCUE_ROW_SCHEMAS` 统一映射；e2e 启动反复解析真实 seed 通过。

### 7. [低] 过期幻影在状态接口仍显示 `active`
- 位置：`apps/server/src/services/wp13-nation-subsystems.ts:566`
- 修复：`phantomView(row, now)` 对 `active && expires_at <= now` 输出 `expired`；补过期断言。

### 8. 文档登记
- `docs/TECHNICAL-DEBT.md` 新增 TD-SRV-052（F-05/F-06 写接口缺 requestId 幂等）、TD-SRV-053（国家荣耀槽位语义与碎片跨赛季口径），统计同步为 53 条。

### 9. 已核对未改（保留既有 TD）
- F-05/F-06 既有推断项 `TD-SRV-001～017` 已登记，维持状态。
- 观察项：`resolveNationCardSetBonus` / `resolveNationEventSpecial` / `resolveNationKillBonus` 仅共享公式+测试使用（TD-SRV-011/012/013 已登记）；`refreshRescueQuests` 会同时升星 11/12 营（原版刷新回包仅比对 10 营，未取得服务端证据，未改）。

---

## 二、P0（F-01～F-04）子代理审查与自动修复（`worktrees/parity-p0` 未提交）

子代理（OrganizerAgent `o_000fz5MrEFA`）完成首轮只读审查→最小修复→第二轮复核；主代理逐项核对 diff、原版表假设与独立复跑。

### F-01 名将试炼
1. **[中高]** 试炼残兵血量公式错误：旧式 `fullHp = maxHp*full/prev` 反向放大 `maxHp` 且 `hp` 恒等满编血量；新增 `resolveTrialEnemyUnitHp`（`packages/shared/src/formulas/trial.ts:182`、`apps/server/src/services/trial.ts:557`），按 `remaining/full` 折算且上限不变；补 4 组边界单测。
2. **[中]** `ModalHost.tsx:187` `'trial'` 同时被列为全屏类型导致无遮罩/玻璃卡片：从 `FULLSCREEN_TYPES` 移除并补 `glass-card-strong` 断言。
3. **[中低]** 开服嘉奖 `claimable=false` 被前端一律显示「已领取」：服务端补 `qualified/claimed`（`trial.ts:362-379`、`trial.schema.ts`），前端区分未达成/待领取/已领取。
4. **[中低]** 试炼动作后未同步玩家快照：`TrialPanel.tsx:307` 补 `fetchState({ silent: true })`。

### F-02 活跃活动任务
- 无代码改动；21 条模板、领奖幂等、窗口与全清奖励核对通过。遗留：id9 复仇魔王无事件源；id1/2/3/12/16 计数口径待原版证实；standalone `activity-quest-templates.json` 未接入 loader（双真值漂移风险，建议后续登记 TD）。

### F-03 强袭商店
5. **[中]** 购买后未刷新玩家快照：`Wp13AssaultShopPanel.tsx:70` 补 `fetchState({ silent: true })`。
6. **[中低]** `购买×10` 超限购余量未禁用且无总价：`Wp13AssaultShopPanel.tsx:129-150` 增加 `remaining < buyCount` 禁用/限购不足文案/总价展示。
7. **[中低]** `assault_shop_items` seed 缺显式 Zod 行/行数校验且 `cost_assault_score` 类型必填与 13 行缺省不符：新增 4653 行 schema 双分支并接线 `wp13-assault-shop.ts:54`，字段改 optional。
8. **[低]** F-03 新表未登记启动迁移链：`db/client.ts` 双分支（SQLite/PG）补 `ensureAssaultShopSchema`。

### F-04 珍宝阁
9. **[中]** 100 件特殊宝石全显示同一名称（仅用 `param1=43`）：按 `Gem.cs:26` `gem_type.name + gem_socket.name + '宝石'` 解析 `param0` 低/高字节（缺省 socket0=太一），`hero-treasure.ts:119-124` 统一用于商品标签、发奖标签、宝石实例名（如「煌彩太一宝石」「煌彩两仪宝石」）。
10. **[中低]** `hero_shops` 行数不足被 `slice` 静默截断：新增 `HeroShopsSeedSchema`（100 行 + 字段不变量），移除截断直接抛错。
11. **[低]** F-04 新表未登记启动迁移链：`db/client.ts` 双分支补 `ensureHeroTreasureSchema`。
12. **[高影响·文档确认]** `hero_token` 全仓无产出：按任务单边界不新增获取玩法，明确 LiveOps `POST /api/v1/admin/grant { type:'CURRENCY', currencyId:'hero_token', amount }` 补发路径（`hero-treasure.ts` 注释 + F-04 任务单）。

### P0 未修复 / 待拍板（摘要）
- F-01：BOSS 阵容/冷却 60s/经验 `/10` 为推断；入口解锁等级 10 来自 activitys；埋点是否含 BOSS/宝箱无证据；`trialDayKey` 日期标签为前一自然日（内部 key）。
- F-02：id9 待玩法落地；id1/2/3/12/16 计数口径待核；standalone 模板双真值漂移。
- F-03：默认第 1 期与月度窗口为方案 A；type36/60 的 `param0` 未进实例 key；未跑真实 PG 并发。
- F-04：`SERVER_OPEN_TIME` 缺省跳过开服门槛；`craftMatch` 非个人值；宝石实例表无 type/socket 列；槽位上限固定 16；购买未写通用货币流水；前端未按 `IsOpen` 隐藏；`heroTreasureReward` 公式未被服务端消费。

---

## 三、验证证据

### P1（`js-next` `main` 工作区）
- `pnpm --filter @js/shared build`、`@js/shared typecheck`、`@js/server typecheck`、`@js/client typecheck`：通过。
- `@js/shared` 全量：42 文件 / 368 用例全通过（含新增跨档里程碑单测）。
- `@js/server` 定向（修复后最终一轮）：`wp13-guild-nation.e2e`(17)、`wp13-nation-fame.e2e`(9)、`wp13-nation-phantom.e2e`(5)、`wp13-nation-rewards.e2e`(5)、`wave-6-foundation`(2) → 5 文件 38 用例全通过。
- `@js/client` 定向：`wp13-guild-nation-ui.test.tsx` 12 用例通过。
- 提取脚本：`python -m py_compile scripts/extract/build-wp13-guild.py` 通过；重跑输出与 seed JSON 全等。
- `git diff --check`：通过。
- 说明：`@js/server` 全量在 10 worker 下多次出现与本轮无关的 30s 单测超时（WP15 好友关系、wp7 商店、consume-ledger、club-groupon、godlist 等），未作为本轮放行依据；已停止该后台全量任务，改为受影响文件串行回归全绿。

### P0（`worktrees/parity-p0` 工作区，主代理独立复跑）
- `@js/shared` 定向：`trial.test.ts`(5) + `hero-treasure.test.ts`(4) = 9 通过。
- `@js/server` 定向：`parity-f01-trial`(15)、`parity-f02-activity-quest`(6)、`parity-f03-assault-shop`(6)、`parity-f04-hero-treasure`(10) = 37 通过。
- `@js/client` 定向：`trial-panel`(9)、`hero-treasure-ui`(3)、`wp13-assault-shop-ui`(4) = 16 通过。
- `@js/shared` / `@js/server` / `@js/client` typecheck 全通过；`git diff --check` 退出码 0。
- 工作区状态：`parity-p0` 18 个文件未提交修改、无新增未跟踪文件；`main` 仅本轮 P1 改动 + 用户原有 P2 文档改动，未混入。

---

## 四、未验证 / 风险边界
- 未连接真实 PostgreSQL 执行 F-05/F-06 迁移与 `FOR UPDATE` 并发 e2e（沿用 TD-SRV-017）。
- 未运行三包全量（shared 全量已跑；server/client 为受影响定向 + typecheck），也未做真机/MuMu 验证。
- P0 与 P1 工作区均未提交、未推送；P1 修复合入前 `main` 工作区仍保留用户原有未提交的 P2 决策文档改动，提交时需按文件暂存隔离。
