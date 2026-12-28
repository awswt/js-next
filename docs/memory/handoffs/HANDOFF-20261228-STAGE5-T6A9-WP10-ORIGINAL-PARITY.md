# Handoff — 阶段 5 养成长尾 T6A-9：橙宝石摘除 + 法宝降级返还（原版对齐）

> 分支 `feat/stage5-t6a9-wp10-original-parity`（基于 `origin/main` `fe776fd`），实现提交 `fc2e4e5 feat(wp10): 对齐原版橙宝石摘除与法宝降级返还规则`。按用户指示「按照原版的来，这些玩法都按照原版的去做」逐行核对 `E:\google\workspace\js\js-origin` 源码后落地；未改动 `E:\google\workspace\js\js-next` 主工作区。

## 1. 原版依据

| 规则 | 原版出处 | 结论 |
| --- | --- | --- |
| 法宝降级（免费） | `ArtifactDowngradeUI.cs` | `cost = artifact.GetCost(0, artifact.level)`（`Artifact.cs`：累加 `artifact_upgrades[from+1..to].stones`），返还 `(uint)(0.9 * cost)`，`artifact.level = 1` |
| 法宝降级（付费） | `ArtifactDowngradeUI.cs` + `ConsumeUI.cs` | `ConsumeUI.setConsume(10, 17, ...)`：17 仅是“不再提示”提示位 id，实际消耗 **10 元宝**（`Global.character_.gold`），成功后返还全额 `cost`，`level = 1` |
| 法宝降级守卫 | `ArtifactDowngradeUI.cs` | `level <= 0` 不可降级（js-next 语义为 Lv.1 无法降级 → 409） |
| 橙宝石判定 | `AmuletUI.cs` `canOrangeGemDisassembly` | `gem_type == 7`（煌彩）且未镶嵌（`idamulet == 0`）且背包内同类型煌彩宝石数量 `> 8`（≥ 9）才可摘除；失败提示 2002 / 264 |
| 橙宝石摘除返还 | `AmuletUI.cs` `cs_remove_orange_gem` / `AmuletDisassemblyUI.MyLoading` | 免费：`shard_count = grow_value * 5`；付费 10 元宝：`shard_count_gold = (int)(grow_value * 6.5f)`；`essence_count = 0`（橙宝石不返还精华）；`grow_value == 0` 时直接免费摘除（不弹消耗） |
| 橙宝石成长值 | `Gem.cs` | `grow_value = grow_value1 + grow_value2 + grow_value3`（各属性累计成长值之和） |

js-next 适配口径（原版表在 js-next 中已压缩/换皮，按现有 WP10 口径对齐）：

- 原版 `gem_type == 7`（煌彩）↔ js-next `getGemColor(tables, templateId) === 3`（`WP10_ORANGE_GEM_COLOR = 3`，唯一模板 `gem_templates#43`）。
- 原版按 `socket_type` 分组计数 ↔ js-next 宝石无 `socket_type` 列，按「未镶嵌的煌彩宝石」总数计数（已镶嵌在护符上的不计入）。
- 原版 `grow_value` ↔ js-next 宝石成长值 = `exp + Σ grow2..grow{level}`（`gem_grows` 表 `grow2..grow10` 即原版累计成长阈值，训练所得 `exp` 为当前等级内的增量成长值）。
- 原版强化石 `character.stone` ↔ js-next 法宝升级货币为铜钱 + 灵石（`copper = stones`，`spirit = ceil(stones / 20)`），降级返还在两种货币上同比例折算，保持与升级消耗口径一致。
- 原版 `stone += num2` 的“返还锻造石”在 js-next 无对应钱包字段，按现有降级返还货币（铜钱 + 灵石）返还，不新增钱包字段。

## 2. 配置（`data/tables/seed/wp10-equipment-tech.json` → `tables`）

```json
"artifactDowngrade": { "freeReturnRate": 0.9, "paidReturnRate": 1.0, "goldCost": 10 },
"orangeGemRemove": { "freeShardRate": 5, "paidShardRate": 6.5, "goldCost": 10, "minOwnedCount": 9 }
```

- `Wp10TablesSchema` 新增 `Wp10ArtifactDowngradeConfigSchema` / `Wp10OrangeGemRemoveConfigSchema`（必填）；目录接口 `Wp10ArtifactSectionSchema.downgrade`、`Wp10GemSectionSchema.orangeRemove` 同步下发，客户端预览与结算共用同一份配表。
- `meta.tableCounts` 仍只统计数组表（75 张），共享测试已改为跳过非数组键并显式断言两个配置对象。

## 3. 共享公式（`packages/shared/src/formulas/wp10-equipment-tech.ts`）

