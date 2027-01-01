/**
 * Wave 6A · T6A-4 神格采矿领域服务。
 *
 * - 数据落点：原版神格石 `stone`（treasure_types id=30 铭石）写入 `wp7` 通用货币表 `'stone'`；
 * - 战斗：服务端真实确定性战斗引擎 `simulateBattle`（Seeded PRNG，`ctx.nextSeed()`）；
 * - 持久化：`player_divinity_mine`（UTC 日切 `date_key` 新行自然重置当日进度）；
 * - 所有变更在事务内先 `findByIdForUpdate` 锁玩家再读写，先 SELECT 后 INSERT/UPDATE 兼容 SQLite/PG。
 */
import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import {
  BattleReportSchema,
  DivinityBattleResponseSchema,
  DivinityHarvestResponseSchema,
  DivinityStateResponseSchema,
  simulateBattle,
  type DivinityBattleResponse,
  type DivinityBattleRequest,
  type DivinityGuard,
  type DivinityHarvestResponse,
  type DivinityStateResponse,
  type StageEnemy,
} from '@js/shared';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { ensureWave6aGrowthSchema } from '../db/wave6a-growth.schema.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { buildEnemyUnits } from '../domain/battle-units.js';
import { appError } from '../lib/errors.js';
import { loadPlayerBattleContext } from './battle-context.js';
import {
  loadDivinityMineConfig,
  normalizeDivinitySlotIndex,
  resolveDivinityDailyHarvestLimit,
  resolveDivinityGuardHeroIds,
  resolveDivinityGuardLevel,
  resolveDivinityMineLevel,
  resolveDivinityYieldRow,
  type DivinityMineConfig,
} from './divinity-config.js';
import { settlePlayerState, utcDateString } from './player-state.js';
import { recordQuestEvent } from './quests.js';

export const DIVINITY_FULL_MASK = 0b11111;

interface MineRowState {
  defeatedMask: number;
  killall: boolean;
  cooldownUntil: number;
  harvestTimesUsed: number;
}

const EMPTY_ROW: MineRowState = {
  defeatedMask: 0,
  killall: false,
  cooldownUntil: 0,
  harvestTimesUsed: 0,
};

async function queryRawRows<T>(exec: DbExecutor, query: SQL): Promise<T[]> {
  const candidate = exec as unknown as {
    all?: (q: SQL) => Promise<unknown>;
    execute?: (q: SQL) => Promise<unknown>;
  };
  if (typeof candidate.all === 'function') {
    const rows = await candidate.all(query);
    return Array.isArray(rows) ? (rows as T[]) : [];
  }
  if (typeof candidate.execute === 'function') {
    const result = await candidate.execute(query);
    if (Array.isArray(result)) return result as T[];
    const rows = (result as { rows?: unknown } | null)?.rows;
    return Array.isArray(rows) ? (rows as T[]) : [];
  }
  return [];
}

async function runRawStatement(exec: DbExecutor, query: SQL): Promise<void> {
  const candidate = exec as unknown as {
    run?: (q: SQL) => Promise<unknown>;
    execute?: (q: SQL) => Promise<unknown>;
  };
  if (typeof candidate.run === 'function') {
    await candidate.run(query);
    return;
  }
  if (typeof candidate.execute === 'function') {
    await candidate.execute(query);
  }
}

async function readMineRow(
  exec: DbExecutor,
  playerId: string,
  dateKey: string,
): Promise<MineRowState | null> {
  const rows = await queryRawRows<Record<string, unknown>>(
    exec,
    sql`SELECT defeated_mask, killall, cooldown_until, harvest_times
      FROM player_divinity_mine
      WHERE player_id = ${playerId} AND date_key = ${dateKey}
      LIMIT 1`,
  );
  const row = rows[0];
  if (!row) return null;
  return {
    defeatedMask: Number(row.defeated_mask ?? 0),
    killall: Number(row.killall ?? 0) !== 0,
    cooldownUntil: Number(row.cooldown_until ?? 0),
    harvestTimesUsed: Number(row.harvest_times ?? 0),
  };
}

