/**
 * Phase 9 Sprint 5: VIP 等级礼包（一次性）与每日免费福利领取服务（零充值/支付逻辑）。
 *
 * - 唯一索引 (player_id, kind, claim_date_key) 在数据库层兜底防并发重复领取；
 * - LEVEL_GIFT 使用 claim_date_key = `LEVEL_${level}`，DAILY 使用 UTC 自然日 `YYYY-MM-DD`；
 * - 事务内原子写入 vip_claims + applyRewards 发放铜钱/灵气/粮草/金币。
 */
import {
  getVipDailyGift,
  getVipLevelGift,
  type CdkRewardItem,
  type Reward,
  type VipClaimResponse,
  type VipMeResponse,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { createRepositories, type Repositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';
import { utcDateString } from './player-state.js';
import { applyRewards } from './rewards.js';

function isUniqueConstraintError(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current !== null && typeof current === 'object'; depth += 1) {
    const rec = current as { code?: unknown; message?: unknown; cause?: unknown };
    if (typeof rec.code === 'string') {
      if (rec.code === '23505' || rec.code.startsWith('SQLITE_CONSTRAINT')) return true;
    }
    if (typeof rec.message === 'string' && /UNIQUE constraint failed|duplicate key value/i.test(rec.message)) {
      return true;
    }
    current = rec.cause;
  }
  return false;
}

async function buildVipMeForPlayer(
  ctx: AppContext,
  repos: Repositories,
  playerId: string,
  vipGrowth: number,
  now: number,
): Promise<VipMeResponse> {
  const claims = await repos.vipClaims.listByPlayer(playerId);
  const todayKey = utcDateString(now);
  const claimedLevelGifts: number[] = [];
  let dailyClaimedToday = false;
  for (const row of claims) {
    if (row.kind === 'LEVEL_GIFT') {
      claimedLevelGifts.push(row.level);
    } else if (row.kind === 'DAILY' && row.claimDateKey === todayKey) {
      dailyClaimedToday = true;
    }
  }
  return ctx.vipConfig.buildVipMe(vipGrowth, claimedLevelGifts, dailyClaimedToday);
}

export async function getVipMeWithClaims(
  ctx: AppContext,
  playerId: string,
  now: number,
): Promise<VipMeResponse> {
  const reader = createRepositories(ctx.db.db);
  const player = await reader.players.findById(playerId);
  if (!player) throw appError('NOT_FOUND', '玩家不存在');
  return buildVipMeForPlayer(ctx, reader, playerId, player.vipGrowth, now);
}

export async function claimVipLevelGift(
  ctx: AppContext,
  playerId: string,
  level: number,
  now: number,
): Promise<VipClaimResponse> {
  const giftDef = getVipLevelGift(level);
  if (!giftDef) {
    throw appError('VALIDATION_ERROR', `不存在 VIP ${level} 等级礼包`);
  }
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const currentVipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
    if (currentVipLevel < level) {
      throw appError('PREREQUISITE_NOT_MET', `当前仙缘等级 VIP ${currentVipLevel}，达到 VIP ${level} 后方可领取`);
    }

    const claimDateKey = `LEVEL_${level}`;
    try {
      await repos.vipClaims.insert({
        playerId,
        level,
        kind: 'LEVEL_GIFT',
        claimDateKey,
        claimedAt: now,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw appError('CONFLICT', `VIP ${level} 等级礼包已领取过`);
      }
      throw error;
    }

    const rewardPayload: Reward[] = giftDef.rewards.map((r) => ({
      type: r.type,
      amount: r.amount,
      ...(r.itemId ? { itemId: r.itemId } : {}),
    }));
    await applyRewards(repos, ctx.tables, playerId, rewardPayload, now, ctx.vipConfig);

    const refreshed = await repos.players.findById(playerId);
    const vip = await buildVipMeForPlayer(ctx, repos, playerId, refreshed?.vipGrowth ?? player.vipGrowth, now);
    const rewards: CdkRewardItem[] = giftDef.rewards.map((r) => ({
      type: r.type,
      ...(r.itemId ? { itemId: r.itemId } : {}),
      label: r.label,
      amount: r.amount,
    }));

    return { kind: 'LEVEL_GIFT', level, rewards, vip };
  });
}

export async function claimVipDailyGift(
  ctx: AppContext,
  playerId: string,
  now: number,
): Promise<VipClaimResponse> {
  return ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findByIdForUpdate(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    const currentVipLevel = ctx.vipConfig.calcLevelFromGrowth(player.vipGrowth);
    if (currentVipLevel < 1) {
      throw appError('PREREQUISITE_NOT_MET', '达到 VIP 1 后方可每日领取仙缘福利');
    }
    const giftDef = getVipDailyGift(currentVipLevel);
    if (!giftDef) {
      throw appError('INTERNAL_ERROR', '未找到对应等级的每日仙缘福利配置');
    }

    const todayKey = utcDateString(now);
    try {
      await repos.vipClaims.insert({
        playerId,
        level: currentVipLevel,
        kind: 'DAILY',
        claimDateKey: todayKey,
        claimedAt: now,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw appError('CONFLICT', '今日仙缘福利已领取，请明日再来');
      }
      throw error;
    }

    const rewardPayload: Reward[] = giftDef.rewards.map((r) => ({
      type: r.type,
      amount: r.amount,
      ...(r.itemId ? { itemId: r.itemId } : {}),
    }));
    await applyRewards(repos, ctx.tables, playerId, rewardPayload, now, ctx.vipConfig);

    const refreshed = await repos.players.findById(playerId);
    const vip = await buildVipMeForPlayer(ctx, repos, playerId, refreshed?.vipGrowth ?? player.vipGrowth, now);
    const rewards: CdkRewardItem[] = giftDef.rewards.map((r) => ({
      type: r.type,
      ...(r.itemId ? { itemId: r.itemId } : {}),
      label: r.label,
      amount: r.amount,
    }));

    return { kind: 'DAILY', level: currentVipLevel, rewards, vip };
  });
}
