# MEMORY.md — 项目长期记忆与决策索引

> 唯一真相源位于 `js-next/docs/MEMORY.md`（保持 ≤ 100 行精炼索引）；重大技术取舍详见 [`memory/DECISIONS.md`](./memory/DECISIONS.md)，历史阶段流水见 [`archive/`](./archive/)。

## 1. 环境与资产事实（已验证）
- **工作区与隔离目录**：`E:\google\workspace\js`（含 `raw_assets/`、`tools_3d/`、`tools_art/`、`LOCAL_NOTES.md` 本地调试备忘，不入 Git）
- **Git 主仓库**：`E:\google\workspace\js\js-next`（`https://github.com/awswt/js-next`，Public 开源仓库；`docs/` 为全项目文档唯一真相源）
- **四包 Monorepo**：`@js/shared`、`@js/server`（`:3001`）、`@js/client`（`:5173` + Capacitor 7 Android 壳）、`@js/admin`（`:5174` 独立 LiveOps Studio，线上由 `/admin` 托管）
- **MuMu 12 调试目标**：实例 `测试`（index `2`，ADB `127.0.0.1:16448`，Android 12 / WebView 110，`640×360` CSS px DPR=3）；原版包 `com.gmarksoft.JiangShen` 仅只读提取
- **本机 GPU 与本地工具**：RTX 3080 Ti 12 GB、Blender 5.3.1、ComfyUI Krea2 Turbo（`127.0.0.1:8188`）、统一美术对比验收台（`127.0.0.1:8765`）、UI 双轨 28 图审图工坊（`127.0.0.1:19528`）
- **本机 MCP 与协作路由**：REA MCP（`dotnet-unity` 反编译首选）、Context7 MCP（查框架最新 API）、DSH 主力开发 + 子智能体委派 AGY（`provider: antigravity`, `model: gemini-4-hydrogen`, `reasoning_effort: xhigh`）+ Gemini 独立审计

## 2. 当前生效的核心架构与美术结论
- **全线回归 TS 单体 + 双栈数据库**（`ADR-20261224-01`、`ADR-20261226-02`）：已终止 Java 后端迁移并清理 `js-next-server`；服务端统一 Fastify 5 + Drizzle ORM，主开发/联机标准化 PostgreSQL 16 + Redis 7，同时保持 SQLite 双端迁移同步。
- **商业化与运营后台解耦**（`ADR-20261226-03`、`ADR-20261226-04`）：法币支付通道默认 `PAYMENT_CHANNELS_ENABLED=false`（fail-closed）；旧单页 `vip-console.html` 已在 `4997204` 退役，由独立 `apps/admin` 承接，旧竖屏原型已归档至 `archive/player-mall-prototype/`。
- **UI 双轨视觉定案**（`8fca234` 已合入 `main`）：玩家端全面采用「象牙宣纸 × 琉璃星穹」亮底卷轴 + 2.5D 视差舞台（`WanbaoMallPanel` / `FestivalHubPanel`），严格通过 WebView 110 CSS 兼容门禁与零表格/零黑话门禁。
- **美术资源底座升级重构**（`ADR-20261226-05`）：由早期 Hunyuan3D 从零建模切换为**「极致原模翻新 + Blender 5.3 保骨保动画 + ComfyUI Krea2 Turbo 2× 贴图 + `unity_meta.json` 粒子/曲线回放」**（详见 `art/UNIFIED_ART_UPGRADE_PLAN.md` v2.1.0，16 批次 / 1,494 项离线生产已全绿收官）；画风沿用 D-06 裁决的 7.5 头身东方仙侠半厚涂（已废止旧全员性转条款）。

