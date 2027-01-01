/**
 * 阶段 7 Wave 7D · 59 跨服争霸竞猜服务（T7-D3）。
 * ref: PHASE-7-TASK-LIST.md 行 5270-5418（service 精确规格）
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { AppError, appError } from '../lib/errors.js';
import {
  autoPickCraftBetChoice,
  computeBetPointsForRank,
  CraftBetIdSchema,
  craftBetSeasonKey,
  getCraftBetWindowState,
  resolveCraftBetWindow,
  scoreCraftBetAnswer,
  teamfightSeasonKey,
  validateCraftBetSubmission,
  type CraftBetCandidateView,
  type CraftBetClaimSeasonGiftResponse,
  type CraftBetId,
  type CraftBetMatchReplayResponse,
  type CraftBetMatchSummary,
  type CraftBetRoundView,
  type CraftBetScoreRules,
  type CraftBetStateResponse,
  type CraftBetSubmitResponse,
  type CraftBetTimeRule,
  type CraftBetValidationPool,
  type SpiritsParityData,
} from '@js/shared';
import type { AppContext } from '../context.js';
import type { LoadedTables } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import {
  getWave7CraftBetTables,
  queryCraftBetRaw,
} from '../db/wave7-craft-bet.schema.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { grantOriginalTreasureTriples, type OriginalTreasureTriple } from './wave7-rewards.js';
import { loadWave7Seed } from './wave7-seeds.js';
import { loadSpiritsParity } from './spirits-config.js';
import { simulateCraftBetTournament } from './craft-bet-simulator.js';

export const CraftBetSeedSchema = z.object({
  version: z.literal(1),
  sourceNote: z.string(),
  betDefs: z.array(
    z.object({
      id: z.number().int(),
      betType: z.number().int(),
      choiceNum: z.number().int(),
      openDay: z.number().int().nullable(),
      startHour: z.number().int(),
      endHour: z.number().int(),
      sourceStarttime: z.number().int(),
      sourceEndtime: z.number().int(),
      enabled: z.boolean(),
    }),
  ).length(7),
  enabledBetIds: z
    .array(CraftBetIdSchema)
    .length(5)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'enabledBetIds 不允许重复' }),
  bet4Candidates: z.array(z.object({ choice: z.number().int(), name: z.string().min(1) })).length(8),
  bet5Candidates: z
    .array(z.object({ choice: z.number().int(), name: z.string().min(1), heroTemplateId: z.string().min(1) }))
    .length(8),
  bet6Candidates: z.array(z.object({ choice: z.number().int(), name: z.string().min(1) })).length(8),
  bet8ScoreOptions: z.array(z.tuple([z.number().int(), z.number().int()])).length(6),
  betBonusRows: z
    .array(
      z.object({
        rank: z.number().int().min(1).max(15),
        treasureType: z.number().int(),
        param0: z.number().int(),
        param1: z.number().int(),
      }),
    )
    .length(30),
  betPointParams: z
    .array(z.object({ rank: z.number().int().min(1).max(15), top: z.number().positive(), adjust: z.number().nonnegative() }))
    .length(15),
  craftSupportBonusRows: z
    .array(
      z.object({
        id: z.number().int(),
        type: z.number().int(),
        turn: z.number().int(),
        level: z.number().int(),
        bonus: z.number().int().nonnegative(),
        diamond: z.number().int().nonnegative(),
      }),
    )
    .length(45),
  texts: z.object({
    q1_1: z.string(),
    q1_2: z.string(),
    extraRule: z.string(),
    q4_1: z.string(),
    q4_2: z.string(),
    q5_1: z.string(),
    q5_2: z.string(),
    q6_1: z.string(),
    q6_2: z.string(),
    q8_1: z.string(),
    ruleFull: z.string(),
    maxSelectFour: z.string(),
    roundScoreFmt: z.string(),
    canClaim: z.string(),
    /** 任务书 texts 契约字段（赞助成功提示原文），当前响应契约无承载字段，仅种子保留。 */
    supportSuccess: z.string(),
    supportClosed: z.string(),
    supportMoneyWan: z.string(),
  }),
  rules: z.object({
    minPlayerLevel: z.number().int(),
    seasonWeekMode: z.string(),
    topFourContestantCount: z.number().int(),
    maxRoundsPerGame: z.number().int().min(1).max(200),
    scorePerSetItem: z.number().int(),
    scorePerExactPosItem: z.number().int(),
    extraBonusByExactPos: z.record(z.string(), z.number().int()),
    scorelineFullPoint: z.number().int(),
    /** 任务书 L5194 契约数据字段（原版预留/展示口径）；任务书 L3844-3857 单题公式无封顶，计分不使用。 */
    maxSingleBetPoint: z.number().int(),
    /** 任务书 L5195 契约数据字段（原版预留/展示口径）；赛季总分为 5 题之和 0..69，计分不使用。 */
    maxTotalSeasonPoint: z.number().int(),
    participantBonusMultiplier: z.number().positive(),
    consolationBetPoints: z.number().int().nonnegative(),
    pointRankThreshold: z.number().int(),
    supportMinPlayerLevel: z.number().int(),
    clockOffsetEnvVar: z.string(),
  }),
}).superRefine((seed, ctx) => {
  // 16 强标准签表由 SNAKE_SEED_ORDER 固定为 16 人，非法种子在加载期拒绝
  if (seed.rules.topFourContestantCount !== 16) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['rules', 'topFourContestantCount'],
      message: `签表固定 16 名参赛选手，收到 topFourContestantCount=${seed.rules.topFourContestantCount}`,
    });
  }
});
export type CraftBetSeed = z.infer<typeof CraftBetSeedSchema>;

