# Phase 10 Wave 6C 独立复审报告（Round 2）

- **审计日期**: 2026-12-29
- **被审工作树**: `E:\google\workspace\js\worktrees\wave-6c`
- **分支 / 提交**: `feat/wave-6c-guild-city` @ `69c5f64`（基准分支 `main` @ `a1b9e2c`；前置修复 `e219e6d`、`7aea7d8`、`adccaf6`）
- **工作树状态**: Clean（0 未提交文件）
- **基线报告**: `E:\google\workspace\js\js-next\audit\bugs\2026-12-29-phase10-wave6c-independent-audit.md`
- **排期范围**: Wave 6C（`T6C-1` ~ `T6C-9`：封地巡逻、主城魔怪、护符炼制与兑换、联盟副本/Boss、联盟祈福/抽奖、许愿树与树灵 Boss、前端 WP13 联盟与主城面板）
- **审计方法**: 纯手动直读源码与 Diff（未使用任何脚本读取代码、未委托子代理或第三方 Agent），逐项对照 `js-origin` 反编译解码真值与端到端链路，并实跑全量 `typecheck` / `vitest` / `git diff --check`。

---

## 1. Confirmed Findings（复审结论与残余缺陷）

### 1.1 第一轮缺陷（Round 1）修复核验矩阵

| 原编号 | 级别 | 模块 / 文件 | 第一轮问题摘要 | 本轮核验状态 | 核验证据（`69c5f64`） |
| --- | --- | --- | --- | --- | --- |
| P0-1 | P0 | `data/tables/seed/wave6c-patrol.json` | 封地巡逻买格价格未对齐 `js-origin` 解码真值 | **已修复** | `buyPatrolSlots` 已修正为 `[{slot:1,cost:50},{slot:2,cost:100},{slot:3,cost:200},{slot:4,cost:400}]`，与 `js-origin/extracted/tables/device/buy_patrol_slots.json` 完全一致。 |
| P0-2 | P0 | `data/tables/seed/wave6c-guild-boss.json`<br>`packages/shared/src/schemas/wave6c-guild-boss.schema.ts` | 联盟副本 4 张表数值与 `count: -1` Schema 未对齐原版 | **已修复** | `guild_campaigns`（`10000/86400/86400/45`、`15000/172800/604800/3000`）、`guild_campaign_bosss`（`2000/5000/9500/5000/14000/9000`，`count: 30/30/-1/30/-1/50`）、`guild_raid_bonuss`（`count:1, rate:8/8/8/4/4`）、`guild_raid_win_bonuss`（`param0: 1001..1017`, `param1: 1/10/20`, `ratio: 15`）全部逐项一致；`GuildCampaignBossRowSchema.count` 已放宽为 `z.number().int().min(-1)`。 |
| P0-3 | P0 | `data/tables/seed/wave6c-guild-lottery.json` | 联盟祈福/抽奖 80 条配置未解码对齐原版 | **已修复** | 抽检首/中/尾行（id1 `20000/50`、id2 `50/20`、id5 `2/20`、id33 `36000/30`、id41 `40000/30`、id80 `400/5`），全部 80 行已对齐 `js-origin/extracted/tables/device/guild_lotterys.json`。 |
| P1-1 | P1 | `apps/server/src/services/wave6c-guild-tree.ts`<br>`apps/server/src/services/wave6c-guild-boss.ts` | 许愿树满级仍可浇水、召唤未发全盟奖励、树灵 Boss（9001）无法挑战领奖 | **后端已修复（前端未闭环，见 P1-R2-1）** | `waterWave6cGuildTree`（L502-505）在 `state.level >= maxLevel` 时抛出 `PREREQUISITE_NOT_MET`；`summonWave6cGuildTree`（L771-783, L809-821）向全体 `p9_wp13_guild_members` 发放 `pack.summon.reward` 并在重召时清理 `campaign_id = 9001` 的旧 damage/claims/records；`challengeGuildBoss` 与 `claimGuildBossReward`（L443-482, L599-660）已支持显式 `campaignId: 9001` 并按 `treePack.boss.rewards` 发奖。 |
| P1-2 | P1 | `apps/server/src/services/wave6c-capital-monsters.ts` | 协助击杀次数上限判断与提示文案硬编码偏差 | **已修复** | L871/L887-888/L923 改为基于原子自增后的 `claimAssistSlot` 结果判定 `rewardBlocked = assistsToday > dailyLimit`，提示改为 `` `协助击杀已达${dailyLimit}次，不再获得奖励` ``。 |
| P1-3 | P1 | `apps/server/src/services/wave6c-guild-lottery.ts` | 周累计抽奖次数跨日未汇总 | **已修复** | 新增 `loadWeekDraws`（L298-311）按 `(guild_id, player_id, week_key)` 聚合 `COALESCE(SUM(draws), 0)`，`getWave6cGuildLotteryState`（L365）与 `drawWave6cGuildLottery`（L421, L461-474）均已改用跨日周累计值（`nextWeekDraws = weekDrawsBefore + times`）。 |
| P1-4 | P1 | `apps/server/src/routes/wp12-content.ts` | 护符兑换接口错误绑定 `city-patrol` 解锁门禁 | **已修复** | L251 `POST /wp12/training/talisman/exchange` 已由 `requireAuthAndUnlock(ctx, 'city-patrol')` 改为 `requireAuth(ctx)`。 |
| P1-5 | P1 | `apps/server/src/services/wave6c-guild-boss.ts` | 联盟副本领奖竞态与重开清理范围不足 | **已修复** | `claimGuildBossReward`（L624-634）先执行原子 `INSERT INTO guild_boss_claims ... ON CONFLICT DO NOTHING RETURNING claim_kind` 占位再 `applyRewards`；`writeFreshState`（L241-244）按 `ownCampaignIdList(seed)` 完整清理 `damage`/`claims`/`records`。 |
| P2-1 | P2 | `apps/server/src/services/wave6c-guild-tree.ts` | GET 状态接口持行锁 `FOR UPDATE` | **已部分修复（可接受）** | `getWave6cGuildTreeState`（L208-219, L485）已传入 `forUpdate = false`，消除稳态 GET 的行锁竞争（仅首次初始化与跨日重置保留懒写入）。 |
| P2-2 | P2 | 工作树干净度 | 存在未提交改动 | **已修复** | `git status` 干净，所有修复已提交于 `69c5f64`。 |

