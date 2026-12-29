/**
 * /api/v1/campaign/* 与 /api/v1/replays/:id — 征战挑战、扫荡、战报回放。
 * 战斗演算完全由 @js/shared 的确定性引擎完成；服务端不信任客户端提交的结果。
 */
import { randomUUID } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import {
  BattleReportSchema,
  CampaignChapterExtrasQuerySchema,
  CampaignChallengeRequestSchema,
  CampaignStagesResponseSchema,
  CampaignSweepRequestSchema,
  CampaignEntityIdParamsSchema,
  ClaimAllCampaignStarAwardsRequestSchema,
  ClaimCampaignStarAwardRequestSchema,
  ReplayParamsSchema,
  RewardListSchema,
  evaluateCampaignConditions,
  simulateBattle,
  type CampaignChapterExtrasResponse,
  type CampaignResultResponse,
  type CampaignStage,
  type CampaignStagesResponse,
  type CampaignStarAwardDefinition,
  type CampaignSweepResponse,
  type ClaimCampaignBountyResponse,
  type ClaimCampaignChestResponse,
  type ClaimCampaignStarAwardResponse,
  type ClaimedCampaignStarAward,
  type ReplayResponse,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import { createRepositories } from '../db/repositories.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { getAuth } from '../lib/auth.js';
import { appError, parseInput, parseStoredJson } from '../lib/errors.js';
import { requireAuthAndUnlock } from '../lib/gameplay-unlock.js';
import {
  awardedStarsWithConditions,
  campaignProgressStars,
  getStageSpecialConditions,
  loadCampaignChapterExtrasResponse,
  loadCampaignStarAwardsResponse,
  persistCampaignConditionResults,
} from '../services/campaign-parity.js';
import { loadPlayerBattleContext } from '../services/battle-context.js';
import { settlePlayerState, utcDateString } from '../services/player-state.js';
import { applyRewards, mergeRewards, multiplyRewards } from '../services/rewards.js';
import { recordQuestEvent } from '../services/quests.js';
import { ensureWave7CooldownSchema } from '../db/wave7-cooldown.schema.js';
import {
  assertWave7CooldownReady,
  loadWave7CooldownConfig,
  recordWave7CooldownOutcome,
} from '../services/wave7-cooldowns.js';

function stageOrder(chapter: number, index: number): number {
  return chapter * 1000 + index;
}

function nextDailyAttempts(progress: { dailyAttempts: number; updatedAt: number }, now: number, delta: number): number {
  const base = utcDateString(progress.updatedAt) === utcDateString(now) ? progress.dailyAttempts : 0;
  return base + delta;
}

function chapterHasClearedStage(
  tables: LoadedTables,
  progressRows: readonly { stageId: string; clearedAt: number | null }[],
  chapter: number,
): boolean {
  const chapterStageIds = new Set(
    tables.stages.filter((stage) => stage.chapter === chapter).map((stage) => stage.id),
  );
  return progressRows.some(
    (progress) => chapterStageIds.has(progress.stageId) && progress.clearedAt !== null,
  );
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

function isUniqueConstraintError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current !== null && typeof current === 'object'; depth += 1) {
    const rec = current as { code?: unknown; message?: unknown; cause?: unknown };
    if (typeof rec.code === 'string') {
      if (rec.code === '23505' || rec.code.startsWith('SQLITE_CONSTRAINT')) return true;
    }
    if (typeof rec.message === 'string' && /UNIQUE constraint failed|duplicate key value/i.test(rec.message)) {
      return true;
    }
    current = rec.cause;
  }
  return false;
}

