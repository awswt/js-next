/**
 * Phase 9 WP8 authoritative progression service.
 *
 * All mutation functions are expected to be called inside a DB transaction.
 * Currency deduction, deterministic rolls, battle simulation and rewards are
 * performed server-side from the loaded WP8 table pack.
 */
import { randomUUID } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import {
  Wp8ActiveChallengeSchema,
  Wp8BookCopyJobSchema,
  Wp8GeneralStarPoolEntrySchema,
  SHENGJIE_BAODI_THRESHOLD,
  SHENGJIE_HIGH_RANK,
  SHENGJIE_SEAL_CURRENCY,
  applyGeneralStarExp,
  buildDivineTrialRewards,
  bookCopyCooldownRemainingMs,
  bookCopyFreeReadyAt,
  checkDivineTrialAttempt,
  checkSoulPurchaseLimit,
  buildGeneralStarPoolEntries,
  calcGeneralStarChallengeCost,
  calcGeneralStarRefreshCost,
  calculateBookCopyOutcome,
  computeGeneralUpgradeBonuses,
  computeShengjieCardBonuses,
  computeShengjieResonanceStatus,
  createSeededRng,
  currencyForTreasureType,
  divineStarBonus,
  divineTreeForNode,
  findShengjieTemplateById,
  generalStarBreakthroughChancePct,
  generalStarEnemyCount,
  generalStarExpReward,
  getGeneralStarParams,
  getDivineGeneralSettings,
  getDivineTrialStage,
  getGeneralBookGuard,
  getGeneralUpgradeExpConsume,
  getGeneralUpgradeMaxLevel,
  getGeneralUpgradeNext,
  getShengjieUpgradeStep,
  listShengjieBagIds,
  parseWp8GeneralId,
  resolveDivineTraining,
  resolveGeneralBookBonusLabel,
  resolveOrangeSoulTierExchange,
  resolveShengjieBagDraw,
  resolveShengjieBaodiDraw,
  resolveShengjieDraw,
  simulateBattle,
  getOrangeSoulExchangeTiers,
  wp8BookId,
  wp8GeneralId,
  wp8ShengjieTemplateId,
  type BattleReport,
  type BattleUnitSnapshot,
  type Wp8ActionResponse,
  type Wp8ActiveChallenge,
  type Wp8BookCopyJob,
  type Wp8GeneralBookResponse,
  type Wp8GeneralStarPoolEntry,
  type Wp8GeneralUpgradePageResponse,
  type Wp8GeneralUpgradeRecord,
  type Wp8ProgressionState,
  type Wp8ShengjieCardView,
  type Wp8StatusBonus,
  type StageEnemy,
} from '@js/shared';
import type { LoadedTables } from '../config/table-loader.js';
import type { DbExecutor } from '../db/client.js';
import type { Repositories } from '../db/repositories.js';
import type {
  PlayerBookCopyRow,
  PlayerDivineGeneralRow,
  PlayerGeneralBookRow,
  PlayerGeneralStarRow,
  PlayerGeneralUpgradeRow,
  PlayerRow,
  PlayerShengjieCardRow,
} from '../db/schema.js';
import { computeHeroStats } from '@js/shared';
import { buildEnemyUnits, createBattleUnitSnapshot } from '../domain/battle-units.js';
import { parseTechSpiritRow } from '../domain/player-modifiers.js';
import { appError } from '../lib/errors.js';
import { applyRewards } from './rewards.js';
import { recordActivityQuestEvent } from './quests.js';
import { loadPlayerBattleContext } from './battle-context.js';
import { settlePlayerState, utcDateString } from './player-state.js';
import { loadWp8ProgressionPack } from './wp8-config.js';
import { parseWp8Record, parseWp8StringArray } from './wp8-modifiers.js';

type Wp8CurrencyKey = 'copper' | 'gold' | 'spirit' | 'stamina';

interface StarState {
  starLevel: number;
  starExp: number;
  dailyDateKey: string;
  dailyUsed: number;
  refreshUsed: number;
  pool: Wp8GeneralStarPoolEntry[];
  selectedPoolId: string | null;
  lineupPoolIds: string[];
  deadPoolIds: string[];
  active: Wp8ActiveChallenge | null;
}

function parseStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function parseStarPoolEnvelope(raw: string): {
  pool: Wp8GeneralStarPoolEntry[];
  lineupPoolIds: string[];
  deadPoolIds: string[];
} {
  try {
    const value = JSON.parse(raw) as unknown;
    if (Array.isArray(value)) {
      const parsed = Wp8GeneralStarPoolEntrySchema.array().safeParse(value);
      return { pool: parsed.success ? parsed.data : [], lineupPoolIds: [], deadPoolIds: [] };
    }
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const envelope = value as { pool?: unknown; lineupPoolIds?: unknown; deadPoolIds?: unknown };
      const parsed = Wp8GeneralStarPoolEntrySchema.array().safeParse(envelope.pool);
      return {
        pool: parsed.success ? parsed.data : [],
        lineupPoolIds: parseStringList(envelope.lineupPoolIds),
        deadPoolIds: parseStringList(envelope.deadPoolIds),
      };
    }
  } catch {
    // 损坏 JSON 回退为空池。
  }
  return { pool: [], lineupPoolIds: [], deadPoolIds: [] };
}

