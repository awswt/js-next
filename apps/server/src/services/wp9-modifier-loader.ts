/**
 * WP9 配置加载与玩家修正聚合（供 player-state / battle-context 共用）。
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  Wp9HeroSystemsTablesSchema,
  resolveTalentArmyId,
  type Wp9HeroSystemsTablesData,
} from '@js/shared';
import { SERVER_ROOT, type LoadedTables } from '../config/table-loader.js';
import type { Repositories } from '../db/repositories.js';
import {
  buildWp9ModifierSet,
  emptyWp9ModifierSet,
  type Wp9ModifierSet,
} from '../domain/wp9-modifiers.js';

const DEFAULT_WP9_TABLES_PATH = path.resolve(
  SERVER_ROOT,
  '../../data/tables/seed/wp9-hero-systems.json',
);
const cache = new Map<string, Wp9HeroSystemsTablesData>();

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

export async function loadWp9Tables(tablesDir?: string): Promise<Wp9HeroSystemsTablesData> {
  const envPath = process.env.WP9_TABLES_FILE?.trim();
  const candidate = tablesDir ? path.join(tablesDir, 'wp9-hero-systems.json') : null;
  const resolved = envPath
    ? path.resolve(envPath)
    : candidate && existsSync(candidate)
      ? candidate
      : DEFAULT_WP9_TABLES_PATH;
  const cached = cache.get(resolved);
  if (cached) return cached;
  const raw = await readFile(resolved, 'utf8');
  const parsed = Wp9HeroSystemsTablesSchema.parse(JSON.parse(raw) as unknown);
  const frozen = deepFreeze(parsed);
  cache.set(resolved, frozen);
  return frozen;
}

export async function loadWp9ModifierSet(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
): Promise<Wp9ModifierSet> {
  try {
    const data = await loadWp9Tables(tables.dir);
    const [player, heroRows, reputation, souls, talents, training] = await Promise.all([
      repos.players.findById(playerId),
      repos.heroes.listByPlayer(playerId),
      repos.wp9.reputation.findByPlayer(playerId),
      repos.wp9.souls.listByPlayer(playerId),
      repos.wp9.talents.listByPlayer(playerId),
      repos.wp9.training.listByPlayer(playerId),
    ]);
    const heroArmyIds = new Map<string, number>();
    for (const heroRow of heroRows) {
      const hero = tables.heroesById.get(heroRow.templateId);
      if (!hero) continue;
      heroArmyIds.set(
        heroRow.id,
        resolveTalentArmyId(
          heroRow.templateId,
          hero.heroClass,
          heroRow.isMainHero ? player?.mainHeroFormId : undefined,
        ),
      );
    }
    return buildWp9ModifierSet(data, {
      ownedTemplateIds: heroRows.map((row) => row.templateId),
      heroArmyIds,
      reputation,
      souls,
      talents,
      training,
    });
  } catch {
    return emptyWp9ModifierSet();
  }
}
