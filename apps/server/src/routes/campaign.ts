/**
 * /api/v1/campaign/* 与 /api/v1/replays/:id — 征战挑战、扫荡、战报回放。
 * 战斗演算完全由 @js/shared 的确定性引擎完成；服务端不信任客户端提交的结果。
 */
import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import {
  BattleReportSchema,
  CampaignChallengeRequestSchema,
  CampaignStagesResponseSchema,
  CampaignSweepRequestSchema,
  ReplayParamsSchema,
  RewardListSchema,
  simulateBattle,
  type CampaignResultResponse,
  type CampaignStage,
  type CampaignStagesResponse,
  type CampaignSweepResponse,
  type ReplayResponse,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import { createRepositories } from '../db/repositories.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { getAuth, requireAuth } from '../lib/auth.js';
import { appError, parseInput, parseStoredJson } from '../lib/errors.js';
import { loadPlayerBattleContext } from '../services/battle-context.js';
import { settlePlayerState, utcDateString } from '../services/player-state.js';
import { applyRewards, mergeRewards, multiplyRewards } from '../services/rewards.js';
import { recordQuestEvent } from '../services/quests.js';

function stageOrder(chapter: number, index: number): number {
  return chapter * 1000 + index;
}

function nextDailyAttempts(progress: { dailyAttempts: number; updatedAt: number }, now: number, delta: number): number {
  const base = utcDateString(progress.updatedAt) === utcDateString(now) ? progress.dailyAttempts : 0;
  return base + delta;
}

/**
 * 把关卡配置表投影为只读的征战目录：敌方名称/阵营/头像映射均来自 heroes 表，
 * 前端不硬编码任何关卡或敌将数据。
 */
export function buildCampaignStagesResponse(tables: LoadedTables): CampaignStagesResponse {
  const sorted = [...tables.stages].sort((a, b) => a.chapter - b.chapter || a.index - b.index);
  const stages: CampaignStage[] = sorted.map((stage) => ({
    stageId: stage.id,
    chapter: stage.chapter,
    chapterName: stage.chapterName,
    index: stage.index,
    name: stage.name,
    difficulty: stage.difficulty,
    recommendedPower: stage.recommendedPower,
    staminaCost: stage.staminaCost,
    description: stage.description,
    unlockAfter: stage.unlockAfter ?? null,
    enemies: stage.enemies
      .slice()
      .sort((a, b) => a.slot - b.slot)
      .map((enemy) => {
        const hero = tables.heroesById.get(enemy.heroId);
        return {
          heroId: enemy.heroId,
          name: hero?.name ?? enemy.heroId,
          title: hero?.title ?? '守关敌将',
          faction: hero?.faction ?? 'QUN',
          heroClass: hero?.heroClass ?? 'WARRIOR',
          quality: hero?.quality ?? 'GOLD',
          level: enemy.level,
          star: enemy.star,
          slot: enemy.slot,
        };
      }),
    firstClearRewards: stage.firstClearRewards,
    normalRewards: stage.clearRewards,
  }));

  const chapterMap = new Map<number, { chapter: number; chapterName: string; stages: CampaignStage[] }>();
  for (const stage of stages) {
    let chapter = chapterMap.get(stage.chapter);
    if (!chapter) {
      chapter = { chapter: stage.chapter, chapterName: stage.chapterName, stages: [] };
      chapterMap.set(stage.chapter, chapter);
    }
    chapter.stages.push(stage);
  }

  const source = tables.dir.split(/[\\/]/).filter(Boolean).pop() ?? 'unknown';
  return CampaignStagesResponseSchema.parse({
    source,
    chapters: [...chapterMap.values()],
    stages,
  });
}

export const campaignRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;

  // 只读配置投影：无需登录即可读取关卡目录（与战斗结算无关，不涉及玩家数据）。
  app.get('/campaign/stages', async () => buildCampaignStagesResponse(ctx.tables));

  app.post('/campaign/challenge', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(CampaignChallengeRequestSchema, request.body);
    const now = ctx.now();

    const response: CampaignResultResponse = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      const player = await repos.players.findByIdForUpdate(auth.playerId);
      if (!player) throw appError('NOT_FOUND', '玩家不存在');

      const stage = ctx.tables.stagesById.get(body.stageId);
      if (!stage) throw appError('NOT_FOUND', '关卡不存在');

      if (stage.unlockAfter) {
        const previous = await repos.campaign.findByPlayerAndStage(auth.playerId, stage.unlockAfter);
        if (!previous || previous.clearedAt === null) {
          throw appError('STAGE_LOCKED', '请先通关前置关卡', { unlockAfter: stage.unlockAfter });
        }
      }

      if (player.stamina < stage.staminaCost) {
        throw appError('STAMINA_INSUFFICIENT', '粮草不足，无法挑战', {
          required: stage.staminaCost,
          current: player.stamina,
        });
      }

      const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(auth.playerId));
      const battleContext = await loadPlayerBattleContext(repos, ctx.tables, auth.playerId, techSpirit);
      if (battleContext.units.length === 0) {
        throw appError('FORMATION_INVALID', '请先布阵再挑战关卡');
      }
      const enemyUnits = buildEnemyUnits(stage.enemies, ctx.tables);
      // seed 只能由权威服务端生成（生产为 crypto 随机 uint32，测试可注入确定性种子源）。
      const seed = ctx.nextSeed();
      const battleReport = simulateBattle({
        mode: 'PVE',
        seed,
        units: [...battleContext.units, ...enemyUnits],
      });
      const won = battleReport.summary.winnerSide === 'PLAYER';

      // 扣除粮草：从满体力开始消耗时把恢复锚点重置为当前时刻（满体力期间不落库锚点）。
      const startedFromFullStamina = player.stamina >= player.maxStamina;
      await repos.players.update(auth.playerId, {
        stamina: player.stamina - stage.staminaCost,
        ...(startedFromFullStamina ? { lastStaminaAt: now } : {}),
        updatedAt: now,
      });

      const progress = await repos.campaign.findByPlayerAndStage(auth.playerId, stage.id);
      const firstClear = won && (!progress || progress.clearedAt === null);
      const rewards = won
        ? mergeRewards([
            ...(firstClear ? stage.firstClearRewards : []),
            ...stage.clearRewards,
          ])
        : [];

      if (!progress) {
        await repos.campaign.create({
          playerId: auth.playerId,
          stageId: stage.id,
          stars: won ? battleReport.summary.stars : 0,
          clearedAt: won ? now : null,
          dailyAttempts: 1,
          clears: won ? 1 : 0,
          updatedAt: now,
        });
      } else {
        await repos.campaign.update(progress.id, {
          stars: won ? Math.max(progress.stars, battleReport.summary.stars) : progress.stars,
          clearedAt: progress.clearedAt ?? (won ? now : null),
          dailyAttempts: nextDailyAttempts(progress, now, 1),
          clears: progress.clears + (won ? 1 : 0),
          updatedAt: now,
        });
      }

      if (won) {
        await applyRewards(repos, ctx.tables, auth.playerId, rewards, now);
        await recordQuestEvent(repos, ctx.tables, auth.playerId, {
          conditionType: 3,
          newbieType: 8,
          now,
        });
        await recordQuestEvent(repos, ctx.tables, auth.playerId, {
          conditionType: 27,
          now,
        });
        const currentMainStage = player.mainStageId ? ctx.tables.stagesById.get(player.mainStageId) : undefined;
        const shouldAdvanceMainStage =
          !currentMainStage ||
          stageOrder(stage.chapter, stage.index) > stageOrder(currentMainStage.chapter, currentMainStage.index);
        if (shouldAdvanceMainStage) {
          await repos.players.update(auth.playerId, { mainStageId: stage.id, updatedAt: now });
        }
      }

      const replayId = randomUUID();
      await repos.replays.create({
        id: replayId,
        playerId: auth.playerId,
        opponentId: stage.id,
        mode: 'PVE',
        stageId: stage.id,
        seed,
        won,
        reportJson: JSON.stringify(battleReport),
        rewardsJson: JSON.stringify(rewards),
        createdAt: now,
      });

      const playerState = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return { battleReport, replayId, rewards, playerState };
    });

    return response;
  });

  app.post('/campaign/sweep', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(CampaignSweepRequestSchema, request.body);
    const now = ctx.now();
    const count = body.count ?? 1;

    const response: CampaignSweepResponse = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      const player = await repos.players.findByIdForUpdate(auth.playerId);
      if (!player) throw appError('NOT_FOUND', '玩家不存在');
      const stage = ctx.tables.stagesById.get(body.stageId);
      if (!stage) throw appError('NOT_FOUND', '关卡不存在');

      const progress = await repos.campaign.findByPlayerAndStage(auth.playerId, stage.id);
      if (!progress || progress.clearedAt === null) {
        throw appError('STAGE_NOT_CLEARED', '通关该关卡后才能扫荡');
      }
      if (progress.stars < 3) {
        throw appError('STAGE_NOT_CLEARED', '三星通关该关卡后才能扫荡', {
          requiredStars: 3,
          currentStars: progress.stars,
        });
      }
      const staminaCost = stage.staminaCost * count;
      if (player.stamina < staminaCost) {
        throw appError('STAMINA_INSUFFICIENT', '粮草不足，无法扫荡', {
          required: staminaCost,
          current: player.stamina,
        });
      }

      const startedFromFullStamina = player.stamina >= player.maxStamina;
      await repos.players.update(auth.playerId, {
        stamina: player.stamina - staminaCost,
        ...(startedFromFullStamina ? { lastStaminaAt: now } : {}),
        updatedAt: now,
      });
      const rewards = multiplyRewards(stage.clearRewards, count);
      await applyRewards(repos, ctx.tables, auth.playerId, rewards, now);
      await repos.campaign.update(progress.id, {
        dailyAttempts: nextDailyAttempts(progress, now, count),
        clears: progress.clears + count,
        updatedAt: now,
      });
      await recordQuestEvent(repos, ctx.tables, auth.playerId, {
        conditionType: 3,
        newbieType: 8,
        now,
        delta: 1,
      });
      await recordQuestEvent(repos, ctx.tables, auth.playerId, {
        conditionType: 27,
        now,
        delta: 1,
      });

      const playerState = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
      return { stageId: stage.id, count, rewards, playerState };
    });

    return response;
  });

  app.get('/replays/:id', { preHandler: requireAuth(ctx) }, async (request) => {
    const auth = getAuth(request);
    const params = parseInput(ReplayParamsSchema, request.params);
    const repos = createRepositories(ctx.db.db);
    const replay = await repos.replays.findById(params.id);
    if (!replay || replay.playerId !== auth.playerId) {
      throw appError('REPLAY_NOT_FOUND', '战报不存在');
    }
    const report = parseStoredJson(BattleReportSchema, replay.reportJson, 'battle_replays.report_json');
    const rewards = parseStoredJson(RewardListSchema, replay.rewardsJson, 'battle_replays.rewards_json');
    const response: ReplayResponse = {
      id: replay.id,
      playerId: replay.playerId,
      opponentId: replay.opponentId,
      mode: replay.mode as ReplayResponse['mode'],
      stageId: replay.stageId,
      seed: replay.seed,
      won: replay.won,
      report,
      rewards,
      createdAt: replay.createdAt,
    };
    return response;
  });
};
