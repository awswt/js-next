/**
 * 阶段 7 · T7-A2 41 木人机关 服务层（权威：每日20:00业务日 / 多段连斩 / 里程碑领取 / 日结）。
 * ref: docs/plans/PHASE-7-TASK-LIST.md T7-A2 §7（服务与 5 个 REST 端点）
 * ref: js-origin/source/Assembly-CSharp/csp/CharacterDummyChallenge.cs；WoodWarUI.cs:613-638
 */
import { and, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import {
  buildWoodWarMilestoneCatalog,
  calcWoodWarUiLevel,
  compareWoodWarRank,
  getWoodWarDayKey,
  getWoodWarNextRefreshMs,
  resolveOriginalTreasureReward,
  selectWoodWarClaimableMilestones,
  woodWarEnemyStar,
  type Reward,
  type WoodWarChallengeResponse,
  type WoodWarClaimResponse,
  type WoodWarFastCompleteResponse,
  type WoodWarInfoResponse,
  type WoodWarLastReplayResponse,
  type WoodWarRankingItem,
  type WoodWarRankingResponse,
  type WoodWarStatus,
  type WoodWarTreasureBonus,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import type { DbExecutor } from '../db/client.js';
import {
  getWave7WoodWarTables,
  type Wave7WoodWarDailyBestRow,
  type Wave7WoodWarProfileRow,
  type Wave7WoodWarSettlementRow,
} from '../db/wave7-wood-war.schema.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { AppError, appError } from '../lib/errors.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { settlePlayerState } from './player-state.js';
import { applyRewards } from './rewards.js';
import { recordActivityQuestEvent } from './quests.js';
import { loadWave7Seed } from './wave7-seeds.js';
import {
  simulateWoodWarRun,
  type WoodWarSeedConfig,
  type WoodWarSimResult,
} from './wood-war-battle.js';

const WoodWarSeedSchema = z.object({
  settings: z.object({
    id: z.number().int().optional(),
    user_open_level: z.number().int().min(1),
    start_level: z.number().int().min(1),
    max_turn: z.number().int().min(1),
    level_increase: z.number().int().min(1),
    refresh_time: z.number().int().min(0),
    fast_challenge_times: z.number().int().min(0),
    fast_challenge_vip: z.number().int().min(0),
  }),
  templates: z
    .array(
      z.object({
        id: z.number().int(),
        challenge_level: z.number().int(),
        idcampaign: z.number().int(),
      }),
    )
    .min(1),
  enemyBaseTemplateId: z.string().min(1),
  armyCatalog: z.record(
    z.string(),
    z.object({
      id: z.number().int(),
      name: z.string(),
      kind: z.string(),
      captainDefault: z.boolean().optional(),
    }),
  ),
  wavesByCampaign: z.record(z.string(), z.array(z.array(z.number().int()))),
  kindModifiers: z.record(
    z.string(),
    z.object({
      hpMult: z.number(),
      atkMult: z.number(),
      defMult: z.number(),
      speedMult: z.number(),
    }),
  ),
  rules: z.object({
    maxTurn: z.number().int().min(1),
    passWavesRequired: z.number().int().min(1),
    tierExpBase: z.number().int().min(0),
    waveMilestones: z.array(z.object({ waves: z.number().int().min(1), exp: z.number().int().min(0) })),
    rankRewardTiers: z.array(
      z.object({
        from: z.number().int().min(1),
        to: z.number().int().min(1),
        exp: z.number().int().min(0),
        reputation: z.number().int().min(0),
      }),
    ),
    maxRankRewarded: z.number().int().min(0),
  }),
});
export type WoodWarConfig = z.infer<typeof WoodWarSeedSchema>;

export function loadWoodWarCfg(tablesDir: string): Promise<WoodWarConfig> {
  return loadWave7Seed(tablesDir, 'wave7-wood-war.json', WoodWarSeedSchema);
}

export function woodWarMaxChallengeLevel(cfg: WoodWarConfig): number {
  return Math.max(...cfg.templates.map((t) => t.challenge_level));
}

export function woodWarTemplateForLevel(cfg: WoodWarConfig, level: number) {
  const sorted = [...cfg.templates].sort((a, b) => a.challenge_level - b.challenge_level);
  const found = sorted.find((t) => t.challenge_level === level);
  if (found) return found;
  const lower = sorted.filter((t) => t.challenge_level <= level);
  return lower[lower.length - 1] ?? sorted[0]!;
}

export function woodWarLayerIndex(cfg: WoodWarConfig, challengeLevel: number): number {
  return calcWoodWarUiLevel(
    challengeLevel,
    cfg.settings.start_level,
    cfg.settings.level_increase,
    cfg.templates.length,
  );
}

function parseNumArray(raw: string): number[] {
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is number => typeof x === 'number' && Number.isInteger(x));
  } catch {
    return [];
  }
}

