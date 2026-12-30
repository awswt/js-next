# 旧版玩法/活动对新版接入复核 · 落地任务单索引（PARITY-F01 ~ F12）

- **复核报告**：`audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md`（2026-12-30 版，已含 F-04 珍宝阁勘误与 F-07 复核降级）
- **代码基线**：`js-next` `main` HEAD `4287106`（已含 `3541d61` 合并的 `feat/backlog-v2-parity-closure` 全量改动；当前 `drizzle` 最新 `0029_wave_6c_guild_city.sql`、`drizzle-pg` 最新 `0027_wave_6c_guild_city.sql`）
- **拆单规则**：报告中每一项未接入/待核对缺口（F-01～F-12）各拆 1 份详细落地任务单，共 **12 份**；每份单独 ≤ 200KB（实际约 6.5KB～20.5KB）。
- **原版工具**：所有证据均来自 `js-origin` 只读检索（`origin_query.py sem/table/proto/code` + 单方法 `Read`），结论标注 `observed` / `derived` / `inferred`。

---

## 一、任务单总览

| 编号 | 优先级 | 主题 | 落地文档 | 大小 | 类型 |
| --- | --- | --- | --- | ---: | --- |
| F-01 | P0 | 主界面练功 / 试炼（`TrialUI`，type 3，7 战役 / 60 将 / 1396 部队 / 10198 阵容 / 5+14 奖励表 / 协议 0x330..0x337） | [PARITY-F01-TRIAL-TASK-LIST.md](./PARITY-F01-TRIAL-TASK-LIST.md) | 20,487 B | 功能补实现 |
| F-02 | P0 | 活跃活动任务 21 条（`activity_quest_templates`，协议 `CSActivityQuestAwardGet_0x722` 1826） | [PARITY-F02-ACTIVITY-QUEST-TASK-LIST.md](./PARITY-F02-ACTIVITY-QUEST-TASK-LIST.md) | 16,618 B | 功能补实现 |
| F-03 | P0 | 强袭商店（`assault_shop_items` 4,653 行，73 组，`cs_assault_shop_buy` 0x71B） | [PARITY-F03-ASSAULT-SHOP-TASK-LIST.md](./PARITY-F03-ASSAULT-SHOP-TASK-LIST.md) | 15,203 B | 功能补实现 |
| F-04 | P0 | 珍宝阁 / 英雄帖商店（`hero_shops` 100 行，特殊宝石 treasure_type 54，`ChestRoomUI`） | [PARITY-F04-HERO-SHOP-TASK-LIST.md](./PARITY-F04-HERO-SHOP-TASK-LIST.md) | 12,860 B | 功能补实现 |
| F-05 | P1 | 驰援子功能缺失（商店兑换 / 资源兑换 / 任务刷新 / 购买次数 / 额外每日奖励 / 一键，`rescue_*` 7 张未消费表） | [PARITY-F05-RESCUE-TASK-LIST.md](./PARITY-F05-RESCUE-TASK-LIST.md) | 14,666 B | 功能补实现 |
| F-06 | P1 | 国战子系统（国家荣耀抽卡 `FameHallUI` / 幻影部队 / 事件·击杀奖励 / 卡牌套装，7 表 + 端口 889·890） | [PARITY-F06-NATION-SUBSYSTEM-TASK-LIST.md](./PARITY-F06-NATION-SUBSYSTEM-TASK-LIST.md) | 18,111 B | 功能补实现 |
| F-07 | P2 | 八卦双倍活动日 `bagua_activitys` 9 行（原表 `day=0`，原版实际无倍率 → 清理或启用二选一） | [PARITY-F07-BAGUA-ACTIVITY-TASK-LIST.md](./PARITY-F07-BAGUA-ACTIVITY-TASK-LIST.md) | 6,624 B | 产品决策 + 小改 |
| F-08 | P2 | wp13 种子中 36 张未消费表 8,787 行逐表核对/分诊（ADOPT/EQUIVALENT/CLEANUP/DEFER） | [PARITY-F08-WP13-UNUSED-TABLES-TASK-LIST.md](./PARITY-F08-WP13-UNUSED-TABLES-TASK-LIST.md) | 11,475 B | 分诊/清理 |
| F-09 | P2 | 区域化内容与手机绑定（ui_buttons 68/69/79，`MobileBindUI` 0x717，`vietnam_pc_online_awards` 3 行） | [PARITY-F09-REGIONAL-MOBILEBIND-TASK-LIST.md](./PARITY-F09-REGIONAL-MOBILEBIND-TASK-LIST.md) | 7,279 B | 产品决策 |
| F-10 | P2 | 节日活动关卡 + `campaign_festivals` 77 行（2014–2026 时间窗，与 Q-04 幻境排期联动） | [PARITY-F10-FESTIVAL-CAMPAIGN-TASK-LIST.md](./PARITY-F10-FESTIVAL-CAMPAIGN-TASK-LIST.md) | 8,340 B | 产品决策 |
| F-11 | P2 | 战役掉落表 `campaign_troop_drops` 5,314 / `campaign_drops` 2,060 行（旧客户端仅展示 `show`/`star_level`，结算语义服务端侧） | [PARITY-F11-CAMPAIGN-DROP-TABLES-TASK-LIST.md](./PARITY-F11-CAMPAIGN-DROP-TABLES-TASK-LIST.md) | 9,929 B | 产品决策 + 视情接入 |
| F-12 | P2 | 答题结算奖励 `quiz_bonuss` 5 行 / 三选一宝箱 / VIP3 全领（`CSQuizBonusRate_0x153` 端口 339） | [PARITY-F12-QUIZ-BONUS-TASK-LIST.md](./PARITY-F12-QUIZ-BONUS-TASK-LIST.md) | 8,765 B | 功能补实现 / 产品决策 |

