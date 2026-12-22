import { useState } from 'react';
import { Lock, type LucideIcon } from 'lucide-react';

export type GameplayIconTone = 'teal' | 'crimson' | 'gold';

export interface GameplayIconProps {
  asset?: string;
  fallbackIcon: LucideIcon;
  label: string;
  size?: number;
  locked?: boolean;
  unlockLevel?: number;
  badgeCount?: number;
  limitedTag?: string;
  tone?: GameplayIconTone;
  className?: string;
}

const TONE_GLOW: Record<GameplayIconTone, string> = {
  teal: 'ring-jade-300/35 bg-ink-950/45 shadow-[0_6px_18px_rgba(12,68,62,0.32)]',
  crimson: 'ring-rose-300/35 bg-ink-950/45 shadow-[0_6px_18px_rgba(84,22,28,0.35)]',
  gold: 'ring-gold-300/40 bg-ink-950/45 shadow-[0_6px_18px_rgba(78,56,16,0.35)]',
};

export function GameplayIcon({
  asset,
  fallbackIcon: FallbackIcon,
  label,
  size = 72,
  locked = false,
  unlockLevel,
  badgeCount = 0,
  limitedTag,
  tone = 'gold',
  className = '',
}: GameplayIconProps) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(asset) && !failed;
  const fallbackSize = Math.max(18, Math.round(size * 0.42));

  return (
    <span
      data-gameplay-fallback={showImage ? undefined : 'true'}
      className={`relative inline-flex shrink-0 items-center justify-center rounded-2xl ring-1 transition-[transform,opacity,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${TONE_GLOW[tone]} ${className}`}
      style={{ width: size, height: size }}
    >
      {showImage ? (
        <img
          src={asset}
          alt=""
          aria-hidden="true"
          width={size}
          height={size}
          loading="eager"
          decoding="async"
          onError={() => setFailed(true)}
          className={`h-full w-full select-none object-contain p-1 transition-[opacity,filter] duration-200 ${
            locked ? 'opacity-60 grayscale' : 'drop-shadow-[0_4px_10px_rgba(6,12,24,0.65)]'
          }`}
        />
      ) : (
        <FallbackIcon
          size={fallbackSize}
          strokeWidth={1.9}
          aria-hidden="true"
          className={locked ? 'text-mist-400 opacity-60' : 'text-gold-200'}
        />
      )}

      {limitedTag && !locked ? (
        <span className="pointer-events-none absolute -left-1 -top-1 rounded-full bg-cinnabar-600 px-1.5 py-0.5 text-[12px] font-bold leading-none text-gold-100 ring-1 ring-gold-300/60">
          {limitedTag}
        </span>
      ) : null}

      {badgeCount > 0 && !locked ? (
        <span
          aria-label={`${label} ${badgeCount} 项可领取`}
          className="pointer-events-none absolute -right-1 -top-1 flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-cinnabar-500 px-1 text-[12px] font-bold leading-none tabular-nums text-white ring-1 ring-ink-950"
        >
          {badgeCount > 99 ? '99+' : badgeCount}
        </span>
      ) : null}

      {locked ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0.5 bottom-0.5 flex items-center justify-center gap-0.5 rounded-full bg-ink-950/88 px-1.5 py-0.5 text-[12px] font-semibold leading-none text-gold-200 ring-1 ring-gold-300/35"
        >
          <Lock size={11} strokeWidth={2.2} />
          <span className="tabular-nums">Lv.{unlockLevel ?? '?'}</span>
        </span>
      ) : null}
    </span>
  );
}