function parseStrArray(raw: string): string[] {
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is string => typeof x === 'string');
  } catch {
    return [];
  }
}

async function readProfile(exec: DbExecutor, playerId: string): Promise<Wave7WoodWarProfileRow | undefined> {
  const t = getWave7WoodWarTables().wave7WoodWarProfiles;
  const rows = await exec.select().from(t).where(eq(t.playerId, playerId)).limit(1);
  return rows[0];
}

export async function loadOrInitProfile(
  exec: DbExecutor,
  repos: Repositories,
  playerId: string,
  now: number,
  cfg: WoodWarConfig,
): Promise<Wave7WoodWarProfileRow> {
  const t = getWave7WoodWarTables().wave7WoodWarProfiles;
  const dayKey = getWoodWarDayKey(now);
  // ref: PHASE-7-TASK-LIST.md:2030 写路径必须先锁玩家行，杜绝并发双发/覆盖
  await lockPlayerOrThrow(repos, playerId);
  let existing = await readProfile(exec, playerId);
  if (!existing) {
    const row: Wave7WoodWarProfileRow = {
      playerId,
      dayKey,
      nextChallengeLevel: cfg.settings.start_level,
      bestWaveCount: 0,
      bestEnemyCount: 0,
      bestDamage: 0,
      bestChallengeLevel: cfg.settings.start_level,
      bestAchievedAt: 0,
      reachedLayersJson: '[]',
      claimedTierKeysJson: '[]',
      claimedWaveKeysJson: '[]',
      fastUsed: 0,
      lastBattleJson: '',
      updatedAt: now,
    };
    await exec.insert(t).values(row).onConflictDoNothing();
    const loaded = await readProfile(exec, playerId);
    if (!loaded) throw appError('INTERNAL_ERROR', '木人机关档案初始化失败');
    return loaded;
  }
  if (existing.dayKey !== dayKey) {
    const patch = {
      dayKey,
      bestWaveCount: 0,
      bestEnemyCount: 0,
      bestDamage: 0,
      bestChallengeLevel: existing.nextChallengeLevel,
      bestAchievedAt: 0,
      reachedLayersJson: '[]',
      claimedTierKeysJson: '[]',
      claimedWaveKeysJson: '[]',
      fastUsed: 0,
      updatedAt: now,
    };
    // day_key 条件 CAS：并发跨日只允许一个写入者重置当日状态
    const updated = await exec
      .update(t)
      .set(patch)
      .where(and(eq(t.playerId, playerId), eq(t.dayKey, existing.dayKey)))
      .returning();
    if (updated.length > 0) return updated[0]!;
    existing = await readProfile(exec, playerId);
    if (!existing) throw appError('INTERNAL_ERROR', '木人机关档案读取失败');
    return existing;
  }
  return existing;
}

async function readBoard(exec: DbExecutor, dayKey: string): Promise<Wave7WoodWarDailyBestRow[]> {
  const t = getWave7WoodWarTables().wave7WoodWarDailyBest;
  const rows = await exec.select().from(t).where(eq(t.dayKey, dayKey));
  return [...rows].sort(compareWoodWarRank);
}

