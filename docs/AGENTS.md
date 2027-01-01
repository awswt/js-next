# AGENTS.md — 三方混合开发与任务审计契约（DSH + Codex + Antigravity）

本文件定义在本项目（`E:\google\workspace\js`）中 **DSH + Codex + Antigravity** 三方协同的职责边界、编排协议、原版资产检索规范与验收门禁。

## 0.设计决策与取舍记录

在实现功能时，持续记录你遇到的、我的提示词里没有提到的品味和设计决策。最后把这些决策列出来给我，并附上你为每一项考虑过的其他选项。

---

## 1. 角色拓扑与三方协同模式

```text
用户（指挥官）
  │
  ▼
Antigravity（架构把关 & 独立任务审计官） ◄── 独立审阅 Diff / 跑门禁检查 / 真机与文档对齐验收
  ▲
  │ 派发里程碑任务 / 回收审计报告
  ▼
开发执行层（按任务波次独立分支 / worktree 推进）
  ├── DSH（主力编排与核心开发，DeepSeek Harness）
  │     └── 核心引擎、服务端 API、数据库迁移、配置表解析、复杂联调与子任务委派
  └── Codex（并行主力开发与专项攻坚，OpenAI Codex CLI）
        └── 独立波次全栈实现、3D/UI 界面重构、测试补全、问题收敛与阶段收口
```

| 角色 | 代理 | 核心职责 | 禁止行为 |
| --- | --- | --- | --- |
| **开发编排者** | **DSH**（DeepSeek Harness） | 1. 承担核心业务开发（`packages/shared`、`apps/server`、`apps/client`、`tools/`）<br>2. 对复杂任务进行拆解，并通过子智能体或独立分支协同推进<br>3. 负责本地联调、限流自测与本地提交，通过自检后提交审计 | 不得跳过 `typecheck` / `test` 直接宣告完成；不得擅自修改全局技术栈 |
| **并行开发主力** | **Codex**（OpenAI Codex CLI） | 1. 承接独立波次或专项功能开发（如阶段 5 商城收口、性能优化、3D/UI 组件改造、测试回归等），在独立分支/worktree 内闭环交付<br>2. 严格遵循既有契约与单测门禁，输出可复核提交与交接记录 | 不得越权干扰其他活跃分支/worktree；不得改动 `raw_assets/` 与 `js-origin/` 原始样本 |
| **独立审计 & 架构把关** | **Antigravity**（含 Gemini 独立评审） | 1. 维护 `DESIGN.md` / `ARCHITECTURE.md` / `RULES.md` / `ROADMAP.md` / `MEMORY.md` 文档真源<br>2. 独立审阅代码改动（`git diff`）、架构合规性、安全性、性能与原版一致性<br>3. 独立运行验证命令（`tsc`、`vitest`、构建、浏览器/MuMu 12 真机检查）并出具审计结论 | 不在未跑通独立验证命令的情况下签字放行；不得在并行开发阶段误碰对方正在改写的工作树 |

---

## 2. 标准工作流（5 步闭环）

> **开工硬门槛（无单不开工）**：任何功能波次或专项重构在切出开发分支前，必须在 `docs/plans/` 下具备经确认的**详细计划任务单**（写清目标范围、原版表/协议真源、现有代码基线、精确文件边界、并行隔离约束与可验证验收标准）。
> **任务单产生机制（阶段接力）**：除由 Antigravity / 用户提前专项起草外，**当前波次完成审计并向用户交付收尾时，必须同步提交一份下一阶段的推进计划任务单**（落盘至 `docs/plans/` 并链接到 `ROADMAP.md`），作为下一波次 DSH 或 Codex 开工的唯一输入契约。

