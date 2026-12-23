import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { AuthResponseSchema } from '@js/shared';
import { buildApp } from '../app.js';
import {
  PaymentChannelDisabledError,
  assertMockRechargeAllowed,
  buildRuntimePaymentConfig,
  createPaymentOrderIntent,
  deleteEventWindowOverride,
  fulfillPaymentOrderIntent,
  getEffectiveEventWindow,
  getPlayerRechargeTotalCents,
  listPlayerRechargeLedger,
  mockRechargeCredit,
  parsePaymentChannelsEnabled,
  resolvePaymentChannelsEnabled,
  upsertEventWindowOverride,
  type PaymentChannelContext,
} from '../services/p97-payment-channels.js';
import { resolveP97RuntimeDefaultWindows } from '../services/p97-runtime-event-windows.js';

const JWT_SECRET = 'p97-payment-base-test-secret-0123456789abcdef';
const ADMIN_KEY = 'p97-payment-base-admin-key';

let app: FastifyInstance;
let dir: string;
let now = 1_800_000_000_000;
let playerId = '';
let token = '';

async function removeTempDir(target: string, maxWaitMs = 3_000): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  for (;;) {
    try {
      await rm(target, { recursive: true, force: true, maxRetries: 0 });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const retryable = code === 'EBUSY' || code === 'EPERM' || code === 'ENOTEMPTY';
      if (!retryable || Date.now() >= deadline) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}

function ctx(enabled: boolean): PaymentChannelContext {
  return {
    db: app.context.db,
    now: () => now,
    paymentChannelsEnabled: enabled,
  };
}

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'p97-payment-'));
  process.env.ADMIN_CONSOLE_KEY = ADMIN_KEY;
  app = await buildApp({
    logger: false,
    databaseUrl: `file:${path.join(dir, 'payment.db')}`,
    jwtSecret: JWT_SECRET,
    now: () => now,
    heartbeatIntervalMs: 1000,
    paymentChannelsEnabled: false,
    enableGm: false,
  });
  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/guest',
    payload: {},
  });
  expect(response.statusCode).toBe(201);
  const auth = AuthResponseSchema.parse(JSON.parse(response.body));
  playerId = auth.playerId;
  token = auth.token;
});

afterAll(
  async () => {
    try {
      await app.close();
    } finally {
      await new Promise((resolve) => setTimeout(resolve, 200));
      await removeTempDir(dir);
      delete process.env.ADMIN_CONSOLE_KEY;
    }
  },
  30_000,
);

