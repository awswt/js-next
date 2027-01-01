# WAVE-M0 详细开工任务单：纯后端止血、漏洞修复与断链闭环（不碰旧表格 UI）

- **制定日期**：2027-01-01
- **上位依据**：[`docs/JS_ORIGIN_MIGRATION_GAP_AND_PLAN.md`](../JS_ORIGIN_MIGRATION_GAP_AND_PLAN.md)（Wave M0）、[`docs/TECHNICAL-DEBT.md`](../TECHNICAL-DEBT.md)（`TD-SRV-054`～`060`、`TD-SRV-052`、`TD-SRV-017`）、[`docs/memory/DECISIONS.md`](../memory/DECISIONS.md)（`ADR-20261231-07` / `08`）
- **代码基线**：`main` `4316fdf`（已合入 `PARITY-F01`～`F12`）；建议承接 Agent（DSH 或 Codex）从最新 `main` 切出独立分支 `fix/wave-m0-backend-hotfix` 及独立 worktree（`E:\google\workspace\js\worktrees\wave-m0`）执行
- **预计工期**：3–5 人日
- **核心边界红线（强制）**：
  1. **严禁改动旧前端表格 UI**（`apps/client/src/ui/` 仅在 `M0-02` 需同步共享价格常量时做最小 1 行导入对齐，不新增任何旧表格弹窗/按钮，旧 UI 一律留待 Wave M1 随 110 屏现代二次元 UI 整体重写）。
  2. **严禁读取 `docs/archive/`**（见 `docs/AGENTS.md` §3.3）；原版逻辑/数值核验一律使用 `js-origin` skill 的 `origin_query.py`（见 §5.4），禁止自写临时扫描脚本。
  3. **严守测试反锚定规则（`docs/AGENTS.md` §5.7）**：每项修复必须**先写失败单测（红）且紧邻标注 `// ref:` 权威出处**，再改实现转绿；正反成双（覆盖资源不足、重复提交幂等、越权/未达门槛拒绝）。
  4. **严守单测并发限流（`docs/AGENTS.md` §5.6）**：全量测试单包串行、Vitest `maxWorkers <= 16`，禁止多包并发拉满 CPU。

---

## 一、任务清单与对应技术债映射

| 子任务 | 关联缺口 / 债务编号 | 目标模块 | 核心修复目标 |
| :--- | :--- | :--- | :--- |
| **M0-01** | `GAP-001` / `TD-SRV-054` | 主城建筑加速 | `POST /capital/buildings/:id/upgrade` 当 `accelerate: true` 时强制按原版加速公式校验并扣除金币/元宝，封堵免费秒完工漏洞 |
| **M0-02** | `GAP-002` / `TD-SRV-055` | 灵兽技能购价 | 核对原版 `SpiritUI` 买灵兽技能铜钱公式，将计算提取至 `packages/shared` 共享常量，彻底消除服务端 `30x` 与前端 `60x` 的 2 倍价差 |
| **M0-03** | `GAP-003` / `TD-SRV-056` | 主线战役任务 | 修复 `quests.ts` `condition_type=3`（47 条主线任务）忽略 `condition_param0` 指定战役 ID 的跳关作弊漏洞 |
| **M0-04** | `GAP-004` / `TD-SRV-057` | 14 条永久死任务 | 为 `ct=2,5,6,7,66` 共 14 条原版任务补齐快照推导与真实业务事件埋点（零死任务） |
| **M0-05** | `GAP-005` / `TD-SRV-057` | 每日活跃度 5 处断链 | 补齐 `activitys` `id=4/19/24` 埋点、修正 `id=7/8` 错挂路由到 `divinity-mine`、并将硬编码 `ACTIVITY_CHEST_REWARDS` 切换为原版表驱动 |
| **M0-06** | `GAP-006` / `TD-SRV-058` | 珍宝阁英雄帖经济 | 为 `hero_token` 补齐原版游戏内产出链路（争霸/竞猜/强袭），并校正 `craftMatch` 届次解冻门槛，确保普通玩家可正常兑换商品 |
| **M0-07** | `GAP-007` / `TD-SRV-059` | 铁匠铺属性僵尸化 | 解除 `EQUIP_ENHANCE_PCT`/`EQUIP_ENHANCE_CAP` 与退役旧 4 槽装备的死绑定，接入现行 WP10 装备强化收益计算（或按原版表对齐口径） |
| **M0-08** | `GAP-008` / `TD-SRV-060` | 限时限购入账补全 | 排查 `shop_limit_items`（15,096 行）中尚未映射入账的 `treasure_type`，补齐统一发奖分发，消除“暂不可入账”死商品 |
| **M0-09** | `TD-SRV-052` / `TD-SRV-017` | 幂等与 PG16 双栈验收 | 为 `F-05` 驰援与 `F-06` 国战写接口补齐请求级幂等保护，并在 PostgreSQL 16 实库跑通全量迁移与 M0 回归测试 |

