# MEMORY.md — 项目长期记忆与决策日志

> 由 Gemini（任务审计）与 DSH / AGY 共同维护。仅记录已验证的环境事实、关键架构决策与里程碑进展。

## 环境与资产事实（2026-12-15 已验证）
- **规划文档与原始资产目录**：`E:\google\workspace\js`
- **Git 代码仓库目录**：`E:\google\workspace\js\js-next`（`https://github.com/awswt/js-next`）
- **MuMu 模拟器实例**：`测试`（index `2`，ADB `127.0.0.1:16448`，Android 12）
- **原版 APK**：`com.gmarksoft.JiangShen`（`base.apk` 约 350 MB，Unity3D + Mono + `libsecsdk.so`）
- **原版外部资源**：`/sdcard/Android/data/com.gmarksoft.JiangShen/files/assets/`（含 `db_template1~3.unity3d`、`capital0`、`char_model` 等 23 个子目录）
- **本机工具链**：Node.js `v26.13.1`、`pnpm`、Python `3.13.7`（`E:\google\workspace\js\.venv` 已装 `UnityPy`）、Git `2.46.0`、Java、Docker、ADB
- **本机 MCP 与 Skills**：
  - **REA MCP**（已含 `dotnet-unity` bundle，反编译 `Assembly-CSharp.dll` / `dbdata.dll` / `libsecsdk.so` 时必用，勿手写临时 Python IL 解析脚本）
  - **Context7 MCP**（查 Three.js/R3F/Fastify/Drizzle/Capacitor 最新文档）
  - **DSH 预设与技能**：已安装定制版 `awswt/dsh-game-studio-presets`（37 个游戏工作室技能在 `~/.dsh/game-studio-skills/` + 25 个 Three.js/WebGPU/3D 技能在 `~/.dsh/skills/`），`game-studio` 总控预设已全量挂载
- **Phase 1 探测已验证事实（2026-12-16）**：
  - `raw_assets/external_assets/` 下的 `db_template1~3.unity3d` 与 `ui_*.unity3d` 均为**未加密** `UnityWeb`，`UnityPy` 可直读；`db_template1~3` 内为 Protobuf 二进制数据（APK 自带 `dbdata.dll`、`DBTSerializer1~3.dll`、`protobuf-net.dll`）。
  - 3D 模型/场景等 2945 个资源包位于 `raw_assets/apk_unpacked/assets/AndroidAssets/`（而非全部在 `external_assets/` 下）。

