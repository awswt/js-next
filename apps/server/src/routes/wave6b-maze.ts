/**
 * Wave 6B · T6B-7 大富翁试炼迷宫 / 限时试炼迷宫路由。
 * 挂载后对外路径（app.ts 统一前缀 `/api/v1`）：
 *   GET  /api/v1/maze/list
 *   GET  /api/v1/maze/:idtrial
 *   POST /api/v1/maze/:idtrial/action
 */
import type { FastifyPluginAsync } from 'fastify';
import { TrialMazeActionRequestSchema } from '@js/shared';
import { ensureWave6bMazeSchema } from '../db/wave6b-maze.schema.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import {
  applyTrialMazeAction,
  enterTrialMaze,
  getTrialMazeList,
} from '../services/trial-maze.js';

function parseTrialId(params: unknown): number {
  const raw = (params as { idtrial?: string } | null)?.idtrial ?? '';
  if (!/^\d{1,4}$/.test(raw)) {
    throw appError('NOT_FOUND', `迷宫 ${raw} 不存在`);
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    throw appError('NOT_FOUND', `迷宫 ${raw} 不存在`);
  }
  return value;
}

export const wave6bMazeRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuth(ctx);

  app.get('/maze/list', { preHandler: guard }, async (request) => {
    await ensureWave6bMazeSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    return getTrialMazeList({ db: ctx.db, tables: ctx.tables }, playerId, ctx.now());
  });

  app.get('/maze/:idtrial', { preHandler: guard }, async (request) => {
    await ensureWave6bMazeSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const trialId = parseTrialId(request.params);
    return enterTrialMaze({ db: ctx.db, tables: ctx.tables }, playerId, trialId, ctx.now(), () => ctx.nextSeed());
  });

  app.post('/maze/:idtrial/action', { preHandler: guard }, async (request) => {
    await ensureWave6bMazeSchema(ctx.db);
    const playerId = getAuth(request).playerId;
    const trialId = parseTrialId(request.params);
    const input = parseInput(TrialMazeActionRequestSchema, request.body ?? {});
    return applyTrialMazeAction(
      { db: ctx.db, tables: ctx.tables },
      playerId,
      trialId,
      input,
      ctx.now(),
      () => ctx.nextSeed(),
      { idempotencyKey: input.idempotencyKey },
    );
  });
};
