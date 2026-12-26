# Phase 10 · TS 单体路线收口、统一 GM 运营后台与文档记忆交接规范

| 字段 | 内容 |
| --- | --- |
| 文档编号 / 版本 | `P10-TS-CONSOLIDATION-001` / `v1.3`（已移除完成验收的 WP22；含 WP30 内置横屏玩家商城 + 完整 GM 运营后台设计） |
| 创建日期 | 2026-12-24 |
| 所在仓库 / 基线 | `E:\google\workspace\js\js-next`（分支 `main`，commit `7c641df`） |
| 战略前提 | Java 后端迁移路线（`js-next-server` 与 `feat/proto-client`）已于 2026-12-24 正式终止并清理；全项目坚定沿用 TypeScript Monorepo 单体路线（`@js/shared` + `@js/server` + `@js/client`） |
| 前置依赖 | Phase 9.5（WP0–WP15）、Phase 9.6（双轨解锁与指引）、Phase 9.7（`7c641df`，已独立审计验收） |
| 数据库迁移预留 | WP25：SQLite `0021_p10_ops_admin.sql`（idx 21）/ PG `0019_p10_ops_admin.sql`（idx 19）；WP30：SQLite `0022_p10_player_mall.sql`（idx 22）/ PG `0020_p10_player_mall.sql`（idx 20）（当前最新 SQLite `0020_p9_7_limited_events_parity` / PG `0018_p9_7_limited_events_parity`） |
| 适用对象 | 负责后续实施与审计的所有 Agent（DSH / AGY / Codex / Gemini）与开发者 |

---

## 0. 全局工程红线（所有 WP 必须遵守）

1. **单一数据源（SSOT）**：所有接口契约、枚举、错误码、奖励结构必须先定义在 `packages/shared`，前后端共同引用，严禁双端各写一套类型或校验。
2. **服务端权威与安全默认关闭（fail-closed）**：
   - 价格计算、库存/限购扣减、奖励发放、VIP 判定、活动窗口校验一律在服务端事务内完成，统一使用 `ctx.now()`。
   - 涉及真实法币支付的开关 `PAYMENT_CHANNELS_ENABLED` 仅 `'true'` / `'1'` 开启；`ADMIN_CONSOLE_KEY`、`PAYMENT_CALLBACK_SECRET` 未配置时必须拒绝访问（HTTP `403`），禁止硬编码默认密钥。
   - 严禁把密码、Token、API Key、HMAC Secret 写入代码、日志或 Git 仓库。
3. **双端数据库迁移同步**：任何表结构变更必须同时更新 `apps/server/src/db/schema.sqlite.ts` + `drizzle/0021_*.sql`（及 `drizzle/meta/_journal.json`）和 `apps/server/src/db/schema.pg.ts` + `drizzle-pg/0019_*.sql`（及 `drizzle-pg/meta/_journal.json`）。所有时间戳统一为 Unix 毫秒整数（PG `BIGINT`，SQLite `INTEGER`）。
4. **Android WebView（Chrome/110）兼容红线**：前端样式严禁使用 Chrome 111+ 特性，变更后必须通过 `apps/client/src/__tests__/webview-css-compat.test.ts`。
5. **只读源数据与最小改动原则**：严禁修改 `raw_assets/` 与 `data/tables/extracted/`；非本 WP 目标文件不得顺手格式化或大面积重构。
6. **分支与防丢失红线（吸取 Java 迁移教训）**：禁止在未推送远程或未完成交接单落盘前直接删除包含本地提交的仓库/worktree；删除任何分支前必须先确认 `git log main..HEAD` 与未跟踪文件状态。

---

## 1. 总体排期与工作包总览（4 个 Sprint / 8 个 WP）

| Sprint | 优先级 | 工作包 | 目标摘要 | 依赖 | 并行性 |
| --- | --- | --- | --- | --- | --- |
| **Sprint 1** | **P0** | **WP23** | 玩家商城、支付通道与 CDK 专项核对 | 无 | 独立推进 |
| **Sprint 2** | **P1** | **WP24** | 统一 Admin 鉴权与限流守卫抽离（`lib/admin-auth.ts`） | Sprint 1 签收 | 前置基础 |
| | **P1** | **WP25** | 运维后台数据表、审计日志、封禁/踢线、全服邮件/公告 API | WP24 | 依赖 WP24 |
| | **P1** | **WP26** | 统一 `/admin` Web 运营控制台 UI 整合 | WP24、WP25 API 契约 | 契约冻结后可并行 |
| | **P1** | **WP30** | 玩家商城（基于 `player-mall-prototype`）横屏 UI 重构与游戏内置直嵌 | WP23（商城核对）、WP25（公告/迁移号） | 可与 WP26 并行 |
| **Sprint 3** | **P2** | **WP27** | MuMu 12（WebView 110）Release APK 全链路实机终验（含内置玩家商城） | Sprint 1–2 | 可与 WP28 并行 |
| | **P2** | **WP28** | Docker（SQLite + PG16/Redis7）、nginx `/ws` 与一键脚本实跑 | Sprint 1–2 | 可与 WP27 并行 |
| **Sprint 4** | **P3** | **WP29** | 性能精修（DrawCall / 大组件拆分）、分支卫生、文档同步与发版 Tag | Sprint 3 | 分步推进 |

---

## 2. Sprint 1（P0）：玩家商城、支付通道与 CDK 专项核对

### WP23 · 玩家商城、支付通道与 CDK 专项深度核对

**目标**：对 TS 现有商城与兑换系统做一次逐项权威性与体验核对（补足原 Java 迁移中断后丢失的商城核对闭环）。

**涉及核心文件**：
- 服务端：`apps/server/src/routes/shop.ts`、`apps/server/src/services/wp7-shops.ts`、`apps/server/src/routes/p97-limited-shops.ts`、`apps/server/src/services/p97-limited-shops.ts`、`apps/server/src/routes/cdk.ts`、`apps/server/src/services/cdk.ts`
- 前端：`apps/client/src/ui/panels/ShopPanel.tsx`、`apps/client/src/ui/panels/p97/LiveOpsEventsPanel.tsx`、`apps/client/src/ui/panels/p97/FestivalEventsPanel.tsx`
- 已有测试：`apps/server/src/__tests__/wp7-shops-economy.test.ts`、`apps/server/src/__tests__/p97-limited-shops.test.ts`、`apps/server/src/__tests__/cdk-vip.test.ts`、`apps/server/src/__tests__/p97-payment-channels.test.ts`

