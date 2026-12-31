# PARITY-F12 · 答题结算奖励（`quiz_bonuss` 5 行 / 三选一宝箱 / VIP3 全领）落地任务单（P2）

- **来源**：`audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` §F-12（P2）
- **基线**：`js-next` `main` HEAD `4287106`（已含 `feat/backlog-v2-parity-closure`）
- **建议分支**：`feat/parity-f12-quiz-bonus`（独立 worktree；`apps/server/src/routes/p7-quiz.ts` + quiz 服务/状态 + 客户端答题结算 UI）
- **原版查证真源**：`js-origin`（`origin_query.py table quiz_bonuss --rows`、`proto 0x153`、`code 'cs_getbonus'`、`Read QuizUI.cs:1300-1434`）
- **预估改动面**：quiz seed（激活 `quiz_bonuss` 5 行）、双栈迁移（答题结算/领奖记录）、quiz 服务与路由、前端答题结算弹窗、测试
- **产品拍板（2026-12-31）**：选 **S1 最小落地** —— 本地分数映射名次（1..1000）+ 按 `quiz_bonuss` 档位发奖，不做完整排行榜（不选 S2）。S1 细节已于同日第二轮拍板：① 正确率映射档位（满分 100% → 1~3 档、70%~99% → 4~10 档、其余 0~69% → 11~1000 档，同档取档位下限 1/4/11）；② VIP≥3 全领 = 三箱全开 = 该档奖励 ×3（如 1~3 档：钱币 150,000 + 声望 60）；③ 三箱同奖，`pick`（0/1/2）仅记录审计；④ 保留每题 `rewardCopper`/`rewardSpirit`，答题结束叠加档位奖，同一轮结算奖幂等不可重复领。详见 [`PARITY-P2-PRODUCT-DECISIONS.md`](./PARITY-P2-PRODUCT-DECISIONS.md) D-F12。

---

## 一、原版真源（observed）

### 1.1 表 `quiz_bonuss`（device=apk=5 行，主键 `id`，运行时键 `quiz_bonus`）

| id | idtreasure_type | rank_min | rank_max | param1 | 含义（treasure_types） |
| ---: | ---: | ---: | ---: | ---: | --- |
| 1 | 4 | 1 | 3 | 50000 | 钱币 50,000 |
| 2 | 18 | 1 | 3 | 20 | 声望 20 |
| 3 | 4 | 4 | 10 | 20000 | 钱币 20,000 |
| 4 | 18 | 4 | 10 | 10 | 声望 10 |
| 5 | 4 | 11 | 1000 | 5000 | 钱币 5,000 |

- 名次分档：`score_rank` 1~3 档（id1+id2）、4~10 档（id3+id4）、11~1000 档（id5）；`param0` 未配置（0）；`idtreasure_type` 4=钱币、18=声望。

### 1.2 旧客户端流程（`Assembly-CSharp-firstpass/QuizUI.cs`）

- 答题结束进入结算页：按 `myquiz.score_rank` 显示 **3 个同档宝箱**（`rchest[score_rank]`，`:721-768, 1301-1322`）；
- 普通玩家（`VIPLEVEL < 3`）：点击「选一个」→ 进入开箱动画（`chest_anim_phase`）→ `cs_getbonus(getall: false)`（`:1316-1321, 1378-1394, 1398-1403`）；
- VIP≥3（`Global.character_.VIPLEVEL >= 3`，`:1302`）：额外显示「全部领取」按钮（`b_all`，tooltip key `quiz_takealltip`）→ 先 `GetConsumeUI().setConsume(50, 31, GetAllOK)`（已核对 `ConsumeUI.cs:89-121` 与 `consume_tips#31`：`name="quiz_getall", message="答题领取全部宝箱"`，扣除货币实锤为 **50 金币 `gold`**，`31` 仅为确认弹窗提示 ID），确认后 `cs_getbonus(getall: true)`（`:1310-1314, 1324-1334`）；
- 协议 `CSQuizBonusRate_0x153`（端口 **339 = 0x153**，`:1398-1403`）：
  - 请求字段 `rate: uint`：`1` = 全部领取（getall），`0` = 单次领取；
  - 回包 `SCQuizBonusRate_0x153{ state: bool, bonus: List<Treasure>, cost: uint, pick: uint }`（`:1405-1434`）：
    - `state == false` 直接返回（失败，不做任何变更）；
    - `state == true`：展示 `bonus` 奖励；`cost != 0` 时客户端扣 `gold`（`:1424-1427` `Global.character_.addParam("gold", 0, -cost)`）；`myquiz.bonus_pick = pick`；置 `myquiz.bonus = false` 结算完成。
