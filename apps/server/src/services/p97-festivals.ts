/**
 * P9.7 WP17 authoritative festival services.
 *
 * All draw rolls, free quota checks, gold deductions, milestone claims, shop
 * exchanges and recharge-chest settlements run inside one locked transaction
 * using `ctx.now()`. Persistence reuses the WP14B event-claim/reward ledgers.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import {
  FRIENDSHIP_CAP,
  PAYMENT_DISABLED_REASON,
  P97FestivalsConfigSchema,
  P97_LEGACY_EVENT_MAP,
  P97_RECHARGE_CENTS_PER_GOLD,
  advanceOnlineCounter,
  rechargeCentsToGold,
  buildP97ChristmasRechargeTiers,
  buildP97ChristmasShopReward,
  buildP97ChristmasSpecialTiers,
  buildP97ChristmasTiers,
  buildP97CnySpecialTiers,
  buildP97PoolItems,
  createSeededRng,
  makeRawReward,
  p97ChristmasShopCurrency,
  p97ChristmasShopCurrencyId,
  p97ChristmasWaveIds,
  p97CnyWaveIds,
  p97DrawCostGold,
  p97FreeDraws,
  p97RewardsToApplied,
  resolveP97EventWindows,
  selectP97DrawItem,
  utcDateKey,
  wp14bPickWeightedIndex,
  type EventClaimResponse,
  type P97ChristmasRechargeClaimRequest,
  type P97ChristmasRechargeClaimResponse,
  type P97ChristmasShopPurchaseRequest,
  type P97ChristmasShopPurchaseResponse,
  type P97FestivalDrawRequest,
  type P97FestivalDrawResponse,
  type P97FestivalDrawResult,
  type P97FestivalEventKey,
  type P97FestivalPoolItem,
  type P97FestivalStateQuery,
  type P97FestivalTier,
  type P97FestivalTierClaimRequest,
  type P97FestivalTierClaimResponse,
  type P97FestivalWave,
  type P97FestivalWindow,
  type P97FestivalWindowOverride,
  type P97FestivalsConfig,
  type P97FestivalsStateResponse,
  type P97LegacyFestivalKey,
  type Wp14bRawReward,
} from '@js/shared';
import { SERVER_ROOT } from '../config/table-loader.js';
import type { AppContext } from '../context.js';
import type { DbExecutor } from '../db/client.js';
import {
  createP97PaymentRepository,
  ensureP97PaymentSchema,
} from '../db/p97-payment-events.schema.js';
import { createRepositories } from '../db/repositories.js';
import { addPlayerReputationInTransaction } from './player-reputation.js';
import {
  p9Wp14bEventClaims,
  p9Wp14bRewardLedger,
  p9Wp14bSocialProfiles,
  players,
  type P9Wp14bEventClaimRow,
  type P9Wp14bSocialProfileRow,
  type PlayerRow,
} from '../db/schema.js';
import { appError } from '../lib/errors.js';
import { chargeRewards, settle } from './phase5.js';
import {
  getEventWindowOverride,
  isPaymentChannelsEnabled,
} from './p97-payment-channels.js';
import { applyRewards } from './rewards.js';

const CONFIG_CACHE = new Map<string, Promise<P97FestivalsConfig>>();
/** 法币分与原版充值元宝换算比例（10 分 = 1 元宝），与 WP18 累充口径一致。 */
export { P97_RECHARGE_CENTS_PER_GOLD };

function first<T>(rows: readonly T[]): T | null {
  return rows[0] ?? null;
}

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
    const record = current as { code?: unknown; cause?: unknown };
    if (
      record.code === 'SQLITE_CONSTRAINT_UNIQUE' ||
      record.code === '23505' ||
      (typeof record.code === 'string' && record.code.includes('CONSTRAINT_UNIQUE'))
    ) {
      return true;
    }
    current = record.cause;
  }
  return error instanceof Error && /unique constraint/i.test(error.message);
}

async function resolveConfigPath(tablesDir: string): Promise<string> {
  const candidates = [
    path.join(tablesDir, 'p97-festivals.json'),
    path.resolve(SERVER_ROOT, '../../data/tables/seed/p97-festivals.json'),
  ];
  for (const candidate of candidates) {
    try {
      await readFile(candidate, 'utf8');
      return candidate;
    } catch {
      // try next candidate
    }
  }
  throw appError('INTERNAL_ERROR', '未找到 P9.7 节日活动配置 p97-festivals.json');
}

export function loadP97FestivalsConfig(tablesDir: string): Promise<P97FestivalsConfig> {
  const cached = CONFIG_CACHE.get(tablesDir);
  if (cached) return cached;
  const pending = resolveConfigPath(tablesDir)
    .then(async (file) =>
      P97FestivalsConfigSchema.parse(JSON.parse(await readFile(file, 'utf8')) as unknown),
    )
    .catch((error: unknown) => {
      CONFIG_CACHE.delete(tablesDir);
      throw error;
    });
  CONFIG_CACHE.set(tablesDir, pending);
  return pending;
}

async function readPlayer(tx: DbExecutor, playerId: string): Promise<PlayerRow | null> {
  return first(await tx.select().from(players).where(eq(players.id, playerId)).limit(1));
}

