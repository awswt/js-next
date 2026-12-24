import type { FastifyPluginAsync } from 'fastify';
import {
  EventWindowKeyParamsSchema,
  EventWindowOverrideRequestSchema,
  MockRechargeRequestSchema,
  PAYMENT_DISABLED_REASON,
  type PaymentDefaultEventWindow,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { getAdminActor, requireAdminAccess } from '../lib/admin-auth.js';
import { parseInput } from '../lib/errors.js';
import { safeWriteAdminAuditLog } from '../services/admin-audit.js';
import {
  deleteEventWindowOverride,
  getEffectiveEventWindow,
  isPaymentChannelsEnabled,
  listEventWindowViews,
  mockRechargeCredit,
  upsertEventWindowOverride,
} from '../services/p97-payment-channels.js';

export interface P97EventAdminRoutesOptions {
  defaultEventWindows?: readonly PaymentDefaultEventWindow[];
  resolveDefaultEventWindows?: (
    ctx: AppContext,
    now: number,
  ) => Promise<readonly PaymentDefaultEventWindow[]> | readonly PaymentDefaultEventWindow[];
}

export const p97EventAdminRoutes: FastifyPluginAsync<P97EventAdminRoutesOptions> = async (
  app,
  options,
) => {
  const ctx = app.context;
  const adminGuard = requireAdminAccess(ctx, { allowGmBearer: true });
  const defaultEventWindows = options.defaultEventWindows ?? [];
  const resolveDefaults = async (now: number) =>
    options.resolveDefaultEventWindows
      ? options.resolveDefaultEventWindows(ctx, now)
      : defaultEventWindows;

  app.get('/admin/events/windows', { preHandler: adminGuard }, async () => {
    const now = ctx.now();
    return {
      paymentChannelsEnabled: isPaymentChannelsEnabled(ctx),
      paymentDisabledReason: PAYMENT_DISABLED_REASON,
      windows: await listEventWindowViews(ctx, await resolveDefaults(now), now),
    };
  });

  app.post('/admin/events/windows/override', { preHandler: adminGuard }, async (request) => {
    const body = parseInput(EventWindowOverrideRequestSchema, request.body ?? {});
    const now = ctx.now();
    await upsertEventWindowOverride(ctx, body, now);
    const window = await getEffectiveEventWindow(ctx, body.eventKey, await resolveDefaults(now), now);
    if (!window) throw new Error('事件窗口写入后读取失败');
    await safeWriteAdminAuditLog(ctx, getAdminActor(request), {
      action: 'event.window.override',
      targetType: 'event_window',
      targetId: body.eventKey,
      summary: `覆盖活动窗口 ${body.eventKey}（enabled=${body.enabled}）`,
      payload: body,
      now,
    });
    return window;
  });

  app.delete('/admin/events/windows/override/:eventKey', { preHandler: adminGuard }, async (request) => {
    const params = parseInput(EventWindowKeyParamsSchema, request.params);
    const now = ctx.now();
    const defaults = await resolveDefaults(now);
    const { removed } = await deleteEventWindowOverride(ctx, params.eventKey);
    const defaultWindow = defaults.find((window) => window.eventKey === params.eventKey);
    const window = defaultWindow
      ? await getEffectiveEventWindow(ctx, params.eventKey, defaults, now)
      : null;
    await safeWriteAdminAuditLog(ctx, getAdminActor(request), {
      action: 'event.window.delete',
      targetType: 'event_window',
      targetId: params.eventKey,
      summary: `清除活动窗口覆盖 ${params.eventKey}`,
      payload: { removed },
      now,
    });
    return { ok: true, eventKey: params.eventKey, removed, window };
  });

  app.post('/admin/events/mock-credit', { preHandler: adminGuard }, async (request, reply) => {
    const body = parseInput(MockRechargeRequestSchema, request.body ?? {});
    const result = await mockRechargeCredit(ctx, body, ctx.now());
    await safeWriteAdminAuditLog(ctx, getAdminActor(request), {
      action: 'event.mock_credit',
      targetType: 'player',
      targetId: body.playerId,
      summary: `测试模拟入账 ${body.amountCents} 分`,
      payload: { amountCents: body.amountCents, productKind: body.productKind, productRefId: body.productRefId },
    });
    return reply.code(result.idempotent ? 200 : 201).send(result);
  });
};
