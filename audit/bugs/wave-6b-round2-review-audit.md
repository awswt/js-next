# Wave 6B 第二轮修复复审审计报告（`0d64a3c..b1c8d6c`）

* **审计日期**：2026-12-28
* **开发阶段 / 轮次**：Wave 6B（PVE 副本扩展轴，T6B-1 ~ T6B-8）· 第二轮修复复审（Round 2）
* **专项主题**：对首轮只读审查后提交的修复版本 `b1c8d6c`（`fix(wave-6b): resolve review findings`）进行复审，核对首轮问题修复闭环情况、排查新引入回归与测试反锚定（§5.7）符合性
* **审计模式**：只读复审 + 门禁实测（**严格零修改业务代码、零提交**；仅在规范目录落盘本报告）
* **目标范围**：worktree `E:\google\workspace\js\worktrees\wave-6b`，分支 `feat/wave-6b-pve-dungeons`，审查增量 `0d64a3c..b1c8d6c`（25 文件变更，+3279 / -589 行；覆盖 `apps/server`、`apps/client`、`packages/shared`、`scripts/extract/build-trial-maze.py`、`data/tables/seed` 及相关测试）
* **原版对照依据（只读）**：`E:\google\workspace\js\js-origin\source\dbdata\game\net\data\StoC\db_*.cs`（`DataFormat` 编码注解）、`js-origin\extracted\tables\device\*.json`（原表原始值）、原版 C# UI 逻辑（`EarthPavilionFormationUI.cs`、`MazeWorshipUI.cs`、`CampaignTroopUI.cs`、`PremiumUI.cs`、`MainUI.cs`）
* **基线说明**：本分支 merge-base 为 `01c5db9`，**尚不包含** `main` 上后加的提交 `406fd7e`（`docs/AGENTS.md` §5.7 测试反锚定规则）。本报告以该规则作为本轮测试质量标尺，同时客观说明开发者写这部分测试时分支内还没有该规则文本。
* **问题严重度统计**：当前存量问题共 **23 项**：**P0 = 4 项、P1 = 11 项、P2 = 6 项、P3（观察项）= 2 项**。其中本轮修复直接新引入的阻断级/严重缺陷 3 项（P0-1、P1-4、P1-9 的“每日次数锁死 63 天”部分）。
* **审查结论**：**BLOCKED（不予合入 `main`）**。虽然三包 typecheck 与 111 条相关 Vitest 全部通过，且 ZigZag 解码/棋盘连通、购买幂等、部分行锁与八卦宝箱门禁等改动质量扎实，但 4 个首轮 P0 **无一完整闭环**，并新增了“地阁发假奖励 `event_points`”等严重回归；同时多个修复把错误行为写进了测试断言。

---

## 1. 门禁实测结果（严格遵守 `docs/AGENTS.md` §5.6 串行约束）

所有命令均在 `E:\google\workspace\js\worktrees\wave-6b`（HEAD `b1c8d6c`）下**严格按包顺序执行，未并发跑任何 typecheck / test**，Vitest 均指定 `--maxWorkers=10`：

| 门禁项 | 执行方式 | 实测结果 | 说明 |
| --- | --- | --- | --- |
| `@js/shared` typecheck | `pnpm --filter @js/shared exec tsc -p tsconfig.json --noEmit` | **通过（exit 0）** | 第 1 个串行执行 |
| `@js/server` typecheck | `pnpm --filter @js/server exec tsc -p tsconfig.json --noEmit` | **通过（exit 0）** | 第 2 个串行执行 |
| `@js/client` typecheck | `pnpm --filter @js/client exec tsc -p tsconfig.json --noEmit` | **通过（exit 0）** | 第 3 个串行执行；验证 `ModalHost` 传 `onLaunchBattle` 等新增 props 类型兼容 |
| 服务端相关 Vitest | `vitest run --maxWorkers=10`（单进程覆盖 6 个文件） | **61 / 61 通过（exit 0）** | `wp11-pve`（21）、`trial-maze.e2e`（17）、`anecdote-elite.e2e`（5）、`heaven-expedition.e2e`（8）、`p7-grave-ops`（8）、`wave-6-foundation`（2） |
| 客户端相关 Vitest | `vitest run --maxWorkers=10`（单进程覆盖 6 个文件） | **50 / 50 通过（exit 0）** | `wp11-pve`（8）、`trial-maze-panel`（13）、`anecdote-panel`（8）、`heaven-panel`（6）、`gameplay-menu`（9）、`gameplay-progression`（6） |
| 格式 / 工作区检查 | `git diff --check` / `git status --short` | **干净** | 审查前后 worktree 与 `js-next` 业务文件均未被修改 |

> **关键结论**：门禁全绿 ≠ 问题闭环。下文第 6 节列出测试反锚定核查结果：本轮 8 个主要测试文件共新增/修改近 **2,000 行**测试代码，`// ref:` 溯源注释数为 **0**，且多处用例标题直接把错误行为写成预期（如 `逐步结算 event_points`、`首通扣次数、已通关不扣`、`重置楼层可重新首通`）。

---

## 2. 本轮修复中确认做对、值得保留的实质改进（公正认可）

以下改动经代码与原表/原版 C# 交叉验证属实，建议在下一轮返工中保留：

1. **【核心亮点】迷宫 `ZigZag` 编码解码与棋盘拓扑彻底重构，救活了整张棋盘与原表语义**
   * 位置：`scripts/extract/build-trial-maze.py`、`apps/server/src/services/trial-maze.ts`（`generateTrialMazeBoard` 322 行起、`neighborMoves` 位掩码邻接、入口/出口 BFS 定位与无出口标记 fallback）。
   * 逐项核对 proto（`db_*.cs`）：坐标 `x, y`、布局 `type`、`trial_maze_infos.type`、`turn_limit`、`block_type`、`maze_resources.type`、`mri` 的 `type/idtemplate/param0` 均为 `DataFormat.ZigZag`，本分支均已正确解码；而 `connect` 与 `maze_worship_exchange.idtreasure*` 均为 `DataFormat.TwosComplement`，未被误解码。
   * 拓扑按 `connect` 位掩码严格限制可行走邻格（删掉了旧版“mask 匹配不到就退化成四邻域全通”的穿墙逻辑），坐标平移到非负。e2e 新测试 `全部 46 个迷宫、每迷宫 3 个种子的棋盘：所有格子沿 connect 从入口可达`（138 张棋盘）实测通过，真实可靠。
   * 连锁收益：
     * `turn_limit` 原始 `1` 解码 `_zz(1) = -1` 代表**不限回合**（普通/资源/限时迷宫均为此值），隐藏迷宫原始 `10` 解码为 **5 回合**——真相大白，不是“普通迷宫只给 1 回合”。
     * `mri.idtemplate` 解码后恰好对应官方 `treasure_types` ID：`4=money`（钱币）、`7=gold`（元宝）、`8=experience`（经验）、`37=enchant_pick`（银采石镐）、`57=dark_iron`（玄铁），资源格奖励映射随之恢复正常。
     * 格子类型 `assetType` 解码后 1..11 与原版枚举一一对应（`2` 为出口格 `EXIT`）。
2. **迷宫回合上限 `turnLimit` 与 `TURN_0` 实装**
   * 位置：`trial-maze.ts:717-718, 743-744, 1633-1662` 及回合耗尽判定尾部。
   * 普通与遥控骰子共用掷骰块，每掷 1 次消耗 1 回合并扣 1 点迷宫体力；仅当 `pending` 清空（本步落点事件处理完毕）后仍 `ACTIVE` 且 `turn >= turnLimit` 才进入 `TURN_0`，不在落地奖励结算前粗暴截断。前端 `maze-turn-info` 同步展示剩余回合。
3. **迷宫通关与退出状态分离、前端不再把失败伪装成通关**
   * 位置：`trial-maze.ts` `SETTLE` 仅置 `ABANDONED`（解锁判定仍只认 `FINISHED`）；动作接口不再隐式建局（`trial-maze.ts:1567-1570`）；终态（`FINISHED/HP_0/TURN_0/ABANDONED`）统一拒绝普通动作、仅放行体力购买白名单。
   * 前端 `TrialMazePanel.tsx` 新增 `toListStatus` 原样映射服务端终态（删除了旧版把 `HP_0` 映射为 `FINISHED` 的错误）、`RESULT_COPY` 区分 4 种结局文案，结算按钮文案改为“退出并放弃本局”。
4. **购买幂等闭环（服务端 + 前端意图键配合）与锁顺序统一**
   * 服务端在事务内锁玩家行后先按 `(player_id, idempotency_key)` 查 `player_consume_ledger` 做重放拦截，校验 `productKind` 与 `productRefId` 防跨用途串 key；重放判断在余额/状态检查之前，因此测试验证的“首次扣费后即使元宝不足/体力满/终态仍重放成功且不重复扣”是真实成立的。`chargeGold` 与 `recordGold` 幂等标记配合避免重复扣金。
   * 前端 `TrialMazePanel.tsx` 新增 `createMazePurchaseIntentTracker`：网络/HTTP 失败重试复用同一 key，拿到明确服务端响应才 `complete()` 更换 key，注释与实现一致。
   * 迷宫列表/进入/动作统一先 `findByIdForUpdate` 锁玩家行再读 run 行；天界 `getHeavenState`/`battleHeavenLayer`/`resetHeavenExpedition` 均先经 `settlePlayerState` 锁玩家行，回包 `state` 改用 `buildState` 刷新全部天界。
