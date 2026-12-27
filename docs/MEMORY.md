# MEMORY.md — 项目长期记忆与决策索引

> 唯一真相源位于 `js-next/docs/MEMORY.md`（保持 ≤ 100 行精炼索引）；重大技术取舍详见 [`memory/DECISIONS.md`](./memory/DECISIONS.md)，剩余差异与未落地玩法见 [`REMAINING-PARITY-AND-BACKLOG.md`](./REMAINING-PARITY-AND-BACKLOG.md)，历史文档见 [`archive/`](./archive/)。

## 1. 工作区、原版真源与环境事实（2026-12-27 实证）
- **Git 主仓库**：`E:\google\workspace\js\js-next`（`https://github.com/awswt/js-next`，Public 开源；`docs/` 为权威文档唯一入口）
- **四包 Monorepo**：`@js/shared`、`@js/server`（`:3001`，36 路由 / 56 服务 / 125 张双栈 Schema 表）、`@js/client`（`:5173` + Capacitor 7 Android 壳，82 面板）、`@js/admin`（`:5174` 独立 LiveOps Studio，线上由 `/admin` 托管）
- **原版解包检索仓（首选逻辑与配置真源）**：`E:\google\workspace\js\js-origin`（551 张设备热更与 APK 配置表、`tables.sqlite`、8,242 个 C# 文件、2,598 个 Java 文件、38 模块索引 `docs/MODULES.md` 与检索脚本 `scripts/08_find.py`）
- **美术烘焙对照仓（只读不改）**：`E:\google\workspace\js\raw_assets`（保留已烘焙 3D/动效与概念图，仅作对照参考）
- **工作区本地目录（不入 Git）**：`E:\google\workspace\js` 下的 `art/`、`tools_3d/`、`tools_art/`、`LOCAL_NOTES.md`、`worktrees/`
- **MuMu 12 调试目标**：实例 `测试`（index `2`，ADB `127.0.0.1:16448`，Android 12 / WebView 110，`640×360` CSS px DPR=3）；原版包 `com.gmarksoft.JiangShen` 仅只读提取
- **本机算力与工具链**：RTX 3080 Ti 12 GB、Blender 5.3.1、ComfyUI Krea2 Turbo（`127.0.0.1:8188`）、美术对比验收台（`127.0.0.1:8765`）、UI 审图工坊（`127.0.0.1:19528`）、REA MCP、Context7 MCP
- **三方协作模式**：**DSH + Codex + Antigravity**（详见 [`AGENTS.md`](./AGENTS.md)）；全量单测必须单包串行且 `--maxWorkers=2`，禁止多包并行拉满本机 CPU

## 2. 当前生效的核心架构与美术结论
- **TS 单体 + PG16/SQLite 双栈**（`ADR-20261224-01`、`ADR-20261226-02`）：统一 Fastify 5 + Drizzle ORM，主开发与联机标准化 PostgreSQL 16 + Redis 7，双端迁移 `drizzle/`（26 条）与 `drizzle-pg/`（24 条）同步维护。
- **商业化 Fail-Closed 与后台解耦**（`ADR-20261226-03`、`ADR-20261226-04`）：`PAYMENT_CHANNELS_ENABLED=false` 默认关闭；独立 `apps/admin` 承接运营配置，玩家端统一为 `WanbaoMallPanel` + `FestivalHubPanel`（亮底卷轴 + 全局 16:9 横屏画框，通过 WebView 110 兼容与零表格/零黑话门禁）。
- **全量内置极致原模翻新资产**（`ADR-20261226-05` + 2026-12-27 全量入包决策）：切换为「极致原模翻新 + Blender 5.3 保骨保动画 + ComfyUI Krea2 Turbo 2× 贴图 + `UnityVfxRuntime` 粒子曲线回放」，延续 D-06 区分男女的 7.5 头身东方仙侠半厚涂画风（已废止旧全员性转条款）；APK 不设硬体积上限，采用全量压缩内置 + 运行期按需解码释放策略。
- **当前运行期资产实盘**：448 武将、3,360 技能、75 章 450 关；63 套章节战场（35.9 MB）+ 23 套通用战场（5.67 MB）全量内置；780/780 套 VFX 全量压缩内置（`tier-core=2 / tier-tiered=778 / tier-cdn=0`）；136 套 36–47 骨共享骨架全绿（`RUNTIME_EXCLUDED_RIG_STEMS` 为空）；主城 61 个模型文件含 14 初始地块与 10 座外环景观建筑；主角四形态 8 张独立立绘与 28 枚基础货币/道具图标补齐；Debug APK 约 481.24 MB。

## 3. 当前主线进度与下一步（2026-12-27）
- **已全部合入 `main`（`f4847a7`）**：Phase 0–10、阶段 0（Wave A0/A1/A2/C/D）、阶段 1（Wave R1 发奖与安全基建）、阶段 2（Wave R2 4×4 战斗统一与灵兽回放）、阶段 3（Wave R3 双轨物理下线、战力统一 `team-attribute-bonuses.ts` 与全量养成闭环）、阶段 4（Wave R4 主城/国战/社交/任务/VO 通道 + R4-Art 六波次全量视听入包与 MuMu 12 真机终验）。
- **当前进行中（阶段 5 · Codex 负责）**：工作树 `E:\google\workspace\js\worktrees\wave-r5`（分支 `feat/wave-r5-mall-release`），已提交 RMB 直购礼包配置框架与至尊任务 `id=6` 孙尚香映射；待收口 448 将同名清洗、DrawCall <= 80 与大面板拆分、旧 15 骨 `models/heroes/`（172.41 MB）退场评估、WP13 回放观察项、全量串行门禁、Release APK 终验与 `v1.0.0-ts` 打标。
- **后续排期**：阶段 5 发版后转入阶段 6（v1.1：Wave 6A 高频养成与自动征战托管 → Wave 6B 高阶 PVE 副本扩展与地宫洞天深化 → Wave 6C 主城/军团/剩余任务埋点）与阶段 7（v1.2+ 外部 VO、三阶差异立绘与远期外围功能）。
