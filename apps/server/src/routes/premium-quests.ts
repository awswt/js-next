/**
 * P-01~P-04 · 高级招募任务线统一路由（明月 / 赵云 / 紫将里程碑）。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  PremiumQuestLineIdSchema,
  PremiumQuestLineParamsSchema,
} from '@js/shared';
import { z } from 'zod';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';
import { ensureWp9Schema } from '../db/wp9-hero-systems.schema.js';
import {
  advancePremiumQuest,
  claimPremiumPurple,
  getPremiumQuestState,
  payPremiumQuestWithGold,
} from '../services/premium-quests.js';

const LineParamsSchema = z.object({ line: PremiumQuestLineIdSchema });
const ActionBodySchema = z.object({}).passthrough();

export const premiumQuestsRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuth(ctx);

  app.get('/premium-quests/state', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    await ensureWp9Schema(ctx.db);
    return getPremiumQuestState(ctx, getAuth(request).playerId);
  });

  app.post('/premium-quests/:line/advance', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    await ensureWp9Schema(ctx.db);
    const params = parseInput(LineParamsSchema, request.params);
    parseInput(ActionBodySchema, request.body ?? {});
    return advancePremiumQuest(ctx, getAuth(request).playerId, params.line);
  });

  app.post('/premium-quests/:line/gold', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    await ensureWp9Schema(ctx.db);
    const params = parseInput(LineParamsSchema, request.params);
    parseInput(ActionBodySchema, request.body ?? {});
    return payPremiumQuestWithGold(ctx, getAuth(request).playerId, params.line);
  });

  // 紫将里程碑统一领取入口（仅 one 接口，前端统一调用 /premium-quests/claim）。
  app.post('/premium-quests/claim', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    await ensureWp9Schema(ctx.db);
    parseInput(ActionBodySchema, request.body ?? {});
    return claimPremiumPurple(ctx, getAuth(request).playerId);
  });

  // 向后兼容（P2-15）：旧客户端 POST /premium-quests/:line/claim 等价于统一紫将里程碑领取，
  // :line 仅做枚举合法性校验并被忽略，不解析任务线、不读写任务线进度。
  app.post('/premium-quests/:line/claim', { preHandler: guard }, async (request) => {
    await ensureWave6cGuildCitySchema(ctx.db);
    await ensureWp9Schema(ctx.db);
    parseInput(PremiumQuestLineParamsSchema, request.params);
    parseInput(ActionBodySchema, request.body ?? {});
    return claimPremiumPurple(ctx, getAuth(request).playerId);
  });
};
