/**
 * 阶段 7 · T7-A2 41 木人机关 多段连斩回放衔接条。
 * ref: docs/plans/PHASE-7-TASK-LIST.md T7-A2 §8-3（不修改全局回放引擎，仅调用 openReportReplay）。
 */
import { FOCUS_RING } from '../lib/styles';

export interface WoodWarReplayChainBarProps {
  readonly index: number;
  readonly total: number;
  readonly layer: number;
  readonly autoNext: boolean;
  readonly onNext?: () => void;
  readonly onClose?: () => void;
  readonly onToggleAuto?: (next: boolean) => void;
}

export function WoodWarReplayChainBarView({
  index,
  total,
  layer,
  autoNext,
  onNext,
  onClose,
  onToggleAuto,
}: WoodWarReplayChainBarProps) {
  const hasNext = index < total - 1;
  return (
    <div
      data-testid="wood-war-replay-chain"
      className="pointer-events-auto fixed top-4 left-1/2 z-[130] flex w-[92%] max-w-[620px] -translate-x-1/2 flex-wrap items-center justify-between gap-2 rounded-2xl border border-gold-300/45 bg-ink-950/92 px-3 py-2 shadow-2xl backdrop-blur-md"
    >
      <span className="text-[13px] font-semibold text-gold-100" data-testid="wood-war-replay-progress">
        木人连斩回放：第 {index + 1} / {total} 段（第{layer}层）
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 text-[12px] text-mist-200">
          <input
            type="checkbox"
            data-testid="wood-war-replay-auto"
            checked={autoNext}
            onChange={(event) => onToggleAuto?.(event.target.checked)}
            className="h-4 w-4 accent-amber-400"
          />
          自动连播
        </label>
        {hasNext ? (
          <button
            type="button"
            data-testid="wood-war-replay-next"
            onClick={onNext}
            className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border border-gold-300/55 bg-gold-500/25 px-4 text-[13px] font-semibold text-gold-100 hover:bg-gold-500/35 ${FOCUS_RING}`}
          >
            下一段
          </button>
        ) : null}
        <button
          type="button"
          data-testid="wood-war-replay-close"
          onClick={onClose}
          className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/15 bg-white/5 px-3 text-[13px] font-semibold text-mist-100 hover:bg-white/10 ${FOCUS_RING}`}
        >
          关闭连播
        </button>
      </div>
    </div>
  );
}