async function requirePlayer(tx: DbExecutor, playerId: string): Promise<PlayerRow> {
  const player = await readPlayer(tx, playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在', { playerId });
  return player;
}

async function ensureSocialProfile(
  tx: DbExecutor,
  player: PlayerRow,
  now: number,
): Promise<P9Wp14bSocialProfileRow> {
  const existing = first(
    await tx
      .select()
      .from(p9Wp14bSocialProfiles)
      .where(eq(p9Wp14bSocialProfiles.playerId, player.id))
      .limit(1),
  );
  const base = existing
    ? {
        dateKey: existing.onlineDateKey,
        seconds: existing.onlineSecondsToday,
        lastSeenAt: existing.lastOnlineAt,
      }
    : {
        dateKey: utcDateKey(player.createdAt),
        seconds: 0,
        lastSeenAt: player.createdAt,
      };
  const online = advanceOnlineCounter(base, now, player.createdAt);
  if (!existing) {
    await tx
      .insert(p9Wp14bSocialProfiles)
      .values({
        playerId: player.id,
        reputation: 0,
        friendExp: 0,
        friendLotteryLevel: 1,
        friendChestLevel: 1,
        totalCheckins: player.checkinStreak,
        onlineSecondsToday: online.seconds,
        onlineDateKey: online.dateKey,
        lastOnlineAt: online.lastSeenAt,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoNothing();
    const inserted = first(
      await tx
        .select()
        .from(p9Wp14bSocialProfiles)
        .where(eq(p9Wp14bSocialProfiles.playerId, player.id))
        .limit(1),
    );
    if (!inserted) throw appError('INTERNAL_ERROR', '节日活动档案初始化失败');
    return inserted;
  }
  if (
    existing.onlineSecondsToday === online.seconds &&
    existing.onlineDateKey === online.dateKey &&
    existing.lastOnlineAt === online.lastSeenAt
  ) {
    return existing;
  }
  const next: P9Wp14bSocialProfileRow = {
    ...existing,
    onlineSecondsToday: online.seconds,
    onlineDateKey: online.dateKey,
    lastOnlineAt: online.lastSeenAt,
    updatedAt: now,
  };
  await tx
    .update(p9Wp14bSocialProfiles)
    .set({
      onlineSecondsToday: next.onlineSecondsToday,
      onlineDateKey: next.onlineDateKey,
      lastOnlineAt: next.lastOnlineAt,
      updatedAt: now,
    })
    .where(eq(p9Wp14bSocialProfiles.playerId, player.id));
  return next;
}

function profileView(
  row: P9Wp14bSocialProfileRow,
  player: PlayerRow,
): EventClaimResponse['profile'] {
  return {
    playerId: row.playerId,
    reputation: row.reputation,
    friendExp: row.friendExp,
    friendLotteryLevel: row.friendLotteryLevel,
    friendChestLevel: row.friendChestLevel,
    totalCheckins: Math.max(row.totalCheckins, player.checkinStreak),
    onlineSecondsToday: row.onlineSecondsToday,
    onlineDateKey: row.onlineDateKey,
    friendship: player.friendship,
    friendshipCap: FRIENDSHIP_CAP,
    updatedAt: row.updatedAt,
  };
}

async function loadOverrides(
  ctx: AppContext,
  now: number,
): Promise<P97FestivalWindowOverride[]> {
  const keys: readonly P97FestivalEventKey[] = [
    'festival_lottery',
    'cny_lottery',
    'christmas',
  ];
  const result: P97FestivalWindowOverride[] = [];
  for (const eventKey of keys) {
    const row = await getEventWindowOverride(ctx, eventKey);
    if (!row) continue;
    const parsedWave = row.waveId === null ? undefined : Number(row.waveId);
    const waveId =
      parsedWave !== undefined && Number.isInteger(parsedWave) && parsedWave > 0
        ? parsedWave
        : undefined;
    const startsAt = row.startsAt ?? now;
    const endsAt = row.endsAt ?? Math.max(now, startsAt) + 7 * 86_400_000;
    result.push({
      eventKey,
      enabled: row.enabled,
      startsAt,
      endsAt,
      ...(waveId !== undefined ? { waveId } : {}),
    });
  }
  return result;
}

async function windowsFor(
  ctx: AppContext,
  config: P97FestivalsConfig,
  now: number,
): Promise<P97FestivalWindow[]> {
  const overrides = await loadOverrides(ctx, now);
  return resolveP97EventWindows(config.tables, now, overrides);
}

function activeWindow(
  windows: readonly P97FestivalWindow[],
  eventKey: P97FestivalEventKey,
): P97FestivalWindow {
  const window = windows.find((entry) => entry.eventKey === eventKey);
  if (!window) throw appError('INTERNAL_ERROR', `缺少 ${eventKey} 活动窗口`);
  return window;
}

function claimEventKey(
  eventKey: P97FestivalEventKey,
  purpose: 'draw' | 'tier' | 'legacy' | 'shop' | 'recharge',
): string {
  return `p97:${eventKey}:${purpose}`;
}

async function listClaims(
  tx: DbExecutor,
  playerId: string,
  eventKey: string,
  periodKey: string,
): Promise<P9Wp14bEventClaimRow[]> {
  return tx
    .select()
    .from(p9Wp14bEventClaims)
    .where(
      and(
        eq(p9Wp14bEventClaims.playerId, playerId),
        eq(p9Wp14bEventClaims.eventKey, eventKey),
        eq(p9Wp14bEventClaims.periodKey, periodKey),
      ),
    );
}

function drawSlotNumber(slotKey: string): number {
  const parsed = Number(slotKey.slice('draw:'.length));
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
}

function drawRows(rows: readonly P9Wp14bEventClaimRow[]): P9Wp14bEventClaimRow[] {
  return rows
    .filter((row) => row.slotKey.startsWith('draw:'))
    .sort((a, b) => drawSlotNumber(a.slotKey) - drawSlotNumber(b.slotKey));
}

function tierRowsFor(
  tables: P97FestivalsConfig['tables'],
  eventKey: P97FestivalEventKey,
  waveId: number,
): Array<{
  tierId: number;
  requiredDraws: number;
  title: string;
  rawRewards: Wp14bRawReward[];
}> {
  if (eventKey === 'cny_lottery') return buildP97CnySpecialTiers(tables, waveId);
  if (eventKey === 'christmas') {
    return [
      ...buildP97ChristmasTiers(tables, waveId),
      ...buildP97ChristmasSpecialTiers(tables, waveId),
    ];
  }
  return [];
}

interface InsertRewardClaimInput {
  eventKey: string;
  periodKey: string;
  slotKey: string;
  sourceTable: string;
  rawRewards: readonly Wp14bRawReward[];
  message: string;
}

async function insertRewardClaim(
  tx: DbExecutor,
  ctx: AppContext,
  player: PlayerRow,
  profile: P9Wp14bSocialProfileRow,
  now: number,
  input: InsertRewardClaimInput,
): Promise<EventClaimResponse> {
  const rawRewards = input.rawRewards.map((reward) => ({ ...reward }));
  const applied = p97RewardsToApplied(rawRewards);
  let inserted: { id: number }[];
  try {
    inserted = await tx
      .insert(p9Wp14bEventClaims)
      .values({
        playerId: player.id,
        eventKey: input.eventKey,
        periodKey: input.periodKey,
        slotKey: input.slotKey,
        sourceTable: input.sourceTable,
        rawRewardsJson: JSON.stringify(rawRewards),
        appliedRewardsJson: JSON.stringify(applied),
        createdAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: p9Wp14bEventClaims.id });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw appError('EVENT_ALREADY_CLAIMED', '该奖励已领取', {
        eventKey: input.eventKey,
        periodKey: input.periodKey,
        slotKey: input.slotKey,
      });
    }
    throw error;
  }
  if (inserted.length === 0) {
    throw appError('EVENT_ALREADY_CLAIMED', '该奖励已领取', {
      eventKey: input.eventKey,
      periodKey: input.periodKey,
      slotKey: input.slotKey,
    });
  }

  const reputationGained = rawRewards
    .filter((reward) => reward.treasureType === 18)
    .reduce((sum, reward) => sum + reward.amount, 0);
  const friendExpGained = rawRewards
    .filter((reward) => reward.treasureType === 67)
    .reduce((sum, reward) => sum + reward.amount, 0);
  const canonicalReputation = await addPlayerReputationInTransaction(tx, player.id, reputationGained, now);
  const rewardProfile: P9Wp14bSocialProfileRow = {
    ...profile,
    reputation: canonicalReputation,
    friendExp: profile.friendExp + friendExpGained,
    updatedAt: now,
  };
  const updatedProfile: P9Wp14bSocialProfileRow = {
    ...rewardProfile,
    totalCheckins: Math.max(profile.totalCheckins, player.checkinStreak),
  };
  await tx
    .update(p9Wp14bSocialProfiles)
    .set({
      reputation: 0,
      friendExp: updatedProfile.friendExp,
      totalCheckins: updatedProfile.totalCheckins,
      updatedAt: now,
    })
    .where(eq(p9Wp14bSocialProfiles.playerId, player.id));

  const repos = createRepositories(tx);
  await applyRewards(repos, ctx.tables, player.id, applied, now);
  if (applied.some((reward) => reward.type === 'FRIENDSHIP')) {
    const fresh = await repos.players.findByIdForUpdate(player.id);
    if (fresh && fresh.friendship > FRIENDSHIP_CAP) {
      await repos.players.update(player.id, {
        friendship: FRIENDSHIP_CAP,
        updatedAt: now,
      });
    }
  }
  await tx
    .insert(p9Wp14bRewardLedger)
    .values({
      playerId: player.id,
      claimKey: `${input.eventKey}:${input.periodKey}:${input.slotKey}`,
      sourceKey: input.eventKey,
      rawRewardsJson: JSON.stringify(rawRewards),
      appliedRewardsJson: JSON.stringify(applied),
      reputationDelta: reputationGained,
      friendExpDelta: friendExpGained,
      createdAt: now,
    })
    .onConflictDoNothing();
  const playerState = await settle(repos, ctx.tables, player.id, now);
  const settledPlayer = (await readPlayer(tx, player.id)) ?? player;
  return {
    eventKey: input.eventKey,
    periodKey: input.periodKey,
    slotKey: input.slotKey,
    message: input.message,
    rawRewards,
    rewards: applied,
    reputationGained,
    friendExpGained,
    profile: profileView(updatedProfile, settledPlayer),
    playerState,
  };
}

async function pickChristmasExtra(
  ctx: AppContext,
  config: P97FestivalsConfig,
  waveId: number,
  rng: ReturnType<typeof createSeededRng>,
): Promise<P97FestivalPoolItem | null> {
  const extras = buildP97PoolItems(config.tables, 'christmas', waveId).filter(
    (row) => row.special && row.itemId < 5000,
  );
  if (extras.length === 0) return null;
  const index = wp14bPickWeightedIndex(
    extras.map((row) => row.chance),
    rng.next(),
  );
  return index >= 0 ? extras[index]! : null;
}

async function insertLegacyMarker(
  tx: DbExecutor,
  playerId: string,
  legacyKey: P97LegacyFestivalKey,
  eventKey: P97FestivalEventKey,
  periodKey: string,
  now: number,
): Promise<void> {
  const inserted = await tx
    .insert(p9Wp14bEventClaims)
    .values({
      playerId,
      eventKey: claimEventKey(eventKey, 'legacy'),
      periodKey,
      slotKey: `legacy:${legacyKey}`,
      sourceTable: 'p97-festivals',
      rawRewardsJson: '[]',
      appliedRewardsJson: '[]',
      createdAt: now,
    })
    .onConflictDoNothing()
    .returning({ id: p9Wp14bEventClaims.id });
  if (inserted.length === 0) {
    throw appError('EVENT_ALREADY_CLAIMED', '该活动奖励已领取');
  }
}

interface PerformDrawOptions {
  requireFree?: boolean;
  legacyKey?: P97LegacyFestivalKey;
  responseEventKey?: string;
}

async function performDraw(
  ctx: AppContext,
  playerId: string,
  eventKey: P97FestivalEventKey,
  request: P97FestivalDrawRequest,
  options: PerformDrawOptions = {},
): Promise<P97FestivalDrawResponse> {
  const config = await loadP97FestivalsConfig(ctx.tables.dir);
  const now = ctx.now();
  const windows = await windowsFor(ctx, config, now);
  const window = activeWindow(windows, eventKey);
  if (!window.open) {
    throw appError('EVENT_EXPIRED', `${window.label}当前未开放`);
  }
  if (request.waveId !== undefined && request.waveId !== window.waveId) {
    throw appError('EVENT_EXPIRED', '指定波次当前未开放');
  }
  const waveId = window.waveId;
  if (!buildP97PoolItems(config.tables, eventKey, waveId).some((item) => !item.special)) {
    throw appError('EVENT_NOT_FOUND', `未找到 ${eventKey} 波次 ${waveId} 奖池`);
  }

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    let player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    let profile = await ensureSocialProfile(tx, player, now);
    const legacyEventKey = claimEventKey(eventKey, 'legacy');
    if (options.legacyKey) {
      const existingLegacy = await listClaims(tx, playerId, legacyEventKey, window.periodKey);
      if (existingLegacy.length > 0) {
        throw appError('EVENT_ALREADY_CLAIMED', '该活动奖励已领取');
      }
    }

    const existingDraws = drawRows(
      await listClaims(tx, playerId, claimEventKey(eventKey, 'draw'), window.periodKey),
    );
    const totalBefore = existingDraws.length;
    const freeQuota = p97FreeDraws(config.tables, eventKey, waveId);
    const freeRemainingBefore = Math.max(0, freeQuota - Math.min(totalBefore, freeQuota));
    const count = request.count;
    const freeInBatch = Math.min(count, freeRemainingBefore);
    if (options.requireFree && freeInBatch < count) {
      throw appError('EVENT_ALREADY_CLAIMED', '本期免费次数已使用');
    }
    const paidCount = count - freeInBatch;
    const goldSpent = paidCount * p97DrawCostGold(config.tables, eventKey, waveId);
    if (goldSpent > 0) {
      await chargeRewards(repos, playerId, [{ type: 'GOLD', amount: goldSpent }], now);
      player = (await repos.players.findByIdForUpdate(playerId)) ?? player;
    }

    if (options.legacyKey) {
      await insertLegacyMarker(
        tx,
        playerId,
        options.legacyKey,
        eventKey,
        window.periodKey,
        now,
      );
    }

    const nextSlot = existingDraws.reduce((max, row) => Math.max(max, drawSlotNumber(row.slotKey)), 0);
    const results: P97FestivalDrawResult[] = [];
    const allRawRewards: Wp14bRawReward[] = [];
    const insertedSlots: string[] = [];

    for (let index = 0; index < count; index += 1) {
      const rng = createSeededRng(ctx.nextSeed());
      const picked = selectP97DrawItem(
        config.tables,
        eventKey,
        waveId,
        player.level,
        totalBefore + index,
        rng.next(),
      );
      if (!picked) throw appError('INTERNAL_ERROR', '节日抽奖奖池为空');
      const rawRewards: Wp14bRawReward[] = [
        makeRawReward(picked.treasureType, picked.amount, picked.param0),
      ];
      if (eventKey === 'christmas') {
        const extra = await pickChristmasExtra(ctx, config, waveId, rng);
        if (extra) rawRewards.push(makeRawReward(extra.treasureType, extra.amount, extra.param0));
      }
      const rewards = p97RewardsToApplied(rawRewards);
      const slotKey = `draw:${nextSlot + index + 1}`;
      insertedSlots.push(slotKey);
      results.push({
        itemId: picked.itemId,
        waveId,
        title: picked.label,
        rawRewards,
        rewards,
      });
      allRawRewards.push(...rawRewards);
    }

    if (insertedSlots.length > 0) {
      try {
        await tx.insert(p9Wp14bEventClaims).values(
          results.map((result, index) => {
            const raw = result.rawRewards;
            const applied = result.rewards;
            return {
              playerId,
              eventKey: claimEventKey(eventKey, 'draw'),
              periodKey: window.periodKey,
              slotKey: insertedSlots[index]!,
              sourceTable:
                eventKey === 'cny_lottery'
                  ? 'chinese_new_year_lottery_items'
                  : eventKey === 'christmas'
                    ? 'christmas_lottery_items'
                    : 'festival_lottery_item_templates',
              rawRewardsJson: JSON.stringify(raw),
              appliedRewardsJson: JSON.stringify(applied),
              createdAt: now,
            };
          }),
        );
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw appError('EVENT_ALREADY_CLAIMED', '抽奖次数冲突，请重试');
        }
        throw error;
      }
    }

    const combinedRaw = allRawRewards.map((reward) => ({ ...reward }));
    const combinedApplied = p97RewardsToApplied(combinedRaw);
    const reputationGained = combinedRaw
      .filter((reward) => reward.treasureType === 18)
      .reduce((sum, reward) => sum + reward.amount, 0);
    const friendExpGained = combinedRaw
      .filter((reward) => reward.treasureType === 67)
      .reduce((sum, reward) => sum + reward.amount, 0);
    await applyRewards(repos, ctx.tables, playerId, combinedApplied, now);
    if (combinedApplied.some((reward) => reward.type === 'FRIENDSHIP')) {
      const fresh = await repos.players.findByIdForUpdate(playerId);
      if (fresh && fresh.friendship > FRIENDSHIP_CAP) {
        await repos.players.update(playerId, { friendship: FRIENDSHIP_CAP, updatedAt: now });
      }
    }
    profile = {
      ...profile,
      reputation: profile.reputation + reputationGained,
      friendExp: profile.friendExp + friendExpGained,
      updatedAt: now,
    };
    await tx
      .update(p9Wp14bSocialProfiles)
      .set({
        reputation: profile.reputation,
        friendExp: profile.friendExp,
        updatedAt: now,
      })
      .where(eq(p9Wp14bSocialProfiles.playerId, playerId));

    await tx
      .insert(p9Wp14bRewardLedger)
      .values(
        results.map((result, index) => ({
          playerId,
          claimKey: `${claimEventKey(eventKey, 'draw')}:${window.periodKey}:${insertedSlots[index]}`,
          sourceKey: claimEventKey(eventKey, 'draw'),
          rawRewardsJson: JSON.stringify(result.rawRewards),
          appliedRewardsJson: JSON.stringify(result.rewards),
          reputationDelta: result.rawRewards
            .filter((reward) => reward.treasureType === 18)
            .reduce((sum, reward) => sum + reward.amount, 0),
          friendExpDelta: result.rawRewards
            .filter((reward) => reward.treasureType === 67)
            .reduce((sum, reward) => sum + reward.amount, 0),
          createdAt: now,
        })),
      )
      .onConflictDoNothing();

    const playerState = await settle(repos, ctx.tables, playerId, now);
    const settledPlayer = (await readPlayer(tx, playerId)) ?? player;
    return {
      eventKey,
      periodKey: window.periodKey,
      slotKey: insertedSlots.join(','),
      message: options.legacyKey
        ? '原版节日免费奖励已通过真实奖池发放'
        : `节日抽奖完成 ${count} 次`,
      rawRewards: combinedRaw,
      rewards: combinedApplied,
      reputationGained,
      friendExpGained,
      profile: profileView(profile, settledPlayer),
      playerState,
      waveId,
      drawCount: count,
      goldSpent,
      freeDrawsUsed: freeInBatch,
      totalDraws: totalBefore + count,
      results,
    };
  });
}