---

## 二、逐项详细实施规范与反锚定验收要求

### M0-01：封堵主城建筑 `accelerate: true` 免费秒完工漏洞（`TD-SRV-054`）
- **现状证据**：`apps/server/src/routes/capital.ts:137-155` 仅校验 `player.copper < cost.copperCost`，当 `body.accelerate === true` 时直接把 `finishAt = now` 秒完工，**零金币/元宝扣费**。
- **原版查证（必做）**：
  ```powershell
  $py = 'E:\google\workspace\js\.venv\Scripts\python.exe'
  $tool = 'C:\Users\Administrator\.gemini\config\skills\js-origin\scripts\origin_query.py'
  & $py $tool sem search BuildSpeedup
  & $py $tool proto BuildingSpeed
  ```
- **实现要求**：
  1. 在 `packages/shared` 增加确定性函数 `calcBuildingAccelerateGoldCost(timeSec: number)`（带 `// ref:` 原版加速扣费公式出处；若 `cost.timeSec === 0` 则加速费为 `0`）。
  2. 在 `apps/server/src/routes/capital.ts`（事务内 `findByIdForUpdate`）当 `body.accelerate === true && cost.timeSec > 0` 时，校验 `player.gold >= accelCost`，不足抛出 `INSUFFICIENT_RESOURCES`（`resource: 'gold'`），足额时同时扣除 `copper` 与 `gold`。
  3. 同步核查是否存在独立“升级中加速”端点，避免绕道秒完工。
- **反锚定单测（先红后绿）**：
  - 正向：铜钱与金币充足且 `accelerate: true` 时立即完工，且精确扣减 `copperCost` 与 `accelCost`；`timeSec === 0` 时不扣金币。
  - 负向：金币不足（差 1 金币）传 `accelerate: true` 必须拒绝，且铜钱、金币、建筑等级与 `upgradeFinishAt` 均无任何变化。

---

### M0-02：统一灵兽技能购买铜钱公式（消除前后端 2 倍价差，`TD-SRV-055`）
- **现状证据**：
  - 服务端 `apps/server/src/services/spirits.ts:824-825`：`const exchangePrice = parity.spiritExchanges[0]?.price ?? 60; const copperCost = skill.price * exchangePrice;`（实际读到 `spirit_exchanges[0].price = 30`，扣 `30x`）。
  - 前端 `apps/client/src/ui/panels/spirit/SpiritPanel.tsx:480`：硬编码显示 `(skill.price ?? 0) * 60`（展示 `60x`）。
- **原版查证（必做）**：
  ```powershell
  & $py $tool sem ui SpiritUI
  & $py $tool sem table spirit_skills
  & $py $tool sem table spirit_exchanges
  ```
  读取 `SpiritUI` 买技能扣费 C# 原文（40–100 行），确认原版真实资源类型与倍率公式（是扣铜钱还是灵兽精魄/金币、倍率是 30 / 60 / 原价）。
- **实现要求**：
  1. 在 `packages/shared/src/formulas/` 导出唯一公式 `calcSpiritSkillBuyCost(skill, parity)`，附精确 `// ref:`。
  2. `apps/server/src/services/spirits.ts` 与 `apps/client/src/ui/panels/spirit/SpiritPanel.tsx:480` 共同调用该共享函数（前端仅此 1 处替换，不重画旧面板）。
- **反锚定单测**：使用原版表内真实 `skillId` 断言精确扣减值与资源不足拒绝行为。

---

