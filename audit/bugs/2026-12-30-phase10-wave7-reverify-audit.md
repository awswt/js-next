# Phase 10 / Wave 7 (`feat/phase-7-v1.2`) 修复复验审计报告 (Round 2)

- **复验日期**: 2026-12-30
- **复验分支 / Commit**: `feat/phase-7-v1.2` (`HEAD e7d5c72`，较首轮 `62c5e12` 新增修复提交 `e7d5c72 fix(phase-7): close independent audit findings and PG write regressions`)
- **Worktree**: `E:\google\workspace\js\worktrees\phase-7-integration`
- **主仓库基线**: `E:\google\workspace\js\js-next` (`main` 仍停留在 `a1b9e2c merge(wave-6b)`)
- **复验方式**: 100% 由 Gemini 直接读取改动源码与测试（零脚本扫代码、零第三方 Agent 委托），并在本地实跑 TypeScript 门禁、三端受影响 Vitest 套件与本地 PostgreSQL 16 (`jsnext_p7_close_test`) 实连集成测试。

---

## 一、确认缺陷逐项复验结果 (Confirmed Findings Closure)

首轮审计确认的 **2 个 P1 + 3 个 P2 已全部在 `e7d5c72` 中完成根因修复并实跑验真，本轮无新增 P0/P1/P2 缺陷**：

| 编号 | 原问题 | 修复核验依据（直接读源码 + 实跑测试） | 复验状态 |
| :--- | :--- | :--- | :--- |
| **P1-1** | `T7-E3` Live2D 并发纹理加载 `push` 顺序竞态导致图层串图 | `apps/client/src/assets/hero-live2d-webgl-rig-v2.ts:24-40,160-169` 抽出 `loadRigLayerTextures`，使用 `Promise.allSettled` 按 `manifest.layers` 下标 `loadedTextures[index] = await load(...)` 落位；任一失败时等全部 settle 后统一 `dispose()` 已加载贴图避免晚到泄漏。`hero-live2d-webgl-rig-v2.test.ts:211-249` 新增逆序完成与失败回收用例，实跑 **16/16 PASS**。 | **CLOSED** |
| **P1-2** | `T7-CLOSE §6` × Wave 6C `monster_help` (id=4) 外部冷却接缝缺失 | `data/tables/seed/wave7-cooldowns.json:125` 补齐 `hooks.monster_help.cdTierIndex: 5`（60s）；`apps/server/src/services/wave7-cooldowns.ts:59-66` 新增 `resolveWave7ExternalCooldownSec`；`apps/server/src/routes/wave6c-capital-monsters.ts:66` 与 `apps/server/src/services/wave6c-capital-monsters.ts:854,880,913-919` 已在 `assistFriendCapitalMonster` 事务内接入战前 `assertWave7CooldownReady` 与战后 `triggerExternalWave7Cooldown`。`wave6c-capital-monsters.test.ts:890` 新增接缝回归用例，实跑 **10/10 PASS**。 | **CLOSED** |
| **P2-1** | `T7-CLOSE §7.5` `wave7-pg-dialect.test.ts` 仅测 GET 未测规定 4 模块 PG16 写/回滚 | `apps/server/src/__tests__/wave7-pg-dialect.test.ts`（507L）已全面补齐：① 22 表幂等建表；② 01 冷却写/清 CD/余额不足回滚；③ 06 阵核首开 17 棋子与 `requestId` 幂等升级；④ 71 俱乐部团购入账/二次不双发/主键 `23505` 兜底；⑤ 59 跨服竞猜提交/同赛季覆盖写/非法答案回滚。实连本地 PG16 (`127.0.0.1:55432/jsnext_p7_close_test`) 实跑 **6/6 PASS** (9.20s)。 | **CLOSED** |
| **P2-2** | `T7-A2` `GET /wood-war/last-replay` 触发 `FOR UPDATE` 行锁与建档写入 | `apps/server/src/services/wood-war.ts:814-840` 与 `apps/server/src/routes/wood-war.ts:101-106` 改为纯 `readProfile(exec, playerId)` 只读查询，未建档直接返回 `{ hasReplay: false, ... }`，无锁无写副作用。`wave7-wood-war.test.ts` 实跑 **17/17 PASS**。 | **CLOSED** |
| **P2-3** | `T7-D1` `wave7-draft-duel.ts` 废弃 `activeRows` 查询与冗余二次读库 | `apps/server/src/services/wave7-draft-duel.ts:511-572` 已删除 `activeRows` 死查询与空 `if` 块，改为 `rowToPatch(s)` 快照 diff + `saveDraftStateCas`。`wave7-draft-duel.test.ts` 实跑 **13/13 PASS**。 | **CLOSED** |

### 附带核查项与非阻塞微瑕观察项
- **附带修复核查通过**：`wave7-club-groupon.ts:503` + `wave7-club-groupon.schema.ts:50`（`legacy` 模式过滤空页签，避免触发 `items min(1)` 校验失败）实跑 **9/9 PASS**；`wood-war` 任务卡 `canTake` 判定（`wave7-wood-war.test.ts` #8b）已通过。
- **非阻塞观察项（Nit，不构成 P2）**：`apps/server/src/services/wave7-draft-duel.ts:558-559`（`getCurrentDraft`）中先执行 `await saveDraftStateCas(tx, s, prevVersion)` 再写 `s.updatedAt = now`，与 `getDraftSession`（`L527-528` 先赋值 `s.updatedAt = now` 再 CAS 写回）顺序不一致；因 `advanceDraftSessionTx` 内部多数分支已更新 `s.updatedAt`，仅在极少数未触及 `updatedAt` 的分支落库时间戳略滞后，不影响状态机与版本 CAS。