function rankingItem(row: Wave7WoodWarDailyBestRow, rank: number, cfg: WoodWarConfig): WoodWarRankingItem {
  return {
    rank,
    playerId: row.playerId,
    name: row.playerName,
    layer: woodWarLayerIndex(cfg, row.challengeLevel),
    challengeLevel: row.challengeLevel,
    waveCount: row.waveCount,
    enemyCount: row.enemyCount,
    totalDamage: row.totalDamage,
  };
}

/**
 * 幂等惰性全服日结：结算所有早于当前业务日的 daily_best 日期（每人单独判断 settlement，断点续发不重复）。
 * ref: T7-A2 §7 内部辅助函数 3
 */
export async function settleEndedWoodWarDays(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  now: number,
  cfg: WoodWarConfig,
): Promise<void> {
  const tb = getWave7WoodWarTables();
  const curDayKey = getWoodWarDayKey(now);
  const dayRows = await exec
    .selectDistinct({ dayKey: tb.wave7WoodWarDailyBest.dayKey })
    .from(tb.wave7WoodWarDailyBest)
    .where(lt(tb.wave7WoodWarDailyBest.dayKey, curDayKey));
  const dayKeys = dayRows.map((r) => r.dayKey).sort();
  for (const dayKey of dayKeys) {
    const board = await readBoard(exec, dayKey);
    for (let i = 0; i < board.length; i += 1) {
      const rank = i + 1;
      if (rank > cfg.rules.maxRankRewarded) break;
      const row = board[i]!;
      const tier = cfg.rules.rankRewardTiers.find((tr) => tr.from <= rank && rank <= tr.to);
      if (!tier) continue;
      const rewards: Reward[] = [];
      if (tier.exp > 0) rewards.push({ type: 'PLAYER_EXP', amount: tier.exp });
      if (tier.reputation > 0) {
        const repReward = resolveOriginalTreasureReward(18, tier.reputation);
        if (repReward) rewards.push(repReward);
      }
      const settlement: Wave7WoodWarSettlementRow = {
        dayKey,
        playerId: row.playerId,
        rank,
        exp: tier.exp,
        reputation: tier.reputation,
        rewardsJson: JSON.stringify(rewards),
        settledAt: now,
      };
      // 先 insert 占位（主键 day_key+player_id），只有成功插入者发奖；并发触发由唯一键收敛不报错
      const inserted = await exec
        .insert(tb.wave7WoodWarSettlements)
        .values(settlement)
        .onConflictDoNothing()
        .returning();
      if (inserted.length === 0) continue;
      if (rewards.length > 0) {
        await applyRewards(repos, tables, row.playerId, rewards, now);
      }
    }
  }
}

function claimableFor(cfg: WoodWarConfig, profile: Wave7WoodWarProfileRow) {
  const catalog = buildWoodWarMilestoneCatalog(cfg.rules, cfg.templates.length);
  return selectWoodWarClaimableMilestones({
    catalog,
    reachedLayerSet: new Set(parseNumArray(profile.reachedLayersJson)),
    bestWavesToday: profile.bestWaveCount,
    claimedTierKeys: parseStrArray(profile.claimedTierKeysJson),
    claimedWaveKeys: parseStrArray(profile.claimedWaveKeysJson),
  });
}

function claimableBonuses(cfg: WoodWarConfig, profile: Wave7WoodWarProfileRow): WoodWarTreasureBonus[] {
  const claim = claimableFor(cfg, profile);
  const catalog = buildWoodWarMilestoneCatalog(cfg.rules, cfg.templates.length);
  const out: WoodWarTreasureBonus[] = [];
  for (const m of catalog.tierMilestones) {
    if (claim.tierKeys.includes(m.key)) {
      out.push({
        treasureType: 0,
        param0: m.layer,
        param1: m.exp,
        name: `第${m.layer}层 ${m.exp.toLocaleString('en-US')}经验值`,
      });
    }
  }
  for (const m of catalog.waveMilestones) {
    if (claim.waveKeys.includes(m.key)) {
      out.push({
        treasureType: 0,
        param0: m.waves,
        param1: m.exp,
        name: `${m.waves}波敌人 ${m.exp.toLocaleString('en-US')}经验值`,
      });
    }
  }
  return out;
}

