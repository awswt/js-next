/**
 * Wave 6A · T6A-2 修为兑换路由（挂载于 /api/v1/practice-exchange/*）。
 *
 * 只做登录鉴权（requireAuth），不叠加额外解锁门禁；所有扣费、发奖、暴击与计数在单事务内完成。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  PracticeExchangeActionRequestSchema,
  PracticeExchangeActionResponseSchema,
  PracticeExchangeStateResponseSchema,
  type PracticeExchangeActionResponse,
  type PracticeExchangeKind,
  type PracticeExchangeStateResponse,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { ensureWave6aGrowthSchema } from '../db/wave6a-growth.schema.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import {
  getPracticeExchangeStateInTx,
  loadPracticeExchangePack,
  practiceExchangeInTx,
} from '../services/practice-exchange.js';

export const wave6aPracticeExchangeRoutes: FastifyPluginAsync = async (app) => {
  const ctx: AppContext = app.context;
  const auth = requireAuth(ctx);

  await ensureWave6aGrowthSchema(ctx.db);
  const pack = await loadPracticeExchangePack(ctx.tables.dir);

  app.get(
    '/practice-exchange/state',
    { preHandler: auth },
    async (request): Promise<PracticeExchangeStateResponse> => {
      await ensureWave6aGrowthSchema(ctx.db);
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        return getPracticeExchangeStateInTx(tx, playerId, pack, now);
      });
      return PracticeExchangeStateResponseSchema.parse(result);
    },
  );

  const registerExchange = (pathSuffix: string, kind: PracticeExchangeKind): void => {
    app.post(
      `/practice-exchange/${pathSuffix}`,
      { preHandler: auth },
      async (request): Promise<PracticeExchangeActionResponse> => {
        parseInput(PracticeExchangeActionRequestSchema, request.body ?? {});
        await ensureWave6aGrowthSchema(ctx.db);
        const { playerId } = getAuth(request);
        const now = ctx.now();
        const seed = ctx.nextSeed();
        const result = await ctx.db.withTransaction(async (tx) => {
          return practiceExchangeInTx(tx, ctx.tables, pack, {
            kind,
            playerId,
            now,
            seed,
          });
        });
        return PracticeExchangeActionResponseSchema.parse(result);
      },
    );
  };

  registerExchange('exp', 'exp');
  registerExchange('gold', 'gold');
  registerExchange('copper', 'copper');
};
