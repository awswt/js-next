/**
 * 独立后台调控路由（不随游戏客户端打包，单独地址访问）。
 *
 * - 页面地址：GET /admin（优先托管独立构建产物 apps/admin/dist/；GET /admin/vip 兼容重定向至 /admin/）
 * - API 前缀：/api/v1/admin/*
 *   - GET  /api/v1/admin/bootstrap     获取 VIP 配置、全量 708 物品目录、玩家列表、CDK 列表
 *   - PUT  /api/v1/admin/vip-config    保存 VIP 阈值与权益配置（热生效 + 磁盘持久化）
 *   - POST /api/v1/admin/vip-config/reset 恢复默认 VIP 配置
 *   - POST /api/v1/admin/grant         向任意玩家发放游戏内任意物品/资源/成长值，或调整 VIP
 *   - POST /api/v1/admin/cdk           批量生成支持任意物品/资源的 CDK 兑换码
 *   - PATCH /api/v1/admin/cdk/:id      启用/停用指定 CDK 兑换码
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyPluginAsync } from 'fastify';
import { REWARD_TYPE_LABELS, RewardListSchema } from '@js/shared';
import { z } from 'zod';
import { createRepositories } from '../db/repositories.js';
import { getAdminActor, requireAdminAccess, resolveAdminKey } from '../lib/admin-auth.js';
import { appError, parseInput, parseStoredJson } from '../lib/errors.js';
import { safeWriteAdminAuditLog } from '../services/admin-audit.js';
import { createCdkCode, resolveCdkHmacSecret } from '../services/cdk.js';
import { applyRewards } from '../services/rewards.js';
import { VipConfigSchema } from '../services/vip-config.js';
import { reconcileVipLevels } from '../services/vip-reconcile.js';

const CURRENT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ADMIN_DIST_CANDIDATES = [
  path.resolve(CURRENT_DIR, '..', '..', '..', 'admin', 'dist'),
  path.resolve(CURRENT_DIR, '..', '..', '..', '..', 'apps', 'admin', 'dist'),
];
const CONSOLE_HTML_CANDIDATES = [
  path.resolve(CURRENT_DIR, '..', 'admin', 'vip-console.html'),
  path.resolve(CURRENT_DIR, '..', '..', 'src', 'admin', 'vip-console.html'),
];

const STATIC_MIME_MAP: Record<string, string> = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};

function resolveAdminDistDir(): string | null {
  for (const candidate of ADMIN_DIST_CANDIDATES) {
    if (existsSync(path.join(candidate, 'index.html'))) {
      return candidate;
    }
  }
  return null;
}

function resolveConsoleHtmlPath(): string {
  for (const candidate of CONSOLE_HTML_CANDIDATES) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return CONSOLE_HTML_CANDIDATES[0]!;
}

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

let cachedConsoleHtml: string | null = null;

function readConsoleHtml(): string {
  const htmlPath = resolveConsoleHtmlPath();
  if (process.env.NODE_ENV === 'production') {
    if (cachedConsoleHtml === null) {
      cachedConsoleHtml = readFileSync(htmlPath, 'utf8');
    }
    return cachedConsoleHtml;
  }
  return readFileSync(htmlPath, 'utf8');
}

function generateRandomCdkCode(): string {
  const part = () => randomBytes(2).toString('hex').toUpperCase();
  return `JS-${part()}-${part()}-${part()}`;
}

/** 独立 HTML 后台页面路由（挂载在根路径，不进入 /api/v1）。 */
export const adminPageRoutes: FastifyPluginAsync = async (app) => {
  const sendLegacyConsole = (reply: import('fastify').FastifyReply) => {
    const html = readConsoleHtml();
    return reply
      .type('text/html; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .header(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none';",
      )
      .header('X-Content-Type-Options', 'nosniff')
      .send(html);
  };

  const sendAdminSpa = async (_request: unknown, reply: import('fastify').FastifyReply) => {
    if (!resolveAdminKey()) {
      return reply.code(403).type('text/plain; charset=utf-8').send('ADMIN_CONSOLE_KEY is required.');
    }
    const distDir = resolveAdminDistDir();
    if (!distDir) {
      return sendLegacyConsole(reply);
    }
    const html = readFileSync(path.join(distDir, 'index.html'), 'utf8');
    return reply
      .type('text/html; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .header(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none';",
      )
      .header('X-Content-Type-Options', 'nosniff')
      .send(html);
  };

  app.get('/admin', sendAdminSpa);
  app.get('/admin/', sendAdminSpa);
  app.get('/admin/vip', async (_request, reply) => {
    if (!resolveAdminKey()) {
      return reply.code(403).type('text/plain; charset=utf-8').send('ADMIN_CONSOLE_KEY is required.');
    }
    if (resolveAdminDistDir()) {
      return reply.redirect('/admin/', 302);
    }
    return sendLegacyConsole(reply);
  });

  app.get<{ Params: { '*': string } }>('/admin/assets/*', async (request, reply) => {
    if (!resolveAdminKey()) {
      return reply.code(403).type('text/plain; charset=utf-8').send('ADMIN_CONSOLE_KEY is required.');
    }
    const distDir = resolveAdminDistDir();
    if (!distDir) {
      return reply.code(404).type('text/plain; charset=utf-8').send('Not Found');
    }
    const assetsRoot = path.resolve(distDir, 'assets');
    const rel = request.params['*'] ?? '';
    if (!rel || rel.includes('\0') || rel.includes('..')) {
      return reply.code(400).type('text/plain; charset=utf-8').send('Bad Request');
    }
    const fullPath = path.resolve(assetsRoot, rel);
    if (!fullPath.startsWith(assetsRoot + path.sep)) {
      return reply.code(403).type('text/plain; charset=utf-8').send('Forbidden');
    }
    if (!existsSync(fullPath) || !statSync(fullPath).isFile()) {
      return reply.code(404).type('text/plain; charset=utf-8').send('Not Found');
    }
    const ext = path.extname(fullPath).toLowerCase();
    const mime = STATIC_MIME_MAP[ext] ?? 'application/octet-stream';
    const content = readFileSync(fullPath);
    return reply
      .type(mime)
      .header('Cache-Control', 'public, max-age=31536000, immutable')
      .header('X-Content-Type-Options', 'nosniff')
      .send(content);
  });
};