export async function drawP97Festival(
  ctx: AppContext,
  playerId: string,
  eventKey: P97FestivalEventKey,
  request: P97FestivalDrawRequest,
): Promise<P97FestivalDrawResponse> {
  return performDraw(ctx, playerId, eventKey, request);
}

function stripDrawToLegacyClaim(
  response: P97FestivalDrawResponse,
  legacyKey: P97LegacyFestivalKey,
): EventClaimResponse {
  return {
    eventKey: legacyKey,
    periodKey: response.periodKey,
    slotKey: response.slotKey,
    message: response.message,
    rawRewards: response.rawRewards,
    rewards: response.rewards,
    reputationGained: response.reputationGained,
    friendExpGained: response.friendExpGained,
    profile: response.profile,
    playerState: response.playerState,
  };
}

export async function claimLegacyFestivalReward(
  ctx: AppContext,
  playerId: string,
  legacyKey: P97LegacyFestivalKey,
): Promise<EventClaimResponse> {
  const eventKey = P97_LEGACY_EVENT_MAP[legacyKey];
  const config = await loadP97FestivalsConfig(ctx.tables.dir);
  const now = ctx.now();
  const windows = await windowsFor(ctx, config, now);
  const window = activeWindow(windows, eventKey);
  if (legacyKey === 'hequ-online') {
    const profile = await ctx.db.withTransaction(async (tx) => {
      const player = await requirePlayer(tx, playerId);
      return ensureSocialProfile(tx, player, now);
    });
    if (
      profile.onlineDateKey !== utcDateKey(now) ||
      profile.onlineSecondsToday < 3600
    ) {
      throw appError('PREREQUISITE_NOT_MET', '今日在线满 60 分钟可领取合区在线奖励');
    }
  }
  const response = await performDraw(
    ctx,
    playerId,
    eventKey,
    { count: 1, waveId: window.waveId },
    { requireFree: true, legacyKey },
  );
  return stripDrawToLegacyClaim(response, legacyKey);
}