describe('P9.7 payment channel base', () => {
  it('fail-closed 解析仅接受 true/1', () => {
    expect(parsePaymentChannelsEnabled('true')).toBe(true);
    expect(parsePaymentChannelsEnabled('1')).toBe(true);
    expect(parsePaymentChannelsEnabled('TRUE')).toBe(false);
    expect(parsePaymentChannelsEnabled('yes')).toBe(false);
    expect(parsePaymentChannelsEnabled(undefined)).toBe(false);
    expect(resolvePaymentChannelsEnabled(true, { PAYMENT_CHANNELS_ENABLED: 'false' })).toBe(true);
    expect(resolvePaymentChannelsEnabled(undefined, {})).toBe(false);
  });

  it('支付开关关闭时下单统一返回 403 业务错误', async () => {
    const error = await createPaymentOrderIntent(ctx(false), playerId, {
      productKind: 'direct_recharge',
      productRefId: 'pack_60',
      amountCents: 600,
      currency: 'CNY',
      idempotencyKey: `order-${randomUUID()}`,
    }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(PaymentChannelDisabledError);
    const disabled = error as PaymentChannelDisabledError;
    expect(disabled.statusCode).toBe(403);
    expect(disabled.toBody()).toEqual({
      code: 'PAYMENT_CHANNEL_DISABLED',
      message: '付费通道暂未开放，当前仅支持活动预览与免费/元宝/CDK 参与',
    });
  });

  it('开关开启后可幂等下单并由受信履约写入充值账本', async () => {
    const idempotencyKey = `order-${randomUUID()}`;
    const input = {
      productKind: 'growth_fund' as const,
      productRefId: 'fund_1',
      amountCents: 3000,
      currency: 'CNY',
      idempotencyKey,
    };
    const first = await createPaymentOrderIntent(ctx(true), playerId, input);
    const second = await createPaymentOrderIntent(ctx(true), playerId, input);
    expect(second.orderId).toBe(first.orderId);
    expect(first.status).toBe('pending');

    const fulfilled = await fulfillPaymentOrderIntent(ctx(true), first.orderId);
    expect(fulfilled.status).toBe('fulfilled');
    expect(fulfilled.fulfilledAt).toBe(now);
    expect(await getPlayerRechargeTotalCents(ctx(true), playerId)).toBe(3000);
    const entries = await listPlayerRechargeLedger(ctx(true), playerId);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.source).toBe('payment_callback');
    expect(entries[0]?.orderId).toBe(first.orderId);
  });

  it('GM mock-credit 幂等写入并可在生产默认配置下拒绝', async () => {
    expect(() =>
      assertMockRechargeAllowed({ NODE_ENV: 'production', ALLOW_GM_MOCK_RECHARGE: 'false' }),
    ).toThrow('生产环境默认禁用 GM 模拟入账');
    expect(() =>
      assertMockRechargeAllowed({ NODE_ENV: 'production', ALLOW_GM_MOCK_RECHARGE: 'true' }),
    ).not.toThrow();

    const key = `mock-${randomUUID()}`;
    const first = await mockRechargeCredit(ctx(false), {
      playerId,
      amountCents: 980,
      productKind: 'christmas_recharge',
      productRefId: 'christmas_1',
      idempotencyKey: key,
    });
    const repeat = await mockRechargeCredit(ctx(false), {
      playerId,
      amountCents: 980,
      productKind: 'christmas_recharge',
      productRefId: 'christmas_1',
      idempotencyKey: key,
    });
    expect(first.idempotent).toBe(false);
    expect(repeat.idempotent).toBe(true);
    expect(repeat.entry.id).toBe(first.entry.id);
    expect(repeat.entry.source).toBe('gm_mock');
    expect(repeat.totalRechargedCents).toBe(3980);
  });

  it('GM 窗口覆盖优先于排期，删除后恢复默认排期', async () => {
    const schedule = [
      {
        eventKey: 'christmas',
        startsAt: now - 10_000,
        endsAt: now + 10_000,
      },
    ];
    await upsertEventWindowOverride(ctx(false), {
      eventKey: 'christmas',
      enabled: false,
      startsAt: null,
      endsAt: null,
      waveId: null,
    });
    expect(await getEffectiveEventWindow(ctx(false), 'christmas', schedule)).toMatchObject({
      source: 'gm_override',
      enabled: false,
      active: false,
    });

    await upsertEventWindowOverride(ctx(false), {
      eventKey: 'shop_limit',
      enabled: true,
      waveId: '3774',
    });
    expect(await getEffectiveEventWindow(ctx(false), 'shop_limit')).toMatchObject({
      source: 'gm_override',
      active: true,
      waveId: '3774',
    });
    const runtime = await buildRuntimePaymentConfig(ctx(false), schedule);
    expect(runtime.paymentChannelsEnabled).toBe(false);
    expect(runtime.activeEventWindows.map((window) => window.eventKey)).toEqual(['shop_limit']);

    await deleteEventWindowOverride(ctx(false), 'christmas');
    expect(await getEffectiveEventWindow(ctx(false), 'christmas', schedule)).toMatchObject({
      source: 'schedule',
      active: true,
    });
  });

  it('HTTP 契约：runtime 配置公开、关闭态下单 403 精确业务错误', async () => {
    const runtime = await app.inject({ method: 'GET', url: '/api/v1/config/runtime' });
    expect(runtime.statusCode).toBe(200);
    expect(runtime.json()).toMatchObject({
      paymentChannelsEnabled: false,
      paymentDisabledReason: '付费通道暂未开放，当前仅支持活动预览与免费/元宝/CDK 参与',
    });
    expect(Array.isArray(runtime.json().activeEventWindows)).toBe(true);

    const order = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/orders',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        productKind: 'direct_recharge',
        productRefId: 'pack_60',
        amountCents: 600,
        currency: 'CNY',
        idempotencyKey: `route-order-${randomUUID()}`,
      },
    });
    expect(order.statusCode).toBe(403);
    expect(order.json()).toEqual({
      code: 'PAYMENT_CHANNEL_DISABLED',
      message: '付费通道暂未开放，当前仅支持活动预览与免费/元宝/CDK 参与',
    });
  });

  it('HTTP 契约：管理窗口普通玩家 403，管理员可覆盖并同步 runtime', async () => {
    const denied = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/events/windows',
      headers: { authorization: `Bearer ${token}` },
    });
    expect(denied.statusCode).toBe(403);

    const admin = { 'x-admin-key': ADMIN_KEY };
    const override = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/events/windows/override',
      headers: admin,
      payload: { eventKey: 'festival_lottery', enabled: true, waveId: 'route-wave' },
    });
    expect(override.statusCode).toBe(200);
    expect(override.json()).toMatchObject({
      eventKey: 'festival_lottery',
      source: 'gm_override',
      enabled: true,
      active: true,
      waveId: 'route-wave',
    });

    const runtime = await app.inject({ method: 'GET', url: '/api/v1/config/runtime' });
    expect(runtime.json().activeEventWindows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventKey: 'festival_lottery',
          source: 'gm_override',
        }),
      ]),
    );

    const list = await app.inject({
      method: 'GET',
      url: '/api/v1/admin/events/windows',
      headers: admin,
    });
    expect(list.statusCode).toBe(200);
    expect(list.json().paymentChannelsEnabled).toBe(false);
    expect(list.json().windows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ eventKey: 'festival_lottery', source: 'gm_override' }),
      ]),
    );

    const cleared = await app.inject({
      method: 'DELETE',
      url: '/api/v1/admin/events/windows/override/festival_lottery',
      headers: admin,
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json()).toMatchObject({ ok: true, removed: true });
  });

  it('HTTP 契约：mock-credit 默认可用，生产环境默认 403', async () => {
    const payload = {
      playerId,
      amountCents: 680,
      productKind: 'christmas_recharge',
      productRefId: 'route_christmas_1',
      idempotencyKey: `route-mock-${randomUUID()}`,
    };
    const created = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/events/mock-credit',
      headers: { 'x-admin-key': ADMIN_KEY },
      payload,
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({
      idempotent: false,
      entry: { source: 'gm_mock', amountCents: 680 },
    });

    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const blocked = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/events/mock-credit',
        headers: { 'x-admin-key': ADMIN_KEY },
        payload: { ...payload, idempotencyKey: `prod-mock-${randomUUID()}` },
      });
      expect(blocked.statusCode).toBe(403);
      expect(blocked.json()).toMatchObject({ code: 'FORBIDDEN' });
    } finally {
      if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousNodeEnv;
    }
  });

  it('runtime 默认窗口聚合覆盖商店、节日与商业化活动', async () => {
    const windows = await resolveP97RuntimeDefaultWindows(app.context, now);
    const keys = new Set(windows.map((window) => window.eventKey));
    for (const key of [
      'shop_limit',
      'festival_lottery',
      'cny_lottery',
      'christmas',
      'first_recharge',
      'growth_fund',
      'groupon',
      'recharge_activity',
      'consume_activity',
      'sp_general_event',
      'lottery_event',
      'packgeneral',
    ]) {
      expect(keys.has(key)).toBe(true);
    }
  });
});
