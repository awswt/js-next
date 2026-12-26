# Wave 1 核心域差异审查报告（战斗 / 阵型 / 战役 / 主角流派 / 关卡条件 / 3D 回放对齐）

- **审查日期**：2026-12-25（零脚本全量直读二次深审更新）
- **审查分支**：`audit/full-gameplay-parity-20261225`（零生产代码修改）
- **已 100% 逐行通读的核心文件**：
  - `packages/shared/src/battle/engine.ts`（1,487 行全量）
  - `packages/shared/src/battle/targeting.ts`（158 行全量）
  - `packages/shared/src/battle/parity-effects.ts`（396 行全量）
  - `packages/shared/src/battle/parity.ts`（L1–540 / 664 行）
  - `packages/shared/src/formulas/formations.ts`（380 行全量）
  - `packages/shared/src/formulas/campaign-conditions.ts`（152 行全量）
  - `packages/shared/src/formulas/main-hero-forms.ts`（L1–196, L575–654）
  - `apps/server/src/services/battle-context.ts`（179 行全量）
  - `apps/server/src/routes/campaign.ts`（L1–400 / 599 行）
  - `apps/server/src/routes/main-hero.ts`（L1–280 / 321 行）
  - `apps/client/src/ui/panels/formation/FormationGrid.tsx`（179 行全量）
  - `apps/client/src/ui/panels/formation/formation-utils.ts`（118 行全量）
  - `apps/client/src/battle/playback.ts`（291 行全量）
  - `apps/client/src/scenes/battle/battle-timeline.ts`（L1–300 / 416 行）

---

## 核心差异清单（Wave 1）

### [S0] W1-01：4×4 布阵 UI 与 3×3 战斗引擎/3D 舞台坐标错乱（实战站位与技能目标全面错位）
- **源码证据**：
  - `apps/client/src/ui/panels/formation/FormationGrid.tsx:76-105` & `formation-utils.ts:18-28`：客户端已按原版 4×4 阵位 `locations`（1..16）展示，但保存/映射 `slot` 时直接取 `locations` 数组下标 `0..7`。例如天覆阵 `locations = [6, 2, 7, 5, 10, 11, 3, 8]` 中，位于**最前排**的 `loc=3` 被映射为 `slot=6`。
  - `packages/shared/src/battle/targeting.ts:12-14` & `engine.ts:163`：战斗引擎硬编码 **3×3 九宫格** `rank = Math.floor(slot / 3)`、`lane = slot % 3`（`0..2` 前排、`3..5` 中排、`6..8` 后排）。
  - `apps/client/src/scenes/battle/battle-timeline.ts:12-31`：`GRID_RANK_COUNT = 3; GRID_LANE_COUNT = 3` 同样按 3×3 解码 3D 站位坐标。
- **严重后果**：玩家在 4×4 阵型里摆在最前排的肉盾（如 `loc=3` → `slot=6`），进入战斗引擎与 3D 战场后会被判定为**最后排**；所有按排/列/前排/后排索敌的技能（`RANK`/`LANE`/`SINGLE_FRONT`/`SINGLE_BACK`/`FRONT_ROW_ENEMY`）全部打错人！
- **关联差异**：`formulas/formations.ts` 阵型解锁仍使用 `design-projection:player_level` 投影表而非原版主线/科技解锁条件。

### [S0] W1-02：`parity-effects.ts` 仅实现 28 / 104 种原版特技效果（74.5% 槽位空转）
- **源码证据**：`packages/shared/src/battle/parity-effects.ts`（396 行全量核对）仅覆盖 28 种 `effectKind`，原版 104 种特技效果中 76 种未实现，1,415 条 `specialities` 中 1,080 条无对应实战逻辑。

### [S0] W1-03：客户端战斗回放与 3D 舞台完全丢弃 `round.spiritActions`（灵兽战斗隐身 + 血量失真）
- **源码证据**：
  - `apps/client/src/battle/playback.ts:54-62`（`flattenActions`）只遍历 `round.actions`，未读取 `round.spiritActions`。
  - `apps/client/src/battle/playback.ts:251-290`（`computeUnitStats`）只汇总 `round.actions`，漏计灵兽伤害与治疗。
  - `apps/client/src/scenes/battle/battle-timeline.ts:272-282`（`buildBattlePlaybackTimeline`）同样只展平 `roundFrame.actions`。
- **严重后果**：灵兽虽在服务端引擎回合初生效，但在客户端 3D 回放中完全不播放动作/特效/飘字，且回放期间血条/怒气与终局状态脱节。

### [S1] W1-04：`engine.ts:854` 忽略 `target.fatalGuardOnce`（天赋/主角流派免死 100% 失效）
- **源码证据**：
  - `apps/server/src/services/battle-context.ts:120` 将玩家天赋/主角流派提供的致命免疫写入 `snapshot.fatalGuardOnce = true`。
  - `packages/shared/src/battle/engine.ts:118-119` 将其拷贝到 `BattleUnitState.fatalGuardOnce`（甚至重复写了两次 spread）。
  - **但是** `engine.ts:854` 致死保护分支仅判断 `if (killed && targetTraits?.fatalGuard && !target.fatalGuardUsed)`，而 `targetTraits`（`engine.ts:346-356`）只由 `unit.specialities` 聚合生成，**从未读取 `target.fatalGuardOnce`**！导致 `battle-context.ts` 下发的所有 `fatalGuardOnce` 在实战中 100% 为死代码。

### [S1] W1-05：`engine.ts` 存在特技反击与阵型反击双重触发漏洞 + 灵兽盲目轮询
- **源码证据**：
  - `engine.ts:944-962`（特技反击，检查 `ctx.depth === 0`）与 `engine.ts:1058-1067`（阵型/属性反击，检查 `(ctx.counterDepth ?? 0) === 0` 且未递增 `depth`）为两段独立逻辑，受击单位若同时具备特技反击与高 `counterRate`，单次受击可连续反击两次。
  - `engine.ts:1359` 灵兽施法按 `(round - 1) % castable.length` 机械轮询，未还原原版灵兽怒气/触发条件逻辑。

### [S1] W1-06：主角主动绝技残缺（仅 2 个可实战技能）
- **源码证据**：`formulas/main-hero-forms.ts` & `routes/main-hero.ts` 核实：主角仅 2 个战斗可用主动技（`2005`、`2006`）；默认 `2189` 未迁移；`1701` 因缺混乱（confusion）机制被禁用；`1002~1004` 标记 `unlockable: false`。

### [S1] W1-07：战役敌方漏传灵兽（941 行配置未生效）且缺 `CampaignAuto` 托管
- **源码证据**：`apps/server/src/routes/campaign.ts:191` 组装敌方快照时未传入 `enemySpiritBeasts`（原版敌方灵兽表 941 行未介入战役），且无自动扫荡/连续推图状态机 `CampaignAuto`。

### [S1] W1-08：`NO_DAMAGE_HERO` 战役三星条件漏检 `spiritActions`
- **源码证据**：`packages/shared/src/formulas/campaign-conditions.ts:43-56` 仅遍历 `round.actions`，若敌方灵兽对指定护送武将造成伤害，三星条件仍误判为无伤通过。

### [S1] W1-09：养成系统战斗属性脱节（灵兽专精 / 军团科技 / 拼图 0 战斗加成）
- **源码证据**：`apps/server/src/services/battle-context.ts`（179 行全量）与 `player-modifiers.ts`（439 行全量）核实：`spirit_specs`（820 级）、WP13 `guild_tech`、WP12 `puzzle` 均未注入 `battle-context` 数值汇总，实战加成为 **0**。