**逐项核对矩阵**（每项必须标明代码行号与测试覆盖）：
1. **常规 / 神秘 / 兑换 / VIP 每日商店（`shop.ts` + `wp7-shops.ts`）**：
   - 前端传参是否只含商品 ID / 数量 / `requestId`，价格与货币类型是否 100% 由服务端查表决定；
   - `count <= 0`、超大数量溢出、非整数、无效 `shopType` 是否被 Zod 严格拒绝；
   - 神秘商店手动刷新与特殊日触发的次数上限、冷却时间、扣费与重随原子性；
   - 仓库扩容（`/depot/expand`）与招财（`/exchange/wealth`）/ 战魂兑换（`/exchange/practice`）/ 天神赐宝（`/god-collect`）幂等防连点（`requestId` 校验）；
   - 回购（`GET/POST /shop/back`）是否防重复回购、过期清理与原价/折价规则一致；
   - VIP 权益投影（`GET /vip/privileges`）与购买上限/折扣实际扣减是否一致。
2. **限时商店（`p97-limited-shops.ts`）**：
   - 波次切换时间完全依赖 `ctx.now()` 与 `event_window_overrides`；
   - `(player_id, shop_limit_id, item_id)` 唯一约束与并发购买测试（同一玩家连发 2 个并发请求仅成功 1 次）；
   - 原版历史时间戳过期后的循环排期/GM 覆盖表现是否符合预期，不出现白屏。
3. **CDK 兑换（`cdk.ts`）**：
   - 确认禁止通过模板 ID 直领；批次启用/停用、过期时间、总次数上限与单玩家限领防重放；
   - 兑换码大小写归一化与错误提示不泄露有效码信息。
4. **客户端交互（`ShopPanel.tsx` 等）**：
   - 检查余额不足、限购已满、支付通道关闭三种状态下的按钮禁用态与文案；
   - 检查是否存在死按钮、重复点击发两次请求（缺少 `inFlight` 锁）或错误 toast 吞没。

**交付产出**：
- 核对清单写入 `docs/memory/handoffs/HANDOFF-YYYYMMDD-WP23-SHOP-AUDIT.md`；
- 补充缺失的并发与边界回归测试，必要时修复发现的 bug。

---

## 3. Sprint 2（P1）：统一 GM 运营后台与运维闭环

### 3.0 GM 运营后台完整功能蓝图（运营工作项全集）

为确保 `/admin` 独立运营控制台不仅具备基础运维能力，还能完整支撑日常商业化与客服运营，下表按 **7 大运营域** 冻结后台应具备的全部工作项，并明确与现有接口（`admin-vip.ts`、`p97-event-admin.ts`）及 `WP25 / WP26 / WP30` 的归属关系：

| 运营域 | 核心工作项（运营日常操作） | 能力来源与落点 | 安全与校验红线 |
| --- | --- | --- | --- |
| **1. CDK 兑换码运营** | ① **批次创建**：自定义固定通用码（如 `VIP666`）或批量随机码（前缀/数量/长度），配置奖励组合（复用 708 物品选择器）、生效/失效时间窗（`startsAt`/`expiresAt`）、单码最大兑换次数、单玩家限领规则与用途备注；<br>② **导出与分发**：生成当次支持 **CSV / TXT 一键导出**（库内仍只存 HMAC 哈希，严禁落明文）；<br>③ **批次管理与核销查询**：按 `batchId` 分组统计（总数/已核销/剩余）、单码或整批一键启停/作废、按玩家 ID/批次查询核销流水与发奖快照 | 复用增强 `admin-vip.ts`（`POST /admin/cdk`、`PATCH /admin/cdk/:id`）+ WP25 新增批次统计、整批启停与核销记录查询接口 | 禁止绕过兑换码通过模板 ID 直领；所有创建/作废/导出操作强制落 `admin_audit_logs` |
| **2. 礼包、商城与商业化配置** | ① **玩家商城礼包 CRUD**：在线配置礼包名称、分类（每日提升/成长助力/限时特惠/特权卡）、售价与货币类型、奖励内容（708 物品选择器）、限购周期与次数（日限/周限/终身）、等级/开服天数门槛、排序权重与上下架时间窗；<br>② **充值档位与首充双倍**：配置各档位赠送额度、首充双倍开关，支持客服对单玩家重置指定档位首充状态；<br>③ **特权卡（周卡/月卡）配置与补发**：配置每日领取奖励与有效天数，支持客服对异常单手动补发或延期；<br>④ **砸金蛋活动配置**：配置奖池道具与权重、保底次数（`pityLimit`）、单抽/十连消耗、全服大奖播报阈值与开关 | WP25（运营配置表 + 读写 API）+ WP30（玩家商城读取生效）+ WP26（配置页签） | 价格/概率/奖励 100% 服务端校验（权重之和 > 0、单价/数量范围受 Zod 限制）；改价与下架必须二次确认并记录变更前后快照 |
| **3. VIP 成长与权益设置** | ① **VIP 等级阈值配置**：可视化编辑 VIP 0–20 成长值阈值（强制 VIP 0 = 0 且严格递增），支持**影响预览**（保存前展示受影响的升级/降级玩家数），保存后热生效并自动触发 `reconcileVipLevels` 全服重算；<br>② **VIP 成长规则与权益配置**：配置充值/消费折算 VIP 成长值倍率、各等级权益条目（标题、文案、解锁等级、是否仅预览、商城折扣/每日刷新次数/仓库扩容等数值参数）与 VIP 专属等级礼包；支持一键恢复默认配置；<br>③ **单玩家 VIP 精准调控**：向指定玩家直接增减/设定 `vipGrowth` 或 `vipLevel`，并填写调整理由 | 复用增强 `vip-config.ts` & `admin-vip.ts`（`PUT /admin/vip-config`、`/reset`、`POST /admin/grant`）+ WP25 补影响预览与审计 | 阈值破坏性调整、恢复默认配置需二次确认；严禁跳过 `reconcileVipLevels` 导致等级与成长值不一致 |
| **4. 活动窗口与全局开关** | ① **活动排期覆盖**：集中查看并热覆盖限时商店、节日活动、累充/累消、全服消费排行等活动起止时间窗（`event_window_overrides`），支持一键清除覆盖恢复默认排期；<br>② **运营功能开关（Feature Flags）**：集中管理玩家商城、砸金蛋、邀请返利、自助冠名、结算维护时段（如 `23:55–00:10` 维护提示）等运行时开关；<br>③ **支付通道状态与测试入账**：只读展示 `PAYMENT_CHANNELS_ENABLED` 环境变量状态；仅非生产环境开放 `mock-credit` 测试入账用于联调验证 | 复用 `p97-event-admin.ts`（`/events/windows`、`/override`、`mock-credit`）+ WP25 新增全局开关配置 API | `PAYMENT_CHANNELS_ENABLED` 仅能由服务端环境变量控制，后台严禁提供绕过开关；生产环境 `mock-credit` 强制置灰且后端返 `403` |
| **5. 玩家客服、资产与风控** | ① **玩家检索与全景画像**：按 `playerId`/昵称/用户名/仅看在线/仅看封禁分页检索；查看货币、等级、VIP、背包关键物品、近期充值/消费流水、特权卡状态、CDK 核销记录与关联操作审计；<br>② **定向发奖与资产补发**：支持通过 708 物品选择器向单玩家发奖（可选择“直发入包”或“走系统邮件发奖”并必填备注原因）；<br>③ **自助冠名审核（联动 WP30）**：查看玩家提交的冠名申请队列，执行通过/驳回并自动发邮件通知结果；<br>④ **账号风控处置**：在线踢下线（`wsHub.kickPlayer`）、临时封禁（指定时长）/永久封禁与解封 | 复用 `POST /admin/grant` + WP25 玩家/封禁/踢线 API + WP30 冠名审核接口 | 封禁同步拦截登录 + 存量 JWT + WS 握手并实时踢线；高额发奖与封禁需二次确认 |
| **6. 全服邮件与滚动公告** | ① **定向 / 分段 / 全服补偿邮件**：按指定玩家列表、最低等级（`minLevel`）或全服筛选，支持复用 708 物品选择器配置附件，自动生成 `idempotencyKey` 防重复投递，游标分批（100 人/批）异步/分段送达并返回投递回执；<br>② **全服滚动公告与维护通知**：支持 `info / warning / maintenance` 分级、定时生效/过期时间窗、启停/编辑/删除与效果预览；启用且在生效窗内时经 WS 实时广播至在线玩家 | WP25 新增邮件广播与公告 CRUD API + WP26 邮件/公告页签 | 附件单次数量与总价值受服务端硬上限约束；全服发信必须弹“预计影响人数 + 附件汇总”二次确认窗 |
| **7. 运营概览与审计追溯** | ① **运营大盘概览**：实时在线人数、活跃 WS 连接数、总账号/玩家数、启用中活动与公告数、支付开关状态、最近 10 条高危操作快照；顶部醒目展示环境标识（`DEV / STAGING / PROD`）；<br>② **不可篡改审计日志**：记录全后台所有写操作（`actor`、`ip`、`action`、`target`、脱敏 `before/after` 摘要），支持按操作人/动作/目标 ID/时间段筛选与 CSV 导出 | WP25 `admin_audit_logs` + `GET /admin/overview` + `GET /admin/audit-logs` | `admin_audit_logs` 只增不改不删；严格脱敏，严禁记录 `ADMIN_CONSOLE_KEY`、JWT 或支付密钥 |