/** 先 SELECT 后 UPDATE/INSERT，主键为 (player_id, date_key)。 */
async function saveMineRow(
  exec: DbExecutor,
  playerId: string,
  dateKey: string,
  row: MineRowState,
  now: number,
): Promise<void> {
  const killallInt = row.killall ? 1 : 0;
  const existing = await queryRawRows<{ player_id: string }>(
    exec,
    sql`SELECT player_id FROM player_divinity_mine WHERE player_id = ${playerId} AND date_key = ${dateKey} LIMIT 1`,
  );
  if (existing.length > 0) {
    await runRawStatement(
      exec,
      sql`UPDATE player_divinity_mine
        SET defeated_mask = ${row.defeatedMask}, killall = ${killallInt}, cooldown_until = ${row.cooldownUntil}, harvest_times = ${row.harvestTimesUsed}, updated_at = ${now}
        WHERE player_id = ${playerId} AND date_key = ${dateKey}`,
    );
  } else {
    await runRawStatement(
      exec,
      sql`INSERT INTO player_divinity_mine (player_id, date_key, defeated_mask, killall, cooldown_until, harvest_times, updated_at)
        VALUES (${playerId}, ${dateKey}, ${row.defeatedMask}, ${killallInt}, ${row.cooldownUntil}, ${row.harvestTimesUsed}, ${now})`,
    );
  }
}

function buildGuards(
  config: DivinityMineConfig,
  tables: AppContext['tables'],
  playerLevel: number,
  row: MineRowState,
  now: number,
): DivinityGuard[] {
  const cooldownRemainingMs = Math.max(0, row.cooldownUntil - now);
  return config.godBonuss.map((bonus, slotIndex) => {
    const troop = config.campaignTroops[slotIndex]!;
    return {
      slotIndex,
      idtroop: bonus.idtroop,
      level: resolveDivinityGuardLevel(playerLevel, bonus.levelDown),
      levelDown: bonus.levelDown,
      name: troop.name || `神格守军 ${slotIndex + 1}`,
      heroIds: resolveDivinityGuardHeroIds(tables, config, slotIndex),
      defeated: (row.defeatedMask & (1 << slotIndex)) !== 0,
      rewardStone: bonus.stone,
      cooldownRemainingMs,
      position: troop.position,
    };
  });
}

function buildStateSnapshot(
  config: DivinityMineConfig,
  ctx: AppContext,
  player: { level: number; vipGrowth: number },
  row: MineRowState,
  dateKey: string,
  stoneBalance: number,
  now: number,
): DivinityStateResponse {
  const mineLevel = resolveDivinityMineLevel(config, player.level, row.killall);
  const yieldRow = resolveDivinityYieldRow(config, mineLevel);
  const vipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
  const dailyHarvestLimit = resolveDivinityDailyHarvestLimit(config, vipLevel);
  const cooldownRemainingMs = Math.max(0, row.cooldownUntil - now);
  return DivinityStateResponseSchema.parse({
    mineLevel,
    baseStonePerHarvest: yieldRow.stone,
    dailyHarvestLimit,
    harvestTimesUsed: row.harvestTimesUsed,
    harvestRemaining: Math.max(0, dailyHarvestLimit - row.harvestTimesUsed),
    defeatedMask: row.defeatedMask,
    killall: row.killall,
    cooldownUntil: row.cooldownUntil,
    cooldownMs: config.cooldownMs,
    cooldownRemainingMs,
    stoneBalance,
    dateKey,
    guards: buildGuards(config, ctx.tables, player.level, row, now),
  });
}

export async function getDivinityState(ctx: AppContext, playerId: string): Promise<DivinityStateResponse> {
  await ensureWave6aGrowthSchema(ctx.db);
  const config = await loadDivinityMineConfig(ctx.tables);
  const now = ctx.now();
  const dateKey = utcDateString(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const row = (await readMineRow(tx, playerId, dateKey)) ?? EMPTY_ROW;
    const stoneBalance = await repos.wp7.currencies.get(playerId, config.currencyId);
    return buildStateSnapshot(config, ctx, player, row, dateKey, stoneBalance, now);
  });
}

