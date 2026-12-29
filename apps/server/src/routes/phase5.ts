/**
 * Phase 5 REST 路由：养成、神将榜、福利、聊天历史、秘宝迷宫。
 * （原 /equipment*、/inventory/sell(EQUIPMENT) 旧 4 槽装备路由已于 Wave R3 下线，装备统一归口 WP10 炼器阁 /wp10/*、/equipment/forge 等；/inventory* 仅保留道具栏。）
 * （原押镖劫镖路由已于 Wave R3 下线，统一归口 WP14A 镖局 /convoy/*。）
 * （原 /fairies* 旧仙子路由已于 Wave R3 下线，灵兽统一归口 WP3 /spirits/*。）
 * 所有结算在事务内调用权威服务完成，前端只提交意图。
 */
import type { FastifyPluginAsync } from 'fastify';
import {
  AchievementClaimRequestSchema,
  ArenaChallengeRequestSchema,
  ArenaClaimRequestSchema,
  ArenaDefenseRequestSchema,
  HeroActionParamsSchema,
  HeroAscendRequestSchema,
  HeroLevelUpRequestSchema,
  InventorySortRequestSchema,
  MazeMoveRequestSchema,
  RecruitRequestSchema,
  SellRequestSchema,
  StarSpiritActivateRequestSchema,
  TechResearchParamsSchema,
  type CatalogResponse,
  type MazeMoveResponse,
  type MazeStateResponse,
} from '@js/shared';
import { createRepositories } from '../db/repositories.js';
import { ensureWave7ReportCardSchema } from '../db/wave7-report-card.schema.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { parseInput } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  activateStarSpirit,
  ascendHero,
  getCodex,
  getInventoryView,
  levelUpHero,
  recruitHeroes,
  researchTech,
  sellFromInventory,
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
  getChatHistory,
  getMazeView,
  getWelfare,
  moveMaze,
} from '../services/social.js';
import { sendPlayerMail } from '../services/mail.js';
import { ensureWave7CooldownSchema } from '../db/wave7-cooldown.schema.js';
import {
  assertWave7CooldownReady,
  loadWave7CooldownConfig,
  recordWave7CooldownOutcome,
} from '../services/wave7-cooldowns.js';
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

  /* ------------------------------ 背包（道具栏） ---------------------------- */
  const inventoryGuard = requireAuthAndUnlock(ctx, 'equipment');
  app.get('/inventory', { preHandler: inventoryGuard }, async (request) => {
    const auth = getAuth(request);
    const query = parseInput(InventorySortRequestSchema, request.query ?? {}) as { by?: 'QUALITY' | 'CATEGORY' | 'QUANTITY' };
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getInventoryView(repos, ctx.tables, auth.playerId, query.by ?? 'QUALITY', now);
    });
  });

  app.post('/inventory/sort', { preHandler: inventoryGuard }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(InventorySortRequestSchema, request.body ?? {}) as { by?: 'QUALITY' | 'CATEGORY' | 'QUANTITY' };
    const now = ctx.now();
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return getInventoryView(repos, ctx.tables, auth.playerId, body.by ?? 'QUALITY', now);
    });
  });

  app.post('/inventory/sell', { preHandler: inventoryGuard }, async (request) => {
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
    await ensureWave7CooldownSchema(ctx.db);
    const cdCfg = await loadWave7CooldownConfig(ctx.tables.dir);
    return ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      // 冷却 assert 移入 challengeArena 的玩家行锁之后执行，防止 failCount 阈值边界并发绕过
      const result = await challengeArena(repos, ctx.tables, auth.playerId, body.defenderKind, body.defenderId, now, seed, {
        onPlayersLocked: async () => {
          await assertWave7CooldownReady(tx, auth.playerId, 3, cdCfg, now);
        },
      });
      await recordWave7CooldownOutcome(tx, auth.playerId, 3, { kind: result.won ? 'WIN' : 'FAIL' }, cdCfg, now);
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
    // ref: PHASE-7-TASK-LIST §四 T7-C1 6. 聊天历史读取战报卡片关联表前先幂等 ensure 建表，避免新库/测试库 500
    await ensureWave7ReportCardSchema(ctx.db);
    const repos = createRepositories(ctx.db.db);
    return getChatHistory(repos, ctx.tables, ctx.db.db);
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

};
