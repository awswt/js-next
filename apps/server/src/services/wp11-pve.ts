/**
 * Phase 9.5 WP11 权威服务：高阶 PVE 副本群（木人巷 / 镇妖塔 200 层 / 试炼塔 46 关 / 八卦塔 /
 * 地阁 / 斩妖训练 / 兑泽寺）。
 *
 * 架构红线：
 * - 所有战斗复用 @js/shared 的确定性九宫格引擎 simulateBattle（种子由路由 ctx.nextSeed() 注入）；
 * - 体力/元宝扣除、进度推进、首通判定、里程碑/宝箱领取全部在事务内由权威服务完成；
 * - 首通与领取写入 `p9_wp11_claims` 唯一索引 `(player_id, mode, claim_key)` 防重领；
 * - 每日次数写入 `p9_wp11_daily`（player_id, mode, date_key 唯一），跨日自动重置；
 * - 配置数据全部来自 `data/tables/seed/wp11-pve.json`（由 scripts/extract/build-wp11-pve.py 生成）。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import {
  createSeededRng,
  simulateBattle,
  WP11_BAGUA_HP_RECOVER_INIT,
  WP11_BAGUA_REVIVE_INIT,
  WP11_BAGUA_ONE_KILL_GOLD,
  WP11_EARTH_ONE_KILL_GOLD,
  WP11_EARTH_REVIVE_GOLD,
  WP11_EARTH_STEP_MAX,
  WP11_LAKE_BONUS_MAX_RANK,
  WP11_LAKE_BONUS_STEP,
  WP11_LAKE_ONE_KILL_GOLD,
  WP11_LAKE_REFRESH_GOLD,
  WP11_ZHENYAOTA_REFRESH_LIMIT,
  WP11_ZHENYAOTA_TILI_BUY_LIMIT,
  WP11_ZHENYAOTA_TILI_ITEM_ID,
  WP11_ZHENYAOTA_TILI_ITEM_PER_UNIT,
  WP11_ZHENYAOTA_TILI_MAX,
  WP11_ZHENYAOTA_TILI_PRICE,
  wp11BaguaRemoveCost,
  wp11BaguaBuyQuote,
  wp11BestScore,
  wp11BuildEnemyViews,
  wp11CheckChallenge,
  wp11CheckSweep,
  wp11ClaimKey,
  wp11EvaluateBattle,
  wp11EvaluateDummyReport,
  wp11EvaluateLakeTempleCondition,
  wp11ModeLabelFor,
  wp11ModeStages,
  wp11NextStageIndex,
  wp11RefreshGoldCost,
  wp11ResolveStage,
  wp11SelectRewards,
  wp11SealMonsterExp,
  wp11SweepRewards,
  Wp11PveSeedSchema,
  type BattleSpiritBeastSnapshot,
  type BattleUnitSnapshot,
  type PlayerStateResponse,
  type Reward,
  type Wp11ActionRequest,
  type Wp11ActionResponse,
  type Wp11AnyModeConfig,
  type Wp11BaguaConfig,
  type Wp11ChallengeResponse,
  type Wp11ClaimResponse,
  type Wp11DummyConfig,
  type Wp11DummyLeaderboardResponse,
  type Wp11EarthPavilionConfig,
  type Wp11LakeTempleConfig,
  type Wp11ModeAction,
  type Wp11ModeDetailResponse,
  type Wp11ModeStateView,
  type Wp11PveMode,
  type Wp11PveSeed,
  type Wp11PveStateResponse,
  type Wp11StageConfig,
  type Wp11StageCondition,
  type Wp11StageView,
  type Wp11SweepResponse,
} from '@js/shared';
import { DEFAULT_TABLES_DIR, SERVER_ROOT, TableLoadError, type LoadedTables } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import {
  p9Wp11Claims,
  p9Wp11Daily,
  p9Wp11ModeState,
  p9Wp11Progress,
  type P9Wp11ClaimRow,
  type P9Wp11DailyRow,
  type P9Wp11ProgressRow,
} from '../db/schema.js';
import type { Repositories } from '../db/repositories.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { grantWp10ArtifactInstance } from './wp10-instance-grants.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import {
  buildEnemySpiritBeastForTowerFloor,
  loadSpiritsParity,
} from './spirits-config.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { recordPlayerConsumeInTx } from './p97-consume-ledger.js';
import { settlePlayerState, utcDateString } from './player-state.js';
import { applyRewards } from './rewards.js';
import { filterTowerLotteryCandidates, weightedPickChestItem } from './p7-pve-towers.js';

const WP11_TABLE_FILE = 'wp11-pve.json';
const seedCache = new Map<string, Promise<Wp11PveSeed>>();

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function modeSection(seed: Wp11PveSeed, mode: Wp11PveMode): Wp11AnyModeConfig {
  switch (mode) {
    case 'dummy':
      return seed.config.dummy;
    case 'zhenyaota':
      return seed.config.zhenyaota;
    case 'trials':
      return seed.config.trials;
    case 'bagua':
      return seed.config.bagua;
    case 'earthPavilion':
      return seed.config.earthPavilion;
    case 'sealMonster':
      return seed.config.sealMonster;
    case 'lakeTemple':
      return seed.config.lakeTemple;
  }
}

function validateSeedRefs(seed: Wp11PveSeed, tables: LoadedTables): void {
  const checkRewards = (rewards: readonly Reward[], label: string) => {
    for (const reward of rewards) {
      if (reward.type === 'ITEM' && (!reward.itemId || !tables.itemsById.has(reward.itemId))) {
        throw new TableLoadError(`${WP11_TABLE_FILE}: ${label} 引用了不存在的道具 ${reward.itemId ?? '<missing>'}`);
      }
    }
  };
  const modes: Wp11PveMode[] = ['dummy', 'zhenyaota', 'trials', 'bagua', 'earthPavilion', 'sealMonster', 'lakeTemple'];
  for (const mode of modes) {
    for (const stage of wp11ModeStages(modeSection(seed, mode))) {
      for (const enemy of stage.enemies) {
        if (!tables.heroesById.has(enemy.heroId)) {
          throw new TableLoadError(`${WP11_TABLE_FILE}: ${stage.id} 引用了不存在的武将 ${enemy.heroId}`);
        }
      }
      checkRewards(stage.firstClearRewards, `${stage.id} 首通奖励`);
      checkRewards(stage.repeatRewards, `${stage.id} 重复奖励`);
      for (const chest of stage.chestPool ?? []) checkRewards([chest.reward], `${stage.id} 宝箱 ${chest.id}`);
    }
  }
  for (const milestone of seed.config.dummy.damageMilestones) {
    checkRewards(milestone.rewards, `木人巷里程碑 ${milestone.id}`);
  }
}

async function readAndParseSeed(tables: LoadedTables): Promise<Wp11PveSeed> {
  const primaryPath = path.join(tables.dir, WP11_TABLE_FILE);
  const fallbackPath = path.resolve(SERVER_ROOT, DEFAULT_TABLES_DIR, WP11_TABLE_FILE);
  let raw: string;
  try {
    raw = await readFile(primaryPath, 'utf8');
  } catch {
    try {
      raw = await readFile(fallbackPath, 'utf8');
    } catch (error) {
      throw new TableLoadError(`无法读取配置表 ${WP11_TABLE_FILE}`, { cause: error });
    }
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new TableLoadError(`配置表 ${WP11_TABLE_FILE} JSON 解析失败`, { cause: error });
  }
  const parsed = Wp11PveSeedSchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .slice(0, 8)
      .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
      .join('; ');
    throw new TableLoadError(`配置表 ${WP11_TABLE_FILE} 校验失败: ${issues}`);
  }
  validateSeedRefs(parsed.data, tables);
  return deepFreeze(parsed.data);
}

/** 加载并缓存 WP11 配置（随 LoadedTables.dir 隔离缓存）。 */
export async function loadWp11PveSeed(tables: LoadedTables): Promise<Wp11PveSeed> {
  const cacheKey = tables.dir;
  let pending = seedCache.get(cacheKey);
  if (!pending) {
    pending = readAndParseSeed(tables).catch((error) => {
      seedCache.delete(cacheKey);
      throw error;
    });
    seedCache.set(cacheKey, pending);
  }
  return pending;
}

/**
 * Wave R1 Ch.75：读取某副本模式在原版配置里的开放等级（`config.<mode>.openLevel`）。
 * 路由层硬锁与事务内 requireUnlocked 共用同一份权威数值，防止两处阈值漂移。
 */
export async function getWp11ModeOpenLevel(tables: LoadedTables, mode: Wp11PveMode): Promise<number> {
  const seed = await loadWp11PveSeed(tables);
  return modeSection(seed, mode).openLevel;
}

/* -------------------------------------------------------------------------- */
/* 行解析与持久化辅助                                                          */
/* -------------------------------------------------------------------------- */

function parseExtraNumbers(raw: string | null | undefined): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

/* -------------------------------------------------------------------------- */
/* Wave 6B：副本专属持久状态（存于既有 p9_wp11_mode_state.state_json，不新增迁移）  */
/* -------------------------------------------------------------------------- */

interface StoredBaguaHero {
  id: string;
  templateId: string;
  name: string;
  hp: number;
  maxHp: number;
  dead: boolean;
}

interface StoredBaguaState {
  heroes: StoredBaguaHero[];
  hpRecoverNum: number;
  reviveNum: number;
  lottery: { stageId: string; removedIds: string[] } | null;
}

interface StoredEarthState {
  isDead: boolean;
  step: number;
  retryTime: number;
  pendingStageId: string | null;
  floorStageId: string | null;
}

interface StoredLakeState {
  tier: number;
  bonusRank: number;
  isLevelup: boolean;
  refreshedCount: number;
  condition: Wp11StageCondition | null;
}

interface StoredModeState {
  tili?: number;
  bagua?: StoredBaguaState;
  earth?: StoredEarthState;
  lake?: StoredLakeState;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function parseModeState(raw: string | null | undefined): StoredModeState {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return parsed as StoredModeState;
  } catch {
    return {};
  }
}

async function findModeState(exec: DbExecutor, playerId: string, mode: Wp11PveMode): Promise<StoredModeState> {
  const rows = await exec
    .select()
    .from(p9Wp11ModeState)
    .where(and(eq(p9Wp11ModeState.playerId, playerId), eq(p9Wp11ModeState.mode, mode)))
    .limit(1);
  return parseModeState(rows[0]?.stateJson);
}

