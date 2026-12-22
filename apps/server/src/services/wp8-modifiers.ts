/**
 * Loads persisted WP8 progression and projects it into flat/percentage combat modifiers.
 */
import { computeWp8ModifierSummary, type Wp8ModifierSummary } from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import { loadWp8ProgressionPack } from './wp8-config.js';

export function parseWp8StringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is string => typeof value === 'string' && value.length > 0);
  } catch {
    return [];
  }
}

export function parseWp8Record(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // corrupt optional field behaves as empty
  }
  return {};
}

export async function loadWp8ModifierSummary(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
): Promise<Wp8ModifierSummary> {
  const pack = await loadWp8ProgressionPack(tables);
  const [books, cards, divine, upgrades, star] = await Promise.all([
    repos.wp8.generalBook.listByPlayer(playerId),
    repos.wp8.shengjieCards.listByPlayer(playerId),
    repos.wp8.divineGeneral.findByPlayerId(playerId),
    repos.wp8.generalUpgrades.listByPlayer(playerId),
    repos.wp8.generalStar.findByPlayerId(playerId),
  ]);
  return computeWp8ModifierSummary(pack.tables, {
    ownedBookIds: books.map((row) => row.bookId),
    shengjieCards: cards.map((row) => ({ templateId: row.templateId, upgradeId: row.upgradeId })),
    divineNodeIds: parseWp8StringArray(divine?.ownedNodesJson),
    generalUpgrades: upgrades.map((row) => ({ generalId: row.generalId, level: row.level })),
    generalStarLevel: star?.starLevel ?? 0,
  });
}