5. **天界 Lv.1 独立入口与 3D 回放链路接通**
   * `ui-store.ts` 新增 `'heaven-expedition'` modal；`gameplay-menu-data.ts` 新增 `WAVE6B_DRAWER_ENTRIES`（`unlockLevel: 1`）；`GameplayMenuDock.tsx` 新增右侧抽屉“天界”分组与 `more-entry-heaven-expedition` 按钮；`ModalHost.tsx` 挂载 `HeavenExpeditionPanel` 并通过 `onLaunchBattle` 接入 `useSpectateStore.open(...)` 播放 3D 回放。`HeavenExpeditionPanel.tsx:342,374-376` 支持该 prop，天界玩家不再需要钻进 Lv.34 页签。
6. **WP11 八卦宝箱免费/付费双轨抢标记问题已闭环**
   * 旧免费 `claim` 的 `chest:` 分支已从服务端删除（抛 `NOT_FOUND`），前端 `canClaimChest` “开宝箱”按钮已删（`Wp11PvePanel.tsx`）。
   * `lottery_remove` 已补通关门禁（`cleared <= 0` 抛 `STAGE_LOCKED`）与 `hasClaim('chest')` 防重领（`wp11-pve.ts:1754-1763`）；`lottery_draw` 同样校验 `cleared` 和同一 `chest:` 标记（`1781-1801`），候选截取按配置 `lotteryItemNum`，剔除与抽取收敛到同一领奖链，不再互相抢标记或重复领。
7. **镜湖“本轮随机条件持久化”与 `degrade` 降级真实生效**
   * 新增 `lakeConditionPool` 读取种子 `lake_temple_condition_templates`（已核实种子含该表 **78 行**，`cond_type1/cond_param1/levelup_cond_type/levelup_cond_param/max_level` 字段全部吻合）与 `rerollLakeCondition`（换层/降级/放弃时重抽并排除与上一次相同签名条件），条件持久化在 `ls.condition` 并用于战斗判定与视图展示。
   * `runWp11Challenge` 强制 `stage.index === lakeBefore.tier`，前端 `stageLocked` 同样只解锁 `tier` 层且按钮传 `stage.id`（已核实不会出现 `wp11ResolveStage` 无参返回 `undefined` 或选错层的问题），降级后难度层数真实下降。
8. **地阁 `step` 步进框架与选层约束本身已建立；外传前端托管轮询工程质量良好**
   * 地阁实现了每胜 +1 步、满 5 步通关记首通解锁下一层、战败保留 `step` 原地续打、`giveup` 只重置当前层保留已通关层的框架，前后端选层约束一致（但**步进奖励内容与每日次数消耗配套严重错误**，见 P0-1、P1-9）。
   * 外传 `AnecdotePanel.tsx` 新增 `createAnecdoteAutoPoller`（10s 静默结算、单飞 `inFlight` 防重入、`generation` 代数防旧响应覆盖新状态、`busyRef` 防与玩家手动操作并发、卸载 `dispose` 清理），前端并发交互细节处理到位。

---

## 3. 对上轮审查报告中误判 / 需修正表述的诚实更正（基于 ZigZag 与原版 C# 新证据）

本轮修复引入 `ZigZag` 解码后，用正确解码后的数值与原版 proto/C# 重新交叉核对，发现首轮有若干判断建立在“未解码原始 varint 值”之上。在此**主动更正，避免开发团队按错误结论返工**：

1. **【撤回上轮误报】“`block_type // 2` 错位丢弃 31 条 Boss 配置”不成立**
   * 真实原因：`block_type` 在 proto 中为 `ZigZag`。对偶数原始值，`// 2` 恰好与 `_zz` 等价。原始 `block_type = 4` 解码后为 `2`（`BLOCK_TYPE.EXIT`，出口格），配 `boss` 资源池是原版模板的出口标记设计。本轮改为正确的 `ZigZag` 解码后，排除出口格作为随机替换池是**正确行为**，不存在“丢失 31 条 Boss 配置”。（但普通小怪格的池子使用确实有错，见 P1-3，原因与 `//2` 无关。）
2. **【修正上轮撤回的结论】上轮一度怀疑 `mri.idtemplate` 映射错误、后又撤回——真因是 ZigZag 未解码**
   * 解码后 `idtemplate` 值就是官方 `treasure_types` 主键（已通过 `treasure_types.json` 显式 `id` 字段与数组下标全量比对，`index == id` 对所有显式 `id` 成立）：`4=money`、`7=gold`、`8=experience`、`37=enchant_pick`、`57=dark_iron`。本轮按解码值改后的映射方向正确。
3. **【撤回对并发锁的误判】天界并发 `/battle` 双领首通已被 `settlePlayerState` 隐式加锁挡住**
   * 上轮因看到 `heaven-expedition.ts` 499 行取属性用 `repos.players.findById` 而判定“无玩家行锁”。本轮核实 `battleHeavenLayer` 在 479 行先调用了 `settlePlayerState`，而 `player-state.ts:415` 第一行就是 `repos.players.findByIdForUpdate(playerId)`（同一事务内），后续 `findProgressRow` 在锁后读取。因此**并发双领首通在运行时已被串行化修复**（仅缺少自动化并发测试用例，见 P3-1）。
4. **【更正部分表述】供奉 gain `54` / `60` 不是死币**
   * `wp12-content.ts` 中 `54 = CURRENCY(wp10InstanceRewardCurrencyId('gem'), '特殊宝石')`、`60 = CURRENCY(wp10InstanceRewardCurrencyId('rune'), '符石')`；`rewards.ts:147-149` 识别到该实例货币前缀后走 `instanceGrants.push({ kind, amount })` 发宝石/符石实例奖励，**不是死币，本轮也没有错发成元宝**（残留细节：`54` 原版需按 `param0` 指定宝石类型，此处未透传，见 P2-6）。同时全量模拟确认 186 个选项中 177 个扣费钱包已正确，不再存在上轮“0 个扣对资源”的局面。
5. **【确认首轮 `days` 与外传言原版证据正确，且补到铁证行号】**
   * 上一轮关于“外传 `days` 方向反、次数应每次扣”的结论本轮用原版源码再次坐实（见 P1-1 的 `PremiumUI.cs:5023-5025`、`MainUI.cs:5525`、`CampaignTroopUI.cs:93-96` 原文），本分支不仅未修，还把前端字段和测试改成了迎合错误实现。

---

## 4. 首轮问题逐项修复状态核对表

### 4.1 首轮 4 项 P0 核对：**0 项完整闭环、4 项部分修复**

| 首轮编号 | 首轮核心问题 | 本轮状态 | 已修部分 | 仍未闭环的核心部分（对应本报告章节） |
| --- | --- | --- | --- | --- |
| P0-1 | 三面板全嵌在 Lv.34 `dungeons` 页签，低等级入口不可达 | **部分修复** | 天界有 Lv.1 独立抽屉入口 + modal + 3D 回放 | 迷宫（Lv.25–33）、外传（Lv.30–33）仍无独立入口，锁在 Lv.34 页签下（**本轮 P0-3**） |
| P0-2 | 天界无限重试刷 RNG、低价重置刷首通、并发双领首通 | **部分修复** | 玩家行锁已生效，并发双领与并发重复重置扣费已堵住 | 战斗仍零体力/零次数消耗、失败零成本重试；`gold` 重置仍固定 20/50 元宝无日限、价格不递增刷首通（**本轮 P0-4**） |
| P0-3 | 迷宫通关状态双向失真（SETTLE 假通关 / 重进洗状态 / 前端 `HP_0` 冒充通关） | **部分修复** | SETTLE 改为 `ABANDONED` 不解锁；前端 `HP_0` 不再冒充 `FINISHED`；动作不隐式建局 | `enterTrialMaze` 重进仍覆盖唯一 run 行为 `ACTIVE`，而 `prevFinished` 只看当前行状态，导致已解锁的下一迷宫回锁（**本轮 P0-2**） |
| P0-4 | 财神兑换 186 个选项扣错资源 / 发放异常 | **部分修复（大幅改善）** | 177 / 186 项扣费已对到真实钱包（铜钱/元宝/灵兽仙果背包/建材 `wp7.currencies`），gain 走 `WP7_TREASURE_SPECS` | 剩 9 项兵书残卷（`69`）扣错 `wp7.currencies`（真实账本在 `player_book_copy.scrolls`）永远换不了；兑换扣元宝无幂等（**本轮 P1-2**） |

### 4.2 首轮 14 项 P1 核对：**已修复 2 项、部分修复 4 项、未修 7 项、反向修改 1 项**