## 架构与协作决策
- **2026-12-15（协作模式更新）**：确立 **DSH 主力开发 + DSH 子智能体委派 AGY（分派子任务时指定 Gemini 4 Hydrogen 模型）+ Gemini 任务审计** 的工作流。
- **2026-12-16（AGY 委派模型规范，2026-12-17 表述修正）**：DSH 通过原生 **`subagent` 子智能体工具** 向 AGY 分派子任务时，必须指定模型为 **Gemini 4 Hydrogen（Antigravity / agy CLI）**：`provider: antigravity`、`model: gemini-4-hydrogen`、`reasoning_effort: xhigh`（extra high）。`dsh-agy-link` 插件的 `agy acp` 只是其内部传输层，DSH 侧不存在单独的“ACP 调用入口”；DSH「设置 → 插件 → 子智能体」中的“子智能体默认模型”已设为 **Gemini 4 Hydrogen · Antigravity (agy CLI)**（已写入 `AGENTS.md` 5.3 节）。
- **2026-12-15（技术栈与双端目标）**：全栈 TypeScript Monorepo（Vite 6 + React 19 + Three.js WebGL2 稳定基线 + R3F + Tailwind 4 + Zustand / Fastify 5 + `@fastify/websocket` + Drizzle `@libsql/client` / Python 3.13 + UnityPy），Phase 6 通过 Capacitor 7 打包 Android APK 适配模拟器/真机。
- **2026-12-16（决策 D9：整套 UI 与画风全面升级）**：经用户确认，全项目整套 UI 与 3D 画风由 Phase 3 初期偏深青厚重风格全面升级为 **原神 / 璃月式清透二次元东方幻想风格**（详见新增总规范 `ART_DIRECTION.md`）。核心落地拆为独立里程碑 **Phase 3.5**：全站 UI 轻量化重构（浅昼轻雾玻璃 + 象牙暖白详情层 + 1px 暖金细线 + `gemini-frontend-design` 克制红线）、主城 3D 昼景三渲二（Cel-Shading / NPR）着色重构、首批 13 位核心武将统一高清二次元立绘/头像/大招特写重绘、以及原神风全屏角色展示舞台；3D 角色沿双轨路线在 Phase 5–6 对核心角色渐进升级为带骨骼的三渲二 `.glb` 模型。
- **2026-12-15（实施计划审计定稿）**：锁定九宫格 `rank`/`lane` 命名、P1-1 `@libsql/client` 冒烟校验、PVP 20 回合超时裁决链，同步写入 `ARCHITECTURE.md`（早期详案 `IMPLEMENTATION_PLAN.md` 已在 Phase 6 完成后清理）。
- **2026-12-18（美术音频全量整改与 Git LFS 裁决）**：创意总监与负责人拍板全量 395 将分档投入（BLUE/PURPLE 可复用共享库+个人化变体，GOLD 待机+绝技专属，RED/GOD 五条全专属）、强制标准 15 骨、原版参考升级重构禁直接入包、手游双轨 2D 规格，并采用 Git LFS 跟踪生产衍生资产（`apps/client/public/assets/` 与 `anime-heroes/`）。
- **2026-12-19（仓库开源公开与文档整理）**：GitHub 仓库 `awswt/js-next` 转为 Public 开源；清理 Phase 2–6 已完成历史交接单与过期预研文档，将工程、策划、美术与音频文档统一同步至 `js-next/docs/` 并补齐 `LICENSE`（MIT）与开源社区指南；原版逆向提取产物（`raw_assets/`、`data/tables/extracted/`）仍严格隔离不入库。
- **2026-12-19（武将视觉资产管线落地）**：确立「美术工坊离线生产 → 审核通过后导出运行包 → `js-next` 导入器校验投放并生成唯一索引 → 客户端按外置策略选型、缺席自动降级」边界；插件新增 `builtin_runtime_bundle`，真实走通 `hero_gen_1208@rev-6ba12d222ca0` 的 2D/3D 运行包导出与导入；Live2D 真实渲染适配器尚未接入（当前可缺席并降级，见 `art/hero-visual-pipeline.md`）。

## 里程碑进度
- **Phase 0（前期文档与规划）**：已完成（2026-12-15）。
- **Phase 1（脚手架 + 原版拉取探测与提取）**：已完成（2026-12-16，Gemini 独立审计 PASS）。
  - Monorepo 骨架（`@js/shared` / `@js/server` / `@js/client`）、7 张配置表 Zod Schema、`data/tables/seed/` 脱敏基线、原版只读拉取/探测/首批提取脚本（`tools/extractor/`）均验收通过。
  - **D1 决策已实测锁定**：`@libsql/client 0.18.0` 在 Windows + Node `v26.13.1` 下 WAL 模式与事务提交/回滚冒烟通过，Phase 2 直接使用 `@libsql/client` + `drizzle-orm/libsql`。
  - **提取产出**：`data/tables/extracted/` 7 张表（31 将 / 3165 技 / 18 关 / 6 建筑 / 64 道具 / 24 星灵 / 34 科技）通过 Zod 校验；`apps/client/public/assets/` 产出 642 项（549 WebP 贴图 + 93 原版 MP3 音频）；`gltf-transform 4.5.1` 可用（待 AssetRipper 导出 `.glb` 后重跑）。Phase 2 默认沿用 `data/tables/seed/`。
- **Phase 2（共享确定性九宫格战斗引擎 & 权威服务端核心）**：已完成（2026-12-16，Gemini 独立审计 PASS）。
  - `@js/shared`：Mulberry32 确定性 PRNG、属性/战力/经济公式、九宫格怒气回合制战斗引擎（72 项单测全绿，含 58 项引擎边界测试）与统一 REST/WS Zod 协议。
  - `@js/server`：Drizzle 12 表 + `@libsql/client` 单连接串行事务（WAL + FK）、不可变配置表加载器、`/api/v1` 鉴权/玩家/领地/布阵/征战路由与 `/ws` 实时通道骨架（24 项集成与回归测试全绿）。
