/**
 * Phase 9 WP9 武将成长与门派 REST 路由。
 *
 * 所有结算在服务端事务内完成，响应只返回权威状态与战斗报告。
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import {
  Wp9FactionExchangeRequestSchema,
  Wp9FactionExchangeResponseSchema,
  Wp9FactionStateResponseSchema,
  Wp9GeneralQuestActionRequestSchema,
  Wp9GeneralQuestActionResponseSchema,
  Wp9GeneralQuestsResponseSchema,
  Wp9HeroSoulActionRequestSchema,
  Wp9MeditationRequestSchema,
  Wp9MeditationResponseSchema,
  Wp9MeditationStateResponseSchema,
  Wp9ReputationStateResponseSchema,
  Wp9SalaryClaimRequestSchema,
  Wp9SalaryClaimResponseSchema,
  Wp9SoulExchangeRequestSchema,
  Wp9SoulGrowRequestSchema,
  Wp9SoulHarvestRequestSchema,
  Wp9SoulMutationResponseSchema,
  Wp9SoulStateResponseSchema,
  Wp9TalentChallengeRequestSchema,
  Wp9TalentChallengeResponseSchema,
  Wp9TalentStateResponseSchema,
  Wp9TrainingRequestSchema,
  Wp9TrainingResponseSchema,
  Wp9TrainingStateResponseSchema,
  Wp9BondStateResponseSchema,
  type Wp9BondStateResponse,
  type Wp9FactionExchangeResponse,
  type Wp9FactionStateResponse,
  type Wp9GeneralQuestActionResponse,
  type Wp9GeneralQuestsResponse,
  type Wp9MeditationResponse,
  type Wp9MeditationStateResponse,
  type Wp9ReputationStateResponse,
  type Wp9SalaryClaimResponse,
  type Wp9SoulMutationResponse,
  type Wp9SoulStateResponse,
  type Wp9TalentChallengeResponse,
  type Wp9TalentStateResponse,
  type Wp9TrainingResponse,
  type Wp9TrainingStateResponse,
} from '@js/shared';
import { ensureWp9Schema } from '../db/wp9-hero-systems.schema.js';
import { createRepositories } from '../db/repositories.js';
import type { AppContext } from '../context.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import {
  challengeTalent,
  claimSalary,
  exchangeSoul,
  getBondState,
  getFactionState,
  getGeneralQuestsState,
  getMeditationState,
  getReputationState,
  getSoulState,
  getTalentState,
  getTrainingState,
  growSoul,
  handleFactionExchange,
  handleGeneralQuestAction,
  handleHeroSoulAction,
  handleMeditationAction,
  handleTrainingAction,
  harvestSoul,
} from '../services/hero-systems.js';
import { loadWp9Tables } from '../services/wp9-modifier-loader.js';
import { settlePlayerState } from '../services/player-state.js';

const HeroParamsSchema = z.object({ id: z.string().min(1) });

async function resolveSoulHeroId(
  repos: ReturnType<typeof createRepositories>,
  playerId: string,
  heroId: string | undefined,
): Promise<string> {
  if (heroId) return heroId;
  const heroes = await repos.heroes.listByPlayer(playerId);
  const target = heroes.find((hero) => hero.isMainHero) ?? heroes[0];
  if (!target) throw appError('PREREQUISITE_NOT_MET', '当前没有可接收将魂的武将');
  return target.id;
}

async function settleAfter(
  repos: ReturnType<typeof createRepositories>,
  ctx: AppContext,
  playerId: string,
  now: number,
) {
  return settlePlayerState(repos, ctx.tables, playerId, now);
}

export const heroesGrowthRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  await ensureWp9Schema(ctx.db);
  const data = await loadWp9Tables(ctx.tables.dir);
  const auth = requireAuth(ctx);

  app.get(
    '/heroes/:id/bond',
    { preHandler: auth },
    async (request): Promise<Wp9BondStateResponse> => {
      const { id } = parseInput(HeroParamsSchema, request.params);
      const { playerId } = getAuth(request);
      const result = await ctx.db.withTransaction(async (tx) =>
        getBondState(createRepositories(tx), data, playerId, id),
      );
      return Wp9BondStateResponseSchema.parse(result);
    },
  );

  app.post(
    '/heroes/:id/bond',
    { preHandler: auth },
    async (request): Promise<Wp9BondStateResponse> => {
      const { id } = parseInput(HeroParamsSchema, request.params);
      parseInput(z.object({}).strict(), request.body ?? {});
      const { playerId } = getAuth(request);
      const result = await ctx.db.withTransaction(async (tx) =>
        getBondState(createRepositories(tx), data, playerId, id),
      );
      return Wp9BondStateResponseSchema.parse(result);
    },
  );

  app.get(
    '/heroes/:id/talent',
    { preHandler: auth },
    async (request): Promise<Wp9TalentStateResponse> => {
      const { id } = parseInput(HeroParamsSchema, request.params);
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) =>
        getTalentState(
          createRepositories(tx),
          ctx.tables,
          data,
          playerId,
          id,
          now,
        ),
      );
      return Wp9TalentStateResponseSchema.parse(result);
    },
  );

  app.post(
    '/heroes/:id/talent',
    { preHandler: auth },
    async (request): Promise<Wp9TalentChallengeResponse> => {
      const { id } = parseInput(HeroParamsSchema, request.params);
      parseInput(Wp9TalentChallengeRequestSchema, request.body ?? {});
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const outcome = await challengeTalent(
          repos,
          ctx.tables,
          data,
          playerId,
          id,
          ctx.nextSeed,
          now,
        );
        await settleAfter(repos, ctx, playerId, now);
        return outcome;
      });
      return Wp9TalentChallengeResponseSchema.parse(result);
    },
  );

  app.get(
    '/heroes/:id/soul',
    { preHandler: auth },
    async (request): Promise<Wp9SoulStateResponse> => {
      const { id } = parseInput(HeroParamsSchema, request.params);
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) =>
        getSoulState(createRepositories(tx), data, playerId, id, now),
      );
      return Wp9SoulStateResponseSchema.parse(result);
    },
  );

  app.post(
    '/heroes/:id/soul',
    { preHandler: auth },
    async (request): Promise<Wp9SoulMutationResponse> => {
      const { id } = parseInput(HeroParamsSchema, request.params);
      const body = parseInput(Wp9HeroSoulActionRequestSchema, request.body);
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const outcome = await handleHeroSoulAction(
          repos,
          data,
          playerId,
          id,
          body,
          ctx.nextSeed,
          now,
        );
        await settleAfter(repos, ctx, playerId, now);
        return outcome;
      });
      return Wp9SoulMutationResponseSchema.parse(result);
    },
  );

  app.get(
    '/heroes/:id/training',
    { preHandler: auth },
    async (request): Promise<Wp9TrainingStateResponse> => {
      const { id } = parseInput(HeroParamsSchema, request.params);
      const { playerId } = getAuth(request);
      const result = await ctx.db.withTransaction(async (tx) =>
        getTrainingState(createRepositories(tx), data, playerId, id),
      );
      return Wp9TrainingStateResponseSchema.parse(result);
    },
  );

  app.post(
    '/heroes/:id/training',
    { preHandler: auth },
    async (request): Promise<Wp9TrainingResponse> => {
      const { id } = parseInput(HeroParamsSchema, request.params);
      const body = parseInput(Wp9TrainingRequestSchema, request.body);
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const outcome = await handleTrainingAction(
          repos,
          data,
          playerId,
          id,
          body,
          now,
        );
        await settleAfter(repos, ctx, playerId, now);
        return outcome;
      });
      return Wp9TrainingResponseSchema.parse(result);
    },
  );

  app.post(
    '/soul/grow',
    { preHandler: auth },
    async (request): Promise<Wp9SoulMutationResponse> => {
      const body = parseInput(Wp9SoulGrowRequestSchema, request.body);
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const heroId = await resolveSoulHeroId(repos, playerId, body.heroId);
        const outcome = await growSoul(
          repos,
          data,
          playerId,
          heroId,
          body,
          ctx.nextSeed,
          now,
        );
        await settleAfter(repos, ctx, playerId, now);
        return outcome;
      });
      return Wp9SoulMutationResponseSchema.parse(result);
    },
  );

  app.post(
    '/soul/harvest',
    { preHandler: auth },
    async (request): Promise<Wp9SoulMutationResponse> => {
      const body = parseInput(Wp9SoulHarvestRequestSchema, request.body ?? {});
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const heroId = await resolveSoulHeroId(repos, playerId, body.heroId);
        const outcome = await harvestSoul(
          repos,
          data,
          playerId,
          heroId,
          body,
          ctx.nextSeed,
          now,
        );
        await settleAfter(repos, ctx, playerId, now);
        return outcome;
      });
      return Wp9SoulMutationResponseSchema.parse(result);
    },
  );

  app.post(
    '/soul/exchange',
    { preHandler: auth },
    async (request): Promise<Wp9SoulMutationResponse> => {
      const body = parseInput(Wp9SoulExchangeRequestSchema, request.body);
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const heroId = await resolveSoulHeroId(repos, playerId, body.heroId);
        const outcome = await exchangeSoul(repos, data, playerId, heroId, body, now);
        await settleAfter(repos, ctx, playerId, now);
        return outcome;
      });
      return Wp9SoulMutationResponseSchema.parse(result);
    },
  );

  app.get(
    '/factions',
    { preHandler: auth },
    async (request): Promise<Wp9FactionStateResponse> => {
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) =>
        getFactionState(createRepositories(tx), data, playerId, now),
      );
      return Wp9FactionStateResponseSchema.parse(result);
    },
  );

  app.get(
    '/factions/exchange',
    { preHandler: auth },
    async (request): Promise<Wp9FactionStateResponse> => {
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) =>
        getFactionState(createRepositories(tx), data, playerId, now),
      );
      return Wp9FactionStateResponseSchema.parse(result);
    },
  );

  app.post(
    '/factions/exchange',
    { preHandler: auth },
    async (request): Promise<Wp9FactionExchangeResponse> => {
      const body = parseInput(Wp9FactionExchangeRequestSchema, request.body);
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const outcome = await handleFactionExchange(
          repos,
          ctx.tables,
          data,
          playerId,
          body,
          now,
        );
        const playerState = await settleAfter(repos, ctx, playerId, now);
        return { ...outcome, playerState };
      });
      return Wp9FactionExchangeResponseSchema.parse(result);
    },
  );

  app.get(
    '/reputation/salary',
    { preHandler: auth },
    async (request): Promise<Wp9ReputationStateResponse> => {
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) =>
        getReputationState(createRepositories(tx), data, playerId, now),
      );
      return Wp9ReputationStateResponseSchema.parse(result);
    },
  );

  app.post(
    '/reputation/salary',
    { preHandler: auth },
    async (request): Promise<Wp9SalaryClaimResponse> => {
      parseInput(Wp9SalaryClaimRequestSchema, request.body ?? {});
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const outcome = await claimSalary(repos, ctx.tables, data, playerId, now);
        const playerState = await settleAfter(repos, ctx, playerId, now);
        return { ...outcome, playerState };
      });
      return Wp9SalaryClaimResponseSchema.parse(result);
    },
  );

  app.get(
    '/meditation',
    { preHandler: auth },
    async (request): Promise<Wp9MeditationStateResponse> => {
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) =>
        getMeditationState(createRepositories(tx), data, playerId, now),
      );
      return Wp9MeditationStateResponseSchema.parse(result);
    },
  );

  app.post(
    '/meditation',
    { preHandler: auth },
    async (request): Promise<Wp9MeditationResponse> => {
      const body = parseInput(Wp9MeditationRequestSchema, request.body ?? {});
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const outcome = await handleMeditationAction(
          repos,
          ctx.tables,
          data,
          playerId,
          body.action ?? 'meditate',
          now,
        );
        const playerState = await settleAfter(repos, ctx, playerId, now);
        return { ...outcome, playerState };
      });
      return Wp9MeditationResponseSchema.parse(result);
    },
  );

  app.get(
    '/general-quests',
    { preHandler: auth },
    async (request): Promise<Wp9GeneralQuestsResponse> => {
      const { playerId } = getAuth(request);
      const result = await ctx.db.withTransaction(async (tx) =>
        getGeneralQuestsState(createRepositories(tx), data, playerId),
      );
      return Wp9GeneralQuestsResponseSchema.parse(result);
    },
  );

  app.post(
    '/general-quests',
    { preHandler: auth },
    async (request): Promise<Wp9GeneralQuestActionResponse> => {
      const body = parseInput(Wp9GeneralQuestActionRequestSchema, request.body);
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const outcome = await handleGeneralQuestAction(
          repos,
          ctx.tables,
          data,
          playerId,
          body,
          ctx.nextSeed,
          now,
        );
        const playerState = await settleAfter(repos, ctx, playerId, now);
        return { ...outcome, playerState };
      });
      return Wp9GeneralQuestActionResponseSchema.parse(result);
    },
  );
};
