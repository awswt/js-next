import { Gift, Sparkles } from 'lucide-react';
import type { PlayerCheckinResponse } from '@js/shared';
import { useUiStore } from '../../stores/ui-store';
import { formatRewards } from '../../lib/format';
import { ModalHeader } from '../components/ModalChrome';
import { RewardChips } from '../components/RewardChips';
import { FOCUS_RING, TOUCH_TARGET } from '../lib/styles';

export function CheckinModal({ result }: { result: PlayerCheckinResponse }) {
  const closeModal = useUiStore((state) => state.closeModal);

  return (
    <div className="flex max-h-[calc(100dvh_-_16px)] min-h-0 w-full flex-col">
      <ModalHeader
        eyebrow="云城日课 · 签到有礼"
        title="每日签到"
        badge={
          <span className="rounded-lg border border-gold-300/30 bg-gold-400/10 px-2 py-0.5 text-[10px] font-semibold leading-none text-gold-200">
            第 {result.day} 天
          </span>
        }
        subtitle={`连续签到 ${result.streak} 天，云城福礼已备好。`}
        icon={<Sparkles size={20} strokeWidth={1.9} aria-hidden="true" />}
        onClose={closeModal}
      />

      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-gold-300/20 bg-ink-950/30 px-3 py-3.5 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-gold-300/50 bg-jade-600/25 text-gold-200 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
            <Gift size={26} strokeWidth={1.8} aria-hidden="true" />
          </span>
          <p className="font-display text-lg font-semibold tracking-wide text-gold-200">
            第 {result.day} 天福礼
          </p>
          <p className="text-xs text-mist-300">
            连续签到 <span className="tabular font-semibold text-jade-300">{result.streak}</span> 天
          </p>
          <div className="mt-1 flex justify-center">
            <RewardChips rewards={result.rewards} emptyText="今日福礼已领取" />
          </div>
          <p className="mt-0.5 text-[11px] text-mist-500">
            福礼合计：{formatRewards(result.rewards)}
          </p>
        </div>
      </div>

      <div className="shrink-0 border-t border-gold-300/16 bg-ink-950/20 p-3 sm:p-3.5">
        <button
          type="button"
          onClick={() => closeModal()}
          className={`gold-cta inline-flex w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-bold tracking-wide ${TOUCH_TARGET} ${FOCUS_RING} transition-[transform,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98]`}
        >
          收下福礼
        </button>
      </div>
    </div>
  );
}
