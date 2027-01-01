/**
 * Phase 9.5 WP13 国战子系统服务：国家荣耀抽卡（FameHallUI）与幻影部队（NationPhantomCallUI）。
 *
 * 约定：所有写操作在事务内；扣费统一经 chargeRewards（金币写入 p97 消费账本）；
 * 随机抽取统一使用 ctx.nextSeed() 注入权重 roll；时间使用 ctx.now()。
 * 原版证据：FameHallUI.cs / NationPhantomCallUI.cs / NationPhantomUI.cs（见任务单 F-06）。
 */
import { randomUUID } from 'node:crypto';
import {
  NATION_PHANTOM_COOLDOWN_MS,
  NATION_PHANTOM_MAX_PER_CITY,
  applyNationFameFragment,
  arenaSeasonKey,
  canonicalizeHeroGid,
  nationFameRemoveCost,
  nationFameVisibleItems,
  nationPhantomCooldownRemaining,
  nationPhantomCost,
  pickNationFameReward,
  resolveOriginalTreasureReward,
  wp13Num,
  wp13RewardsFromTreasure,
  type Reward,
  type Wp13NationFameChest,
  type Wp13NationFameDrawResponse,
  type Wp13NationFameItem,
  type Wp13NationFameSlot,
  type Wp13NationFameStartResponse,
  type Wp13NationFameStateResponse,
  type Wp13NationPhantom,
  type Wp13NationPhantomStateResponse,
  type Wp13NationPhantomSummonResponse,
  type Wp13TableRow,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { ensureNationRuntimeSchema } from '../db/wp13-nation-runtime.schema.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { grantPremiumGeneralAward } from './hero-systems.js';
import { grantWp10ArtifactInstance } from './wp10-instance-grants.js';
import { settle, chargeRewards, utcDay } from './phase5.js';
import { addPlayerReputationInTransaction } from './player-reputation.js';
import { applyRewards } from './rewards.js';
import {
  dbQuery,
  ensureNationParticipant,
  ensureWp13RequestSchema,
  loadUnifiedNationReputation,
  loadUnifiedNationReputationReadOnly,
  loadWp13Catalog,
  num,
  readWp13Request,
  rowsOf,
  saveWp13Request,
  str,
} from './wp13-guild-nation.js';
import { previewPlayerStateReadOnly } from './player-state.js';

type Row = Wp13TableRow;

const PHANTOM_LIFETIME_MS = 60 * 60 * 1000;

function rowBool(row: Row | null | undefined, key: string, fallback = false): boolean {
  const value = row?.[key];
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const text = value.trim().toLowerCase();
    if (text === 'true' || text === '1' || text === 't') return true;
    if (text === 'false' || text === '0' || text === 'f') return false;
  }
  return fallback;
}

function parseSlots(raw: unknown): Wp13NationFameSlot[] {
  const text = typeof raw === 'string' ? raw : '';
  if (!text) return [];
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => entry as Record<string, unknown>)
      .filter((entry) => typeof entry === 'object' && entry !== null)
      .map((entry) => ({
        slot: Math.max(1, Math.min(9, Math.floor(Number(entry.slot ?? 0)))),
        itemId: Math.max(1, Math.floor(Number(entry.itemId ?? 0))),
        quality: Math.max(0, Math.floor(Number(entry.quality ?? 0))),
        isWhole: entry.isWhole === true,
        param0: Math.max(0, Math.floor(Number(entry.param0 ?? 0))),
        param1: Math.max(0, Math.floor(Number(entry.param1 ?? 0))),
        treasureType: Math.max(0, Math.floor(Number(entry.treasureType ?? 0))),
        fragment: Math.max(0, Math.floor(Number(entry.fragment ?? 0))),
        fragmentMax: Math.max(0, Math.floor(Number(entry.fragmentMax ?? 0))),
      }))
      .filter((slot) => slot.itemId > 0);
  } catch {
    return [];
  }
}

