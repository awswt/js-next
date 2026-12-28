/**
 * Wave 6B · T6B-6 外传与精英战役路由（挂载于 `/api/v1/anecdote/*`）。
 *
 * GET  /anecdote/state
 * POST /anecdote/challenge
 * POST /anecdote/rewards/:id/claim
 * POST /anecdote/hero-buy
 * GET  /anecdote/records
 * POST /anecdote/auto/start | stop | finish | refresh
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  AnecdoteAutoFinishRequestSchema,
  AnecdoteAutoRefreshRequestSchema,
  AnecdoteAutoStartRequestSchema,
  AnecdoteAutoStopRequestSchema,
  AnecdoteChallengeRequestSchema,
  AnecdoteRecordsQuerySchema,
  AnecdoteRewardClaimParamsSchema,
} from '@js/shared';
import { ensureWave6bPveSchema } from '../db/wave6b-pve.schema.js';
import { getAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  buyAnecdoteHeroTry,
  challengeAnecdote,
  claimAnecdoteReward,
  finishAnecdoteAuto,
  getAnecdoteRecords,
  getAnecdoteState,
  refreshAnecdoteAuto,
  startAnecdoteAuto,
  stopAnecdoteAuto,
} from '../services/anecdote-elite.js';

export const wave6bAnecdoteRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuthAndUnlock(ctx, 'campaign');
  const deps = () => ({ db: ctx.db, tables: ctx.tables });

  app.get('/anecdote/state', { preHandler: guard }, async (request) => {
    await ensureWave6bPveSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    return getAnecdoteState(deps(), playerId, ctx.now(), ctx.serverOpenTime);
  });

  app.post('/anecdote/challenge', { preHandler: guard }, async (request) => {
    await ensureWave6bPveSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const input = parseInput(AnecdoteChallengeRequestSchema, request.body ?? {});
    return challengeAnecdote(deps(), playerId, input, ctx.nextSeed(), ctx.now());
  });

  app.post('/anecdote/rewards/:id/claim', { preHandler: guard }, async (request) => {
    await ensureWave6bPveSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const params = parseInput(AnecdoteRewardClaimParamsSchema, request.params ?? {});
    return claimAnecdoteReward(deps(), playerId, params.id, ctx.now(), ctx.serverOpenTime);
  });

  app.post('/anecdote/hero-buy', { preHandler: guard }, async (request) => {
    await ensureWave6bPveSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    return buyAnecdoteHeroTry(deps(), playerId, ctx.now());
  });

  app.get('/anecdote/records', { preHandler: guard }, async (request) => {
    await ensureWave6bPveSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const query = parseInput(AnecdoteRecordsQuerySchema, request.query ?? {});
    return getAnecdoteRecords(deps(), playerId, query, ctx.now());
  });

  app.post('/anecdote/auto/start', { preHandler: guard }, async (request) => {
    await ensureWave6bPveSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const input = parseInput(AnecdoteAutoStartRequestSchema, request.body ?? {});
    return startAnecdoteAuto(deps(), playerId, input, ctx.now());
  });

  app.post('/anecdote/auto/stop', { preHandler: guard }, async (request) => {
    await ensureWave6bPveSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const input = parseInput(AnecdoteAutoStopRequestSchema, request.body ?? {});
    return stopAnecdoteAuto(deps(), playerId, input.campaignId, ctx.now());
  });

  app.post('/anecdote/auto/finish', { preHandler: guard }, async (request) => {
    await ensureWave6bPveSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const input = parseInput(AnecdoteAutoFinishRequestSchema, request.body ?? {});
    return finishAnecdoteAuto(deps(), playerId, input.campaignId, ctx.now());
  });

  app.post('/anecdote/auto/refresh', { preHandler: guard }, async (request) => {
    await ensureWave6bPveSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const input = parseInput(AnecdoteAutoRefreshRequestSchema, request.body ?? {});
    return refreshAnecdoteAuto(deps(), playerId, input.campaignId, ctx.now());
  });
};
