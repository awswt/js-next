# 《将神》全量玩法差异审查报告 — Wave 3：PVE 副本、主城、经济商店与任务活跃（AUDIT-09 ~ AUDIT-12）

- **审查分支**：`audit/full-gameplay-parity-20261225`（只读审查，零生产代码修改）
- **审查日期**：2026-12-25
- **审查范围**：`AUDIT-09`（通天塔/封魔/试炼/镇妖塔/八卦/天界/地阁/木人桩/迷宫/洞天/古墓/答题）、`AUDIT-10`（主城建筑/奇遇/巡查/翻牌/珍宝拼图图鉴/剧情触发）、`AUDIT-11`（全部原版商店/万宝坊/回购/招财/修为/VIP/道具全量）、`AUDIT-12`（主线日常任务/63条件类型/24活跃度/紧急任务/称号）

---

## 一、Wave 3 差异总览

| 编号 | 领域 | 差异等级 | 差异类型 | 核心结论 | 实证坐标 |
|---|---|---|---|---|---|
| W3-01 | AUDIT-12 | **S0 阻断** | D5 链路断层 | 全服任务系统仅在代码中埋点触发了 **12/63 种（19.0%）**原版 `questConditionTypes` 与 **5 种** `newbieTypes`；**24 项日常活跃度 `activitys` 未由玩法自动触发，仅靠前端手动调 `recordActivityByButton` 上报**；`quests-parity.json` 中 `emergencyQuests=0`、`dailyQuests=0`（原版 4 时段紧急任务缺失） | `apps/server/src/services/quests.ts:816-903`、`apps/server/src/routes/quests.ts:81`、`data/tables/seed/quests-parity.json` |
| W3-02 | AUDIT-09 | **S1 严重** | D1 玩法遗漏 | `p7-pve-towers.ts`（通天塔/封魔/试炼）与 `wp11-pve.ts`（镇妖塔/八卦/地阁/湖神庙/木人桩等 7 模式）**完全未传入我方或敌方灵兽**（全文 `spiritBeast` 命中为 0），原版 `skytower_spirit_beasts` 与 `earthpavilion_spirit_beasts` 未参与战斗 | `apps/server/src/services/p7-pve-towers.ts:647,1001,1133`、`apps/server/src/services/wp11-pve.ts:646` |
| W3-03 | AUDIT-11 | **S1 严重** | D1/D5 映射缺失 | 原版 100 种资源类型 `treasureTypes` 中仍有 **9 种核心装备/养成实例类型被标记为 `UNSUPPORTED`**（`3` 装备、`36` 法宝、`42` 宝石、`43` 护符、`53` 灵兽技能、`54` 特定宝石、`60` 符文、`84` 特殊护符、`90` 封神位），`wp7-shops.ts` 遇到未映射类型会落入 `legacy_unknown` 占位币种 | `packages/shared/src/formulas/wp7-economy.ts:48,79,85-86,96-97,103,127,133,177`、`apps/server/src/services/wp7-shops.ts:509,522,546,557` |
| W3-04 | AUDIT-11 | **S1 严重** | D2 占位未实装 | VIP 权益清单 6 项中有 **5 项仍标记为 `previewOnly: true`**（VIP2 签到灵气增幅、VIP3 离线延长至 16h、VIP5 论剑次数+2、VIP7 镇妖塔快速扫荡、VIP10 限定称号），未在真实玩法逻辑中生效 | `packages/shared/src/formulas/vip.ts:118-146` |
| W3-05 | AUDIT-10 | **S1 严重** | D5/D6 双轨断链 | 主城存在**双轨割裂**：3D 主城场景使用 `capital.ts` + `buildings.json`（仅 6 座建筑），而 WP12 使用 `wp12-content.ts` + `wp12-content.json`（27 张主城子表），两套建筑/产出状态机互不打通；且 **WP12 珍宝拼图/珍宝图鉴（`puzzle`）完全未接入 `battle-context.ts` / `player-modifiers.ts`**（0 战斗加成） | `data/tables/seed/buildings.json`、`apps/server/src/routes/capital.ts`、`apps/server/src/services/wp12-content.ts`、`apps/server/src/services/battle-context.ts:143-177` |
| W3-06 | AUDIT-09 | **S1 严重** | D6 遗留分叉 | `apps/server/src/routes/p7-systems.ts:168-250` 仍保留简化版 `POST /p7/dongtian-grave/explore`（每日固定 10 次纯公式发铜钱/灵气，无战斗、无宝箱概率与事件状态机），与 `wp11-pve.json` 中的洞天/古墓全量表（`grave_chest_chances`/`grave_event_bonuss`/`grave_superchest_costs`）脱节 | `apps/server/src/routes/p7-systems.ts:168-250`、`data/tables/seed/wp11-pve.json` |
| W3-07 | AUDIT-11 | **S2 中等** | D3/D4 截断与孤儿 | 运行时背包道具 `items.json` 仅 **64 项**（原版 629 项，`p7-items-codex.json` 692 项仅做只读图鉴）；`WanbaoMallPanel.tsx` 替换旧商城后，原 `ShopPanel.tsx`（1,229L）与 `PlayerMallPanel.tsx`（394L）沦为 **0 引用的孤儿面板文件**（经核实 `shop.ts` 15 个后端端点仍全部可在活跃客户端可达） | `data/tables/seed/items.json`、`apps/client/src/ui/panels/ShopPanel.tsx`、`apps/client/src/ui/panels/mall/PlayerMallPanel.tsx` |