---

### WP24 · 统一 Admin 鉴权与限流守卫抽离

**现状痛点**（已核实源码）：
- `apps/server/src/routes/admin-vip.ts`（L64–L149）与 `apps/server/src/routes/p97-event-admin.ts`（L31–L126）各自复制粘贴了 `checkAdminAuthRateLimit`、`recordAdminAuthFailure`、`safeKeyEquals` 和限流 Map。
- `admin-vip.ts` 仅接受 `X-Admin-Key`，`p97-event-admin.ts` 同时支持 `X-Admin-Key` 和 GM 账号 Bearer Token，策略不统一且无法统一记录操作人身份 `actor`。

**改造方案**：
1. 新建 `apps/server/src/lib/admin-auth.ts`：
   - 统一 `ADMIN_AUTH_WINDOW_MS`（10 分钟）、`ADMIN_AUTH_MAX_FAILURES`（10 次）、`ADMIN_AUTH_MAX_BUCKETS`（2048 桶），使用全局共享限流器；
   - 定义操作人类型：
     ```ts
     export interface AdminActor {
       authType: 'admin_key' | 'gm_account';
       id: string;        // 'admin_key' 或 user.id
       username: string;  // 'ADMIN_CONSOLE' 或 user.username
       ip: string;
     }
     ```
   - 暴露 `requireAdminAccess(ctx, options?: { allowGmBearer?: boolean })` Fastify `preHandler`，鉴权成功后写入 `request.adminActor`（通过 Fastify 类型扩展声明）。
   - 提供 `createAdminKeyAuthCheck`、`safeKeyEquals`（`timingSafeEqual` 封装）、`allowedGmUsernames(ctx)`。
2. 改造 `apps/server/src/routes/admin-vip.ts` 与 `apps/server/src/routes/p97-event-admin.ts`，删除两处重复限流/比对函数，统一改为调用 `requireAdminAccess`。
3. 增补单测 `apps/server/src/__tests__/admin-auth.test.ts`：覆盖未配置密钥 `403`、错密钥 `401`、第 11 次触发 `429 RATE_LIMITED`、合法密钥清空桶、普通玩家 Bearer 拒绝 `403`、GM 白名单 Bearer 允许（仅当 `allowGmBearer: true`）。

**验收标准**：
- 全仓库再无第二份 `adminAuthFailureBuckets`；
- 既有 `cdk-vip.test.ts` 与 `p97-payment-channels.test.ts` 全绿；
- 新增 `admin-auth.test.ts` 全绿。

---

### WP25 · 运维后台数据表、审计日志、封禁/踢线、全服邮件/公告 API

**数据库迁移**（同步双端）：
- SQLite：`apps/server/drizzle/0021_p10_ops_admin.sql` + `apps/server/src/db/schema.sqlite.ts` + `drizzle/meta/_journal.json`（idx 21）
- PostgreSQL：`apps/server/drizzle-pg/0019_p10_ops_admin.sql` + `apps/server/src/db/schema.pg.ts` + `drizzle-pg/meta/_journal.json`（idx 19）

**新增 / 扩展表结构**：
1. `users` 表扩展封禁字段（允许 null，兼容存量账号）：
   - `banned_until`（INTEGER / BIGINT，nullable；`null` 未封禁，大于 `now` 临时封禁，`-1` 约定为永久封禁或用 `9999999999999`）——推荐统一规则：`banned_until > ctx.now()` 即封禁中，永久封禁使用单独布尔列 `is_banned`（default false）更清晰不易踩坑；
   - `ban_reason`（TEXT，nullable）。