export async function claimP97FestivalTier(
  ctx: AppContext,
  playerId: string,
  eventKey: P97FestivalEventKey,
  request: P97FestivalTierClaimRequest,
): Promise<P97FestivalTierClaimResponse> {
  const config = await loadP97FestivalsConfig(ctx.tables.dir);
  const now = ctx.now();
  const windows = await windowsFor(ctx, config, now);
  const window = activeWindow(windows, eventKey);
  if (!window.open) throw appError('EVENT_EXPIRED', `${window.label}当前未开放`);
  if (request.waveId !== undefined && request.waveId !== window.waveId) {
    throw appError('EVENT_EXPIRED', '指定波次当前未开放');
  }
  const tiers = tierRowsFor(config.tables, eventKey, window.waveId);
  const tier = request.tierId === undefined
    ? null
    : tiers.find((entry) => entry.tierId === request.tierId) ?? null;

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const profile = await ensureSocialProfile(tx, player, now);
    const draws = drawRows(
      await listClaims(tx, playerId, claimEventKey(eventKey, 'draw'), window.periodKey),
    );
    const claimedRows = await listClaims(
      tx,
      playerId,
      claimEventKey(eventKey, 'tier'),
      window.periodKey,
    );
    const claimedTierIds = new Set(
      claimedRows
        .filter((row) => row.slotKey.startsWith('tier:'))
        .map((row) => Number(row.slotKey.slice('tier:'.length))),
    );
    const selected =
      tier ??
      tiers.find(
        (entry) =>
          !claimedTierIds.has(entry.tierId) && draws.length >= entry.requiredDraws,
      ) ??
      null;
    if (!selected) throw appError('EVENT_NOT_FOUND', '未找到可领取的累计奖励');
    if (draws.length < selected.requiredDraws) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `累计抽奖需达到 ${selected.requiredDraws} 次（当前 ${draws.length} 次）`,
      );
    }
    const claim = await insertRewardClaim(tx, ctx, player, profile, now, {
      eventKey: claimEventKey(eventKey, 'tier'),
      periodKey: window.periodKey,
      slotKey: `tier:${selected.tierId}`,
      sourceTable:
        eventKey === 'cny_lottery'
          ? 'chinese_new_year_lottery_special_items'
          : 'christmas_lottery_times_awards',
      rawRewards: selected.rawRewards,
      message: `${selected.title}已领取`,
    });
    return {
      ...claim,
      eventKey,
      waveId: window.waveId,
      tierId: selected.tierId,
    };
  });
}