export function loadCraftBetSeed(tablesDir: string): Promise<CraftBetSeed> {
  return loadWave7Seed(tablesDir, 'wave7-craft-bet.json', CraftBetSeedSchema);
}

function timeRulesOf(seed: CraftBetSeed): CraftBetTimeRule[] {
  // enabledBetIds 是启用的竞猜轮次唯一真源，betDefs 只提供各轮排期小时
  return seed.enabledBetIds.map((betId) => {
    const def = seed.betDefs.find((b) => b.id === betId && b.enabled);
    if (!def) throw new Error(`缺少启用竞猜轮次 betId=${betId} 的排期时间规则`);
    return { betId, startHour: def.startHour, endHour: def.endHour };
  });
}

/** 计分配置的唯一入口：所有分值来自种子 rules，不在服务层硬编码。 */
function scoreRulesOf(seed: CraftBetSeed): CraftBetScoreRules {
  return {
    scorePerSetItem: seed.rules.scorePerSetItem,
    scorePerExactPosItem: seed.rules.scorePerExactPosItem,
    extraBonusByExactPos: seed.rules.extraBonusByExactPos,
    scorelineFullPoint: seed.rules.scorelineFullPoint,
  };
}

export function getCraftBetClockOffsetMs(seed: CraftBetSeed): number {
  const envName = seed.rules.clockOffsetEnvVar;
  const n = Number(process.env[envName] ?? '0');
  return Number.isFinite(n) ? Math.floor(n) : 0;
}

function resolveSeasonKey(seed: CraftBetSeed, nowMs: number): string {
  return craftBetSeasonKey(nowMs, seed.rules.seasonWeekMode);
}

const RANK_LEVEL_MAP: Record<number, number> = { 41: 1, 42: 2, 43: 3, 44: 4, 45: 5 };

function giftTextFromRow(row: { treasureType: number; param0: number; param1: number }): string {
  if (row.treasureType === 60) {
    const level = RANK_LEVEL_MAP[row.param0] ?? row.param0;
    return `${level}级符石×${row.param1}`;
  }
  if (row.treasureType === 61) return `金钻×${row.param1}`;
  // ref: M0-06 / js-origin treasure_types#56 hero_token
  if (row.treasureType === 56) return `英雄帖×${row.param1}`;
  return `奖励${row.treasureType}×${row.param1}`;
}

function giftTextForRank(seed: CraftBetSeed, rank: number): string {
  const rows = seed.betBonusRows.filter((r) => r.rank === rank);
  if (rows.length === 0) return '未进前 15 名，仅获参与鼓励押注积分';
  // ref: M0-06 排名礼包兑奖额外发 1 张英雄帖（treasure_types#56），预览与实际领取标签保持一致。
  return `${rows.map(giftTextFromRow).join('、')}、英雄帖×1`;
}

export interface CraftBetTournamentSnapshot {
  readonly contestants: Array<{
    contestantId: number;
    displayName: string;
    isRealPlayer: boolean;
    playerId: string | null;
    baseHeroTemplateId: string;
    level: number;
  }>;
  readonly topFourContestantIds: number[];
  readonly finalScorePair: [number, number];
  readonly answers: Record<string, string>;
  readonly stats: {
    formationCounts: Record<number, number>;
    heroCounts: Record<number, number>;
    spiritFirstRoundCounts: Record<number, number>;
  };
}

export interface CraftBetSeasonRowParsed {
  readonly seasonKey: string;
  readonly settled: boolean;
  readonly tournament: CraftBetTournamentSnapshot;
}

function validationPoolForBet(
  seed: CraftBetSeed,
  tournament: CraftBetTournamentSnapshot,
  betId: number,
): CraftBetValidationPool {
  if (betId === 1) {
    return { validChoices: tournament.contestants.map((c) => c.contestantId) };
  }
  if (betId === 4) return { validChoices: seed.bet4Candidates.map((c) => c.choice) };
  if (betId === 5) return { validChoices: seed.bet5Candidates.map((c) => c.choice) };
  if (betId === 6) return { validChoices: seed.bet6Candidates.map((c) => c.choice) };
  return { validChoices: [], scoreOptions: seed.bet8ScoreOptions };
}

/**
 * 必须在已开启的 withTransaction 内调用。确保本赛季锦标赛已模拟并落库，返回库中胜出的统一快照。
 */
