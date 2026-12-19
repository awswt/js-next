/**
 * 从玩家持久化数据组装战斗单位快照（供 PVE 关卡与岛屿妖兽事件复用）。
 */
import type { BattleUnitSnapshot, P7ComputedBonusSummary } from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import type {
  PlayerBuildingRow,
  PlayerFormationRow,
  PlayerHeroRow,
} from '../db/schema.js';
import { createBattleUnitSnapshot } from '../domain/battle-units.js';
import { loadP7HeroBonusesMap } from './p7-artifact-gem.js';
import {
  computeRoster,
  type ComputedPlayerRoster,
} from './player-state.js';
import type { TechSpiritState } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';

export interface PlayerBattleContext {
  units: BattleUnitSnapshot[];
  roster: ComputedPlayerRoster;
  heroRows: PlayerHeroRow[];
  buildings: PlayerBuildingRow[];
  formationRow: PlayerFormationRow | null;
}

/** 当前玩家上阵武将 → BattleUnitSnapshot[]（id = player_hero.id，slot = 0..8）。 */
export function buildPlayerBattleContext(
  tables: LoadedTables,
  buildings: readonly PlayerBuildingRow[],
  techSpirit: TechSpiritState,
  heroRows: readonly PlayerHeroRow[],
  formationRow: PlayerFormationRow | null,
  fairyId: string | null = null,
  p7BonusesByHeroId?: ReadonlyMap<string, P7ComputedBonusSummary>,
): PlayerBattleContext {
  const roster = computeRoster(tables, buildings, techSpirit, heroRows, formationRow, fairyId, p7BonusesByHeroId);
  const heroRowById = new Map(heroRows.map((row) => [row.id, row]));
  const units: BattleUnitSnapshot[] = [];

  for (const slot of roster.formation) {
    const heroRow = heroRowById.get(slot.heroId);
    if (!heroRow) continue;
    const hero = tables.heroesById.get(heroRow.templateId);
    if (!hero) {
      throw appError('INTERNAL_ERROR', `上阵武将引用了不存在的配置模板: ${heroRow.templateId}`);
    }
    const stats = roster.statsByHeroId.get(heroRow.id);
    if (!stats) continue;
    units.push(
      createBattleUnitSnapshot({
        id: heroRow.id,
        side: 'PLAYER',
        slot: slot.slot,
        hero,
        stats,
        tables,
        name: hero.name,
      }),
    );
  }

  units.sort((a, b) => a.slot - b.slot);
  return { units, roster, heroRows: [...heroRows], buildings: [...buildings], formationRow };
}

/** 事务内加载玩家战斗所需数据（调用前应先 settle 完成升级/事件结算）。 */
export async function loadPlayerBattleContext(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  techSpirit: TechSpiritState,
  options: { fairyId?: string | null; formationRowOverride?: PlayerFormationRow | null } = {},
): Promise<PlayerBattleContext> {
  const [buildings, heroRows, formationRow, p7BonusesByHeroId] = await Promise.all([
    repos.buildings.listByPlayer(playerId),
    repos.heroes.listByPlayer(playerId),
    repos.formations.findByPlayerId(playerId),
    loadP7HeroBonusesMap(repos, tables.dir, playerId),
  ]);
  const effectiveFormation = options.formationRowOverride !== undefined ? options.formationRowOverride : formationRow;
  return buildPlayerBattleContext(
    tables,
    buildings,
    techSpirit,
    heroRows,
    effectiveFormation,
    options.fairyId ?? null,
    p7BonusesByHeroId,
  );
}