2. `admin_audit_logs`（管理员操作审计日志表，**只增不改不删**）：
   - `id`（TEXT PK）、`actor_type`（`'admin_key' | 'gm_account'`）、`actor_id`（TEXT）、`actor_name`（TEXT）、`actor_ip`（TEXT）、`action`（TEXT，如 `vip.config.update`、`player.grant`、`player.ban`、`player.unban`、`player.kick`、`cdk.create`、`cdk.toggle`、`event.window.override`、`event.window.delete`、`event.mock_credit`、`mail.broadcast`、`announcement.create`、`announcement.toggle`）、`target_type`（TEXT，nullable）、`target_id`（TEXT，nullable）、`summary`（TEXT）、`payload_json`（TEXT，脱敏后 JSON，禁止落密钥）、`created_at`（INTEGER / BIGINT）。
   - 索引：`idx_admin_audit_created_at(created_at DESC)`、`idx_admin_audit_action(action, created_at)`、`idx_admin_audit_target(target_type, target_id)`。
3. `system_announcements`（全服滚动公告/系统通知表）：
   - `id`（TEXT PK）、`title`（TEXT）、`content`（TEXT）、`severity`（`'info' | 'warning' | 'maintenance'`）、`enabled`（boolean，default true）、`starts_at`（INTEGER / BIGINT，nullable）、`expires_at`（INTEGER / BIGINT，nullable）、`created_by`（TEXT）、`created_at`（INTEGER / BIGINT）、`updated_at`（INTEGER / BIGINT）。
   - 索引：`idx_announcements_active(enabled, starts_at, expires_at)`。
4. `ops_runtime_configs`（通用运营热配置表，供礼包/充值档位/特权卡/砸金蛋/全局运营开关持久化，替代分散的本地 JSON 文件以兼容多实例与 PostgreSQL）：
   - `config_key`（TEXT PK，如 `'mall_goods'`、`'recharge_tiers'`、`'privilege_cards'`、`'egg_pool'`、`'ops_feature_flags'`）、`config_json`（TEXT，严格经对应 Zod Schema 校验）、`version`（INTEGER，乐观锁防并发覆盖）、`updated_by`（TEXT）、`updated_at`（INTEGER / BIGINT）。

**共享协议扩展**（`packages/shared/src/schemas/p10-ops-admin.schema.ts`）：
- 定义并导出所有查询/请求/响应 Zod Schema（严格 `.strict()` 与分页上限 `limit <= 100`）。

**服务端改造范围**：
1. 新建 `apps/server/src/services/admin-audit.ts`：提供 `writeAdminAuditLog(repos, actor, input)`，并在 `admin-vip.ts`、`p97-event-admin.ts` 以及本 WP 全部写操作事务或提交后强制调用（写失败不静默吞错或明确记录错误日志）。
2. 封禁校验挂载：
   - 修改 `apps/server/src/lib/auth.ts` 的 `requireAuth`（或登录与受保护路由公共校验）以及 `apps/server/src/routes/auth.ts` 登录接口：查询用户封禁状态，命中封禁返回 HTTP `403 ACCOUNT_BANNED` 并附带 `banReason` 与 `bannedUntil`。
   - 修改 `apps/server/src/ws/hub.ts`：
     - 新增 `kickPlayer(playerId: string, reason: string): number` 方法（发送系统 error/kick 通知后关闭该玩家所有 socket，复用既有 `cleanup` 逻辑清理 PvP 房间）；
     - 新增 `onlinePlayerIds(): string[]` 方法，供后台查看在线人数与玩家在线态；
     - 在 `/ws` 握手鉴权时校验封禁状态，已封禁账号直接拒绝握手。
3. 新建 `apps/server/src/routes/p10-ops-admin.ts`（统一挂 `requireAdminAccess(ctx)`，前缀 `/api/v1/admin`）：
   - `GET /admin/players?q=&page=1&limit=20&onlineOnly=false`：按 playerId/玩家名/用户名分页检索，返回等级、VIP、货币摘要、封禁状态、是否在线、最后登录时间。
   - `GET /admin/players/:playerId`：单玩家详情只读视图（基础资源、最近登录、封禁状态、最近充值流水摘要、最近 20 条审计记录）。
   - `POST /admin/players/:playerId/ban`：`{ reason, durationMs?: number | null }`（null 表示永久封禁），落库并立即调用 `wsHub.kickPlayer`，写入审计日志。
   - `POST /admin/players/:playerId/unban`：解除封禁并写入审计日志。
   - `POST /admin/players/:playerId/kick`：`{ reason }`，强制断开在线 WS 连接并写入审计日志。
   - `POST /admin/mail/broadcast`：`{ targetPlayerIds?: string[], minLevel?, title, body, attachments: Reward[], expiresAt?, idempotencyKey }`，复用 `services/mail.ts` 的 `sendPlayerMail` 分批投递（防单次全表 OOM：按游标分批 100 人，并限制单次最大附件数量/安全上限），写入审计日志。
   - `GET /admin/announcements`、`POST /admin/announcements`、`PATCH /admin/announcements/:id`、`DELETE /admin/announcements/:id`：创建/启停/删除公告；启用新公告且在生效窗内时通过 `wsHub.broadcast('notifications', 'system_announcement', ...)` 实时推送。
   - `GET /announcements/active`（玩家侧公开接口，无需 Admin 密钥）：返回当前生效公告，供前端登录后展示。
   - `GET /admin/audit-logs?action=&actor=&targetId=&page=1&limit=50`：分页检索管理员操作审计日志（支持 `format=csv` 导出）。
   - `GET /admin/overview`：返回在线玩家数、活跃 WS 连接数、总账号/玩家数、启用中公告与活动数、`paymentChannelsEnabled` 状态、当前运行环境标识。
   - **运营配置增强接口**（覆盖 3.0 运营蓝图中的 CDK / VIP / 礼包 / 开关闭环）：
     - `GET /admin/cdk/batches`、`PATCH /admin/cdk/batch/:batchId`、`GET /admin/cdk/redemptions?batchId=&playerId=&page=1&limit=50`：CDK 批次汇总统计、整批启停/作废、核销流水查询；
     - `POST /admin/vip-config/preview`：输入拟保存的 VIP 阈值配置，只读试算并预览全服受影响升降级玩家数量（不落库）；
     - `GET /admin/ops-config/:configKey`、`PUT /admin/ops-config/:configKey`（带 `expectedVersion` 乐观锁）：统一读写礼包目录、充值档位/首充双倍、特权卡配置、砸金蛋奖池与全局运营开关，写前严格走 `@js/shared` Zod 校验并落审计日志；
     - `POST /admin/players/:playerId/privilege-grant` 与 `POST /admin/players/:playerId/first-recharge-reset`：客服补发/延期特权卡、重置指定档位首充双倍（均需备注原因并写审计）；
     - `GET /admin/crown-applications`、`POST /admin/crown-applications/:id/review`：玩家自助冠名申请审核（联动 WP30，审核结果自动发系统邮件通知）。
