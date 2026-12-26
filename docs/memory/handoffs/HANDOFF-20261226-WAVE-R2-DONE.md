# HANDOFF — Wave R2 战斗底座统一 + 灵兽回放 + 3D 战场（2026-12-26）

> 对应 [`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](../../FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md) 第零章 **阶段 2（Wave R2）**。
> 分支 `feat/wave-r2-battle-core`（原始基线 `cdbd919`；修复提交 `73e890a` 后已合并 `main` `de958d4`，并以 `f013f6a` 收口真机问题；本地 `main` 已同步，未 push 远端）。

## 1. 交付范围

| 章节 | 状态 | 摘要 |
| --- | --- | --- |
| 01 核心战斗引擎 | ✅ 核心修复 | 4×4 阵法棋盘统一坐标系（`resolveFormationGridCoord` → `gridRow/gridCol`）；`fatalGuardOnce` 双路径保底；特技反击与阵型/属性反击合并为单次判定；灵兽空槽过滤；报告输出 4×4 坐标 |
| 02 战斗特技系统 | ✅ 高频补齐 + 审计修复 | 当前登记已实现 effectKind 45 种（移除未完整实现却计入覆盖率的 `spec_act_skill_before_battle`）；原版 1,415 条特技覆盖率 30.4% → **51.9%（735/1,415）**，槽位覆盖 59.4%（1,078/1,814）；修复 `spec_blockbreak` 攻击方方向、`spec_modify_dam_vs_type` 近/远程双槽乘区、`spec_modify_dam_vs_school` 无目标特技漏算、`spec_stronger_death_num` param1 免伤与 fixed 乘区/固定减伤消费；同 Seed 确定性回归门禁 |
| 04 布阵与阵型 | ✅ 解锁链路 + 全入口模板 | 阵型解锁从「玩家等级投影」改为原版 `tech-tree.json` 科技节点 `tech_orig_16..23`（`FORMATION_TECH_NODES`）；阵型科技每 5 级 +1 出战位并封顶 8 人；实时 PvP 盲选 9→8 槽；实时 PvP、神将榜防守保存/挑战、好友切磋均使用真实 `formationTemplateId` 与 `formationDeployCap`；客户端缺 `techLevels` 时尊重服务端 `unlocked`，按 `baseDeploySlots + 当前阵型科技加成` 动态重算切换阵型后的出战上限；WP15 预设对决槽位改 8 槽并标注 4×4 格位 |
| 05 阵容预设 | ✅ 完整换装 + 旧存档兼容 | 预设保存/激活支持 WP10 装备/护符/法宝/符石实例（宝石随护符实例移动）；字段可空迁移 `0023` / `0021`；整份旧前端请求缺省字段自动快照当前穿戴，旧存档预设激活保留 WP10/神格；以同行 `wp10EquipmentIdsJson` 非 NULL 标记新预设，显式 `null` 可真正卸下 WP10 护符/法宝/神格，显式换装先统一释放再绑定；`godListSlotId` 前导零归一化并真实校验（槽位存在/武将适配）原子同步 `slot_equips`；阵型/预设事务入口先锁玩家行 |
| 23 灵兽参战与回放 | ✅ 全链路打通 + 审计修复 | 服务端 13+ 战斗入口传入 `spiritBeasts`；`NO_DAMAGE_HERO` 纳入 `spiritActions` 伤害；客户端统一 `PlaybackStep`（SPIRIT→HERO）；观战 B 方视角同步翻转 `spiritActions.side/spiritId/sourceId` 并补 `SpiritCastBanner`；灵兽施法音效、真实挂点蓄势、目标 `baguaRune`/锁敌圈、震屏、BUFF/RAGE 飘字、文本战报与灵兽战绩独立汇总全部接入；灵兽不再污染武将存活/MVP |
| 81 3D 战场与灵兽挂点 | ✅ 资产分档 + 共享资源保护 | 核心内置 10 只 batch_04 灵兽真龙（2.90 MiB）+ 5 套 batch_07c UI 真龙（0.34 MiB）+ 23 套通用战场（5.67 MiB）+ 12 套核心章节（4.59 MiB），合计 **13.49 MiB**（单文件最大 717.7 KB）；其余 51 套章节场景产出仓库外 CDN（31.31 MiB，32,826,884 B）且仅入 manifest 索引；`BattleSceneBackdrop` 按章节懒加载/未配置 CDN 回退通用战场；共享 GLB 与主城 PBR 材质标记防误释放；4×4 底座/脚台/站位间距修正避免穿模 |

## 2. 关键设计

- **统一 4×4 坐标**：持久化 `slot` 仍为阵型模板 `locations` 下标 `0..7`（兼容旧存档/接口）；`createBattleUnitSnapshot` 解析 `gridRow/gridCol` 写入快照与战报；旧敌方 3×3 槽位与无坐标测试数据按 `floor(slot/3), slot%3` 回退，旧战斗随机序列不变。
- **3D 舞台**：`slotToBattleWorldPosition(side, slot, gridRow?, gridCol?)` 4 排×4 路世界坐标；`BattleArena` 底座按键 `side:row:col` 高亮；`BattleUnitNode` 使用权威坐标落点。
- **灵兽回放协议**：`flattenPlaybackSteps(report)` 将每回合 `spiritActions` 置于 `actions` 之前；`DirectorFrame` 新增 `kind: 'SPIRIT'` 与 `spiritAction`；`SPIRIT_ACTION_MS=860ms` 受 1×/2×/3× 倍速缩放；灵兽模型/飘字/血量条与权威战报同步。
- **阵型科技链路**：`tech-tree.json` 的 `tech_orig_16..23` 与 8 阵一一对应（天覆 16 / 地载 17 / 龙飞 18 / 蛇蟠 19 / 风扬 20 / 虎翼 21 / 鸟翔 22 / 云垂 23）；`evaluateFormationUnlock(id, level, techLevels)` 传入 `techLevels` 时走科技解锁，未传时保留旧等级投影兼容单测。
- **旧预设兼容语义**：旧前端整份请求都不带 WP10/神格字段时按当前穿戴自动快照；新客户端显式提交任一扩展字段时缺省栏位按空处理，避免“A 接手 B 旧装备、B 缺省快照”造成重复绑定；旧存档预设激活仅重绑显式携带的栏位。
- **场景上下文显式传入**：`BattleStage.sceneChapter` / `SpectateSession.sceneChapter` 由各入口传入；非主线回放传 `null` 走通用战场，不再读取全局主线 `selectedStageId` 造成串场；WP8/劫镖/世界地图回放补 `source`、对手名、奖励与章节上下文。

## 3. 验证

- `pnpm --filter @js/shared typecheck` / `build` / `test`：全绿；**30 文件 278 用例通过，1 文件 7 用例跳过**（`wave-r2-core.test.ts` 15 用例，含覆盖率门禁 ≥50%、近远程攻击类型、格挡穿透方向、免伤/固定乘区、坐标、免死、单次反击、灵兽空槽、NO_DAMAGE_HERO）。
- `pnpm --filter @js/client typecheck` / `vitest run` / `build`：全绿；**66 文件 393 用例通过**（灵兽回放 5 用例、Ch.81 资产目录 3 用例、共享材质保护/观战翻转/灵兽音效/4×4 间距等审计回归）；Vite 生产构建成功。
- `pnpm --filter @js/server typecheck`：0 错误；全量 **43 文件通过、1 跳过，270 用例通过、4 跳过**（`wave-r2-formations` 7/7，含旧请求自动快照、旧预设保装、显式 `null` 单值卸下、前导零神格去重、槽位 9 拒绝、科技出战位与真实阵型防守摘要）。
- 资产实测：核心 50 GLB 合计 14,150,036 B（13.49 MiB，预算 ≤15 MiB；另 manifest 12,764 B），最大单文件 734,912 B（717.7 KB，预算 ≤1 MiB）；`public/assets` 无 CDN 档、无孤儿 GLB。
- 审计基准：Antigravity 会话 `890f533c-38c3-4650-824e-59de5bfc1e64` 首轮 6 P0 / 12 P1 / 5 P2 + 二次审计 1 P1 / 3 P2 已全部完成代码与回归测试收口；未执行 MuMu 12 真机回归。

## 4. 边界与后续

1. **WP13 六大国战/乱斗/天梯/积分赛/要塞/营救 3D 回放**：当前服务端这 6 条链路仍为确定性公式结算（Ch.52–56 假战斗，属阶段 4 范围），无权威 `BattleReport` 可供回放；本波已交付 WP14A 世界地图/劫镖与 WP8 将星挑战 3D 回放按钮（均接线 `openReportReplay`）。WP13 待阶段 4 接入 `simulateBattle` 后直接用同一观战会话即可回放。
2. **特技剩余 effectKind**：主要为 `additional_skill` / `normal_additional_skill` / `spec_act_skill_before_battle` 关联技能、变换形态、蓄势计数等复合机制，需阶段 3–4 配合技能/装备/星盘数据继续补齐；当前如实覆盖高频数值型 51.9%（735/1,415，槽位 59.4%）。
3. **真机 3D 场景/灵兽实机目击**：已在 MuMu 12 完成 `main` 冷登录、主城、4×4 布阵、实时 PvP 盲选、1-1 实打与 3D 回放、新号并发写与错误日志验收（详见 §6）；灵兽专属动作/音效未触发到自带灵兽实战样本，仍建议阶段 4 补一场灵兽入战回归。
4. **场景资源体积**：核心 13.49 MiB（LFS 入库）随包分发；其余 51 套章节场景 31.31 MiB 产出到仓库外 `art/asset_cdn/models/battle_scenes/campaign/` 并仅存 CDN manifest 索引，待部署侧配置 `VITE_BATTLE_SCENE_CDN_BASE`；未配置时礼貌回退通用战场，不产生本地 404 或 APK 膨胀。
5. **合入状态**：`main` 已快进同步 `feat/wave-r2-battle-core`（含 `73e890a`、合并提交 `a9ff92e`、真机修复 `f013f6a` 及本文档提交），与 `origin/main` 尚未推送；4 处重叠文件已核对为双方语义共存，未触碰 dsh 的 `feat/wave-r1-rewards-security`。

## 5. 审计问题收口对照

- **P0（6/6）**：旧前端无 WP10/神格字段保存自动快照当前穿戴，旧预设激活保留穿戴，显式换装两阶段释放→绑定；共享 GLB 与主城 PBR/命中材质标记防 `disposeObject3D` 误释放；`spec_blockbreak` 改判攻击方；`spec_modify_dam_vs_type` 按 MELEE/RANGED 分槽并乘；3D 资产核心内置 13.49 MiB + 51 套 CDN 索引 31.31 MiB，附 ≤1 MiB/≤15 MiB 门禁；观战翻转 `spiritActions.side/spiritId/sourceId` 并补横幅。
- **P1（原 12 + 二次审计 1）**：`spec_modify_dam_vs_school` 移出目标特技分支、`spec_stronger_death_num` 支持 param1 免伤、fixed 乘区/固定减伤消费、移除 `spec_act_skill_before_battle` 覆盖率虚高；神格前导零规范化去重；阵型/预设事务入口行锁；PvP/神将榜防守与挑战/好友切磋真实阵型模板+科技出战位；WP8 追加候选 slot 0..7 与真实模板；非主线回放显式 `sceneChapter: null` 防串场；灵兽独立汇总不污染存活/MVP；灵兽施法步音效不被 `action:null` 短路；灵兽真实挂点/震屏/`baguaRune`/目标锁敌圈/BUFF+RAGE 飘字/去重横幅/文本战报；4×4 排路距/底座/脚台缩放不穿模；WP8/劫镖/世界地图回放透传来源、对手名、章节与奖励；客户端权威解锁态与动态出战上限；以 `wp10EquipmentIdsJson` 非 NULL 区分新旧预设，保留单值列 `null` 的显式卸下语义并补回归测试。
- **P2（原 5 + 二次审计 3）**：`PresetTab` 标签去重前缀；`DuelTab` 旧 0/1/3 槽位改 0/1/2；`PvpPanel` 先选武将可点击空槽落位，已上阵武将下阵后清空待放置选中态；`SpiritBeastNode` 去 `setTimeout` 改帧计时并随倍速；WP8 复活接口回传 `rounds`，阵型预设 Schema 槽位收紧为 0..7；非主线回放 `arenaMood` 改读 `effectiveSceneChapter` 不再串用全局主线章节；`BattleSceneBackdrop` 卸载/切换 URL 时调用 `disposeObject3D` 释放合批几何缓冲（共享材质/贴图仍受保护）。

## 6. `main` 真机验收（MuMu 12，2026-12-26）

- **验收对象**：`main` `3eef9ff` → 真机修复 `f013f6a`；Debug APK `262,085,624 B`（SHA-256 `FAF4DFBE9F83286EB3CE801AD04D5223EC1B057462E7A27016BFE00F06892A60`），MuMu 12 `BVL-AN16 / 1080×1920 @480dpi / WebView 110`，独立验收库 `art/verify_shots/main_device.sqlite` + GM 账号，不触碰开发存档。
- **冷登录与主城**：`pm clear` 后全新登录 `gm_device`，主城 3D 仙宫与 HUD 正常渲染，无错误 Toast；服务端全程 `409=0`、`500=0`。
- **4×4 布阵**：布阵页展示 `8/8（天覆阵·4×4）`，手动保存布阵返回成功（上阵 8 人·战力 30,368,308），无底座穿模/越界槽位。
- **PvP 盲选**：实时对决好友房进入 4×4 盲选，点击已上阵“关羽”后由 8/8 降为 7/8，空槽保持暗色未进入待放置高亮态（验证 P2 已上阵下阵清空选中）。
- **征战与 3D 回放**：1-1「初入浮空岛」3★ 通关（1 回合、8/8 存活、敌方 0/2）；回放实机可见 4 名以上/完整 8 名我方武将模型、敌方 2 名模型、4×4 站位、血条与技能特效，章节场景退到远景不再遮挡棋盘。
- **真机发现并修复（`f013f6a`）**：
  1. 章节场景 `targetSize 46 / y -0.72 / z 0` 时 `chapter_chuangdifu` 高约 15m，穿过相机并遮住棋盘与武将；改为 `targetSize 40 / position [0,-5,-28]`，远景分层正常。
  2. 新号并发首屏/跳过 12 段剧情时，`p7_player_profile` / `p7_scenario_progress` 的裸 DDL 与裸写并发触发 `SQLITE_BUSY` 409；改为路由启动时建表、裸写走 `serializeWrite` 与 `withTransaction` 共用写队列。复测同场景 `409=0`。
- **其它证据**：`adb logcat` 按进程过滤无 `Capacitor/Console` / `Uncaught` / `TypeError` / `ReferenceError` / `GLTFLoader` / `FATAL EXCEPTION`；前后端全量测试 shared 278、client 393、server 270 用例全绿；截图与日志存 `E:/google/workspace/js/art/verify_shots/main_r2b_*`。
- **环境备注**：本机 Node 26 `os.userInfo()` 报 `ENOMEM` 致 `cap sync` CLI 失败；确认 `capacitor.config`/插件清单未变后，以最新 `dist` 原子替换 `android/app/src/main/assets/public` 并经 `run-android-gradle.mjs assembleDebug` 完成等价打包（Gradle 缓存放可写临时目录）。
