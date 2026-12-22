/**
 * Phase 5 REST 路由：养成、神将榜、福利、聊天历史、秘宝迷宫、押镖劫镖。
 * 所有结算在事务内调用权威服务完成，前端只提交意图。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  AchievementClaimRequestSchema,
  AmuletEquipRequestSchema,
  ArenaChallengeRequestSchema,
  ArenaClaimRequestSchema,
  ArenaDefenseRequestSchema,
  AutoEquipRequestSchema,
  EnhanceRequestSchema,
  EquipRequestSchema,
  FairyDeployRequestSchema,
  HeroActionParamsSchema,
  HeroAscendRequestSchema,
  HeroLevelUpRequestSchema,
  InventorySortRequestSchema,
  MazeMoveRequestSchema,
  RecruitRequestSchema,
  ReforgeRequestSchema,
  SellRequestSchema,
  StarSpiritActivateRequestSchema,
  TechResearchParamsSchema,
  UnequipRequestSchema,
  YabiaoClaimRequestSchema,
  YabiaoRaidRequestSchema,
  YabiaoStartRequestSchema,
  type CatalogResponse,
  type EquipmentListResponse,
  type EquipResponse,
  type MazeMoveResponse,
  type MazeStateResponse,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  activateStarSpirit,
  ascendHero,
  autoEquip,
  deployFairy,
  equipAmulet,
  equipItem,
  enhanceEquipment,
  getCodex,
  getInventoryView,
  levelUpHero,
  listFairies,
  listAmulets,
  listEquipmentViews,
  reforgeEquipment,
  recruitHeroes,
  researchTech,
  sellFromInventory,
  unequipItem,
} from '../services/phase5.js';
import {
  challengeArena,
  claimArenaDaily,
  getArenaHistory,
  getArenaRanking,
  saveArenaDefense,
} from '../services/arena.js';
import {
  claimAchievement,
  claimYabiao,
  getChatHistory,
  getMazeView,
  getWelfare,
  getYabiaoView,
  moveMaze,
  raidYabiao,
  startYabiao,
} from '../services/social.js';
import { sendPlayerMail } from '../services/mail.js';
import { recordQuestEvent } from '../services/quests.js';

export const phase5Routes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;

  /* ------------------------------ 静态目录 -------------------------------- */
  app.get('/catalog', async (): Promise<CatalogResponse> => {
    const toRecords = (rows: readonly object[]) => rows as unknown as Record<string, unknown>[];
    return {
      gameConfig: ctx.tables.gameConfig,
      heroes: toRecords(ctx.tables.heroes),
      items: toRecords(ctx.tables.items),
      starSpirits: toRecords(ctx.tables.starSpirits),
      techTree: toRecords(ctx.tables.techTree),
    };
  });

  /* ------------------------------ 聚贤馆 + 武将 --------------------------- */
  app.post('/recruit', { preHandler: requireAuthAndUnlock(ctx, 'recruit') }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(RecruitRequestSchema, request.body);
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const result = await recruitHeroes(repos, ctx.tables, auth.playerId, body.poolId, body.count, now, seed);
      await recordQuestEvent(repos, ctx.tables, auth.playerId, {
        conditionType: 46,
        newbieType: 6,
        delta: body.count,
        now,
      });
      return result;
    });
  });

  app.post('/heroes/:id/level-up', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(HeroActionParamsSchema, request.params);
    const body = parseInput(HeroLevelUpRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return levelUpHero(repos, ctx.tables, auth.playerId, params.id, body.steps ?? 1, now);
    });
  });

  app.post('/heroes/:id/ascend', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(HeroActionParamsSchema, request.params);
    parseInput(HeroAscendRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return ascendHero(repos, ctx.tables, auth.playerId, params.id, now);
    });
  });

  app.get('/codex', { preHandler: requireAuthAndUnlock(ctx, 'roster') }, async (request) => {
    const auth = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return getCodex(repos, ctx.tables, auth.playerId);
  });

  /* ------------------------------ 装备 / 背包 ----------------------------- */
  const equipGuard = requireAuthAndUnlock(ctx, 'equipment');
  app.get('/equipment', { preHandler: equipGuard }, async (request): Promise<EquipmentListResponse> => {
    const auth = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return { instances: await listEquipmentViews(repos, ctx.tables, auth.playerId) };
  });

  app.post('/equipment/equip', { preHandler: equipGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(EquipRequestSchema, request.body);
    const now = ctx.now();
    const result: EquipResponse = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const equipped = await equipItem(repos, ctx.tables, auth.playerId, body.heroId, body.equipmentId, now);
      await recordQuestEvent(repos, ctx.tables, auth.playerId, {
        conditionType: 40,
        newbieType: 2,
        now,
      });
      return equipped;
    });
    return result;
  });

  app.post('/equipment/unequip', { preHandler: equipGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(UnequipRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return unequipItem(repos, ctx.tables, auth.playerId, body, now);
    });
  });

  app.post('/equipment/enhance', { preHandler: equipGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(EnhanceRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const result = await enhanceEquipment(repos, ctx.tables, auth.playerId, body.equipmentId, now);
      await recordQuestEvent(repos, ctx.tables, auth.playerId, {
        conditionType: 41,
        now,
      });
      return result;
    });
  });

  app.post('/equipment/reforge', { preHandler: equipGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(ReforgeRequestSchema, request.body);
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return reforgeEquipment(repos, ctx.tables, auth.playerId, body.equipmentId, body.lockIndices, now, seed);
    });
  });

  app.post('/equipment/auto-equip', { preHandler: equipGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(AutoEquipRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const result = await autoEquip(repos, ctx.tables, auth.playerId, now);
      await recordQuestEvent(repos, ctx.tables, auth.playerId, {
        conditionType: 40,
        newbieType: 2,
        now,
      });
      return result;
    });
  });

  app.get('/inventory', { preHandler: equipGuard }, async (request) => {
    const auth = getAuth(request);
    const query = parseInput(InventorySortRequestSchema, request.query ?? {}) as { by?: 'QUALITY' | 'CATEGORY' | 'QUANTITY' };
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getInventoryView(repos, ctx.tables, auth.playerId, query.by ?? 'QUALITY', now);
    });
  });

  app.post('/inventory/sort', { preHandler: equipGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(InventorySortRequestSchema, request.body ?? {}) as { by?: 'QUALITY' | 'CATEGORY' | 'QUANTITY' };
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getInventoryView(repos, ctx.tables, auth.playerId, body.by ?? 'QUALITY', now);
    });
  });

  app.post('/inventory/sell', { preHandler: equipGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(SellRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return sellFromInventory(repos, ctx.tables, auth.playerId, body, now);
    });
  });

  /* ------------------------------ 护符 / 灵兽 / 星灵 / 科技 ---------------- */
  const growthGuard = requireAuthAndUnlock(ctx, 'growth');
  app.get('/amulets', { preHandler: growthGuard }, async (request) => {
    const auth = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return listAmulets(repos, auth.playerId);
  });

  app.post('/amulets/equip', { preHandler: growthGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(AmuletEquipRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return equipAmulet(repos, ctx.tables, auth.playerId, body.heroId, body.amuletInstanceId, now);
    });
  });

  app.get('/fairies', { preHandler: growthGuard }, async (request) => {
    const auth = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return listFairies(repos, ctx.tables, auth.playerId);
  });

  app.post('/fairies/deploy', { preHandler: growthGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(FairyDeployRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return deployFairy(repos, ctx.tables, auth.playerId, body.fairyId, now);
    });
  });

  app.post('/star-spirits/activate', { preHandler: growthGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(StarSpiritActivateRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return activateStarSpirit(repos, ctx.tables, auth.playerId, body.nodeId, now);
    });
  });

  app.post('/tech/:techId/research', { preHandler: growthGuard }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(TechResearchParamsSchema, request.params);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const result = await researchTech(repos, ctx.tables, auth.playerId, params.techId, now);
      await recordQuestEvent(repos, ctx.tables, auth.playerId, {
        conditionType: 44,
        now,
      });
      return result;
    });
  });

  /* ------------------------------ 神将榜 ---------------------------------- */
  const arenaGuard = requireAuthAndUnlock(ctx, 'arena');
  app.get('/arena/ranking', { preHandler: arenaGuard }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getArenaRanking(repos, ctx.tables, auth.playerId, now);
    });
  });

  app.put('/arena/defense', { preHandler: arenaGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(ArenaDefenseRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return saveArenaDefense(repos, ctx.tables, auth.playerId, body.formation, now);
    });
  });

  app.post('/arena/challenge', { preHandler: arenaGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(ArenaChallengeRequestSchema, request.body);
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const result = await challengeArena(repos, ctx.tables, auth.playerId, body.defenderKind, body.defenderId, now, seed);
      await recordQuestEvent(repos, ctx.tables, auth.playerId, {
        activityId: 9,
        uiButtonId: 21,
        conditionType: 32,
        now,
      });
      return result;
    });
  });

  app.post('/arena/claim', { preHandler: arenaGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(ArenaClaimRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const result = await claimArenaDaily(repos, ctx.tables, auth.playerId, now);
      await recordQuestEvent(repos, ctx.tables, auth.playerId, {
        activityId: 3,
        uiButtonId: 21,
        conditionType: 43,
        now,
      });
      await sendPlayerMail(repos, ctx.tables, {
        playerId: auth.playerId,
        senderType: 'SYSTEM',
        senderName: '神将榜执事',
        category: 'ARENA',
        title: '神将榜每日结算通知',
        body: `第 ${result.rank} 名每日奖励已直接入账，请继续挑战更高名次。`,
        createdAt: now,
        idempotencyKey: `arena-daily:${result.date}`,
      });
      return result;
    });
  });

  app.get('/arena/history', { preHandler: arenaGuard }, async (request) => {
    const auth = getAuth(request);
    const repos = createRepositories(ctx.db.db);
    return getArenaHistory(repos, auth.playerId);
  });

  /* ------------------------------ 福利 / 聊天 ----------------------------- */
  const socialGuard = requireAuthAndUnlock(ctx, 'social');
  app.get('/welfare', { preHandler: socialGuard }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getWelfare(repos, ctx.tables, auth.playerId, now);
    });
  });

  app.post('/welfare/claim', { preHandler: socialGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(AchievementClaimRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimAchievement(repos, ctx.tables, auth.playerId, body.achievementId, now);
    });
  });

  app.get('/chat/history', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    void auth;
    const repos = createRepositories(ctx.db.db);
    return getChatHistory(repos, ctx.tables);
  });

  /* ------------------------------ 秘宝迷宫 -------------------------------- */
  const adventureGuard = requireAuthAndUnlock(ctx, 'adventure');
  app.get('/maze', { preHandler: adventureGuard }, async (request): Promise<MazeStateResponse> => {
    const auth = getAuth(request);
    const now = ctx.now();
    const freshSeed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getMazeView(repos, ctx.tables, auth.playerId, now, freshSeed);
    });
  });

  app.post('/maze/move', { preHandler: adventureGuard }, async (request): Promise<MazeMoveResponse> => {
    const auth = getAuth(request);
    const body = parseInput(MazeMoveRequestSchema, request.body);
    const now = ctx.now();
    const freshSeed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return moveMaze(repos, ctx.tables, auth.playerId, body.x, body.y, now, freshSeed);
    });
  });

  /* ------------------------------ 押镖 / 劫镖 ----------------------------- */
  app.get('/yabiao', { preHandler: adventureGuard }, async (request) => {
    const auth = getAuth(request);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getYabiaoView(repos, ctx.tables, auth.playerId, now);
    });
  });

  app.post('/yabiao/start', { preHandler: adventureGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(YabiaoStartRequestSchema, request.body);
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return startYabiao(repos, ctx.tables, auth.playerId, body.qualityId, now);
    });
  });

  app.post('/yabiao/claim', { preHandler: adventureGuard }, async (request) => {
    const auth = getAuth(request);
    parseInput(YabiaoClaimRequestSchema, request.body ?? {});
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return claimYabiao(repos, ctx.tables, auth.playerId, now);
    });
  });

  app.post('/yabiao/raid', { preHandler: adventureGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(YabiaoRaidRequestSchema, request.body);
    const now = ctx.now();
    const seed = ctx.nextSeed();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return raidYabiao(repos, ctx.tables, auth.playerId, body.targetPlayerId, now, seed);
    });
  });

};
