import { Check, Leaf, Sparkles, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { QUALITY_LEVELS, QUALITY_META } from '../../stores/ui-store';
import type { QualityLevel } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';

const QUALITY_ICONS: Record<QualityLevel, LucideIcon> = {
  ultra: Sparkles,
  balanced: Zap,
  saver: Leaf,
};

export interface QualityOptionListProps {
  quality: QualityLevel;
  onSelect: (level: QualityLevel) => void;
}

export function QualityOptionList({ quality, onSelect }: QualityOptionListProps) {
  return (
    <div className="flex flex-col gap-1.5" role="group" aria-label="画质档位">
      {QUALITY_LEVELS.map((level) => {
        const meta = QUALITY_META[level];
        const active = level === quality;
        const Icon = QUALITY_ICONS[level];
        return (
          <button
            key={level}
            type="button"
            onClick={() => onSelect(level)}
            aria-pressed={active}
            className={`flex min-h-[52px] w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-[background-color,border-color,transform] duration-150 active:scale-[0.985] ${FOCUS_RING} ${
              active
                ? 'border-gold-300/70 bg-jade-500/20 shadow-[inset_0_0_18px_rgba(63,165,142,0.16)]'
                : 'border-gold-300/10 bg-ink-950/25 hover:border-gold-300/30 hover:bg-ink-800/40'
            }`}
          >
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                active
                  ? 'border-gold-300/50 bg-jade-600/30 text-gold-200'
                  : 'border-gold-300/10 bg-ink-950/30 text-mist-300'
              }`}
            >
              <Icon size={17} strokeWidth={1.9} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span
                  className={`text-sm font-semibold ${active ? 'text-gold-200' : 'text-mist-100'}`}
                >
                  {meta.label}
                </span>
                {active ? (
                  <span className="rounded-md border border-gold-300/30 bg-gold-400/10 px-1.5 py-0.5 text-[9px] font-medium leading-none text-gold-200">
                    当前
                  </span>
                ) : null}
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-mist-300">
                {meta.hint}
              </span>
            </span>
            {active ? (
              <Check size={16} strokeWidth={2.2} className="shrink-0 text-gold-300" aria-hidden="true" />
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
