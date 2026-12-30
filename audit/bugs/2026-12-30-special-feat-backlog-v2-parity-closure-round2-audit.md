# 独立代码审计报告（Round 2）：`feat/backlog-v2-parity-closure` 排期闭环复核

- **审计对象**：`E:\google\workspace\js\js-next` 分支 `feat/backlog-v2-parity-closure`
- **基线与目标提交**：`main` (`d53a13d`) → `HEAD` (`db49fd6a052f9a44b490b77d3fa3737973253b33`，包含 `9919934` 与 `db49fd6` 两次提交，共变更 125 文件、`+98438 / -88265`）
- **排期真源**：`docs/REMAINING-PARITY-AND-BACKLOG-v2.md`（覆盖 `Q-01~Q-04`、`P-01~P-05`、`D-01~D-07` 共 16 项排期任务）
- **原版真源**：`E:\google\workspace\js\js-origin`（只读对照）
- **审计方式**：Gemini 主会话直接通过原生工具并发分片读取源码、配置表与单测，零脚本读代码、零第三方代理委托
- **总体结论**：**PASS（无 P0/P1 阻断项，排期任务 16/16 真实完成；新发现 1 项 P2 数值残留与 2 项低优先级观察项）**

---

## 一、排期任务完成度总表（`docs/REMAINING-PARITY-AND-BACKLOG-v2.md`）

| 切片 | 任务编号 | 排期项 | 状态 | 实证依据（observed） |
| :--- | :--- | :--- | :--- | :--- |
| Slice 1 | `Q-01` | 橙将神将单一任务模型（15 行非高级招募） | **已完成** | `hero-systems.ts` `WP21_ORANGE_QUEST_CHAINS` 仅保留关羽(212)/杨戬(247)/斗姆元君(1220) 3 链 15 行；移除赵子龙；`condition1/2/3` 直接精确匹配；`questId > 100000` 返回 409 |
| Slice 1 | `Q-02` | 橙将幻境（`campaign_type=13`）真实挑战与任务联动 | **已完成** | `orange-fairy.ts`（952 行）+ `FairySelectUI.tsx`（536 行）+ `orange-fairy.json`；旧 `action='challenge'` 返回 409；节点档位奖励在 `withTransaction` + `findByIdForUpdate` 内写 `wp9_claims`；type 4 条件校验指定武将出战+我方无阵亡+零受伤 |
| Slice 1 | `Q-03` | 默认仅开放关圣链、终步解锁下一链与服务端锁 | **已完成** | `hero-systems.ts` 终步返回 `endgen` 推进下一链；`orange-quest-chain-parity.e2e.test.ts` 4/4 通过，覆盖雷铜(134)拒绝、差 1 点橙魂拒绝、任务 10/15 端到端解锁 |
| Slice 1 | `Q-04` | 客户端深链、真名与产品拍板标注 | **已完成** | `Wp9HeroGrowthSections.tsx` → `ModalHost.tsx` → `FairySelectUI.tsx` 打通 `initialCampaignId` 高亮定位；链名改为 `general_templates` 真名（关圣帝君/二郎真君/斗姆元君）；决策 1 注释与 `TODO(审计 P2-7)`/`enemyHeroMapping` 均已标注 |
| Slice 2 | `P-01` | 高级招募明月/赵云统一任务线（服务端权威） | **已完成** | `premium-quests.ts`（874 行）+ `routes/premium-quests.ts`（68 行）；`GENERAL_OWNERSHIP_FAMILY` `{22:[22,211], 69:[69,234]}` 对齐 `PremiumUI.cs:5760-5792`（Round 1 `P1-3` 已关）；明月入口按 `22` 同源族门禁（`P2-10` 已关）；赵云 `id=6` 读 `row.need_treasure`（`P2-16` 已关） |
| Slice 2 | `P-02` | 高级招募紫将里程碑奖池 | **已完成** | `claimPremiumPurple` 解耦任务线进度，兼容路由忽略 `:line`（`P2-15` 已关）；`PremiumQuestPanel.tsx:482,526` 文案同步为「橙将及以上」（`P2-14` 已关） |
| Slice 2 | `P-03` | 下线旧 `wave6c-premium` / `premium-news` 与废弃表 DDL | **已完成** | `wave6c-guild-city.schema.ts` 移除 `player_premium_quests` DDL（`P2-12` 已关）；`apps/` 源码对 `wave6c-premium\|claimPremiumNews\|premium-news` 零命中（仅 Android 静态构建包残留，见 `P2-R2-3`） |
| Slice 2 | `P-04` | 统一契约与客户端接入 | **已完成** | `packages/shared/src/schemas/premium-quests.schema.ts` + `apps/client/src/net/premium-quests-api.ts` + `PremiumQuestPanel.tsx` 闭环；`premium-quests-unified.test.ts` 13/13 通过（含并发防双发） |
| Slice 2 | `P-05` | Wave 6C 遗留阻断项收口（含主城驱怪 & WP11 账本） | **已完成** | `CapitalMonstersLayer.tsx`（261 行）已真实加载 GLB 并挂载于 `CapitalScene.tsx`；`wp11-pve.ts:1871-1872` 移除 `spendKind='item'` 错误记账（`P2-17` 已关） |
| Slice 3 | `D-01` | 主线任务 `case 53` 与 WP9 解码适配 | **基本完成（1 项 P2）** | `quests.ts:396-401` 修复 `case 53`（Round 1 `P1-1` 已关，不再永不可达）；`quests-mail.test.ts` 6/6 通过。**新发现**：`hero-systems.ts:488` 天赋回退守卫等级残留 `/ 2`（见 `P2-R2-1`） |
| Slice 3 | `D-02` | 修为兑换（WP6A）解码适配 | **已完成** | `practice-exchange.ts` 显式匹配 `row.id === expUsed + 1` 与 `row.times === daily.goldTimes + 1`；`wave6a-practice-exchange.e2e.test.ts` 6/6 通过 |
| Slice 3 | `D-03` | 神格采矿（WP6A）解码与重置口径 | **已完成** | `divinity-config.ts:136-138` 精确匹配 `idtroop` (0..4) 并写明跨版本日切重置策略；`wave6a-divinity.e2e.test.ts` 4/4 通过 |
| Slice 3 | `D-04` | WP7 经济/商店解码与存量兼容 | **已完成** | `wp7-shops-economy.json` 已重跑解码（`shops[0].id=1`、`practiceExchangeGolds[0]={times:1,gold:25}`、`godBonuss[0].stone=50`、`vipTemplates[0].level=0`）；`wp7-shops.ts:855-906` 实现 `ms-` → `ms2-` 幂等归一化（Round 1 `P1-2` 已关）；`wp7-shops-economy.test.ts` 10/10 通过 |
| Slice 4 | `D-05` | 外传/精英战役解码与保底中位数 | **已完成** | `build-anecdote-elite.py:81-99` 已改为全表非零中位数口径（`P2-19` 已关）；`anecdote-elite.e2e.test.ts` 5/5 通过 |
| Slice 4 | `D-06` | 精魄、WP8、WP11、WP15、P97 解码与双端 Schema 一致 | **已完成** | `schema.pg.ts` 与 `schema.sqlite.ts` 同步更新 `playerSpiritState.treasuresJson` (`75/76/77`) 与 `p9Wp15Profiles` (`1001`/`["1000","1001"]`)；`spirits.ts` 兼容旧键 `148/150/152/154`；`p97-monetization-events.ts` 过滤 `-1` 空哨兵；`wp8-progression.json` 增加 `carried_from_previous_seed` 元字段 |
| Slice 4 | `D-07` | P7 提取脚本回退与工程洁净度 | **已完成** | `extract_p7_pve_towers.py` 与 `extract_p7_scenarios.py` 已在 `db49fd6` 完全回退至 `main`（`P2-18` 已关）；`git diff --check main..HEAD` 零告警（`P2-22` 已关）；6 个修改的 Python 脚本全部通过 `py_compile` |

---

## 二、确认发现（Confirmed Findings）

### P0（阻断上线 / 数据损坏）
无。

### P1（严重功能或数值缺陷）
无。Round 1 独立审计指出的全部 3 项 P1（`P1-1` `quests.ts case 53`、`P1-2` `wp7-shops-economy.json` 未重跑与旧库存兼容、`P1-3` `premium-quests.ts` 赵云/明月同源族判定）均已在 `db49fd6` 经源码直读与单测实证关闭。

### P2（轻微缺陷 / 待确认语义 / 工程观察项）

#### `P2-R2-1`：`hero-systems.ts` 天赋突破回退守卫等级残留 ZigZag `/ 2` 补偿（已确认代码缺陷）
- **位置**：`apps/server/src/services/hero-systems.ts:488`
- **现象（observed）**：
  ```ts
  level: Math.max(1, Math.floor((next.require_level ?? 60) / 2)),
  star: Math.max(1, Math.min(6, Math.floor((next.require_star ?? 10) / 10))),
  ```
  直读 `data/tables/seed/wp9-hero-systems.json:3167, 3178, 3191` 可见，`general_talents.require_level` 已完成 ZigZag 解码，值为真实等级 `60 / 65 / 70`（而非旧未解码的 `120 / 130 / 140`）。继续执行 `/ 2` 会使回退守卫等级腰斩为 `30 / 32 / 35` 级。
- **影响（derived）**：仅当 `resolveHeroBattleStage(data, 'talent', String(next.id))` 未命中配置并走回退守卫分支时触发，导致挑战难度偏低，不阻断主流程。
- **最小修复建议**：将第 488 行改为 `level: Math.max(1, next.require_level ?? 60),`（第 489 行 `require_star / 10` 为十进制星阶换算 `10/20/30 -> 1/2/3`，无需修改）。

#### `P2-R2-2`：`quests.ts` `case 53`（「爵位达成」`condition_param1=10`）语义边界需产品确认（观察项）
- **位置**：`apps/server/src/services/quests.ts:396-401`、`data/tables/seed/quests-parity.json:574-584`
- **现象（observed）**：`quests.id=46`（`condition_type=53, condition_param1=10, name="爵位达成"`）在 `quests.ts:396-401` 中按 `Math.max(0, Math.floor(row.condition_param1 ?? 1) - snapshot.arenaRank.rank + 1)` 计算进度，并与 `target = 10` 比较。这意味着仅 `arenaRank.rank === 1`（第 1 名）可达到 `progress = 10` 完成任务，而 `rank = 2..10` 仅得 `progress = 9..1` 被拒绝领取。
- **影响（derived）**：相较 Round 1（上限仅 6 导致永不可达），当前实现已保证数学可达并通过单测；但若策划本意是「进入竞技场前 10 名即完成」（`rank <= 10`），则当前公式要求过严。建议与策划确认原版语义后决定是否保持现状。

#### `P2-R2-3`：Android WebView 静态打包产物残留废弃 `premium-news` 字符串（构建同步观察项）
- **位置**：`apps/client/android/app/src/main/assets/public/assets/*.js`
- **现象（observed）**：全仓 `apps/` 源码已彻底清除 `wave6c-premium / claimPremiumNews / premium-news / premium_news_claim`，但已入库的 Android 静态前端 bundle 仍保留 2 处旧版编译产物。
- **影响（derived）**：不影响当前 Web/服务端运行与合并，但打包发布 Android APK 前必须执行客户端构建与 Capacitor 资产同步。

---

## 三、四项硬校验摘要（Four Hard Checks Summary）

1. **反 Mock / 反硬编码真源核查**：**通过**
   - 橙将幻境（`orange-fairy.ts`）、神将任务链（`hero-systems.ts`）、高级招募统一线（`premium-quests.ts`）、WP7 商店（`wp7-shops.ts`）均直接读取已解码 seed 配置表并经真实数据库事务与确定性战斗引擎结算；`orange-fairy.json` 对敌将启发式映射做了显式 `meta.derivationNotes` 披露，`wp8-progression.json` 对 4 张差集表做了 `meta.carried_from_previous_seed` 披露。
   - 唯一残留数值补偿为 `P2-R2-1`（`hero-systems.ts:488`）。
2. **并发与事务幂等性核查**：**通过**
   - `orange-fairy.ts` 节点档位奖励与宝箱领取均在 `withTransaction` 内先 `findByIdForUpdate(playerId)` 再写 `wp9_claims`；
   - `premium-quests.ts` 任务推进与终步发奖在事务锁内防重，实测 `Promise.all` 并发仅 1 次成功、另 1 次 409；
   - `wp7-shops.ts` `normalizeLegacySpecialStock` 使用 `ms2-` 前缀标记实现一次性幂等迁移（`wp7-shops-economy.test.ts` 已覆盖二次 GET 幂等断言）。
3. **测试反锚定核查（`docs/AGENTS.md` §5.7）**：**通过**
   - 抽检 `orange-fairy-conditions.test.ts`、`orange-quest-chain-parity.e2e.test.ts`、`premium-quests-unified.test.ts`、`quests-mail.test.ts`、`wp7-shops-economy.test.ts`，所有核心断言值（如任务 1..15 归属、雷铜 134 拒绝、同源族 22/211 与 69/234、明月 VIP3/赵云 VIP5 门槛、`condition_param1=10`）均明确引用原版表/C# 源码真值，未发现从服务端输出反推期望值的锚定测试。
4. **双端 Schema 与工程规范核查**：**通过**
   - `apps/server/src/db/schema.pg.ts` 与 `apps/server/src/db/schema.sqlite.ts` 默认值完全一致；`wave6c-guild-city.schema.ts` 已无废弃 `player_premium_quests` 表；`git diff --check main..HEAD` 零空白/EOF 告警；6 个 Python 提取脚本全部通过 `py_compile`。

---

## 四、文件覆盖率账本（File Coverage Table）

| 文件路径（相对仓库根） | 读取范围 / 总行数 | 覆盖方式 |
| :--- | :--- | :--- |
| `docs/REMAINING-PARITY-AND-BACKLOG-v2.md` | 1-468 / 468 | 完整直读 |
| `audit/bugs/2026-12-30-special-feat-backlog-v2-parity-closure-independent-audit.md` | 1-219 / 219 | 完整直读 |
| `apps/server/src/services/orange-fairy.ts` | 1-952 / 952 | 完整直读 |
| `apps/server/src/routes/orange-fairy.ts` | 1-52 / 52 | 完整直读 |
| `apps/server/src/db/orange-fairy.schema.ts` | 1-64 / 64 | 完整直读 |
| `apps/server/src/services/premium-quests.ts` | 1-874 / 874 | 完整直读 |
| `apps/server/src/routes/premium-quests.ts` | 1-68 / 68 | 完整直读 |
| `apps/server/src/db/wave6c-guild-city.schema.ts` | 1-149 / 149 | 完整直读 |
| `apps/server/src/services/divinity-config.ts` | 1-185 / 185 | 完整直读 |
| `packages/shared/src/formulas/quests.ts` | 1-126 / 126 | 完整直读 |
| `packages/shared/src/schemas/premium-quests.schema.ts` | 1-88 / 88 | 完整直读 |
| `packages/shared/src/schemas/orange-fairy.ts` | 1-461 / 461 | 完整直读 |
| `packages/shared/src/index.ts` | 1-118 / 118 | 完整直读 |
| `apps/client/src/ui/panels/fairy/FairySelectUI.tsx` | 1-536 / 536 | 完整直读 |
| `apps/client/src/net/orange-fairy-api.ts` | 1-41 / 41 | 完整直读 |
| `apps/client/src/net/premium-quests-api.ts` | 1-47 / 47 | 完整直读 |
| `apps/client/src/scenes/capital/CapitalMonstersLayer.tsx` | 1-261 / 261 | 完整直读 |
| `scripts/extract/lib/origin_tables.py` | 1-156 / 156 | 完整直读 |
| `apps/server/src/services/hero-systems.ts` | 465-520, 1495-1840, 2145-2340 / 2349 | 变更与热点切片直读 |
| `apps/server/src/services/wp7-shops.ts` | 150-350, 845-930 / 2365 + 全量 diff | 变更与热点切片直读 |
| `apps/server/src/services/quests.ts` | 320-460 / 1265 | `deriveQuestProgress` 直读 |
| `apps/server/src/services/anecdote-elite.ts` | 1-200 / 1381 | 头部与 seed 校验直读 |
| `scripts/extract/build-anecdote-elite.py` | 1-250 / 504 | 常量与解码逻辑直读 |
| `data/tables/seed/orange-fairy.json` | 1-90 / 6945 | 元信息与 3 链定义直读 |
| `data/tables/seed/wp8-progression.json` | 1-90 / 161350 | 元信息与差集声明直读 |
| `data/tables/seed/quests-parity.json` | 550-630 / 5058 | `id=46` 真值直读 |
| `data/tables/seed/wp7-shops-economy.json` | 1-120, 748-785, 3818-3855 + 关键词命中 / 12925 | 抽样真值直读 |
| `apps/server/src/__tests__/orange-fairy-conditions.test.ts` | 1-200 / 222 | 单测直读 |
| `apps/server/src/__tests__/premium-quests-unified.test.ts` | 1-250 / 911 | 单测直读 |
| `apps/server/src/__tests__/orange-quest-chain-parity.e2e.test.ts` | 1-120 / 704 | 单测直读 |
| `apps/server/src/__tests__/quests-mail.test.ts` | 139-220 / 606 | `case 53` 单测直读 |
| `wp7-shops.ts`, `ModalHost.tsx`, `HeroStagePanel.tsx`, `PremiumQuestPanel.tsx`, `Wp9HeroGrowthSections.tsx`, `Wp9HubPanel.tsx`, `schema.pg.ts`, `schema.sqlite.ts`, `p97-monetization-events.ts`, `practice-exchange.ts`, `spirits.ts`, `wp11-pve.ts`, `build-orange-fairy.py`, `build-wp8-progression.py` | `git diff main..HEAD` 全量变更块 | Diff 逐块审查 |

---

## 五、诚实验收门禁（Honest Sign-Off Gate）

### 已实际执行的验证命令（全部通过）
1. `git diff --check main..HEAD` → **Exit 0**（零空白/EOF 告警）
2. `python -m py_compile scripts/extract/lib/origin_tables.py scripts/extract/build-orange-fairy.py scripts/extract/build-anecdote-elite.py scripts/extract/build-wp8-progression.py tools/extractor/extract_tables.py tools/extractor/extract_wp7_shops_economy.py` → **Exit 0**
3. `pnpm --filter @js/shared typecheck` → **Exit 0**
4. `pnpm --filter @js/server typecheck` → **Exit 0**
5. `pnpm --filter @js/client typecheck` → **Exit 0**
6. `pnpm --filter @js/shared exec vitest run` → **41/41 文件、357/357 用例全部通过**（7.01s）
7. `@js/server` 变更与排期覆盖域定向回归（串行 3 批，共 **14/14 文件、102/102 用例全部通过**）：
   - `orange-fairy-conditions.test.ts` (5/5)、`orange-fairy.e2e.test.ts` (7/7)、`orange-quest-chain-parity.e2e.test.ts` (4/4)、`premium-quests-unified.test.ts` (13/13)
   - `quests-mail.test.ts` (6/6)、`wp7-shops-economy.test.ts` (10/10)
   - `wave6a-practice-exchange.e2e.test.ts` (6/6)、`wp9-hero-systems.e2e.test.ts` (3/3)、`p97-monetization-events.e2e.test.ts` (5/5)、`wave6a-divinity.e2e.test.ts` (4/4)、`spirits.e2e.test.ts` (3/3)、`anecdote-elite.e2e.test.ts` (5/5)、`wp15-social.test.ts` (10/10)、`wp11-pve.test.ts` (21/21)

### 未覆盖边界（如实声明）
- 未在本轮重跑 `@js/server` 全仓非变更历史测试集（全量约 19 分钟），仅全覆盖运行了本次排期与全部变更域对应的 14 个核心测试套件；
- 未在真机 / 浏览器或 PostgreSQL 16 实例上执行 UI 交互与在线数据库迁移实测（单测均在 SQLite `:memory:` 下完成）。

### 放行结论
- **排期完成判定**：`feat/backlog-v2-parity-closure`（`db49fd6`）在 `docs/REMAINING-PARITY-AND-BACKLOG-v2.md` 当前排期内的 **16 项任务已真实完成**，Round 1 全部 3 项 P1 与主要 P2 均已闭环，无 P0/P1 阻断项，**满足合并放行条件**。
- **建议收口动作**：可顺手一行修复 `P2-R2-1`（`apps/server/src/services/hero-systems.ts:488` 移除 `/ 2`），并与策划确认 `P2-R2-2`（`case 53` 第 1 名 vs 前 10 名语义）；打包 APK 前记得重建同步 Android WebView 静态资源（`P2-R2-3`）。
