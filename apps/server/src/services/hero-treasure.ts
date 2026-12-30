import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql, type SQL } from 'drizzle-orm';
import {
  HERO_TREASURE_EXPECTED_COUNT,
  HERO_TREASURE_GEM_SLOT_BASE_MAX,
  HERO_TREASURE_HERO_TOKEN,
  HERO_TREASURE_TREASURE_TYPE,
  decodeHeroTreasureShopRow,
  heroTreasureServerOpenDays,
  resolveHeroTreasureAvailability,
  resolveHeroTreasureBuy,
  type HeroTreasureBuyRequest,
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
const gemNameCache = new Map<string, Promise<ReadonlyMap<number, string>>>();

function loadHeroShopRows(tablesDir: string): Promise<readonly HeroTreasureShopRow[]> {
  const key = path.resolve(tablesDir, 'wp13-guild-nation.json');
  let cached = shopRowsCache.get(key);
  if (!cached) {
    cached = (async () => {
      const raw = JSON.parse(await readFile(key, 'utf8')) as { tables?: { hero_shops?: Record<string, unknown>[] } };
      const decoded = (raw.tables?.hero_shops ?? []).map(decodeHeroTreasureShopRow).sort((a, b) => a.id - b.id);
      return decoded.length === HERO_TREASURE_EXPECTED_COUNT ? decoded : decoded.slice(0, HERO_TREASURE_EXPECTED_COUNT);
    })();
    shopRowsCache.set(key, cached);
  }
  return cached;
}

function loadGemNames(tablesDir: string): Promise<ReadonlyMap<number, string>> {
  const key = path.resolve(tablesDir, 'wp10-equipment-tech.json');
  let cached = gemNameCache.get(key);
  if (!cached) {
    cached = (async () => {
      const raw = JSON.parse(await readFile(key, 'utf8')) as {
        tables?: {
          gem_templates?: Array<{ id: number; idproperty1?: number }>;
          gem_propertys?: Array<{ id: number; name?: string }>;
        };
      };
      const props = new Map((raw.tables?.gem_propertys ?? []).map((p) => [p.id, p.name ?? '']));
      const out = new Map<number, string>();
      for (const t of raw.tables?.gem_templates ?? []) {
        const prop = t.idproperty1 ? props.get(t.idproperty1) : '';
        out.set(t.id, prop ? `${prop}宝石` : `宝石 ${t.id}`);
      }
      return out;
    })();
    gemNameCache.set(key, cached);
  }
  return cached;
}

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
  let craftMatch = 1;
  try {
    // ref: ChestRoomUI.cs:175 使用 character.craft_match 与 hero_shop.open_time 比较；
    // SCPlayerInfo.craft_match 是跨服争霸届次。wp13 的 idcraft 由 ensureCraftSeasonTx 固定初始化为 1，
    // 因此同时以已记录的不同 season_key 数作为真实届次回退，避免最低门槛 3 永久锁死全部商品。
    const craftRows = await dbQuery(
      exec,
      'SELECT COALESCE(MAX(idcraft), 1) AS m, COUNT(DISTINCT season_key) AS seasons FROM p9_wp13_craft_contexts',
      [],
    );
    craftMatch = Math.max(
      1,
      Math.floor(num(craftRows[0], 'm', 1)),
      Math.floor(num(craftRows[0], 'seasons', 0)),
    );
  } catch {
    craftMatch = 1;
  }
  const purchasedRows = await dbQuery(exec, 'SELECT shop_id FROM p9_wp13_hero_treasure_purchases WHERE player_id = ?', [playerId]);
  const purchasedIds = new Set(purchasedRows.map((r) => Math.floor(num(r, 'shop_id', 0))).filter((id) => id > 0));
  const rawOpen = ctx.serverOpenTime;
  const serverOpenTimeSec = typeof rawOpen === 'number' && Number.isFinite(rawOpen) && rawOpen > 0 ? (rawOpen > 10_000_000_000 ? Math.floor(rawOpen / 1000) : Math.floor(rawOpen)) : null;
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

function buildState(rows: readonly HeroTreasureShopRow[], snap: PlayerSnapshot, rewardNames: ReadonlyMap<number, string>): HeroTreasureState {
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
      rewardLabel: rewardNames.get(row.param1) ?? `宝石 ${row.param1}`,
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
  const [rows, rewardNames] = await Promise.all([loadHeroShopRows(ctx.tables.dir), loadGemNames(ctx.tables.dir)]);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const snap = await readSnapshot(tx, ctx, repos, playerId);
    return buildState(rows, snap, rewardNames);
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
  const [rows, rewardNames] = await Promise.all([loadHeroShopRows(ctx.tables.dir), loadGemNames(ctx.tables.dir)]);
  const row = rows.find((r) => r.id === input.id);
  if (!row || row.treasureType !== HERO_TREASURE_TREASURE_TYPE) throw appError('VALIDATION_ERROR', '商品不存在');

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.players.findByIdForUpdate(playerId);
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
      name: rewardNames.get(row.param1) ?? `宝石 ${row.param1}`,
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
    return { operate: 'OK', id: row.id, cost: decision.cost, rewards, state: buildState(rows, nextSnap, rewardNames) };
  });
}
