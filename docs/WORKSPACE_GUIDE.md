# 工作区概览与开发拓扑（Workspace Guide）

> 基于经典 3D 三国奇幻策略回合制游戏《将神》（原页游/手游 `com.gmarksoft.JiangShen`）的个人纪念向现代技术复刻项目。
> 采用 **DSH 主力开发 + DSH 子智能体委派 AGY（分派子任务时指定 Gemini 4 Hydrogen 模型）+ Gemini 全程任务审计** 的混合开发架构，支持 **Web 浏览器 + Android APK（MuMu/真机）** 双端体验。

## 1. 项目愿景（次世代重制，而非简单复古）

原版《将神》是十余年前的页游/早期手游产物，其底层构造、UI 排版、低模贴图与战斗动画已明显落后于当今时代。本项目**不是盲目照搬老旧画面**，而是采取 **「保留经典灵魂 + 现代引擎与视听全面升维」** 的重制策略：

- **保留灵魂**：完整继承浮空岛领地建设、九宫格排兵布阵、怒气回合制战斗、武将/星灵/护符/科技树养成、神将榜与实时联网 PK 的核心乐趣与数值骨架。
- **全面升维**：使用 2026 年现代引擎技术重铸画面与性能——全面转向原神/璃月式清透二次元东方幻想（三渲二昼景主城与动态云海光影、GPU 粒子大招与二次元立绘特写、轻盈通透悬浮式 UI 与全屏角色舞台，详见 [`ART_DIRECTION.md`](./ART_DIRECTION.md)），告别老页游的卡顿、僵硬动画与繁琐弹窗。
- **双端畅玩 & 联网 PK**：Web 浏览器打开即玩，同时支持通过 Capacitor 打包为高性能 Android APK，并配备权威服务端支持跨端联网 PK 对战。

## 2. 本机已探明环境与原始资产锚点

| 项目 | 实测值 |
| --- | --- |
| 工作区（规划文档 & 原始资产） | `E:\google\workspace\js` |
| **Git 代码仓库（`awswt/js-next`）** | **`E:\google\workspace\js\js-next`**（所有源码均在此目录开发与提交） |
| 模拟器实例 | MuMu 12 实例 `测试`（index `2`，ADB `127.0.0.1:16448`，Android 12） |
| 原版应用包名 | `com.gmarksoft.JiangShen`（`base.apk` 约 350 MB） |
| 原版引擎 | Unity3D + Mono（`libunity.so` + `libmono.so`，含 `libsecsdk.so`） |
| 外部资源路径 | `/sdcard/Android/data/com.gmarksoft.JiangShen/files/assets/`（含 `db_template1~3.unity3d`、`capital0`、`char_model`、`battle` 等 23 个子目录） |
| 本机工具链 | Node.js `v26.13.1`、`pnpm`、Python `3.13.7`、Git `2.46.0`、Java、Docker、ADB |
| 开发代理体系 | 主力开发 **DSH** + AGY 子智能体（模型 **Gemini 4 Hydrogen**）+ 任务审计 **Gemini** |

## 3. 文档导航（现行工程与美术矩阵）

> 自 2026-12-19 起，项目已开源发布至 GitHub，除 `raw_assets/` 原版参考隔离区外，以下全部现行文档已同步收录于 [`js-next/docs/`](./)。

| 文档 | 用途 | 适用对象 |
| --- | --- | --- |
| [`AGENTS.md`](./AGENTS.md) | DSH + AGY（子智能体）混合开发契约与 Gemini 任务审计门禁 | 所有 AI 代理 |
| [`GEMINI.md`](./GEMINI.md) | Gemini 任务审计官专属工作指南与独立验收清单 | Gemini |
| [`SKILLS.md`](./SKILLS.md) | 开发与设计 Skills 矩阵（含 Android 横屏 HUD、手势、3D 性能与 Capacitor 打包） | DSH / AGY / Gemini |
| [`RULES.md`](./RULES.md) | 编码规范、架构红线、开源合规边界与 Git 提交准则 | 所有参与者 |
| [`DESIGN.md`](./DESIGN.md) | 《将神》完整游戏策划案（GDD）：主城、九宫格战斗、养成与经济系统 | 策划 / 全栈开发 |
| [`ART_DIRECTION.md`](./ART_DIRECTION.md) | 全套 UI 与画风升级规范（决策 D9）：清透二次元设计系统、全屏舞台与三渲二渲染管线 | 前端 / 美术 / 审计 |
| [`ARCHITECTURE.md`](./ARCHITECTURE.md) | 现代全栈技术架构：Monorepo、Three.js/R3F、Fastify、SQLite/PG、Capacitor Android | 架构 / 前后端 |
| [`ROADMAP.md`](./ROADMAP.md) | 分阶段开发路线图（Phase 0 ~ Phase 6.5，含 Android 打包与发版终验） | 项目管理 / 用户 |
| [`MEMORY.md`](./MEMORY.md) | 项目长期记忆与关键决策日志（持续更新） | AI 代理 |
| [`PHASE6_5_KICKOFF_HANDOFF.md`](./PHASE6_5_KICKOFF_HANDOFF.md) | Phase 6.5 正式发版终验与品质精修启动交接单 | DSH / AGY / Gemini |
| [`art/README.md`](./art/README.md) | 美术与音频文档统一入口（含圣经规范、进度报告、整改交接与独立审计） | 美术 / 音频 / 审计 |

## 4. 目录结构（工作区与开源代码仓库）

```text
E:\google\workspace\js\                 # 工作区根目录
├── *.md & art/                         # 本地规划、规范与美术音频文档工作副本
├── raw_assets/                         # 本地只读提取的原版参考资产（严格隔离，绝不入库）
└── js-next/                            # ★ 开源 Git 仓库（https://github.com/awswt/js-next）
    ├── docs/                           # 全套开源同步的架构、策划、美术与音频文档
    ├── apps/
    │   ├── client/                     # React 19 + Three.js (R3F) 前端 3D 游戏客户端（含 Android 壳）
    │   └── server/                     # Node.js + Fastify 5 + WebSocket + Drizzle 权威服务端
    ├── packages/
    │   └── shared/                     # 前后端共享：协议 Schema、确定性九宫格战斗引擎、公式
    ├── data/tables/seed/               # 标准化脱敏 JSON 游戏配置表
    ├── tools/extractor/                # Python 3.13 资产提取与转换脚本
    ├── LICENSE / CONTRIBUTING.md       # MIT 开源许可证与社区贡献指南
    └── README.md                       # GitHub 开源主页说明
```

## 5. 给新手用户的极简上手说明

你不需要自己写代码或配置复杂环境。接下来每个阶段你只需要告诉我「**开始 Phase X**」，流程会自动运转：
1. **DSH** 作为主力开发编写核心代码，并通过原生 **`subagent` 子智能体工具** 委派 **AGY** 协同攻关（分派子任务时指定模型 **Gemini 4 Hydrogen · Antigravity (agy CLI)**）；
2. **Gemini** 作为任务审计官，独立运行编译、测试、页面与模拟器验收；
3. 审计通过后，给你一个可直接点开的网页地址（`http://localhost:5173`）或可直接安装到模拟器里的 `.apk` 包。
