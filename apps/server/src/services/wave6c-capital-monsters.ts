/**
 * Wave 6C · T6C-3 主城清剿怪物（服务端权威逻辑）。
 *
 * 真源：
 * - 原表 `data/tables/seed/wave6c-capital-monsters.json` > building_monsters（5 个刷新点）/ building_monster_types（4 种怪物）
 * - 6C 自设配置同文件 > refresh / combat / rewards / friendAssist（详见任务单 T6C-3 与最终交付报告）
 * - 原版协议语义：CSBuildingMonsterBattle / Clear / FriendMonsterBattle（0x4C1）——好友协助击杀奖励归协助者，
 *   每日协助次数上限（原版文案 20186：协助击杀已达5次，不再获得奖励）；本实现按玩家×好友×UTC 日计数。
 *
 * 权威约束：
 * - 刷新按 UTC 周期（cycleMs）与周期序号做种子确定性生成，写入 `player_building_monsters`（PK player_id, monster_id）。
 * - 战斗只做确定性演算（`simulateBattle` + `ctx.nextSeed()`），权威战报写入 `battle_replays` 供 3D 回放；战斗本身不发奖。
 * - 清剿（clear）是唯一发奖入口：条件更新 cleared_at + `applyRewardsWithLedger`（reward_ledger 幂等键）双保险，
 *   同周期重复清剿幂等返回 alreadyCleared=true 且 rewards=[]，并发重复请求只发一次。
 * - 好友协助（assist）：协助者用自己阵容打好友主城的怪物；胜利时把好友怪物标为 defeated（房主后续自行 clear 领奖），
 *   协助次数按 `player_friend_monster_assists` 当日上限原子自增（RETURNING），奖励发给协助者。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import {
  simulateBattle,
  type BattleReport,
  type CapitalFriendMonsterAssistResponse,
  type CapitalFriendMonstersResponse,
  type CapitalMonster,
  type CapitalMonsterBattleResponse,
  type CapitalMonsterClearResponse,
  type CapitalMonsterRefreshResponse,
  type CapitalMonstersResponse,
  type CapitalMonsterStatus,
  type Reward,
} from '@js/shared';
import {
  DEFAULT_TABLES_DIR,
  SERVER_ROOT,
  TableLoadError,
  type LoadedTables,
} from '../config/table-loader.js';
import type { DatabaseHandle, DbExecutor } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { AppError, appError } from '../lib/errors.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { settlePlayerState } from './player-state.js';
import { applyRewardsWithLedger } from './rewards.js';
import { recordActivityQuestEvent, recordQuestEvent } from './quests.js';
import { getSocialRelations } from './wp15-social.js';
import { ensureWave7CooldownSchema } from '../db/wave7-cooldown.schema.js';
import {
  assertWave7CooldownReady,
  loadWave7CooldownConfig,
  resolveWave7ExternalCooldownSec,
  triggerExternalWave7Cooldown,
} from './wave7-cooldowns.js';

export const CAPITAL_MONSTERS_SEED_FILE = 'wave6c-capital-monsters.json';

const REWARD_SOURCE_CLEAR = 'capital_monster';
const REWARD_SOURCE_ASSIST = 'capital_friend_monster_assist';
const ASSIST_DAILY_LIMIT = 'ASSIST_DAILY_LIMIT';
/** 阶段7连接件：01 战斗冷却中 monster_help（协助降妖）对应的 cooldowns.idcooldown。 */
const COOLDOWN_MONSTER_HELP = 4;

export interface CapitalMonstersCtx {
  db: DatabaseHandle;
  tables: LoadedTables;
  now: () => number;
  nextSeed: () => number;
}

/* ------------------------------- 原生 SQL 助手 ------------------------------- */

interface RawSqlExecutor {
  all?(query: SQL): Promise<Array<Record<string, unknown>>>;
  run?(query: SQL): Promise<unknown>;
  execute?(query: SQL): Promise<{ rows: Array<Record<string, unknown>> }>;
}

async function selectRawRows(exec: DbExecutor, query: SQL): Promise<Array<Record<string, unknown>>> {
  const raw = exec as unknown as RawSqlExecutor;
  if (typeof raw.all === 'function') return raw.all(query);
  if (typeof raw.execute === 'function') return (await raw.execute(query)).rows;
  throw new Error('当前数据库事务执行器不支持原生查询');
}

async function runRawStatement(exec: DbExecutor, query: SQL): Promise<void> {
  const raw = exec as unknown as RawSqlExecutor;
  if (typeof raw.run === 'function') {
    await raw.run(query);
    return;
  }
  if (typeof raw.execute === 'function') {
    await raw.execute(query);
    return;
  }
  throw new Error('当前数据库事务执行器不支持原生写入');
}

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
const str = (v: unknown): string => (v == null ? '' : String(v));

/* --------------------------------- 配置加载 --------------------------------- */

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface SpawnDef {
  id: number;
  areaId: number;
  position: Vec3;
  rotation: Vec3;
}

interface TypeDef {
  typeId: number;
  name: string;
  bonusRatio: number;
  modelName: string;
  manaMin: number;
  manaMax: number;
  foodMax: number;
}

