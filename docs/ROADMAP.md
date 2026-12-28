# ROADMAP.md — 《将神》重制版分阶段开发路线图

> 本路线图采用 **Vertical Slice（垂直切片）** 策略，全流程采用 **DSH 主力开发 + DSH 子智能体委派 AGY（分派子任务时指定 Gemini 4 Hydrogen 模型）+ Gemini 独立审计** 模式推进。

---

## 当前总览

> **状态更新（2026-12-28 · Wave R5 / `v1.0.0-ts` 正式发版）**：
> - **阶段 1–5（Wave R1–R5）已全部合入 `main` 并打正式 Release Tag `v1.0.0-ts`**：Wave R1 发奖与存档安全（`de958d4`）、Wave A1/A2/C/D 美术与 3D 管线（`1494b1d` / `cdbd919` / `1d1fdc5` / `a7d9abb`）、Wave R3 双轨清理与战力统一（`1c39ba7`）、Wave R4 主城/军团/社交/任务与 r4-art 美术全量升级（`f4847a7`）、Wave R5 阶段 5 收口（RMB 直购礼包配置框架、至尊任务 `id=6`、星灵科技修为扣费与 760 行 `army_stars`、主城/战场 DrawCall ≤80、Chrome 110 CSS 门禁、全量无缓存门禁与 Release APK + MuMu 12 实机终验）。
> - **v1.0.0-ts 长尾追补（2026-12-28，已由主代理聚焦审计并合入 `main`，见 [`HANDOFF-20261228-STAGE5-PARITY-REMAINDER.md`](./memory/handoffs/HANDOFF-20261228-STAGE5-PARITY-REMAINDER.md)）**：~~14 全量武将表同名去重与存档映射迁移~~（`613a070`，448→421 将，见 [`HANDOFF-20261228-STAGE5-HERO-DEDUPE.md`](./memory/handoffs/HANDOFF-20261228-STAGE5-HERO-DEDUPE.md)）、~~31/32 地宫/洞天协议深度~~（`549a33c` + `129dbc6`，地宫 12 条原版协议 + 3D 战报回放 + 洞天元宝加速/突发事件，见 [`HANDOFF-20261228-STAGE5-GRAVE-CAVE.md`](./memory/handoffs/HANDOFF-20261228-STAGE5-GRAVE-CAVE.md)）、~~07–12 养成长尾~~（`fc2e4e5`，橙宝石摘除 成长值×5 / 10 元宝×6.5、法宝降级返还 90% / 10 元宝 100%，见 [`HANDOFF-20261228-STAGE5-T6A9-WP10-ORIGINAL-PARITY.md`](./memory/handoffs/HANDOFF-20261228-STAGE5-T6A9-WP10-ORIGINAL-PARITY.md)）。合入后修复 `22b3769`；全量无缓存串行门禁复跑全绿（shared 312 / server 349 / client 470 用例）。
> - **仍未做（不阻塞 v1.0.0-ts）**：131 名仅基线武将迁入共享骨架后评估退役 `models/heroes/`、其余超大前端面板渐进拆分、已合入历史分支清理（需负责人二次确认）、`v1.0.0-ts` 标签是否随长尾追补移动（待负责人确认）。
> - 下方 2026-12-26 状态块保留为历史记录，其中“进行中”事项以上述更新为准。

