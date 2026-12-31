# PARITY-F07 · 八卦双倍活动日配置（`bagua_activitys` 9 行）核对与处置任务单（P2）

- **来源**：`audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` §F-07（P2 · 复核降级）
- **基线**：`js-next` `main` HEAD `4287106`（已含 `feat/backlog-v2-parity-closure`）
- **建议分支**：`feat/parity-f07-bagua-activity`（或并入 wp11 清理 PR；不需独立 worktree，改动面小）
- **原版查证真源**：`js-origin`（`origin_query.py table bagua_activitys --all-fields/--rows --fields id,type,day`、`Read Global.cs:1162-1200`、`table ui_buttons` 等）
- **预估改动面**：`data/tables/seed/wp11-pve.json`（清理或启用）、`scripts/extract/build-wp11-pve.py`、`packages/shared/src/schemas/wp11-pve.schema.ts`、如启用则 `wp11-pve.ts` 结算处
- **产品拍板（2026-12-31）**：选 **A** —— 保持原版当前行为，清理未消费配置（`baguaActivities` 从提取脚本、schema、seed 与测试移除；不启用双倍日）。详见 [`PARITY-P2-PRODUCT-DECISIONS.md`](./PARITY-P2-PRODUCT-DECISIONS.md) D-F07。

---

## 一、事实核对（observed，与初版报告差异已勘误）

- 表 `bagua_activitys`（9 行，device 与 apk 一致）：字段 `id(uint主键) / type(uint) / day(int/Z)`；`--rows --fields id,type,day` 结果为 **9 行 `day` 全为 0**（`{"id":1,"type":1,"day":0}`…`{"id":9,"type":3,"day":0}`）。
- 原版逻辑 `Assembly-CSharp-firstpass/Global.cs:1162-1200` `bagua_activity(int _type, uint treasuretype)`：
  - 遍历 `getTemplates("bagua_activity")`，若 `type == _type`，按 `TimeUtil.WeekDay` 转 1=周一…7=周日，`if (num == bagua_activity.day) flag = true;`；
  - 返回 `(!flag || treasuretype == 36 || treasuretype == 0) ? 1 : 2`。
  - 因为原表 `day` 全为 0 且 `num` 取值 1~7 永不相等，**当前原版数据下该函数恒返回 1（没有任何双倍日生效）**。
- 调用点（仅供启用时参考）：`EightGraphicUI.cs:176,192,201`（八卦图 57/63/87 三类掉落双倍）、`EarthPavilionFormationUI.cs:1346`（地阁强化石掉落）、`SkyTowerLotteryUI.cs:595,640,670,710`（八卦塔抽奖）。
- `js-next` 现状：
  - `scripts/extract/build-wp11-pve.py:53, 940-946` 把 9 行写入 `data/tables/seed/wp11-pve.json` 的 `config.baguaActivities`；
  - `packages/shared/src/schemas/wp11-pve.schema.ts:290` 声明 `baguaActivities: z.array(z.object({ id: NonNegativeInt, type: NonNegativeInt }))`（**未包含 `day` 字段**）；
  - 运行时 0 读取（`apps/server/src`、`packages/shared/src/formulas`、`apps/client/src` 均无命中）。

**结论**：本条不是「原版有而新版缺」的功能缺失，而是「seed/schema 携带了原表未启用的配置且运行时无消费」的待决策项；优先级 P2。

---

## 二、处置选项（二选一，已拍板选 A）

### 选项 A（推荐默认）：保持原版当前行为，清理未消费配置

- 如果产品不复刻双倍日活动：
  1. `scripts/extract/build-wp11-pve.py`：从 `config.baguaActivities` 生成逻辑移除（`:940-946`），如仍要保留原始表可留在 `tables` 中但不进 `config`；
  2. `packages/shared/src/schemas/wp11-pve.schema.ts:290`：移除 `baguaActivities` 字段声明（或改为 `day` 可选的只读记录），同步 `scripts/extract` 与测试；
  3. 重新生成 `data/tables/seed/wp11-pve.json`（二次生成字节级幂等），更新 `packages/shared/src/schemas/wp11-pve.test.ts` 行数/字段断言；
  4. 文档标注「`bagua_activitys` 原表 `day=0`，原版实际无倍率，新版不启用」。