- 未证实边界（`inferred`）：
  - `score_rank` 的计算口径（按日/周排行榜？同分排序？参与门槛/名次保底？）由服务端下发，旧客户端只见结果值（`QuizUI.cs` 多处 `myquiz.score_rank` 0..3 档 UI 分支）；需在 `js-next` 自定并产品确认；
  - 全领是否给 3 倍/全档奖励（推断为 `bonus` 由服务端计算，`rate=1` 触发额外扣 50 金币 `gold`）；
  - 单次领取后另外两个宝箱是否可继续领取（回包后 `myquiz.bonus=false`，推断一次结算仅领一次；`rate` 字段名在旧版可能兼作“双倍/加成”但客户端仅传 0/1，以 `:1401` 为 observed）。

### 1.3 当前 js-next 现状（observed）

- 服务端 `apps/server/src/routes/p7-quiz.ts`（约 197 行）仅有：
  - `GET /p7/quiz/questions`、`POST /p7/quiz/answer`（每题固定 `rewardCopper` / `rewardSpirit`，`:180-208`）；
  - 无排行/名次（`score_rank`）、无 `quiz_bonuss`、无三选一宝箱、无 `getall/rate` 接口、无 VIP 全领；
- `data/tables/seed/p7-quiz.json` 为 500 题数组（`quiz_bonuss` 表未进入任何 seed 或运行时）。

---

## 二、落地方案

### 2.1 数据与共享公式

- 将 `quiz_bonuss` 5 行加入 quiz seed（如新增 `data/tables/seed/quiz-bonus.json` 或在 `build-*` 抽取脚本加入 5 行；保留字面字段 `id/idtreasure_type/rank_min/rank_max/param1`）。
- 共享公式 `packages/shared/src/formulas/p7-quiz-bonus.ts`：
  - `resolveQuizBonusTier(rows, scoreRank)`: 找到 `rank_min <= scoreRank <= rank_max` 的档位，返回该档全部条目（1~3 → `[{4,50000},{18,20}]`；4~10 → `[{4,20000},{18,10}]`；11~1000 → `[{4,5000}]`；超出 1..1000 返回空/兜底）；
  - `QUIZ_TAKE_ALL_COST = 50`（扣除货币已实锤为 `gold` 金币，对应 `ConsumeUI.cs:89-121` + `consume_tips#31`）；
  - `QUIZ_TAKE_ALL_MIN_VIP = 3`。

### 2.2 服务端状态与接口

- 建模选择题（二选一，需产品确认）：

  **方案 S1（最小落地：保留现有每题奖励 + 增加结算档位奖）**
  - 在现有 `/p7/quiz/answer` 基础上记录本轮答题（题目数、正确数/分数），结束时计算 `score_rank`（按正确率/分数映射 1..1000 名次，具体规则产品确认并注释）；
  - 双栈迁移 `p9_quiz_session`（`player_id`, `round_id`, `correct_count`, `score_rank`, `bonus_state` 待领/已领, `picked`, `claimed_at`）或复用现有 quiz 进度表扩列；
  - `GET /p7/quiz/state`：返回当前轮次、`scoreRank`、`tier`（`bonus: Treasure[]`）、`bonusPending`、`bonusPick`、`vipLevel`、`canTakeAll`（VIP≥3）、`takeAllCost`（50）；
  - `POST /p7/quiz/bonus` `{ rate: 0 | 1, pick?: 0|1|2 }`：
    - `rate === 0`：校验 `bonusPending`，选 1 个宝箱（`pick` 仅作记录），发放该档 `quiz_bonuss` 全部条目（或按产品确认的单箱奖励），置 `bonusPick`、`bonusPending=false`；重复请求幂等返回已领；
    - `rate === 1`（全领）：校验 VIP≥3 且有 pending，按 `QUIZ_TAKE_ALL_COST` 对应钱包扣 50（不足返回错误码，不扣不发），发全领奖励（具体数额/是否 3 倍按产品确认），置已领；写钱包流水。
  - 若不做名次排行：`score_rank` 可按本轮分数区间映射（例如满分 1~3 档、70%~99% 4~10 档、其余 11~1000），**规则必须产品拍板**。

  **方案 S2（完整复刻原版排行榜）**
  - 新增答题排行榜（日榜/周榜），按答题正确数/用时排序生成 `score_rank`，在答题结算时生成待领宝箱；需要额外排行表、定时结算任务、防刷校验，工作量大（预估 2~3 倍），若产品无明确排行榜需求不推荐。

