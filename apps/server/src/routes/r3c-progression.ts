/**
 * R3-C Ch.25 REST 路由：科技树状态视图与研究（消耗铜钱/灵气 + 兵书残卷，前置校验由权威服务完成）。
 *
 * 所有写操作均在 ctx.db.withTransaction 内交由权威服务执行，失败整事务回滚。
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  R3cTechResearchRequestSchema,
  R3cTechResearchResponseSchema,
  R3cTechStateResponseSchema,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { getAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import { getR3cTechState, researchR3cTechNode } from '../services/r3c-tech-tree.js';

const TechStateQuerySchema = z.object({
  branch: z.coerce.number().int().positive().optional(),
});

export const r3cProgressionRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const techGuard = requireAuthAndUnlock(ctx, 'wp10-equipment-tech');

  app.get('/r3c/tech-tree/state', { preHandler: techGuard }, async (request) => {
    const auth = getAuth(request);
    const query = parseInput(TechStateQuerySchema, request.query ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return R3cTechStateResponseSchema.parse(
        await getR3cTechState(repos, ctx.tables, auth.playerId, now, { branch: query.branch ?? null }),
      );
    });
  });

  app.post('/r3c/tech-tree/research', { preHandler: techGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(R3cTechResearchRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return R3cTechResearchResponseSchema.parse(
        await researchR3cTechNode(repos, ctx.tables, auth.playerId, body, now),
      );
    });
  });
};