interface CombatTypeDef {
  typeId: number;
  heroId: string;
  level: number;
  star: number;
}

export interface CapitalMonsterSeed {
  spawns: SpawnDef[];
  types: Map<number, TypeDef>;
  cycleMs: number;
  guaranteeTypeId: number | null;
  typeWeights: Array<{ typeId: number; weight: number }>;
  hpField: 'mana_max' | 'mana_min';
  enemySlot: number;
  maxRounds: number;
  combatTypes: Map<number, CombatTypeDef>;
  bonusRatioDivisor: number;
  friendDailyLimit: number;
}

function failSeed(message: string): never {
  throw new TableLoadError(`${CAPITAL_MONSTERS_SEED_FILE}: ${message}`);
}

function parseVec3(raw: unknown, label: string): Vec3 {
  const text = typeof raw === 'string' ? raw : '';
  const parts = text.split(',').map((part) => Number(part.trim()));
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) {
    failSeed(`${label} 必须为 "x,y,z" 数字串`);
  }
  return { x: parts[0] as number, y: parts[1] as number, z: parts[2] as number };
}

/** 渲染旋转度 → 弧度（three.js rotation 使用弧度；原表与浮岛锚点旋转均以度存储） */
function degToRadVec3(deg: Vec3): Vec3 {
  const factor = Math.PI / 180;
  return { x: deg.x * factor, y: deg.y * factor, z: deg.z * factor };
}

function asRecord(raw: unknown, label: string): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) failSeed(`${label} 必须为对象`);
  return raw as Record<string, unknown>;
}

function asArray(raw: unknown, label: string): unknown[] {
  if (!Array.isArray(raw)) failSeed(`${label} 必须为数组`);
  return raw;
}

function requirePositiveInt(value: unknown, label: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) failSeed(`${label} 必须为正整数`);
  return n;
}

function requireNonNegativeInt(value: unknown, label: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) failSeed(`${label} 必须为非负整数`);
  return n;
}

