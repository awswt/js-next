/**
 * 独立后台调控路由（不随游戏客户端打包，单独地址访问）。
 *
 * - 页面地址：GET /admin/vip（GET /admin 重定向至 /admin/vip）
 * - API 前缀：/api/v1/admin/*
 *   - GET  /api/v1/admin/bootstrap     获取 VIP 配置、全量 708 物品目录、玩家列表、CDK 列表
 *   - PUT  /api/v1/admin/vip-config    保存 VIP 阈值与权益配置（热生效 + 磁盘持久化）
 *   - POST /api/v1/admin/vip-config/reset 恢复默认 VIP 配置
 *   - POST /api/v1/admin/grant         向任意玩家发放游戏内任意物品/资源/成长值，或调整 VIP
 *   - POST /api/v1/admin/cdk           批量生成支持任意物品/资源的 CDK 兑换码
 *   - PATCH /api/v1/admin/cdk/:id      启用/停用指定 CDK 兑换码
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { REWARD_TYPE_LABELS, RewardListSchema } from '@js/shared';
import { z } from 'zod';
import { createRepositories } from '../db/repositories.js';
import { appError, parseInput, parseStoredJson } from '../lib/errors.js';
import { createCdkCode, resolveCdkHmacSecret } from '../services/cdk.js';
import { applyRewards } from '../services/rewards.js';
import { VipConfigSchema } from '../services/vip-config.js';
import { reconcileVipLevels } from '../services/vip-reconcile.js';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const CONSOLE_HTML_PATH = path.resolve(CURRENT_DIR, '..', 'admin', 'vip-console.html');

const AdminGrantRequestSchema = z
  .object({
    playerId: z.string().trim().min(1, '请选择目标玩家'),
    rewards: RewardListSchema.default([]),
    setVipGrowth: z.number().int().min(0).max(10_000_000).optional(),
    setVipLevel: z.number().int().min(0).max(20).optional(),
  })
  .strict();

const AdminCreateCdkRequestSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(4)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/, '兑换码仅支持字母、数字、连字符和下划线')
      .optional(),
    count: z.number().int().min(1).max(50).default(1),
    batchId: z.string().trim().min(1).max(64).default('admin_batch'),
    rewards: RewardListSchema.min(1, '请至少配置一项奖励'),
    maxRedemptions: z.number().int().min(1).max(1_000_000).default(1),
    startsAt: z.number().int().nonnegative().nullable().optional(),
    expiresAt: z.number().int().nonnegative().nullable().optional(),
    enabled: z.boolean().default(true),
  })
  .strict();

const AdminToggleCdkRequestSchema = z
  .object({
    enabled: z.boolean(),
  })
  .strict();

function resolveAdminKey(): string | null {
  const configured = process.env.ADMIN_CONSOLE_KEY?.trim();
  if (configured) return configured;
  // 管理台可发放任意道具与兑换码，不存在可猜测的默认密钥；未显式配置即禁用。
  return null;
}

function safeKeyEquals(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

const ADMIN_AUTH_WINDOW_MS = 10 * 60 * 1000;
const ADMIN_AUTH_MAX_FAILURES = 10;
const ADMIN_AUTH_MAX_BUCKETS = 2048;

interface AdminAuthFailureBucket {
  count: number;
  resetAt: number;
}

const adminAuthFailureBuckets = new Map<string, AdminAuthFailureBucket>();
let cachedConsoleHtml: string | null = null;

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

function readConsoleHtml(): string {
  if (process.env.NODE_ENV === 'production') {
    if (cachedConsoleHtml === null) {
      cachedConsoleHtml = readFileSync(CONSOLE_HTML_PATH, 'utf8');
    }
    return cachedConsoleHtml;
  }
  return readFileSync(CONSOLE_HTML_PATH, 'utf8');
}

function requireAdminAuth() {
  return async (request: FastifyRequest): Promise<void> => {
    const expected = resolveAdminKey();
    if (!expected) {
      throw appError('FORBIDDEN', '未配置 ADMIN_CONSOLE_KEY，后台调控已禁用');
    }
    const clientIp = request.ip || 'unknown';
    const now = Date.now();
    checkAdminAuthRateLimit(clientIp, now);
    const headerVal = request.headers['x-admin-key'];
    const provided = (Array.isArray(headerVal) ? headerVal[0] : headerVal)?.trim() ?? '';
    if (!provided || !safeKeyEquals(provided, expected)) {
      recordAdminAuthFailure(clientIp, now);
      throw appError('UNAUTHORIZED', '后台管理密钥无效或未提供');
    }
    adminAuthFailureBuckets.delete(clientIp);
  };
}

function generateRandomCdkCode(): string {
  const part = () => randomBytes(2).toString('hex').toUpperCase();
  return `JS-${part()}-${part()}-${part()}`;
}

/** 独立 HTML 后台页面路由（挂载在根路径，不进入 /api/v1）。 */
export const adminPageRoutes: FastifyPluginAsync = async (app) => {
  app.get('/admin', async (_request, reply) => reply.redirect('/admin/vip'));

  app.get('/admin/vip', async (_request, reply) => {
    if (!resolveAdminKey()) {
      return reply.code(403).type('text/plain; charset=utf-8').send('ADMIN_CONSOLE_KEY is required.');
    }
    const html = readConsoleHtml();
    return reply
      .type('text/html; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .send(html);
  });
};

/** 独立后台 API 路由（挂载在 /api/v1 下）。 */
export const adminApiRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const adminGuard = requireAdminAuth();

  app.get('/admin/bootstrap', { preHandler: adminGuard }, async () => {
    const reader = createRepositories(ctx.db.db);
    const [playerRows, cdkRows] = await Promise.all([
      reader.players.listRecentWithUsers(100),
      reader.cdk.listCodes(100),
    ]);

    const items = ctx.tables.items.map((item) => ({
      id: item.id,
      name: item.name,
      category: item.category,
      quality: item.quality,
      description: item.description,
    }));

    const recentCdks = cdkRows.map((row) => {
      let rewards: Array<{ type: string; amount: number; itemId?: string }> = [];
      try {
        rewards = parseStoredJson(RewardListSchema, row.rewardsJson, 'cdk_codes.rewards_json');
      } catch {
        rewards = [];
      }
      return {
        id: row.id,
        codeMasked: row.codeMasked,
        batchId: row.batchId,
        rewards,
        enabled: row.enabled,
        startsAt: row.startsAt,
        expiresAt: row.expiresAt,
        maxRedemptions: row.maxRedemptions,
        redeemedCount: row.redeemedCount,
        createdAt: row.createdAt,
      };
    });

    return {
      vipConfig: ctx.vipConfig.get(),
      rewardTypeLabels: REWARD_TYPE_LABELS,
      items,
      players: playerRows,
      recentCdks,
      isProduction: process.env.NODE_ENV === 'production',
    };
  });

  app.put('/admin/vip-config', { preHandler: adminGuard }, async (request) => {
    const body = parseInput(VipConfigSchema, request.body);
    const previous = ctx.vipConfig.get();
    const saved = ctx.vipConfig.save(body, ctx.now());
    try {
      await reconcileVipLevels(ctx);
    } catch (error) {
      // reconcile 是单事务；失败时回滚内存与磁盘配置，避免与数据库派生等级分裂。
      ctx.vipConfig.save(previous, previous.updatedAt);
      throw error;
    }
    return { vipConfig: saved };
  });

  app.post('/admin/vip-config/reset', { preHandler: adminGuard }, async () => {
    const previous = ctx.vipConfig.get();
    const saved = ctx.vipConfig.reset(ctx.now());
    try {
      await reconcileVipLevels(ctx);
    } catch (error) {
      ctx.vipConfig.save(previous, previous.updatedAt);
      throw error;
    }
    return { vipConfig: saved };
  });

  app.post('/admin/grant', { preHandler: adminGuard }, async (request) => {
    const body = parseInput(AdminGrantRequestSchema, request.body);
    const now = ctx.now();

    for (const reward of body.rewards) {
      if (reward.type === 'ITEM') {
        if (!reward.itemId || !ctx.tables.itemsById.has(reward.itemId)) {
          throw appError('VALIDATION_ERROR', `物品不存在: ${reward.itemId ?? '(空)'}`);
        }
      }
    }

    const updated = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const player = await repos.players.findByIdForUpdate(body.playerId);
      if (!player) throw appError('NOT_FOUND', '目标玩家不存在');

      if (body.setVipGrowth !== undefined || body.setVipLevel !== undefined) {
        // 在持锁事务内按当下配置派生等级；显式等级只可作为校验值，不能单独铸造矛盾快照。
        const nextGrowth =
          body.setVipGrowth !== undefined
            ? body.setVipGrowth
            : ctx.vipConfig.getGrowthFloorForLevel(body.setVipLevel ?? player.vipLevel);
        const nextLevel = ctx.vipConfig.calcLevelFromGrowth(nextGrowth);
        if (body.setVipLevel !== undefined && body.setVipLevel !== nextLevel) {
          throw appError(
            'VALIDATION_ERROR',
            `VIP 等级与成长值不一致：成长值 ${nextGrowth} 对应当前配置 Lv.${nextLevel}`,
          );
        }
        await repos.players.update(player.id, {
          vipGrowth: nextGrowth,
          vipLevel: nextLevel,
          updatedAt: now,
        });
      }

      if (body.rewards.length > 0) {
        await applyRewards(repos, ctx.tables, player.id, body.rewards, now, ctx.vipConfig);
      }

      const fresh = await repos.players.findById(player.id);
      if (!fresh) throw appError('NOT_FOUND', '目标玩家不存在');
      return fresh;
    });

    return {
      ok: true,
      player: {
        id: updated.id,
        name: updated.name,
        level: updated.level,
        vipLevel: updated.vipLevel,
        vipGrowth: updated.vipGrowth,
        copper: updated.copper,
        gold: updated.gold,
        spirit: updated.spirit,
        stamina: updated.stamina,
        friendship: updated.friendship,
      },
      grantedCount: body.rewards.length,
    };
  });

  app.post('/admin/cdk', { preHandler: adminGuard }, async (request) => {
    const body = parseInput(AdminCreateCdkRequestSchema, request.body);
    const now = ctx.now();

    for (const reward of body.rewards) {
      if (reward.type === 'ITEM') {
        if (!reward.itemId || !ctx.tables.itemsById.has(reward.itemId)) {
          throw appError('VALIDATION_ERROR', `物品不存在: ${reward.itemId ?? '(空)'}`);
        }
      }
    }

    const secret = resolveCdkHmacSecret(ctx);
    const count = body.code ? 1 : body.count;
    const generated: Array<{ id: string; code: string; codeMasked: string }> = [];

    for (let i = 0; i < count; i += 1) {
      const plainCode = body.code ? body.code.toUpperCase() : generateRandomCdkCode();
      const created = await createCdkCode(ctx.db, secret, {
        code: plainCode,
        batchId: body.batchId,
        rewards: body.rewards,
        enabled: body.enabled,
        startsAt: body.startsAt ?? null,
        expiresAt: body.expiresAt ?? null,
        maxRedemptions: body.maxRedemptions,
        now,
      });
      generated.push({ id: created.id, code: plainCode, codeMasked: created.codeMasked });
    }

    return { generated };
  });

  app.patch<{ Params: { id: string } }>('/admin/cdk/:id', { preHandler: adminGuard }, async (request) => {
    const body = parseInput(AdminToggleCdkRequestSchema, request.body);
    const now = ctx.now();
    const ok = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return repos.cdk.setCodeEnabled(request.params.id, body.enabled, now);
    });
    if (!ok) throw appError('NOT_FOUND', '兑换码不存在');
    return { ok: true, id: request.params.id, enabled: body.enabled };
  });
};