4. 在 `apps/server/src/routes/index.ts` 注册 `p10OpsAdminRoutes`（与现有路由保持一致风格）。

**单测覆盖**（新建 `apps/server/src/__tests__/p10-ops-admin.test.ts`）：
- 封禁后登录 `403 ACCOUNT_BANNED`、已持有旧 JWT 请求 `403`、`/ws` 握手拒绝；
- 封禁/踢线会真实关闭在线 WS 连接并返回断开连接数；
- 全服邮件按 `idempotencyKey` 重复调用不重复发信，`minLevel` 筛选准确；
- 公告生效时间窗过滤与 WS 广播验证；
- 每次写操作均产生一条脱敏后的 `admin_audit_logs` 记录，不含密钥明文。

---

### WP26 · 统一 `/admin` Web 运营控制台 UI 整合

**目标**：在不污染玩家客户端包体积的前提下，演进现有独立后台页面 `apps/server/src/admin/vip-console.html`（或拆分为 `apps/server/src/admin/console/` 下的静态 HTML/CSS/JS 模块，确保不进 `apps/client` 打包产物），提供统一运维入口 `/admin`（保留 `/admin/vip` 兼容重定向）。

**功能页签（8 个运营 Tab，完整覆盖 3.0 运营蓝图）**：
1. **运营概览**：环境警示条（`DEV / STAGING / PROD`）、在线人数、WS 连接数、玩家总数、启用中活动/公告数、支付开关状态、最近 10 条高危操作审计快照。
2. **玩家与客服**：按 ID/昵称/在线/封禁筛选、单玩家全景画像抽屉（货币/VIP/流水/特权卡/CDK 核销记录）、在线踢下线、临时/永久封禁与解封、定向发奖/调 VIP（复用 `POST /admin/grant`）、特权卡补发、首充双倍重置、自助冠名审核队列。
3. **VIP 成长与权益**：VIP 0–20 成长阈值可视化编辑（带“影响人数试算预览”）、消费/充值折算倍率、VIP 权益条目与等级礼包配置、热保存与一键恢复默认。
4. **CDK 兑换码管理**：按批次分组视图与核销统计、自定义通用码 / 批量随机码生成（内置 708 物品选择器、时间窗、单码/单人上限）、生成当次 **CSV / TXT 一键导出**、单码与整批启停作废、核销流水查询。
5. **商城礼包与砸金蛋配置**：玩家商城礼包 CRUD（分类/定价/限购/奖励内容/上下架时间窗）、充值档位与首充双倍配置、周卡/月卡特权配置、砸金蛋奖池权重与保底配置（联动 WP30，保存带乐观锁与变更预览）。
6. **活动窗口与全局开关**：对接 `/api/v1/admin/events/windows`、`/override`、`/override/:eventKey`、`mock-credit`（仅非生产可点，生产环境置灰说明），并集中管理商城/砸金蛋/邀请返利/结算维护窗口等运行时功能开关。
7. **全服邮件与公告**：定向/等级筛选/全服邮件发放（708 物品选择器、`idempotencyKey` 自动生成、影响人数与附件汇总二次确认弹窗、投递回执）、全服滚动公告创建/启停/删除与即时预览。
8. **审计日志**：按动作类型、操作人、目标 ID、时间范围分页筛选，展示脱敏 `before/after` 变更摘要，支持 CSV 导出。

**安全与体验要求**：
- 页面严格设置 `Cache-Control: no-store` 与基础 CSP 响应头，所有动态渲染文本使用 `textContent` / 转义防 XSS（禁止直接拼接玩家名/邮件正文进 `innerHTML`）。
- 封禁、踢线、全服邮件、恢复默认 VIP 配置等高危操作必须弹二次确认对话框。
- `ADMIN_CONSOLE_KEY` 仅保存在页面内存或 `sessionStorage`（默认提供“清除密钥/退出”按钮），禁止写入 `localStorage` 持久化明文。

---

### WP30 · 玩家商城（基于 `player-mall-prototype`）横屏 UI 重构与游戏内置直嵌

**原型来源与核心定位**：
- 参考目录：`E:\google\workspace\js\player-mall-prototype`（包含 18 个竖屏 Web 页面、`site/` 原版前端与 `fixtures/` 演示种子；`server.mjs` 仅为本地内存演示桩，**不作为后端实现参考**）。
- **直嵌重构原则**：严禁通过 `<iframe>` 嵌套原版竖屏 HTML / Layui / Vue2 页面。必须使用主工程技术栈（React 19 + Tailwind CSS + `@js/shared` Zod 契约 + `ModalHost` 懒加载）原生重构，融入游戏主视觉（深墨鎏金风格），直接复用当前玩家 JWT 与角色身份（免二次登录与绑角），适配游戏内置横屏视口。

#### 1. 原型页面裁剪与功能映射矩阵

| 分类 | 原型页面（`player-mall-prototype/site/`） | 内置化落地方案 |
| --- | --- | --- |
| **核心直嵌重构** | `recharge.html` + `/mock-pay`（充值中心） | 合并为**充值中心**页签：VIP 进度条、多档位网格（含首充双倍与赠送试算），复用 `p97-payment` 支付通道与 `PAYMENT_CHANNELS_ENABLED` fail-closed 开关（关闭时展示清晰禁用态；非生产环境允许走测试/模拟入账验证） |
| | `shop.html`（道具直购商城） | 合并为**礼包商城**页签：分类筛选、横屏多列礼包卡片、限购/已购次数展示、购买确认弹层；全部价格与限购 100% 由服务端权威表校验，不信任客户端传价 |
| | `usercenter.html`（个人中心核心功能） | 合并为**特权与兑换**页签：货币/代币总览、周卡/月卡每日特权领取（`can_claim_today` 与剩余天数）、积分/代币兑换；每日签到直接复用游戏既有签到系统，禁止写双套签到状态 |
| | `vip.html`（VIP 中心与消费记录） | 合并为**VIP 与流水**页签：VIP 1–12 权益卡片矩阵、累计消费进度、消费与充值流水记录分页（对齐现有 `WP7 /vip/privileges`） |
| | `activity.html` / `activity-detail.html`（累充/累消/排行/自助冠名） | 合并为**累充与冠名**页签：每日累充、累计消费、全服消费排行榜、自助冠名申请；与既有 `LiveOpsEventsPanel` / `FestivalEventsPanel` 明确数据边界，避免同一充值行为重复领奖 |
| | `zajindan.html` + `zajindan/index.html`（砸金蛋） | 合并为**砸金蛋**页签：单抽/十连、保底计数器、奖品池预览、个人抽奖记录分页与全服大奖播报 |
| **灰度可选（默认关）** | `fission-promo.html`（邀请返利） | 受服务端配置开关控制，默认关闭；仅保留游戏内邀请码复制与返利记录视图，不做外部推广落地页 |
| **明确剔除（不嵌入）** | `index.html`、`register.html`、`fission-register.html`、`role-bind.html`、`game-landing.php/.html`、`pay-bridge.html`、`chat/chat.html`、`agent-change.html`、`zone-transfer.html`、`notice/gxgg.html` | 玩家已在游戏内完成登录与角色创建，无需独立账号/绑角/转区/换代理/外部跳板；聊天复用游戏内 `ChatDrawer`，公告复用 WP25 `GET /announcements/active` |

