import { Gift } from 'lucide-react';
import type { Reward } from '@js/shared';
import { formatReward, formatRewards } from '../../lib/format';

export interface RewardChipsProps {
  rewards: readonly Reward[];
  emptyText?: string;
}

export function RewardChips({ rewards, emptyText = '本次未获得奖励' }: RewardChipsProps) {
  if (rewards.length === 0) {
    return <p className="text-xs text-mist-500">{emptyText}</p>;
  }

  return (
    <div
      className="flex flex-wrap gap-1.5"
      aria-label={`奖励：${formatRewards([...rewards])}`}
    >
      {rewards.map((reward, index) => (
        <span
          key={`${reward.type}-${reward.itemId ?? 'res'}-${index}`}
          className="inline-flex items-center gap-1 rounded-lg border border-gold-300/30 bg-gold-400/10 px-2 py-1 text-[11px] font-medium text-gold-200 sm:text-xs"
        >
          <Gift size={13} strokeWidth={1.9} aria-hidden="true" className="shrink-0 text-gold-300" />
          <span className="tabular">{formatReward(reward)}</span>
        </span>
      ))}
    </div>
  );
}
