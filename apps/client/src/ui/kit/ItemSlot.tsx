import { forwardRef, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { FOCUS_RING } from '../lib/styles';

export type ItemQuality = 'BLUE' | 'PURPLE' | 'GOLD' | 'RED' | 'GOD';

function formatSlotQuantity(quantity: number): string {
  const safe = Math.max(0, Math.round(quantity));
  if (safe >= 100_000_000) return `${(safe / 100_000_000).toFixed(1).replace(/\.0$/, '')}亿`;
  if (safe >= 10_000) return `${(safe / 10_000).toFixed(1).replace(/\.0$/, '')}万`;
  return String(safe);
}

const SCROLL_QUALITY_BORDER: Record<ItemQuality, string> = {
  BLUE: '#3b82b6',
  PURPLE: '#7c5cbf',
  GOLD: '#b68328',
  RED: '#c74636',
  GOD: '#c97a16',
};

const SCROLL_QUALITY_BG: Record<ItemQuality, string> = {
  BLUE: 'linear-gradient(180deg, #eef6fb 0%, #e1edf5 100%)',
  PURPLE: 'linear-gradient(180deg, #f3effa 0%, #e8e0f5 100%)',
  GOLD: 'linear-gradient(180deg, #fbf4e2 0%, #f1e3c0 100%)',
  RED: 'linear-gradient(180deg, #fceee9 0%, #f5dcd4 100%)',
  GOD: 'linear-gradient(180deg, #fdf5df 0%, #f3dfad 100%)',
};

interface QualityMeta {
  label: string;
  accent: string;
  glow: string;
  backdrop: string;
  sheen: string;
}

/**
 * 品质表现对齐原版 `ui_kuang_bai/lv/lan/zi/cheng` 发光品质框思路：
 * 只用品质色边框、内发光与名称颜色区分，不在图标上叠“金/紫/红”文字或角饰。
 */
const QUALITY_META: Record<ItemQuality, QualityMeta> = {
  BLUE: {
    label: '蓝品',
    accent: '#7dd3fc',
    glow: 'rgba(56, 189, 248, 0.34)',
    backdrop: 'radial-gradient(120% 95% at 50% 112%, rgba(14, 116, 144, 0.6) 0%, rgba(8, 28, 44, 0.92) 62%)',
    sheen: 'rgba(186, 230, 253, 0.35)',
  },
  PURPLE: {
    label: '紫品',
    accent: '#c4b5fd',
    glow: 'rgba(139, 92, 246, 0.4)',
    backdrop: 'radial-gradient(120% 95% at 50% 112%, rgba(109, 40, 217, 0.6) 0%, rgba(28, 12, 56, 0.93) 62%)',
    sheen: 'rgba(221, 214, 254, 0.4)',
  },
  GOLD: {
    label: '金品',
    accent: '#f2d58f',
    glow: 'rgba(242, 213, 143, 0.42)',
    backdrop: 'radial-gradient(120% 95% at 50% 112%, rgba(161, 98, 7, 0.6) 0%, rgba(46, 28, 8, 0.93) 62%)',
    sheen: 'rgba(254, 243, 199, 0.45)',
  },
  RED: {
    label: '红品',
    accent: '#fb8f9e',
    glow: 'rgba(244, 63, 94, 0.46)',
    backdrop: 'radial-gradient(120% 95% at 50% 112%, rgba(159, 18, 57, 0.64) 0%, rgba(48, 8, 20, 0.95) 62%)',
    sheen: 'rgba(254, 205, 211, 0.45)',
  },
  GOD: {
    label: '神品',
    accent: '#ffe9a8',
    glow: 'rgba(254, 240, 138, 0.52)',
    backdrop: 'radial-gradient(120% 95% at 50% 112%, rgba(180, 83, 9, 0.68) 0%, rgba(54, 24, 6, 0.95) 64%)',
    sheen: 'rgba(255, 251, 235, 0.55)',
  },
};

/** 品质名称文字色：使用 HEX 而非 Tailwind 默认 oklch 调色板，兼容 Android WebView 110。 */
export const ITEM_QUALITY_NAME_COLOR: Record<ItemQuality, string> = {
  BLUE: '#7dd3fc',
  PURPLE: '#c4b5fd',
  GOLD: '#f2d58f',
  RED: '#fda4af',
  GOD: '#fde68a',
};

const SIZE_CLASS = {
  xs: 'h-[40px] w-[40px]',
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
  tone?: 'stage' | 'scroll';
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
    tone = 'stage',
    disabled = false,
    className = '',
    ...props
  },
  ref,
) {
  const qualityMeta = quality ? QUALITY_META[quality] : null;
  const isScroll = tone === 'scroll';
  const highTier = quality === 'GOLD' || quality === 'RED' || quality === 'GOD';
  const accessibleDetails = [
    label,
    qualityMeta?.label,
    enhancement && enhancement > 0 ? `强化加${enhancement}` : null,
    quantity !== undefined ? `数量${quantity}` : null,
  ].filter((item): item is string => Boolean(item));
  const qualityStyle: CSSProperties | undefined =
    qualityMeta && !selected
      ? isScroll && quality
        ? {
            borderColor: SCROLL_QUALITY_BORDER[quality],
            backgroundImage: SCROLL_QUALITY_BG[quality],
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.75)',
          }
        : {
            borderColor: qualityMeta.accent,
            boxShadow: `0 0 10px ${qualityMeta.glow}, inset 0 0 10px ${qualityMeta.glow}`,
          }
      : undefined;

  return (
    <button
      {...props}
      ref={ref}
      type="button"
      disabled={disabled}
      aria-label={accessibleDetails.join('，')}
      aria-pressed={selected}
      title={label}
      style={qualityStyle}
      className={`pointer-events-auto relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[10px] border p-1 transition-[transform,border-color,background-color,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.96] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:scale-100 ${
        isScroll ? 'bg-[#f4ebd6]' : 'bg-ink-900/65'
      } ${SIZE_CLASS[size]} ${
        qualityMeta ? '' : isScroll ? 'border-[rgba(168,134,72,0.45)]' : 'border-white/20'
      } ${
        selected
          ? 'border-gold-200 ring-2 ring-gold-200/85 shadow-[0_0_18px_rgba(242,213,143,0.46)]'
          : ''
      } ${FOCUS_RING} ${className}`}
    >
      {qualityMeta && !isScroll ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0"
          style={{ background: qualityMeta.backdrop }}
        />
      ) : null}

      {imageSrc ? (
        <img
          src={imageSrc}
          alt=""
          draggable={false}
          loading="lazy"
          className="relative z-[1] h-full w-full rounded-[6px] object-cover"
        />
      ) : (
        <span
          className={`relative z-[1] flex h-full w-full items-center justify-center rounded-[6px] ${
            isScroll ? 'bg-transparent text-[#8c6018]' : 'bg-ink-950/45 text-mist-300'
          }`}
        >
          {fallback}
        </span>
      )}

      {qualityMeta && !isScroll ? (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[2] rounded-[9px]"
            style={{
              boxShadow: `inset 0 0 0 1px ${qualityMeta.accent}66, inset 0 0 14px ${qualityMeta.glow}`,
            }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[2] rounded-[9px]"
            style={{
              background: `linear-gradient(135deg, ${qualityMeta.sheen} 0%, transparent 26%, transparent 74%, ${qualityMeta.sheen} 100%), linear-gradient(180deg, rgba(255,255,255,0.14) 0%, transparent 24%)`,
              opacity: highTier ? 0.6 : 0.36,
            }}
          />
        </>
      ) : null}

      {selected ? (
        <span className="absolute right-1 top-1 z-10 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-gold-200 text-ink-950">
          <Check size={12} strokeWidth={2.6} aria-hidden="true" />
        </span>
      ) : null}

      {enhancement !== undefined && enhancement > 0 ? (
        <span className="absolute bottom-1 left-1 z-10 rounded-[4px] bg-ink-950/80 px-1 text-[11px] font-semibold leading-[15px] tabular-nums text-gold-100">
          +{enhancement}
        </span>
      ) : null}

      {quantity !== undefined ? (
        <span
          className={`absolute z-10 whitespace-nowrap rounded-[4px] font-bold tabular-nums ${
            size === 'xs'
              ? 'bottom-0 right-0 px-0.5 text-[11px] leading-[13px]'
              : 'bottom-0.5 right-0.5 px-1 text-[11px] leading-[15px]'
          } ${
            isScroll
              ? 'bg-[rgba(35,41,56,0.88)] text-[#fbf6e8]'
              : 'bg-ink-950/85 text-mist-100'
          }`}
        >
          {formatSlotQuantity(quantity)}
        </span>
      ) : null}
    </button>
  );
});
