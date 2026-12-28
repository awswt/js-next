/**
 * Wave 6A · T6A-4 神格采矿路由（挂在 /api/v1 下）。
 * 对应原版协议：
 * - `CSGodEnter_0x4B0`    → `GET  /divinity/state`
 * - `CSGodBattle_0x4B1`   → `POST /divinity/battle`
 * - `CSGodHarvest_0x4B2`  → `POST /divinity/harvest`
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  DivinityBattleRequestSchema,
  DivinityHarvestRequestSchema,
} from '@js/shared';
import { getAuth } from '../lib/auth.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import { parseInput } from '../lib/errors.js';
import {
  divinityBattle,
  divinityHarvest,
  getDivinityState,
} from '../services/divinity-mine.js';

export const wave6aDivinityRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authGuard = requireAuthAndUnlock(ctx, 'god-list');

  app.get('/divinity/state', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getDivinityState(ctx, auth.playerId);
  });

  app.post('/divinity/battle', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(DivinityBattleRequestSchema, request.body ?? {});
    return divinityBattle(ctx, auth.playerId, body);
  });

  app.post('/divinity/harvest', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(DivinityHarvestRequestSchema, request.body ?? {});
    return divinityHarvest(ctx, auth.playerId, body.harvestTimes);
  });
};
