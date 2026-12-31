/**
 * Phase 9.6 WP3：服务端渐进解锁检测与新手指引状态机服务。
 *
 * 核心职责：
 * 1. 基于 @js/shared 的 GAMEPLAY_UNLOCK_RULES 单一数据源，在每次玩家状态结算时检测新跨越的解锁阈值；
 * 2. 老账号平滑回填：若首次初始化时玩家等级 > 1，静默回填已解锁与已读状态并跳过历史低等级指引，防止一次性弹出 10 个弹窗刷屏；
 * 3. 提供 POST /api/v1/onboarding/ack 持久化确认（ackUnlock / markSeen / completeGuide / skipGuide）。
 */
import {
  GAMEPLAY_UNLOCK_RULES,
  ONBOARDING_TRACKED_FEATURES,
  isGameplayUnlocked,
  type GameplayFeatureKey,
  type OnboardingAckRequest,
  type OnboardingState,
} from '@js/shared';
import type { DatabaseHandle } from '../db/client.js';
import { getActiveSchemaDialect } from '../db/schema.js';
import {
  createOnboardingRepository,
  ensureOnboardingSchema,
} from '../db/p96-onboarding.schema.js';
import { createRepositories } from '../db/repositories.js';
import { appError } from '../lib/errors.js';

export type OnboardingRepository = ReturnType<typeof createOnboardingRepository>;

export interface GuideTriggerRule {
  readonly guideId: string;
  readonly minLevel: number;
  readonly feature?: GameplayFeatureKey;
}

/**
 * Phase 9.6 §3.3.C：10 条核心分阶段操作指引的触发顺序与等级门槛。
 */
export const CORE_GUIDE_TRIGGERS: readonly GuideTriggerRule[] = [
  { guideId: 'guide_first_battle', minLevel: 1, feature: 'campaign' },
  { guideId: 'guide_formation_slot', minLevel: 3, feature: 'formation' },
  { guideId: 'guide_growth_star', minLevel: 4, feature: 'growth' },
  { guideId: 'guide_capital_collect', minLevel: 6 },
  { guideId: 'guide_equipment_enhance', minLevel: 8, feature: 'equipment' },
  { guideId: 'guide_recruit_first', minLevel: 10, feature: 'recruit' },
  { guideId: 'guide_social_signin', minLevel: 12, feature: 'social' },
  { guideId: 'guide_arena_first', minLevel: 13, feature: 'arena' },
  { guideId: 'guide_pve_tower', minLevel: 23, feature: 'p7-pve-towers' },
  { guideId: 'guide_convoy_first', minLevel: 44, feature: 'convoy' },
];

/** 仅追踪有独立解锁庆典与 UI 入口 NEW 徽标的核心渐进玩法，按解锁等级升序排列 */
const PROGRESSIVE_FEATURES: readonly GameplayFeatureKey[] = [...ONBOARDING_TRACKED_FEATURES].sort(
  (a, b) => GAMEPLAY_UNLOCK_RULES[a].minLevel - GAMEPLAY_UNLOCK_RULES[b].minLevel,
);
const TRACKED_FEATURE_SET = new Set<string>(PROGRESSIVE_FEATURES);

function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
        seen.add(item);
        result.push(item);
      }
    }
    return result;
  } catch {
    return [];
  }
}

function getUnlockedProgressiveFeatures(playerLevel: number): GameplayFeatureKey[] {
  return PROGRESSIVE_FEATURES.filter((feature) => isGameplayUnlocked(feature, playerLevel));
}

function computePendingGuideId(playerLevel: number, completedGuides: readonly string[]): string | null {
  const completedSet = new Set(completedGuides);
  for (const trigger of CORE_GUIDE_TRIGGERS) {
    if (playerLevel >= trigger.minLevel && !completedSet.has(trigger.guideId)) {
      return trigger.guideId;
    }
  }
  return null;
}

function buildOnboardingState(
  playerLevel: number,
  unlockedFeatures: readonly string[],
  pendingUnlocks: readonly string[],
  seenFeatures: readonly string[],
  completedGuides: readonly string[],
): OnboardingState {
  const seenSet = new Set(seenFeatures);
  const filteredUnlocked = unlockedFeatures.filter((feature) => TRACKED_FEATURE_SET.has(feature));
  const filteredPending = pendingUnlocks.filter((feature) => TRACKED_FEATURE_SET.has(feature));
  const unseenFeatures = filteredUnlocked.filter((feature) => !seenSet.has(feature));
  return {
    newlyUnlocked: filteredPending,
    unseenFeatures,
    completedGuides: [...completedGuides],
    pendingGuideId: computePendingGuideId(playerLevel, completedGuides),
  };
}

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const msg = String((error as { message?: unknown }).message ?? '');
  return (
    msg.includes('no such table') ||
    msg.includes('does not exist') ||
    msg.includes('player_onboarding_state')
  );
}

