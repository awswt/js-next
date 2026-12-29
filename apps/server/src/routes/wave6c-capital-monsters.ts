/**
 * Wave 6C · T6C-3 主城清剿怪物路由。
 *
 * GET  /capital/monsters                          自己主城怪物名单（懒刷新当日刷新点）
 * POST /capital/monsters/refresh                  按周期/种子刷新主城怪物实例（同周期幂等）
 * POST /capital/monsters/:id/battle               确定性战斗（写权威战报/回放，不发奖）
 * POST /capital/monsters/:id/clear                清剿领奖（幂等，reward_ledger 防双发）
 * GET  /capital/friends/:friendId/monsters        好友主城怪物名单与今日协助额度
 * POST /capital/friends/:friendId/monsters/:id/assist  好友协助（0x4C1 语义：奖励归协助者，每日上限）
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  CapitalFriendMonsterAssistParamsSchema,
  CapitalFriendMonstersParamsSchema,
  CapitalMonsterActionParamsSchema,
  CapitalMonsterRefreshRequestSchema,
} from '@js/shared';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';
import { ensureWave7CooldownSchema } from '../db/wave7-cooldown.schema.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  assistFriendCapitalMonster,
  battleCapitalMonster,
  clearCapitalMonster,
  getFriendCapitalMonsters,
  listCapitalMonsters,
  refreshCapitalMonsters,
} from '../services/wave6c-capital-monsters.js';

export const wave6cCapitalMonstersRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuth(ctx);

  app.get('/capital/monsters', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    return listCapitalMonsters(ctx, getAuth(request).playerId);
  });

  app.post('/capital/monsters/refresh', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    parseInput(CapitalMonsterRefreshRequestSchema, request.body ?? {});
    return refreshCapitalMonsters(ctx, getAuth(request).playerId);
  });

  app.post('/capital/monsters/:id/battle', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    const params = parseInput(CapitalMonsterActionParamsSchema, request.params);
    return battleCapitalMonster(ctx, getAuth(request).playerId, params.id);
  });

  app.post('/capital/monsters/:id/clear', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    const params = parseInput(CapitalMonsterActionParamsSchema, request.params);
    return clearCapitalMonster(ctx, getAuth(request).playerId, params.id);
  });

  app.get('/capital/friends/:friendId/monsters', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    const params = parseInput(CapitalFriendMonstersParamsSchema, request.params);
    return getFriendCapitalMonsters(ctx, getAuth(request).playerId, params.friendId);
  });

  app.post('/capital/friends/:friendId/monsters/:id/assist', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    await ensureWave7CooldownSchema(ctx.db);
    const params = parseInput(CapitalFriendMonsterAssistParamsSchema, request.params);
    return assistFriendCapitalMonster(ctx, getAuth(request).playerId, params.friendId, params.id);
  });
};