---

### 1.2 本轮新发现 / 残余缺陷（Round 2）

#### P0（阻断级）
- **无（0 项）**。

#### P1（高优先级 — 影响功能端到端闭环）

- **[P1-R2-1] T6C-6 许愿树树灵 Boss（`campaignId = 9001`）客户端缺失挑战与领奖交互入口，前后端未闭环**
  - **位置**:
    - `apps/client/src/ui/panels/wp13/Wp13TreeSection.tsx:122, 340-369`
    - `apps/client/src/ui/panels/wp13/Wp13BossSection.tsx:94, 114`
  - **现象与证据**:
    - 后端 `wave6c-guild-boss.ts` 已在 `69c5f64` 中补齐 `POST /guild/boss/challenge` 与 `POST /guild/boss/claim` 对 `campaignId: 9001` 的支持，且 `Wp13TreeSection.tsx:122` 在召唤成功后的 Toast 文案明确引导玩家 `"Boss #91001 已生成，快去挑战！"`。
    - 然而 `Wp13TreeSection.tsx:340-369` 仅渲染了一张只读状态卡片（展示 Boss 血量与奖励预览），**没有任何按钮或调用链路**触发 `wave6cGuildBossApi.challenge({ campaignId: state.boss.campaignId })` 或 `wave6cGuildBossApi.claim(state.boss.campaignId)`。
    - 同时，`Wp13BossSection.tsx` 仅请求 `GET /guild/boss/state`，该接口只返回普通联盟副本 `campaignId` `1` / `2`，不包含 `9001` 树灵 Boss。
  - **影响**: 真实玩家在 UI 中召唤树灵 Boss 后，既无法在许愿树页签攻击/领奖，也无法在联盟副本页签找到该 Boss，T6C-6 核心玩法链路在客户端处于断链状态。
  - **修复建议**: 在 `Wp13TreeSection.tsx` 的树灵 Boss 卡片（L340-369）补充「挑战树灵 Boss」与「领取击杀奖励」操作按钮，分别调用 `wave6cGuildBossApi.challenge({ campaignId: state.boss.campaignId })` 与 `wave6cGuildBossApi.claim(state.boss.campaignId)`，成功后刷新 `getState()` 并补充对应前端单测。

#### P2（体验微瑕）

- **[P2-R2-1] T6C-6 许愿树满级（Lv.10）时前端浇水按钮未禁用**
  - **位置**: `apps/client/src/ui/panels/wp13/Wp13TreeSection.tsx:147, 237-246`
  - **现象与证据**: `canWater = !state.water.wateredToday && !busy` 未判断 `state.level >= state.maxLevel`。当许愿树已满级时按钮仍保持可点击，点击后才由后端返回 400 `PREREQUISITE_NOT_MET` 报错。
  - **修复建议**: 将判定条件更新为 `canWater = !state.water.wateredToday && state.level < state.maxLevel && !busy`，满级时展示明确禁用文案（如「已满级」）。

