/**
 * WP5/WP6 repositories: quest/activity progress, title ownership, mailbox and
 * reward-ledger persistence. All methods run on the caller's transaction.
 */
import { and, asc, desc, eq, gt, isNull, lte, or, sql } from 'drizzle-orm';
import type { DbExecutor } from './client.js';
import {
  playerActivityClaims,
  playerActivityEvents,
  playerMails,
  playerNewbieQuests,
  playerQuests,
  playerTitles,
  rewardLedger,
  type NewPlayerMailRow,
  type PlayerActivityClaimRow,
  type PlayerActivityEventRow,
  type PlayerMailRow,
  type PlayerNewbieQuestRow,
  type PlayerQuestRow,
  type PlayerTitleRow,
  type RewardLedgerRow,
} from './schema.js';

export function createQuestMailRepositories(exec: DbExecutor) {
  const questsRepo = {
    listByPlayer: (playerId: string): Promise<PlayerQuestRow[]> =>
      exec.select().from(playerQuests).where(eq(playerQuests.playerId, playerId)).orderBy(asc(playerQuests.id)),
    find: async (playerId: string, questId: string, periodKey: string): Promise<PlayerQuestRow | null> => {
      const rows = await exec
        .select()
        .from(playerQuests)
        .where(
          and(
            eq(playerQuests.playerId, playerId),
            eq(playerQuests.questId, questId),
            eq(playerQuests.periodKey, periodKey),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },
    upsertProgress: async (
      playerId: string,
      questId: string,
      periodKey: string,
      progress: number,
      now: number,
    ): Promise<void> => {
      const clamped = Math.max(0, Math.floor(progress));
      await exec
        .insert(playerQuests)
        .values({ playerId, questId, periodKey, progress: clamped, updatedAt: now })
        .onConflictDoUpdate({
          target: [playerQuests.playerId, playerQuests.questId, playerQuests.periodKey],
          set: {
            progress: sql`case when ${playerQuests.progress} > ${clamped} then ${playerQuests.progress} else ${clamped} end`,
            updatedAt: now,
          },
        });
    },
    claim: async (
      playerId: string,
      questId: string,
      periodKey: string,
      progress: number,
      now: number,
    ): Promise<PlayerQuestRow | null> => {
      const clamped = Math.max(0, Math.floor(progress));
      const existing = await questsRepo.find(playerId, questId, periodKey);
      if (!existing) {
        await exec.insert(playerQuests).values({
          playerId,
          questId,
          periodKey,
          progress: clamped,
          claimedAt: now,
          updatedAt: now,
        });
        return questsRepo.find(playerId, questId, periodKey);
      }
      const updated = await exec
        .update(playerQuests)
        .set({
          progress: sql`case when ${playerQuests.progress} > ${clamped} then ${playerQuests.progress} else ${clamped} end`,
          claimedAt: now,
          updatedAt: now,
        })
        .where(and(eq(playerQuests.id, existing.id), isNull(playerQuests.claimedAt)))
        .returning();
      return updated[0] ?? null;
    },
  };

  const newbieRepo = {
    listByPlayer: (playerId: string): Promise<PlayerNewbieQuestRow[]> =>
      exec
        .select()
        .from(playerNewbieQuests)
        .where(eq(playerNewbieQuests.playerId, playerId))
        .orderBy(asc(playerNewbieQuests.id)),
    find: async (playerId: string, questId: string): Promise<PlayerNewbieQuestRow | null> => {
      const rows = await exec
        .select()
        .from(playerNewbieQuests)
        .where(and(eq(playerNewbieQuests.playerId, playerId), eq(playerNewbieQuests.questId, questId)))
        .limit(1);
      return rows[0] ?? null;
    },
    upsertProgress: async (
      playerId: string,
      questId: string,
      progress: number,
      now: number,
    ): Promise<void> => {
      const clamped = Math.max(0, Math.floor(progress));
      await exec
        .insert(playerNewbieQuests)
        .values({ playerId, questId, progress: clamped, updatedAt: now })
        .onConflictDoUpdate({
          target: [playerNewbieQuests.playerId, playerNewbieQuests.questId],
          set: {
            progress: sql`case when ${playerNewbieQuests.progress} > ${clamped} then ${playerNewbieQuests.progress} else ${clamped} end`,
            updatedAt: now,
          },
        });
    },
    claim: async (
      playerId: string,
      questId: string,
      progress: number,
      now: number,
    ): Promise<PlayerNewbieQuestRow | null> => {
      const clamped = Math.max(0, Math.floor(progress));
      const existing = await newbieRepo.find(playerId, questId);
      if (!existing) {
        await exec.insert(playerNewbieQuests).values({
          playerId,
          questId,
          progress: clamped,
          claimedAt: now,
          updatedAt: now,
        });
        return newbieRepo.find(playerId, questId);
      }
      const updated = await exec
        .update(playerNewbieQuests)
        .set({
          progress: sql`case when ${playerNewbieQuests.progress} > ${clamped} then ${playerNewbieQuests.progress} else ${clamped} end`,
          claimedAt: now,
          updatedAt: now,
        })
        .where(and(eq(playerNewbieQuests.id, existing.id), isNull(playerNewbieQuests.claimedAt)))
        .returning();
      return updated[0] ?? null;
    },
  };

  const activityRepo = {
    listEvents: (playerId: string, periodKind: string, periodKey: string): Promise<PlayerActivityEventRow[]> =>
      exec
        .select()
        .from(playerActivityEvents)
        .where(
          and(
            eq(playerActivityEvents.playerId, playerId),
            eq(playerActivityEvents.periodKind, periodKind),
            eq(playerActivityEvents.periodKey, periodKey),
          ),
        )
        .orderBy(asc(playerActivityEvents.activityId)),
    incrementEvent: async (
      playerId: string,
      activityId: number,
      periodKind: string,
      periodKey: string,
      delta: number,
      now: number,
    ): Promise<void> => {
      await exec
        .insert(playerActivityEvents)
        .values({
          playerId,
          activityId,
          periodKind,
          periodKey,
          count: Math.max(0, Math.floor(delta)),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [
            playerActivityEvents.playerId,
            playerActivityEvents.activityId,
            playerActivityEvents.periodKind,
            playerActivityEvents.periodKey,
          ],
          set: {
            count: sql`${playerActivityEvents.count} + ${Math.max(0, Math.floor(delta))}`,
            updatedAt: now,
          },
        });
    },
    listClaims: (playerId: string, periodKey: string): Promise<PlayerActivityClaimRow[]> =>
      exec
        .select()
        .from(playerActivityClaims)
        .where(and(eq(playerActivityClaims.playerId, playerId), eq(playerActivityClaims.periodKey, periodKey)))
        .orderBy(asc(playerActivityClaims.id)),
    isClaimed: async (
      playerId: string,
      claimType: string,
      targetId: number,
      periodKey: string,
    ): Promise<boolean> => {
      const rows = await exec
        .select({ id: playerActivityClaims.id })
        .from(playerActivityClaims)
        .where(
          and(
            eq(playerActivityClaims.playerId, playerId),
            eq(playerActivityClaims.claimType, claimType),
            eq(playerActivityClaims.targetId, targetId),
            eq(playerActivityClaims.periodKey, periodKey),
          ),
        )
        .limit(1);
      return rows.length > 0;
    },
    insertClaim: async (row: {
      playerId: string;
      claimType: string;
      targetId: number;
      periodKey: string;
      scoreSnapshot: number;
      rewardsJson: string;
      claimedAt: number;
    }): Promise<boolean> => {
      const inserted = await exec
        .insert(playerActivityClaims)
        .values(row)
        .onConflictDoNothing()
        .returning({ id: playerActivityClaims.id });
      return inserted.length > 0;
    },
  };

  const titlesRepo = {
    listByPlayer: (playerId: string): Promise<PlayerTitleRow[]> =>
      exec.select().from(playerTitles).where(eq(playerTitles.playerId, playerId)).orderBy(asc(playerTitles.titleId)),
    find: async (playerId: string, titleId: number): Promise<PlayerTitleRow | null> => {
      const rows = await exec
        .select()
        .from(playerTitles)
        .where(and(eq(playerTitles.playerId, playerId), eq(playerTitles.titleId, titleId)))
        .limit(1);
      return rows[0] ?? null;
    },
    claim: async (playerId: string, titleId: number, now: number): Promise<boolean> => {
      const inserted = await exec
        .insert(playerTitles)
        .values({ playerId, titleId, claimedAt: now })
        .onConflictDoNothing()
        .returning({ id: playerTitles.id });
      return inserted.length > 0;
    },
    renew: async (playerId: string, titleId: number, now: number): Promise<void> => {
      await exec
        .update(playerTitles)
        .set({ claimedAt: now, equippedAt: null, isEquipped: false })
        .where(and(eq(playerTitles.playerId, playerId), eq(playerTitles.titleId, titleId)));
    },
    equip: async (playerId: string, titleId: number, now: number): Promise<boolean> => {
      const owned = await titlesRepo.find(playerId, titleId);
      if (!owned) return false;
      await exec
        .update(playerTitles)
        .set({ isEquipped: false, equippedAt: null })
        .where(and(eq(playerTitles.playerId, playerId), eq(playerTitles.isEquipped, true)));
      await exec
        .update(playerTitles)
        .set({ isEquipped: true, equippedAt: now })
        .where(and(eq(playerTitles.playerId, playerId), eq(playerTitles.titleId, titleId)));
      return true;
    },
  };

  const mailsRepo = {
    findByIdForPlayer: async (id: string, playerId: string): Promise<PlayerMailRow | null> => {
      const rows = await exec
        .select()
        .from(playerMails)
        .where(and(eq(playerMails.id, id), eq(playerMails.playerId, playerId)))
        .limit(1);
      return rows[0] ?? null;
    },
    findByIdempotency: async (playerId: string, idempotencyKey: string): Promise<PlayerMailRow | null> => {
      const rows = await exec
        .select()
        .from(playerMails)
        .where(and(eq(playerMails.playerId, playerId), eq(playerMails.idempotencyKey, idempotencyKey)))
        .limit(1);
      return rows[0] ?? null;
    },
    insert: async (row: NewPlayerMailRow): Promise<void> => {
      await exec.insert(playerMails).values(row).onConflictDoNothing();
    },
    list: async (
      playerId: string,
      now: number,
      options: { category?: string; page: number; pageSize: number },
    ): Promise<{ rows: PlayerMailRow[]; total: number }> => {
      const base = and(
        eq(playerMails.playerId, playerId),
        or(isNull(playerMails.expiresAt), gt(playerMails.expiresAt, now)),
        ...(options.category ? [eq(playerMails.category, options.category)] : []),
      );
      const offset = (Math.max(1, options.page) - 1) * options.pageSize;
      const [rows, countRows] = await Promise.all([
        exec
          .select()
          .from(playerMails)
          .where(base)
          .orderBy(desc(playerMails.createdAt), desc(playerMails.id))
          .limit(options.pageSize)
          .offset(offset),
        exec.select({ count: sql<number>`count(*)` }).from(playerMails).where(base),
      ]);
      return { rows, total: Number(countRows[0]?.count ?? 0) };
    },
    listAllForPlayer: (playerId: string, now: number): Promise<PlayerMailRow[]> =>
      exec
        .select()
        .from(playerMails)
        .where(
          and(
            eq(playerMails.playerId, playerId),
            or(isNull(playerMails.expiresAt), gt(playerMails.expiresAt, now)),
          ),
        )
        .orderBy(desc(playerMails.createdAt), desc(playerMails.id)),
    countUnread: async (playerId: string, now: number): Promise<number> => {
      const rows = await exec
        .select({ count: sql<number>`count(*)` })
        .from(playerMails)
        .where(
          and(
            eq(playerMails.playerId, playerId),
            eq(playerMails.isRead, false),
            or(isNull(playerMails.expiresAt), gt(playerMails.expiresAt, now)),
          ),
        );
      return Number(rows[0]?.count ?? 0);
    },
    markRead: async (id: string, playerId: string): Promise<PlayerMailRow | null> => {
      await exec
        .update(playerMails)
        .set({ isRead: true })
        .where(and(eq(playerMails.id, id), eq(playerMails.playerId, playerId)));
      return mailsRepo.findByIdForPlayer(id, playerId);
    },
    claim: async (id: string, playerId: string, now: number): Promise<PlayerMailRow | null> => {
      const updated = await exec
        .update(playerMails)
        .set({ isRead: true, isClaimed: true, claimedAt: now })
        .where(
          and(
            eq(playerMails.id, id),
            eq(playerMails.playerId, playerId),
            eq(playerMails.isClaimed, false),
          ),
        )
        .returning();
      return updated[0] ?? null;
    },
    deleteExpired: async (playerId: string, now: number): Promise<number> => {
      const deleted = await exec
        .delete(playerMails)
        .where(
          and(
            eq(playerMails.playerId, playerId),
            sql`${playerMails.expiresAt} is not null`,
            lte(playerMails.expiresAt, now),
          ),
        )
        .returning({ id: playerMails.id });
      return deleted.length;
    },
    deleteReadCompleted: async (playerId: string): Promise<number> => {
      const deleted = await exec
        .delete(playerMails)
        .where(
          and(
            eq(playerMails.playerId, playerId),
            eq(playerMails.isRead, true),
            or(eq(playerMails.isClaimed, true), eq(playerMails.attachmentsJson, '[]')),
          ),
        )
        .returning({ id: playerMails.id });
      return deleted.length;
    },
  };

  const rewardLedgerRepo = {
    insertIfAbsent: async (row: {
      playerId: string;
      sourceType: string;
      sourceId: string;
      idempotencyKey: string;
      rewardsJson: string;
      createdAt: number;
    }): Promise<boolean> => {
      const inserted = await exec
        .insert(rewardLedger)
        .values(row)
        .onConflictDoNothing()
        .returning({ id: rewardLedger.id });
      return inserted.length > 0;
    },
    listByPlayer: (playerId: string): Promise<RewardLedgerRow[]> =>
      exec.select().from(rewardLedger).where(eq(rewardLedger.playerId, playerId)).orderBy(asc(rewardLedger.id)),
  };

  return {
    quests: questsRepo,
    newbieQuests: newbieRepo,
    activity: activityRepo,
    titles: titlesRepo,
    mails: mailsRepo,
    rewardLedger: rewardLedgerRepo,
  };
}
