# 《将神》当前剩余差异、未落地玩法与后续排期总账

- **基线日期**：2026-12-30（主分支 `main` HEAD `f4a1d76`）
- **原版查证首选真源**：`E:\google\workspace\js\js-origin`（551 张已 ZigZag 解码的 device/apk 配置表、`tables.sqlite`、8,242 个 C# 文件、2,598 个 Java 文件、38 模块索引 `docs/MODULES.md`，统一经 `js-origin` skill `origin_query.py` 检索）；`E:\google\workspace\js\raw_assets` 仅作烘焙 3D/动效与概念图只读对照，严禁改动。
- **代码实盘规模**：60 个服务端路由文件、90 个业务服务文件、125 张 Drizzle 静态双栈表定义（SQLite 30 条迁移至 `0029` / PG 28 条迁移至 `0027`）+ Wave 6/7/WP13/橙将幻境幂等运行表（合计 155+ 张）、69 份种子配置（421 武将 / 3,320 技能 / 75 章 450 关）；客户端全量内置 63 套章节战场 + 23 套通用战场（`cdnCampaigns=0`）、780/780 套翻新 VFX（`tier-core=2 / tier-tiered=778 / tier-cdn=0`）、137 套共享骨架、126 条 `sfx_v2`、12 将 48 条中文战斗 VO（`voice_v2`）与 4 套 Live2D 运行包（`webgl-rig-v2` + `layer-rig-v1`）。

---

## 一、已彻底关闭的历史波次摘要（不再列入待办）

| 波次 | 关键合并提交 | 已收口的核心范围 |
| --- | --- | --- |
| 阶段 0–4（Wave A0–R4 + R4-Art） | `1494b1d` ~ `f4847a7` | 全服发奖与安全守卫、4×4 战斗与灵兽回放、双轨清理与统一战力管道、WP10 养成闭环、主城 14 地块/10 景观建筑、军团国战与社交闭环、全量内置 63 章节战场 + 780 VFX + 共享骨架 |
| 阶段 5（Wave R5 + 长尾追补） | `fe776fd` ~ `a51a881` | RMB 直购礼包框架（fail-closed）、主角星灵科技扣费与 760 行 `army_stars`、主城/战场 DrawCall <= 80 与 Chrome 110 CSS 门禁、448→421 武将同名去重清洗与存量迁移、地宫 12 协议与洞天加速事件、WP10 橙宝石摘除与法宝降级原版对齐 |
| 阶段 6（Wave 6A / 6B / 6C） | `01c5db9` / `a1b9e2c` / `d53a13d` | 6A 主线自动托管、修为兑换、武将互换、神格采矿、橙魂/圣阶/将星/封神榜成就；6B 镇妖/八卦/地阁/镜湖深化与外传精英/试炼迷宫/天界征战；6C 巡查槽位与特训符黑市、主城驱怪助战、军团任务/Boss/神树/抽奖与任务埋点 |
| 阶段 7（v1.2 远期外围与视听专项） | `d53a13d` | 01 战斗冷却、06 洛书阵核、41 木人机关、42 打坐冥想、57/58/59 组队战积分/旧商店/跨服竞猜、62 校场夺帅、63 好友侦察、70 全服战报管理、71 俱乐部福利会、72 点将台、73 小秘书、74 防沉迷开关、78 首批 12 将 48 条 VO、D-01 首批 12 将三阶差异立绘与 `webgl-rig-v2` Live2D 运行时 |
| `backlog-v2` 专属任务与解码收口 | `3541d61` | `Q-01`～`Q-04`（3 条神将专属链、9 部橙将幻境 46 节点、`quest_gens` 跨链解锁与宝箱）、`P-01`～`P-05`（统一明月 22 / 赵云 69 线、清除 422→孙尚香与 468 误用、下线新闻直领、紫将奖池 9/10/30）、`D-01`～`D-04` 与第一批 `D-05` 脚本解码迁移、三轮独立审计闭环 |
| 战斗性能与美术升级 | `f4a1d76` | 灵兽龙姿态穿模修复、试点 GLB 瘦身、共享骨架补修至 137 套、关闭战斗 `EffectComposer`/`shadowMap`、着色器分片常驻预热 |

---

## 二、当前真实未落地玩法与活动缺口（`PARITY-F01`～`F12`）