#### 2. 竖屏 → 横屏 UI 适配规范（硬性红线）

1. **目标视口**：以 **`640×360` CSS px（MuMu 12 / 主流安卓横屏，DPR=3）** 为基准下限，同时自适应 `1280×720` 及桌面宽屏，严格保证 **0 横向溢出**（`scrollWidth <= clientWidth`）。
2. **布局骨架重构**：
   - 原型 `shop-shell.css` 采用「顶栏 50px + 跑马灯 36px + 底部 Tab 50px」竖屏结构，在 360px 高度下会吞掉近 40% 空间，必须彻底废弃；
   - 改为游戏内标准横屏三区结构：**左侧紧凑垂直导航栏（宽 96–112px，承载 5–6 个页签）+ 顶部薄资源条（高 36–40px，展示平台币/元宝/代币/VIP 等级/关闭按钮）+ 右侧自适应内容滚动区（卡片按 2 列 @640px / 3–4 列 @宽屏排布）**。
3. **交互与弹层**：
   - 礼包购买确认、VIP 权益说明、砸金蛋奖池与十连结果采用轻量居中弹层或右侧抽屉，禁止出现超长竖屏表单或外站整页跳转；
   - 所有下单/领奖/抽奖按钮必须具备 `inFlight` 防连点锁、余额不足/限购已满/支付关闭禁用态与明确错误 toast；触控热区不小于 36×36px。
4. **WebView 110 与资产净洁红线**：
   - 严禁使用 Chrome 111+ CSS 特性，变更后必须通过 `apps/client/src/__tests__/webview-css-compat.test.ts`；
   - 严禁直接复用原型 `site/uploads/` 中的外部游戏图片或残留“跃动小子”品牌文案、外部 QQ 群广告及硬编码路径 `/shop/`、`/uploads/`，全部图标与文案走主工程统一资产与配置表。

#### 3. 架构、契约与双端迁移规划

- **共享协议**：新建 `packages/shared/src/schemas/p10-player-mall.schema.ts`，导出商城配置、礼包目录与购买、特权卡领取、消费流水、砸金蛋抽卡、自助冠名申请等 Zod `.strict()` Schema（统一沿用主工程 Fastify REST 响应与错误码规范，**不照搬**原型 PHP `{ code: 1 }` 包装）。
- **数据库迁移（双端同步）**：
  - SQLite：`apps/server/drizzle/0022_p10_player_mall.sql` + `schema.sqlite.ts` + `drizzle/meta/_journal.json`（idx 22）；
  - PostgreSQL：`apps/server/drizzle-pg/0020_p10_player_mall.sql` + `schema.pg.ts` + `drizzle-pg/meta/_journal.json`（idx 20）；
  - 新增/扩展表：`player_mall_purchases`（礼包限购计数与幂等 `request_id`）、`player_privilege_cards`（周卡/月卡有效期与每日领取时间）、`player_egg_state` & `player_egg_logs`（砸金蛋锤子/保底/抽奖日志）、`player_crown_applications`（自助冠名申请与审核状态），复用或关联既有充值/消费流水表。
- **服务端模块**：
  - 新建 `apps/server/src/services/p10-player-mall.ts` 与 `apps/server/src/routes/p10-player-mall.ts`（挂 `requireAuth` + 玩法解锁守卫，注册到 `routes/index.ts`）；
  - 所有价格计算、限购扣减、特权跨日判定、砸金蛋保底与发奖均在服务端事务内基于 `ctx.now()` 完成；
  - 冠名审核与商城开关可接入 WP26 `/admin` 控制台（复用 `requireAdminAccess` 与 `admin_audit_logs`）。
- **前端组件拆分**（防止新增千行大组件，单文件建议 ≤ 400 行）：
  - 新建目录 `apps/client/src/ui/panels/mall/`：`PlayerMallPanel.tsx`（横屏壳层与左侧导航）、`MallRechargeTab.tsx`、`MallGoodsTab.tsx`、`MallPrivilegeTab.tsx`、`MallVipLedgerTab.tsx`、`MallActivityCrownTab.tsx`、`MallEggTab.tsx`；
  - 在 `apps/client/src/ui/overlays/ModalHost.tsx` 注册懒加载面板，并在主城 HUD（`HudRoot` / 商城入口）提供清晰直达入口（与现有 `ShopPanel` 坊市商店明确区分：坊市偏游戏内常规/神秘/兑换玩法商店，玩家商城偏充值/礼包/特权/砸金蛋商业化中心，或提供顶栏互切入口）。

#### 4. 验收标准

- 服务端单测 `apps/server/src/__tests__/p10-player-mall.test.ts` 全绿：覆盖并发限购防超买、余额不足拒绝、`requestId` 幂等、特权卡同日防重领与跨日可领、砸金蛋单抽/十连扣费与保底触发、自助冠名校验、`PAYMENT_CHANNELS_ENABLED=false` 下法币下单返回 `403`；
- 前端单测 `apps/client/src/__tests__/p10-player-mall-ui.test.tsx` 与 `webview-css-compat.test.ts` 全绿；
- `640×360` 横屏下实测 0 横向溢出、0 死按钮、0 原型品牌残留词（`跃动小子` 等）与 0 外部跳出链接；
- 交接单写入 `docs/memory/handoffs/HANDOFF-YYYYMMDD-WP30-PLAYER-MALL.md`。

---

## 4. Sprint 3（P2）：双端实机与部署终验

### WP27 · MuMu 12（WebView 110）Release APK 全链路实机终验

**前置条件**：MuMu 12 实例 `测试`（`127.0.0.1:16448`，`640x360` CSS px / `DPR=3`）已启动，`adb reverse tcp:3001 tcp:3001` 就绪。

