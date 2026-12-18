# PHASE6_5_KICKOFF_HANDOFF.md — 《将神》现代重制版 Phase 6.5（正式发版终验与品质精修）启动交接单

> **交接人**：Gemini（独立审计官）  
> **接收人**：DSH（总控主力开发） + AGY 子智能体（模型固定 `gemini-4-hydrogen`）  
> **交接日期**：2026-12-17  
> **当前基线**：Phase 6 代码审计与全部 2 项 P1 / 3 项 P2 缺陷修复已通过无缓存门禁验证并提交至本地 `main` 分支 `8233a13`（`113 files changed, 9413 insertions(+), 432 deletions(-)`）；后续已完成 Git LFS 迁移（`f78cf98`）与全量 395 将 2D 资产交付（`f0293ab`）。

---

## 1. Phase 6 基线状态与审计修复摘要

### 1.1 已通过的门禁快照（2026-12-17 实测，无缓存）
| 检查项 | 结果 | 关键指标 |
|---|---|---|
| `pnpm -r typecheck` | ✅ 3/3 通过 | `@js/shared`、`@js/server`、`@js/client` 零类型错误 |
| `pnpm -r build` | ✅ 3/3 通过 | 客户端主包 `index-BUSOpy3h.js` = `355.18 kB`（gzip `112.24 kB`），`GmConsolePanel` = `29.97 kB`（gzip `9.74 kB`），`vendor-three` = `1,399.31 kB`，零 Rollup 循环警告 |
| `@js/shared` Vitest | ✅ 3 文件 / 72 通过 | 战斗引擎 + 数据表 Zod 校验全绿 |
| `@js/client` Vitest | ✅ 13 文件 / 61 通过 | 含 `audio.test.ts` (5) 与 `phase6-client.test.ts` (7) |
| `@js/server` Vitest | ✅ 8 文件 / 79 通过 | `postgres.integration.test.ts` (4) 无外部 PG 时默认跳过；总计 **24 文件 / 212 测试通过** |
| 仓库卫生 | ✅ 干净 | 无 `_scratch`、`.db`、`.apk`、`.keystore`、`keystore.properties`、`public/assets`、`android/app/build` 泄漏 |

### 1.2 Phase 6 审计已修复的 5 项关键改动（Phase 6.5 开发务必保持不回退）
1. **存档导入不再触发外键级联清库（P1-1）**：`apps/server/src/db/backup-repository.ts` 改用 `replacePlayerBackupRows`，仅逆序删除 14 张子表，对 `players` 原地 `UPDATE`（剥离 `id`/`userId`），完整保留 `arena_rankings`、`battle_replays`、`chat_messages`。
2. **存档导出/导入生产防篡改签名与数值防线（P1-2）**：`packages/shared/src/schemas/phase6.schema.ts`、`apps/server/src/services/backup.ts`、`apps/server/src/routes/phase6.ts` 为备份 JSON 增加基于 `jwtSecret` 的 HMAC-SHA256 签名（`signature`）；`ENABLE_GM=false` 生产模式下强制 `timingSafeEqual` 验签，同时校验资源/等级/星级/强化上下界及字符串主键唯一性。
3. **跨方言实时绑定（P2-1）**：`backup-repository.ts` 使用 `getBackupTables()` 动态读取 `./schema.js` 实时导出，确保 `DB_DIALECT=postgres` 下不会误用静态 SQLite 表引用。
4. **3D 战报回放自动切入战斗 BGM（P2-2）**：`apps/client/src/App.tsx` 在 `activeScene === 'battle' || hasSpectateSession` 时切换战斗 BGM。
5. **Nginx 注释对齐（P2-3）**：`deploy/nginx.conf` 注释已修正为 `bodyLimit 4MB`。

---

## 2. Phase 6.5 核心任务清单（按优先级排序）

