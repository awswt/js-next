/**
 * Phase 9 WP8: progression state + authoritative action routes.
 */
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  Wp8BookCopyClaimRequestSchema,
  Wp8DivineExchangeRequestSchema,
  Wp8DivineFinishQuestRequestSchema,
  Wp8DivineStarRequestSchema,
  Wp8DivineTrainRequestSchema,
  Wp8EmptyRequestSchema,
  Wp8GeneralBookAcquireRequestSchema,
  Wp8GeneralBookDeployRequestSchema,
  Wp8GeneralInjectRequestSchema,
  Wp8GeneralStarChallengeRequestSchema,
  Wp8GeneralStarReviveRequestSchema,
  Wp8GeneralStarSelectRequestSchema,
  Wp8GeneralUpgradeRequestSchema,
  Wp8ShengjieBuyRequestSchema,
  Wp8ShengjieDrawRequestSchema,
  Wp8ShengjieDisassembleRequestSchema,
  Wp8ShengjieExchangeRequestSchema,
  Wp8ShengjieResolveRequestSchema,
  Wp8ShengjieUpgradeRequestSchema,
} from '@js/shared';
import type { DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { ensureWave6aGrowthSchema } from '../db/wave6a-growth.schema.js';
import { getAuth } from '../lib/auth.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import { parseInput } from '../lib/errors.js';
import {
  acquireGeneralBook,
  buyShengjieCard,
  buildWp8ActionResponse,
  challengeGeneralStar,
  claimBookCopy,
  deployGeneralBook,
  disassembleShengjieCard,
  drawShengjieCard,
  exchangeDivineGeneral,
  exchangeShengjieCard,
  finishDivineGeneralQuest,
  freeBookCopy,
  getWp8GeneralBook,
  getWp8GeneralUpgradePage,
  getWp8ProgressionState,
  goldBookCopy,
  injectGeneralUpgradeExp,
  refreshGeneralStarPool,
  resolveShengjieCard,
  reviveGeneralStarChallenge,
  selectGeneralStarGeneral,
  starDivineGeneralNode,
  trainDivineGeneral,
  upgradeGeneralRecord,
  upgradeShengjieCard,
} from '../services/wp8-progression.js';

const GeneralRecordQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  generalId: z.string().trim().min(1).max(80).optional(),
});