export async function ensureTournamentSimulatedTx(
  exec: DbExecutor,
  tables: LoadedTables,
  seed: CraftBetSeed,
  parity: SpiritsParityData,
  seasonKey: string,
  nowMs: number,
): Promise<CraftBetSeasonRowParsed> {
  const t = getWave7CraftBetTables();
  const seasonsT = t.wave7CraftBetSeasons;
  const existing = await exec.select().from(seasonsT).where(eq(seasonsT.seasonKey, seasonKey)).limit(1);
  if (existing.length > 0) {
    const row = existing[0]!;
    return {
      seasonKey,
      settled: row.settled === 1,
      tournament: JSON.parse(row.tournamentJson) as CraftBetTournamentSnapshot,
    };
  }
  type SignRow = { player_id: string; battle_score: number | string; name: string | null; level: number | string | null };
  let signRows: SignRow[];
  const contestantCount = seed.rules.topFourContestantCount;
  try {
    signRows = await queryCraftBetRaw<SignRow>(
      exec,
      `SELECT s.player_id AS player_id, s.battle_score AS battle_score, p.name AS name, p.level AS level
       FROM p9_wp13_craft_signups s JOIN players p ON p.id = s.player_id
       WHERE s.season_key = ? AND s.match_type = 1
       ORDER BY s.battle_score DESC, s.player_id ASC LIMIT ?`,
      [teamfightSeasonKey(nowMs), contestantCount],
    );
  } catch {
    // 尚未有任何跨服争霸报名的空服降级为纯武将 NPC 赛
    signRows = [];
  }
  const realPlayers = signRows
    .filter((r) => typeof r.player_id === 'string' && r.player_id.length > 0)
    .map((r) => ({ playerId: String(r.player_id), name: String(r.name ?? ''), level: Number(r.level ?? 60) }));
  const sim = simulateCraftBetTournament(tables, parity, seasonKey, realPlayers, {
    bet4: seed.bet4Candidates,
    bet5: seed.bet5Candidates,
    bet6: seed.bet6Candidates,
    maxRoundsPerGame: seed.rules.maxRoundsPerGame,
  });
  const tournament: CraftBetTournamentSnapshot = {
    contestants: sim.contestants,
    topFourContestantIds: sim.topFourContestantIds,
    finalScorePair: sim.finalScorePair,
    answers: sim.answers,
    stats: sim.stats,
  };
  await exec
    .insert(seasonsT)
    .values({
      seasonKey,
      tournamentJson: JSON.stringify(tournament),
      settled: 0,
      settledAt: 0,
      createdAt: nowMs,
    })
    .onConflictDoNothing({ target: seasonsT.seasonKey });
  const matchesT = t.wave7CraftBetMatches;
  for (const m of sim.matches) {
    await exec
      .insert(matchesT)
      .values({
        seasonKey,
        matchIndex: m.matchIndex,
        stage: m.stage,
        contestantAId: m.contestantAId,
        contestantBId: m.contestantBId,
        formationA: m.formationA,
        formationB: m.formationB,
        winnerContestantId: m.winnerContestantId,
        winA: m.winA,
        winB: m.winB,
        reportsJson: JSON.stringify(m.reports),
        createdAt: nowMs,
      })
      .onConflictDoNothing({ target: [matchesT.seasonKey, matchesT.matchIndex] });
  }
  const reread = await exec.select().from(seasonsT).where(eq(seasonsT.seasonKey, seasonKey)).limit(1);
  const row = reread[0]!;
  return {
    seasonKey,
    settled: row.settled === 1,
    tournament: JSON.parse(row.tournamentJson) as CraftBetTournamentSnapshot,
  };
}

/** 惰性确保赛季锦标赛已模拟（独立事务，禁止在事务内嵌套调用）。 */
async function ensureSeasonSimulated(ctx: AppContext, seed: CraftBetSeed, parity: SpiritsParityData, seasonKey: string, nowMs: number): Promise<void> {
  await ctx.db.withTransaction(async (tx) => {
    await ensureTournamentSimulatedTx(tx, ctx.tables, seed, parity, seasonKey, nowMs);
  });
}

/**
 * 赛季统一结算（独立事务）。nowMs >= 第 5 轮封盘时点才会执行。
 */
