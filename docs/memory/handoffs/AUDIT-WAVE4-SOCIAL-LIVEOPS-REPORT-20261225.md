# 《将神》全量玩法差异审查报告 — Wave 4：军团国战、世界、社交与运营活动（AUDIT-13 ~ AUDIT-16）

- **审查分支**：`audit/full-gameplay-parity-20261225`（只读审查，零生产代码修改）
- **审查日期**：2026-12-25
- **审查范围**：`AUDIT-13`（同盟军团/47城国战/天梯/大乱斗/跨服团战/要塞征讨/烽火驰援/跨服争霸/积分赛/竞技场）、`AUDIT-14`（封神榜/世界16城/资源田/完整押镖）、`AUDIT-15`（邮件/好友/聊天/切磋/预设赛/雕像膜拜/战力比对/战报分享）、`AUDIT-16`（节日活动/商业化运营/限时广播/音频音效/审计基线）

---

## 一、Wave 4 差异总览

| 编号 | 领域 | 差异等级 | 差异类型 | 核心结论 | 实证坐标 |
|---|---|---|---|---|---|
| W4-01 | AUDIT-13 | **S0 阻断** | D2 假战斗/机制改写 | `wp13-guild-nation.ts`（3,514 行）**全文 0 次调用 `simulateBattle`**！国战攻城（`attackNationCity`）、天梯（`playLadderMatch`）、大乱斗（`fightBrawlRound`）、要塞征讨（`battleAssault`）、积分赛（`challengePointRace`）、烽火驰援（`challengeRescueQuest`）**全部降级为 `player.combatPower` 纯数值比大小（甚至用公式伪造对手战力）**，完全脱离战斗引擎与战报回放 | `apps/server/src/services/wp13-guild-nation.ts:1394-3186`（L1470, 1894, 1915, 2174, 2758, 2865, 3150） |
| W4-02 | AUDIT-13 | **S0 阻断** | D1 玩法壳化 | **跨服团战（`Teamfight`）与跨服争霸赛/下注（`Craft` / `CraftWorld`）仅有只读状态查询接口**（`getTeamfightState` L3229、`getCraftState` L3282），**完全缺失报名、匹配、出战、下注与结算写接口** | `apps/server/src/services/wp13-guild-nation.ts:3229-3454` |
| W4-03 | AUDIT-13 | **S1 严重** | D5 链路断层 | **同盟科技（`guild_tech_templates`，`upgradeGuildTech` L1059）从未接入 `battle-context.ts` 或 `player-modifiers.ts`**，玩家消耗同盟贡献升级的科技在所有真实战斗中产生 **0 属性加成** | `apps/server/src/services/wp13-guild-nation.ts:1059-1129`、`apps/server/src/services/battle-context.ts:143-177` |
| W4-04 | AUDIT-13 | **S2 中等** | D6 遗留壳接口 | `apps/server/src/routes/p7-systems.ts:158-165` 仍保留无鉴权静态只读接口 `GET /p7/guild-nation` 与 `GET /p7/pvp-coop`；同时竞技场存在 `ArenaPanel.tsx`（479L，调用 `services/arena.ts` 真实 `simulateBattle`）与 `Wp13ArenaSection.tsx`（166L，调用 `wp13` 领宝箱）双入口分叉 | `apps/server/src/routes/p7-systems.ts:158-165`、`apps/client/src/ui/panels/ArenaPanel.tsx`、`apps/client/src/ui/panels/wp13/Wp13ArenaSection.tsx` |
| W4-05 | AUDIT-16 | **S2 中等** | D1 玩法遗漏 | 原版 **`TimeLimitMessage`（限时活动广播 / 全服多倍掉落与经验倍率机制）全仓 0 实现** | 全仓检索 `TimeLimitMessage`（0 命中） |
| W4-06 | AUDIT-16 | **S2 中等** | D1 表现缺失 | 技能音效映射严重不全：`apps/client/public/assets/audio/sfx_v2/manifest.json` 仅映射 **`9 / 291`（3.1%）**条原版 `skill_sounds`（88 条通用战斗事件为程序合成 MP3） | `apps/client/public/assets/audio/sfx_v2/manifest.json` |
| W4-07 | AUDIT-16 | **S2 中等** | D5 治理工具损坏 | 仓库自带的原版对齐校验脚本 `scripts/audit/p9_5_original_parity_audit.py` 运行即崩溃（L922 `ValueError: not enough values to unpack`），无法作为持续回归门禁 | `scripts/audit/p9_5_original_parity_audit.py:922` |

---

## 二、逐领域深度对照分析

### AUDIT-13：军团同盟、47 城国战、天梯/乱斗/团战/征讨/驰援/争霸

1. **最大差异（S0 全线假战斗）**：
   - 尽管 `data/tables/seed/wp13-guild-nation.json` 导入了庞大的 **92 张原版表（35,153 行）**，但服务层 `apps/server/src/services/wp13-guild-nation.ts`（3,514L）**完全没有引入或调用 `simulateBattle`**。
   - 实证代码行：
     - 国战攻城 `attackNationCity`（L1470）：`attackPower: Math.max(1, Math.floor(player.combatPower))`
     - 天梯赛 `playLadderMatch`（L1894, L1915）：对手战力由公式 `player.combatPower * (0.8 + ((seed >>> 5) % 31) / 100)` 伪造，胜负纯靠战力数值判定
     - 大乱斗 `fightBrawlRound`（L2174, L2177）：按 `player.combatPower * (1.05 + heartenLevel * 0.03)` 与伪造对手战力直接比大小
     - 要塞征讨 `battleAssault`（L2430, L2758）、分组积分赛 `challengePointRace`（L2865, L2875）、烽火驰援 `challengeRescueQuest`（L3150）：全部采用相同纯战力数值比大小模式，无真实阵容克制、无特技触发、无战报回放。
