import { timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  CreatePaymentOrderRequestSchema,
  PaymentFulfillCallbackRequestSchema,
  type PaymentFulfillCallbackResponse,
  type PaymentDefaultEventWindow,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import {
  buildRuntimePaymentConfig,
} from '../services/p97-payment-channels.js';
import {
  createP97PaymentOrder,
  fulfillP97PaymentOrder,
} from '../services/p97-monetization-events.js';

export interface P97PaymentRoutesOptions {
  defaultEventWindows?: readonly PaymentDefaultEventWindow[];
  resolveDefaultEventWindows?: (
    ctx: AppContext,
    now: number,
  ) => Promise<readonly PaymentDefaultEventWindow[]> | readonly PaymentDefaultEventWindow[];
}

const CALLBACK_AUTH_WINDOW_MS = 10 * 60 * 1000;
const CALLBACK_AUTH_MAX_FAILURES = 10;
const CALLBACK_AUTH_MAX_BUCKETS = 2048;

interface CallbackAuthFailureBucket {
  count: number;
  resetAt: number;
}

const callbackAuthFailureBuckets = new Map<string, CallbackAuthFailureBucket>();

function checkCallbackAuthRateLimit(ip: string, now: number): void {
  const bucket = callbackAuthFailureBuckets.get(ip);
  if (!bucket) return;
  if (now >= bucket.resetAt) {
    callbackAuthFailureBuckets.delete(ip);
    return;
  }
  if (bucket.count >= CALLBACK_AUTH_MAX_FAILURES) {
    throw appError('RATE_LIMITED', '支付回调密钥尝试过于频繁，请稍后再试', {
      retryAfterMs: Math.max(1000, bucket.resetAt - now),
    });
  }
}

function recordCallbackAuthFailure(ip: string, now: number): void {
  const existing = callbackAuthFailureBuckets.get(ip);
  if (existing && now < existing.resetAt) {
    existing.count += 1;
    return;
  }
  if (callbackAuthFailureBuckets.size >= CALLBACK_AUTH_MAX_BUCKETS) {
    for (const [key, value] of callbackAuthFailureBuckets) {
      if (now >= value.resetAt) callbackAuthFailureBuckets.delete(key);
    }
    if (callbackAuthFailureBuckets.size >= CALLBACK_AUTH_MAX_BUCKETS) {
      const oldestKey = callbackAuthFailureBuckets.keys().next().value;
      if (oldestKey !== undefined) callbackAuthFailureBuckets.delete(oldestKey);
    }
  }
  callbackAuthFailureBuckets.set(ip, { count: 1, resetAt: now + CALLBACK_AUTH_WINDOW_MS });
}

export const p97PaymentRoutes: FastifyPluginAsync<P97PaymentRoutesOptions> = async (
  app,
  options,
) => {
  const ctx = app.context;
  const authGuard = requireAuth(ctx);
  const defaultEventWindows = options.defaultEventWindows ?? [];
  const resolveDefaults = async () =>
    options.resolveDefaultEventWindows
      ? options.resolveDefaultEventWindows(ctx, ctx.now())
      : defaultEventWindows;
  const requirePaymentCallback = async (request: FastifyRequest) => {
    const now = ctx.now();
    const ip = request.ip || 'unknown';
    checkCallbackAuthRateLimit(ip, now);
    const expected = (process.env.PAYMENT_CALLBACK_SECRET ?? '').trim();
    if (!expected) {
      throw appError('FORBIDDEN', '未配置 PAYMENT_CALLBACK_SECRET，支付回调已禁用');
    }
    const rawHeader = request.headers['x-payment-callback-secret'];
    const provided = (Array.isArray(rawHeader) ? rawHeader[0] : rawHeader)?.trim() ?? '';
    const left = Buffer.from(provided, 'utf8');
    const right = Buffer.from(expected, 'utf8');
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      recordCallbackAuthFailure(ip, now);
      throw appError('UNAUTHORIZED', '支付回调密钥无效');
    }
    callbackAuthFailureBuckets.delete(ip);
  };

  app.get('/config/runtime', async () =>
    buildRuntimePaymentConfig(ctx, await resolveDefaults()),
  );

  app.post('/payments/orders', { preHandler: authGuard }, async (request, reply) => {
    const auth = getAuth(request);
    const body = parseInput(CreatePaymentOrderRequestSchema, request.body ?? {});
    const order = await createP97PaymentOrder(ctx, auth.playerId, body);
    return reply.code(201).send(order);
  });

  app.post(
    '/payments/callback/fulfill',
    { preHandler: requirePaymentCallback },
    async (request): Promise<PaymentFulfillCallbackResponse> => {
      const body = parseInput(PaymentFulfillCallbackRequestSchema, request.body ?? {});
      return fulfillP97PaymentOrder(ctx, body.orderId);
    },
  );
};