export async function ensureSeasonSettled(
  ctx: AppContext,
  seed: CraftBetSeed,
  seasonKey: string,
  nowMs: number,
): Promise<void> {
  const timeRules = timeRulesOf(seed);
  const enabledBetIds = seed.enabledBetIds;
  const window5End = resolveCraftBetWindow(8, seasonKey, timeRules, enabledBetIds).windowEndMs;
  if (nowMs < window5End) return;

  await ctx.db.withTransaction(async (tx) => {
    const t = getWave7CraftBetTables();
    const seasonsT = t.wave7CraftBetSeasons;
    const seasonRows = await tx.select().from(seasonsT).where(eq(seasonsT.seasonKey, seasonKey)).limit(1);
    if (seasonRows.length === 0) {
      throw appError('CONFLICT', '本赛季锦标赛尚未生成，暂无法结算');
    }
    if (seasonRows[0]!.settled === 1) return;
    const lockRows = await queryCraftBetRaw<{ season_key: string }>(
      tx,
      `UPDATE wave7_craft_bet_seasons SET settled = 1, settled_at = ? WHERE season_key = ? AND settled = 0 RETURNING season_key`,
      [nowMs, seasonKey],
    );
    if (lockRows.length === 0) return;

    const tournament = JSON.parse(seasonRows[0]!.tournamentJson) as CraftBetTournamentSnapshot;
    const entriesT = t.wave7CraftBetEntries;
    const entryRows = await tx.select().from(entriesT).where(eq(entriesT.seasonKey, seasonKey));
    const participants = [...new Set(entryRows.filter((e) => e.isAuto === 0).map((e) => e.memberId))];
    if (participants.length === 0) return;

    const scoreRules = scoreRulesOf(seed);
    const memberStats: Array<{
      memberId: string;
      totalPoint: number;
      manualCount: number;
      firstSubmittedAt: number;
    }> = [];

    for (const memberId of participants) {
      const myEntries = new Map<number, { betChoice: string; isAuto: number; submittedAt: number }>();
      for (const e of entryRows.filter((r) => r.memberId === memberId)) {
        myEntries.set(e.betId, { betChoice: e.betChoice, isAuto: e.isAuto, submittedAt: e.submittedAt });
      }
      for (const betId of enabledBetIds) {
        if (myEntries.has(betId)) continue;
        const pool = validationPoolForBet(seed, tournament, betId);
        const autoChoice = autoPickCraftBetChoice(seasonKey, memberId, betId, pool);
        const wEnd = resolveCraftBetWindow(betId, seasonKey, timeRules, enabledBetIds).windowEndMs;
        const submittedAt = wEnd - 1;
        await tx
          .insert(entriesT)
          .values({
            seasonKey,
            betId,
            memberId,
            betChoice: autoChoice,
            isAuto: 1,
            point: 0,
            submittedAt,
            updatedAt: submittedAt,
          })
          .onConflictDoNothing({ target: [entriesT.seasonKey, entriesT.betId, entriesT.memberId] });
        myEntries.set(betId, { betChoice: autoChoice, isAuto: 1, submittedAt });
      }
      let totalPoint = 0;
      let manualCount = 0;
      let firstSubmittedAt = Number.MAX_SAFE_INTEGER;
      for (const betId of enabledBetIds) {
        const ent = myEntries.get(betId)!;
        const correct = tournament.answers[String(betId)] ?? '';
        const point = scoreCraftBetAnswer(betId, ent.betChoice, correct, scoreRules).point;
        await tx
          .update(entriesT)
          .set({ point })
          .where(and(eq(entriesT.seasonKey, seasonKey), eq(entriesT.betId, betId), eq(entriesT.memberId, memberId)));
        totalPoint += point;
        if (ent.isAuto === 0) {
          manualCount += 1;
          if (ent.submittedAt < firstSubmittedAt) firstSubmittedAt = ent.submittedAt;
        }
      }
      if (!Number.isFinite(firstSubmittedAt)) firstSubmittedAt = Number.MAX_SAFE_INTEGER;
      // ref: PHASE-7-TASK-LIST.md L3857 赛季总分 = 5 道题得分之和（0..69，无封顶）
      memberStats.push({ memberId, totalPoint, manualCount, firstSubmittedAt });
    }

    memberStats.sort(
      (a, b) =>
        b.totalPoint - a.totalPoint ||
        b.manualCount - a.manualCount ||
        a.firstSubmittedAt - b.firstSubmittedAt ||
        a.memberId.localeCompare(b.memberId),
    );
    const settleT = t.wave7CraftBetSeasonSettlements;
    const repos = createRepositories(tx);
    for (let i = 0; i < memberStats.length; i += 1) {
      const s = memberStats[i]!;
      const finalRank = i + 1;
      const earnedBetPoints = computeBetPointsForRank(finalRank, seed.betPointParams, participants.length, seed.rules);
      if (earnedBetPoints > 0) {
        await grantOriginalTreasureTriples(
          repos,
          ctx.tables,
          s.memberId,
          [{ treasureType: 79, param0: 0, param1: earnedBetPoints }],
          nowMs,
        );
      }
      let triples: OriginalTreasureTriple[] = [];
      let giftText: string;
      let giftClaimed: number;
      if (finalRank <= seed.rules.pointRankThreshold) {
        triples = seed.betBonusRows
          .filter((r) => r.rank === finalRank)
          .map((r) => ({ treasureType: r.treasureType, param0: r.param0, param1: r.param1 }));
        giftText = giftTextForRank(seed, finalRank);
        giftClaimed = 0;
      } else {
        triples = [];
        giftText = '未进前 15 名，已发放参与鼓励押注积分';
        giftClaimed = 1;
      }
      await tx
        .insert(settleT)
        .values({
          seasonKey,
          memberId: s.memberId,
          finalRank,
          totalPoint: s.totalPoint,
          betPointsGranted: earnedBetPoints,
          giftTriplesJson: JSON.stringify(triples),
          giftLabelsJson: JSON.stringify(giftText ? [giftText] : []),
          giftClaimed,
          settledAt: nowMs,
          claimedAt: 0,
        })
        .onConflictDoNothing({ target: [settleT.seasonKey, settleT.memberId] });
    }
  });
}

const ROUND_TITLES: Record<number, string> = {
  1: '四强选手排名',
  4: '最常用阵型',
  5: '出场最多武将',
  6: '灵兽开场技能',
  8: '总决赛大场比分',
};