**执行步骤与验收项**：
1. 构建并安装最新 Release APK：`pnpm art:apk:release` → `adb -s 127.0.0.1:16448 install -r <apk>`。
2. 逐项点验并通过 CDP 采集 Console / PageError / Network：
   - 冷启动、登录与随机起名（`create_namess`）、登录欢迎播报（`create_eventss`）；
   - 主城 3D 渲染、渐进解锁（Lv.1/4/8/10/20 与抽屉动态伸缩）与聚光灯指引；
   - 完整 3D 战斗演出、大招 Cut-in、新战斗 SFX（126 条 `sfx_v2` 无缺失报错）；
   - 商城（常规/神秘/回购/限时商店）、节日活动、商业化活动预览与支付关闭禁用态；
   - **内置横屏玩家商城（WP30）**：验证 `640×360` 横屏下左侧导航切页、充值档位与支付关闭禁用态、礼包直购、特权卡每日领取、VIP 消费流水、砸金蛋单抽/十连与冠名入口，确认 0 横向溢出、0 外部跳出、0 死按钮；
   - 4 个橙将任务链入口、WP12 图鉴/事件领奖（无“仅记录不发奖”提示）；
   - 存档导出/导入（含生产 HMAC 签名验签）；
   - 账号封禁后客户端提示与踢下线重连行为；
   - 全服公告展示。
3. 执行 `adb logcat` 巡检：断言零 FATAL EXCEPTION、零 WebView 崩溃。
4. **硬指标**：`consoleErrors: []`、`exceptions: []`、`httpFailures: []`、0 横向溢出、0 死按钮。

### WP28 · Docker 部署、PG 集成与一键启动脚本实跑

1. **SQLite 默认栈**：`.\scripts\deploy.ps1 -Action up`，验证 `/health`、`/admin`、`/ws` 与重启后数据持久化。
2. **PostgreSQL 16 + Redis 7 栈**：`.\scripts\deploy.ps1 -Action up -Mode postgres`：
   - 验证 `drizzle-pg/0000..0019` 从空库全量迁移成功；
   - 显式启用 PG 环境变量，跑通服务端默认跳过的 **4 条 PG 集成测试（4/4 PASS）**；
   - 验证经 nginx 反向代理带 Bearer / query token 的 `/ws` 实时 PK 长连接、全服公告广播与踢下线断开。
3. **Windows 一键启动**：实跑 `start-jiangshen.bat`（非仅 `JS_NEXT_CHECK_ONLY=1` 干跑），验证端口检测、健康检查与浏览器打开正常。

---

## 5. Sprint 4（P3）：性能精修、代码债清理与发版

### WP29 · 性能精修、大组件拆分、卫生治理与发布 Tag

1. **主城 3D 渲染性能优化**：复测主城场景 DrawCall（Phase 6.5 基线约 151 → 目标 `≤ 80`），检查 `InstancedMesh` 合批、阴影投射范围与纹理内存，记录前后对比数据。
2. **前端超大组件渐进拆分**（2026-12-24 实测 Top 10 行数，仅拆分高频维护或有 bug 的文件，避免无意义大改）：
   - `apps/client/src/ui/panels/p7/ArtifactGemRunePanel.tsx`（1,683 行）
   - `apps/client/src/ui/panels/p7/Wp8ProgressionPanel.tsx`（1,180 行）
   - `apps/client/src/ui/panels/ShopPanel.tsx`（1,150 行）
   - `apps/client/src/ui/panels/p7/Wp10EquipmentPanel.tsx`（1,113 行）
   - `apps/client/src/ui/panels/wp12/Wp12ContentPanel.tsx`（1,060 行）
   - `apps/client/src/ui/panels/wp14b/SocialEventsPanel.tsx`（991 行）
   - `apps/client/src/ui/panels/WelfarePanel.tsx`（977 行）
   - `apps/client/src/ui/panels/PlayerHubPanel.tsx`（970 行）
   - `apps/client/src/ui/panels/AdventurePanel.tsx`（966 行）
   - `apps/client/src/ui/panels/HeroStagePanel.tsx`（919 行）
   - **建议首批仅拆 `ShopPanel.tsx` 与 `ArtifactGemRunePanel.tsx`**（按页签拆子组件，保证单测与行为零回归）。
3. **仓库卫生与旧分支清理**（清理前须向项目负责人二次确认）：
   - 裁决未合入旧分支 `feat/p8-global-ui-redesign-dsh`（`13a20f9`）是否废弃；
   - 批量清理已合入 `main` 的 19 个历史分支（`feat/p9.5-*`、`feat/p9.6-*`、`audit/original-apk-gap` 等）；
   - 评估并清理 `js-next` 根目录 4 个历史 P7 交接单（`WT_HANDOFF_ARTIFACT_GEM.md`、`WT_HANDOFF_DATA_STORY.md`、`WT_HANDOFF_ICONS_MAPS.md`、`WT_HANDOFF_PVE_TOWERS.md`），归档或移入 `docs/memory/handoffs/`；
   - 手动关闭占用进程后删除空壳目录 `E:\google\workspace\js\js-next-server`；WP30 签收后评估归档或清理外部竖屏原型目录 `E:\google\workspace\js\player-mall-prototype`。
4. **可选远期项（不阻塞发版）**：
   - 公网多实例部署时补齐基于 Redis pub/sub 的 WS 跨实例广播（公告/踢线/实时 PK）；
   - 接入真实法币支付渠道并开启 `PAYMENT_CHANNELS_ENABLED=true`；
   - 接入 Live2D 真实渲染适配器；
   - 接入 5 张拆分随机起名词库表（`name_lasts` 等 1,396 行）。
5. **正式发版**：打 Git Release Tag（如 `v1.0.0-ts`），更新 `README.md` 与 `docs/ROADMAP.md`。

---

## 6. 文档、记忆与交接规范（强制执行）

本规范旨在彻底解决两类历史问题：① 根目录与 `js-next/docs/` 进度失步；② 删分支/换 Agent/换会话后丢失审计细节与决策背景。

### 6.1 单一真相源（SSOT）目录布局

