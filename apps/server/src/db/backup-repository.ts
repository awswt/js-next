/**
 * 存档专用 Repository：集中列出受备份保护的玩家私有表与唯一的数据访问方式。
 * 不包含 users（凭证）、chat_messages、battle_replays 与公共排行榜 arena_npc_ranks。
 */
import { asc, eq, getTableColumns } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { BackupTableCount } from '@js/shared';
import type { DbExecutor } from './client.js';
import { lockPlayerRowForUpdate } from './repositories.js';
import {
  playerAmulets,
  playerBuildings,
  playerCampaign,
  playerCampaignBountyClaims,
  playerCampaignChestClaims,
  playerCampaignConditionResults,
  playerCampaignStarClaims,
  playerCityEvents,
  playerEquipment,
  playerFormations,
  playerFragments,
  playerHeroes,
  playerInventory,
  playerMainHeroCurrencies,
  playerMainHeroForms,
  playerMainHeroSkills,
  playerMainHeroTalents,
  playerMaze,
  playerTechSpirit,
  playerWelfare,
  playerYabiao,
  players,
  arenaClaims,
  vipClaims,
} from './schema.js';

export type BackupTableName = keyof BackupTableCount;
interface BackupTableSpec {
  key: BackupTableName;
  table: SQLiteTable;
  owner: SQLiteColumn;
}

/**
 * 按调用时动态读取 ./schema.js 实时绑定（避免模块加载期静态捕获旧方言表对象）。
 * 顺序即插入顺序（父表先于引用它的子表），子表删除时逆序；players 永远原位 UPDATE，
 * 严禁 DELETE players 以免触发 ON DELETE CASCADE 误删 arena_rankings / battle_replays / chat_messages。
 */
function getBackupTables(): readonly BackupTableSpec[] {
  return [
    { key: 'players', table: players, owner: players.id },
    { key: 'buildings', table: playerBuildings, owner: playerBuildings.playerId },
    { key: 'heroes', table: playerHeroes, owner: playerHeroes.playerId },
    { key: 'inventory', table: playerInventory, owner: playerInventory.playerId },
    { key: 'campaign', table: playerCampaign, owner: playerCampaign.playerId },
    { key: 'campaignStarClaims', table: playerCampaignStarClaims, owner: playerCampaignStarClaims.playerId },
    { key: 'campaignChestClaims', table: playerCampaignChestClaims, owner: playerCampaignChestClaims.playerId },
    { key: 'campaignBountyClaims', table: playerCampaignBountyClaims, owner: playerCampaignBountyClaims.playerId },
    {
      key: 'campaignConditionResults',
      table: playerCampaignConditionResults,
      owner: playerCampaignConditionResults.playerId,
    },
    { key: 'events', table: playerCityEvents, owner: playerCityEvents.playerId },
    { key: 'techSpirit', table: playerTechSpirit, owner: playerTechSpirit.playerId },
    { key: 'fragments', table: playerFragments, owner: playerFragments.playerId },
    { key: 'equipment', table: playerEquipment, owner: playerEquipment.playerId },
    { key: 'amulets', table: playerAmulets, owner: playerAmulets.playerId },
    { key: 'welfare', table: playerWelfare, owner: playerWelfare.playerId },
    { key: 'maze', table: playerMaze, owner: playerMaze.playerId },
    { key: 'yabiao', table: playerYabiao, owner: playerYabiao.playerId },
    { key: 'arenaClaims', table: arenaClaims, owner: arenaClaims.playerId },
    { key: 'formations', table: playerFormations, owner: playerFormations.playerId },
    { key: 'mainHeroForms', table: playerMainHeroForms, owner: playerMainHeroForms.playerId },
    { key: 'mainHeroSkills', table: playerMainHeroSkills, owner: playerMainHeroSkills.playerId },
    { key: 'mainHeroTalents', table: playerMainHeroTalents, owner: playerMainHeroTalents.playerId },
    { key: 'mainHeroCurrencies', table: playerMainHeroCurrencies, owner: playerMainHeroCurrencies.playerId },
    { key: 'vipClaims', table: vipClaims, owner: vipClaims.playerId },
  ];
}

export type BackupTableRows = Record<BackupTableName, Record<string, unknown>[]>;

/** 每张备份表允许出现的 Drizzle 属性键（用于严格拒绝未知字段）。 */
export function getBackupColumnKeys(): Record<BackupTableName, readonly string[]> {
  const result = {} as Record<BackupTableName, readonly string[]>;
  for (const spec of getBackupTables()) {
    result[spec.key] = Object.keys(getTableColumns(spec.table));
  }
  return result;
}

export async function exportPlayerRows(exec: DbExecutor, playerId: string): Promise<BackupTableRows> {
  const result = {} as BackupTableRows;
  for (const spec of getBackupTables()) {
    const rows = await exec.select().from(spec.table).where(eq(spec.owner, playerId)).orderBy(asc(spec.owner));
    result[spec.key] = rows as Record<string, unknown>[];
  }
  return result;
}

/**
 * 单事务内安全覆盖恢复玩家私有存档：
 * 1) 逆序清空 14 张子表（绝不删除 players，保护 arena_rankings / battle_replays / chat_messages 不被级联删除）；
 * 2) 原位 UPDATE players 行（保持 id / userId 不可变）；
 * 3) 正序分批插回 14 张子表。
 */
export async function replacePlayerBackupRows(
  exec: DbExecutor,
  playerId: string,
  rows: BackupTableRows,
): Promise<void> {
  // 先独占玩家行，再删改任何子表；与正常玩法写入按同一玩家行锁串行化。
  await lockPlayerRowForUpdate(exec, playerId);
  const allSpecs = getBackupTables();
  const childSpecs = allSpecs.filter((spec) => spec.key !== 'players');

  for (const spec of [...childSpecs].reverse()) {
    await exec.delete(spec.table).where(eq(spec.owner, playerId));
  }

  const playerRow = rows.players[0];
  if (playerRow) {
    const patch = { ...playerRow };
    delete patch.id;
    delete patch.userId;
    await exec.update(players).set(patch as never).where(eq(players.id, playerId));
  }

  for (const spec of childSpecs) {
    const tableRows = rows[spec.key] ?? [];
    // 单条 SQLite 语句绑定变量上限 999：宽行小批分片写入。
    for (let i = 0; i < tableRows.length; i += 25) {
      const chunk = tableRows.slice(i, i + 25);
      await exec.insert(spec.table).values(chunk as never);
    }
  }
}