function buildCandidates(seed: CraftBetSeed, tournament: CraftBetTournamentSnapshot, betId: number): CraftBetCandidateView[] {
  if (betId === 1) {
    return tournament.contestants.map((c) => ({
      choice: c.contestantId,
      label: c.displayName,
      subLabel: c.isRealPlayer ? '参赛主公' : '武道会参赛名将',
    }));
  }
  if (betId === 4) {
    return seed.bet4Candidates.map((c) => ({ choice: c.choice, label: c.name, subLabel: '八种阵型之一' }));
  }
  if (betId === 5) {
    return seed.bet5Candidates.map((c) => ({ choice: c.choice, label: c.name, subLabel: '候选上阵武将' }));
  }
  if (betId === 6) {
    return seed.bet6Candidates.map((c) => ({ choice: c.choice, label: c.name, subLabel: '灵兽技能' }));
  }
  return seed.bet8ScoreOptions.map((pair, idx) => ({
    choice: idx,
    label: `${pair[0]} : ${pair[1]}`,
    subLabel: '总决赛大场比分',
  }));
}

function roundTexts(seed: CraftBetSeed, betId: number): {
  questionText: string;
  orderTipText?: string;
  extraTipText?: string;
  scopeNote: string;
} {
  if (betId === 1) {
    return {
      questionText: seed.texts.q1_1,
      orderTipText: seed.texts.q1_2,
      extraTipText: seed.texts.extraRule,
      scopeNote: `从本届武道会 ${seed.rules.topFourContestantCount} 名参赛选手中选出最终四强并排列名次`,
    };
  }
  if (betId === 4) {
    return {
      questionText: seed.texts.q4_1,
      orderTipText: seed.texts.q4_2,
      extraTipText: seed.texts.extraRule,
      scopeNote: '统计范围：16 强赛至总决赛全部 16 个淘汰大场双方采用的阵型使用次数（并列时按阵型序号升序排前）',
    };
  }
  if (betId === 5) {
    return {
      questionText: seed.texts.q5_1,
      orderTipText: seed.texts.q5_2,
      extraTipText: seed.texts.extraRule,
      scopeNote: '统计范围：8 强赛、半决赛、季军赛与总决赛共 8 个大场中各候选武将的上场场次数（同一大场多小局重复上阵计 1 场）',
    };
  }
  if (betId === 6) {
    return {
      questionText: seed.texts.q6_1,
      orderTipText: seed.texts.q6_2,
      extraTipText: seed.texts.extraRule,
      scopeNote: '统计范围：半决赛、季军赛与总决赛（4 强阶段）所有小局第一回合灵兽开场技能释放次数',
    };
  }
  return {
    questionText: seed.texts.q8_1,
    scopeNote: '总决赛采用五局三胜（BO5）赛制，率先取得 3 胜的一方夺得总冠军',
  };
}

const STAGE_LABELS: Record<string, string> = {
  R16: '16 强赛',
  Q8: '8 强赛',
  SEMI: '半决赛',
  BRONZE: '季军赛',
  FINAL: '总决赛',
};

function resolveNow(ctx: AppContext, seed: CraftBetSeed, override?: number): number {
  return override ?? ctx.now() + getCraftBetClockOffsetMs(seed);
}