1. **Plan & Assign（任务单确认与派单）**：基于 [`ROADMAP.md`](./ROADMAP.md)、[`JS_ORIGIN_MIGRATION_GAP_AND_PLAN.md`](./JS_ORIGIN_MIGRATION_GAP_AND_PLAN.md)、[`TECHNICAL-DEBT.md`](./TECHNICAL-DEBT.md)、[`memory/DECISIONS.md`](./memory/DECISIONS.md) 与 `docs/plans/` 下对应活跃波次任务单，确认范围、既有 ADR 拍板口径、验收标准与分支/文件隔离边界后，指派给 DSH 或 Codex 执行。严禁未核对任务单直接盲写代码，**严禁读取 `docs/archive/` 中的过期文档**。
2. **Develop & Isolate（隔离开发）**：在独立功能分支或 worktree 内按任务单完成共享契约、服务端权威逻辑、双端迁移与前端交互实现；多人/多 Agent 并行时严禁跨目录互踩。
3. **Self-Check（开发侧自检）**：交付审计前必须按 §5.6 串行限流要求通过受影响范围及全仓 `typecheck`、`test`、`build`。
4. **Audit（Antigravity 独立任务审计）**：独立执行下方「审计清单」核验；若发现阻塞问题则退回原分支修复（附精确文件与行号）；全部关闭后再合入 `main` 并更新路线图与记忆文档。
5. **Demo, Release & Next-Wave Plan（向用户交付与下阶段计划接力）**：向用户简明汇报本波次已实测内容、验证命令结果、真机体验入口，并**同步起草或更新下一阶段的详细推进计划任务单**落盘至 `docs/plans/`，为后续波次平滑开工做好交接。

---

## 3. Antigravity 独立任务审计清单（Audit Gate）

审计分三阶段执行：**事前把关**（核对任务单边界与 `js-origin` 原版证据）→ **事中核查**（防前端伪造逻辑、硬编码、双栈迁移缺失与 WebView 110 回归）→ **事后独立验收**（亲跑限流门禁、`git diff` 与真机/浏览器复核）。结论统一按四段输出：「通过项 / 阻塞与非阻塞问题（附精确文件与行号）/ 实测证据与未验证边界 / 下一步建议」。

1. **静态与类型审计**：受影响包及全仓 `typecheck` 零错误，无新增未校验 `any` 或绕过 Zod 的接口。
2. **权威性审计**：资源扣减、战斗演算、掉落与发奖全部在 `apps/server` + `packages/shared` 事务内完成，前端零伪造逻辑。
3. **测试审计**：Vitest 全绿（遵守 §5.6 单包串行与 Worker 并发上限），且新增/修改测试符合 §5.7 测试反锚定规则（权威出处 `// ref:` 可溯、缺陷修复先红后绿、正反成双与真实入口可达）；确定性战斗引擎保持同输入 + 同 Seed 100% 同结果。
4. **运行与兼容审计**：`:3001`（Server）、`:5173`（Client）、`:5174`（Admin）启动无报错，Console 零未捕获异常，通过 WebView 110 CSS 兼容门禁（`webview-css-compat.test.ts`）、P9.5 32 枚图标锁哈希门禁与零表格/零黑话门禁，关键交互与 3D 场景在 MuMu 12 正常渲染。
5. **合规与仓库卫生审计**：`raw_assets/`、`js-origin/`、`*.db`、`data/tables/extracted/`、签名密钥与 `.env` 未被误纳入 Git 追踪；法币支付保持 `PAYMENT_CHANNELS_ENABLED=false` fail-closed；3D 资产遵循 [`art/ASSET-COMPRESSION-AND-LOADING-NORM.md`](./art/ASSET-COMPRESSION-AND-LOADING-NORM.md)。

### 3.1 审计文档落盘与命名规范（强制）