function parseSeedConfig(raw: unknown): CapitalMonsterSeed {
  const root = asRecord(raw, '根节点');
  const spawnRows = asArray(root.building_monsters, 'building_monsters');
  if (spawnRows.length === 0) failSeed('building_monsters 不能为空');
  const spawns: SpawnDef[] = [];
  const spawnIds = new Set<number>();
  spawnRows.forEach((row, index) => {
    const rec = asRecord(row, `building_monsters[${index}]`);
    const id = requirePositiveInt(rec.id, `building_monsters[${index}].id`);
    if (spawnIds.has(id)) failSeed(`building_monsters 出现重复 id: ${id}`);
    spawnIds.add(id);
    // 原表 `position`/`rotation` 属于原版大场景（坐标量级数十~百，远超 js-next 浮岛半径 11.5）。
    // `island_position`/`island_rotation` 是本仓浮岛锚点（按 layout.ts 建筑 / 槽位 / 溪流避让校验），
    // 下发到客户端渲染层时优先使用浮岛锚点；原表字段保持原样保留在本配置中仅供对照。
    const rawRotation =
      rec.island_rotation !== undefined
        ? parseVec3(rec.island_rotation, `building_monsters[${index}].island_rotation`)
        : parseVec3(rec.rotation, `building_monsters[${index}].rotation`);
    spawns.push({
      id,
      areaId: requireNonNegativeInt(rec.idarea, `building_monsters[${index}].idarea`),
      position:
        rec.island_position !== undefined
          ? parseVec3(rec.island_position, `building_monsters[${index}].island_position`)
          : parseVec3(rec.position, `building_monsters[${index}].position`),
      rotation: degToRadVec3(rawRotation),
    });
  });

  const typeRows = asArray(root.building_monster_types, 'building_monster_types');
  if (typeRows.length === 0) failSeed('building_monster_types 不能为空');
  const types = new Map<number, TypeDef>();
  typeRows.forEach((row, index) => {
    const rec = asRecord(row, `building_monster_types[${index}]`);
    // 原表首行缺省 id（视作 0），其余行以 id 为准
    const typeId = rec.id === undefined ? 0 : requireNonNegativeInt(rec.id, `building_monster_types[${index}].id`);
    if (types.has(typeId)) failSeed(`building_monster_types 出现重复 id: ${typeId}`);
    const name = typeof rec.name === 'string' ? rec.name : '';
    const modelName = typeof rec.model_name === 'string' ? rec.model_name : '';
    if (!name || !modelName) failSeed(`building_monster_types[${index}] 缺少 name / model_name`);
    types.set(typeId, {
      typeId,
      name,
      modelName,
      bonusRatio: requirePositiveInt(rec.bonus_ratio, `building_monster_types[${index}].bonus_ratio`),
      manaMin: requireNonNegativeInt(rec.mana_min, `building_monster_types[${index}].mana_min`),
      manaMax: requireNonNegativeInt(rec.mana_max, `building_monster_types[${index}].mana_max`),
      foodMax: requireNonNegativeInt(rec.food_max, `building_monster_types[${index}].food_max`),
    });
  });

  const refresh = asRecord(root.refresh, 'refresh');
  const cycleMs = requirePositiveInt(refresh.cycleMs, 'refresh.cycleMs');
  let guaranteeTypeId: number | null = null;
  if (refresh.guaranteeTypeId !== undefined && refresh.guaranteeTypeId !== null) {
    const gid = requireNonNegativeInt(refresh.guaranteeTypeId, 'refresh.guaranteeTypeId');
    if (types.has(gid)) guaranteeTypeId = gid;
  }
  const typeWeights: Array<{ typeId: number; weight: number }> = [];
  for (const [index, item] of asArray(refresh.typeWeights ?? [], 'refresh.typeWeights').entries()) {
    const rec = asRecord(item, `refresh.typeWeights[${index}]`);
    const typeId = requireNonNegativeInt(rec.typeId, `refresh.typeWeights[${index}].typeId`);
    const weight = requireNonNegativeInt(rec.weight, `refresh.typeWeights[${index}].weight`);
    if (!types.has(typeId)) failSeed(`refresh.typeWeights[${index}].typeId=${typeId} 不在 building_monster_types 中`);
    if (weight > 0) typeWeights.push({ typeId, weight });
  }
  if (typeWeights.length === 0) failSeed('refresh.typeWeights 至少需要一个正权重类型');

  const combat = asRecord(root.combat, 'combat');
  const hpFieldRaw = combat.hpField === undefined ? 'mana_max' : String(combat.hpField);
  if (hpFieldRaw !== 'mana_max' && hpFieldRaw !== 'mana_min') failSeed('combat.hpField 仅支持 mana_max / mana_min');
  const hpField: 'mana_max' | 'mana_min' = hpFieldRaw;
  const enemySlot = combat.enemySlot === undefined ? 4 : requireNonNegativeInt(combat.enemySlot, 'combat.enemySlot');
  const maxRounds = requirePositiveInt(combat.maxRounds ?? 20, 'combat.maxRounds');
  const combatTypes = new Map<number, CombatTypeDef>();
  const combatRows = asArray(combat.types, 'combat.types');
  if (combatRows.length === 0) failSeed('combat.types 不能为空');
  combatRows.forEach((item, index) => {
    const rec = asRecord(item, `combat.types[${index}]`);
    const typeId = requireNonNegativeInt(rec.typeId, `combat.types[${index}].typeId`);
    if (!types.has(typeId)) failSeed(`combat.types[${index}].typeId=${typeId} 不在 building_monster_types 中`);
    const heroId = typeof rec.heroId === 'string' && rec.heroId.length > 0 ? rec.heroId : '';
    if (!heroId) failSeed(`combat.types[${index}].heroId 缺失`);
    combatTypes.set(typeId, {
      typeId,
      heroId,
      level: requirePositiveInt(rec.level, `combat.types[${index}].level`),
      star: requirePositiveInt(rec.star, `combat.types[${index}].star`),
    });
  });
  for (const typeId of types.keys()) {
    if (!combatTypes.has(typeId)) failSeed(`combat.types 缺少 building_monster_types 类型 ${typeId} 的战斗模板`);
  }

  const rewards = asRecord(root.rewards ?? {}, 'rewards');
  const bonusRatioDivisor = requirePositiveInt(rewards.bonusRatioDivisor ?? 100, 'rewards.bonusRatioDivisor');

  const friendAssist = asRecord(root.friendAssist ?? {}, 'friendAssist');
  const friendDailyLimit = requirePositiveInt(friendAssist.dailyLimit ?? 5, 'friendAssist.dailyLimit');

  return {
    spawns,
    types,
    cycleMs,
    guaranteeTypeId,
    typeWeights,
    hpField,
    enemySlot,
    maxRounds,
    combatTypes,
    bonusRatioDivisor,
    friendDailyLimit,
  };
}

const seedCache = new WeakMap<LoadedTables, Promise<CapitalMonsterSeed>>();

async function loadSeed(tables: LoadedTables): Promise<CapitalMonsterSeed> {
  const cached = seedCache.get(tables);
  if (cached) return cached;
  const load = (async () => {
    const primary = path.join(tables.dir, CAPITAL_MONSTERS_SEED_FILE);
    const fallback = path.resolve(SERVER_ROOT, DEFAULT_TABLES_DIR, CAPITAL_MONSTERS_SEED_FILE);
    let raw: string;
    try {
      raw = await readFile(primary, 'utf8');
    } catch {
      try {
        raw = await readFile(fallback, 'utf8');
      } catch {
        throw new TableLoadError(`${CAPITAL_MONSTERS_SEED_FILE}: 无法读取主城怪物配置表`);
      }
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new TableLoadError(`${CAPITAL_MONSTERS_SEED_FILE}: JSON 解析失败`);
    }
    return parseSeedConfig(parsed);
  })();
  seedCache.set(tables, load);
  return load;
}

/* --------------------------------- 周期与确定性生成 --------------------------------- */

interface CycleInfo {
  cycleStart: number;
  nextRefreshAt: number;
  dateKey: string;
  cycleIndex: number;
}

