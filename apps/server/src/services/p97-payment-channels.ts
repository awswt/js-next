import { randomUUID } from 'node:crypto';
import {
  PAYMENT_CHANNEL_DISABLED_CODE,
  PAYMENT_DISABLED_REASON,
  PaymentOrderIntentSchema,
  PlayerRechargeEntrySchema,
  type ActiveEventWindow,
  type CreatePaymentOrderRequest,
  type EventWindowOverrideRequest,
  type EventWindowView,
  type MockRechargeRequest,
  type MockRechargeResponse,
  type PaymentDefaultEventWindow,
  type PaymentOrderIntent,
  type PaymentRuntimeConfig,
  type PlayerRechargeEntry,
} from '@js/shared';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import {
  createP97PaymentRepository,
  ensureP97PaymentSchema,
  type EventWindowOverrideRow,
  type PaymentOrderIntentRow,
  type PlayerRechargeLedgerRow,
} from '../db/p97-payment-events.schema.js';
import { AppError, appError } from '../lib/errors.js';

export type { PaymentDefaultEventWindow } from '@js/shared';

export type PaymentChannelContext = Pick<AppContext, 'db' | 'now'> & {
  paymentChannelsEnabled?: boolean;
};

export class PaymentChannelDisabledError extends AppError {
  constructor() {
    super(PAYMENT_CHANNEL_DISABLED_CODE, PAYMENT_DISABLED_REASON, 403);
  }
}

export function parsePaymentChannelsEnabled(raw: string | undefined | null): boolean {
  return raw === 'true' || raw === '1';
}

export function resolvePaymentChannelsEnabled(
  explicit?: boolean,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return explicit ?? parsePaymentChannelsEnabled(env.PAYMENT_CHANNELS_ENABLED);
}

export function isPaymentChannelsEnabled(ctx: Pick<PaymentChannelContext, 'paymentChannelsEnabled'>): boolean {
  return ctx.paymentChannelsEnabled === true;
}

export function assertPaymentChannelEnabled(
  ctx: Pick<PaymentChannelContext, 'paymentChannelsEnabled'>,
): void {
  if (!isPaymentChannelsEnabled(ctx)) throw new PaymentChannelDisabledError();
}

function toEventWindowView(
  eventKey: string,
  override: EventWindowOverrideRow | null,
  fallback: PaymentDefaultEventWindow | undefined,
  now: number,
): EventWindowView | null {
  if (!override && !fallback) return null;
  const enabled = override ? override.enabled : (fallback?.enabled ?? true);
  const startsAt = override ? override.startsAt : (fallback?.startsAt ?? null);
  const endsAt = override ? override.endsAt : (fallback?.endsAt ?? null);
  const waveId = override ? override.waveId : (fallback?.waveId ?? null);
  const active =
    enabled &&
    (startsAt === null || now >= startsAt) &&
    (endsAt === null || now < endsAt);
  return {
    eventKey,
    enabled,
    startsAt,
    endsAt,
    waveId,
    source: override ? 'gm_override' : 'schedule',
    active,
    updatedAt: override?.updatedAt ?? null,
  };
}

export function resolveEventWindow(
  eventKey: string,
  override: EventWindowOverrideRow | null,
  fallback: PaymentDefaultEventWindow | undefined,
  now: number,
): EventWindowView | null {
  return toEventWindowView(eventKey, override, fallback, now);
}

export async function getEventWindowOverride(
  ctx: Pick<PaymentChannelContext, 'db'>,
  eventKey: string,
): Promise<EventWindowOverrideRow | null> {
  await ensureP97PaymentSchema(ctx.db);
  return createP97PaymentRepository(ctx.db.db, ctx.db.dialect).findWindowOverride(eventKey);
}

