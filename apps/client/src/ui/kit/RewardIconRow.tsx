import { Coins, Crown, Flame, Gift, Heart, Sparkles, Wheat } from 'lucide-react';
import { ItemSlot, type ItemQuality } from './ItemSlot';
import { YuanbaoIcon } from './YuanbaoIcon';

export interface RewardDisplayItem {
  key?: string;
  label: string;
  quantity?: number;
  quality?: ItemQuality;
  imageSrc?: string;
  type?: string;
  onClick?: () => void;
}

export interface RewardIconRowProps {
  items: readonly RewardDisplayItem[];
  size?: 'xs' | 'sm' | 'md';
  tone?: 'scroll' | 'stage';
  /** 超出数量时折叠为 +N 提示。 */
  maxVisible?: number;
  className?: string;
}

function defaultRewardIcon(type?: string, tone: 'scroll' | 'stage' = 'scroll') {
  const isScroll = tone === 'scroll';
  switch (type) {
    case 'GOLD':
      return <YuanbaoIcon size={20} className={isScroll ? 'text-[#9a6c1c]' : 'text-[#f2d58f]'} />;
    case 'COPPER':
      return <Coins size={19} className={isScroll ? 'text-[#a3721e]' : 'text-[#e8bd6a]'} aria-hidden="true" />;
    case 'SPIRIT':
      return <Sparkles size={19} className={isScroll ? 'text-[#1d7a6e]' : 'text-[#78e0c9]'} aria-hidden="true" />;
    case 'STAMINA':
      return <Wheat size={19} className={isScroll ? 'text-[#2b6ea8]' : 'text-[#7dd3fc]'} aria-hidden="true" />;
    case 'FRIENDSHIP':
      return <Heart size={19} className={isScroll ? 'text-[#c74636]' : 'text-[#fda4af]'} aria-hidden="true" />;
    case 'VIP_GROWTH':
      return <Crown size={19} className={isScroll ? 'text-[#9a6c1c]' : 'text-[#fde68a]'} aria-hidden="true" />;
    case 'PLAYER_EXP':
      return <Flame size={19} className={isScroll ? 'text-[#c74636]' : 'text-[#fbbf24]'} aria-hidden="true" />;
    default:
      return <Gift size={19} className={isScroll ? 'text-[#9a6c1c]' : 'text-[#f2d58f]'} aria-hidden="true" />;
  }
}

/**
 * 品质器物图标列：以可视槽位代替逗号拼接的纯文字奖励串。
 */
export function RewardIconRow({
  items,
  size = 'sm',
  tone = 'scroll',
  maxVisible = 8,
  className = '',
}: RewardIconRowProps) {
  const visible = items.slice(0, maxVisible);
  const hiddenCount = Math.max(0, items.length - visible.length);
  const captionCls =
    tone === 'scroll' ? 'text-[var(--color-ink-muted)]' : 'text-mist-300';
  const isXs = size === 'xs';
  const totalSlots = visible.length + (hiddenCount > 0 ? 1 : 0);
  const xsGridCls = totalSlots >= 4 ? 'grid grid-cols-4 gap-0.5' : 'grid grid-cols-3 gap-1';
  const xsSlotCls = totalSlots >= 4 ? '!h-[30px] !w-[30px]' : '!h-[32px] !w-[32px]';

  return (
    <div
      className={
        isXs
          ? `${xsGridCls} ${className}`
          : `flex flex-wrap items-start gap-1.5 ${className}`
      }
    >
      {visible.map((item, idx) => (
        <div
          key={item.key ?? `${item.type ?? 'reward'}-${item.label}-${idx}`}
          className={`flex ${isXs ? 'min-w-0' : 'w-[54px]'} flex-col items-center gap-0.5`}
        >
          <ItemSlot
            label={item.label}
            imageSrc={item.imageSrc}
            quality={item.quality ?? 'GOLD'}
            quantity={item.quantity}
            size={size}
            tone={tone}
            onClick={item.onClick}
            disabled={!item.onClick}
            fallback={defaultRewardIcon(item.type, tone)}
            className={`${!item.onClick ? 'cursor-default opacity-100' : ''} ${isXs ? xsSlotCls : ''}`}
          />
          <span className={`line-clamp-1 w-full text-center text-[11px] leading-tight ${captionCls}`}>
            {item.label}
          </span>
        </div>
      ))}
      {hiddenCount > 0 ? (
        <div
          className={`flex items-center justify-center rounded-[10px] border border-[var(--color-scroll-border)] bg-[var(--color-scroll-200)] px-1 text-[12px] font-semibold tabular-nums text-[var(--color-ink-muted)] ${
            isXs ? 'h-[30px] min-w-0' : 'h-[40px] min-w-[38px] px-1.5'
          }`}
        >
          +{hiddenCount}
        </div>
      ) : null}
    </div>
  );
}
