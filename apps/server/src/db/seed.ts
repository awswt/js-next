/**
 * 新玩家初始化工厂与演示玩家 seed CLI。
 *
 * 新玩家包含：1 名主角 + 2 名引导武将（优先关羽/张飞，缺失时按表顺序回退）、
 * 6 座 1 级建筑、默认 3 人阵位（slot 0/1/3）、初始资源、3 个岛屿事件与空的科技/星灵养成。
 * 该模块只通过 Repository 层访问数据库。
 */
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_MAX_STAMINA,
  INITIAL_PLAYER_RESOURCES,
  STARTER_FORMATION_SLOTS,
  computeCombatPower,
  computeHeroStats,
  type HeroTableRow,
} from '@js/shared';
import { DEFAULT_TABLES_DIR, SERVER_ROOT, loadTables, type LoadedTables } from '../config/table-loader.js';
import { createDatabase, migrateDatabase, type DatabaseHandle, type DbDialect } from './client.js';
import { createRepositories, type Repositories } from './repositories.js';
import type { NewPlayerBuildingRow, NewPlayerHeroRow, PlayerBuildingRow, PlayerFormationRow, PlayerHeroRow } from './schema.js';
import { buildCityEventWave } from '../domain/city-events.js';
import { computeRoster } from '../services/player-state.js';

export interface CreateNewPlayerInput {
  userId: string;
  name: string;
  now: number;
  playerId?: string;
  heroIds?: readonly string[];
}

export interface CreateNewPlayerResult {
  playerId: string;
  heroIds: string[];
  buildingIds: number[];
  eventIds: string[];
}

function pickStarterHeroes(tables: LoadedTables): HeroTableRow[] {
  const mainHero = tables.heroes.find((hero) => hero.isMainHero) ?? tables.heroes[0];
  if (!mainHero) throw new Error('配置表 heroes 为空，无法初始化新玩家');
  const picked: HeroTableRow[] = [mainHero];
  const preferredIds = ['hero_guanyu', 'hero_zhangfei'];
  for (const id of preferredIds) {
    if (picked.length >= 3) break;
    const hero = tables.heroesById.get(id);
    if (hero && !picked.some((item) => item.id === hero.id)) picked.push(hero);
  }
  for (const hero of tables.heroes) {
    if (picked.length >= 3) break;
    if (!picked.some((item) => item.id === hero.id)) picked.push(hero);
  }
  if (picked.length < 3) throw new Error('配置表 heroes 至少需要 3 名武将，才能完成新玩家初始化');
  return picked;
}

/**
 * 在当前事务内创建一名完整的初始玩家。返回新生成的实体 ID。
 */
export async function createNewPlayer(
  repos: Repositories,
  tables: LoadedTables,
  input: CreateNewPlayerInput,
): Promise<CreateNewPlayerResult> {
  const now = input.now;
  const playerId = input.playerId ?? randomUUID();
  const starterHeroes = pickStarterHeroes(tables);
  const heroIds = input.heroIds ? [...input.heroIds] : starterHeroes.map(() => randomUUID());
  if (heroIds.length !== starterHeroes.length) throw new Error('heroIds 数量必须与初始武将数量一致');

  const safeName = input.name.trim().slice(0, 24) || '新手指挥官';

  // 先构造只读实体用于计算初始战力（与 settlePlayerState 使用同一套 computeRoster）
  const virtualBuildingRows: PlayerBuildingRow[] = tables.buildings.map((building, index) => ({
    id: index + 1,
    playerId,
    buildingType: building.type,
    level: 1,
    lastCollectedAt: now,
    upgradeFinishAt: null,
    createdAt: now,
    updatedAt: now,
  }));
  const heroRows: NewPlayerHeroRow[] = starterHeroes.map((hero, index) => ({
    id: heroIds[index] as string,
    playerId,
    templateId: hero.id,
    level: 1,
    star: 1,
    exp: 0,
    isMainHero: index === 0,
    equipmentJson: '{}',
    amuletId: null,
    createdAt: now,
    updatedAt: now,
  }));
  const virtualHeroRows: PlayerHeroRow[] = heroRows.map((row) => ({
    id: row.id as string,
    playerId,
    templateId: row.templateId,
    level: row.level ?? 1,
    star: row.star ?? 1,
    exp: row.exp ?? 0,
    isMainHero: row.isMainHero ?? false,
    equipmentJson: row.equipmentJson ?? '{}',
    amuletId: row.amuletId ?? null,
    createdAt: now,
    updatedAt: now,
  }));

  const slots: (string | null)[] = new Array<string | null>(9).fill(null);
  STARTER_FORMATION_SLOTS.forEach((slot, index) => {
    slots[slot] = heroIds[index] ?? null;
  });
  const virtualFormation: PlayerFormationRow = {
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
    formationTemplateId: '1',
    luoshuLevel: 0,
    updatedAt: now,
  };

  let initialCombatPower = 0;
  try {
    // 无科技/星灵/装备的初始修正集
    initialCombatPower = computeRoster(tables, virtualBuildingRows, { techLevels: {}, starSpiritNodes: {} }, virtualHeroRows, virtualFormation).combatPower;
  } catch {
    // 配置非法时退回到裸属性战力，避免阻断建号；正常启动已由 table-loader 校验
    initialCombatPower = computeCombatPower(
      starterHeroes.map((hero) => computeHeroStats({ hero, level: 1, star: 1 })),
    );
  }

  // 1) 玩家
  await repos.players.create({
    id: playerId,
    userId: input.userId,
    name: safeName,
    level: 1,
    exp: 0,
    vipLevel: 0,
    vipGrowth: 0,
    mainHeroFormId: '1001',
    mainHeroActiveSkillId: '2189',
    copper: INITIAL_PLAYER_RESOURCES.copper,
    gold: INITIAL_PLAYER_RESOURCES.gold,
    spirit: INITIAL_PLAYER_RESOURCES.spirit,
    stamina: INITIAL_PLAYER_RESOURCES.stamina,
    maxStamina: DEFAULT_MAX_STAMINA,
    friendship: INITIAL_PLAYER_RESOURCES.friendship,
    combatPower: initialCombatPower,
    lastStaminaAt: now,
    checkinStreak: 0,
    lastCheckinDate: null,
    mainStageId: null,
    createdAt: now,
    updatedAt: now,
  });

  // 2) 六座 1 级建筑
  const buildingRows: NewPlayerBuildingRow[] = tables.buildings.map((building) => ({
    playerId,
    buildingType: building.type,
    level: 1,
    lastCollectedAt: now,
    upgradeFinishAt: null,
    createdAt: now,
    updatedAt: now,
  }));
  await repos.buildings.createMany(buildingRows);

  // 3) 主角 + 两名引导武将，写入默认阵位
  await repos.heroes.createMany(heroRows);
  await repos.formations.upsert(playerId, slots, now);

  // 4) 默认养成数据
  await repos.techSpirit.upsert(playerId, '{}', '{}', now);

  // 4.5) Phase 5 初始养成物品：聚贤馆外的第一套装备与护符（配置驱动）
  for (const itemId of tables.gameConfig.equipment.starterItems) {
    await repos.p5.equipment.insert({
      id: randomUUID(),
      playerId,
      itemId,
      enhanceLevel: 0,
      extraStatsJson: '[]',
      equippedHeroId: null,
      createdAt: now,
      updatedAt: now,
    });
  }
  await repos.p5.amulets.insert({
    id: randomUUID(),
    playerId,
    amuletId: tables.gameConfig.amulets.starterAmuletId,
    equippedHeroId: null,
    createdAt: now,
  });

  // 5) 三个岛屿事件（BEAST / TREASURE / ORE 各一个）
  const eventRows = buildCityEventWave(playerId, 0, now, tables);
  await repos.events.createMany(eventRows);

  const createdBuildings = await repos.buildings.listByPlayer(playerId);
  const createdEvents = await repos.events.listByPlayer(playerId);
  return {
    playerId,
    heroIds,
    buildingIds: createdBuildings.map((row) => row.id),
    eventIds: createdEvents.map((row) => row.id),
  };
}

