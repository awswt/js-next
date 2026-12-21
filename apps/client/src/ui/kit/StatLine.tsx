import type { ReactNode } from 'react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';

export interface StatDelta {
  value: ReactNode;
  direction: 'increase' | 'decrease';
}

export interface StatLineProps {
  label: ReactNode;
  value: ReactNode;
  delta?: StatDelta;
  className?: string;
}

export function StatLine({ label, value, delta, className = '' }: StatLineProps) {
  const increasing = delta?.direction === 'increase';

  return (
    <div
      className={`relative flex min-h-[36px] min-w-0 items-center justify-between gap-3 py-1.5 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-gradient-to-r after:from-transparent after:via-gold-300/28 after:to-transparent ${className}`}
    >
      <span className="min-w-0 text-[12px] leading-snug text-mist-300 sm:text-[13px]">{label}</span>
      <span className="flex min-w-0 shrink-0 items-baseline justify-end gap-2 text-right">
        <span className="tabular-nums text-[14px] font-semibold leading-snug text-mist-100 sm:text-[15px]">
          {value}
        </span>
        {delta ? (
          <span
            className={`inline-flex shrink-0 items-center gap-0.5 text-[12px] font-semibold tabular-nums ${
              increasing ? 'text-jade-300' : 'text-cinnabar-400'
            }`}
          >
            {increasing ? (
              <ArrowUpRight size={14} strokeWidth={2.2} aria-hidden="true" />
            ) : (
              <ArrowDownRight size={14} strokeWidth={2.2} aria-hidden="true" />
            )}
            <span className="sr-only">{increasing ? '提升' : '降低'}</span>
            <span aria-hidden="true">{increasing ? '+' : '−'}</span>
            <span>{delta.value}</span>
          </span>
        ) : null}
      </span>
    </div>
  );
}