- **Phase 3（3D 浮空岛主城场景 & HUD 交互闭环）**：已完成并提交 `9ef868a`（2026-12-16，审计通过）。
- **Phase 3.5（整套 UI 与画风全面升级：悬空仙宫 + 清透 UI + 三阶角色舞台）**：已完成并提交 `7acdec9`（2026-12-16，全量门禁与双端实机验收通过）：低角度广角电影级悬空仙宫（九柱盘龙白玉主殿、鎏金重檐歇山顶、青铜风铃、朱红灵幡、千年灵藤、白玉长阶与幽蓝长明灯、玄铁锁链浮空剑峰、东方迎客古松、殿基飞瀑、振翅仙鹤、绕柱灵蝶与金色体积光柱）、全站 UI 与轻量化 HUD 重构、首批 13 位核心武将 39 张二次元 WebP 与支持初阶/升阶/封神三阶切换的全屏角色展示舞台（V3 成年女性性感御姐全身标准已锁定于 `ART_DIRECTION.md`，待生图配额冷却后重绘替换）。
- **Phase 4（九宫格布阵 & 3D 怒气回合制战斗 & 第一章征战）**：已完成并推送 `3fb2e90`（2026-12-17，Gemini 独立审计通过，9/9 门禁 + 148 测试 + 双视口 E2E 286/286 全绿，完成 `SceneErrorBoundary` 与 StrictMode 释放 2 项 P2 修复）。
- **Phase 5（完整养成系统 + 联网 PK + 社交日常）**：已完成并提交 `87fce44`（2026-12-17，Gemini 独立审计通过，完成 `React.lazy` 分包及神将榜/实时 PK 3D 观战回放接入，修复 3 P1 / 2 P2 缺陷，20 文件 / 167 测试全绿）。
- **Phase 6（视听打磨、GM/存档、Capacitor 7 Android 壳、PG/Redis Docker 部署）**：已完成并提交 `8233a13`（2026-12-17，Gemini 代码层审计通过，修复存档级联清库与 HMAC 防篡改签名等 2 P1 / 3 P2 缺陷，24 文件 / 212 测试全绿）；MuMu Release APK 实机终验、Docker 镜像重建与 P5-1b 品质升级移交 [`PHASE6_5_KICKOFF_HANDOFF.md`](./PHASE6_5_KICKOFF_HANDOFF.md)。
- **美术、音频与全量内容升级（2026-12-18 至 2026-12-19，已提交 `f78cf98` / `f0293ab` / `fe5a830` / `0b1e07d`）**：
  - 提交 `f78cf98`：建立 `art/` 文档体系、395 将设计卡与音频档案单一事实源（`hero-design-cards.json`）、15 骨重绑 13 核心武将、8 武器家族动作库、`sfx_v2` 38 + `bgm_v2` 9 无缝循环接入、`hero-vfx-profiles` 395 显式档案，并启用 Git LFS（618 个 LFS 指针）；
  - 提交 `f0293ab` & `fe5a830`：全量 395 将 2D WebP 资产（1,185 张三阶立绘 + 395 头像 + 70 Cut-in）与 165 名将规范兵器/视角重绘及全身 `HeroStagePanel` 落地，`verify_2d_assets.py --strict` 通过（`pHash min_dist=12, violations=0`）；DSH 在本地 `raw_assets/original_motion_fx_baked/` 完成 3,533 个原版参考 GLB / 4,347 个 FBX 烘焙（仅本地参考，不入库）；
  - 提交 `0b1e07d`：全量 395/395 武将 15 骨 5-clip 动画 GLB 交付与机检双 PASS（`verify_phase1_glb.py` 395/395、`verify_phase4_anim.py` 126 GOLD+ 7,875 对全绿）；升级 24 份原版 Pro VFX（`OriginalFxProPlayer.ts` + NaN-safe Bloom 黑屏根治）；从原版解码表迁齐 70 章主线 + 5 章秘境试炼（75 章 / 450 关、建筑 Lv.30、上阵 9 人、15 项成长解锁）；203.7 MB 完整 Debug APK 已通过 MuMu 真机终验（`art/STATUS_REPORT.md` v1.0、`art/audits/AUDIT_2026-12-18_美术音频资产独立审计.md` v1.9）。
  - 文档开源同步：已提交 `25f421f`，清理 Phase 2–6 历史交接单及过期预研文档，补充 MIT `LICENSE` 与开源指南并将全部非逆向资产文档收录至 `js-next/docs/`。
