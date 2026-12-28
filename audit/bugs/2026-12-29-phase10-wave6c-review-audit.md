# Wave 6C 开发审查与修复闭环审计（bugfix-review-loop）

- **审计日期**：2026-12-29
- **开发阶段 / 轮次**：Phase 10 / Wave 6C（公会城市扩展：巡查、黑市、主城怪物、同盟任务、军团 Boss、许愿树、军团抽奖、明月/赵云任务线、quest 条件收口）
- **审计模式**：只读独立审查（w6c-reviewer 子代理，正确性 / 简化 / 设计适配性三视角）+ 主代理最小修复 + 串行复验
- **目标范围**：`worktrees/wave-6c`（分支 `feat/wave-6c-guild-city`）全部未提交改动（22 modified + 48 added）
- **问题统计**：P0 = 0，P1 = 5（审查发现），P2 = 4（审查发现）；另有全仓测试暴露的 2 个客户端门禁失败（p7-assets 道具图标、ui-modernization-guard 注释字面量 `<table>`）已修复

## 审查发现与处置

| 编号 | 级别 | 位置 | 问题 | 处置 |
| --- | --- | --- | --- | --- |
| P1-1 | P1 | `wave6c-guild-tree.ts` / `wave6c-guild-boss.ts` | 许愿树 Boss 与军团 Boss 共用 `guild_boss_state` 且 campaignId=1 冲突；军团 Boss 读取/删除不按 campaign 过滤导致串台/误删 | 许愿树 Boss 改用独立 campaignId=9001；`readStateRow` 按 campaign 过滤；`writeFreshState` DELETE 仅限自身 campaign；补交叉隔离测试 |
| P1-2 | P1 | `wp13-guild-nation.ts` / `quests.ts` | 捐献埋点把捐献金额作为 delta 同时写活跃事件，活跃/周活跃积分放大数千倍 | 拆为两次 `recordQuestEvent`：活跃计数每次 +1，任务条件 delta=捐献额；补测试断言捐献 3 次后 activity_id=20 日计数=3 |
| P1-3 | P1 | `wp12-content.ts` / `heroes-growth.ts` / 客户端 | 特训符未接入真实练功房入口，另起平行 `/wp12/training` 系统 | 删除平行 `POST /wp12/training` 端点与 `trainWp12Hero`；`consumeTrainingTalismanGate` 接入 `POST /heroes/:id/training` 的 `train` 动作（每日前 N 次免费、之后每次消耗特训符、不足拒绝、扣减落账本）；客户端移除旧入口、在练功房页展示免费次数/特训符持有量；测试改走真实入口并覆盖正反与跨日 |
| P1-4 | P1 | `wave6c-capital-monsters.ts` | 好友助战胜利 UPDATE 未检查影响行数，PG 并发下同一只怪可双发奖励 | 击败/协助 UPDATE 加 `RETURNING` 校验，未命中返回 `CONFLICT / MONSTER_ALREADY_DEFEATED`；清剿、刷新条件保持 |
| P1-5 | P1 | `wave6c-guild-boss.ts` | 军团 Boss 并发挑战条件 UPDATE 未校验影响行数，等额伤害可双记伤害/次数/掉落 | UPDATE 改 `RETURNING hp` 校验，影响行数不符直接 `CONFLICT` 回滚；同步按 campaign 读取 |
| P2-1 | P2 | `wave6c-premium-quests.ts` | `quest_maxstep` 被当作 id 跨度使用，导致明月只出 3 步、赵云只出 5 步且原表行 18 永不参与 | `quest_maxstep` 按「步数」语义解析（步距 2，`[start, start + maxstep*2)` 与表内行取交集）：明月 6 步（2,4,6,8,10,12）、赵云 6 步（8,10,12,14,16,18，原表仅到行 18）；同步修正测试与任务单附录 A.3 口径 |
| P2-2 | P2 | `wave6c-guild-boss.ts` 配置 | 许愿树/军团 Boss 武将、星级等战斗参数硬编码 | 抽入 `data/tables/seed/wave6c-guild-boss.json` 的 `combat` 与 boss 行 `level`（campaign1 行 level=1、campaign2 行 level=4，保持原默认行为） |
| P2-3 | P2 | `wave6c-capital-monsters.ts` | `ensureSpawned` 无条件 `DO UPDATE` 可复活已击杀怪 | 加 `WHERE player_building_monsters.date_key <> excluded.date_key`，仅跨日重置 |
| P2-4 | P2 | `wave6c-capital-monsters.ts` | `combat.maxRounds`、`food_min` 解析后无消费方 | `maxRounds` 传入战斗演算；`food_min` 死字段移除 |
| T-UI-1 | — | `CapitalMonstersPanel.tsx` | 门禁 `ui-modernization-guard` 命中注释字面量 `<table>` | 改写注释措辞 |
| T-UI-2 | — | `items.json` / `p7-assets.ts` | 新道具 `item_training_talisman` 图标名不可解析导致 `p7-assets` 门禁失败 | 道具 icon 与精确映射统一为 `hufu3_2`，同步更新相关测试断言 |

## 验证证据

- `pnpm --filter @js/shared exec vitest run --maxWorkers=10`：35 passed / 1 skipped（317 passed / 7 skipped）
- `pnpm --filter @js/server exec vitest run --maxWorkers=4 --reporter=dot`：72 passed / 1 skipped（482 passed / 4 skipped）
- `pnpm --filter @js/client exec vitest run --maxWorkers=4 --reporter=dot`：91 passed（612 passed）
- 类型检查：`@js/shared build` + `@js/server tsc --noEmit` + `@js/client tsc --noEmit` + `@js/admin tsc --noEmit` 全部 0 错误
- `git diff --check`：通过（exit 0）
- 说明：`pnpm typecheck`（turbo）因工作树内 `.turbo` 日志目录权限被拒（环境权限，非类型错误）；已用各包直接 `tsc --noEmit` 逐一验证通过。PG 并发竞争类问题（P1-4/P1-5）在 SQLite 夹具体系下无法复现，已通过条件 UPDATE + `RETURNING` 守卫消除竞态窗口并保留顺序负向测试。

## 最终结论

**PASS** — 审查发现的 P1/P2 及全仓测试暴露的 2 项门禁失败均已修复，三包全量测试与各包类型检查全部通过。
