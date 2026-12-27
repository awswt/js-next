/**
 * Phase 9.5 WP3 — 灵兽系统 REST 路由（/api/v1/spirits/*）。
 *
 * 所有接口要求已认证且满足玩法解锁（growth Lv.4）；写操作全部在事务内执行，
 * 战斗 / 随机过程使用服务端权威 seed（ctx.nextSeed）。
 */
import type { FastifyPluginAsync } from 'fastify';
import { recordQuestEvent } from '../services/quests.js';
import {
  SpiritAscendChallengeRequestSchema,
  SpiritDeployRequestSchema,
  SpiritEnergyUpgradeRequestSchema,
  SpiritEquipSkillsRequestSchema,
  SpiritFruitOfferRequestSchema,
  SpiritFruitTransformRequestSchema,
  SpiritSkillBuyRequestSchema,
  SpiritSkillUpgradeRequestSchema,
  SpiritTrainRequestSchema,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { getAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import { settlePlayerState } from '../services/player-state.js';
import {
  buySpiritSkill,
  challengeSpiritAscend,
  claimSpiritAscendSalary,
  deploySpiritBeast,
  equipSpiritSkills,
  getSpiritStateResponse,
  offerSpiritFruit,
  trainSpirit,
  transformSpiritFruit,
  upgradeSpiritEnergy,
  upgradeSpiritSkill,
} from '../services/spirits.js';

export const spiritRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;
  const guard = requireAuthAndUnlock(ctx, 'growth');

  app.get('/spirits/state', { preHandler: guard }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return getSpiritStateResponse(repos, ctx.tables, auth.playerId, now);
    });
  });

  app.post('/spirits/deploy', { preHandler: guard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SpiritDeployRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return deploySpiritBeast(repos, ctx.tables, auth.playerId, body.beastId, now);
    });
  });

  app.post('/spirits/train', { preHandler: guard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SpiritTrainRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      const outcome = await trainSpirit(repos, ctx.tables, auth.playerId, body, now, seed);
      await recordQuestEvent(repos, ctx.tables, auth.playerId, { activityId: 6, now });
      return outcome;
    });
  });

  app.post('/spirits/skills/equip', { preHandler: guard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SpiritEquipSkillsRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return equipSpiritSkills(repos, ctx.tables, auth.playerId, body.slots, now);
    });
  });

  app.post('/spirits/energy/upgrade', { preHandler: guard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SpiritEnergyUpgradeRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return upgradeSpiritEnergy(repos, ctx.tables, auth.playerId, body.slot, now);
    });
  });

  app.post('/spirits/fruit/offer', { preHandler: guard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SpiritFruitOfferRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return offerSpiritFruit(repos, ctx.tables, auth.playerId, body, now, seed);
    });
  });

  app.post('/spirits/fruit/transform', { preHandler: guard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SpiritFruitTransformRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return transformSpiritFruit(repos, ctx.tables, auth.playerId, body, now);
    });
  });

  app.post('/spirits/skills/buy', { preHandler: guard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SpiritSkillBuyRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return buySpiritSkill(repos, ctx.tables, auth.playerId, body.skillId, now);
    });
  });

  app.post('/spirits/skills/upgrade', { preHandler: guard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SpiritSkillUpgradeRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return upgradeSpiritSkill(repos, ctx.tables, auth.playerId, body.skillId, now, seed);
    });
  });

  app.post('/spirits/ascend/challenge', { preHandler: guard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SpiritAscendChallengeRequestSchema, request.body ?? {});
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return challengeSpiritAscend(repos, ctx.tables, auth.playerId, body.stage, now, seed);
    });
  });

  app.post('/spirits/ascend/salary', { preHandler: guard }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return claimSpiritAscendSalary(repos, ctx.tables, auth.playerId, now);
    });
  });
};
