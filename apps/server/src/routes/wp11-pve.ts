/**
 * Phase 9.5 WP11 REST 路由：高阶 PVE 副本群统一接口。
 *
 * GET  /api/v1/wp11/state
 * GET  /api/v1/wp11/modes/:mode
 * GET  /api/v1/wp11/dummy/leaderboard
 * POST /api/v1/wp11/modes/:mode/challenge   { targetId? | targetIndex? }
 * POST /api/v1/wp11/modes/:mode/sweep       { toIndex? }
 * POST /api/v1/wp11/modes/:mode/claim       { claimKey }
 * POST /api/v1/wp11/modes/:mode/action      { action: 'inspire'|'buy_attempts'|'refresh' }
 *
 * 写操作全部在事务内执行；战斗种子由 ctx.nextSeed() 注入。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  Wp11ActionRequestSchema,
  Wp11ChallengeRequestSchema,
  Wp11ClaimRequestSchema,
  Wp11PveModeParamSchema,
  Wp11SweepRequestSchema,
} from '@js/shared';
import { ensureP9Wp11PveTables } from '../db/p9-wp11-pve.schema.js';
import { createRepositories } from '../db/repositories.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  applyWp11ModeAction,
  challengeWp11Stage,
  claimWp11Reward,
  getWp11DummyLeaderboard,
  getWp11ModeDetail,
  getWp11PveState,
  sweepWp11Stages,
} from '../services/wp11-pve.js';

export const wp11PveRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const auth = requireAuth(ctx);

  await ensureP9Wp11PveTables(ctx.db);

  app.get('/wp11/state', { preHandler: auth }, async (request) => {
    await ensureP9Wp11PveTables(ctx.db);
    const session = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return getWp11PveState(ctx.db.db, repos, ctx.tables, session.playerId, ctx.now());
  });

  app.get('/wp11/modes/:mode', { preHandler: auth }, async (request) => {
    await ensureP9Wp11PveTables(ctx.db);
    const session = getAuth(request);
    const { mode } = parseInput(Wp11PveModeParamSchema, request.params ?? {});
    const repos = createRepositories(ctx.db.db);
    return getWp11ModeDetail(ctx.db.db, repos, ctx.tables, session.playerId, mode, ctx.now());
  });

  app.get('/wp11/dummy/leaderboard', { preHandler: auth }, async () => {
    await ensureP9Wp11PveTables(ctx.db);
    const repos = createRepositories(ctx.db.db);
    return getWp11DummyLeaderboard(ctx.db.db, repos, 10);
  });

  app.post('/wp11/modes/:mode/challenge', { preHandler: auth }, async (request) => {
    await ensureP9Wp11PveTables(ctx.db);
    const session = getAuth(request);
    const { mode } = parseInput(Wp11PveModeParamSchema, request.params ?? {});
    const body = parseInput(Wp11ChallengeRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return challengeWp11Stage(tx, repos, ctx.tables, session.playerId, mode, body, now, seed);
    });
  });

  app.post('/wp11/modes/:mode/sweep', { preHandler: auth }, async (request) => {
    await ensureP9Wp11PveTables(ctx.db);
    const session = getAuth(request);
    const { mode } = parseInput(Wp11PveModeParamSchema, request.params ?? {});
    const body = parseInput(Wp11SweepRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return sweepWp11Stages(tx, repos, ctx.tables, session.playerId, mode, body.toIndex, now);
    });
  });

  app.post('/wp11/modes/:mode/claim', { preHandler: auth }, async (request) => {
    await ensureP9Wp11PveTables(ctx.db);
    const session = getAuth(request);
    const { mode } = parseInput(Wp11PveModeParamSchema, request.params ?? {});
    const body = parseInput(Wp11ClaimRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimWp11Reward(tx, repos, ctx.tables, session.playerId, mode, body.claimKey, now, seed);
    });
  });

  app.post('/wp11/modes/:mode/action', { preHandler: auth }, async (request) => {
    await ensureP9Wp11PveTables(ctx.db);
    const session = getAuth(request);
    const { mode } = parseInput(Wp11PveModeParamSchema, request.params ?? {});
    const body = parseInput(Wp11ActionRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return applyWp11ModeAction(tx, repos, ctx.tables, session.playerId, mode, body.action, now);
    });
  });
};