function cycleInfo(now: number, cycleMs: number): CycleInfo {
  const cycleStart = Math.floor(now / cycleMs) * cycleMs;
  return {
    cycleStart,
    nextRefreshAt: cycleStart + cycleMs,
    dateKey: new Date(cycleStart).toISOString().slice(0, 10),
    cycleIndex: Math.round(cycleStart / cycleMs),
  };
}

/** mulberry32：32 位确定性 PRNG（纯函数式，无外部状态依赖）。 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 以「周期序号」为种子为 5 个刷新点确定类型：同一周期所有玩家布局一致，跨周期变化；
 * 若当日无 guaranteeTypeId（小妖），强制把首个刷新点替换为小妖（保底可清剿）。
 */
function assignTypes(seed: CapitalMonsterSeed, cycleIndex: number): Map<number, number> {
  const rng = mulberry32((Math.imul(cycleIndex, 2654435761) ^ 0x9e3779b9) >>> 0);
  const weights = seed.typeWeights;
  const total = weights.reduce((sum, item) => sum + item.weight, 0);
  const picks: number[] = [];
  for (let i = 0; i < seed.spawns.length; i += 1) {
    let pick = weights[0]?.typeId ?? 0;
    let roll = rng() * total;
    for (const item of weights) {
      roll -= item.weight;
      if (roll < 0) {
        pick = item.typeId;
        break;
      }
    }
    picks.push(pick);
  }
  if (seed.guaranteeTypeId !== null && !picks.includes(seed.guaranteeTypeId) && picks.length > 0) {
    picks[0] = seed.guaranteeTypeId;
  }
  return new Map(seed.spawns.map((spawn, index) => [spawn.id, picks[index] as number]));
}

function computeRewards(seed: CapitalMonsterSeed, type: TypeDef): Reward[] {
  // 清剿奖励：floor(mana_max * bonus_ratio / divisor) 灵气 + floor(food_max * bonus_ratio / divisor) 铜钱
  const spirit = Math.floor((type.manaMax * type.bonusRatio) / seed.bonusRatioDivisor);
  const copper = Math.floor((type.foodMax * type.bonusRatio) / seed.bonusRatioDivisor);
  const rewards: Reward[] = [];
  if (spirit > 0) rewards.push({ type: 'SPIRIT', amount: spirit });
  if (copper > 0) rewards.push({ type: 'COPPER', amount: copper });
  return rewards;
}

/* --------------------------------- 数据行与视图映射 --------------------------------- */

interface MonsterRow {
  monsterId: string;
  typeId: number;
  hp: number;
  maxHp: number;
  spawnedAt: number;
  clearedAt: number;
  dateKey: string;
}