| # | 首轮 P1 主题 | 本轮状态 | 精确说明与剩余位置（对应本报告章节） |
| --- | --- | --- | --- |
| 1 | WP11 `one_kill` 伪造强化战报并播 3D | **未修** | `powerBoost`（+20 万攻击）、`completed = true` 与 `Wp11PvePanel.tsx:784` 对 `one_kill` 回放全部原样保留（**P1-6**） |
| 2 | 八卦旧免费 `claim` 与付费剔除抢 `chest:` + 漏门禁 | **已修复** | 免费分支与按钮删除，`lottery_remove`/`lottery_draw` 均补 `cleared` 与 `chest:` 校验（见 §2.6） |
| 3 | 八卦 `reviveNum` 默认 1 不补充 + 压 `maxHp` 模拟残血 | **未修** | `wp11-pve.ts:340-341` 仍默认 1 无补充来源，压 `maxHp` 模型未改（**P1-7**） |
| 4 | 镇妖塔双扣体力、`tiliBought` 点数脱钩、`refresh_floor` 刷首通 | **部分修复** | 仅新增 `payWith: 'item'` 道具支付，但引入 1 个军粮丸只换 1 点 `tili` 且仍扣每日配额的新问题；其余全部未改（**P1-8**） |
| 5 | 地阁 `step` 不涨、复活/`retryTime` 与扫荡绕过 `isDead` | **部分修复** | `step` 步进与战败保留 `step` 已做；但奖励映射错发假币、5 步吃满每日 5 次次数锁死进度，且 `retryTime` 时间戳、无限 20 元宝复活、扫荡不查 `isDead` 未改（**P0-1、P1-9**） |
| 6 | 镜湖 `degrade` 无效、`refreshedCount` 锁死、无本轮随机条件 | **部分修复** | 本轮随机条件持久化 + `degrade` 真实生效已修；`refreshedCount` 胜利升层仍不清零未修（**P1-10**） |
| 7 | 地宫未接 3D 回放 | **未修** | `apps/client/src/ui/panels/AdventurePanel.tsx` 本轮 0 改动，无 `launchBattle`（**P1-11**） |
| 8 | 地宫自动卖蓝误卖首通蓝强化石 | **未修** | `p7-dongtian-grave.ts:1189-1200` 首通奖励仍与掉落合并后一起按 `BLUE` 卖掉（**P1-11**） |
| 9 | 外传 `days` 方向反且用 `createdAt` 代替开服时间 | **未修** | `anecdote-elite.ts:650,846` 原样保留“创角后 N 天内领取，超期作废”，测试还断言 `超期拒绝`（**P1-1**） |
| 10 | 外传只首通扣次数但每次全额发 `clearRewards`（0 次数刷奖） | **反向修改** | 服务端扣次数与发奖未改；本轮把前端 `consumesHeroTry` 改成 `!progress.cleared` 迎合错误逻辑，并加测试断言“已通关不扣”（**P1-1**） |
| 11 | 迷宫小怪/宝箱池错配、`buildEnemyLineup` 随机抓名将 | **未修** | 代码把 `wantType` 数字随 ZigZag 改为 `3`，但 `objectSettings` 里 `resources.type===3` 的池依然是同一批精英/Boss 池；`buildEnemyLineup` 完全没改（**P1-3**） |
| 12 | 迷宫 `turnLimit` / `TURN_0` 缺失 | **已修复** | 普通与遥控骰每掷扣 1 回合，5 回合耗尽进 `TURN_0`，前后端均已实装（见 §2.2） |
| 13 | 迷宫神仙请送 0 元宝 + 效果一刀切翻倍 | **未修** | 仅将 `wantType` 改为 `4` 对齐解码后的 god 池类型；0 元宝免费、存池 ID 当 `godId`、铜钱/元宝翻倍均未改（**P1-5**） |
| 14 | 迷宫动作 11/12 不移动不掷骰 + 机会自造百位前缀 | **部分修复** | 自造百位前缀已删、改走解码后 `type` 分支，但新引入 `type=8` 子池全量超发；动作 11/12 与动作 5/6 混用未改（**P1-4、P1-5**） |

> 首轮若干 P2/P3 级遗留项（迷宫体力购买价格固定 20 元宝无阶梯、隐藏/资源迷宫 `enterLevel` 补 1、测试覆盖缺口等）在本报告 P2/P3 清单中继续追踪。

---

## 5. 当前存量问题清单（按严重度分级，共 23 项）

> 每条均标注来源：`[本轮新引入]`（本次修复改动直接产生）、`[部分修复残余]`（本轮改过但未闭环或修偏方向）、`[首轮未修]`（本轮未触及的原有问题）。文件行号均对应 HEAD `b1c8d6c`。

### 5.1 P0（4 项 · 合入阻断）

#### P0-1 `[本轮新引入]` 地阁步进奖励直接读未解码 `ZigZag` 值并硬编码假映射：把高阶铭石（63）发成自造币 `event_points`，且跳过了原有关卡奖励

* **位置**：
  * `apps/server/src/services/wp11-pve.ts:480-514`（`earthRawRewardToReward`、`earthRewardRow`、`earthStepRewards`）
  * `apps/server/src/services/wp11-pve.ts:1293` 附近（`earthFloorSummaryRewards` 覆盖关卡展示奖励）与 `1312-1332` 附近（地阁分支跳过 `wp11SelectRewards`，只 push `earthStepRewards`）及首通标记 `insertClaim`
  * `apps/server/src/services/rewards.ts:166-167`（未知 `currencyId` 落入 `currencyDeltas` 写进 `wp7_player_currencies`）
* **铁证链**：
  1. 原版 proto `js-origin/source/dbdata/game/net/data/StoC/db_earthpavilion_reward.cs` 中 `reward1..5`、`param1..5`、`level_reward`、`level_reward_param0` **全部是 `[ProtoMember(..., DataFormat = DataFormat.ZigZag)]`**。
  2. 原表 `earthpavilion_rewards.json`（63 行）原始 `reward1..5` 全为 **`126`**，`_zz(126) = 63` → 官方 `treasure_types` **`id=63` 是 `high_stone`（高阶铭石）**！原始 `param1` 为 `40, 42, ..., 164`，解码后真实数量是 **`20, 21, ..., 82`**；`param5` 原始 `60...` 解码为 **`30...`**。
  3. 原版 UI `js-origin/source/Assembly-CSharp/EarthPavilionFormationUI.cs:1318-1338`：`switch (step)` 取 `param1..5` 后调 `tre_hightstone.make((byte)reward1, 0, num2)`（按高阶铭石展示/发放，数量 `num2`）；`:1357` 处理 `level_reward`：`if (level_reward != 0 && !Global.character_.artifacts.ContainsKey((ushort)level_reward_param0))`——`level_reward` 解码 `_zz(72) = 36`（`treasure_types` **`36 = artifact` 法宝**），`level_reward_param0` 解码 `_zz(56) = 28`（**法宝模板 ID = 28**），即**一次性法宝奖励（玩家已拥有则不重复发）**，且全表只有第 1 行（`level=202`）配置了它（其余 62 行 `level_reward` 缺省为 0）。
  4. 本实现 `earthRawRewardToReward` 完全没有解码，直接对未解码值写死：
     * `if (rawType === 126)` → 发 `{ type: 'CURRENCY', currencyId: 'event_points', amount: rawParam }`：把**高阶铭石**变成了数据库里一条名为 `event_points` 的自造虚拟钱包余额，数量还用了未解码值（40~164 而非 20~82，虚高一倍）；`rewards.ts` 不会报错，只会往 `wp7_player_currencies` 写进这条毫无用途的数字，前端格式化成未知货币文本。
     * `if (rawType === 72)` → 发 `item_mat_xingchen`（星辰材料）`Math.floor(56/20)=2` 个：把一次性**法宝 28** 错发成了第 1 层每刷必给的星辰材料；第 2~63 行因 `level_reward` 为 `undefined` 返回 `null` 什么都不发。
     * 同时 `runWp11Challenge` 地阁分支**不再调用 `wp11SelectRewards`**，原有首通/重复奖励（如第 1 阶 `firstClearRewards` 的铜钱 2400、灵气 1800、秘宝 `item_treasure_mibao` 1 个等）被整体替换成了假 `event_points`，但代码依然在通关时 `insertClaim` 写入首通已领标记 `first:`。
* **测试锚定铁证**：`apps/server/src/__tests__/wp11-pve.test.ts` 用例标题直接写成：`每层 5 步才通关并解锁下一层，逐步结算 event_points 与 level_reward` —— 断言直接把错误产出发给了预期，所以测试绿灯放行假币。
* **修复要求**：在种子导出脚本（`scripts/extract` 对应地阁构建处）按 proto `DataFormat.ZigZag` 正确解码 `earthpavilion_rewards` 落盘；`step` 步进奖励按 `63`（高阶铭石，数量 `param` 解码值）发放；`level_reward`（36 法宝 + `param0` 法宝 ID）按“未拥有该法宝才发、一次性去重”实现；保留/明确与 `wp11SelectRewards` 的关系，不得空核销 `first:` 标记。测试删除一切 `event_points` 断言，改为断言高阶铭石与法宝 28 的真实入账。

#### P0-2 `[部分修复残余]` 迷宫重进覆盖唯一 run 行，导致已解锁的下一座寻游迷宫立即回锁