2. **只读壳玩法（S0）**：
   - `getTeamfightState`（L3229）与 `getCraftState`（L3282）仅返回配置表与静态状态视图，无任何报名/匹配/战斗/竞猜下注写操作。
3. **同盟科技断链（S1）**：
   - `upgradeGuildTech`（L1059）写入 `guild_tech` 表，但 `battle-context.ts` 与 `player-modifiers.ts` 对 `guildTech` 的引用次数均为 **0**，升级同盟科技对实战无任何数值增益。

### AUDIT-14：封神榜、世界 16 城与完整押镖

- **已核实达到原版一致的核心闭环（正面确认）**：
  - `apps/server/src/services/wp14a-godlist-world.ts`（1,843L）质量显著高于 WP13：
    - **封神榜（GodList）**：穿戴/卸下/升级神位、成就领取完整，且 `loadWp14aGodListBonuses` 已通过 `battle-context.ts:155` 与 `player-modifiers.ts:245,254-275`（`applyGodListModifiers`）真实汇入 HP/ATK/DEF/增伤/减伤/暴击率。
    - **世界 16 城 & 资源田 & 完整押镖**：占城（L818）、掠夺（L915）、占资源田（L1009）、劫镖（L1635）**全部调用真实 `simulateBattle`**，种子均来自 `ctx.nextSeed()`。
- **需关注项**：
  - 与 `AUDIT-02` 联动：由于战斗引擎仅 3×3 九宫格且特技覆盖率 25.5%，世界战与押镖劫镖的实际战斗策略深度仍受底层引擎制约。

### AUDIT-15：邮件、好友、聊天、切磋、预设赛、雕像与战报

- **已核实达到原版一致的核心闭环（正面确认）**：
  - `apps/server/src/services/wp14b-social-events.ts`（2,919L）完整实装好友（送花/拜访/协助/赠体力/好友抽奖）、聊天频道/发言/举报及 14 类开服/登录/签到/在线/回流/周榜活动领奖。
  - `apps/server/src/services/wp15-social.ts`（2,205L）完整实装切磋权限、头像、社交关系、切磋邀请/应战（L885 `simulateBattle`）、预设武将公平赛（`buildPresetPool`、报名/选将/掷骰/布阵、L1389 `simulateBattle`）、英雄雕像膜拜（`getHeroStatues`/`worshipHeroStatue`）、8 维战力拆解与比对（`getCombatPowerBreakdown`/`compareCombatPower`）、战报收藏/分享/查看。
- **需关注项**：
  - `wp14b-social-events.ts:1442,1522` 仍保留 legacy 聊天表兼容查询双读逻辑，需注意后续归档一致性。

### AUDIT-16：节日活动、商业化运营、支付门禁与音画基线

- **已核实实现**：
  - `p97-festivals.ts`（1,185L）、`p97-limited-shops.ts`（464L）、`p97-monetization-events.ts`（2,938L）与 `p97-payment-channels.ts`（400L）已按 `PAYMENT_CHANNELS_ENABLED` 门禁开关严格受控，未开放付费通道时拒绝假充值（仅 GM 测试走 `p97-event-admin.ts` 的 `mockRechargeCredit`）。
  - 客户端 `FestivalHubPanel.tsx`（521L）已整合挂载 `FestivalEventsPanel.tsx`（722L）、`LiveOpsEventsPanel.tsx`（1,032L）与 `GoldenEggStageView.tsx`（997L），无孤儿活动面板。
- **确认差异**：
  - **`TimeLimitMessage` 缺失**：原版全服限时广播与活动倍率表未见实现。
  - **技能音效覆盖仅 3.1%**：`sfx_v2/manifest.json` 仅映射 9/291 条原版 `skill_sounds`。
  - **既有审计脚本损坏**：`scripts/audit/p9_5_original_parity_audit.py:922` 报 `ValueError`，说明回归校验门禁已失效。

---

## 三、Wave 4 审查文件覆盖清单

| 模块路径 | 行数 | 覆盖方式 | 关键发现 |
|---|---:|---|---|
| `apps/server/src/services/wp13-guild-nation.ts` | 3,514 | 全函数提取 + 战斗/科技交叉检索 | **0 次 `simulateBattle`**；Teamfight/Craft 仅只读；同盟科技未入战斗 |
| `apps/server/src/services/wp14a-godlist-world.ts` | 1,843 | 全函数提取 + 战斗调用核验 | 4 处真实 `simulateBattle`；封神榜已接入 `player-modifiers.ts` |
| `apps/server/src/services/wp14b-social-events.ts` | 2,919 | 全函数提取 + 异常检索 | 好友/聊天/14 类开服登录活动闭环完整 |
| `apps/server/src/services/wp15-social.ts` | 2,205 | 全函数提取 + 战斗调用核验 | 切磋/预设赛均走 `simulateBattle`；雕像/战力/战报完整 |
| `apps/server/src/services/p97-festivals.ts` / `p97-monetization-events.ts` / `p97-payment-channels.ts` | 4,523 | 门禁与异常扫描 | `PAYMENT_CHANNELS_ENABLED` 门禁完整；缺 `TimeLimitMessage` |
| `apps/client/public/assets/audio/sfx_v2/manifest.json` | — | 全量统计 | `skillSoundMappings: 9 / 291`（3.1%） |
| `scripts/audit/p9_5_original_parity_audit.py` | ~1,000 | 实测执行 | L922 `ValueError` 运行失败 |
