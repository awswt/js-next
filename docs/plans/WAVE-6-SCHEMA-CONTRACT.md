# Wave 6 数据库底座契约（6A / 6B / 6C 共享 · main 已定稿）

> 状态：**已落盘 `main` 并冻结编号**。6A / 6B / 6C 三条并行工作树只消费本契约，不再各自新建迁移文件、不再改号。
> 配套测试：`apps/server/src/__tests__/wave-6-foundation.test.ts`（SQLite 迁移建表 + 幂等 ensure 列集合对齐 + 两套 journal / SQL 断点校验）。

## 一、迁移编号与 journal 槽位

| 波次 | SQLite 文件（`apps/server/drizzle/`） | PG 文件（`apps/server/drizzle-pg/`） | SQLite journal idx / when | PG journal idx / when |
| --- | --- | --- | --- | --- |
| 6A 成长线 | `0027_wave_6a_growth.sql` | `0025_wave_6a_growth.sql` | idx 26 / `1798460000000` | idx 24 / `1798460000000` |
| 6B PVE 新副本线 | `0028_wave_6b_pve.sql` | `0026_wave_6b_pve.sql` | idx 27 / `1798470000000` | idx 25 / `1798470000000` |
| 6C 公会/主城线 | `0029_wave_6c_guild_city.sql` | `0027_wave_6c_guild_city.sql` | idx 28 / `1798480000000` | idx 26 / `1798480000000` |

- 迁移器按 journal 顺序执行，且仅当 `entry.when > 已应用最大 created_at` 时才跑；三条 `when` 均大于当前 `main` 最大值（`1798360000000`）与 Codex 阶段 5 的 `1798450000000`。
- SQLite 迁移为 `CREATE TABLE IF NOT EXISTS` + 反引号 + 小写类型（`integer` / `text`）；PG 迁移为双引号 + `bigint` 毫秒时间戳。每条语句间用 `--> statement-breakpoint` 分隔。
- 幂等建表模块（不依赖迁移是否执行，运行时可按需 `ensure*`；与迁移列集合严格一致）：
  - `apps/server/src/db/wave6a-growth.schema.ts` → `ensureWave6aGrowthSchema(handle)`
  - `apps/server/src/db/wave6b-pve.schema.ts` → `ensureWave6bPveSchema(handle)`
  - `apps/server/src/db/wave6b-maze.schema.ts` → `ensureWave6bMazeSchema(handle)`
  - `apps/server/src/db/wave6c-guild-city.schema.ts` → `ensureWave6cGuildCitySchema(handle)`

## 二、表契约（21 张新表）

约定：所有时间戳列为 Unix 毫秒整数（SQLite `INTEGER` / PG `BIGINT`）；JSON 列一律 `TEXT`；`date_key` 为 UTC `YYYY-MM-DD` 文本；`*_key` 周键为 ISO 周文本；`id` 为应用生成的 TEXT（如 `randomUUID()`）。

### 6A 成长线（`wave6a-growth.schema.ts`，4 表）

| 表 | 主键 | 列 |
| --- | --- | --- |
| `player_campaign_auto` | `(player_id, stage_id)` | `target_count`, `completed_count`, `material_times`, `started_at`, `interval_sec`, `status`（`IDLE`/`RUNNING`/`FINISHED`，默认 `IDLE`）, `pending_rewards_json`（默认 `[]`）, `updated_at`；索引 `idx_wave6a_campaign_auto_status(status)` |
| `player_practice_exchange_daily` | `(player_id, date_key)` | `exp_times`, `gold_times`, `money_times`, `updated_at` |
| `player_divinity_mine` | `(player_id, date_key)` | `defeated_mask`, `killall`, `cooldown_until`, `harvest_times`, `updated_at` |
| `player_shengjie_lottery_state` | `(player_id)` | `bag_id`, `free_times`, `money_times`, `gold_times`, `baodi_times`, `date_key`, `updated_at` |

> T6A-5（星宿）、T6A-7（主角星宿/天赋）、T6A-8（宝石/八卦炉）复用既有 wp8 / wp14a 表，不新增迁移。

### 6B PVE 新副本线（`wave6b-pve.schema.ts` + `wave6b-maze.schema.ts`，6 表）

| 表 | 主键 | 列 |
| --- | --- | --- |
| `player_anecdote_progress` | `(player_id, campaign_id, mode)` | `mode` 默认 `'anecdote'`（`anecdote` 外传 / `elite` 精英战役）；`cleared`, `best_rounds`, `best_clear_ms`, `reward_claimed`, `cleared_at`, `updated_at` |
| `player_anecdote_auto` | `(player_id, campaign_id)` | `target_count`, `completed_count`, `started_at`, `interval_sec`, `status`, `pending_rewards_json`, `updated_at` |
| `anecdote_server_records` | `(campaign_id, mode, player_id)` | `player_name`, `best_rounds`, `best_clear_ms`, `first_clear_at`, `updated_at`；索引 `idx_wave6b_anecdote_records_rounds` / `idx_wave6b_anecdote_records_clear_ms` |
| `player_heaven_progress` | `(player_id, heaven_id)` | `started`, `finished`, `current_layer`, `cleared_layers_json`, `progress_json`, `next_refresh_at`, `updated_at` |
| `player_maze_stamina` | `(player_id)` | `stamina`, `stamina_at`, `buy_times`, `buy_date_key`, `updated_at` |
| `player_maze_runs` | `(player_id, trial_id)` | `seed`, `board_json`, `pos_x`, `pos_y`, `dir`, `hp`, `max_hp`, `turn`, `god_id`, `god_turns`, `remote_dice`, `pending_event_json`, `status`（默认 `ACTIVE`）, `started_at`, `finished_at`, `updated_at`；索引 `idx_wave6b_maze_runs_status(player_id, status)` |