* **位置**：`apps/server/src/services/trial-maze.ts:1233-1243`（`enterTrialMaze`）、`634`（`evaluateUnlock`）。
* **根因与复现链路**：
  1. 寻游迷宫解锁条件 `prevFinished` 只读 `runStatuses.get(prev.trialId) === 'FINISHED'`（`634` 行），没有独立的“历史已通关”持久标记。
  2. `enterTrialMaze` 中若已有 run 行且 `status !== 'ACTIVE'`（包括 `'FINISHED'`），走 `else` 分支 `createRun` 并 `saveRun` 覆盖同一个主键行（`status` 变回 `'ACTIVE'`）。
  3. 复现：Lv.25 玩家通关迷宫 1（run 为 `FINISHED`）→ 列表中迷宫 2 变为解锁（`levelEnough` 且 `prevFinished` 为 true）→ 玩家点击迷宫 1 查看或点“重新进入”按钮（`TrialMazePanel.tsx` 中 `maze-reenter-btn` 调 `onEnter`）→ 迷宫 1 被重建为 `ACTIVE` → **迷宫 2 立刻回锁**（除非玩家等级已达到迷宫 2 `level + 5`）。
* **测试缺口**：本轮 17 条迷宫 e2e 覆盖了“SETTLE 不解锁下一关”“仅 `FINISHED` 解锁下一关”，但**没有任何一条测试在通关解锁后重进前一座迷宫验证下一座仍保持解锁**。
* **修复要求**：持久化每座迷宫的 `everFinished` / 首通时间（如 `player_trial_maze_progress` 或独立标记，终态 run 行保留首次通关凭证），`prevFinished` 读历史通关凭证而非当前活跃 run 行状态；补“通关解锁后重进旧迷宫不回锁”回归测试。

#### P0-3 `[部分修复残余]` 迷宫与外传的入口解锁验收仍未闭环：前端仍锁在 Lv.34 的 `dungeons` 外层页签下

* **位置**：
  * `apps/client/src/ui/panels/p7/PveTowersPanel.tsx`（外层页签 `'dungeons'` 门槛 `PVE_TOWERS_TAB_UNLOCKS.dungeons = 34`）
  * `apps/client/src/ui/overlays/ModalHost.tsx`、`apps/client/src/ui/hud/gameplay-menu-data.ts`（`WAVE6B_DRAWER_ENTRIES` 只加了 `heaven-expedition`，未加迷宫或外传）
* **证据与影响**：本轮给天界单独开了 modal 与抽屉入口（有效），但未给 `TrialMazePanel` 与 `AnecdotePanel` 开任何独立入口，它们仍只作为 `PveTowersPanel` 内 `'dungeons'` 页签的子面板渲染。结果是：
  * 寻游迷宫服务端 `enterLevel` 为 **25**（`enter_level` 是 TwosComplement 未编码，25 未被改动），Lv.25–33 玩家服务端解锁了迷宫、前端却进不去 `dungeons` 页签；
  * 外传低阶关卡等级在 **30** 起（`anecdote-elite.json` 样本关卡 `level=40` 等），Lv.30–33 玩家同样无法从前端进入外传。
* **修复要求**：为迷宫（按首个迷宫 `enterLevel` 25 或任务单指定等级）与外传（按其开放等级 30/任务单）补独立可达入口（参照本轮天界 modal + 抽屉入口模式，或直接调整 `PveTowersPanel` 外层页签门禁与各子页签独立门禁解耦），并用前端 UI 级测试验证 Lv.25/Lv.30 玩家真实点击路径可达，不得只用后端 API 200 证明解锁。

#### P0-4 `[部分修复残余]` 天界挑战零消耗 + 固定价格无限次元宝重置，仍可正收益循环刷每层奖励

* **位置**：`apps/server/src/services/heaven-expedition.ts:475-501`（`battleHeavenLayer` 无体力/次数消耗）、`572-624`（`resetHeavenExpedition` 只扣固定 `goldResetCost` 即清空重打）；配置 `data/tables/seed/heaven-campaigns.json:10`（`goldResetCost: 50`）与 `:545`（`goldResetCost: 20`）。
* **分析（已剔除并发因素与合理的每日自动刷新）**：
  * 每日跨日自动刷新回卷是任务单/面板文案支持的设计（`HeavenExpeditionPanel.tsx:327` 明示“可等待每日刷新，或消耗 N 元宝立即重置”），并发双领也已被行锁修掉，这两点不再作为问题。
  * 真正的漏洞是**元宝立即重置没有每日次数上限、价格固定不递增（20 或 50 元宝/次）**，且**天界战斗本身不消耗主公体力、不扣每日挑战次数、失败零惩罚可无限重试（重打已通关层不收费）**。重置后 `clearedLayers` 清空，重打每层服务端仍按未首通发整层奖励。玩家每天免费刷新之外，可反复花 20/50 元宝重置并无成本连点刷完 N 层；只要 N 层掉落期望价值超过 20/50 元宝即为无限正收益印钞/印材料。
* **修复要求**：对照原版天界协议确认元宝重置的每日次数上限/递增价格或挑战消耗约束（如每次挑战消耗体力、每日挑战次数、或限制每天元宝重置次数与递增元宝成本），并用测试锁定“超过限额后拒绝重置”与“重打已通关层不重复发不可重复掉落”。

---

### 5.2 P1（11 项 · 高严重度）

#### P1-1 `[反向修改 / 未修]` 外传英雄次数只首通扣却每次全额发奖、`days` 解锁方向反且基准错误（测试已把错误规则写死）

* **位置**：`apps/server/src/services/anecdote-elite.ts:660`（`consumesHeroTry: stage.mode === 'anecdote' && !progress.cleared`）、`725-730`（仅未通关扣次数分支）、`789`（每次胜利 `applyRewards(..., mergeRewards(stage.clearRewards), ...)`）、`650` 与 `846`（`now - playerCreatedAt >= reward.days * DAY_MS` 抛 `EVENT_EXPIRED`）。
* **原版 C# 铁证（逐行核对）**：
  * `js-origin/source/Assembly-CSharp/CampaignTroopUI.cs:93-96`（`OnAttack()`）：
    ```csharp
    if (m_campaign.idcampaign_type == 4 && Global.character_.anecdote_hero_try <= 0)
    {
        __BaseUI.GetMessageBox().setMessage(string.Empty, __BaseUI.load_str(9080u), null);
        return false;
    }
    ```
    原版任何 `type == 4`（英雄外传）点击进攻时只看剩余次数 `anecdote_hero_try <= 0`，**不区分是否首通**；同函数 `97-105` 行还有 `campaignCooldown`（**关卡冷却时间未到期禁止进攻**）检查，本实现也没有冷却约束。
  * `js-origin/source/Assembly-CSharp/PremiumUI.cs:5023-5025`：
    ```csharp
    if (MainUI.CalcServerOpenRefreshDays() < anecdote_reward.days)
        __BaseUI.Label(..., string.Format(__BaseUI.load_str(484u), anecdote_reward.days - MainUI.CalcServerOpenRefreshDays() - 1), ...);
    ```
    `days` 是**开服满 N 天解锁门槛**：开服天数不足 `days` 时显示“还差 N 天”倒计时，不能领取。
  * `js-origin/source/Assembly-CSharp/MainUI.cs:5525-5529`：`CalcServerOpenRefreshDays()` 计算的是基于 **`server_open_time`（服务器开服时间）** 的全服开服天数（`（今日刷新点 - server_open_time）/ 86400 + 1`），**不是玩家个人创角时间 `player.createdAt`**。
* **经济影响量化**：`anecdote-elite.json` 第 1 个外传关卡（`id=65`，`level=40`）`clearRewards` 为 **铜钱 30,000 + 主公经验 40,000 + 盔甲矿石 10**（另一个关卡样本 `id=369` 为铜钱 80,000 + 战魂 500 + 经验 80,000）。由于已通关后再打**不扣英雄外传次数**、无冷却、每次全额再发 `clearRewards`，玩家可 0 外传次数无限花粮草刷取巨额铜钱/经验/材料。与此同时，`days` 方向反导致**新号创角 N 天内能领到原版需开服满 N 天才解锁的高档奖励，而老玩家 N 天后反而永久显示“已超期”无法领取**。
* **测试锚定铁证**：`anecdote-elite.e2e.test.ts` 新增/保留用例标题：`英雄外传次数：首通扣次数、已通关不扣、次数耗尽拒绝、元宝购买与跨日重置`、`外传奖励领取：...超期拒绝`。本轮前端 `consumesHeroTry` 也被改成了 `!progress.cleared`，让前端展示配合服务端错误规则。

#### P1-2 `[部分修复残余]` 迷宫财神兑换仍有 9 项兵书残卷（`treasure=69`）扣错钱包永远换不了，且 `SELECT_EXCHANGE` 无幂等保护

