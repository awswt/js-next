# RULES.md — 工程规范、架构红线与合规准则

本文件为《将神》现代重制项目的强制性规则，所有人类开发者与 AI 代理（DSH / Codex / Antigravity）均须严格遵守。

---

## 1. 合法性与个人纪念边界

1. **严格限定个人学习与纪念用途**：本项目仅用于个人技术研究、经典游戏机制复刻与怀旧体验，**禁止**任何形式的商业化发行、收费充值系统接入、公网私服运营或对外分发原版受版权保护的美术/音频资源包。
2. **原始资产隔离与开源边界**：原版完整解包检索仓位于 `E:\google\workspace\js\js-origin`（首选逻辑与表查询），初次解包与烘焙美术对照仓位于 `E:\google\workspace\js\raw_assets`（全程只读不改），解析中间数据位于 `data/tables/extracted/`；上述目录均严禁纳入 Git 仓库或对外分发。Git 开源仓库仅托管自主编写的源代码、脱敏示例配置、工程文档（`docs/`）以及经 Git LFS 托管的自制/翻新衍生游戏资产。
3. **支付通道默认关闭（Fail-Closed）**：玩家商城与运营活动（VIP 成长、特权卡、礼包、砸金蛋）全部走服务端权威校验，真实法币支付通道默认 `PAYMENT_CHANNELS_ENABLED=false`（法币下单强制返回 `403`），所有核心玩法与奖励均支持游戏内免费元宝、签到或 CDK 体验。

---

## 2. 架构与核心设计红线

1. **前后端统一语言（TypeScript Strict）**：
   - `apps/client`、`apps/server`、`apps/admin`、`packages/shared` 全部启用 `"strict": true`、`noUncheckedIndexedAccess: true`，禁止滥用 `any`（必要时须用 `unknown` + Zod 校验）。
2. **单一数据源（Single Source of Truth）**：
   - 所有协议 DTO、枚举（阵营、兵种、技能类型、建筑类型、品质）、数值常量与战斗公式必须定义在 `packages/shared`，严禁在前端和后端各写一份重复逻辑。
3. **服务端权威（Server-Authoritative）**：
   - 资源增减（铜钱、金币、灵气、粮草）、建筑升级、武将招募、装备强化、战斗胜负与掉落**全部由服务端计算并落库**。
   - 战斗采用**确定性伪随机数（Seeded PRNG）**在服务端演算生成 `BattleReport`，客户端负责 3D 演绎回放，彻底杜绝状态不同步。
4. **数据驱动（Data-Driven）**：
   - 武将、技能、关卡、建筑、星灵、装备数据全部来自 `data/tables/seed/*.json`（由原版 `js-origin` 已解码表或历史迁移脚本标准化生成），**严禁把具体武将数值硬编码在业务代码里**。
5. **PG16 + SQLite 双栈同步与存档保护**：
   - 服务端使用 Drizzle ORM 同时维护 `drizzle-pg/`（PostgreSQL 16 主开发与联机标准栈）与 `drizzle/`（本地单机零配置 SQLite WAL 模式）；任何表结构变更必须同步提交双端迁移与测试，支持 HMAC-SHA256 签名的 JSON 存档导出/导入。
6. **原版重构默认决策三铁律（来源：`docs/memory/DECISIONS.md` `ADR-20261231-08`）**：
   - 数值与核心机制保真：凡原版 `js-origin` 有明确表字段、收发包与 C# 公式的，由 Agent 通过 `origin_query.py` 反推并写单元测试锚定，绝不凭猜测魔改。
   - 老页游坑点默认现代减负：原版纯付费卡点或反现代交互的限制，默认按现代手游减负体验落地并记入 ADR，不再就常规灰色项反复打扰用户。
   - 重架构/渠道项默认特性开关隔离：跨服网关、实名合规、手机绑定、社交分享均保留规范接口与新 UI，以特性开关隔离，单服优先闭环。

---

## 3. 代码质量与工程习惯

- **文件与模块粒度**：单个源码文件尽量不超过 400 行；3D 渲染组件、UI 面板、状态 Store、API 路由严格分层，不把业务逻辑写进 React JSX 里。
- **错误处理**：
  - 后端所有 REST/WebSocket 请求必须经过 Zod 入参校验，返回统一错误码格式 `{ code, message, details? }`。
  - 前端全局捕获网络断开、3D 模型加载失败（自动回退到几何占位体 + 提示，绝不白屏崩溃）。
