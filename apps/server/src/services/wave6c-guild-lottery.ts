/**
 * Wave 6C · T6C-7 同盟抽奖权威服务。
 *
 * 配置来自 <tablesDir>/wave6c-guild-lottery.json：
 * - rows：原版 guild_lotterys 全量 80 行（字段原样：id/level/idtreasure_type/param1/ratio/message/quality）；
 * - meta：单抽消耗个人同盟贡献（原版 GuildUI_3.cs lottery_cost = 400）、每日次数上限（原版每日 5 次）、
 *   单抽/连抽抽数。
 *
 * 规则：
 * - 按当前同盟等级（guild_exps 经验阈值）取同 level 的奖池行，按 ratio 加权；
 * - 随机数来自 ctx.nextSeed() + createSeededRng，确定性可复现；
 * - 扣个人同盟贡献（p9_wp13_guild_members.contribution），发奖走 applyRewards，写 guild_lottery_draws 计数，
 *   按原表 message 规则写 guild_notices（kind = guild_lottery）；
 * - 全程在 ctx.db.withTransaction 内，玩家成员行 FOR UPDATE 锁串行化同一玩家抽奖请求。
 */
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql, type SQL } from 'drizzle-orm';
import {
  Wave6cGuildLotteryPackSchema,
  Wave6cGuildLotteryResultSchema,
  createSeededRng,
  guildLevelForExp,
  resolveOriginalTreasureReward,
  type PlayerStateResponse,
  type Reward,
  type Wave6cGuildLotteryDrawResponse,
  type Wave6cGuildLotteryHistoryItem,
  type Wave6cGuildLotteryPack,
  type Wave6cGuildLotteryResult,
  type Wave6cGuildLotteryRewardView,
  type Wave6cGuildLotteryRow,
  type Wave6cGuildLotteryStateResponse,
} from '@js/shared';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { applyRewards } from './rewards.js';
import { settle, utcDay } from './phase5.js';
import { loadWp13Catalog } from './wp13-guild-nation.js';

const LOTTERY_PACK_FILENAME = 'wave6c-guild-lottery.json';
const LOTTERY_NOTICE_KIND = 'guild_lottery';
const RECENT_LIMIT = 10;
const packCache = new Map<string, Promise<Wave6cGuildLotteryPack>>();

interface RawResultLike {
  rows: Record<string, unknown>[];
}

interface RawExecutor {
  execute?(query: SQL): Promise<RawResultLike>;
  run?(query: SQL): Promise<RawResultLike>;
}

type Row = Record<string, unknown>;

function buildParameterizedSql(text: string, params: readonly unknown[]): SQL {
  const chunks = text.split('?');
  let query: SQL = sql.raw(chunks[0] ?? '');
  for (let index = 0; index < params.length; index += 1) {
    const value = params[index] === undefined ? null : params[index];
    query = sql`${query}${value}${sql.raw(chunks[index + 1] ?? '')}`;
  }
  return query;
}

async function dbQuery<T extends Row = Row>(
  exec: DbExecutor,
  text: string,
  params: readonly unknown[] = [],
): Promise<T[]> {
  const rawExec = exec as unknown as RawExecutor;
  const query = buildParameterizedSql(text, params);
  const result =
    typeof rawExec.execute === 'function' ? await rawExec.execute(query) : await rawExec.run!(query);
  return result.rows as T[];
}