/**
 * 在事务内同步并构建玩家的渐进解锁/指引状态。
 * - 新账号（Lv.1）首次进入：初始化为空已解锁队列，pendingGuideId = 'guide_first_battle'；
 * - 存量老账号（Lv.2+）首次进入：静默回填已解锁与已读，并标记 <= 当前等级的历史指引为已完成，避免弹窗刷屏；
 * - 后续升级跨越阈值：将新解锁的玩法写入 pendingUnlocks（触发客户端庆典）并留作 unseen（展示 NEW 红点）。
 */
export async function syncOnboardingStateInTx(
  repo: OnboardingRepository,
  playerId: string,
  playerLevel: number,
  now: number,
): Promise<OnboardingState> {
  let row;
  try {
    row = await repo.findByPlayerId(playerId);
  } catch (error) {
    // 仅 SQLite 允许在事务内吞掉缺表错误；PostgreSQL 事务内抛 42P01 会置为 aborted，必须直接抛出
    if (getActiveSchemaDialect() === 'sqlite' && isMissingTableError(error)) {
      return {
        newlyUnlocked: [],
        unseenFeatures: [],
        completedGuides: [],
        pendingGuideId: null,
      };
    }
    throw error;
  }

  const currentlyUnlocked = getUnlockedProgressiveFeatures(playerLevel);

  if (!row) {
    const isLegacyAccount = playerLevel > 1;
    const unlockedFeatures = [...currentlyUnlocked];
    const pendingUnlocks: string[] = [];
    const seenFeatures = isLegacyAccount ? [...currentlyUnlocked] : [];
    const completedGuides = isLegacyAccount
      ? CORE_GUIDE_TRIGGERS.filter((t) => playerLevel >= t.minLevel).map((t) => t.guideId)
      : [];

    await repo.upsert({
      playerId,
      unlockedFeaturesJson: JSON.stringify(unlockedFeatures),
      pendingUnlocksJson: JSON.stringify(pendingUnlocks),
      seenFeaturesJson: JSON.stringify(seenFeatures),
      completedGuidesJson: JSON.stringify(completedGuides),
      initializedAt: now,
      updatedAt: now,
    });

    return buildOnboardingState(
      playerLevel,
      unlockedFeatures,
      pendingUnlocks,
      seenFeatures,
      completedGuides,
    );
  }

  const unlockedFeatures = parseStringArray(row.unlockedFeaturesJson);
  const pendingUnlocks = parseStringArray(row.pendingUnlocksJson);
  const seenFeatures = parseStringArray(row.seenFeaturesJson);
  const completedGuides = parseStringArray(row.completedGuidesJson);

  const knownSet = new Set(unlockedFeatures);
  const pendingSet = new Set(pendingUnlocks);
  let dirty = false;

  for (const feature of currentlyUnlocked) {
    if (!knownSet.has(feature)) {
      knownSet.add(feature);
      unlockedFeatures.push(feature);
      if (!pendingSet.has(feature)) {
        pendingSet.add(feature);
        pendingUnlocks.push(feature);
      }
      dirty = true;
    }
  }

  if (dirty) {
    await repo.upsert({
      playerId,
      unlockedFeaturesJson: JSON.stringify(unlockedFeatures),
      pendingUnlocksJson: JSON.stringify(pendingUnlocks),
      seenFeaturesJson: JSON.stringify(seenFeatures),
      completedGuidesJson: JSON.stringify(completedGuides),
      initializedAt: row.initializedAt,
      updatedAt: now,
    });
  }

  return buildOnboardingState(
    playerLevel,
    unlockedFeatures,
    pendingUnlocks,
    seenFeatures,
    completedGuides,
  );
}

/**
 * 只读投影新手引导状态（GET 只读路径专用）：与 syncOnboardingStateInTx 同口径，但不 upsert 任何行。
 */