### M0-03：修复 47 条主线战役任务 `condition_type=3` 跳关作弊（`TD-SRV-056`）
- **现状证据**：`apps/server/src/services/quests.ts:369-372` 中 `case 3:` 与 `case 27:` 共用 `clearedCampaignCount(snapshot)`，完全丢弃 `row.condition_param0`（原版要求通关的指定战役/关卡 ID）。
- **原版查证（必做）**：
  ```powershell
  & $py $tool table quests --where "condition_type=3" --limit 10
  & $py $tool sem search condition_param0
  ```
  核对 `quests-parity.json` 中 47 条 `ct=3` 的 `condition_param0`（原版战役/节点 ID）与 `js-next` `stages.json` / `campaign` 存档键的精确映射。
- **实现要求**：
  1. `case 3` 拆出独立逻辑：当 `condition_param0 > 0` 时，检查玩家是否已通关对应指定战役/章节节点（兼容原版战役 ID 到 `js-next` 关卡映射表），仅当该目标节点通关（或通关次数达到 `condition_param1`）时返回达标进度；严禁把刷第一章重复关的累计次数算入高章主线任务。
  2. `case 27` 单独核对原版语义后保留或独立处理。
- **反锚定单测**：
  - 负向：反复通关第 1 章第 1 关 20 次后，要求通关第 3 章指定战役的 `ct=3` 任务进度必须为 `0` 且不可领奖。
  - 正向：通关目标指定关卡后，对应 `ct=3` 任务立即达标且可领奖一次（重复领奖幂等拒绝）。

---

### M0-04：补齐 14 条永久死任务埋点与快照推导（`TD-SRV-057`）
- **现状证据**：`quests-parity.json` 159 条任务中，`condition_type` 为 `2`（2001/3001 捐献钱币）、`5`（2005/3005 古籍）、`6`（2004/3004 珠宝）、`7`（2002/3002 灵气）与 `66`（5003 装备强化 / 5007 洞天 / 5008 无限洞天 / 5010 排兵布阵 / 5015 门派宝箱 / 5016 自动探索）共 14 条任务全仓 0 快照、0 `recordQuestEvent` 埋点。
- **原版查证（必做）**：
  ```powershell
  & $py $tool table quests --where "id in (2001,2002,2004,2005,3001,3002,3004,3005,5003,5007,5008,5010,5015,5016)"
  ```
- **实现要求**：
  1. 在 `apps/server/src/services/quests.ts` 为可快照推导的项补齐 `deriveQuestProgress`，其余在对应真实业务写服务事务内补齐 `recordQuestEvent(..., { conditionType, param0, delta, now })`：
     - `ct=2/5/6/7`：核对原版军团捐献/任务交付点，若属军团捐献/贡献或直接交付资源任务，在对应捐献或交付接口接入埋点（含资源充足校验与扣减）；
     - `ct=66` 各子项（按 `condition_param0` 精准区分）：分别接入 WP10 装备强化（`5003`）、洞天探索（`5007`）、无限洞天（`5008`）、布阵保存（`5010`）、门派宝箱开启（`5015`）、自动探索/托管（`5016`）。
  2. 新增静态守卫测试：**遍历 `quests-parity.json` 全部 159 条任务，断言每条任务的 `condition_type`（及 `ct=66` 的子参数）均存在明确的快照推导或埋点消费点，禁止出现 0 消费死任务**。

---

### M0-05：修复每日活跃度 3 项零埋点、2 项错挂与宝箱硬编码（`TD-SRV-057`）
- **现状证据**：
  - 0 埋点：`id=4`（招财进宝）、`id=19`（浇灌仙树）、`id=24`（击败复仇魔王）。
  - 错挂路由：`id=7`（收获铭石）与 `id=8`（击败天神）未挂在 `wave6a-divinity.ts` / `divinity-mine.ts`（天神赐宝/铭石收获主链路），反被错挂到 `wp10-equipment-tech.ts:481,508` 与 `wp11-pve.ts:59`。
  - 硬编码：`apps/server/src/services/quests.ts:280-286` `ACTIVITY_CHEST_REWARDS` 写死 4 档静态奖励，未读取原版活跃度宝箱表。
- **原版查证（必做）**：
  ```powershell
  & $py $tool table activitys --limit 30
  & $py $tool sem table activity_bonus
  ```
