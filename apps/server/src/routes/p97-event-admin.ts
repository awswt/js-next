import { timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  EventWindowKeyParamsSchema,
  EventWindowOverrideRequestSchema,
  MockRechargeRequestSchema,
  PAYMENT_DISABLED_REASON,
  type PaymentDefaultEventWindow,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { createRepositories } from '../db/repositories.js';
import { authenticateToken, extractBearerToken } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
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

const ADMIN_AUTH_WINDOW_MS = 10 * 60 * 1000;
const ADMIN_AUTH_MAX_FAILURES = 10;
const ADMIN_AUTH_MAX_BUCKETS = 2048;

interface AdminAuthFailureBucket {
  count: number;
  resetAt: number;
}

const adminAuthFailureBuckets = new Map<string, AdminAuthFailureBucket>();

function checkAdminAuthRateLimit(ip: string, now: number): void {
  const bucket = adminAuthFailureBuckets.get(ip);
  if (!bucket) return;
  if (now >= bucket.resetAt) {
    adminAuthFailureBuckets.delete(ip);
    return;
  }
  if (bucket.count >= ADMIN_AUTH_MAX_FAILURES) {
    throw appError('RATE_LIMITED', '后台密钥尝试过于频繁，请稍后再试', {
      retryAfterMs: Math.max(1000, bucket.resetAt - now),
    });
  }
}

function recordAdminAuthFailure(ip: string, now: number): void {
  const existing = adminAuthFailureBuckets.get(ip);
  if (existing && now < existing.resetAt) {
    existing.count += 1;
    return;
  }
  if (adminAuthFailureBuckets.size >= ADMIN_AUTH_MAX_BUCKETS) {
    for (const [key, value] of adminAuthFailureBuckets) {
      if (now >= value.resetAt) adminAuthFailureBuckets.delete(key);
    }
    if (adminAuthFailureBuckets.size >= ADMIN_AUTH_MAX_BUCKETS) {
      const oldestKey = adminAuthFailureBuckets.keys().next().value;
      if (oldestKey !== undefined) adminAuthFailureBuckets.delete(oldestKey);
    }
  }
  adminAuthFailureBuckets.set(ip, { count: 1, resetAt: now + ADMIN_AUTH_WINDOW_MS });
}

function safeKeyEquals(provided: string, expected: string): boolean {
  const left = Buffer.from(provided, 'utf8');
  const right = Buffer.from(expected, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

function allowedGmUsernames(ctx: AppContext): Set<string> {
  const configured =
    ctx.gmAllowedUsernames ??
    (process.env.GM_ALLOWED_USERNAMES?.trim()
      ? process.env.GM_ALLOWED_USERNAMES.split(',')
      : []);
  const explicit = configured.map((name) => name.trim().toLowerCase()).filter(Boolean);
  if (explicit.length > 0) return new Set(explicit);
  if (process.env.GM_PASSWORD?.length) {
    return new Set([(process.env.GM_USERNAME?.trim() || 'gm_admin').toLowerCase()]);
  }
  return new Set();
}

function requireEventAdmin(ctx: AppContext) {
  return async (request: FastifyRequest): Promise<void> => {
    const adminHeader = request.headers['x-admin-key'];
    if (adminHeader !== undefined) {
      const expected = process.env.ADMIN_CONSOLE_KEY?.trim();
      if (!expected) {
        throw appError('FORBIDDEN', '未配置 ADMIN_CONSOLE_KEY，后台调控已禁用');
      }
      const provided = (Array.isArray(adminHeader) ? adminHeader[0] : adminHeader)?.trim() ?? '';
      const ip = request.ip || 'unknown';
      const now = ctx.now();
      checkAdminAuthRateLimit(ip, now);
      if (!provided || !safeKeyEquals(provided, expected)) {
        recordAdminAuthFailure(ip, now);
        throw appError('UNAUTHORIZED', '后台管理密钥无效或未提供');
      }
      adminAuthFailureBuckets.delete(ip);
      return;
    }

    const token = extractBearerToken(request.headers.authorization);
    if (!token) throw appError('UNAUTHORIZED', '未提供管理鉴权凭证');
    const auth = authenticateToken(ctx, token);
    if (!ctx.gmEnabled) throw appError('FORBIDDEN', '当前账号无 GM 调试权限');
    const allowed = allowedGmUsernames(ctx);
    if (allowed.size === 0) throw appError('FORBIDDEN', '当前账号无 GM 调试权限');
    const user = await createRepositories(ctx.db.db).users.findById(auth.userId);
    if (!user || user.isGuest || !allowed.has(user.username.toLowerCase())) {
      throw appError('FORBIDDEN', '当前账号无 GM 调试权限');
    }
  };
}

export const p97EventAdminRoutes: FastifyPluginAsync<P97EventAdminRoutesOptions> = async (
  app,
  options,
) => {
  const ctx = app.context;
  const adminGuard = requireEventAdmin(ctx);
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
    return { ok: true, eventKey: params.eventKey, removed, window };
  });

  app.post('/admin/events/mock-credit', { preHandler: adminGuard }, async (request, reply) => {
    const body = parseInput(MockRechargeRequestSchema, request.body ?? {});
    const result = await mockRechargeCredit(ctx, body, ctx.now());
    return reply.code(result.idempotent ? 200 : 201).send(result);
  });
};
