/**
 * 阶段 7 Wave 7D · 57 团队争霸个人积分发放、排行查询与赛季领奖。
 * ref: PHASE-7-TASK-LIST.md T7-D2 §2-§5（行 3332-3483）
 */
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  teamfightSeasonKey,
  type Wave7TeamfightClaimSeasonRequest,
  type Wave7TeamfightClaimSeasonResponse,
  type Wave7TeamfightPointsStateResponse,
} from '@js/shared';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import {
  getWave7CompeteTables,
  type Wave7TeamfightMemberPointsRow,
} from '../db/wave7-compete-points-shop.schema.js';
import { createRepositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { loadWave7Seed } from './wave7-seeds.js';
import { grantOriginalTreasureTriples } from './wave7-rewards.js';
import type { LoadedTables } from '../config/table-loader.js';

const TeamfightPointRowSchema = z.object({
  type: z.number().int().min(1).max(18),
  point: z.number().int(),
});
const TeamfightBonusRowSchema = z.object({
  rank: z.number().int(),
  money: z.number().int().min(0),
  reputation: z.number().int().min(0),
  honor_point: z.number().int().min(0),
});
const TeamfightPointsSeedSchema = z.object({
  teamfightPoints: z.array(TeamfightPointRowSchema).length(18),
  teamfightBonuses: z.array(TeamfightBonusRowSchema).length(52),
  rules: z.object({
    maxRankForRankReward: z.number().int(),
    honorMinPoints: z.number().int().min(0),
    rewardRankForHonor: z.number().int(),
    rewardRankForBase: z.number().int(),
    tierNote: z.string(),
  }),
});
export type TeamfightPointsSeed = z.infer<typeof TeamfightPointsSeedSchema>;

export function loadWave7TeamfightPointsSeed(tablesDir: string): Promise<TeamfightPointsSeed> {
  return loadWave7Seed(tablesDir, 'wave7-teamfight-points.json', TeamfightPointsSeedSchema);
}

/** 18 类积分中文说明（绝不暴露原版英文枚举名）。 */
export const TEAMFIGHT_POINT_LABELS: Record<number, string> = {
  1: '攻破守军参战',
  2: '守军伤害积分',
  3: '攻破大本营',
  4: '掠夺敌方矿点',
  5: '矿场采集',
  6: '占领城池',
  7: '对战玩家伤害积分',
  8: '战败阵亡补偿',
  9: '击败驻守玩家',
  10: '连杀奖励（2连杀）',
  11: '连杀奖励（3连杀）',
  12: '连杀奖励（4连杀）',
  13: '连杀奖励（5连杀）',
  14: '连杀奖励（6连杀）',
  15: '连杀奖励（7连杀）',
  16: '连杀奖励（8连杀）',
  17: '连杀奖励（9连杀）',
  18: '连杀奖励（10连杀及以上）',
};

export interface AwardPointsParams {
  seasonKey: string;
  memberId: string;
  pointType: number;
  actionKey: string;
  now: number;
  statDelta?: {
    killCount?: number;
    occupyCount?: number;
    mineCount?: number;
  };
}

/** 原子加分：流水唯一键防重，重复 actionKey 返回 0。 */
export async function awardPointsTx(
  exec: DbExecutor,
  params: AwardPointsParams,
  tablesDir: string,
): Promise<number> {
  const seed = await loadWave7TeamfightPointsSeed(tablesDir);
  const cfgRow = seed.teamfightPoints.find((r) => r.type === params.pointType);
  if (!cfgRow) {
    throw appError('INTERNAL_ERROR', `团队争霸积分配置缺失 type=${params.pointType}`);
  }
  const pts = cfgRow.point;
  const t = getWave7CompeteTables();
  const logs = t.wave7TeamfightPointLogs;
  const members = t.wave7TeamfightMemberPoints;
  const inserted = await exec
    .insert(logs)
    .values({
      id: randomUUID(),
      seasonKey: params.seasonKey,
      memberId: params.memberId,
      actionKey: params.actionKey,
      pointType: params.pointType,
      points: pts,
      createdAt: params.now,
    })
    .onConflictDoNothing()
    .returning({ id: logs.id });
  if (inserted.length === 0) return 0;

  await exec
    .insert(members)
    .values({
      seasonKey: params.seasonKey,
      memberId: params.memberId,
      points: 0,
      killStreak: 0,
      killCount: 0,
      occupyCount: 0,
      mineCount: 0,
      updatedAt: params.now,
    })
    .onConflictDoNothing();

  const delta = params.statDelta ?? {};
  await exec
    .update(members)
    .set({
      points: sql`${members.points} + ${pts}`,
      killCount: sql`${members.killCount} + ${Math.floor(delta.killCount ?? 0)}`,
      occupyCount: sql`${members.occupyCount} + ${Math.floor(delta.occupyCount ?? 0)}`,
      mineCount: sql`${members.mineCount} + ${Math.floor(delta.mineCount ?? 0)}`,
      updatedAt: params.now,
    })
    .where(and(eq(members.seasonKey, params.seasonKey), eq(members.memberId, params.memberId)));
  return pts;
}

async function setKillStreakTx(
  exec: DbExecutor,
  seasonKey: string,
  memberId: string,
  value: number,
  now: number,
): Promise<void> {
  const t = getWave7CompeteTables();
  const members = t.wave7TeamfightMemberPoints;
  await exec
    .insert(members)
    .values({
      seasonKey,
      memberId,
      points: 0,
      killStreak: value,
      killCount: 0,
      occupyCount: 0,
      mineCount: 0,
      updatedAt: now,
    })
    .onConflictDoNothing();
  await exec
    .update(members)
    .set({ killStreak: value, updatedAt: now })
    .where(and(eq(members.seasonKey, seasonKey), eq(members.memberId, memberId)));
}

async function readKillStreakTx(
  exec: DbExecutor,
  seasonKey: string,
  memberId: string,
): Promise<number> {
  const t = getWave7CompeteTables();
  const members = t.wave7TeamfightMemberPoints;
  const rows = await exec
    .select({ killStreak: members.killStreak })
    .from(members)
    .where(and(eq(members.seasonKey, seasonKey), eq(members.memberId, memberId)))
    .limit(1);
  return rows[0] ? Math.max(0, Math.floor(rows[0].killStreak)) : 0;
}

export interface TeamfightAttackPointsParams {
  seasonKey: string;
  playerId: string;
  actionId: string;
  won: boolean;
  opponentPlayerId: string | null;
  cityType: number;
  now: number;
}

export async function awardTeamfightAttackPointsTx(
  exec: DbExecutor,
  tablesDir: string,
  params: TeamfightAttackPointsParams,
  constants: { basecampType: number; fortressType: number; townType: number },
): Promise<void> {
  const baseKey = `attack:${params.actionId}`;
  const base = {
    seasonKey: params.seasonKey,
    memberId: params.playerId,
    now: params.now,
  };
  if (!params.won) {
    await awardPointsTx(exec, { ...base, pointType: 8, actionKey: baseKey }, tablesDir);
    await setKillStreakTx(exec, params.seasonKey, params.playerId, 0, params.now);
    return;
  }
  if (params.opponentPlayerId) {
    await awardPointsTx(
      exec,
      { ...base, pointType: 9, actionKey: `${baseKey}:kill`, statDelta: { killCount: 1 } },
      tablesDir,
    );
    await awardPointsTx(
      exec,
      { ...base, pointType: 7, actionKey: `${baseKey}:dmg` },
      tablesDir,
    );
    const oldStreak = await readKillStreakTx(exec, params.seasonKey, params.playerId);
    const newStreak = oldStreak + 1;
    await setKillStreakTx(exec, params.seasonKey, params.playerId, newStreak, params.now);
    if (newStreak >= 2) {
      const streakType = newStreak <= 10 ? 8 + newStreak : 18;
      await awardPointsTx(
        exec,
        { ...base, pointType: streakType, actionKey: `${baseKey}:streak` },
        tablesDir,
      );
    }
    if (params.opponentPlayerId !== params.playerId) {
      await setKillStreakTx(exec, params.seasonKey, params.opponentPlayerId, 0, params.now);
    }
    return;
  }
  await awardPointsTx(exec, { ...base, pointType: 1, actionKey: `${baseKey}:bossAttack` }, tablesDir);
  await awardPointsTx(exec, { ...base, pointType: 2, actionKey: `${baseKey}:bossDmg` }, tablesDir);
  if (params.cityType === constants.basecampType) {
    await awardPointsTx(
      exec,
      { ...base, pointType: 3, actionKey: `${baseKey}:bossKill` },
      tablesDir,
    );
  }
}

export async function awardTeamfightMineCompleteTx(
  exec: DbExecutor,
  tablesDir: string,
  params: { seasonKey: string; playerId: string; completedUntil: number; isEnemyMine: boolean; now: number },
): Promise<void> {
  await awardPointsTx(
    exec,
    {
      seasonKey: params.seasonKey,
      memberId: params.playerId,
      pointType: params.isEnemyMine ? 4 : 5,
      actionKey: `mine:${params.seasonKey}:${params.playerId}:${params.completedUntil}`,
      now: params.now,
      statDelta: { mineCount: 1 },
    },
    tablesDir,
  );
}

export async function awardTeamfightOccupyCompleteTx(
  exec: DbExecutor,
  tablesDir: string,
  params: { seasonKey: string; playerId: string; completedUntil: number; now: number },
): Promise<void> {
  await awardPointsTx(
    exec,
    {
      seasonKey: params.seasonKey,
      memberId: params.playerId,
      pointType: 6,
      actionKey: `occupy:${params.seasonKey}:${params.playerId}:${params.completedUntil}`,
      now: params.now,
      statDelta: { occupyCount: 1 },
    },
    tablesDir,
  );
}

function bonusDisplay(bRow: { money: number; reputation: number; honor_point: number }) {
  return [
    { label: '铜钱', amount: bRow.money },
    { label: '声望', amount: bRow.reputation },
    { label: '荣誉点', amount: bRow.honor_point },
  ];
}

function resolveBonusRank(
  seed: TeamfightPointsSeed,
  rank: number,
  myPoints: number,
): number {
  if (rank >= 1 && rank <= seed.rules.maxRankForRankReward) return rank;
  if (myPoints >= seed.rules.honorMinPoints) return seed.rules.rewardRankForHonor;
  return seed.rules.rewardRankForBase;
}

async function computeSeasonRankTx(
  exec: DbExecutor,
  seasonKey: string,
  memberId: string,
): Promise<{ rank: number; points: number; total: number }> {
  const t = getWave7CompeteTables();
  const members = t.wave7TeamfightMemberPoints;
  const rows = await exec
    .select()
    .from(members)
    .where(eq(members.seasonKey, seasonKey))
    .orderBy(desc(members.points), asc(members.updatedAt), asc(members.memberId));
  const idx = rows.findIndex((r) => r.memberId === memberId);
  if (idx < 0) return { rank: 0, points: 0, total: rows.length };
  return { rank: idx + 1, points: rows[idx]!.points, total: rows.length };
}

export async function getTeamfightPointsState(
  ctx: AppContext,
  playerId: string,
): Promise<Wave7TeamfightPointsStateResponse> {
  const seed = await loadWave7TeamfightPointsSeed(ctx.tables.dir);
  const currentKey = teamfightSeasonKey(ctx.now());
  const t = getWave7CompeteTables();
  const members = t.wave7TeamfightMemberPoints;
  const settlements = t.wave7TeamfightPointSettlements;

  const currentRows = await ctx.db.db
    .select()
    .from(members)
    .where(eq(members.seasonKey, currentKey))
    .orderBy(desc(members.points), asc(members.updatedAt), asc(members.memberId));
  const mine = currentRows.find((r: Wave7TeamfightMemberPointsRow) => r.memberId === playerId);
  const myRank = mine ? currentRows.findIndex((r) => r.memberId === playerId) + 1 : 0;

  const top = currentRows.slice(0, 50);
  const names = new Map<string, string>();
  if (top.length > 0) {
    const repos = createRepositories(ctx.db.db);
    for (const r of top) {
      const exists = names.has(r.memberId);
      if (!exists) {
        try {
          const p = await repos.players.findById(r.memberId);
          names.set(r.memberId, p?.name ?? `主公${r.memberId.slice(0, 4)}`);
        } catch {
          names.set(r.memberId, `主公${r.memberId.slice(0, 4)}`);
        }
      }
    }
  }
  const topRankings = top.map((r, idx) => ({
    rank: idx + 1,
    memberId: r.memberId,
    name: names.get(r.memberId) ?? `主公${r.memberId.slice(0, 4)}`,
    points: Math.max(0, r.points),
    killStreak: Math.max(0, r.killStreak),
  }));

  const rulesPreview = seed.teamfightPoints.map((r) => ({
    pointType: r.type,
    label: TEAMFIGHT_POINT_LABELS[r.type] ?? `积分项${r.type}`,
    point: r.point,
  }));

  const top3 = [1, 2, 3]
    .map((rank) => seed.teamfightBonuses.find((b) => b.rank === rank))
    .filter((b): b is NonNullable<typeof b> => Boolean(b))
    .map((b) => ({
      label: `第 ${b.rank} 名`,
      rank: b.rank,
      money: b.money,
      reputation: b.reputation,
      honorPoint: b.honor_point,
    }));
  const rewardTierPreview = {
    top3,
    note: `赛季按周结算，每周一刷新新赛季。前 ${seed.rules.maxRankForRankReward} 名按名次发奖；其余参与主公积分达到 ${seed.rules.honorMinPoints} 发荣誉参与档，未达标的参与主公发基础参与档。`,
  };

  const historical = await ctx.db.db
    .select()
    .from(members)
    .where(and(eq(members.memberId, playerId), lt(members.seasonKey, currentKey)))
    .orderBy(desc(members.seasonKey));
  const settledRows = await ctx.db.db
    .select()
    .from(settlements)
    .where(eq(settlements.memberId, playerId));
  const settledKeys = new Set(settledRows.map((r) => r.seasonKey));

  const claimableSeasons: Array<{
    seasonKey: string;
    rank: number;
    bonusRank: number;
    rewards: Array<{ label: string; amount: number }>;
  }> = [];
  for (const h of historical) {
    if (settledKeys.has(h.seasonKey)) continue;
    if (claimableSeasons.length >= 4) break;
    if (h.points <= 0) continue;
    const info = await computeSeasonRankTx(ctx.db.db, h.seasonKey, playerId);
    if (info.rank <= 0) continue;
    const bonusRank = resolveBonusRank(seed, info.rank, info.points);
    const bRow = seed.teamfightBonuses.find((b) => b.rank === bonusRank);
    if (!bRow) continue;
    claimableSeasons.push({
      seasonKey: h.seasonKey,
      rank: info.rank,
      bonusRank,
      rewards: bonusDisplay(bRow),
    });
  }

  return {
    seasonKey: currentKey,
    myPoints: Math.max(0, mine?.points ?? 0),
    myRank,
    killStreak: Math.max(0, mine?.killStreak ?? 0),
    topRankings,
    rulesPreview,
    rewardTierPreview,
    claimableSeasons,
  };
}

export async function claimTeamfightSeasonReward(
  ctx: AppContext,
  playerId: string,
  input: Wave7TeamfightClaimSeasonRequest,
): Promise<Wave7TeamfightClaimSeasonResponse> {
  const seed = await loadWave7TeamfightPointsSeed(ctx.tables.dir);
  const currentKey = teamfightSeasonKey(ctx.now());
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const t = getWave7CompeteTables();
    const members = t.wave7TeamfightMemberPoints;
    const settlements = t.wave7TeamfightPointSettlements;

    let targetKey = input.seasonKey ?? null;
    if (targetKey !== null) {
      if (targetKey >= currentKey) {
        throw appError('PREREQUISITE_NOT_MET', '本赛季尚未结束，赛季结算后才能领取奖励');
      }
    } else {
      const hist = await tx
        .select()
        .from(members)
        .where(and(eq(members.memberId, playerId), lt(members.seasonKey, currentKey)))
        .orderBy(desc(members.seasonKey));
      for (const h of hist) {
        if (h.points <= 0) continue;
        const existing = await tx
          .select()
          .from(settlements)
          .where(and(eq(settlements.seasonKey, h.seasonKey), eq(settlements.memberId, playerId)))
          .limit(1);
        if (existing.length === 0) {
          targetKey = h.seasonKey;
          break;
        }
      }
      if (targetKey === null) {
        throw appError('PREREQUISITE_NOT_MET', '暂无可领取的赛季积分奖励');
      }
    }

    const existing = await tx
      .select()
      .from(settlements)
      .where(and(eq(settlements.seasonKey, targetKey), eq(settlements.memberId, playerId)))
      .limit(1);
    if (existing.length > 0) {
      const row = existing[0]!;
      const rewards = JSON.parse(row.rewardsJson) as Array<{ label: string; amount: number }>;
      return {
        claimed: true,
        idempotent: true,
        seasonKey: targetKey,
        rank: Math.max(1, row.rank),
        bonusRank: row.bonusRank,
        rewards,
        displayRewards: rewards,
        message: '该赛季积分奖励已领取，请勿重复领取',
      } satisfies Wave7TeamfightClaimSeasonResponse;
    }

    const myRows = await tx
      .select()
      .from(members)
      .where(and(eq(members.seasonKey, targetKey), eq(members.memberId, playerId)))
      .limit(1);
    if (myRows.length === 0) {
      throw appError('PREREQUISITE_NOT_MET', '您未参与该赛季团队争霸积分，无奖励可领');
    }
    const info = await computeSeasonRankTx(tx, targetKey, playerId);
    if (info.rank <= 0 || info.points <= 0) {
      throw appError('PREREQUISITE_NOT_MET', '您未参与该赛季团队争霸积分，无奖励可领');
    }
    const bonusRank = resolveBonusRank(seed, info.rank, info.points);
    const bRow = seed.teamfightBonuses.find((b) => b.rank === bonusRank);
    if (!bRow) throw appError('INTERNAL_ERROR', `团队争霸奖励档位缺失 rank=${bonusRank}`);

    const triples = [
      { treasureType: 4, param1: bRow.money },
      { treasureType: 18, param1: bRow.reputation },
      { treasureType: 68, param1: bRow.honor_point },
    ];
    await grantOriginalTreasureTriples(repos, ctx.tables as LoadedTables, playerId, triples, now);
    const display = bonusDisplay(bRow);
    await tx
      .insert(settlements)
      .values({
        seasonKey: targetKey,
        memberId: playerId,
        rank: info.rank,
        bonusRank,
        rewardsJson: JSON.stringify(display),
        settledAt: now,
      })
      .onConflictDoNothing();
    return {
      claimed: true,
      idempotent: false,
      seasonKey: targetKey,
      rank: info.rank,
      bonusRank,
      rewards: display,
      displayRewards: display,
      message: '赛季排名奖励领取成功！',
    } satisfies Wave7TeamfightClaimSeasonResponse;
  });
}
