# MEMORY.md — 项目长期记忆与决策索引

> 唯一真相源位于 `js-next/docs/MEMORY.md`（保持 ≤ 100 行精炼索引）；重大技术取舍详见 [`memory/DECISIONS.md`](./memory/DECISIONS.md)，剩余差异与待办总账见 [`REMAINING-PARITY-AND-BACKLOG.md`](./REMAINING-PARITY-AND-BACKLOG.md)，最新玩法对齐任务单见 [`plans/PARITY-GAP-AUDIT-PLANS-INDEX.md`](./plans/PARITY-GAP-AUDIT-PLANS-INDEX.md)。

## 1. 工作区、原版真源与环境事实（2026-12-30 实证）
- **Git 主仓库**：`E:\google\workspace\js\js-next`（`https://github.com/awswt/js-next`，Public 开源；`docs/` 为权威文档唯一入口）
- **四包 Monorepo**：`@js/shared`、`@js/server`（`:3001`，60 路由 / 90 服务 / 125 张 Drizzle 静态双栈表 + Wave 6/7/WP13/橙将幻境幂等运行表共 155+ 张）、`@js/client`（`:5173` + Capacitor 7 Android 壳，`ui/panels/` 109 组件 + `ui/wave7/` 专项浮层）、`@js/admin`（`:5174` 独立 LiveOps Studio，线上由 `/admin` 托管）
- **原版解包检索仓（首选逻辑与配置真源，只读）**：`E:\google\workspace\js\js-origin`（551 张已 ZigZag 解码的 device/apk 配置表、`tables.sqlite`、8,242 个 C# 文件、2,598 个 Java 文件、38 模块索引 `docs/MODULES.md`；统一经 `js-origin` skill 的 `origin_query.py` 检索）
- **美术烘焙对照仓（只读不改）**：`E:\google\workspace\js\raw_assets`（保留已烘焙 3D/动效与概念图，仅作对照参考）
- **工作区本地目录（不入 Git）**：`E:\google\workspace\js` 下的 `art/`、`tools_3d/`、`tools_art/`、`LOCAL_NOTES.md`、`worktrees/`
- **MuMu 12 调试目标**：实例 `测试`（index `2`，ADB `127.0.0.1:16448`，Android 12 / WebView 110，`640×360` CSS px DPR=3）；原版包 `com.gmarksoft.JiangShen` 仅只读提取
- **本机算力与工具链**：RTX 3080 Ti 12 GB、Blender 5.3.1、ComfyUI Krea2 Turbo（`127.0.0.1:8188`）、美术对比验收台（`127.0.0.1:8765`）、UI 审图工坊（`127.0.0.1:19528`）、REA MCP、Context7 MCP
- **三方协作模式**：**DSH + Codex + Antigravity**（详见 [`AGENTS.md`](./AGENTS.md)）；全量单测必须单包串行且 Worker 上限 16（本机 16 物理核 / 32 逻辑线程，占逻辑线程一半），禁止多包并行拉满本机 CPU

## 2. 当前生效的核心架构与美术结论
- **TS 单体 + PG16/SQLite 双栈**（`ADR-20261224-01`、`ADR-20261226-02`）：统一 Fastify 5 + Drizzle ORM，主开发与联机标准化 PostgreSQL 16 + Redis 7；静态迁移 `drizzle/`（30 条至 `0029_wave_6c_guild_city.sql`）与 `drizzle-pg/`（28 条至 `0027_wave_6c_guild_city.sql`）同步冻结维护，阶段 7 及橙将幻境新表采用 `ensure*Schema` 双栈幂等建表，不改旧 journal 尾部断言。
- **商业化 Fail-Closed 与后台解耦**（`ADR-20261226-03`、`ADR-20261226-04`）：`PAYMENT_CHANNELS_ENABLED=false` 默认关闭；独立 `apps/admin` 承接运营配置，玩家端统一为 `WanbaoMallPanel` + `FestivalHubPanel`（亮底卷轴 + 全局 16:9 横屏画框，通过 WebView 110 兼容与零表格/零黑话门禁）。
- **全量内置极致原模翻新资产**（`ADR-20261226-05` + 2026-12-27 全量入包决策）：采用「极致原模翻新 + Blender 5.3 保骨保动画 + ComfyUI Krea2 Turbo 2× 贴图 + `UnityVfxRuntime` 粒子曲线回放」，延续 D-06 区分男女的 7.5 头身东方仙侠半厚涂画风；全量压缩内置（禁用 Draco/Meshopt，全 WebP）+ 运行期按需解码释放与着色器分片预热。
- **当前运行期资产实盘**：69 份种子表、421 武将（`hero_main` + 420 `hero_gen_<gid>`）、3,320 技能、75 章 450 关；63 套章节战场 + 23 套通用战场（`cdnCampaigns=0`）；780/780 套 VFX（`tier-core=2 / tier-tiered=778 / tier-cdn=0`）；137 套 36–47 骨共享骨架；`sfx_v2` 126 条音效 + 12 将 48 条中文战斗 VO（`voice_v2`）；D-01 首批 12 将三阶差异立绘与 `webgl-rig-v2`（4 套 Live2D 运行包）。

## 3. 当前主线进度与下一步（2026-12-30）
- **已全部合入 `main`**：Phase 0–10、阶段 0–5（`v1.0.0-ts` 底座、发奖与安全、4×4 战斗与灵兽回放、双轨清理与统一战力、全量视听入包、RMB 框架、武将 448→421 去重、地宫/洞天与 WP10 原版对齐）、阶段 6（Wave 6A 高频养成与自动征战托管 `01c5db9`、Wave 6B 高阶 PVE 副本与三大新副本 `a1b9e2c`、Wave 6C 主城驱怪/巡查/军团玩法群）、阶段 7（`d53a13d`：01 冷却、06 洛书阵核、41 木人机关、42 打坐冥想、57/58/59 组队战积分/旧商店/跨服竞猜、62 校场夺帅、63 好友侦察、70 全服战报、71 俱乐部福利会、72 点将台、73 小秘书、74 防沉迷开关、78 首批 48 条 VO 与 D-01 差异立绘/Live2D）、`backlog-v2` 收口（`3541d61`：神将专属链、9 部橙将幻境、统一明月/赵云线、第一批已解码种子与三轮审计闭环）以及战斗性能与美术升级（`f4a1d76`：灵兽龙修复、试点 GLB 瘦身、着色器分片常驻预热）。
- **下一步待办**：推进 `PARITY-F01`～`F12`（见 [`plans/PARITY-GAP-AUDIT-PLANS-INDEX.md`](./plans/PARITY-GAP-AUDIT-PLANS-INDEX.md)）、D-05 剩余 12 个旧 `pkl` 提取脚本分域迁移、`B-P1-2` 赵云 `id=9` VIP7 入口与 `Q-04` 其余幻境页签拍板、阶段 7 MuMu 16 项真机证据补录，以及旧 `models/heroes/`（396 文件）退场与新版 Android APK 打包。