function itemToSlot(slot: number, row: Row): Wp13NationFameSlot {
  return {
    slot,
    itemId: Math.max(1, Math.floor(wp13Num(row, 'id'))),
    quality: Math.max(0, Math.floor(wp13Num(row, 'quality'))),
    isWhole: rowBool(row, 'iswhole'),
    param0: Math.max(0, Math.floor(wp13Num(row, 'param0'))),
    param1: Math.max(0, Math.floor(wp13Num(row, 'param1'))),
    treasureType: Math.max(0, Math.floor(wp13Num(row, 'idtreasure_type'))),
    fragment: Math.max(0, Math.floor(wp13Num(row, 'fragment'))),
    fragmentMax: Math.max(0, Math.floor(wp13Num(row, 'fragment_max'))),
  };
}

function nextRoll(ctx: AppContext): number {
  return (ctx.nextSeed() >>> 0) / 4294967296;
}

function drawPoolSlot(ctx: AppContext, pool: readonly Row[], slot: number): Wp13NationFameSlot {
  const picked = pickNationFameReward(pool, nextRoll(ctx));
  if (!picked) throw appError('INTERNAL_ERROR', '国家荣耀奖池为空');
  return itemToSlot(slot, picked);
}

/**
 * 碎片集齐（finished 由 false → true）或整卡入账时的实际奖励发放。
 * ref: FameHallUI.cs:1201-1226（碎片达 fragment_max 置 finished）、1257-1283（服务端下发 bonus：
 * idtreasure_type=0 → 武将 param0；=36 → 法宝 param0；其余走通用 Treasure 展示）。
 */
async function grantNationFameCompletedItem(
  ctx: AppContext,
  repos: Repositories,
  playerId: string,
  item: { treasureType: number; param0: number; param1: number },
  now: number,
): Promise<Reward | null> {
  if (item.treasureType === 0 && item.param0 > 0) {
    const gid = canonicalizeHeroGid(item.param0);
    const heroName = ctx.tables.heroesById.get(`hero_gen_${gid}`)?.name ?? `武将${item.param0}`;
    const granted = await grantPremiumGeneralAward(
      repos,
      ctx.tables,
      playerId,
      { templateId: item.param0, label: heroName, amount: Math.max(1, item.param1) },
      now,
    );
    return granted.reward;
  }
  if (item.treasureType === 36 && item.param0 > 0) {
    const granted = await grantWp10ArtifactInstance(
      repos,
      ctx.tables,
      playerId,
      item.param0,
      Math.max(1, item.param1),
      now,
    );
    return {
      type: 'CURRENCY',
      currencyId: `wp10_artifact:${granted.templateId}`,
      currencyLabel: granted.name,
      amount: 1,
    };
  }
  const single = resolveOriginalTreasureReward(item.treasureType, item.param1);
  if (!single) return null;
  const applied = await applyRewards(repos, ctx.tables, playerId, [single], now);
  return applied[0] ?? single;
}

/* ------------------------- 国家荣耀抽卡（FameHallUI） --------------------- */

