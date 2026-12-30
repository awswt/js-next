/**
 * Wave 6A · T6A-2 修为兑换（practice-exchange）服务端权威逻辑与配置加载。
 *
 * 规则真源：原版 ArmyStarRefineUI.cs L170-649 与 device 表
 * practice_exchanges / practice_exchange_golds / practice_exchange_rates / practice_money_exchanges。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql, type SQL } from 'drizzle-orm';
import {
  INITIAL_MAIN_HERO_PRACTICE,
  PRACTICE_EXCHANGE_EXP_GOLD_LIMIT,
  PRACTICE_EXCHANGE_EXP_MIN_LEVEL,
  PRACTICE_EXCHANGE_MAX_LEVEL,
  PRACTICE_EXCHANGE_MONEY_LIMIT,
  PRACTICE_EXCHANGE_MONEY_MIN_LEVEL,
  PracticeExchangeActionResponseSchema,
  PracticeExchangePackSchema,
  PracticeExchangeStateResponseSchema,
  createSeededRng,
  type PracticeExchangeActionResponse,
  type PracticeExchangeKind,
  type PracticeExchangePack,
  type PracticeExchangeRow,
  type PracticeExchangeStateResponse,
  type PracticeMoneyExchangeRow,
} from '@js/shared';
import { SERVER_ROOT, type LoadedTables } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { applyRewards } from './rewards.js';
import { utcDateString } from './player-state.js';

/** 暴击权重：原版 cri 由服务端下发（SCPracticeExchange / SCPracticeExchangeGold），客户端只展示 1x/1.5x/2x。 */
export const PRACTICE_CRIT_WEIGHTS = {
  /** cri=0 不暴击（1x）权重 70%。 */
  none: 0.7,
  /** cri=1 中暴击（1.5x）权重 20%；其余 10% 为 cri=2 大暴击（2x）。 */
  medium: 0.2,
} as const;

export function rollPracticeCrit(seed: number): 0 | 1 | 2 {
  const roll = createSeededRng(seed).next();
  if (roll < PRACTICE_CRIT_WEIGHTS.none) return 0;
  if (roll < PRACTICE_CRIT_WEIGHTS.none + PRACTICE_CRIT_WEIGHTS.medium) return 1;
  return 2;
}

export function applyPracticeCrit(basePractice: number, cri: 0 | 1 | 2): number {
  if (cri === 1) return Math.floor((basePractice * 3) / 2);
  if (cri === 2) return basePractice * 2;
  return basePractice;
}

export function expCostOf(row: PracticeExchangeRow, ratePct: number): number {
  return Math.floor((row.exp * ratePct) / 100);
}

/** 经验/元宝兑换行：60..110 精确 level，>110 取 110；<60 返回 null（由调用方判 PREREQUISITE_NOT_MET）。 */
export function findPracticeLevelRow(
  pack: PracticeExchangePack,
  level: number,
): PracticeExchangeRow | null {
  if (level < PRACTICE_EXCHANGE_EXP_MIN_LEVEL) return null;
  const targetLevel = Math.min(level, PRACTICE_EXCHANGE_MAX_LEVEL);
  return pack.practice_exchanges.find((r) => r.level === targetLevel) ?? null;
}

/** 铜钱兑换行：level 限制 >=88（>110 clamp 到 110），times = moneyTimes + 1（0-based 已兑换次数 + 1）。 */
export function findPracticeMoneyRow(
  pack: PracticeExchangePack,
  level: number,
  moneyTimes: number,
): PracticeMoneyExchangeRow | null {
  if (level < PRACTICE_EXCHANGE_MONEY_MIN_LEVEL) return null;
  const clampLevel = Math.min(Math.max(level, PRACTICE_EXCHANGE_MONEY_MIN_LEVEL), PRACTICE_EXCHANGE_MAX_LEVEL);
  const times = moneyTimes + 1;
  return pack.practice_money_exchanges.find((r) => r.level === clampLevel && r.times === times) ?? null;
}

// ---------------------------------------------------------------------------
// 配置包加载（按解析后路径缓存 Promise，校验失败移除缓存）
// ---------------------------------------------------------------------------

const packCache = new Map<string, Promise<PracticeExchangePack>>();