async function saveModeState(
  exec: DbExecutor,
  playerId: string,
  mode: Wp11PveMode,
  state: StoredModeState,
  now: number,
): Promise<void> {
  const stateJson = JSON.stringify(state);
  await exec
    .insert(p9Wp11ModeState)
    .values({ playerId, mode, stateJson, updatedAt: now })
    .onConflictDoUpdate({
      target: [p9Wp11ModeState.playerId, p9Wp11ModeState.mode],
      set: { stateJson, updatedAt: now },
    });
}

function readZhenyaotaState(state: StoredModeState): { tili: number } {
  const raw = state.tili;
  const tili = typeof raw === 'number' && Number.isFinite(raw) ? clampInt(raw, 0, WP11_ZHENYAOTA_TILI_MAX) : WP11_ZHENYAOTA_TILI_MAX;
  return { tili };
}

function readBaguaState(state: StoredModeState): StoredBaguaState {
  const raw = state.bagua;
  const heroes: StoredBaguaHero[] = [];
  if (raw && Array.isArray(raw.heroes)) {
    for (const item of raw.heroes) {
      if (!item || typeof item.id !== 'string' || item.id.length === 0) continue;
      const maxHp = typeof item.maxHp === 'number' && Number.isFinite(item.maxHp) ? Math.max(1, Math.floor(item.maxHp)) : 1;
      const hpRaw = typeof item.hp === 'number' && Number.isFinite(item.hp) ? Math.floor(item.hp) : maxHp;
      const hp = Math.max(0, Math.min(maxHp, hpRaw));
      const templateId = typeof item.templateId === 'string' && item.templateId ? item.templateId : item.id;
      const name = typeof item.name === 'string' && item.name ? item.name : templateId;
      heroes.push({ id: item.id, templateId, name, hp, maxHp, dead: item.dead === true || hp <= 0 });
    }
  }
  const hpRecoverNum =
    raw && typeof raw.hpRecoverNum === 'number' && Number.isFinite(raw.hpRecoverNum)
      ? Math.max(0, Math.floor(raw.hpRecoverNum))
      : WP11_BAGUA_HP_RECOVER_INIT;
  const reviveNum =
    raw && typeof raw.reviveNum === 'number' && Number.isFinite(raw.reviveNum)
      ? Math.max(0, Math.floor(raw.reviveNum))
      : WP11_BAGUA_REVIVE_INIT;
  let lottery: StoredBaguaState['lottery'] = null;
  if (raw?.lottery && typeof raw.lottery.stageId === 'string' && Array.isArray(raw.lottery.removedIds)) {
    lottery = {
      stageId: raw.lottery.stageId,
      removedIds: raw.lottery.removedIds.filter((id): id is string => typeof id === 'string'),
    };
  }
  return { heroes, hpRecoverNum, reviveNum, lottery };
}

function readEarthState(state: StoredModeState): StoredEarthState {
  const raw = state.earth;
  return {
    isDead: raw?.isDead === true,
    step: typeof raw?.step === 'number' && Number.isFinite(raw.step) ? clampInt(raw.step, 0, WP11_EARTH_STEP_MAX) : 0,
    retryTime: typeof raw?.retryTime === 'number' && Number.isFinite(raw.retryTime) ? Math.max(0, Math.floor(raw.retryTime)) : 0,
    pendingStageId: typeof raw?.pendingStageId === 'string' && raw.pendingStageId ? raw.pendingStageId : null,
    floorStageId: typeof raw?.floorStageId === 'string' && raw.floorStageId ? raw.floorStageId : null,
  };
}

function parseStoredLakeCondition(raw: unknown): Wp11StageCondition | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const type = Number(value.type);
  const param = Number(value.param);
  const levelupType = Number(value.levelupType);
  const levelupParam = Number(value.levelupParam);
  const maxLevel = Number(value.maxLevel);
  if (
    !Number.isInteger(type) ||
    type < 1 ||
    !Number.isInteger(param) ||
    param < 0 ||
    !Number.isInteger(levelupType) ||
    levelupType < 1 ||
    !Number.isInteger(levelupParam) ||
    levelupParam < 0 ||
    !Number.isInteger(maxLevel) ||
    maxLevel < 1
  ) {
    return null;
  }
  return { type, param, levelupType, levelupParam, maxLevel };
}

function lakeConditionSignature(condition: Wp11StageCondition): string {
  return `${condition.type}:${condition.param}:${condition.levelupType}:${condition.levelupParam}:${condition.maxLevel}`;
}

function readLakeState(
  state: StoredModeState,
  maxCleared: number,
  stages: readonly Wp11StageConfig[],
): StoredLakeState {
  const raw = state.lake;
  const totalStages = stages.length;
  const last = Math.max(1, totalStages);
  const fallbackTier = clampInt(Math.max(1, maxCleared + 1), 1, last);
  const tier =
    raw && typeof raw.tier === 'number' && Number.isFinite(raw.tier) ? clampInt(raw.tier, 1, last) : fallbackTier;
  const bonusRank =
    raw && typeof raw.bonusRank === 'number' && Number.isFinite(raw.bonusRank)
      ? clampInt(raw.bonusRank, 1, WP11_LAKE_BONUS_MAX_RANK)
      : 1;
  const refreshedCount =
    raw && typeof raw.refreshedCount === 'number' && Number.isFinite(raw.refreshedCount)
      ? Math.max(0, Math.floor(raw.refreshedCount))
      : 0;
  const stageCondition = stages[tier - 1]?.condition;
  const condition =
    parseStoredLakeCondition(raw?.condition) ?? (stageCondition ? { ...stageCondition } : null);
  return { tier, bonusRank, isLevelup: raw?.isLevelup === true, refreshedCount, condition };
}

function lakeConditionPool(seed: Wp11PveSeed): Wp11StageCondition[] {
  const rows = (seed.tables.lake_temple_condition_templates ?? []) as ReadonlyArray<Record<string, unknown>>;
  const pool: Wp11StageCondition[] = [];
  for (const row of rows) {
    const type = Number(row.cond_type1);
    const param = Number(row.cond_param1);
    const levelupType = Number(row.levelup_cond_type);
    const levelupParam = Number(row.levelup_cond_param);
    const maxLevel = Number(row.max_level);
    if (
      Number.isInteger(type) &&
      type >= 1 &&
      Number.isInteger(param) &&
      param >= 0 &&
      Number.isInteger(levelupType) &&
      levelupType >= 1 &&
      Number.isInteger(levelupParam) &&
      levelupParam >= 0 &&
      Number.isInteger(maxLevel) &&
      maxLevel >= 1
    ) {
      pool.push({ type, param, levelupType, levelupParam, maxLevel });
    }
  }
  return pool;
}

function rerollLakeCondition(
  seed: Wp11PveSeed,
  tier: number,
  rollSeed: number,
  previous: Wp11StageCondition | null,
): Wp11StageCondition | null {
  const pool = lakeConditionPool(seed);
  if (pool.length === 0) return previous ? { ...previous } : null;
  const previousSignature = previous ? lakeConditionSignature(previous) : null;
  const filtered = previousSignature ? pool.filter((item) => lakeConditionSignature(item) !== previousSignature) : pool;
  const candidates = filtered.length > 0 ? filtered : pool;
  const rng = createSeededRng((rollSeed ^ Math.imul(tier, 0x9e3779b1)) >>> 0);
  const index = Math.min(candidates.length - 1, Math.floor(rng.next() * candidates.length));
  const picked = candidates[index];
  return picked ? { ...picked } : null;
}

function lakeBonusMult(bonusRank: number): number {
  return Number((1 + WP11_LAKE_BONUS_STEP * (Math.max(1, bonusRank) - 1)).toFixed(2));
}

function baguaDropPercent(seed: Wp11PveSeed, stageIndex: number): number | null {
  const cfg = seed.config.bagua as Wp11BaguaConfig;
  const template = cfg.templates.find((item) => stageIndex >= item.startFloor && stageIndex <= item.endFloor);
  if (!template) return null;
  const floor = stageIndex - template.startFloor + 1;
  const rows = (seed.tables.skytower_basic_drops ?? []) as ReadonlyArray<Record<string, unknown>>;
  for (const row of rows) {
    if (row.idskytower_template === template.index && row.floor === floor) {
      const pct = row.hp_drop_percent;
      return typeof pct === 'number' && Number.isFinite(pct) ? pct : null;
    }
  }
  return null;
}

function earthRawRewardToReward(type: unknown, param: unknown): Reward | null {
  const rewardType = Number(type);
  const rewardParam = Number(param);
  if (!Number.isFinite(rewardType) || !Number.isFinite(rewardParam) || rewardParam <= 0) return null;
  if (rewardType === 63) {
    return { type: 'CURRENCY', currencyId: 'high_stone', amount: Math.max(1, Math.floor(rewardParam)) };
  }
  return null;
}

function earthLevelArtifactTemplate(seed: Wp11PveSeed, stage: Wp11StageConfig): number | null {
  const row = earthRewardRow(seed, stage);
  if (!row) return null;
  const rewardType = Number(row.level_reward);
  const templateId = Number(row.level_reward_param0);
  if (rewardType !== 36 || !Number.isInteger(templateId) || templateId <= 0) return null;
  return templateId;
}

function earthRewardRow(seed: Wp11PveSeed, stage: Wp11StageConfig): Record<string, unknown> | null {
  const rows = (seed.tables.earthpavilion_rewards ?? []) as ReadonlyArray<Record<string, unknown>>;
  const level = stage.sourceLevel ?? stage.sourceId;
  if (typeof level === 'number') {
    const found = rows.find((row) => Number(row.level) === level);
    if (found) return found;
  }
  return rows[stage.index - 1] ?? null;
}

function earthStepRewards(seed: Wp11PveSeed, stage: Wp11StageConfig, step: number): Reward[] {
  const row = earthRewardRow(seed, stage);
  if (!row) return [];
  const rewards: Reward[] = [];
  const stepReward = earthRawRewardToReward(row[`reward${step}`], row[`param${step}`]);
  if (stepReward) rewards.push(stepReward);
  if (step === WP11_EARTH_STEP_MAX) {
    const levelReward = earthRawRewardToReward(row.level_reward, row.level_reward_param0);
    if (levelReward) rewards.push(levelReward);
  }
  return rewards;
}

