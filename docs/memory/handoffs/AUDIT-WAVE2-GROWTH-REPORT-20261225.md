# 《将神》全量玩法差异审查报告 — Wave 2：武将、养成与装备科技（AUDIT-06 ~ AUDIT-08）

- **审查分支**：`audit/full-gameplay-parity-20261225`（只读审查，零生产代码修改）
- **审查日期**：2026-12-25
- **审查范围**：`AUDIT-06`（武将全量/招募聚魂/天赋/橙将任务/缘分/声望/势力/修炼/打坐）、`AUDIT-07`（兵书/将星/升阶/神将星盘/升级/抄书）、`AUDIT-08`（装备打造套装/护符/法宝/宝石/符石/1200节点科技树）

---

## 一、Wave 2 差异总览

| 编号 | 领域 | 差异等级 | 差异类型 | 核心结论 | 实证坐标 |
|---|---|---|---|---|---|
| W2-01 | AUDIT-06 | **S1 严重** | D3 数据截断 | `data/tables/seed/heroes.json` 仅含 **395 名武将**，相较原版 `general_templates` 448 行（401 唯一名）仍有 **53 行 / 部分特殊将领缺失** | `data/tables/seed/heroes.json`、`docs/ORIGINAL-APK-GAP-AUDIT.md` |
| W2-02 | AUDIT-08 | **S1 严重** | D4/D6 双轨割裂 | 装备、神器符石与科技树存在严重的**新旧双轨并行割裂**：前端同时挂载 `EquipmentPanel.tsx`（984L，旧 64 道具装备）与 `Wp10EquipmentPanel.tsx`（1,202L，WP10 原版打造/护符/科技）与 `ArtifactGemRunePanel.tsx`（1,756L，P7 法宝宝石符文）；后端同时运行 `p7-artifact-gem.ts`（880L）与 `wp10-equipment-tech.ts`（1,855L），科技树同时存在 `tech-tree.json`（41 节点，`TechTreeCanvas.tsx`）与 `wp10-equipment-tech.json`（1,200 节点）两套独立进度与加成 | `apps/client/src/ui/overlays/ModalHost.tsx:272-275,288-291`、`apps/server/src/services/p7-artifact-gem.ts`、`apps/server/src/services/wp10-equipment-tech.ts`、`data/tables/seed/tech-tree.json` |
| W2-03 | AUDIT-07 | **S2 中等** | D6 遗留壳接口 | `apps/server/src/routes/p7-systems.ts:153-155` 仍保留无鉴权的旧静态只读接口 `GET /p7/progression`（直接返回 `p7-progression.json`），与权威 `wp8-progression.ts` 路由并存 | `apps/server/src/routes/p7-systems.ts:153-155`、`apps/server/src/routes/p7-wp8-progression.ts` |
| W2-04 | AUDIT-06 | **S2 中等** | D2 机制并存 | 招募体系同时存在重制版抽卡大厅 `RecruitHallPanel.tsx`（372L）与原版聚魂炉 `Wp9SoulPanel.tsx`（227L）+ `Wp9HubPanel.tsx`（517L），与「只换皮、不动骨」原则下统一走原版声望/聚魂招募的设计存在双轨分叉 | `apps/client/src/ui/panels/RecruitHallPanel.tsx`、`apps/client/src/ui/panels/wp9/Wp9SoulPanel.tsx`、`apps/server/src/services/hero-systems.ts:573-944` |

---

## 二、逐领域深度对照分析

### AUDIT-06：武将招募、聚魂、天赋、缘分、声望与修炼

1. **已核实达到原版一致的核心闭环（正面确认）**：
   - `data/tables/seed/wp9-hero-systems.json` 已完整导入 **34 张原版表（1,655 行）**：含 `general_groups(67)`、`general_group_bonuss(21)`、`reputations(81)`、`rank_templates(29)`、`factions(11)`、`faction_drops(166)`、`talent_templates(60)`、`general_quests(15)`、`premium_quests(9)`、`general_soul_*` 全套聚魂炉表、`training_*`（`training_template_exps(900)`）、`meditation_exps(110)`。
   - `apps/server/src/services/hero-systems.ts`（2,636L）经核实：**天赋挑战**（`challengeTalent` L487）与**武将/橙将任务战**（L2283、L2518）均调用真实战斗引擎 `simulateBattle`，并非假按钮。
   - `apps/server/src/services/wp9-modifier-loader.ts`（91L）已通过 `battle-context.ts:153` 注入战斗属性（`wp9.globalFlat` + `wp9HeroBonus.flat`）。
2. **确认差异**：
   - **武将全量缺口**：`heroes.json` 395 名 vs 原版 `general_templates` 448 行，缺少 53 行模板定义（含部分活动/特殊将领或变体）。
   - **招募双轨化**：重制版新增的 `RecruitHallPanel.tsx`（抽卡池）与原版 `Wp9SoulPanel.tsx`（聚魂炉 + 声望/势力招募）并存，属于重制版引入的非原版核心商业化入口。

### AUDIT-07：兵书、将星、升阶、神将星盘与武将升级

