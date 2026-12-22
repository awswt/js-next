/**
 * Phase 5 数据访问仓库：装备实例、护符实例、碎片、图鉴、星灵/科技/灵兽、神将榜、聊天。
 * 所有方法在调用方的事务执行器上运行；路由层不直接拼 SQL。
 */
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { DbExecutor } from './client.js';
import { getActiveSchemaDialect } from './schema.js';
import {
  arenaClaims,
  arenaNpcRanks,
  arenaRankings,
  battleReplays,
  chatMessages,
  playerAmulets,
  playerEquipment,
  playerFormations,
  playerFragments,
  playerHeroes,
  playerInventory,
  playerMaze,
  playerTechSpirit,
  playerWelfare,
  playerYabiao,
  players,
} from './schema.js';

type EquipmentInsert = typeof playerEquipment.$inferInsert;
type EquipmentUpdate = Partial<Omit<EquipmentInsert, 'id' | 'playerId'>>;

export function createPhase5Repositories(exec: DbExecutor) {
  const fragmentsRepo = {
    listByPlayer: (playerId: string) =>
      exec.select().from(playerFragments).where(eq(playerFragments.playerId, playerId)).orderBy(asc(playerFragments.id)),
    add: async (playerId: string, templateId: string, delta: number, now: number): Promise<number> => {
      const existing = await fragmentsRepo.findByPlayerTemplate(playerId, templateId);
      if (existing) {
        const next = Math.max(0, existing.quantity + delta);
        await exec.update(playerFragments).set({ quantity: next, updatedAt: now }).where(eq(playerFragments.id, existing.id));
        return next;
      }
      if (delta <= 0) return 0;
      await exec.insert(playerFragments).values({ playerId, templateId, quantity: delta, updatedAt: now });
      return delta;
    },
    findByPlayerTemplate: async (playerId: string, templateId: string) => {
      const rows = await exec
        .select()
        .from(playerFragments)
        .where(and(eq(playerFragments.playerId, playerId), eq(playerFragments.templateId, templateId)))
        .limit(1);
      return rows[0] ?? null;
    },
  };

  const equipmentRepo = {
    listByPlayer: (playerId: string) =>
      exec.select().from(playerEquipment).where(eq(playerEquipment.playerId, playerId)).orderBy(asc(playerEquipment.createdAt), asc(playerEquipment.id)),
    findById: async (playerId: string, id: string) => {
      const rows = await exec
        .select()
        .from(playerEquipment)
        .where(and(eq(playerEquipment.playerId, playerId), eq(playerEquipment.id, id)))
        .limit(1);
      return rows[0] ?? null;
    },
    insert: async (row: EquipmentInsert) => {
      await exec.insert(playerEquipment).values(row);
      return { ...row };
    },
    update: async (playerId: string, id: string, patch: EquipmentUpdate) => {
      await exec
        .update(playerEquipment)
        .set(patch)
        .where(and(eq(playerEquipment.playerId, playerId), eq(playerEquipment.id, id)));
    },
    remove: async (playerId: string, id: string) => {
      await exec.delete(playerEquipment).where(and(eq(playerEquipment.playerId, playerId), eq(playerEquipment.id, id)));
    },
  };

  const amuletsRepo = {
    listByPlayer: (playerId: string) =>
      exec.select().from(playerAmulets).where(eq(playerAmulets.playerId, playerId)).orderBy(asc(playerAmulets.createdAt), asc(playerAmulets.id)),
    findById: async (playerId: string, id: string) => {
      const rows = await exec
        .select()
        .from(playerAmulets)
        .where(and(eq(playerAmulets.playerId, playerId), eq(playerAmulets.id, id)))
        .limit(1);
      return rows[0] ?? null;
    },
    insert: async (row: typeof playerAmulets.$inferInsert) => {
      await exec.insert(playerAmulets).values(row);
      return { ...row };
    },
    update: async (playerId: string, id: string, patch: { equippedHeroId?: string | null }) => {
      await exec
        .update(playerAmulets)
        .set(patch)
        .where(and(eq(playerAmulets.playerId, playerId), eq(playerAmulets.id, id)));
    },
  };

  const welfareRepo = {
    findByPlayerId: async (playerId: string) => {
      const rows = await exec.select().from(playerWelfare).where(eq(playerWelfare.playerId, playerId)).limit(1);
      return rows[0] ?? null;
    },
    upsert: async (playerId: string, claimedAchievementIdsJson: string, now: number) => {
      const existing = await welfareRepo.findByPlayerId(playerId);
      if (existing) {
        await exec
          .update(playerWelfare)
          .set({ claimedAchievementIdsJson, updatedAt: now })
          .where(eq(playerWelfare.playerId, playerId));
      } else {
        await exec.insert(playerWelfare).values({ playerId, claimedAchievementIdsJson, updatedAt: now });
      }
    },
  };

  const mazeRepo = {
    findByPlayerId: async (playerId: string) => {
      const rows = await exec.select().from(playerMaze).where(eq(playerMaze.playerId, playerId)).limit(1);
      return rows[0] ?? null;
    },
    upsert: async (row: typeof playerMaze.$inferInsert) => {
      const existing = await mazeRepo.findByPlayerId(row.playerId);
      if (existing) {
        await exec
          .update(playerMaze)
          .set({ dateKey: row.dateKey, seed: row.seed, stateJson: row.stateJson, updatedAt: row.updatedAt })
          .where(eq(playerMaze.playerId, row.playerId));
      } else {
        await exec.insert(playerMaze).values(row);
      }
    },
  };

  const yabiaoRepo = {
    findByPlayerId: async (playerId: string) => {
      const rows = await exec.select().from(playerYabiao).where(eq(playerYabiao.playerId, playerId)).limit(1);
      return rows[0] ?? null;
    },
    upsert: async (row: typeof playerYabiao.$inferInsert) => {
      const existing = await yabiaoRepo.findByPlayerId(row.playerId);
      if (existing) {
        const { playerId: _ignored, ...patch } = row;
        await exec.update(playerYabiao).set(patch).where(eq(playerYabiao.playerId, row.playerId));
      } else {
        await exec.insert(playerYabiao).values(row);
      }
    },
    listEscorting: () =>
      exec
        .select({
          playerId: playerYabiao.playerId,
          status: playerYabiao.status,
          qualityId: playerYabiao.qualityId,
          startedAt: playerYabiao.startedAt,
          endsAt: playerYabiao.endsAt,
          rewardCopper: playerYabiao.rewardCopper,
          raidsReceivedToday: playerYabiao.raidsReceivedToday,
          name: players.name,
          level: players.level,
          combatPower: players.combatPower,
        })
        .from(playerYabiao)
        .innerJoin(players, eq(playerYabiao.playerId, players.id))
        .where(eq(playerYabiao.status, 'ESCORTING'))
        .orderBy(asc(playerYabiao.endsAt)),
  };

  const arenaRepo = {
    ensureNpcRanks: async (npcs: readonly { id: string; rank: number }[], now: number) => {
      const existing = await arenaRepo.listNpcRanks();
      const ids = new Set(existing.map((row) => row.npcId));
      for (const npc of npcs) {
        if (!ids.has(npc.id)) await exec.insert(arenaNpcRanks).values({ npcId: npc.id, rank: npc.rank, updatedAt: now });
      }
    },
    listNpcRanks: () => exec.select().from(arenaNpcRanks).orderBy(asc(arenaNpcRanks.rank)),
    findNpcRankForUpdate: async (npcId: string) => {
      if (getActiveSchemaDialect() === 'postgres') {
        const pgExec = exec as unknown as { execute(query: ReturnType<typeof sql>): Promise<unknown> };
        await pgExec.execute(sql`select 1 from ${arenaNpcRanks} where ${arenaNpcRanks.npcId} = ${npcId} for update`);
      }
      const rows = await exec.select().from(arenaNpcRanks).where(eq(arenaNpcRanks.npcId, npcId)).limit(1);
      return rows[0] ?? null;
    },
    updateNpcRank: async (npcId: string, rank: number, now: number) => {
      await exec.update(arenaNpcRanks).set({ rank, updatedAt: now }).where(eq(arenaNpcRanks.npcId, npcId));
    },
    findByPlayerId: async (playerId: string) => {
      const rows = await exec.select().from(arenaRankings).where(eq(arenaRankings.playerId, playerId)).limit(1);
      return rows[0] ?? null;
    },
    listEntries: () =>
      exec
        .select({
          playerId: arenaRankings.playerId,
          rank: arenaRankings.rank,
          combatPower: arenaRankings.combatPower,
          defenseFormationJson: arenaRankings.defenseFormationJson,
          updatedAt: arenaRankings.updatedAt,
          name: players.name,
          level: players.level,
        })
        .from(arenaRankings)
        .innerJoin(players, eq(arenaRankings.playerId, players.id))
        .orderBy(asc(arenaRankings.rank)),
    maxRank: async (): Promise<number> => {
      const [playerMax] = await exec.select({ value: sql<number>`coalesce(max(${arenaRankings.rank}), 0)` }).from(arenaRankings);
      const [npcMax] = await exec.select({ value: sql<number>`coalesce(max(${arenaNpcRanks.rank}), 0)` }).from(arenaNpcRanks);
      return Math.max(Number(playerMax?.value ?? 0), Number(npcMax?.value ?? 0));
    },
    insertEntry: async (row: typeof arenaRankings.$inferInsert) => {
      await exec.insert(arenaRankings).values(row);
    },
    updateEntry: async (playerId: string, patch: Partial<Pick<typeof arenaRankings.$inferInsert, 'rank' | 'defenseFormationJson' | 'combatPower' | 'updatedAt'>>) => {
      await exec.update(arenaRankings).set(patch).where(eq(arenaRankings.playerId, playerId));
    },
    findClaim: async (playerId: string, claimDate: string) => {
      const rows = await exec
        .select()
        .from(arenaClaims)
        .where(and(eq(arenaClaims.playerId, playerId), eq(arenaClaims.claimDate, claimDate)))
        .limit(1);
      return rows[0] ?? null;
    },
    insertClaim: async (row: typeof arenaClaims.$inferInsert) => {
      await exec.insert(arenaClaims).values(row);
    },
  };

  const replayRepo = {
    insert: async (row: typeof battleReplays.$inferInsert) => {
      await exec.insert(battleReplays).values(row);
    },
    listArenaByPlayer: (playerId: string, limit: number) =>
      exec
        .select()
        .from(battleReplays)
        .where(and(eq(battleReplays.playerId, playerId), eq(battleReplays.stageId, 'arena')))
        .orderBy(desc(battleReplays.createdAt))
        .limit(limit),
  };

  const chatRepo = {
    insertMessage: async (row: typeof chatMessages.$inferInsert) => {
      const inserted = await exec.insert(chatMessages).values(row).returning();
      const saved = inserted[0];
      if (!saved) throw new Error('chat message insert returned no row');
      return saved;
    },
    listRecentAsc: async (channel: string, limit: number) => {
      const rows = await exec
        .select()
        .from(chatMessages)
        .where(eq(chatMessages.channel, channel))
        .orderBy(desc(chatMessages.id))
        .limit(limit);
      return rows.reverse();
    },
  };

  const growthRepo = {
    getTechSpirit: async (playerId: string) => {
      const rows = await exec.select().from(playerTechSpirit).where(eq(playerTechSpirit.playerId, playerId)).limit(1);
      return rows[0] ?? null;
    },
    upsertTechSpirit: async (playerId: string, techLevelsJson: string, starSpiritNodesJson: string, now: number) => {
      const existing = await growthRepo.getTechSpirit(playerId);
      if (existing) {
        await exec
          .update(playerTechSpirit)
          .set({ techLevelsJson, starSpiritNodesJson, updatedAt: now })
          .where(eq(playerTechSpirit.playerId, playerId));
      } else {
        await exec.insert(playerTechSpirit).values({ playerId, techLevelsJson, starSpiritNodesJson, updatedAt: now });
      }
    },
    upsertDefenseFormationRow: async (playerId: string, slots: readonly string[], now: number) => {
      const patch: Record<string, string | number | null> = { updatedAt: now };
      for (let i = 0; i < 9; i += 1) patch[`slot${i}`] = slots[i] ?? null;
      const existing = await exec.select().from(playerFormations).where(eq(playerFormations.playerId, playerId)).limit(1);
      if (existing.length > 0) {
        await exec.update(playerFormations).set(patch).where(eq(playerFormations.playerId, playerId));
      } else {
        await exec.insert(playerFormations).values({ playerId, ...patch } as typeof playerFormations.$inferInsert);
      }
    },
    getFormationRow: async (playerId: string) => {
      const rows = await exec.select().from(playerFormations).where(eq(playerFormations.playerId, playerId)).limit(1);
      return rows[0] ?? null;
    },
    updateInventoryQuantity: async (playerId: string, rowId: number, quantity: number, now: number) => {
      await exec
        .update(playerInventory)
        .set({ quantity, updatedAt: now })
        .where(and(eq(playerInventory.playerId, playerId), eq(playerInventory.id, rowId)));
    },
    deleteInventoryRow: async (playerId: string, rowId: number) => {
      await exec.delete(playerInventory).where(and(eq(playerInventory.playerId, playerId), eq(playerInventory.id, rowId)));
    },
  };

  return { fragments: fragmentsRepo, equipment: equipmentRepo, amulets: amuletsRepo, welfare: welfareRepo, maze: mazeRepo, yabiao: yabiaoRepo, arena: arenaRepo, replay: replayRepo, chat: chatRepo, growth: growthRepo };
}

export type Phase5Repositories = ReturnType<typeof createPhase5Repositories>;

/** 把 slot0..slot8 数组转成只读的合成阵型行（不写库，仅用于战力计算）。 */
export function syntheticFormationRow(
  playerId: string,
  heroIdsBySlot: readonly (string | null)[],
  updatedAt: number,
  options: { formationTemplateId?: string; luoshuLevel?: number } = {},
) {
  return {
    playerId,
    slot0: heroIdsBySlot[0] ?? null,
    slot1: heroIdsBySlot[1] ?? null,
    slot2: heroIdsBySlot[2] ?? null,
    slot3: heroIdsBySlot[3] ?? null,
    slot4: heroIdsBySlot[4] ?? null,
    slot5: heroIdsBySlot[5] ?? null,
    slot6: heroIdsBySlot[6] ?? null,
    slot7: heroIdsBySlot[7] ?? null,
    slot8: heroIdsBySlot[8] ?? null,
    formationTemplateId: options.formationTemplateId ?? '1',
    luoshuLevel: options.luoshuLevel ?? 0,
    updatedAt,
  };
}
export { playerHeroes, playerInventory };
