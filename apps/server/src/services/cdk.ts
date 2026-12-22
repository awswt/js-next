/**
 * Phase 9 WP6: CDK 兑换码核验、发放与防重放服务。
 *
 * 安全与一致性契约：
 * - 数据库仅存 HMAC-SHA256 哈希与脱敏码，绝不存储或打印明文 CDK；
 * - 强制查库校验 users.isGuest === false（不信任 JWT 中的 isGuest 声明）；
 * - 按账号维度的失败限流（10 分钟内最多 5 次失败）；
 * - 同事务原子更新 redeemed_count + 写入 cdk_redemptions + applyRewards（含 VIP_GROWTH）；
 * - 支持 requestId 幂等重试：同一 (code_id, player_id) + 相同 requestId 返回上次奖励快照而不重复发奖。
 */
import { createHmac, randomUUID } from 'node:crypto';
import {
  CdkRewardItemSchema,
  REWARD_TYPE_LABELS,
  RewardListSchema,
  type CdkRedeemRequest,
  type CdkRedeemResponse,
  type CdkRewardItem,
  type Reward,
} from '@js/shared';
import { z } from 'zod';
import type { LoadedTables } from '../config/table-loader.js';
import type { AppContext, AuthContext } from '../context.js';
import type { DatabaseHandle } from '../db/client.js';
import { createRepositories } from '../db/repositories.js';
import { AppError, appError, parseStoredJson } from '../lib/errors.js';
import { applyRewards } from './rewards.js';

const FAILURE_WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES_PER_WINDOW = 5;
const MAX_FAILURE_BUCKETS = 4096;

const StoredCdkRewardsSchema = z.array(CdkRewardItemSchema);

export function normalizeCdkCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function resolveCdkHmacSecret(ctx: Pick<AppContext, 'jwtSecret'>): string {
  return process.env.CDK_HMAC_SECRET || ctx.jwtSecret;
}

export function hashCdkCode(rawCode: string, secret: string): string {
  const normalized = normalizeCdkCode(rawCode);
  return createHmac('sha256', secret).update(`cdk:v1:${normalized}`).digest('hex');
}

export function maskCdkCode(rawCode: string): string {
  const normalized = normalizeCdkCode(rawCode);
  const compact = normalized.replace(/-/g, '');
  if (compact.length >= 8) {
    return `${compact.slice(0, 4)}-****-${compact.slice(-4)}`;
  }
  if (compact.length >= 4) {
    return `${compact.slice(0, 2)}****${compact.slice(-2)}`;
  }
  return '****';
}

function formatCdkRewards(rewards: readonly Reward[], tables: LoadedTables): CdkRewardItem[] {
  return rewards
    .filter((reward) => reward.amount > 0)
    .map((reward) => {
      if (reward.type === 'ITEM' && reward.itemId) {
        const itemDef = tables.itemsById.get(reward.itemId);
        return {
          type: reward.type,
          itemId: reward.itemId,
          label: itemDef?.name ?? REWARD_TYPE_LABELS.ITEM,
          amount: reward.amount,
        };
      }
      return {
        type: reward.type,
        label: REWARD_TYPE_LABELS[reward.type] ?? reward.type,
        amount: reward.amount,
      };
    });
}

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

export class CdkFailureLimiter {
  private readonly buckets = new Map<string, number[]>();

  check(playerId: string, now: number): void {
    const list = this.prune(playerId, now);
    if (list.length >= MAX_FAILURES_PER_WINDOW) {
      const oldest = list[0] ?? now;
      throw appError('RATE_LIMITED', '兑换失败次数过多，请 10 分钟后再试', {
        retryAfterMs: Math.max(0, oldest + FAILURE_WINDOW_MS - now),
      });
    }
  }

  recordFailure(playerId: string, now: number): void {
    if (this.buckets.size >= MAX_FAILURE_BUCKETS && !this.buckets.has(playerId)) {
      for (const [key, timestamps] of this.buckets) {
        const active = timestamps.filter((t) => now - t < FAILURE_WINDOW_MS);
        if (active.length === 0) this.buckets.delete(key);
        else this.buckets.set(key, active);
      }
      if (this.buckets.size >= MAX_FAILURE_BUCKETS) this.buckets.clear();
    }
    const list = this.prune(playerId, now);
    list.push(now);
    this.buckets.set(playerId, list);
  }