export async function getNationFameState(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13NationFameStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  await ensureNationRuntimeSchema(ctx.db);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  // GET 只读投影：不开启写事务、不锁玩家行、不建 participant 行、不迁移旧军衔/写 player_reputation。
  const exec = ctx.db.db;
  const repos = createRepositories(exec);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const participantRows = await dbQuery(
    exec,
    'SELECT contribution FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?',
    [playerId, seasonKey],
  );
  const contribution = Math.max(0, Math.floor(num(participantRows[0], 'contribution')));
  const reputation = await loadUnifiedNationReputationReadOnly(exec, playerId);
  const itemRows = rowsOf(catalog, 'nation_rank_chest_items');
  const fragmentRows = await dbQuery(
    exec,
    'SELECT * FROM p9_wp13_nation_fame_fragments WHERE player_id = ? AND season_key = ? ORDER BY item_id',
    [playerId, seasonKey],
  );
  const fragmentByItem = new Map(
    fragmentRows.map((row) => [Math.floor(num(row, 'item_id')), row]),
  );
  const chests: Wp13NationFameChest[] = rowsOf(catalog, 'nation_rank_chests')
    .map((row) => {
      const id = Math.max(1, Math.floor(num(row, 'id')));
      const requireRank = Math.max(0, Math.floor(num(row, 'require_rank')));
      const items: Wp13NationFameItem[] = nationFameVisibleItems(itemRows, id).map((item) => {
        const itemId = Math.max(1, Math.floor(num(item, 'id')));
        const fragmentRow = fragmentByItem.get(itemId);
        return {
          id: itemId,
          idChest: id,
          param0: Math.max(0, Math.floor(num(item, 'param0'))),
          param1: Math.max(0, Math.floor(num(item, 'param1'))),
          treasureType: Math.max(0, Math.floor(num(item, 'idtreasure_type'))),
          fragment: Math.max(0, Math.floor(num(item, 'fragment'))),
          fragmentMax: Math.max(0, Math.floor(num(item, 'fragment_max'))),
          isWhole: rowBool(item, 'iswhole'),
          isSpecial: rowBool(item, 'isspecial'),
          isReserve: rowBool(item, 'isreserve'),
          isVisible: rowBool(item, 'isvisible'),
          weight: Math.max(0, Math.floor(num(item, 'weight'))),
          quality: Math.max(0, Math.floor(num(item, 'quality'))),
          fragmentNum: Math.max(0, Math.floor(num(fragmentRow, 'fragment_num'))),
          finished: rowBool(fragmentRow, 'finished'),
        };
      });
      return {
        id,
        cost: Math.max(0, Math.floor(num(row, 'cost'))),
        requireRank,
        desc: Math.max(0, Math.floor(num(row, 'desc'))),
        isOpen: rowBool(row, 'isopen'),
        unlocked: reputation >= requireRank,
        items,
      };
    })
    .sort((a, b) => a.id - b.id);
  const removeCosts = rowsOf(catalog, 'nation_fame_remove_costs')
    .map((row) => ({
      count: Math.max(0, Math.floor(num(row, 'id', wp13Num(row, 'count', 0)))),
      cost: Math.max(0, Math.floor(num(row, 'cost'))),
    }))
    .sort((a, b) => a.count - b.count);
  const fragments = fragmentRows.map((row) => ({
    itemId: Math.max(1, Math.floor(num(row, 'item_id'))),
    fragmentNum: Math.max(0, Math.floor(num(row, 'fragment_num'))),
    fragmentMax: Math.max(0, Math.floor(num(row, 'fragment_max'))),
    finished: rowBool(row, 'finished'),
  }));
  const sessionRows = await dbQuery(
    exec,
    `SELECT * FROM p9_wp13_nation_fame_sessions
     WHERE player_id = ? AND season_key = ? AND status = 'active'
     ORDER BY created_at DESC LIMIT 1`,
    [playerId, seasonKey],
  );
  const sessionRow = sessionRows[0];
  const session = sessionRow
    ? {
        chestId: Math.max(1, Math.floor(num(sessionRow, 'chest_id'))),
        cards: parseSlots(sessionRow.slots_json),
      }
    : null;
  return {
    seasonKey,
    dateKey: utcDay(now),
    reputation,
    contribution,
    gold: Math.max(0, Math.floor(player.gold)),
    chests,
    removeCosts,
    fragments,
    session,
  };
}

