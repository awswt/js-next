/**
 * /api/v1/auth/* — 游客、注册（scrypt 随机盐）、登录（JWT）。
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  GuestAuthRequestSchema,
  LoginRequestSchema,
  RegisterRequestSchema,
  type AuthUser,
} from '@js/shared';
import { createNewPlayer } from '../db/seed.js';
import { createRepositories } from '../db/repositories.js';
import { issueAuthResponse } from '../lib/auth.js';
import { AppError, appError, parseInput } from '../lib/errors.js';
import { hashPassword, verifyPassword } from '../lib/password.js';

interface RateBucket {
  count: number;
  resetAt: number;
}

const MAX_RATE_BUCKETS = 2048;

export const authRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const buckets = new Map<string, RateBucket>();

  const enforceAuthRateLimit = async (request: FastifyRequest): Promise<void> => {
    const config = ctx.authRateLimit;
    if (!config) return;
    const now = ctx.now();
    const key = request.ip || 'unknown';
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      if (buckets.size >= MAX_RATE_BUCKETS) {
        for (const [bucketKey, bucket] of buckets) {
          if (bucket.resetAt <= now) buckets.delete(bucketKey);
        }
        if (buckets.size >= MAX_RATE_BUCKETS) buckets.clear();
      }
      buckets.set(key, { count: 1, resetAt: now + config.windowMs });
      return;
    }
    if (existing.count >= config.max) {
      throw appError('RATE_LIMITED', '请求过于频繁，请稍后重试', {
        retryAfterMs: Math.max(0, existing.resetAt - now),
      });
    }
    existing.count += 1;
  };

  app.post('/auth/guest', { preHandler: enforceAuthRateLimit }, async (request, reply) => {
    parseInput(GuestAuthRequestSchema, request.body ?? {});
    const now = ctx.now();
    const userId = randomUUID();
    let username = '';

    const playerId = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = `guest_${randomBytes(8).toString('hex')}`;
        const existing = await repos.users.findByUsername(candidate);
        if (!existing) {
          username = candidate;
          break;
        }
      }
      if (!username) throw appError('CONFLICT', '生成游客账号失败，请重试');
      await repos.users.create({
        id: userId,
        username,
        passwordHash: null,
        isGuest: true,
        createdAt: now,
        lastLoginAt: now,
      });
      const created = await createNewPlayer(repos, ctx.tables, {
        userId,
        name: '新手指挥官',
        now,
      });
      return created.playerId;
    });
    const user: AuthUser = { id: userId, username, isGuest: true };
    return reply.code(201).send(issueAuthResponse(ctx, user, playerId));
  });

  app.post('/auth/register', { preHandler: enforceAuthRateLimit }, async (request, reply) => {
    const body = parseInput(RegisterRequestSchema, request.body);
    const passwordHash = await hashPassword(body.password);
    const now = ctx.now();
    const userId = randomUUID();

    const playerId = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const existing = await repos.users.findByUsername(body.username);
      if (existing) throw appError('USERNAME_TAKEN', '用户名已被占用');
      await repos.users.create({
        id: userId,
        username: body.username,
        passwordHash,
        isGuest: false,
        createdAt: now,
        lastLoginAt: now,
      });
      const created = await createNewPlayer(repos, ctx.tables, {
        userId,
        name: body.name ?? body.username.slice(0, 24),
        now,
      });
      return created.playerId;
    });

    const user: AuthUser = { id: userId, username: body.username, isGuest: false };
    return reply.code(201).send(issueAuthResponse(ctx, user, playerId));
  });

  app.post('/auth/login', { preHandler: enforceAuthRateLimit }, async (request, reply) => {
    const body = parseInput(LoginRequestSchema, request.body);
    const reader = createRepositories(ctx.db.db);
    const user = await reader.users.findByUsername(body.username);
    if (!user || user.isGuest || !user.passwordHash) {
      throw appError('INVALID_CREDENTIALS', '用户名或密码错误');
    }
    let passwordOk = false;
    try {
      passwordOk = await verifyPassword(body.password, user.passwordHash);
    } catch (error) {
      if (error instanceof AppError) throw error;
      passwordOk = false;
    }
    if (!passwordOk) throw appError('INVALID_CREDENTIALS', '用户名或密码错误');

    const now = ctx.now();
    const playerId = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const player = await repos.players.findByUserId(user.id);
      if (!player) throw appError('UNAUTHORIZED', '账号角色数据不存在');
      await repos.users.update(user.id, { lastLoginAt: now });
      return player.id;
    });

    const authUser: AuthUser = { id: user.id, username: user.username, isGuest: false };
    return reply.send(issueAuthResponse(ctx, authUser, playerId));
  });
};
