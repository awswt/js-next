# Architecture Decision Records (ADR)

## ADR-20261224-01：终止 Java 后端迁移并全线回归 TypeScript 单体路线
- **状态**：已生效
- **背景**：Java 后端迁移路线（`js-next-server` 与 `feat/proto-client`）维护双端契约成本高且导致商城核对与运维能力停滞；而 TS 单体仓库（`@js/shared` + `@js/server` + `@js/client`）已稳定落地至 Phase 9.7。
- **备选方案**：
  1. 继续双线并行维护 Java 与 TS 后端。
  2. 彻底终止 Java 迁移，全项目坚定沿用 TypeScript Monorepo 单体路线并补齐统一 GM 运营后台与内置横屏玩家商城。
- **最终裁决**：选择方案 2，集中资源完成 Phase 10（WP23–WP30）收敛、运维闭环与 Release 发版。
- **影响与收尾动作**：
  - 全部新增契约一律落在 `packages/shared`，双端数据库迁移（SQLite + PG）同步维护；
  - 保留 `js-next-server` / `player-mall-prototype` 目录待人工确认后再清理，绝不未经确认直接删除。
