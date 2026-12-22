/**
 * 封神榜神格状态读取与战力修正投影。
 *
 * 该模块只读持久化状态并调用共享纯函数，不依赖 player-state / battle-context，
 * 以避免养成结算与战斗上下文之间形成循环导入。
 */
import {
  parseGodSlotEquips,
  parseGodSlotLevels,
  summarizeGodListBonuses,
  type Wp14aGodBonusSummary,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import { getWp14aConfig } from '../services/wp14a-config.js';

export interface GodListPersistedState {
  slotLevels: Record<string, number>;
  equippedSlots: Record<string, string>;
  claimedAchievementIds: number[];
}

export async function loadGodListPersistedState(
  repos: Repositories,
  playerId: string,
): Promise<GodListPersistedState> {
  const [row, claimedAchievementIds] = await Promise.all([
    repos.wp14a.godList.findByPlayerId(playerId),
    repos.wp14a.godClaims.listIds(playerId),
  ]);
  return {
    slotLevels: parseGodSlotLevels(row?.slotLevelsJson),
    equippedSlots: parseGodSlotEquips(row?.slotEquipsJson),
    claimedAchievementIds,
  };
}

export async function loadWp14aGodListBonuses(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
): Promise<Wp14aGodBonusSummary> {
  const [config, state] = await Promise.all([
    getWp14aConfig(tables),
    loadGodListPersistedState(repos, playerId),
  ]);
  return summarizeGodListBonuses(config.godList, state);
}