export const p7Wp8ProgressionRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  await ensureWave6aGrowthSchema(ctx.db);
  // Ch.75：WP8 将星录/兵书/圣阶/神将星盘 路由级等级硬锁。
  const authGuard = requireAuthAndUnlock(ctx, 'wp8-progression');

  async function mutate(
    request: FastifyRequest,
    action: string,
    fn: (repos: Repositories, tx: DbExecutor, playerId: string, now: number) => Promise<Record<string, unknown>>,
  ) {
    const auth = getAuth(request);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const result = await fn(repos, tx, auth.playerId, now);
      const state = await getWp8ProgressionState(repos, ctx.tables, auth.playerId, now, tx);
      return buildWp8ActionResponse(action, result, state);
    });
  }

  app.get('/p7/progression/state', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    return getWp8ProgressionState(
      createRepositories(ctx.db.db),
      ctx.tables,
      auth.playerId,
      now,
      ctx.db.db,
    );
  });

  app.get('/p7/general-book', { preHandler: authGuard }, async (request) => {
    const auth = getAuth(request);
    return getWp8GeneralBook(createRepositories(ctx.db.db), ctx.tables, auth.playerId);
  });

  app.get('/p7/general-star-record', { preHandler: authGuard }, async (request) => {
    const query = parseInput(GeneralRecordQuerySchema, request.query ?? {});
    return getWp8GeneralUpgradePage(ctx.tables, {
      page: query.page,
      pageSize: query.pageSize,
      generalId: query.generalId ?? null,
    });
  });

  app.post('/p7/general-book/acquire', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8GeneralBookAcquireRequestSchema, request.body ?? {});
    const seeds = Array.from({ length: 2 }, () => ctx.nextSeed());
    return mutate(request, 'general-book/acquire', (repos, _tx, playerId, now) =>
      acquireGeneralBook(repos, ctx.tables, playerId, body.bookId, now, seeds),
    );
  });

  app.post('/p7/general-book/deploy', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8GeneralBookDeployRequestSchema, request.body ?? {});
    return mutate(request, 'general-book/deploy', (repos, _tx, playerId, now) =>
      deployGeneralBook(repos, ctx.tables, playerId, body.bookId, body.slot, now),
    );
  });

  app.post('/p7/shengjie/draw', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8ShengjieDrawRequestSchema, request.body ?? {});
    const seed = ctx.nextSeed();
    return mutate(request, 'shengjie/draw', (repos, tx, playerId, now) =>
      drawShengjieCard(repos, ctx.tables, playerId, now, seed, body.mode ?? 'free', body.bagId, tx),
    );
  });

  app.post('/p7/shengjie/disassemble', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8ShengjieDisassembleRequestSchema, request.body ?? {});
    return mutate(request, 'shengjie/disassemble', (repos, _tx, playerId, now) =>
      disassembleShengjieCard(repos, ctx.tables, playerId, body, now),
    );
  });

  app.post('/p7/shengjie/buy', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8ShengjieBuyRequestSchema, request.body ?? {});
    return mutate(request, 'shengjie/buy', (repos, _tx, playerId, now) =>
      buyShengjieCard(repos, ctx.tables, playerId, body, now),
    );
  });

  app.post('/p7/shengjie/upgrade', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8ShengjieUpgradeRequestSchema, request.body ?? {});
    return mutate(request, 'shengjie/upgrade', (repos, _tx, playerId, now) =>
      upgradeShengjieCard(repos, ctx.tables, playerId, body, now),
    );
  });

  app.post('/p7/shengjie/resolve', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8ShengjieResolveRequestSchema, request.body ?? {});
    return mutate(request, 'shengjie/resolve', (repos, _tx, playerId, now) =>
      resolveShengjieCard(repos, ctx.tables, playerId, body.cardId, body.steps ?? 1, now),
    );
  });

  app.post('/p7/shengjie/exchange', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8ShengjieExchangeRequestSchema, request.body ?? {});
    return mutate(request, 'shengjie/exchange', (repos, _tx, playerId, now) =>
      exchangeShengjieCard(repos, ctx.tables, playerId, body.cardId, now),
    );
  });

  app.post('/p7/general-star/refresh', { preHandler: authGuard }, async (request) => {
    parseInput(Wp8EmptyRequestSchema, request.body ?? {});
    const seed = ctx.nextSeed();
    return mutate(request, 'general-star/refresh', (repos, _tx, playerId, now) =>
      refreshGeneralStarPool(repos, ctx.tables, playerId, now, seed),
    );
  });

  app.post('/p7/general-star/select', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8GeneralStarSelectRequestSchema, request.body ?? {});
    return mutate(request, 'general-star/select', (repos, _tx, playerId, now) =>
      selectGeneralStarGeneral(repos, ctx.tables, playerId, body, now),
    );
  });

  app.post('/p7/general-star/challenge', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8GeneralStarChallengeRequestSchema, request.body ?? {});
    const seeds = Array.from({ length: 12 }, () => ctx.nextSeed());
    return mutate(request, 'general-star/challenge', (repos, _tx, playerId, now) =>
      challengeGeneralStar(repos, ctx.tables, playerId, now, seeds, body.poolId),
    );
  });

  app.post('/p7/general-star/revive', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8GeneralStarReviveRequestSchema, request.body ?? {});
    const seeds = Array.from({ length: 10 }, () => ctx.nextSeed());
    return mutate(request, 'general-star/revive', (repos, _tx, playerId, now) =>
      reviveGeneralStarChallenge(repos, ctx.tables, playerId, now, seeds, body),
    );
  });

  app.post('/p7/divine-general/train', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8DivineTrainRequestSchema, request.body ?? {});
    return mutate(request, 'divine-general/train', (repos, _tx, playerId, now) =>
      trainDivineGeneral(repos, ctx.tables, playerId, now, body.count ?? 1),
    );
  });

  app.post('/p7/divine-general/star', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8DivineStarRequestSchema, request.body ?? {});
    return mutate(request, 'divine-general/star', (repos, _tx, playerId, now) =>
      starDivineGeneralNode(repos, ctx.tables, playerId, body.nodeId, now),
    );
  });

  app.post('/p7/divine-general/exchange', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8DivineExchangeRequestSchema, request.body ?? {});
    const seed = body.tierId !== undefined && body.kind === 'skill' ? ctx.nextSeed() : 1;
    return mutate(request, 'divine-general/exchange', (repos, _tx, playerId, now) =>
      exchangeDivineGeneral(repos, ctx.tables, playerId, now, body.kind, body.amount ?? 1, body.tierId, seed),
    );
  });

  app.post('/p7/divine-general/finish-quest', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8DivineFinishQuestRequestSchema, request.body ?? {});
    const seeds = Array.from({ length: 2 }, () => ctx.nextSeed());
    return mutate(request, 'divine-general/finish-quest', (repos, _tx, playerId, now) =>
      finishDivineGeneralQuest(repos, ctx.tables, playerId, body.questId, now, seeds),
    );
  });

  app.post('/p7/book-copy/free', { preHandler: authGuard }, async (request) => {
    parseInput(Wp8EmptyRequestSchema, request.body ?? {});
    return mutate(request, 'book-copy/free', (repos, _tx, playerId, now) =>
      freeBookCopy(repos, ctx.tables, playerId, now),
    );
  });

  app.post('/p7/book-copy/gold', { preHandler: authGuard }, async (request) => {
    parseInput(Wp8EmptyRequestSchema, request.body ?? {});
    return mutate(request, 'book-copy/gold', (repos, _tx, playerId, now) =>
      goldBookCopy(repos, ctx.tables, playerId, now),
    );
  });

  app.post('/p7/book-copy/claim', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8BookCopyClaimRequestSchema, request.body ?? {});
    const seed = ctx.nextSeed();
    return mutate(request, 'book-copy/claim', (repos, _tx, playerId, now) =>
      claimBookCopy(repos, ctx.tables, playerId, now, seed, body.jobId),
    );
  });

  app.post('/p7/general-star-record/inject', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8GeneralInjectRequestSchema, request.body ?? {});
    return mutate(request, 'general-star-record/inject', (repos, _tx, playerId, now) =>
      injectGeneralUpgradeExp(repos, ctx.tables, playerId, body.generalId, body.exp, now),
    );
  });

  app.post('/p7/general-star-record/upgrade', { preHandler: authGuard }, async (request) => {
    const body = parseInput(Wp8GeneralUpgradeRequestSchema, request.body ?? {});
    return mutate(request, 'general-star-record/upgrade', (repos, _tx, playerId, now) =>
      upgradeGeneralRecord(repos, ctx.tables, playerId, body.generalId, now),
    );
  });
};