- **统一输出目录**：每次代码审计（含常规阶段验收与临时专项审查）完成后，**必须**在仓库根目录下 `audit/bugs/`（即 `E:\google\workspace\js\js-next\audit\bugs\`）产出对应的 Markdown 审计文档。
- **阶段 / 轮次与专项标记**：
  - **常规开发阶段**（默认均带有阶段与轮次标记）：文件名与文档头部元信息须明确标注当前**开发阶段（Phase）**与**轮次（Wave / Round）**，例如 `phase10-wave-r4-battle-audit.md`。
  - **用户特殊要求 / 专项审查**（非常规阶段的临时排查，如旧版玩法接入复核等）：须在文件名与文档头部显式标注**用户特殊要求 / 专项主题**及日期，例如 `2026-12-30-special-old-gameplay-activity-parity-gap-audit.md`。
- **必备头部元信息**：每份审计文档开头须包含审计日期、开发阶段/轮次（或用户专项说明）、审计模式、目标范围、问题严重度统计（P0/P1/P2）及最终结论（`PASS` / `BLOCKED`），便于后续分支修复与复审闭环追踪。

### 3.2 服务端技术债强制登记（强制）

- 任何出现在服务端 / 共享权威逻辑中的**待定、暂缓、未证实、推断实现、未接入公式、未消费数据表、未实测迁移，或与产品口径不一致的玩法-功能、奖励发放、扣费/次数、解锁门禁、资源账本问题**，必须在 [`docs/TECHNICAL-DEBT.md`](./TECHNICAL-DEBT.md) 登记（编号 `TD-SRV-NNN`），不得只留在任务单、代码注释、审计报告或聊天记录中。
- 每条登记至少包含：编号、玩法/模块、类型（玩法/奖励/门禁/数据/迁移/口径）、问题描述、当前实现现状、权威证据（原版表/文件行号或代码 `file:line`）、影响、状态（`OPEN` / `DEFERRED` / `ACCEPTED` / `PENDING_IMPL` / `VERIFIED_CLOSED`）与关闭条件。
- 派发/更新任务单、提交说明、审计报告必须引用对应 `TD-SRV-NNN`；新增发现须在当次提交前补登记；关闭时更新状态与关闭证据，**禁止删除历史条目**。
- 纯前端视觉/美术/真机截图/发版打包类问题不强制进本册（另按对应文档跟踪）；一旦涉及服务端结算、发奖、扣费、解锁、库存/次数、迁移或数据一致性，即属本册范围。

### 3.3 文档权威真源与 `docs/archive/` 禁读铁律（强制，2027-01-01 生效）

- **禁止读取归档目录**：`docs/archive/`（含 `archive/plans/`、`archive/backlog/` 等）仅用于为人类保留已完成与已过期文档的历史痕迹。**严禁任何 AI Agent 或子代理主动搜索、读取、总结或引用 `docs/archive/` 内的任何文件**；同时 `audit/bugs/` 中已合入波次的历史审计报告仅供人类溯源，不得作为当前未修复缺陷的依据。
- **唯一权威真相源优先级**：当任何文档描述与代码现状或相互之间发生冲突时，按以下绝对优先级裁决：
  1. **实际代码仓库**（`packages/shared`、`apps/server`、`apps/client`、`apps/admin`）与原版只读真源 `E:\google\workspace\js\js-origin`（经 `origin_query.py` 实证）；
  2. **服务端技术债登记册**（[`docs/TECHNICAL-DEBT.md`](./TECHNICAL-DEBT.md)）与**全量迁移缺失及 Wave M0–M5 总计划**（[`docs/JS_ORIGIN_MIGRATION_GAP_AND_PLAN.md`](./JS_ORIGIN_MIGRATION_GAP_AND_PLAN.md)）；
  3. **架构与产品决策档案**（[`docs/memory/DECISIONS.md`](./memory/DECISIONS.md)，含 `ADR-20261231-06/07/08` 默认决策宪章与 5 项已锁定产品边界）及 **110+8 屏 UI 原型总图**（[`docs/JS_ORIGIN_UI_ARCHITECTURE_MAP.md`](./JS_ORIGIN_UI_ARCHITECTURE_MAP.md)）。
- **防遗忘约定**：所有已拍板于 `DECISIONS.md` 与 `JS_ORIGIN_MIGRATION_GAP_AND_PLAN.md` 第四章的规则直接生效，后续 Agent 不得就已拍板项反复向用户追问。

---

## 4. 端口与工作区约定

- **工作区根目录**：`E:\google\workspace\js`（含 `js-next/`、`js-origin/`、`raw_assets/`、`art/`、`worktrees/`、`LOCAL_NOTES.md`）
- **Git 代码主仓库**：`E:\google\workspace\js\js-next`（远程：`https://github.com/awswt/js-next`，Public 开源仓库；`docs/` 为权威文档唯一真相源）
- **前端开发服务**：`http://localhost:5173`
- **独立运营后台（LiveOps Studio）**：`http://localhost:5174`（生产构建后由服务端 `/admin` 托管）
- **后端权威服务 & WS**：`http://localhost:3001`
- **Android 调试目标（MuMu 实例 `测试`）**：`127.0.0.1:16448`（仅安装自研包 `com.jiangshen.game`，严禁修改/删除原版包 `com.gmarksoft.JiangShen`）

