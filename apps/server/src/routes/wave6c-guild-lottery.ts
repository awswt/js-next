/**
 * Wave 6C · T6C-7 同盟抽奖路由（挂载于 /api/v1/guild/lottery/*）。
 *
 * GET  /guild/lottery/state  → 抽奖状态（等级奖池/次数/贡献/近期记录）
 * POST /guild/lottery/draw   → 单抽（缺省）或连抽（times = singleDrawCount | multiDrawCount）
 *
 * 全部业务规则在事务内由 wave6c-guild-lottery 服务完成；本层仅鉴权、Zod 校验与响应封装。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  Wave6cGuildLotteryDrawRequestSchema,
  Wave6cGuildLotteryDrawResponseSchema,
  Wave6cGuildLotteryStateResponseSchema,
  type Wave6cGuildLotteryDrawResponse,
  type Wave6cGuildLotteryStateResponse,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { ensureWave6cGuildCitySchema } from '../db/wave6c-guild-city.schema.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  drawWave6cGuildLottery,
  getWave6cGuildLotteryState,
  loadWave6cGuildLotteryPack,
} from '../services/wave6c-guild-lottery.js';

export const wave6cGuildLotteryRoutes: FastifyPluginAsync = async (app) => {
  const ctx: AppContext = app.context;
  const auth = requireAuth(ctx);

  await ensureWave6cGuildCitySchema(ctx.db);
  const pack = await loadWave6cGuildLotteryPack(ctx.tables.dir);

  app.get(
    '/guild/lottery/state',
    { preHandler: auth },
    async (request): Promise<Wave6cGuildLotteryStateResponse> => {
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await getWave6cGuildLotteryState(ctx, pack, playerId, now);
      return Wave6cGuildLotteryStateResponseSchema.parse(result);
    },
  );

  app.post(
    '/guild/lottery/draw',
    { preHandler: auth },
    async (request): Promise<Wave6cGuildLotteryDrawResponse> => {
      const body = parseInput(Wave6cGuildLotteryDrawRequestSchema, request.body ?? {});
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await drawWave6cGuildLottery(ctx, pack, playerId, body.times, now);
      return Wave6cGuildLotteryDrawResponseSchema.parse(result);
    },
  );
};
