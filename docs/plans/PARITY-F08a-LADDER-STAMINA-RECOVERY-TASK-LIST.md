# PARITY-F08a：天梯体力每日五点恢复（`ladder_stamina_recovers`）

> 状态：待排期（由 F-08 分诊产出，不在 P2 内实现）
> 优先级：低～中（体验与日切节奏对齐，改动小）
> 关联总单：[F08-WP13-UNUSED-TABLES-TRIAGE.md](./F08-WP13-UNUSED-TABLES-TRIAGE.md)

## 一、证据与现状

- 原版表：`ladder_stamina_recovers`（`device=apk=12`，主键 `day`）：`day` 4..15 全部 `stamina_recover=15`（两列均为 `uint/T`，无 ZigZag，`wp13-guild-nation.json` 副本即真值）。
- 原版调用点（`origin_query.py` 核实）：
  - `source/Assembly-CSharp/LadderUI.cs:494`（`drawLadderMatch_phone`）；
  - `source/Assembly-CSharp/RootUI.cs:2344`（`sc_player_refresh_fiveclock_0x24`，每日五点刷新恢复体力）；
  - 关联协议：`SCCrossLadderRefreshFive_0x751`（端口 1873，`LadderUI.cs:879`、`RootUI.cs:176`）。
- 新版现状：
  - `packages/shared/src/formulas/wp13-guild-nation.ts:557` 已导出 `ladderStaminaRecovery(day, rows)`，但**全仓 0 调用**；
  - `apps/server/src/services/wp13-guild-nation.ts:3016`（`buildLadderStateTx`）、`:3078`（`getLadderState`）、`:3092`（`playLadderMatch`）尚未接入按日恢复体力。

## 二、落地范围（建议）

1. 在 `buildLadderStateTx` / `getLadderState` 中读取 `rowsOf(catalog, 'ladder_stamina_recovers')`，按跨服天梯当前赛季第 `day` 天调用 `ladderStaminaRecovery(day, rows)` 计算每日五点应恢复体力（确认体力上限与溢出截断口径，以及 `day < 4` / `day > 15` 边界值）。
2. 将体力恢复量与已恢复时间戳持久化（沿用天梯赛季状态表或五点日切逻辑，保证幂等，同一天不重复加体力）。
3. 补齐服务端单元测试与客户端天梯面板“每日 05:00 恢复 X 体力”提示（如有必要）。

## 三、待确认项

- `day 1..3` 与 `day > 15` 时原版服务端返回值（0 还是沿用 15）。
- 新版天梯当前是否已存在独立 stamina 资源字段，或与 `matches_today` 额度合并表达。

## 四、验收标准

- 跨日五点刷新后天梯体力严格按表值（day 4..15 为 15）幂等恢复一次；
- `ladderStaminaRecovery` 具有真实服务端调用点与回归单测；
- `@js/shared` 与 `@js/server` `typecheck` + 相关 `vitest` 全绿。
