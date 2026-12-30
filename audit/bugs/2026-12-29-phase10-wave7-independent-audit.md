# Phase 10 / Wave 7 (`feat/phase-7-v1.2`) 独立代码审计报告

- **审计日期**: 2026-12-29
- **审计分支 / Worktree**: `feat/phase-7-v1.2` (`HEAD 62c5e12`) @ `E:\google\workspace\js\worktrees\phase-7-integration`
- **主仓库基线**: `E:\google\workspace\js\js-next` (`main` 仍停留在 `a1b9e2c merge(wave-6b)`)
- **对标排期规范**: `E:\google\workspace\js\js-next\docs\plans\PHASE-7-TASK-LIST.md`
- **审计执行方式**: 100% 由 Gemini 直接逐文件读取代码与配置（零脚本扫代码、零第三方 Agent 委托、只读审计未修改生产代码），并串行执行官方全套质量门禁。

---

## 零、执行结论与排期完成度总览

**最终判定：未真正完成（Conditional Hold — 禁止直接合入 `main`）。**

Wave 7 的 **7 个子波次功能开发主体（Foundation + 7A/7B/7C/7D/7E-1/7E-2/7E-3）已完成约 95%**，服务端业务逻辑、双库 Schema/DDL、路由装配、前端 HUD/Dock/Modal 接入、48 条 TTS 语音与 4 套 `webgl-rig-v2` 资源及全套单测/集成测试均已落地且全绿；但对照 `PHASE-7-TASK-LIST.md` 当前排期，仍存在 **2 个阻塞级 P1 功能/接缝缺陷**、**3 个 P2 代码/测试缺口** 以及 **4 项未关闭的 `T7-CLOSE` 收口门禁**，因此**排期内任务尚未真正完成**。

### 按子波次排期完成度矩阵

| 子波次 / 阶段 | 涵盖玩法与模块 | 代码/资源落地 | 关键缺口与状态 | 判定 |
| :--- | :--- | :--- | :--- | :--- |
| **Foundation** | 22 张表 DDL/Drizzle、11 份 Seed、奖励发奖器、`backup-repository` 覆盖、基础 UI 壳 | 完整落地 | 22 表齐备，2 表进备份白名单、20 表显式排除，测试全过 | **PASS** |
| **Wave 7A** | 01 冷却加速 (`cooldowns`)、41 木牛流马 (`wood-war`)、42 挂机冥想 (`idle-meditation`) | 主体落地 | **P1-2**: `monster_help` (id=4) 未接入已合入的 6C；**P2-2**: `GET /wood-war/last-replay` 触发 `FOR UPDATE` 写库 | **FAIL (P1)** |
| **Wave 7B** | 06 阵核系统 (`formation-core`，966 行服务端 + 效果加载器 + 面板/弹窗宿主) | 完整落地 | 事务、幂等、效果表与前端完整闭合 | **PASS** |
| **Wave 7C** | 70 战报分享与公开页 (`report-card` / `/battle/<id>`)、63 查看玩家 (`inspect-player`) | 完整落地 | 路由、`wp15-social` 3 端点、好友卡片/列表入口 (`FriendCardView.tsx:39`, `FriendsSection.tsx:96`) 符合排期 L3238 | **PASS** |
| **Wave 7D** | 57 简易商店、58 团战积分、59 押注工艺 (`craft-bet`)、62 选将对决 (`draft-duel`) | 主体落地 | **P2-3**: `wave7-draft-duel.ts` 存在废弃查询与冗余二次读库 | **PASS (含 P2)** |
| **Wave 7E-1** | 73 秘书入口 (`SecretaryModal`)、72 点将台 (`dianjiangtai`)、71 军团团购 (`club-groupon`) | 完整落地 | 路由、服务端事务防重领、前端弹窗与 Dock 按钮均已接通 | **PASS** |
| **Wave 7E-2** | 74 防沉迷 (`anti-addiction`)、78 语音包 v2 (`voice-cues.json` + 48 MP3) | 完整落地 | `assets:validate-voice` 48 cues / 48 bindings 全绿，48 个 MP3 实文件在位 | **PASS** |
| **Wave 7E-3** | D-01 Live2D `webgl-rig-v2` 运行时 + 4 英雄 6 层 `rig.json` | 存在运行时 Bug | **P1-1**: `mountWebglRigV2` 并发加载纹理按网络返回顺序 `push`，导致图层贴图错位串图 | **FAIL (P1)** |
| **T7-CLOSE** | §6 6C 接缝、§7.5 PG16 写路径验真、§8 MuMu 16 项真机验收、§9 文档更新、§10 合入主干 | **未收口** | 4 项收口门禁未完成 + **P2-1** PG 测试仅测 GET 未测规定 4 模块写/回滚 | **NOT DONE** |

