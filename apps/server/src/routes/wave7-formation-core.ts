/**
 * 阶段 7 · T7-B1 · 06 洛书阵核拼图路由（权威出处：PHASE-7-TASK-LIST.md §三 第 2546–2556 行）。
 * 7 端点均要求登录且主公等级达到 formation 解锁门槛。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  FormationCoreDecomposeRequestSchema,
  FormationCoreForgeRequestSchema,
  FormationCoreLimitBreakRequestSchema,
  FormationCorePlaceRequestSchema,
  FormationCoreRemoveRequestSchema,
  FormationCoreUpgradeRequestSchema,
} from '@js/shared';
import { getAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { requireAuthAndMinLevel } from '../lib/gameplay-unlock.js';
import { ensureWave7FormationCoreSchema } from '../db/wave7-formation-core.schema.js';
import { createRepositories } from '../db/repositories.js';
import {
  decomposeFormationCorePiece,
  forgeFormationCorePiece,
  getFormationCoreState,
  limitBreakFormationCore,
  placeFormationCorePiece,
  removeFormationCorePiece,
  upgradeFormationCorePiece,
} from '../services/formation-core.js';

export const wave7FormationCoreRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuthAndMinLevel(ctx, 1, '洛书阵核', 'formation');

  app.get('/formation/core/state', { preHandler: guard }, async (request) => {
    await ensureWave7FormationCoreSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getFormationCoreState({ exec: tx, repos, tables: ctx.tables }, playerId, now);
    });
  });

  app.post('/formation/core/place', { preHandler: guard }, async (request) => {
    await ensureWave7FormationCoreSchema(ctx.db);
    const input = parseInput(FormationCorePlaceRequestSchema, request.body ?? {});
    const playerId = getAuth(request).playerId;
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return placeFormationCorePiece({ exec: tx, repos, tables: ctx.tables }, playerId, input, now);
    });
  });

  app.post('/formation/core/remove', { preHandler: guard }, async (request) => {
    await ensureWave7FormationCoreSchema(ctx.db);
    const input = parseInput(FormationCoreRemoveRequestSchema, request.body ?? {});
    const playerId = getAuth(request).playerId;
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return removeFormationCorePiece({ exec: tx, repos, tables: ctx.tables }, playerId, input, now);
    });
  });

  app.post('/formation/core/upgrade', { preHandler: guard }, async (request) => {
    await ensureWave7FormationCoreSchema(ctx.db);
    const input = parseInput(FormationCoreUpgradeRequestSchema, request.body ?? {});
    const playerId = getAuth(request).playerId;
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return upgradeFormationCorePiece({ exec: tx, repos, tables: ctx.tables }, playerId, input, now);
    });
  });

  app.post('/formation/core/limit-break', { preHandler: guard }, async (request) => {
    await ensureWave7FormationCoreSchema(ctx.db);
    const input = parseInput(FormationCoreLimitBreakRequestSchema, request.body ?? {});
    const playerId = getAuth(request).playerId;
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return limitBreakFormationCore({ exec: tx, repos, tables: ctx.tables }, playerId, input, now);
    });
  });

  app.post('/formation/core/decompose', { preHandler: guard }, async (request) => {
    await ensureWave7FormationCoreSchema(ctx.db);
    const input = parseInput(FormationCoreDecomposeRequestSchema, request.body ?? {});
    const playerId = getAuth(request).playerId;
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return decomposeFormationCorePiece({ exec: tx, repos, tables: ctx.tables }, playerId, input, now);
    });
  });

  app.post('/formation/core/forge', { preHandler: guard }, async (request) => {
    await ensureWave7FormationCoreSchema(ctx.db);
    const input = parseInput(FormationCoreForgeRequestSchema, request.body ?? {});
    const playerId = getAuth(request).playerId;
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return forgeFormationCorePiece({ exec: tx, repos, tables: ctx.tables }, playerId, input, seed, now);
    });
  });
};
