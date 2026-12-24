import { Coins, Crown, Flame, Gem, Gift, Heart, Sparkles, Zap } from 'lucide-react';
import { ItemSlot, type ItemQuality } from './ItemSlot';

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
  size?: 'sm' | 'md';
  tone?: 'scroll' | 'stage';
  /** 超出数量时折叠为 +N 提示。 */
  maxVisible?: number;
  className?: string;
}

function defaultRewardIcon(type?: string) {
  switch (type) {
    case 'GOLD':
      return <Gem size={20} className="text-[#f2d58f]" aria-hidden="true" />;
    case 'COPPER':
      return <Coins size={20} className="text-[#e8bd6a]" aria-hidden="true" />;
    case 'SPIRIT':
      return <Sparkles size={20} className="text-[#78e0c9]" aria-hidden="true" />;
    case 'STAMINA':
      return <Zap size={20} className="text-[#7dd3fc]" aria-hidden="true" />;
    case 'FRIENDSHIP':
      return <Heart size={20} className="text-[#fda4af]" aria-hidden="true" />;
    case 'VIP_GROWTH':
      return <Crown size={20} className="text-[#fde68a]" aria-hidden="true" />;
    case 'PLAYER_EXP':
      return <Flame size={20} className="text-[#fbbf24]" aria-hidden="true" />;
    default:
      return <Gift size={20} className="text-[#f2d58f]" aria-hidden="true" />;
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

  return (
    <div className={`flex flex-wrap items-start gap-2 ${className}`}>
      {visible.map((item, idx) => (
        <div
          key={item.key ?? `${item.type ?? 'reward'}-${item.label}-${idx}`}
          className="flex w-[56px] flex-col items-center gap-1"
        >
          <ItemSlot
            label={item.label}
            imageSrc={item.imageSrc}
            quality={item.quality ?? 'GOLD'}
            quantity={item.quantity}
            size={size}
            onClick={item.onClick}
            disabled={!item.onClick}
            fallback={defaultRewardIcon(item.type)}
            className={!item.onClick ? 'cursor-default opacity-100' : ''}
          />
          <span className={`line-clamp-1 w-full text-center text-[12px] leading-tight ${captionCls}`}>
            {item.label}
          </span>
        </div>
      ))}
      {hiddenCount > 0 ? (
        <div className="flex h-[48px] min-w-[44px] items-center justify-center rounded-[10px] border border-[var(--color-scroll-border)] bg-[var(--color-scroll-200)] px-2 text-[12px] font-semibold tabular-nums text-[var(--color-ink-muted)]">
          +{hiddenCount}
        </div>
      ) : null}
    </div>
  );
}
