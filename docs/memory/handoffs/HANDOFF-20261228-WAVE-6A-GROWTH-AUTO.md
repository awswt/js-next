# HANDOFF — Wave 6A（阶段 6 · 高频养成与主线刚需）交付记录（2026-12-28）

> 对应任务单：[`docs/plans/WAVE-6A-TASK-LIST.md`](../../plans/WAVE-6A-TASK-LIST.md) 的 T6A-1 ~ T6A-8（T6A-9 / T6A-10 已在开工前核实为 main 已落地，见 §5）。
> 工作树：`E:\google\workspace\js\worktrees\wave-6a`，分支：`feat/wave-6a-growth-auto`（基线 `main af89324`）。
> 状态：开发完成 + 全量 typecheck / vitest 自检通过，**待独立审计，未合并、未推送**。

## 1. 交付摘要

| 项 | 状态 | 核心交付 |
| --- | --- | --- |
| T6A-1 主线自动征战托管（Ch.29） | ✅ 完成 | 状态机 `player_campaign_auto` + 5 接口：`GET /campaign/auto/state`、`POST /campaign/auto/{start,stop,finish,refresh}`；按轮结算体力/奖励，到期 refresh 体力不足只结算可负担轮次并保留剩余进度；前端 `CampaignAutoSection` / `StageAutoConfig`（入口在 `CampaignPanel` / `StageBriefingDrawer`）。 |
| T6A-2 修为兑换（Ch.14） | ✅ 完成 | 原版 4 表（`practice_exchanges` / `practice_exchange_golds` / `practice_exchange_rates` / `practice_money_exchanges`）+ `data/tables/seed/practice-exchange.json`；4 接口 `GET /practice-exchange/state`、`POST /practice-exchange/{exp,gold,copper}`；修为经 `rewards.ts` 落 `player_main_hero_currencies.practice` 同钱包。 |
| T6A-3 武将互换（Ch.19） | ✅ 完成 | `POST /heroes/switch/preview`、`POST /heroes/switch`：单事务原子互换等级/经验/星级培养/装备槽/护符法宝 + 阵型预设站位同步（禁主角、禁同一将）；前端 `HeroSwitchModal`（`HeroStagePanel` 入口 `hero-switch-entry`）。 |
| T6A-4 神格采矿（Ch.28） | ✅ 完成 | `GET /divinity/state`、`POST /divinity/battle`、`POST /divinity/harvest`；`divinity-mine.json`（`god_yields` / `god_bonuss`）导出；神格石入 `wp7.currencies` 同钱包并与封神榜神格槽升级 useStone 互通；前端 `DivinityMinePanel` / `DivinityMineView`。 |
| T6A-5 橙魂兑换（Ch.15） | ✅ 完成 | 接入原版 `orange_soul_exchanges` 2 档配置（`orangeSoulTiers`）到既有 WP8 兑换链路。 |
| T6A-6 圣阶抽卡（Ch.18） | ✅ 完成 | 指定 `bagId` 卡包、`baodi_times` 50 次保底（跨日累计不清零）、按 `disassemble_num` 分解与 `buy_num` 定向购卡（`disassembleShengjie` / `buyShengjie`）。 |
| T6A-7 将星 | ✅ 完成 | 多将编队（`poolIds`，最多 5 将）、10 轮进度、定向复活（前 4 次免费、之后 40 元宝）；`selectGeneralStar` / `reviveGeneralStar` 扩展。 |
| T6A-8 封神榜成就 | ✅ 完成 | `activateGodAchievementGroup` 分组逐阶激活（216 条覆盖；前阶未激活不可跳阶 409 / 不存在 404）；`GodListPanel` 分组进度 + 红点 + 一键激活（`GodAchievementGroupsSection`）；`upgradeGodSlot` useStone 神格石补足神格槽升级。 |

## 2. 关键文件