### P6.5-1：MuMu 模拟器 Release APK 全流程实机终验（必做，发版阻塞项）
- **背景**：Phase 6 审计前仅验证了 Debug APK 的登录、主城、设置 WS 与返回键，尚未安装验证 Release APK，也未覆盖修复后的最新前端构建与完整 3D 战斗/音频/GM/存档手测。
- **执行步骤**：
  1. 基于含 Phase 6 审计修复的最新代码重新执行 `pnpm --filter @js/client build` → `npx cap sync android` → `gradlew.bat assembleRelease`（确保 `keystore.properties` 本地签名可用且不入库）。
  2. 在 MuMu 实例「测试」（`127.0.0.1:16448`）卸载旧包并覆盖安装新 `app-release.apk`，记录冷启动耗时与横屏沉浸式安全区显示。
  3. 逐项实机点验并保留截图/日志证据：
     - 完整 3D 征战关卡（含满怒大招二次元 Cut-in、打击/技能音效、BGM 切换、1x/2x/3x 倍速与权威结算）；
     - 神将榜异步 PK 3D 回放与战斗 BGM 自动切换；
     - 设置面板音频开关与音量滑块实际听感；
     - GM 台（开发服 `ENABLE_GM=true`）发资源、补体力与一键导出/导入存档回滚；
     - 生产模式（`ENABLE_GM=false`）下验证篡改存档 JSON 导入被拦截（400）。
  4. 完整流程期间运行 `adb logcat -s Chromium WebView Capacitor AndroidRuntime:E`，确认零 `FATAL EXCEPTION`、零 `Uncaught` 异常、零白屏或 WebGL 上下文丢失。

### P6.5-2：Docker 镜像重建、Nginx 带 Token `/ws` 联调与一键脚本实跑（必做）
- **背景**：Phase 6 本地留存的 `js-next-p6-server:local` 与 `js-next-p6-web:local` 构建于 `db/seed.ts` 句柄关闭与本轮 5 项审计修复之前；且 Docker 栈内仅验证了无 token `/ws` 返回 401，未实跑经 nginx 代理的带 token 实时 PK 长连接；`start-jiangshen.bat` 仅做过 `JS_NEXT_CHECK_ONLY=1` 干跑。
- **执行步骤**：
  1. 执行 `docker compose -p js-next-p6 -f docker-compose.yml -f docker-compose.postgres.yml --profile pg build --no-cache` 重建镜像。
  2. 启动 PG16 + Redis7 + Server + Nginx 全栈，运行：
     - `TEST_DATABASE_URL` + `TEST_REDIS_URL` 指向容器执行 `apps/server/src/__tests__/postgres.integration.test.ts`（要求 4/4 全绿，零跳过）；
     - 经 nginx（`http://127.0.0.1:18080`）验证带 token 的 `/ws` 升级握手、心跳保活与双端实时 PK 匹配/结算；
     - 经 nginx 验证生产模式（`ENABLE_GM=false`）下 `/api/v1/backup/export` → 篡改拒绝 400 → 原样导入 200 且神将榜/战报不丢失；
     - 验证容器内 `db:seed` 幂等退出且无句柄挂起。
  3. 测试完毕执行 `docker compose ... down -v --remove-orphans` 彻底清理临时容器与卷。
  4. 在干净端口环境下实跑一次 `start-jiangshen.bat`（非 dry-run），确认自动拉起前后端、打开浏览器并可正常关闭，无中文乱码或路径空格报错。

