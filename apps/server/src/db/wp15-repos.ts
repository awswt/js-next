/**
 * Phase 9.5 WP15 数据访问仓库：玩家社交设置、好友切磋、预设对决、雕像膜拜、战报收藏/分享。
 * 所有查询都在调用方提供的 DbExecutor（数据库或事务 tx）上执行。
 */
import { and, asc, desc, eq, gt, inArray, lte, ne, or, sql } from 'drizzle-orm';
import type { DbExecutor } from './client.js';
import { getActiveSchemaDialect } from './schema.js';
import {
  p9Wp14bFriendLinks,
  p9Wp15Duels,
  p9Wp15PresetMatches,
  p9Wp15Profiles,
  p9Wp15ReportLinks,
  p9Wp15StatueWorship,
  players,
} from './schema.js';

const ACTIVE_DUEL_STATUSES = ['PENDING', 'ACCEPTED'] as const;
const ACTIVE_PRESET_STATUSES = ['OPEN', 'SELECTING', 'POSITIONING'] as const;

export type Wp15ProfilePatch = Partial<Omit<typeof p9Wp15Profiles.$inferInsert, 'playerId'>>;
export type Wp15DuelPatch = Partial<Omit<typeof p9Wp15Duels.$inferInsert, 'id'>>;
export type Wp15PresetMatchPatch = Partial<Omit<typeof p9Wp15PresetMatches.$inferInsert, 'id'>>;
export type Wp15ReportLinkPatch = Partial<
  Omit<typeof p9Wp15ReportLinks.$inferInsert, 'id' | 'reportId' | 'playerId'>
>;