async function buildStatus(
  exec: DbExecutor,
  cfg: WoodWarConfig,
  playerId: string,
  playerName: string,
  profile: Wave7WoodWarProfileRow,
): Promise<WoodWarStatus> {
  const board = await readBoard(exec, profile.dayKey);
  const idx = board.findIndex((r) => r.playerId === playerId);
  const rank = idx >= 0 ? idx + 1 : 0;
  const row = idx >= 0 ? board[idx]! : undefined;
  const claimable = claimableFor(cfg, profile);
  const bonuses = claimableBonuses(cfg, profile);
  const challengeLevel = row
    ? row.challengeLevel
    : Math.min(woodWarMaxChallengeLevel(cfg), profile.nextChallengeLevel);
  return {
    rank,
    player: {
      rank,
      challengeLevel,
      waveCount: profile.bestWaveCount,
      enemyCount: profile.bestEnemyCount,
      totalDamage: profile.bestDamage,
      nextChallengeLevel: profile.nextChallengeLevel,
      level: challengeLevel,
      name: playerName,
      bonuses,
      canTake: claimable.totalExp > 0,
      fastChallengeLeftTimes: Math.max(0, cfg.settings.fast_challenge_times - profile.fastUsed),
      sid: playerId,
    },
  };
}

async function requirePlayer(repos: Repositories, playerId: string) {
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return player;
}

async function lockPlayerOrThrow(repos: Repositories, playerId: string) {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return player;
}

export async function getWoodWarInfo(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  cfg: WoodWarConfig,
  playerId: string,
  now: number,
): Promise<WoodWarInfoResponse> {
  await settleEndedWoodWarDays(exec, repos, tables, now, cfg);
  const player = await lockPlayerOrThrow(repos, playerId);
  const profile = await loadOrInitProfile(exec, repos, playerId, now, cfg);
  const status = await buildStatus(exec, cfg, playerId, player.name, profile);
  const board = await readBoard(exec, profile.dayKey);
  const topRankings = board.slice(0, 10).map((r, i) => rankingItem(r, i + 1, cfg));
  const tb = getWave7WoodWarTables();
  const settlements = await exec
    .select()
    .from(tb.wave7WoodWarSettlements)
    .where(eq(tb.wave7WoodWarSettlements.playerId, playerId));
  let lastSettlement: WoodWarInfoResponse['lastSettledRankReward'] = null;
  if (settlements.length > 0) {
    const sorted = [...settlements].sort((a, b) => (a.dayKey < b.dayKey ? 1 : a.dayKey > b.dayKey ? -1 : 0));
    const s = sorted[0]!;
    lastSettlement = { dayKey: s.dayKey, rank: s.rank, exp: s.exp, reputation: s.reputation };
  }
  let lastReplaySummary: WoodWarInfoResponse['lastReplaySummary'] = null;
  if (profile.lastBattleJson.length > 0) {
    try {
      const parsed = JSON.parse(profile.lastBattleJson) as {
        reports?: unknown[];
        waveCount?: number;
        challengeLevel?: number;
      };
      lastReplaySummary = {
        hasReplay: true,
        reportCount: Array.isArray(parsed.reports) ? parsed.reports.length : 0,
        waveCount: typeof parsed.waveCount === 'number' ? parsed.waveCount : 0,
        challengeLevel:
          typeof parsed.challengeLevel === 'number' ? parsed.challengeLevel : profile.nextChallengeLevel,
      };
    } catch {
      lastReplaySummary = null;
    }
  }
  const finishTimestamp = Math.floor(
    (getWoodWarNextRefreshMs(now, cfg.settings.refresh_time)) / 1000,
  );
  return {
    status,
    finishTimestamp,
    now,
    serverDayKey: profile.dayKey,
    topRankings,
    fastVipRequired: cfg.settings.fast_challenge_vip,
    fastTimesPerDay: cfg.settings.fast_challenge_times,
    maxTurn: cfg.rules.maxTurn,
    helpText: '连续不断上场的木人，战斗持续10回合，回合结束前若木人全灭则下一波木人立刻上场。每击败5波木人，下次挑战的木人等级提升，挑战更强木人获得更高排名与奖励。每天20:00结算当日排名。',
    lastSettledRankReward: lastSettlement,
    lastReplaySummary,
    rankRewardTiers: cfg.rules.rankRewardTiers,
    tierExpBase: cfg.rules.tierExpBase,
    waveMilestones: cfg.rules.waveMilestones,
    passWavesRequired: cfg.rules.passWavesRequired,
    maxLayer: cfg.templates.length,
    startLevel: cfg.settings.start_level,
    levelIncrease: cfg.settings.level_increase,
  };
}


