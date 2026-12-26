import type { ReactNode } from 'react';
import {
  GAMEPLAY_FEATURE_LABELS,
  getGameplayUnlockLevel,
  isGameplayUnlocked,
  type GameplayFeatureKey,
} from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';

export interface GameplayFeatureGateState {
  feature: GameplayFeatureKey;
  label: string;
  requiredLevel: number;
  currentLevel: number | null;
  unlocked: boolean;
}

/**
 * 审计 P1-4：前端按 GAMEPLAY_UNLOCK_RULES 统一读取玩法解锁门槛。
 * 主公等级未知（尚未登录/快照未到）时放行渲染，最终由服务端 401/403 兜底；
 * 等级已知且未达门槛时 unlocked=false，调用方据此禁发请求、展示解锁等级提示。
 */
export function useGameplayFeatureGate(
  feature: GameplayFeatureKey,
  playerLevelOverride?: number | null,
): GameplayFeatureGateState {
  const storeLevel = usePlayerStore((state) => state.snapshot?.player.level ?? null);
  const currentLevel = playerLevelOverride === undefined ? storeLevel : playerLevelOverride;
  const requiredLevel = getGameplayUnlockLevel(feature);
  return {
    feature,
    label: GAMEPLAY_FEATURE_LABELS[feature],
    requiredLevel,
    currentLevel,
    unlocked: currentLevel === null || isGameplayUnlocked(feature, currentLevel),
  };
}

export interface FeatureLockNoticeProps {
  feature: GameplayFeatureKey;
  /** 可选：覆盖默认的“未达门槛不会发起请求”说明文案 */
  hint?: string;
  /** 可选：显式指定主公等级（SSR/测试或已持有玩家快照的调用方传入，避免重复订阅 store） */
  playerLevel?: number | null;
}

export function FeatureLockNotice({ feature, hint, playerLevel }: FeatureLockNoticeProps) {
  const gate = useGameplayFeatureGate(feature, playerLevel);
  if (gate.unlocked) return null;
  return (
    <div
      data-testid={`feature-lock-notice-${feature}`}
      className="flex h-full min-h-[120px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-gold-300/20 bg-ink-950/40 p-4 text-center"
    >
      <p className="text-[13px] font-semibold text-gold-200">{gate.label}尚未解锁</p>
      <p className="text-[12px] leading-5 text-mist-300">
        需要主公达到 Lv.{gate.requiredLevel}（当前 Lv.{gate.currentLevel ?? 1}）解锁
      </p>
      <p className="text-[12px] leading-5 text-mist-400">{hint ?? '达到等级后自动开放，未达门槛不会发起请求。'}</p>
    </div>
  );
}

export interface FeatureGateProps {
  feature: GameplayFeatureKey;
  children: ReactNode;
  /** 可选：显式指定主公等级（未传时读取 player-store 当前快照） */
  playerLevel?: number | null;
}

/**
 * 未达 GAMEPLAY_UNLOCK_RULES 门槛时不挂载子树（子树内的接口请求不会发出，避免撞 403）。
 * 例：`<FeatureGate feature="wp8-progression"><Wp8ProgressionPanel /></FeatureGate>`
 */
export function FeatureGate({ feature, children, playerLevel }: FeatureGateProps) {
  const gate = useGameplayFeatureGate(feature, playerLevel);
  if (!gate.unlocked) return <FeatureLockNotice feature={feature} playerLevel={playerLevel} />;
  return <>{children}</>;
}