export async function listEventWindowViews(
  ctx: Pick<PaymentChannelContext, 'db' | 'now'>,
  defaults: readonly PaymentDefaultEventWindow[] = [],
  now: number = ctx.now(),
): Promise<EventWindowView[]> {
  await ensureP97PaymentSchema(ctx.db);
  const overrides = await createP97PaymentRepository(ctx.db.db, ctx.db.dialect).listWindowOverrides();
  const overrideByKey = new Map(overrides.map((row) => [row.eventKey, row]));
  const defaultByKey = new Map(defaults.map((window) => [window.eventKey, window]));
  const keys = [...new Set([...overrideByKey.keys(), ...defaultByKey.keys()])].sort();
  const views: EventWindowView[] = [];
  for (const key of keys) {
    const view = resolveEventWindow(key, overrideByKey.get(key) ?? null, defaultByKey.get(key), now);
    if (view) views.push(view);
  }
  return views;
}

export async function getEffectiveEventWindow(
  ctx: Pick<PaymentChannelContext, 'db' | 'now'>,
  eventKey: string,
  defaults: readonly PaymentDefaultEventWindow[] = [],
  now: number = ctx.now(),
): Promise<EventWindowView | null> {
  const override = await getEventWindowOverride(ctx, eventKey);
  const fallback = defaults.find((window) => window.eventKey === eventKey);
  return resolveEventWindow(eventKey, override, fallback, now);
}

export async function isEventWindowOpen(
  ctx: Pick<PaymentChannelContext, 'db' | 'now'>,
  eventKey: string,
  defaults: readonly PaymentDefaultEventWindow[] = [],
  now: number = ctx.now(),
): Promise<boolean> {
  return (await getEffectiveEventWindow(ctx, eventKey, defaults, now))?.active === true;
}

export async function upsertEventWindowOverride(
  ctx: Pick<PaymentChannelContext, 'db' | 'now'>,
  input: EventWindowOverrideRequest,
  now: number = ctx.now(),
): Promise<EventWindowView> {
  await ensureP97PaymentSchema(ctx.db);
  const row = await ctx.db.withTransaction(async (tx) =>
    createP97PaymentRepository(tx, ctx.db.dialect).upsertWindowOverride({
      eventKey: input.eventKey,
      enabled: input.enabled,
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
      waveId: input.waveId ?? null,
      updatedAt: now,
    }),
  );
  return {
    eventKey: row.eventKey,
    enabled: row.enabled,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    waveId: row.waveId,
    source: 'gm_override',
    active:
      row.enabled &&
      (row.startsAt === null || now >= row.startsAt) &&
      (row.endsAt === null || now < row.endsAt),
    updatedAt: row.updatedAt,
  };
}

export async function deleteEventWindowOverride(
  ctx: Pick<PaymentChannelContext, 'db'>,
  eventKey: string,
): Promise<{ removed: boolean }> {
  await ensureP97PaymentSchema(ctx.db);
  const removed = await ctx.db.withTransaction(async (tx) =>
    createP97PaymentRepository(tx, ctx.db.dialect).deleteWindowOverride(eventKey),
  );
  return { removed };
}

function activeWindow(view: EventWindowView): ActiveEventWindow {
  return {
    eventKey: view.eventKey,
    startsAt: view.startsAt ?? 0,
    endsAt: view.endsAt ?? Number.MAX_SAFE_INTEGER,
    source: view.source,
  };
}

export async function buildRuntimePaymentConfig(
  ctx: Pick<PaymentChannelContext, 'db' | 'now' | 'paymentChannelsEnabled'>,
  defaults: readonly PaymentDefaultEventWindow[] = [],
): Promise<PaymentRuntimeConfig> {
  const views = await listEventWindowViews(ctx, defaults, ctx.now());
  return {
    paymentChannelsEnabled: isPaymentChannelsEnabled(ctx),
    paymentDisabledReason: PAYMENT_DISABLED_REASON,
    activeEventWindows: views.filter((window) => window.active).map(activeWindow),
  };
}

