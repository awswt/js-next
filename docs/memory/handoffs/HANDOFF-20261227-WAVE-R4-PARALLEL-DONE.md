# HANDOFF — Wave R4 并行项交付记录（2026-12-27）

> 对应 [`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](../../FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md) 阶段 4（Wave R4）。
> 工作树 `E:\google\workspace\js\worktrees\wave-r4-city-social`，分支 `feat/wave-r4-city-social`（基线 `main 4f6e8a8`）。各功能点均已本地提交，尚未合并或推送；未触碰 `feat/wave-r3-progression-core` 工作树。

## 1. 交付状态

| 报告项 | 状态 | 提交 | 交付摘要 |
| --- | --- | --- | --- |
| 43 / 44 主城 | ✅ 并行范围完成 | `9cd37d6`、`39e3872` | 建造/升级按原版 `building_drawing`/`material` 扣材；WP12 `GET /wp12/city` 成为 2D/3D 共享状态源；25 类原版 `capital0` 建筑 GLB（25 文件，LFS 指针）落在 `models/capital/wp12/`，3D 浮空岛按放置时间顺序在外圈 9 个校验过的槽位投影真实已建建筑，带名称/等级气泡、点击打开 WP12 主城页、GLB 缺失时回退基座。旧 6 座主城地标及贴图保持不动，未伪造 WP12 与旧 6 建筑的映射，不自动补种开局建筑。 |
| 45 巡查 | ✅ 完成 | `9cd37d6` | 巡查事件接入真实 `simulateBattle` 与战报回放，不再直接发奖。 |
| 46 拼图 | 🟡 贡献对象就绪，待 R3 汇总 | `c2d61f0` | 新增 `resolveWp12PuzzleBonusContribution(templates, owned)`，按已完成拼图模板输出 `source: 'cityPuzzle'` 的纯中性属性贡献条目；最终战力挂载留给 R3 `team-attribute-bonuses.ts`。 |
| 48 军团科技 / 任务 | 🟡 科技状态与升级保留；任务配置阻塞 | — | 科技状态与升级流程已在基线并有 E2E 覆盖；未新增最终战力聚合（留 R3）。全量种子与 `raw_assets/_table_names.json` 无原版军团任务配置表（`wp13` 无任务表、`quests` 的 `idquest_type=4` 为 0 行、原版 C# UI 无可恢复表），因此未编造任务配置，4 条既有硬编码任务仍在，需原始任务配置后再替换。 |
| 52 国战 | ✅ 完成并行写链路 | `a367069` | 47 城攻城改为真实 `simulateBattle` + 战报/回放；`simulateBattle` 权威判胜负后才发奖/占城/计贡献；新增周赛季 runtime、行军/到达时限与相邻校验、占城资源懒结算（上限 100000）；新增计略卡 1–8 的打造/使用（1–5 战斗修正、6 神行、7 复苏、8 天眼，背包上限 60）、国战事件时段与个人贡献/击杀记录。保留驻防/结算及幂等重放。 |
| 53 突袭（要塞） | ✅ 完成 | `7b6a010` | 接入真实 `simulateBattle`/回放与怪物表 `assault_stronghold_monster_rates` 权威计分；忽略客户端 `boss` 覆盖，按 `boss_chance` 与权重决定 Boss/普通怪；新增阵型校验（最多 8 将、槽位 0..8、归属/阵亡/重复/费用上限）、阵亡记录与 10 金复活、10 分钟据点刷新、清完 10 据点 `finish` 进层；体力改原版 2400 初始/3600 上限/每小时 +100，不再每日重置；买体力 50 金、买双倍 100 金、复活 10 金均走 `chargeRewards` 自动消费账本并带幂等键。原版 `general_template.cost` 数据缺失，武将费用采用共享公式按品质映射并注明。 |
| 54 / 55 / 56 乱斗 / 营救 / 天梯与积分赛 | ✅ 完成 | `9cd37d6` | 四类玩法接入真实战斗、战报与 `openReportReplay` 回放；天梯保留赛季与每日奖励防重。跨服天梯独立协议不在本轮范围。 |
| 57 组队战 | ✅ 完成 | `2a8b299` | 新增赛季 runtime 与报名（≥25 级，个人/同盟，同盟报名需在盟）、五类指令 1 行军/2 攻城/7 采矿/8 锻造/11 占领（相邻/计时/倒计时落地、攻城真实 `simulateBattle` 与回合回放、守军耗尽可占领）、荣誉商店（`honor_point` 原子扣费、`advanced_material` 入账、幂等/账本）。`teamfight_points.type` 语义无可恢复配置，未伪造积分发奖，`pointGained` 保持 0。 |
| 58 跨服打造（争霸赛） | ✅ 玩家写接口完成 | `f78e596`、`94e33fb` | 新增周赛季 runtime：按状态选择原版助威类型/回合/最低够用等级加成（`craft_support_bonuss`，不扣钻石）、按回合防重与幂等、支持榜；按原版阶段报名（≥40 级，状态 2/8）及保存阵容快照（状态 2/3/8/9），快照当前阵型、战力、先手、武将数并落库。2015 年过期的竞猜窗口与未确认的旧商店/演武商店仍保留只读投影，不伪造写接口。 |
| 63 / 64 好友与声望 | ✅ 前期已完成 | `b421d84`、`b124a15` | WP15 好友合并到 WP14B 统一关系图；WP9/WP14B/WP13 声望统一到 `player_reputation` 权威口径。既有实现，本轮未改动。 |
| 65 战力拆解终校 | ⏳ 依赖 R3 | — | 等待 R3 完成拼图/军团科技/称号最终聚合后统一对齐 WP15 拆解。 |
| 66 社交活动 | ✅ 完成 | `0e196f2`、`3bbbb5b`、`d6060d4`、`c4e4795`、`1e4496e`、`4de74e6` | 每日排行读取真实同盟等级/声望；奖励统一走完整原版资源映射，未映射类型显式抛错不再静默吞奖；友情宝箱改为按原版 `ratio1..5` 权重选池、扣友情点、发真实奖励并写事件/账本；协助好友写入对方 `buddy_events` 6–9 通知与收到次数；金抽改为累计元宝消费里程碑（50/125/225/375 后每 200）与专用 `gold_consume_lotterys` 池、不重复扣金；回归礼按连续离线满 7 天判定，持久化回流资格，登录/长连接状态刷新会话活跃避免误判。 |
| 68 称号 | 🟡 条件/有效期完成，待 R3 战力 | `28dc575` | 称号按 `time_limit` 过期，过期后可重新领取、过期不可佩戴、展示有效期；条件仍按原版竞技场排名。战力加成聚合留给 R3。 |
| 78 VO | 🟡 通道完成，素材缺失 | `36eaf3c` | 显式空清单 `voice-cues.json`（0 cue/0 绑定）+ 校验脚本 + ID 解析；`AudioManager` 实现 VO 专用通道（并发 2、加载/播放失败熔断与缓存淘汰、延迟随倍速、独立音量、可见性暂停恢复、BGM 引用计数闪避、stop/dispose）；战斗帧独立触发 VO 计划。原版 C# 与 APK 无语音系统/语音表，93 个音频片段均为 SFX/BGM，无任何可还原武将语音；真实语音需外部录制并按清单绑定，当前不声称语音内容完成。 |

## 2. 验证记录

- 共享包：`pnpm --filter @js/shared run typecheck` / `build` 通过；最终定向测试 `wp13-guild-nation` 11、`wp14b-social-events` 15、`wp12-content-puzzle-bonus` 2，共 28 通过。
- 服务端：`pnpm --filter @js/server run typecheck` 0 错误；`wp13-guild-nation.e2e.test.ts` 15/15 通过（同盟/国战/突袭/乱斗/营救/天梯/积分赛/组队战/争霸赛）；`wp14b-social-events.e2e.test.ts` 12/12 通过。
- 客户端：`pnpm --filter @js/client run typecheck` 通过；`pnpm --filter @js/client run build` 通过（仅既有 chunk 体积警告）；最终定向回归 `voice-channel` 10、`wp12-capital-projection` 6、`wp14b-social-events` UI 4、`wp13-assault-api` 2 共 22 通过；本轮 `wp13-teamfight-api/ui`（5+6）与 `wp13-guild-nation-ui` 8 共 19 通过；`assets:validate-voice` 输出 `0 cues, 0 bindings`。
- 未执行 MuMu / 真机目击验收；未合并、未推送。

## 3. 剩余依赖

1. **R3 汇总**：R3 `team-attribute-bonuses.ts` 需接入 `cityPuzzle`（消费 `resolveWp12PuzzleBonusContribution`）、`legionTech`（同盟科技等级 6/7 的攻防百分比及对应基础属性口径）与 `title`（有效称号加成），随后完成 65 的 WP15 战力拆解/对比终校。
2. **48 军团任务配置**：需要原版军团任务表或服务端数据源；在拿到前不编造任务目标/奖励。
3. **78 武将语音**：需外部录音文件及正式 cue 绑定；当前仅有已测试的通道与空注册表。
4. **58 竞猜/旧商店、57 组队战积分**：原版窗口/服务端语义或配置不可恢复，暂保留只读/零发奖，避免伪造经济规则。