async function insertOrImproveDailyBest(
  exec: DbExecutor,
  dayKey: string,
  playerId: string,
  playerName: string,
  candidate: {
    waveCount: number;
    challengeLevel: number;
    enemyCount: number;
    totalDamage: number;
    achievedAt: number;
  },
): Promise<void> {
  const t = getWave7WoodWarTables().wave7WoodWarDailyBest;
  const candRank = { ...candidate, playerId };
  const inserted = await exec
    .insert(t)
    .values({
      dayKey,
      playerId,
      playerName,
      waveCount: candidate.waveCount,
      challengeLevel: candidate.challengeLevel,
      enemyCount: candidate.enemyCount,
      totalDamage: candidate.totalDamage,
      achievedAt: candidate.achievedAt,
    })
    .onConflictDoNothing()
    .returning();
  if (inserted.length > 0) return;
  const existing = await exec
    .select()
    .from(t)
    .where(and(eq(t.dayKey, dayKey), eq(t.playerId, playerId)))
    .limit(1);
  const cur = existing[0];
  if (!cur) return;
  const curRank = {
    waveCount: cur.waveCount,
    challengeLevel: cur.challengeLevel,
    totalDamage: cur.totalDamage,
    enemyCount: cur.enemyCount,
    achievedAt: cur.achievedAt,
    playerId,
  };
  if (compareWoodWarRank(candRank, curRank) < 0) {
    await exec
      .update(t)
      .set({
        playerName,
        waveCount: candidate.waveCount,
        challengeLevel: candidate.challengeLevel,
        enemyCount: candidate.enemyCount,
        totalDamage: candidate.totalDamage,
        achievedAt: candidate.achievedAt,
      })
      .where(
        and(
          eq(t.dayKey, dayKey),
          eq(t.playerId, playerId),
          eq(t.waveCount, cur.waveCount),
          eq(t.challengeLevel, cur.challengeLevel),
          eq(t.totalDamage, cur.totalDamage),
          eq(t.enemyCount, cur.enemyCount),
          eq(t.achievedAt, cur.achievedAt),
        ),
      );
  }
}

interface RunBattleOutcome {
  sim: WoodWarSimResult;
  profile: Wave7WoodWarProfileRow;
  challengeLevel: number;
  levelFinished: boolean;
  nextChallengeLevel: number;
  allCleared: boolean;
}