function num(row: Row | null | undefined, key: string, fallback = 0): number {
  const value = row?.[key];
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

function str(row: Row | null | undefined, key: string, fallback = ''): string {
  const value = row?.[key];
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : fallback;
}

function parsePayload(text: unknown): Record<string, unknown> {
  if (typeof text !== 'string' || text.trim() === '') return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/* -------------------------------------------------------------------------- */
/* 配置加载                                                                    */
/* -------------------------------------------------------------------------- */

export async function loadWave6cGuildLotteryPack(tablesDir: string): Promise<Wave6cGuildLotteryPack> {
  const cacheKey = path.resolve(tablesDir);
  let cached = packCache.get(cacheKey);
  if (!cached) {
    cached = (async () => {
      let raw: string;
      try {
        raw = await readFile(path.join(cacheKey, LOTTERY_PACK_FILENAME), 'utf8');
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw appError('INTERNAL_ERROR', `同盟抽奖配置读取失败: ${reason}`);
      }
      try {
        return Wave6cGuildLotteryPackSchema.parse(JSON.parse(raw) as unknown);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw appError('INTERNAL_ERROR', `同盟抽奖配置非法: ${reason}`);
      }
    })();
    packCache.set(cacheKey, cached);
    void cached.catch(() => {
      packCache.delete(cacheKey);
    });
  }
  return cached;
}

/* -------------------------------------------------------------------------- */
/* 纯函数：周键、奖池选择、加权抽取                                              */
/* -------------------------------------------------------------------------- */

/** ISO-8601 周键（YYYY-Www），用于 week_draws 统计（周一为一周开始，跨年归入 ISO 周）。 */
export function guildLotteryWeekKey(nowMs: number): string {
  const date = new Date(nowMs);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/** 取当前同盟等级对应的奖池行（保持配置顺序）。 */
export function resolveLotteryPool(
  pack: Wave6cGuildLotteryPack,
  guildLevel: number,
): Wave6cGuildLotteryRow[] {
  return pack.rows.filter((row) => row.level === guildLevel);
}

/**
 * 按 ratio 加权抽取一行：roll ∈ [0,1)，命中区间累积长度 = row.ratio / totalRatio。
 */
export function pickWeightedLotteryRow(
  pool: readonly Wave6cGuildLotteryRow[],
  roll: number,
): Wave6cGuildLotteryRow {
  if (pool.length === 0) throw appError('INTERNAL_ERROR', '同盟抽奖奖池为空');
  const total = pool.reduce((sum, row) => sum + row.ratio, 0);
  let ticket = roll * total;
  for (const row of pool) {
    ticket -= row.ratio;
    if (ticket < 0) return row;
  }
  return pool[pool.length - 1]!;
}

function toLotteryResult(row: Wave6cGuildLotteryRow): Wave6cGuildLotteryResult {
  const reward = resolveOriginalTreasureReward(row.idtreasure_type, row.param1);
  if (!reward) {
    throw appError(
      'INTERNAL_ERROR',
      `同盟抽奖奖励映射缺失: idtreasure_type=${row.idtreasure_type} (row=${row.id})`,
    );
  }
  return {
    rowId: row.id,
    level: row.level,
    treasureType: row.idtreasure_type,
    param1: row.param1,
    quality: row.quality,
    message: row.message,
    reward,
  };
}

function toRewardView(row: Wave6cGuildLotteryRow): Wave6cGuildLotteryRewardView {
  const result = toLotteryResult(row);
  return { ...result, ratio: row.ratio };
}

/* -------------------------------------------------------------------------- */
/* 基础查询                                                                     */
/* -------------------------------------------------------------------------- */

/** PG 下行级锁串行化并发事务；SQLite（测试夹具）依赖自身写锁。 */
function lockSuffix(ctx: AppContext): string {
  return ctx.db.dialect === 'postgres' ? ' FOR UPDATE' : '';
}

interface MemberRow {
  guildId: string;
  contribution: number;
}

interface GuildRow {
  id: string;
  name: string;
  exp: number;
}

interface DrawCountRow {
  draws: number;
  weekDraws: number;
  weekKey: string;
}

async function loadMembership(
  tx: DbExecutor,
  ctx: AppContext,
  playerId: string,
  forUpdate = false,
): Promise<MemberRow | null> {
  const rows = await dbQuery(
    tx,
    `SELECT guild_id, contribution FROM p9_wp13_guild_members WHERE player_id = ?${
      forUpdate ? lockSuffix(ctx) : ''
    }`,
    [playerId],
  );
  const row = rows[0];
  if (!row) return null;
  return { guildId: str(row, 'guild_id'), contribution: num(row, 'contribution') };
}

async function requireMembership(
  tx: DbExecutor,
  ctx: AppContext,
  playerId: string,
  forUpdate = false,
): Promise<MemberRow> {
  const member = await loadMembership(tx, ctx, playerId, forUpdate);
  if (!member) throw appError('PREREQUISITE_NOT_MET', '尚未加入同盟，无法参与同盟抽奖');
  return member;
}

async function requireGuild(tx: DbExecutor, guildId: string): Promise<GuildRow> {
  const rows = await dbQuery(tx, 'SELECT id, name, exp FROM p9_wp13_guilds WHERE id = ?', [
    guildId,
  ]);
  const row = rows[0];
  if (!row) throw appError('NOT_FOUND', '同盟不存在');
  return { id: str(row, 'id'), name: str(row, 'name'), exp: num(row, 'exp') };
}

async function resolveGuildLevel(ctx: AppContext, exp: number): Promise<number> {
  const catalog = await loadWp13Catalog(ctx);
  const expRows = catalog.tables['guild_exps'] ?? [];
  return guildLevelForExp(exp, expRows).level;
}

async function loadDrawCount(
  tx: DbExecutor,
  ctx: AppContext,
  guildId: string,
  playerId: string,
  dateKey: string,
  forUpdate = false,
): Promise<DrawCountRow | null> {
  const rows = await dbQuery(
    tx,
    `SELECT draws, week_draws, week_key FROM guild_lottery_draws WHERE guild_id = ? AND player_id = ? AND date_key = ?${
      forUpdate ? lockSuffix(ctx) : ''
    }`,
    [guildId, playerId, dateKey],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    draws: num(row, 'draws'),
    weekDraws: num(row, 'week_draws'),
    weekKey: str(row, 'week_key'),
  };
}

async function loadWeekDraws(
  tx: DbExecutor,
  guildId: string,
  playerId: string,
  weekKey: string,
): Promise<number> {
  const rows = await dbQuery(
    tx,
    `SELECT COALESCE(SUM(draws), 0) AS total FROM guild_lottery_draws
     WHERE guild_id = ? AND player_id = ? AND week_key = ?`,
    [guildId, playerId, weekKey],
  );
  return num(rows[0], 'total');
}

async function loadPlayerName(tx: DbExecutor, playerId: string): Promise<string> {
  const rows = await dbQuery(tx, 'SELECT name FROM players WHERE id = ?', [playerId]);
  return str(rows[0], 'name', '侠客');
}

async function loadRecentHistory(
  tx: DbExecutor,
  guildId: string,
): Promise<Wave6cGuildLotteryHistoryItem[]> {
  const rows = await dbQuery(
    tx,
    `SELECT id, player_id, payload_json, created_at FROM guild_notices
     WHERE guild_id = ? AND kind = ?
     ORDER BY created_at DESC, id DESC LIMIT ?`,
    [guildId, LOTTERY_NOTICE_KIND, RECENT_LIMIT],
  );
  const items: Wave6cGuildLotteryHistoryItem[] = [];
  for (const row of rows) {
    const payload = parsePayload(row.payload_json);
    const parsed = Wave6cGuildLotteryResultSchema.safeParse(payload.result);
    if (!parsed.success) continue;
    items.push({
      id: str(row, 'id'),
      playerId: str(row, 'player_id'),
      playerName: str(payload, 'playerName', '侠客'),
      createdAt: num(row, 'created_at'),
      results: [parsed.data],
    });
  }
  return items;
}

/* -------------------------------------------------------------------------- */
/* 查询：抽奖状态                                                               */
/* -------------------------------------------------------------------------- */

export async function getWave6cGuildLotteryState(
  ctx: AppContext,
  pack: Wave6cGuildLotteryPack,
  playerId: string,
  now: number,
): Promise<Wave6cGuildLotteryStateResponse> {
  return ctx.db.withTransaction(async (tx) => {
    const member = await requireMembership(tx, ctx, playerId);
    const guild = await requireGuild(tx, member.guildId);
    const guildLevel = await resolveGuildLevel(ctx, guild.exp);
    const pool = resolveLotteryPool(pack, guildLevel).map(toRewardView);
    const dateKey = utcDay(now);
    const weekKey = guildLotteryWeekKey(now);
    const drawRow = await loadDrawCount(tx, ctx, member.guildId, playerId, dateKey);
    const dailyUsed = drawRow?.draws ?? 0;
    const dailyRemaining = Math.max(0, pack.meta.dailyLimit - dailyUsed);
    const weekDraws = await loadWeekDraws(tx, member.guildId, playerId, weekKey);
    const recent = await loadRecentHistory(tx, member.guildId);
    return {
      guildId: guild.id,
      guildName: guild.name,
      guildLevel,
      pool,
      costPerDraw: pack.meta.costPerDraw,
      dailyLimit: pack.meta.dailyLimit,
      dailyUsed,
      dailyRemaining,
      singleDrawCount: pack.meta.singleDrawCount,
      multiDrawCount: pack.meta.multiDrawCount,
      singleCost: pack.meta.costPerDraw * pack.meta.singleDrawCount,
      multiCost: pack.meta.costPerDraw * pack.meta.multiDrawCount,
      contribution: member.contribution,
      weekKey,
      weekDraws,
      recent,
    };
  });
}

/* -------------------------------------------------------------------------- */
/* 命令：抽奖（单抽 / 连抽）                                                     */
/* -------------------------------------------------------------------------- */

export async function drawWave6cGuildLottery(
  ctx: AppContext,
  pack: Wave6cGuildLotteryPack,
  playerId: string,
  timesInput: number | undefined,
  now: number,
): Promise<Wave6cGuildLotteryDrawResponse> {
  const meta = pack.meta;
  const times = timesInput ?? meta.singleDrawCount;
  if (times !== meta.singleDrawCount && times !== meta.multiDrawCount) {
    throw appError(
      'VALIDATION_ERROR',
      `抽数仅支持单抽(${meta.singleDrawCount})或连抽(${meta.multiDrawCount})`,
    );
  }

  return ctx.db.withTransaction(async (tx) => {
    // 锁定玩家成员行：同一玩家的并发抽奖请求在此串行化
    const member = await requireMembership(tx, ctx, playerId, true);
    const guild = await requireGuild(tx, member.guildId);
    const guildLevel = await resolveGuildLevel(ctx, guild.exp);
    const pool = resolveLotteryPool(pack, guildLevel);
    if (pool.length === 0) {
      throw appError('PREREQUISITE_NOT_MET', `当前同盟等级 Lv.${guildLevel} 暂无可抽取的奖池`);
    }

    const dateKey = utcDay(now);
    const weekKey = guildLotteryWeekKey(now);
    const drawRow = await loadDrawCount(tx, ctx, member.guildId, playerId, dateKey, true);
    const weekDrawsBefore = await loadWeekDraws(tx, member.guildId, playerId, weekKey);
    const usedToday = drawRow?.draws ?? 0;
    if (usedToday + times > meta.dailyLimit) {
      const remaining = Math.max(0, meta.dailyLimit - usedToday);
      throw appError('PREREQUISITE_NOT_MET', `今日同盟抽奖次数不足（剩余 ${remaining} 次）`);
    }

    const cost = meta.costPerDraw * times;
    if (member.contribution < cost) {
      throw appError('INSUFFICIENT_RESOURCES', '同盟贡献不足，无法抽奖', {
        required: cost,
        current: member.contribution,
      });
    }

    // 扣贡献（成员行已加锁）
    await dbQuery(
      tx,
      'UPDATE p9_wp13_guild_members SET contribution = contribution - ? WHERE player_id = ? AND guild_id = ?',
      [cost, playerId, member.guildId],
    );

    // 确定性加权抽取（同 seed 同结果）
    const rng = createSeededRng(ctx.nextSeed());
    const results: Wave6cGuildLotteryResult[] = [];
    for (let index = 0; index < times; index += 1) {
      results.push(toLotteryResult(pickWeightedLotteryRow(pool, rng.next())));
    }

    // 发奖（统一走 applyRewards）
    const repos = createRepositories(tx);
    const rewards: Reward[] = await applyRewards(
      repos,
      ctx.tables,
      playerId,
      results.map((result) => result.reward),
      now,
    );

    // 计数（UPSERT：日期键唯一，周计数写入跨日汇总后的权威累加值）
    const nextWeekDraws = weekDrawsBefore + times;
    await dbQuery(
      tx,
      `INSERT INTO guild_lottery_draws
         (guild_id, player_id, date_key, week_key, draws, week_draws, last_draw_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (guild_id, player_id, date_key) DO UPDATE SET
         week_key = excluded.week_key,
         draws = guild_lottery_draws.draws + excluded.draws,
         week_draws = CASE WHEN guild_lottery_draws.week_key = excluded.week_key
           THEN guild_lottery_draws.week_draws + excluded.draws ELSE excluded.week_draws END,
         last_draw_at = excluded.last_draw_at,
         updated_at = excluded.updated_at`,
      [member.guildId, playerId, dateKey, weekKey, times, nextWeekDraws, now, now],
    );

    // 通知（按原表 message 规则：message=true 的抽取结果写入同盟通知）
    const playerName = await loadPlayerName(tx, playerId);
    let noticesWritten = 0;
    for (const result of results) {
      if (!result.message) continue;
      await dbQuery(
        tx,
        `INSERT INTO guild_notices (id, guild_id, kind, player_id, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          randomUUID(),
          guild.id,
          LOTTERY_NOTICE_KIND,
          playerId,
          JSON.stringify({ playerId, playerName, result }),
          now,
        ],
      );
      noticesWritten += 1;
    }

    const playerState: PlayerStateResponse = await settle(repos, ctx.tables, playerId, now);
    const dailyUsed = usedToday + times;
    const weekDraws = nextWeekDraws;
    return {
      results,
      rewards,
      contributionSpent: cost,
      contributionAfter: member.contribution - cost,
      dailyUsed,
      dailyLimit: meta.dailyLimit,
      dailyRemaining: Math.max(0, meta.dailyLimit - dailyUsed),
      weekKey,
      weekDraws,
      noticesWritten,
      playerState,
    };
  });
}
