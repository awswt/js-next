# PARITY-F10 · 节日活动关卡与 `campaign_festivals`（77 行，2014–2026）时间窗落地/归档任务单（P2）

- **来源**：`audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md` §F-10（P2）
- **基线**：`js-next` `main` HEAD `4287106`（已含 `feat/backlog-v2-parity-closure`）
- **建议分支**：`feat/parity-f10-festival-windows`（或并入 Q-04 幻境排期评估）
- **原版查证真源**：`js-origin`（`origin_query.py table campaign_festivals --rows`、`table campaigns --where idcampaign_type=1`、`code 'm_fests'`、`sem ui FairySelectUI`）
- **预估改动面**：产品决策前仅文档评估；若做：抽取脚本 + 共享日期窗口公式 + 幻境/活动入口过滤 + 对应 Q-04 联动
- **产品拍板（2026-12-31）**：选 **A** —— `campaign_festivals`（77 行）与 type 1 的 9 部节日关卡归档为「历史/周期性节日运营内容，不接入」，P2 不接入、不补实现；Q-04 维持现状（幻境框架 + 橙将幻境 9 部），外传幻境 37 部 / 节日幻境 63 部 / 活动幻境 1 部 3 个剩余页签暂不排期。年份口径（固定历史年 vs 月日循环）与时区（UTC+8 vs UTC）问题随之关闭；跨年窗口 `738` 若未来启用仍按标准区间修复、不复刻原版 Bug。详见 [`PARITY-P2-PRODUCT-DECISIONS.md`](./PARITY-P2-PRODUCT-DECISIONS.md) D-F10。

---

## 一、原版真源（observed）

### 1.1 表 `campaign_festivals`

- 行数：device **77** / apk **46**（两版不同，以 device 为准）。
- 字段：`id(uint 主键) / idcampaign(uint) / start_year(uint) / start_month(uint) / start_day(uint) / end_year(uint) / end_month(uint) / end_day(uint)`；`post_load` 后并入 `campaign.m_fests`（`Global.Remove("campaign_festival")`）。
- 按 `idcampaign` 所属 `campaigns.idcampaign_type` 统计：**type 1（支线/节日活动关卡）9 部、type 14（节日幻境）63 部、type 22（活动幻境）1 部、type 0（主线）4 部**。
- 时间窗跨度 **2014–2026**（示例）：
  - `261 蛇年大吉红包拿来`：2014-01-28 ~ 2014-08-31
  - `306 端午品粽大会`：2014-06-08 ~ 2014-08-31
  - `368 周年勇闯开发组`：2014-09-25 ~ 2014-10-31
  - `656 马年马上有钱`：2014-01-29 ~ 2014-02-28；`657` 2014-01-31~02-28；`658 马年马上牛X`：2014-02-02~02-28
  - `722 中秋幻境`：2014-09-08 ~ 2014-10-08
  - `779 驰援`：2014-06-08 ~ 2014-08-31
  - `784 兑泽寺`：2016-06-08 ~ 2016-08-31
  - `738 圣诞节少女明月好辛苦！`：2014-12-25 ~ 2014-01-25（**跨年窗口**：end_month < start_month）
  - 近年窗口持续存在：`915`（2025-10-07~11-07）、`918`（2026-02-17~03-17）、`923`（2026-10-01~11-01）等 → 说明这是**每年循环的节日活动排期表**，不是一次性过期数据。
- 旧客户端唯一直接消费点：`FairySelectUI.cs:65` 与 `:465` 遍历 `c.m_fests`（通过 `origin_query.py code 'm_fests'` 确认全仓仅 2 处），用于 4 页签幻境（12/13/14/22 类）的开放窗口判断；`type 1` 节日活动关卡的入口/开放判定在客户端源码中未见直接 `m_fests` 消费（可能由服务端下发或旧入口已下线，`inferred`）。

### 1.2 相关 type 1 战役（14 部，其中 9 部带节日窗）

`campaigns --where idcampaign_type=1` 全量：
- 测试类：`4 test测试战役(37)`、`6 test外传(4)`、`230 test(5)`、`246 NPC出战(1)`、`269 音效测试(14)`（5 部，不属运营内容）
- 节日/活动类：`261 蛇年大吉红包拿来(5)`、`306 端午品粽大会(5)`、`368 周年勇闯开发组(4)`、`656 马年马上有钱(3)`、`657 马年马上有石(3)`、`658 马年马上牛X(3)`、`722 中秋幻境(6)`、`779 驰援(12)`、`784 兑泽寺(42)`（9 部，均出现在 `campaign_festivals`）
- 说明：`784 兑泽寺` 与 wp11 的 `lakeTemple`（兑泽寺）名称重合但 id 体系不同；开工前需核对是否已有等价玩法（`wp11-pve.ts` lakeTemple 使用 `campaigns` 里的哪个 campaign id）。

### 1.3 当前 js-next 现状（observed）

- `data/tables/seed/wp11-pve.json` 的 `tables.campaign_festivals` 携带 77 行（`build-wp11-pve.py:58` 列入提取），运行时 0 引用（`git grep campaign_festivals` 仅 build 脚本）。
- type 14 节日幻境（63 部）与 type 22 活动幻境（1 部）已在 `docs/REMAINING-PARITY-AND-BACKLOG-v2.md` 的 **Q-04** 中列为「后续扩展（需单独评估，因与历史节日活动时间强绑定）」；本单不重复。
- type 1 的 9 部节日活动关卡**不在 Q-04 范围**，且当前 `js-next` 没有任何使用 `campaign_festivals` 的日期窗口逻辑。
- 其余 `campaign_copys`/`campaign_signs` 等仅 seed 携带的辅助表见 F-08 / F-01。