> 源自 2026-12-30 专项复核报告 [`../audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md`](../audit/bugs/2026-12-30-special-old-gameplay-activity-parity-gap-audit.md)，每项已拆出独立开工任务单，详见总索引 [`plans/PARITY-GAP-AUDIT-PLANS-INDEX.md`](./plans/PARITY-GAP-AUDIT-PLANS-INDEX.md)。

| 优先级 | 编号 | 主题 | 对应任务单 |
| --- | --- | --- | --- |
| **P0** | `F-01` | 主界面练功 / 试炼（`TrialUI`，type 3 七部战役 / 60 将 / 5+14 奖励表） | [`PARITY-F01-TRIAL-TASK-LIST.md`](./plans/PARITY-F01-TRIAL-TASK-LIST.md) |
| **P0** | `F-02` | 活跃活动任务 21 条（`activity_quest_templates`，补进度统计与领奖路由） | [`PARITY-F02-ACTIVITY-QUEST-TASK-LIST.md`](./plans/PARITY-F02-ACTIVITY-QUEST-TASK-LIST.md) |
| **P0** | `F-03` | 强袭商店（`assault_shop_items` 4,653 行 / `AssaultShopUI`） | [`PARITY-F03-ASSAULT-SHOP-TASK-LIST.md`](./plans/PARITY-F03-ASSAULT-SHOP-TASK-LIST.md) |
| **P0** | `F-04` | 珍宝阁 / 英雄帖商店（`hero_shops` 100 行 / `ChestRoomUI`） | [`PARITY-F04-HERO-SHOP-TASK-LIST.md`](./plans/PARITY-F04-HERO-SHOP-TASK-LIST.md) |
| **P1** | `F-05` | 驰援（营救）子功能闭环（商店 / 资源兑换 / 刷新 / 买次数 / 每日嘉奖 / 一键） | [`PARITY-F05-RESCUE-TASK-LIST.md`](./plans/PARITY-F05-RESCUE-TASK-LIST.md) |
| **P1** | `F-06` | 国战子系统（国家荣耀抽卡 / 幻影部队 / 事件击杀奖励 / 卡牌套装） | [`PARITY-F06-NATION-SUBSYSTEM-TASK-LIST.md`](./plans/PARITY-F06-NATION-SUBSYSTEM-TASK-LIST.md) |
| **P2** | `F-07`～`F-12` | **已收口（2026-12-31，分支 `feat/parity-p2-f07-f12`，待合入 `main`）**：F-07/F-10 移除 `wp11-pve.json` 未消费 `bagua_activitys`（9）/`campaign_festivals`（77）与 `config.baguaActivities`（60→58 表，提交 `619b070`）；F-11 扫描 72 个 seed 确认无未消费副本并保留 `build-orange-fairy.py`/`build-anecdote-elite.py`；F-09 仅文档标记区域化/历史运营下线；F-08 完成 36 表/8,787 行全量分诊（`EQUIVALENT` 16 / `ADOPT` 3 / `DEFER` 17 / `CLEANUP` 0，提交 `008bc8b`），新建子单 [`F-08a`](./plans/PARITY-F08a-LADDER-STAMINA-RECOVERY-TASK-LIST.md)/[`F-08b`](./plans/PARITY-F08b-GUILD-MESSAGE-TYPES-TASK-LIST.md)/[`F-08c`](./plans/PARITY-F08c-BONUSLISTS-UI-TASK-LIST.md)，`craft_shop_items`（9 行）并入 F-04 评估；F-12 完成 S1 最小落地（双栈迁移 SQLite `0032`/PG `0030`、只读 state、事务幂等 3× 领奖与三箱结算 UI，提交 `b2e1fcf`） | 见 [`PARITY-GAP-AUDIT-PLANS-INDEX.md`](./plans/PARITY-GAP-AUDIT-PLANS-INDEX.md)、[`F08-WP13-UNUSED-TABLES-TRIAGE.md`](./plans/F08-WP13-UNUSED-TABLES-TRIAGE.md) 与 [`PARITY-P2-PRODUCT-DECISIONS.md`](./plans/PARITY-P2-PRODUCT-DECISIONS.md) |

---

## 三、技术债、数据解码与产品拍板尾项