- **2026-12-19（视觉资产管线补强，待 Gemini 审计）**：新增美术工坊运行包导出器与项目配置、共享 Zod 契约、`tools/art-ingest` 导入器及单测、客户端索引/选型/可缺席 Live2D 宿主/GLB 缓存接入；补齐战斗特效缺席容错（`VfxIsolationBoundary` 仅隔离特效子树、`BattleVfxLayer` 帧更新熔断、`OriginalFxProPlayer` 缺包/解析/同步加载异常安全跳过，`vfx-resilience.test.ts` 3 项回归）；`hero_gen_1208` 实测导出导入通过，`typecheck`/`test`（客户端 22 文件 118 项）/`build` 全绿。
- **2026-12-23（Phase 9.7 开发侧收口）**：42 张限时/商业化表（21,409 行）与 2 张创角表（353 行）全量迁入 seed；WP16–WP21 服务端/客户端闭环完成。支付通道统一 fail-closed（`PAYMENT_CHANNELS_ENABLED` 仅 `true`/`1` 开启）；法币订单保持 `pending` 直至 `X-Payment-Callback-Secret` 受信回调同事务履约，SKU 价格由服务端决定；CDK 模板不再支持按模板 ID 直领。新增 `player_consume_ledger` 真实元宝扣费接线，月/日/活动窗口与团购计数采用周期/原子语义。开发侧验证：`pnpm -r typecheck` 通过，shared 270 / server 242（PG 外部集成 4 跳过）/ client 318 测试通过，`pnpm -r build` 通过，P9.7 审计 `ok=true`；待 Gemini 独立审计与 MuMu 12 WebView 110 真机验收。
- **2026-12-24（Phase 10 TS 单体收口、统一 GM 后台与内置横屏玩家商城验收）**：终止 Java 迁移路线并记入 `docs/memory/DECISIONS.md`（ADR-20261224-01）。完成 WP23（商城/支付/CDK 核对，28/28 通过）、WP24（`lib/admin-auth.ts` 统一鉴权与共享限流桶）、WP25（双端迁移 `0021`/`0019`、全链路封禁拦截、`wsHub.kickPlayer`、审计脱敏、邮件广播/公告/热配置乐观锁/CDK 批次/VIP 试算/冠名审核 API）、WP26（`/admin` 与 `/admin/vip` 八页签控制台，CSP + `no-store` + `textContent` 防 XSS）、WP30（双端迁移 `0022`/`0020`、`apps/client/src/ui/panels/mall/` 深墨鎏金横屏直嵌商城，无 iframe/无品牌残留）。实测通过：三包 typecheck 与 server/client build 全绿；服务端 7 文件 37/37 + 客户端 4 文件 24/24 + **真实 PG 16 集成测试 4/4（≥155 张表，含 P10 新 8 表）**；**Release APK（213.88 MB）构建安装 MuMu 12（WebView 110.0.5481.154.1）冷启动 `ZERO_FATAL`**；**`640×360` 横屏 Edge CDP 六页签全绿（`scrollW=536 === clientW=536`，零报错、零 HTTP 失败）**。待人工确认：WP29 清理旧分支与 `js-next-server`/`player-mall-prototype`、发 Release Tag。
- **2026-12-25（UI 双线重构完成与真机终验通过，分支 `feat/ui-redesign-dual-track`）**：完成 Track A（波次 A1 象牙宣纸令牌与 7 个 `ui/kit` 器物组件、全仓去表格/原生控件/工程黑话门禁 `ui-modernization-guard.test.ts`；波次 A2 一体化「万宝天阁」`mall-v2/`、整合「盛典活动中心」与鎏金砸蛋舞台 `events-v2/`、2.5D 聚贤馆退场 `P5Shell`/`P5Chip`、流水迁入 `PlayerHubPanel`、招财挂顶栏铜钱弹层 Sticky Footer、扩容挂装备行囊；波次 A3 八维战力罗盘+短板直达、将星录空间化、`Wp13` 拆双大厅）与 Track B（独立 `apps/admin/` LiveOps Studio 8 大运营域，`/admin` 托管、`script-src 'self'` CSP、`/admin/vip` 302 兼容，保留 `vip-console.html` 兜底）；顺带修复 `apps/server/src/lib/auth.ts` SQLite `requireAuth` 并发 `TRANSACTION_ACTIVE` 500 及 `campaign.ts` 唯一约束转 `409`。**MuMu 12 调试包（`com.jiangshen.game`）完成 5 轮 `640×360` CDP 回归 + `adb screencap` 硬件层核验**：CDP 抓图纯深蓝底已实锤为未捕获硬件 GL 层，真机显存截图确认主城 3D 浮空岛渲染正常（7.8/10）。本地 `:3001` PostgreSQL 后端保持在线，待人工拍板合入 `main` 与后续美术/数据清理。