- `getArtifactDowngradeQuote(upgrades, config, currentLevel)`：累计 `lv = 2..currentLevel` 的 `artifact_upgrades[lv].stones` 与 `ceil(stones / 20)`，返回 `{ currentLevel, targetLevel: 1, totalCopper, totalSpirit, freeCopper, freeSpirit, paidCopper, paidSpirit, goldCost }`；`currentLevel <= 1` 返回 `null`。
- `resolveArtifactDowngradeRefund(quote, useGold)` → `{ copper, spirit, goldCost }`。
- `getGemGrowthValue(grows, quality, level, exp)`：`exp + Σ grow2..grow{clamp(level, 1, 10)}`。
- `getOrangeGemRemoveQuote(grows, config, gem, useGold)` → `{ growValue, shards: floor(growValue × (paid ? 6.5 : 5)), goldCost: useGold && growValue > 0 ? 10 : 0 }`。
- 实测：`(uint)(0.9 × cost) == floor(cost × 9 / 10)` 对 32 级法宝全部一致；Lv.5 累计 1300 铜钱 / 65 灵石 → 免费 1170 / 58、付费 1300 / 65 + 10 元宝；Lv.32 累计 488300 铜钱。

## 4. 服务端

- `apps/server/src/services/wp10-equipment-tech.ts`
  - `loadWp10Catalog` 透出 `artifact.downgrade`、`gem.orangeRemove`。
  - `downgradeArtifact(..., useGold = false)`：等级重置为 1 级、`exp = 0`；`useGold` 时先 `chargePlayer({ gold })`（`p97` 元宝流水 `productKind = 'wp10_artifact_downgrade'`，余额不足 400 整体回滚）；按 90% / 100% 发放铜钱与灵石；结果 `kind: 'artifact-downgrade'`（`fromLevel / level / useGold / goldCost / refundCopper / refundSpirit`）。
  - `disassembleGem`：煌彩宝石改走橙宝石摘除，普通拆解返回 409 `煌彩宝石需使用橙宝石摘除`。
  - `removeOrangeGem(..., useGold, ...)`：仅煌彩、须未镶嵌、未镶嵌煌彩宝石数 ≥ `minOwnedCount`（9）；付费先扣 10 元宝（`productKind = 'wp10_orange_gem_remove'`）；移除宝石并发放 `gem_shard × shards`（0 个时不写背包）；结果 `kind: 'orange-gem-remove'`（`growValue / goldCost / materialId / materialCount`）。
- `apps/server/src/routes/wp10-equipment-tech.ts`
  - `POST /api/v1/artifacts/:id/downgrade`：可选 body `{ useGold?: boolean }`（strict）。
  - 新增 `POST /api/v1/gems/:id/remove-orange`：body `{ useGold: boolean }`（strict）。
- 错误码：`VALIDATION_ERROR` 400、`CONFLICT` 409、`PREREQUISITE_NOT_MET` 400、`INSUFFICIENT_RESOURCES` 400（余额不足回滚）。

## 5. 客户端

- `apps/client/src/net/wp10-equipment-api.ts`：`artifactDowngrade(artifactId, useGold = false)`、`gemRemoveOrange(gemId, useGold)`。
- `apps/client/src/ui/panels/p7/Wp10EquipmentPanel.tsx`
  - 法宝卡片「降级」不再直接提交，弹出原版对照对话框：免费（90%）/ 元宝（100%，显示消耗元宝数）两种报价，数据来自 `catalog.artifact.upgrades + catalog.artifact.downgrade`；Lv.1 按钮禁用。
  - 宝石卡片：煌彩宝石（`color === 3`）按钮显示「摘除」并弹出对话框（成长值、未镶嵌煌彩数量 / 9、免费 ×5 碎片、元宝 ×6.5 碎片；已镶嵌或数量不足时禁用并提示原因）；普通宝石保持「拆解」。
  - 文案与判定使用共享 `getOrangeGemRemoveQuote` / `getArtifactDowngradeQuote`，与服务器结算同源。

## 6. 测试与验证

- `packages/shared/src/formulas/wp10-equipment-tech.test.ts`：配置值断言、Lv.5 报价、32 级全量 90% / 100% 关系、Lv.32 累计值、橙宝石成长值与免费/付费报价、成长值 0 不扣元宝。24/24 通过。
- `apps/server/src/__tests__/wp10-equipment-tech.test.ts`：原降级用例改为 90%；新增 `T6A-9 原版对齐…` 用例覆盖法宝免费 90% / 10 元宝 100% / 元宝不足回滚、普通宝石调用摘除 400、煌彩普通拆解 409、未镶嵌不足 9 颗 400、免费 ×5 与付费 ×6.5 碎片、成长值 0 不扣元宝、元宝不足回滚。27/27 通过。
- 已跑：`@js/shared` typecheck / build / 上述单测；`@js/server` typecheck + 单测；`@js/client` typecheck + `wp10-equipment-tech.test.tsx`（6/6）+ build + `check:webview-css`（通过，452 处 color-mix 均在 `@supports` 内）。
- 未跑：全量串行门禁、MuMu 12 实机验收（本轮为单模块改动，待合并前统一补跑）。

## 7. 与 `WAVE-6-PRODUCT-DECISIONS.md` D1a/D1b 的差异

文档草稿中 D1a 写的是橙宝石「免费 90% / 元宝 100% 返还」并标注“数字需以源码为准”。核对原版后实际为：**免费按成长值 ×5、10 元宝按成长值 ×6.5 返还宝石碎片（不返还精华）**，且需背包内未镶嵌煌彩宝石 ≥ 9 颗。D1b 法宝降级「90% / 10 元宝 100%」与原版一致。