---

## 二、待产品拍板（决策 D-F10，已拍板选 A）

1. **是否复刻节日活动体系**（每年循环的节日活动关卡 + 节日幻境 + 活动幻境）？
   - **方案 A（推荐若 Q-04 只做 9 部橙将幻境）**：将 type 1 9 部节日关卡与 `campaign_festivals` 归档为「历史/周期性节日运营内容，不接入」，seed 中清理或保留只读并在文档标注；
   - **方案 B（与 Q-04 合并做完整幻境/节日运营）**：在 Q-04 的幻境框架里把 `campaign_festivals` 作为时间窗配置接入（4 页签公共过滤），并评估 type 1 节日活动关卡是否也进入幻境/活动列表（需产品提供每年排期与复刻规则、奖励是否沿用旧表）。
2. **日期口径**：`start_year..end_day` 是固定历史年份（2014–2026）还是按「月日循环每年复用」？原表把年份写死到 2026，若 2027 年继续运营需产品补排期或以「月/日循环」解释（`inferred`，必须产品确认，禁止擅自循环）。
3. **跨时区**：原版按本地时间（`TimeUtil.Now`），`js-next` 服务端以 UTC 日切为主——窗口边界按 UTC+8（用户本地）还是 UTC 需明确。

---

## 三、落地方案（若选方案 B）

### 3.1 数据与公式

- 提取：在 `scripts/extract/build-wp11-pve.py` 已有 `campaign_festivals` 基础上，补充提取 `campaigns` 中 type 1 的 9 部关卡 + 40 余部节日幻境（与 Q-04 共用提取脚本，输出到 `data/tables/seed/wp11-pve.json` 或新 `fairy-festivals.json`）。
- 共享公式 `packages/shared/src/formulas/campaign-festivals.ts`：
  - `isFestivalCampaignOpen(row, nowMs, tzOffsetMinutes)`：已核对原版 `FairySelectUI.cs:460-490`（`checkFestival`），原版严格校验 `start_year <= year <= end_year`，且其跨年分支（`start_month > end_month`，如 `738` 2014-12-25～2014-01-25）存在把起止年写死同年及 `b <= end_month && b2 <= end_day` 的日期比较 Bug；**若选方案 B 须修复为标准跨年日期区间判断（禁止照搬原版 Bug）**；
  - `filterOpenCampaigns(rows, campaigns, nowMs)`：返回当日在窗的 campaignId 集合。
- 注意：`campaign_festivals` 的字段是 `uint` 月份/日期，不做 ZigZag 二次解码（已解码真值）。

### 3.2 服务端 / 前端

- 若仅服务幻境：在 Q-04 的 `FairySelect` 状态接口中按 `filterOpenCampaigns` 过滤 4 页签列表，并在响应返回 `openFrom/openTo` 供 UI 显示倒计时；
- 若含 type 1 节日关卡：新增活动列表响应字段（如在 `getWp11PveState` 或新 `/events/festival-campaigns` 接口）返回当日在窗关卡与入口；关卡战斗复用现有 `campaign`/`simulateBattle` 链路（需核对 `campaign_troops` 阵容与奖励表）。
- 前端：在幻境/活动入口展示开放中活动与倒计时；过期活动置灰不显示。

### 3.3 测试

- 公式单测（若走方案 B）：
  - `261` 在 2014-01-28 00:00（本地）开、2014-08-31 23:59:59 仍在窗、2014-09-01 00:00 关；
  - 跨年窗口 `738` 按修复后的标准区间断言：2014-12-25 00:00 至 2015-01-25 23:59:59 为 open，2014-12-24 23:59:59 与 2015-01-26 00:00 为 closed（时区按拍板结果）；原版 2014-01-25 提前误开属已知 Bug，不复刻；
  - 2026 年窗口（如 `923` 2026-10-01~11-01）在 2026-10-15 为 open、2026-11-02 为 closed；
  - 时区偏移测试。
- 若方案 A：仅更新文档/清理 seed 记录（如需清理则重生成 seed 并同步 `wp11-pve` schema 测试）。

---

## 四、验收与门禁

- 方案 A：文档登记 +（可选）seed 清理后的 schema 测试全绿。
- 方案 B：三包串行 `typecheck` + `vitest run`；窗口公式字面值断言与 `Read FairySelectUI.cs` 行号注释；不得在未核对原版比较逻辑前自造「按月日循环」口径。

---

## 五、待拍板汇总（2026-12-31 已拍板选 A，年份口径与时区两项关闭）

| 决策点 | 选项 | 建议 |
| --- | --- | --- |
| 是否复刻节日活动关卡 / 节日幻境 | A 归档 / B 并入 Q-04 | 若 Q-04 仅做橙将幻境 → A；若做完整 4 页签 → B |
| 年份是否循环 | 固定历史年 / 月日循环 | 需产品明确（原表硬编码至 2026） |
| 时区 | UTC / 本地 UTC+8 | 与原版本地时间一致需产品确认 |