export async function getP97FestivalsState(
  ctx: AppContext,
  playerId: string,
  query: P97FestivalStateQuery = {},
): Promise<P97FestivalsStateResponse> {
  const config = await loadP97FestivalsConfig(ctx.tables.dir);
  const now = ctx.now();
  await ensureP97PaymentSchema(ctx.db);
  const windows = await windowsFor(ctx, config, now);
  const christmasWindow = activeWindow(windows, 'christmas');

  return ctx.db.withTransaction(async (tx) => {
    await requirePlayer(tx, playerId);
    const repos = createRepositories(tx);

    const allClaims = await tx
      .select()
      .from(p9Wp14bEventClaims)
      .where(eq(p9Wp14bEventClaims.playerId, playerId));
    const claimMap = new Map<string, P9Wp14bEventClaimRow[]>();
    for (const row of allClaims) {
      const key = `${row.eventKey}|${row.periodKey}`;
      const list = claimMap.get(key);
      if (list) list.push(row);
      else claimMap.set(key, [row]);
    }
    const rowsFor = (eventKey: string, periodKey: string) =>
      claimMap.get(`${eventKey}|${periodKey}`) ?? [];

    const pools: P97FestivalsStateResponse['pools'] = [];
    const keys: readonly P97FestivalEventKey[] = [
      'festival_lottery',
      'cny_lottery',
      'christmas',
    ];
    for (const eventKey of keys) {
      const window = activeWindow(windows, eventKey);
      const requestedWave =
        eventKey === 'festival_lottery'
          ? query.festivalWaveId
          : eventKey === 'cny_lottery'
            ? query.cnyWaveId
            : query.christmasWaveId;
      const activeWaveId = requestedWave ?? window.waveId;
      const waveIds =
        eventKey === 'festival_lottery'
          ? config.tables.festival_lottery_settings.map((row) => row.idfestival).sort((a, b) => a - b)
          : eventKey === 'cny_lottery'
            ? p97CnyWaveIds(config.tables)
            : p97ChristmasWaveIds(config.tables);
      const waves: P97FestivalWave[] = waveIds.map((waveId) => {
        const isCurrent = waveId === window.waveId && window.open;
        const draws = isCurrent
          ? drawRows(rowsFor(claimEventKey(eventKey, 'draw'), window.periodKey))
          : [];
        const totalDraws = draws.length;
        const freeDraws = p97FreeDraws(config.tables, eventKey, waveId);
        const freeDrawsUsed = Math.min(totalDraws, freeDraws);
        const tiers = tierRowsFor(config.tables, eventKey, waveId).map(
          (entry): P97FestivalTier => {
            const claimed =
              isCurrent &&
              rowsFor(claimEventKey(eventKey, 'tier'), window.periodKey).some(
                (row) => row.slotKey === `tier:${entry.tierId}`,
              );
            const claimable =
              isCurrent && !claimed && totalDraws >= entry.requiredDraws;
            return {
              tierId: entry.tierId,
              eventKey,
              waveId,
              title: entry.title,
              requiredDraws: entry.requiredDraws,
              drawProgress: totalDraws,
              claimable,
              claimed,
              ...(!isCurrent
                ? { reason: '当前波次未开放' }
                : !claimed && !claimable
                  ? { reason: `还差 ${Math.max(0, entry.requiredDraws - totalDraws)} 抽` }
                  : {}),
              rawRewards: entry.rawRewards,
            };
          },
        );
        return {
          eventKey,
          waveId,
          label: `${window.label} · 波次 ${waveId}`,
          description:
            eventKey === 'festival_lottery'
              ? '五档庆典轮盘按累计抽取次数逐级开放'
              : eventKey === 'cny_lottery'
                ? '十二项春节祈福奖池并含本轮特殊奖励'
                : '圣诞主奖池、额外雪晶与累计抽取保底',
          active: isCurrent,
          freeDraws,
          freeDrawsUsed,
          freeDrawsRemaining: Math.max(0, freeDraws - freeDrawsUsed),
          drawCostGold: p97DrawCostGold(config.tables, eventKey, waveId),
          totalDraws,
          items: buildP97PoolItems(config.tables, eventKey, waveId),
          tiers,
        };
      });
      pools.push({ eventKey, activeWaveId, waves });
    }

    const shopRows = rowsFor(
      claimEventKey('christmas', 'shop'),
      christmasWindow.periodKey,
    );
    const shopCurrencyId = p97ChristmasShopCurrencyId(config.tables);
    const currencyBalance = await repos.wp7.currencies.get(playerId, shopCurrencyId);
    const christmasShop: P97FestivalsStateResponse['christmasShop'] =
      config.tables.christmas_shops
        .map((row) => {
          const rawRewards = buildP97ChristmasShopReward(row);
          const currency = p97ChristmasShopCurrency(config.tables);
          return {
            itemId: row.id,
            price: row.price,
            currencyTreasureType: currency,
            purchased: shopRows.some((claim) =>
              claim.slotKey.startsWith(`shop:${row.id}:`),
            ),
            affordable: currencyBalance >= row.price,
            rawRewards,
          };
        })
        .filter((row) => row.rawRewards.length > 0);

    const rechargeCents = await createP97PaymentRepository(
      tx,
      ctx.db.dialect,
    ).sumRechargeByPlayerInRange(
      playerId,
      christmasWindow.startsAt,
      christmasWindow.endsAt,
    );
    const rechargeGold = rechargeCentsToGold(rechargeCents);
    const rechargeClaims = rowsFor(
      claimEventKey('christmas', 'recharge'),
      christmasWindow.periodKey,
    );
    const christmasRechargeTiers: P97FestivalsStateResponse['christmasRechargeTiers'] =
      config.tables.christmas_recharges
        .map((row) => {
          const rewards = buildP97ChristmasRechargeTiers(
            config.tables,
            row.idrecharge,
          ).find((entry) => entry.chestRank === row.chest_rank);
          if (!rewards) return null;
          const claimed = rechargeClaims.some(
            (claim) =>
              claim.slotKey ===
              `recharge:${row.idrecharge}:${row.chest_rank}`,
          );
          const unlocked =
            christmasWindow.open && rechargeGold >= row.gold_recharge;
          return {
            rechargeId: row.idrecharge,
            chestRank: row.chest_rank,
            requiredGold: row.gold_recharge,
            currentGold: rechargeGold,
            unlocked,
            claimable: unlocked && !claimed,
            claimed,
            ...(!christmasWindow.open
              ? { reason: '活动当前未开放' }
              : !unlocked
                ? { reason: '付费通道或充值进度未满足' }
              : claimed
                ? {}
                : {}),
            rawRewards: rewards.rawRewards,
          };
        })
        .filter(
          (
            row,
          ): row is P97FestivalsStateResponse['christmasRechargeTiers'][number] =>
            row !== null,
        );

    return {
      serverTime: now,
      windows,
      pools,
      christmasShop,
      christmasRechargeTiers,
      christmasRechargeGold: rechargeGold,
      christmasCurrencyBalance: currencyBalance,
      paymentChannelsEnabled: isPaymentChannelsEnabled(ctx),
      paymentDisabledReason: PAYMENT_DISABLED_REASON,
    };
  });
}

