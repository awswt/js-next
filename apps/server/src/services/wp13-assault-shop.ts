import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql, type SQL } from 'drizzle-orm';
import {
  INITIAL_MAIN_HERO_DIVINE_SOUL,
  INITIAL_MAIN_HERO_PRACTICE,
  Wp13AssaultShopBuyResponseSchema,
  arenaSeasonKey,
  buildAssaultShopItemViews,
  canonicalizeHeroGid,
  parseWp10InstanceCurrencyId,
  resolveAssaultShopBuy,
  resolveCurrentAssaultShopId,
  resolveTreasureReward,
  type AssaultShopSourceRow,
  type Reward,
  type Wp13AssaultShopBuyRequest,
  type Wp13AssaultShopBuyResponse,
  type Wp13AssaultShopStateResponse,
  type Wp7RewardGrant,
} from '@js/shared';
import { SERVER_ROOT, type LoadedTables } from '../config/table-loader.js';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { ensureAssaultShopSchema } from '../db/wp13-assault-shop.schema.js';
import { AppError, appError } from '../lib/errors.js';
import { grantPremiumGeneralAward } from './hero-systems.js';
import { applyRewards } from './rewards.js';

export interface AssaultShopServiceOptions {
  /** 方案 A：显式指定当期 idassault_shop（运营配置/测试覆盖），默认第 1 期。 */
  assaultShopId?: number | null;
}

const seedRowsCache = new Map<string, Promise<AssaultShopSourceRow[]>>();

async function loadShopRows(ctx: AppContext): Promise<AssaultShopSourceRow[]> {
  const candidates = [
    path.resolve(ctx.tables.dir, 'assault-shop-items.json'),
    path.resolve(SERVER_ROOT, '../../data/tables/seed/assault-shop-items.json'),
  ];
  let chosen = candidates[0]!;
  for (const c of candidates) {
    try {
      await readFile(c, 'utf8');
      chosen = c;
      break;
    } catch {
      // try next candidate
    }
  }
  let cached = seedRowsCache.get(chosen);
  if (!cached) {
    cached = readFile(chosen, 'utf8').then((raw) => {
      const parsed = JSON.parse(raw) as { rows?: AssaultShopSourceRow[] } | AssaultShopSourceRow[];
      return Array.isArray(parsed) ? parsed : (parsed.rows ?? []);
    });
    seedRowsCache.set(chosen, cached);
  }
  return cached;
}

function buildParameterizedSql(text: string, params: readonly unknown[]): SQL {
  const chunks = text.split('?');
  let query: SQL = sql.raw(chunks[0] ?? '');
  for (let index = 0; index < params.length; index += 1) {
    const value = params[index] === undefined ? null : params[index];
    query = sql`${query}${value}${sql.raw(chunks[index + 1] ?? '')}`;
  }
  return query;
}

async function q(
  exec: DbExecutor,
  text: string,
  params: readonly unknown[] = [],
): Promise<Array<Record<string, unknown>>> {
  const rawExec = exec as unknown as {
    execute?: (query: SQL) => Promise<{ rows: Record<string, unknown>[] }>;
    run?: (query: SQL) => Promise<{ rows: Record<string, unknown>[] }>;
  };
  const query = buildParameterizedSql(text, params);
  const res = typeof rawExec.execute === 'function' ? await rawExec.execute(query) : await rawExec.run!(query);
  return res.rows as Array<Record<string, unknown>>;
}

function num(row: Record<string, unknown> | undefined, key: string, fallback = 0): number {
  const v = row?.[key];
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function windowEndsAt(nowMs: number): number {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 0, 0);
}

function rewardToGrantResponse(grant: Wp7RewardGrant): Reward {
  switch (grant.kind) {
    case 'COPPER':
    case 'GOLD':
    case 'SPIRIT':
    case 'STAMINA':
    case 'FRIENDSHIP':
    case 'PLAYER_EXP':
      return { type: grant.kind, amount: grant.amount };
    case 'ITEM':
      return { type: 'ITEM', itemId: grant.key, amount: grant.amount };
    case 'CURRENCY':
    case 'PRACTICE':
    case 'DIVINE_SOUL':
      return { type: 'CURRENCY', amount: grant.amount, currencyId: grant.key, currencyLabel: grant.label };
  }
}

function previewReward(row: { treasureType: number; param0: number; param1: number }): Reward {
  if (row.treasureType === 0) {
    const gid = canonicalizeHeroGid(row.param0);
    return { type: 'CURRENCY', amount: row.param1, currencyId: `hero:hero_gen_${gid}`, currencyLabel: `武将${gid}` };
  }
  const resolved = resolveTreasureReward(row.treasureType, Math.max(1, row.param1), row.param0 || undefined);
  if (resolved.ok) return rewardToGrantResponse(resolved.grant);
  return { type: 'CURRENCY', amount: Math.max(1, row.param1), currencyId: 'assault_reward', currencyLabel: '强袭奖励' };
}

