# 贡献指南（Contributing Guide）

感谢你关注 **js-next（《将神》现代重制版）**！本项目采用全栈 TypeScript Monorepo 架构，欢迎任何形式的 Bug 修复、性能优化、3D 视觉升级、文档完善与代码贡献。

## 1. 行为准则与开源合规红线

参与贡献前，请先阅读 [行为准则](./CODE_OF_CONDUCT.md) 与 [工程规范](./docs/RULES.md)，并务必遵守以下红线：

1. **严禁提交受版权保护的原版资产**：不得向本仓库提交任何原版游戏的 APK、`*.unity3d` 解包资产、原版立绘/模型/音频、或直接从原包提取的未脱敏配置数据（`js-origin/`、`raw_assets/` 与 `data/tables/extracted/` 隔离在仓库外或已在 `.gitignore` 中排除）。
2. **严禁提交敏感信息**：不得提交 `.env`、`*.db`、`*.keystore`、`*.jks`、`keystore.properties` 或任何 API Key / 私钥 / 令牌。
3. **非商业与无充值红线**：本项目不接受任何接入真实充值、支付 SDK 或商业变现的 PR。

## 2. 开发环境准备

- **Node.js**：`>= 22`（当前开发基线 `v26`）
- **包管理器**：`pnpm@11.25.0`（支持 `corepack enable`）
- **Git LFS**：客户端生产资产位于 `apps/client/public/assets/` 与 `apps/client/public/anime-heroes/`，由 Git LFS 跟踪。克隆与拉取前请确认已安装 `git-lfs` 并执行：

```bash
git lfs install
git lfs pull
```

## 3. 本地开发与验证门禁

```bash
# 安装依赖
pnpm install

# 启动前端 (:5173) 与权威服务端 (:3001)
pnpm dev

# 提交前必跑全仓门禁（按 docs/RULES.md §4.4 单包串行 + 限流 Worker，禁止多包并行拉满 CPU）
pnpm typecheck
pnpm --filter @js/shared exec vitest run --maxWorkers=10
pnpm --filter @js/server exec vitest run --maxWorkers=10
pnpm --filter @js/client exec vitest run --maxWorkers=10
pnpm build
```

核心架构约束：
- 战斗引擎、公式与 Zod 协议统一沉淀在 `packages/shared`（保持纯函数与确定性 PRNG，同输入 + 同 Seed 结果 100% 一致）。
- 所有经济结算与战斗演算必须在 `apps/server` 事务内完成，前端仅负责展示与 3D 演绎回放。

## 4. 提交规范（Conventional Commits）

请使用语义化提交信息：
- `feat:` 新增功能或系统
- `fix:` 修复缺陷
- `docs:` 文档补充与整理
- `refactor:` 代码重构（无功能变更）
- `test:` 补充或修正测试
- `art:` 美术/音频资产与管线更新
- `chore:` 构建配置、依赖或工程杂项

## 5. Pull Request 流程

1. Fork 本仓库并基于 `main` 创建特性分支（如 `feat/capital-lod`、`fix/pvp-reconnect`）。
2. 确保改动符合 `docs/RULES.md` 与 `docs/ART_DIRECTION.md`（若涉及 UI 或 3D 渲染，请附桌面端 `1440×900` 与移动横屏 `844×390` 验证截图）。
3. 确保 `pnpm typecheck`、三包串行限流单元测试与 `pnpm build` 全部通过后提交 PR。
