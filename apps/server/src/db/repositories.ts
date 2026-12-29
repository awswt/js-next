/**
 * Repository 层：全部数据访问唯一入口（路由/服务不直接写 SQL 或 query builder）。
 * 所有方法均运行在调用方提供的数据库执行器（Database 或事务 tx）上。
 */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { DbExecutor } from './client.js';
import { createPhase5Repositories } from './phase5-repos.js';
import { createP7Repositories } from './p7-artifact-gem.schema.js';
import { createQuestMailRepositories } from './quests-mail-repos.js';
import { createWp7Repositories } from './wp7-repositories.js';
import { createWp8Repositories } from './wp8-repos.js';
import { createWp9Repositories } from './wp9-hero-systems.schema.js';
import { createWp10Repositories } from './wp10-equipment-tech.schema.js';
import { createWp15Repositories } from './wp15-repos.js';
import { createWp14aRepositories } from './wp14a-repos.js';
import { createOnboardingRepository } from './p96-onboarding.schema.js';
import { recordPlayerConsumeInTx, type P97ConsumeLedgerResult } from '../services/p97-consume-ledger.js';
import {
  arenaRankings,
  battleReplays,
  cdkCodes,
  cdkRedemptions,
  chatMessages,
  formationSetHeroes,
  formationSets,
  playerBuildings,
  playerCampaign,
  playerCampaignBountyClaims,
  playerCampaignChestClaims,
  playerCampaignConditionResults,
  playerCampaignStarClaims,
  playerCityEvents,
  p9Wp12CodexPieces,
  p9Wp13GuildTechs,
  p9Wp13GuildMembers,
  playerFormations,
  playerHeroes,
  playerInventory,
  playerMainHeroForms,
  playerMainHeroSkills,
  playerMainHeroTalents,
  playerMainHeroCurrencies,
  playerSpiritState,
  playerTechSpirit,
  players,
  users,
  vipClaims,
  type ArenaRankingRow,
  type BattleReplayRow,
  type CdkCodeRow,
  type CdkRedemptionRow,
  type ChatMessageRow,
  type FormationSetHeroRow,
  type FormationSetRow,
  type NewFormationSetHeroRow,
  type NewFormationSetRow,
  type NewCdkCodeRow,
  type NewCdkRedemptionRow,
  type NewPlayerBuildingRow,
  type NewPlayerCampaignBountyClaimRow,
  type NewPlayerCampaignChestClaimRow,
  type NewPlayerCampaignConditionResultRow,
  type NewPlayerCampaignStarClaimRow,
  type NewPlayerCityEventRow,
  type NewPlayerHeroRow,
  type NewPlayerRow,
  type NewUserRow,
  type PlayerBuildingRow,
  type PlayerCampaignBountyClaimRow,
  type PlayerCampaignRow,
  type PlayerCampaignChestClaimRow,
  type PlayerCampaignConditionResultRow,
  type PlayerCampaignStarClaimRow,
  type PlayerCityEventRow,
  type PlayerFormationRow,
  type PlayerHeroRow,
  type PlayerInventoryRow,
  type PlayerMainHeroFormRow,
  type PlayerMainHeroSkillRow,
  type PlayerMainHeroTalentRow,
  type PlayerMainHeroCurrencyRow,
  type PlayerSpiritStateRow,
  type PlayerRow,
  type PlayerTechSpiritRow,
  type UserRow,
  type VipClaimRow,
} from './schema.js';
import { getActiveSchemaDialect } from './schema.js';

type PlayerPatch = Partial<Omit<NewPlayerRow, 'id'>>;
type BuildingPatch = Partial<Omit<NewPlayerBuildingRow, 'id' | 'playerId'>>;
type HeroPatch = Partial<Omit<NewPlayerHeroRow, 'id' | 'playerId'>>;
type EventPatch = Partial<Omit<NewPlayerCityEventRow, 'id' | 'playerId'>>;
type CampaignPatch = Partial<Omit<PlayerCampaignRow, 'id' | 'playerId' | 'stageId'>>;
type ConditionResultPatch = Partial<
  Omit<NewPlayerCampaignConditionResultRow, 'id' | 'playerId' | 'stageId' | 'conditionId'>
>;

function first<T>(rows: T[]): T | null {
  return rows[0] ?? null;
}

async function lockRowForUpdate(exec: DbExecutor, table: typeof users | typeof players, id: string): Promise<void> {
  if (getActiveSchemaDialect() !== 'postgres') return;
  // DbExecutor 的静态类型沿用 libSQL；PostgreSQL 事务运行时是 NodePgDatabase/tx（提供 execute）。
  const pgExec = exec as unknown as { execute(query: ReturnType<typeof sql>): Promise<unknown> };
  await pgExec.execute(sql`select 1 from ${table} where ${table.id} = ${id} for update`);
}

