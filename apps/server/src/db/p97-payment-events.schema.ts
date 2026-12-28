import { and, desc, eq, sql } from 'drizzle-orm';
import type { DatabaseHandle, DbExecutor } from './client.js';
import { getActiveSchemaDialect, type SchemaDialect } from './schema.js';
import {
  p97EventWindowOverrides as eventWindowOverridesPg,
  p97PaymentOrderIntents as paymentOrderIntentsPg,
  p97PlayerRechargeLedger as playerRechargeLedgerPg,
} from './schema.pg.js';
import {
  p97EventWindowOverrides as eventWindowOverridesSqlite,
  p97PaymentOrderIntents as paymentOrderIntentsSqlite,
  p97PlayerRechargeLedger as playerRechargeLedgerSqlite,
} from './schema.sqlite.js';

export const p97PaymentSqliteTables = {
  paymentOrderIntents: paymentOrderIntentsSqlite,
  eventWindowOverrides: eventWindowOverridesSqlite,
  playerRechargeLedger: playerRechargeLedgerSqlite,
} as const;

export const p97PaymentPgTables = {
  paymentOrderIntents: paymentOrderIntentsPg,
  eventWindowOverrides: eventWindowOverridesPg,
  playerRechargeLedger: playerRechargeLedgerPg,
} as const;

export type PaymentOrderIntentRow = typeof paymentOrderIntentsSqlite.$inferSelect;
export type NewPaymentOrderIntentRow = typeof paymentOrderIntentsSqlite.$inferInsert;
export type EventWindowOverrideRow = typeof eventWindowOverridesSqlite.$inferSelect;
export type NewEventWindowOverrideRow = typeof eventWindowOverridesSqlite.$inferInsert;
export type PlayerRechargeLedgerRow = typeof playerRechargeLedgerSqlite.$inferSelect;
export type NewPlayerRechargeLedgerRow = typeof playerRechargeLedgerSqlite.$inferInsert;

export function getP97PaymentTables(
  dialect: SchemaDialect = getActiveSchemaDialect(),
): typeof p97PaymentSqliteTables {
  return (
    dialect === 'postgres' ? p97PaymentPgTables : p97PaymentSqliteTables
  ) as unknown as typeof p97PaymentSqliteTables;
}

export const P97_PAYMENT_SQLITE_DDL = [
  `CREATE TABLE IF NOT EXISTS payment_order_intents (
    order_id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    product_kind TEXT NOT NULL,
    product_ref_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'CNY',
    status TEXT NOT NULL DEFAULT 'pending',
    idempotency_key TEXT NOT NULL,
    fulfilled_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p97_payment_orders_player_idem
    ON payment_order_intents(player_id, idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_payment_orders_player_created
    ON payment_order_intents(player_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_payment_orders_status
    ON payment_order_intents(status)`,
  `CREATE TABLE IF NOT EXISTS event_window_overrides (
    event_key TEXT PRIMARY KEY,
    enabled INTEGER NOT NULL DEFAULT 1,
    starts_at INTEGER,
    ends_at INTEGER,
    wave_id TEXT,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS player_recharge_ledger (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    order_id TEXT REFERENCES payment_order_intents(order_id) ON DELETE SET NULL,
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'CNY',
    source TEXT NOT NULL,
    product_kind TEXT NOT NULL,
    product_ref_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p97_recharge_player_idem
    ON player_recharge_ledger(player_id, idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_recharge_player_created
    ON player_recharge_ledger(player_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_recharge_source
    ON player_recharge_ledger(source)`,
] as const;

export const P97_PAYMENT_PG_DDL = [
  `CREATE TABLE IF NOT EXISTS payment_order_intents (
    order_id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    product_kind TEXT NOT NULL,
    product_ref_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'CNY',
    status TEXT NOT NULL DEFAULT 'pending',
    idempotency_key TEXT NOT NULL,
    fulfilled_at BIGINT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p97_payment_orders_player_idem
    ON payment_order_intents(player_id, idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_payment_orders_player_created
    ON payment_order_intents(player_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_payment_orders_status
    ON payment_order_intents(status)`,
  `CREATE TABLE IF NOT EXISTS event_window_overrides (
    event_key TEXT PRIMARY KEY,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    starts_at BIGINT,
    ends_at BIGINT,
    wave_id TEXT,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS player_recharge_ledger (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    order_id TEXT REFERENCES payment_order_intents(order_id) ON DELETE SET NULL,
    amount_cents INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'CNY',
    source TEXT NOT NULL,
    product_kind TEXT NOT NULL,
    product_ref_id TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    created_at BIGINT NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_p97_recharge_player_idem
    ON player_recharge_ledger(player_id, idempotency_key)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_recharge_player_created
    ON player_recharge_ledger(player_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_p97_recharge_source
    ON player_recharge_ledger(source)`,
] as const;

