# AGENTS.md — 双 Agent 混合开发与任务审计契约（DSH + AGY + Gemini）

本文件定义在本项目（`E:\google\workspace\js`）中 **DSH 主力开发 + DSH 子智能体委派 AGY（分派子任务时指定 Gemini 4 Hydrogen 模型）+ Gemini 任务审计** 三方协同的职责边界、编排协议与验收门禁。

---

## 1. 角色拓扑与混合开发模式

```text
用户（新手指挥官）
  │
  ▼
Gemini（任务审计官 & 架构总监） ◄── 独立审阅 Diff / 跑门禁检查 / 模拟器对齐验收
  ▲
  │ 派发里程碑任务 / 回收审计报告
  ▼
DSH（主力开发 & 任务编排者，DeepSeek Harness）
  ├── 直接编码：核心引擎、后端 API、数据库、配置表解析、主流程联调
  └── 子智能体（`subagent`）委派：AGY（Antigravity，模型指定 Gemini 4 Hydrogen · agy CLI）
        └── 协同分担：3D 场景组件、复杂 UI 面板、Android 打包适配、专项测试
```

| 角色 | 代理 | 核心职责 | 禁止行为 |
| --- | --- | --- | --- |
| **主力开发 & 编排者** | **DSH**（DeepSeek Harness） | 1. 承担绝大部分核心业务代码编写（`packages/shared`、`apps/server`、`apps/client`、`tools/extractor`）<br>2. 对大型任务进行内部拆解，并通过原生 **子智能体（`subagent` 工具）** 把子任务分派给 **AGY** 并行/接力执行；分派时指定模型为 **Gemini 4 Hydrogen（Antigravity / agy CLI）**（`provider: antigravity`、`model: gemini-4-hydrogen`、`reasoning_effort: xhigh`）<br>3. 负责本地联调、修复报错并自测通过后提交审计 | 不得跳过 `typecheck` / `test` 直接宣告完成；不得在未记录的情况下私自修改全局技术栈 |
| **子智能体（AGY）** | **AGY**（Antigravity，经 `dsh-agy-link` 接入 DSH 模型；底层由插件调用 `agy acp` 执行） | 1. 承接 DSH 通过 `subagent` 工具分派的子任务（如 3D 场景、前端动效、Android Capacitor 壳工程、专项单测），执行模型为 **Gemini 4 Hydrogen**<br>2. 严格在指定目录与接口契约内输出代码并回报结果给 DSH | 不得越权修改 DSH 正在主控的核心文件；不得删除 `raw_assets/` |
| **任务审计 & 架构总监** | **Gemini**（通过 Gemini Local Master Hub） | 1. 维护 `DESIGN.md` / `ARCHITECTURE.md` / `RULES.md` / `SKILLS.md` 全局基线<br>2. **任务审计**：审查 DSH/AGY 的代码改动（`git diff`）、架构合规性、安全性与性能<br>3. 独立运行验证命令（`tsc`、`vitest`、端口与浏览器/模拟器检查）并出具审计结论<br>4. 用大白话向新手用户汇报进度、风险与下一步建议 | 不在未跑通独立审计命令的情况下给任务签字放行；不越过 DSH 直接大面积手写冲突代码 |

---

## 2. 双 Agent 混合开发标准工作流（5 步闭环）

1. **Plan & Assign（规划与下发）**：
   - Gemini 根据 `ROADMAP.md` 明确当前阶段目标、验收标准与参考文档，交由 **DSH** 主导实施。
2. **Orchestrate & Execute（DSH 主力编码 + 子智能体委派 AGY）**：
   - DSH 编写共享类型与核心逻辑；
   - 对于可并行的前端 3D/UI 或 Android 适配子任务，DSH 通过原生 **`subagent` 子智能体工具** 委派 **AGY** 协同完成：分派时指定模型为 **Gemini 4 Hydrogen（Antigravity / agy CLI）**（`provider: antigravity`、`model: gemini-4-hydrogen`、`reasoning_effort: xhigh`），并由 DSH 统一集成。