  private prune(playerId: string, now: number): number[] {
    const existing = this.buckets.get(playerId);
    if (!existing) return [];
    const active = existing.filter((t) => now - t < FAILURE_WINDOW_MS);
    if (active.length === 0) this.buckets.delete(playerId);
    else this.buckets.set(playerId, active);
    return active;
  }
}

export interface CreateCdkCodeInput {
  code: string;
  batchId: string;
  rewards: readonly Reward[];
  enabled?: boolean;
  startsAt?: number | null;
  expiresAt?: number | null;
  maxRedemptions?: number;
  now?: number;
}

/** 创建一条 CDK 记录（仅存 HMAC 哈希与脱敏码，适用于测试与本地开发种子）。 */
export async function createCdkCode(
  db: DatabaseHandle,
  secret: string,
  input: CreateCdkCodeInput,
): Promise<{ id: string; codeHash: string; codeMasked: string }> {
  const validatedRewards = RewardListSchema.parse(input.rewards);
  const now = input.now ?? Date.now();
  const id = randomUUID();
  const codeHash = hashCdkCode(input.code, secret);
  const codeMasked = maskCdkCode(input.code);

  await db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    await repos.cdk.createCode({
      id,
      codeHash,
      codeMasked,
      batchId: input.batchId,
      rewardsJson: JSON.stringify(validatedRewards),
      enabled: input.enabled ?? true,
      startsAt: input.startsAt ?? null,
      expiresAt: input.expiresAt ?? null,
      maxRedemptions: input.maxRedemptions ?? 1,
      redeemedCount: 0,
      createdAt: now,
      updatedAt: now,
    });
  });

  return { id, codeHash, codeMasked };
}

/** 本地开发环境幂等写入一条体验兑换码（生产环境禁止调用）。 */
export async function ensureDevWelcomeCdk(ctx: AppContext): Promise<void> {
  if (process.env.NODE_ENV === 'production') return;
  const code = 'JS-WELCOME-2026';
  const secret = resolveCdkHmacSecret(ctx);
  const codeHash = hashCdkCode(code, secret);
  const reader = createRepositories(ctx.db.db);
  const existing = await reader.cdk.findCodeByHash(codeHash);
  if (existing) return;
  await createCdkCode(ctx.db, secret, {
    code,
    batchId: 'dev_welcome_p9',
    rewards: [
      { type: 'GOLD', amount: 100 },
      { type: 'COPPER', amount: 2000 },
      { type: 'VIP_GROWTH', amount: 100 },
    ],
    enabled: true,
    maxRedemptions: 999_999,
    now: ctx.now(),
  });
}

const RATE_LIMITABLE_CODES = new Set<string>([
  'CDK_INVALID',
  'CDK_EXPIRED',
  'CDK_DISABLED',
  'CDK_EXHAUSTED',
]);