---

## 一、确认缺陷清单 (Confirmed Findings)

### P0（阻塞启动 / 数据损坏 / 安全漏洞）
- **无已确认的 P0 缺陷**（无启动崩溃、无数据丢失、无鉴权绕过、无备份白名单漏表）。

---

### P1（功能缺陷 / 排期硬性接缝缺失 — 合入前必须修复）

#### [P1-1] `T7-E3` / D-01 Live2D 运行时：并发加载纹理存在竞态顺序错位，真机/网络环境下会导致图层贴图串图
- **文件与位置**: `apps/client/src/assets/hero-live2d-webgl-rig-v2.ts:138-168`（符号：`mountWebglRigV2`）
- **根因证据**:
  - 在 `L140-145`，代码通过 `await Promise.all(manifest.layers.map(async (layer) => { ... loadedTextures.push(tex); }))` 并发加载每个图层的纹理，但使用了 **`loadedTextures.push(tex)`**，导致 `loadedTextures` 数组中元素的排列顺序是**网络请求完成顺序**，而非 `manifest.layers` 的声明顺序。
  - 在 `L160-168`，构建 Mesh 材质时却按 `manifest.layers` 的索引取 `map: loadedTextures[index]`。
- **复现与影响**:
  - 4 套真实 `rig.json`（`apps/client/public/anime-heroes/live2d/hero_gen_{1208,211,67,99}/rig.json`）均包含 6 个图层：`body`、`face_base`、`mouth`、`brows`、`eyes`、`front_hair`。
  - 在真实 HTTP/WebView 环境下，小尺寸贴图（`mouth.webp`、`eyes.webp`、`brows.webp`）通常先于大尺寸贴图（`body.webp`、`front_hair.webp`）完成解码，结果导致 `mouth.webp` 被绑定到 `body` 网格、而 `body.webp` 被绑定到带眨眼缩放动画的 `eyes` 网格，造成角色画面严重错乱。
  - 现有单测未能捕获该问题，因为测试中的 mock `loadAsync` 是同步按序 resolve 的。
- **修复方向**:
  - 改为直接接收 `Promise.all` 返回的保序数组：`const loadedTextures = await Promise.all(manifest.layers.map(async (layer) => { ... return tex; }));`（或预分配数组按 `loadedTextures[index] = tex` 赋值），并在单测中补充逆序/乱序异步 resolve 的回归用例。

#### [P1-2] `T7-CLOSE §6` / `T7-A1` × Wave 6C 接缝：`monster_help` (id=4) 外部冷却未接入已合入的 6C 助战接口
- **文件与位置**:
  - `apps/server/src/services/wave6c-capital-monsters.ts:832-929`（符号：`assistFriendCapitalMonster`）
  - `apps/server/src/services/wave7-cooldowns.ts:268`（符号：`triggerExternalWave7Cooldown`）
- **根因证据**:
  - `feat/wave-6c-guild-city` 已合入 `feat/phase-7-v1.2`（提交 `6fc4fe9`），但全仓 `grep_search`（范围 `apps/server/src`）显示：
    - `monster_help` 在 `apps/server/src` 中 **0 处业务调用**；
    - `triggerExternalWave7Cooldown` 在生产代码中 **0 处调用者**（仅在单测 `wave7-cooldown.test.ts` 中被调用）。
  - `PHASE-7-TASK-LIST.md` §十 §6（`L10195-10220`）明确要求：当 Wave 6C 存在时，`assistFriendCapitalMonster` 必须在开战前调用 `assertWave7CooldownReady`，并在同一事务内战后调用 `triggerExternalWave7Cooldown`，同时在 `wave6c-capital-monsters.test.ts` 中补齐接缝回归测试。