3. **Self-Check（开发侧自检）**：
   - DSH 在交付审计前，必须自检：`pnpm typecheck`、`pnpm test`、`pnpm build` 全部通过（全量测试必须遵守 §5.6 并发限制，禁止多包并行拉满 CPU）。
4. **Audit（Gemini 独立任务审计）**：
   - Gemini 通过本地工具执行独立审计（详见下方「审计清单」），若发现问题则退回 DSH 修复（给出精确文件路径与报错行号）；全部通过则更新 `ROADMAP.md` 与 `MEMORY.md`。
5. **Demo（向用户交付）**：
   - Gemini 向用户报告本阶段可体验内容、启动地址/APK 安装方式及下一步建议。

---

## 3. Gemini 任务审计清单（Audit Gate）

每次 DSH + AGY 完成一个里程碑或功能模块后，Gemini 必须逐项审计：

1. **静态与类型审计**：`pnpm typecheck` 零错误，无新增未校验的 `any` 或绕过 Zod 的接口。
2. **权威性审计**：确认资源扣减、战斗演算、掉落结算全部在 `apps/server` + `packages/shared` 完成，前端无伪造逻辑。
3. **测试审计**：`pnpm test` 全绿（须按 §5.6 限制包级与 Worker 并发）；核心战斗引擎保持「同输入 + 同 Seed = 100% 相同结果」。
4. **端到端运行审计**：确认 `:3001`（Server）与 `:5173`（Client）启动无报错，Console 无未捕获异常，关键页面/3D 场景可正常渲染（含 Android 端横屏触控与 APK 构建检查）。
5. **合规与仓库卫生审计**：`raw_assets/`、`*.db`、`data/tables/extracted/`、签名密钥与 `.env` 未被误纳入 Git 追踪；无残留充值/支付逻辑。

---

## 4. 端口与工作区约定

- **规划文档与原始资产目录**：`E:\google\workspace\js`（本地工作区文档副本与 `raw_assets/` 隔离区；自 2026-12-19 仓库开源后，全部非逆向资产文档同步收录至 `js-next/docs/` 提交维护）
- **Git 代码仓库目录**：`E:\google\workspace\js\js-next`（远程：`https://github.com/awswt/js-next`，Public 开源仓库；所有源码、脚手架、文档 `docs/`、测试与 Git 提交均在此目录执行）
- **前端开发服务**：`http://localhost:5173`
- **独立运营后台（LiveOps Studio）**：`http://localhost:5174`（生产构建后由服务端 `/admin` 托管）
- **后端权威服务 & WS**：`http://localhost:3001`
- **Android 调试目标（MuMu 实例 `测试`）**：`127.0.0.1:16448`（只读拉取原始资产，仅允许安装自研新 APK，严禁修改/删除原版包与数据）

---

## 5. 本机已装工具、MCP、Skills 与资产路径强制使用规范（严禁遗漏）

为避免 Agent 忘记调用本机现成工具而重复造轮子或把上下文压爆，**DSH 与 AGY 在每次接手任务前必须核对并强制遵守以下规范**：

### 5.1 必用 MCP 与本地工具（严禁绕过手写土脚本）
- **REA MCP（逆向/反编译首选）**：本机已安装 REA MCP。凡涉及分析原版 `.NET` / Unity Mono DLL（`Assembly-CSharp.dll`、`dbdata.dll`、`DBTSerializer1~3.dll`、`pbdata.dll`）或原生 `.so`（`libsecsdk.so`），**必须**先调用 `mcp__rea__bundles(action="activate", bundles=["dotnet-unity"])`，并**直接调用激活后的 REA 反编译/元数据/函数分析工具**；**严禁**激活后闲置不管、转头手写大量临时 Python 脚本徒手解析 IL 字节码或 Metadata。
- **Context7 MCP（框架文档首选）**：查询 Three.js、R3F、Drei、`three.quarks`、Fastify 5、Drizzle ORM、Tailwind CSS 4、Capacitor 7 最新 API 时，优先调用本机 Context7 MCP 查准版本写法，避免盲猜过时 API。
- **资产与压缩工具链**：`Python 3.13`（`E:\google\workspace\js\.venv` + `UnityPy` + `Pillow` + `pydantic`）、`AssetRipper`（Unity 资源直出 `.glb`）、`@gltf-transform/cli`（Meshopt/WebP 批量压缩）、MuMu `adb.exe`（仅只读拉取与安装自研 APK）。

