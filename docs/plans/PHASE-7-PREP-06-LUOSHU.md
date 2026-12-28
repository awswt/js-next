# 阶段 7 前置调研 · 06 洛书（阵核拼图）

- **用途**：BACKLOG 06 的调研结论与阶段 7 开工输入；**阶段 6 不做**（见 `WAVE-6-PRODUCT-DECISIONS.md` D5）。
- **调研日期**：2026-12-27（基线 `main` `f4847a7`，原版真源 `js-origin`）
- **结论**：**原版无配置表与协议真源，数值与规则必须自研**；阶段 7 立项时按本文件设计配置表与接口即可开工。

---

## 一、原版证据（实测）

1. **配置表**：551 张 device 表与 apk 表中**均无** `formation_core*` 文件（`extracted/tables/` 下按文件名与内容检索 `formation_core` 均 0 命中）；`tables.sqlite` 仅 8 张元数据表，无该组表。与「阵核」相关的表只有既有阵型表：`formation_templates`（8 行，天覆阵等 8 阵：`location1..8, icon, name, speciality, addition…`）、`newbie_formations`（16 行）、`rune_scores`（10 行，`rank, score`）。
2. **协议**：`source/` 中**没有** `CS*/SC*FormationCore*` 协议类（按 `FormationCore` 检索 0 个文件）；`MainUI.cs`、`RootUI.cs`、`EarthPavilionFormationUI.cs` 出现「洛书」字样，但无独立玩法协议。
3. **运行时 db 结构（仅 5 个，客户端只读镜像，无数据来源）**：

   | 结构（`source/dbdata/game/net/data/StoC/`） | 字段 |
   |---|---|
   | `db_formation_core_initialization` | `idpiece_type, initial_param` |
   | `db_formation_core_piece_info` | `id, pieceid, node_posx, node_posy` |
   | `db_formation_core_piece_template` | `id, piece_type, attribute(string), rank` |
   | `db_formation_core_upgrade` | `idlevel, piece_type, param, active_limit_break` |
   | `db_formation_core_upgrade_resource` | `id, level, need_treasure, param0, param1` |

   同名的 `source/dbdata/Database/_formation_core_*.cs` 为其服务端序列化镜像，字段一致。

**判读**：原版把阵核拼图的**棋子模板、初始参数、升级曲线、升级消耗**都放在服务端运行时数据里（无客户端表），所以只能从字段名反推规则骨架，**具体数值（棋子属性、升级消耗、突破上限）没有原版真源**。

## 二、js-next 现状（实测）

| 位置 | 现状 |
|---|---|
| `apps/server/src/services/formations.ts`、`db/phase5-repos.ts`、`db/schema.sqlite.ts` L135 | 仅有 `luoshuLevel`（`luoshu_level`，默认 0）预留字段，随阵容持久化 |
| `packages/shared/src/schemas/formations.schema.ts` L162–176 | `FormationOptionsResponseSchema` 返回 `luoshuLevel` 与 `luoshu: { level, reserved: true, note }`，明确标注「预留」 |
| `apps/server/src/routes/hero.ts` L4 | `GET /api/v1/formation/options` 注释「8 阵 + 解锁状态 + 新手固定阵只读投影 + 洛书预留」 |
| `apps/server/src/__tests__/wp4-formations.test.ts` | 断言 `luoshuLevel === 0`、`luoshu.reserved === true` |
| `packages/shared/src/formulas/wp12-content.ts` L196、`wp7-economy.ts` L137 | 货币 93 命名为 `formation_set`「洛书」（仅命名，无阵核逻辑） |

**结论**：无任何阵核拼图实现，只有预留字段与命名，阶段 7 是干净起点。

## 三、阶段 7 开工输入（建议设计，全部自研并进配置表）

> 以下为**建议默认**，阶段 7 立项时可直接采用；如产品另有想法以产品为准。

1. **配置表** `data/tables/seed/wave7-formation-core.json`（数值标注「自研，非原版」）：
   - `pieces`：棋子模板（对应 `piece_template` 语义）`{ id, pieceType, rank, attribute, shape[] }`，`shape` 为相对坐标数组（拼图块形状）。
   - `initialization`：各 `pieceType` 初始参数 `{ pieceType, initialParam }`。
   - `upgrades`：`{ level, pieceType, param, activeLimitBreak }`。
   - `upgradeResources`：`{ level, needTreasure, param0, param1 }`（对应 `upgrade_resource` 语义）。
   - `board`：棋盘尺寸、可放置节点坐标、节点与阵型位置（`location1..8`）的映射。
2. **数据库**（阶段 7 迁移号在 6C 之后续号，SQLite `0030+` / PG `0028+`）：
   - `player_formation_core_pieces`（`player_id, piece_uid, piece_id, node_x, node_y, rotated`）
   - `player_formation_core_state`（`player_id, level, active_limit_break, updated_at`）
   - 复用现有 `formations.luoshu_level` 作为总等级，不新开等级字段。
3. **服务端** `routes/wave7-formation-core.ts`：`GET /formation/core/state`（棋盘 + 已放置棋子 + 可升级项）、`POST /formation/core/place`（放置/旋转/移动，校验节点占用与形状越界）、`POST /formation/core/remove`、`POST /formation/core/upgrade`（扣 `need_treasure` 等资源、写账本、升 `luoshu_level`）、`POST /formation/core/limit-break`（`active_limit_break` 门槛）。
4. **属性结算**：棋子 `attribute` 与 `rank` 产出加成并入既有 `FormationEffects` 汇总（`formations.ts`），战斗引擎读取同一结果，保证 PvE/PvP/切磋一致。
5. **前端**：阵容面板「洛书」页签（棋盘拼图拖拽/旋转、棋子列表、升级与突破），把 `luoshu.reserved` 从 `true` 改为实际状态，并更新 `wp4-formations.test.ts` 的预留断言。
6. **验收标准**：拼图放置/旋转/越界/占用校验；升级扣费与账本；突破门槛；属性加成进入战报；同输入 + 同 Seed 战斗结果一致；既有 `GET /api/v1/formation/options` 契约保持向后兼容（`luoshu.reserved` 变更需同步 schema 与前端）。

## 四、待确认（阶段 7 立项时）

- 棋子形状与棋盘尺寸（原版无表，需自研）。
- `need_treasure` 对应的货币（原版字段只给 treasure 类型与参数，需映射到 js-next 货币表）。
- 是否复用货币 93 `formation_set`「洛书」作为升级材料。

## 五、复核命令

```powershell
$py = 'E:\google\workspace\js\.venv\Scripts\python.exe'
# 1) 原版无 formation_core 配置表
Get-ChildItem 'E:\google\workspace\js\js-origin\extracted\tables' -Recurse -Filter 'formation_core*' | Measure-Object | Select-Object Count
# 2) 原版无 FormationCore 协议类，仅有 5 个 db 结构
Get-ChildItem 'E:\google\workspace\js\js-origin\source' -Recurse -Filter '*formation_core*.cs' | Select-Object -ExpandProperty FullName
# 3) js-next 仅预留字段
Select-String -Path 'apps/server/src/services/formations.ts','packages/shared/src/schemas/formations.schema.ts' -Pattern 'luoshu|洛书' | Select-Object -First 10
```