- **实现要求**：
  1. 在招财进宝服务补 `activityId=4` 埋点；在军团仙树浇水服务补 `activityId=19` 埋点；核对主城驱怪/复仇魔王对应接口补 `activityId=24` 埋点（若原版 `id=122` 逆袭魔王独立关尚未在 M2 落地，则先在主城除妖魔王结算接入并在 `TECHNICAL-DEBT.md` 备注 M2 切回独立关）。
  2. 移除 `wp10-equipment-tech.ts` / `wp11-pve.ts` 对 `activityId=7/8` 的错挂，正确挂载到 `divinity-mine.ts` / `wave6a-divinity.ts` 的铭石收获与击败天神结算事务内。
  3. 用原版活跃度宝箱种子表替换硬编码 `ACTIVITY_CHEST_REWARDS`（同步补齐原表驱动解析与单测）。

---

### M0-06：打通英雄宝库 `hero_token` 游戏内产出与届次门槛（`TD-SRV-058`）
- **现状证据**：`apps/server/src/services/hero-treasure.ts:116-146` 注释自承全仓无 `hero_token` 产出，且 `p9_wp13_craft_contexts` 初始化 `idcraft=1`，低于 `hero_shops` 最低 `open_time=3`，导致全店商品永久锁死。
- **原版查证（必做）**：
  ```powershell
  & $py $tool table hero_shops --limit 20
  & $py $tool sem search hero_token
  & $py $tool sem search craft_match
  ```
- **实现要求**：
  1. 依据原版 `treasure_type` 中英雄帖对应枚举，在跨服争霸结算/参与、争霸竞猜兑奖及强袭/武道日常发奖中接入 `hero_token` 真实产出（走统一 `applyRewards` 账本入账）。
  2. 校正 `hero-treasure.ts:130-146` 的 `craftMatch` 计算逻辑：核对原版单服/开服天数与争霸届次推进规则，确保开服后随着争霸赛季正常推进（或达到原版开服天数规则），`hero_shops` 商品按原版阶梯真实解锁，同时提供管理员/测试可推进赛季的确定性路径。
- **反锚定单测**：验证玩家通过游戏内玩法（非 `/admin/grant`）获得 `hero_token` → 赛季届次推进 → 兑换 `hero_shops` 商品扣币发奖成功；余额不足/未达届次/重复限购均拒绝。

---

### M0-07：消除铁匠铺 `EQUIP_ENHANCE_CAP` / `EQUIP_ENHANCE_PCT` 僵尸属性（`TD-SRV-059`）
- **现状证据**：旧 4 槽装备链路已退役返回 404，但 `apps/server/src/domain/player-modifiers.ts:338-341` 的 `EQUIP_ENHANCE_PCT` 仅作用于旧 `equipmentJson`，`EQUIP_ENHANCE_CAP` 全服务端 0 消费，导致玩家升级铁匠铺对现行 WP10 装备 0 收益。
- **原版查证（必做）**：
  ```powershell
  & $py $tool sem search equip_enhance
  & $py $tool table buildings --limit 30
  ```
- **实现要求**：
  1. 核对原版铁匠铺（`forge` / `强化室`）对装备强化的真实作用（强化等级上限约束或强化属性加成/暴击率/铜钱减免）。
  2. 将该效果接入现行 WP10 装备强化与战前属性汇聚（`apps/server/src/services/wp10-equipment-tech.ts` + `battle-context.ts`），删除对已退役旧 `equipmentJson` 的死代码喂入。
- **反锚定单测**：提升铁匠铺等级前后，对 WP10 装备强化上限或属性加成产生确定性可验证变化。

---

### M0-08：补全 `p97-limited-shops` 剩余未映射 `treasure_type` 入账（`TD-SRV-060`）
- **现状证据**：`apps/server/src/services/p97-limited-shops.ts:223` 对 `shop_limit_items`（15,096 行）中部分原版 `treasure_type` 标记“暂不可入账”并置 `available: false`。
- **实施要求**：
  1. 编写一次性校验测试扫描 `shop_limit_items` 全表 15,096 行涉及的所有唯一 `treasure_type`，列出全部未命中 `ORIGINAL_TREASURE_REWARD_SPECS` 的枚举。
  2. 经 `origin_query.py table treasure_types` 逐一核对含义，将现行系统已有的货币/材料/碎片/宝石/符石/经验类枚举全部补入统一发奖映射；仅对确属暂未上线系统（如跨服专属道具）的少量条目显式登记于 `TECHNICAL-DEBT.md` 并注明归属波次。