async function applyOneGrant(
  repos: Repositories,
  tables: LoadedTables,
  playerId: string,
  grant: Wp7RewardGrant,
  now: number,
): Promise<Reward> {
  if (grant.kind === 'CURRENCY' && !parseWp10InstanceCurrencyId(grant.key)) {
    await repos.wp7.currencies.add(playerId, grant.key, grant.amount, now);
    return rewardToGrantResponse(grant);
  }
  if (grant.kind === 'PRACTICE' || grant.kind === 'DIVINE_SOUL') {
    const current = await repos.mainHero.getCurrencies(playerId);
    const practice = (current?.practice ?? INITIAL_MAIN_HERO_PRACTICE) + (grant.kind === 'PRACTICE' ? grant.amount : 0);
    const divineSoul = (current?.divineSoul ?? INITIAL_MAIN_HERO_DIVINE_SOUL) + (grant.kind === 'DIVINE_SOUL' ? grant.amount : 0);
    await repos.mainHero.upsertCurrencies(playerId, practice, divineSoul, now);
    return rewardToGrantResponse(grant);
  }
  const reward = rewardToGrantResponse(grant);
  await applyRewards(repos, tables, playerId, [reward], now);
  return reward;
}

async function ensureProfileRow(
  tx: DbExecutor,
  playerId: string,
  seasonKey: string,
  now: number,
): Promise<{ score: number }> {
  await q(
    tx,
    `INSERT INTO p9_wp13_assault_profiles
     (player_id, season_key, max_level, score, stamina, double_remaining, battles_today, last_reset_date, claimed_daily_date, updated_at)
     VALUES (?, ?, 1, 0, 10, 0, 0, NULL, NULL, ?)
     ON CONFLICT (player_id, season_key) DO NOTHING`,
    [playerId, seasonKey, now],
  );
  const lock = ''
  const rows = await q(tx, `SELECT score FROM p9_wp13_assault_profiles WHERE player_id = ? AND season_key = ?${lock}`, [playerId, seasonKey]);
  return { score: Math.max(0, Math.floor(num(rows[0], 'score', 0))) };
}

async function syncShopWallet(
  tx: DbExecutor,
  playerId: string,
  seasonKey: string,
  groupId: number,
  now: number,
): Promise<{ cumulativeScore: number; shopScore: number; windowKey: string }> {
  const profile = await ensureProfileRow(tx, playerId, seasonKey, now);
  const lock = '';
  const existing = await q(
    tx,
    `SELECT shop_score, period_score FROM p9_wp13_assault_shop_state WHERE player_id = ? AND season_key = ?${lock}`,
    [playerId, seasonKey],
  );
  const windowKey = `${seasonKey}:g${groupId}`;
  if (existing.length === 0) {
    await q(
      tx,
      `INSERT INTO p9_wp13_assault_shop_state (player_id, season_key, group_id, period_key, period_score, shop_score, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (player_id, season_key) DO NOTHING`,
      [playerId, seasonKey, groupId, windowKey, profile.score, profile.score, now],
    );
    return { cumulativeScore: profile.score, shopScore: profile.score, windowKey };
  }
  const prevPeriod = Math.max(0, Math.floor(num(existing[0], 'period_score', 0)));
  const prevShop = Math.max(0, Math.floor(num(existing[0], 'shop_score', 0)));
  const delta = Math.max(0, profile.score - prevPeriod);
  const nextShop = prevShop + delta;
  await q(
    tx,
    `UPDATE p9_wp13_assault_shop_state SET group_id = ?, period_key = ?, period_score = ?, shop_score = ?, updated_at = ?
     WHERE player_id = ? AND season_key = ?`,
    [groupId, windowKey, profile.score, nextShop, now, playerId, seasonKey],
  );
  return { cumulativeScore: profile.score, shopScore: nextShop, windowKey };
}

export async function getAssaultShopState(
  ctx: AppContext,
  playerId: string,
  now: number = ctx.now(),
  options: AssaultShopServiceOptions = {},
): Promise<Wp13AssaultShopStateResponse> {
  await ensureAssaultShopSchema(ctx.db);
  const rows = await loadShopRows(ctx);
  const groupId = resolveCurrentAssaultShopId(rows, options.assaultShopId);
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const wallet = await syncShopWallet(tx, playerId, seasonKey, groupId, now);
    const purch = await q(
      tx,
      `SELECT item_row_id, buy_count FROM p9_wp13_assault_shop_purchases
       WHERE player_id = ? AND window_key = ? AND group_id = ?`,
      [playerId, wallet.windowKey, groupId],
    );
    const boughtMap = new Map<number, number>();
    for (const r of purch) boughtMap.set(Math.floor(num(r, 'item_row_id')), Math.max(0, Math.floor(num(r, 'buy_count'))));
    const rawGroups = buildAssaultShopItemViews(rows, {
      assaultShopId: groupId,
      currentLevel: player.level,
      currentScore: wallet.shopScore,
      boughtById: boughtMap,
    });
    return {
      windowKey: wallet.windowKey,
      windowEndsAt: windowEndsAt(now),
      assaultScore: wallet.shopScore,
      score: wallet.cumulativeScore,
      groups: rawGroups.map((g) => ({
        quality: g.quality,
        items: g.items.map((it) => ({ ...it, rewardPreview: previewReward(it) })),
      })),
    };
  });
}