async function readMonsterRows(
  exec: DbExecutor,
  playerId: string,
  dateKey: string,
): Promise<Map<string, MonsterRow>> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT monster_id, type, hp, max_hp, spawned_at, cleared_at, date_key
        FROM player_building_monsters
        WHERE player_id = ${playerId} AND date_key = ${dateKey}`,
  );
  const map = new Map<string, MonsterRow>();
  for (const row of rows) {
    const monsterId = str(row.monster_id);
    if (!monsterId) continue;
    map.set(monsterId, {
      monsterId,
      typeId: num(row.type),
      hp: num(row.hp),
      maxHp: num(row.max_hp),
      spawnedAt: num(row.spawned_at),
      clearedAt: num(row.cleared_at),
      dateKey: str(row.date_key),
    });
  }
  return map;
}

function findSpawn(seed: CapitalMonsterSeed, monsterId: string): SpawnDef | undefined {
  return seed.spawns.find((spawn) => String(spawn.id) === monsterId);
}

function buildMonster(seed: CapitalMonsterSeed, spawn: SpawnDef, row: MonsterRow): CapitalMonster {
  const type = seed.types.get(row.typeId);
  if (!type) throw appError('INTERNAL_ERROR', `主城怪物类型配置缺失: ${row.typeId}`);
  const cleared = row.clearedAt > 0;
  const status: CapitalMonsterStatus = cleared ? 'cleared' : row.hp <= 0 ? 'defeated' : 'active';
  return {
    id: String(spawn.id),
    spawnId: spawn.id,
    areaId: spawn.areaId,
    typeId: type.typeId,
    typeName: type.name,
    modelName: type.modelName,
    bonusRatio: type.bonusRatio,
    position: { ...spawn.position },
    rotation: { ...spawn.rotation },
    status,
    hp: Math.max(0, row.hp),
    maxHp: Math.max(0, row.maxHp),
    spawnedAt: row.spawnedAt,
    dateKey: row.dateKey,
    clearedAt: cleared ? row.clearedAt : null,
    rewards: computeRewards(seed, type),
  };
}

function toMonsterList(seed: CapitalMonsterSeed, rows: Map<string, MonsterRow>): CapitalMonster[] {
  const monsters: CapitalMonster[] = [];
  for (const spawn of seed.spawns) {
    const row = rows.get(String(spawn.id));
    if (row) monsters.push(buildMonster(seed, spawn, row));
  }
  return monsters;
}

interface SpawnEnsured {
  cycle: CycleInfo;
  rows: Map<string, MonsterRow>;
  spawned: number;
}

/**
 * 懒刷新：保证当日（当前周期）的 5 个刷新点在 player_building_monsters 中存在且状态有效。
 * - 同周期已有行 → 不重抽、不覆盖（幂等）；
 * - 跨周期（date_key 变化）→ 以 ON CONFLICT 覆盖旧行并重置 hp/cleared_at（每日重新生成）。
 */
async function ensureSpawned(
  exec: DbExecutor,
  seed: CapitalMonsterSeed,
  playerId: string,
  now: number,
): Promise<SpawnEnsured> {
  const cycle = cycleInfo(now, seed.cycleMs);
  const rows = await readMonsterRows(exec, playerId, cycle.dateKey);
  const assignments = assignTypes(seed, cycle.cycleIndex);
  let spawned = 0;
  for (const spawn of seed.spawns) {
    const key = String(spawn.id);
    if (rows.has(key)) continue;
    const typeId = assignments.get(spawn.id) ?? seed.guaranteeTypeId ?? 0;
    const type = seed.types.get(typeId);
    if (!type) throw appError('INTERNAL_ERROR', `主城怪物类型配置缺失: ${typeId}`);
    const maxHp = seed.hpField === 'mana_min' ? type.manaMin : type.manaMax;
    await runRawStatement(
      exec,
      sql`INSERT INTO player_building_monsters
            (player_id, monster_id, type, hp, max_hp, spawned_at, cleared_at, date_key, updated_at)
          VALUES (${playerId}, ${key}, ${String(typeId)}, ${maxHp}, ${maxHp}, ${now}, 0, ${cycle.dateKey}, ${now})
          ON CONFLICT (player_id, monster_id) DO UPDATE SET
            type = excluded.type,
            hp = excluded.hp,
            max_hp = excluded.max_hp,
            spawned_at = excluded.spawned_at,
            cleared_at = 0,
            date_key = excluded.date_key,
            updated_at = excluded.updated_at
          WHERE player_building_monsters.date_key <> excluded.date_key`,
    );
    spawned += 1;
  }
  if (spawned > 0) {
    // 以落库后的权威行回填（并发 INSERT 命中 DO NOTHING 语义时不会被本地乐观值覆盖）
    return { cycle, rows: await readMonsterRows(exec, playerId, cycle.dateKey), spawned };
  }
  return { cycle, rows, spawned };
}

/* --------------------------------- 战斗演算辅助 --------------------------------- */

interface BattlePlan {
  battleReport: BattleReport;
  won: boolean;
  seed: number;
}

async function runMonsterBattle(
  ctx: CapitalMonstersCtx,
  repos: ReturnType<typeof createRepositories>,
  seed: CapitalMonsterSeed,
  playerId: string,
  typeId: number,
  now: number,
): Promise<BattlePlan> {
  await settlePlayerState(repos, ctx.tables, playerId, now);
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const battleContext = await loadPlayerBattleContext(repos, ctx.tables, playerId, techSpirit);
  if (battleContext.units.length === 0) {
    throw appError('FORMATION_INVALID', '请先布阵再挑战主城怪物');
  }
  const combatType = seed.combatTypes.get(typeId);
  if (!combatType) throw appError('INTERNAL_ERROR', `主城怪物战斗模板缺失: ${typeId}`);
  const enemyUnits = buildEnemyUnits(
    [{ slot: seed.enemySlot, heroId: combatType.heroId, level: combatType.level, star: combatType.star }],
    ctx.tables,
  );
  if (enemyUnits.length === 0) throw appError('INTERNAL_ERROR', '主城怪物未配置有效敌人');
  const battleSeed = ctx.nextSeed();
  const battleReport = simulateBattle({
    mode: 'PVE',
    seed: battleSeed,
    maxRounds: seed.maxRounds,
    units: [...battleContext.units, ...enemyUnits],
    ...(battleContext.spiritBeast ? { spiritBeasts: { PLAYER: battleContext.spiritBeast } } : {}),
  });
  const won = battleReport.summary.winnerSide === 'PLAYER';
  return { battleReport, won, seed: battleSeed };
}

/* --------------------------------- 自己主城 --------------------------------- */

export async function listCapitalMonsters(
  ctx: CapitalMonstersCtx,
  playerId: string,
): Promise<CapitalMonstersResponse> {
  const seed = await loadSeed(ctx.tables);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const res = await ensureSpawned(tx, seed, playerId, now);
    return {
      dateKey: res.cycle.dateKey,
      cycleStart: res.cycle.cycleStart,
      nextRefreshAt: res.cycle.nextRefreshAt,
      cycleMs: seed.cycleMs,
      monsters: toMonsterList(seed, res.rows),
    };
  });
}

export async function refreshCapitalMonsters(
  ctx: CapitalMonstersCtx,
  playerId: string,
): Promise<CapitalMonsterRefreshResponse> {
  const seed = await loadSeed(ctx.tables);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const res = await ensureSpawned(tx, seed, playerId, now);
    return {
      refreshed: res.spawned > 0,
      spawned: res.spawned,
      dateKey: res.cycle.dateKey,
      nextRefreshAt: res.cycle.nextRefreshAt,
      monsters: toMonsterList(seed, res.rows),
    };
  });
}

export async function battleCapitalMonster(
  ctx: CapitalMonstersCtx,
  playerId: string,
  monsterId: string,
): Promise<CapitalMonsterBattleResponse> {
  const seed = await loadSeed(ctx.tables);
  const now = ctx.now();
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const res = await ensureSpawned(tx, seed, playerId, now);
    const spawn = findSpawn(seed, monsterId);
    if (!spawn) throw appError('NOT_FOUND', '主城怪物刷新点不存在');
    const row = res.rows.get(monsterId);
    if (!row) throw appError('NOT_FOUND', '主城怪物尚未刷新');
    // 归属校验：只能挑战本人主城、当日未清剿且未被击败的怪物
    if (row.clearedAt > 0) {
      throw appError('CONFLICT', '该怪物今日已被清剿', { code: 'MONSTER_ALREADY_CLEARED' });
    }
    if (row.hp <= 0) {
      throw appError('CONFLICT', '该怪物已被击败，请直接清剿', { code: 'MONSTER_ALREADY_DEFEATED' });
    }

    const plan = await runMonsterBattle(ctx, repos, seed, playerId, row.typeId, now);

    if (plan.won) {
      const updatedRows = await selectRawRows(
        tx,
        sql`UPDATE player_building_monsters SET hp = 0, updated_at = ${now}
            WHERE player_id = ${playerId} AND monster_id = ${monsterId}
              AND date_key = ${res.cycle.dateKey} AND hp > 0 AND cleared_at = 0
            RETURNING monster_id`,
      );
      if (updatedRows.length !== 1) {
        throw appError('CONFLICT', '该怪物已被击败，请直接清剿', { code: 'MONSTER_ALREADY_DEFEATED' });
      }
      row.hp = 0;
    }

    // 权威战报落库供 3D 回放（战斗本身不发奖，rewardsJson 为空）
    const replayId = randomUUID();
    await repos.replays.create({
      id: replayId,
      playerId,
      opponentId: `capital_monster:${monsterId}:${res.cycle.dateKey}`,
      mode: 'PVE',
      stageId: null,
      seed: plan.seed,
      won: plan.won,
      reportJson: JSON.stringify(plan.battleReport),
      rewardsJson: JSON.stringify([]),
      createdAt: now,
    });

    return {
      monster: buildMonster(seed, spawn, row),
      won: plan.won,
      battleReport: plan.battleReport,
      replayId,
      nextRefreshAt: res.cycle.nextRefreshAt,
    };
  });
}

export async function clearCapitalMonster(
  ctx: CapitalMonstersCtx,
  playerId: string,
  monsterId: string,
): Promise<CapitalMonsterClearResponse> {
  const seed = await loadSeed(ctx.tables);
  const now = ctx.now();
  try {
    return await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const res = await ensureSpawned(tx, seed, playerId, now);
      const spawn = findSpawn(seed, monsterId);
      if (!spawn) throw appError('NOT_FOUND', '主城怪物刷新点不存在');
      const row = res.rows.get(monsterId);
      if (!row) throw appError('NOT_FOUND', '主城怪物尚未刷新');

      // 幂等：同周期已清剿 → 直接返回，不发奖
      if (row.clearedAt > 0) {
        return {
          monster: buildMonster(seed, spawn, row),
          alreadyCleared: true,
          rewards: [],
          nextRefreshAt: res.cycle.nextRefreshAt,
        };
      }
      if (row.hp > 0) {
        throw appError('CONFLICT', '请先击败怪物再清剿', { code: 'MONSTER_NOT_DEFEATED' });
      }
      const type = seed.types.get(row.typeId);
      if (!type) throw appError('INTERNAL_ERROR', `主城怪物类型配置缺失: ${row.typeId}`);

      // 条件更新抢占清剿权（仅 cleared_at = 0 且 hp <= 0 的行可被置位）
      await runRawStatement(
        tx,
        sql`UPDATE player_building_monsters SET cleared_at = ${now}, updated_at = ${now}
            WHERE player_id = ${playerId} AND monster_id = ${monsterId}
              AND date_key = ${res.cycle.dateKey} AND cleared_at = 0 AND hp <= 0`,
      );

      // 发奖走 reward_ledger 幂等键：并发或重复请求的第二次会被 EVENT_ALREADY_CLAIMED 拦截（外层捕获转幂等响应）
      const granted = await applyRewardsWithLedger(repos, ctx.tables, playerId, computeRewards(seed, type), now, {
        sourceType: REWARD_SOURCE_CLEAR,
        sourceId: `${monsterId}:${res.cycle.dateKey}`,
        idempotencyKey: `${REWARD_SOURCE_CLEAR}:${monsterId}:${res.cycle.dateKey}`,
      });
      row.clearedAt = now;
      // ref: 原版 activity_quest_templates id=2 tips='击杀主城妖魔'；清剿成功发奖后计 1 次
      await recordActivityQuestEvent(repos, ctx.tables, playerId, { templateIds: [2], now });
      // ref: 原版 activitys.json id=24 击败复仇魔王；js-next 暂以主城魔王/变异魔王（building_monster_types id=2/3）清剿结算承载，M2 原版 campaigns id=122 逆袭的魔王独立关落地后切回
      if (type.typeId === 2 || type.typeId === 3) {
        await recordQuestEvent(repos, ctx.tables, playerId, { activityId: 24, now });
      }
      return {
        monster: buildMonster(seed, spawn, row),
        alreadyCleared: false,
        rewards: granted,
        nextRefreshAt: res.cycle.nextRefreshAt,
      };
    });
  } catch (error) {
    if (error instanceof AppError && error.code === 'EVENT_ALREADY_CLAIMED') {
      // 并发/重复清剿：奖励已由先到请求发放，本请求幂等返回当前状态
      return ctx.db.withTransaction(async (tx) => {
        const res = await ensureSpawned(tx, seed, playerId, now);
        const spawn = findSpawn(seed, monsterId);
        const row = res.rows.get(monsterId);
        if (!spawn || !row) throw appError('NOT_FOUND', '主城怪物刷新点不存在');
        return {
          monster: buildMonster(seed, spawn, row),
          alreadyCleared: true,
          rewards: [],
          nextRefreshAt: res.cycle.nextRefreshAt,
        };
      });
    }
    throw error;
  }
}

/* --------------------------------- 好友协助 --------------------------------- */

interface FriendLookup {
  friendId: string;
  friendName: string;
}

async function requireFriend(
  repos: ReturnType<typeof createRepositories>,
  playerId: string,
  friendId: string,
  now: number,
): Promise<FriendLookup> {
  const relations = await getSocialRelations(repos, playerId, now);
  const friend = relations.friends.find((item) => item.id === friendId);
  if (!friend) throw appError('FORBIDDEN', '仅可查看或协助好友的主城怪物');
  return { friendId: friend.id, friendName: friend.name };
}

async function readAssistsToday(
  exec: DbExecutor,
  helperPlayerId: string,
  friendId: string,
  dateKey: string,
): Promise<number> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT assists FROM player_friend_monster_assists
        WHERE player_id = ${helperPlayerId} AND friend_id = ${friendId} AND date_key = ${dateKey}`,
  );
  const row = rows[0];
  return row ? num(row.assists) : 0;
}

