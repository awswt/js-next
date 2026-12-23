/**
 * WP18 商业化活动持久化表（不含支付基座拥有的 order/recharge/window 表）。
 *
 * 所有表同时提供 SQLite 与 PostgreSQL 定义；`getP97MonetizationTables()` 按当前
 * 方言 facade 返回对应 Drizzle 表对象。DDL 兜底仅供隔离测试使用，正式迁移由
 * `drizzle/0020_p9_7_*.sql` 与 `drizzle-pg/0018_p9_7_*.sql` 管理。
 */
import { and, eq } from 'drizzle-orm';
import type { DatabaseHandle, DbExecutor } from './client.js';
import { getActiveSchemaDialect, type SchemaDialect } from './schema.js';
import {
  p97GrouponPools as grouponPoolsPg,
  p97PlayerConsumeLedger as playerConsumeLedgerPg,
  p97PlayerEventTierClaims as playerEventTierClaimsPg,
  p97PlayerFundState as playerFundStatePg,
} from './schema.pg.js';
import {
  p97GrouponPools as grouponPoolsSqlite,
  p97PlayerConsumeLedger as playerConsumeLedgerSqlite,
  p97PlayerEventTierClaims as playerEventTierClaimsSqlite,
  p97PlayerFundState as playerFundStateSqlite,
} from './schema.sqlite.js';

export const p97MonetizationSqliteTables = {
  playerConsumeLedger: playerConsumeLedgerSqlite,
  playerFundState: playerFundStateSqlite,
  playerEventTierClaims: playerEventTierClaimsSqlite,
  grouponPools: grouponPoolsSqlite,
} as const;

export const p97MonetizationPgTables = {
  playerConsumeLedger: playerConsumeLedgerPg,
  playerFundState: playerFundStatePg,
  playerEventTierClaims: playerEventTierClaimsPg,
  grouponPools: grouponPoolsPg,
} as const;

export type P97PlayerConsumeLedgerRow =
  typeof playerConsumeLedgerSqlite.$inferSelect;
export type P97PlayerFundStateRow = typeof playerFundStateSqlite.$inferSelect;
export type P97PlayerEventTierClaimRow =
  typeof playerEventTierClaimsSqlite.$inferSelect;
export type P97GrouponPoolRow = typeof grouponPoolsSqlite.$inferSelect;

export function getP97MonetizationTables(
  dialect: SchemaDialect = getActiveSchemaDialect(),
): typeof p97MonetizationSqliteTables {
  return (
    dialect === 'postgres'
      ? p97MonetizationPgTables
      : p97MonetizationSqliteTables
  ) as unknown as typeof p97MonetizationSqliteTables;
}

/** 读取/插入当前玩家的团购池（事务内调用）；首次访问按需建行。 */
export async function ensureGrouponPool(
  exec: DbExecutor,
  grouponType: number,
  periodKey: string,
  now: number,
  dialect?: SchemaDialect,
): Promise<P97GrouponPoolRow> {
  const { grouponPools } = getP97MonetizationTables(dialect);
  await exec
    .insert(grouponPools)
    .values({
      id: `gp:${grouponType}:${periodKey}`,
      grouponType,
      periodKey,
      participantCount: 0,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing();
  const rows = await exec
    .select()
    .from(grouponPools)
    .where(
      and(
        eq(grouponPools.grouponType, grouponType),
        eq(grouponPools.periodKey, periodKey),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) throw new Error('groupon_pools 初始化失败');
  return row;
}

const ensuredHandles = new WeakSet<DatabaseHandle>();

const SQLITE_DDL: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS player_consume_ledger (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL,
    spend_kind TEXT NOT NULL,
    product_kind TEXT NOT NULL DEFAULT 'consume',
    product_ref_id TEXT NOT NULL DEFAULT '',
    idempotency_key TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p97_consume_ledger_player_idem ON player_consume_ledger(player_id, idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_consume_ledger_player_created ON player_consume_ledger(player_id, created_at)`,
  `CREATE TABLE IF NOT EXISTS player_fund_state (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    fund_id INTEGER NOT NULL,
    activated_by_order_id TEXT,
    source TEXT NOT NULL,
    purchased_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p97_fund_state_player_fund ON player_fund_state(player_id, fund_id)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_fund_state_player ON player_fund_state(player_id)`,
  `CREATE TABLE IF NOT EXISTS player_event_tier_claims (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    event_key TEXT NOT NULL,
    period_key TEXT NOT NULL,
    slot_key TEXT NOT NULL,
    source_table TEXT NOT NULL,
    raw_rewards_json TEXT NOT NULL,
    applied_rewards_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p97_tier_claims_unique ON player_event_tier_claims(player_id, event_key, period_key, slot_key)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_tier_claims_player_event ON player_event_tier_claims(player_id, event_key)`,
  `CREATE TABLE IF NOT EXISTS groupon_pools (
    id TEXT PRIMARY KEY,
    groupon_type INTEGER NOT NULL,
    period_key TEXT NOT NULL,
    participant_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p97_groupon_pool_type_period ON groupon_pools(groupon_type, period_key)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_groupon_pool_period ON groupon_pools(period_key)`,
];

const PG_DDL: readonly string[] = SQLITE_DDL.map((statement) =>
  statement.replace(/\bINTEGER\b/g, 'BIGINT'),
);

export async function ensureP97MonetizationSchema(
  handle: DatabaseHandle,
): Promise<void> {
  if (ensuredHandles.has(handle)) return;
  const statements = handle.dialect === 'postgres' ? PG_DDL : SQLITE_DDL;
  for (const statement of statements) {
    await handle.client.execute(statement);
  }
  ensuredHandles.add(handle);
}