export async function redeemCdk(
  ctx: AppContext,
  auth: AuthContext,
  input: CdkRedeemRequest,
  limiter: CdkFailureLimiter,
): Promise<CdkRedeemResponse> {
  const now = ctx.now();

  // 1) 强制查库核验账号类型（不信任 JWT 中的 isGuest 声明）
  const reader = createRepositories(ctx.db.db);
  const user = await reader.users.findById(auth.userId);
  if (!user) throw appError('UNAUTHORIZED', '账号不存在，请重新登录');
  if (user.isGuest) {
    throw appError('CDK_GUEST_FORBIDDEN', '游客账号暂不支持兑换，请先绑定正式账号');
  }

  // 2) 检查账号维度失败限流（5 次 / 10 分钟）
  limiter.check(auth.playerId, now);

  const secret = resolveCdkHmacSecret(ctx);
  const codeHash = hashCdkCode(input.code, secret);

  try {
    return await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const codeRow = await repos.cdk.findCodeByHash(codeHash);
      if (!codeRow) {
        throw appError('CDK_INVALID', '兑换码无效，请核对后重试');
      }

      const existing = await repos.cdk.findRedemptionByCodeAndPlayer(codeRow.id, auth.playerId);
      if (existing) {
        if (input.requestId && existing.requestId === input.requestId) {
          const snapshotRewards = parseStoredJson(
            StoredCdkRewardsSchema,
            existing.rewardSnapshotJson,
            'cdk_redemptions.reward_snapshot_json',
          );
          const currentPlayer = await repos.players.findById(auth.playerId);
          if (!currentPlayer) throw appError('NOT_FOUND', '玩家不存在');
          const vip = ctx.vipConfig.calcProgress(currentPlayer.vipGrowth);
          return {
            codeMasked: codeRow.codeMasked,
            rewards: snapshotRewards,
            vip: {
              level: vip.level,
              growth: vip.growth,
              nextLevelGrowth: vip.nextLevelGrowth,
            },
          };
        }
        throw appError('CDK_ALREADY_REDEEMED', '您已兑换过该兑换码');
      }

      if (!codeRow.enabled) {
        throw appError('CDK_DISABLED', '该兑换码已停用');
      }
      if (codeRow.startsAt !== null && now < codeRow.startsAt) {
        throw appError('CDK_INVALID', '该兑换码尚未生效');
      }
      if (codeRow.expiresAt !== null && now > codeRow.expiresAt) {
        throw appError('CDK_EXPIRED', '该兑换码已过期');
      }

      const incremented = await repos.cdk.incrementRedeemedCountAtomic(codeRow.id, now);
      if (!incremented) {
        // PG 最后名额并发：A 占位提交后，B 的条件更新才返回 0。若 B 带同一 requestId，
        // 新语句应读到 A 已提交的兑换记录并按幂等重放返回首次快照，而不是报“已领完”。
        if (input.requestId) {
          const committed = await repos.cdk.findRedemptionByCodeAndPlayer(codeRow.id, auth.playerId);
          if (committed && committed.requestId === input.requestId) {
            const snapshotRewards = parseStoredJson(
              StoredCdkRewardsSchema,
              committed.rewardSnapshotJson,
              'cdk_redemptions.reward_snapshot_json',
            );
            const currentPlayer = await repos.players.findById(auth.playerId);
            if (!currentPlayer) throw appError('NOT_FOUND', '玩家不存在');
            const vip = ctx.vipConfig.calcProgress(currentPlayer.vipGrowth);
            return {
              codeMasked: codeRow.codeMasked,
              rewards: snapshotRewards,
              vip: { level: vip.level, growth: vip.growth, nextLevelGrowth: vip.nextLevelGrowth },
            };
          }
        }
        throw appError('CDK_EXHAUSTED', '该兑换码已被领完');
      }

      const rawRewards = parseStoredJson(RewardListSchema, codeRow.rewardsJson, 'cdk_codes.rewards_json');
      const formattedRewards = formatCdkRewards(rawRewards, ctx.tables);

      await repos.cdk.createRedemption({
        id: randomUUID(),
        codeId: codeRow.id,
        playerId: auth.playerId,
        redeemedAt: now,
        rewardSnapshotJson: JSON.stringify(formattedRewards),
        requestId: input.requestId ?? null,
      });

      await applyRewards(repos, ctx.tables, auth.playerId, rawRewards, now, ctx.vipConfig);
      const updatedPlayer = await repos.players.findById(auth.playerId);
      if (!updatedPlayer) throw appError('NOT_FOUND', '玩家不存在');
      const vip = ctx.vipConfig.calcProgress(updatedPlayer.vipGrowth);

      return {
        codeMasked: codeRow.codeMasked,
        rewards: formattedRewards,
        vip: {
          level: vip.level,
          growth: vip.growth,
          nextLevelGrowth: vip.nextLevelGrowth,
        },
      };
    });
  } catch (error) {
    if (error instanceof AppError) {
      if (RATE_LIMITABLE_CODES.has(error.code)) {
        limiter.recordFailure(auth.playerId, now);
      }
      throw error;
    }
    if (isUniqueConstraintError(error)) {
      const codeRow = await reader.cdk.findCodeByHash(codeHash);
      if (codeRow && input.requestId) {
        const existing = await reader.cdk.findRedemptionByCodeAndPlayer(codeRow.id, auth.playerId);
        if (existing && existing.requestId === input.requestId) {
          const snapshotRewards = parseStoredJson(
            StoredCdkRewardsSchema,
            existing.rewardSnapshotJson,
            'cdk_redemptions.reward_snapshot_json',
          );
          const currentPlayer = await reader.players.findById(auth.playerId);
          if (currentPlayer) {
            const vip = ctx.vipConfig.calcProgress(currentPlayer.vipGrowth);
            return {
              codeMasked: codeRow.codeMasked,
              rewards: snapshotRewards,
              vip: {
                level: vip.level,
                growth: vip.growth,
                nextLevelGrowth: vip.nextLevelGrowth,
              },
            };
          }
        }
      }
      throw appError('CDK_ALREADY_REDEEMED', '您已兑换过该兑换码');
    }
    throw error;
  }
}
