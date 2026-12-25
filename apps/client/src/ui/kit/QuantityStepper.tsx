import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { Minus, Plus } from 'lucide-react';
import { FOCUS_RING } from '../lib/styles';

export interface QuantityStepperProps {
  value: number;
  min?: number;
  max: number;
  step?: number;
  onChange: (next: number) => void;
  /** 视觉主题：宣纸亮底或深空舞台。 */
  tone?: 'scroll' | 'stage';
  /** 是否显示滑轨。 */
  showSlider?: boolean;
  /** 是否显示「最大」快捷按钮。 */
  showMaxButton?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  testId?: string;
  className?: string;
}

/**
 * 手游步进器（- / 滑轨 / + / 最大），零原生数字输入框，全部使用按钮与指针滑轨。
 */
export function QuantityStepper({
  value,
  min = 1,
  max,
  step = 1,
  onChange,
  tone = 'scroll',
  showSlider = true,
  showMaxButton = true,
  disabled = false,
  ariaLabel = '数量选择',
  testId,
  className = '',
}: QuantityStepperProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const safeMax = Math.max(min, max);
  const clamped = Math.min(safeMax, Math.max(min, value));
  const span = Math.max(1, safeMax - min);
  const ratio = ((clamped - min) / span) * 100;

  const commitValue = useCallback(
    (raw: number) => {
      const snapped = Math.round((raw - min) / step) * step + min;
      onChange(Math.min(safeMax, Math.max(min, snapped)));
    },
    [min, onChange, safeMax, step],
  );

  const updateFromClientX = useCallback(
    (clientX: number) => {
      if (disabled || safeMax <= min) return;
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      commitValue(min + pct * (safeMax - min));
    },
    [commitValue, disabled, min, safeMax],
  );

  const handleTrackPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateFromClientX(event.clientX);
  };

  const handleTrackPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    updateFromClientX(event.clientX);
  };

  const isScroll = tone === 'scroll';
  const btnCls = isScroll
    ? 'border border-[rgba(168,134,72,0.42)] bg-[var(--color-scroll-200)] text-[var(--color-ink-text)] hover:bg-[#e5d9be]'
    : 'border border-gold-300/35 bg-ink-900/75 text-gold-100 hover:bg-ink-800/85';
  const textCls = isScroll ? 'text-[var(--color-ink-text)]' : 'text-gold-100';
  const trackBgCls = isScroll ? 'bg-[rgba(168,134,72,0.22)]' : 'bg-white/15';
  const fillBgCls = isScroll ? 'bg-[var(--color-seal-red)]' : 'bg-gold-300';

  return (
    <div
      data-testid={testId}
      aria-label={ariaLabel}
      className={`flex min-w-0 flex-wrap items-center gap-2 ${className}`}
    >
      <button
        type="button"
        aria-label="减少数量"
        disabled={disabled || clamped <= min}
        onClick={() => commitValue(clamped - step)}
        className={`inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[10px] transition-[transform,background-color,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.95] disabled:opacity-40 motion-reduce:transition-none ${btnCls} ${FOCUS_RING}`}
      >
        <Minus size={16} aria-hidden="true" />
      </button>

      {showSlider ? (
        <div
          ref={trackRef}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label={ariaLabel}
          aria-valuemin={min}
          aria-valuemax={safeMax}
          aria-valuenow={clamped}
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handleTrackPointerMove}
          onKeyDown={(event) => {
            if (disabled) return;
            if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
              event.preventDefault();
              commitValue(clamped + step);
            } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
              event.preventDefault();
              commitValue(clamped - step);
            } else if (event.key === 'Home') {
              event.preventDefault();
              commitValue(min);
            } else if (event.key === 'End') {
              event.preventDefault();
              commitValue(safeMax);
            }
          }}
          className={`relative flex h-[44px] min-w-[96px] flex-1 touch-none items-center px-1 ${
            disabled ? 'opacity-45' : 'cursor-pointer'
          } ${FOCUS_RING}`}
        >
          <span className={`relative h-[6px] w-full overflow-hidden rounded-full ${trackBgCls}`}>
            <span
              className={`absolute inset-y-0 left-0 rounded-full ${fillBgCls}`}
              style={{ width: `${ratio}%` }}
            />
          </span>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#fbf8f0] bg-[var(--color-gold-ink)] shadow-[0_2px_6px_rgba(30,22,12,0.3)]"
            style={{ left: `calc(${ratio}% * 0.92 + 4%)` }}
          />
        </div>
      ) : null}

      <span className={`min-w-[44px] text-center text-[15px] font-bold tabular-nums ${textCls}`}>
        {clamped}
      </span>

      <button
        type="button"
        aria-label="增加数量"
        disabled={disabled || clamped >= safeMax}
        onClick={() => commitValue(clamped + step)}
        className={`inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[10px] transition-[transform,background-color,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.95] disabled:opacity-40 motion-reduce:transition-none ${btnCls} ${FOCUS_RING}`}
      >
        <Plus size={16} aria-hidden="true" />
      </button>

      {showMaxButton ? (
        <button
          type="button"
          disabled={disabled || clamped >= safeMax}
          onClick={() => commitValue(safeMax)}
          className={`inline-flex h-[44px] shrink-0 items-center justify-center rounded-[10px] px-3 text-[13px] font-semibold transition-[transform,background-color,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] disabled:opacity-40 motion-reduce:transition-none ${btnCls} ${FOCUS_RING}`}
        >
          最大
        </button>
      ) : null}
    </div>
  );
}