function earthFloorSummaryRewards(seed: Wp11PveSeed, stage: Wp11StageConfig): Reward[] {
  const merged = new Map<string, Reward>();
  const allRewards: Reward[] = [...wp11SelectRewards(stage, true)];
  for (let step = 1; step <= WP11_EARTH_STEP_MAX; step += 1) {
    allRewards.push(...earthStepRewards(seed, stage, step));
  }
  for (const reward of allRewards) {
      const key =
        reward.type === 'ITEM'
          ? `ITEM:${reward.itemId}`
          : reward.type === 'CURRENCY'
            ? `CURRENCY:${reward.currencyId}`
            : reward.type;
      const existing = merged.get(key);
      if (existing) {
        merged.set(key, { ...existing, amount: existing.amount + reward.amount });
      } else {
        merged.set(key, { ...reward });
      }
  }
  return [...merged.values()].map((reward) => ({ ...reward }));
}

interface ModeRuntime {
  section: Wp11AnyModeConfig;
  stages: readonly Wp11StageConfig[];
  daily: P9Wp11DailyRow | null;
  progress: P9Wp11ProgressRow[];
  claims: P9Wp11ClaimRow[];
  dailyExtra: Record<string, number>;
  modeState: StoredModeState;
}

async function findDaily(exec: DbExecutor, playerId: string, mode: Wp11PveMode, dateKey: string): Promise<P9Wp11DailyRow | null> {
  const rows = await exec
    .select()
    .from(p9Wp11Daily)
    .where(and(eq(p9Wp11Daily.playerId, playerId), eq(p9Wp11Daily.mode, mode), eq(p9Wp11Daily.dateKey, dateKey)))
    .limit(1);
  return rows[0] ?? null;
}

async function saveDaily(
  exec: DbExecutor,
  playerId: string,
  mode: Wp11PveMode,
  dateKey: string,
  patch: { attemptsUsed: number; sweepUsed: number; extra?: Record<string, number> },
  existing: P9Wp11DailyRow | null,
  now: number,
): Promise<void> {
  const extraJson = JSON.stringify(patch.extra ?? (existing ? parseExtraNumbers(existing.extraJson) : {}));
  if (existing) {
    await exec
      .update(p9Wp11Daily)
      .set({ attemptsUsed: patch.attemptsUsed, sweepUsed: patch.sweepUsed, extraJson, updatedAt: now })
      .where(and(eq(p9Wp11Daily.playerId, playerId), eq(p9Wp11Daily.mode, mode), eq(p9Wp11Daily.dateKey, dateKey)));
  } else {
    await exec.insert(p9Wp11Daily).values({
      playerId,
      mode,
      dateKey,
      attemptsUsed: patch.attemptsUsed,
      sweepUsed: patch.sweepUsed,
      extraJson,
      updatedAt: now,
    });
  }
}

async function listProgress(exec: DbExecutor, playerId: string, mode: Wp11PveMode): Promise<P9Wp11ProgressRow[]> {
  return exec
    .select()
    .from(p9Wp11Progress)
    .where(and(eq(p9Wp11Progress.playerId, playerId), eq(p9Wp11Progress.mode, mode)));
}