* **位置**：`trial-maze.ts` `deductTreasure` 的 `CURRENCY` 分支（`repos.wp7.currencies.trySpend`）、`1287-1295`（`purchaseProductKind` 仅含 4 个购买体力/骰子动作）、`1934`（`case TRIAL_MAZE_ACTION.SELECT_EXCHANGE`）；前端 `TrialMazePanel.tsx` `MAZE_PURCHASE_ACTIONS`（同样只含那 4 个动作）。
* **精确事实（用脚本全量模拟 93 行 × 2 组 = 186 个选项）**：
  * 修复后全部 **186** 个选项都通过 `isSupportedExchangeDeal` 进入抽取池（没有被裁剪）；cost 分布为 `{7: 93, 4: 37, 65: 24, 9: 23, 69: 9}`（`treasure_types` 官方 ID：`7`=元宝 `gold`、`4`=铜钱 `money`、`65`=建材 `building_material`、`9`=灵兽仙果 `spirit_food`、`69`=兵书残卷 `tech_book`）。
  * 其中 177 项扣费已对上：`4` 扣 `player.copper` ✔、`7` 扣 `player.gold` ✔、`9` 扣背包 `item_consumable_spirit_food` ✔、`65` 走 `wp7.currencies.trySpend('building_material')`（与 `wp12-content.ts:153` 建材存储键一致）✔。
  * **未修的 9 项（`69`）**：走 `deductTreasure` 的 `CURRENCY` 分支扣 `wp7_player_currencies` 中的 `'tech_book'`；而 `apps/server/src/services/rewards.ts:161` 明确注释：*“兵书残卷产出唯一事实源为 `player_book_copy.scrolls`，不再落入 `wp7_player_currencies`”*（`wp8-progression.ts` 亦以此表存兵书残卷）。因此玩家背包/兵书界面里的兵书残卷在这 9 个选项上**一分也扣不到，`trySpend` 永远返回余额不足（或扣一个恒为 0 的幽灵账本）**。
  * **幂等缺口**：`SELECT_EXCHANGE` 会扣 288 元宝（93 项 `cost2`）或灵兽仙果/铜钱/建材，但未纳入服务端 `purchaseProductKind`（1287–1295）与前端 `MAZE_PURCHASE_ACTIONS` 的 `idempotencyKey` 幂等集合。购买体力/骰子已具备的“网络失败重试不重复扣费”能力在兑换动作上缺失，保护口径不一致。建议给 `SELECT_EXCHANGE` 直接复用同一套账本幂等键机制。

#### P1-3 `[首轮未修]` 迷宫普通小怪格仍抽精英/Boss 对象池、宝箱对象池零调用、怪物等级压到 1~10 级且仍随机抓玩家武将

* **位置**：`trial-maze.ts:1011-1017`（`resolveLanding` `case 3`）、`generateTrialMazeBoard`（322-340 行格子 `resourceId` 分配）、`monsterLevelForPool` 与 `buildEnemyLineup`（1515 起）。
* **用解码后的种子数据交叉核实的真实结构**：
  * `maze_resources`（`resources`）解码后的 `type` 与 `objectSettings` 引用关系：
    * `type=1`（30 个基础资源池，如 `monster25-50`、`life25-50`、`money25-50`）：在 `objectSettings` 中被引用次数为 **0**，但 **`blockSettings` 的格子配置明确引用了它们**——`assetType=3`（小怪格）配的是 `monster_res`（id=31，15 次）与 `monster25-50`（id=1）等，池内 `mri` 是经验奖励（如池 1：`type=2` 奖励条目，`idtemplate=8`（experience），`minExpr='l*l', maxExpr='2*l*l'`），即**原版 `blockSettings` 给小怪格指定的是“战斗经验收益池”**。
    * `type=2`（7 个宝箱池 `box_res`/`box25-50` 等，每条池含元宝/铜钱/银镐候选）：在 `objectSettings` 中有 **33 条配置**，但在服务端业务代码中**一次也没有被抽取使用**（原版迷宫棋盘上的宝箱交互物件系统未实现）。
    * `type=3`（61 个怪物对象池）：池名与池内容证明它们全部是**精英/Boss 对象池**（名字为 `elite25...elite70`、`boss25...boss70`、`res_elite...`、`qm_boss`，池内包含 `type=3`（TROOP）怪物条目 `idtemplate=659` 及掉落条目），在 `objectSettings` 中有 **30 条**配置。
  * 当前 `case 3`（普通小怪格落地）调用 `pickObjectPool(ctx.indexes, ctx.maze.settingId, 3, ...)`（从 `objectSettings` 里筛 `resource.type===3`），**和普通玩家踩到小怪格却去抽“棋盘精英/Boss 物件池”是同一批池子**——只是把旧代码里对应未解码 `type` 的 `wantType: 6` 改成了解码后的 `3`，池子本身一批都没换。同时小怪兽格本来在 `blockSettings` 里配的 `monster_res` / `monster25-50` 经验池依然被丢弃（`generateTrialMazeBoard` 对这些类型 `resourceId` 置 `null`）。
  * **怪物等级严重偏低**：`monsterLevelForPool` 找到 `type===3`（TROOP）条目取 `param0` 作为基础等级 `base`。实测全部 `type=3` 的 `param0` 分布为 `{1:16, 2:15, 6:8, 10:6, 5:3, 7:3, 8:3, 9:3, 3:2, 4:2}`（1~10 难度档位，且 `idtemplate` 61 条全为 `659`）。公式按 `base + (maze.level - 25)` 计算 → **Lv.25 迷宫里的怪物等级只有 1~10 级**，Lv.25 玩家一刀秒怪。
  * **敌人阵容仍是假人**：`buildEnemyLineup` 完全没改，不读 `TROOP.idtemplate`（659），继续从武将模板池随机抓 3 个玩家武将、设为 `star: 1` 当敌人。

#### P1-4 `[本轮新引入（机会子池）+ 旧有（战斗掉落）]` 概率池忽略 `weight` 权重，全量 `for` 循环发放奖励（41.3% 的机会子池一次多发 2~3 份）

* **位置**：`apps/server/src/services/trial-maze.ts:1505-1510`（本轮新写的 `applyChanceItem` 处理 `item.type === 8`（`RES` 子池引用）的分支）、`1757-1762`（战斗胜利对池内所有 `type === 2` 条目循环发放）。
* **代码与数据证据**：
  * `maze_resource_items` 原表结构包含 `weight` 权重列（当前池内各条 `weight` 均为 1）——存在权重列即表明同池多条目是**按权重抽取的候选**，而不是“全列表合并发放”清单。代码外层（1794 行）也确实用了 `weightedPick(candidates, item => item.weight)` 抽 1 个 `item`。
  * 但抽中 `type === 8`（引用子池 `idtemplate`）后，`applyChanceItem` 在 `1506` 行写了一个 `for (const sub of itemsForResource(indexes, item.idtemplate))` 循环，把子池里所有 `type 2/6/7` 条目**挨个递归发放一遍**！
  * **精确量化（脚本统计）**：全表 189 条 `type=8` 机会条目中，子池内有效奖励条目数为 1 的有 78 条（正常）、为 **3 的有 63 条**（抽中 1 次给 3 份奖励！）、为 **2 的有 15 条**（给 2 份）、为 0 的 33 条（子池为空或只含非可发类型）。即有 **78 / 189 ≈ 41.3%** 的二级池子会发生多倍超发。另外 33 条子池为空的条目若被 `chanceItemViable` 筛掉则不会抽中，这点筛选是对的。
  * 同理战斗胜利（1759 行）对池内所有 `type === 2` 循环全发：当前使用的 `type=3` 精英池中有 **60/61 个池各含 3 条 `type=2` 奖励**，每场胜利把铜钱、经验、银采石镐三样一次性全给；若按权重本意应抽取，则同样属于超发（若任务单明确要求多项同时给，需在测试里附任务单原文引用说明，见 §5.7）。
* **修复要求**：子池奖励应按子池内 `weight` 抽取 1 条（递归深度限制 1~2 层防自引用死循环），战斗掉落池同样明确按 `weight` 抽取还是合并，并补“单池权重抽取不重复叠加”的测试。

#### P1-5 `[首轮未修]` 迷宫神仙仍 0 元宝免费、效果一刀切翻倍、`godId` 存池 ID；动作 11/12 不移动不掷骰，动作 5/6 混同

* **位置**：
  * `trial-maze.ts:1819-1834`（`SUMMON_GOD`）：仅把池过滤 `wantType` 改为 `4`（解码后的神仙池 `god`/`hidden_god`），但**仍未扣元宝**（首轮引用原版 `MazeUI.cs:1304,1314` 走 `setConsume` 元宝消耗），`run.godId = godId` 存的依然是**资源池 ID（401/402）**而非神仙类型枚举，且 1833 行 `godId === 402 ? '隐世神仙' : '财神'` 硬编码池 ID；神仙增益仍是全局 `run.godId > 0` 铜钱/元宝翻倍（`addReward`/`grantBlockReward`）。
  * `trial-maze.ts:1900-1926`（动作 11 `BUY_STAMINA_MOVE`、动作 12 `BUY_STAMINA_REMOTE_DICE`）：本轮完全未改，依然只是调用 `buyMazeStamina` 买体力 + 固定塞 1 个或 2 个遥控骰子，**既不移动也不掷骰**（与动作名称/原版语义不符，且购买价格固定不走阶梯）。
  * `trial-maze.ts:1783-1784`：动作 5 `MONEY_LOTTERY` 与动作 6 `CHANCE_LOTTERY` 仍**共用同一个 `case` 体**，不区分花钱抽与机会抽，动作 5 没有任何铜钱花费或独立逻辑。

#### P1-6 `[首轮未修]` WP11 三模式 `one_kill` 仍伪造强化假战报并在前端播 3D

