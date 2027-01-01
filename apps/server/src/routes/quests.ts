/**
 * WP5 routes: quests, activity, newbie quests and honor titles.
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  ActivityChestParamsSchema,
  ActivityClaimParamsSchema,
  ActivityQuestClaimParamsSchema,
  type ActivityQuestClaimResponse,
  type ActivityQuestsView,
  NewbieQuestClaimRequestSchema,
  QuestIdParamsSchema,
  TitleIdParamsSchema,
  type ActivityClaimResponse,
  type ActivityResponse,
  type NewbieQuestClaimResponse,
  type NewbieQuestsResponse,
  type QuestClaimResponse,
  type QuestsResponse,
  type TitleClaimResponse,
  type TitlesResponse,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { getAuth } from '../lib/auth.js';
import { appError, parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  claimActivityChest,
  claimActivityQuestTemplate,
  claimActivityReward,
  getActivityQuestsView,
  claimNewbieQuest,
  claimQuest,
  claimTitle,
  donateQuest,
  equipTitle,
  getActivity,
  getNewbieQuests,
  getQuests,
  getTitles,
  type QuestDonateResponse,
} from '../services/quests.js';

export const questsRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuthAndUnlock(ctx, 'quests');

  app.get('/quests', { preHandler: guard }, async (request): Promise<QuestsResponse> => {
    const auth = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return getQuests(repos, ctx.tables, auth.playerId, ctx.now());
  });

  app.post('/quests/activity-chest/:rankId/claim', { preHandler: guard }, async (request): Promise<ActivityClaimResponse> => {
    const auth = getAuth(request);
    const params = parseInput(ActivityChestParamsSchema, request.params);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimActivityChest(repos, ctx.tables, auth.playerId, params.rankId, now);
    });
  });

  app.post('/quests/:id/claim', { preHandler: guard }, async (request): Promise<QuestClaimResponse> => {
    const auth = getAuth(request);
    const params = parseInput(QuestIdParamsSchema, request.params);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimQuest(repos, ctx.tables, auth.playerId, params.id, now);
    });
  });

  // M0-04 (TD-SRV-057): 师门/国家捐献任务显式捐献入口（ct=2/5/6/7，事务内校验并扣减资源后计入进度）
  app.post('/quests/:id/donate', { preHandler: guard }, async (request): Promise<QuestDonateResponse> => {
    const auth = getAuth(request);
    const params = parseInput(QuestIdParamsSchema, request.params);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return donateQuest(repos, ctx.tables, auth.playerId, params.id, now);
    });
  });

  app.get('/activity', { preHandler: guard }, async (request): Promise<ActivityResponse> => {
    const auth = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return getActivity(repos, ctx.tables, auth.playerId, ctx.now());
  });

  app.get('/activity/quest-templates', { preHandler: guard }, async (request): Promise<ActivityQuestsView> => {
    const auth = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return getActivityQuestsView(repos, ctx.tables, auth.playerId, ctx.now());
  });

  app.post('/activity/quest-templates/:id/claim', { preHandler: guard }, async (request): Promise<ActivityQuestClaimResponse> => {
    const auth = getAuth(request);
    const params = parseInput(ActivityQuestClaimParamsSchema, request.params);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimActivityQuestTemplate(repos, ctx.tables, auth.playerId, params.id, now);
    });
  });

  app.post('/activity/rewards/:id/claim', { preHandler: guard }, async (request): Promise<ActivityClaimResponse> => {
    const auth = getAuth(request);
    const params = parseInput(ActivityClaimParamsSchema, request.params);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimActivityReward(repos, ctx.tables, auth.playerId, params.id, now);
    });
  });

  app.post('/activity/chests/:rankId/claim', { preHandler: guard }, async (request): Promise<ActivityClaimResponse> => {
    const auth = getAuth(request);
    const params = parseInput(ActivityChestParamsSchema, request.params);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimActivityChest(repos, ctx.tables, auth.playerId, params.rankId, now);
    });
  });

  app.get('/newbie-quests', { preHandler: guard }, async (request): Promise<NewbieQuestsResponse> => {
    const auth = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return getNewbieQuests(repos, ctx.tables, auth.playerId, ctx.now());
  });

  app.post('/newbie-quests', { preHandler: guard }, async (request): Promise<NewbieQuestClaimResponse> => {
    const auth = getAuth(request);
    const body = parseInput(NewbieQuestClaimRequestSchema, request.body ?? {});
    if (body.questId === undefined) {
      throw appError('VALIDATION_ERROR', '缺少 questId');
    }
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimNewbieQuest(repos, ctx.tables, auth.playerId, String(body.questId), now);
    });
  });

  app.post('/newbie-quests/:id/claim', { preHandler: guard }, async (request): Promise<NewbieQuestClaimResponse> => {
    const auth = getAuth(request);
    const params = parseInput(QuestIdParamsSchema, request.params);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimNewbieQuest(repos, ctx.tables, auth.playerId, params.id, now);
    });
  });

  app.get('/titles', { preHandler: guard }, async (request): Promise<TitlesResponse> => {
    const auth = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return getTitles(repos, ctx.tables, auth.playerId, ctx.now());
  });

  app.post('/titles/:id/claim', { preHandler: guard }, async (request): Promise<TitleClaimResponse> => {
    const auth = getAuth(request);
    const params = parseInput(TitleIdParamsSchema, request.params);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimTitle(repos, ctx.tables, auth.playerId, params.id, now);
    });
  });

  app.post('/titles/:id/equip', { preHandler: guard }, async (request): Promise<TitlesResponse> => {
    const auth = getAuth(request);
    const params = parseInput(TitleIdParamsSchema, request.params);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return equipTitle(repos, ctx.tables, auth.playerId, params.id, now);
    });
  });
};
