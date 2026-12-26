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

/* -------------------------------------------------------------------------- */
/* R3-C Ch.27：神格元素材料钱包（wp7 通用货币表，键 god_element:<elementId>）  */
/* -------------------------------------------------------------------------- */

export const GOD_ELEMENT_CURRENCY_PREFIX = 'god_element:' as const;

export function godElementCurrencyKey(elementId: number): string {
  return `${GOD_ELEMENT_CURRENCY_PREFIX}${Math.floor(elementId)}`;
}

/** 读取玩家持有的全部神格元素材料：elementId → 数量（忽略 0 与非法键）。 */
export async function loadGodElementWallet(
  repos: Repositories,
  playerId: string,
): Promise<Record<number, number>> {
  const all = await repos.wp7.currencies.listByPlayer(playerId);
  const result: Record<number, number> = {};
  for (const [key, value] of Object.entries(all)) {
    if (!key.startsWith(GOD_ELEMENT_CURRENCY_PREFIX)) continue;
    const elementId = Number(key.slice(GOD_ELEMENT_CURRENCY_PREFIX.length));
    if (!Number.isInteger(elementId) || elementId <= 0) continue;
    const amount = Math.max(0, Math.floor(Number(value) || 0));
    if (amount > 0) result[elementId] = amount;
  }
  return result;
}
