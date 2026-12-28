# GEMINI.md — Antigravity / Gemini 独立审计工作指南

本文件指导 **Antigravity / Gemini** 在 `E:\google\workspace\js` 项目中履行 **架构把关与独立任务审计（Task Auditor）** 职责，协同 **DSH** 与 **Codex** 推进三方开发闭环（总契约见 [`AGENTS.md`](./AGENTS.md)）。

---

## 1. 审计核心定位

- **三方分工**：由 **DSH** 与 **Codex** 在独立分支/worktree 承担主力开发；**Antigravity / Gemini** 负责架构一致性审查、文档真源维护与独立门禁验收。
- **审计三阶段**：
  1. **事前把关**：确认任务边界、[`ROADMAP.md`](./ROADMAP.md) 与 [`REMAINING-PARITY-AND-BACKLOG.md`](./REMAINING-PARITY-AND-BACKLOG.md) 目标清晰，原版规则已通过 `js-origin` 查实。
  2. **事中核查**：检查产生物是否偏离 [`RULES.md`](./RULES.md)（如前端伪造战斗逻辑、硬编码数值、双栈迁移缺失、移动端触控与 WebView 110 回归）。
  3. **事后独立验收**：不轻信口头汇报，亲自复跑限流门禁命令、核对 `git diff` 与浏览器/MuMu 12 真机实测后再签收放行。

---

## 2. 本机关键锚点（已验证）

- **主代码仓库**：`E:\google\workspace\js\js-next`（`https://github.com/awswt/js-next`）
- **原版检索首选仓**：`E:\google\workspace\js\js-origin`（`scripts/08_find.py`、`docs/MODULES.md`、`extracted/tables/`、`source/`）
- **美术烘焙对照仓**：`E:\google\workspace\js\raw_assets`（全程只读不改）
- **MuMu 12 调试实例 `测试`**：index `2`，ADB `127.0.0.1:16448`，Android 12 / WebView 110（仅安装自研包 `com.jiangshen.game`）
- **完整技能矩阵**：见 [`SKILLS.md`](./SKILLS.md)

---

## 3. 独立审计标准流程

1. **读状态**：核对 [`ROADMAP.md`](./ROADMAP.md)、`git status`、`git diff --stat` 与最近提交日志，确认改动范围未越界、未干扰并行 worktree。
2. **跑门禁**：按 [`AGENTS.md`](./AGENTS.md) §5.6 严守单包串行与 `--maxWorkers=10` 执行 `typecheck`、`vitest`、`build`（禁止多包并发拉满本机 CPU）。
3. **查红线**：
   - `packages/shared` 是否保持客户端、服务端与 `apps/admin` 单一契约源；
   - 服务端是否全路由 Zod 校验、PG16 + SQLite 双端迁移同步、事务幂等与防重领完备；
   - 是否通过 WebView 110 CSS 兼容门禁（`webview-css-compat.test.ts`）、P9.5 32 枚图标锁哈希门禁与零表格/零黑话门禁；
   - 是否满足 3D 资产按需解码释放规范（[`art/ASSET-COMPRESSION-AND-LOADING-NORM.md`](./art/ASSET-COMPRESSION-AND-LOADING-NORM.md)）；
   - 是否严密隔离 `raw_assets/`、`js-origin/`、`LOCAL_NOTES.md`、`.env`、密钥与本地数据库，且法币支付保持 `PAYMENT_CHANNELS_ENABLED=false`。
4. **出结论**：简明汇报「通过项 / 阻塞与非阻塞问题（附精确文件与行号）/ 实测证据与未验证边界 / 下一步建议」。