---

## 5. 本机工具、MCP、Skills 与原版资产检索规范

### 5.1 必用 MCP 与工具链
- **REA MCP（深度逆向补充）**：当 `js-origin` 已反编译源码不足以确认底层 IL 或 `.so` 细节时，调用本机 REA MCP 辅助核查，不手写临时土脚本。
- **Context7 MCP（框架文档首选）**：查询 Three.js、R3F、Drei、`three.quarks`、Fastify 5、Drizzle ORM、Tailwind CSS 4、Capacitor 7 最新 API 时优先使用 Context7。
- **资产与压缩工具链**：`Python 3.13`（`E:\google\workspace\js\.venv` + `UnityPy` / `Pillow`）、`tools_3d/.venv3d`（`cv2` / `numpy` / `rembg`）、Blender 5.3.1、ComfyUI（`127.0.0.1:8188`）、`@gltf-transform/cli`、MuMu `adb.exe`。

### 5.2 Skills 调用规范
- 涉及 3D 主城、自定义 Shader、`UnityVfxRuntime` / `three.quarks` 特效、GLB 压缩加载、性能调优或真机 QA 前，优先加载对应 `threejs-*`、`webgpu-threejs-tsl`、`web-game-playtest` 技能再动手。

### 5.3 并行与工作树隔离规范
- 多个 Agent 并行开发不同波次时，必须在各自独立分支与 `E:\google\workspace\js\worktrees/<wave>` 工作树中作业；单会话控制在 1 个清晰波次内，避免单会话过长引发上下文漂移。
- 严禁未经协调修改另一 Agent 正在活跃开发的工作树或分支。

### 5.4 原版资产与逻辑检索路径（严格区分首选真源与只读对照）

> **强制约束（2026-12-30 起生效，适用本仓全部 Agent 与子代理）**：凡需对比、核对、检索原版手游（`js-origin`）的玩法逻辑、配置表行值、文案、协议或界面条件，**一律先加载 `js-origin` skill 并按其工作流执行**：
> - 先 `sem` 问关系（`sem table/ui/type/method/callers/callees/field/opcode/msg/enum/search`）→ 再 `Read` 目标函数 40～150 行原文核对；查行值/文案/协议用 `origin_query.py table/text/proto/code`。
> - 脚本路径：`<js-origin skill目录>/scripts/origin_query.py`（如 `C:\Users\Administrator\.gemini\config\skills\js-origin\scripts\origin_query.py` 或 `C:\Users\Administrator\.dsh\skills\js-origin\scripts\origin_query.py`），Python：`E:\google\workspace\js\.venv\Scripts\python.exe`。详见 skill 正文（含七条铁律：device JSON 已 ZigZag 解码禁止再 `*2`/`/2`、`premium_quest_news.json` 运行时键为 `premium_quest_new`、`post_load` 合并、`getTemplates` 易漏等）。
> - **禁止**在 `js-origin` 或仓库根目录自写临时 Python/全仓 grep 脚本扫描原版数据来“自证”（`08_find.py --modules` 仅可作中文模块初筛）；禁止整读 `PremiumUI.cs` 这类近万行文件；禁止修改 `js-origin` 任何文件。派发子代理时，任务单必须明确写入本条约束。
> - 早期按 `08_find.py` 示例执行仅作历史参考，与上条冲突时以上条为准。