/** 独立后台 API 路由（挂载在 /api/v1 下）。 */
export const adminApiRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const adminGuard = requireAdminAccess(ctx);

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
    await safeWriteAdminAuditLog(ctx, getAdminActor(request), {
      action: 'vip.config.update',
      targetType: 'vip_config',
      targetId: 'global',
      summary: '更新 VIP 成长阈值与权益配置',
      payload: { thresholdCount: saved.thresholds.length, benefitCount: saved.benefits.length },
    });
    return { vipConfig: saved };
  });

  app.post('/admin/vip-config/reset', { preHandler: adminGuard }, async (request) => {
    const previous = ctx.vipConfig.get();
    const saved = ctx.vipConfig.reset(ctx.now());
    try {
      await reconcileVipLevels(ctx);
    } catch (error) {
      ctx.vipConfig.save(previous, previous.updatedAt);
      throw error;
    }
    await safeWriteAdminAuditLog(ctx, getAdminActor(request), {
      action: 'vip.config.reset',
      targetType: 'vip_config',
      targetId: 'global',
      summary: '恢复默认 VIP 配置',
      payload: {},
    });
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

    await safeWriteAdminAuditLog(ctx, getAdminActor(request), {
      action: 'player.grant',
      targetType: 'player',
      targetId: updated.id,
      summary: `定向发奖/调控玩家 ${updated.name}（${body.rewards.length} 项奖励）`,
      payload: { rewardCount: body.rewards.length, setVipGrowth: body.setVipGrowth, setVipLevel: body.setVipLevel },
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

    await safeWriteAdminAuditLog(ctx, getAdminActor(request), {
      action: 'cdk.create',
      targetType: 'cdk_batch',
      targetId: body.batchId,
      summary: `创建 CDK 批次 ${body.batchId}（共 ${generated.length} 个码）`,
      payload: { batchId: body.batchId, count: generated.length, maxRedemptions: body.maxRedemptions },
    });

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
    await safeWriteAdminAuditLog(ctx, getAdminActor(request), {
      action: 'cdk.toggle',
      targetType: 'cdk',
      targetId: request.params.id,
      summary: `${body.enabled ? '启用' : '停用'} CDK 兑换码 ${request.params.id}`,
      payload: { enabled: body.enabled },
    });
    return { ok: true, id: request.params.id, enabled: body.enabled };
  });
};