export async function purchaseP97ChristmasShopItem(
  ctx: AppContext,
  playerId: string,
  request: P97ChristmasShopPurchaseRequest,
): Promise<P97ChristmasShopPurchaseResponse> {
  const config = await loadP97FestivalsConfig(ctx.tables.dir);
  const now = ctx.now();
  const windows = await windowsFor(ctx, config, now);
  const window = activeWindow(windows, 'christmas');
  if (!window.open) throw appError('EVENT_EXPIRED', '圣诞活动当前未开放');
  const item = config.tables.christmas_shops.find(
    (row) => row.id === request.itemId,
  );
  if (!item) throw appError('EVENT_NOT_FOUND', `圣诞商店商品 ${request.itemId} 不存在`);
  const rawRewards = buildP97ChristmasShopReward(item);
  if (rawRewards.length === 0) {
    throw appError('INTERNAL_ERROR', '圣诞商店奖励配置为空');
  }

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const profile = await ensureSocialProfile(tx, player, now);
    const shopClaims = await listClaims(
      tx,
      playerId,
      claimEventKey('christmas', 'shop'),
      window.periodKey,
    );
    if (shopClaims.some((row) => row.slotKey.startsWith(`shop:${item.id}:`))) {
      throw appError('EVENT_ALREADY_CLAIMED', '该圣诞商店商品已兑换');
    }
    const currencyId = p97ChristmasShopCurrencyId(config.tables);
    const balance = await repos.wp7.currencies.get(playerId, currencyId);
    const currencyTreasureType = p97ChristmasShopCurrency(config.tables);
    if (balance < item.price) {
      throw appError(
        'INSUFFICIENT_RESOURCES',
        `圣诞雪晶不足（需要 ${item.price}，当前 ${balance}）`,
        { required: item.price, available: balance, currencyTreasureType },
      );
    }
    const spent = await repos.wp7.currencies.trySpend(
      playerId,
      currencyId,
      item.price,
      now,
    );
    if (!spent) {
      throw appError('INSUFFICIENT_RESOURCES', '圣诞商店货币余额不足，请重试');
    }
    const sequence =
      shopClaims.filter((row) => row.slotKey.startsWith(`shop:${item.id}:`)).length + 1;
    const claim = await insertRewardClaim(tx, ctx, player, profile, now, {
      eventKey: claimEventKey('christmas', 'shop'),
      periodKey: window.periodKey,
      slotKey: `shop:${item.id}:${sequence}`,
      sourceTable: 'christmas_shops',
      rawRewards,
      message: '圣诞商店兑换成功',
    });
    return {
      ...claim,
      eventKey: 'christmas' as const,
      itemId: item.id,
      price: item.price,
      currencyTreasureType,
    };
  });
}