1. **首选原版逻辑与配置检索仓：`E:\google\workspace\js\js-origin`（优先使用）**
   - 包含完整反编译 C# 源码 `source/`（8,242 个 `.cs`）、Java 源码 `source-java/`（2,598 个 `.java`）、551 张设备热更与 APK 配置表 `extracted/tables/{device,apk}/*.json` 与 `tables.sqlite`、以及覆盖全部 551 张表的 38 玩法模块总索引 `MODULES.md`。
   - 快速检索某个玩法的逻辑、产出、奖励、门槛与协议，按上方强制约束优先用 `js-origin` skill 的 `origin_query.py`；`08_find.py` 仅可作中文模块初筛：
     ```powershell
     $py = 'E:\google\workspace\js\.venv\Scripts\python.exe'
     $tool = 'C:\Users\Administrator\.dsh\skills\js-origin\scripts\origin_query.py'
     & $py $tool sem table premium_quests
     & $py $tool table premium_quests --id 1
     & $py $tool text 强化石 --limit 5
     & $py $tool proto ZhaoyunQuest
     & $py E:\google\workspace\js\js-origin\scripts\08_find.py --modules 关键词   # 仅中文模块初筛
     ```
2. **已烘焙美术与概念图对照仓：`E:\google\workspace\js\raw_assets`（全程只读，严禁改动）**
   - 保留已烘焙的 3D/动效资产（`original_motion_fx_baked/`）、概念图（`concept_art/`）与初次解包目录，仅用于美术管线对照参考；查找玩法逻辑、表结构与协议一律优先查 `js-origin`。