- 验收：
  - `wp11-pve.test.ts` 通过；`git diff` 仅包含上述字段清理；
  - 全仓 grep `baguaActivities` 0 命中（或仅原始表名注释）；
  - 所有 wp11 相关 e2e 测试通过（行为无变化——原本无消费）。

### 选项 B（若产品要开启双倍活动日）：完整复刻机制并补齐配置

1. 先补 `day` 值：在 `data/tables/seed/wp11-pve.json` 的 `baguaActivities` 中为每个 `type` 配置星期 `day`（1=周一…7=周日；需产品给出排期，如 type1 周一/周四、type2 周二/周五、type3 周三/周六等——**禁止自行编造**，必须由产品提供或按旧运营表补录）。
2. 共享公式 `packages/shared/src/formulas/wp11-pve.ts` 或新函数：
   - `wp11BaguaActivityMultiplier(activities, { weekday, treasureType })`：完全按 `Global.cs:1162-1200` 语义：若存在 `type`（1/2/3）匹配且 `day == weekday` 则 `treasureType === 36 || treasureType === 0 ? 1 : 2`，否则 1；`weekday` 1=周一…7=周日（注意与原版 `TimeUtil.WeekDay` 对齐，开工前核对时区：旧版按本地时间，`js-next` 服务端统一 UTC 需产品确认）。
   - 说明：`type` 1/2/3 对应的具体调用点需对照 `EightGraphicUI.cs` / `EarthPavilionFormationUI.cs` / `SkyTowerLotteryUI.cs` 三处：分别是八卦图（type 1）、地阁（type 2）、八卦塔抽奖（type 1?/type 2? 需核对传入的 `_type` 参数）——开工前 `Read` 这几个调用点原文，写进实现注释。
3. 服务端结算接入：`apps/server/src/services/wp11-pve.ts` 中八卦塔抽奖/地阁掉落（`baguaDropPercent` :469、`challengeWp11Stage` 奖励结算、抽奖逻辑 :748-780）以及八卦图（如已有对应模式）按倍率放大掉落数量/概率；需在实现前核对原版对应调用点乘的是「数量」还是「掉落概率/次数」。
4. 测试（选项 B）：
   - 纯函数单测：`day=1` 且 weekday=1、type 匹配 → 非 36/0 返回 2；`treasureType=36/0` 返回 1；weekday 不匹配返回 1；`day=0`（原表现状）恒返回 1；
   - e2e：注入固定时间（周一）→ 八卦塔抽奖 / 地阁掉落数量为基准 ×2；周二 → ×1；
   - 字面断言 `bagua_activitys` 原表 9 行 `type` 分布（1/2/3 各 3 行）与配置后的 `day` 值（附产品来源注释）。

---

## 三、风险与边界

- 原版 `Global.bagua_activity` 是纯客户端本地预判（用于 UI 显示双倍/实际掉落展示），**服务端真实倍率结算不可见**；选项 B 的「倍率作用对象（数量 vs 概率）」属 `inferred`，必须在 `Read` 调用点上下文与产品确认后落地，禁止凭猜测直接改经济产出。
- 选项 B 会改变已有八卦塔 / 地阁 / 八卦图经济产出，必须作为独立 PR 并附产出影响评估（每类掉落 ×2 的日常产出增量）。

---

## 四、实施步骤与门禁

1. 已拍板选 A（2026-12-31）：执行清理死配置，不再确认 A/B。
2. 若 A：改提取脚本 + schema + seed 重生成 + 测试；若 B：补配置值、公式、结算接入、测试。
3. 门禁：若改 Python 脚本执行 `python -m py_compile` 且两次生成字节级幂等；`packages/shared` / `apps/server` / `apps/client` 串行 `typecheck` + `vitest run`（`--maxWorkers=16`）。
