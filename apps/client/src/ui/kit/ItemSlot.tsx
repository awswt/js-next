import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { FOCUS_RING } from '../lib/styles';

export type ItemQuality = 'BLUE' | 'PURPLE' | 'GOLD' | 'RED' | 'GOD';

const QUALITY_META: Record<
  ItemQuality,
  { label: string; frameClass: string; cueClass: string }
> = {
  BLUE: {
    label: '蓝品',
    frameClass: 'border-sky-300/70 shadow-[inset_0_0_14px_rgba(125,211,252,0.16)]',
    cueClass: 'text-sky-100',
  },
  PURPLE: {
    label: '紫品',
    frameClass: 'border-violet-300/75 shadow-[inset_0_0_14px_rgba(196,181,253,0.18)]',
    cueClass: 'text-violet-100',
  },
  GOLD: {
    label: '金品',
    frameClass: 'border-gold-300/85 shadow-[inset_0_0_14px_rgba(242,213,143,0.2)]',
    cueClass: 'text-gold-100',
  },
  RED: {
    label: '红品',
    frameClass: 'border-rose-300/80 shadow-[inset_0_0_14px_rgba(253,164,175,0.2)]',
    cueClass: 'text-rose-100',
  },
  GOD: {
    label: '神品',
    frameClass: 'border-amber-100/90 shadow-[inset_0_0_16px_rgba(254,243,199,0.24)]',
    cueClass: 'text-amber-50',
  },
};

const SIZE_CLASS = {
  sm: 'h-[48px] w-[48px]',
  md: 'h-[64px] w-[64px]',
  lg: 'h-[80px] w-[80px]',
} as const;

export interface ItemSlotProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  label: string;
  imageSrc?: string;
  fallback?: ReactNode;
  quality?: ItemQuality;
  enhancement?: number;
  quantity?: number;
  selected?: boolean;
  size?: keyof typeof SIZE_CLASS;
}

export const ItemSlot = forwardRef<HTMLButtonElement, ItemSlotProps>(function ItemSlot(
  {
    label,
    imageSrc,
    fallback,
    quality,
    enhancement,
    quantity,
    selected = false,
    size = 'md',
    disabled = false,
    className = '',
    ...props
  },
  ref,
) {
  const qualityMeta = quality ? QUALITY_META[quality] : null;
  const accessibleDetails = [
    label,
    qualityMeta?.label,
    enhancement && enhancement > 0 ? `强化加${enhancement}` : null,
    quantity !== undefined ? `数量${quantity}` : null,
  ].filter((item): item is string => Boolean(item));

  return (
    <button
      {...props}
      ref={ref}
      type="button"
      disabled={disabled}
      aria-label={accessibleDetails.join('，')}
      aria-pressed={selected}
      title={label}
      className={`pointer-events-auto relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[10px] border bg-ink-900/65 p-1 transition-[transform,border-color,background-color,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:scale-100 ${SIZE_CLASS[size]} ${
        qualityMeta?.frameClass ?? 'border-white/20'
      } ${
        selected
          ? 'border-gold-200 ring-2 ring-gold-200/85 shadow-[0_0_18px_rgba(242,213,143,0.46)]'
          : ''
      } ${FOCUS_RING} ${className}`}
    >
      {imageSrc ? (
        <img
          src={imageSrc}
          alt=""
          draggable={false}
          loading="lazy"
          className="h-full w-full rounded-[6px] object-cover"
        />
      ) : (
        <span className="flex h-full w-full items-center justify-center rounded-[6px] bg-ink-950/45 text-mist-300">
          {fallback}
        </span>
      )}

      {qualityMeta ? (
        <span
          className={`absolute left-1 top-1 rounded-[4px] bg-ink-950/80 px-1 text-[12px] leading-[16px] ${qualityMeta.cueClass}`}
        >
          {qualityMeta.label.slice(0, 1)}
        </span>
      ) : null}

      {selected ? (
        <span className="absolute right-1 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-gold-200 text-ink-950">
          <Check size={12} strokeWidth={2.6} aria-hidden="true" />
        </span>
      ) : null}

      {enhancement !== undefined && enhancement > 0 ? (
        <span className="absolute bottom-1 left-1 rounded-[4px] bg-ink-950/80 px-1 text-[12px] font-semibold leading-[16px] tabular-nums text-gold-100">
          +{enhancement}
        </span>
      ) : null}

      {quantity !== undefined ? (
        <span className="absolute bottom-1 right-1 rounded-[4px] bg-ink-950/80 px-1 text-[12px] font-semibold leading-[16px] tabular-nums text-mist-100">
          {quantity > 99 ? '99+' : quantity}
        </span>
      ) : null}
    </button>
  );
});