> T6B-1（镇妖塔 / 八卦塔 / 锁妖塔等）扩既有 `p9_wp11_mode_state.state_json`，不新增迁移。**旧表 `player_maze` 是既有 maze 存档，与 `player_maze_*` 无关，严禁混用。**

### 6C 公会 / 主城线（`wave6c-guild-city.schema.ts`，11 表）

| 表 | 主键 | 列 |
| --- | --- | --- |
| `player_building_monsters` | `(player_id, monster_id)` | `type`, `hp`, `max_hp`, `spawned_at`, `cleared_at`, `date_key`, `updated_at`；索引 `idx_wave6c_building_monsters_player(player_id, date_key)` |
| `player_friend_monster_assists` | `(player_id, friend_id, date_key)` | `assists`, `updated_at` |
| `guild_boss_state` | `(guild_id, campaign_id)` | `boss_id`, `hp`, `max_hp`, `valid_until`, `last_refresh_at`, `updated_at` |
| `guild_boss_damage` | `(guild_id, campaign_id, player_id)` | `damage`, `hits`, `date_key`, `updated_at`；索引 `idx_wave6c_boss_damage_rank(guild_id, campaign_id, damage)` |
| `guild_boss_records` | `(id)` | `guild_id`, `campaign_id`, `player_id`, `boss_id`, `damage`, `killed`, `report_json`, `created_at`；索引 `idx_wave6c_boss_records_guild(guild_id, campaign_id, created_at)` |
| `guild_boss_claims` | `(guild_id, campaign_id, player_id, claim_kind)` | `claimed_at`（幂等领取键：`claim_kind` 取 `kill` / `rank` / `participate` 等） |
| `guild_tree_state` | `(guild_id)` | `level`（默认 1）, `growth`, `water_count`, `summon_ready_at`, `date_key`, `updated_at` |
| `guild_tree_participants` | `(guild_id, player_id, date_key)` | `water_times`, `summon_times`, `updated_at` |
| `guild_lottery_draws` | `(guild_id, player_id, date_key)` | `week_key`, `draws`, `week_draws`, `last_draw_at`, `updated_at` |
| `guild_notices` | `(id)` | `guild_id`, `kind`（默认 `'notice'`；抽奖公告 / 神树邀请等）, `player_id`（默认 `''`）, `payload_json`, `created_at`；索引 `idx_wave6c_guild_notices_guild(guild_id, created_at)` |
| `player_premium_quests` | `(player_id, quest_line)` | `step`, `gold_paid`, `gold_claims_json`, `claimed_at`, `date_key`, `updated_at` |

> 既有公会表（`p9_wp13_guilds` / `members` / `applications` / `techs` / `donations` / `claim_ledger`）不动；6C 新逻辑一律写本组新表。

## 三、并行分支使用规则（6A / 6B / 6C 共同遵守）

1. **禁止新建迁移文件、禁止改号、禁止改列名/列类型**；`meta/_journal.json` 两份文件在 Wave 6 并行期间视为只读（6A / 6B / 6C 都不得追加条目）。
2. 服务层通过 `ensureWave6x*Schema(handle)`（或 drizzle `handle.db` 直接 SQL）读写本契约表；不要求为本组表新增 `schema.sqlite.ts` / `schema.pg.ts` 的 drizzle 表对象（备份枚举只认 drizzle 表对象，若后续需要由收口波次统一补）。
3. 若实现中发现某表**确实缺列**：先走共享契约评审（提交变更说明），由底座维护者在 main 追加 `ALTER TABLE` 新迁移（SQLite `0030+` / PG `0028+`）后各分支再 `rebase`；**不得在各自分支私改契约表结构**。
4. 若某分支确需**全新表**：使用下一空号（SQLite `0030_*` / PG `0028_*`），并在该分支内同步追加 journal；合并时若与其它分支撞号，后合入方顺延重编号并在 PR 说明中列出。
5. 迁移 SQL 与 `wave6*.schema.ts` 的列集合必须保持逐列一致（测试已守护 SQLite 侧）。

## 四、Codex 阶段 5（wave-r5）合入时的处理

- 阶段 5 在 `worktrees/wave-r5` 分支 `feat/wave-r5-mall-release` 自带 SQLite `0026_wave_r5_main_hero_star_tech_level.sql`、PG `0024_wave_r5_main_hero_star_tech_level.sql`（`when=1798450000000`，仅 `ALTER TABLE player_main_hero_currencies ADD star_tech_level`）。
- 合入 `main` 时两份 `_journal.json` 必冲突：**保留 Wave 6 三条在前，把阶段 5 条目追加到数组末尾**——SQLite 用 `idx 29`、`when 1798490000000`；PG 用 `idx 27`、`when 1798490000000`（`tag` 不变、`breakpoints: true`）。迁移器按 `when` 大小判断是否执行，故阶段 5 的 ALTER 会在 Wave 6 三条之后执行，互不依赖。
- `schema.sqlite.ts` / `schema.pg.ts` 中阶段 5 自带的 `star_tech_level` 字段与本底座不冲突，直接保留。
- 阶段 5 合入后，Wave 6 三条并行分支各自 `rebase main` 再开工/续作。

## 五、验证与回滚

- 验证命令：
  ```powershell
  pnpm --filter @js/server exec vitest run src/__tests__/wave-6-foundation.test.ts --maxWorkers=10
  pnpm --filter @js/server typecheck
  ```
- 回滚：本底座为纯增量（新表 + journal 追加 + 文档），不触碰既有表；如需撤回，整体 revert 底座提交即可（并行分支尚未建立时无依赖）。
