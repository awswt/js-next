/**
 * Phase 9 WP14A 数据访问仓库：封神榜神格、世界 16 城/资源点、押镖完整化与战报。
 * 所有方法在调用方的事务执行器上运行；路由/服务不直接拼 SQL。
 */
import { and, asc, desc, eq, or } from 'drizzle-orm';
import type { DbExecutor } from './client.js';
import {
  players,
  wp14aBattleReports,
  wp14aConvoyClaims,
  wp14aConvoyRankClaims,
  wp14aConvoyState,
  wp14aGodAchievementClaims,
  wp14aGodListState,
  wp14aWorldCityState,
  wp14aWorldDaily,
  wp14aWorldResourceState,
  type Wp14aBattleReportRow,
  type Wp14aConvoyClaimRow,
  type Wp14aConvoyRankClaimRow,
  type Wp14aConvoyStateRow,
  type Wp14aGodListStateRow,
  type Wp14aWorldCityStateRow,
  type Wp14aWorldDailyRow,
  type Wp14aWorldResourceStateRow,
} from './schema.js';

type First<T> = T | null;

function first<T>(rows: T[]): First<T> {
  return rows[0] ?? null;
}

export function createWp14aRepositories(exec: DbExecutor) {
  const godList = {
    async findByPlayerId(playerId: string): Promise<Wp14aGodListStateRow | null> {
      return first(
        await exec.select().from(wp14aGodListState).where(eq(wp14aGodListState.playerId, playerId)).limit(1),
      );
    },
    async upsert(row: typeof wp14aGodListState.$inferInsert): Promise<void> {
      await exec
        .insert(wp14aGodListState)
        .values(row)
        .onConflictDoUpdate({
          target: wp14aGodListState.playerId,
          set: {
            slotLevelsJson: row.slotLevelsJson,
            slotEquipsJson: row.slotEquipsJson,
            updatedAt: row.updatedAt,
          },
        });
    },
  };

  const godClaims = {
    async listIds(playerId: string): Promise<number[]> {
      const rows = await exec
        .select({ achievementId: wp14aGodAchievementClaims.achievementId })
        .from(wp14aGodAchievementClaims)
        .where(eq(wp14aGodAchievementClaims.playerId, playerId))
        .orderBy(asc(wp14aGodAchievementClaims.achievementId));
      return rows.map((row) => row.achievementId);
    },
    async has(playerId: string, achievementId: number): Promise<boolean> {
      const row = first(
        await exec
          .select({ id: wp14aGodAchievementClaims.id })
          .from(wp14aGodAchievementClaims)
          .where(
            and(
              eq(wp14aGodAchievementClaims.playerId, playerId),
              eq(wp14aGodAchievementClaims.achievementId, achievementId),
            ),
          )
          .limit(1),
      );
      return row !== null;
    },
    async insertClaim(playerId: string, achievementId: number, claimedAt: number): Promise<void> {
      await exec.insert(wp14aGodAchievementClaims).values({ playerId, achievementId, claimedAt });
    },
  };

  const worldCity = {
    async listStates(): Promise<Wp14aWorldCityStateRow[]> {
      return exec.select().from(wp14aWorldCityState).orderBy(asc(wp14aWorldCityState.cityId));
    },
    async findByCityId(cityId: number): Promise<Wp14aWorldCityStateRow | null> {
      return first(
        await exec.select().from(wp14aWorldCityState).where(eq(wp14aWorldCityState.cityId, cityId)).limit(1),
      );
    },
    async upsert(row: typeof wp14aWorldCityState.$inferInsert): Promise<void> {
      await exec
        .insert(wp14aWorldCityState)
        .values(row)
        .onConflictDoUpdate({
          target: wp14aWorldCityState.cityId,
          set: {
            ownerPlayerId: row.ownerPlayerId ?? null,
            ownerName: row.ownerName ?? null,
            occupiedAt: row.occupiedAt ?? null,
            prosperity: row.prosperity ?? 0,
            updatedAt: row.updatedAt,
          },
        });
    },
  };

  const worldResource = {
    async listStates(): Promise<Wp14aWorldResourceStateRow[]> {
      return exec
        .select()
        .from(wp14aWorldResourceState)
        .orderBy(asc(wp14aWorldResourceState.resourceId));
    },
    async findByResourceId(resourceId: number): Promise<Wp14aWorldResourceStateRow | null> {
      return first(
        await exec
          .select()
          .from(wp14aWorldResourceState)
          .where(eq(wp14aWorldResourceState.resourceId, resourceId))
          .limit(1),
      );
    },
    async upsert(row: typeof wp14aWorldResourceState.$inferInsert): Promise<void> {
      await exec
        .insert(wp14aWorldResourceState)
        .values(row)
        .onConflictDoUpdate({
          target: wp14aWorldResourceState.resourceId,
          set: {
            ownerPlayerId: row.ownerPlayerId ?? null,
            ownerName: row.ownerName ?? null,
            occupiedAt: row.occupiedAt ?? null,
            lastCollectAt: row.lastCollectAt ?? null,
            updatedAt: row.updatedAt,
          },
        });
    },
  };

  const worldDaily = {
    async findByPlayerDate(playerId: string, dateKey: string): Promise<Wp14aWorldDailyRow | null> {
      return first(
        await exec
          .select()
          .from(wp14aWorldDaily)
          .where(and(eq(wp14aWorldDaily.playerId, playerId), eq(wp14aWorldDaily.dateKey, dateKey)))
          .limit(1),
      );
    },
    async upsert(row: typeof wp14aWorldDaily.$inferInsert): Promise<void> {
      await exec
        .insert(wp14aWorldDaily)
        .values(row)
        .onConflictDoUpdate({
          target: [wp14aWorldDaily.playerId, wp14aWorldDaily.dateKey],
          set: {
            patrolCount: row.patrolCount ?? 0,
            occupyCount: row.occupyCount ?? 0,
            plunderCount: row.plunderCount ?? 0,
            resourceOccupyCount: row.resourceOccupyCount ?? 0,
            resourceCollectCount: row.resourceCollectCount ?? 0,
            updatedAt: row.updatedAt,
          },
        });
    },
  };

  const convoy = {
    async findByPlayerId(playerId: string): Promise<Wp14aConvoyStateRow | null> {
      return first(
        await exec.select().from(wp14aConvoyState).where(eq(wp14aConvoyState.playerId, playerId)).limit(1),
      );
    },
    async upsert(row: typeof wp14aConvoyState.$inferInsert): Promise<void> {
      const { playerId: _playerId, ...rest } = row;
      await exec
        .insert(wp14aConvoyState)
        .values(row)
        .onConflictDoUpdate({
          target: wp14aConvoyState.playerId,
          set: rest,
        });
    },
    async listEscorting(): Promise<
      Array<
        Wp14aConvoyStateRow & {
          name: string;
          level: number;
          combatPower: number;
        }
      >
    > {
      return exec
        .select({
          playerId: wp14aConvoyState.playerId,
          lastResetDate: wp14aConvoyState.lastResetDate,
          status: wp14aConvoyState.status,
          runId: wp14aConvoyState.runId,
          quality: wp14aConvoyState.quality,
          routeSegment: wp14aConvoyState.routeSegment,
          totalSegments: wp14aConvoyState.totalSegments,
          auto: wp14aConvoyState.auto,
          guarded: wp14aConvoyState.guarded,
          startedAt: wp14aConvoyState.startedAt,
          endsAt: wp14aConvoyState.endsAt,
          cargoCopper: wp14aConvoyState.cargoCopper,
          baseReward: wp14aConvoyState.baseReward,
          dailyStarts: wp14aConvoyState.dailyStarts,
          dailyRaidsDone: wp14aConvoyState.dailyRaidsDone,
          dailyRaidsReceived: wp14aConvoyState.dailyRaidsReceived,
          totalRuns: wp14aConvoyState.totalRuns,
          totalCargoEarned: wp14aConvoyState.totalCargoEarned,
          lastRefreshAt: wp14aConvoyState.lastRefreshAt,
          protectUntil: wp14aConvoyState.protectUntil,
          attackCdUntil: wp14aConvoyState.attackCdUntil,
          defenseCdUntil: wp14aConvoyState.defenseCdUntil,
          updatedAt: wp14aConvoyState.updatedAt,
          name: players.name,
          level: players.level,
          combatPower: players.combatPower,
        })
        .from(wp14aConvoyState)
        .innerJoin(players, eq(wp14aConvoyState.playerId, players.id))
        .where(eq(wp14aConvoyState.status, 'ESCORTING'))
        .orderBy(asc(wp14aConvoyState.endsAt));
    },
    async listForRanking(): Promise<
      Array<{
        playerId: string;
        name: string;
        level: number;
        combatPower: number;
        totalRuns: number;
        totalCargoEarned: number;
      }>
    > {
      return exec
        .select({
          playerId: wp14aConvoyState.playerId,
          name: players.name,
          level: players.level,
          combatPower: players.combatPower,
          totalRuns: wp14aConvoyState.totalRuns,
          totalCargoEarned: wp14aConvoyState.totalCargoEarned,
        })
        .from(wp14aConvoyState)
        .innerJoin(players, eq(wp14aConvoyState.playerId, players.id));
    },
  };

  const convoyClaims = {
    async has(playerId: string, runId: string): Promise<boolean> {
      const row = first(
        await exec
          .select({ id: wp14aConvoyClaims.id })
          .from(wp14aConvoyClaims)
          .where(and(eq(wp14aConvoyClaims.playerId, playerId), eq(wp14aConvoyClaims.runId, runId)))
          .limit(1),
      );
      return row !== null;
    },
    async insert(row: {
      playerId: string;
      runId: string;
      rewardsJson: string;
      claimedAt: number;
    }): Promise<Wp14aConvoyClaimRow> {
      await exec.insert(wp14aConvoyClaims).values(row);
      return { id: 0, ...row };
    },
  };

  const convoyRankClaims = {
    async findByPlayerDate(playerId: string, dateKey: string): Promise<Wp14aConvoyRankClaimRow | null> {
      return first(
        await exec
          .select()
          .from(wp14aConvoyRankClaims)
          .where(
            and(
              eq(wp14aConvoyRankClaims.playerId, playerId),
              eq(wp14aConvoyRankClaims.dateKey, dateKey),
            ),
          )
          .limit(1),
      );
    },
    async insert(row: {
      playerId: string;
      dateKey: string;
      rank: number;
      rewardsJson: string;
      claimedAt: number;
    }): Promise<void> {
      await exec.insert(wp14aConvoyRankClaims).values(row);
    },
  };

  const reports = {
    async insert(row: typeof wp14aBattleReports.$inferInsert): Promise<void> {
      await exec.insert(wp14aBattleReports).values(row);
    },
    async listRecentForPlayer(playerId: string, limit = 12): Promise<Wp14aBattleReportRow[]> {
      return exec
        .select()
        .from(wp14aBattleReports)
        .where(
          or(
            eq(wp14aBattleReports.attackerPlayerId, playerId),
            eq(wp14aBattleReports.defenderPlayerId, playerId),
          ),
        )
        .orderBy(desc(wp14aBattleReports.createdAt), desc(wp14aBattleReports.id))
        .limit(limit);
    },
  };

  return {
    godList,
    godClaims,
    worldCity,
    worldResource,
    worldDaily,
    convoy,
    convoyClaims,
    convoyRankClaims,
    reports,
  };
}

export type Wp14aRepositories = ReturnType<typeof createWp14aRepositories>;