export async function divinityBattle(
  ctx: AppContext,
  playerId: string,
  body: DivinityBattleRequest,
): Promise<DivinityBattleResponse> {
  await ensureWave6aGrowthSchema(ctx.db);
  const config = await loadDivinityMineConfig(ctx.tables);
  const now = ctx.now();
  const dateKey = utcDateString(now);

  return ctx.db.withTransaction(async (tx) => {
    const repos: Repositories = createRepositories(tx);
    const lockedPlayer = await repos.players.findByIdForUpdate(playerId);
    if (!lockedPlayer) throw appError('NOT_FOUND', '玩家不存在');

    const slotIndex = normalizeDivinitySlotIndex(config, body);
    const row = (await readMineRow(tx, playerId, dateKey)) ?? EMPTY_ROW;

    if (row.killall || (row.defeatedMask & DIVINITY_FULL_MASK) === DIVINITY_FULL_MASK) {
      throw appError('CONFLICT', '今日神格矿区已全清，请明日再来', { killall: true });
    }
    if ((row.defeatedMask & (1 << slotIndex)) !== 0) {
      throw appError('CONFLICT', '该神格守军今日已被击败', { slotIndex });
    }
    if (slotIndex > 0 && (row.defeatedMask & (1 << (slotIndex - 1))) === 0) {
      throw appError('PREREQUISITE_NOT_MET', `请先击败第 ${slotIndex} 关神格守军后再挑战下一关`, {
        slotIndex,
        requiredPrevSlotIndex: slotIndex - 1,
      });
    }
    if (row.cooldownUntil > now) {
      throw appError('CONFLICT', '神格挑战冷却中，请稍后再试', {
        cooldownUntil: row.cooldownUntil,
        cooldownRemainingMs: row.cooldownUntil - now,
      });
    }

    // 先惰性结算再组装战斗快照，保证上阵属性与面板一致。
    await settlePlayerState(repos, ctx.tables, playerId, now);
    const player = (await repos.players.findById(playerId)) ?? lockedPlayer;
    const guard = buildGuards(config, ctx.tables, player.level, row, now)[slotIndex]!;
    const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
    const battleCtx = await loadPlayerBattleContext(repos, ctx.tables, playerId, techSpirit, {
      fairyId: player.fairyId ?? null,
    });
    if (battleCtx.units.length === 0) {
      throw appError('FORMATION_INVALID', '请先布阵再挑战神格守军');
    }

    const enemies: StageEnemy[] = guard.heroIds.map((heroId, index) => ({
      heroId,
      level: guard.level,
      slot: config.guardFormationSlots[index] ?? index,
      star: 1,
    }));
    const enemyUnits = buildEnemyUnits(enemies, ctx.tables);
    const seed = ctx.nextSeed() >>> 0;
    const battleReport = simulateBattle({
      mode: 'PVE',
      seed,
      maxRounds: config.battleMaxRounds,
      units: [...battleCtx.units, ...enemyUnits],
      ...(battleCtx.spiritBeast ? { spiritBeasts: { PLAYER: battleCtx.spiritBeast } } : {}),
    });
    // 解析校验一次确保 battleReport 完全符合 BattleReportSchema。
    BattleReportSchema.parse(battleReport);
    const won = battleReport.summary.winnerSide === 'PLAYER';

    let defeatedMask: number = row.defeatedMask;
    let killall: boolean = row.killall;
    let cooldownUntil = 0;
    let stoneGained = 0;
    const rewards: DivinityBattleResponse['rewards'] = [];

    if (won) {
      defeatedMask = row.defeatedMask | (1 << slotIndex);
      killall = row.killall || (defeatedMask & DIVINITY_FULL_MASK) === DIVINITY_FULL_MASK;
      cooldownUntil = 0;
      stoneGained = guard.rewardStone;
      if (stoneGained > 0) {
        await repos.wp7.currencies.add(playerId, config.currencyId, stoneGained, now);
        rewards.push({
          type: 'CURRENCY',
          amount: stoneGained,
          currencyId: config.currencyId,
          currencyLabel: config.currencyLabel,
        });
      }
      // ref: 原版 activitys.json id=8 击败天神 note='击败巡游天神'（DivinityUI.cs:238 texts 20234）
      await recordQuestEvent(repos, ctx.tables, playerId, { activityId: 8, now });
    } else {
      cooldownUntil = now + config.cooldownMs;
    }

    const nextRow: MineRowState = {
      defeatedMask,
      killall,
      cooldownUntil,
      harvestTimesUsed: row.harvestTimesUsed,
    };
    await saveMineRow(tx, playerId, dateKey, nextRow, now);

    const replayId = randomUUID();
    await repos.replays.create({
      id: replayId,
      playerId,
      opponentId: String(guard.idtroop),
      mode: 'PVE',
      stageId: 'campaign_83',
      seed,
      won,
      reportJson: JSON.stringify(battleReport),
      rewardsJson: JSON.stringify(rewards),
      createdAt: now,
    });

    await settlePlayerState(repos, ctx.tables, playerId, now);
    const freshPlayer = (await repos.players.findById(playerId)) ?? player;
    const stoneBalance = await repos.wp7.currencies.get(playerId, config.currencyId);
    const state = buildStateSnapshot(config, ctx, freshPlayer, nextRow, dateKey, stoneBalance, now);

    return DivinityBattleResponseSchema.parse({
      won,
      iswin: won ? 1 : 0,
      idtroop: guard.idtroop,
      slotIndex,
      stoneGained,
      killall,
      cooldownUntil,
      cooldownMs: config.cooldownMs,
      cooldownRemainingMs: Math.max(0, cooldownUntil - now),
      battleReport,
      replayId,
      rewards,
      state,
    });
  });
}