* **位置**：`apps/server/src/services/wp11-pve.ts:1053`（`powerBoost?: boolean`）、`1194-1198`（给玩家单位加 20 万级攻击强化）、`1239`（`if (opts.powerBoost) completed = true;` 强制判定完成）；`apps/client/src/ui/panels/p7/Wp11PvePanel.tsx:784`（`handleAction` 内 `if (res.battleReport) launchBattle(...)`）。
* **问题**：服务端返回的 `battleReport` 是用篡改过的玩家属性打出来的真实模拟报告，但前端在玩家点“一击必杀”（花元宝立即结算的玩法）时**依然把这场假报告调起 3D 战斗场景播放**，且 `completed` 强制置 true 与战报内部 `summary.winnerSide` 可能不一致（尤其八卦残血压 `maxHp` 场景）。首轮指出的核心问题一行未改。

#### P1-7 `[首轮未修]` 八卦塔残血靠压 `maxHp` 模拟、`reviveNum` 默认 1 永不补充

* **位置**：`wp11-pve.ts:340-341`（`reviveNum` 仅在非数值时回退为 `1`，使用后归零再无任何补充机制）；八卦战斗构造敌方/我方单位时的残血压 `maxHp` 逻辑（与战报单位生命上限不一致，导致 3D 回放/战报面板显示的血量上限与实际不符）。
* **说明**：本轮前端只新增了 `baguaAllDead` 禁止全灭后继续挑战或一键必杀（合理的小补充），但复活药补充规则、残血HP编码方式均未按原版还原。

#### P1-8 `[部分修复残余 + 本轮新引入副作用]` 镇妖塔：双扣体力未解、1 个军粮丸只换 1 点 `tili` 还吃每日配额、`tiliBought` 与购买点数脱钩、`refresh_floor` 0 元宝重刷首通

* **位置**：`wp11-pve.ts:1122`（扣专属 `tili`）与 `1163`（`consumeStamina` 再扣主公体力）；`add_tili` 道具支付分支（约 1630-1650 行）；`packages/shared/src/schemas/wp11-pve.schema.ts:381-382`；`refresh_floor`（约 1599-1614 行，测试名 `重置楼层可重新首通` 已证实）。
* **本轮新增的道具支付问题（精确证据）**：
  * 常量 `WP11_ZHENYAOTA_TILI_ITEM_ID = 'item_consumable_stamina'`，`WP11_ZHENYAOTA_TILI_ITEM_PER_UNIT = 1`。
  * 查 `data/tables/seed/items.json`，该道具确实存在，但它的真实身份是 **`name: '军粮丸'`，`description: '使用后恢复 60 点粮草。'`，`basePrice: 100`**（主公体力恢复道具）！
  * 当前实现让玩家拿 **1 个可恢复 60 点主公粮草/体力的军粮丸**去换 **1 点镇妖塔专属 `tili`**（汇率 60:1 的倒挂贬值），且 `add_tili` 尾部公共逻辑**仍执行 `tiliBought + 1`**——也就是说**用道具补体力也会占用每日 5 次的“元宝购买体力”限购配额**！前端按钮固定 `num: 1`（`Wp11PvePanel.tsx`），文案写“道具补充（军粮丸×1）”。
* **原有未修**：① 一次挑战同时扣专属 `tili` 和主公体力（`stamina`）双扣；② 用元宝 `payWith: 'gold'` 买 `num=10` 点时按 `num` 扣钱但 `tiliBought` 只 `+1`（5 次配额可买 50 点）；③ `refresh_floor` 依然不花元宝重刷已通关层并重新发放首通奖励（测试已把“可重新首通”写成预期）。

#### P1-9 `[本轮新引入的节奏锁死 + 首轮未修]` 地阁每层 5 步却每步扣 1 次每日挑战次数（日限 5 次），导致每天最多通关 1 层；无限 20 元宝复活、`retryTime` 时间戳、扫荡绕 `isDead` 未改

* **位置**：`wp11-pve.ts:1163`（每次挑战 `consumeStamina(stage.staminaCost = 5)`）、`1429`（每次挑战事务末尾 `attemptsUsed: modeStateBefore.dailyUsed + 1`）、`data/tables/seed/wp11-pve.json` 中 `earthPavilion.dailyChallengeLimit = 5`；失败 `retryTime` 写入 `now` 的分支（约 1374 行）、`wp11-pve.schema.ts:426`（`WP11_EARTH_REVIVE_GOLD = 20`）、`sweepWp11Stages`（`wp11-pve.ts:1474` 起）。
* **严重节奏锁死（本轮直接引入）**：本轮把地阁通关条件从“打赢 1 场”改成“每层打满 `WP11_EARTH_STEP_MAX = 5` 步才算 `cleared`”，但**没有把 `dailyChallengeLimit` 的消耗口径改为按层计（或提高日限/调整步数与次数的关系）**。结果：
  * 每推进 1 小步就消耗 **1 次每日挑战次数（每天总共 5 次）+ 5 点主公体力**；
  * 打完 1 层恰好耗尽当天全部 5 次挑战次数——**每天最多只能通关 1 层**（如果第 4 步打完次数用尽，剩下最后 1 步还得等明天）；
  * 63 层地阁理论上需要**连续 63 天每天满勤打满**才能爬完（用 `one_kill` 30 元宝跳步也只能把单层的剩余步补满，一天还是最多过 1 层）。这显然偏离了原配置 `dailyChallengeLimit: 5`（每日挑战 5 层）的设计意图。
* **其余未修项**：战败 `retryTime` 仍存时间戳（非冷却到期点/次数）；20 元宝原地复活不限次数（原版复活有次数上限）；`sweepWp11Stages` 依然不检查 `earth.isDead`，战败挂起期间玩家照样能花 `sweepDailyLimit`（每日 1 次，0 体力）免费扫荡已通关层领奖励（注：本轮后扫荡上限按已通关层 `maxCleared` 算，不能扫未通关层，影响面较上轮描述收窄，特此如实说明）。

#### P1-10 `[部分修复残余]` 镜湖奖励加成刷新次数 `refreshedCount` 只在放弃本轮时清零，通关升层不清零

* **位置**：`wp11-pve.ts` 镜湖胜利推进 `tier` 的逻辑（重置了 `ls.condition` 调 `rerollLakeCondition`）与 `applyWp11ModeAction` 中 `bonus_refresh` / `giveup` 分支（`refreshedCount` 仅在 `giveup` 归零）。
* **问题**：虽然 `degrade` 和本轮随机条件修好了，但玩家每升 1 层（或降级）进入新的一轮条件时，奖励加成刷新计数 `refreshedCount` 依然继承；`refreshMax = WP11_LAKE_BONUS_MAX_RANK - 1`（视图 793 行，对应 4 次）。刷满 4 次后如果不点“放弃本轮”（`giveup` 会重掷条件且可能损失当前层/条件收益），之后所有层都无法再刷新奖励加成。

#### P1-11 `[首轮未修]` 地宫（T6B-5）前端未接 3D 回放，自动卖蓝把首通蓝品奖励一并卖掉

* **位置**：
  * `apps/client/src/ui/panels/AdventurePanel.tsx`（本轮 diff 0 改动，全文检索无 `launchBattle` / `onLaunchBattle`）：服务端 `p7-dongtian-grave.ts:1178` 生成的 `battleReport` 仍只用于结果数值，不在 3D 场景播放（任务单 3D 回放验收仍不满足）。
  * `apps/server/src/services/p7-dongtian-grave.ts:1189-1200`：
    ```ts
    let rewards: Reward[] = won ? mergeRewards([
      ...(firstClear ? grave.firstClearRewards : []),
      ...grave.clearRewards,
      ...rollDrops(grave.dropTable, seed),
    ]) : [];
    ...
    if (won && options?.autoSellBlue && rewards.length > 0) { ... item.quality === 'BLUE' -> 折算铜钱 ... }
    ```
    `firstClearRewards`（首通奖励）被直接合并进 `rewards` 后再做蓝品自动出售过滤。而地宫大量首通奖励包含蓝色品质的强化石（`item_mat_enhance_stone`）等道具，玩家在开启 `autosell + sellblue` 自动连刷时，**首次通关某座地宫那一刻，首通蓝强化石当场就被折算成廉价铜钱卖掉，根本不会进背包**。本轮完全没有修复。

---

### 5.3 P2（6 项 · 中严重度）

1. **P2-1 `[首轮未修]` 迷宫 `enterLevel` 缺省补 1，30 个非寻游迷宫在服务端缺少等级下限**
   * 位置：`scripts/extract/build-trial-maze.py` 中 `"enterLevel": _int(row.get("enter_level"), 1)`（未改）+ `trial-maze.ts:632`（`if (maze.type === 1 && maze.trialId > 1)` 只对 `type === 1` 寻游迷宫做等级/前置判断，其他 `type`（解码后的 `2` 隐藏、`4` 资源迷宫）直接落入无等级门槛分支）。
   * 后果：原表未填 `enter_level` 的隐藏/资源迷宫 `enterLevel` 全部为 1，Lv.1 玩家直接调 `GET /maze/:idtrial` 接口即可进入高等级隐藏/资源迷宫（虽然前端被 Lv.34 页签挡着，但服务端权威校验缺失）。
