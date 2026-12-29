/**
 * Wave 6C · T6C-6 同盟许愿树路由（挂载于 /api/v1/guild/tree/*）。
 *
 * GET  /guild/tree/state
 * POST /guild/tree/water
 * POST /guild/tree/invite
 * POST /guild/tree/join
 * POST /guild/tree/summon
 * POST /guild/tree/notice
 *
 * 全部业务规则在事务内由 wave6c-guild-tree 服务完成；本层仅鉴权、Zod 校验与响应封装。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  Wave6cGuildTreeInviteRequestSchema,
  Wave6cGuildTreeInviteResponseSchema,
  Wave6cGuildTreeJoinResponseSchema,
  Wave6cGuildTreeNoticeRequestSchema,
  Wave6cGuildTreeNoticeResponseSchema,
  Wave6cGuildTreeStateResponseSchema,
  Wave6cGuildTreeSummonResponseSchema,
  Wave6cGuildTreeWaterResponseSchema,
  type Wave6cGuildTreeInviteResponse,
  type Wave6cGuildTreeJoinResponse,
  type Wave6cGuildTreeNoticeResponse,
  type Wave6cGuildTreeStateResponse,
  type Wave6cGuildTreeSummonResponse,
  type Wave6cGuildTreeWaterResponse,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  getWave6cGuildTreeState,
  inviteWave6cGuildTree,
  joinWave6cGuildTree,
  loadWave6cGuildTreePack,
  postWave6cGuildTreeNotice,
  summonWave6cGuildTree,
  waterWave6cGuildTree,
} from '../services/wave6c-guild-tree.js';

export const wave6cGuildTreeRoutes: FastifyPluginAsync = async (app) => {
  const ctx: AppContext = app.context;
  const auth = requireAuth(ctx);

  await ensureWave6cGuildCitySchema(ctx.db);
  const pack = await loadWave6cGuildTreePack(ctx.tables.dir);

  app.get(
    '/guild/tree/state',
    { preHandler: auth },
    async (request): Promise<Wave6cGuildTreeStateResponse> => {
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await getWave6cGuildTreeState(ctx, pack, playerId, now);
      return Wave6cGuildTreeStateResponseSchema.parse(result);
    },
  );

  app.post(
    '/guild/tree/water',
    { preHandler: auth },
    async (request): Promise<Wave6cGuildTreeWaterResponse> => {
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await waterWave6cGuildTree(ctx, pack, playerId, now);
      return Wave6cGuildTreeWaterResponseSchema.parse(result);
    },
  );

  app.post(
    '/guild/tree/invite',
    { preHandler: auth },
    async (request): Promise<Wave6cGuildTreeInviteResponse> => {
      const body = parseInput(Wave6cGuildTreeInviteRequestSchema, request.body ?? {});
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await inviteWave6cGuildTree(ctx, pack, playerId, body.playerId, now);
      return Wave6cGuildTreeInviteResponseSchema.parse(result);
    },
  );

  app.post(
    '/guild/tree/join',
    { preHandler: auth },
    async (request): Promise<Wave6cGuildTreeJoinResponse> => {
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await joinWave6cGuildTree(ctx, pack, playerId, now);
      return Wave6cGuildTreeJoinResponseSchema.parse(result);
    },
  );

  app.post(
    '/guild/tree/summon',
    { preHandler: auth },
    async (request): Promise<Wave6cGuildTreeSummonResponse> => {
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await summonWave6cGuildTree(ctx, pack, playerId, now);
      return Wave6cGuildTreeSummonResponseSchema.parse(result);
    },
  );

  app.post(
    '/guild/tree/notice',
    { preHandler: auth },
    async (request): Promise<Wave6cGuildTreeNoticeResponse> => {
      const body = parseInput(Wave6cGuildTreeNoticeRequestSchema, request.body ?? {});
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await postWave6cGuildTreeNotice(ctx, pack, playerId, body.message, now);
      return Wave6cGuildTreeNoticeResponseSchema.parse(result);
    },
  );
};
