# PARITY-F08c：玩法奖励说明预览表（`bonuslists`）

> 状态：待排期（由 F-08 分诊产出，不在 P2 内实现）
> 优先级：低（纯 UI 展示/预览文案）
> 关联总单：[F08-WP13-UNUSED-TABLES-TRIAGE.md](./F08-WP13-UNUSED-TABLES-TRIAGE.md)

## 一、证据与现状

- 原版表：`bonuslists`（`device=apk=77`，主键 `id`），按 `type` 分为 5 组展示文案（`column1` 档位/名次、`column2` 含 `#c=`/`#sx=` 的奖励说明、`lineid` 排序）：
  - `type=1`（10 行）：大乱斗总胜场奖励（如“总胜25场 → 黑龙珠X3”）；
  - `type=2`（20 行）：大乱斗连胜奖励（如“连胜25场 → 黑龙珠X5”）；
  - `type=3`（14 行）：竞技场排名奖励（如“第1名 → 黑龙珠X3 1500声望 15万钱币”）；
  - `type=4`（19 行）：运粮/护送排名奖励（如“第1名 → 黑龙珠X10”）；
  - `type=5`（14 行）：积分赛排名奖励（如“第1名 → 黑龙珠X3 钱币15万 声望1500”）。
- 原版调用点（`origin_query.py` 核实，共 5 处取表）：
  - `source/Assembly-CSharp/BonusListUI.cs:194`（`makelist_brawl`，type 1/2）；
  - `source/Assembly-CSharp/BonusListUI.cs:224`（`makelist_arena`，type 3）；
  - `source/Assembly-CSharp/BonusListUI.cs:249`（`makelist_convoy`，type 4）；
  - `source/Assembly-CSharp/BonusListUI.cs:273`（`makelist_pointrace`，type 5）；
  - `source/Assembly-CSharp/PointracePhoneLeftUI.cs:113`（type 5）。
- 新版现状：`apps/client/src` 中 0 命中 `bonuslists`。

## 二、落地范围（建议）

1. **优先评估动态渲染而非死抄文案**：若对应玩法的数值已由 `brawl_win_bonuss`、`brawl_streak_bonuss`、`arena_bonuss`、`pointrace_bonuss` 等真表驱动，建议直接由真表生成奖励预览表，避免与 `brawl_win_spiritbonuss` 等尚未确认经济口径的龙珠文案冲突（以免误导玩家）。
2. 若需复用 `bonuslists` 的档位文案，需先清洗旧版 `#c=...` 与 `#sx=...` 富文本控制符，并核对当前服务端实际发奖一致。
3. 在大乱斗 / 竞技场 / 运粮 / 积分赛面板中接入统一的“奖励说明”弹窗或折叠区。

## 三、验收标准

- 四个玩法面板展示的奖励预览与当前服务端实际发放严格一致（不得出现展示黑龙珠但未发放的误导文案）；
- 无旧版 `#c=` / `#sx=` 控制符泄漏；
- 相关 `typecheck` + 单测全绿。