2. **P2-2 `[本轮新引入的边界不一致]` 全局迷宫体力购买仍强依赖“当前迷宫已有 run 行”**
   * 位置：`trial-maze.ts:1566-1570`（`applyTrialMazeAction` 在动作分发前对 `!existingRaw` 统一抛 `PREREQUISITE_NOT_MET`）；前端 `TrialMazePanel.tsx` `maze-buy-stamina-btn` 的 `disabled` 仍含 `!currentRun`。
   * 矛盾：代码注释与前端注释都写着“迷宫体力是全局资源：任何已有本局的终态下仍可购买”，但一个从未 `enter` 过某迷宫的玩家（无 run 行）连全局体力都不能买。e2e 测试标题写 `终态下仍可买体力（需已有 run）`，把这一矛盾限制当成理所当然写进了预期。
3. **P2-3 `[本轮改动副作用]` 为天界 Lv.1 入口放宽了原 Phase 9.6 的 Lv.1–3 抽屉触发键隐藏规则，且抽屉列数参数未同步新入口**
   * 位置：`apps/client/src/ui/hud/GameplayMenuDock.tsx`（`computeGameplayDrawerLayout(legacyUnlockedTotal)` 仍只传旧玩法数量，未计入新增 `WAVE6B_DRAWER_ENTRIES`）；`apps/client/src/__tests__/gameplay-progression.test.tsx`（把旧断言“Lv.1-3 隐藏抽屉触发键”改成“Lv.1-3 仅开放天界征战入口时仍显示玩法触发键”）。
   * 评价：为了 Lv.1 可达天界，让 Lv.1–3 显示右侧抽屉入口按钮本身是可接受的产品取舍（有任务单 T6B-8 依据），但改变了既有波次行为，应在合并说明中显式声明；布局列数计算漏算新入口属于小疏漏。
4. **P2-4 `[首轮未修]` 外传排行榜“最快通关毫秒”用回合数乘 1000 伪造，排行榜成绩不真实**
   * 位置：`anecdote-elite.ts:755`（`const clearMs = rounds * 1000`）、`782`（`bestClearMs`）、`790`（写入 `anecdote_server_records.best_clear_ms`）。
   * 后果：原版最快通关榜基于真实战斗耗时（ms），本实现把 `clearMs` 伪造成“回合数 × 1 秒”，排行榜展示的通关时间全是假的（5 回合永远显示 5 秒）。
5. **P2-5 `[本轮新引入/残余]` 机会抽到 HP 奖励在满血时白扣一次抽奖；满血落地生命格直接清空格子但无收益**
   * 位置：`trial-maze.ts` `applyChanceItem` 的 `type === 7`（HP）分支（满血时不加血只返回“生命已满”文案，但外层 `CHANCE_LOTTERY` 1799-1814 已消耗本次机会并把格子置空、`pending` 清空）；`resolveLanding` `case 4`（1019-1026，满血踩生命格提示“生命已满，生命格未产生效果”并返回 `false` 触发格子失效逻辑）。
   * 影响：玩家满血抽到生命恢复类奖品时奖励凭空蒸发。建议满血时过滤 HP 候选或在背包/缓冲池留存。
6. **P2-6 `[本轮新增缺口]` 财神兑换与特殊宝石映射的两处账本/参数细节不一致**
   * ① `cost=9`（灵兽仙果背包道具，共 23 个选项）在 `deductTreasure` 的 `ITEM` 分支直接扣 `repos.inventory` 数量，未像元宝那样写入 `player_consume_ledger` 消耗流水，审计/幂等查账口径不一致。
   * ② `54`（`special_gem` 特殊宝石）在原表 `treasure_types` 中 `param0` 含义是 **`gem_type`（宝石类型）**，脚本 `build-trial-maze.py:229` 也导出了 `gain.param0`（非 0 时）；但 `wp12-content.ts` 的 `resolveTreasureReward` 对 `CURRENCY` 型 spec 不消费 `param0`，`rewards.ts:148` 只 `instanceGrants.push({ kind: instanceKind, amount: reward.amount })`——不区分宝石类型 `gem_type`，144 个以 `54` 为产出的兑换选项可能全部发出同一种默认宝石而非原表指定宝石类型。

---

### 5.4 P3 观察项（2 项 · 非阻断但建议补强）

1. **P3-1 天界并发 `/battle` 首通已靠行锁闭环，但缺少自动化并发测试用例**
   * 现有测试只新增了 `并发两次元宝重置只扣一次费（锁内重读进度）`。并发 `/battle` 因依赖 `settlePlayerState` 内部 `findByIdForUpdate` 这一隐式副作用而安全，一旦未来有人重构 `battleHeavenLayer` 去掉/后置 `settlePlayerState` 就会悄悄退回双领漏洞，且 `heaven-expedition.ts:479` 处没有注释说明此处同时承担锁行职责。建议补显式注释与“同层并发 2 次 `/battle` 只发 1 次首通奖励”测试。
2. **P3-2 外传托管服务端 `getState` 不做惰性结算，离线期间的托管收益依赖下次触发轮询/刷新动作**
   * 核查 `settleAutoDueRounds` 调用点（`anecdote-elite.ts:1199, 1246, 1335`）分别位于“停止托管”“手动刷新”“刷新接口批量结算”，而 `getAnecdoteState`（约 679 行）只读库不结算。本轮新增的前端 10s 静默轮询只在**面板打开**时生效。若玩家开启托管后下线，离线期间的到期轮次需确认 `settleAutoDueRounds` 是否按时间差一次性补算所有到期轮次（还是每次调用只推进一轮），建议与任务单核对离线托管语义并补“跨多个结算周期后打开面板补结算”测试。

---

## 6. §5.7 测试反锚定规则核查（为什么 111 条测试全绿依然 BLOCKED）

### 6.1 客观背景与统计

* `wave-6b` 分支 merge-base 为 `01c5db9`，不包含 `main` 上 `406fd7e`（§5.7 测试反锚定规则）。因此作者写本轮测试时**分支文件内尚未写入 §5.7**；但在首轮审查报告已经明确指出“测试锚定实现”问题的前提下，本轮修复依然大量采用了“把当前实现输出直接写进测试预期”的做法。
* 本轮改动的 8 个主要测试文件实测统计：

| 测试文件 | 本轮 diff 增量 | 文件总用例数 | `ref:` 溯源注释数 | 锚定/反模式表现 |
| --- | ---: | ---: | ---: | --- |
| `apps/server/src/__tests__/wp11-pve.test.ts` | +552 / -139 | 21 | **0** | 标题断言 `逐步结算 event_points`、`重置楼层可重新首通`、`扣除背包军粮丸` 等未核原版的行为 |
| `apps/server/src/__tests__/trial-maze.e2e.test.ts` | +924 / -9 | 17 | **0** | 棋盘连通与幂等测试本身扎实，但缺“重进已通关迷宫不回锁下一关”关键用例；`终态下仍可买体力（需已有 run）` 把无 run 禁买合理化了；兑换测试只断言“可支付/可发放”，没验证 9 项兵书残卷扣的是真实 `player_book_copy.scrolls` 余额 |
| `apps/server/src/__tests__/anecdote-elite.e2e.test.ts` | +20 / -0 | 5 | **0** | 直接断言 `首通扣次数、已通关不扣` 与 `超期拒绝`（与原版 `CampaignTroopUI.cs:94`、`PremiumUI.cs:5023` 完全相反） |
| `apps/server/src/__tests__/heaven-expedition.e2e.test.ts` | +82 / -0 | 8 | **0** | 断言跨日重置可重新得掉落，未测试 `gold` 重置次数/价格约束与并发 `/battle` |
| `apps/client/src/__tests__/wp11-pve.test.tsx` | +55 / -3 | 8 | **0** | 跟随新增按钮/状态改断言，未对 `one_kill` 触发 3D 回放或首通蓝品被卖进行反向断言 |
| `apps/client/src/__tests__/trial-maze-panel.test.tsx` | +211 / -9 | 13 | **0** | 主要测本地 UI 状态标签与幂等 key tracker，价值真实；但无法发现服务端池子/状态回锁问题 |
| `apps/client/src/__tests__/anecdote-panel.test.tsx` | +122 / -5 | 8 | **0** | 主要测新增轮询器行为，未核对原版外传次数规则 |
| `apps/client/src/__tests__/gameplay-progression.test.tsx` | +8 / -2 | 6 | **0** | 为配合 Lv.1 抽屉改动，直接改旧预期 `Lv.1-3 显示触发键`（未在提交说明中附原版协议依据，仅属 UI 行为变更） |

> 合计本轮上述文件新增/修改 **+1,974 / -167 行**测试代码，`ref:` 溯源注释 **0 条**。

### 6.2 按 §5.7 四条规则的违规对照

1. **规则 ①（预期只能来自权威证据，禁止从实现反推）——严重违反**：
   * `event_points` 在 `treasure_types.json` 中根本不存在，是代码作者硬编码造出的字符串，测试却断言结算它；
   * 外传“已通关不扣次数”“超过 N 天不可领”是现有服务端代码的行为，测试不查原版 `CampaignTroopUI.cs` / `PremiumUI.cs`，直接反向证明现状正确。