| 类别 | 编号 / 主题 | 现状与收口要求 |
| --- | --- | --- |
| 数据解码 | `D-05` 剩余 12 个 `pkl` 提取脚本迁移 | `scripts/extract/build-{battle-parity,campaign-parity,formations-parity,p97-creation,p97-festivals,wp10-equipment-tech,wp12-content,wp13-guild,wp14a-godlist-world,wp14b-social-events}.py` 与 `tools/extractor/extract_p7_{pve_towers,scenarios}.py` 仍直读未解码 `raw_assets/_decoded_tables.pkl` 且对应 Zod schema 写死 `source` 字面量；需按 [`REMAINING-PARITY-AND-BACKLOG-v2.md`](./REMAINING-PARITY-AND-BACKLOG-v2.md) `D-05` 逐域独立 PR 同步切换种子、schema 与消费代码。F-08 分诊另发现 `build-wp13-guild.py` 的 `ZIGZAG_ENCODED_FIELDS` 未覆盖 `assault_shop_items`、`craftworld_bet_bonuss`、`craftworld_bet_point_params`、`craft_shop_items`、`brawl_win_spiritbonuss`、`guild_war_bonuss`；启用上述表前必须以解码真值为准。 |
| 后续分诊子单 | `F-08a`～`F-08c` 与 `F-04` 协同 | 来自 F-08 全量分诊：天梯体力恢复 `F-08a`（`ladder_stamina_recovers`）、军团日志类型 `F-08b`（`guild_message_types`）、奖励说明列表 `F-08c`（`bonuslists`）；`craft_shop_items`（9 行，含 `treasure_type=88` 天工宝具）并入 `F-04` 协同评估；另 `wave7-craft-bet.test.ts:38-51` 夹具 `BET_POINT_PARAMS` 数值与 seed 略异（rank 3=2200 vs 2400）待专项核对。 |
| 性能专项 | Three.js 0.187.0 只读巡检待跟进项 | 2026-12-31 只读巡检发现 3 项 P1（打开 `AdventurePanel` 等全屏面板未暂停 `CapitalScene`、`HeroPreview3D.tsx:383` 仍用已弃用 `THREE.Clock` 且双面透明环缺 `forceSinglePass: true`、`BattleTelegraphLayer.tsx`/`UnityVfxRuntime.ts`/`Hero3DModelFactory.ts` 部分双面透明材质缺 `forceSinglePass: true`）与 5 项 P2（主城静态阴影未设 `autoUpdate=false`、Live2D 运行时像素比与顶点上传、`OriginalFxProPlayer.ts` 贴图归属确认、`frustumCulled={false}` 集中使用、`state.clock.elapsedTime` 后续升级兼容性），留待独立性能迭代处理（未采集运行期帧率实测）。 |
| 数据清理 | `C-P2-1` 旧 raw 键清理 | `ORIGINAL_TREASURE_REWARD_SPECS` 中 26 个 `>99` 的旧 raw 键待上述 12 个脚本全部迁移后再统一清理。 |
| 产品拍板 | `B-P1-2` 赵云线 `id=9`（31 号法宝） | 已查明原版真源为 `PremiumUI.cs:6078-6090, 6656-6670`（`quest69 == 5 && VIP >= 7` 独立领子龙法宝）；当前保持主线 `totalSteps=5` 契约，待产品确认独立入口形态后接入。 |
| 产品拍板 | `Q-04` 幻境其余 3 页签 | 当前已落地 `FairySelectUI` 框架与橙将幻境（9 部）；外传幻境（37 部）、节日幻境（63 部，与 `F-10` 联动）、活动幻境（1 部）开放节奏**已拍板暂不排期（2026-12-31，随 F-10 选 A 归档）**。 |
| 产品口径备案 | `C-P1-3` `quests.id=46` `condition_type=53` | 现行实现按 2026-12-30 产品口径判竞技场前 10 名（原版 `rank_templates#10` 为声望爵位第 10 阶），如后续恢复原版需同步更新单测。 |
| 真机证据 | 阶段 7 MuMu 16 项真机验收 | 阶段 7 代码、SQLite/PG16 双栈单测与独立复验均已 `PASS` 并合入 `main`，仅余 MuMu 12 16 项真机截图证据与 `ACCEPTANCE-RECORD.md` 待补录。 |
| 资产与发版 | 旧 15 骨退场与 Android APK 重建 | 评估退役旧版 `apps/client/public/assets/models/heroes/`（396 文件）；扩展核心武将 VO（48→312 条）与 D-01 三阶立绘；发版前须重新执行 `pnpm --filter @js/client build` 并同步 `apps/client/android/` 静态资源再打包。 |