export async function getCraftBetState(
  ctx: AppContext,
  playerId: string,
  nowMsOverride?: number,
): Promise<CraftBetStateResponse> {
  const seed = await loadCraftBetSeed(ctx.tables.dir);
  const parity = await loadSpiritsParity(ctx.tables.dir);
  const nowMs = resolveNow(ctx, seed, nowMsOverride);
  const seasonKey = resolveSeasonKey(seed, nowMs);
  const timeRules = timeRulesOf(seed);
  const enabledBetIds = seed.enabledBetIds;
  const finalSettleAtMs = resolveCraftBetWindow(8, seasonKey, timeRules, enabledBetIds).windowEndMs;

  let simulated: CraftBetSeasonRowParsed;
  await ctx.db.withTransaction(async (tx) => {
    simulated = await ensureTournamentSimulatedTx(tx, ctx.tables, seed, parity, seasonKey, nowMs);
  });
  if (nowMs >= finalSettleAtMs) {
    await ensureSeasonSettled(ctx, seed, seasonKey, nowMs);
  }

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const t = getWave7CraftBetTables();
    const player = await repos.players.findById(playerId);
    const currentLevel = player ? Math.floor(player.level) : 1;
    const requiredLevel = seed.rules.minPlayerLevel;
    const unlocked = currentLevel >= requiredLevel;

    const seasonsRows = await tx
      .select()
      .from(t.wave7CraftBetSeasons)
      .where(eq(t.wave7CraftBetSeasons.seasonKey, seasonKey))
      .limit(1);
    const seasonRow = seasonsRows[0]!;
    const tournament = JSON.parse(seasonRow.tournamentJson) as CraftBetTournamentSnapshot;
    const seasonSettled = seasonRow.settled === 1;
    const revealed = nowMs >= finalSettleAtMs;

    const entryRows = await tx
      .select()
      .from(t.wave7CraftBetEntries)
      .where(eq(t.wave7CraftBetEntries.seasonKey, seasonKey));
    const myEntries = new Map<number, typeof entryRows[number]>();
    for (const e of entryRows) {
      if (e.memberId === playerId) myEntries.set(e.betId, e);
    }
    const scoreRules = scoreRulesOf(seed);
    const roundIds: readonly CraftBetId[] = seed.enabledBetIds;
    const rounds: CraftBetRoundView[] = roundIds.map((betId, roundIndex) => {
      const w = resolveCraftBetWindow(betId, seasonKey, timeRules, enabledBetIds);
      const baseState = getCraftBetWindowState(betId, seasonKey, nowMs, timeRules, enabledBetIds);
      const windowStatus = seasonSettled ? 'REWARDED' : baseState;
      const closed = baseState === 'CLOSED' || seasonSettled;
      const ent = myEntries.get(betId);
      const correct = tournament.answers[String(betId)] ?? '';
      const texts = roundTexts(seed, betId);
      return {
        betId,
        roundIndex,
        title: ROUND_TITLES[betId]!,
        questionText: texts.questionText,
        orderTipText: texts.orderTipText,
        extraTipText: texts.extraTipText,
        scopeNote: texts.scopeNote,
        windowStatus,
        windowStartMs: w.windowStartMs,
        windowEndMs: w.windowEndMs,
        candidates: buildCandidates(seed, tournament, betId),
        myChoice: ent ? ent.betChoice : null,
        isAuto: ent ? ent.isAuto === 1 : false,
        correctChoice: closed ? correct : null,
        myPoint: closed ? (ent ? scoreCraftBetAnswer(betId, ent.betChoice, correct, scoreRules).point : 0) : null,
        submittedCount: entryRows.filter((r) => r.betId === betId).length,
      };
    });

    const contestantName = new Map<number, string>(tournament.contestants.map((c) => [c.contestantId, c.displayName]));
    const matchRows = await tx
      .select()
      .from(t.wave7CraftBetMatches)
      .where(eq(t.wave7CraftBetMatches.seasonKey, seasonKey));
    const matches: CraftBetMatchSummary[] = [...matchRows]
      .sort((a, b) => a.matchIndex - b.matchIndex)
      .slice(0, seed.rules.topFourContestantCount)
      .map((m) => {
        const stage = m.stage as CraftBetMatchSummary['stage'];
        return {
          matchIndex: m.matchIndex,
          stage,
          stageLabel: STAGE_LABELS[stage] ?? stage,
          contestantAId: m.contestantAId,
          contestantAName: contestantName.get(m.contestantAId) ?? '未知选手',
          contestantBId: m.contestantBId,
          contestantBName: contestantName.get(m.contestantBId) ?? '未知选手',
          revealed,
          formationA: revealed ? m.formationA : null,
          formationB: revealed ? m.formationB : null,
          winnerContestantId: revealed ? m.winnerContestantId : null,
          scoreText: revealed ? (stage === 'FINAL' ? `${m.winA}:${m.winB}` : '1:0') : null,
          reportCount: revealed ? (JSON.parse(m.reportsJson) as unknown[]).length : 0,
        };
      });

    const participants = [...new Set(entryRows.filter((e) => e.isAuto === 0).map((e) => e.memberId))];
    const participantCount = participants.length;

    const settleRows = await tx
      .select()
      .from(t.wave7CraftBetSeasonSettlements)
      .where(eq(t.wave7CraftBetSeasonSettlements.seasonKey, seasonKey));
    const mySettle = settleRows.find((r) => r.memberId === playerId) ?? null;

    let topRanks: CraftBetStateResponse['topRanks'] = [];
    let myRank: number | null = null;
    let totalPoint: number | null = null;
    if (seasonSettled) {
      const sorted = [...settleRows].sort((a, b) => a.finalRank - b.finalRank);
      const names: Array<{ id: string; name: string | null }> = [];
      if (sorted.length > 0) {
        for (const sr of sorted.slice(0, 100)) {
          const p = await repos.players.findById(sr.memberId);
          names.push({ id: sr.memberId, name: p ? p.name : null });
        }
      }
      topRanks = sorted.slice(0, 100).map((sr, idx) => ({
        rank: sr.finalRank,
        memberId: sr.memberId,
        name: names[idx]?.name || `主公${sr.memberId.slice(0, 4)}`,
        totalPoint: sr.totalPoint,
        isMe: sr.memberId === playerId,
      }));
      if (mySettle) {
        myRank = mySettle.finalRank;
        totalPoint = mySettle.totalPoint;
      }
    }

    const rankBonusTable = seed.betPointParams
      .slice()
      .sort((a, b) => a.rank - b.rank)
      .map((row) => ({
        rank: row.rank,
        betPointPreview: computeBetPointsForRank(row.rank, seed.betPointParams, Math.max(1, participantCount), seed.rules),
        giftText: giftTextForRank(seed, row.rank),
      }));

    let mySeasonGift: CraftBetStateResponse['mySeasonGift'] = null;
    if (mySettle) {
      let labels: string[] = [];
      try {
        labels = JSON.parse(mySettle.giftLabelsJson) as string[];
      } catch {
        labels = [];
      }
      const eligible = mySettle.finalRank >= 1 && mySettle.finalRank <= seed.rules.pointRankThreshold;
      const claimed = mySettle.giftClaimed === 1;
      mySeasonGift = {
        eligible,
        rank: mySettle.finalRank,
        giftText: labels[0] ?? giftTextForRank(seed, mySettle.finalRank),
        betPointsGranted: mySettle.betPointsGranted,
        claimed,
        canClaim: eligible && !claimed,
      };
    }

    const betPointsBalance = Math.max(0, Math.floor(await repos.wp7.currencies.get(playerId, 'craft_bet_point')));
    const manualSubmittedCount = [...myEntries.values()].filter((e) => e.isAuto === 0).length;
    const rulesText = [seed.texts.ruleFull, seed.texts.maxSelectFour, seed.texts.roundScoreFmt].filter((x) => x.length > 0).join('\n');

    return {
      seasonKey,
      unlocked,
      requiredLevel,
      currentLevel,
      seasonStartMs: resolveCraftBetWindow(1, seasonKey, timeRules, enabledBetIds).windowStartMs - 17 * 3_600_000,
      finalSettleAtMs,
      seasonSettled,
      serverTimeMs: nowMs,
      betPointsBalance,
      totalPoint,
      myRank,
      manualSubmittedCount,
      participantCount,
      topRanks,
      rankBonusTable,
      mySeasonGift,
      rulesText,
      rounds,
      matches,
    };
  });
}

