/**
 * 阵型路由（Phase 9.5 WP4）：
 * - PUT  /api/v1/formation                 保存九宫格并可选切换阵型（校验解锁）
 * - GET  /api/v1/formation/options         8 阵 + 解锁状态 + 新手固定阵只读投影 + 洛书预留
 * - GET  /api/v1/formation/sets            多套阵容预设
 * - PUT  /api/v1/formation/sets            新增/更新阵容预设
 * - POST /api/v1/formation/sets/:id/activate  原子激活阵容预设
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  FormationSetParamsSchema,
  FormationSetSaveRequestSchema,
  FormationUpdateRequestSchema,
  type FormationOptionsResponse,
  type FormationSetActivateResponse,
  type FormationSetSaveResponse,
  type FormationSetsResponse,
  type FormationUpdateResponse,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  activateFormationSet,
  getFormationOptions,
  listFormationSets,
  saveFormationSet,
  updateFormation,
} from '../services/formations.js';

export const heroRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;

  app.put('/formation', { preHandler: requireAuth(ctx) }, async (request): Promise<FormationUpdateResponse> => {
    const auth = getAuth(request);
    const body = parseInput(FormationUpdateRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return updateFormation(repos, ctx.tables, auth.playerId, body, now);
    });
  });

  app.get('/formation/options', { preHandler: requireAuth(ctx) }, async (request): Promise<FormationOptionsResponse> => {
    const auth = getAuth(request);
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getFormationOptions(repos, ctx.tables, auth.playerId);
    });
  });

  app.get('/formation/sets', { preHandler: requireAuth(ctx) }, async (request): Promise<FormationSetsResponse> => {
    const auth = getAuth(request);
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return listFormationSets(repos, auth.playerId);
    });
  });

  app.put('/formation/sets', { preHandler: requireAuth(ctx) }, async (request): Promise<FormationSetSaveResponse> => {
    const auth = getAuth(request);
    const body = parseInput(FormationSetSaveRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return saveFormationSet(repos, ctx.tables, auth.playerId, body, now);
    });
  });

  app.post(
    '/formation/sets/:id/activate',
    { preHandler: requireAuth(ctx) },
    async (request): Promise<FormationSetActivateResponse> => {
      const auth = getAuth(request);
      const params = parseInput(FormationSetParamsSchema, request.params);
      const now = ctx.now();
      return ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        return activateFormationSet(repos, ctx.tables, auth.playerId, params.id, now);
      });
    },
  );
};