export async function previewOnboardingStateReadOnly(
  repo: OnboardingRepository,
  playerId: string,
  playerLevel: number,
): Promise<OnboardingState> {
  let row;
  try {
    row = await repo.findByPlayerId(playerId);
  } catch (error) {
    if (getActiveSchemaDialect() === 'sqlite' && isMissingTableError(error)) {
      return { newlyUnlocked: [], unseenFeatures: [], completedGuides: [], pendingGuideId: null };
    }
    throw error;
  }
  const currentlyUnlocked = getUnlockedProgressiveFeatures(playerLevel);
  if (!row) {
    const isLegacyAccount = playerLevel > 1;
    const seenFeatures = isLegacyAccount ? [...currentlyUnlocked] : [];
    const completedGuides = isLegacyAccount
      ? CORE_GUIDE_TRIGGERS.filter((t) => playerLevel >= t.minLevel).map((t) => t.guideId)
      : [];
    return buildOnboardingState(playerLevel, currentlyUnlocked, [], seenFeatures, completedGuides);
  }
  const unlockedFeatures = parseStringArray(row.unlockedFeaturesJson);
  const pendingUnlocks = parseStringArray(row.pendingUnlocksJson);
  const seenFeatures = parseStringArray(row.seenFeaturesJson);
  const completedGuides = parseStringArray(row.completedGuidesJson);
  const knownSet = new Set(unlockedFeatures);
  const pendingSet = new Set(pendingUnlocks);
  for (const feature of currentlyUnlocked) {
    if (!knownSet.has(feature)) {
      knownSet.add(feature);
      unlockedFeatures.push(feature);
      if (!pendingSet.has(feature)) {
        pendingSet.add(feature);
        pendingUnlocks.push(feature);
      }
    }
  }
  return buildOnboardingState(playerLevel, unlockedFeatures, pendingUnlocks, seenFeatures, completedGuides);
}

/**
 * 处理 POST /api/v1/onboarding/ack：持久化庆典确认、入口已读（消 NEW）或指引完成/跳过。
 */
export async function acknowledgeOnboarding(
  handle: DatabaseHandle,
  playerId: string,
  req: OnboardingAckRequest,
  now: number,
): Promise<OnboardingState> {
  await ensureOnboardingSchema(handle);
  return handle.withTransaction(async (tx) => {
    const repos = createRepositories(tx);
    const player = await repos.players.findById(playerId);
    if (!player) throw appError('NOT_FOUND', '玩家不存在');

    // 先确保存在并同步当前等级
    await syncOnboardingStateInTx(repos.onboarding, playerId, player.level, now);

    const repo = repos.onboarding;
    const row = await repo.findByPlayerId(playerId);
    if (!row) throw appError('INTERNAL_ERROR', '初始化新手引导状态失败');

    const unlockedFeatures = parseStringArray(row.unlockedFeaturesJson);
    let pendingUnlocks = parseStringArray(row.pendingUnlocksJson);
    const seenFeatures = parseStringArray(row.seenFeaturesJson);
    const completedGuides = parseStringArray(row.completedGuidesJson);
    let dirty = false;

    if (req.ackUnlock) {
      const next = pendingUnlocks.filter((item) => item !== req.ackUnlock);
      if (next.length !== pendingUnlocks.length) {
        pendingUnlocks = next;
        dirty = true;
      }
    }

    if (req.markSeen) {
      if (!seenFeatures.includes(req.markSeen)) {
        seenFeatures.push(req.markSeen);
        dirty = true;
      }
      const nextPending = pendingUnlocks.filter((item) => item !== req.markSeen);
      if (nextPending.length !== pendingUnlocks.length) {
        pendingUnlocks = nextPending;
        dirty = true;
      }
    }

    const guideDoneId = req.completeGuide ?? req.skipGuide;
    if (guideDoneId && !completedGuides.includes(guideDoneId)) {
      completedGuides.push(guideDoneId);
      dirty = true;
    }

    if (dirty) {
      await repo.upsert({
        playerId,
        unlockedFeaturesJson: JSON.stringify(unlockedFeatures),
        pendingUnlocksJson: JSON.stringify(pendingUnlocks),
        seenFeaturesJson: JSON.stringify(seenFeatures),
        completedGuidesJson: JSON.stringify(completedGuides),
        initializedAt: row.initializedAt,
        updatedAt: now,
      });
    }

    return buildOnboardingState(
      player.level,
      unlockedFeatures,
      pendingUnlocks,
      seenFeatures,
      completedGuides,
    );
  });
}