export async function submitCraftBet(
  ctx: AppContext,
  playerId: string,
  input: { betId: number; betChoice: string },
  nowMsOverride?: number,
): Promise<CraftBetSubmitResponse> {
  const seed = await loadCraftBetSeed(ctx.tables.dir);
  const parity = await loadSpiritsParity(ctx.tables.dir);
  const nowMs = resolveNow(ctx, seed, nowMsOverride);
  const seasonKey = resolveSeasonKey(seed, nowMs);
  const timeRules = timeRulesOf(seed);
  const enabledBetIds = seed.enabledBetIds;
  if (!(seed.enabledBetIds as readonly number[]).includes(input.betId)) {
    throw appError('VALIDATION_ERROR', '该轮竞猜题目暂未开放');
  }
  await ensureSeasonSimulated(ctx, seed, parity, seasonKey, nowMs);

  const out = await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (player.level < seed.rules.minPlayerLevel) {
      throw new AppError('PREREQUISITE_NOT_MET', `需要主公达到 Lv.${seed.rules.minPlayerLevel} 解锁武道会押注（等级需＞40级）`, 403, {
        requiredLevel: seed.rules.minPlayerLevel,
        currentLevel: player.level,
        feature: 'craft',
      });
    }
    const t = getWave7CraftBetTables();
    const seasonsRows = await tx
      .select()
      .from(t.wave7CraftBetSeasons)
      .where(eq(t.wave7CraftBetSeasons.seasonKey, seasonKey))
      .limit(1);
    if (seasonsRows.length === 0) throw appError('CONFLICT', '本赛季锦标赛尚未准备完成，请稍后再试');
    const tournament = JSON.parse(seasonsRows[0]!.tournamentJson) as CraftBetTournamentSnapshot;
    const pool = validationPoolForBet(seed, tournament, input.betId);
    const v = validateCraftBetSubmission(input.betId, input.betChoice, pool, enabledBetIds);
    if (!v.ok) throw appError('VALIDATION_ERROR', v.reason ?? '押注内容不合法');
    const state = getCraftBetWindowState(input.betId, seasonKey, nowMs, timeRules, enabledBetIds);
    if (state === 'NOT_OPEN') {
      throw appError('CONFLICT', '本轮押注尚未开启，请留意开启倒计时', { reason: 'BET_WINDOW_NOT_OPEN', betId: input.betId });
    }
    if (state !== 'OPEN') {
      throw appError('CONFLICT', '本轮押注已截止，无法提交或修改答案', { reason: 'BET_WINDOW_CLOSED', betId: input.betId });
    }
    const entriesT = t.wave7CraftBetEntries;
    await tx
      .insert(entriesT)
      .values({
        seasonKey,
        betId: input.betId,
        memberId: playerId,
        betChoice: v.normalizedChoice,
        isAuto: 0,
        point: 0,
        submittedAt: nowMs,
        updatedAt: nowMs,
      })
      .onConflictDoUpdate({
        target: [entriesT.seasonKey, entriesT.betId, entriesT.memberId],
        set: {
          betChoice: v.normalizedChoice,
          isAuto: 0,
          point: 0,
          submittedAt: nowMs,
          updatedAt: nowMs,
        },
      });
    return {
      ok: true as const,
      betId: input.betId as CraftBetId,
      betChoice: v.normalizedChoice,
      message: '押注提交成功，封盘前可再次修改答案',
    };
  });
  return out;
}

