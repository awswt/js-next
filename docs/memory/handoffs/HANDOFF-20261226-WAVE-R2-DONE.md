# HANDOFF — Wave R2 战斗底座统一 + 灵兽回放 + 3D 战场（2026-12-26）

> 对应 [`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](../../FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md) 第零章 **阶段 2（Wave R2）**。
> 分支 `feat/wave-r2-battle-core`（基于 `main` `cdbd919`，本地提交，未 push 远端）。

## 1. 交付范围

| 章节 | 状态 | 摘要 |
| --- | --- | --- |
| 01 核心战斗引擎 | ✅ 核心修复 | 4×4 阵法棋盘统一坐标系（`resolveFormationGridCoord` → `gridRow/gridCol`）；`fatalGuardOnce` 双路径保底；特技反击与阵型/属性反击合并为单次判定；灵兽空槽过滤；报告输出 4×4 坐标 |
| 02 战斗特技系统 | ✅ 高频补齐 | 已实现 effectKind 40 → 46 种；原版 1,415 条特技覆盖率 30.4% → **58.4%（827/1,415）**，槽位覆盖 64.9%（1,177/1,814）；新增命中/免爆/对伤害类型与兵种派系增减伤/异常状态增伤/每回合与击杀成长/固定减伤/单段伤害上限/格挡穿透/自我复活等；同 Seed 确定性回归门禁 |
| 04 布阵与阵型 | ✅ 解锁链路 + PvP 清理 | 阵型解锁从「玩家等级投影」改为原版 `tech-tree.json` 科技节点 `tech_orig_16..23`（`FORMATION_TECH_NODES`）；阵型科技每 5 级 +1 出战位并封顶 8 人；实时 PvP 盲选 9→8 槽并接入 4×4 阵型模板网格；WP15 预设对决槽位改 8 槽并标注 4×4 格位 |
| 05 阵容预设 | ✅ 完整换装 | 预设保存/激活支持 WP10 装备/护符/法宝/符石实例（宝石随护符实例移动）；`godListSlotId` 真实校验（槽位存在/武将适配）并原子同步 `p9_wp14a_god_list_state.slot_equips`；新迁移 `0023` / `0021` |
| 23 灵兽参战与回放 | ✅ 全链路打通 | 服务端竞技场 / 实时 PvP / 好友切磋 / 世界城池 / 资源点 / 劫镖 / 迷宫 / 通天塔 / 八卦塔 / 将星挑战 / 主线 / 妖兽 / 龙仙界 / 任务战斗等入口传入 `spiritBeasts`；`NO_DAMAGE_HERO` 纳入 `spiritActions` 伤害；客户端新增统一 `PlaybackStep`（SPIRIT→HERO），`vitalsAt`/`computeUnitStats`/`battle-director`/`battle-timeline`/`BattleOverlay`/`BattleHud`/`BattleVfxLayer`/`BattleStage` 全量回放灵兽施法 |
| 81 3D 战场与灵兽挂点 | ✅ 资产接入 | 压缩同步 10 只 batch_04 灵兽真龙（WebP 512）+ batch_07c 7 套无损真龙 UI 模型 + 23 套 batch_05c 通用战场 + 63 套 batch_07b 章节场景（WebP 256，共约 44MB）；按章节懒加载 `BattleSceneBackdrop`；`SpiritBeastNode` 挂载 4×4 棋盘后方双灵兽挂点并响应 `spiritActions` 施法动作/脉冲；`BattleArena` 底座升级 4×4（32 格） |

## 2. 关键设计

- **统一 4×4 坐标**：持久化 `slot` 仍为阵型模板 `locations` 下标 `0..7`（兼容旧存档/接口）；`createBattleUnitSnapshot` 解析 `gridRow/gridCol` 写入快照与战报；旧敌方 3×3 槽位与无坐标测试数据按 `floor(slot/3), slot%3` 回退，旧战斗随机序列不变。
- **3D 舞台**：`slotToBattleWorldPosition(side, slot, gridRow?, gridCol?)` 4 排×4 路世界坐标；`BattleArena` 底座按键 `side:row:col` 高亮；`BattleUnitNode` 使用权威坐标落点。
- **灵兽回放协议**：`flattenPlaybackSteps(report)` 将每回合 `spiritActions` 置于 `actions` 之前；`DirectorFrame` 新增 `kind: 'SPIRIT'` 与 `spiritAction`；`SPIRIT_ACTION_MS=860ms` 受 1×/2×/3× 倍速缩放；灵兽模型/飘字/血量条与权威战报同步。
- **阵型科技链路**：`tech-tree.json` 的 `tech_orig_16..23` 与 8 阵一一对应（天覆 16 / 地载 17 / 龙飞 18 / 蛇蟠 19 / 风扬 20 / 虎翼 21 / 鸟翔 22 / 云垂 23）；`evaluateFormationUnlock(id, level, techLevels)` 传入 `techLevels` 时走科技解锁，未传时保留旧等级投影兼容单测。

## 3. 验证

- `pnpm --filter @js/shared typecheck` / `test`：**30 文件 274 用例通过**（新增 `wave-r2-core.test.ts` 11 用例，含覆盖率门禁 ≥55%、坐标、免死、单次反击、灵兽空槽、NO_DAMAGE_HERO）。
- `pnpm --filter @js/client typecheck` / `vitest run`：**63 文件 369 用例通过**（新增灵兽回放 4 用例、Ch.81 资产目录 3 用例）。
- `pnpm --filter @js/server typecheck`：0 错误；相关 `wp4-formations` / `wave-r2-formations` / `wave-r2-*` 全绿（`wave-r2-formations` 新增 WP10 换装、宝石随护符、神格槽位原子同步、科技解锁出战位用例）。
- 服务端全量：39/41 文件通过；`wp14a-godlist-world.test.ts` 单跑通过（并行冷启动偶发 5s 超时）；`cdk-vip.test.ts` `/admin` 503 为独立 worktree 未构建 `apps/admin/dist` 所致环境项。

## 4. 边界与后续

1. **WP13 六大国战/乱斗/天梯/积分赛/要塞/营救 3D 回放**：当前服务端这 6 条链路仍为确定性公式结算（Ch.52–56 假战斗，属阶段 4 范围），无权威 `BattleReport` 可供回放；本波已交付 WP14A 世界地图/劫镖与 WP8 将星挑战 3D 回放按钮（均接线 `openReportReplay`）。WP13 待阶段 4 接入 `simulateBattle` 后直接用同一观战会话即可回放。
2. **特技剩余 58 种 effectKind**：主要为 `additional_skill` / `normal_additional_skill` / `spec_act_skill_before_battle` 关联技能、变换形态、蓄势计数等复合机制，需阶段 3–4 配合技能/装备/星盘数据继续补齐；当前已覆盖高频数值型 58.4%。
3. **真机 3D 场景/灵兽实机目击**：本会话未启动 MuMu 12 进行实机截图验收；已通过资产 manifest 落盘校验、Vite 生产构建与单测门禁，建议合入前或阶段 4 真机回归主城/征战/竞技场各一场。
4. **场景资源体积**：新增 44MB 压缩资产经 LFS 入库；`BattleSceneBackdrop` 仅按需动态 import 加载单套场景，首屏/主城不加载战斗场景。