---

## 二、四项硬性检查汇总 (Four Hard Checks Summary)

1. **零 Mock / 真逻辑**：**PASS** — 全部修复均接入真实种子字段（`wave7-cooldowns.json` `cdTierIndex: 5`）、真实事务与真实 PG16 唯一键/回滚路径，无假实现。
2. **接线与生命周期**：**PASS** — `monster_help` 6C 接缝已打通，`loadRigLayerTextures` 在失败及 unmount 场景下均正确释放纹理资源，无泄漏。
3. **数据 / Schema / 备份 / 跨方言**：**PASS** — 22 张表双库建表幂等、2/20 备份白名单全绿（`wave-7-foundation.test.ts` 4/4 PASS），PG16 实连 4 条高风险写/回滚路径全部实跑通过（6/6 PASS）。
4. **构建 / 类型 / 测试门禁实跑记录（全部 ExitCode 0）**：
   - `pnpm --filter @js/shared build && pnpm --filter @js/shared typecheck && pnpm --filter @js/server typecheck`: **PASS**
   - `pnpm --filter @js/client typecheck`: **PASS**
   - `pnpm --filter @js/client exec vitest run --maxWorkers=10` (4 个受影响测试文件): **PASS** (`4 passed (4)`, `31 passed (31)`, 2.92s)
   - `pnpm --filter @js/server exec vitest run --maxWorkers=10` (6 个受影响核心测试文件): **PASS** (`6 passed (6)`, `67 passed (67)`, 23.12s)
   - `TEST_DATABASE_URL=.../jsnext_p7_close_test pnpm --filter @js/server exec vitest run --maxWorkers=1 src/__tests__/wave7-pg-dialect.test.ts`: **PASS** (`1 passed (1)`, `6 passed (6)`, 9.20s)

---

## 三、本轮复验文件覆盖清单 (Mandatory File Coverage Table)

| 文件路径 | 读取范围 | 覆盖状态 |
| :--- | :--- | :--- |
| `apps/client/src/assets/hero-live2d-webgl-rig-v2.ts` | L1–210 / 329L | 全部改动段 100% 覆盖 |
| `apps/client/src/__tests__/hero-live2d-webgl-rig-v2.test.ts` | L1–250 / 299L | 全部新增回归用例 100% 覆盖 |
| `apps/server/src/routes/wave6c-capital-monsters.ts` | 全文 (71L) | 100% 覆盖 |
| `apps/server/src/services/wave6c-capital-monsters.ts` | L840–953 / 953L | 助战与冷却接缝 100% 覆盖 |
| `apps/server/src/services/wave7-cooldowns.ts` | L50–90, L270–409 / 409L | 全部改动段 100% 覆盖 |
| `data/tables/seed/wave7-cooldowns.json` | 全文 (137L) | 100% 覆盖 |
| `apps/server/src/__tests__/wave6c-capital-monsters.test.ts` | L810–920 / 967L | 接缝回归用例 100% 覆盖 |
| `apps/server/src/routes/wood-war.ts` | L80–108 / 108L | 改动段 100% 覆盖 |
| `apps/server/src/services/wood-war.ts` | L270–420, L800–841 / 841L | 改动段 100% 覆盖 |
| `apps/server/src/services/wave7-draft-duel.ts` | L160–310, L315–430, L510–585 / 947L | 改动段与 CAS 实现 100% 覆盖 |
| `apps/server/src/services/wave7-club-groupon.ts` | L460–520 / 723L | 改动段 100% 覆盖 |
| `packages/shared/src/schemas/wave7-club-groupon.schema.ts` | 全文 (70L) | 100% 覆盖 |
| `apps/server/src/__tests__/wave7-pg-dialect.test.ts` | L1–507 / 507L | 全文核查 + PG16 实连实跑 |
| `docs/ROADMAP.md` | 全文 (61L) | 100% 覆盖 |
| `docs/REMAINING-PARITY-AND-BACKLOG.md` | L40–97 / 97L | Wave 7 段 100% 覆盖 |
| `E:\google\workspace\js\art-phase7-d01\phase7-evidence\` | 目录核查 | 仍仅含 `mumu-launch.png` |

---

## 四、诚实签收门禁 (Honest Sign-Off Gate)

- **代码与测试层签收**: **CONVERGED / PASS（P0=0, P1=0, P2=0）** — `feat/phase-7-v1.2` (`e7d5c72`) 在代码实现、6C 接缝、Live2D 贴图顺序、三端类型与单测、以及 PG16 实连 4 模块写/回滚路径上已全部达标。
- **排期总收口签收 (`PHASE-7-TASK-LIST.md` §十 T7-CLOSE)**: **仍余 3 项非代码收口门禁未执行（未合入 `main`）**：
  1. **§8 MuMu 16 项真机验收**：`E:\google\workspace\js\art-phase7-d01\phase7-evidence\` 仍只有 `mumu-launch.png`，缺少 16 项验收证据与 `ACCEPTANCE-RECORD.md`。
  2. **§9 收口文档更新**：`docs/ROADMAP.md` §四（L59–60）未勾选，`docs/REMAINING-PARITY-AND-BACKLOG.md`（L47–48, L84–96）未更新 `T7-` 进度。
  3. **§10 合入 `main` 与清理 worktree**：主仓 `E:\google\workspace\js\js-next` 仍停留在 `a1b9e2c merge(wave-6b)`。