const ensuredHandles = new WeakSet<DatabaseHandle>();

export async function ensureP97PaymentSchema(handle: DatabaseHandle): Promise<void> {
  if (ensuredHandles.has(handle)) return;
  const statements = handle.dialect === 'postgres' ? P97_PAYMENT_PG_DDL : P97_PAYMENT_SQLITE_DDL;
  for (const statement of statements) {
    await handle.client.execute(statement);
  }
  ensuredHandles.add(handle);
}

export function createP97PaymentRepository(
  exec: DbExecutor,
  dialect: SchemaDialect = getActiveSchemaDialect(),
) {
  const tables = () => getP97PaymentTables(dialect);

  return {
    findOrderById: async (orderId: string): Promise<PaymentOrderIntentRow | null> => {
      const { paymentOrderIntents } = tables();
      const rows = await exec
        .select()
        .from(paymentOrderIntents)
        .where(eq(paymentOrderIntents.orderId, orderId))
        .limit(1);
      return rows[0] ?? null;
    },

    findOrderByPlayerIdempotency: async (
      playerId: string,
      idempotencyKey: string,
    ): Promise<PaymentOrderIntentRow | null> => {
      const { paymentOrderIntents } = tables();
      const rows = await exec
        .select()
        .from(paymentOrderIntents)
        .where(
          and(
            eq(paymentOrderIntents.playerId, playerId),
            eq(paymentOrderIntents.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    insertOrderIfAbsent: async (
      row: NewPaymentOrderIntentRow,
    ): Promise<PaymentOrderIntentRow | null> => {
      const { paymentOrderIntents } = tables();
      const rows = await exec
        .insert(paymentOrderIntents)
        .values(row)
        .onConflictDoNothing()
        .returning();
      return rows[0] ?? null;
    },

    markOrderFulfilled: async (
      orderId: string,
      now: number,
    ): Promise<PaymentOrderIntentRow | null> => {
      const { paymentOrderIntents } = tables();
      const rows = await exec
        .update(paymentOrderIntents)
        .set({ status: 'fulfilled', fulfilledAt: now, updatedAt: now })
        .where(
          and(
            eq(paymentOrderIntents.orderId, orderId),
            eq(paymentOrderIntents.status, 'pending'),
          ),
        )
        .returning();
      return rows[0] ?? null;
    },

    cancelPendingOrder: async (
      orderId: string,
      now: number,
    ): Promise<PaymentOrderIntentRow | null> => {
      const { paymentOrderIntents } = tables();
      const rows = await exec
        .update(paymentOrderIntents)
        .set({ status: 'cancelled', updatedAt: now })
        .where(
          and(
            eq(paymentOrderIntents.orderId, orderId),
            eq(paymentOrderIntents.status, 'pending'),
          ),
        )
        .returning();
      return rows[0] ?? null;
    },

    findPendingOrderByProduct: async (
      playerId: string,
      productKind: string,
      productRefId: string,
    ): Promise<PaymentOrderIntentRow | null> => {
      const { paymentOrderIntents } = tables();
      const rows = await exec
        .select()
        .from(paymentOrderIntents)
        .where(
          and(
            eq(paymentOrderIntents.playerId, playerId),
            eq(paymentOrderIntents.productKind, productKind),
            eq(paymentOrderIntents.productRefId, productRefId),
            eq(paymentOrderIntents.status, 'pending'),
          ),
        )
        .orderBy(desc(paymentOrderIntents.createdAt))
        .limit(1);
      return rows[0] ?? null;
    },

    listPendingOrdersByPlayer: async (
      playerId: string,
    ): Promise<PaymentOrderIntentRow[]> => {
      const { paymentOrderIntents } = tables();
      return exec
        .select()
        .from(paymentOrderIntents)
        .where(
          and(
            eq(paymentOrderIntents.playerId, playerId),
            eq(paymentOrderIntents.status, 'pending'),
          ),
        )
        .orderBy(desc(paymentOrderIntents.createdAt));
    },

    listWindowOverrides: async (): Promise<EventWindowOverrideRow[]> => {
      const { eventWindowOverrides } = tables();
      return exec
        .select()
        .from(eventWindowOverrides)
        .orderBy(eventWindowOverrides.eventKey);
    },

    findWindowOverride: async (eventKey: string): Promise<EventWindowOverrideRow | null> => {
      const { eventWindowOverrides } = tables();
      const rows = await exec
        .select()
        .from(eventWindowOverrides)
        .where(eq(eventWindowOverrides.eventKey, eventKey))
        .limit(1);
      return rows[0] ?? null;
    },

    upsertWindowOverride: async (
      row: NewEventWindowOverrideRow,
    ): Promise<EventWindowOverrideRow> => {
      const { eventWindowOverrides } = tables();
      const rows = await exec
        .insert(eventWindowOverrides)
        .values(row)
        .onConflictDoUpdate({
          target: eventWindowOverrides.eventKey,
          set: {
            enabled: row.enabled ?? true,
            startsAt: row.startsAt ?? null,
            endsAt: row.endsAt ?? null,
            waveId: row.waveId ?? null,
            updatedAt: row.updatedAt,
          },
        })
        .returning();
      const saved = rows[0];
      if (!saved) throw new Error('event_window_overrides upsert returned no row');
      return saved;
    },

    deleteWindowOverride: async (eventKey: string): Promise<boolean> => {
      const { eventWindowOverrides } = tables();
      const rows = await exec
        .delete(eventWindowOverrides)
        .where(eq(eventWindowOverrides.eventKey, eventKey))
        .returning({ eventKey: eventWindowOverrides.eventKey });
      return rows.length > 0;
    },

    findRechargeByIdempotency: async (
      playerId: string,
      idempotencyKey: string,
    ): Promise<PlayerRechargeLedgerRow | null> => {
      const { playerRechargeLedger } = tables();
      const rows = await exec
        .select()
        .from(playerRechargeLedger)
        .where(
          and(
            eq(playerRechargeLedger.playerId, playerId),
            eq(playerRechargeLedger.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    findRechargeByOrderId: async (
      orderId: string,
    ): Promise<PlayerRechargeLedgerRow | null> => {
      const { playerRechargeLedger } = tables();
      const rows = await exec
        .select()
        .from(playerRechargeLedger)
        .where(eq(playerRechargeLedger.orderId, orderId))
        .limit(1);
      return rows[0] ?? null;
    },

    insertRechargeIfAbsent: async (
      row: NewPlayerRechargeLedgerRow,
    ): Promise<PlayerRechargeLedgerRow | null> => {
      const { playerRechargeLedger } = tables();
      const rows = await exec
        .insert(playerRechargeLedger)
        .values(row)
        .onConflictDoNothing()
        .returning();
      return rows[0] ?? null;
    },

    listRechargeByPlayer: async (
      playerId: string,
      limit = 100,
    ): Promise<PlayerRechargeLedgerRow[]> => {
      const { playerRechargeLedger } = tables();
      return exec
        .select()
        .from(playerRechargeLedger)
        .where(eq(playerRechargeLedger.playerId, playerId))
        .orderBy(desc(playerRechargeLedger.createdAt), desc(playerRechargeLedger.id))
        .limit(limit);
    },

    sumRechargeByPlayer: async (playerId: string, since?: number): Promise<number> => {
      const { playerRechargeLedger } = tables();
      const condition =
        since === undefined
          ? eq(playerRechargeLedger.playerId, playerId)
          : and(
              eq(playerRechargeLedger.playerId, playerId),
              sql`${playerRechargeLedger.createdAt} >= ${since}`,
            );
      const rows = await exec
        .select({ total: sql<number | string>`coalesce(sum(${playerRechargeLedger.amountCents}), 0)` })
        .from(playerRechargeLedger)
        .where(condition);
      return Number(rows[0]?.total ?? 0);
    },

    sumRechargeByPlayerInRange: async (
      playerId: string,
      startsAt: number,
      endsAt: number,
    ): Promise<number> => {
      const { playerRechargeLedger } = tables();
      const rows = await exec
        .select({
          total: sql<number | string>`coalesce(sum(${playerRechargeLedger.amountCents}), 0)`,
        })
        .from(playerRechargeLedger)
        .where(
          and(
            eq(playerRechargeLedger.playerId, playerId),
            sql`${playerRechargeLedger.createdAt} >= ${startsAt}`,
            sql`${playerRechargeLedger.createdAt} < ${endsAt}`,
          ),
        );
      return Number(rows[0]?.total ?? 0);
    },
  };
}

export type P97PaymentRepository = ReturnType<typeof createP97PaymentRepository>;
