import type { PlayerStateResponse, Wp14bRawReward } from '@js/shared';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { FOCUS_RING } from '../../lib/styles';
export const ACTION_BUTTON = `inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg border border-gold-300/30 bg-white/[0.05] px-3 text-[12px] font-semibold text-mist-100 hover:border-gold-200/70 hover:bg-white/[0.09] disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`;
export const CHIP = 'inline-flex items-center rounded-full border border-gold-300/20 bg-white/[0.05] px-2 py-1 text-[12px] text-mist-200';
export function formatRawRewards(rewards: readonly Wp14bRawReward[]): string {
  if (rewards.length === 0) return '随机奖励';
  return rewards
    .slice(0, 4)
    .map((reward) => `${reward.label}×${reward.amount}`)
    .join('、');
}

export function pushRewardToast(message: string): void {
  useUiStore.getState().pushToast({ tone: 'reward', title: '奖励已到账', message });
}

export function refreshAfterPlayerState(result: { playerState?: PlayerStateResponse }): void {
  if (result.playerState) usePlayerStore.getState().applySnapshot(result.playerState);
}
