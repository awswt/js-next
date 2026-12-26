/**
 * /api/v1/auth/* — 游客、注册（scrypt 随机盐）、登录（JWT）。
 */
import { randomBytes, randomUUID } from 'node:crypto';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  AuthBindRequestSchema,
  GuestAuthRequestSchema,
  LoginRequestSchema,
  RegisterRequestSchema,
  type AuthUser,
} from '@js/shared';
import { createNewPlayer } from '../db/seed.js';
import { createRepositories } from '../db/repositories.js';
import { getAuth, issueAuthResponse, requireAuth } from '../lib/auth.js';
import { AppError, appError, parseInput } from '../lib/errors.js';
import { hashPassword, verifyPassword } from '../lib/password.js';
import { evaluateUserBan } from '../services/admin-audit.js';
import { recordReturnGiftEligibilityOnLogin } from '../services/wp14b-social-events.js';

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
    const body = parseInput(GuestAuthRequestSchema, request.body ?? {});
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
        name: body.name?.trim() || '新手指挥官',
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
    const ban = evaluateUserBan(user, now);
    if (ban.banned) {
      throw appError('ACCOUNT_BANNED', ban.banReason ?? '账号已被封禁', {
        permanent: ban.permanent,
        bannedUntil: ban.bannedUntil,
        banReason: ban.banReason,
      });
    }

    const playerId = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const player = await repos.players.findByUserId(user.id);
      if (!player) throw appError('UNAUTHORIZED', '账号角色数据不存在');
      const lockedUser = await repos.users.findByIdForUpdate(user.id);
      if (!lockedUser) throw appError('UNAUTHORIZED', '账号不存在，请重新登录');
      await recordReturnGiftEligibilityOnLogin(tx, player, lockedUser.lastLoginAt, now);
      await repos.users.update(user.id, { lastLoginAt: now });
      return player.id;
    });

    const authUser: AuthUser = { id: user.id, username: user.username, isGuest: false };
    return reply.send(issueAuthResponse(ctx, authUser, playerId));
  });

  app.post('/auth/bind', { preHandler: [enforceAuthRateLimit, requireAuth(ctx)] }, async (request, reply) => {
    const auth = getAuth(request);
    const body = parseInput(AuthBindRequestSchema, request.body);
    const passwordHash = await hashPassword(body.password);
    const now = ctx.now();

    const result = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      // 并发绑定同一游客必须串行：后到请求应看到已正式入籍并拒绝，而不是覆盖前一次绑定。
      const user = await repos.users.findByIdForUpdate(auth.userId);
      if (!user) throw appError('UNAUTHORIZED', '账号不存在，请重新登录');
      if (!user.isGuest) {
        throw appError('CONFLICT', '当前账号已是正式账号，无需重复绑定');
      }

      const existing = await repos.users.findByUsername(body.username);
      if (existing && existing.id !== user.id) {
        throw appError('USERNAME_TAKEN', '用户名已被占用');
      }

      const player = await repos.players.findByUserId(user.id);
      if (!player) throw appError('UNAUTHORIZED', '账号角色数据不存在');

      await recordReturnGiftEligibilityOnLogin(tx, player, user.lastLoginAt, now);
      await repos.users.update(user.id, {
        username: body.username,
        passwordHash,
        isGuest: false,
        lastLoginAt: now,
      });

      if (body.name) {
        await repos.players.update(player.id, {
          name: body.name,
          updatedAt: now,
        });
      }

      return { userId: user.id, playerId: player.id };
    });

    const boundUser: AuthUser = { id: result.userId, username: body.username, isGuest: false };
    return reply.send(issueAuthResponse(ctx, boundUser, result.playerId));
  });
};