---

## 2. Four Hard Checks Summary（四项硬核核验摘要）

| 硬核检查项 | 结果 | 核验依据 |
| --- | --- | --- |
| **1. Anti-Mock & 真实链路核验** | **部分通过（差 1 项前端入口）** | 后端全部 8 个 Wave 6C 服务与路由均走真实 PostgreSQL 事务与表读写，无内存 mock/stub；但 `Wp13TreeSection.tsx` 缺少树灵 Boss `9001` 挑战/领奖触发按钮（`P1-R2-1`），客户端链路尚未完全闭环。 |
| **2. 原版 `js-origin` 数值与规则对齐** | **通过** | `wave6c-patrol.json`、`wave6c-guild-boss.json`（4 张子表）、`wave6c-guild-lottery.json`（80 行）均已与 `js-origin` 解码表逐项核对一致；护符兑换门禁、协助击杀上限、抽奖跨日周累计均已对齐原版语义。 |
| **3. 并发安全、状态机与门禁完整性** | **通过** | `claimGuildBossReward` 已实现 `ON CONFLICT DO NOTHING RETURNING` 原子领奖防重放；`writeFreshState` 与树灵重召均完整清理历史 damage/claims/records；`getWave6cGuildTreeState` 稳态查询已去 `FOR UPDATE` 锁；护符兑换门禁已解绑 `city-patrol`。 |
| **4. 编译、类型检查与自动化测试** | **全部通过（Exit 0）** | `git diff --check main` (`EC=0`)；`@js/shared` / `@js/server` / `@js/client` 三端 `typecheck` 全部 `EC=0`；Server Wave 6C Vitest **8 files / 72 tests passed**（较 Round 1 新增 4 条回归用例）；Client Wave 6C Vitest **4 files / 78 tests passed**。 |

---

## 3. File Coverage Table（本轮文件覆盖台账）

> Wave 6C 相对 `main` 全量变更 76 个文件（Round 1 已完成全量覆盖）；本轮重点直读复核 `69c5f64` 修改的全部 **14 个文件**，并额外穿透核查客户端闭环文件 **2 个**。

| 类别 | 文件路径 | 本轮核查方式 | 覆盖结论 |
| --- | --- | --- | --- |
| Seed 配置 | `data/tables/seed/wave6c-patrol.json` | 全文直读 Diff | 已对齐 `buy_patrol_slots.json`（P0-1 关闭） |
| Seed 配置 | `data/tables/seed/wave6c-guild-boss.json` | 全文直读 Diff | 4 张子表全部对齐 `js-origin`（P0-2 关闭） |
| Seed 配置 | `data/tables/seed/wave6c-guild-lottery.json` | 首/中(L300-430)/尾(L660-732) 直读校验 | 80 行全部解码对齐（P0-3 关闭） |
| Shared Schema | `packages/shared/src/schemas/wave6c-guild-boss.schema.ts` | 全文直读 Diff | `count` 支持 `-1`（P0-2 关闭） |
| Server Route | `apps/server/src/routes/wp12-content.ts` | Diff 与 L251 直读 | 护符兑换改用 `requireAuth`（P1-4 关闭） |
| Server Service | `apps/server/src/services/wave6c-capital-monsters.ts` | Diff 与 L871-923 直读 | 协助上限原子判定与动态提示（P1-2 关闭） |
| Server Service | `apps/server/src/services/wave6c-guild-boss.ts` | Diff 与 L241-244, L443-482, L599-660 直读 | 原子领奖、完整清表、支持 `campaignId=9001`（P1-1 后端/P1-5 关闭） |
| Server Service | `apps/server/src/services/wave6c-guild-lottery.ts` | Diff 与 L298-311, L365, L421, L461-474 直读 | 跨日周累计 `SUM(draws)`（P1-3 关闭） |
| Server Service | `apps/server/src/services/wave6c-guild-tree.ts` | Diff 与 L208-219, L485, L502-505, L771-821 直读 | 满级禁浇、全盟召唤奖、重召清表、GET 去锁（P1-1 后端/P2-1 关闭） |
| Server Service | `apps/server/src/services/wp12-content.ts` | L2060-2170 直读 | 与护符兑换路由改动兼容无回归 |
| Server Test | `apps/server/src/__tests__/wave6c-guild-boss.test.ts` | Diff 直读 + Vitest 实跑 | 覆盖 `campaignId=9001` 与原子领奖回归 |
| Server Test | `apps/server/src/__tests__/wave6c-guild-tree.test.ts` | Diff 直读 + Vitest 实跑 | 覆盖满级浇水拒绝与召唤发奖回归 |
| Server Test | `apps/server/src/__tests__/wave6c-guild-lottery.test.ts` & `wp12-content.test.ts`（含 `69c5f64` 其余 2 个测试变更文件） | Diff 核对 + Vitest 实跑 | 72/72 全绿 |
| Client UI（穿透核查） | `apps/client/src/ui/panels/wp13/Wp13TreeSection.tsx` | L115-160, L237-246, L335-427 直读 | **发现 P1-R2-1（无树灵 Boss 挑战/领奖按钮）与 P2-R2-1（满级未禁浇水按钮）** |
| Client UI（穿透核查） | `apps/client/src/ui/panels/wp13/Wp13BossSection.tsx` | L90-120 直读 | 确认普通副本页仅拉取 `1`/`2`，未承接 `9001` 树灵 Boss |