async function runSuccessfulWoodWarBattle(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  cfg: WoodWarConfig,
  playerId: string,
  now: number,
  seed: number,
): Promise<RunBattleOutcome> {
  const player = await lockPlayerOrThrow(repos, playerId);
  await settlePlayerState(repos, tables, playerId, now);
  const profile = await loadOrInitProfile(exec, repos, playerId, now, cfg);
  const maxLevel = woodWarMaxChallengeLevel(cfg);
  const challengeLevel = Math.min(maxLevel, profile.nextChallengeLevel);
  const tpl = woodWarTemplateForLevel(cfg, challengeLevel);
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const battleContext = await loadPlayerBattleContext(repos, tables, playerId, techSpirit);
  const sim = simulateWoodWarRun({
    tables,
    seed,
    maxTurn: cfg.rules.maxTurn,
    challengeLevel,
    idcampaign: tpl.idcampaign,
    playerUnits: battleContext.units,
    ...(battleContext.spiritBeast ? { spiritBeast: battleContext.spiritBeast } : {}),
    cfg: cfg as WoodWarSeedConfig,
    starForLevel: woodWarEnemyStar,
  });

  const levelFinished = sim.waveCount >= cfg.rules.passWavesRequired;
  const allCleared = levelFinished && challengeLevel >= maxLevel;
  const nextChallengeLevel = levelFinished
    ? Math.min(maxLevel, challengeLevel + cfg.settings.level_increase)
    : challengeLevel;

  // 当日实际击败过 ≥1 波的层号（跨天重置，保证层里程碑只在当日实际打过的层解锁）
  const reached = new Set(parseNumArray(profile.reachedLayersJson));
  if (sim.waveCount >= 1) {
    reached.add(woodWarLayerIndex(cfg, challengeLevel));
  }

  const tb = getWave7WoodWarTables();
  const profilePatch = {
    dayKey: profile.dayKey,
    nextChallengeLevel,
    reachedLayersJson: JSON.stringify([...reached].sort((a, b) => a - b)),
    lastBattleJson: JSON.stringify({
      reports: sim.reports,
      startTurnIndices: sim.startTurnIndices,
      waveCount: sim.waveCount,
      challengeLevel,
    }),
    updatedAt: now,
  };
  const candRank = {
    waveCount: sim.waveCount,
    challengeLevel,
    totalDamage: sim.totalDamage,
    enemyCount: sim.enemyCount,
    achievedAt: now,
    playerId,
  };
  const curBestRank = {
    waveCount: profile.bestWaveCount,
    challengeLevel: profile.bestChallengeLevel,
    totalDamage: profile.bestDamage,
    enemyCount: profile.bestEnemyCount,
    achievedAt: profile.bestAchievedAt,
    playerId,
  };
  const improvesBest =
    profile.bestAchievedAt === 0 || compareWoodWarRank(candRank, curBestRank) < 0;
  const finalPatch = improvesBest
    ? {
        ...profilePatch,
        bestWaveCount: sim.waveCount,
        bestEnemyCount: sim.enemyCount,
        bestDamage: sim.totalDamage,
        bestChallengeLevel: challengeLevel,
        bestAchievedAt: now,
      }
    : profilePatch;
  const saved = await exec
    .update(tb.wave7WoodWarProfiles)
    .set(finalPatch)
    .where(
      and(
        eq(tb.wave7WoodWarProfiles.playerId, playerId),
        eq(tb.wave7WoodWarProfiles.dayKey, profile.dayKey),
      ),
    )
    .returning();
  if (saved.length === 0) {
    throw new AppError('CONFLICT', '木人机关档案已变化，请重试', 409, { reason: 'WOOD_WAR_STATE_CHANGED' });
  }

  await insertOrImproveDailyBest(exec, profile.dayKey, playerId, player.name, {
    waveCount: sim.waveCount,
    challengeLevel,
    enemyCount: sim.enemyCount,
    totalDamage: sim.totalDamage,
    achievedAt: now,
  });

  // ref: 原版 activity_quest_templates id=16 tips='木人等级突破第二层'；通关第 1 层后下次挑战等级升至第 2 层
  if (levelFinished && woodWarLayerIndex(cfg, nextChallengeLevel) >= 2) {
    await recordActivityQuestEvent(repos, tables, playerId, { specialEvent: 'dummy_floor2', now });
  }

  return {
    sim,
    profile: { ...profile, ...finalPatch },
    challengeLevel,
    levelFinished,
    nextChallengeLevel,
    allCleared,
  };
}

