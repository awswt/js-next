# Architecture Decision Records (ADR)

## ADR-20261224-01：终止 Java 后端迁移并全线回归 TypeScript 单体路线
- **状态**：已生效（已收尾）
- **背景**：Java 后端迁移路线（`js-next-server` 与 `feat/proto-client`）维护双端契约成本高且导致商城核对与运维能力停滞；而 TS 单体仓库（`@js/shared` + `@js/server` + `@js/client`）已稳定落地至 Phase 9.7。
- **备选方案**：
  1. 继续双线并行维护 Java 与 TS 后端。
  2. 彻底终止 Java 迁移，全项目坚定沿用 TypeScript Monorepo 单体路线并补齐统一 GM 运营后台与内置横屏玩家商城。
- **最终裁决**：选择方案 2，集中资源完成 Phase 10（WP23–WP30）收敛、运维闭环与 Release 发版。
- **影响与收尾动作**：
  - 全部新增契约一律落在 `packages/shared`，双端数据库迁移（SQLite + PG）同步维护；
  - 空壳目录 `js-next-server` 已清理，`player-mall-prototype` 已归档至 `archive/player-mall-prototype/`（`4997204`）。

## ADR-20261226-02：主开发与联机数据库标准化为 PostgreSQL 16 + SQLite 双栈同步
- **状态**：已生效
- **背景**：随着系统表扩展至 125 张 Drizzle 静态 Schema 表 + Wave 6/7/WP13 幂等运行表（合计 155+ 张），仅依赖单文件 SQLite 难以支撑并发联机与生产级运维需求，但本地单机零配置体验仍需保留。
- **最终裁决**：服务端通过 Drizzle ORM 维护 `drizzle/`（SQLite）与 `drizzle-pg/`（PostgreSQL 16）双端迁移及 `ensure*Schema` 双栈幂等建表；开发与 Docker 联机环境优先以 PostgreSQL 16 + Redis 7 为标准栈，任何 Schema 变更必须同步覆盖双栈与单测。

## ADR-20261226-03：商业化与支付能力采用 `PAYMENT_CHANNELS_ENABLED=false` Fail-Closed 解耦策略
- **状态**：已生效
- **背景**：原早期规范要求彻底移除充值与 VIP 界面，但在还原原版商城、特权卡、砸金蛋与活动体验时，需要保留完整 UI 与免费/元宝/CDK 玩法循环，同时严守个人学习与非商业化合规红线。
- **最终裁决**：内置横屏一体化玩家商城（`WanbaoMallPanel`）与运营活动全部走服务端权威校验；真实法币支付通道强制 `PAYMENT_CHANNELS_ENABLED=false` 默认关闭（fail-closed，法币下单返回 `403`），免费领取、元宝兑换、CDK 与活动预览正常可用。

## ADR-20261226-04：以独立 `apps/admin` LiveOps Studio 替代单页后台并推行 UI 双轨设计
- **状态**：已生效（已合入 `main`：`8fca234` / `4997204`）
- **背景**：旧单文件 `apps/server/src/admin/vip-console.html` 缺乏可视化配置编辑、二次确认 Diff 与物品选择器，且玩家端早期面板存在大量原生 `<table>` 与工程术语泄露。
- **最终裁决**：
  1. 新建独立子包 `apps/admin`（Vite 6 + React 19 + Tailwind 4，端口 `5174`，线上由 `/admin` 托管），彻底退役 `vip-console.html` 且零污染 `apps/client` 与 APK 包体；
  2. 玩家端全面升级为「象牙宣纸 × 琉璃星穹」亮底卷轴与 2.5D 视差舞台（令牌写入 `ART_DIRECTION.md`），并以静态单测强制零 `<table>`/零原生表单控件/零工程黑话。

## ADR-20261226-05：美术资源生产路线切换为「极致原模翻新」底座
- **状态**：已生效（离线 16 批次 / 1,494 项已全量内置，增量按 `3D-ASSET-UPGRADE-SOP.md` 迭代）
- **背景**：早期 `art-bible.md` 与 `ART_SEMI_AUTO_REFINEMENT_SPEC.md` 规划的「Hunyuan3D 从零生成网格 + 15 骨重绑 + Animagine XL 重绘」在全量 395 武将与数千套战斗特效规模下难以还原原版 48 骨丝滑动作与多图层粒子节奏。
- **最终裁决**：全面切换至 [`docs/art/UNIFIED_ART_UPGRADE_PLAN.md`](../art/UNIFIED_ART_UPGRADE_PLAN.md) 定义的「极致原模翻新」管线——直接复用原版完整骨骼与全套动画曲线，经 Blender 5.3 无头平滑/细分、ComfyUI Krea2 Turbo 2× 高清贴图翻新、`unity_meta.json` 提取粒子与曲线并在 Three.js 端三渲二与 HDR 回放；同时废止旧 `ART_DIRECTION.md` §4.1 全员性转口径（延续 D-06 7.5 头身东方仙侠基线），保留 D-04 分产线审批与人工视觉验收门禁。
