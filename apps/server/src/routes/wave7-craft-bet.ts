/**
 * 阶段 7 Wave 7D · 59 跨服争霸竞猜 REST 路由（T7-D3）。
 * ref: PHASE-7-TASK-LIST.md 行 5419-5435
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  CraftBetChoiceInputSchema,
  CraftBetClaimSeasonGiftResponseSchema,
  CraftBetMatchReplayResponseSchema,
  CraftBetStateResponseSchema,
  CraftBetSubmitResponseSchema,
  CraftSupportRewardClaimRequestSchema,
  CraftSupportRewardClaimResponseSchema,
  CraftSupportRewardListResponseSchema,
  CraftSupportRewardReplayResponseSchema,
} from '@js/shared';
import { ensureWave7CraftBetSchema } from '../db/wave7-craft-bet.schema.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  claimCraftBetSeasonGift,
  getCraftBetMatchReplay,
  getCraftBetState,
  submitCraftBet,
} from '../services/wave7-craft-bet.js';
import {
  claimCraftSupportRewards,
  getCraftSupportRewardReplay,
  listCraftSupportRewards,
} from '../services/wave7-craft-support-reward.js';

const ClaimSeasonGiftBodySchema = z.object({
  seasonKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  requestId: z.string().min(8).max(64),
});

const MatchReplayParamsSchema = z.object({
  matchIndex: z.coerce.number().int().min(0).max(15),
});

const MatchReplayQuerySchema = z.object({
  seasonKey: z.string().optional(),
});

const SupportReplayParamsSchema = z.object({
  supportId: z.string().min(1),
});

export const wave7CraftBetRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authOnly = requireAuth(ctx);

  app.get('/craft-bet/state', { preHandler: authOnly }, async (request) => {
    await ensureWave7CraftBetSchema(ctx.db);
    const auth = getAuth(request);
    const response = await getCraftBetState(ctx, auth.playerId);
    return CraftBetStateResponseSchema.parse(response);
  });

  app.post('/craft-bet/submit', { preHandler: authOnly }, async (request) => {
    await ensureWave7CraftBetSchema(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(CraftBetChoiceInputSchema, request.body ?? {});
    const response = await submitCraftBet(ctx, auth.playerId, body);
    return CraftBetSubmitResponseSchema.parse(response);
  });

  app.post('/craft-bet/claim-season-gift', { preHandler: authOnly }, async (request) => {
    await ensureWave7CraftBetSchema(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(ClaimSeasonGiftBodySchema, request.body ?? {});
    const response = await claimCraftBetSeasonGift(ctx, auth.playerId, body);
    return CraftBetClaimSeasonGiftResponseSchema.parse(response);
  });

  app.get('/craft-bet/matches/:matchIndex/replay', { preHandler: authOnly }, async (request) => {
    await ensureWave7CraftBetSchema(ctx.db);
    const auth = getAuth(request);
    const params = parseInput(MatchReplayParamsSchema, request.params ?? {});
    const query = parseInput(MatchReplayQuerySchema, request.query ?? {});
    const response = await getCraftBetMatchReplay(ctx, auth.playerId, Number(params.matchIndex), query.seasonKey);
    return CraftBetMatchReplayResponseSchema.parse(response);
  });

  app.get('/craft-bet/support-rewards', { preHandler: authOnly }, async (request) => {
    await ensureWave7CraftBetSchema(ctx.db);
    const auth = getAuth(request);
    const response = await listCraftSupportRewards(ctx, auth.playerId);
    return CraftSupportRewardListResponseSchema.parse(response);
  });

  app.post('/craft-bet/support-rewards/claim', { preHandler: authOnly }, async (request) => {
    await ensureWave7CraftBetSchema(ctx.db);
    const auth = getAuth(request);
    const body = parseInput(CraftSupportRewardClaimRequestSchema, request.body ?? {});
    const response = await claimCraftSupportRewards(ctx, auth.playerId, body);
    return CraftSupportRewardClaimResponseSchema.parse(response);
  });

  app.get('/craft-bet/support-rewards/:supportId/replay', { preHandler: authOnly }, async (request) => {
    await ensureWave7CraftBetSchema(ctx.db);
    const auth = getAuth(request);
    const params = parseInput(SupportReplayParamsSchema, request.params ?? {});
    const response = await getCraftSupportRewardReplay(ctx, auth.playerId, params.supportId);
    return CraftSupportRewardReplayResponseSchema.parse(response);
  });
};