- **复现与影响**:
  - 玩家通过 6C 助战好友王城妖魔时完全不触发、也不受 Wave 7 冷却项 `monster_help (id=4)` 约束，导致冷却中心该条目成为死数据/假状态。
- **修复方向**:
  - 在 `assistFriendCapitalMonster` 战斗事务内接入 `assertWave7CooldownReady` 与 `triggerExternalWave7Cooldown(..., 'monster_help')`，并在 `wave6c-capital-monsters.test.ts` 增加冷却阻断与加速放行的回归测试。

---

### P2（测试覆盖缺口 / 并发锁与冗余查询缺陷）

#### [P2-1] `T7-CLOSE §7.5` PG16 方言验证测试未覆盖排期要求的 4 模块写路径与 `?`→`$n` 转换
- **文件与位置**: `apps/server/src/__tests__/wave7-pg-dialect.test.ts:138-192`
- **根因证据**:
  - `PHASE-7-TASK-LIST.md` `L10344-10348` 明确要求 PG16 验真覆盖 4 条高风险写/回滚路径：① 01 冷却写/读；② 59 押注工艺幂等提交（验证 `queryCraftBetRaw` 的 `?`→`$1/$2` 占位符转换）；③ 06 阵核下单幂等；④ 71 军团团购重复领取拦截。
  - 当前 `wave7-pg-dialect.test.ts` 仅验证了 DDL 建表及 5 个 `GET` 只读接口（另有 `wave7-pg-concurrency.test.ts` 覆盖了木牛流马领取与选将邀请），上述 4 条指定写路径与 SQL 占位符转换在 PG16 下均未实际演练。
- **修复方向**: 在 `wave7-pg-dialect.test.ts` 补齐 4 条写路径与重复提交回滚用例，并在本地 PG16 容器实跑通过。

#### [P2-2] `T7-A2` 只读战报查询接口错误获取 `FOR UPDATE` 行锁并写库
- **文件与位置**:
  - `apps/server/src/routes/wood-war.ts:101-110`
  - `apps/server/src/services/wood-war.ts:816-824`（符号：`getWoodWarLastReplay`）
- **根因证据**: `GET /wood-war/last-replay` 内部调用 `loadOrInitProfile`，该方法会在事务内执行 `FOR UPDATE` 行锁并在缺失时 `INSERT/UPDATE wave7_wood_war_profiles`。
- **影响**: 纯只读 GET 接口产生写副作用与行锁竞争，违背 REST 幂等语义并在高并发下阻塞木牛流马状态更新。
- **修复方向**: `getWoodWarLastReplay` 改为纯 `SELECT` 只读查询，未建档玩家直接返回空战报（`null`）。

#### [P2-3] `T7-D1` 选将对决存在废弃 DB 查询与冗余二次读库
- **文件与位置**: `apps/server/src/services/wave7-draft-duel.ts:525-537`（`getDraftSession`）与 `552-565`（`getCurrentDraft`）
- **根因证据**:
  - `getCurrentDraft` 在 `L552-557` 执行了一次 `activeRows` 数据库查询，随后在 `L565` 直接 `void activeRows;` 丢弃结果。
  - `getDraftSession` 在 `L525-527` 存在空 `if` 块，并在 `L528` 再次调用 `await loadSessionRow(tx, id)` 仅用于 `JSON.stringify` diff 比对。
- **修复方向**: 删除 `activeRows` 废弃查询与空 `if` 块，消除无意义的数据库往返开销。

---

### 未完成的 `T7-CLOSE` 排期收口项（对照 `PHASE-7-TASK-LIST.md` §十）

