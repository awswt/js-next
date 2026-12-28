/**
 * Phase 9 WP9 武将成长与门派 REST 路由。
 *
 * 所有结算在服务端事务内完成，响应只返回权威状态与战斗报告。
 */
import type { FastifyPluginAsync } from 'fastify';
import { recordQuestEvent } from '../services/quests.js';
import { z } from 'zod';
import {
  Wp9FactionExchangeRequestSchema,
  Wp9FactionExchangeResponseSchema,
  Wp9FactionStateResponseSchema,
  Wp9GeneralQuestActionRequestSchema,
  Wp9GeneralQuestActionResponseSchema,
  Wp9GeneralQuestsResponseSchema,
  Wp9PremiumChainActivateRequestSchema,
  Wp9PremiumNewsClaimRequestSchema,
  Wp9PurpleFreeGenClaimRequestSchema,
  Wp9QuestSupportActionResultSchema,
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
  type Wp9QuestSupportActionResult,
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
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  activatePremiumChain,
  challengeTalent,
  claimSalary,
  claimPremiumNews,
  claimPurpleFreeGen,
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
import { consumeTrainingTalismanGate, loadWave6cPatrolConfig } from '../services/wp12-content.js';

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
  // Ch.75：WP9 武将深度养成（羁绊/天赋/将魂/修炼/门派/打坐）路由级等级硬锁。
  const auth = requireAuthAndUnlock(ctx, 'wp9-hero-depth');
  // 四橙将任务链（/general-quests）面向全阶段玩家开放，只做登录鉴权，不叠 WP9 等级锁。
  const questAuth = requireAuth(ctx);

  app.get(
    '/heroes/:id/bond',
    { preHandler: auth },
    async (request): Promise<Wp9BondStateResponse> => {
      const { id } = parseInput(HeroParamsSchema, request.params);
      const { playerId } = getAuth(request);
      const result = await getBondState(createRepositories(ctx.db.db), data, playerId, id);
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
      const result = await getBondState(createRepositories(ctx.db.db), data, playerId, id);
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
      const result = await getTalentState(
        createRepositories(ctx.db.db),
        ctx.tables,
        data,
        playerId,
        id,
        now,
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
      const result = await getSoulState(createRepositories(ctx.db.db), data, playerId, id, now);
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
      const result = await getTrainingState(createRepositories(ctx.db.db), data, playerId, id);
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
        // Wave 6C T6C-2：练功房训练入口消耗特训符（每日前 N 次 0 消耗，之后每次消耗 perTrainingCost 张；
        // 不足即 INSUFFICIENT_RESOURCES 回滚整个事务）。配置缺失 fail-closed。
        if (body.action === 'train') {
          const patrolConfig = await loadWave6cPatrolConfig(ctx.tables.dir);
          if (!patrolConfig) {
            throw appError('INTERNAL_ERROR', '未找到 Wave 6C 巡查配置 wave6c-patrol.json');
          }
          await consumeTrainingTalismanGate(
            tx,
            repos,
            playerId,
            body.times ?? 1,
            patrolConfig,
            now,
            ctx.db.dialect,
          );
        }
        const outcome = await handleTrainingAction(
          repos,
          data,
          playerId,
          id,
          body,
          now,
        );
        if (body.action !== 'buy-slot') {
          await recordQuestEvent(repos, ctx.tables, playerId, {
            conditionTypes: [45, 67],
            now,
          });
        }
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
        await recordQuestEvent(repos, ctx.tables, playerId, { activityId: 21, now });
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
        await recordQuestEvent(repos, ctx.tables, playerId, {
          activityId: 5,
          conditionType: 50,
          now,
        });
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
        await recordQuestEvent(repos, ctx.tables, playerId, { conditionType: 51, now });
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
      const result = await getFactionState(createRepositories(ctx.db.db), data, playerId, now);
      return Wp9FactionStateResponseSchema.parse(result);
    },
  );

  app.get(
    '/factions/exchange',
    { preHandler: auth },
    async (request): Promise<Wp9FactionStateResponse> => {
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await getFactionState(createRepositories(ctx.db.db), data, playerId, now);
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
      const result = await getReputationState(createRepositories(ctx.db.db), data, playerId, now);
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
        await recordQuestEvent(repos, ctx.tables, playerId, {
          activityId: 2,
          conditionType: 43,
          now,
        });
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
      const result = await getMeditationState(createRepositories(ctx.db.db), data, playerId, now);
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
    { preHandler: questAuth },
    async (request): Promise<Wp9GeneralQuestsResponse> => {
      const { playerId } = getAuth(request);
      const result = await getGeneralQuestsState(
        createRepositories(ctx.db.db),
        data,
        playerId,
        ctx.tables,
      );
      return Wp9GeneralQuestsResponseSchema.parse(result);
    },
  );

  app.post(
    '/general-quests',
    { preHandler: questAuth },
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

  app.post(
    '/general-quests/premium-news/claim',
    { preHandler: questAuth },
    async (request): Promise<Wp9QuestSupportActionResult> => {
      const body = parseInput(Wp9PremiumNewsClaimRequestSchema, request.body);
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const outcome = await claimPremiumNews(
          repos,
          ctx.tables,
          data,
          playerId,
          body.newsId,
          now,
        );
        const playerState = await settleAfter(repos, ctx, playerId, now);
        return { ...outcome, playerState };
      });
      return Wp9QuestSupportActionResultSchema.parse(result);
    },
  );

  app.post(
    '/general-quests/premium-chain/activate',
    { preHandler: questAuth },
    async (request): Promise<Wp9QuestSupportActionResult> => {
      const body = parseInput(Wp9PremiumChainActivateRequestSchema, request.body);
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const outcome = await activatePremiumChain(
          repos,
          ctx.tables,
          data,
          playerId,
          body.generalTemplateId,
          now,
        );
        const playerState = await settleAfter(repos, ctx, playerId, now);
        return { ...outcome, playerState };
      });
      return Wp9QuestSupportActionResultSchema.parse(result);
    },
  );

  app.post(
    '/general-quests/purple-free-gen/claim',
    { preHandler: questAuth },
    async (request): Promise<Wp9QuestSupportActionResult> => {
      const body = parseInput(Wp9PurpleFreeGenClaimRequestSchema, request.body);
      const { playerId } = getAuth(request);
      const now = ctx.now();
      const result = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        const outcome = await claimPurpleFreeGen(
          repos,
          ctx.tables,
          data,
          playerId,
          body.generalTemplateId,
          now,
        );
        const playerState = await settleAfter(repos, ctx, playerId, now);
        return { ...outcome, playerState };
      });
      return Wp9QuestSupportActionResultSchema.parse(result);
    },
  );
};
