/**
 * 阶段 7 · T7-A2 41 木人机关 REST 路由（/api/v1/wood-war/*）。
 * ref: docs/plans/PHASE-7-TASK-LIST.md T7-A2 §7 五个端点 + last-replay
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  WoodWarChallengeResponseSchema,
  WoodWarClaimResponseSchema,
  WoodWarFastCompleteResponseSchema,
  WoodWarInfoResponseSchema,
  WoodWarLastReplayResponseSchema,
  WoodWarRankingResponseSchema,
  WoodWarRequestSchema,
} from '@js/shared';
import { ensureWave7WoodWarSchema } from '../db/wave7-wood-war.schema.js';
import { createRepositories } from '../db/repositories.js';
import { getAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { requireAuthAndMinLevel } from '../lib/gameplay-unlock.js';
import {
  claimWoodWarRewards,
  fastCompleteWoodWar,
  getWoodWarInfo,
  getWoodWarLastReplay,
  getWoodWarRanking,
  loadWoodWarCfg,
  runWoodWarChallenge,
} from '../services/wood-war.js';

const RankingQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export const woodWarRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const cfg = await loadWoodWarCfg(ctx.tables.dir);
  const gate = requireAuthAndMinLevel(ctx, cfg.settings.user_open_level, '木人机关', 'wp11-pve-dungeons');

  app.get('/wood-war/info', { preHandler: gate }, async (request) => {
    const auth = getAuth(request);
    await ensureWave7WoodWarSchema(ctx.db);
    const now = ctx.now();
    const info = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getWoodWarInfo(tx, repos, ctx.tables, cfg, auth.playerId, now);
    });
    return WoodWarInfoResponseSchema.parse(info);
  });

  app.post('/wood-war/challenge', { preHandler: gate }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(WoodWarRequestSchema, request.body);
    void body.requestId; // requestId 仅做前端追踪（免费挑战无资源扣减，无重复发奖风险）
    await ensureWave7WoodWarSchema(ctx.db);
    const now = ctx.now();
    const seed = ctx.nextSeed();
    const result = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return runWoodWarChallenge(tx, repos, ctx.tables, cfg, auth.playerId, now, seed);
    });
    return WoodWarChallengeResponseSchema.parse(result);
  });

  app.post('/wood-war/claim', { preHandler: gate }, async (request) => {
    const auth = getAuth(request);
    parseInput(WoodWarRequestSchema, request.body);
    await ensureWave7WoodWarSchema(ctx.db);
    const now = ctx.now();
    const result = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimWoodWarRewards(tx, repos, ctx.tables, cfg, auth.playerId, now);
    });
    return WoodWarClaimResponseSchema.parse(result);
  });

  app.post('/wood-war/fast-complete', { preHandler: gate }, async (request) => {
    const auth = getAuth(request);
    parseInput(WoodWarRequestSchema, request.body);
    await ensureWave7WoodWarSchema(ctx.db);
    const now = ctx.now();
    const seed = ctx.nextSeed();
    const result = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return fastCompleteWoodWar(tx, repos, ctx.tables, cfg, auth.playerId, now, seed);
    });
    return WoodWarFastCompleteResponseSchema.parse(result);
  });

  app.get('/wood-war/ranking', { preHandler: gate }, async (request) => {
    const auth = getAuth(request);
    const query = parseInput(RankingQuerySchema, request.query ?? {});
    await ensureWave7WoodWarSchema(ctx.db);
    const now = ctx.now();
    const result = await ctx.db.withTransaction(async (tx) => {
      return getWoodWarRanking(tx, cfg, auth.playerId, now, query.limit ?? 10);
    });
    return WoodWarRankingResponseSchema.parse(result);
  });

  app.get('/wood-war/last-replay', { preHandler: gate }, async (request) => {
    const auth = getAuth(request);
    await ensureWave7WoodWarSchema(ctx.db);
    const now = ctx.now();
    const result = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getWoodWarLastReplay(tx, cfg, auth.playerId, now, repos);
    });
    return WoodWarLastReplayResponseSchema.parse(result);
  });
};
