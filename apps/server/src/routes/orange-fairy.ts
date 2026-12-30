/**
 * Q-02 橙将幻境路由（挂载于 /api/v1/orange-fairy/*）。
 *
 * GET  /orange-fairy/state            9 部战役节点/宝箱/链状态 + 已拥有神将
 * POST /orange-fairy/node/challenge   { campaignId, troopId } 服务端权威挑战
 * POST /orange-fairy/chest/claim      { campaignId, chestIndex } 宝箱领奖（幂等）
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  OrangeFairyChestClaimRequestSchema,
  OrangeFairyNodeChallengeRequestSchema,
} from '@js/shared';
import { ensureOrangeFairySchema } from '../db/orange-fairy.schema.js';
import { ensureWp9Schema } from '../db/wp9-hero-systems.schema.js';
import { getAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  challengeOrangeFairyNode,
  claimOrangeFairyChest,
  getOrangeFairyState,
} from '../services/orange-fairy.js';

export const orangeFairyRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuthAndUnlock(ctx, 'campaign');
  const deps = () => ({ db: ctx.db, tables: ctx.tables });

  app.get('/orange-fairy/state', { preHandler: guard }, async (request) => {
    await ensureOrangeFairySchema(ctx.db);
    await ensureWp9Schema(ctx.db);
    const playerId = getAuth(request).playerId;
    return getOrangeFairyState(deps(), playerId, ctx.now());
  });

  app.post('/orange-fairy/node/challenge', { preHandler: guard }, async (request) => {
    await ensureOrangeFairySchema(ctx.db);
    await ensureWp9Schema(ctx.db);
    const playerId = getAuth(request).playerId;
    const input = parseInput(OrangeFairyNodeChallengeRequestSchema, request.body ?? {});
    return challengeOrangeFairyNode(deps(), playerId, input, ctx.nextSeed(), ctx.now());
  });

  app.post('/orange-fairy/chest/claim', { preHandler: guard }, async (request) => {
    await ensureOrangeFairySchema(ctx.db);
    await ensureWp9Schema(ctx.db);
    const playerId = getAuth(request).playerId;
    const input = parseInput(OrangeFairyChestClaimRequestSchema, request.body ?? {});
    return claimOrangeFairyChest(deps(), playerId, input, ctx.now());
  });
};