export interface SeedDemoOptions {
  now?: number;
  username?: string;
  name?: string;
}

export interface SeedDemoResult {
  userId: string;
  playerId: string;
  username: string;
  created: boolean;
}

/** 幂等创建演示游客账号 + 玩家（供 `pnpm db:seed` 与测试使用）。 */
export async function seedDemoPlayer(
  handle: DatabaseHandle,
  tables: LoadedTables,
  options: SeedDemoOptions = {},
): Promise<SeedDemoResult> {
  const now = options.now ?? Date.now();
  const username = options.username ?? 'demo_guest';
  const name = options.name ?? '新手指挥官';
  return handle.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const existingUser = await repos.users.findByUsername(username);
    if (existingUser) {
      const existingPlayer = await repos.players.findByUserId(existingUser.id);
      if (existingPlayer) {
        return { userId: existingUser.id, playerId: existingPlayer.id, username, created: false };
      }
      const created = await createNewPlayer(repos, tables, { userId: existingUser.id, name, now });
      return { userId: existingUser.id, playerId: created.playerId, username, created: true };
    }
    const userId = randomUUID();
    await repos.users.create({
      id: userId,
      username,
      passwordHash: null,
      isGuest: true,
      createdAt: now,
      lastLoginAt: now,
    });
    const created = await createNewPlayer(repos, tables, { userId, name, now });
    return { userId, playerId: created.playerId, username, created: true };
  });
}

/**
 * seed CLI 的建表前置：空库走版本化迁移；已由 `drizzle-kit push` 建过表的库直接复用。
 * `drizzle-kit push` 不会写入 drizzle 迁移日志表，若此时再无条件 migrate 会重复 CREATE TABLE。
 */
export async function ensureSeedSchema(handle: DatabaseHandle): Promise<'migrated' | 'existing'> {
  const existing = await handle.client.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'",
  );
  if (existing.rows.length > 0) return 'existing';
  await migrateDatabase(handle);
  return 'migrated';
}

async function runSeedCli(): Promise<void> {
  const rawDialect = process.env.DB_DIALECT ?? 'sqlite';
  if (rawDialect !== 'sqlite' && rawDialect !== 'postgres') {
    throw new Error(`DB_DIALECT 只允许 sqlite|postgres，收到: ${rawDialect}`);
  }
  const dialect: DbDialect = rawDialect;
  const databaseUrl =
    process.env.DATABASE_URL ?? `file:${path.resolve(SERVER_ROOT, 'data', 'jiangshen.db')}`;
  const tables = await loadTables({ tablesDir: process.env.TABLES_DIR ?? DEFAULT_TABLES_DIR });
  const handle = await createDatabase({ dialect, url: databaseUrl });
  try {
    await ensureSeedSchema(handle);
    const result = await seedDemoPlayer(handle, tables, { now: Date.now() });
    console.log(
      `[db:seed] ${result.created ? '已创建' : '已存在'}演示游客账号：username=${result.username} userId=${result.userId} playerId=${result.playerId}`,
    );
  } finally {
    // PostgreSQL 的 close() 返回 Promise（结束连接池）；SQLite 为同步释放，await 对两者都安全。
    await handle.close();
  }
}

const isDirectRun =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  runSeedCli().catch((error: unknown) => {
    console.error('[db:seed] 失败：', error);
    process.exitCode = 1;
  });
}