### P6.5-3：P5-1b 高质量三渲二 3D 骨骼角色替换（品质核心项）
- **背景**：Phase 5 审计放行了由 `scripts/build-hero-glb.mjs` 生成的 `yunce.glb`、`zhaoyun.glb`、`diaochan.glb` 作为骨架占位资产。
- **执行步骤**：
  1. 通过正式三渲二（Cel-Shaded / NPR）资产管线产出首批 3 位核心武将（云策、赵云、貂蝉）的高品质带骨骼与标准动画片段（`Idle` / `Attack` / `Skill` / `Hit`）的 `.glb` 模型，确保单模型面数与贴图体积满足移动端横屏 60fps 预算（推荐 Draco/Meshopt 压缩、纹理 ≤ 1024px）。
  2. 接入 `apps/client` 角色资产清单与加载管线（保留占位降级兜底，不破坏 `public/assets/` 忽略策略）。
  3. 在桌面 1440×900 与移动横屏 844×390（以及 MuMu 实机）验证武将面板「3D 形象」360° 旋转预览与 3D 战场实景表现，提交双端截图供 Gemini 目检。

### P6.5-4：主城 3D DrawCall 性能优化与超大组件拆分（技术债治理）
- **背景**：当前主城 3D 场景 DrawCall 约 151（高于移动端 ≤ 80 预算）；部分前端单文件超过 400 行（如 `GmConsolePanel.tsx` 614 行等）。
- **执行步骤**：
  1. 排查主城 R3F 场景中重复材质与未合批装饰物，优先通过 `InstancedMesh`、合并静态几何体或共享材质将主城 DrawCall 压降至 **≤ 80**，且视觉画风严格保持 `ART_DIRECTION.md` 昼景晴空云海品质不降级。
  2. 将超过 400 行的前端组件（优先 `GmConsolePanel.tsx` 及 Phase 4/5 遗留大文件）按职责拆分为清晰子组件与 hooks，保持所有既有单测与 E2E 全绿。

### P6.5-5：多实例横向扩展支持（可选，视公网部署需求决定）
- **背景**：当前 Redis 仅用于 `/health` 探活与优雅关闭，WS 房间与世界聊天广播均在单进程内存态。
- **范围**：若计划在公网云服务器横向扩展多个 `server` 副本，基于现有 `ioredis` 客户端补齐 Redis Pub/Sub 通道（世界聊天广播 + 实时 PK 房间路由或粘性会话说明），并补充多实例集成测试；若保持单实例部署，则在 `deploy/README.md` 明确单实例约束即可跳过编码。

### P6.5-QA：正式发版收口与审计交接
- 完成终验后更新 [`ROADMAP.md`](./ROADMAP.md) 与 [`MEMORY.md`](./MEMORY.md)，并附上：
  - 全量无缓存门禁实测输出（`pnpm -r typecheck`、`pnpm -r build`、`pnpm test` + 外部 PG 4/4）；
  - MuMu Release APK 实机截图（主城、3D 战斗大招 Cut-in、新 3D 武将预览）与 `logcat` 巡检摘要；
  - 主城 DrawCall 优化前后实测对比数据；
  - `git status --short --untracked-files=all` 洁净证明。

---

## 3. 红线与工程纪律

1. **安全与数据权威红线**：严禁弱化或绕过 `importPlayerBackup` 的生产模式 HMAC 签名校验、数值上下界检查及 `replacePlayerBackupRows` 原地更新逻辑；严禁在任何路由引入 `Math.random()` 或客户端可伪造的结算数值。
2. **双数据库方言同步**：若涉及表结构变更，必须同步维护 `schema.sqlite.ts` 与 `schema.pg.ts` 及两套 Drizzle 迁移文件，且不得在模块顶层静态捕获 `schema.js` 的方言表引用。
3. **Git 卫生与密钥红线**：严禁将 `.apk`、`.keystore`、`keystore.properties`、`*.db`、`public/assets/`、`raw_assets/_scratch*`、`android/app/build`、`android/.gradle` 提交至仓库。
4. **提交纪律**：未经用户明确指令，禁止擅自执行 `git commit`、`git push` 或 `git tag`。

---

## 4. 启动前自检命令

```powershell
cd E:\google\workspace\js\js-next
git status --short --untracked-files=all
pnpm -r typecheck
pnpm -r build
pnpm --filter @js/shared test
pnpm --filter @js/client test
pnpm --filter @js/server test
```