export async function claimCraftBetSeasonGift(
  ctx: AppContext,
  playerId: string,
  input: { seasonKey: string; requestId: string },
  nowMsOverride?: number,
): Promise<CraftBetClaimSeasonGiftResponse> {
  const seed = await loadCraftBetSeed(ctx.tables.dir);
  const nowMs = resolveNow(ctx, seed, nowMsOverride);
  // requestId 为路由层幂等/追踪契约字段；发奖防重由 gift_claimed CAS 保证，无需额外持久化 requestId
  const window5End = resolveCraftBetWindow(8, input.seasonKey, timeRulesOf(seed), seed.enabledBetIds).windowEndMs;
  if (nowMs >= window5End) {
    await ensureSeasonSettled(ctx, seed, input.seasonKey, nowMs);
  }
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const t = getWave7CraftBetTables();
    const settleT = t.wave7CraftBetSeasonSettlements;
    const rows = await tx
      .select()
      .from(settleT)
      .where(and(eq(settleT.seasonKey, input.seasonKey), eq(settleT.memberId, playerId)))
      .limit(1);
    if (rows.length === 0) {
      throw appError('NOT_FOUND', '本赛季没有可领取的排名实物礼包（仅赛季总榜前 15 名有符石与金钻礼包，押注积分已在结算时自动发放）');
    }
    const row = rows[0]!;
    if (row.giftClaimed === 1) {
      let labels: string[] = [];
      try {
        labels = JSON.parse(row.giftLabelsJson) as string[];
      } catch {
        labels = [];
      }
      return {
        ok: true as const,
        claimed: true,
        alreadyClaimed: true,
        betPointsGranted: row.betPointsGranted,
        rewardLabels: labels,
        message: '本赛季排名礼包已领取过，请勿重复操作',
      };
    }
    const cas = await queryCraftBetRaw<{ season_key: string }>(
      tx,
      `UPDATE wave7_craft_bet_season_settlements SET gift_claimed = 1, claimed_at = ?
       WHERE season_key = ? AND member_id = ? AND gift_claimed = 0 RETURNING season_key`,
      [nowMs, input.seasonKey, playerId],
    );
    if (cas.length === 0) {
      return {
        ok: true as const,
        claimed: true,
        alreadyClaimed: true,
        betPointsGranted: row.betPointsGranted,
        rewardLabels: [] as string[],
        message: '本赛季排名礼包已领取过，请勿重复操作',
      };
    }
    const triples = JSON.parse(row.giftTriplesJson) as OriginalTreasureTriple[];
    // ref: M0-06 / js-origin treasure_types#56 hero_token：争霸竞猜兑奖（赛季排名礼包）每届额外发 1 张英雄帖
    const grantTriples: OriginalTreasureTriple[] = triples.length > 0
      ? [...triples, { treasureType: 56, param1: 1 }]
      : [];
    if (grantTriples.length > 0) {
      await grantOriginalTreasureTriples(repos, ctx.tables, playerId, grantTriples, nowMs);
    }
    const rewardLabels = grantTriples.map((tr) =>
      giftTextFromRow({ treasureType: tr.treasureType, param0: tr.param0 ?? 0, param1: tr.param1 }),
    );
    await tx
      .update(settleT)
      .set({ giftLabelsJson: JSON.stringify(rewardLabels) })
      .where(and(eq(settleT.seasonKey, input.seasonKey), eq(settleT.memberId, playerId)));
    return {
      ok: true as const,
      claimed: true,
      alreadyClaimed: false,
      betPointsGranted: row.betPointsGranted,
      rewardLabels,
      message: '领取成功！排名实物奖励已发放至背包与货币',
    };
  });
}

export async function getCraftBetMatchReplay(
  ctx: AppContext,
  matchIndex: number,
  seasonKeyInput?: string,
): Promise<CraftBetMatchReplayResponse> {
  const seed = await loadCraftBetSeed(ctx.tables.dir);
  // 签表总场次（含季军赛）= 参赛人数 N：R16 8 + Q8 4 + SEMI 2 + BRONZE 1 + FINAL 1 = 16（N=16），
  // 合法 matchIndex 为 0..N-1，上界由种子 rules.topFourContestantCount 驱动（由 CraftBetSeedSchema 校验固定为 16）。
  // ref: PHASE-7-TASK-LIST.md §59 签表阶段 R16/Q8/SEMI/BRONZE/FINAL。
  const maxMatchIndex = seed.rules.topFourContestantCount - 1;
  if (!Number.isInteger(matchIndex) || matchIndex < 0 || matchIndex > maxMatchIndex) {
    throw appError('VALIDATION_ERROR', '比赛场次序号不合法');
  }
  const parity = await loadSpiritsParity(ctx.tables.dir);
  const nowMs = resolveNow(ctx, seed);
  const seasonKey = seasonKeyInput ?? resolveSeasonKey(seed, nowMs);
  const window5End = resolveCraftBetWindow(8, seasonKey, timeRulesOf(seed), seed.enabledBetIds).windowEndMs;
  if (nowMs < window5End) {
    throw appError('CONFLICT', '武道会尚未结束，全部赛果与战报将在总决赛竞猜封盘后统一公开观战', {
      reason: 'BET_TOURNAMENT_NOT_FINISHED',
    });
  }
  await ensureSeasonSimulated(ctx, seed, parity, seasonKey, nowMs);
  const t = getWave7CraftBetTables();
  const rows = await ctx.db.withTransaction(async (tx) => {
    return tx
      .select()
      .from(t.wave7CraftBetMatches)
      .where(and(eq(t.wave7CraftBetMatches.seasonKey, seasonKey), eq(t.wave7CraftBetMatches.matchIndex, matchIndex)))
      .limit(1);
  });
  if (rows.length === 0) {
    throw appError('REPLAY_NOT_FOUND', '该场武道会比赛战报不存在');
  }
  const row = rows[0]!;
  const reports = JSON.parse(row.reportsJson) as unknown[];
  const stageLabel = STAGE_LABELS[row.stage] ?? row.stage;
  return {
    matchIndex,
    title: `武道会 · ${stageLabel} 第${matchIndex + 1}场`,
    reports,
  };
}