**权威文档一律放在 Git 仓库 `E:\google\workspace\js\js-next\docs\` 下随代码提交维护**：

| 文件 / 目录 | 角色 | 体积上限 | 更新时机 |
| --- | --- | --- | --- |
| `docs/ROADMAP.md` | 里程碑总览与状态看板（顶部总览必须永远与最新 Phase 同步） | 无硬限，保持精简 | 每个 WP/Phase 审计签收或变更时 |
| `docs/MEMORY.md` | **索引级长期记忆**（环境事实、当前生效架构结论、最近里程碑摘要） | **≤ 100 行 / 8 KB** | 每次任务收尾时追加或刷新索引 |
| `docs/memory/MEMORY.archive.md` | 历史阶段流水归档（超出 100 行时从 `MEMORY.md` 移入） | 可增长，仅按关键词检索 | `MEMORY.md` 接近上限时 |
| `docs/memory/DECISIONS.md` | **关键架构决策日志（ADR）**（只记录背景、方案对比、裁决结论与影响） | 按条目追加 | 发生重大技术/业务取舍时（如终止 Java 迁移） |
| `docs/memory/handoffs/HANDOFF-YYYYMMDD-WPxx-<slug>.md` | **单次工作包/审计交接单**（含精确命令、测试结果、未验证项与下一步） | 单篇清晰精炼 | 每个 WP 提交审计、跨 Agent 交接或中断前 |
| `docs/Pxx-*.md` | 各阶段执行方案文档（如本文件 `P10-TS-CONSOLIDATION-AND-OPS-PLAN.md`） | 按需 | 新阶段启动前冻结 |

> **根目录副本同步规则**：`E:\google\workspace\js\ROADMAP.md` 与 `E:\google\workspace\js\MEMORY.md` 不再独立手改两套正文；建议保留轻量指针说明或每次发版时从 `js-next/docs/` 同步覆盖，杜绝再次出现“根目录停在 P6.5、仓库内已到 P9.7”的误判。

### 6.2 签收状态机（严禁虚标完成）

所有 WP 与里程碑只允许使用以下 5 种状态：
1. `规划中`：仅写入方案文档，未建分支/未改代码。
2. `开发中`：代码编写中，尚未跑通全部门禁。
3. `开发自检通过（待审计）`：开发侧已跑通测试并写好交接单，但尚未经独立复核或真机验收。
4. `审计退回`：独立审计发现 P0/P1 问题，交接单内列明精确文件路径、行号与复现方式。
5. `已签收合并`：独立审计通过 + 必跑验证命令实测全绿 + 必要真机验收通过 + 已合入 `main` 并推送远程。

**诚实表述铁律**：汇报与交接单中必须分两栏明确写出 **「已实测通过」** 和 **「未验证 / 跳过」**（例如 PG 集成 4 条跳过就必须写明跳过原因），禁止把“代码写完”或“上轮跑过”写成“已验收”。

### 6.3 交接单标准模板（复制即用）

每次完成一个 WP、触发上下文交接、切换 Agent 或准备删除分支前，必须先新建 `docs/memory/handoffs/HANDOFF-YYYYMMDD-WPxx-<slug>.md`：

```markdown
# HANDOFF · WPxx <简短标题>

- **日期 / 执行者 / 审阅者**：YYYY-MM-DD / <DSH|AGY|Codex|人> / <Gemini|人>
- **分支 / 基线 / 最新 Commit**：`feat/p10-wpXX` / `main@xxxxxxx` / `yyyyyyy`
- **当前状态**：`开发中` | `开发自检通过（待审计）` | `审计退回` | `已签收合并`

## 1. 本次改动范围（真实变更文件清单）
- `path/to/file.ts`：一句话说明改动点

## 2. 已实测通过（附原始命令与关键数字）
- `pnpm -r typecheck`：PASS
- `pnpm --filter @js/server test`：XX passed, X skipped（写明跳过项与原因）
- `pnpm -r build`：PASS

## 3. 未验证 / 已知风险 / 暂缓项
- 例如：尚未在 MuMu 12 WebView 110 实测；4 条 PG 集成测试因本地无 PG 实例跳过。

## 4. 数据迁移 / 环境变量 / 破坏性变更
- 迁移文件：`0021_...sql` / `0019_...sql`
- 新增环境变量：`XXX`（默认值及 fail-closed 行为）

## 5. 接手者下一步（直接可执行的 1-3 条指令）
1. ...
```

### 6.4 `DECISIONS.md` ADR 条目模板

```markdown
## ADR-YYYYMMDD-<简短编号>：<决策标题>
- **状态**：已生效 / 已废弃（被 ADR-xxx 替代）
- **背景**：为什么需要做这个决定（引用真实数据或痛点）。
- **备选方案**：列出 2 个以上考虑过的选项。
- **最终裁决**：选择了什么，放弃了什么。
- **影响与收尾动作**：受影响的仓库、分支、迁移与文档；后续若变更需满足什么条件。
```

> **建议首批补录的 ADR**：`ADR-20261224-01：终止 Java 后端迁移并全线回归 TypeScript 单体路线`。

### 6.5 每次任务收尾 6 步检查清单（Definition of Done）

1. `git status` 检查无临时脚本（`_scratch_*`）、原版资产、`.db`、`.env` 或明文密钥泄漏。
2. `git diff --check` 无空白/冲突标记错误。
3. 跑完本 WP 对应门禁命令（记录真实退出码与通过/跳过数量）。
4. 生成/更新 `docs/memory/handoffs/HANDOFF-YYYYMMDD-WPxx-<slug>.md`。
5. 若产生长期事实或里程碑推进，更新 `docs/ROADMAP.md` 与 `docs/MEMORY.md`（若 `MEMORY.md` > 100 行，同步归档旧段落到 `docs/memory/MEMORY.archive.md`）；若发生重大决策，追加 `docs/memory/DECISIONS.md`。
6. 提交并推送至远程分支（**严禁只留本地提交不推送就切走或删目录**）。

---

## 7. 附录：推荐首轮执行分工与分支规范

- **分支命名**：`feat/p10-wp23-shop-audit`、`feat/p10-wp24-admin-auth`、`feat/p10-wp25-ops-api`、`feat/p10-wp26-admin-ui`、`feat/p10-wp30-player-mall`、`perf/p10-wp29-cleanup`。
- **推荐首轮派工**：
  1. **审计 Agent（独立会话）**：执行 **WP23**（商城/支付/CDK 深度核对），输出 `HANDOFF` 报告。
  2. **开发 Agent（DSH 主力）**：WP23 问题清零后，串行落地 **WP24** → **WP25**（锁死共享 Schema 与双端迁移 `0021`/`0019`），随后推进 **WP30** 服务端契约与双端迁移（`0022`/`0020`）。
  3. **UI / 测试协作者（AGY 子智能体）**：在 WP25 / WP30 API 契约冻结后，并行推进 **WP26**（`/admin` 8 页签运营控制台）与 **WP30**（`apps/client/src/ui/panels/mall/` 横屏内置玩家商城 UI 与单测）。
  4. **验收阶段**：共同执行 **WP27**（MuMu 12，含内置玩家商城横屏终验）与 **WP28**（Docker/PG/bat），签收后进入 **WP29** 发版。