export async function runWoodWarChallenge(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  cfg: WoodWarConfig,
  playerId: string,
  now: number,
  seed: number,
): Promise<WoodWarChallengeResponse> {
  const out = await runSuccessfulWoodWarBattle(exec, repos, tables, cfg, playerId, now, seed);
  const player = await requirePlayer(repos, playerId);
  const rewardStatus = await buildStatus(exec, cfg, playerId, player.name, out.profile);
  const noticeText = out.allCleared
    ? '恭喜主公已通关全部木人机关层数！'
    : out.levelFinished
      ? `成功击败${cfg.rules.passWavesRequired}波！下次可挑战更高层木人（${out.nextChallengeLevel}级）`
      : out.sim.waveCount >= 1
        ? `本次击败${out.sim.waveCount}波木人`
        : '本次未能击败木人，调整阵容再来挑战吧';
  return {
    reportCount: out.sim.reports.length,
    startTurnIndex: out.sim.startTurnIndices,
    waveCount: out.sim.waveCount,
    enemyCount: out.sim.enemyCount,
    totalDamage: out.sim.totalDamage,
    roundsUsed: out.sim.roundsUsed,
    usedAllTurns: out.sim.usedAllTurns,
    loseNum: out.sim.loseNum,
    levelFinished: out.levelFinished,
    nextChallengeLevel: out.nextChallengeLevel,
    allCleared: out.allCleared,
    noticeText,
    rewardStatus,
    replayPayload: { reports: out.sim.reports, startTurnIndices: out.sim.startTurnIndices },
  };
}

export async function claimWoodWarRewards(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  cfg: WoodWarConfig,
  playerId: string,
  now: number,
): Promise<WoodWarClaimResponse> {
  const player = await lockPlayerOrThrow(repos, playerId);
  const profile = await loadOrInitProfile(exec, repos, playerId, now, cfg);
  const claim = claimableFor(cfg, profile);
  if (claim.totalExp <= 0) {
    return {
      claimed: false,
      expGranted: 0,
      bonuses: [],
      rewardStatus: await buildStatus(exec, cfg, playerId, player.name, profile),
    };
  }
  const rewards: Reward[] = [{ type: 'PLAYER_EXP', amount: claim.totalExp }];
  await applyRewards(repos, tables, playerId, rewards, now);
  const claimedTiers = new Set(parseStrArray(profile.claimedTierKeysJson));
  for (const k of claim.tierKeys) claimedTiers.add(k);
  const claimedWaves = new Set(parseStrArray(profile.claimedWaveKeysJson));
  for (const k of claim.waveKeys) claimedWaves.add(k);
  const tb = getWave7WoodWarTables();
  const patch = {
    claimedTierKeysJson: JSON.stringify([...claimedTiers]),
    claimedWaveKeysJson: JSON.stringify([...claimedWaves]),
    updatedAt: now,
  };
  await exec
    .update(tb.wave7WoodWarProfiles)
    .set(patch)
    .where(
      and(
        eq(tb.wave7WoodWarProfiles.playerId, playerId),
        eq(tb.wave7WoodWarProfiles.dayKey, profile.dayKey),
      ),
    );
  const updated = { ...profile, ...patch };
  const catalog = buildWoodWarMilestoneCatalog(cfg.rules, cfg.templates.length);
  const bonuses = [
    ...claim.tierKeys.map((k) => {
      const m = catalog.tierMilestones.find((x) => x.key === k);
      return { type: 'TIER', amount: m?.exp ?? 0, label: `挑战等级奖励：第${m?.layer ?? 0}层` };
    }),
    ...claim.waveKeys.map((k) => {
      const m = catalog.waveMilestones.find((x) => x.key === k);
      return { type: 'WAVE', amount: m?.exp ?? 0, label: `消灭敌人奖励：${m?.waves ?? 0}波敌人` };
    }),
  ];
  return {
    claimed: true,
    expGranted: claim.totalExp,
    bonuses,
    rewardStatus: await buildStatus(exec, cfg, playerId, player.name, updated),
  };
}

