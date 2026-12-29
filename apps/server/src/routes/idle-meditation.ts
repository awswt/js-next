/**
 * 阶段 7 · T7-A3 42 打坐冥想路由（Lv.1 即可用，仅 requireAuth）。
 * GET  /idle-meditation/state
 * POST /idle-meditation/start
 * POST /idle-meditation/claim
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  MeditationClaimResponseSchema,
  MeditationStateResponseSchema,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { ensureWave7IdleMeditationSchema } from '../db/wave7-idle-meditation.schema.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import {
  claimMeditation,
  getMeditationState,
  loadWave7MeditationConfig,
  startMeditation,
} from '../services/idle-meditation.js';

export const idleMeditationRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authOnly = requireAuth(ctx);

  app.get('/idle-meditation/state', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    await ensureWave7IdleMeditationSchema(ctx.db);
    const cfg = await loadWave7MeditationConfig(ctx.tables.dir);
    const response = await getMeditationState(ctx.db.db, auth.playerId, cfg, ctx.now());
    return MeditationStateResponseSchema.parse(response);
  });

  app.post('/idle-meditation/start', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    await ensureWave7IdleMeditationSchema(ctx.db);
    const cfg = await loadWave7MeditationConfig(ctx.tables.dir);
    const response = await ctx.db.withTransaction(async (tx) =>
      startMeditation(tx, auth.playerId, cfg, ctx.now()),
    );
    return MeditationStateResponseSchema.parse(response);
  });

  app.post('/idle-meditation/claim', { preHandler: authOnly }, async (request) => {
    const auth = getAuth(request);
    await ensureWave7IdleMeditationSchema(ctx.db);
    const cfg = await loadWave7MeditationConfig(ctx.tables.dir);
    const response = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimMeditation(tx, repos, ctx.tables, auth.playerId, cfg, ctx.now());
    });
    return MeditationClaimResponseSchema.parse(response);
  });
};
