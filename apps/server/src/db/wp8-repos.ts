/**
 * Phase 9 WP8 repositories. All queries run on the caller's transaction executor.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { DbExecutor } from './client.js';
import {
  playerBookCopy,
  playerDivineGeneral,
  playerGeneralBook,
  playerGeneralStar,
  playerGeneralUpgrades,
  playerShengjieCards,
  type PlayerBookCopyRow,
  type PlayerDivineGeneralRow,
  type PlayerGeneralBookRow,
  type PlayerGeneralStarRow,
  type PlayerGeneralUpgradeRow,
  type PlayerShengjieCardRow,
} from './schema.js';

type GeneralBookInsert = typeof playerGeneralBook.$inferInsert;
type GeneralStarInsert = typeof playerGeneralStar.$inferInsert;
type ShengjieCardInsert = typeof playerShengjieCards.$inferInsert;
type DivineGeneralInsert = typeof playerDivineGeneral.$inferInsert;
type GeneralUpgradeInsert = typeof playerGeneralUpgrades.$inferInsert;
type BookCopyInsert = typeof playerBookCopy.$inferInsert;

async function first<T>(rows: Promise<T[]>): Promise<T | null> {
  return (await rows)[0] ?? null;
}

export function createWp8Repositories(exec: DbExecutor) {
  const generalBook = {
    listByPlayer: (playerId: string): Promise<PlayerGeneralBookRow[]> =>
      exec
        .select()
        .from(playerGeneralBook)
        .where(eq(playerGeneralBook.playerId, playerId))
        .orderBy(asc(playerGeneralBook.id)),
    findByPlayerBook: (playerId: string, bookId: string): Promise<PlayerGeneralBookRow | null> =>
      first(
        exec
          .select()
          .from(playerGeneralBook)
          .where(
            and(
              eq(playerGeneralBook.playerId, playerId),
              eq(playerGeneralBook.bookId, bookId),
            ),
          )
          .limit(1),
      ),
    insert: async (row: GeneralBookInsert): Promise<PlayerGeneralBookRow> => {
      const inserted = await exec.insert(playerGeneralBook).values(row).returning();
      return inserted[0] as PlayerGeneralBookRow;
    },
    deploy: async (
      playerId: string,
      bookId: string,
      slot: number | null,
      now: number,
    ): Promise<PlayerGeneralBookRow | null> => {
      if (slot !== null) {
        await exec
          .update(playerGeneralBook)
          .set({ deployedSlot: null, updatedAt: now })
          .where(
            and(
              eq(playerGeneralBook.playerId, playerId),
              eq(playerGeneralBook.deployedSlot, slot),
            ),
          );
      }
      await exec
        .update(playerGeneralBook)
        .set({ deployedSlot: slot, updatedAt: now })
        .where(
          and(
            eq(playerGeneralBook.playerId, playerId),
            eq(playerGeneralBook.bookId, bookId),
          ),
        );
      return generalBook.findByPlayerBook(playerId, bookId);
    },
  };

  const generalStar = {
    findByPlayerId: (playerId: string): Promise<PlayerGeneralStarRow | null> =>
      first(
        exec
          .select()
          .from(playerGeneralStar)
          .where(eq(playerGeneralStar.playerId, playerId))
          .limit(1),
      ),
    upsert: async (row: GeneralStarInsert): Promise<void> => {
      const { playerId: _playerId, ...patch } = row;
      await exec
        .insert(playerGeneralStar)
        .values(row)
        .onConflictDoUpdate({ target: playerGeneralStar.playerId, set: patch });
    },
  };

  const shengjieCards = {
    listByPlayer: (playerId: string): Promise<PlayerShengjieCardRow[]> =>
      exec
        .select()
        .from(playerShengjieCards)
        .where(eq(playerShengjieCards.playerId, playerId))
        .orderBy(asc(playerShengjieCards.createdAt), asc(playerShengjieCards.id)),
    findById: (playerId: string, cardId: string): Promise<PlayerShengjieCardRow | null> =>
      first(
        exec
          .select()
          .from(playerShengjieCards)
          .where(
            and(
              eq(playerShengjieCards.playerId, playerId),
              eq(playerShengjieCards.id, cardId),
            ),
          )
          .limit(1),
      ),
    listByTemplate: (playerId: string, templateId: string): Promise<PlayerShengjieCardRow[]> =>
      exec
        .select()
        .from(playerShengjieCards)
        .where(
          and(
            eq(playerShengjieCards.playerId, playerId),
            eq(playerShengjieCards.templateId, templateId),
          ),
        )
        .orderBy(asc(playerShengjieCards.createdAt), asc(playerShengjieCards.id)),
    countBySourceDate: async (
      playerId: string,
      source: string,
      dateKey: string,
    ): Promise<number> => {
      const rows = await exec
        .select({ id: playerShengjieCards.id })
        .from(playerShengjieCards)
        .where(
          and(
            eq(playerShengjieCards.playerId, playerId),
            eq(playerShengjieCards.source, source),
            eq(playerShengjieCards.acquiredDateKey, dateKey),
          ),
        );
      return rows.length;
    },
    insert: async (row: ShengjieCardInsert): Promise<PlayerShengjieCardRow> => {
      const inserted = await exec.insert(playerShengjieCards).values(row).returning();
      return inserted[0] as PlayerShengjieCardRow;
    },
    updateUpgradeId: async (
      playerId: string,
      cardId: string,
      upgradeId: number,
      now: number,
    ): Promise<void> => {
      await exec
        .update(playerShengjieCards)
        .set({ upgradeId, updatedAt: now })
        .where(
          and(
            eq(playerShengjieCards.playerId, playerId),
            eq(playerShengjieCards.id, cardId),
          ),
        );
    },
    remove: async (playerId: string, cardId: string): Promise<void> => {
      await exec
        .delete(playerShengjieCards)
        .where(
          and(
            eq(playerShengjieCards.playerId, playerId),
            eq(playerShengjieCards.id, cardId),
          ),
        );
    },
  };

  const divineGeneral = {
    findByPlayerId: (playerId: string): Promise<PlayerDivineGeneralRow | null> =>
      first(
        exec
          .select()
          .from(playerDivineGeneral)
          .where(eq(playerDivineGeneral.playerId, playerId))
          .limit(1),
      ),
    upsert: async (row: DivineGeneralInsert): Promise<void> => {
      const { playerId: _playerId, ...patch } = row;
      await exec
        .insert(playerDivineGeneral)
        .values(row)
        .onConflictDoUpdate({ target: playerDivineGeneral.playerId, set: patch });
    },
  };

  const generalUpgrades = {
    listByPlayer: (playerId: string): Promise<PlayerGeneralUpgradeRow[]> =>
      exec
        .select()
        .from(playerGeneralUpgrades)
        .where(eq(playerGeneralUpgrades.playerId, playerId))
        .orderBy(asc(playerGeneralUpgrades.generalId)),
    findByPlayerGeneral: async (
      playerId: string,
      generalId: string,
    ): Promise<PlayerGeneralUpgradeRow | null> =>
      first(
        exec
          .select()
          .from(playerGeneralUpgrades)
          .where(
            and(
              eq(playerGeneralUpgrades.playerId, playerId),
              eq(playerGeneralUpgrades.generalId, generalId),
            ),
          )
          .limit(1),
      ),
    upsert: async (row: GeneralUpgradeInsert): Promise<void> => {
      const existing = await generalUpgrades.findByPlayerGeneral(row.playerId, row.generalId);
      if (existing) {
        await exec
          .update(playerGeneralUpgrades)
          .set({ level: row.level, exp: row.exp, updatedAt: row.updatedAt })
          .where(eq(playerGeneralUpgrades.id, existing.id));
      } else {
        await exec.insert(playerGeneralUpgrades).values(row);
      }
    },
  };

  const bookCopy = {
    findByPlayerId: (playerId: string): Promise<PlayerBookCopyRow | null> =>
      first(
        exec
          .select()
          .from(playerBookCopy)
          .where(eq(playerBookCopy.playerId, playerId))
          .limit(1),
      ),
    upsert: async (row: BookCopyInsert): Promise<void> => {
      const { playerId: _playerId, ...patch } = row;
      await exec
        .insert(playerBookCopy)
        .values(row)
        .onConflictDoUpdate({ target: playerBookCopy.playerId, set: patch });
    },
  };

  return {
    generalBook,
    generalStar,
    shengjieCards,
    divineGeneral,
    generalUpgrades,
    bookCopy,
  };
}

export type Wp8Repositories = ReturnType<typeof createWp8Repositories>;