- **命名规范**：
  - 目录/普通文件：`kebab-case`（如 `battle-engine.ts`）
  - React 组件：`PascalCase`（如 `FormationGrid.tsx`）
  - 常量/枚举：`UPPER_SNAKE_CASE`
  - 业务领域术语中英对照统一（见 `DESIGN.md` 附录）。
- **资源性能规范**：
  - 贴图优先转为 `.webp`（带 alpha 通道）或 `.png`，3D 模型统一为 `.glb`（Draco/Meshopt 压缩可选），确保浏览器首屏加载 < 3 秒、战斗稳定 60 FPS。

---

## 4. 测试与验收门禁

1. **战斗引擎必测**：`packages/shared` 的 4×4 阵法站位目标选择、怒气积攒/释放、灵兽开场施法、伤害/暴击/格挡/闪避、Buff/Debuff、特技与胜负判定必须具备高覆盖率单元测试（Vitest），且同一输入 + 同一 Seed 多次运行结果 100% 一致。
2. **服务端核心流必测**：建号 → 领地收菜/升级建筑 → 布阵 → 发起征战 → 结算发奖 → 存档持久化，需有自动化集成测试。
3. **禁止“盲改盲交”**：每次改动后必须执行对应包的类型检查与测试命令，确认通过后再提交。
4. **全量单元测试并发限制（防本机 CPU 100% 卡死）**：
   - 严禁把 `typecheck`、`test`、`build` 同时并发执行，严禁无并发限制同时拉起全部包的 Vitest。
   - 运行全量单元测试必须**单包串行 + 限制 Vitest Worker 上限**：Worker 上限 = 逻辑线程数的一半（即物理核数），本机 16 物理核 / 32 逻辑线程 → **上限 16**（为模拟器、dev server、浏览器与其它会话保留另一半逻辑线程）。
   - 三个包的 Vitest 配置（`packages/shared/vitest.config.ts`、`apps/server/vitest.config.ts`、`apps/client/vite.config.ts` 的 `test.maxWorkers`）已固化 `maxWorkers: 16`，根 `pnpm test` 已固定 `--concurrency=1`，直接依次执行即受限：
     - `pnpm --filter @js/shared test`
     - `pnpm --filter @js/server test`
     - `pnpm --filter @js/client test`
   - 或使用 `pnpm -r --workspace-concurrency=1 test` / `pnpm test`（逐包串行）。若同时有其它会话/Agent 在跑全量测试或模拟器占用较高，用 `--maxWorkers=8~10` 临时调低（命令行优先于配置，可调低、不得高于 16）。日常开发优先定向运行受影响的测试文件。

---

## 5. Git 与目录管理规范

- **代码仓库路径**：所有源码、开源文档与提交统一在 `E:\google\workspace\js\js-next`（`https://github.com/awswt/js-next`，已于 2026-12-19 设为 Public 开源）进行；原版检索仓 `js-origin/` 与烘焙对照仓 `raw_assets/` 物理隔离在父目录 `E:\google\workspace\js\`，绝不进入仓库。
- **文档与 LFS 托管**：项目全部非逆向资产类文档统一同步在 `js-next/docs/` 并随仓库提交；客户端生产衍生美术/音频资产（`apps/client/public/assets/` 与 `anime-heroes/`）经 Git LFS 托管。
- **文档精简与 `docs/archive/` 禁读铁律**：已完成或已过期的历史任务单与旧差异总账统一归档至 `docs/archive/` 留痕，**严禁任何 AI Agent 主动检索、读取、总结或引用 `docs/archive/`**；一切当前状态与待办以实际代码仓库、[`docs/TECHNICAL-DEBT.md`](./TECHNICAL-DEBT.md)、[`docs/JS_ORIGIN_MIGRATION_GAP_AND_PLAN.md`](./JS_ORIGIN_MIGRATION_GAP_AND_PLAN.md) 及 [`docs/memory/DECISIONS.md`](./memory/DECISIONS.md) 为唯一权威真相源。
- 提交信息遵循 Conventional Commits：`feat:`、`fix:`、`docs:`、`refactor:`、`test:`、`chore:`。
- 严禁提交以下内容：`node_modules/`、`dist/`、`raw_assets/`、`js-origin/`、`data/tables/extracted/`、`apps/server/data/*.db*`、`.env`、签名密钥（`*.keystore` / `*.jks` / `keystore.properties`）以及本地代理笔记目录（`.agents/` / `.claude/` / `.dsh/` / `.gemini/`）。
- 对模拟器内原版游戏只做**只读提取**，绝不向模拟器推送修改包或清理其游戏数据。