1. **§6 6C 接缝未闭合**：`monster_help` 冷却未接入（即 P1-2）。
2. **§8 MuMu 16 项真机验收未完成**（`L10364-10400`）：`E:\google\workspace\js\art-phase7-d01\phase7-evidence\` 目录下**仅有 1 张 `mumu-launch.png`**，缺失全部 16 项玩法的截图/录屏证据与 `ACCEPTANCE-RECORD.md`。
3. **§9 收口文档未更新**（`L10420-10443`）：
   - `docs/ROADMAP.md` §四（`L59-60`）两个复选框仍为未勾选状态（`- [ ]`）；
   - `docs/REMAINING-PARITY-AND-BACKLOG.md`（`L47-48`, `L84-96`）仍为 0 条 `T7-` 进度记录，12+2 项仍标注为未实现。
4. **§10 合入 `main` 与 Worktree 清理未执行**（`L10466-10507`）：主仓 `E:\google\workspace\js\js-next` 当前仍停留在 `a1b9e2c merge(wave-6b)`，Wave 6C 与 Phase 7 均未合入主干。

---

## 二、四项硬性检查汇总 (Four Hard Checks Summary)

### 1. 零 Mock / 真逻辑检查 (Zero-Mock / Real-Logic)
- **结论**: **基本通过（除 P1-1 / P1-2 外无假实现）**
- 逐文件核查了 `wave7-cooldowns.ts`、`idle-meditation.ts`、`wood-war.ts`、`wood-war-battle.ts`、`formation-core.ts`、`wave7-report-mgr.ts`、`inspect-player.ts`、`wave7-simple-shop.ts`、`wave7-teamfight-points.ts`、`wave7-craft-support-reward.ts`、`wave7-craft-bet.ts`、`craft-bet-simulator.ts`、`wave7-draft-duel.ts`、`dianjiangtai.ts`、`wave7-club-groupon.ts`、`wave7-anti-addiction.ts` 等核心服务，均使用真实数据库事务、真实配置表/Seed 数据与真实奖励发奖器（`wave7-rewards.ts`），未发现硬编码假数据或空壳 Stub。
- 48 条语音 MP3 文件实存于 `apps/client/public/assets/audio/voice_v2/`；4 个 Live2D 英雄 `rig.json` 均含完整 6 图层结构。

### 2. 路由 / HUD / 生命周期接线检查 (Wiring & Lifecycle)
- **结论**: **主体通过，存在 1 处业务接缝缺失（P1-2）**
- **服务端路由**: `apps/server/src/routes/index.ts` 已正确挂载全部 11 个新增 Wave 7 路由插件及 `wp15SocialRoutes` 的 3 个新增端点。
- **前端入口**:
  - `apps/client/src/main.tsx` 已接入 `/battle/<id>` 公开战报页路由分流与 `webgl-rig-v2` 注册；
  - `HudRoot.tsx` 已挂载全部 6 个 Overlay Host（`Wave7aOverlays`、`FormationCoreModalHost`、`Wave7cOverlays`、`Wave7dOverlays`、`Wave7HubOverlays`、`AntiAddictionHost`）；
  - `GameplayMenuDock.tsx` 已挂载 4 组 Dock 按钮；
  - `T7-C2`（63 查看玩家）入口按排期 `L3238` 挂载于 `FriendCardView.tsx:39` 与 `FriendsSection.tsx:96`，无需额外 Dock 按钮（已核实非缺陷）。
- **缺失项**: `wave6c-capital-monsters.ts` 未接入 `wave7-cooldowns.ts` 的 `monster_help` 外部冷却（P1-2）。

### 3. 数据表 / Schema / 备份白名单与跨方言检查 (Data / Schema / Backup / Cross-Dialect)
- **结论**: **Schema 与备份白名单全绿；PG16 写路径验证不足（P2-1）**
- `wave7-ddl.ts` 与 `wave7-drizzle.schema.ts` 完整定义了 22 张 Wave 7 新表并支持 SQLite / PostgreSQL 双驱动。
- `db/backup-repository.ts` 覆盖检查通过：2 张阵核核心表纳入备份白名单，其余 20 张临时/日志/可重建表显式排除，`backup-coverage.test.ts` 与 `wave-7-foundation.test.ts` 均通过。
- `wave7-pg-dialect.test.ts` 仅验证了 GET 只读路径，未覆盖排期指定的 4 条 PG16 写/回滚与 `?`→`$n` 转换路径（P2-1）。

### 4. 官方构建 / 类型 / 测试 / 资源门禁实跑记录 (Build / Typecheck / Test / Asset Gates)
所有以下命令均在 `E:\google\workspace\js\worktrees\phase-7-integration` 串行实跑，全部返回 **ExitCode 0**：

| 序号 | 执行命令 | 结果 | 关键指标 |
| :--- | :--- | :--- | :--- |
| 1 | `pnpm --filter @js/shared build && pnpm --filter @js/shared typecheck` | **PASS** | 0 errors |
| 2 | `pnpm --filter @js/server typecheck` | **PASS** | 0 errors |
| 3 | `pnpm --filter @js/client typecheck` | **PASS** | 0 errors |
| 4 | `pnpm --filter @js/client run check:webview-css` | **PASS** | `index-Csi0hvjZ.css: OK` (263.1 KB, Chrome 110 WebView 兼容) |
| 5 | `pnpm --filter @js/client run assets:validate-voice` | **PASS** | `48 cues, 48 bindings` |
| 6 | `pnpm art:test` | **PASS** | `11/11` tests passed |
| 7 | `pnpm --filter @js/shared exec vitest run --maxWorkers=10` | **PASS** | `40 passed \| 1 skipped (41)` files, `349 passed \| 7 skipped (356)` tests (10.66s) |
| 8 | `pnpm --filter @js/client exec vitest run --maxWorkers=10` | **PASS** | `105 passed (105)` files, `736 passed (736)` tests (32.04s) |
| 9 | `pnpm --filter @js/server exec vitest run --maxWorkers=10` (14 个 Wave 7 测试 + `backup-coverage.test.ts`) | **PASS** | `15 passed (15)` files, `134 passed (134)` tests (30.95s) |

---

## 三、强制文件覆盖清单 (Mandatory File Coverage Table)

以下所有文件均通过原生只读工具直接读取核查（零脚本扫描）：

| 分类 | 文件路径 | 行数 / 读取范围 | 覆盖状态 |
| :--- | :--- | :--- | :--- |
| **文档与排期** | `docs/plans/PHASE-7-TASK-LIST.md` | L1–400, L2800–3276, L9867–10530 | 核心排期与验收段已核查 |
| **文档与排期** | `docs/ROADMAP.md` | 全文 (61L) | 100% 覆盖 |
| **文档与排期** | `docs/REMAINING-PARITY-AND-BACKLOG.md` | L40–97 / 97L | Wave 7 段 100% 覆盖 |
| **文档与排期** | `package.json` | 全文 (50L) | 100% 覆盖 |
| **Foundation** | `apps/server/src/db/wave7-ddl.ts` | 全文 (54L) | 100% 覆盖 |
| **Foundation** | `apps/server/src/db/wave7-drizzle.schema.ts` | 全文 (46L) | 100% 覆盖 |
| **Foundation** | `apps/server/src/services/wave7-rewards.ts` | 全文 (178L) | 100% 覆盖 |
| **Foundation** | `apps/server/src/db/wave7-seeds.ts` | 全文 (39L) | 100% 覆盖 |
| **Foundation** | `apps/server/src/routes/index.ts` | 全文 (129L) | 100% 覆盖 |
| **Foundation** | `apps/server/src/db/backup-repository.ts` | L65–250 / 373L | 白名单与排除段全覆盖 |
| **Foundation** | `packages/shared/src/index.ts` | 全文 (117L) | 100% 覆盖 |
| **Foundation** | `apps/client/src/main.tsx` | 全文 (29L) | 100% 覆盖 |
| **Foundation** | `apps/client/src/components/hud/HudRoot.tsx` | 全文 (143L) | 100% 覆盖 |
| **Foundation** | `apps/client/src/components/hud/GameplayMenuDock.tsx` | L372, L420–481 | Wave 7 挂载段全覆盖 |
| **Foundation** | `apps/client/src/components/wave7/Wave7Dialog.tsx` | 全文 (61L) | 100% 覆盖 |
| **Wave 7A** | `data/tables/seed/wave7-cooldowns.json` | 全文 (136L) | 100% 覆盖 |
| **Wave 7A** | `packages/shared/src/schemas/wave7-cooldown.schema.ts` | 全文 (135L) | 100% 覆盖 |
| **Wave 7A** | `packages/shared/src/schemas/wave7-wood-war.schema.ts` | 全文 (191L) | 100% 覆盖 |
| **Wave 7A** | `packages/shared/src/schemas/wave7-idle-meditation.schema.ts` | 全文 (52L) | 100% 覆盖 |
| **Wave 7A** | `apps/server/src/routes/wave7-cooldowns.ts` | 全文 (48L) | 100% 覆盖 |
| **Wave 7A** | `apps/server/src/routes/wood-war.ts` | 全文 (112L) | 100% 覆盖 |
| **Wave 7A** | `apps/server/src/routes/idle-meditation.ts` | 全文 (55L) | 100% 覆盖 |
| **Wave 7A** | `apps/server/src/services/wave7-cooldowns.ts` | 全文 (396L) | 100% 覆盖 |
| **Wave 7A** | `apps/server/src/services/idle-meditation.ts` | 全文 (198L) | 100% 覆盖 |
| **Wave 7A** | `apps/server/src/services/wood-war-battle.ts` | 全文 (171L) | 100% 覆盖 |
| **Wave 7A** | `apps/server/src/services/wood-war.ts` | 全文 (845L) | 100% 覆盖 |
| **Wave 7A** | `apps/client/src/components/wave7/Wave7aOverlays.tsx` | 全文 (22L) | 100% 覆盖 |
| **Wave 7A** | `apps/client/src/components/wave7/Wave7aDockButtons.tsx` | 全文 (66L) | 100% 覆盖 |
| **Wave 7A** | `apps/client/src/components/wave7/CooldownStatusWidget.tsx` | L1–150 / 318L | 入口与状态接线已核查 |
| **Wave 7A** | `apps/client/src/components/wave7/WoodWarPanel.tsx` | L1–150 / 1085L | 入口与状态接线已核查 |
| **Wave 7B** | `packages/shared/src/schemas/wave7-formation-core.schema.ts` | 全文 (179L) | 100% 覆盖 |
| **Wave 7B** | `apps/server/src/routes/wave7-formation-core.ts` | 全文 (110L) | 100% 覆盖 |
| **Wave 7B** | `apps/server/src/services/formation-core-effects-loader.ts` | 全文 (96L) | 100% 覆盖 |
| **Wave 7B** | `apps/server/src/services/formation-core.ts` | 全文 (966L) | 100% 覆盖 |
| **Wave 7B** | `apps/client/src/components/wave7/FormationCoreModalHost.tsx` | 全文 (103L) | 100% 覆盖 |
| **Wave 7B** | `apps/client/src/components/wave7/FormationCorePanel.tsx` | L1–150 / 891L | 入口与状态接线已核查 |
| **Wave 7C** | `packages/shared/src/schemas/wave7-report-card.schema.ts` | 全文 (83L) | 100% 覆盖 |
| **Wave 7C** | `apps/server/src/routes/inspect-player.ts` | 全文 (61L) | 100% 覆盖 |
| **Wave 7C** | `apps/server/src/routes/wp15-social.ts` | L490–558 / 558L | Wave 7 新增端点全覆盖 |
| **Wave 7C** | `apps/server/src/services/wave7-report-mgr.ts` | 全文 (240L) | 100% 覆盖 |
| **Wave 7C** | `apps/server/src/services/inspect-player.ts` | 全文 (509L) | 100% 覆盖 |
| **Wave 7C** | `apps/server/src/services/social.ts` | L125–170 / 352L | 战报分享接入段全覆盖 |
| **Wave 7C** | `apps/client/src/components/wave7/Wave7cOverlays.tsx` | 全文 (26L) | 100% 覆盖 |
| **Wave 7C** | `apps/client/src/components/wave7/ReportsTab.tsx` | L1–130 / 346L | 入口与交互段已核查 |
| **Wave 7C** | `apps/client/src/components/social/ChatDrawer.tsx` | L240–324 / 324L | 战报卡片段全覆盖 |
| **Wave 7C** | `apps/client/src/pages/PublicBattleReportPage.tsx` | L1–180 / 275L | 公开页主逻辑已核查 |
| **Wave 7C** | `apps/client/src/components/wave7/InspectPlayerModal.tsx` | L1–150 / 528L | 弹窗主逻辑已核查 |
| **Wave 7D** | `apps/server/src/routes/wave7-teamfight-shop.ts` | 全文 (69L) | 100% 覆盖 |
| **Wave 7D** | `apps/server/src/routes/wave7-craft-bet.ts` | 全文 (108L) | 100% 覆盖 |
| **Wave 7D** | `apps/server/src/routes/wave7-draft-duel.ts` | 全文 (149L) | 100% 覆盖 |
| **Wave 7D** | `apps/server/src/services/wave7-simple-shop.ts` | 全文 (227L) | 100% 覆盖 |
| **Wave 7D** | `apps/server/src/services/wave7-teamfight-points.ts` | 全文 (546L) | 100% 覆盖 |
| **Wave 7D** | `apps/server/src/services/wave7-craft-support-reward.ts` | 全文 (448L) | 100% 覆盖 |
| **Wave 7D** | `apps/server/src/services/wave7-craft-bet.ts` | 全文 (968L) | 100% 覆盖 |
| **Wave 7D** | `apps/server/src/services/craft-bet-simulator.ts` | L1–271 / 463L | 核心模拟逻辑已核查 |
| **Wave 7D** | `apps/server/src/services/wave7-draft-duel.ts` | L1–740 / 975L | 核心会话与选将逻辑已核查 |
| **Wave 7D** | `apps/client/src/components/wave7/Wave7dOverlays.tsx` | 全文 (16L) | 100% 覆盖 |
| **Wave 7D** | `apps/client/src/components/wave7/Wave7dDockButtons.tsx` | 全文 (56L) | 100% 覆盖 |
| **Wave 7D** | `apps/client/src/components/wave7/DraftDuelSection.tsx` | L1–150 / 431L | 入口与交互段已核查 |
| **Wave 7D** | `apps/client/src/components/wave7/SimpleShopSection.tsx` | L1–150 / 213L | 入口与交互段已核查 |
| **Wave 7D** | `apps/client/src/components/wave7/TeamfightPointsCard.tsx` | L1–150 / 217L | 入口与交互段已核查 |
| **Wave 7D** | `apps/client/src/components/wave7/CraftBetSection.tsx` | L1–150 / 792L | 入口与交互段已核查 |
| **Wave 7E-1** | `packages/shared/src/schemas/wave7-club-groupon.schema.ts` | 全文 (80L) | 100% 覆盖 |
| **Wave 7E-1** | `apps/server/src/routes/dianjiangtai.ts` | 全文 (16L) | 100% 覆盖 |
| **Wave 7E-1** | `apps/server/src/routes/wave7-club-groupon.ts` | 全文 (28L) | 100% 覆盖 |
| **Wave 7E-1** | `apps/server/src/services/dianjiangtai.ts` | 全文 (95L) | 100% 覆盖 |
| **Wave 7E-1** | `apps/server/src/services/wave7-club-groupon.ts` | 全文 (722L) | 100% 覆盖 |
| **Wave 7E-1** | `apps/client/src/components/wave7/Wave7HubOverlays.tsx` | 全文 (18L) | 100% 覆盖 |
| **Wave 7E-1** | `apps/client/src/components/wave7/Wave7HubDockButtons.tsx` | 全文 (38L) | 100% 覆盖 |
| **Wave 7E-1** | `apps/client/src/components/wave7/SecretaryModal.tsx` | L1–180 / 203L | 核心逻辑全覆盖 |
| **Wave 7E-1** | `apps/client/src/components/wave7/secretary-entries.ts` | L1–108 / 114L | 入口映射全覆盖 |
| **Wave 7E-1** | `apps/client/src/components/wave7/DianJiangTaiModal.tsx` | L1–181 / 224L | 核心逻辑全覆盖 |
| **Wave 7E-1** | `apps/client/src/components/wave7/ClubWelfareModal.tsx` | L1–198 / 447L | 核心逻辑已核查 |
| **Wave 7E-1** | `apps/client/src/stores/wp8-view-nav-store.ts` | 全文 (33L) | 100% 覆盖 |
| **Wave 7E-2** | `packages/shared/src/schemas/wave7-anti-addiction.schema.ts` | 全文 (85L) | 100% 覆盖 |
| **Wave 7E-2** | `apps/server/src/routes/wave7-anti-addiction.ts` | 全文 (32L) | 100% 覆盖 |
| **Wave 7E-2** | `apps/server/src/services/wave7-anti-addiction.ts` | 全文 (446L) | 100% 覆盖 |
| **Wave 7E-2** | `apps/client/src/components/wave7/AntiAddictionHost.tsx` | L1–250 / 314L | 核心逻辑已核查 |
| **Wave 7E-2** | `data/tables/seed/wave7-anti-addiction.json` | 全文 (49L) | 100% 覆盖 |
| **Wave 7E-2** | `apps/client/src/audio/voice-cues.json` | L1–250 / 560L | 校验器+直读覆盖 |
| **Wave 7E-2** | `apps/client/src/audio/cues.ts` | L1–204 / 613L | 语音绑定段已核查 |
| **Wave 7E-2** | `apps/client/public/assets/audio/voice_v2/` | 目录清单 (48 个 `.mp3`) | 100% 存在性核查 |
| **Wave 7E-3** | `apps/client/src/assets/hero-live2d-webgl-rig-v2-manifest.ts` | 全文 (151L) | 100% 覆盖 |
| **Wave 7E-3** | `apps/client/src/assets/hero-live2d-webgl-rig-v2.ts` | 全文 (311L) | 100% 覆盖 |
| **Wave 7E-3** | `apps/client/public/anime-heroes/live2d/hero_gen_{1208,211,67,99}/rig.json` | 4 份全文 (各 126L) | 100% 覆盖 |
| **6C 接缝与 PG** | `apps/server/src/services/wave6c-capital-monsters.ts` | L1–338, L750–930 / 930L | 助战入口全覆盖 |
| **6C 接缝与 PG** | `apps/server/src/__tests__/wave7-pg-dialect.test.ts` | 全文 (195L) | 100% 覆盖 |
| **验收证据目录** | `E:\google\workspace\js\art-phase7-d01\phase7-evidence\` | 目录核查 (仅 `mumu-launch.png`) | 100% 核查 |

---

## 四、诚实签收门禁 (Honest Sign-Off Gate)

- **签收状态**: **NOT COMPLETE — DO NOT MERGE TO `main` YET (Conditional Hold)**
- **未签收原因**:
  1. **必须先修复 2 个 P1 缺陷**：`hero-live2d-webgl-rig-v2.ts` 并发纹理加载顺序竞态（P1-1）与 `wave6c-capital-monsters.ts` 缺失 `monster_help` 外部冷却接缝（P1-2）。
  2. **建议一并关闭 3 个 P2 缺陷**：补齐 `wave7-pg-dialect.test.ts` 规定的 4 模块 PG16 写/回滚与 `?`→`$n` 测试（P2-1）、去除 `GET /wood-war/last-replay` 的 `FOR UPDATE` 写库副作用（P2-2）、清理 `wave7-draft-duel.ts` 的废弃查询与二次读库（P2-3）。
  3. **必须补齐 `T7-CLOSE` §8–§10 排期收口项**：完成 MuMu 16 项真机验收截图/录屏与 `ACCEPTANCE-RECORD.md`、勾选并更新 `docs/ROADMAP.md` 与 `docs/REMAINING-PARITY-AND-BACKLOG.md`，再执行向 `main` 的合并与 worktree 清理。