export async function startNationFameLottery(
  ctx: AppContext,
  playerId: string,
  chestId: number,
  requestId?: string,
): Promise<Wp13NationFameStartResponse> {
  const catalog = await loadWp13Catalog(ctx);
  await ensureNationRuntimeSchema(ctx.db);
  await ensureWp13RequestSchema(ctx.db);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readWp13Request<Wp13NationFameStartResponse>(
      tx,
      playerId,
      'nation:fame-start',
      requestId,
    );
    if (cached) return cached;
    await ensureNationParticipant(tx, playerId, seasonKey, now);
    const chestRow = rowsOf(catalog, 'nation_rank_chests').find(
      (row) => Math.floor(num(row, 'id')) === Math.floor(chestId),
    );
    if (!chestRow) throw appError('NOT_FOUND', '国家荣耀宝箱不存在');
    if (!rowBool(chestRow, 'isopen')) throw appError('PREREQUISITE_NOT_MET', '该宝箱尚未开放');
    const requireRank = Math.max(0, Math.floor(num(chestRow, 'require_rank')));
    const reputation = await loadUnifiedNationReputation(tx, playerId, now);
    // ref: FameHallUI.cs:613-614,640 按钮解锁条件 nation_reputation >= needrank。
    if (reputation < requireRank) {
      throw appError('PREREQUISITE_NOT_MET', `军衔不足（需要 ${requireRank}，当前 ${reputation}）`);
    }
    const participantRows = await dbQuery(
      tx,
      'SELECT contribution FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?',
      [playerId, seasonKey],
    );
    const contribution = Math.max(0, Math.floor(num(participantRows[0], 'contribution')));
    const activeRows = await dbQuery(
      tx,
      `SELECT id FROM p9_wp13_nation_fame_sessions
       WHERE player_id = ? AND season_key = ? AND status = 'active' LIMIT 1`,
      [playerId, seasonKey],
    );
    if (activeRows.length > 0) {
      throw appError('CONFLICT', '已有进行中的国家荣耀抽卡');
    }
    const cost = Math.max(0, Math.floor(num(chestRow, 'cost')));
    // ref: FameHallUI.cs:663-666,1170 战功不足文案 20975；成功扣 nation_contribution -= cost（:1161）。
    if (contribution < cost) {
      throw appError('INSUFFICIENT_RESOURCES', '所需战功不足。战功和军衔可通过参加每月举行的跨服国战玩法中获取。');
    }
    const pool = nationFameVisibleItems(rowsOf(catalog, 'nation_rank_chest_items'), chestId);
    if (pool.length === 0) throw appError('INTERNAL_ERROR', '国家荣耀奖池为空');
    // ref: FameHallUI.cs:1295-1362 候选卡池 9 槽（id 1..9），每槽从可见奖池按 weight 抽取。
    const slots: Wp13NationFameSlot[] = [];
    for (let slot = 1; slot <= 9; slot += 1) slots.push(drawPoolSlot(ctx, pool, slot));
    const sessionId = randomUUID();
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_nation_fame_sessions
        (id, player_id, season_key, chest_id, slots_json, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?, ?)`,
      [sessionId, playerId, seasonKey, chestId, JSON.stringify(slots), now, now],
    );
    if (cost > 0) {
      await dbQuery(
        tx,
        `UPDATE p9_wp13_nation_participants
         SET contribution = contribution - ?, updated_at = ?
         WHERE player_id = ? AND season_key = ?`,
        [cost, now, playerId, seasonKey],
      );
    }
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const response: Wp13NationFameStartResponse = {
      chestId,
      cost,
      items: slots,
      contribution: Math.max(0, contribution - cost),
      gold: Math.max(0, Math.floor(player.gold)),
      playerState,
    };
    await saveWp13Request(tx, playerId, 'nation:fame-start', requestId, response, now);
    return response;
  });
}

export async function drawNationFameLottery(
  ctx: AppContext,
  playerId: string,
  removecards: readonly number[],
  n: number,
  requestId?: string,
): Promise<Wp13NationFameDrawResponse> {
  const catalog = await loadWp13Catalog(ctx);
  await ensureNationRuntimeSchema(ctx.db);
  await ensureWp13RequestSchema(ctx.db);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  const removed = new Set<number>();
  for (const raw of removecards) {
    const slot = Math.floor(raw);
    if (slot < 1 || slot > 9) throw appError('VALIDATION_ERROR', '弃牌槽位必须在 1..9');
    if (removed.has(slot)) throw appError('VALIDATION_ERROR', '弃牌槽位不能重复');
    removed.add(slot);
  }
  const targetSlot = Math.floor(n);
  if (targetSlot !== -1 && (targetSlot < 1 || targetSlot > 9)) {
    throw appError('VALIDATION_ERROR', '抽牌槽位必须为 -1 或 1..9');
  }
  if (targetSlot >= 1 && removed.has(targetSlot)) {
    throw appError('VALIDATION_ERROR', '抽中槽位不能同时被弃掉');
  }
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readWp13Request<Wp13NationFameDrawResponse>(
      tx,
      playerId,
      'nation:fame-draw',
      requestId,
    );
    if (cached) return cached;
    await ensureNationParticipant(tx, playerId, seasonKey, now);
    const sessionRows = await dbQuery(
      tx,
      `SELECT * FROM p9_wp13_nation_fame_sessions
       WHERE player_id = ? AND season_key = ? AND status = 'active'
       ORDER BY created_at DESC LIMIT 1`,
      [playerId, seasonKey],
    );
    const sessionRow = sessionRows[0];
    if (!sessionRow) throw appError('CONFLICT', '没有进行中的国家荣耀抽卡');
    const chestId = Math.max(1, Math.floor(num(sessionRow, 'chest_id')));
    const slots = parseSlots(sessionRow.slots_json);
    if (slots.length === 0) throw appError('INTERNAL_ERROR', '国家荣耀候选卡池为空');
    const slotIds = new Set(slots.map((slot) => slot.slot));
    for (const slot of removed) {
      if (!slotIds.has(slot)) throw appError('VALIDATION_ERROR', `候选卡槽位 ${slot} 不存在`);
    }
    // ref: FameHallUI.cs:694-712,988-995 仅在弃掉全部 9 张时以 n=-1 触发重抽；其余场景必须指定 1..9 槽位。
    if (targetSlot < 1 && removed.size !== slots.length) {
      throw appError('VALIDATION_ERROR', '随机重抽需弃掉全部 9 张候选卡');
    }
    const goldCost = nationFameRemoveCost(rowsOf(catalog, 'nation_fame_remove_costs'), removed.size);
    // ref: FameHallUI.cs:708-723 / ConsumeUI.cs:89-121：弃牌按 nation_fame_remove_cost.cost 扣金币。
    if (goldCost > 0) {
      await chargeRewards(
        repos,
        playerId,
        [{ type: 'GOLD', amount: goldCost }],
        now,
        { productKind: 'wp13_nation_fame_remove', productRefId: `chest_${chestId}` },
      );
    }
    let chosenSlot = targetSlot;
    let drawn: Wp13NationFameSlot;
    if (chosenSlot < 1) {
      // ref: FameHallUI.cs:988-995,1172-1184,1201-1226 全弃重抽（n=-1）时由服务端随机挑中 9 槽候选之一，
      // 响应 iddraw 为槽位 id（1..9），客户端以 nationrankitemtemps[iddraw] 对应模板结算碎片。
      const index = Math.min(slots.length - 1, Math.floor(nextRoll(ctx) * slots.length));
      chosenSlot = slots[Math.max(0, index)]!.slot;
      drawn = slots.find((slot) => slot.slot === chosenSlot)!;
    } else {
      // ref: FameHallUI.cs:856-863,1228-1253 点选槽位 n 后服务端直接发放该槽候选卡（iddraw=槽位 id），不再重抽。
      const chosen = slots.find((slot) => slot.slot === chosenSlot);
      if (!chosen) throw appError('VALIDATION_ERROR', `候选卡槽位 ${chosenSlot} 不存在`);
      drawn = chosen;
    }
    let reward: Reward | null = null;
    let fragment: { itemId: number; fragmentNum: number; fragmentMax: number; finished: boolean } | null =
      null;
    const existingRows = await dbQuery(
      tx,
      `SELECT fragment_num, finished FROM p9_wp13_nation_fame_fragments
       WHERE player_id = ? AND season_key = ? AND item_id = ?`,
      [playerId, seasonKey, drawn.itemId],
    );
    const wasFinished = existingRows[0] ? rowBool(existingRows[0], 'finished') : false;
    if (drawn.isWhole) {
      // ref: FameHallUI.cs:1201-1214 整卡直接入 nationrankitems；type19=军衔值/声望，type21=战功。
      if (drawn.treasureType === 19) {
        if (drawn.param1 > 0) {
          await addPlayerReputationInTransaction(tx, playerId, drawn.param1, now);
          await dbQuery(
            tx,
            `UPDATE p9_wp13_nation_participants
             SET reputation = reputation + ?, updated_at = ?
             WHERE player_id = ? AND season_key = ?`,
            [drawn.param1, now, playerId, seasonKey],
          );
        }
        reward = resolveOriginalTreasureReward(19, drawn.param1);
      } else if (drawn.treasureType === 21) {
        if (drawn.param1 > 0) {
          await dbQuery(
            tx,
            `UPDATE p9_wp13_nation_participants
             SET contribution = contribution + ?, updated_at = ?
             WHERE player_id = ? AND season_key = ?`,
            [drawn.param1, now, playerId, seasonKey],
          );
        }
        reward = resolveOriginalTreasureReward(21, drawn.param1);
      } else if (drawn.treasureType === 0 || drawn.treasureType === 36) {
        // 整卡武将与法宝与碎片集齐路径统一走 grantNationFameCompletedItem 真实入账，并先校验历史 finished 防重复发放。
        if (!wasFinished && drawn.param0 > 0) {
          reward = await grantNationFameCompletedItem(
            ctx,
            repos,
            playerId,
            { treasureType: drawn.treasureType, param0: drawn.param0, param1: drawn.param1 },
            now,
          );
        }
      } else {
        // 原版整卡按 nationrankitems 的 idtreasure_type 直接入账：优先按原版资源号映射（如 51 → fruit4 黑龙珠），
        // 仅当原版资源号未登记时才回退到 WP13 旧粗映射（50/51/52 → 灵气），避免把龙珠类道具折成灵气。
        const single = resolveOriginalTreasureReward(drawn.treasureType, drawn.param1);
        const candidate: Reward[] = single
          ? [single]
          : wp13RewardsFromTreasure(drawn.treasureType, drawn.param1);
        if (candidate.length > 0) {
          const applied = await applyRewards(repos, ctx.tables, playerId, candidate, now);
          reward = applied[0] ?? candidate[0] ?? null;
        } else if (drawn.param0 > 0 && !wasFinished) {
          reward = await grantNationFameCompletedItem(
            ctx,
            repos,
            playerId,
            { treasureType: drawn.treasureType, param0: drawn.param0, param1: drawn.param1 },
            now,
          );
        }
      }
      // 整卡记录（含无 Reward 通道的将领/法宝卡）写入已获得列表，finished=true。
      await dbQuery(
        tx,
        `INSERT INTO p9_wp13_nation_fame_fragments
          (player_id, season_key, item_id, fragment_num, fragment_max, finished, updated_at)
         VALUES (?, ?, ?, 1, 1, 1, ?)
         ON CONFLICT (player_id, season_key, item_id) DO UPDATE SET
           finished = 1, updated_at = excluded.updated_at`,
        [playerId, seasonKey, drawn.itemId, now],
      );
    } else {
      const fragmentMax = Math.max(1, drawn.fragmentMax);
      const nextFragment = applyNationFameFragment(
        existingRows[0]
          ? {
              fragmentNum: Math.floor(num(existingRows[0], 'fragment_num')),
              finished: wasFinished,
            }
          : null,
        drawn.fragment,
        fragmentMax,
      );
      await dbQuery(
        tx,
        `INSERT INTO p9_wp13_nation_fame_fragments
          (player_id, season_key, item_id, fragment_num, fragment_max, finished, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (player_id, season_key, item_id) DO UPDATE SET
           fragment_num = excluded.fragment_num,
           fragment_max = excluded.fragment_max,
           finished = excluded.finished,
           updated_at = excluded.updated_at`,
        [
          playerId,
          seasonKey,
          drawn.itemId,
          nextFragment.fragmentNum,
          fragmentMax,
          nextFragment.finished ? 1 : 0,
          now,
        ],
      );
      fragment = {
        itemId: drawn.itemId,
        fragmentNum: nextFragment.fragmentNum,
        fragmentMax,
        finished: nextFragment.finished,
      };
      if (nextFragment.finished && !wasFinished) {
        reward = await grantNationFameCompletedItem(
          ctx,
          repos,
          playerId,
          { treasureType: drawn.treasureType, param0: drawn.param0, param1: drawn.param1 },
          now,
        );
      }
    }
    await dbQuery(
      tx,
      `UPDATE p9_wp13_nation_fame_sessions SET status = 'done', updated_at = ? WHERE id = ?`,
      [now, str(sessionRow, 'id')],
    );
    const participantRows = await dbQuery(
      tx,
      'SELECT contribution FROM p9_wp13_nation_participants WHERE player_id = ? AND season_key = ?',
      [playerId, seasonKey],
    );
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const response: Wp13NationFameDrawResponse = {
      slot: chosenSlot,
      itemId: drawn.itemId,
      goldCost,
      isWhole: drawn.isWhole,
      fragment,
      reward,
      contribution: Math.max(0, Math.floor(num(participantRows[0], 'contribution'))),
      gold: Math.max(0, Math.floor(playerState.player.gold)),
      playerState,
    };
    await saveWp13Request(tx, playerId, 'nation:fame-draw', requestId, response, now);
    return response;
  });
}

/* ------------------------------ 幻影部队 --------------------------------- */

function phantomView(row: Row, now?: number): Wp13NationPhantom {
  const expiresAt = Math.max(0, Math.floor(num(row, 'expires_at')));
  const rawStatus = str(row, 'status', 'active');
  const status =
    rawStatus === 'active' && now !== undefined && expiresAt <= now ? 'expired' : rawStatus;
  return {
    id: str(row, 'id'),
    cityId: Math.max(1, Math.floor(num(row, 'city_id'))),
    phantomTimesBefore: Math.max(0, Math.floor(num(row, 'phantom_times_before'))),
    createdAt: Math.max(0, Math.floor(num(row, 'created_at'))),
    expiresAt,
    status,
  };
}

async function ensurePhantomState(
  tx: Parameters<Parameters<AppContext['db']['withTransaction']>[0]>[0],
  playerId: string,
  seasonKey: string,
  now: number,
): Promise<{ phantomTimes: number; nextPhantomTime: number }> {
  await dbQuery(
    tx,
    `INSERT INTO p9_wp13_nation_phantom_state
      (player_id, season_key, phantom_times, next_phantom_time, updated_at)
     VALUES (?, ?, 0, 0, ?)
     ON CONFLICT (player_id, season_key) DO NOTHING`,
    [playerId, seasonKey, now],
  );
  const rows = await dbQuery(
    tx,
    'SELECT * FROM p9_wp13_nation_phantom_state WHERE player_id = ? AND season_key = ?',
    [playerId, seasonKey],
  );
  const row = rows[0];
  return {
    phantomTimes: Math.max(0, Math.floor(num(row, 'phantom_times'))),
    nextPhantomTime: Math.max(0, Math.floor(num(row, 'next_phantom_time'))),
  };
}

export async function getNationPhantomState(
  ctx: AppContext,
  playerId: string,
): Promise<Wp13NationPhantomStateResponse> {
  const catalog = await loadWp13Catalog(ctx);
  await ensureNationRuntimeSchema(ctx.db);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  // GET 只读投影：不开启写事务、不锁玩家行、不 INSERT phantom_state、不 settle 落库体力/建筑/事件/引导。
  const exec = ctx.db.db;
  const repos = createRepositories(exec);
  const player = await repos.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  const stateRows = await dbQuery(
    exec,
    'SELECT * FROM p9_wp13_nation_phantom_state WHERE player_id = ? AND season_key = ?',
    [playerId, seasonKey],
  );
  const state = {
    phantomTimes: Math.max(0, Math.floor(num(stateRows[0], 'phantom_times'))),
    nextPhantomTime: Math.max(0, Math.floor(num(stateRows[0], 'next_phantom_time'))),
  };
  const rows = await dbQuery(
    exec,
    `SELECT * FROM p9_wp13_nation_phantoms
     WHERE owner_player_id = ? AND season_key = ? ORDER BY created_at, id`,
    [playerId, seasonKey],
  );
  const activeRows = rows.filter(
    (row) =>
      str(row, 'status', 'active') === 'active' && Math.floor(num(row, 'expires_at')) > now,
  );
  const cities = rowsOf(catalog, 'nation_city_templates')
    .map((row) => Math.max(1, Math.floor(num(row, 'id'))))
    .filter((cityId) => cityId > 0)
    .sort((a, b) => a - b)
    .map((cityId) => ({
      cityId,
      myCount: activeRows.filter((row) => Math.floor(num(row, 'city_id')) === cityId).length,
      maxCount: NATION_PHANTOM_MAX_PER_CITY,
    }));
  const playerState = await previewPlayerStateReadOnly(repos, ctx.tables, playerId, now);
  return {
    seasonKey,
    phantomTimes: state.phantomTimes,
    nextPhantomTime: state.nextPhantomTime,
    cost: nationPhantomCost(state.phantomTimes),
    cooldownRemainingMs: nationPhantomCooldownRemaining(state.nextPhantomTime, now),
    maxPerCity: NATION_PHANTOM_MAX_PER_CITY,
    cities,
    phantoms: rows.map((row) => phantomView(row, now)),
    gold: Math.max(0, Math.floor(playerState.player.gold)),
    playerState,
  };
}

export async function summonNationPhantom(
  ctx: AppContext,
  playerId: string,
  cityId: number,
  requestId?: string,
): Promise<Wp13NationPhantomSummonResponse> {
  const catalog = await loadWp13Catalog(ctx);
  await ensureNationRuntimeSchema(ctx.db);
  await ensureWp13RequestSchema(ctx.db);
  const now = ctx.now();
  const seasonKey = arenaSeasonKey(now);
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const cached = await readWp13Request<Wp13NationPhantomSummonResponse>(
      tx,
      playerId,
      'nation:phantom-summon',
      requestId,
    );
    if (cached) return cached;
    const cityTemplate = rowsOf(catalog, 'nation_city_templates').find(
      (row) => Math.floor(num(row, 'id')) === Math.floor(cityId),
    );
    if (!cityTemplate) throw appError('NOT_FOUND', '国战城池不存在');
    const state = await ensurePhantomState(tx, playerId, seasonKey, now);
    // ref: NationPhantomCallUI.cs:63-67 / texts#21030 冷却中不可召唤（next_phantom_time 10 分钟）。
    if (state.nextPhantomTime > now) {
      const remaining = nationPhantomCooldownRemaining(state.nextPhantomTime, now);
      throw appError(
        'CONFLICT',
        `召唤幻影部队功能冷却中， 剩余冷却时间：${remaining}ms（幻影部队冷却时间大于10分钟时无法继续召唤幻影部队。）`,
      );
    }
    const existing = await dbQuery(
      tx,
      `SELECT id FROM p9_wp13_nation_phantoms
       WHERE owner_player_id = ? AND season_key = ? AND city_id = ? AND status = 'active' AND expires_at > ?`,
      [playerId, seasonKey, cityId, now],
    );
    // ref: NationPhantomCallUI.cs:71-79 / texts#20959 每城最多 3 个自己的幻影。
    if (existing.length >= NATION_PHANTOM_MAX_PER_CITY) {
      throw appError('CONFLICT', '本城市已存在3个你的幻影部队，无法召唤更多幻影部队。');
    }
    const cost = nationPhantomCost(state.phantomTimes);
    // ref: NationPhantomCallUI.cs:53-73 / ConsumeUI.cs:89-121 / consume_tips#60：召唤扣金币。
    await chargeRewards(
      repos,
      playerId,
      [{ type: 'GOLD', amount: cost }],
      now,
      { productKind: 'wp13_nation_phantom', productRefId: `city_${cityId}` },
    );
    const phantomId = randomUUID();
    const expiresAt = now + PHANTOM_LIFETIME_MS;
    await dbQuery(
      tx,
      `INSERT INTO p9_wp13_nation_phantoms
        (id, owner_player_id, season_key, city_id, phantom_times_before, created_at, expires_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
      [phantomId, playerId, seasonKey, cityId, state.phantomTimes, now, expiresAt],
    );
    const nextTimes = state.phantomTimes + 1;
    const nextPhantomTime = now + NATION_PHANTOM_COOLDOWN_MS;
    await dbQuery(
      tx,
      `UPDATE p9_wp13_nation_phantom_state
       SET phantom_times = ?, next_phantom_time = ?, updated_at = ?
       WHERE player_id = ? AND season_key = ?`,
      [nextTimes, nextPhantomTime, now, playerId, seasonKey],
    );
    const playerState = await settle(repos, ctx.tables, playerId, now);
    const response: Wp13NationPhantomSummonResponse = {
      phantom: {
        id: phantomId,
        cityId,
        phantomTimesBefore: state.phantomTimes,
        createdAt: now,
        expiresAt,
        status: 'active',
      },
      cost,
      phantomTimes: nextTimes,
      nextPhantomTime,
      gold: Math.max(0, Math.floor(playerState.player.gold)),
      playerState,
    };
    await saveWp13Request(tx, playerId, 'nation:phantom-summon', requestId, response, now);
    return response;
  });
}