/**
 * 原子累计一次当日协助次数（单条 upsert + RETURNING）：
 * 行不存在 → 插入 assists=1；行已存在 → +1。奖励上限由调用方按 assistsBefore 判定。
 */
async function claimAssistSlot(
  exec: DbExecutor,
  helperPlayerId: string,
  friendId: string,
  dateKey: string,
  now: number,
): Promise<number> {
  const rows = await selectRawRows(
    exec,
    sql`INSERT INTO player_friend_monster_assists (player_id, friend_id, date_key, assists, updated_at)
        VALUES (${helperPlayerId}, ${friendId}, ${dateKey}, 1, ${now})
        ON CONFLICT (player_id, friend_id, date_key) DO UPDATE SET
          assists = player_friend_monster_assists.assists + 1,
          updated_at = excluded.updated_at
        RETURNING assists`,
  );
  const row = rows[0];
  if (!row) throw appError('INTERNAL_ERROR', '协助次数写入失败');
  return num(row.assists);
}

export async function getFriendCapitalMonsters(
  ctx: CapitalMonstersCtx,
  playerId: string,
  friendIdRaw: string,
): Promise<CapitalFriendMonstersResponse> {
  const seed = await loadSeed(ctx.tables);
  const now = ctx.now();
  const friendId = friendIdRaw.trim();
  if (friendId === playerId) {
    throw appError('FORBIDDEN', '不能以好友身份查看自己的主城', { code: 'CANNOT_ASSIST_SELF' });
  }
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const friend = await requireFriend(repos, playerId, friendId, now);
    const res = await ensureSpawned(tx, seed, friendId, now);
    const assistsToday = await readAssistsToday(tx, playerId, friendId, res.cycle.dateKey);
    const dailyLimit = seed.friendDailyLimit;
    return {
      friendId: friend.friendId,
      friendName: friend.friendName,
      dateKey: res.cycle.dateKey,
      nextRefreshAt: res.cycle.nextRefreshAt,
      monsters: toMonsterList(seed, res.rows),
      assistsToday,
      dailyLimit,
      remainingAssists: Math.max(0, dailyLimit - assistsToday),
    };
  });
}