export async function fastCompleteWoodWar(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  cfg: WoodWarConfig,
  playerId: string,
  now: number,
  seed: number,
): Promise<WoodWarFastCompleteResponse> {
  const player = await lockPlayerOrThrow(repos, playerId);
  if (player.vipLevel < cfg.settings.fast_challenge_vip) {
    throw new AppError('PREREQUISITE_NOT_MET', `需要 VIP${cfg.settings.fast_challenge_vip} 解锁快速挑战`, 403, {
        reason: 'VIP_REQUIRED',
        requiredVipLevel: cfg.settings.fast_challenge_vip,
        currentVipLevel: player.vipLevel,
      });
  }
  const profile = await loadOrInitProfile(exec, repos, playerId, now, cfg);
  if (profile.fastUsed >= cfg.settings.fast_challenge_times) {
    throw new AppError('PREREQUISITE_NOT_MET', '今日已用完快速挑战，每天20:00刷新快速挑战', 403, {
      reason: 'FAST_CHALLENGE_EXHAUSTED',
    });
  }
  const tb = getWave7WoodWarTables();
  const bumped = await exec
    .update(tb.wave7WoodWarProfiles)
    .set({ fastUsed: profile.fastUsed + 1, updatedAt: now })
    .where(
      and(
        eq(tb.wave7WoodWarProfiles.playerId, playerId),
        eq(tb.wave7WoodWarProfiles.dayKey, profile.dayKey),
        eq(tb.wave7WoodWarProfiles.fastUsed, profile.fastUsed),
      ),
    )
    .returning();
  if (bumped.length === 0) {
    throw new AppError('CONFLICT', '快速挑战次数已变化，请重试', 409, { reason: 'WOOD_WAR_STATE_CHANGED' });
  }
  const out = await runSuccessfulWoodWarBattle(exec, repos, tables, cfg, playerId, now, seed);
  const status = await buildStatus(exec, cfg, playerId, player.name, out.profile);
  // ref: PHASE-7-TASK-LIST T6 #4 L1796-1797：快速挑战按“战后是否刷新出新的可领里程碑(canTake)”决定 REWARD/FINISH，不以 levelFinished 判定
  const state: WoodWarFastCompleteResponse['state'] = status.player.canTake ? 'REWARD' : 'FINISH';
  return {
    state,
    levelFinished: out.levelFinished,
    usedAllTurns: out.sim.usedAllTurns,
    loseNum: out.sim.loseNum,
    waveCount: out.sim.waveCount,
    enemyCount: out.sim.enemyCount,
    totalDamage: out.sim.totalDamage,
    status,
  };
}

export async function getWoodWarRanking(
  exec: DbExecutor,
  cfg: WoodWarConfig,
  playerId: string,
  now: number,
  limit = 10,
): Promise<WoodWarRankingResponse> {
  const dayKey = getWoodWarDayKey(now);
  const board = await readBoard(exec, dayKey);
  const myIdx = board.findIndex((r) => r.playerId === playerId);
  const myRank = myIdx >= 0 ? myIdx + 1 : 0;
  const cap = Math.max(1, Math.min(50, Math.floor(limit)));
  return {
    dayKey,
    finishTimestamp: Math.floor(getWoodWarNextRefreshMs(now, cfg.settings.refresh_time) / 1000),
    myRank,
    myEntry: myIdx >= 0 ? rankingItem(board[myIdx]!, myRank, cfg) : null,
    list: board.slice(0, cap).map((r, i) => rankingItem(r, i + 1, cfg)),
  };
}

export async function getWoodWarLastReplay(
  exec: DbExecutor,
  playerId: string,
): Promise<WoodWarLastReplayResponse> {
  // 纯读查询：GET 不得建档、不得加锁，未参与过木人战的玩家返回无回放
  const profile = await readProfile(exec, playerId);
  if (!profile?.lastBattleJson) {
    return { hasReplay: false, reports: [], startTurnIndices: [], waveCount: 0, challengeLevel: 0 };
  }
  try {
    const parsed = JSON.parse(profile.lastBattleJson) as {
      reports?: unknown[];
      startTurnIndices?: number[];
      waveCount?: number;
      challengeLevel?: number;
    };
    return {
      hasReplay: true,
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      startTurnIndices: Array.isArray(parsed.startTurnIndices) ? parsed.startTurnIndices : [],
      waveCount: typeof parsed.waveCount === 'number' ? parsed.waveCount : 0,
      challengeLevel: typeof parsed.challengeLevel === 'number' ? parsed.challengeLevel : 0,
    };
  } catch {
    return { hasReplay: false, reports: [], startTurnIndices: [], waveCount: 0, challengeLevel: 0 };
  }
}