---

## 二、逐领域深度对照分析

### AUDIT-09：PVE 多模式玩法（爬塔、封魔、试炼、迷宫、洞天古墓、答题）

1. **战斗引擎复用情况**：
   - `p7-pve-towers.ts`（1,173L）中通天塔（L647）、封魔（L1001）、试炼（L1133）均调用 `simulateBattle`。
   - `wp11-pve.ts`（996L）统一通过 `challengeWp11Stage`（L646 `simulateBattle`）覆盖 `dummy`（木人桩）、`zhenyaota`（镇妖塔）、`trials`、`bagua`（八卦）、`earthPavilion`（地阁）、`sealMonster`、`lakeTemple` 7 大模式。
2. **核心差异**：
   - **灵兽系统全线缺席**：`p7-pve-towers.ts` 与 `wp11-pve.ts` 中均无任何 `spiritBeast` 传递代码，玩家辛苦培养的灵兽无法在爬塔/高阶 PVE 出战，且原版 `earthpavilion_spirit_beasts`（5 条）等敌方灵兽配置形同虚设。
   - **洞天/古墓简化残留**：`p7-systems.ts:168-250` 仍使用 `effectiveTier * 180 + 1200` 固定铜钱/灵气公式代替原版古墓事件/超级宝箱/探索状态机。
   - **外传战役与迷宫深度**：`wp11-pve.json` 虽导入了 60 张表（18,853 行，含 `campaigns(858)`、`campaign_copys(911)`、`dongtians(14)`、`graves(23)`、`heaven_campaigns(13)`），但 `wp11-pve.ts` 运行时 `switch` 分支仅实装上述 7 个核心模式，外传 858 战役与原版迷宫骰子（1,342 格）等复杂状态机未完整落地。

### AUDIT-10：主城建设、奇遇、巡查、翻牌与珍宝拼图

- **主城 6 建筑 vs WP12 27 子表割裂**：`capital.ts`（357L）驱动 3D 主城 6 建筑（`MAIN_HALL/BARRACKS/SPIRIT_SPRING/BANK/FORGE/RECRUIT_HALL`）及主城怪物挑战（L309 `simulateBattle`）；`wp12-content.ts`（1,737L）另外实现了一套完整的原版主城区域解锁、建造、生产、收获、主城奇遇分支、巡查、翻牌及好友主城互访体系。两者数据表与建筑上限完全分离。
- **珍宝拼图/图鉴未入战力**：`wp12-content.ts` 实现了 `drawWp12Codex` 与 `claimWp12CodexReward`，但未向 `battle-context.ts` / `player-modifiers.ts` 提供任何属性汇总器。

### AUDIT-11：全量商店、万宝坊、货币经济与 VIP