export function createWp15Repositories(exec: DbExecutor) {
  const profilesRepo = {
    async findByPlayerId(playerId: string) {
      const rows = await exec
        .select()
        .from(p9Wp15Profiles)
        .where(eq(p9Wp15Profiles.playerId, playerId))
        .limit(1);
      return rows[0] ?? null;
    },
    async findByPlayerIdForUpdate(playerId: string) {
      if (getActiveSchemaDialect() === 'postgres') {
        const pgExec = exec as unknown as { execute(query: ReturnType<typeof sql>): Promise<unknown> };
        await pgExec.execute(
          sql`select 1 from ${p9Wp15Profiles} where ${p9Wp15Profiles.playerId} = ${playerId} for update`,
        );
      }
      return profilesRepo.findByPlayerId(playerId);
    },
    async insertDefaultIfMissing(playerId: string, now: number): Promise<void> {
      await exec
        .insert(p9Wp15Profiles)
        .values({ playerId, updatedAt: now })
        .onConflictDoNothing();
    },
    async update(playerId: string, patch: Wp15ProfilePatch): Promise<void> {
      await exec
        .update(p9Wp15Profiles)
        .set(patch)
        .where(eq(p9Wp15Profiles.playerId, playerId));
    },
    async listPlayerDirectory(limit = 100) {
      return exec
        .select({
          id: players.id,
          name: players.name,
          level: players.level,
          combatPower: players.combatPower,
        })
        .from(players)
        .orderBy(desc(players.level), asc(players.id))
        .limit(limit);
    },
  };

  const friendLinksRepo = {
    async listConnected(playerId: string) {
      return exec
        .select()
        .from(p9Wp14bFriendLinks)
        .where(
          or(
            eq(p9Wp14bFriendLinks.playerId, playerId),
            eq(p9Wp14bFriendLinks.targetId, playerId),
          ),
        );
    },
    async listBetween(playerId: string, targetId: string) {
      return exec
        .select()
        .from(p9Wp14bFriendLinks)
        .where(
          or(
            and(
              eq(p9Wp14bFriendLinks.playerId, playerId),
              eq(p9Wp14bFriendLinks.targetId, targetId),
            ),
            and(
              eq(p9Wp14bFriendLinks.playerId, targetId),
              eq(p9Wp14bFriendLinks.targetId, playerId),
            ),
          ),
        );
    },
    async setMutualFollow(
      playerId: string,
      targetId: string,
      active: boolean,
      now: number,
    ): Promise<void> {
      if (active) {
        await exec
          .insert(p9Wp14bFriendLinks)
          .values([
            {
              playerId,
              targetId,
              kind: 'FOLLOW',
              createdAt: now,
              updatedAt: now,
            },
            {
              playerId: targetId,
              targetId: playerId,
              kind: 'FOLLOW',
              createdAt: now,
              updatedAt: now,
            },
          ])
          .onConflictDoNothing();
        return;
      }
      await exec
        .delete(p9Wp14bFriendLinks)
        .where(
          and(
            eq(p9Wp14bFriendLinks.kind, 'FOLLOW'),
            or(
              and(
                eq(p9Wp14bFriendLinks.playerId, playerId),
                eq(p9Wp14bFriendLinks.targetId, targetId),
              ),
              and(
                eq(p9Wp14bFriendLinks.playerId, targetId),
                eq(p9Wp14bFriendLinks.targetId, playerId),
              ),
            ),
          ),
        );
    },
    async setBlocked(
      playerId: string,
      targetId: string,
      active: boolean,
      now: number,
    ): Promise<void> {
      if (active) {
        await exec
          .insert(p9Wp14bFriendLinks)
          .values({
            playerId,
            targetId,
            kind: 'BLOCK',
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing();
        await exec
          .delete(p9Wp14bFriendLinks)
          .where(
            and(
              eq(p9Wp14bFriendLinks.kind, 'FOLLOW'),
              or(
                and(
                  eq(p9Wp14bFriendLinks.playerId, playerId),
                  eq(p9Wp14bFriendLinks.targetId, targetId),
                ),
                and(
                  eq(p9Wp14bFriendLinks.playerId, targetId),
                  eq(p9Wp14bFriendLinks.targetId, playerId),
                ),
              ),
            ),
          );
        return;
      }
      await exec
        .delete(p9Wp14bFriendLinks)
        .where(
          and(
            eq(p9Wp14bFriendLinks.playerId, playerId),
            eq(p9Wp14bFriendLinks.targetId, targetId),
            eq(p9Wp14bFriendLinks.kind, 'BLOCK'),
          ),
        );
    },
  };

  const duelsRepo = {
    async insert(row: typeof p9Wp15Duels.$inferInsert) {
      const inserted = await exec.insert(p9Wp15Duels).values(row).returning();
      return inserted[0] ?? null;
    },
    async findById(id: string) {
      const rows = await exec
        .select()
        .from(p9Wp15Duels)
        .where(eq(p9Wp15Duels.id, id))
        .limit(1);
      return rows[0] ?? null;
    },
    async findByChallengerRequestId(challengerId: string, requestId: string) {
      const rows = await exec
        .select()
        .from(p9Wp15Duels)
        .where(
          and(
            eq(p9Wp15Duels.challengerId, challengerId),
            eq(p9Wp15Duels.requestId, requestId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },
    async listByPlayer(playerId: string, limit = 30) {
      return exec
        .select()
        .from(p9Wp15Duels)
        .where(or(eq(p9Wp15Duels.challengerId, playerId), eq(p9Wp15Duels.targetId, playerId)))
        .orderBy(desc(p9Wp15Duels.createdAt), desc(p9Wp15Duels.id))
        .limit(limit);
    },
    async listActiveForPlayer(playerId: string) {
      return exec
        .select()
        .from(p9Wp15Duels)
        .where(
          and(
            or(eq(p9Wp15Duels.challengerId, playerId), eq(p9Wp15Duels.targetId, playerId)),
            inArray(p9Wp15Duels.status, [...ACTIVE_DUEL_STATUSES]),
          ),
        );
    },
    async listExpired(now: number) {
      return exec
        .select()
        .from(p9Wp15Duels)
        .where(
          and(
            inArray(p9Wp15Duels.status, [...ACTIVE_DUEL_STATUSES]),
            lte(p9Wp15Duels.expiresAt, now),
          ),
        );
    },
    async update(id: string, patch: Wp15DuelPatch): Promise<void> {
      await exec.update(p9Wp15Duels).set(patch).where(eq(p9Wp15Duels.id, id));
    },
  };

  const presetMatchesRepo = {
    async insert(row: typeof p9Wp15PresetMatches.$inferInsert) {
      const inserted = await exec.insert(p9Wp15PresetMatches).values(row).returning();
      return inserted[0] ?? null;
    },
    async findById(id: string) {
      const rows = await exec
        .select()
        .from(p9Wp15PresetMatches)
        .where(eq(p9Wp15PresetMatches.id, id))
        .limit(1);
      return rows[0] ?? null;
    },
    async findByInviteCode(inviteCode: string) {
      const rows = await exec
        .select()
        .from(p9Wp15PresetMatches)
        .where(eq(p9Wp15PresetMatches.inviteCode, inviteCode))
        .limit(1);
      return rows[0] ?? null;
    },
    async listWaiting(excludePlayerId: string, now: number, limit = 8) {
      return exec
        .select()
        .from(p9Wp15PresetMatches)
        .where(
          and(
            eq(p9Wp15PresetMatches.status, 'OPEN'),
            gt(p9Wp15PresetMatches.expiresAt, now),
            ne(p9Wp15PresetMatches.hostId, excludePlayerId),
          ),
        )
        .orderBy(asc(p9Wp15PresetMatches.createdAt), asc(p9Wp15PresetMatches.id))
        .limit(limit);
    },
    async findByHostRequestId(hostId: string, requestId: string) {
      const rows = await exec
        .select()
        .from(p9Wp15PresetMatches)
        .where(
          and(
            eq(p9Wp15PresetMatches.hostId, hostId),
            eq(p9Wp15PresetMatches.hostRequestId, requestId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },
    async findByGuestRequestId(guestId: string, requestId: string) {
      const rows = await exec
        .select()
        .from(p9Wp15PresetMatches)
        .where(
          and(
            eq(p9Wp15PresetMatches.guestId, guestId),
            eq(p9Wp15PresetMatches.guestRequestId, requestId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },
    async listByPlayer(playerId: string, limit = 20) {
      return exec
        .select()
        .from(p9Wp15PresetMatches)
        .where(or(eq(p9Wp15PresetMatches.hostId, playerId), eq(p9Wp15PresetMatches.guestId, playerId)))
        .orderBy(desc(p9Wp15PresetMatches.createdAt), desc(p9Wp15PresetMatches.id))
        .limit(limit);
    },
    async listActiveForPlayer(playerId: string) {
      return exec
        .select()
        .from(p9Wp15PresetMatches)
        .where(
          and(
            or(
              eq(p9Wp15PresetMatches.hostId, playerId),
              eq(p9Wp15PresetMatches.guestId, playerId),
            ),
            inArray(p9Wp15PresetMatches.status, [...ACTIVE_PRESET_STATUSES]),
          ),
        );
    },
    async listExpired(now: number) {
      return exec
        .select()
        .from(p9Wp15PresetMatches)
        .where(
          and(
            inArray(p9Wp15PresetMatches.status, [...ACTIVE_PRESET_STATUSES]),
            lte(p9Wp15PresetMatches.expiresAt, now),
          ),
        );
    },
    async update(id: string, patch: Wp15PresetMatchPatch): Promise<void> {
      await exec
        .update(p9Wp15PresetMatches)
        .set(patch)
        .where(eq(p9Wp15PresetMatches.id, id));
    },
  };

  const worshipRepo = {
    async findByPlayerRequestId(playerId: string, requestId: string) {
      const rows = await exec
        .select()
        .from(p9Wp15StatueWorship)
        .where(
          and(
            eq(p9Wp15StatueWorship.playerId, playerId),
            eq(p9Wp15StatueWorship.requestId, requestId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },
    async countPlayerCycle(playerId: string, cycleKey: string): Promise<number> {
      const rows = await exec
        .select({ count: sql<number>`count(*)` })
        .from(p9Wp15StatueWorship)
        .where(
          and(
            eq(p9Wp15StatueWorship.playerId, playerId),
            eq(p9Wp15StatueWorship.cycleKey, cycleKey),
          ),
        );
      return Number(rows[0]?.count ?? 0);
    },
    async countStatueCycle(cycleKey: string, statueId: string): Promise<number> {
      const rows = await exec
        .select({ count: sql<number>`count(*)` })
        .from(p9Wp15StatueWorship)
        .where(
          and(
            eq(p9Wp15StatueWorship.cycleKey, cycleKey),
            eq(p9Wp15StatueWorship.statueId, statueId),
          ),
        );
      return Number(rows[0]?.count ?? 0);
    },
    async countsByStatueCycle(cycleKey: string): Promise<Record<string, number>> {
      const rows = await exec
        .select({
          statueId: p9Wp15StatueWorship.statueId,
          count: sql<number>`count(*)`,
        })
        .from(p9Wp15StatueWorship)
        .where(eq(p9Wp15StatueWorship.cycleKey, cycleKey))
        .groupBy(p9Wp15StatueWorship.statueId);
      const out: Record<string, number> = {};
      for (const row of rows) out[row.statueId] = Number(row.count ?? 0);
      return out;
    },
    async insert(row: typeof p9Wp15StatueWorship.$inferInsert) {
      const inserted = await exec.insert(p9Wp15StatueWorship).values(row).returning();
      return inserted[0] ?? null;
    },
  };

  const reportLinksRepo = {
    async findByReportAndPlayer(reportId: string, playerId: string) {
      const rows = await exec
        .select()
        .from(p9Wp15ReportLinks)
        .where(
          and(
            eq(p9Wp15ReportLinks.reportId, reportId),
            eq(p9Wp15ReportLinks.playerId, playerId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },
    async findByShareToken(token: string) {
      const rows = await exec
        .select()
        .from(p9Wp15ReportLinks)
        .where(eq(p9Wp15ReportLinks.shareToken, token))
        .limit(1);
      return rows[0] ?? null;
    },
    async findActivePublicByReportId(reportId: string, now: number) {
      const rows = await exec
        .select()
        .from(p9Wp15ReportLinks)
        .where(
          and(
            eq(p9Wp15ReportLinks.reportId, reportId),
            eq(p9Wp15ReportLinks.visibility, 'PUBLIC'),
            gt(p9Wp15ReportLinks.shareExpiresAt, now),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },
    async insert(row: typeof p9Wp15ReportLinks.$inferInsert) {
      const inserted = await exec.insert(p9Wp15ReportLinks).values(row).returning();
      return inserted[0] ?? null;
    },
    async updateById(id: number, patch: Wp15ReportLinkPatch): Promise<void> {
      await exec.update(p9Wp15ReportLinks).set(patch).where(eq(p9Wp15ReportLinks.id, id));
    },
    async listByPlayer(playerId: string) {
      return exec
        .select()
        .from(p9Wp15ReportLinks)
        .where(eq(p9Wp15ReportLinks.playerId, playerId))
        .orderBy(desc(p9Wp15ReportLinks.updatedAt), desc(p9Wp15ReportLinks.id));
    },
    async listPublicActive(now: number, limit = 30) {
      return exec
        .select()
        .from(p9Wp15ReportLinks)
        .where(
          and(
            eq(p9Wp15ReportLinks.visibility, 'PUBLIC'),
            gt(p9Wp15ReportLinks.shareExpiresAt, now),
          ),
        )
        .orderBy(desc(p9Wp15ReportLinks.updatedAt), desc(p9Wp15ReportLinks.id))
        .limit(limit);
    },
  };

  return {
    profiles: profilesRepo,
    friendLinks: friendLinksRepo,
    duels: duelsRepo,
    presetMatches: presetMatchesRepo,
    worship: worshipRepo,
    reportLinks: reportLinksRepo,
  };
}

export type Wp15Repositories = ReturnType<typeof createWp15Repositories>;