export const campaignRoutes: FastifyPluginAsync = async (app) => {
  const ctx = app.context;

  // 只读配置投影：无需登录即可读取关卡目录（与战斗结算无关，不涉及玩家数据）。
  app.get('/campaign/stages', async () => buildCampaignStagesResponse(ctx.tables));

  app.post('/campaign/challenge', { preHandler: requireAuthAndUnlock(ctx, 'campaign') }, async (request) => {
    const auth = getAuth(request);
    const body = parseInput(CampaignChallengeRequestSchema, request.body);
    const now = ctx.now();
    await ensureWave7CooldownSchema(ctx.db);
    const cdCfg = await loadWave7CooldownConfig(ctx.tables.dir);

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
      // 解锁/前置校验全部通过后再判冷却，避免失败冷却掩盖 STAGE_LOCKED 等前置错误
      await assertWave7CooldownReady(tx, auth.playerId, 1, cdCfg, now);
      const enemyUnits = buildEnemyUnits(stage.enemies, ctx.tables);
      // seed 只能由权威服务端生成（生产为 crypto 随机 uint32，测试可注入确定性种子源）。
      const seed = ctx.nextSeed();
      const battleReport = simulateBattle({
        mode: 'PVE',
        seed,
        units: [...battleContext.units, ...enemyUnits],
        ...(battleContext.spiritBeast ? { spiritBeasts: { PLAYER: battleContext.spiritBeast } } : {}),
      });
      const won = battleReport.summary.winnerSide === 'PLAYER';
      await recordWave7CooldownOutcome(tx, auth.playerId, 1, { kind: won ? 'WIN' : 'FAIL' }, cdCfg, now);
      const stageConditions = getStageSpecialConditions(ctx.tables, stage.id);
      const conditionEvaluation = evaluateCampaignConditions(stageConditions, {
        report: battleReport,
        mainHeroFormId: player.mainHeroFormId,
        playerUnits: battleContext.units.map((unit) => ({
          id: unit.id,
          templateId: unit.templateId ?? '',
        })),
      });
      const allConditionsMet = conditionEvaluation.allMet;
      const awardedStars = won
        ? awardedStarsWithConditions(battleReport.summary.stars, allConditionsMet)
        : 0;

      // 扣除粮草：从满体力开始消耗时把恢复锚点重置为当前时刻（满体力期间不落库锚点）。
      const startedFromFullStamina = player.stamina >= player.maxStamina;
      await repos.players.update(auth.playerId, {
        stamina: player.stamina - stage.staminaCost,
        ...(startedFromFullStamina ? { lastStaminaAt: now } : {}),
        updatedAt: now,
      });

      const progress = await repos.campaign.findByPlayerAndStage(auth.playerId, stage.id);
      // 首通额外奖励只在该关特殊条件全部达成时发放；条件未达成仍可通关拿常规掉落。
      const firstClearRewardEligible = won && (!progress || progress.firstClearRewardedAt === null);
      const conditionalRewards =
        firstClearRewardEligible && allConditionsMet ? mergeRewards(stage.firstClearRewards) : [];
      const rewards = won
        ? mergeRewards([...stage.clearRewards, ...conditionalRewards])
        : [];
      await persistCampaignConditionResults(
        repos,
        auth.playerId,
        stage.id,
        conditionEvaluation.results,
        now,
      );

      if (!progress) {
        await repos.campaign.create({
          playerId: auth.playerId,
          stageId: stage.id,
          stars: awardedStars,
          clearedAt: won ? now : null,
          firstClearRewardedAt: conditionalRewards.length > 0 ? now : null,
          dailyAttempts: 1,
          clears: won ? 1 : 0,
          updatedAt: now,
        });
      } else {
        await repos.campaign.update(progress.id, {
          stars: won ? Math.max(progress.stars, awardedStars) : progress.stars,
          clearedAt: progress.clearedAt ?? (won ? now : null),
          firstClearRewardedAt:
            progress.firstClearRewardedAt ?? (conditionalRewards.length > 0 ? now : null),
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
      return {
        battleReport,
        replayId,
        rewards,
        awardedStars,
        conditionalRewards,
        conditionResults: conditionEvaluation.results,
        allConditionsMet,
        playerState,
      };
    });

    return response;
  });

  app.post('/campaign/sweep', { preHandler: requireAuthAndUnlock(ctx, 'campaign') }, async (request) => {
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

  app.get('/replays/:id', { preHandler: requireAuthAndUnlock(ctx, 'campaign') }, async (request) => {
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

  app.get(
    '/campaign/star-awards',
    { preHandler: requireAuthAndUnlock(ctx, 'campaign') },
    async (request) => {
      const auth = getAuth(request);
      const repos = createRepositories(ctx.db.db);
      return loadCampaignStarAwardsResponse(repos, ctx.tables, auth.playerId);
    },
  );

  app.post(
    '/campaign/star-awards/claim',
    { preHandler: requireAuthAndUnlock(ctx, 'campaign') },
    async (request) => {
      const auth = getAuth(request);
      const body = parseInput(ClaimCampaignStarAwardRequestSchema, request.body);
      const award = ctx.tables.campaignParity.starAwards.find((item) => item.id === body.awardId);
      if (!award) throw appError('EVENT_NOT_FOUND', '星级奖励档位不存在');
      const now = ctx.now();
      const response: ClaimCampaignStarAwardResponse = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        const existing = await repos.campaignParity.findStarClaim(auth.playerId, award.id);
        if (existing) throw appError('EVENT_ALREADY_CLAIMED', '该星级奖励已领取');
        const progressRows = await repos.campaign.listByPlayer(auth.playerId);
        const totalStars = campaignProgressStars(ctx.tables, progressRows);
        if (totalStars < award.needStars) {
          throw appError('CONFLICT', '累计星级不足，无法领取该档奖励', {
            requiredStars: award.needStars,
            currentStars: totalStars,
          });
        }
        await repos.campaignParity.createStarClaim({
          id: randomUUID(),
          playerId: auth.playerId,
          awardId: award.id,
          claimedAt: now,
        });
        const rewards = await applyRewards(repos, ctx.tables, auth.playerId, [award.reward], now);
        const playerState = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        const starAwards = await loadCampaignStarAwardsResponse(repos, ctx.tables, auth.playerId);
        const awarded: ClaimedCampaignStarAward = {
          awardId: award.id,
          needStars: award.needStars,
          reward: award.reward,
        };
        return { awarded: [awarded], rewards, playerState, starAwards };
      });
      return response;
    },
  );

  app.post(
    '/campaign/star-awards/claim-all',
    { preHandler: requireAuthAndUnlock(ctx, 'campaign') },
    async (request) => {
      const auth = getAuth(request);
      parseInput(ClaimAllCampaignStarAwardsRequestSchema, request.body ?? {});
      const now = ctx.now();
      const response: ClaimCampaignStarAwardResponse = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        const before = await loadCampaignStarAwardsResponse(repos, ctx.tables, auth.playerId);
        const definitions = before.awards
          .filter((award) => award.claimable)
          .map((award) => ctx.tables.campaignParity.starAwards.find((def) => def.id === award.id))
          .filter((def): def is CampaignStarAwardDefinition => def !== undefined);
        if (definitions.length === 0) {
          const playerState = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
          return { awarded: [], rewards: [], playerState, starAwards: before };
        }
        for (const definition of definitions) {
          await repos.campaignParity.createStarClaim({
            id: randomUUID(),
            playerId: auth.playerId,
            awardId: definition.id,
            claimedAt: now,
          });
        }
        const rewards = await applyRewards(
          repos,
          ctx.tables,
          auth.playerId,
          mergeRewards(definitions.map((definition) => definition.reward)),
          now,
        );
        const playerState = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        const starAwards = await loadCampaignStarAwardsResponse(repos, ctx.tables, auth.playerId);
        const awarded: ClaimedCampaignStarAward[] = definitions.map((definition) => ({
          awardId: definition.id,
          needStars: definition.needStars,
          reward: definition.reward,
        }));
        return { awarded, rewards, playerState, starAwards };
      });
      return response;
    },
  );

  app.get(
    '/campaign/chapter-extras',
    { preHandler: requireAuthAndUnlock(ctx, 'campaign') },
    async (request) => {
      const auth = getAuth(request);
      const query = parseInput(CampaignChapterExtrasQuerySchema, request.query);
      const repos = createRepositories(ctx.db.db);
      const extras: CampaignChapterExtrasResponse | null =
        await loadCampaignChapterExtrasResponse(repos, ctx.tables, auth.playerId, query.chapter);
      if (!extras) throw appError('NOT_FOUND', '章节不存在');
      return extras;
    },
  );

  app.post(
    '/campaign/chests/:id/claim',
    { preHandler: requireAuthAndUnlock(ctx, 'campaign') },
    async (request) => {
      const auth = getAuth(request);
      const params = parseInput(CampaignEntityIdParamsSchema, request.params);
      const chest = ctx.tables.campaignParity.chests.find((item) => item.id === params.id);
      if (!chest) throw appError('EVENT_NOT_FOUND', '宝箱不存在');
      const now = ctx.now();
      const response: ClaimCampaignChestResponse = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        const existing = await repos.campaignParity.findChestClaim(auth.playerId, chest.id);
        if (existing) throw appError('EVENT_ALREADY_CLAIMED', '该宝箱已开启');
        const progressRows = await repos.campaign.listByPlayer(auth.playerId);
        if (!chapterHasClearedStage(ctx.tables, progressRows, chest.chapter)) {
          throw appError('CONFLICT', '请先通关本章任意关卡再开启宝箱');
        }
        try {
          await repos.campaignParity.createChestClaim({
            id: randomUUID(),
            playerId: auth.playerId,
            chestId: chest.id,
            claimedAt: now,
          });
        } catch (error) {
          if (isUniqueConstraintError(error)) {
            throw appError('EVENT_ALREADY_CLAIMED', '该宝箱已开启');
          }
          throw error;
        }
        const rewards = await applyRewards(repos, ctx.tables, auth.playerId, chest.rewards, now);
        const playerState = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        const chapterExtras = await loadCampaignChapterExtrasResponse(
          repos,
          ctx.tables,
          auth.playerId,
          chest.chapter,
        );
        if (!chapterExtras) throw appError('NOT_FOUND', '章节不存在');
        return { chestId: chest.id, rewards, playerState, chapterExtras };
      });
      return response;
    },
  );

  app.post(
    '/campaign/bounties/:id/claim',
    { preHandler: requireAuthAndUnlock(ctx, 'campaign') },
    async (request) => {
      const auth = getAuth(request);
      const params = parseInput(CampaignEntityIdParamsSchema, request.params);
      const bounty = ctx.tables.campaignParity.bounties.find((item) => item.id === params.id);
      if (!bounty) throw appError('EVENT_NOT_FOUND', '首杀悬赏不存在');
      const now = ctx.now();
      const response: ClaimCampaignBountyResponse = await ctx.db.withTransaction(async (tx) => {
        const repos = createRepositories(tx);
        await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        const existing = await repos.campaignParity.findBountyClaim(auth.playerId, bounty.id);
        if (existing) throw appError('EVENT_ALREADY_CLAIMED', '该首杀悬赏已领取');
        const progress = await repos.campaign.findByPlayerAndStage(auth.playerId, bounty.stageId);
        if (!progress || progress.clearedAt === null) {
          throw appError('STAGE_NOT_CLEARED', '通关对应关卡后才能领取首杀悬赏');
        }
        try {
          await repos.campaignParity.createBountyClaim({
            id: randomUUID(),
            playerId: auth.playerId,
            bountyId: bounty.id,
            claimedAt: now,
          });
        } catch (error) {
          if (isUniqueConstraintError(error)) {
            throw appError('EVENT_ALREADY_CLAIMED', '该首杀悬赏已领取');
          }
          throw error;
        }
        const rewards = await applyRewards(repos, ctx.tables, auth.playerId, [bounty.reward], now);
        const playerState = await settlePlayerState(repos, ctx.tables, auth.playerId, now);
        const chapterExtras = await loadCampaignChapterExtrasResponse(
          repos,
          ctx.tables,
          auth.playerId,
          bounty.chapter,
        );
        if (!chapterExtras) throw appError('NOT_FOUND', '章节不存在');
        return { bountyId: bounty.id, rewards, playerState, chapterExtras };
      });
      return response;
    },
  );
};