export async function assistFriendCapitalMonster(
  ctx: CapitalMonstersCtx,
  playerId: string,
  friendIdRaw: string,
  monsterId: string,
): Promise<CapitalFriendMonsterAssistResponse> {
  const seed = await loadSeed(ctx.tables);
  const now = ctx.now();
  const friendId = friendIdRaw.trim();
  if (friendId === playerId) {
    throw appError('FORBIDDEN', '不能协助自己的主城', { code: 'CANNOT_ASSIST_SELF' });
  }
  // 阶段7连接件：协助降妖接入 01 战斗冷却（monster_help），时长由种子 hooks.cdTierIndex → battleCds 决定
  await ensureWave7CooldownSchema(ctx.db);
  const cooldownCfg = await loadWave7CooldownConfig(ctx.tables.dir);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const friend = await requireFriend(repos, playerId, friendId, now);
    const res = await ensureSpawned(tx, seed, friendId, now);
    const dateKey = res.cycle.dateKey;
    const spawn = findSpawn(seed, monsterId);
    if (!spawn) throw appError('NOT_FOUND', '主城怪物刷新点不存在');
    const row = res.rows.get(monsterId);
    if (!row) throw appError('NOT_FOUND', '主城怪物尚未刷新');

    // 0x4C1 result=1 语义：好友怪物已被击杀则拒绝（已被清剿同样拒绝）
    if (row.clearedAt > 0) {
      throw appError('CONFLICT', '该怪物已被清剿', { code: 'MONSTER_ALREADY_CLEARED' });
    }
    if (row.hp <= 0) {
      throw appError('CONFLICT', '该怪物已被击杀', { code: 'MONSTER_ALREADY_DEFEATED' });
    }

    const dailyLimit = seed.friendDailyLimit;
    const assistsBefore = await readAssistsToday(tx, playerId, friendId, dateKey);
    const type = seed.types.get(row.typeId);
    if (!type) throw appError('INTERNAL_ERROR', `主城怪物类型配置缺失: ${row.typeId}`);

    // 等级/次数/目标校验之后、战斗演算之前检查冷却：冷却中直接拒绝，不消耗演算与存档
    await assertWave7CooldownReady(tx, playerId, COOLDOWN_MONSTER_HELP, cooldownCfg, now);

    const plan = await runMonsterBattle(ctx, repos, seed, playerId, row.typeId, now);

    let rewards: Reward[] = [];
    let assistsToday = assistsBefore;
    let rewardBlocked = false;
    // 原版 0x4C1 / texts 20186：超过每日上限后仍可协助战斗并击杀怪物，只是不再获得奖励
    if (plan.won) {
      // 1) 协助击杀：好友主城怪物转 defeated（房主后续自行 clear 领奖）
      const updatedRows = await selectRawRows(
        tx,
        sql`UPDATE player_building_monsters SET hp = 0, updated_at = ${now}
            WHERE player_id = ${friendId} AND monster_id = ${monsterId}
              AND date_key = ${dateKey} AND hp > 0 AND cleared_at = 0
            RETURNING monster_id`,
      );
      if (updatedRows.length !== 1) {
        throw appError('CONFLICT', '该怪物已被击杀', { code: 'MONSTER_ALREADY_DEFEATED' });
      }
      row.hp = 0;
      // 2) 原子占用一次当日协助计数，按自增后的权威返回值判定是否超限（消除 PG READ COMMITTED 并发竞态）
      assistsToday = await claimAssistSlot(tx, playerId, friendId, dateKey, now);
      rewardBlocked = assistsToday > dailyLimit;
      // 3) 0x4C1：前 dailyLimit 次协助击杀奖励（bonuses）归协助者，经 reward_ledger 幂等入账
      if (!rewardBlocked) {
        rewards = await applyRewardsWithLedger(repos, ctx.tables, playerId, computeRewards(seed, type), now, {
          sourceType: REWARD_SOURCE_ASSIST,
          sourceId: `${friendId}:${monsterId}:${dateKey}`,
          idempotencyKey: `${REWARD_SOURCE_ASSIST}:${friendId}:${monsterId}:${dateKey}`,
        });
      }
      // 4) 阶段7连接件：协助胜利并写结算后，同一事务内启动 01 外部触发冷却（时长读种子）
      await triggerExternalWave7Cooldown(
        tx,
        playerId,
        COOLDOWN_MONSTER_HELP,
        resolveWave7ExternalCooldownSec(cooldownCfg, COOLDOWN_MONSTER_HELP),
        now,
      );
    }

    // 助战战报同样落库供 3D 回放（reward 记录在 rewardsJson，供回放结算展示）
    const replayId = randomUUID();
    await repos.replays.create({
      id: replayId,
      playerId,
      opponentId: `capital_monster:${friendId}:${monsterId}:${dateKey}`,
      mode: 'PVE',
      stageId: null,
      seed: plan.seed,
      won: plan.won,
      reportJson: JSON.stringify(plan.battleReport),
      rewardsJson: JSON.stringify(rewards),
      createdAt: now,
    });

    return {
      friendId: friend.friendId,
      friendName: friend.friendName,
      monster: buildMonster(seed, spawn, row),
      won: plan.won,
      battleReport: plan.battleReport,
      replayId,
      rewards,
      rewardBlocked,
      message: rewardBlocked ? `协助击杀已达${dailyLimit}次，不再获得奖励` : null,
      assistsToday,
      dailyLimit,
      remainingAssists: Math.max(0, dailyLimit - assistsToday),
    };
  });
}
