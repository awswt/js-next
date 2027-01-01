import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql, type SQL } from 'drizzle-orm';
import {
  HERO_TREASURE_EXPECTED_COUNT,
  HERO_TREASURE_GEM_SLOT_BASE_MAX,
  HERO_TREASURE_HERO_TOKEN,
  HERO_TREASURE_TREASURE_TYPE,
  HeroShopsSeedSchema,
  decodeHeroTreasureShopRow,
  heroTreasureCraftMatchForOpen,
  heroTreasureServerOpenDays,
  resolveHeroTreasureAvailability,
  resolveHeroTreasureBuy,
  resolveHeroTreasureGemLabel,
  type HeroTreasureBuyRequest,
  type HeroTreasureGemNameMeta,
  type HeroTreasureItem,
  type HeroTreasureShopRow,
  type HeroTreasureState,
  type Reward,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { ensureHeroTreasureSchema } from '../db/hero-treasure.schema.js';
import { ensureWp10Schema, type Wp10GemInsert } from '../db/wp10-equipment-tech.schema.js';
import { ensureCraftRuntimeSchema } from '../db/wp13-craft-runtime.schema.js';
import type { DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';

interface RawSqlExecutor {
  execute(query: SQL): Promise<{ rows?: Record<string, unknown>[] }>;
  run?(query: SQL): Promise<{ rows?: Record<string, unknown>[] }>;
}
type RawRow = Record<string, unknown>;

function buildParameterizedSql(text: string, params: readonly unknown[]): SQL {
  const chunks = text.split('?');
  let query: SQL = sql.raw(chunks[0] ?? '');
  for (let index = 0; index < params.length; index += 1) {
    const value = params[index] === undefined ? null : params[index];
    query = sql`${query}${value}${sql.raw(chunks[index + 1] ?? '')}`;
  }
  return query;
}

async function dbQuery<T extends RawRow = RawRow>(exec: DbExecutor, text: string, params: readonly unknown[] = []): Promise<T[]> {
  const rawExec = exec as unknown as RawSqlExecutor;
  const query = buildParameterizedSql(text, params);
  const result = typeof rawExec.execute === 'function' ? await rawExec.execute(query) : await rawExec.run!(query);
  return (result?.rows ?? []) as unknown as T[];
}

function num(row: RawRow | undefined, key: string, fallback = 0): number {
  const v = row?.[key];
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

const shopRowsCache = new Map<string, Promise<readonly HeroTreasureShopRow[]>>();
const gemNameCache = new Map<string, Promise<HeroTreasureGemNameMeta>>();
const HERO_TREASURE_CRAFT_OVERRIDE_SEASON_KEY = 'hero-treasure-craft-override';

interface CraftContextStats {
  maxIdcraft: number;
  realSeasons: number;
}

/**
 * 统计 wp13 争霸上下文里的真实赛季信息。
 * ref: 审计 R2-P2-01 — 管理员覆盖行（season_key='hero-treasure-craft-override'）是届次覆盖记录，不是真实赛季，
 * 不得计入 COUNT(DISTINCT season_key)，否则幂等 advance 会凭空多推进 1 届。
 */
async function readCraftContextStats(exec: DbExecutor): Promise<CraftContextStats> {
  const rows = await dbQuery(
    exec,
    `SELECT COALESCE(MAX(idcraft), 1) AS m,
            COUNT(DISTINCT CASE WHEN season_key <> ? THEN season_key END) AS seasons
       FROM p9_wp13_craft_contexts`,
    [HERO_TREASURE_CRAFT_OVERRIDE_SEASON_KEY],
  );
  return {
    maxIdcraft: Math.max(1, Math.floor(num(rows[0], 'm', 1))),
    realSeasons: Math.max(0, Math.floor(num(rows[0], 'seasons', 0))),
  };
}

function loadHeroShopRows(tablesDir: string): Promise<readonly HeroTreasureShopRow[]> {
  const key = path.resolve(tablesDir, 'wp13-guild-nation.json');
  let cached = shopRowsCache.get(key);
  if (!cached) {
    cached = (async () => {
      const raw = JSON.parse(await readFile(key, 'utf8')) as { tables?: { hero_shops?: unknown } };
      const decoded = HeroShopsSeedSchema.parse(raw.tables?.hero_shops)
        .map(decodeHeroTreasureShopRow)
        .sort((a, b) => a.id - b.id);
      if (decoded.length !== HERO_TREASURE_EXPECTED_COUNT) {
        throw new Error(`hero_shops 行数异常: ${decoded.length}`);
      }
      return decoded;
    })().catch((err) => {
      shopRowsCache.delete(key);
      throw err;
    });
    shopRowsCache.set(key, cached);
  }
  return cached;
}

function loadGemNames(tablesDir: string): Promise<HeroTreasureGemNameMeta> {
  const key = path.resolve(tablesDir, 'wp10-equipment-tech.json');
  let cached = gemNameCache.get(key);
  if (!cached) {
    cached = (async () => {
      const raw = JSON.parse(await readFile(key, 'utf8')) as {
        tables?: {
          gem_types?: Array<{ id: number; name?: string }>;
          gem_sockets?: Array<{ socket?: number; name?: string }>;
          gem_templates?: Array<{ id: number; idproperty1?: number }>;
          gem_propertys?: Array<{ id: number; name?: string }>;
        };
      };
      const props = new Map((raw.tables?.gem_propertys ?? []).map((p) => [p.id, p.name ?? '']));
      const templateNames = new Map<number, string>();
      for (const t of raw.tables?.gem_templates ?? []) {
        const prop = t.idproperty1 ? props.get(t.idproperty1) : '';
        templateNames.set(t.id, prop ? `${prop}宝石` : `宝石 ${t.id}`);
      }
      const socketNames = new Map((raw.tables?.gem_sockets ?? []).map((s) => [s.socket ?? 0, s.name ?? '']));
      if (!socketNames.has(0)) socketNames.set(0, '太一'); // ref: gem_sockets.json 缺省 socket=0 行名称为太一
      return {
        typeNames: new Map((raw.tables?.gem_types ?? []).map((t) => [t.id, t.name ?? ''])),
        socketNames,
        templateNames,
      };
    })().catch((err) => {
      gemNameCache.delete(key);
      throw err;
    });
    gemNameCache.set(key, cached);
  }
  return cached;
}

/**
 * 英雄帖（hero_token）产出说明（PARITY-F04 §4.3.4 / §七）：
 * M0-06 起由游戏内玩法产出：强袭日常/层数奖励、大乱斗胜场/连胜/排名奖励（shared wp13 公式）、
 * 争霸助威参与奖励与争霸竞猜排名礼包（grantOriginalTreasureTriples treasureType=56），
 * 全部走 applyRewards 统一账本入账；管理员可用 POST /api/v1/admin/wp13/craft-season/advance 确定性推进届次。
 */
interface PlayerSnapshot {
  heroToken: number;
  gemSlotUsed: number;
  gemSlotMax: number;
  craftMatch: number;
  serverOpenTimeSec: number | null;
  serverOpenDays: number;
  purchasedIds: Set<number>;
}

async function readSnapshot(exec: DbExecutor, ctx: AppContext, repos: Repositories, playerId: string): Promise<PlayerSnapshot> {
  const nowMs = ctx.now();
  const heroToken = await repos.wp7.currencies.get(playerId, HERO_TREASURE_HERO_TOKEN);
  const gemRows = await dbQuery(exec, 'SELECT COUNT(*) AS c FROM p9_wp10_player_gems WHERE player_id = ? AND equipped_amulet_id IS NULL', [playerId]);
  const gemSlotUsed = Math.max(0, Math.floor(num(gemRows[0], 'c', 0)));
  const rawOpen = ctx.serverOpenTime;
  const serverOpenTimeSec = typeof rawOpen === 'number' && Number.isFinite(rawOpen) && rawOpen > 0 ? (rawOpen > 10_000_000_000 ? Math.floor(rawOpen / 1000) : Math.floor(rawOpen)) : null;
  // ref: M0-06 / ChestRoomUI.cs:175 craft_match 由服务端下发；wp13 每 7 天一届，开服后按周推进。
  let craftMatch = Math.max(1, heroTreasureCraftMatchForOpen(nowMs, serverOpenTimeSec ?? 0));
  try {
    // ref: ChestRoomUI.cs:175 使用 character.craft_match 与 hero_shop.open_time 比较；
    // SCPlayerInfo.craft_match 是跨服争霸届次。wp13 的 idcraft 由 ensureCraftSeasonTx 固定初始化为 1，
    // 因此同时以已记录的不同 season_key 数作为真实届次回退，避免最低门槛 3 永久锁死全部商品。
    const stats = await readCraftContextStats(exec);
    craftMatch = Math.max(craftMatch, stats.maxIdcraft, stats.realSeasons);
  } catch {
    // 保留开服周数推导的届次回退，避免读表异常时退回 1 永久锁死。
  }
  const purchasedRows = await dbQuery(exec, 'SELECT shop_id FROM p9_wp13_hero_treasure_purchases WHERE player_id = ?', [playerId]);
  const purchasedIds = new Set(purchasedRows.map((r) => Math.floor(num(r, 'shop_id', 0))).filter((id) => id > 0));
  return {
    heroToken,
    gemSlotUsed,
    gemSlotMax: HERO_TREASURE_GEM_SLOT_BASE_MAX,
    craftMatch,
    serverOpenTimeSec,
    serverOpenDays: serverOpenTimeSec !== null ? heroTreasureServerOpenDays(nowMs, serverOpenTimeSec) : 0,
    purchasedIds,
  };
}

function buildState(rows: readonly HeroTreasureShopRow[], snap: PlayerSnapshot, gemNames: HeroTreasureGemNameMeta): HeroTreasureState {
  const items: HeroTreasureItem[] = rows.map((row) => {
    const avail = resolveHeroTreasureAvailability(row, {
      craftMatch: snap.craftMatch,
      serverOpenDays: snap.serverOpenDays,
      serverOpenTimeSec: snap.serverOpenTimeSec,
      purchasedIds: snap.purchasedIds,
    });
    const purchased = snap.purchasedIds.has(row.id);
    const affordable = snap.heroToken >= row.cost;
    const slotAvailable = snap.gemSlotUsed < snap.gemSlotMax;
    let state: HeroTreasureItem['state'] = avail.state;
    if (!purchased && avail.unlocked) {
      if (!affordable) state = 'NO_TOKEN';
      else if (!slotAvailable) state = 'SLOT_FULL';
    }
    return {
      id: row.id,
      quality: row.quality,
      gemType: row.param0,
      gemTemplate: row.param1,
      cost: row.cost,
      openTime: row.openTime,
      ...(row.twomonthTime !== undefined ? { twomonthTime: row.twomonthTime } : {}),
      param0: row.param0,
      param1: row.param1,
      treasureType: row.treasureType,
      unlocked: avail.unlocked,
      purchased,
      affordable,
      slotAvailable,
      rewardLabel: resolveHeroTreasureGemLabel(row, gemNames),
      state,
    };
  });
  return {
    heroToken: snap.heroToken,
    gemSlot: { used: snap.gemSlotUsed, max: snap.gemSlotMax },
    craftMatch: snap.craftMatch,
    serverOpenDays: snap.serverOpenDays,
    items,
  };
}

export async function getHeroTreasureState(ctx: AppContext, playerId: string): Promise<HeroTreasureState> {
  await ensureHeroTreasureSchema(ctx.db);
  await ensureWp10Schema(ctx.db);
  await ensureCraftRuntimeSchema(ctx.db);
  const [rows, gemNames] = await Promise.all([loadHeroShopRows(ctx.tables.dir), loadGemNames(ctx.tables.dir)]);
  // GET 只读投影：直接走 ctx.db.db 纯读，不开事务、不锁玩家行、不写任何表。
  const exec = ctx.db.db;
  const repos = createRepositories(exec);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const snap = await readSnapshot(exec, ctx, repos, playerId);
  return buildState(rows, snap, gemNames);
}

export interface AdvanceHeroTreasureCraftSeasonResponse {
  operate: 'OK';
  previousCraftMatch: number;
  craftMatch: number;
}

/**
 * 管理员/测试确定性推进跨服争霸届次：写入 p9_wp13_craft_contexts 的专用覆盖行（season_key='hero-treasure-craft-override'），
 * readSnapshot 的 MAX(idcraft) 会采纳；届次只进不退。
 * ref: 任务单 M0-06 / ChestRoomUI.cs:175 / Character.cs:73
 */
export async function advanceHeroTreasureCraftSeason(
  ctx: AppContext,
  targetCraftMatch: number,
  nowMsOverride?: number,
): Promise<AdvanceHeroTreasureCraftSeasonResponse> {
  await ensureHeroTreasureSchema(ctx.db);
  await ensureCraftRuntimeSchema(ctx.db);
  const nowMs = nowMsOverride ?? ctx.now();
  const target = Math.floor(targetCraftMatch);
  if (!Number.isFinite(target) || target < 1) throw appError('VALIDATION_ERROR', '目标争霸届次必须为正整数');
  return ctx.db.withTransaction(async (tx) => {
    const rawOpen = ctx.serverOpenTime;
    const serverOpenTimeSec = typeof rawOpen === 'number' && Number.isFinite(rawOpen) && rawOpen > 0 ? (rawOpen > 10_000_000_000 ? Math.floor(rawOpen / 1000) : Math.floor(rawOpen)) : null;
    const stats = await readCraftContextStats(tx);
    const calendarCraftMatch = heroTreasureCraftMatchForOpen(nowMs, serverOpenTimeSec ?? 0);
    // 与 readSnapshot 的 craftMatch 推导保持同一口径（真实赛季数排除合成覆盖键）。
    const previousCraftMatch = Math.max(1, calendarCraftMatch, stats.maxIdcraft, stats.realSeasons);
    // ref: 审计 R2-P2-01 — 目标不高于当前届次时幂等返回，不写入/更新合成覆盖键。
    if (target <= previousCraftMatch) {
      return { operate: 'OK' as const, previousCraftMatch, craftMatch: previousCraftMatch };
    }
    const next = target;
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_craft_contexts (season_key, match_type, status, turn, round, idcraft, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (season_key, match_type) DO UPDATE SET idcraft = excluded.idcraft, updated_at = excluded.updated_at`,
      [HERO_TREASURE_CRAFT_OVERRIDE_SEASON_KEY, 1, 6, 0, 0, next, nowMs],
    );
    return { operate: 'OK' as const, previousCraftMatch, craftMatch: next };
  });
}

export interface HeroTreasureBuyResponse {
  operate: 'OK';
  id: number;
  cost: number;
  rewards: Reward[];
  state: HeroTreasureState;
}

export async function buyHeroTreasure(ctx: AppContext, playerId: string, input: HeroTreasureBuyRequest): Promise<HeroTreasureBuyResponse> {
  await ensureHeroTreasureSchema(ctx.db);
  await ensureWp10Schema(ctx.db);
  await ensureCraftRuntimeSchema(ctx.db);
  const [rows, gemNames] = await Promise.all([loadHeroShopRows(ctx.tables.dir), loadGemNames(ctx.tables.dir)]);
  const row = rows.find((r) => r.id === input.id);
  if (!row || row.treasureType !== HERO_TREASURE_TREASURE_TYPE) throw appError('VALIDATION_ERROR', '商品不存在');

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (input.requestId) {
      const prior = await dbQuery(
        tx,
        'SELECT response_json FROM p9_wp13_hero_treasure_requests WHERE player_id = ? AND request_id = ?',
        [playerId, input.requestId],
      );
      if (prior[0]?.response_json) {
        return JSON.parse(String(prior[0].response_json)) as HeroTreasureBuyResponse;
      }
    }
    const snap = await readSnapshot(tx, ctx, repos, playerId);
    const purchased = snap.purchasedIds.has(row.id);
    const avail = resolveHeroTreasureAvailability(row, {
      craftMatch: snap.craftMatch,
      serverOpenDays: snap.serverOpenDays,
      serverOpenTimeSec: snap.serverOpenTimeSec,
      purchasedIds: snap.purchasedIds,
    });
    if (!purchased && !avail.unlocked) throw appError('PREREQUISITE_NOT_MET', '尚未达到珍宝阁解锁条件');
    const decision = resolveHeroTreasureBuy(row, {
      heroToken: snap.heroToken,
      gemSlotUsed: snap.gemSlotUsed,
      gemSlotMax: snap.gemSlotMax,
      purchased,
    });
    if (!decision.ok) throw appError(decision.errorCode, decision.message);

    const nowMs = ctx.now();
    const spent = await repos.wp7.currencies.trySpend(playerId, HERO_TREASURE_HERO_TOKEN, decision.cost, nowMs);
    if (!spent) throw appError('INSUFFICIENT_RESOURCES', '所需英雄帖不足，是否前往获取');

    const gemRow: Wp10GemInsert = {
      id: randomUUID(),
      playerId,
      templateId: row.param1,
      name: resolveHeroTreasureGemLabel(row, gemNames),
      quality: row.quality,
      level: 1,
      exp: 0,
      equippedAmuletId: null,
      socketIndex: null,
      createdAt: nowMs,
      updatedAt: nowMs,
    };
    await repos.wp10.gems.insert(gemRow);
    await dbQuery(
      tx,
      'INSERT INTO p9_wp13_hero_treasure_purchases (player_id, shop_id, period_key, buy_count, cost, purchased_at) VALUES (?, ?, ?, ?, ?, ?)',
      [playerId, row.id, 'lifetime', 1, decision.cost, nowMs],
    );
    const nextSnap = await readSnapshot(tx, ctx, repos, playerId);
    const rewards: Reward[] = [{ type: 'CURRENCY', currencyId: 'instance:gem', currencyLabel: gemRow.name, amount: 1 }];
    const response: HeroTreasureBuyResponse = {
      operate: 'OK',
      id: row.id,
      cost: decision.cost,
      rewards,
      state: buildState(rows, nextSnap, gemNames),
    };
    if (input.requestId) {
      await dbQuery(
        tx,
        `INSERT INTO p9_wp13_hero_treasure_requests (player_id, request_id, response_json, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (player_id, request_id) DO NOTHING`,
        [playerId, input.requestId, JSON.stringify(response), nowMs],
      );
    }
    return response;
  });
}
