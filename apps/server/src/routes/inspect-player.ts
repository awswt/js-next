/**
 * T7-C2 63 好友详情/装备/成就只读查看 —— REST 路由（4 个只读 GET）。
 * ref: PHASE-7-TASK-LIST.md §四 T7-C2 5. 路由（3165-3174 行）
 * 全部需登录（requireAuth），只读不写库，不暴露账号隐私字段。
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  InspectGeneralsResponseSchema,
  InspectHonorResponseSchema,
  InspectOverviewResponseSchema,
  InspectSpiritTechResponseSchema,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  getInspectGenerals,
  getInspectHonor,
  getInspectOverview,
  getInspectSpiritTech,
} from '../services/inspect-player.js';

// ref: 任务卡 3168 行：路径参数 Zod 校验
const InspectParamsSchema = z.object({
  playerId: z.string().min(1).max(64),
});

export const inspectPlayerRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const authOnly = requireAuth(ctx);

  app.get('/inspect/:playerId/overview', { preHandler: authOnly }, async (request) => {
    const { playerId } = parseInput(InspectParamsSchema, request.params);
    const repos = createRepositories(ctx.db.db);
    const data = await getInspectOverview(ctx.db.db, repos, ctx.tables, playerId);
    return InspectOverviewResponseSchema.parse(data);
  });

  app.get('/inspect/:playerId/generals', { preHandler: authOnly }, async (request) => {
    const { playerId } = parseInput(InspectParamsSchema, request.params);
    const repos = createRepositories(ctx.db.db);
    const data = await getInspectGenerals(ctx.db.db, repos, ctx.tables, playerId);
    return InspectGeneralsResponseSchema.parse(data);
  });

  app.get('/inspect/:playerId/spirit-tech', { preHandler: authOnly }, async (request) => {
    const { playerId } = parseInput(InspectParamsSchema, request.params);
    const repos = createRepositories(ctx.db.db);
    const data = await getInspectSpiritTech(ctx.db.db, repos, ctx.tables, playerId);
    return InspectSpiritTechResponseSchema.parse(data);
  });

  app.get('/inspect/:playerId/honor', { preHandler: authOnly }, async (request) => {
    const { playerId } = parseInput(InspectParamsSchema, request.params);
    const repos = createRepositories(ctx.db.db);
    const data = await getInspectHonor(ctx.db.db, repos, ctx.tables, playerId);
    return InspectHonorResponseSchema.parse(data);
  });
};