- 服务端路由：`apps/server/src/routes/wave6a-campaign-auto.ts`、`wave6a-practice-exchange.ts`、`wave6a-hero-switch.ts`、`wave6a-divinity.ts`（`apps/server/src/routes/index.ts` 已注册 4 个）。
- 服务：`services/campaign-auto.ts`、`services/practice-exchange.ts`、`services/hero-switch.ts`、`services/divinity-mine.ts`、`services/divinity-config.ts`、`services/wp8-progression.ts`、`services/wp14a-godlist-world.ts`、`services/team-attribute-bonuses.ts`。
- 共享 Schema：`packages/shared/src/schemas/wave6a-{campaign-auto,practice-exchange,hero-switch,divinity}.schema.ts` 及 `wp8-progression.schema.ts` / `wp14a-godlist-world.schema.ts` 扩展。
- 配置表：`data/tables/seed/practice-exchange.json`、`divinity-mine.json`、`wp8-progression.json`；导出工具 `tools/extractor/export-{practice-exchange,divinity-mine}.mjs`。
- 客户端：`net/{campaign-auto-api,practice-exchange-api,hero-switch-api,divinity-api}.ts` 与 `ui/panels/` 下 `campaign/CampaignAutoSection.tsx`、`campaign/StageAutoConfig.tsx`、`hero-switch/HeroSwitchModal.tsx`、`p7/Wp8Wave6aSections.tsx`、`wp14a/DivinityMinePanel.tsx`、`wp14a/DivinityMineView.tsx`、`wp14a/GodAchievementGroupsSection.tsx`（并接线 `CampaignPanel` / `StageBriefingDrawer` / `HeroStagePanel` / `Wp8ProgressionPanel` / `GodListPanel` / `GrowthPanel`）。
- 测试：服务端 `wave6a-{campaign-auto,practice-exchange,hero-switch,divinity,wp8-alignment,godlist-achievements}.e2e.test.ts`（8+6+5+4+4+2 = 29）；客户端 `wave6a-{campaign-auto,divinity,godlist-achievements,hero-switch,practice-exchange,wp8}-ui.test.tsx`（7+7+2+6+8+5 = 35）。

## 3. 验证记录（全量）

- 三包 typecheck 全绿：`pnpm --filter @js/shared typecheck`、`@js/server`、`@js/client`。
- `@js/shared vitest run --maxWorkers=2`：34 passed | 1 skipped（312 passed | 7 skipped）。
- `@js/server vitest run --maxWorkers=2`：61 passed | 1 skipped（382 passed | 4 skipped；需先 `pnpm --filter @js/admin build` 生成 admin dist，否则既有 `cdk-vip` 用例 503）。
- `@js/client vitest run --maxWorkers=2`：84 passed（511 passed）。
- 本轮修掉的 2 个门禁回归（全量 client 首跑失败）：
  - `ui-modernization-guard.test.ts`：`StageAutoConfig.tsx` / `HeroSwitchModal.tsx` / `Wp8Wave6aSections.tsx` 的原生 `<input type=number>` / `<select>` 已改 `QuantityStepper` / `SelectMenu`（kit）。
  - `r3c-tech-god-ui.test.tsx`：`GodListPanel.tsx:336` `text-[11px]` → `text-[12px]`。
- 客户端复验：`ui-modernization-guard`、`r3c-tech-god-ui` + 4 个 wave6a UI 测试 6 文件 31/31 过；client 全量 84/511 全过。

## 4. 边界与未做

- 未改 Wave 6B 专属文件（`p7-pve-towers.ts`、`wp11-pve.ts`、`p7-systems.ts`、`services/wp11-pve.ts`、`p7-dongtian-grave.ts`、`PveTowersPanel.tsx`、`Wp11PvePanel.tsx`）。
- 未做浏览器 / MuMu 12 真机目击验收（留待独立审计）。
- 未更新 ROADMAP / REMAINING-PARITY-AND-BACKLOG / MEMORY（按 AGENTS.md §2 审计合并后由审计方更新）。

## 5. 复核项

- T6A-9（D1a/D1b）：橙宝石特殊摘除 90%/100%、法宝降级返还 90%/100% —— 已在 main 落地并复核，本分支仅有 `wp10-equipment-tech` / `team-attribute-bonuses` 的配套改动。
- T6A-10（D2）：星宿天赋 760 行 `army_stars` —— 已由 `cc1286b` 交付，降为复核项。