1. **已核实达到原版一致的核心闭环（正面确认）**：
   - `data/tables/seed/wp8-progression.json` 已完整导入 **24 张原版表（15,654 行）**：含 `general_book_templates(83)`、`general_book_user_armys(614)`、`general_star_*` 全套 10 表、`general_shengjies(4,940)`、`divine_general_stars(450)`、`general_upgrades(8,800)`、`tech_book_copy_settings(1)`。
   - `apps/server/src/services/wp8-progression.ts`（1,461L）经核实：**将星挑战**（`challengeGeneralStar` L938 -> L890 `simulateBattle`）走真实战斗引擎；升阶抽卡/升级/分解/兑换（L651-820）、神将星盘（L1114-1260）、8,800 级升级注灵（L1265-1340）、抄书队列（`freeBookCopy`/`goldBookCopy`/`claimBookCopy` L1344-1450）均已实装。
   - `apps/server/src/services/wp8-modifiers.ts`（54L）已通过 `battle-context.ts:152` 注入战斗属性。
2. **确认差异**：
   - `apps/server/src/routes/p7-systems.ts:153-155` 仍残留旧版无鉴权只读端点 `GET /p7/progression`，与权威 `routes/p7-wp8-progression.ts`（22 端点）并行存在，应清理避免前端误调或混淆。

### AUDIT-08：装备、护符、法宝、宝石、符石与科技树

1. **已核实达到原版一致的核心闭环（正面确认）**：
   - `data/tables/seed/wp10-equipment-tech.json` 已完整导入 **63 张原版表（22,134 行）**：涵盖装备打造/附魔/套装、护符（32 模板）、法宝（107 模板 + 5,312 属性参数 + 降级/继承/制衡）、宝石（43 模板 + 796 套装）、符石（90 模板 + 6 套装）、科技树（`tech_tree_node_templates(1,200)`、`tech_tree_node_infos(8,926)`、`tech_tree_node_connects(1,176)`、`tech_consumes(2,320)`）。
   - `apps/server/src/services/wp10-equipment-tech.ts:686-768`（`computeWp10Bonuses`）已确认将 WP10 1,200 节点科技树加成（`computeTechTreeBonuses`）、装备 4 件套（含「英雄意志」`heroicWill` -> `battle-context.ts:120` `fatalGuardOnce: true`）、护符宝石套装与符石共鸣全部汇总并接入 `battle-context.ts:154` 与 `player-modifiers.ts:366-375`。
   - 法宝降级（`downgradeArtifact` L1279）、继承（`inheritArtifact` L1308）、制衡（`zhihengArtifact` L1343）及科技队列购买/清 CD（L1783-1840）均已实现。
2. **核心差异（S1 双轨割裂）**：
   - **两套装备系统并存**：旧版 `EquipmentPanel.tsx`（读取 `items.json` 64 道具与 `heroRow.equipmentJson`）与新版 `Wp10EquipmentPanel.tsx`（读取 `wp10-equipment-tech.json` 打造装备）在 `ModalHost.tsx:272,290` 同时开放入口，且两套属性在 `player-modifiers.ts:368,375` **叠加生效**，破坏原版单一装备槽与数值平衡。
   - **两套法宝/宝石/符石系统并存**：`ArtifactGemRunePanel.tsx`（调用 `p7-artifact-gem.ts`，4 法宝/6 宝石/6 符文）与 `Wp10EquipmentPanel.tsx`（调用 `wp10-equipment-tech.ts`，107 法宝/43 宝石/90 符石）同时存在，并在 `player-modifiers.ts:371,375` 分别通过 `p7BonusesByHeroId` 和 `wp10BonusesByHeroId` **双重叠加**。
   - **两套科技树并存**：`GrowthPanel.tsx` / `TechTreeCanvas.tsx` 操作 `tech-tree.json`（41 节点简化树，汇入 `player-modifiers.ts:238-242`），而 `Wp10EquipmentPanel.tsx` 操作 `wp10`（1,200 节点原版树，汇入 `wp10BonusesByHeroId`），同样存在双重叠加与入口割裂。

---

## 三、Wave 2 审查文件覆盖清单

| 模块路径 | 行数 | 覆盖方式 | 关键发现 |
|---|---:|---|---|
| `apps/server/src/services/hero-systems.ts` | 2,636 | 全函数提取 + 战斗调用核验 | 天赋/橙将任务均走 `simulateBattle` |
| `apps/server/src/services/wp9-modifier-loader.ts` | 91 | 全文直读 | 已接入 `battle-context.ts` |
| `apps/server/src/services/wp8-progression.ts` | 1,461 | 全函数提取 + 战斗调用核验 | 将星挑战走 `simulateBattle`；升阶/抄书完整 |
| `apps/server/src/services/wp8-modifiers.ts` | 54 | 全文直读 | 已接入 `battle-context.ts` |
| `apps/server/src/services/wp10-equipment-tech.ts` | 1,856 | 全函数提取 + L680-770 直读 | 1,200 节点科技树与 `heroicWill` 已接入战斗 |
| `apps/server/src/services/p7-artifact-gem.ts` | 880 | 全函数提取 | 与 WP10 构成双轨叠加 |
| `apps/server/src/routes/p7-systems.ts` | 257 | 全文直读（L1-257） | 残留无鉴权 `/p7/progression` 只读接口 |
| `apps/client/src/ui/overlays/ModalHost.tsx` | 441 | 全路由核验 | 同时暴露旧 `equipment`/`artifact-gem`/`growth` 与 `wp10-equipment` |
