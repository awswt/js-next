import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import { getP97MonetizationTables } from '../db/p97-monetization-events.schema.js';
import type { SchemaDialect } from '../db/schema.js';
import { appError } from '../lib/errors.js';

export interface P97ConsumeLedgerResult {
  amount: number;
  idempotent: boolean;
}

export interface P97ConsumeLedgerInput {
  amount: number;
  spendKind: string;
  productKind?: string;
  productRefId?: string;
  idempotencyKey?: string;
}

/**
 * Transaction-safe consumption ledger helper for real charge flows.
 * The caller owns the transaction and must pass the authoritative server time.
 */
export async function recordPlayerConsumeInTx(
  tx: DbExecutor,
  playerId: string,
  amount: number,
  spendKind: string,
  productKind: string,
  productRefId: string,
  idempotencyKey: string,
  now: number,
  dialect?: SchemaDialect,
): Promise<P97ConsumeLedgerResult> {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw appError('VALIDATION_ERROR', '消费记账金额必须为正整数');
  }
  if (!spendKind.trim() || !productKind.trim() || !idempotencyKey.trim()) {
    throw appError('VALIDATION_ERROR', '消费记账来源与幂等键不能为空');
  }
  const { playerConsumeLedger } = getP97MonetizationTables(dialect);
  const inserted = await tx
    .insert(playerConsumeLedger)
    .values({
      id: `cn_${randomUUID()}`,
      playerId,
      amount,
      spendKind: spendKind.trim(),
      productKind: productKind.trim(),
      productRefId: productRefId.trim(),
      idempotencyKey: idempotencyKey.trim(),
      createdAt: now,
    })
    .onConflictDoNothing()
    .returning({ id: playerConsumeLedger.id });
  return inserted.length > 0
    ? { amount, idempotent: false }
    : { amount: 0, idempotent: true };
}

export async function recordPlayerConsume(
  ctx: AppContext,
  playerId: string,
  input: P97ConsumeLedgerInput,
): Promise<{ amount: number; total: number; idempotent: boolean }> {
  const now = ctx.now();
  const idempotencyKey = input.idempotencyKey ?? `consume:${randomUUID()}`;
  return ctx.db.withTransaction(async (tx) => {
    const result = await recordPlayerConsumeInTx(
      tx,
      playerId,
      input.amount,
      input.spendKind,
      input.productKind ?? 'consume',
      input.productRefId ?? '',
      idempotencyKey,
      now,
      ctx.db.dialect,
    );
    const { playerConsumeLedger } = getP97MonetizationTables(ctx.db.dialect);
    const rows = await tx
      .select({ amount: playerConsumeLedger.amount })
      .from(playerConsumeLedger)
      .where(
        and(
          eq(playerConsumeLedger.playerId, playerId),
          eq(playerConsumeLedger.spendKind, 'gold'),
        ),
      );
    return {
      ...result,
      total: rows.reduce((sum, row) => sum + row.amount, 0),
    };
  });
}

export async function getPlayerConsumeTotalInTx(
  tx: DbExecutor,
  playerId: string,
  dialect?: SchemaDialect,
): Promise<number> {
  const { playerConsumeLedger } = getP97MonetizationTables(dialect);
  const rows = await tx
    .select({ amount: playerConsumeLedger.amount })
    .from(playerConsumeLedger)
    .where(
      and(
        eq(playerConsumeLedger.playerId, playerId),
        eq(playerConsumeLedger.spendKind, 'gold'),
      ),
    );
  return rows.reduce((sum, row) => sum + row.amount, 0);
}