export async function buyAssaultShopItem(
  ctx: AppContext,
  playerId: string,
  body: Wp13AssaultShopBuyRequest,
  now: number = ctx.now(),
  options: AssaultShopServiceOptions = {},
): Promise<Wp13AssaultShopBuyResponse> {
  await ensureAssaultShopSchema(ctx.db);
  const rows = await loadShopRows(ctx);
  const groupId = resolveCurrentAssaultShopId(rows, options.assaultShopId);
  const groupRows = rows.filter((r) => Math.floor(Number(r.idassault_shop)) === groupId);
  const seasonKey = arenaSeasonKey(now);

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    if (body.requestId) {
      const prior = await q(
        tx,
        `SELECT response_json FROM p9_wp13_assault_shop_requests WHERE player_id = ? AND request_id = ?`,
        [playerId, body.requestId],
      );
      if (prior[0]?.response_json) {
        return Wp13AssaultShopBuyResponseSchema.parse(JSON.parse(String(prior[0].response_json)));
      }
    }
    const wallet = await syncShopWallet(tx, playerId, seasonKey, groupId, now);
    const itemNorm = buildAssaultShopItemViews(groupRows, {
      assaultShopId: groupId,
      currentLevel: player.level,
      currentScore: wallet.shopScore,
    }).flatMap((g) => g.items).find((it) => it.id === body.itemId);
    if (!itemNorm) throw appError('SHOP_ITEM_UNAVAILABLE', '当期商店不存在该商品');

    const boughtRows = await q(
      tx,
      `SELECT buy_count FROM p9_wp13_assault_shop_purchases
       WHERE player_id = ? AND window_key = ? AND group_id = ? AND item_row_id = ?`,
      [playerId, wallet.windowKey, groupId, body.itemId],
    );
    const gotInWindow = boughtRows.length > 0 ? Math.max(0, Math.floor(num(boughtRows[0], 'buy_count', 0))) : 0;
    const check = resolveAssaultShopBuy(groupRows, body.itemId, body.count, gotInWindow, wallet.shopScore, player.level);
    if (!check.ok) {
      if (check.reason === 'VALIDATION_ERROR') throw appError('VALIDATION_ERROR', check.message);
      if (check.reason === 'NOT_FOUND') throw appError('SHOP_ITEM_UNAVAILABLE', check.message);
      if (check.reason === 'INSUFFICIENT_RESOURCES') throw appError('INSUFFICIENT_RESOURCES', check.message);
      // ref: AssaultShopUI.cs:279-283 cs_assault_shop_buy(id, 10u) 超限购与单买超限状态码区分，code 同为 SHOP_LIMIT_REACHED
      if (check.reason === 'SHOP_LIMIT_REACHED') {
        throw new AppError('SHOP_LIMIT_REACHED', check.message, body.count === 10 ? 400 : 409);
      }
      throw new AppError('PREREQUISITE_NOT_MET', check.message, 403);
    }

    const nextShopScore = wallet.shopScore - check.totalCost;
    await q(
      tx,
      `UPDATE p9_wp13_assault_shop_state SET shop_score = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [nextShopScore, now, playerId, seasonKey],
    );
    await q(
      tx,
      `INSERT INTO p9_wp13_assault_shop_purchases
       (player_id, season_key, window_key, group_id, item_row_id, buy_count, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (player_id, window_key, group_id, item_row_id)
       DO UPDATE SET buy_count = buy_count + excluded.buy_count, updated_at = excluded.updated_at`,
      [playerId, seasonKey, wallet.windowKey, groupId, body.itemId, body.count, now],
    );

    const rewards: Reward[] = [];
    const totalAmount = check.item.param1 * body.count;
    if (check.item.treasureType === 0) {
      const label = `强袭武将 ${check.item.param0}`;
      const granted = await grantPremiumGeneralAward(repos, ctx.tables, playerId, {
        templateId: check.item.param0,
        label,
        amount: totalAmount,
      }, now);
      rewards.push(granted.reward);
    } else {
      const resolved = resolveTreasureReward(check.item.treasureType, totalAmount, check.item.param0 || undefined);
      if (!resolved.ok) throw appError('SHOP_ITEM_UNAVAILABLE', resolved.reason);
      rewards.push(await applyOneGrant(repos, ctx.tables, playerId, resolved.grant, now));
    }

    const remaining = check.item.purchaseLimit === 0 ? null : Math.max(0, check.item.purchaseLimit - check.newGot);
    const response: Wp13AssaultShopBuyResponse = {
      operate: 'OK',
      itemId: body.itemId,
      count: body.count,
      cost: check.totalCost,
      rewards,
      assaultScore: nextShopScore,
      remaining,
    };
    if (body.requestId) {
      await q(
        tx,
        `INSERT INTO p9_wp13_assault_shop_requests (player_id, request_id, response_json, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (player_id, request_id) DO NOTHING`,
        [playerId, body.requestId, JSON.stringify(response), now],
      );
    }
    return response;
  });
}