优先级统计（与复核报告头部一致）：**P0 = 4（F-01～F-04）、P1 = 2（F-05～F-06）、P2 = 6（F-07～F-12）**。

---

## 二、与既有待办 / 在研项的关系

- **Q-04**（`docs/REMAINING-PARITY-AND-BACKLOG-v2.md`）：已登记 63 部节日幻境 + 1 部活动幻境（对应 `campaign_festivals` 中 type 14 63 部、type 22 1 部）；F-10 仅补其未覆盖的 type 1 9 部节日活动关卡与 4 条 type 0 时间窗，并与 Q-04 共享 `campaign_festivals` 时间窗公式。
- **Q-01～Q-03、P-01～P-05、D-01～D-05**：不在 F-01～F-12 内，报告与索引均不重复计数；F-08 分诊时若发现已由既有 P/Q 覆盖的表应标 `EQUIVALENT`。
- **F-03 / F-05 / F-06 与 F-08**：F-08 清单 36 张表中，已有 **15 张**（1+7+7）分别由 F-03（1 张 `assault_shop_items`）、F-05（7 张未消费 `rescue_*`）、F-06（7 张 `nation_*`）认领，F-08 只需登记 `ADOPT→对应单` 并对其余 **21 张**表执行逐表分诊，避免重复开单。

---

## 三、通用实施约定（每份任务单均适用）

1. **分支 / worktree**：每单独立分支 `feat/parity-fXX-<slug>` 与独立 worktree，不混改其他 F 单；`main` 合入前 rebase 到最新基线。
2. **迁移号**：开工前按最新 `apps/server/drizzle`（SQLite，当前至 `0029_wave_6c_guild_city.sql`）与 `apps/server/drizzle-pg`（PG，当前至 `0027_wave_6c_guild_city.sql`）顺延取号（各单正文中的 `00XX` 均为占位，禁止并行分支硬编码同一号段），两栈保持一一对应语义。
3. **原版检索纪律**：查表/统计/过滤只用 `origin_query.py`（`sem` 优先；`table --rows/--where/--fields/--rows/--id/--group-by/--diff`），禁止自写 Python/PowerShell 直读 `js-origin/extracted`、`tables.sqlite`、`source`；禁止 `Read origin_query.py` 源码；禁整读 `PremiumUI.cs` 等大文件。
4. **反锚定**：测试期望值写死原版表字面值 / 协议字段 / 原版行号注释；禁止用被测实现 helper 反算期望；新增行数、权重、排名、倍率类测试使用注入 RNG / 固定时钟。
5. **门禁**：三包（`packages/shared`、`apps/server`、`apps/client`）逐包串行 `typecheck` + `vitest run --maxWorkers=10` 全绿；改 Python 提取脚本时加 `python -m py_compile` 并验证二次生成字节级幂等。
6. **未证实边界**：每单均单列「待拍板 / 未证实边界」；涉及服务端权威结算（概率、扣费顺序、排名）不得把客户端预检当服务端规则，需产品/抓包确认后才能上线对应分支。

---

## 四、建议推进顺序

1. **第一批（P0，按依赖从低到高）**：F-02（账号一次性 2/4/7 天三批限时任务，仅补进度与领奖路由，最小）→ F-04（珍宝阁单功能）→ F-03（强袭商店，按单期 `idassault_shop` 过滤并隔离累计/可消费积分）→ F-01（体量最大，建议拆 **F-01a 数据/Schema/公式** + **F-01b 战斗/宝箱/BOSS/快速通关服务与 UI + `activityId 14` 埋点迁移** 两 PR）。
2. **第二批（P1）**：F-05（驰援 7 表 7 协议）→ F-06（国战 3 子任务，先 4.1 奖励表再抽卡/幻影）。
3. **第三批（P2，决策先行）**：F-07/F-09/F-10/F-11 先产品拍板（默认建议清理/归档）；F-12 按需求决定是否做；F-08 在 F-03/F-05/F-06 合入后做收口分诊与清理。