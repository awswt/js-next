/**
 * Phase 9 WP5a：玩法等级硬锁统一校验（与客户端共用 @js/shared 的 GAMEPLAY_UNLOCKS）。
 * 未达到目标等级时统一返回 HTTP 403 + code='PREREQUISITE_NOT_MET' + { feature, requiredLevel, currentLevel }。
 */
import type { FastifyRequest } from 'fastify';
import {
  GAMEPLAY_FEATURE_LABELS,
  getGameplayUnlockLevel,
  isGameplayUnlocked,
  type GameplayFeatureKey,
} from '@js/shared';
import type { AppContext } from '../context.js';
import { createRepositories } from '../db/repositories.js';
import { getAuth, requireAuth } from './auth.js';
import { AppError, appError } from './errors.js';

export async function assertGameplayUnlocked(
  ctx: Pick<AppContext, 'db'>,
  playerId: string,
  feature: GameplayFeatureKey,
): Promise<void> {
  const requiredLevel = getGameplayUnlockLevel(feature);
  if (requiredLevel <= 1) return;

  // 通过事务队列读取，避免与正在执行的写事务在同一 SQLite 连接上并发争用（与 withTransaction 共用写队列）
  const player = await ctx.db.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    return repos.players.findById(playerId);
  });
  if (!player) {
    throw appError('NOT_FOUND', '玩家不存在');
  }
  if (!isGameplayUnlocked(feature, player.level)) {
    const label = GAMEPLAY_FEATURE_LABELS[feature] ?? feature;
    throw new AppError(
      'PREREQUISITE_NOT_MET',
      `需要主公达到 Lv.${requiredLevel} 解锁「${label}」（当前 Lv.${player.level}）`,
      403,
      {
        feature,
        requiredLevel,
        currentLevel: player.level,
      },
    );
  }
}

export function requireGameplayUnlock(
  ctx: Pick<AppContext, 'db'>,
  feature: GameplayFeatureKey,
) {
  return async (request: FastifyRequest): Promise<void> => {
    const auth = getAuth(request);
    await assertGameplayUnlocked(ctx, auth.playerId, feature);
  };
}

export function requireAuthAndUnlock(
  ctx: Pick<AppContext, 'db' | 'jwtSecret' | 'now'>,
  feature: GameplayFeatureKey,
) {
  return [requireAuth(ctx), requireGameplayUnlock(ctx, feature)];
}

/**
 * Phase 9.6 WP1：子页签级等级硬锁（例如法宝 Lv.15 vs 宝石/符文 Lv.40；试炼 Lv.23 vs 封魔 Lv.27 vs 通天塔 Lv.34）。
 */
export function requireAuthAndMinLevel(
  ctx: Pick<AppContext, 'db' | 'jwtSecret' | 'now'>,
  minLevel: number,
  label: string,
  feature: GameplayFeatureKey,
) {
  return requireAuthAndResolvedMinLevel(ctx, () => ({ minLevel, label, feature }));
}

export interface ResolvedLevelRequirement {
  readonly minLevel: number;
  readonly label: string;
  readonly feature: GameplayFeatureKey;
}

/**
 * WP11：按路径参数（如副本模式 `:mode`）动态解析解锁等级后再执行硬锁。
 * 解析发生在鉴权之后，未登录请求始终先得到 401。
 */
export function requireAuthAndResolvedMinLevel(
  ctx: Pick<AppContext, 'db' | 'jwtSecret' | 'now'>,
  resolve: (request: FastifyRequest) => Promise<ResolvedLevelRequirement> | ResolvedLevelRequirement,
) {
  const guard = async (request: FastifyRequest): Promise<void> => {
    const auth = getAuth(request);
    const { minLevel, label, feature } = await resolve(request);
    if (minLevel <= 1) return;
    const player = await ctx.db.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      return repos.players.findById(auth.playerId);
    });
    if (!player) {
      throw appError('NOT_FOUND', '玩家不存在');
    }
    if (player.level < minLevel) {
      throw new AppError(
        'PREREQUISITE_NOT_MET',
        `需要主公达到 Lv.${minLevel} 解锁「${label}」（当前 Lv.${player.level}）`,
        403,
        {
          feature,
          requiredLevel: minLevel,
          currentLevel: player.level,
        },
      );
    }
  };
  return [requireAuth(ctx), guard];
}