> **状态更新（2026-12-26 · 结合 DSH 实况重排）**：
> - **已完成并合入 `main`**：Phase 0–9.7（含 `7c641df` P9.7 全量限时/商业化活动与 126 条 `sfx_v2` 音频）、Phase 10 核心（`c67a6b4` WP23–WP26/WP30 + PostgreSQL 16 双栈迁移）、现代化手游 UI 双线重构（`8fca234` / `4997204`）、**美术资源底座离线生产全量收官（[`art/UNIFIED_ART_UPGRADE_PLAN.md`](./art/UNIFIED_ART_UPGRADE_PLAN.md) v2.1.0：16 批次 / 1,494 项全绿）** 与 **Wave A0 基线分组提交（`ceff2e6` / `5282543` / `43b7c1d` / `de0d6fa`）**。
> - **当前衔接（Phase 11-A · 解耦视听接入）**：**Wave A1（主城特效贴图纠错、batch_04 四灵兽接入、蒙皮包围盒与工坊跳转修复，`feat/art-integration-wave-a1` 提交 `c908c06` + `2c23141` + P2 收口 `d95f0ad`）已通过独立审计（0 P0 / 0 P1）且 3 项 P2 全部修复，合入 `main`**；**Wave A2（Ch.80 技能级 VFX 数据驱动目录派发与 84 套压缩资产懒加载 + Ch.79 原版 88 战斗 SFX/经典怀旧 BGM 切换 + Ch.78 VO 总线预留 + 3D 资产压缩规范）已在 `feat/art-wave-a2-vfx-sfx` 完成独立审计与全部 2 P1 + 5 P2 收口（61 文件 362 用例全绿；MuMu 12 真机实证美猴王奥义 `ruyijingubang_cast`、2× 倍速战斗、怀旧配乐 `p7/audio/bgm_*.mp3` 加载与主城连续拖拽 0 误触），具备合入 `main` 条件**（详见 [`HANDOFF-20261226-WAVE-A2-DONE.md`](./memory/handoffs/HANDOFF-20261226-WAVE-A2-DONE.md) 与 [`art/ASSET-COMPRESSION-AND-LOADING-NORM.md`](./art/ASSET-COMPRESSION-AND-LOADING-NORM.md)）。
> - **后续零返工排期（Phase 11-B · 全量玩法修复与强耦合 3D 资产合并落地）**：按 [`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](./FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md) 第零章分波推进——**阶段 1** 发奖资源底层（03）与安全/存档基建（75/76/77/67 作弊口）→ **阶段 2** 战斗 4×4 统一、高频特技与灵兽回放（01/02/04/05/23）+ 并入原 Wave A3 3D 战场与灵兽挂点（81）→ **阶段 3** 双轨清理、装备/地宫养成闭环与主角/53 将补齐（07–17/20–27/31–32/36/38）+ 并入原 Wave A4 36–47 骨全量武将升级（81）→ **阶段 4** 主城/军团国战/社交任务与 VO（43–69/74/78）→ **阶段 5** 商城 10 项补齐、WP29 性能压测与 `v1.0.0-ts` 发版（40 项 M0 分级治理）。

- [x] **Phase 0：前期规划、混合开发契约与 Skills 体系**（已完成 — 2026-12-15）
- [x] **Phase 1：Monorepo 脚手架 & 原版 APK/资产/数据表提取**（已完成 — 2026-12-16，提交 `0763800`）
- [x] **Phase 2：共享确定性九宫格战斗引擎 & 权威服务端核心**（已完成 — 2026-12-16，提交 `255a6d0` / `cf30819`）
- [x] **Phase 3：3D 浮空岛主城场景 & HUD 交互闭环**（已完成 — 2026-12-16，提交 `9ef868a`）
- [x] **Phase 3.5：整套 UI 与画风全面升级**（已完成 — 2026-12-16，提交 `7acdec9`）
- [x] **Phase 4：九宫格布阵面板 & 3D 怒气回合制战斗 & 第一章征战**（已完成 — 2026-12-17，提交 `3fb2e90`）
- [x] **Phase 5：完整养成系统与渐进 3D 角色升级**（已完成 — 2026-12-17，提交 `87fce44`）
- [x] **Phase 6：视听打磨、Android APK 封装（Capacitor 7）与一键启动交付**（已完成 — 2026-12-17，提交 `8233a13`）
- [x] **Phase 7 / 7.5：原版全量数据表、PVE 副本、神器宝石、主线剧情与图标地图补齐**（已完成并合并）
- [x] **Phase 8 / 8.5：全局 UI 重构与 259 枚道具/装备图标升级**（已完成 — `art/p8_5_icons` 259/259 全绿）
- [x] **Phase 9 / 9.5 / 9.6 / 9.7：UI 整改、原版全量玩法对齐、双轨解锁引导与限时/商业化活动及 126 条音效**（已完成并合入 `main`：`ab9db2a` / `7c641df`）
- [x] **Phase 10（WP23–WP26 / WP30）& UI 双线重构**：独立 `apps/admin` 运营后台、一体化「万宝天阁」玩家商城、PostgreSQL 16 双栈迁移与旧后台退役（已完成并合入 `main`：`c67a6b4` / `8fca234` / `4997204`）
- [ ] **Phase 11-A（Wave A2 审计与 P1/P2 已收口待合入 main）：美术底座离线生产（v2.1.0 已完工）与解耦视听接入（Wave A0/A1 已合入 main；Wave A2 已在 `feat/art-wave-a2-vfx-sfx` 完成 2 P1 + 5 P2 收口与真机全量回归）**（详见 [`art/UNIFIED_ART_UPGRADE_PLAN.md`](./art/UNIFIED_ART_UPGRADE_PLAN.md)、[`HANDOFF-20261226-WAVE-A1-DONE.md`](./memory/handoffs/HANDOFF-20261226-WAVE-A1-DONE.md) 与 [`HANDOFF-20261226-WAVE-A2-DONE.md`](./memory/handoffs/HANDOFF-20261226-WAVE-A2-DONE.md)；Wave A2 含 Ch.80 技能 VFX 数据驱动派发/分档懒加载、Ch.79 原版 88 战斗 SFX 与经典怀旧 BGM 切换、Ch.78 VO 总线预留、3D 资产 gltf-transform 压缩与按需加载规范）
- [ ] **Phase 11-B（Wave A2 完成后启动）：全量 81 章玩法对照修复（含合并原 Wave A3/A4 强耦合 3D 接入）+ WP29 性能精修与 `v1.0.0-ts` 发版**（详见 [`FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`](./FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md) 第零章）

---

## Phase 0：前期规划、混合开发契约与 Skills 体系 ✅
- [x] 探查本机开发环境与 MuMu 实例 `测试`（`127.0.0.1:16448`，`com.gmarksoft.JiangShen`）
- [x] 编写并完善 `README.md`、`AGENTS.md`、`GEMINI.md`、`SKILLS.md`、`RULES.md`、`DESIGN.md`、`ARCHITECTURE.md`、`ROADMAP.md`、`MEMORY.md`

---

## Phase 1：Monorepo 脚手架 & 原版 APK/资产提取 ✅
**开发分工**：DSH 主导脚手架与 Python 提取脚本；AGY（子智能体，模型 Gemini 4 Hydrogen）协同资产分类转换；Gemini 审计目录结构与产出完整性。
- [x] 克隆代码仓库 `https://github.com/awswt/js-next` 至 `E:\google\workspace\js\js-next`，配置 `.gitignore`（排除中间产物、原版资产与内部 `.md` 文档）并推送初始 `README.md`
- [x] 在 `E:\google\workspace\js\js-next` 创建 `pnpm` + Turborepo 结构（`apps/client`、`apps/server`、`packages/shared`、`tools/extractor`）
- [x] 编写 `tools/extractor/pull_from_mumu.py`，从 `127.0.0.1:16448` 拉取 `base.apk` 与 `external_assets/`
- [x] 编写 `tools/extractor/probe_bundles.py`，检测 `.unity3d` 包头与 `Assembly-CSharp.dll` 是否加密
- [x] 提取首批可用资源：`db_template1~3` 配置表（转 JSON）、UI 贴图、武将头像、音频与 GLB 优化管线
- **Gemini 审计门禁**：✅ 已通过（2026-12-16：`pnpm turbo run typecheck test build --force` 9/9 全绿；`@libsql/client` Windows + Node 26 冒烟通过；`seed/` 与 `extracted/` 14 项 Zod/外键单测全过；642 项 UI/音频资产落盘且 `.gitignore` 零泄漏）。

---

## Phase 2：共享确定性战斗引擎 & 权威服务端核心 ✅
**开发分工**：DSH 主力实现 `packages/shared` 战斗引擎与 `apps/server` 核心路由；AGY（子智能体，模型 Gemini 4 Hydrogen）补全集成测试；Gemini 审计公式与权威性。
- [x] 在 `packages/shared` 实现 Zod 协议、属性聚合公式、战力公式与**确定性九宫格怒气回合制战斗引擎**
- [x] 编写 Vitest 单元测试（普攻、满怒大招、横排/竖排/全体技能、暴击/格挡、同 Seed 复现）
- [x] 在 `apps/server` 搭建 Fastify 5 + WebSocket + Drizzle (SQLite) 服务端
- [x] 实现基础 API：账号注册/登录（JWT）、玩家状态拉取、领地建筑升级与收菜、九宫格布阵保存、征战发起与结算
- **Gemini 审计门禁**：✅ 已通过（2026-12-16：`pnpm turbo run typecheck test build --force` 9/9 全绿；`@js/shared` 72 项 + `@js/server` 24 项实测全过；确认零 `any`、零 `Math.random()`、全路由 Zod + SQLite 事务保护、`concurrency: 1` 串行事务与外键校验完备）。

---

## Phase 3：3D 浮空岛主城场景 & 古风 HUD（首个可见里程碑）✅
**开发分工**：DSH 负责状态管理与前后端联调；AGY（子智能体，模型 Gemini 4 Hydrogen）协同 R3F 3D 浮空岛与古风 HUD 界面（严格遵循 `SKILLS.md` 移动端横屏安全区与触控手势规范）；Gemini 审计渲染与帧率。
- [x] 搭建 React 19 + Three.js (R3F) 现代主城画布：PBR 材质地形、动态体积云海 Shader、ACES 色调映射与 Bloom 光影、丝滑阻尼拖拽/双指缩放
- [x] 挂载主城核心建筑（主殿、兵营、钱庄、灵泉、铁匠铺）与现代新国潮风格「建筑升级/一键收菜」交互面板
- [x] 实现现代重构版 HUD（借鉴原版经典布局但去繁就简，支持刘海屏安全区与 48px 触控热区）
- [x] 实装岛屿动态事件：矿镐采矿、点击秘宝开箱、点击岛上妖兽触发快捷战斗
- **Gemini 审计门禁**：✅ 已通过并提交 `9ef868a`（2026-12-16）。

---

## Phase 3.5：整套 UI 与画风全面升级（原神 / 璃月式清透二次元画风重构）✅
**规范依据**：严格遵循 [`ART_DIRECTION.md`](./ART_DIRECTION.md) 与决策 D9。
**开发分工**：AGY（子智能体，模型指定 Gemini 4 Hydrogen：`provider: antigravity`、`model: gemini-4-hydrogen`、`reasoning_effort: xhigh`）主导整套 UI 设计 Token 重构、轻量化 HUD、全屏角色舞台与三渲二昼景着色器升级；DSH 主导资产清单注册、状态联调与回归测试；Gemini 负责桌面/移动横屏双端视觉截图审计。
- [x] 重构 `apps/client/src/index.css` 与全站 UI 组件：由深青重框升级为浅昼轻雾玻璃、象牙暖金主按钮、1px 暖金细线与菱形星标，落实无套娃卡片与显式过渡动效纪律
- [x] 升级浮空岛主城 3D 画风：将天空穹顶、云海与建筑材质由偏暗写实升级为昼景晴空云海 + 三渲二（Cel-Shading / NPR）明快二次元着色，并新增 44 颗灵气光尘/绯樱花瓣粒子（InstancedMesh）
- [x] 建立统一画风的二次元角色资产管线：为首批 13 位核心武将生成统一原神/璃月风的高清立绘（`portraits/`）、1:1 正面头像（`avatars/`）与大招特写（`cutins/`）共 39 张 WebP，并支持动态兼容原版 448 条全量武将扩展；替换顶部栏原版旧头像
- [x] 实装标杆级「全屏角色展示与预览舞台」并接入底部「武将」入口（替代「即将开放」）：居中二次元立绘 + 2.5D 呼吸视差 + 60fps 阵营星轨粒子背景 + 顶部横向头像列 + 左侧轻量页签 + 右侧通透属性栏
- **Gemini 审计门禁**：✅ 已通过（2026-12-16：全量 128 项测试通过；桌面 1440×900 与移动横屏 844×390 双视口实机截图目检通过，零控制台错误、零裂图、零横向溢出）。

---

## Phase 4：九宫格布阵 & 3D 怒气回合制战斗 & 第一章征战（核心可玩闭环）✅
**开发分工**：DSH 主导战斗状态同步与章节结算；AGY（子智能体，模型 Gemini 4 Hydrogen）协同 3D 三渲二战场特效、大招二次元 Cut-in、飘字与九宫格 Pointer 拖拽；Gemini 审计战报回放一致性。
- [x] 实现九宫格拖拽布阵面板（清透玉石符文棋盘 + 二次元高清武将卡，兼容鼠标与触屏 `touch-action: none`、实时显示战力与站位提示）
- [x] 实现征战章节地图界面（首批完整还原前 2~3 个经典章节）
- [x] 实现 3D 战场场景：敌我 3×3 站位、三渲二明快战场光影、极简血条与流光怒气条
- [x] 接入 `BattleReport` 现代战斗演出播放器：冲刺前摇、命中顿帧、镜头震动与大招动态特写运镜、GPU 粒子特效、防重叠飘字、1x/2x/3x 倍速与跳过战斗
- **Gemini 审计门禁**：✅ 已通过并推送 `3fb2e90`（2026-12-17：9/9 无缓存门禁与 148 测试全绿，双视口 E2E 286/286 通过，已完成 2 项 P2 整改）。

---

## Phase 5：深度养成与经典玩法补全 ✅
**开发分工**：DSH 主力开发各养成系统后端与数据流；AGY（子智能体，模型 Gemini 4 Hydrogen）批量构建原神风全屏养成界面与渐进 3D 二次元骨骼角色接入；Gemini 分模块审计。
> **审计签收（2026-12-17）**：已完成全部开发与 Gemini 周期评审整改（懒加载分包、首屏入口 JS 2058.2 kB → 332.22 kB、3D 观战回放与 Cut-in），并通过 Gemini 独立审计修复 3 项 P1 / 2 项 P2 缺陷，已提交 `87fce44`（20 文件 / 167 测试全绿）。

- [x] **总体方案（P5-0）**：`game-config.json`、`star-spirits.json`（6 行）、`tech-tree.json`（7 行）配置驱动 + Zod 校验；30 个 `/api/v1` 新接口服务端权威结算，养成接口 JWT 鉴权。
- [x] **武将系统与 3D 角色升级（P5-1 / P5-1b，3D 资产按裁定延后放行）**：聚贤馆全屏立绘抽卡演播（双卡池 / 保底 / 十连必得 / 重复转碎片）、在 Phase 3.5 全屏角色舞台上补全升级/升星突破/将谱图鉴交互；云策、赵云、貂蝉接入由 `scripts/build-hero-glb.mjs` 程序化生成的带骨骼层级与动画片段的三渲二 `.glb`（非原版提取、非 AI 重绘贴图，构建前 `prebuild` 自动重建；**Gemini 裁定本阶段作骨架占位保留、不阻塞 Phase 5，后续统一走高质量三渲二资产管线替换**），武将面板「3D 形象」页签支持 360° 旋转预览。
- [x] **装备系统（P5-2）**：穿戴/卸下、强化、洗练（词条池 + 锁定加价）、背包整理与出售、一键装备。
- [x] **星灵与护符（P5-3）**：6 个星灵节点星座点亮连线界面与进阶、5 个护符实例穿戴并经服务端属性汇总生效。
- [x] **科技树与灵兽（P5-4）**：7 项科技研习升级、5 只灵兽派遣助战，光环加成经 `player-modifiers`/`battle-context` 进入战斗。
- [x] **神将榜异步 PK（P5-5）**：真实玩家 9 槽防守阵容、5 名 NPC 镜像、挑战换位（保持「仅可打排名更高者」既有服务端规则）、每日排名奖励、历史战报；挑战与历史战报「3D 回放」经 `SpectateBattleOverlay` 播放 3D 战斗舞台 + 立绘 Cut-in + 权威结算。
- [x] **实时 WebSocket 在线 PK（P5-6，3D 回放已接入）**：随机匹配 / 好友房（6 位房间号）、30s 盲选调阵互不可见、超时自动补齐、服务端同事务双方权威结算与断线清理；结果页「3D 回放」由 `spectate.ts` 的 `toViewerPerspective` 做 B 方视角翻转后播放同一份权威战报，含 3D 舞台 / 立绘 Cut-in / HUD / 结算 / 重播 / 文本战报抽屉兜底（`BattleCutin.tsx` 与 `BattleOverlay` 共用）；双 WS 客户端服务端测试 + 桌面房主/手机横屏客机真实双端 E2E 覆盖。
- [x] **社交与日常（P5-7）**：世界聊天（历史 / 限流 / 广播 / 落库）、每日签到（复用既有 checkin API 并在社交面板整合入口）、福利成就、5×5 秘宝迷宫（每日 8 步持久化）、三档镖车押镖与劫镖。
- [x] **QA（P5-QA）**：`typecheck` 4/4 / `test`（20 文件 167 用例）/ `build` 3/3 全绿；功能回归 E2E 与 3D 回放专项 E2E 46/46 通过；已完成 Gemini 终审并提交 `87fce44`。

---

## Phase 6：视听打磨、Android APK 封装与一键交付 ✅
**开发分工**：DSH 负责音效接入、GM 台与存档导入导出；AGY（子智能体，模型 Gemini 4 Hydrogen）负责 Capacitor Android 壳工程与 Gradle 打包；Gemini 在 MuMu 模拟器 `测试` 上完成终验。
- [x] 接入原版提取的背景音乐与打击/点击音效（含音量控制）——AudioManager/设置面板与客户端单测完成。
- [x] 内置可开关的 **GM 怀旧调试台** + **一键导出/导入存档 JSON**——服务端权威指令 + 归属校验 + 真实浏览器导出/改动/导入回滚闭环已验证。
- [ ] 使用 **Capacitor 7** 封装 `apps/client` 为横屏全屏 Android APK（支持在登录页切换本地/联机服务器地址），并在 MuMu 实例 `127.0.0.1:16448` 上安装实测——Debug/Release APK 已构建；MuMu 已实测横屏、登录、主城、设置 WS 连接与返回键关闭弹窗；完整战斗/大招/GM/存档实机逐项点验留待 Gemini 终验。
- [x] 提供 `docker-compose.yml`（支持切换 PostgreSQL + Redis 部署到公网云服务器供多人跨网 PK）与 Windows 一键启动脚本（`start-jiangshen.bat`）——SQLite 与 PG16+Redis7 两套栈均实跑通过；Redis 目前仅探活/健康展示，不承担 WS 跨实例广播；bat 仅干跑自检。
- **Gemini 终验门禁**：✅ 代码层审计与 2 P1 / 3 P2 缺陷修复已通过（2026-12-17：`pnpm -r typecheck` 3/3、`pnpm -r build` 3/3、全量 Vitest 24 文件 212 用例全绿，含存档不级联清库与生产模式 HMAC 签名防篡改回归测试）；MuMu Release APK 与完整实机手测移交 Phase 6.5 闭环。

> **Phase 6 审计签收状态（2026-12-17，Gemini 代码层签收）**：全部 P6-1～P6-4 及 5 项审计修复已通过无缓存门禁（shared 72 + client 61 + server 79 = 212 通过，server 4 条 PG 集成用例默认按环境变量跳过）并提交 `8233a13`；遗留实机终验与品质精修已移交 Phase 6.5。

> **2026-12-18 至 2026-12-19 美术、音频与全量进展**：
> - `f78cf98`：配置 Git LFS 跟踪 `apps/client/public/assets/` 与 `anime-heroes/`（618 个指针），完成 15 骨基线重导、`sfx_v2`/`bgm_v2` 无缝循环接入与 395 显式 VFX/音频档案；
> - `f0293ab` & `fe5a830`：交付全量 395 将 2D WebP 资产（1,185 张三阶立绘 + 395 张头像 + 70 张 Cut-in）并完成 165 名将兵器/视角重绘及全身舞台 UI 升级，`verify_2d_assets.py --strict` 全绿（`pHash min_dist=12, violations=0`）；
> - `0b1e07d`：完成全量 395 将 3D 15 骨动画 GLB（`verify_phase1_glb.py` 395/395 PASS、`verify_phase4_anim.py` 126 GOLD+ 全绿）、24 份原版升级 Pro VFX 与 `ultra` 黑屏修复、75 章/450 关（70 主线 + 5 秘境试炼）与建筑 Lv.30/15 项成长解锁，并完成 203.7 MB Debug APK MuMu 实机验证；详情见 [`art/STATUS_REPORT.md`](./art/STATUS_REPORT.md) v1.0。

---

## Phase 6.5：正式发版终验与品质精修
**启动交接单**：[`PHASE6_5_KICKOFF_HANDOFF.md`](./PHASE6_5_KICKOFF_HANDOFF.md)
- [ ] **P6.5-1 MuMu Release APK 实机终验**：用含 Phase 6 审计修复的最新构建重出 Release APK，在 MuMu (`127.0.0.1:16448`) 安装实测冷启动、完整 3D 战斗大招 Cut-in、音频播放、GM 台、存档导出/导入（含生产签名验签）及 `adb logcat` 零致命异常巡检。
- [ ] **P6.5-2 Docker 镜像重建与一键脚本实跑**：基于修复后源码重建 `server`/`web` 镜像，补测经 nginx 带 Bearer/query token 的 `/ws` 实时 PK 长连接与 PG 集成测试（4/4），并完成 `start-jiangshen.bat` 真实启动体验验证。
- [x] **P6.5-3 P5-1b 高质量三渲二 3D 骨骼角色替换**：已于 `0b1e07d` 通过 Hunyuan3D + Blender 16 并发 Turbo 完成全量 395/395 将 15 骨骨骼与 5-clip 动画 GLB 正式替换（`verify_phase1_glb.py` 与 `verify_phase4_anim.py` 全绿，MuMu 实机验证通过），后续仅按需针对个别旗舰神将做精修。
- [ ] **P6.5-4 渲染性能与代码债精修**：优化主城场景 DrawCall（当前约 151 → 目标 ≤ 80），拆分超 400 行前端大组件（如 `GmConsolePanel.tsx` 614 行等）。
- [ ] **P6.5-5 多实例横向扩展（可选）**：如公网部署需多 server 实例，基于现有 Redis 连接补齐 WS 跨实例 pub/sub 广播与房间粘性路由。
- [ ] **P6.5-QA 正式发版签收**：完成全量无缓存门禁、实机录屏/截图与最终发布 Tag 交付。

---

## Phase 9.7：限时运营活动全量对齐与原版遗留收口（开发完成，待独立审计）🟡
**执行依据**：[`P9.7-LIMITED-EVENTS-AND-PARITY-PLAN.md`](./P9.7-LIMITED-EVENTS-AND-PARITY-PLAN.md)
- [x] **WP16–WP18**：42 张限时/商业化表（21,409 行）全量幂等入 seed；支付开关默认 fail-closed、受信回调与 GM 窗口控制、限时商店、圣诞/春节/庆典抽奖、首充/基金/礼包/团购/消费/神将/皇彩活动与客户端面板接通。CDK 模板禁止按模板 ID 直领，统一走官方 CDK 兑换。
- [x] **WP19**：88 条原版战斗 SFX 转 MP3，`sfx_v2` 达 126 条；`skill_sounds` 291/291 与磁盘清单对齐。
- [x] **WP20**：统一原版 `treasure_types` / 扩展资源映射，`Reward` 支持权威钱包货币；WP12 玩家侧“仅记录不发奖”兜底清零，未映射集合为 0。
- [x] **WP21**：`create_namess(319)` / `create_eventss(34)` 接入随机起名、改名与登录播报；关羽/杨戬/赵子龙/斗姆元君四链 24 阶与赵子龙精彩活动资源/积分闭环接通。
- [x] 双端 schema/migration（SQLite `0020_p9_7_*`、PG `0018_p9_7_*`）与真实元宝消费流水接线；月/日/窗口、并发团购、幂等与周期防重领获专项回归。
- **开发侧门禁（2026-12-23）**：`pnpm -r typecheck` 通过；shared 270、server 242（4 条外部 PG 集成跳过）、client 318 测试通过；`pnpm -r build` 3/3 通过；P9.7 全阶段审计 `ok=true`、0 errors；`git diff --check` 通过。
- [ ] **独立审计与真机门禁**：待 Gemini 独立复核 diff/门禁/安全边界，并在 MuMu 12 WebView 110 完成 P9.7 面板、零 Console 错误与零死按钮验收。