## 3. 最近里程碑与当前首要任务（2026-12-26）
- **已合入 `main`**：Phase 0–9.7（`7c641df`）、Phase 10 核心 WP23–26/WP30（`c67a6b4`）、UI 双线重构（`8fca234` / `4997204`）、美术升级 v2.1.0 与 Wave A0 基线提交（`ceff2e6` / `5282543` / `43b7c1d` / `de0d6fa`）。
- **已完成全量玩法对照只读审计**：产出 `FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md`（81 章、109 条差异 + 商城 10 项遗漏，第零章已于 2026-12-26 按零返工依赖重排）与 `AUDIT-WAVE1~5` 报告。
- **当前进度（Phase 11-A 解耦视听接入）**：Wave A1（`feat/art-integration-wave-a1`）已审计收口合入 `main`；**Wave A2（Ch.80 技能级 VFX + Ch.79 原版 88 战斗 SFX/经典怀旧 BGM 切换 + 3D 压缩规范）已在 `feat/art-wave-a2-vfx-sfx` 完成独立审计及 2 P1 + 5 P2 全部收口（typecheck / 61 文件 362 用例 / build / Debug APK 全绿；780 目录动态切分 core 2 / tiered 116 / cdn 662 严格互斥；MuMu 12 真机实证美猴王奥义 `ruyijingubang_cast`、2× 倍速战斗、怀旧配乐 `p7/audio/bgm_*.mp3` 加载与主城连续拖拽 0 误触）**，详见 `memory/handoffs/HANDOFF-20261226-WAVE-A2-DONE.md`。
- **后续任务（Phase 11-B 零返工玩法修复路线）**：Wave A2 审计合入后转入 `FULL-GAMEPLAY-PARITY-DIFF-REPORT-20261225.md` 第零章阶段 1–5（发奖与安全存档基建 → 战斗 4×4/灵兽回放并入原 Wave A3 3D 战场 → 双轨清理/养成地宫闭环并入原 Wave A4 36–47 骨全量武将升级 → 主城/军团国战/社交任务与 VO → 商城 10 项与 `v1.0.0-ts` 发版）。
- **阶段 2（Wave R2 · 战斗底座统一）已合入本地 `main` 并通过 MuMu 12 真机验收**：完成 4×4 坐标系统一（引擎/3D 舞台/竞技场底座）、`fatalGuardOnce` 与单次反击修复、原版特技覆盖率 30.4%→51.9%（735/1,415，槽位 59.4%）、阵型科技解锁链路（`tech_orig_16..23` + 每 5 级 +1 出战位）、阵容预设 WP10 装备/护符/法宝/宝石/符石与封神榜神格槽位原子换装（旧请求自动快照、旧预设保留穿戴、新预设显式 null 卸下单值槽、前导零归一化、事务入口行锁）、13+ 战斗入口灵兽参战与 `spiritActions` 音效/3D/观战全链路回放、10 灵兽真龙 + 5 UI 真龙 + 23 通用战场 + 12 核心章节（13.49 MiB 内置，单文件≤718 KB）+ 51 章节场景 CDN 索引（31.31 MiB，不入包）；Antigravity 独立审计 6 P0 / 13 P1 / 8 P2 全部收口，真机补修章节背景遮挡与 p7 并发 `SQLITE_BUSY` 409（详见 `memory/handoffs/HANDOFF-20261226-WAVE-R2-DONE.md`）。
- **阶段 3（Wave R3 · 双轨清理与战力统一）进行中**：分支 `feat/wave-r3-progression-core`（worktree `worktrees/wave-r3-progression-core`）已完成 R3-A「战力单一管道」四个切片并本地提交——S0-1 护符自身神铸特技按阶位进入战力聚合（`6f4ba27`）、S0-2 法宝自身词条属性进入战力聚合（`5c752d9`）、S0-3 灵兽专精 `spirit_spec_*` 按 WP10 词条口径进入面板 / 玩家战力 / 战斗单位（`0c27fc5`）、S0-4 全队词条加成统一挂载点 `services/team-attribute-bonuses.ts`（汇聚 `mergeWp10PropertyAttributeBonuses`，预留主城拼图 46 / 军团科技 48 / 称号 68，`b74ee90`）。**R3-A 旧双轨物理下线进行中**：S1-2 旧仙子路由 /fairies* 下线（dbee3e1，旧玩家 airyId 光环保留只读祖父兼容）；S1-3 旧护符路由 /amulets* 下线（成长面板移除旧护符页签、战力页跳转改 wp10-equipment、seed 停发旧护符；旧护符实例只读兼容，WP4 阵型预设 muletInstanceId 字段暂留）。S1-4 旧 4 槽装备下线完成（旧 /equipment* 6 条路由 404、旧神兵行囊面板与客户端旧方法删除、equipment 模态改落 WP10 炼器阁并 Lv.25 门禁、/inventory/sell 仅道具、seed 停发旧装备；typecheck 三包全绿 + phase5/audit-regressions/wp7/wp10 等 55 项服务端测试与 8 个客户端测试文件全绿）。S1-5 旧 P7 神器/宝石/符文（09/12）下线完成：删除 `routes/p7-artifact-gem.ts`、`services/p7-artifact-gem.ts`、客户端 `ArtifactGemRunePanel.tsx` 与 `p7-artifact-gem-api.ts` 及 artifact-gem 模态，`/api/v1/p7/*` 12 条路由一律 404；战力聚合移除 `p7BonusesByHeroId`/`mergeP7PercentageModifiers` 通道（`player-modifiers`/`player-state`/`battle-context`/`arena`/`wp15-social` 同步），WP4 阵容预设下线旧法宝归属绑定（请求中 `artifactId` 被忽略，旧表行不再改绑；旧装备/旧护符归属保留为祖父兼容）；`migrateDatabase` 保持 `ensureP7Schema` 建表供备份导出/恢复枚举旧表。全量验证：server 44 文件 273 项通过、client 65 文件 392 项通过、shared 32 文件 290 项通过，三包 typecheck 与 server/client build 全绿。下一步进入 R3-B 养成与核心产出闭环（07-12、31/32/36、13-17、20-27）与 R3-D 36-47 骨武将升级。