export async function divinityHarvest(
  ctx: AppContext,
  playerId: string,
  harvestTimesTier: number,
): Promise<DivinityHarvestResponse> {
  await ensureWave6aGrowthSchema(ctx.db);
  const config = await loadDivinityMineConfig(ctx.tables);
  if (!Number.isInteger(harvestTimesTier) || harvestTimesTier < 1 || harvestTimesTier > 3) {
    throw appError('VALIDATION_ERROR', 'harvestTimes 收获档位必须在 1..3 之间', { harvestTimes: harvestTimesTier });
  }
  const now = ctx.now();
  const dateKey = utcDateString(now);

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const lockedPlayer = await repos.players.findByIdForUpdate(playerId);
    if (!lockedPlayer) throw appError('NOT_FOUND', '玩家不存在');

    const row = (await readMineRow(tx, playerId, dateKey)) ?? EMPTY_ROW;
    const vipLevel = ctx.vipConfig.calcLevelFromGrowth(lockedPlayer.vipGrowth);
    const dailyHarvestLimit = resolveDivinityDailyHarvestLimit(config, vipLevel);
    if (row.harvestTimesUsed >= dailyHarvestLimit) {
      throw appError('CONFLICT', '今日神格收获次数已达上限', {
        harvestTimesUsed: row.harvestTimesUsed,
        dailyHarvestLimit,
      });
    }

    // 元宝消耗按请求档位查配置 harvestGoldCosts=[0,10,20]：第 1 档恒免费，2/3 档分别 10/20 元宝。
    const goldConsume = config.harvestGoldCosts[harvestTimesTier - 1] ?? 0;
    if (lockedPlayer.gold < goldConsume) {
      throw appError('INSUFFICIENT_RESOURCES', '元宝不足，无法按当前档位收获神格', {
        gold: lockedPlayer.gold,
        goldConsume,
      });
    }
    if (goldConsume > 0) {
      await repos.players.update(playerId, { gold: lockedPlayer.gold - goldConsume, updatedAt: now });
      await repos.p97Consume.recordGold(playerId, {
        amount: goldConsume,
        productKind: 'divinity_harvest',
        productRefId: `${dateKey}:tier${harvestTimesTier}:${row.harvestTimesUsed + 1}`,
        idempotencyKey: `divinity_harvest:${playerId}:${dateKey}:${row.harvestTimesUsed + 1}`,
        now,
      });
    }

    const mineLevel = resolveDivinityMineLevel(config, lockedPlayer.level, row.killall);
    const yieldRow = resolveDivinityYieldRow(config, mineLevel);
    // 对应原版 DivinityHarvestUI 的 i+1 倍产出：stone_output = yieldRow.stone * harvestTimes。
    const stoneOutput = yieldRow.stone * harvestTimesTier;
    const stoneBalance =
      stoneOutput > 0
        ? await repos.wp7.currencies.add(playerId, config.currencyId, stoneOutput, now)
        : await repos.wp7.currencies.get(playerId, config.currencyId);
    // ref: 原版 activitys.json id=7 收获铭石（神格采矿 harvest）
    await recordQuestEvent(repos, ctx.tables, playerId, { activityId: 7, now });

    const nextRow: MineRowState = {
      ...row,
      harvestTimesUsed: row.harvestTimesUsed + 1,
    };
    await saveMineRow(tx, playerId, dateKey, nextRow, now);

    const freshPlayer = (await repos.players.findById(playerId)) ?? lockedPlayer;
    const state = buildStateSnapshot(
      config,
      ctx,
      freshPlayer,
      nextRow,
      dateKey,
      stoneBalance,
      now,
    );

    return DivinityHarvestResponseSchema.parse({
      goldConsume,
      stoneOutput,
      harvestTimes: harvestTimesTier,
      harvestTimesUsed: nextRow.harvestTimesUsed,
      dailyHarvestLimit,
      stoneBalance: state.stoneBalance,
      state,
    });
  });
}