async function findProgress(
  exec: DbExecutor,
  playerId: string,
  mode: Wp11PveMode,
  targetKey: string,
): Promise<P9Wp11ProgressRow | null> {
  const rows = await exec
    .select()
    .from(p9Wp11Progress)
    .where(
      and(
        eq(p9Wp11Progress.playerId, playerId),
        eq(p9Wp11Progress.mode, mode),
        eq(p9Wp11Progress.targetKey, targetKey),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

async function saveProgress(
  exec: DbExecutor,
  playerId: string,
  mode: Wp11PveMode,
  targetKey: string,
  next: { cleared: boolean; clears: number; bestScore: number },
  existing: P9Wp11ProgressRow | null,
  now: number,
): Promise<void> {
  const cleared = next.cleared ? 1 : 0;
  if (existing) {
    await exec
      .update(p9Wp11Progress)
      .set({ cleared, clears: next.clears, bestScore: next.bestScore, updatedAt: now })
      .where(eq(p9Wp11Progress.id, existing.id));
  } else {
    await exec.insert(p9Wp11Progress).values({
      playerId,
      mode,
      targetKey,
      cleared,
      clears: next.clears,
      bestScore: next.bestScore,
      updatedAt: now,
    });
  }
}

async function listClaims(exec: DbExecutor, playerId: string, mode: Wp11PveMode): Promise<P9Wp11ClaimRow[]> {
  return exec
    .select()
    .from(p9Wp11Claims)
    .where(and(eq(p9Wp11Claims.playerId, playerId), eq(p9Wp11Claims.mode, mode)));
}

async function hasClaim(exec: DbExecutor, playerId: string, mode: Wp11PveMode, claimKey: string): Promise<boolean> {
  const rows = await exec
    .select({ id: p9Wp11Claims.id })
    .from(p9Wp11Claims)
    .where(
      and(
        eq(p9Wp11Claims.playerId, playerId),
        eq(p9Wp11Claims.mode, mode),
        eq(p9Wp11Claims.claimKey, claimKey),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

async function insertClaim(exec: DbExecutor, playerId: string, mode: Wp11PveMode, claimKey: string, now: number): Promise<void> {
  await exec.insert(p9Wp11Claims).values({ playerId, mode, claimKey, claimedAt: now });
}

async function loadRuntime(
  exec: DbExecutor,
  seed: Wp11PveSeed,
  playerId: string,
  mode: Wp11PveMode,
  dateKey: string,
): Promise<ModeRuntime> {
  const section = modeSection(seed, mode);
  const stages = wp11ModeStages(section);
  const [daily, progress, claims, modeState] = await Promise.all([
    findDaily(exec, playerId, mode, dateKey),
    listProgress(exec, playerId, mode),
    listClaims(exec, playerId, mode),
    findModeState(exec, playerId, mode),
  ]);
  return { section, stages, daily, progress, claims, dailyExtra: parseExtraNumbers(daily?.extraJson), modeState };
}

function buildModeState(
  mode: Wp11PveMode,
  playerLevel: number,
  rt: ModeRuntime,
): Wp11ModeStateView {
  const section = rt.section;
  const stages = rt.stages;
  let maxCleared = 0;
  let bestScore = 0;
  let clearedCount = 0;
  const indexById = new Map(stages.map((stage) => [stage.id, stage.index]));
  for (const row of rt.progress) {
    bestScore = Math.max(bestScore, row.bestScore);
    if (row.cleared > 0) {
      clearedCount += 1;
      const idx = indexById.get(row.targetKey) ?? 0;
      if (idx > maxCleared) maxCleared = idx;
    }
  }
  const extraAttempts = Math.max(0, Math.floor(rt.dailyExtra.extraAttempts ?? 0));
  const nextIndex = wp11NextStageIndex(maxCleared, stages.length);
  const nextStage = maxCleared >= stages.length ? null : (stages[nextIndex - 1] ?? null);
  const base: Wp11ModeStateView = {
    mode,
    label: wp11ModeLabelFor(mode),
    unlocked: playerLevel >= section.openLevel,
    openLevel: section.openLevel,
    tower: section.tower,
    totalStages: stages.length,
    maxCleared,
    nextIndex,
    nextStageId: nextStage?.id ?? null,
    dailyUsed: rt.daily?.attemptsUsed ?? 0,
    dailyLimit: section.dailyChallengeLimit + extraAttempts,
    sweepUsed: rt.daily?.sweepUsed ?? 0,
    sweepLimit: section.sweepDailyLimit,
    clearedCount,
    claimedKeys: rt.claims.map((row) => row.claimKey),
    bestScore,
    dailyExtra: rt.dailyExtra,
  };

  if (mode === 'zhenyaota') {
    const zs = readZhenyaotaState(rt.modeState);
    base.zhenyaota = {
      tili: zs.tili,
      tiliMax: WP11_ZHENYAOTA_TILI_MAX,
      tiliBoughtToday: Math.max(0, Math.floor(rt.dailyExtra.tiliBought ?? 0)),
      tiliBuyLimit: WP11_ZHENYAOTA_TILI_BUY_LIMIT,
      tiliBuyPrice: WP11_ZHENYAOTA_TILI_PRICE,
      refreshesToday: Math.max(0, Math.floor(rt.dailyExtra.tiliRefresh ?? 0)),
      refreshLimit: WP11_ZHENYAOTA_REFRESH_LIMIT,
    };
  } else if (mode === 'bagua') {
    const cfg = section as Wp11BaguaConfig;
    const bs = readBaguaState(rt.modeState);
    let lottery: import('@js/shared').Wp11BaguaStateView['lottery'] = null;
    if (bs.lottery) {
      const stage = stages.find((item) => item.id === bs.lottery?.stageId);
      const candidates = (stage?.chestPool ?? []).slice(0, Math.max(1, cfg.lotteryItemNum));
      if (stage && candidates.length > 0) {
        lottery = {
          stageId: stage.id,
          candidates: candidates.map((item) => ({ ...item, reward: { ...item.reward } })),
          removedIds: bs.lottery.removedIds.filter((id) => candidates.some((item) => item.id === id)),
        };
      }
    }
    base.bagua = {
      heroes: bs.heroes.map((hero) => ({
        heroId: hero.templateId,
        name: hero.name,
        hp: hero.hp,
        maxHp: hero.maxHp,
        dead: hero.dead,
      })),
      hpRecoverNum: bs.hpRecoverNum,
      reviveNum: bs.reviveNum,
      oneKillGold: WP11_BAGUA_ONE_KILL_GOLD,
      lottery,
    };
  } else if (mode === 'earthPavilion') {
    const es = readEarthState(rt.modeState);
    base.earthPavilion = {
      isDead: es.isDead,
      step: es.step,
      stepMax: WP11_EARTH_STEP_MAX,
      retryTime: es.retryTime,
      pendingStageId: es.pendingStageId,
      reviveGold: WP11_EARTH_REVIVE_GOLD,
      oneKillGold: WP11_EARTH_ONE_KILL_GOLD,
    };
  } else if (mode === 'lakeTemple') {
    const ls = readLakeState(rt.modeState, maxCleared, stages);
    const stage = stages[ls.tier - 1];
    const condition = ls.condition ?? stage?.condition;
    base.lakeTemple = {
      tier: ls.tier,
      ...(condition
        ? {
            conditionType: condition.type,
            conditionParam: condition.param,
            maxConditionLevel: condition.maxLevel,
          }
        : {}),
      bonusRank: ls.bonusRank,
      bonusMult: lakeBonusMult(ls.bonusRank),
      isLevelup: ls.isLevelup,
      refreshedCount: ls.refreshedCount,
      refreshGold: WP11_LAKE_REFRESH_GOLD,
      refreshMax: WP11_LAKE_BONUS_MAX_RANK - 1,
      oneKillGold: WP11_LAKE_ONE_KILL_GOLD,
    };
  }
  return base;
}

function buildStageView(
  stage: Wp11StageConfig,
  rt: ModeRuntime,
  heroNameById: ReadonlyMap<string, string>,
  conditionOverride?: Wp11StageCondition,
  earthRewards?: Reward[],
): Wp11StageView {
  const row = rt.progress.find((item) => item.targetKey === stage.id);
  const claimed = new Set(rt.claims.map((item) => item.claimKey));
  return {
    id: stage.id,
    index: stage.index,
    name: stage.name,
    recommendedLevel: stage.recommendedLevel,
    recommendedPower: stage.recommendedPower,
    staminaCost: stage.staminaCost,
    enemies: wp11BuildEnemyViews(stage.enemies, heroNameById),
    firstClearRewards: (earthRewards ?? stage.firstClearRewards).map((reward) => ({ ...reward })),
    repeatRewards: (earthRewards ?? stage.repeatRewards).map((reward) => ({ ...reward })),
    cleared: (row?.cleared ?? 0) > 0,
    clears: row?.clears ?? 0,
    bestScore: row?.bestScore ?? 0,
    firstClearClaimed: claimed.has(wp11ClaimKey('first', stage.id)),
    chestClaimed: claimed.has(wp11ClaimKey('chest', stage.id)),
    ...(stage.maxTurn !== undefined ? { maxTurn: stage.maxTurn } : {}),
    ...(
      conditionOverride !== undefined
        ? { condition: conditionOverride }
        : stage.condition !== undefined
          ? { condition: stage.condition }
          : {}
    ),
    ...(stage.chestPool !== undefined
      ? { chestPool: stage.chestPool.map((item) => ({ ...item, reward: { ...item.reward } })) }
      : {}),
  };
}

function heroNameMap(tables: LoadedTables): Map<string, string> {
  const map = new Map<string, string>();
  for (const [id, hero] of tables.heroesById) map.set(id, hero.name);
  return map;
}

/* -------------------------------------------------------------------------- */
/* 资源扣除与战斗装载                                                          */
/* -------------------------------------------------------------------------- */

async function chargeGold(
  repos: Repositories,
  playerId: string,
  goldCost: number,
  now: number,
  consumeMeta?: { productKind: string; productRefId: string; idempotencyKey?: string },
): Promise<void> {
  if (goldCost <= 0) return;
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.gold < goldCost) {
    throw appError('INSUFFICIENT_RESOURCES', `元宝不足（需要 ${goldCost}，当前 ${player.gold}）`, {
      resource: 'GOLD',
      required: goldCost,
      available: player.gold,
    });
  }
  await repos.players.update(playerId, { gold: player.gold - goldCost, updatedAt: now });
  await repos.p97Consume.recordGold(playerId, {
    amount: goldCost,
    productKind: consumeMeta?.productKind ?? 'wp11_pve',
    productRefId: consumeMeta?.productRefId ?? '',
    idempotencyKey: consumeMeta?.idempotencyKey ?? `p97-consume:wp11:${randomUUID()}`,
    now,
  });
}

async function consumeStamina(repos: Repositories, playerId: string, staminaCost: number, now: number): Promise<void> {
  if (staminaCost <= 0) return;
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  if (player.stamina < staminaCost) {
    throw appError('STAMINA_INSUFFICIENT', '粮草不足，无法出征', {
      required: staminaCost,
      current: player.stamina,
    });
  }
  const startedFromFull = player.stamina >= player.maxStamina;
  await repos.players.update(playerId, {
    stamina: player.stamina - staminaCost,
    ...(startedFromFull ? { lastStaminaAt: now } : {}),
    updatedAt: now,
  });
}

async function loadPlayerUnits(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
): Promise<{ units: BattleUnitSnapshot[]; spiritBeast?: BattleSpiritBeastSnapshot }> {
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const ctx = await loadPlayerBattleContext(repos, tables, playerId, techSpirit, { fairyId: player.fairyId ?? null });
  if (ctx.units.length === 0) throw appError('FORMATION_INVALID', '请先布阵再发起挑战');
  return {
    units: ctx.units,
    ...(ctx.spiritBeast ? { spiritBeast: ctx.spiritBeast } : {}),
  };
}

function requireUnlocked(mode: Wp11PveMode, section: Wp11AnyModeConfig, playerLevel: number): void {
  if (playerLevel < section.openLevel) {
    throw appError('PREREQUISITE_NOT_MET', `${wp11ModeLabelFor(mode)}需要主公达到 Lv.${section.openLevel} 开启`, {
      openLevel: section.openLevel,
      playerLevel,
    });
  }
}

/* -------------------------------------------------------------------------- */
/* 1. 总览 / 详情 / 木人巷伤害榜                                               */
/* -------------------------------------------------------------------------- */

export async function getWp11PveState(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  now: number,
): Promise<Wp11PveStateResponse> {
  const seed = await loadWp11PveSeed(tables);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const today = utcDateString(now);
  const modes: Wp11ModeStateView[] = [];
  const allModes: Wp11PveMode[] = ['dummy', 'zhenyaota', 'trials', 'bagua', 'earthPavilion', 'sealMonster', 'lakeTemple'];
  for (const mode of allModes) {
    const rt = await loadRuntime(exec, seed, playerId, mode, today);
    modes.push(buildModeState(mode, player.level, rt));
  }
  return { date: today, playerLevel: player.level, modes };
}

export async function getWp11ModeDetail(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  mode: Wp11PveMode,
  now: number,
): Promise<Wp11ModeDetailResponse> {
  const seed = await loadWp11PveSeed(tables);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const today = utcDateString(now);
  const rt = await loadRuntime(exec, seed, playerId, mode, today);
  const names = heroNameMap(tables);
  const modeState = buildModeState(mode, player.level, rt);
  const claimed = new Set(rt.claims.map((row) => row.claimKey));
  const milestones =
    mode === 'dummy'
      ? (seed.config.dummy as Wp11DummyConfig).damageMilestones.map((milestone) => ({
          id: milestone.id,
          minDamage: milestone.minDamage,
          rewards: milestone.rewards.map((reward) => ({ ...reward })),
          reached: modeState.bestScore >= milestone.minDamage,
          claimed: claimed.has(wp11ClaimKey('milestone', milestone.id)),
        }))
      : [];
  const section = rt.section;
  const lakeState =
    mode === 'lakeTemple' ? readLakeState(rt.modeState, modeState.maxCleared, rt.stages) : null;
  return {
    date: today,
    mode: modeState,
    stages: rt.stages.map((stage) =>
      buildStageView(
        stage,
        rt,
        names,
        lakeState && stage.index === lakeState.tier && lakeState.condition ? lakeState.condition : undefined,
        mode === 'earthPavilion' ? earthFloorSummaryRewards(seed, stage) : undefined,
      ),
    ),
    milestones,
    ...(mode === 'lakeTemple'
      ? { conditionTypes: (section as import('@js/shared').Wp11LakeTempleConfig).conditionTypes.map((c) => ({ ...c })) }
      : {}),
    ...(mode === 'bagua'
      ? { templates: (section as Wp11BaguaConfig).templates.map((t) => ({ ...t })) }
      : {}),
    ...(mode === 'sealMonster'
      ? {
          buffs: (section as import('@js/shared').Wp11SealMonsterConfig).buffs.map((b) => ({ ...b })),
          refreshGolds: (section as import('@js/shared').Wp11SealMonsterConfig).refreshGolds.map((r) => ({ ...r })),
        }
      : {}),
  };
}

export async function getWp11DummyLeaderboard(
  exec: DbExecutor,
  repos: Repositories,
  limit = 10,
): Promise<Wp11DummyLeaderboardResponse> {
  const rows = await exec
    .select()
    .from(p9Wp11Progress)
    .where(eq(p9Wp11Progress.mode, 'dummy'))
    .orderBy(desc(p9Wp11Progress.bestScore))
    .limit(Math.max(1, Math.min(50, limit * 3)));
  const seen = new Set<string>();
  const entries: Wp11DummyLeaderboardResponse['entries'] = [];
  for (const row of rows) {
    if (seen.has(row.playerId)) continue;
    if (row.bestScore <= 0) continue;
    seen.add(row.playerId);
    const player = await repos.players.findById(row.playerId);
    entries.push({
      rank: entries.length + 1,
      playerId: row.playerId,
      name: player?.name ?? '神秘主公',
      bestScore: row.bestScore,
      maxCleared: 0,
    });
    if (entries.length >= limit) break;
  }
  return { entries };
}

/* -------------------------------------------------------------------------- */
/* 2. 挑战                                                                     */
/* -------------------------------------------------------------------------- */

export interface Wp11ChallengeTarget {
  targetId?: string;
  targetIndex?: number;
}

export async function challengeWp11Stage(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  mode: Wp11PveMode,
  target: Wp11ChallengeTarget,
  now: number,
  battleSeed: number,
): Promise<Wp11ChallengeResponse> {
  return runWp11Challenge(exec, repos, tables, playerId, mode, target, now, battleSeed, {});
}

interface Wp11RunOptions {
  goldCost?: { amount: number; productKind: string; productRefId: string };
  powerBoost?: boolean;
  forceConditionMet?: boolean;
  earthOneKill?: boolean;
}

async function runWp11Challenge(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  mode: Wp11PveMode,
  target: Wp11ChallengeTarget,
  now: number,
  battleSeed: number,
  opts: Wp11RunOptions,
): Promise<Wp11ChallengeResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const seed = await loadWp11PveSeed(tables);
  const section = modeSection(seed, mode);
  const stages = wp11ModeStages(section);
  const stage = wp11ResolveStage(stages, target);
  if (!stage) {
    throw appError('NOT_FOUND', `未找到 ${wp11ModeLabelFor(mode)} 目标关卡`, { target });
  }

  const today = utcDateString(now);
  const rt = await loadRuntime(exec, seed, playerId, mode, today);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  requireUnlocked(mode, section, player.level);

  const modeStateBefore = buildModeState(mode, player.level, rt);
  const maxClearedBefore = modeStateBefore.maxCleared;
  const modeState = rt.modeState;
  const earthBefore = mode === 'earthPavilion' ? readEarthState(modeState) : null;
  const earthStepBefore =
    earthBefore && earthBefore.floorStageId === stage.id
      ? Math.min(WP11_EARTH_STEP_MAX - 1, earthBefore.step)
      : 0;
  const earthAttemptConsumed = mode === 'earthPavilion' && earthStepBefore === 0;
  const lakeBefore = mode === 'lakeTemple' ? readLakeState(modeState, maxClearedBefore, stages) : null;
  const lakeCondition = mode === 'lakeTemple' ? (lakeBefore?.condition ?? stage.condition ?? null) : null;

  if (mode === 'earthPavilion') {
    const activeStage = stages[maxClearedBefore];
    if (!activeStage) {
      throw appError('STAGE_LOCKED', '地阁已全部通关，没有可挑战的层数', { maxCleared: maxClearedBefore });
    }
    if (stage.index !== activeStage.index) {
      throw appError('STAGE_LOCKED', `地阁仅可挑战当前层（第 ${activeStage.index} 层）`, {
        activeFloor: activeStage.index,
        stageIndex: stage.index,
      });
    }
  } else if (mode === 'lakeTemple' && lakeBefore) {
    if (stage.index !== lakeBefore.tier) {
      throw appError('STAGE_LOCKED', `兑泽寺仅可挑战当前第 ${lakeBefore.tier} 层`, {
        activeTier: lakeBefore.tier,
        stageIndex: stage.index,
      });
    }
  }

  // Wave 6B 模式专属前置校验
  let zhenyaotaTiliAfter: number | null = null;
  if (mode === 'zhenyaota') {
    const zs = readZhenyaotaState(modeState);
    if (zs.tili < 1) {
      throw appError('CONFLICT', '镇妖塔体力不足，请先补充体力', { tili: zs.tili });
    }
    zhenyaotaTiliAfter = zs.tili - 1;
  } else if (mode === 'earthPavilion') {
    if (earthBefore?.isDead) {
      throw appError('CONFLICT', '地阁战败挂起中，请先选择复活或放弃本轮', {
        pendingStageId: earthBefore.pendingStageId,
        retryTime: earthBefore.retryTime,
      });
    }
  } else if (mode === 'bagua') {
    const bs = readBaguaState(modeState);
    if (bs.heroes.length > 0 && bs.heroes.every((hero) => hero.dead || hero.hp <= 0)) {
      throw appError('CONFLICT', '八卦塔武将全部阵亡，请先使用复活药');
    }
  }

  const check = wp11CheckChallenge({
    tower: section.tower,
    maxCleared: modeStateBefore.maxCleared,
    stageIndex: stage.index,
    dailyUsed: mode === 'earthPavilion' && !earthAttemptConsumed ? 0 : modeStateBefore.dailyUsed,
    dailyLimit: modeStateBefore.dailyLimit,
  });
  if (!check.ok) {
    if (check.reason === 'LOCKED') {
      throw appError('STAGE_LOCKED', `请先通关前置关卡（当前进度第 ${modeStateBefore.maxCleared} 层）`, {
        maxCleared: modeStateBefore.maxCleared,
        stageIndex: stage.index,
      });
    }
    throw appError('CONFLICT', `今日 ${wp11ModeLabelFor(mode)} 挑战次数已用完`, {
      used: modeStateBefore.dailyUsed,
      limit: modeStateBefore.dailyLimit,
    });
  }

  if (opts.goldCost && opts.goldCost.amount > 0) {
    await chargeGold(repos, playerId, opts.goldCost.amount, now, {
      productKind: opts.goldCost.productKind,
      productRefId: opts.goldCost.productRefId,
    });
  }
  if (mode !== 'zhenyaota') await consumeStamina(repos, playerId, stage.staminaCost, now);
  const loaded = await loadPlayerUnits(repos, tables, playerId);
  let playerUnits: BattleUnitSnapshot[] = loaded.units;
  const playerBeast = loaded.spiritBeast;

  // 八卦塔：武将跨层残血、阵亡禁出战；首次挑战自动登记
  let baguaState: StoredBaguaState | null = null;
  if (mode === 'bagua') {
    baguaState = readBaguaState(modeState);
    const known = new Set(baguaState.heroes.map((hero) => hero.id));
    for (const unit of loaded.units) {
      if (known.has(unit.id)) continue;
      baguaState.heroes.push({
        id: unit.id,
        templateId: unit.templateId ?? unit.id,
        name: unit.name ?? unit.templateId ?? unit.id,
        hp: unit.maxHp,
        maxHp: unit.maxHp,
        dead: false,
      });
    }
    playerUnits = loaded.units.flatMap((unit) => {
      const hero = baguaState!.heroes.find((item) => item.id === unit.id);
      if (!hero || hero.dead || hero.hp <= 0) return [];
      return [{ ...unit, initialHp: Math.max(1, Math.min(unit.maxHp, Math.floor(hero.hp))) }];
    });
    if (playerUnits.length === 0) {
      throw appError('CONFLICT', '八卦塔武将全部阵亡，请先使用复活药');
    }
  }

  if (opts.powerBoost) {
    playerUnits = playerUnits.map((unit) => ({
      ...unit,
      atk: Math.round(unit.atk * 200) + 100000,
      def: (unit.def ?? 0) + 10000,
      speed: unit.speed + 10000,
      ...(mode === 'bagua' ? {} : { maxHp: Math.max(1, unit.maxHp) * 5 }),
    }));
  }

  const enemyUnits = buildEnemyUnits(stage.enemies, tables);
  const enemyBeast =
    mode === 'bagua' ? buildEnemySpiritBeastForTowerFloor(await loadSpiritsParity(tables.dir), stage.index) : undefined;
  const maxRounds = Math.min(200, Math.max(1, stage.maxTurn ?? 20));
  const battleReport = simulateBattle({
    mode: 'PVE',
    seed: battleSeed,
    maxRounds,
    units: [...playerUnits, ...enemyUnits],
    ...(playerBeast || enemyBeast
      ? {
          spiritBeasts: {
            ...(playerBeast ? { PLAYER: playerBeast } : {}),
            ...(enemyBeast ? { ENEMY: enemyBeast } : {}),
          },
        }
      : {}),
  });

  const baseEval = wp11EvaluateBattle(battleReport);
  let completed = baseEval.won;
  let conditionMet = baseEval.won;
  if (mode === 'dummy') {
    const dummyEval = wp11EvaluateDummyReport(battleReport, maxRounds);
    completed = dummyEval.completed;
    conditionMet = dummyEval.withinTurnLimit;
  } else if (mode === 'lakeTemple' && lakeCondition) {
    conditionMet = opts.forceConditionMet
      ? true
      : wp11EvaluateLakeTempleCondition(lakeCondition, battleReport, {
          playerUnitCount: playerUnits.length,
          enemyUnitCount: enemyUnits.length,
        });
    completed = baseEval.won && conditionMet;
  }
  if (opts.powerBoost) completed = true;

  const progressRow = await findProgress(exec, playerId, mode, stage.id);
  const firstKey = wp11ClaimKey('first', stage.id);
  let firstClear = false;
  const rewards: Reward[] = [];
  let earthNextStep = earthStepBefore;
  let earthClearedFloor = false;
  let earthArtifactTemplate: number | null = null;
  let nextProgress: { cleared: boolean; clears: number; bestScore: number };
  if (mode === 'earthPavilion') {
    if (completed) {
      earthNextStep = opts.earthOneKill ? WP11_EARTH_STEP_MAX : Math.min(WP11_EARTH_STEP_MAX, earthStepBefore + 1);
      for (let step = earthStepBefore + 1; step <= earthNextStep; step += 1) {
        rewards.push(...earthStepRewards(seed, stage, step));
      }
      earthClearedFloor = earthNextStep >= WP11_EARTH_STEP_MAX;
      if (earthClearedFloor) {
        const alreadyClaimed = await hasClaim(exec, playerId, mode, firstKey);
        firstClear = !alreadyClaimed;
        if (!alreadyClaimed) await insertClaim(exec, playerId, mode, firstKey, now);
        rewards.push(...wp11SelectRewards(stage, firstClear));
        earthArtifactTemplate = earthLevelArtifactTemplate(seed, stage);
      }
    }
    nextProgress = {
      cleared: (progressRow?.cleared ?? 0) > 0 || earthClearedFloor,
      clears:
        (progressRow?.clears ?? 0) +
        (completed ? Math.max(1, earthNextStep - earthStepBefore) : 0),
      bestScore: wp11BestScore(progressRow?.bestScore ?? 0, baseEval.damageDealt),
    };
  } else {
    if (completed) {
      const alreadyClaimed = await hasClaim(exec, playerId, mode, firstKey);
      firstClear = !alreadyClaimed;
      if (!alreadyClaimed) await insertClaim(exec, playerId, mode, firstKey, now);
      rewards.push(...wp11SelectRewards(stage, firstClear));
      if (mode === 'sealMonster' && stage.expReward) {
        const buffStacks = Math.max(0, Math.floor(rt.dailyExtra.buffStacks ?? 0));
        const expResult = wp11SealMonsterExp(stage.expReward, buffStacks, (section as import('@js/shared').Wp11SealMonsterConfig).buffs);
        if (expResult.bonusExp > 0) rewards.push({ type: 'HERO_EXP', amount: expResult.bonusExp });
      }
      if (lakeBefore) {
        const mult = lakeBonusMult(lakeBefore.bonusRank);
        if (mult > 1) {
          const scaled = rewards.map((reward) => ({
            ...reward,
            amount: Math.max(1, Math.round(reward.amount * mult)),
          }));
          rewards.length = 0;
          rewards.push(...scaled);
        }
      }
    }
    nextProgress = {
      cleared: (progressRow?.cleared ?? 0) > 0 || completed,
      clears: (progressRow?.clears ?? 0) + (completed ? 1 : 0),
      bestScore: wp11BestScore(progressRow?.bestScore ?? 0, baseEval.damageDealt),
    };
  }
  await saveProgress(exec, playerId, mode, stage.id, nextProgress, progressRow, now);

  // 兑泽寺：条件跳级（满足 levelup 条件时直接标记下一层已通关）
  let lakeLevelup = false;
  if (mode === 'lakeTemple' && completed && lakeCondition) {
    const levelupMet = wp11EvaluateLakeTempleCondition(
      { type: lakeCondition.levelupType, param: lakeCondition.levelupParam },
      battleReport,
      { playerUnitCount: playerUnits.length, enemyUnitCount: enemyUnits.length },
    );
    const nextStage = stage.index < lakeCondition.maxLevel ? stages.find((item) => item.index === stage.index + 1) : undefined;
    if (levelupMet && nextStage) {
      const nextRow = await findProgress(exec, playerId, mode, nextStage.id);
      if (!nextRow || nextRow.cleared <= 0) {
        await saveProgress(
          exec,
          playerId,
          mode,
          nextStage.id,
          { cleared: true, clears: nextRow?.clears ?? 0, bestScore: nextRow?.bestScore ?? 0 },
          nextRow,
          now,
        );
        lakeLevelup = true;
      }
    }
  }

  // Wave 6B：按模式写回持久状态
  if (mode === 'zhenyaota' && zhenyaotaTiliAfter !== null) {
    await saveModeState(exec, playerId, mode, { ...modeState, tili: zhenyaotaTiliAfter }, now);
  } else if (mode === 'bagua' && baguaState) {
    for (const hero of baguaState.heroes) {
      const final = battleReport.finalUnits.find((unit) => unit.side === 'PLAYER' && unit.id === hero.id);
      if (!final) continue;
      const aliveHp = final.alive && final.hp > 0 ? Math.max(1, Math.floor(final.hp)) : 0;
      hero.hp = aliveHp > 0 ? Math.min(hero.maxHp, aliveHp) : 0;
      hero.dead = hero.hp <= 0;
    }
    if (completed || baseEval.won) {
      const dropPercent = baguaDropPercent(seed, stage.index);
      if (dropPercent !== null && dropPercent > 0) {
        const rng = createSeededRng((battleSeed ^ 0x5bd1e995) >>> 0);
        if (rng.next() * 100 < dropPercent) baguaState.hpRecoverNum += 1;
      }
    }
    await saveModeState(exec, playerId, mode, { ...modeState, bagua: baguaState }, now);
  } else if (mode === 'earthPavilion') {
    const es = earthBefore ?? readEarthState(modeState);
    if (completed) {
      await saveModeState(
        exec,
        playerId,
        mode,
        {
          ...modeState,
          earth: {
            ...es,
            isDead: false,
            retryTime: earthClearedFloor ? 0 : es.retryTime,
            pendingStageId: null,
            floorStageId: earthClearedFloor ? null : stage.id,
            step: earthClearedFloor ? 0 : earthNextStep,
          },
        },
        now,
      );
    } else {
      await saveModeState(
        exec,
        playerId,
        mode,
        {
          ...modeState,
          earth: {
            ...es,
            isDead: true,
            retryTime: Math.min(2, es.retryTime + 1),
            pendingStageId: stage.id,
            floorStageId: stage.id,
            step: earthStepBefore,
          },
        },
        now,
      );
    }
  } else if (mode === 'lakeTemple' && lakeBefore) {
    let tier = lakeBefore.tier;
    let nextTier = tier;
    let condition = lakeBefore.condition ?? lakeCondition ?? null;
    if (completed) {
      nextTier = Math.min(stages.length, Math.max(tier, stage.index + 1 + (lakeLevelup ? 1 : 0)));
      if (nextTier !== tier) {
        condition = rerollLakeCondition(seed, nextTier, battleSeed, condition);
        tier = nextTier;
      }
    }
    await saveModeState(
      exec,
      playerId,
      mode,
      {
        ...modeState,
        lake: {
          tier,
          bonusRank: nextTier !== lakeBefore.tier ? 1 : lakeBefore.bonusRank,
          isLevelup: lakeLevelup,
          refreshedCount: nextTier !== lakeBefore.tier ? 0 : lakeBefore.refreshedCount,
          condition,
        },
      },
      now,
    );
  }

  let bestScoreAfter = Math.max(...rt.progress.map((p) => p.bestScore), 0, baseEval.damageDealt);
  if (progressRow) bestScoreAfter = Math.max(bestScoreAfter, nextProgress.bestScore);
  const unlockedMilestoneIds: string[] = [];
  if (mode === 'dummy') {
    for (const milestone of (section as Wp11DummyConfig).damageMilestones) {
      if (bestScoreAfter >= milestone.minDamage) {
        const mKey = wp11ClaimKey('milestone', milestone.id);
        if (!(await hasClaim(exec, playerId, mode, mKey))) unlockedMilestoneIds.push(milestone.id);
      }
    }
  }

  await saveDaily(
    exec,
    playerId,
    mode,
    today,
    {
      attemptsUsed: modeStateBefore.dailyUsed + (mode === 'earthPavilion' ? (earthClearedFloor ? 1 : 0) : 1),
      sweepUsed: rt.daily?.sweepUsed ?? 0,
    },
    rt.daily,
    now,
  );

  if (rewards.length > 0) {
    await applyRewards(repos, tables, playerId, rewards, now);
  }
  if (earthArtifactTemplate !== null) {
    const owned = await repos.wp10.artifacts.listByPlayer(playerId);
    if (!owned.some((item) => item.templateId === earthArtifactTemplate)) {
      await grantWp10ArtifactInstance(repos, tables, playerId, earthArtifactTemplate, player.level, now);
    }
  }
  const playerState: PlayerStateResponse = await settlePlayerState(repos, tables, playerId, now);

  const rtAfter = await loadRuntime(exec, seed, playerId, mode, today);
  const names = heroNameMap(tables);
  const modeStateAfter = buildModeState(mode, playerState.player.level, rtAfter);
  const lakeAfter =
    mode === 'lakeTemple' ? readLakeState(rtAfter.modeState, modeStateAfter.maxCleared, stages) : null;
  return {
    mode,
    targetId: stage.id,
    won: baseEval.won,
    completed,
    firstClear,
    conditionMet,
    damageDealt: baseEval.damageDealt,
    turns: baseEval.turns,
    battleReport,
    rewards,
    unlockedMilestoneIds,
    modeState: modeStateAfter,
    stage: buildStageView(
      stage,
      rtAfter,
      names,
      lakeAfter && stage.index === lakeAfter.tier && lakeAfter.condition ? lakeAfter.condition : undefined,
      mode === 'earthPavilion' ? earthFloorSummaryRewards(seed, stage) : undefined,
    ),
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 3. 扫荡 / 快速通关                                                          */
/* -------------------------------------------------------------------------- */

export async function sweepWp11Stages(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  mode: Wp11PveMode,
  toIndex: number | undefined,
  now: number,
): Promise<Wp11SweepResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const seed = await loadWp11PveSeed(tables);
  const section = modeSection(seed, mode);
  const stages = wp11ModeStages(section);
  const today = utcDateString(now);
  const rt = await loadRuntime(exec, seed, playerId, mode, today);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  requireUnlocked(mode, section, player.level);
  const before = buildModeState(mode, player.level, rt);
  if (mode === 'earthPavilion' && readEarthState(rt.modeState).isDead) {
    throw appError('CONFLICT', '地阁战败挂起中，请先选择复活或放弃本轮');
  }

  const check = wp11CheckSweep({
    tower: section.tower,
    maxCleared: before.maxCleared,
    sweepUsed: before.sweepUsed,
    sweepLimit: before.sweepLimit,
    ...(toIndex !== undefined ? { toIndex } : {}),
  });
  if (!check.ok) {
    switch (check.reason) {
      case 'SWEEP_DISABLED':
        throw appError('CONFLICT', `${wp11ModeLabelFor(mode)}不支持扫荡`);
      case 'SWEEP_LIMIT':
        throw appError('CONFLICT', `今日 ${wp11ModeLabelFor(mode)} 扫荡次数已用完`, {
          used: before.sweepUsed,
          limit: before.sweepLimit,
        });
      case 'NO_CLEAR':
        throw appError('PREREQUISITE_NOT_MET', `请先通关至少 1 层后再扫荡 ${wp11ModeLabelFor(mode)}`);
      case 'LOCKED':
      default:
        throw appError('STAGE_LOCKED', `目标超出已通关进度（最高 ${before.maxCleared} 层）`, {
          maxCleared: before.maxCleared,
          toIndex,
        });
    }
  }

  await consumeStamina(repos, playerId, section.sweepStaminaCost, now);
  const swept = stages.slice(0, check.targetIndex);
  const rewards = wp11SweepRewards(swept);
  await saveDaily(
    exec,
    playerId,
    mode,
    today,
    {
      attemptsUsed: before.dailyUsed,
      sweepUsed: before.sweepUsed + 1,
    },
    rt.daily,
    now,
  );
  if (rewards.length > 0) {
    await applyRewards(repos, tables, playerId, rewards, now);
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const rtAfter = await loadRuntime(exec, seed, playerId, mode, today);
  return {
    mode,
    sweptIds: swept.map((stage) => stage.id),
    rewards,
    modeState: buildModeState(mode, playerState.player.level, rtAfter),
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 4. 领奖：木人巷里程碑                                                        */
/* -------------------------------------------------------------------------- */

export async function claimWp11Reward(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  mode: Wp11PveMode,
  claimKey: string,
  now: number,
  _rollSeed: number,
): Promise<Wp11ClaimResponse> {
  await settlePlayerState(repos, tables, playerId, now);
  const seed = await loadWp11PveSeed(tables);
  const section = modeSection(seed, mode);
  const stages = wp11ModeStages(section);
  const today = utcDateString(now);
  const rt = await loadRuntime(exec, seed, playerId, mode, today);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  requireUnlocked(mode, section, player.level);

  let normalizedKey = claimKey;
  let rewards: Reward[] = [];

  if (mode === 'dummy' && (claimKey.startsWith('milestone:') || claimKey.startsWith('dummy_milestone_'))) {
    const milestoneId = claimKey.replace(/^milestone:/, '');
    const milestone = (section as Wp11DummyConfig).damageMilestones.find((item) => item.id === milestoneId);
    if (!milestone) throw appError('NOT_FOUND', `未找到木人巷里程碑 ${milestoneId}`);
    normalizedKey = wp11ClaimKey('milestone', milestone.id);
    const before = buildModeState(mode, player.level, rt);
    if (before.bestScore < milestone.minDamage) {
      throw appError('PREREQUISITE_NOT_MET', `最高伤害 ${before.bestScore} 未达到里程碑要求 ${milestone.minDamage}`, {
        bestScore: before.bestScore,
        minDamage: milestone.minDamage,
      });
    }
    if (await hasClaim(exec, playerId, mode, normalizedKey)) {
      throw appError('CONFLICT', '该里程碑奖励已领取');
    }
    await insertClaim(exec, playerId, mode, normalizedKey, now);
    rewards = milestone.rewards.map((reward) => ({ ...reward }));
  } else {
    throw appError('NOT_FOUND', `未找到可领取奖励 ${claimKey}`);
  }

  if (rewards.length > 0) {
    await applyRewards(repos, tables, playerId, rewards, now);
  }
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const rtAfter = await loadRuntime(exec, seed, playerId, mode, today);
  return {
    mode,
    claimKey: normalizedKey,
    rewards,
    modeState: buildModeState(mode, playerState.player.level, rtAfter),
    playerState,
  };
}

/* -------------------------------------------------------------------------- */
/* 5. 玩法动作：Wave 6B 全量模式操作                                           */
/* -------------------------------------------------------------------------- */

export async function applyWp11ModeAction(
  exec: DbExecutor,
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  mode: Wp11PveMode,
  body: Wp11ActionRequest,
  now: number,
  rollSeed: number,
): Promise<Wp11ActionResponse> {
  const action: Wp11ModeAction = body.action;
  await settlePlayerState(repos, tables, playerId, now);
  const seed = await loadWp11PveSeed(tables);
  const section = modeSection(seed, mode);
  const stages = wp11ModeStages(section);
  const today = utcDateString(now);
  const rt = await loadRuntime(exec, seed, playerId, mode, today);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  requireUnlocked(mode, section, player.level);

  const resolveTargetStage = (): Wp11StageConfig | undefined =>
    wp11ResolveStage(stages, {
      ...(body.stageId !== undefined ? { targetId: body.stageId } : {}),
      ...(body.targetIndex !== undefined ? { targetIndex: body.targetIndex } : {}),
    });

  // 一击必杀：复用真实战斗引擎（强化出战单位后立即结算）
  if (action === 'one_kill' && (mode === 'bagua' || mode === 'earthPavilion' || mode === 'lakeTemple')) {
    const stage = resolveTargetStage();
    if (!stage) throw appError('NOT_FOUND', `未找到 ${wp11ModeLabelFor(mode)} 目标关卡`);
    const quote =
      mode === 'bagua'
        ? { amount: WP11_BAGUA_ONE_KILL_GOLD, productKind: 'wp11_bagua_one_kill' }
        : mode === 'earthPavilion'
          ? { amount: WP11_EARTH_ONE_KILL_GOLD, productKind: 'wp11_earth_one_kill' }
          : { amount: WP11_LAKE_ONE_KILL_GOLD, productKind: 'wp11_lake_one_kill' };
    const result = await runWp11Challenge(
      exec,
      repos,
      tables,
      playerId,
      mode,
      { targetId: stage.id },
      now,
      rollSeed,
      {
        goldCost: { amount: quote.amount, productKind: quote.productKind, productRefId: stage.id },
        powerBoost: true,
        forceConditionMet: mode === 'lakeTemple',
        earthOneKill: mode === 'earthPavilion',
      },
    );
    return {
      mode,
      action,
      applied: result.completed,
      costGold: quote.amount,
      modeState: result.modeState,
      playerState: result.playerState,
      rewards: result.rewards,
      stage: result.stage,
    };
  }

  const extra: Record<string, number> = { ...rt.dailyExtra };
  let costGold = 0;
  let applied = false;
  let responseExtra: Partial<Pick<Wp11ActionResponse, 'rewards' | 'drawnItemId'>> = {};

  if (mode === 'sealMonster') {
    const cfg = section as import('@js/shared').Wp11SealMonsterConfig;
    if (action === 'inspire') {
      const stacks = Math.max(0, Math.floor(extra.buffStacks ?? 0));
      if (stacks >= cfg.buffs.length) {
        throw appError('CONFLICT', '今日鼓舞层数已达上限', { stacks, max: cfg.buffs.length });
      }
      costGold = stacks === 0 ? 0 : wp11RefreshGoldCost(stacks, cfg.refreshGolds);
      await chargeGold(repos, playerId, costGold, now, {
        productKind: 'wp11_seal_monster_inspire',
        productRefId: `stack:${stacks + 1}`,
      });
      extra.buffStacks = stacks + 1;
      applied = true;
    } else if (action === 'refresh') {
      const refreshCount = Math.max(0, Math.floor(extra.refreshCount ?? 0));
      costGold = wp11RefreshGoldCost(refreshCount + 1, cfg.refreshGolds);
      await chargeGold(repos, playerId, costGold, now, {
        productKind: 'wp11_seal_monster_refresh',
        productRefId: `refresh:${refreshCount + 1}`,
      });
      extra.buffStacks = 0;
      extra.refreshCount = refreshCount + 1;
      applied = true;
    } else {
      throw appError('PREREQUISITE_NOT_MET', '斩妖训练仅支持鼓舞与刷新');
    }
  } else if (mode === 'bagua') {
    const cfg = section as Wp11BaguaConfig;
    if (action === 'buy_attempts') {
      const purchased = Math.max(0, Math.floor(extra.extraAttempts ?? 0));
      const quote = wp11BaguaBuyQuote(cfg.challengeTimeBuys, purchased);
      if (!quote) {
        throw appError('CONFLICT', '今日购买挑战次数已达上限', { purchased });
      }
      costGold = quote.costGold;
      await chargeGold(repos, playerId, costGold, now, {
        productKind: 'wp11_bagua_attempts',
        productRefId: `purchase:${purchased + 1}`,
      });
      extra.extraAttempts = purchased + 1;
      applied = true;
    } else if (action === 'use_potion') {
      const bs = readBaguaState(rt.modeState);
      if (bs.heroes.length === 0) {
        throw appError('PREREQUISITE_NOT_MET', '尚未在八卦塔出战，暂无武将状态');
      }
      if (body.potion === 'recover') {
        const hero = body.heroId
          ? bs.heroes.find((item) => item.templateId === body.heroId || item.id === body.heroId)
          : undefined;
        if (!hero) throw appError('NOT_FOUND', '未找到对应武将');
        if (!hero.dead && hero.hp >= hero.maxHp) throw appError('CONFLICT', '该武将体力已满，无需回血');
        if (bs.hpRecoverNum < 1) throw appError('CONFLICT', '回血药不足', { hpRecoverNum: bs.hpRecoverNum });
        bs.hpRecoverNum -= 1;
        const heal = Math.max(1, Math.ceil(hero.maxHp * 0.2));
        hero.hp = hero.dead ? Math.min(hero.maxHp, heal) : Math.min(hero.maxHp, hero.hp + heal);
        hero.dead = false;
      } else if (body.potion === 'revive') {
        if (bs.reviveNum < 1) throw appError('CONFLICT', '全体恢复药不足', { reviveNum: bs.reviveNum });
        bs.reviveNum -= 1;
        for (const member of bs.heroes) {
          member.dead = false;
          member.hp = member.maxHp;
        }
      } else {
        throw appError('PREREQUISITE_NOT_MET', '请指定药水类型（recover / revive）');
      }
      await saveModeState(exec, playerId, mode, { ...rt.modeState, bagua: bs }, now);
      applied = true;
    } else if (action === 'lottery_remove') {
      const stage = resolveTargetStage();
      if (!stage) throw appError('NOT_FOUND', '未找到宝箱关卡');
      const progressRow = rt.progress.find((item) => item.targetKey === stage.id);
      if (!progressRow || progressRow.cleared <= 0) {
        throw appError('STAGE_LOCKED', `请先通关第 ${stage.index} 层再剔除宝箱项`);
      }
      if (await hasClaim(exec, playerId, mode, wp11ClaimKey('chest', stage.id))) {
        throw appError('CONFLICT', '该层宝箱奖励已领取');
      }
      const candidates = (stage.chestPool ?? []).slice(0, Math.max(1, cfg.lotteryItemNum));
      if (candidates.length === 0) throw appError('NOT_FOUND', `第 ${stage.index} 层没有可抽取的宝箱`);
      const bs = readBaguaState(rt.modeState);
      const lottery = bs.lottery?.stageId === stage.id ? bs.lottery : { stageId: stage.id, removedIds: [] };
      const removed = lottery.removedIds.filter((id) => candidates.some((item) => item.id === id));
      if (!body.itemId) throw appError('PREREQUISITE_NOT_MET', '请指定要移除的宝箱项');
      if (!candidates.some((item) => item.id === body.itemId)) throw appError('NOT_FOUND', '宝箱项不存在');
      if (removed.includes(body.itemId)) throw appError('CONFLICT', '该宝箱项已移除');
      if (candidates.length - removed.length <= 1) throw appError('CONFLICT', '至少保留一个宝箱项');
      costGold = wp11BaguaRemoveCost(cfg.removeCosts, removed.length);
      await chargeGold(repos, playerId, costGold, now, {
        productKind: 'wp11_bagua_lottery_remove',
        productRefId: `${stage.id}:${removed.length + 1}`,
      });
      bs.lottery = { stageId: stage.id, removedIds: [...removed, body.itemId] };
      await saveModeState(exec, playerId, mode, { ...rt.modeState, bagua: bs }, now);
      applied = true;
    } else if (action === 'lottery_draw') {
      const stage = resolveTargetStage();
      if (!stage) throw appError('NOT_FOUND', '未找到宝箱关卡');
      const candidates = (stage.chestPool ?? []).slice(0, Math.max(1, cfg.lotteryItemNum));
      if (candidates.length === 0) throw appError('NOT_FOUND', `第 ${stage.index} 层没有可抽取的宝箱`);
      const progressRow = rt.progress.find((item) => item.targetKey === stage.id);
      if (!progressRow || progressRow.cleared <= 0) {
        throw appError('STAGE_LOCKED', `请先通关第 ${stage.index} 层再抽取宝箱`);
      }
      const claimKey = wp11ClaimKey('chest', stage.id);
      if (await hasClaim(exec, playerId, mode, claimKey)) {
        throw appError('CONFLICT', '该层宝箱奖励已领取');
      }
      const bs = readBaguaState(rt.modeState);
      const removedIds = bs.lottery?.stageId === stage.id ? bs.lottery.removedIds : [];
      const remaining = filterTowerLotteryCandidates(candidates, removedIds);
      const picked = weightedPickChestItem(remaining, rollSeed >>> 0);
      if (!picked) throw appError('INTERNAL_ERROR', '宝箱抽奖池为空');
      await insertClaim(exec, playerId, mode, claimKey, now);
      const drawnRewards: Reward[] = [{ ...picked.reward }];
      await applyRewards(repos, tables, playerId, drawnRewards, now);
      bs.lottery = null;
      await saveModeState(exec, playerId, mode, { ...rt.modeState, bagua: bs }, now);
      responseExtra = { rewards: drawnRewards, drawnItemId: picked.id };
      applied = true;
    } else {
      throw appError('PREREQUISITE_NOT_MET', '八卦塔不支持该操作');
    }
  } else if (mode === 'zhenyaota') {
    if (action === 'add_tili') {
      if (body.num === undefined || !Number.isInteger(body.num) || body.num < 1) {
        throw appError('PREREQUISITE_NOT_MET', '请指定补充体力数量');
      }
      const tili = readZhenyaotaState(rt.modeState).tili;
      if (tili >= WP11_ZHENYAOTA_TILI_MAX) {
        throw appError('CONFLICT', '镇妖塔体力已满', { tili, max: WP11_ZHENYAOTA_TILI_MAX });
      }
      const payWith = body.payWith ?? 'gold';
      const bought = Math.max(0, Math.floor(extra.tiliBought ?? 0));
      let added = Math.min(Math.floor(body.num), WP11_ZHENYAOTA_TILI_MAX - tili);
      if (payWith === 'item') {
        if (body.itemId !== WP11_ZHENYAOTA_TILI_ITEM_ID) {
          throw appError('PREREQUISITE_NOT_MET', '请指定可用于补充体力的道具', {
            itemId: WP11_ZHENYAOTA_TILI_ITEM_ID,
          });
        }
        added = WP11_ZHENYAOTA_TILI_MAX - tili;
        const requiredItems = WP11_ZHENYAOTA_TILI_ITEM_PER_UNIT;
        const row = await repos.inventory.findByPlayerItem(playerId, WP11_ZHENYAOTA_TILI_ITEM_ID);
        if (!row || row.quantity < requiredItems) {
          throw appError('INSUFFICIENT_RESOURCES', `道具不足（需要 ${requiredItems}，当前 ${row?.quantity ?? 0}）`, {
            resource: 'ITEM',
            itemId: WP11_ZHENYAOTA_TILI_ITEM_ID,
            required: requiredItems,
            available: row?.quantity ?? 0,
          });
        }
        const remaining = row.quantity - requiredItems;
        if (remaining <= 0) {
          await repos.p5.growth.deleteInventoryRow(playerId, row.id);
        } else {
          await repos.p5.growth.updateInventoryQuantity(playerId, row.id, remaining, now);
        }
        await recordPlayerConsumeInTx(
          exec,
          playerId,
          requiredItems,
          'item',
          'wp11_zhenyaota_tili',
          `tili:${bought + 1}:item:${WP11_ZHENYAOTA_TILI_ITEM_ID}`,
          `p97-consume:wp11:${randomUUID()}`,
          now,
        );
        costGold = 0;
      } else {
        if (bought >= WP11_ZHENYAOTA_TILI_BUY_LIMIT) {
          throw appError('CONFLICT', '今日补充体力次数已达上限', { bought, limit: WP11_ZHENYAOTA_TILI_BUY_LIMIT });
        }
        added = Math.min(added, WP11_ZHENYAOTA_TILI_BUY_LIMIT - bought);
        if (added <= 0) {
          throw appError('CONFLICT', '今日补充体力次数已达上限', { bought, limit: WP11_ZHENYAOTA_TILI_BUY_LIMIT });
        }
        costGold = added * WP11_ZHENYAOTA_TILI_PRICE;
        await chargeGold(repos, playerId, costGold, now, {
          productKind: 'wp11_zhenyaota_tili',
          productRefId: `tili:${bought + 1}`,
        });
      }
      await saveModeState(exec, playerId, mode, { ...rt.modeState, tili: tili + added }, now);
      if (payWith === 'gold') extra.tiliBought = bought + added;
      applied = true;
    } else if (action === 'refresh_floor') {
      const floorIndex = body.level ?? body.targetIndex;
      if (floorIndex === undefined || !Number.isInteger(floorIndex) || floorIndex < 1) {
        throw appError('PREREQUISITE_NOT_MET', '请指定要刷新的层数');
      }
      const stage = stages.find((item) => item.index === floorIndex);
      if (!stage) throw appError('NOT_FOUND', `未找到镇妖塔第 ${floorIndex} 层`);
      const progressRow = await findProgress(exec, playerId, mode, stage.id);
      if (!progressRow || progressRow.cleared <= 0) {
        throw appError('PREREQUISITE_NOT_MET', `请先通关第 ${stage.index} 层再刷新`);
      }
      const refreshes = Math.max(0, Math.floor(extra.tiliRefresh ?? 0));
      if (refreshes >= WP11_ZHENYAOTA_REFRESH_LIMIT) {
        throw appError('CONFLICT', '今日刷新关卡次数已达上限', { refreshes, limit: WP11_ZHENYAOTA_REFRESH_LIMIT });
      }
      await saveProgress(
        exec,
        playerId,
        mode,
        stage.id,
        { cleared: false, clears: 0, bestScore: progressRow.bestScore },
        progressRow,
        now,
      );
      extra.tiliRefresh = refreshes + 1;
      applied = true;
    } else {
      throw appError('PREREQUISITE_NOT_MET', '镇妖塔不支持该操作');
    }
  } else if (mode === 'earthPavilion') {
    if (action !== 'revive') {
      throw appError('PREREQUISITE_NOT_MET', '地阁不支持该操作');
    }
    if (typeof body.doRevive !== 'boolean') {
      throw appError('PREREQUISITE_NOT_MET', '请指定是否复活（doRevive）');
    }
    const es = readEarthState(rt.modeState);
    if (!es.isDead) throw appError('CONFLICT', '当前未处于战败挂起状态');
    if (body.doRevive) {
      if (es.retryTime >= 2) {
        throw appError('CONFLICT', '本轮复活次数已达上限，请放弃后重新挑战');
      }
      costGold = WP11_EARTH_REVIVE_GOLD;
      await chargeGold(repos, playerId, costGold, now, {
        productKind: 'wp11_earth_revive',
        productRefId: es.pendingStageId ?? 'stage',
      });
      await saveModeState(
        exec,
        playerId,
        mode,
        { ...rt.modeState, earth: { ...es, isDead: false, pendingStageId: null } },
        now,
      );
    } else {
      const abandonedStageId = es.pendingStageId ?? es.floorStageId;
      if (abandonedStageId) {
        const abandonedStage = stages.find((stage) => stage.id === abandonedStageId);
        if (abandonedStage) {
          const progressRow = await findProgress(exec, playerId, mode, abandonedStage.id);
          if (progressRow) {
            await saveProgress(
              exec,
              playerId,
              mode,
              abandonedStage.id,
              { cleared: false, clears: 0, bestScore: progressRow.bestScore },
              progressRow,
              now,
            );
          }
          await exec
            .delete(p9Wp11Claims)
            .where(
              and(
                eq(p9Wp11Claims.playerId, playerId),
                eq(p9Wp11Claims.mode, mode),
                eq(p9Wp11Claims.claimKey, wp11ClaimKey('first', abandonedStage.id)),
              ),
            );
        }
      }
      await saveModeState(
        exec,
        playerId,
        mode,
        { ...rt.modeState, earth: { isDead: false, step: 0, retryTime: 0, pendingStageId: null, floorStageId: null } },
        now,
      );
    }
    applied = true;
  } else if (mode === 'lakeTemple') {
    const maxCleared = buildModeState(mode, player.level, rt).maxCleared;
    const ls = readLakeState(rt.modeState, maxCleared, stages);
    if (action === 'degrade') {
      const tier = Math.max(1, ls.tier - 1);
      const lowered = tier < ls.tier;
      const condition = lowered ? rerollLakeCondition(seed, tier, rollSeed, ls.condition) : ls.condition;
      await saveModeState(
        exec,
        playerId,
        mode,
        {
          ...rt.modeState,
          lake: {
            ...ls,
            tier,
            bonusRank: lowered ? 1 : ls.bonusRank,
            isLevelup: false,
            refreshedCount: lowered ? 0 : ls.refreshedCount,
            condition,
          },
        },
        now,
      );
      applied = lowered || ls.isLevelup;
    } else if (action === 'giveup') {
      const tier = Math.max(1, Math.min(stages.length, maxCleared + 1));
      const condition = rerollLakeCondition(seed, tier, rollSeed, ls.condition);
      await saveModeState(
        exec,
        playerId,
        mode,
        { ...rt.modeState, lake: { tier, bonusRank: 1, isLevelup: false, refreshedCount: 0, condition } },
        now,
      );
      applied = true;
    } else if (action === 'bonus_refresh') {
      if (ls.refreshedCount >= WP11_LAKE_BONUS_MAX_RANK - 1) {
        throw appError('CONFLICT', '本轮奖励刷新次数已达上限', {
          refreshedCount: ls.refreshedCount,
          limit: WP11_LAKE_BONUS_MAX_RANK - 1,
        });
      }
      const nextRank = Math.min(WP11_LAKE_BONUS_MAX_RANK, ls.bonusRank + 1);
      costGold = WP11_LAKE_REFRESH_GOLD;
      await chargeGold(repos, playerId, costGold, now, {
        productKind: 'wp11_lake_bonus_refresh',
        productRefId: `refresh:${ls.refreshedCount + 1}`,
      });
      await saveModeState(
        exec,
        playerId,
        mode,
        { ...rt.modeState, lake: { ...ls, bonusRank: nextRank, refreshedCount: ls.refreshedCount + 1 } },
        now,
      );
      applied = true;
    } else {
      throw appError('PREREQUISITE_NOT_MET', '兑泽寺不支持该操作');
    }
  } else {
    throw appError('PREREQUISITE_NOT_MET', `${wp11ModeLabelFor(mode)}不支持该操作`);
  }

  await saveDaily(
    exec,
    playerId,
    mode,
    today,
    { attemptsUsed: rt.daily?.attemptsUsed ?? 0, sweepUsed: rt.daily?.sweepUsed ?? 0, extra },
    rt.daily,
    now,
  );
  const playerState = await settlePlayerState(repos, tables, playerId, now);
  const rtAfter = await loadRuntime(exec, seed, playerId, mode, today);
  return {
    mode,
    action,
    applied,
    costGold,
    modeState: buildModeState(mode, playerState.player.level, rtAfter),
    playerState,
    ...responseExtra,
  };
}