/** 供跨玩家事务按固定顺序先锁玩家行，再读写奖励、镖车或排名。 */
export async function lockPlayerRowForUpdate(exec: DbExecutor, playerId: string): Promise<void> {
  await lockRowForUpdate(exec, players, playerId);
}

export function createRepositories(exec: DbExecutor) {
  const usersRepo = {
    async findById(id: string): Promise<UserRow | null> {
      return first(await exec.select().from(users).where(eq(users.id, id)).limit(1));
    },
    async findByIdForUpdate(id: string): Promise<UserRow | null> {
      await lockRowForUpdate(exec, users, id);
      return first(await exec.select().from(users).where(eq(users.id, id)).limit(1));
    },
    async findByUsername(username: string): Promise<UserRow | null> {
      return first(await exec.select().from(users).where(eq(users.username, username)).limit(1));
    },
    async create(row: NewUserRow): Promise<void> {
      await exec.insert(users).values(row);
    },
    async update(id: string, patch: Partial<Omit<NewUserRow, 'id'>>): Promise<void> {
      await exec.update(users).set(patch).where(eq(users.id, id));
    },
  };

  const playersRepo = {
    /** 普通读取不加锁；只读资料、战斗快照与跨玩家对手查询不得因此阻塞或制造锁环。 */
    async findById(id: string): Promise<PlayerRow | null> {
      return first(await exec.select().from(players).where(eq(players.id, id)).limit(1));
    },
    /**
     * 事务内锁定玩家行后再读取最新余额。
     * PostgreSQL 的 SELECT ... FOR UPDATE 会串行化同一玩家的并发奖励结算，避免读改写丢失；
     * SQLite 写事务本身由数据库串行化，无需也不支持该子句。
     */
    async findByIdForUpdate(id: string): Promise<PlayerRow | null> {
      await lockRowForUpdate(exec, players, id);
      return first(await exec.select().from(players).where(eq(players.id, id)).limit(1));
    },
    async findByUserId(userId: string): Promise<PlayerRow | null> {
      return first(await exec.select().from(players).where(eq(players.userId, userId)).limit(1));
    },
    async create(row: NewPlayerRow): Promise<void> {
      await exec.insert(players).values(row);
    },
    async update(id: string, patch: PlayerPatch): Promise<void> {
      await exec.update(players).set(patch).where(eq(players.id, id));
    },
    /** 后台 VIP 门槛变更时按稳定主键顺序逐行加锁重算，避免与奖励结算互相覆盖。 */
    async listAllIds(): Promise<string[]> {
      const rows = await exec.select({ id: players.id }).from(players).orderBy(asc(players.id));
      return rows.map((row) => row.id);
    },
    async listRecentWithUsers(limit = 100): Promise<
      Array<{
        playerId: string;
        userId: string;
        username: string;
        isGuest: boolean;
        name: string;
        level: number;
        vipLevel: number;
        vipGrowth: number;
        copper: number;
        gold: number;
        spirit: number;
        stamina: number;
        updatedAt: number;
      }>
    > {
      return exec
        .select({
          playerId: players.id,
          userId: players.userId,
          username: users.username,
          isGuest: users.isGuest,
          name: players.name,
          level: players.level,
          vipLevel: players.vipLevel,
          vipGrowth: players.vipGrowth,
          copper: players.copper,
          gold: players.gold,
          spirit: players.spirit,
          stamina: players.stamina,
          updatedAt: players.updatedAt,
        })
        .from(players)
        .innerJoin(users, eq(players.userId, users.id))
        .orderBy(desc(players.updatedAt))
        .limit(limit);
    },
  };

  const buildingsRepo = {
    async listByPlayer(playerId: string): Promise<PlayerBuildingRow[]> {
      return exec.select().from(playerBuildings).where(eq(playerBuildings.playerId, playerId)).orderBy(asc(playerBuildings.id));
    },
    async findByPlayerAndType(playerId: string, buildingType: string): Promise<PlayerBuildingRow | null> {
      return first(
        await exec
          .select()
          .from(playerBuildings)
          .where(and(eq(playerBuildings.playerId, playerId), eq(playerBuildings.buildingType, buildingType)))
          .limit(1),
      );
    },
    async createMany(rows: NewPlayerBuildingRow[]): Promise<void> {
      if (rows.length === 0) return;
      await exec.insert(playerBuildings).values(rows);
    },
    async update(id: number, patch: BuildingPatch): Promise<void> {
      await exec.update(playerBuildings).set(patch).where(eq(playerBuildings.id, id));
    },
  };

  const heroesRepo = {
    async listByPlayer(playerId: string): Promise<PlayerHeroRow[]> {
      return exec.select().from(playerHeroes).where(eq(playerHeroes.playerId, playerId)).orderBy(asc(playerHeroes.createdAt), asc(playerHeroes.id));
    },
    async findById(id: string): Promise<PlayerHeroRow | null> {
      return first(await exec.select().from(playerHeroes).where(eq(playerHeroes.id, id)).limit(1));
    },
    async findByPlayerAndTemplate(playerId: string, templateId: string): Promise<PlayerHeroRow | null> {
      return first(
        await exec
          .select()
          .from(playerHeroes)
          .where(and(eq(playerHeroes.playerId, playerId), eq(playerHeroes.templateId, templateId)))
          .limit(1),
      );
    },
    async createMany(rows: NewPlayerHeroRow[]): Promise<void> {
      if (rows.length === 0) return;
      await exec.insert(playerHeroes).values(rows);
    },
    async update(id: string, patch: HeroPatch): Promise<void> {
      await exec.update(playerHeroes).set(patch).where(eq(playerHeroes.id, id));
    },
  };

  const formationsRepo = {
    async findByPlayerId(playerId: string): Promise<PlayerFormationRow | null> {
      return first(await exec.select().from(playerFormations).where(eq(playerFormations.playerId, playerId)).limit(1));
    },
    async upsert(
      playerId: string,
      slots: ReadonlyArray<string | null>,
      now: number,
      options: { formationTemplateId?: string; luoshuLevel?: number } = {},
    ): Promise<void> {
      const values = {
        playerId,
        slot0: slots[0] ?? null,
        slot1: slots[1] ?? null,
        slot2: slots[2] ?? null,
        slot3: slots[3] ?? null,
        slot4: slots[4] ?? null,
        slot5: slots[5] ?? null,
        slot6: slots[6] ?? null,
        slot7: slots[7] ?? null,
        slot8: slots[8] ?? null,
        ...(options.formationTemplateId !== undefined ? { formationTemplateId: options.formationTemplateId } : {}),
        ...(options.luoshuLevel !== undefined ? { luoshuLevel: options.luoshuLevel } : {}),
        updatedAt: now,
      };
      await exec.insert(playerFormations).values(values).onConflictDoUpdate({
        target: playerFormations.playerId,
        set: {
          slot0: values.slot0,
          slot1: values.slot1,
          slot2: values.slot2,
          slot3: values.slot3,
          slot4: values.slot4,
          slot5: values.slot5,
          slot6: values.slot6,
          slot7: values.slot7,
          slot8: values.slot8,
          ...(options.formationTemplateId !== undefined ? { formationTemplateId: options.formationTemplateId } : {}),
          ...(options.luoshuLevel !== undefined ? { luoshuLevel: options.luoshuLevel } : {}),
          updatedAt: now,
        },
      });
    },
    async updateConfig(
      playerId: string,
      patch: { formationTemplateId?: string; luoshuLevel?: number },
      now: number,
    ): Promise<void> {
      const existing = await formationsRepo.findByPlayerId(playerId);
      if (existing) {
        await exec
          .update(playerFormations)
          .set({ ...patch, updatedAt: now })
          .where(eq(playerFormations.playerId, playerId));
      } else {
        await exec.insert(playerFormations).values({
          playerId,
          formationTemplateId: patch.formationTemplateId ?? '1',
          luoshuLevel: patch.luoshuLevel ?? 0,
          updatedAt: now,
        });
      }
    },
  };

  const formationSetsRepo = {
    async listByPlayer(playerId: string): Promise<FormationSetRow[]> {
      return exec
        .select()
        .from(formationSets)
        .where(eq(formationSets.playerId, playerId))
        .orderBy(asc(formationSets.idset), asc(formationSets.id));
    },
    async findById(playerId: string, id: string): Promise<FormationSetRow | null> {
      return first(
        await exec
          .select()
          .from(formationSets)
          .where(and(eq(formationSets.playerId, playerId), eq(formationSets.id, id)))
          .limit(1),
      );
    },
    async listHeroesByPlayer(playerId: string): Promise<FormationSetHeroRow[]> {
      return exec
        .select()
        .from(formationSetHeroes)
        .where(eq(formationSetHeroes.playerId, playerId))
        .orderBy(asc(formationSetHeroes.setId), asc(formationSetHeroes.slot));
    },
    async listHeroesBySet(playerId: string, setId: string): Promise<FormationSetHeroRow[]> {
      return exec
        .select()
        .from(formationSetHeroes)
        .where(and(eq(formationSetHeroes.playerId, playerId), eq(formationSetHeroes.setId, setId)))
        .orderBy(asc(formationSetHeroes.slot));
    },
    async create(row: NewFormationSetRow): Promise<void> {
      await exec.insert(formationSets).values(row);
    },
    async update(
      playerId: string,
      id: string,
      patch: Partial<
        Pick<
          NewFormationSetRow,
          | 'idset'
          | 'name'
          | 'formationTemplateId'
          | 'maincharArmyId'
          | 'maincharSkillId'
          | 'isActive'
          | 'updatedAt'
        >
      >,
    ): Promise<void> {
      await exec
        .update(formationSets)
        .set(patch)
        .where(and(eq(formationSets.playerId, playerId), eq(formationSets.id, id)));
    },
    async remove(playerId: string, id: string): Promise<void> {
      await exec.delete(formationSets).where(and(eq(formationSets.playerId, playerId), eq(formationSets.id, id)));
    },
    async replaceHeroes(playerId: string, setId: string, rows: NewFormationSetHeroRow[]): Promise<void> {
      await exec
        .delete(formationSetHeroes)
        .where(and(eq(formationSetHeroes.playerId, playerId), eq(formationSetHeroes.setId, setId)));
      if (rows.length > 0) await exec.insert(formationSetHeroes).values(rows);
    },
    async setActive(playerId: string, activeId: string | null, now: number): Promise<void> {
      await exec
        .update(formationSets)
        .set({ isActive: false, updatedAt: now })
        .where(eq(formationSets.playerId, playerId));
      if (activeId !== null) {
        await exec
          .update(formationSets)
          .set({ isActive: true, updatedAt: now })
          .where(and(eq(formationSets.playerId, playerId), eq(formationSets.id, activeId)));
      }
    },
  };

  const inventoryRepo = {
    async listByPlayer(playerId: string): Promise<PlayerInventoryRow[]> {
      return exec.select().from(playerInventory).where(eq(playerInventory.playerId, playerId)).orderBy(asc(playerInventory.id));
    },
    async findByPlayerItem(playerId: string, itemId: string, enhanceLevel = 0): Promise<PlayerInventoryRow | null> {
      return first(
        await exec
          .select()
          .from(playerInventory)
          .where(
            and(
              eq(playerInventory.playerId, playerId),
              eq(playerInventory.itemId, itemId),
              eq(playerInventory.enhanceLevel, enhanceLevel),
            ),
          )
          .limit(1),
      );
    },
    async add(playerId: string, itemId: string, quantity: number, now: number, enhanceLevel = 0): Promise<void> {
      if (quantity <= 0) return;
      await exec
        .insert(playerInventory)
        .values({
          playerId,
          itemId,
          quantity,
          enhanceLevel,
          extraStatsJson: '{}',
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [playerInventory.playerId, playerInventory.itemId, playerInventory.enhanceLevel],
          set: {
            quantity: sql`${playerInventory.quantity} + ${quantity}`,
            updatedAt: now,
          },
        });
    },
  };

  const campaignRepo = {
    async listByPlayer(playerId: string): Promise<PlayerCampaignRow[]> {
      return exec.select().from(playerCampaign).where(eq(playerCampaign.playerId, playerId)).orderBy(asc(playerCampaign.id));
    },
    async clearByPlayer(playerId: string): Promise<void> {
      await exec.delete(playerCampaign).where(eq(playerCampaign.playerId, playerId));
    },
    async findByPlayerAndStage(playerId: string, stageId: string): Promise<PlayerCampaignRow | null> {
      return first(
        await exec
          .select()
          .from(playerCampaign)
          .where(and(eq(playerCampaign.playerId, playerId), eq(playerCampaign.stageId, stageId)))
          .limit(1),
      );
    },
    async create(row: typeof playerCampaign.$inferInsert): Promise<void> {
      await exec.insert(playerCampaign).values(row);
    },
    async update(id: number, patch: CampaignPatch): Promise<void> {
      await exec.update(playerCampaign).set(patch).where(eq(playerCampaign.id, id));
    },
  };

  const eventsRepo = {
    async listByPlayer(playerId: string): Promise<PlayerCityEventRow[]> {
      return exec
        .select()
        .from(playerCityEvents)
        .where(eq(playerCityEvents.playerId, playerId))
        .orderBy(asc(playerCityEvents.createdAt), asc(playerCityEvents.id));
    },
    async findById(id: string): Promise<PlayerCityEventRow | null> {
      return first(await exec.select().from(playerCityEvents).where(eq(playerCityEvents.id, id)).limit(1));
    },
    async findByIdForPlayer(id: string, playerId: string): Promise<PlayerCityEventRow | null> {
      return first(
        await exec
          .select()
          .from(playerCityEvents)
          .where(and(eq(playerCityEvents.id, id), eq(playerCityEvents.playerId, playerId)))
          .limit(1),
      );
    },
    async create(row: NewPlayerCityEventRow): Promise<void> {
      await exec.insert(playerCityEvents).values(row);
    },
    async createMany(rows: NewPlayerCityEventRow[]): Promise<void> {
      if (rows.length === 0) return;
      await exec.insert(playerCityEvents).values(rows);
    },
    async update(id: string, patch: EventPatch): Promise<void> {
      await exec.update(playerCityEvents).set(patch).where(eq(playerCityEvents.id, id));
    },
    async deleteByIds(ids: readonly string[]): Promise<void> {
      if (ids.length === 0) return;
      await exec.delete(playerCityEvents).where(inArray(playerCityEvents.id, [...ids]));
    },
  };

  const techSpiritRepo = {
    async findByPlayerId(playerId: string): Promise<PlayerTechSpiritRow | null> {
      return first(await exec.select().from(playerTechSpirit).where(eq(playerTechSpirit.playerId, playerId)).limit(1));
    },
    async upsert(
      playerId: string,
      techLevelsJson: string,
      starSpiritNodesJson: string,
      now: number,
    ): Promise<void> {
      await exec
        .insert(playerTechSpirit)
        .values({ playerId, techLevelsJson, starSpiritNodesJson, updatedAt: now })
        .onConflictDoUpdate({
          target: playerTechSpirit.playerId,
          set: { techLevelsJson, starSpiritNodesJson, updatedAt: now },
        });
    },
  };

  const replaysRepo = {
    async findById(id: string): Promise<BattleReplayRow | null> {
      return first(await exec.select().from(battleReplays).where(eq(battleReplays.id, id)).limit(1));
    },
    async listByPlayer(playerId: string, limit = 50): Promise<BattleReplayRow[]> {
      return exec
        .select()
        .from(battleReplays)
        .where(eq(battleReplays.playerId, playerId))
        .orderBy(desc(battleReplays.createdAt), desc(battleReplays.id))
        .limit(limit);
    },
    async create(row: typeof battleReplays.$inferInsert): Promise<void> {
      await exec.insert(battleReplays).values(row);
    },
  };

  const arenaRepo = {
    async findByPlayerId(playerId: string): Promise<ArenaRankingRow | null> {
      return first(await exec.select().from(arenaRankings).where(eq(arenaRankings.playerId, playerId)).limit(1));
    },
    async listTop(limit = 50): Promise<ArenaRankingRow[]> {
      return exec.select().from(arenaRankings).orderBy(asc(arenaRankings.rank)).limit(limit);
    },
    async upsert(row: typeof arenaRankings.$inferInsert): Promise<void> {
      await exec
        .insert(arenaRankings)
        .values(row)
        .onConflictDoUpdate({
          target: arenaRankings.playerId,
          set: {
            rank: row.rank,
            defenseFormationJson: row.defenseFormationJson,
            combatPower: row.combatPower,
            updatedAt: row.updatedAt,
          },
        });
    },
  };

  const chatRepo = {
    async listRecent(channel: string, limit = 50): Promise<ChatMessageRow[]> {
      return exec
        .select()
        .from(chatMessages)
        .where(eq(chatMessages.channel, channel))
        .orderBy(desc(chatMessages.createdAt), desc(chatMessages.id))
        .limit(limit);
    },
    async create(row: typeof chatMessages.$inferInsert): Promise<void> {
      await exec.insert(chatMessages).values(row);
    },
  };

  const cdkRepo = {
    async findCodeByHash(codeHash: string): Promise<CdkCodeRow | null> {
      return first(await exec.select().from(cdkCodes).where(eq(cdkCodes.codeHash, codeHash)).limit(1));
    },
    async createCode(row: NewCdkCodeRow): Promise<void> {
      await exec.insert(cdkCodes).values(row);
    },
    async incrementRedeemedCountAtomic(codeId: string, now: number): Promise<boolean> {
      const updated = await exec
        .update(cdkCodes)
        .set({
          redeemedCount: sql`${cdkCodes.redeemedCount} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(cdkCodes.id, codeId),
            eq(cdkCodes.enabled, true),
            sql`${cdkCodes.redeemedCount} < ${cdkCodes.maxRedemptions}`,
          ),
        )
        .returning({ id: cdkCodes.id });
      return updated.length > 0;
    },
    async findRedemptionByCodeAndPlayer(codeId: string, playerId: string): Promise<CdkRedemptionRow | null> {
      return first(
        await exec
          .select()
          .from(cdkRedemptions)
          .where(and(eq(cdkRedemptions.codeId, codeId), eq(cdkRedemptions.playerId, playerId)))
          .limit(1),
      );
    },
    async createRedemption(row: NewCdkRedemptionRow): Promise<void> {
      await exec.insert(cdkRedemptions).values(row);
    },
    async listRedemptionsByPlayer(playerId: string, limit = 20): Promise<CdkRedemptionRow[]> {
      return exec
        .select()
        .from(cdkRedemptions)
        .where(eq(cdkRedemptions.playerId, playerId))
        .orderBy(desc(cdkRedemptions.redeemedAt))
        .limit(limit);
    },
    async listCodes(limit = 100): Promise<CdkCodeRow[]> {
      return exec
        .select()
        .from(cdkCodes)
        .orderBy(desc(cdkCodes.createdAt))
        .limit(limit);
    },
    async setCodeEnabled(codeId: string, enabled: boolean, now: number): Promise<boolean> {
      const updated = await exec
        .update(cdkCodes)
        .set({ enabled, updatedAt: now })
        .where(eq(cdkCodes.id, codeId))
        .returning({ id: cdkCodes.id });
      return updated.length > 0;
    },
  };

  const mainHeroRepo = {
    async listForms(playerId: string): Promise<PlayerMainHeroFormRow[]> {
      return exec
        .select()
        .from(playerMainHeroForms)
        .where(eq(playerMainHeroForms.playerId, playerId))
        .orderBy(asc(playerMainHeroForms.id));
    },
    async addForm(playerId: string, formId: string, source: string, unlockedAt: number): Promise<void> {
      await exec
        .insert(playerMainHeroForms)
        .values({ playerId, formId, source, unlockedAt })
        .onConflictDoNothing();
    },
    async listSkills(playerId: string): Promise<PlayerMainHeroSkillRow[]> {
      return exec
        .select()
        .from(playerMainHeroSkills)
        .where(eq(playerMainHeroSkills.playerId, playerId))
        .orderBy(asc(playerMainHeroSkills.id));
    },
    async addSkill(playerId: string, skillId: string, source: string, unlockedAt: number): Promise<void> {
      await exec
        .insert(playerMainHeroSkills)
        .values({ playerId, skillId, source, unlockedAt })
        .onConflictDoNothing();
    },
    async listTalents(playerId: string): Promise<PlayerMainHeroTalentRow[]> {
      return exec
        .select()
        .from(playerMainHeroTalents)
        .where(eq(playerMainHeroTalents.playerId, playerId))
        .orderBy(asc(playerMainHeroTalents.id));
    },
    async upsertTalent(playerId: string, formId: string, stars: number, updatedAt: number): Promise<void> {
      const existing = first(
        await exec
          .select()
          .from(playerMainHeroTalents)
          .where(and(eq(playerMainHeroTalents.playerId, playerId), eq(playerMainHeroTalents.formId, formId)))
          .limit(1),
      );
      if (existing) {
        await exec
          .update(playerMainHeroTalents)
          .set({ stars, updatedAt })
          .where(eq(playerMainHeroTalents.id, existing.id));
      } else {
        await exec
          .insert(playerMainHeroTalents)
          .values({ playerId, formId, stars, updatedAt });
      }
    },
    async getCurrencies(playerId: string): Promise<PlayerMainHeroCurrencyRow | null> {
      return first(
        await exec
          .select()
          .from(playerMainHeroCurrencies)
          .where(eq(playerMainHeroCurrencies.playerId, playerId))
          .limit(1),
      );
    },
    async upsertCurrencies(
      playerId: string,
      practice: number,
      divineSoul: number,
      updatedAt: number,
      starTechLevel?: number,
    ): Promise<PlayerMainHeroCurrencyRow> {
      const existing = first(
        await exec
          .select()
          .from(playerMainHeroCurrencies)
          .where(eq(playerMainHeroCurrencies.playerId, playerId))
          .limit(1),
      );
      if (existing) {
        const nextStarTechLevel = starTechLevel ?? existing.starTechLevel;
        await exec
          .update(playerMainHeroCurrencies)
          .set({ practice, divineSoul, updatedAt, starTechLevel: nextStarTechLevel })
          .where(eq(playerMainHeroCurrencies.playerId, playerId));
      } else {
        const nextStarTechLevel = starTechLevel ?? 0;
        await exec
          .insert(playerMainHeroCurrencies)
          .values({ playerId, practice, divineSoul, updatedAt, starTechLevel: nextStarTechLevel });
        return { playerId, practice, divineSoul, updatedAt, starTechLevel: nextStarTechLevel };
      }
      return { ...existing, practice, divineSoul, updatedAt, starTechLevel: starTechLevel ?? existing.starTechLevel };
    },
  };

  const vipClaimsRepo = {
    async listByPlayer(playerId: string): Promise<VipClaimRow[]> {
      return exec
        .select()
        .from(vipClaims)
        .where(eq(vipClaims.playerId, playerId))
        .orderBy(asc(vipClaims.id));
    },
    async insert(row: {
      playerId: string;
      level: number;
      kind: 'LEVEL_GIFT' | 'DAILY';
      claimDateKey: string;
      claimedAt: number;
    }): Promise<void> {
      await exec.insert(vipClaims).values(row);
    },
  };

  const campaignParityRepo = {
    async listStarClaimsByPlayer(playerId: string): Promise<PlayerCampaignStarClaimRow[]> {
      return exec
        .select()
        .from(playerCampaignStarClaims)
        .where(eq(playerCampaignStarClaims.playerId, playerId))
        .orderBy(asc(playerCampaignStarClaims.claimedAt));
    },
    async findStarClaim(playerId: string, awardId: string): Promise<PlayerCampaignStarClaimRow | null> {
      return first(
        await exec
          .select()
          .from(playerCampaignStarClaims)
          .where(
            and(
              eq(playerCampaignStarClaims.playerId, playerId),
              eq(playerCampaignStarClaims.awardId, awardId),
            ),
          )
          .limit(1),
      );
    },
    async createStarClaim(row: NewPlayerCampaignStarClaimRow): Promise<void> {
      await exec.insert(playerCampaignStarClaims).values(row);
    },

    async listChestClaimsByPlayer(playerId: string): Promise<PlayerCampaignChestClaimRow[]> {
      return exec
        .select()
        .from(playerCampaignChestClaims)
        .where(eq(playerCampaignChestClaims.playerId, playerId))
        .orderBy(asc(playerCampaignChestClaims.claimedAt));
    },
    async findChestClaim(playerId: string, chestId: string): Promise<PlayerCampaignChestClaimRow | null> {
      return first(
        await exec
          .select()
          .from(playerCampaignChestClaims)
          .where(
            and(
              eq(playerCampaignChestClaims.playerId, playerId),
              eq(playerCampaignChestClaims.chestId, chestId),
            ),
          )
          .limit(1),
      );
    },
    async createChestClaim(row: NewPlayerCampaignChestClaimRow): Promise<void> {
      await exec.insert(playerCampaignChestClaims).values(row);
    },

    async listBountyClaimsByPlayer(playerId: string): Promise<PlayerCampaignBountyClaimRow[]> {
      return exec
        .select()
        .from(playerCampaignBountyClaims)
        .where(eq(playerCampaignBountyClaims.playerId, playerId))
        .orderBy(asc(playerCampaignBountyClaims.claimedAt));
    },
    async findBountyClaim(playerId: string, bountyId: string): Promise<PlayerCampaignBountyClaimRow | null> {
      return first(
        await exec
          .select()
          .from(playerCampaignBountyClaims)
          .where(
            and(
              eq(playerCampaignBountyClaims.playerId, playerId),
              eq(playerCampaignBountyClaims.bountyId, bountyId),
            ),
          )
          .limit(1),
      );
    },
    async createBountyClaim(row: NewPlayerCampaignBountyClaimRow): Promise<void> {
      await exec.insert(playerCampaignBountyClaims).values(row);
    },

    async listConditionResultsByStage(
      playerId: string,
      stageId: string,
    ): Promise<PlayerCampaignConditionResultRow[]> {
      return exec
        .select()
        .from(playerCampaignConditionResults)
        .where(
          and(
            eq(playerCampaignConditionResults.playerId, playerId),
            eq(playerCampaignConditionResults.stageId, stageId),
          ),
        )
        .orderBy(asc(playerCampaignConditionResults.conditionId));
    },
    async listConditionResultsByPlayer(playerId: string): Promise<PlayerCampaignConditionResultRow[]> {
      return exec
        .select()
        .from(playerCampaignConditionResults)
        .where(eq(playerCampaignConditionResults.playerId, playerId))
        .orderBy(asc(playerCampaignConditionResults.stageId), asc(playerCampaignConditionResults.conditionId));
    },
    async findConditionResult(
      playerId: string,
      stageId: string,
      conditionId: string,
    ): Promise<PlayerCampaignConditionResultRow | null> {
      return first(
        await exec
          .select()
          .from(playerCampaignConditionResults)
          .where(
            and(
              eq(playerCampaignConditionResults.playerId, playerId),
              eq(playerCampaignConditionResults.stageId, stageId),
              eq(playerCampaignConditionResults.conditionId, conditionId),
            ),
          )
          .limit(1),
      );
    },
    async createConditionResult(row: NewPlayerCampaignConditionResultRow): Promise<void> {
      await exec.insert(playerCampaignConditionResults).values(row);
    },
    async updateConditionResult(id: string, patch: ConditionResultPatch): Promise<void> {
      await exec
        .update(playerCampaignConditionResults)
        .set(patch)
        .where(eq(playerCampaignConditionResults.id, id));
    },
  };

  const spiritStatesRepo = {
    async findByPlayerId(playerId: string): Promise<PlayerSpiritStateRow | null> {
      return first(
        await exec
          .select()
          .from(playerSpiritState)
          .where(eq(playerSpiritState.playerId, playerId))
          .limit(1),
      );
    },
    async insert(row: Omit<PlayerSpiritStateRow, 'ascendSalaryDate'> & { ascendSalaryDate?: string | null }): Promise<void> {
      await exec.insert(playerSpiritState).values(row);
    },
    async update(
      playerId: string,
      patch: Partial<Omit<PlayerSpiritStateRow, 'playerId'>>,
    ): Promise<void> {
      await exec.update(playerSpiritState).set(patch).where(eq(playerSpiritState.playerId, playerId));
    },
  };

  const p97Consume = {
    async recordGold(
      playerId: string,
      input: {
        amount: number;
        productKind: string;
        productRefId: string;
        idempotencyKey: string;
        now: number;
      },
    ): Promise<P97ConsumeLedgerResult> {
      if (input.amount <= 0) return { amount: 0, idempotent: false };
      return recordPlayerConsumeInTx(
        exec,
        playerId,
        input.amount,
        'gold',
        input.productKind,
        input.productRefId,
        input.idempotencyKey,
        input.now,
      );
    },
  };

  return {
    users: usersRepo,
    players: playersRepo,
    buildings: buildingsRepo,
    heroes: heroesRepo,
    formations: formationsRepo,
    formationSets: formationSetsRepo,
    inventory: inventoryRepo,
    campaign: campaignRepo,
    events: eventsRepo,
    techSpirit: techSpiritRepo,
    replays: replaysRepo,
    arena: arenaRepo,
    chat: chatRepo,
    cdk: cdkRepo,
    vipClaims: vipClaimsRepo,
    campaignParity: campaignParityRepo,
    spiritStates: spiritStatesRepo,
    mainHero: mainHeroRepo,
    p5: createPhase5Repositories(exec),
    p7ArtifactGem: createP7Repositories(exec),
    ...createQuestMailRepositories(exec),
    wp7: createWp7Repositories(exec),
    wp8: createWp8Repositories(exec),
    wp9: createWp9Repositories(exec),
    wp10: createWp10Repositories(exec),
    wp15: createWp15Repositories(exec),
    wp14a: createWp14aRepositories(exec),
    teamAttributeSources: {
      async listCodexPieces(playerId: string): Promise<Array<{ templateId: number; pieces: number }>> {
        return exec
          .select({ templateId: p9Wp12CodexPieces.templateId, pieces: p9Wp12CodexPieces.pieces })
          .from(p9Wp12CodexPieces)
          .where(eq(p9Wp12CodexPieces.playerId, playerId));
      },
      async listGuildTechs(playerId: string): Promise<Array<{ techId: number; level: number }>> {
        return exec
          .select({ techId: p9Wp13GuildTechs.techId, level: p9Wp13GuildTechs.level })
          .from(p9Wp13GuildTechs)
          .innerJoin(p9Wp13GuildMembers, eq(p9Wp13GuildMembers.guildId, p9Wp13GuildTechs.guildId))
          .where(eq(p9Wp13GuildMembers.playerId, playerId));
      },
    },
    onboarding: createOnboardingRepository(exec),
    p97Consume,
    /** 阶段 7：供外部 Drizzle 表模块（如阵核效果 loader）复用同一事务执行器，不绕过 Repository 层写 SQL。 */
    exec,
  };
}

export type Repositories = ReturnType<typeof createRepositories>;