export function loadPracticeExchangePack(
  tables: Pick<LoadedTables, 'dir'> | string,
): Promise<PracticeExchangePack> {
  const tablesDir = typeof tables === 'string' ? tables : tables.dir;
  const primaryPath = path.resolve(tablesDir, 'practice-exchange.json');
  const fallbackPath = path.resolve(
    SERVER_ROOT,
    '../../data/tables/seed/practice-exchange.json',
  );

  const load = async (filePath: string): Promise<PracticeExchangePack> => {
    const raw = await readFile(filePath, 'utf8');
    return PracticeExchangePackSchema.parse(JSON.parse(raw));
  };

  const key = primaryPath;
  const cached = packCache.get(key);
  if (cached) return cached;

  const promise = load(primaryPath)
    .catch((err: unknown) => {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err;
      return load(fallbackPath);
    })
    .catch((err: unknown) => {
      packCache.delete(key);
      throw err;
    });
  packCache.set(key, promise);
  return promise;
}

// ---------------------------------------------------------------------------
// 每日计数持久化（player_practice_exchange_daily，先 SELECT 再 UPDATE/INSERT）
// ---------------------------------------------------------------------------

interface RawSqlExecutor {
  execute?(query: SQL): Promise<{ rows: Array<Record<string, unknown>> }>;
  all?(query: SQL): Promise<Array<Record<string, unknown>>>;
  run?(query: SQL): Promise<unknown>;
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

export interface PracticeDailyCounts {
  exists: boolean;
  expTimes: number;
  goldTimes: number;
  moneyTimes: number;
}

export async function readDailyCounts(
  exec: DbExecutor,
  playerId: string,
  dateKey: string,
): Promise<PracticeDailyCounts> {
  const rows = await selectRawRows(
    exec,
    sql`SELECT exp_times, gold_times, money_times FROM player_practice_exchange_daily WHERE player_id = ${playerId} AND date_key = ${dateKey}`,
  );
  const row = rows[0];
  if (!row) return { exists: false, expTimes: 0, goldTimes: 0, moneyTimes: 0 };
  return {
    exists: true,
    expTimes: Number(row.exp_times),
    goldTimes: Number(row.gold_times),
    moneyTimes: Number(row.money_times),
  };
}

async function writeDailyCounts(
  exec: DbExecutor,
  playerId: string,
  dateKey: string,
  counts: PracticeDailyCounts,
  next: { expTimes: number; goldTimes: number; moneyTimes: number },
  now: number,
): Promise<void> {
  if (counts.exists) {
    await runRawStatement(
      exec,
      sql`UPDATE player_practice_exchange_daily SET exp_times = ${next.expTimes}, gold_times = ${next.goldTimes}, money_times = ${next.moneyTimes}, updated_at = ${now} WHERE player_id = ${playerId} AND date_key = ${dateKey}`,
    );
  } else {
    await runRawStatement(
      exec,
      sql`INSERT INTO player_practice_exchange_daily (player_id, date_key, exp_times, gold_times, money_times, updated_at) VALUES (${playerId}, ${dateKey}, ${next.expTimes}, ${next.goldTimes}, ${next.moneyTimes}, ${now})`,
    );
  }
}

async function readPracticeBalance(repos: Repositories, playerId: string): Promise<number> {
  const currencies = await repos.mainHero.getCurrencies(playerId);
  return currencies?.practice ?? INITIAL_MAIN_HERO_PRACTICE;
}

// ---------------------------------------------------------------------------
// 状态查询与三条兑换路径（必须在调用方 withTransaction 内执行）
// ---------------------------------------------------------------------------

export async function getPracticeExchangeStateInTx(
  exec: DbExecutor,
  playerId: string,
  pack: PracticeExchangePack,
  now: number,
): Promise<PracticeExchangeStateResponse> {
  const repos = createRepositories(exec);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const dateKey = utcDateString(now);
  const daily = await readDailyCounts(exec, playerId, dateKey);
  const practice = await readPracticeBalance(repos, playerId);

  const expUsed = daily.expTimes + daily.goldTimes;
  const sharedRemaining = Math.max(0, PRACTICE_EXCHANGE_EXP_GOLD_LIMIT - expUsed);
  const copperRemaining = Math.max(0, PRACTICE_EXCHANGE_MONEY_LIMIT - daily.moneyTimes);

  const levelRow = findPracticeLevelRow(pack, player.level);
  // ref: device/practice_exchange_rates.json 解码后 id=1..10；已用 expTimes+goldTimes 次后，下一档按 id=expUsed+1 显式查找
  const rateRow =
    sharedRemaining > 0
      ? pack.practice_exchange_rates.find((row) => row.id === expUsed + 1)
      : undefined;
  const ratePct = rateRow ? rateRow.rate : null;

  const nextExpCost =
    levelRow && rateRow ? expCostOf(levelRow, rateRow.rate) : null;
  // ref: device/practice_exchange_golds.json 解码后 times=1..10；今日已用元宝兑换 goldTimes 次后，下一档按 times=goldTimes+1 显式查找
  const nextGoldRow =
    sharedRemaining > 0
      ? pack.practice_exchange_golds.find((row) => row.times === daily.goldTimes + 1)
      : undefined;
  const nextGoldCost = levelRow && nextGoldRow ? nextGoldRow.gold : null;

  const nextMoneyRow =
    copperRemaining > 0 ? findPracticeMoneyRow(pack, player.level, daily.moneyTimes) : null;

  return PracticeExchangeStateResponseSchema.parse({
    practice,
    experience: player.exp,
    level: player.level,
    expTimes: daily.expTimes,
    goldTimes: daily.goldTimes,
    moneyTimes: daily.moneyTimes,
    expGoldLimit: PRACTICE_EXCHANGE_EXP_GOLD_LIMIT,
    moneyLimit: PRACTICE_EXCHANGE_MONEY_LIMIT,
    expRemaining: sharedRemaining,
    goldRemaining: sharedRemaining,
    copperRemaining,
    nextExpCost,
    nextGoldCost,
    nextMoneyCost: nextMoneyRow ? nextMoneyRow.money : null,
    basePractice: levelRow?.practice ?? 0,
    basePracticeGold: levelRow?.practice_gold ?? 0,
    moneyPractice: nextMoneyRow?.practice ?? 0,
    ratePct,
  });
}

export interface PracticeExchangeInput {
  kind: PracticeExchangeKind;
  playerId: string;
  now: number;
  /** 权威种子源下发种子；仅经验/元宝掷 cri 时使用（铜钱 cri 恒 0）。 */
  seed: number;
}

export async function practiceExchangeInTx(
  exec: DbExecutor,
  tables: LoadedTables,
  pack: PracticeExchangePack,
  input: PracticeExchangeInput,
): Promise<PracticeExchangeActionResponse> {
  const { kind, playerId, now, seed } = input;
  const repos = createRepositories(exec);
  // 先锁玩家行，再读/写每日计数，防止并发超兑。
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const dateKey = utcDateString(now);
  const daily = await readDailyCounts(exec, playerId, dateKey);

  let expCost = 0;
  let goldCost = 0;
  let moneyCost = 0;
  let basePractice = 0;
  let cri: 0 | 1 | 2 = 0;

  if (kind === 'exp' || kind === 'gold') {
    if (daily.expTimes + daily.goldTimes >= PRACTICE_EXCHANGE_EXP_GOLD_LIMIT) {
      throw appError('CONFLICT', '今日修为兑换次数已用完', {
        expTimes: daily.expTimes,
        goldTimes: daily.goldTimes,
        limit: PRACTICE_EXCHANGE_EXP_GOLD_LIMIT,
      });
    }
    const levelRow = findPracticeLevelRow(pack, player.level);
    if (!levelRow) {
      throw appError('PREREQUISITE_NOT_MET', '主角等级达到 60 级后方可兑换修为', {
        level: player.level,
        requiredLevel: PRACTICE_EXCHANGE_EXP_MIN_LEVEL,
      });
    }
    const expUsed = daily.expTimes + daily.goldTimes;
    // ref: device/practice_exchange_rates.json id=expUsed+1（已解码真值，禁止再用旧下标/翻倍补偿）
    const rateRow = pack.practice_exchange_rates.find((row) => row.id === expUsed + 1);
    if (!rateRow) {
      throw appError('CONFLICT', '今日修为兑换次数已用完');
    }
    expCost = expCostOf(levelRow, rateRow.rate);
    if (kind === 'gold') {
      // ref: device/practice_exchange_golds.json times=goldTimes+1（已解码真值）
      const goldRow = pack.practice_exchange_golds.find(
        (row) => row.times === daily.goldTimes + 1,
      );
      if (!goldRow) {
        throw appError('CONFLICT', '今日修为兑换次数已用完');
      }
      goldCost = goldRow.gold;
      basePractice = levelRow.practice_gold;
    } else {
      basePractice = levelRow.practice;
    }

    // 先校验全部扣费项再落任何写入，保证不足时零副作用 + 事务回滚。
    if (player.exp < expCost) {
      throw appError('INSUFFICIENT_RESOURCES', '经验不足，无法兑换修为', {
        resource: 'exp',
        required: expCost,
        current: player.exp,
      });
    }
    if (goldCost > 0 && player.gold < goldCost) {
      throw appError('INSUFFICIENT_RESOURCES', '元宝不足，无法兑换修为', {
        resource: 'gold',
        required: goldCost,
        current: player.gold,
      });
    }

    cri = rollPracticeCrit(seed);
  } else {
    if (daily.moneyTimes >= PRACTICE_EXCHANGE_MONEY_LIMIT) {
      throw appError('CONFLICT', '今日铜钱兑换次数已用完', {
        moneyTimes: daily.moneyTimes,
        limit: PRACTICE_EXCHANGE_MONEY_LIMIT,
      });
    }
    const moneyRow = findPracticeMoneyRow(pack, player.level, daily.moneyTimes);
    if (!moneyRow) {
      throw appError('PREREQUISITE_NOT_MET', '主角等级达到 88 级后方可铜钱兑换修为', {
        level: player.level,
        requiredLevel: PRACTICE_EXCHANGE_MONEY_MIN_LEVEL,
      });
    }
    moneyCost = moneyRow.money;
    basePractice = moneyRow.practice;
    if (player.copper < moneyCost) {
      throw appError('INSUFFICIENT_RESOURCES', '铜钱不足，无法兑换修为', {
        resource: 'copper',
        required: moneyCost,
        current: player.copper,
      });
    }
  }

  const practiceGained = applyPracticeCrit(basePractice, cri);

  const playerPatch: { exp?: number; gold?: number; copper?: number; updatedAt: number } = {
    updatedAt: now,
  };
  if (expCost > 0) playerPatch.exp = player.exp - expCost;
  if (goldCost > 0) playerPatch.gold = player.gold - goldCost;
  if (moneyCost > 0) playerPatch.copper = player.copper - moneyCost;
  if (expCost > 0 || goldCost > 0 || moneyCost > 0) {
    await repos.players.update(playerId, playerPatch);
  }
  if (goldCost > 0) {
    await repos.p97Consume.recordGold(playerId, {
      amount: goldCost,
      productKind: 'practice_exchange_gold',
      productRefId: `${dateKey}:${daily.goldTimes + 1}`,
      idempotencyKey: `practice_exchange_gold:${playerId}:${dateKey}:${daily.goldTimes + 1}`,
      now,
    });
  }

  // 修为统一走 applyRewards 落 player_main_hero_currencies.practice，保持奖励账本一致。
  await applyRewards(
    repos,
    tables,
    playerId,
    [{ type: 'CURRENCY', currencyId: 'practice', amount: practiceGained }],
    now,
  );

  const nextCounts = {
    expTimes: daily.expTimes + (kind === 'exp' ? 1 : 0),
    goldTimes: daily.goldTimes + (kind === 'gold' ? 1 : 0),
    moneyTimes: daily.moneyTimes + (kind === 'copper' ? 1 : 0),
  };
  await writeDailyCounts(exec, playerId, dateKey, daily, nextCounts, now);

  const practice = await readPracticeBalance(repos, playerId);
  return PracticeExchangeActionResponseSchema.parse({
    kind,
    expCost,
    goldCost,
    moneyCost,
    cri,
    basePractice,
    practiceGained,
    ...nextCounts,
    expLimit: PRACTICE_EXCHANGE_EXP_GOLD_LIMIT,
    moneyLimit: PRACTICE_EXCHANGE_MONEY_LIMIT,
    practice,
  });
}