function parseActive(raw: string): Wp8ActiveChallenge | null {
  try {
    const parsed = Wp8ActiveChallengeSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function normalizeStar(row: PlayerGeneralStarRow | null, today: string): StarState {
  if (!row) {
    return {
      starLevel: 0,
      starExp: 0,
      dailyDateKey: today,
      dailyUsed: 0,
      refreshUsed: 0,
      pool: [],
      selectedPoolId: null,
      lineupPoolIds: [],
      deadPoolIds: [],
      active: null,
    };
  }
  const sameDay = row.dailyDateKey === today;
  const parsedPool = parseStarPoolEnvelope(row.poolJson);
  const validPoolIds = new Set(parsedPool.pool.map((entry) => entry.id));
  const lineupPoolIds = parsedPool.lineupPoolIds.filter((id) => validPoolIds.has(id));
  const active = parseActive(row.activeChallengeJson);
  const storedDead = parsedPool.deadPoolIds.filter((id) => validPoolIds.has(id));
  const activeDead = (active?.deadPoolIds ?? []).filter((id) => validPoolIds.has(id));
  const deadPoolIds = Array.from(new Set([...storedDead, ...activeDead]));
  return {
    starLevel: Math.max(0, row.starLevel),
    starExp: Math.max(0, row.starExp),
    dailyDateKey: today,
    dailyUsed: sameDay ? Math.max(0, row.dailyUsed) : 0,
    refreshUsed: sameDay ? Math.max(0, row.refreshUsed) : 0,
    pool: parsedPool.pool,
    selectedPoolId: row.selectedPoolId,
    lineupPoolIds,
    deadPoolIds,
    active,
  };
}

async function saveStar(
  repos: Repositories,
  playerId: string,
  state: StarState,
  now: number,
): Promise<void> {
  await repos.wp8.generalStar.upsert({
    playerId,
    starLevel: state.starLevel,
    starExp: state.starExp,
    dailyDateKey: state.dailyDateKey,
    dailyUsed: state.dailyUsed,
    refreshUsed: state.refreshUsed,
    poolJson: JSON.stringify({
      pool: state.pool,
      lineupPoolIds: state.lineupPoolIds,
      deadPoolIds: state.deadPoolIds,
    }),
    selectedPoolId: state.selectedPoolId,
    activeChallengeJson: JSON.stringify(state.active),
    updatedAt: now,
  });
}

interface ShengjieLotteryRow {
  playerId: string;
  bagId: number;
  freeTimes: number;
  moneyTimes: number;
  goldTimes: number;
  baodiTimes: number;
  dateKey: string;
}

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

async function readShengjieLotteryRow(
  exec: DbExecutor | undefined,
  playerId: string,
): Promise<ShengjieLotteryRow | null> {
  if (!exec) return null;
  try {
    const rows = await queryRawRows<Record<string, unknown>>(
      exec,
      sql`SELECT player_id, bag_id, free_times, money_times, gold_times, baodi_times, date_key FROM player_shengjie_lottery_state WHERE player_id = ${playerId} LIMIT 1`,
    );
    const row = rows[0];
    if (!row) return null;
    return {
      playerId,
      bagId: Number(row.bag_id ?? 0),
      freeTimes: Number(row.free_times ?? 0),
      moneyTimes: Number(row.money_times ?? 0),
      goldTimes: Number(row.gold_times ?? 0),
      baodiTimes: Number(row.baodi_times ?? 0),
      dateKey: String(row.date_key ?? ''),
    };
  } catch (error) {
    // 仅在绕过 ensure 的极少数直调缺表场景兜底返回 null；真实 DB/事务异常不可静默吞掉导致保底清零。
    const message = error instanceof Error ? error.message : String(error);
    if (/no such table|does not exist/i.test(message)) return null;
    throw error;
  }
}

/** 单条原子 UPSERT（兼容 SQLite / PostgreSQL），并在事务内执行。 */
async function writeShengjieLotteryRow(
  exec: DbExecutor | undefined,
  row: ShengjieLotteryRow,
  now: number,
): Promise<void> {
  if (!exec) return;
  try {
    await runRawStatement(
      exec,
      sql`INSERT INTO player_shengjie_lottery_state (player_id, bag_id, free_times, money_times, gold_times, baodi_times, date_key, updated_at)
        VALUES (${row.playerId}, ${row.bagId}, ${row.freeTimes}, ${row.moneyTimes}, ${row.goldTimes}, ${row.baodiTimes}, ${row.dateKey}, ${now})
        ON CONFLICT (player_id) DO UPDATE SET
          bag_id = ${row.bagId},
          free_times = ${row.freeTimes},
          money_times = ${row.moneyTimes},
          gold_times = ${row.goldTimes},
          baodi_times = ${row.baodiTimes},
          date_key = ${row.dateKey},
          updated_at = ${now}`,
    );
  } catch (error) {
    // 表尚未建（极少数绕过 ensure 的直调场景）时保底不炸主流程；正常路由均已 ensure。
    const message = error instanceof Error ? error.message : String(error);
    if (!/no such table|does not exist/i.test(message)) throw error;
  }
}

/**
 * 解析圣阶当日抽卡次数（权威源为 player_shengjie_lottery_state）：
 * - 当状态行存在且 date_key === today：直接使用状态行计数（分解/升阶删卡不回退日次数）；
 * - 当状态行存在且 date_key !== today：跨 UTC 日切重置日次数为 0（baodi_times 跨日保留）；
 * - 首次无状态行时，fallback 现存卡表计数以兼容历史老存档平滑迁移。
 */
async function resolveShengjieDailyCounts(
  repos: Repositories,
  playerId: string,
  today: string,
  lotteryRow: ShengjieLotteryRow | null,
): Promise<{ free: number; money: number; gold: number }> {
  if (lotteryRow) {
    if (lotteryRow.dateKey === today) {
      return {
        free: Math.max(0, lotteryRow.freeTimes),
        money: Math.max(0, lotteryRow.moneyTimes),
        gold: Math.max(0, lotteryRow.goldTimes),
      };
    }
    return { free: 0, money: 0, gold: 0 };
  }
  const [free, money, gold] = await Promise.all([
    repos.wp8.shengjieCards.countBySourceDate(playerId, 'free', today),
    repos.wp8.shengjieCards.countBySourceDate(playerId, 'money', today),
    repos.wp8.shengjieCards.countBySourceDate(playerId, 'gold', today),
  ]);
  return { free, money, gold };
}

function normalizeQueue(raw: string): Wp8BookCopyJob[] {
  try {
    const parsed = Wp8BookCopyJobSchema.array().safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

interface BookCopyState {
  dateKey: string;
  freeUsed: number;
  lastFreeAt: number | null;
  queue: Wp8BookCopyJob[];
  scrolls: number;
}

function normalizeBookCopy(row: PlayerBookCopyRow | null, today: string): BookCopyState {
  if (!row) {
    return { dateKey: today, freeUsed: 0, lastFreeAt: null, queue: [], scrolls: 0 };
  }
  return {
    dateKey: today,
    freeUsed: row.dateKey === today ? Math.max(0, row.freeUsed) : 0,
    lastFreeAt: row.lastFreeAt ?? null,
    queue: normalizeQueue(row.queueJson),
    scrolls: Math.max(0, row.scrolls),
  };
}

async function saveBookCopy(
  repos: Repositories,
  playerId: string,
  state: BookCopyState,
  now: number,
): Promise<void> {
  await repos.wp8.bookCopy.upsert({
    playerId,
    dateKey: state.dateKey,
    freeUsed: state.freeUsed,
    lastFreeAt: state.lastFreeAt,
    queueJson: JSON.stringify(state.queue),
    scrolls: state.scrolls,
    updatedAt: now,
  });
}

interface DivineState {
  level: number;
  exp: number;
  skillPoints: number;
  soul: number;
  ownedNodeIds: string[];
  completedDateKey: string;
  completedQuestIds: string[];
  /** Ch.21：各试炼当日已用挑战次数（key 为 canonical questId）。 */
  trialAttempts: Record<string, number>;
  /** Ch.22：当日已用铜钱购买橙魂数量。 */
  soulBoughtToday: number;
}

function normalizeDivine(row: PlayerDivineGeneralRow | null, today: string): DivineState {
  if (!row) {
    return {
      level: 1,
      exp: 0,
      skillPoints: 0,
      soul: 0,
      ownedNodeIds: [],
      completedDateKey: today,
      completedQuestIds: [],
      trialAttempts: {},
      soulBoughtToday: 0,
    };
  }
  const questLog = parseWp8Record(row.completedQuestsJson);
  const sameDay =
    questLog.dateKey === today ||
    (typeof row.lastResetDate === 'string' && row.lastResetDate === today);
  const rawIds = Array.isArray(questLog.completed)
    ? questLog.completed.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
  const rawAttempts =
    questLog.attempts && typeof questLog.attempts === 'object' && !Array.isArray(questLog.attempts)
      ? (questLog.attempts as Record<string, unknown>)
      : {};
  const trialAttempts: Record<string, number> = {};
  if (sameDay) {
    for (const [key, value] of Object.entries(rawAttempts)) {
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
        trialAttempts[key] = Math.floor(value);
      }
    }
  }
  const rawSoulBought = typeof questLog.soulBought === 'number' && Number.isFinite(questLog.soulBought)
    ? Math.max(0, Math.floor(questLog.soulBought))
    : 0;
  return {
    level: Math.max(1, row.level),
    exp: Math.max(0, row.exp),
    skillPoints: Math.max(0, row.skillPoints),
    soul: Math.max(0, row.soul),
    ownedNodeIds: parseWp8StringArray(row.ownedNodesJson),
    completedDateKey: today,
    completedQuestIds: sameDay ? rawIds : [],
    trialAttempts,
    soulBoughtToday: sameDay ? rawSoulBought : 0,
  };
}

async function saveDivine(
  repos: Repositories,
  playerId: string,
  state: DivineState,
  today: string,
  now: number,
): Promise<void> {
  await repos.wp8.divineGeneral.upsert({
    playerId,
    level: state.level,
    exp: state.exp,
    skillPoints: state.skillPoints,
    soul: state.soul,
    ownedNodesJson: JSON.stringify(state.ownedNodeIds),
    completedQuestsJson: JSON.stringify({
      dateKey: today,
      completed: state.completedQuestIds,
      attempts: state.trialAttempts,
      soulBought: state.soulBoughtToday,
    }),
    lastResetDate: today,
    updatedAt: now,
  });
}

function parseBookOrigId(value: string): number | null {
  const match = /^(?:book_)?(\d+)$/.exec(value.trim());
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseNumericSuffix(value: string): number | null {
  const match = /^(?:divine_)?(?:quest_)?(\d+)$/.exec(value.trim());
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function canonicalGeneralId(value: string): { numeric: number; canonical: string } {
  const numeric = parseWp8GeneralId(value);
  if (numeric === null) throw appError('VALIDATION_ERROR', `非法将星录武将 ID：${value}`);
  return { numeric, canonical: wp8GeneralId(numeric) };
}

function cardView(
  pack: Awaited<ReturnType<typeof loadWp8ProgressionPack>>,
  row: PlayerShengjieCardRow,
): Wp8ShengjieCardView {
  const template = findShengjieTemplateById(pack.tables, row.templateId);
  return {
    id: row.id,
    templateId: row.templateId,
    originId: template?.origin_id ?? null,
    cardRank: template?.card_rank ?? 1,
    upgradeId: row.upgradeId,
    maxUpgradeId: template?.upgrade_max_id ?? row.upgradeId,
    source:
      row.source === 'money' || row.source === 'gold' || row.source === 'seed' || row.source === 'buy'
        ? row.source
        : 'free',
    acquiredDateKey: row.acquiredDateKey,
    bonuses: computeShengjieCardBonuses(pack.tables, row.templateId, row.upgradeId),
  };
}

async function lockPlayer(repos: Repositories, playerId: string): Promise<PlayerRow> {
  const player = await repos.players.findByIdForUpdate(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return player;
}

async function chargeCurrency(
  repos: Repositories,
  player: PlayerRow,
  currency: Wp8CurrencyKey | 'none',
  amount: number,
  now: number,
  consumeMeta?: { productKind: string; productRefId?: string },
): Promise<PlayerRow> {
  const cost = Math.max(0, Math.ceil(amount));
  if (currency === 'none' || cost === 0) return player;
  const balance = player[currency];
  if (balance < cost) {
    throw appError('INSUFFICIENT_RESOURCES', `资源不足（需要 ${cost}，当前 ${balance}）`, {
      resource: currency.toUpperCase(),
      required: cost,
      available: balance,
    });
  }
  const patch = { [currency]: balance - cost, updatedAt: now } as Partial<PlayerRow>;
  await repos.players.update(player.id, patch);
  if (currency === 'gold' && cost > 0) {
    const productKind = consumeMeta?.productKind ?? 'wp8_progression';
    const productRefId = consumeMeta?.productRefId ?? `${player.id}:${now}`;
    await repos.p97Consume.recordGold(player.id, {
      amount: cost,
      productKind,
      productRefId,
      idempotencyKey: `${productKind}:${player.id}:${now}:${randomUUID()}`,
      now,
    });
  }
  return { ...player, ...patch };
}

async function addCurrency(
  repos: Repositories,
  player: PlayerRow,
  currency: Wp8CurrencyKey,
  amount: number,
  now: number,
): Promise<PlayerRow> {
  const gain = Math.max(0, Math.floor(amount));
  if (gain === 0) return player;
  const patch = { [currency]: player[currency] + gain, updatedAt: now } as Partial<PlayerRow>;
  await repos.players.update(player.id, patch);
  return { ...player, ...patch };
}

export async function getWp8ProgressionState(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  now: number,
  executor?: DbExecutor,
): Promise<Wp8ProgressionState> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  const today = utcDateString(now);
  const [player, books, starRow, cards, divineRow, upgradeRows, bookCopyRow] = await Promise.all([
    repos.players.findById(playerId),
    repos.wp8.generalBook.listByPlayer(playerId),
    repos.wp8.generalStar.findByPlayerId(playerId),
    repos.wp8.shengjieCards.listByPlayer(playerId),
    repos.wp8.divineGeneral.findByPlayerId(playerId),
    repos.wp8.generalUpgrades.listByPlayer(playerId),
    repos.wp8.bookCopy.findByPlayerId(playerId),
  ]);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');

  const star = normalizeStar(starRow, today);
  const params = getGeneralStarParams(pack.tables);
  const bookViews = books.map((row) => {
    const origId = parseBookOrigId(row.bookId);
    return { row, origId };
  });
  const deployedSlots = bookViews
    .filter((item) => item.row.deployedSlot !== null && item.origId !== null)
    .map((item) => ({
      slot: item.row.deployedSlot as number,
      bookId: item.row.bookId,
      origId: item.origId as number,
    }))
    .sort((a, b) => a.slot - b.slot);

  const lottery = pack.tables.general_shengjie_lotterys[0] ?? {
    id: 0,
    free_times: 0,
    money_times: 0,
    gold_times: 0,
  };
  const lotteryCosts = [...pack.tables.general_shengjie_lottery_costs].sort(
    (a, b) => a.times - b.times,
  );
  const lotteryRow = await readShengjieLotteryRow(executor, playerId);
  const dailyCounts = await resolveShengjieDailyCounts(repos, playerId, today, lotteryRow);
  const freeCount = dailyCounts.free;
  const moneyCount = dailyCounts.money;
  const goldCount = dailyCounts.gold;
  const bagIds = listShengjieBagIds(pack.tables);
  const generalSeal = await repos.wp7.currencies.get(playerId, SHENGJIE_SEAL_CURRENCY);
  const costForNext = (nextTime: number) =>
    lotteryCosts.find((row) => row.times >= nextTime) ?? lotteryCosts[lotteryCosts.length - 1];
  const nextMoneyCost = costForNext(moneyCount + 1);
  const nextGoldCost = costForNext(goldCount + 1);

  const divine = normalizeDivine(divineRow, today);
  const divineSettings = getDivineGeneralSettings(pack.tables);
  if (!divineSettings) throw appError('INTERNAL_ERROR', '神将培养配置缺失');
  const skillPointsPerSoul = Math.max(1, divineSettings.skill_points_per_soul);
  const consume = getGeneralUpgradeExpConsume(pack.tables);
  const upgradeRecords: Wp8GeneralUpgradeRecord[] = upgradeRows.map((row) => {
    const next = getGeneralUpgradeNext(pack.tables, row.generalId, row.level);
    return {
      generalId: row.generalId,
      level: row.level,
      exp: row.exp,
      maxLevel: getGeneralUpgradeMaxLevel(pack.tables, row.generalId),
      nextLevel: next?.gen_lv ?? null,
      nextExp: next?.exp ?? null,
      nextCost: next?.param1 ?? null,
      bonuses: computeGeneralUpgradeBonuses(pack.tables, row.generalId, row.level),
    };
  });
  const copy = normalizeBookCopy(bookCopyRow, today);
  const copySettings = pack.tables.tech_book_copy_settings[0]!;

  return {
    schemaVersion: 1,
    dateKey: today,
    player: {
      level: player.level,
      copper: player.copper,
      gold: player.gold,
      spirit: player.spirit,
      stamina: player.stamina,
      combatPower: player.combatPower,
    },
    generalBook: {
      ownedCount: books.length,
      deployedCount: deployedSlots.length,
      deployedSlots,
    },
    generalStar: {
      level: star.starLevel,
      exp: star.starExp,
      dailyUsed: star.dailyUsed,
      dailyLimit: params.challenge_free_times + params.challenge_times,
      freeChallengeLimit: params.challenge_free_times,
      maxRound: params.max_round,
      selectedPoolId: star.selectedPoolId,
      pool: star.pool,
      activeChallenge: star.active,
      reviveFreeUsed: Math.min(params.revive_free_times, star.active?.usedRevives ?? 0),
      reviveFreeLimit: params.revive_free_times,
      reviveGoldCost: params.revive_gold_cost,
      breakthroughChancePct: generalStarBreakthroughChancePct(pack.tables, star.starLevel),
      lineupPoolIds: star.lineupPoolIds,
      deadPoolIds: star.deadPoolIds,
      currentRound: star.active?.round ?? Math.min(params.max_round, Math.max(1, star.starLevel + 1)),
    },
    shengjie: {
      cards: cards.map((row) => cardView(pack, row)),
      totalCards: cards.length,
      freeDrawsRemaining: Math.max(0, lottery.free_times - freeCount),
      moneyDrawsRemaining: Math.max(0, lottery.money_times - moneyCount),
      goldDrawsRemaining: Math.max(0, lottery.gold_times - goldCount),
      moneyCost: nextMoneyCost?.money_cost ?? 0,
      goldCost: nextGoldCost?.gold_cost ?? 0,
      resonances: computeShengjieResonanceStatus(pack.tables, cards.length),
      bagId: lotteryRow && lotteryRow.bagId > 0 ? lotteryRow.bagId : (bagIds[0] ?? 1),
      bags: bagIds,
      baodiTimes: lotteryRow?.baodiTimes ?? 0,
      baodiThreshold: SHENGJIE_BAODI_THRESHOLD,
      generalSeal,
    },
    divineGeneral: {
      level: divine.level,
      exp: divine.exp,
      skillPoints: divine.skillPoints,
      soul: divine.soul,
      ownedNodeIds: divine.ownedNodeIds,
      completedQuestIds: divine.completedQuestIds,
      trees: pack.tables.divine_general_star_starts.map((tree) => ({
        id: `divine_tree_${tree.id}`,
        origin: tree.origin,
        treeId: tree.treeid,
        startId: tree.start_id,
        maxId: tree.max_id,
        name: String(tree.name),
      })),
      nodes: pack.tables.divine_general_stars.map((node) => ({
        id: String(node.id),
        spec: node.spec,
        param: Math.max(0, Number(node.param ?? 0)),
        skillPointCost: Math.max(0, node.skill_point),
        powerValue: node.value,
      })),
      exchangeRate: {
        soulCost: 1,
        skillPointsPerSoul,
        copperCostPerSoul: Math.max(0, divineSettings.soul_copper_cost),
        dailySoulLimit: Math.max(0, divineSettings.soul_daily_limit),
        soulBoughtToday: divine.soulBoughtToday,
      },
      trainCost: {
        expPerTrain: divineSettings.train_exp_per_item,
        copperCost: divineSettings.train_copper_cost,
        maxLevel: divineSettings.train_max_level,
      },
      orangeSoulTiers: getOrangeSoulExchangeTiers(pack.tables),
      trials: [...(pack.tables.divine_trial_stages ?? [])]
        .filter((stage) => {
          const tree = pack.tables.divine_general_star_starts.find(
            (row) => row.id === stage.tree_id || row.treeid === stage.tree_id,
          );
          if (!tree) return false;
          return true;
        })
        .map((stage) => {
          const tree = pack.tables.divine_general_star_starts.find(
            (row) => row.id === stage.tree_id || row.treeid === stage.tree_id,
          )!;
          const questId = `divine_quest_${tree.id}`;
          return {
            questId,
            treeId: tree.id,
            name: String(tree.name ?? ''),
            minPlayerLevel: stage.min_player_level,
            enemyTemplateIds: stage.enemy_template_ids,
            enemyLevel: stage.enemy_level,
            enemyStar: stage.enemy_star,
            maxRounds: stage.max_rounds,
            dailyLimit: stage.daily_limit,
            attemptsUsed: divine.trialAttempts[questId] ?? 0,
            completed: divine.completedQuestIds.includes(questId),
            soulReward: stage.soul_reward,
            skillPointReward: stage.skill_point_reward,
          };
        })
        .sort((a, b) => a.treeId - b.treeId),
    },
    generalUpgrades: {
      records: upgradeRecords,
      configRows: pack.tables.general_upgrades.length,
      expConsume: { expPerItem: consume.expPerItem, copperCost: consume.copperCost },
    },
    bookCopy: {
      scrolls: copy.scrolls,
      freeUsed: copy.freeUsed,
      freeLimit: copySettings.free_copy_times,
      freeCooldownMs: copySettings.free_copy_time * 1000,
      nextFreeAt:
        copy.lastFreeAt === null
          ? null
          : copy.lastFreeAt + copySettings.free_copy_time * 1000,
      goldCost: copySettings.gold_copy_cost,
      queue: copy.queue,
    },
  };
}

export async function getWp8GeneralBook(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
): Promise<Wp8GeneralBookResponse> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  const ownedRows = await repos.wp8.generalBook.listByPlayer(playerId);
  const byBookId = new Map(ownedRows.map((row) => [row.bookId, row]));
  const items = pack.tables.general_book_templates
    .map((template) => {
      const bookId = wp8BookId(template.id);
      const row = byBookId.get(bookId);
      const guard = getGeneralBookGuard(pack.tables, template.id);
      return {
        id: bookId,
        origId: template.id,
        paramType: template.param_type1,
        bonusValue: template.param1,
        enemyId: template.enemyid,
        unlockLevel: template.level,
        generalLimit: template.gennum,
        bonusLabel: resolveGeneralBookBonusLabel(template),
        owned: Boolean(row),
        deployedSlot: row?.deployedSlot ?? null,
        ...(guard
          ? {
              guard: {
                enemyTemplateIds: guard.enemy_template_ids,
                enemyLevel: guard.enemy_level,
                enemyStar: guard.enemy_star,
                maxRounds: guard.max_rounds,
              },
            }
          : {}),
      };
    })
    .sort((a, b) => a.origId - b.origId);
  return {
    summary: {
      total: items.length,
      owned: items.filter((item) => item.owned).length,
      deployed: items.filter((item) => item.deployedSlot !== null).length,
    },
    items,
  };
}

export async function acquireGeneralBook(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  bookIdInput: string,
  now: number,
  seeds: readonly number[] = [1],
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  const player = await lockPlayer(repos, playerId);
  const origId = parseBookOrigId(bookIdInput);
  if (origId === null) throw appError('VALIDATION_ERROR', `非法神将录 ID：${bookIdInput}`);
  const template = pack.tables.general_book_templates.find((row) => row.id === origId);
  if (!template) throw appError('NOT_FOUND', `神将录条目不存在：${bookIdInput}`);
  const bookId = wp8BookId(origId);
  const existing = await repos.wp8.generalBook.findByPlayerBook(playerId, bookId);
  if (existing) throw appError('CONFLICT', '该神将录条目已收录');
  if (player.level < template.level) {
    throw appError('PREREQUISITE_NOT_MET', `需要主角 Lv.${template.level} 解锁`, {
      requiredLevel: template.level,
      currentLevel: player.level,
    });
  }
  // Ch.20：收录必须真实通过守卫战（配置驱动敌阵 + 服务端种子确定性战斗）。
  const guard = getGeneralBookGuard(pack.tables, template.id);
  if (!guard) throw appError('INTERNAL_ERROR', `神将录守卫配置缺失：${template.id}`);
  const missing = guard.enemy_template_ids.filter((heroId) => !loadedTables.heroesById.has(heroId));
  if (guard.enemy_template_ids.length === 0 || guard.enemy_level < 1 || missing.length > 0) {
    throw appError('INTERNAL_ERROR', '神将录守卫配置无效', { missing });
  }
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const ctx = await loadPlayerBattleContext(repos, loadedTables, playerId, techSpirit, {
    fairyId: player.fairyId ?? null,
  });
  if (ctx.units.length === 0) throw appError('FORMATION_INVALID', '请先布阵再挑战神将录守卫');
  const battleSeed = (seeds[0] ?? 1) >>> 0;
  const enemies: StageEnemy[] = guard.enemy_template_ids.slice(0, 5).map((heroId, index) => ({
    heroId,
    level: Math.max(1, guard.enemy_level),
    slot: index,
    star: Math.max(1, guard.enemy_star),
  }));
  const enemyUnits = buildEnemyUnits(enemies, loadedTables);
  const report = simulateBattle({
    mode: 'PVE',
    seed: battleSeed,
    maxRounds: Math.max(1, guard.max_rounds),
    units: [...ctx.units, ...enemyUnits],
    ...(ctx.spiritBeast ? { spiritBeasts: { PLAYER: ctx.spiritBeast } } : {}),
  });
  const won = report.summary.winnerSide === 'PLAYER';
  if (!won) {
    return {
      bookId,
      origId,
      acquired: false,
      won: false,
      rounds: report.summary.roundsPlayed,
      battleReport: report,
      seed: battleSeed,
      bonusLabel: resolveGeneralBookBonusLabel(template),
    };
  }
  await repos.wp8.generalBook.insert({
    playerId,
    bookId,
    deployedSlot: null,
    acquiredAt: now,
    updatedAt: now,
  });
  await settlePlayerState(repos, loadedTables, playerId, now);
  // ref: 原版 general_templates id=22 明月 / general_group_bonus id=3 明月联军；activity_quest_templates id=12 tips='神将录-明月联军'
  if (origId === 22) {
    await recordActivityQuestEvent(repos, loadedTables, playerId, { specialEvent: 'mingyue_army_clear', now });
  }
  return {
    bookId,
    origId,
    acquired: true,
    won: true,
    rounds: report.summary.roundsPlayed,
    battleReport: report,
    seed: battleSeed,
    bonusLabel: resolveGeneralBookBonusLabel(template),
  };
}

export async function deployGeneralBook(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  bookIdInput: string,
  slotInput: number | null,
  now: number,
): Promise<Record<string, unknown>> {
  await lockPlayer(repos, playerId);
  const origId = parseBookOrigId(bookIdInput);
  if (origId === null) throw appError('VALIDATION_ERROR', `非法神将录 ID：${bookIdInput}`);
  const bookId = wp8BookId(origId);
  const existing = await repos.wp8.generalBook.findByPlayerBook(playerId, bookId);
  if (!existing) throw appError('PREREQUISITE_NOT_MET', '请先收录该神将录条目');
  if (slotInput !== null && (slotInput < 0 || slotInput > 8)) {
    throw appError('VALIDATION_ERROR', '上阵槽位必须在 0..8');
  }
  const updated = await repos.wp8.generalBook.deploy(playerId, bookId, slotInput, now);
  return { bookId, origId, deployedSlot: updated?.deployedSlot ?? null };
}

export async function getWp8GeneralUpgradePage(
  loadedTables: LoadedTables,
  options: { page: number; pageSize: number; generalId: string | null },
): Promise<Wp8GeneralUpgradePageResponse> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  const pageSize = Math.max(1, Math.min(50, Math.floor(options.pageSize)));
  const page = Math.max(1, Math.floor(options.page));
  const filtered = options.generalId
    ? (() => {
        const parsed = parseWp8GeneralId(options.generalId);
        return parsed === null
          ? []
          : pack.tables.general_upgrades.filter((row) => row.gen_id === parsed);
      })()
    : [...pack.tables.general_upgrades].sort((a, b) => a.id - b.id);
  const total = filtered.length;
  const start = (page - 1) * pageSize;
  return {
    total,
    page,
    pageSize,
    generalId: options.generalId,
    rows: filtered.slice(start, start + pageSize).map((row) => ({
      id: row.id,
      generalId: wp8GeneralId(row.gen_id),
      level: row.gen_lv,
      exp: row.exp,
      singleType: row.single_type,
      singleParam: row.single_param,
      totalType: row.total_type,
      totalParam: row.total_param,
      treasureType: row.treasure_type,
      cost: row.param1,
    })),
  };
}

async function resolveTargetCard(
  repos: Repositories,
  playerId: string,
  input: { cardId?: string; templateId?: string },
): Promise<PlayerShengjieCardRow> {
  if (input.cardId) {
    const card = await repos.wp8.shengjieCards.findById(playerId, input.cardId);
    if (!card) throw appError('NOT_FOUND', '卡牌不存在或不属于当前玩家');
    return card;
  }
  if (input.templateId) {
    const cards = await repos.wp8.shengjieCards.listByTemplate(playerId, input.templateId);
    if (!cards[0]) throw appError('NOT_FOUND', '未持有该模板卡牌');
    return cards[0];
  }
  throw appError('VALIDATION_ERROR', '缺少 cardId 或 templateId');
}

export async function drawShengjieCard(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  now: number,
  seed: number,
  mode: 'free' | 'money' | 'gold',
  bagIdInput?: number,
  executor?: DbExecutor,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  let player = await lockPlayer(repos, playerId);
  const today = utcDateString(now);
  const lottery = pack.tables.general_shengjie_lotterys[0];
  if (!lottery) throw appError('INTERNAL_ERROR', '升阶抽卡配置缺失');
  const validBagIds = listShengjieBagIds(pack.tables);
  if (bagIdInput !== undefined && !validBagIds.includes(bagIdInput)) {
    throw appError('VALIDATION_ERROR', `非法圣阶卡包 bagId：${bagIdInput}`, {
      validBagIds,
    });
  }
  const previousLottery = await readShengjieLotteryRow(executor, playerId);
  const dailyCounts = await resolveShengjieDailyCounts(repos, playerId, today, previousLottery);
  const usedToday = dailyCounts[mode];
  const limit =
    mode === 'free' ? lottery.free_times : mode === 'money' ? lottery.money_times : lottery.gold_times;
  if (usedToday >= limit) throw appError('CONFLICT', '今日该类型升阶抽卡次数已用完');

  const costRow =
    [...pack.tables.general_shengjie_lottery_costs]
      .sort((a, b) => a.times - b.times)
      .find((row) => row.times >= usedToday + 1) ??
    [...pack.tables.general_shengjie_lottery_costs].sort((a, b) => a.times - b.times).at(-1);
  let currency: Wp8CurrencyKey | 'none' = 'none';
  let cost = 0;
  if (mode === 'money') {
    if (!costRow) throw appError('INTERNAL_ERROR', '升阶抽卡铜钱消耗配置缺失');
    currency = 'copper';
    cost = costRow.money_cost;
  } else if (mode === 'gold') {
    if (!costRow) throw appError('INTERNAL_ERROR', '升阶抽卡元宝消耗配置缺失');
    currency = 'gold';
    cost = costRow.gold_cost;
  }
  player = await chargeCurrency(repos, player, currency, cost, now, {
    productKind: 'wp8_shengjie_draw',
    productRefId: `${today}:bag${bagIdInput ?? 0}:${usedToday + 1}`,
  });

  // 保底计数跨 UTC 日累计（原版保底不清零，仅 free/money/gold 日次数按日切重置）。
  const priorBaodi = previousLottery?.baodiTimes ?? 0;
  const isBaodi = priorBaodi + 1 >= SHENGJIE_BAODI_THRESHOLD;
  const outcome = isBaodi
    ? resolveShengjieBaodiDraw(pack.tables, bagIdInput, seed >>> 0)
    : bagIdInput !== undefined
      ? resolveShengjieBagDraw(pack.tables, bagIdInput, seed >>> 0)
      : resolveShengjieDraw(pack.tables, seed >>> 0);
  if (!outcome) throw appError('INTERNAL_ERROR', '升阶卡池配置为空');
  const inserted = await repos.wp8.shengjieCards.insert({
    id: randomUUID(),
    playerId,
    templateId: outcome.templateId,
    upgradeId: outcome.template.upgrade_start_id,
    source: mode,
    acquiredDateKey: today,
    createdAt: now,
    updatedAt: now,
  });
  const isHighTier =
    outcome.rank === SHENGJIE_HIGH_RANK || outcome.template.card_rank === SHENGJIE_HIGH_RANK;
  const nextBaodi = isHighTier ? 0 : priorBaodi + 1;
  const freeAfter = dailyCounts.free + (mode === 'free' ? 1 : 0);
  const moneyAfter = dailyCounts.money + (mode === 'money' ? 1 : 0);
  const goldAfter = dailyCounts.gold + (mode === 'gold' ? 1 : 0);
  await writeShengjieLotteryRow(
    executor,
    {
      playerId,
      bagId: bagIdInput ?? (previousLottery?.bagId ?? 0),
      freeTimes: freeAfter,
      moneyTimes: moneyAfter,
      goldTimes: goldAfter,
      baodiTimes: nextBaodi,
      dateKey: today,
    },
    now,
  );
  await settlePlayerState(repos, loadedTables, playerId, now);
  return {
    card: cardView(pack, inserted),
    rank: outcome.rank,
    bagId: outcome.bagId,
    cost: { currency, amount: cost },
    usedToday: usedToday + 1,
    dailyLimit: limit,
    isBaodi,
    baodiTimes: nextBaodi,
  };
}

function resolveShengjieTargetTemplate(
  pack: Awaited<ReturnType<typeof loadWp8ProgressionPack>>,
  input: { templateId?: string; originId?: number },
): NonNullable<ReturnType<typeof findShengjieTemplateById>> {
  if (input.templateId !== undefined) {
    const byId = findShengjieTemplateById(pack.tables, input.templateId);
    if (!byId) throw appError('NOT_FOUND', `圣阶模板不存在：${input.templateId}`);
    if (input.originId !== undefined && byId.origin_id !== input.originId) {
      throw appError('VALIDATION_ERROR', 'templateId 与 originId 不匹配');
    }
    return byId;
  }
  if (input.originId !== undefined) {
    const candidates = pack.tables.general_shengjie_templates
      .filter((row) => row.origin_id === input.originId)
      .sort((a, b) => a.upgrade_start_id - b.upgrade_start_id);
    const found = candidates[0];
    if (found) return found;
    throw appError('NOT_FOUND', `未找到 origin_id=${input.originId} 对应的圣阶模板`);
  }
  throw appError('VALIDATION_ERROR', '缺少 templateId 或 originId');
}

export async function disassembleShengjieCard(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  input: { cardId?: string; templateId?: string; originId?: number; count?: number },
  now: number,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  await lockPlayer(repos, playerId);
  let template: NonNullable<ReturnType<typeof findShengjieTemplateById>>;
  let firstCard: PlayerShengjieCardRow | null = null;
  const count = input.count ?? 1;
  if (!Number.isInteger(count) || count < 1) {
    throw appError('VALIDATION_ERROR', '分解数量须为正整数', { count });
  }
  if (input.cardId !== undefined) {
    firstCard = await repos.wp8.shengjieCards.findById(playerId, input.cardId);
    if (!firstCard) throw appError('NOT_FOUND', '卡牌不存在或不属于当前玩家');
    const found = findShengjieTemplateById(pack.tables, firstCard.templateId);
    if (!found) throw appError('INTERNAL_ERROR', '卡牌模板不存在');
    if (input.templateId !== undefined || input.originId !== undefined) {
      const requested = resolveShengjieTargetTemplate(pack, input);
      if (requested.upgrade_start_id !== found.upgrade_start_id) {
        throw appError('VALIDATION_ERROR', 'cardId 与指定模板或 originId 不匹配');
      }
    }
    if (firstCard.upgradeId > found.upgrade_start_id) {
      throw appError('CONFLICT', '已升阶的主卡不可分解为将印', {
        cardId: firstCard.id,
        upgradeId: firstCard.upgradeId,
        baseUpgradeId: found.upgrade_start_id,
      });
    }
    template = found;
  } else {
    template = resolveShengjieTargetTemplate(pack, input);
  }
  const canonicalTemplateId = wp8ShengjieTemplateId(template.upgrade_start_id);
  const owned = await repos.wp8.shengjieCards.listByTemplate(playerId, canonicalTemplateId);
  // 仅允许分解未升阶的基础白卡，并按 createdAt DESC 优先拆最新获得的多余副本，保护最早的主卡。
  const disassemblable = owned
    .filter((row) => row.upgradeId === template.upgrade_start_id)
    .sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
  const ordered = firstCard
    ? [firstCard, ...disassemblable.filter((row) => row.id !== firstCard!.id)]
    : disassemblable;
  if (ordered.length < count) {
    throw appError('PREREQUISITE_NOT_MET', `可分解的未升阶同名圣阶卡不足（需要 ${count} 张，可分解 ${ordered.length} 张）`, {
      required: count,
      available: ordered.length,
    });
  }
  const selected = ordered.slice(0, count);
  const set = pack.tables.general_shengjie_sets.find((row) => row.rank === template.card_rank);
  const perCard = Math.max(0, set?.disassemble_num ?? 0);
  const sealGained = perCard * count;
  for (const row of selected) {
    await repos.wp8.shengjieCards.remove(playerId, row.id);
  }
  const generalSeal = await repos.wp7.currencies.add(
    playerId,
    SHENGJIE_SEAL_CURRENCY,
    sealGained,
    now,
  );
  await settlePlayerState(repos, loadedTables, playerId, now);
  return {
    disassembledCount: count,
    sealGained,
    generalSeal,
    cardIds: selected.map((row) => row.id),
    cardRank: template.card_rank,
  };
}

export async function buyShengjieCard(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  input: { templateId?: string; originId?: number },
  now: number,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  await lockPlayer(repos, playerId);
  const template = resolveShengjieTargetTemplate(pack, input);
  const canonicalTemplateId = wp8ShengjieTemplateId(template.upgrade_start_id);
  const set = pack.tables.general_shengjie_sets.find((row) => row.rank === template.card_rank);
  if (!set) throw appError('INTERNAL_ERROR', `圣阶品阶 ${template.card_rank} 配置缺失`);
  const sealCost = Math.max(0, set.buy_num);
  if (sealCost > 0) {
    const spent = await repos.wp7.currencies.trySpend(
      playerId,
      SHENGJIE_SEAL_CURRENCY,
      sealCost,
      now,
    );
    if (!spent) {
      const available = await repos.wp7.currencies.get(playerId, SHENGJIE_SEAL_CURRENCY);
      throw appError('INSUFFICIENT_RESOURCES', `圣阶碎片不足（需要 ${sealCost}，当前 ${available}）`, {
        required: sealCost,
        available,
      });
    }
  }
  const today = utcDateString(now);
  const inserted = await repos.wp8.shengjieCards.insert({
    id: randomUUID(),
    playerId,
    templateId: canonicalTemplateId,
    upgradeId: template.upgrade_start_id,
    source: 'buy',
    acquiredDateKey: today,
    createdAt: now,
    updatedAt: now,
  });
  const generalSeal = await repos.wp7.currencies.get(playerId, SHENGJIE_SEAL_CURRENCY);
  await settlePlayerState(repos, loadedTables, playerId, now);
  return {
    card: cardView(pack, inserted),
    templateId: canonicalTemplateId,
    sealCost,
    generalSeal,
    kind: 'buy',
  };
}

export async function upgradeShengjieCard(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  input: { cardId?: string; templateId?: string },
  now: number,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  await lockPlayer(repos, playerId);
  const target = await resolveTargetCard(repos, playerId, input);
  const step = getShengjieUpgradeStep(pack.tables, target.templateId, target.upgradeId);
  if (!step.next) throw appError('CONFLICT', '该卡牌已升满');
  const duplicates = (await repos.wp8.shengjieCards.listByTemplate(playerId, target.templateId)).filter(
    (row) => row.id !== target.id,
  );
  if (duplicates.length < step.copyCost) {
    throw appError('PREREQUISITE_NOT_MET', `需要 ${step.copyCost} 张同名卡作为升阶材料`, {
      required: step.copyCost,
      available: duplicates.length,
    });
  }
  const consumed = duplicates.slice(0, step.copyCost);
  for (const row of consumed) await repos.wp8.shengjieCards.remove(playerId, row.id);
  await repos.wp8.shengjieCards.updateUpgradeId(playerId, target.id, step.next.upgrade_id, now);
  await settlePlayerState(repos, loadedTables, playerId, now);
  const updated = { ...target, upgradeId: step.next.upgrade_id };
  return {
    card: cardView(pack, updated),
    consumedCardIds: consumed.map((row) => row.id),
    copyCost: step.copyCost,
  };
}

export async function resolveShengjieCard(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  cardId: string,
  stepsInput: number,
  now: number,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  await lockPlayer(repos, playerId);
  const target = await repos.wp8.shengjieCards.findById(playerId, cardId);
  if (!target) throw appError('NOT_FOUND', '卡牌不存在或不属于当前玩家');
  const available = (await repos.wp8.shengjieCards.listByTemplate(playerId, target.templateId)).filter(
    (row) => row.id !== target.id,
  );
  let cursor = target.upgradeId;
  let applied = 0;
  const consumed: PlayerShengjieCardRow[] = [];
  const maxSteps = Math.max(1, Math.min(50, Math.floor(stepsInput)));
  for (let stepIndex = 0; stepIndex < maxSteps; stepIndex += 1) {
    const step = getShengjieUpgradeStep(pack.tables, target.templateId, cursor);
    if (!step.next) break;
    const remaining = available.length - consumed.length;
    if (remaining < step.copyCost) break;
    consumed.push(...available.slice(consumed.length, consumed.length + step.copyCost));
    cursor = step.next.upgrade_id;
    applied += 1;
  }
  if (applied === 0) {
    const first = getShengjieUpgradeStep(pack.tables, target.templateId, target.upgradeId);
    if (!first.next) throw appError('CONFLICT', '该卡牌已升满');
    throw appError('PREREQUISITE_NOT_MET', `同名卡不足，需要 ${first.copyCost} 张`);
  }
  for (const row of consumed) await repos.wp8.shengjieCards.remove(playerId, row.id);
  await repos.wp8.shengjieCards.updateUpgradeId(playerId, target.id, cursor, now);
  await settlePlayerState(repos, loadedTables, playerId, now);
  return {
    card: cardView(pack, { ...target, upgradeId: cursor }),
    stepsApplied: applied,
    consumedCardIds: consumed.map((row) => row.id),
  };
}

export async function exchangeShengjieCard(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  cardId: string,
  now: number,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  let player = await lockPlayer(repos, playerId);
  const card = await repos.wp8.shengjieCards.findById(playerId, cardId);
  if (!card) throw appError('NOT_FOUND', '卡牌不存在或不属于当前玩家');
  const template = findShengjieTemplateById(pack.tables, card.templateId);
  if (!template) throw appError('INTERNAL_ERROR', '卡牌模板不存在');
  const set = pack.tables.general_shengjie_sets.find((row) => row.rank === template.card_rank);
  const rewardSpirit = Math.max(0, set?.disassemble_num ?? 0);
  await repos.wp8.shengjieCards.remove(playerId, cardId);
  player = await addCurrency(repos, player, 'spirit', rewardSpirit, now);
  await settlePlayerState(repos, loadedTables, playerId, now);
  return {
    cardId,
    cardRank: template.card_rank,
    reward: { currency: 'spirit', amount: rewardSpirit },
    remainingCards: (await repos.wp8.shengjieCards.listByPlayer(playerId)).length,
  };
}

function chooseEnemyTemplates(
  loadedTables: LoadedTables,
  pack: Awaited<ReturnType<typeof loadWp8ProgressionPack>>,
  count: number,
  seed: number,
): string[] {
  const classes = [...pack.tables.general_star_classs].sort((a, b) => a.id - b.id);
  const heroes = loadedTables.heroes;
  if (classes.length === 0 || heroes.length === 0) return [];
  const rng = createSeededRng(seed >>> 0);
  const picked: string[] = [];
  const used = new Set<string>();
  for (let index = 0; index < count; index += 1) {
    const classRow = classes[Math.floor(rng.next() * classes.length) % classes.length]!;
    let hero =
      heroes[(classRow.idgeneral_template + Math.floor(rng.next() * heroes.length)) % heroes.length]!;
    let guard = 0;
    while (used.has(hero.id) && guard < heroes.length) {
      hero = heroes[(heroes.indexOf(hero) + 1) % heroes.length]!;
      guard += 1;
    }
    used.add(hero.id);
    picked.push(hero.id);
  }
  return picked;
}

async function simulateGeneralStarBattle(
  repos: Repositories,
  loadedTables: LoadedTables,
  pack: Awaited<ReturnType<typeof loadWp8ProgressionPack>>,
  player: PlayerRow,
  playerId: string,
  star: StarState,
  enemyTemplateIds: readonly string[],
  battleSeed: number,
): Promise<BattleReport> {
  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const ctx = await loadPlayerBattleContext(repos, loadedTables, playerId, techSpirit, {
    fairyId: player.fairyId ?? null,
  });
  const baseUnits: BattleUnitSnapshot[] = [...ctx.units];
  // 多将上阵：lineupPoolIds 非空时注入全部存活候选（跳过阵亡将）；否则回退旧 selectedPoolId 单将逻辑。
  const isMultiLineup = star.lineupPoolIds.length > 0;
  const deadSet = new Set(star.deadPoolIds);
  const lineupIds = isMultiLineup
    ? star.lineupPoolIds
    : star.selectedPoolId
      ? [star.selectedPoolId]
      : [];
  const selectedToDeploy: Array<{ entry: (typeof star.pool)[number]; hero: NonNullable<ReturnType<typeof loadedTables.heroesById.get>> }> = [];
  const deployed = new Set<string>();
  for (const poolEntryId of lineupIds) {
    if (isMultiLineup && deadSet.has(poolEntryId)) continue;
    if (deployed.has(poolEntryId)) continue;
    deployed.add(poolEntryId);
    const selected = star.pool.find((entry) => entry.id === poolEntryId);
    if (!selected) continue;
    const hero = loadedTables.heroesById.get(selected.templateId);
    if (hero) selectedToDeploy.push({ entry: selected, hero });
  }
  // 九宫格共 9 槽（0..8）：若主阵型 + 选将总数超过 9，优先保留全部选中的将星，从主阵型末尾腾出非首槽位。
  const maxBaseCount = Math.max(0, 9 - selectedToDeploy.length);
  const units: BattleUnitSnapshot[] = baseUnits.slice(0, maxBaseCount);
  for (const { entry: selected, hero } of selectedToDeploy) {
    const occupied = new Set(units.map((unit) => unit.slot));
    let slot = 0;
    while (slot < 9 && occupied.has(slot)) slot += 1;
    if (slot < 9) {
      units.push(
        createBattleUnitSnapshot({
          id: `wp8_selected_${selected.id}`,
          side: 'PLAYER',
          slot,
          hero,
          stats: computeHeroStats({
            hero,
            level: Math.max(1, player.level),
            star: 1,
          }),
          tables: loadedTables,
          name: selected.name,
          formationTemplateId: ctx.formationTemplateId,
        }),
      );
    }
  }
  if (units.length === 0) throw appError('FORMATION_INVALID', '请先布阵再发起将星挑战');

  const enemies: StageEnemy[] = enemyTemplateIds.slice(0, 5).map((heroId, index) => ({
    heroId,
    level: Math.max(1, player.level + (star.dailyUsed >= 2 ? 1 : 0)),
    slot: index,
    star: 1,
  }));
  const enemyUnits = buildEnemyUnits(enemies, loadedTables);
  return simulateBattle({
    mode: 'PVE',
    seed: battleSeed >>> 0,
    maxRounds: Math.max(1, getGeneralStarParams(pack.tables).max_round),
    units: [...units, ...enemyUnits],
    ...(ctx.spiritBeast ? { spiritBeasts: { PLAYER: ctx.spiritBeast } } : {}),
  });
}

export async function refreshGeneralStarPool(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  now: number,
  seed: number,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  let player = await lockPlayer(repos, playerId);
  const today = utcDateString(now);
  const star = normalizeStar(await repos.wp8.generalStar.findByPlayerId(playerId), today);
  if (star.active && !star.active.won) {
    throw appError('CONFLICT', '存在未结算的将星挑战，请先复活完成后再刷新将星池', {
      challengeId: star.active.id,
    });
  }
  const quote = calcGeneralStarRefreshCost(pack.tables, star.refreshUsed);
  player = await chargeCurrency(repos, player, quote.currency, quote.amount, now, {
    productKind: 'wp8_general_star_refresh',
    productRefId: `${today}:${star.refreshUsed + 1}`,
  });
  star.pool = buildGeneralStarPoolEntries(pack.tables, loadedTables.heroes, seed >>> 0);
  if (!star.pool.some((entry) => entry.id === star.selectedPoolId)) star.selectedPoolId = null;
  const refreshedIds = new Set(star.pool.map((entry) => entry.id));
  star.lineupPoolIds = star.lineupPoolIds.filter((id) => refreshedIds.has(id));
  star.deadPoolIds = star.deadPoolIds.filter((id) => refreshedIds.has(id));
  star.refreshUsed += 1;
  star.dailyDateKey = today;
  await saveStar(repos, playerId, star, now);
  return { pool: star.pool, cost: quote, refreshUsed: star.refreshUsed };
}

export async function selectGeneralStarGeneral(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  poolIdOrInput: string | { poolId?: string; poolIds?: string[] },
  now: number,
): Promise<Record<string, unknown>> {
  await lockPlayer(repos, playerId);
  const today = utcDateString(now);
  const star = normalizeStar(await repos.wp8.generalStar.findByPlayerId(playerId), today);
  if (star.pool.length === 0) throw appError('PREREQUISITE_NOT_MET', '请先刷新将星池');
  const requestedIds = typeof poolIdOrInput === 'string'
    ? [poolIdOrInput]
    : (poolIdOrInput.poolIds && poolIdOrInput.poolIds.length > 0
        ? poolIdOrInput.poolIds
        : poolIdOrInput.poolId
          ? [poolIdOrInput.poolId]
          : []);
  const uniqueIds = Array.from(new Set(requestedIds));
  if (uniqueIds.length === 0 || uniqueIds.length > 5) {
    throw appError('VALIDATION_ERROR', '将星上阵数量须为 1~5 名');
  }
  for (const id of uniqueIds) {
    if (!star.pool.some((item) => item.id === id)) {
      throw appError('NOT_FOUND', `将星池不存在该候选：${id}`);
    }
    if (star.deadPoolIds.includes(id)) {
      throw appError('CONFLICT', `候选将 ${id} 已阵亡，请先复活后再上阵`, { poolId: id });
    }
  }
  star.lineupPoolIds = uniqueIds;
  const preferred =
    typeof poolIdOrInput !== 'string' && poolIdOrInput.poolId && uniqueIds.includes(poolIdOrInput.poolId)
      ? poolIdOrInput.poolId
      : uniqueIds[0]!;
  star.selectedPoolId = preferred;
  star.dailyDateKey = today;
  await saveStar(repos, playerId, star, now);
  const selected = star.pool.find((item) => item.id === star.selectedPoolId)!;
  return { selected, lineupPoolIds: star.lineupPoolIds };
}

export async function challengeGeneralStar(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  now: number,
  seeds: readonly number[],
  poolId?: string,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  let player = await lockPlayer(repos, playerId);
  const today = utcDateString(now);
  const star = normalizeStar(await repos.wp8.generalStar.findByPlayerId(playerId), today);
  const params = getGeneralStarParams(pack.tables);
  const dailyLimit = params.challenge_free_times + params.challenge_times;
  if (star.active && !star.active.won) {
    throw appError('CONFLICT', '存在未结算的将星挑战，请先复活继续', {
      challengeId: star.active.id,
    });
  }
  if (star.dailyUsed >= dailyLimit) {
    throw appError('CONFLICT', '今日将星挑战次数已用完', {
      used: star.dailyUsed,
      limit: dailyLimit,
    });
  }
  const quote = calcGeneralStarChallengeCost(pack.tables, star.dailyUsed);
  player = await chargeCurrency(repos, player, quote.currency, quote.amount, now, {
    productKind: 'wp8_general_star_challenge',
    productRefId: `${today}:${star.dailyUsed + 1}`,
  });

  if (star.pool.length === 0) {
    star.pool = buildGeneralStarPoolEntries(pack.tables, loadedTables.heroes, seeds[0] ?? 1);
  }
  if (poolId) {
    if (!star.pool.some((entry) => entry.id === poolId)) {
      throw appError('NOT_FOUND', `将星池不存在该候选：${poolId}`);
    }
    star.selectedPoolId = poolId;
  }
  if (!star.selectedPoolId || !star.pool.some((entry) => entry.id === star.selectedPoolId)) {
    star.selectedPoolId = star.pool[0]?.id ?? null;
  }

  const round = Math.min(params.max_round, Math.max(1, star.starLevel + 1));
  const enemyCount = generalStarEnemyCount(pack.tables, round);
  const enemyTemplateIds = chooseEnemyTemplates(loadedTables, pack, enemyCount, seeds[0] ?? 1);
  const battleSeed = seeds[1] ?? 1;
  const report = await simulateGeneralStarBattle(
    repos,
    loadedTables,
    pack,
    player,
    playerId,
    star,
    enemyTemplateIds,
    battleSeed,
  );
  const won = report.summary.winnerSide === 'PLAYER';
  const rounds = report.summary.roundsPlayed;
  let expGained = 0;
  let breakthrough: Array<{ consumedExp: number; chancePct: number; success: boolean }> = [];

  if (won) {
    expGained = generalStarExpReward(pack.tables, enemyCount);
    const applied = applyGeneralStarExp(
      pack.tables,
      star.starLevel,
      star.starExp,
      expGained,
      seeds.slice(2),
    );
    star.starLevel = applied.level;
    star.starExp = applied.exp;
    breakthrough = applied.attempts;
    star.active = null;
    star.deadPoolIds = [];
  } else {
    const deployedIds = star.lineupPoolIds.length > 0
      ? star.lineupPoolIds.filter((id) => !star.deadPoolIds.includes(id))
      : star.selectedPoolId
        ? [star.selectedPoolId]
        : [];
    const defeatedSelectedIds = report.finalUnits
      .filter((unit) => unit.id.startsWith('wp8_selected_') && !unit.alive)
      .map((unit) => unit.id.slice('wp8_selected_'.length));
    const newlyDead = defeatedSelectedIds.length > 0 ? defeatedSelectedIds : deployedIds;
    star.deadPoolIds = Array.from(new Set([...star.deadPoolIds, ...newlyDead]));
    star.active = {
      id: randomUUID(),
      enemyTemplateIds,
      seed: battleSeed,
      round,
      usedRevives: 0,
      won: false,
      rounds,
      createdAt: now,
      ...(star.deadPoolIds.length > 0 ? { deadPoolIds: star.deadPoolIds } : {}),
    };
  }
  star.dailyUsed += 1;
  star.dailyDateKey = today;
  await saveStar(repos, playerId, star, now);
  await settlePlayerState(repos, loadedTables, playerId, now);
  return {
    won,
    rounds,
    expGained,
    breakthrough,
    battleReport: report,
    cost: quote,
    dailyUsed: star.dailyUsed,
    dailyLimit,
    activeChallenge: star.active,
  };
}

export async function reviveGeneralStarChallenge(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  now: number,
  seeds: readonly number[],
  challengeIdOrInput?: string | { challengeId?: string; heroId?: string; poolId?: string },
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  let player = await lockPlayer(repos, playerId);
  const today = utcDateString(now);
  const star = normalizeStar(await repos.wp8.generalStar.findByPlayerId(playerId), today);
  const input = typeof challengeIdOrInput === 'string' || challengeIdOrInput === undefined
    ? { challengeId: typeof challengeIdOrInput === 'string' ? challengeIdOrInput : undefined }
    : challengeIdOrInput;
  if (!star.active || star.active.won) {
    throw appError('CONFLICT', '当前没有可复活的将星挑战');
  }
  if (input.challengeId && star.active.id !== input.challengeId) {
    throw appError('CONFLICT', '挑战编号不匹配');
  }
  const targeted = Boolean(input.heroId || input.poolId);
  let targetPoolId: string | null = null;
  if (targeted) {
    const byPoolId = input.poolId
      ? star.pool.find((item) => item.id === input.poolId) ?? null
      : null;
    if (input.poolId && !byPoolId) {
      throw appError('NOT_FOUND', `将星池不存在该复活候选：${input.poolId}`);
    }
    const byHeroId = input.heroId
      ? star.pool.find(
          (item) =>
            item.id === input.heroId ||
            item.templateId === input.heroId ||
            String(item.sourceTemplateId) === input.heroId,
        ) ?? null
      : null;
    if (input.heroId && !byHeroId) {
      throw appError('NOT_FOUND', `将星池不存在该复活候选：${input.heroId}`);
    }
    if (byPoolId && byHeroId && byPoolId.id !== byHeroId.id) {
      throw appError('VALIDATION_ERROR', 'poolId 与 heroId 指向不同的将星候选', {
        poolId: input.poolId,
        heroId: input.heroId,
      });
    }
    const entry = byPoolId ?? byHeroId!;
    if (!star.deadPoolIds.includes(entry.id)) {
      throw appError('CONFLICT', '该将星候选当前未阵亡，无需复活', {
        poolId: entry.id,
        deadPoolIds: star.deadPoolIds,
      });
    }
    targetPoolId = entry.id;
  }
  const params = getGeneralStarParams(pack.tables);
  const freeRemaining = Math.max(0, params.revive_free_times - star.active.usedRevives);
  const free = freeRemaining > 0;
  const cost = free ? 0 : params.revive_gold_cost;
  if (!free) {
    player = await chargeCurrency(repos, player, 'gold', cost, now, {
      productKind: 'wp8_general_star_revive',
      productRefId: `${star.active.id}:${star.active.usedRevives + 1}`,
    });
  }

  // 指定目标时仅复活目标将；无定向复活（主按钮复活继续）时复活全部阵亡选将参与再战，再战若阵亡由战报重新记录。
  const nextDeadIds = targetPoolId
    ? star.deadPoolIds.filter((id) => id !== targetPoolId)
    : [];
  const battleStar: StarState = targetPoolId
    ? {
        ...star,
        selectedPoolId: targetPoolId,
        lineupPoolIds: Array.from(
          new Set([
            ...(star.lineupPoolIds.length > 0
              ? star.lineupPoolIds
              : star.selectedPoolId
                ? [star.selectedPoolId]
                : []),
            targetPoolId,
          ]),
        ),
        deadPoolIds: nextDeadIds,
      }
    : {
        ...star,
        deadPoolIds: [],
      };

  const battleSeed = seeds[0] ?? 1;
  const report = await simulateGeneralStarBattle(
    repos,
    loadedTables,
    pack,
    player,
    playerId,
    battleStar,
    star.active.enemyTemplateIds,
    battleSeed,
  );
  const won = report.summary.winnerSide === 'PLAYER';
  let expGained = 0;
  let breakthrough: Array<{ consumedExp: number; chancePct: number; success: boolean }> = [];
  if (won) {
    expGained = generalStarExpReward(pack.tables, star.active.enemyTemplateIds.length);
    const applied = applyGeneralStarExp(
      pack.tables,
      star.starLevel,
      star.starExp,
      expGained,
      seeds.slice(1),
    );
    star.starLevel = applied.level;
    star.starExp = applied.exp;
    breakthrough = applied.attempts;
    star.active = null;
    star.deadPoolIds = [];
  } else {
    // 按本次战报真实存活态更新阵亡集，避免残余旧 active.deadPoolIds 覆盖已复活且存活的将星。
    const defeatedInRevive = report.finalUnits
      .filter((unit) => unit.id.startsWith('wp8_selected_') && !unit.alive)
      .map((unit) => unit.id.slice('wp8_selected_'.length));
    const updatedDeadIds = Array.from(new Set([...nextDeadIds, ...defeatedInRevive]));
    star.deadPoolIds = updatedDeadIds;
    const { deadPoolIds: _staleDeadPoolIds, ...activeBase } = star.active;
    star.active = {
      ...activeBase,
      seed: battleSeed,
      usedRevives: star.active.usedRevives + 1,
      won: false,
      rounds: report.summary.roundsPlayed,
      ...(updatedDeadIds.length > 0 ? { deadPoolIds: updatedDeadIds } : {}),
    };
  }
  star.dailyDateKey = today;
  await saveStar(repos, playerId, star, now);
  await settlePlayerState(repos, loadedTables, playerId, now);
  return {
    won,
    rounds: report.summary.roundsPlayed,
    free,
    cost: free ? { currency: 'none', amount: 0 } : { currency: 'gold', amount: cost },
    expGained,
    breakthrough,
    battleReport: report,
    activeChallenge: star.active,
    deadPoolIds: star.deadPoolIds,
    ...(targetPoolId ? { poolId: targetPoolId } : {}),
  };
}

export async function trainDivineGeneral(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  now: number,
  count = 1,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  let player = await lockPlayer(repos, playerId);
  const today = utcDateString(now);
  const divine = normalizeDivine(await repos.wp8.divineGeneral.findByPlayerId(playerId), today);
  const settings = getDivineGeneralSettings(pack.tables);
  if (!settings || settings.train_exp_per_item <= 0) {
    throw appError('INTERNAL_ERROR', '神将培养配置缺失');
  }
  const times = Math.max(1, Math.min(10, Math.floor(count)));
  const copperCost = settings.train_copper_cost * times;
  player = await chargeCurrency(repos, player, 'copper', copperCost, now);
  const expGained = settings.train_exp_per_item * times;
  const outcome = resolveDivineTraining(pack.tables, divine.level, divine.exp + expGained);
  divine.level = outcome.level;
  divine.exp = outcome.exp;
  const leveled = outcome.leveled;
  await saveDivine(repos, playerId, divine, today, now);
  await settlePlayerState(repos, loadedTables, playerId, now);
  return {
    level: divine.level,
    exp: divine.exp,
    expGained,
    copperCost,
    leveled,
    maxLevel: settings.train_max_level,
  };
}

export async function starDivineGeneralNode(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  nodeIdInput: string,
  now: number,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  await lockPlayer(repos, playerId);
  const today = utcDateString(now);
  const divine = normalizeDivine(await repos.wp8.divineGeneral.findByPlayerId(playerId), today);
  const numericNode = Number(nodeIdInput);
  const node = pack.tables.divine_general_stars.find((row) => row.id === numericNode);
  if (!node || !divineTreeForNode(pack.tables, node.id)) {
    throw appError('NOT_FOUND', `神将星图节点不存在：${nodeIdInput}`);
  }
  const nodeId = String(node.id);
  if (divine.ownedNodeIds.includes(nodeId)) throw appError('CONFLICT', '该神将星图节点已点亮');
  if (divine.skillPoints < node.skill_point) {
    throw appError('INSUFFICIENT_RESOURCES', '技能点不足，无法点亮神将星节点', {
      required: node.skill_point,
      available: divine.skillPoints,
    });
  }
  divine.skillPoints -= node.skill_point;
  divine.ownedNodeIds.push(nodeId);
  await saveDivine(repos, playerId, divine, today, now);
  await settlePlayerState(repos, loadedTables, playerId, now);
  return {
    nodeId,
    skillPointsSpent: node.skill_point,
    skillPoints: divine.skillPoints,
    bonus: divineStarBonus(node),
  };
}

export async function exchangeDivineGeneral(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  now: number,
  kind: 'soul' | 'skill',
  amountInput = 1,
  tierId?: number,
  seed = 1,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  let player = await lockPlayer(repos, playerId);
  const today = utcDateString(now);
  const divine = normalizeDivine(await repos.wp8.divineGeneral.findByPlayerId(playerId), today);
  const settings = getDivineGeneralSettings(pack.tables);
  if (!settings) throw appError('INTERNAL_ERROR', '神将兑换配置缺失');
  const amount = Math.max(1, Math.min(100, Math.floor(amountInput)));
  const skillPointsPerSoul = Math.max(1, settings.skill_points_per_soul);
  if (kind === 'soul') {
    const limitCheck = checkSoulPurchaseLimit(settings, divine.soulBoughtToday, amount);
    if (!limitCheck.allowed) {
      throw appError('CONFLICT', `今日橙魂购买已达上限（${limitCheck.limit}）`, {
        boughtToday: divine.soulBoughtToday,
        limit: limitCheck.limit,
        requested: amount,
      });
    }
    const copperCost = settings.soul_copper_cost * amount;
    player = await chargeCurrency(repos, player, 'copper', copperCost, now);
    divine.soul += amount;
    divine.soulBoughtToday = limitCheck.nextBought;
    await saveDivine(repos, playerId, divine, today, now);
    return {
      kind,
      soulGained: amount,
      soul: divine.soul,
      copperCost,
      soulBoughtToday: divine.soulBoughtToday,
      dailySoulLimit: limitCheck.limit,
    };
  }
  // T6A-5：传入 tierId 时按 orange_soul_exchanges 档位扣 orange_cost*amount，按 chance 发 skill_point*amount。
  if (tierId !== undefined) {
    const resolved = resolveOrangeSoulTierExchange(pack.tables, tierId, amount, seed >>> 0);
    if (!resolved) {
      throw appError('NOT_FOUND', `橙魂兑换档位不存在：${tierId}`, { tierId });
    }
    const soulCost = resolved.orangeCost;
    if (divine.soul < soulCost) {
      throw appError('INSUFFICIENT_RESOURCES', '橙魂不足，无法按档位兑换技能点', {
        required: soulCost,
        available: divine.soul,
        tierId,
      });
    }
    divine.soul -= soulCost;
    divine.skillPoints += resolved.skillPoints;
    await saveDivine(repos, playerId, divine, today, now);
    return {
      kind,
      tierId,
      soulCost,
      soul: divine.soul,
      skillPointsGained: resolved.skillPoints,
      skillPoints: divine.skillPoints,
      chance: resolved.tier.chance,
      hits: resolved.hits,
      count: resolved.count,
    };
  }
  const soulCost = amount;
  if (divine.soul < soulCost) {
    throw appError('INSUFFICIENT_RESOURCES', '橙魂不足，无法兑换技能点', {
      required: soulCost,
      available: divine.soul,
    });
  }
  divine.soul -= soulCost;
  const gained = skillPointsPerSoul * amount;
  divine.skillPoints += gained;
  await saveDivine(repos, playerId, divine, today, now);
  return {
    kind,
    soulCost,
    soul: divine.soul,
    skillPointsGained: gained,
    skillPoints: divine.skillPoints,
  };
}

export async function finishDivineGeneralQuest(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  questId: string,
  now: number,
  seeds: readonly number[] = [1],
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  const player = await lockPlayer(repos, playerId);
  const today = utcDateString(now);
  const divine = normalizeDivine(await repos.wp8.divineGeneral.findByPlayerId(playerId), today);
  const numeric = parseNumericSuffix(questId);
  const tree = numeric
    ? pack.tables.divine_general_star_starts.find((row) => row.id === numeric)
    : undefined;
  if (!tree) throw appError('NOT_FOUND', `神将试炼任务不存在：${questId}`);
  const canonical = `divine_quest_${tree.id}`;
  // 试炼关卡以神将星图行 id 关联（divine_general_star_starts.id）。
  const stage = getDivineTrialStage(pack.tables, tree.id) ?? getDivineTrialStage(pack.tables, tree.treeid);
  if (!stage) throw appError('INTERNAL_ERROR', `神将试炼配置缺失：${tree.id}`);
  const attemptsUsed = divine.trialAttempts[canonical] ?? 0;
  const blocked = checkDivineTrialAttempt(
    stage,
    attemptsUsed,
    divine.completedQuestIds.includes(canonical),
  );
  if (blocked === 'completed') {
    throw appError('CONFLICT', '该神将试炼今日已完成');
  }
  if (blocked === 'exhausted') {
    throw appError('CONFLICT', `神将试炼今日挑战次数已用完（${stage.daily_limit} 次）`, {
      used: attemptsUsed,
      limit: stage.daily_limit,
    });
  }
  if (player.level < stage.min_player_level) {
    throw appError('PREREQUISITE_NOT_MET', `需要主角 Lv.${stage.min_player_level} 解锁神将试炼`, {
      requiredLevel: stage.min_player_level,
      currentLevel: player.level,
    });
  }
  const missing = stage.enemy_template_ids.filter((heroId) => !loadedTables.heroesById.has(heroId));
  if (stage.enemy_template_ids.length === 0 || stage.enemy_level < 1 || missing.length > 0) {
    throw appError('INTERNAL_ERROR', '神将试炼敌方配置无效', { missing });
  }

  // 次数先记：无论胜负都消耗一次当日挑战机会。
  divine.trialAttempts[canonical] = attemptsUsed + 1;

  const techSpirit = parseTechSpiritRow(await repos.techSpirit.findByPlayerId(playerId));
  const ctx = await loadPlayerBattleContext(repos, loadedTables, playerId, techSpirit, {
    fairyId: player.fairyId ?? null,
  });
  if (ctx.units.length === 0) throw appError('FORMATION_INVALID', '请先布阵再挑战神将试炼');
  const battleSeed = (seeds[0] ?? 1) >>> 0;
  const enemies: StageEnemy[] = stage.enemy_template_ids.slice(0, 5).map((heroId, index) => ({
    heroId,
    level: Math.max(1, stage.enemy_level),
    slot: index,
    star: Math.max(1, stage.enemy_star),
  }));
  const enemyUnits = buildEnemyUnits(enemies, loadedTables);
  const report = simulateBattle({
    mode: 'PVE',
    seed: battleSeed,
    maxRounds: Math.max(1, stage.max_rounds),
    units: [...ctx.units, ...enemyUnits],
    ...(ctx.spiritBeast ? { spiritBeasts: { PLAYER: ctx.spiritBeast } } : {}),
  });
  const won = report.summary.winnerSide === 'PLAYER';
  let rewards: ReturnType<typeof buildDivineTrialRewards> = [];
  if (won) {
    divine.completedQuestIds.push(canonical);
    rewards = buildDivineTrialRewards(stage);
  }
  await saveDivine(repos, playerId, divine, today, now);
  if (rewards.length > 0) {
    // Ch.21：奖励必须经由统一发奖通道发放。
    await applyRewards(repos, loadedTables, playerId, rewards, now);
  }
  if (won) await settlePlayerState(repos, loadedTables, playerId, now);
  const refreshed = await repos.wp8.divineGeneral.findByPlayerId(playerId);
  return {
    questId: canonical,
    treeId: tree.id,
    won,
    rounds: report.summary.roundsPlayed,
    battleReport: report,
    seed: battleSeed,
    completed: won,
    attemptsUsed: divine.trialAttempts[canonical] ?? attemptsUsed + 1,
    dailyLimit: stage.daily_limit,
    rewards: won
      ? { soul: stage.soul_reward, skillPoints: stage.skill_point_reward }
      : { soul: 0, skillPoints: 0 },
    soul: refreshed?.soul ?? divine.soul,
    skillPoints: refreshed?.skillPoints ?? divine.skillPoints,
  };
}

export async function injectGeneralUpgradeExp(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  generalIdInput: string,
  expInput: number | undefined,
  now: number,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  let player = await lockPlayer(repos, playerId);
  const { numeric, canonical } = canonicalGeneralId(generalIdInput);
  if (!pack.tables.general_upgrades.some((row) => row.gen_id === numeric)) {
    throw appError('NOT_FOUND', `将星录武将不存在：${generalIdInput}`);
  }
  const consume = getGeneralUpgradeExpConsume(pack.tables);
  if (consume.expPerItem <= 0 || consume.copperCost < 0) {
    throw appError('INTERNAL_ERROR', '将星录经验注入配置缺失');
  }
  const expAdded = Math.max(1, Math.floor(expInput ?? consume.expPerItem));
  const bundles = Math.max(1, Math.ceil(expAdded / consume.expPerItem));
  const copperCost = bundles * consume.copperCost;
  player = await chargeCurrency(repos, player, 'copper', copperCost, now);
  const existing = await repos.wp8.generalUpgrades.findByPlayerGeneral(playerId, canonical);
  const level = existing?.level ?? 1;
  const exp = (existing?.exp ?? 0) + expAdded;
  await repos.wp8.generalUpgrades.upsert({
    playerId,
    generalId: canonical,
    level,
    exp,
    updatedAt: now,
  });
  await settlePlayerState(repos, loadedTables, playerId, now);
  return { generalId: canonical, exp, expAdded, copperCost, level };
}

export async function upgradeGeneralRecord(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  generalIdInput: string,
  now: number,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  let player = await lockPlayer(repos, playerId);
  const { numeric, canonical } = canonicalGeneralId(generalIdInput);
  if (!pack.tables.general_upgrades.some((row) => row.gen_id === numeric)) {
    throw appError('NOT_FOUND', `将星录武将不存在：${generalIdInput}`);
  }
  const existing = await repos.wp8.generalUpgrades.findByPlayerGeneral(playerId, canonical);
  const level = existing?.level ?? 1;
  const exp = existing?.exp ?? 0;
  const next = getGeneralUpgradeNext(pack.tables, canonical, level);
  if (!next) throw appError('CONFLICT', '将星录已满级');
  if (exp < next.exp) {
    throw appError('PREREQUISITE_NOT_MET', `将星录经验不足（需要 ${next.exp}，当前 ${exp}）`, {
      required: next.exp,
      current: exp,
    });
  }
  const currency = currencyForTreasureType(next.treasure_type);
  player = await chargeCurrency(repos, player, currency, next.param1, now);
  const nextExp = exp - next.exp;
  await repos.wp8.generalUpgrades.upsert({
    playerId,
    generalId: canonical,
    level: next.gen_lv,
    exp: nextExp,
    updatedAt: now,
  });
  await settlePlayerState(repos, loadedTables, playerId, now);
  return {
    generalId: canonical,
    level: next.gen_lv,
    exp: nextExp,
    cost: { currency, amount: next.param1 },
    bonuses: computeGeneralUpgradeBonuses(pack.tables, canonical, next.gen_lv),
  };
}

export async function freeBookCopy(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  now: number,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  await lockPlayer(repos, playerId);
  const today = utcDateString(now);
  const state = normalizeBookCopy(await repos.wp8.bookCopy.findByPlayerId(playerId), today);
  const settings = pack.tables.tech_book_copy_settings[0]!;
  if (state.freeUsed >= settings.free_copy_times) {
    throw appError('CONFLICT', '今日免费抄录次数已用完');
  }
  const remaining = bookCopyCooldownRemainingMs(settings, state.lastFreeAt, now);
  if (remaining > 0) {
    throw appError('RATE_LIMITED', `残卷抄录冷却中，还需 ${Math.ceil(remaining / 1000)} 秒`, {
      retryAfterMs: remaining,
    });
  }
  if (state.queue.length >= 20) throw appError('CONFLICT', '抄录队列已满，请先领取');
  const job: Wp8BookCopyJob = {
    id: randomUUID(),
    kind: 'free',
    createdAt: now,
    readyAt: bookCopyFreeReadyAt(settings, now),
    quantity: settings.free_copy_number,
    critChance: settings.free_copy_crit_chance,
    critRatio: settings.free_copy_crit_ratio,
  };
  state.queue.push(job);
  state.freeUsed += 1;
  state.lastFreeAt = now;
  await saveBookCopy(repos, playerId, state, now);
  return { job, freeUsed: state.freeUsed, freeLimit: settings.free_copy_times };
}

export async function goldBookCopy(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  now: number,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  let player = await lockPlayer(repos, playerId);
  const today = utcDateString(now);
  const state = normalizeBookCopy(await repos.wp8.bookCopy.findByPlayerId(playerId), today);
  const settings = pack.tables.tech_book_copy_settings[0]!;
  if (state.queue.length >= 20) throw appError('CONFLICT', '抄录队列已满，请先领取');
  player = await chargeCurrency(repos, player, 'gold', settings.gold_copy_cost, now);
  const job: Wp8BookCopyJob = {
    id: randomUUID(),
    kind: 'gold',
    createdAt: now,
    readyAt: now,
    quantity: settings.gold_copy_number,
    critChance: settings.gold_copy_crit_chance,
    critRatio: settings.gold_copy_crit_ratio,
  };
  state.queue.push(job);
  await saveBookCopy(repos, playerId, state, now);
  return { job, goldCost: settings.gold_copy_cost };
}

export async function claimBookCopy(
  repos: Repositories,
  loadedTables: LoadedTables,
  playerId: string,
  now: number,
  seed: number,
  jobId?: string,
): Promise<Record<string, unknown>> {
  const pack = await loadWp8ProgressionPack(loadedTables);
  await lockPlayer(repos, playerId);
  const today = utcDateString(now);
  const state = normalizeBookCopy(await repos.wp8.bookCopy.findByPlayerId(playerId), today);
  const settings = pack.tables.tech_book_copy_settings[0]!;
  let job: Wp8BookCopyJob | undefined;
  if (jobId) {
    job = state.queue.find((item) => item.id === jobId);
    if (!job) throw appError('NOT_FOUND', '抄录任务不存在或已领取');
    if (job.readyAt > now) {
      throw appError('CONFLICT', '抄录尚未完成', { readyAt: job.readyAt });
    }
  } else {
    job = state.queue.find((item) => item.readyAt <= now);
    if (!job) {
      const earliest = state.queue.reduce(
        (min, item) => (min === null || item.readyAt < min ? item.readyAt : min),
        null as number | null,
      );
      throw appError('CONFLICT', '当前没有可领取的抄录', {
        nextReadyAt: earliest,
      });
    }
  }
  const outcome = calculateBookCopyOutcome(settings, job.kind, seed >>> 0);
  state.queue = state.queue.filter((item) => item.id !== job!.id);
  state.scrolls += outcome.quantity;
  await saveBookCopy(repos, playerId, state, now);
  return {
    jobId: job.id,
    kind: job.kind,
    quantity: outcome.quantity,
    crit: outcome.crit,
    baseQuantity: outcome.baseQuantity,
    critRatio: outcome.critRatio,
    scrolls: state.scrolls,
  };
}

export function buildWp8ActionResponse(
  action: string,
  result: Record<string, unknown>,
  state: Wp8ProgressionState,
): Wp8ActionResponse {
  return { ok: true, action, result, state };
}