- 错误码：`QUIZ_BONUS_NOT_PENDING`、`QUIZ_BONUS_VIP_REQUIRED`、`QUIZ_BONUS_COST_NOT_ENOUGH`、`QUIZ_BONUS_ALREADY_CLAIMED`（注：正常重复领奖按幂等返回 HTTP 200 `{ alreadyClaimed: true }`；`QUIZ_BONUS_ALREADY_CLAIMED` 仅作极端账本键冲突回滚安全兜底）。
- 审计修复补充口径（2026-12-31）：`GET /p7/quiz/questions` 改为 100% 纯只读（不建轮次，排除当日已答题）；正式结算轮次须经 `POST /p7/quiz/round` 显式开局，服务端锁定每轮 10 题且每日最多 1 轮正式结算（`in_progress` 换题复用原 `roundId` 不重置进度，待领 `pending` 跨日仍可见且禁重抽）。

### 2.3 前端

- 答题结算页（现有 quiz 结算 UI）新增：按 `score_rank` 显示档位与 3 个宝箱、单次领取按钮、`VIP≥3` 时的「全部领取（消耗 50）」按钮与 tooltip `quiz_takealltip`；调用 `/p7/quiz/bonus` 后展示实际 `bonus` 列表；失败提示对应错误码。

### 2.4 测试（字面断言）

- 共享公式单测（字面 5 行）：
  - `resolveQuizBonusTier(1)` 或 `3` → `[{idtreasure_type:4,param1:50000},{18,20}]`；`4` / `10` → `[{4,20000},{18,10}]`；`11` / `1000` → `[{4,5000}]`；`0`/`1001` → 空；
- 服务端 e2e：
  - `POST /p7/quiz/bonus {rate:0}` 在 pending 态发奖一次，重复请求返回已领不发第二次；
  - `rate:1` VIP<3 被拒；VIP≥3 扣 50 后发奖；余额不足不扣不发；
  - 非 pending 态请求被拒；
  - 发奖写入钱包流水，SQLite + PG 双栈。
- 前端：结算弹窗三档宝箱文案、VIP 按钮显隐测试。

---

## 三、验收与门禁

- 三包串行 `typecheck` + `vitest run`（`--maxWorkers=16`）；测试期望写死上表 5 行字面值，禁止从被测 helper 反算期望。
- 若选方案 S2 排行榜，另加排行定时任务单测与防重入测试。

---

## 四、拍板结论（2026-12-31）

| 决策点 | 拍板结论 |
| --- | --- |
| `score_rank` 来源与阈值 | 不做排行榜；按本轮正确率映射档位：满分 100% → 1~3 档、70%~99% → 4~10 档、其余 0~69% → 11~1000 档；同档内固定取档位下限（1 / 4 / 11），同档名次不影响奖励。 |
| `setConsume(50, 31)` 的货币 | 已核实（`ConsumeUI.cs:89-121` + `consume_tips#31`）为 **50 金币 `gold`**；统一扣 `gold` 并写元宝消费账本。 |
| 全领奖励内容 | `rate=1` 全领 = 三箱全开 = 该档奖励 ×3（如 1~3 档：钱币 150,000 + 声望 60）。 |
| 单次领取选箱差异 | 三箱奖励相同；`pick`（0/1/2）仅记录审计，不影响奖励。 |
| 每题基础奖励是否保留 | 保留现有每题 `rewardCopper` / `rewardSpirit`，答题结束时再叠加发放档位奖；同一轮结算奖幂等，不可重复领。 |