function paymentOrderFromRow(row: PaymentOrderIntentRow): PaymentOrderIntent {
  return PaymentOrderIntentSchema.parse({
    orderId: row.orderId,
    playerId: row.playerId,
    productKind: row.productKind,
    productRefId: row.productRefId,
    amountCents: row.amountCents,
    currency: row.currency,
    status: row.status,
    idempotencyKey: row.idempotencyKey,
    fulfilledAt: row.fulfilledAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

function rechargeEntryFromRow(row: PlayerRechargeLedgerRow): PlayerRechargeEntry {
  return PlayerRechargeEntrySchema.parse({
    id: row.id,
    playerId: row.playerId,
    orderId: row.orderId,
    amountCents: row.amountCents,
    currency: row.currency,
    source: row.source,
    productKind: row.productKind,
    productRefId: row.productRefId,
    idempotencyKey: row.idempotencyKey,
    createdAt: row.createdAt,
  });
}

export async function createPaymentOrderIntent(
  ctx: PaymentChannelContext,
  playerId: string,
  input: CreatePaymentOrderRequest,
  now: number = ctx.now(),
): Promise<PaymentOrderIntent> {
  assertPaymentChannelEnabled(ctx);
  await ensureP97PaymentSchema(ctx.db);
  const row = await ctx.db.withTransaction(async (tx) => {
    const repo = createP97PaymentRepository(tx, ctx.db.dialect);
    const existing = await repo.findOrderByPlayerIdempotency(playerId, input.idempotencyKey);
    if (existing) return existing;
    const inserted = await repo.insertOrderIfAbsent({
      orderId: `po_${randomUUID()}`,
      playerId,
      productKind: input.productKind,
      productRefId: input.productRefId,
      amountCents: input.amountCents,
      currency: input.currency,
      status: 'pending',
      idempotencyKey: input.idempotencyKey,
      fulfilledAt: null,
      createdAt: now,
      updatedAt: now,
    });
    if (inserted) return inserted;
    const raced = await repo.findOrderByPlayerIdempotency(playerId, input.idempotencyKey);
    if (!raced) throw appError('CONFLICT', '支付订单幂等键冲突，请重试');
    return raced;
  });
  return paymentOrderFromRow(row);
}

export async function fulfillPaymentOrderIntent(
  ctx: Pick<PaymentChannelContext, 'db' | 'now'>,
  orderId: string,
  now: number = ctx.now(),
): Promise<PaymentOrderIntent> {
  const result = await fulfillPaymentOrderIntentWithEffects(ctx, orderId, undefined, now);
  return result.order;
}

export type PaymentOrderEffect<T = undefined> = (
  tx: DbExecutor,
  order: PaymentOrderIntentRow,
  now: number,
) => Promise<T>;

export async function fulfillPaymentOrderIntentWithEffects<T = undefined>(
  ctx: Pick<PaymentChannelContext, 'db' | 'now'>,
  orderId: string,
  effect: PaymentOrderEffect<T> | undefined,
  now: number = ctx.now(),
): Promise<{ order: PaymentOrderIntent; idempotent: boolean; effect?: T }> {
  await ensureP97PaymentSchema(ctx.db);
  return ctx.db.withTransaction(async (tx) => {
    const repo = createP97PaymentRepository(tx, ctx.db.dialect);
    const order = await repo.findOrderById(orderId);
    if (!order) throw appError('NOT_FOUND', '支付订单不存在');
    if (order.status === 'cancelled') throw appError('CONFLICT', '已取消订单不可履约');
    if (order.status === 'fulfilled') {
      return { order: paymentOrderFromRow(order), idempotent: true };
    }
    const fulfilled = await repo.markOrderFulfilled(order.orderId, now);
    if (!fulfilled) {
      const latest = await repo.findOrderById(order.orderId);
      if (latest?.status === 'fulfilled') {
        return { order: paymentOrderFromRow(latest), idempotent: true };
      }
      throw appError('CONFLICT', '支付订单状态冲突，请重试');
    }
    const recharge = await repo.insertRechargeIfAbsent({
      id: `rc_${randomUUID()}`,
      playerId: fulfilled.playerId,
      orderId: fulfilled.orderId,
      amountCents: fulfilled.amountCents,
      currency: fulfilled.currency,
      source: 'payment_callback',
      productKind: fulfilled.productKind,
      productRefId: fulfilled.productRefId,
      idempotencyKey: `payment:${fulfilled.idempotencyKey}`,
      createdAt: now,
    });
    if (!recharge) {
      throw appError('CONFLICT', '支付订单已存在账本记录，拒绝重复履约');
    }
    const effectResult = effect ? await effect(tx, fulfilled, now) : undefined;
    return {
      order: paymentOrderFromRow(fulfilled),
      idempotent: false,
      ...(effectResult !== undefined ? { effect: effectResult } : {}),
    };
  });
}

export function assertMockRechargeAllowed(env: NodeJS.ProcessEnv = process.env): void {
  const allowed = env.NODE_ENV !== 'production' || env.ALLOW_GM_MOCK_RECHARGE === 'true';
  if (!allowed) throw appError('FORBIDDEN', '生产环境默认禁用 GM 模拟入账');
}

export async function mockRechargeCredit(
  ctx: Pick<PaymentChannelContext, 'db' | 'now'>,
  input: MockRechargeRequest,
  now: number = ctx.now(),
): Promise<MockRechargeResponse> {
  assertMockRechargeAllowed();
  await ensureP97PaymentSchema(ctx.db);
  const idempotencyKey = input.idempotencyKey ?? `gm-mock:${randomUUID()}`;
  const result = await ctx.db.withTransaction(async (tx) => {
    const player = await createRepositories(tx).players.findById(input.playerId);
    if (!player) throw appError('NOT_FOUND', '目标玩家不存在');
    const repo = createP97PaymentRepository(tx, ctx.db.dialect);
    const existing = await repo.findRechargeByIdempotency(input.playerId, idempotencyKey);
    if (existing) {
      return { row: existing, idempotent: true };
    }
    const inserted = await repo.insertRechargeIfAbsent({
      id: `rc_${randomUUID()}`,
      playerId: input.playerId,
      orderId: null,
      amountCents: input.amountCents,
      currency: 'CNY',
      source: 'gm_mock',
      productKind: input.productKind,
      productRefId: input.productRefId,
      idempotencyKey,
      createdAt: now,
    });
    if (inserted) return { row: inserted, idempotent: false };
    const raced = await repo.findRechargeByIdempotency(input.playerId, idempotencyKey);
    if (!raced) throw appError('CONFLICT', '模拟入账幂等键冲突，请重试');
    return { row: raced, idempotent: true };
  });
  const totalRechargedCents = await getPlayerRechargeTotalCents(ctx, input.playerId);
  return {
    entry: rechargeEntryFromRow(result.row),
    totalRechargedCents,
    idempotent: result.idempotent,
  };
}

export async function getPlayerRechargeTotalCents(
  ctx: Pick<PaymentChannelContext, 'db'>,
  playerId: string,
  since?: number,
): Promise<number> {
  await ensureP97PaymentSchema(ctx.db);
  return createP97PaymentRepository(ctx.db.db, ctx.db.dialect).sumRechargeByPlayer(playerId, since);
}

export async function listPlayerRechargeLedger(
  ctx: Pick<PaymentChannelContext, 'db'>,
  playerId: string,
  limit = 100,
): Promise<PlayerRechargeEntry[]> {
  await ensureP97PaymentSchema(ctx.db);
  const rows = await createP97PaymentRepository(ctx.db.db, ctx.db.dialect).listRechargeByPlayer(
    playerId,
    limit,
  );
  return rows.map(rechargeEntryFromRow);
}