- **反锚定单测**：断言当前有效商品的 `treasure_type` 100% 可解析入账，购买后精确扣金币、写入已购防重入、并把对应资源准确入账。

---

### M0-09：补齐 `F-05` / `F-06` 写接口请求级幂等与 PG16 实库迁移实测（`TD-SRV-052` / `TD-SRV-017`）
- **现状证据**：详见 `docs/TECHNICAL-DEBT.md` `TD-SRV-052`（驰援与国战写接口缺 `Idempotency-Key` / 请求级幂等防并发重试双扣双发）与 `TD-SRV-017`（F-06 国战扩展表仅过 SQLite 测试，未在 PostgreSQL 16 实库跑迁移）。
- **实施要求**：
  1. 复用服务端既有幂等中间件或事务级幂等键表，覆盖 `F-05` 驰援购买/刷新/重置/每日嘉奖与 `F-06` 国战抽卡/幻影/领奖写接口，确保并发重放返回一致结果且不双扣/不双发。
  2. 启动本机或 Docker PostgreSQL 16 实例，执行 `drizzle-pg/` 全量迁移 + `ensure*Schema` 双栈幂等建表，在 PG16 实库跑通 M0 + F-05 + F-06 集成测试。

---

## 三、文件边界与并行隔离

- **允许修改范围**：
  - `packages/shared/src/formulas/`、`packages/shared/src/schemas/`（新增/统一共享公式与奖励映射）
  - `apps/server/src/routes/capital.ts`、`apps/server/src/services/{spirits,quests,hero-treasure,p97-limited-shops,wp10-equipment-tech,battle-context,divinity-mine,wave6a-divinity,wp13-guild-nation}.ts`、`apps/server/src/domain/player-modifiers.ts`
  - `apps/client/src/ui/panels/spirit/SpiritPanel.tsx`（**仅限第 480 行替换共享价格函数**，禁止改动其他旧 UI）
  - 对应 `*.test.ts` 与 `docs/TECHNICAL-DEBT.md`（关闭对应 `TD-SRV-NNN` 状态并填写关闭证据与日期）
- **禁止触碰范围**：
  - `docs/stitch-prototypes-v2/`、`docs/stitch-prototypes-admin/`、`skills/`、`apps/client/public/assets/`（归属 UI 重构与美术线）
  - `docs/archive/`（绝对禁读禁改）
  - `E:\google\workspace\js\js-origin` 与 `E:\google\workspace\js\raw_assets`（全程只读）

---

## 四、交付自检与独立审计验收门禁

完成全部 9 项子任务后，承接 Agent 必须按以下顺序**单包串行**跑完自检（`maxWorkers <= 16`），将完整实测输出贴入交付说明，并通知 Antigravity 执行独立审计（审计报告落盘至 `audit/bugs/phase11-wave-m0-backend-hotfix-audit.md`）：

```powershell
# 1. 类型检查（逐包串行）
pnpm --filter @js/shared typecheck
pnpm --filter @js/server typecheck
pnpm --filter @js/client typecheck

# 2. 单元测试（逐包串行，严禁多包并发；Worker 上限 <= 16）
pnpm --filter @js/shared test
pnpm --filter @js/server test
pnpm --filter @js/client test

# 3. PostgreSQL 16 双栈迁移与实库集成验收（记录实际命令与通过用例数）
# （按本机 PG16 连接串设置 DATABASE_URL 后运行迁移脚本与 server 关键回归测试）

# 4. 更新 docs/TECHNICAL-DEBT.md 中 TD-SRV-054..060、TD-SRV-052、TD-SRV-017 状态为 VERIFIED_CLOSED（附提交哈希与测试证据）
```

> **下一步波次衔接**：本波次审计通过合入 `main` 后，即可按 [`ROADMAP.md`](../ROADMAP.md) 启动 **Wave M1（110 屏现代二次元 UI 重构 + 12 项断口打通 + 5 处多轨旧代码删旧 + 主城 6 座早期 3D 建筑替换）**。