export async function claimP97ChristmasRechargeChest(
  ctx: AppContext,
  playerId: string,
  request: P97ChristmasRechargeClaimRequest,
): Promise<P97ChristmasRechargeClaimResponse> {
  const config = await loadP97FestivalsConfig(ctx.tables.dir);
  const now = ctx.now();
  await ensureP97PaymentSchema(ctx.db);
  const windows = await windowsFor(ctx, config, now);
  const window = activeWindow(windows, 'christmas');
  if (!window.open) throw appError('EVENT_EXPIRED', '圣诞活动当前未开放');
  const recharge = config.tables.christmas_recharges.find(
    (row) =>
      row.idrecharge === request.rechargeId &&
      row.chest_rank === request.chestRank,
  );
  if (!recharge) throw appError('EVENT_NOT_FOUND', '未找到圣诞充值宝箱档位');
  const tier = buildP97ChristmasRechargeTiers(
    config.tables,
    recharge.idrecharge,
  ).find((entry) => entry.chestRank === recharge.chest_rank);
  if (!tier || tier.rawRewards.length === 0) {
    throw appError('INTERNAL_ERROR', '圣诞充值宝箱奖励配置为空');
  }

  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');
    const profile = await ensureSocialProfile(tx, player, now);
    const cents = await createP97PaymentRepository(
      tx,
      ctx.db.dialect,
    ).sumRechargeByPlayerInRange(playerId, window.startsAt, window.endsAt);
    const currentGold = rechargeCentsToGold(cents);
    if (currentGold < recharge.gold_recharge) {
      throw appError(
        'PREREQUISITE_NOT_MET',
        `累计充值需达到 ${recharge.gold_recharge} 元宝档位（当前 ${currentGold}）`,
        { requiredGold: recharge.gold_recharge, currentGold },
      );
    }
    const claim = await insertRewardClaim(tx, ctx, player, profile, now, {
      eventKey: claimEventKey('christmas', 'recharge'),
      periodKey: window.periodKey,
      slotKey: `recharge:${recharge.idrecharge}:${recharge.chest_rank}`,
      sourceTable: 'christmas_recharge_chests',
      rawRewards: tier.rawRewards,
      message: `圣诞累计充值第 ${recharge.chest_rank} 档宝箱已领取`,
    });
    return {
      ...claim,
      eventKey: 'christmas' as const,
      rechargeId: recharge.idrecharge,
      chestRank: recharge.chest_rank,
    };
  });
}