### 5.5 工作区卫生红线
- 严禁在 `E:\google\workspace\js\js-next\` 内残留临时探索脚本 `_scratch_*`、原版解包资产或未忽略的本地数据库。
- 严禁向 `E:\google\workspace\js\raw_assets\` 写入或删除任何文件。

### 5.6 全量单元测试并发限制（防止本机 CPU 100% 卡死）
- **严禁无限制并发跑全量测试**：禁止把 `typecheck`、`test`、`build` 同时并发启动，禁止直接无参数运行多包并行 `pnpm -r test` 或默认并发 `turbo run test`。
- **强制单包串行 + 限制 Worker 上限（当前本机 16 物理核 / 32 逻辑线程 → 上限 16）**：
  - 上限规则：Worker 数取逻辑线程数的一半（= 物理核数），本机 16 物理核 / 32 逻辑线程 → **上限 16**，为模拟器、dev server、浏览器与其它会话保留一半逻辑线程；本机约 96 GB 内存，16 Worker 峰值约 6–8 GB，余量充足。
  - 三包 Vitest 配置（`packages/shared/vitest.config.ts`、`apps/server/vitest.config.ts`、`apps/client/vite.config.ts` 的 `test.maxWorkers`）已固化 `maxWorkers: 16`，根 `pnpm test` 已固定 `--concurrency=1`，直接执行即受限：
  ```powershell
  pnpm --filter @js/shared test
  pnpm --filter @js/server test
  pnpm --filter @js/client test
  ```
  或 `pnpm test`（根脚本逐包串行）。若同时有其它会话/Agent 在跑全量测试或模拟器占用较高，用 `--maxWorkers=8~10` 临时调低（命令行优先于配置，可调低、不得高于 16）。日常开发优先只跑受影响包或单测试文件。

### 5.7 测试反锚定规则（禁止用实现定义预期）

- **总原则**：测试断言的期望值只能来自权威需求证据（优先级：冻结契约 / 原版协议与原表数据 / 原版 C# 逻辑 > 任务单验收标准），严禁从被测实现代码、接口实际返回或调试运行结果中反推、誊写或“跑通后回填”断言值。测试是需求的独立裁判，不是实现的复述。
- **执行与审查口径**（开发自检与 §3 独立审计时命中以下任一情形，即判定违反本规则，必须退回重写）：
  1. **断言必须带权威出处（`// ref:`），禁止“跑通式”断言**：凡涉及货币/道具/资源 ID、扣费扣次数数值、解锁等级、奖励发放、状态终态与流转的断言，必须在紧邻注释标注证据出处（格式：`// ref: <原表名.字段 / C# 文件:行号 / 契约或任务单条目>`），且断言精确到“扣了哪种资源、扣多少、发了哪个 ID、状态变成什么”。禁止只断言 `非空 / 长度>0 / 大于0 / 状态字段变了 / 接口不报错` 来代替规则验证。
  2. **先红后绿按需执行，改测试必须举出新证据**：仅修复已有缺陷或变更既有行为预期时，要求先依据权威出处编写测试并在旧实现上运行确认失败（红），再改实现使其通过（绿）。纯新增功能、新接口、新表等旧实现本来不存在的场景不强制跑红——按权威出处写好测试直接跑绿即可，无需为了看红再跑一遍。红/绿按任务批量执行：同一任务的全部测试一次写好，红阶段只跑受影响测试文件一次（禁止每个用例单独跑红，也禁止跑全量红），实现后跑绿一次。红必须由旧实现的真实行为产生，禁止故意改坏实现或写假断言制造失败；新测试在旧实现上已通过说明旧行为已符合证据，可直接保留并记录，不算违规。修改实现后若已有测试变红，默认视为实现引入回归；只有提供新的权威证据（原版文件行号、原表值或正式契约变更）时才允许修改测试预期，并须在提交说明中写明“原断言出处 → 新断言出处”的修正依据，禁止为了让测试通过而同步把断言改成实现的输出值。
  3. **正反成双，且验收必须走真实可达路径**：每条核心业务规则必须同时包含正向成功用例与负向/边界拒绝用例，至少覆盖：资源或次数不足拒绝、重复领取/重复提交幂等不双发、重进或重开不丢失已得权益与解锁状态、未达解锁门槛拒绝。涉及等级解锁、页签入口或功能开放时间的验收，必须验证前端真实入口可达（包含外层容器/页签/按钮的解锁判断），不得仅调用底层 Service 或 API 绕过前端门禁后宣称验收通过。

---

## 6. Git 分支、阶段提交与合并推送规范

以下 Git 操作统一在主仓库 `E:\google\workspace\js\js-next` 或对应 worktree 中执行。

1. **从最新 `main` 切功能分支**：分支按类型命名为 `feat/<主题>`、`fix/<主题>`、`perf/<主题>`、`docs/<主题>`，严禁直接在 `main` 做大功能开发。
2. **阶段完成即本地提交**：每个可交付波次通过受影响检查后本地提交（Conventional Commits），阶段开发期间不提前推远端。
3. **审计退回在原分支闭环**：阻塞问题全部修复并复验通过前不得合并 `main`。
4. **审计通过后合并推送**：合入 `main` 并确认工作区干净后再推送 `origin/main`（含 Git LFS 对象）；严禁强推或重写已推送历史。
5. **安全边界**：提交前必查 `git status` 与暂存差异，禁止夹带 `.env`、数据库、签名密钥、临时文件或原版受版权资产。