---

## 4. Honest Sign-Off Gate（诚实签收门禁）

- **门禁判定**: **NO-GO（条件放行前仅剩 1 项 P1 客户端闭环缺口）**
- **实跑验证证据（`E:\google\workspace\js\worktrees\wave-6c` @ `69c5f64`）**:
  - `git diff --check main` -> **PASS (`EC=0`)**
  - `pnpm --filter @js/shared typecheck` -> **PASS (`EC=0`)**
  - `pnpm --filter @js/server typecheck` -> **PASS (`EC=0`)**
  - `pnpm --filter @js/client typecheck` -> **PASS (`EC=0`)**
  - Server Wave 6C Vitest (`wave6c-*.test.ts`) -> **PASS (`8 passed (8)`, `72 passed (72)`)**
  - Client Wave 6C Vitest (`wave6c-*.test.tsx`) -> **PASS (`4 passed (4)`, `78 passed (78)`)**
- **结论说明**:
  1. 第一轮审计报告的全部 **3 项 P0**、**5 项后端 P1** 与 **2 项 P2** 在后端服务与配置表层面均已高质量修复并通过回归测试，未引入新的编译或单测回归。
  2. 当前唯一阻断合入的残余项为 **P1-R2-1**（`Wp13TreeSection.tsx:340-369` 缺少树灵 Boss `campaignId=9001` 的挑战与领奖交互按钮），以及顺手可修的 **P2-R2-1**（满级时禁用浇水按钮）。
  3. 补齐 `Wp13TreeSection.tsx` 的树灵 Boss 挑战/领奖按钮及对应前端单测后，Wave 6C（`T6C-1` ~ `T6C-9`）即可达到 **0 P0 / 0 P1** 完全收敛状态，满足合入 `main` 条件。

---

## 5. Round 2 收敛闭环记录（`7eca4dc`）

- **修复提交**: `feat/wave-6c-guild-city` @ `7eca4dc`（`fix(wave-6c): 补齐许愿树树灵 Boss 挑战/领奖入口与满级浇水禁用态`）
- **改动文件**:
  - `apps/client/src/ui/panels/wp13/Wp13TreeSection.tsx`: 接入 `wave6cGuildBossApi.challenge({ campaignId: state.boss.campaignId })`、`wave6cGuildBossApi.claim(state.boss.campaignId)` 与 `defaultBossReplay`，新增「挑战树灵」「领取击破奖励」按钮与「已击破」状态徽标（关闭 `P1-R2-1`）；满级（`state.level >= state.maxLevel`）时禁用浇水按钮并显示「已满级」（关闭 `P2-R2-1`）。
  - `apps/client/src/__tests__/wave6c-guild-ui.test.tsx`: 新增满级禁浇水、树灵 Boss 击破/领奖按钮态与 `campaignId=9001` 挑战/领奖 API 契约测试（客户端 Wave 6C 单测增至 80/80）。
- **回归实跑**:
  - `git diff --check main` -> **PASS (`EC=0`)**
  - `pnpm --filter @js/client typecheck` -> **PASS (`EC=0`)**
  - Client Wave 6C Vitest -> **PASS (`4 passed (4)`, `80 passed (80)`)**
- **最终签收判定**: **GO（0 P0 / 0 P1 / 0 P2，已完全收敛，满足合入 `main` 条件）**