### 5.2 本机已装 Skills 强制调用规范
- **DSH 推荐预设**：日常开发统一使用 **`game-studio`（游戏工作室 · 总控）** 预设（已全量挂载 `C:\Users\Administrator\.dsh\game-studio-skills\{core,design,build,ship,art}` 共 37 个工作室流程技能 + `C:\Users\Administrator\.dsh\skills\` 共 25 个 Three.js / WebGPU / 3D 资产技能）。若切到纯 `game-build` 预设，亦已挂载 `core`、`build` 与 `~/.dsh/skills/`。
- **按专项显式加载技能**：涉及 3D 浮空岛主城、自定义 GLSL/TSL Shader、`three.quarks` / `UnityVfxRuntime` 粒子大招、GLB 资产加载或性能优化前，**必须先通过 `skill` 工具加载对应的 `threejs-*`、`webgpu-*`、`3dassets` 技能**再编码，严禁凭记忆裸写。

### 5.3 子代理与并行委派规范
- 遇到可拆分的专项任务（如资产批量转换、GLB 压缩、3D 场景组件、复杂新国潮 UI 面板、Android Capacitor 壳工程、大批量边界单测），DSH 应主动使用 `game-studio` 内置委派工具（`code` / `design` / `qa` / `scene`）或通过原生 **`subagent` 工具委派 AGY 子智能体** 并行推进，避免单会话连续跑数百步触发频繁上下文压缩。
- **AGY 子任务强制模型指定**：DSH 分派子代理任务给 AGY 时，**必须指定模型为 Gemini 4 Hydrogen（Antigravity / agy CLI）：`provider: antigravity`、`model: gemini-4-hydrogen`、`reasoning_effort: xhigh`（extra high）**，确保 3D 场景、复杂 UI 与专项测试的高质量输出；不要依赖父会话模型继承（父会话通常是 DeepSeek/WorkBuddy）。
- **机制说明（防止误判“没有入口”）**：AGY 是通过 `dsh-agy-link` 插件接入 DSH 模型选择器的 Antigravity 模型路线，底层由插件调用 `agy acp` 执行；DSH 侧不存在单独的“ACP 调用/唤起入口”，委派入口就是 **`subagent` 工具 + 上述模型路由**。DSH「设置 → 插件 → 子智能体」中的“子智能体默认模型”已设为 **Gemini 4 Hydrogen · Antigravity (agy CLI)**；显式传 `provider` / `model` / `reasoning_effort` 更稳妥。禁止用未指定模型的通用子代理冒充 AGY。

### 5.4 已验证的原版资产精确路径（防找错目录）
- **外部未加密资源包**：`E:\google\workspace\js\raw_assets\external_assets\`
  - 含 `db_template1~3.unity3d`（未加密 `UnityWeb`，内含 Protobuf 二进制 `TextAsset`）与 `ui_*.unity3d`（未加密 `UnityWeb`，内含 `Texture2D`），`UnityPy` 可直接读取。
- **APK 内部 3D/业务资源包**：`E:\google\workspace\js\raw_assets\apk_unpacked\assets\AndroidAssets\`
  - 共 2945 个 `.unity3d` 资源包；若 `external_assets/` 下未找到 `capital0`、`char_model` 等 3D 模型/场景目录，**优先从此路径查找**。
- **APK 内部托管 DLL**：`E:\google\workspace\js\raw_assets\apk_unpacked\assets\bin\Data\Managed\`
  - 含 `Assembly-CSharp.dll`、`dbdata.dll`、`DBTSerializer1~3.dll`、`protobuf-net.dll` 等核心逻辑与反序列化程序集。

### 5.5 工作区卫生红线
- 严禁在 `E:\google\workspace\js\js-next\` 内残留任何探索性 `_scratch_*` 临时脚本或原版资产。
- 在 `E:\google\workspace\js\raw_assets\` 下创建的 `_scratch_*` 临时脚本与中间 dump 文件，必须在当前阶段收尾提交审计前清理干净，仅保留正式报告（`pull_report.json`、`probe_report.json`）与原始解包目录。

### 5.6 全量单元测试并发限制（防止本机 CPU 100% 卡死）
- **严禁无限制并发跑全量测试**：禁止把 `typecheck`、`test`、`build` 同时并发启动，也禁止直接无参数执行多包并行 `pnpm -r test` 或默认并发 `turbo run test`（多包叠加 Vitest 默认拉满全部 CPU 核心，会导致本机卡死）。
- **强制串行分包 + 限制 Worker 数**：运行全量单元测试时，必须串行逐包执行并限制 Vitest 并发数（例如 `--maxWorkers=2` 或 `maxConcurrency` 不超过 CPU 核数一半，建议上限 `2`）：
  ```powershell
  pnpm --filter @js/shared exec vitest run --maxWorkers=2
  pnpm --filter @js/server exec vitest run --maxWorkers=2
  pnpm --filter @js/client exec vitest run --maxWorkers=2
  ```
  如通过 pnpm/turbo 统一调度，也必须显式限制为单包串行并透传 Worker 上限（如 `pnpm -r --workspace-concurrency=1 exec vitest run --maxWorkers=2`，或 `pnpm exec turbo run test --concurrency=1 -- --maxWorkers=2`）。
- **改动局部验证优先**：开发与复核期间优先只跑受影响包或单测试文件（如 `pnpm --filter @js/server exec vitest run src/__tests__/xxx.test.ts --maxWorkers=2`），仅在阶段收尾与合并门禁时再按上述串行限流方式跑全量。

## 6. Git 分支、阶段提交与合并推送规范

以下 Git 操作统一在代码仓库 `E:\google\workspace\js\js-next` 中执行，禁止在父目录文档区或原始资产区执行提交。

1. **从 `main` 创建功能分支**：开始新功能或修复任务前，先同步 `main`，并基于最新 `main` 创建独立分支；分支名按任务类型使用 `feat/<主题>`、`fix/<主题>`、`perf/<主题>` 或 `docs/<主题>`。严禁直接在 `main` 上进行功能开发。
2. **每个阶段完成即本地提交**：每个可交付、可自检的阶段任务完成后，先运行与改动范围匹配的检查，再在功能分支上执行一次本地 `git commit`（提交信息遵循 Conventional Commits）。阶段开发期间只做本地提交，不提前推送远端。
3. **审计发现问题后继续在功能分支修复**：审计退回的问题必须在原功能分支修复并补充验证，修复完成后本地提交；在阻塞问题全部关闭且审计通过前，不得合并到 `main`。
4. **审计通过后再合并并推送**：审计通过后，将功能分支合入 `main`（保留清晰合并记录）；若合并产生新提交，先在 `main` 完成最终提交并确认工作区干净，再将 `main` 推送到 `origin`。功能分支按需一并推送以保留追溯记录，但不得在审计通过前推送 `main`。
5. **安全边界**：提交前必须检查 `git status` 与暂存差异，不得夹带无关改动、临时文件、原版资产、数据库、`.env` 或密钥；不得使用强制推送或重写已推送历史。合并冲突若进入功能分支解决，需重新执行受影响检查，必要时由审计方回归确认后再合并。