2. **规则 ②（核心数值/ID/扣费/状态断言紧邻 `// ref:`，禁止只断言非空/状态变了）——严重违反**：
   * 所有上述测试文件 `ref:` 注释为 **0**；
   * 兑换测试用例名 `buildExchangeOffers 采样全部可支付/可发放，API 兑换走真实钱包与货币` 看似测了钱包，但因为兵书残卷测试样本没有覆盖 `cost=69`（或测试用的道具余额在 `wp7.currencies` 里造了测试专用余额），漏掉了真实业务里 `tech_book` 账本在 `player_book_copy.scrolls` 的事实——**在测试数据库里给错误的钱包表预置余额，是更隐蔽的环境锚定**。
3. **规则 ③（先写测试跑红再实现转绿；改旧预期须附新权威证据）——未体现**：
   * `gameplay-progression.test.tsx` 修改了 Phase 9.6 的既有产品预期，属于 UI 入口需求变更可以接受，但提交说明 `fix(wave-6b): resolve review findings` 未列出哪些旧预期被有意改变、依据是什么。
4. **规则 ④（正反成双，入口解锁验收必须验证前端真实可达路径，不得只调 API 绕过前端页签门禁）——关键用例缺失**：
   * 天界补了前端抽屉入口相关测试，但迷宫和外传没有任何“Lv.25 / Lv.30 玩家在 UI 上能点到迷宫/外传面板”的前端测试，直接漏掉 P0-3。
   * 迷宫解锁只测了“SETTLE 不解锁”与“`FINISHED` 解锁”的正向，漏测“重进已通关迷宫”这一最易发生的反向回归（P0-2）。
   * 镇妖塔测了 `重置楼层可重新首通`（把风险当功能测），却没测 `refresh_floor` 的价格或次数上限是否拦截；地阁测了 1 层 5 步通关与 `one_kill` 跳步，却没测**跨日/每日 5 次次数耗尽时第 2 层还能不能打**（一测就会暴露 P1-9 的 63 天锁死）。

---

## 7. 给下一轮修复的最小执行优先级建议（不改本轮代码，仅给出路）

若目标是尽快让 Wave 6B 达到可合入 `main` 的标准，建议严格按以下顺序处理（先修代码与数据源，最后按 §5.7 重写测试断言）：

1. **第一步：先把分支同步到含 `406fd7e` 的最新 `main`（rebase 或 merge）**，让 `docs/AGENTS.md` §5.7 测试反锚定规则在本分支生效；本轮所有新改/新增断言补齐 `// ref:` 证据注释。
2. **第二步：优先灭 4 个 P0（全部有明确改法，工作量不大）**：
   * **P0-1 地阁奖励**：在 `build` 脚本中对 `earthpavilion_rewards` 按 proto `ZigZag` 解码导出（或加载时解码），删掉 `rawType === 126 -> event_points` 硬编码；步进发 `high_stone`（63，数量用解码后的 `param1..5`），第 5 步 `level_reward` 按原表法宝 36 / `param0` 发真实法宝且做“未拥有才发”去重；恢复 `wp11SelectRewards` 与首通标记的一致性。
   * **P0-2 迷宫重进回锁**：持久化历史首通标记（不要只用当前 run 行 `status`），`prevFinished` 改读历史通关记录。
   * **P0-3 迷宫/外传入口**：复用本轮天界的 modal + 抽屉入口模式，给迷宫（Lv.25）和外传（Lv.30 或任务单等级）补独立入口，解锁一个开一个（而非外层 Lv.34 一刀切）。
   * **P0-4 天界元宝重置与零消耗**：给 `gold` 重置加每日次数上限/递增价格（依据任务单或原版协议），并明确挑战体力/次数消耗。
3. **第三步：修回本轮改错方向和外传核心经济（P1-1、P1-2）**：
   * 外传次数改回**每次进攻 `type=4` 外传都校验并扣 `anecdote_hero_try`**（依据 `CampaignTroopUI.cs:94`），前端 `consumesHeroTry` 同步改回 `stage.mode === 'anecdote'`，补冷却或按任务单确认冷却要求；`days` 改为按 `server_open_time` 计算开服天数且 `daysOpen < days` 时拒绝领取（提示剩余天数）。
   * 兵书残卷 `tech_book` 扣费改走 `player_book_copy.scrolls` 原子扣减（参考 `wp8-progression.ts` 既有扣费函数），并给 `SELECT_EXCHANGE` 接入 `idempotencyKey`。
4. **第四步：收敛其余 P1（按投入产出排序）**：
   * 迷宫普通小怪池改用 `blockSettings` 分配的 `resourceId`（经验池）+ 正确的怪物等级公式（不要用 1~10 的 `param0` 直接当 Lv.25 怪的绝对等级）与 `TROOP` 模板映射；`type=8` 子池与战斗奖励改回按 `weight` 抽取而非 `for` 循环全发。
   * 地阁步进不要每小步都扣 `dailyChallengeLimit` 的层数次数（明确 `step` 与每日挑战次数的关系：每次战斗扣步、每日次数按通关层或原版规则扣）。
   * 镇妖塔去掉双扣（或明确两体力的原版关系），修正道具补充的道具 ID/兑换比例（不要拿恢复 60 体力的军粮丸换 1 点且吃元宝配额）、`tiliBought` 按点数计、`refresh_floor` 成本与首通去重。
   * WP11 `one_kill` 前端跳过 `launchBattle`（或返回纯结算标记不返回伪造战报）；`add_tili`/`refresh_floor`/`degrade`/镜湖 `refreshedCount` 联动清理。
   * 地宫自动卖蓝把 `firstClearRewards` 拆在自动卖蓝过滤之外（首通奖励永远进背包），地宫接 `launchBattle` 3D 回放。
5. **第五步：补齐反锚定验收测试（必须见红→转绿）**：
   * 以下每个场景都应先在当前代码跑出失败，再修实现转绿：
     1. 地阁第 1 步胜利后 `wp7.currencies` 中**没有** `event_points`（或为 0），玩家高阶铭石数量按原表 `20` 增加；第 1 层通关按原版规则发放法宝或去重。`// ref: db_earthpavilion_reward.cs reward1..5; treasure_types id=63; EarthPavilionFormationUI.cs:1318-1357`
     2. 通关迷宫 1 解锁迷宫 2 后，重进迷宫 1，迷宫 2 仍为解锁状态。`// ref: 任务单迷宫顺序解锁规则`
     3. 外传已通关关卡剩余次数为 0 时点击挑战被拒绝（UI 与 API 双重拦截）；开服第 2 天不能领 `days=3` 的奖励，开服第 3 天可领。`// ref: CampaignTroopUI.cs:93-96; PremiumUI.cs:5023; MainUI.cs:5525`
     4. 财神兑换覆盖全部 9 个 `cost=69` 选项：在 `player_book_copy.scrolls` 预置兵书残卷时兑换成功且只扣该表，不在 `wp7_player_currencies` 里预置 `tech_book`。
     5. 前端 Lv.25 玩家可从可见入口进入迷宫面板、Lv.30 玩家可进入外传面板（渲染级测试验证入口按钮/页签解锁与点击打开 modal，不走直接 API 替代 UI）。
     6. 地阁每日 5 次挑战次数下能正常推进任务单规定的层数，不会打完第 1 层第 5 步就锁死全天。

---

## 8. 审计留痕与合规声明

* 本报告落盘路径遵循 `docs/AGENTS.md` §3.1：统一输出目录 `E:\google\workspace\js\js-next\audit\bugs\`。未把报告写入 worktree `wave-6b` 以免污染该分支 `git status`。
* 本次复审**未修改任何业务代码、种子 JSON、测试文件或配置**，未执行 `git add` / `git commit` / `git push`。落盘报告后已核验两个仓库 `git status` 确认无代码改动。
* 原版参考目录 `E:\google\workspace\js\js-origin` 全程只读。

---

## 9. 补充证据文档索引（2026-12-28 针对修复方“仍待确认”项的二次核查）

针对修复方反馈的“仍待确认”项（八卦 `reviveNum` 补充来源、迷宫动作 11/12 组合购买与自动移动、动作 5/6 差异化规则、原版神仙增益的服务端协议证据），已产出独立证据报告：
**`E:\google\workspace\js\js-next\audit\bugs\wave-6b-open-items-evidence.md`**

重要联动更正（详见该报告 §3.2、§5.1）：
* 本报告 P1-5 中关于动作 5（`MoneyLottery`）“可能应有铜钱花费”的推测**不成立**：原版铁证表明它是 4 位数钱币摇奖机（`MazeMammonUI`），对应 `money_god_bonus` 奖励通道，主要触发源为财神（`GOD.MONEY=2`）“每次移动前都会经历一轮‘4位数钱币抽奖机’的抽奖”（文案 `21456`），是发钱而非花铜钱抽。
* 本报告 P1-5 中关于神仙池（`maze_resource` `401`/`402`）“从 `param0` 取神仙 ID”的推断需修正：`item.type=4` 条目里 **`idtemp`（`idtemplate` 解码后）才是神仙 ID，`param0` 是格子索引 `idblock`**（`MazeUI.cs:1886-1902`）；且请神只能请附近十格内的财神(2)/福神(3)/战神(4)（文案 `21452`），请神价 20 元宝、送神价也是 20 元宝（`buy_templates` `id=57/58` 经 `_zz` 解码后的 `type=13/14`）。
