/**
 * Wave 7 · T7-E74 防沉迷路由，挂载于 `/api/v1/anti-addiction/*`：
 * - GET  /anti-addiction/status
 * - POST /anti-addiction/heartbeat
 *
 * ref: PHASE-7-TASK-LIST.md §八 T7-E74 §5 路由（默认关闭零副作用，开启态服务端权威）
 */
import type { FastifyPluginAsync } from 'fastify';
import { AntiAddictionHeartbeatRequestSchema } from '@js/shared';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  getAntiAddictionStatus,
  postAntiAddictionHeartbeat,
} from '../services/wave7-anti-addiction.js';

export const wave7AntiAddictionRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const auth = requireAuth(ctx);

  app.get('/anti-addiction/status', { preHandler: auth }, async (request) => {
    const playerId = getAuth(request).playerId;
    return getAntiAddictionStatus(ctx, playerId);
  });

  app.post('/anti-addiction/heartbeat', { preHandler: auth }, async (request) => {
    const playerId = getAuth(request).playerId;
    parseInput(AntiAddictionHeartbeatRequestSchema, request.body ?? {});
    return postAntiAddictionHeartbeat(ctx, playerId);
  });
};