- **商店入口与孤儿文件核验**：经全量客户端静态检索，`shop.ts` 的 15 个端点（`/shop/:shopType`、`/shop/mystery/refresh`、`/shop/mystery/special-day`、`/shop/back`、`/exchange/wealth`、`/exchange/practice`、`/god-collect`、`/depot`、`/vip/privileges`）均在 `WanbaoMallPanel.tsx` 等活跃客户端代码中可达；但废弃的 `ShopPanel.tsx`（1,229L）与 `PlayerMallPanel.tsx`（394L）未清理，仍留在仓库中。
- **9 类原版资源未映射**：`packages/shared/src/formulas/wp7-economy.ts` 明确列出 9 个 `UNSUPPORTED` 类型（装备/法宝/宝石/护符/灵兽技能/特定宝石/符文/特殊护符/封神位），导致商店或奖励配置命中这些 `treasureType` 时无法发放真实实例，甚至在 `wp7-shops.ts:509,546` 退化为 `legacy_unknown` 虚拟货币。
- **VIP 权益 5/6 未实装**：`packages/shared/src/formulas/vip.ts:118-146` 仅 `vip1_emblem` 为 `previewOnly: false`，其余 5 项均未接入签到/挂机/论剑/镇妖塔/称号逻辑。

### AUDIT-12：任务、活跃度、成就与称号

- **任务条件埋点覆盖率仅 19.0%**：全服检索 `recordQuestEvent` 显示，仅有 **12 个** `conditionType`（`[3, 27, 32, 34, 36, 40, 41, 43, 44, 46, 47, 50]`）与 **5 个** `newbieType`（`[2, 6, 8, 10, 13]`）在业务代码中被触发，其余 **51/63 种**原版任务条件类型永不推进。
- **活跃度依赖客户端上报**：`recordActivityByButton`（`services/quests.ts:886`）仅被 `routes/quests.ts:81`（前端显式 POST 接口）调用，而非由各业务接口在服务端权威自动累加，存在客户端漏报或伪造风险。
- **紧急任务缺失**：`quests-parity.json` 中 `emergencyQuests: 0`、`dailyQuests: 0`，原版 4 时段紧急任务未落入种子与调度。

---

## 三、Wave 3 审查文件覆盖清单

| 模块路径 | 行数 | 覆盖方式 | 关键发现 |
|---|---:|---|---|
| `apps/server/src/services/p7-pve-towers.ts` | 1,173 | 全函数提取 + 灵兽检索 | 3 处 `simulateBattle` 均未传灵兽 |
| `apps/server/src/services/wp11-pve.ts` | 996 | 全函数提取 + 分支/灵兽检索 | 7 模式走 `simulateBattle`；0 灵兽；缺迷宫/858外传 |
| `apps/server/src/routes/p7-systems.ts` | 257 | 全文直读 | 洞天/古墓保留简化纯公式接口 |
| `apps/server/src/routes/capital.ts` | 357 | 函数与战斗检索 | 3D 6 建筑与 WP12 27 表割裂 |
| `apps/server/src/services/wp12-content.ts` | 1,737 | 全函数提取 + 战斗汇入检索 | 珍宝拼图/图鉴未入 `battle-context.ts` |
| `apps/server/src/services/wp7-shops.ts` | 2,311 | 全函数提取 + 异常检索 | 未映射资源落入 `legacy_unknown` |
| `packages/shared/src/formulas/wp7-economy.ts` | 462 | 异常与映射全扫 | 9 个原版 `treasureType` 标为 `UNSUPPORTED` |
| `packages/shared/src/formulas/vip.ts` | 434 | L95-160 直读 | 5/6 VIP 权益为 `previewOnly: true` |
| `apps/server/src/services/quests.ts` | 1,182 | 全函数提取 + 全服埋点扫描 | 仅 12/63 条件类型有触发；活跃度靠前端上报 |
| `apps/client/src/ui/panels/ShopPanel.tsx` / `mall/PlayerMallPanel.tsx` | 1,623 | 全量引用拓扑扫描 | 0 生产引用（孤儿文件） |
