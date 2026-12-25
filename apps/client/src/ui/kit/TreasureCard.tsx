import { useState, type ReactNode } from 'react';
import { Package } from 'lucide-react';
import { resolvePublicAssetUrl } from '../../net/endpoints';
import { FOCUS_RING } from '../lib/styles';
import type { ItemQuality } from './ItemSlot';

const AURA_COLOR: Record<ItemQuality, string> = {
  BLUE: 'radial-gradient(circle, rgba(56,189,248,0.28) 0%, rgba(56,189,248,0.06) 58%, transparent 76%)',
  PURPLE: 'radial-gradient(circle, rgba(139,92,246,0.3) 0%, rgba(139,92,246,0.08) 58%, transparent 76%)',
  GOLD: 'radial-gradient(circle, rgba(200,151,66,0.34) 0%, rgba(200,151,66,0.09) 58%, transparent 76%)',
  RED: 'radial-gradient(circle, rgba(199,70,54,0.32) 0%, rgba(199,70,54,0.08) 58%, transparent 76%)',
  GOD: 'radial-gradient(circle, rgba(226,184,98,0.42) 0%, rgba(199,70,54,0.12) 56%, transparent 78%)',
};

export interface TreasureCardProps {
  /** 商品名称。 */
  name: string;
  /** 可选简介（单行截断）。 */
  subtitle?: string;
  /** 珍宝器物图片路径（走 resolvePublicAssetUrl，无图自动退化图标）。 */
  imageSrc?: string;
  /** 图片缺失时的图标占位。 */
  fallbackIcon?: ReactNode;
  /** 品质光晕。 */
  quality?: ItemQuality;
  /** 右上角朱砂折数/限购印章文字（仅限促销/限购真实信息）。 */
  sealText?: string;
  /** 价格主文案（如 `30 元宝` / `¥30` / `免费领取`）。 */
  priceLabel: string;
  /** 原价划线文案（可选）。 */
  originalPriceLabel?: string;
  /** 剩余/限购提示（如 `今日 1/2`）。 */
  quotaLabel?: string;
  /** 货币图标。 */
  currencyIcon?: ReactNode;
  /** 禁用/售罄态。 */
  disabled?: boolean;
  /** 点击购买/查看详情。 */
  onAction: () => void;
  /** 唯一价格印章上的动作文案（为空则直接显示 priceLabel）。 */
  actionLabel?: string;
  testId?: string;
  className?: string;
}

/**
 * 3:4 竖版象牙宣纸珍宝货架牌。
 * - 上方：68×68 品质光晕大图标 + 可选朱砂印章；
 * - 中部：深墨字品名与限购说明；
 * - 底部：唯一价格印章按钮（>=44px 热区）。
 */
export function TreasureCard({
  name,
  subtitle,
  imageSrc,
  fallbackIcon,
  quality = 'GOLD',
  sealText,
  priceLabel,
  originalPriceLabel,
  quotaLabel,
  currencyIcon,
  disabled = false,
  onAction,
  actionLabel,
  testId,
  className = '',
}: TreasureCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <article
      data-testid={testId}
      className={`scroll-card relative flex min-w-0 flex-col justify-between overflow-hidden rounded-[12px] p-2 text-[var(--color-ink-text)] transition-[transform,box-shadow,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] lg:p-3 motion-reduce:transition-none ${
        disabled ? 'opacity-65' : 'hover:-translate-y-0.5'
      } ${className}`}
    >
      {sealText ? (
        <span className="pointer-events-none absolute right-1 top-1 z-[2] rounded-[5px] bg-[var(--color-seal-red)] px-1.5 py-0.5 text-[11px] font-bold leading-none text-[#fbf8f0] shadow-[0_2px_6px_rgba(110,28,20,0.28)]">
          {sealText}
        </span>
      ) : null}

      <div className="flex flex-col items-center pt-2 text-center lg:pt-1">
        <div
          className="relative flex h-[44px] w-[44px] shrink-0 items-center justify-center overflow-hidden rounded-[10px] lg:h-[72px] lg:w-[72px]"
          style={{ backgroundImage: AURA_COLOR[quality] }}
        >
          {imageSrc && !imgFailed ? (
            <img
              src={resolvePublicAssetUrl(imageSrc)}
              alt=""
              draggable={false}
              loading="lazy"
              onError={() => setImgFailed(true)}
              className="h-[40px] w-[40px] select-none object-contain drop-shadow-[0_4px_8px_rgba(68,48,18,0.2)] lg:h-[64px] lg:w-[64px]"
            />
          ) : (
            <span className="flex h-[40px] w-[40px] items-center justify-center rounded-[10px] border border-[rgba(168,134,72,0.36)] bg-[var(--color-scroll-200)] text-[var(--color-gold-ink)] lg:h-[56px] lg:w-[56px] lg:rounded-[12px]">
              {fallbackIcon ?? <Package size={20} strokeWidth={1.7} aria-hidden="true" />}
            </span>
          )}
        </div>

        <h4 className="mt-1 line-clamp-1 w-full text-[13px] font-bold leading-snug text-[var(--color-ink-text)] lg:mt-1.5 lg:text-[14px]">
          {name}
        </h4>
        {subtitle ? (
          <p className="mt-0.5 line-clamp-1 min-h-0 w-full text-[11px] leading-snug text-[var(--color-ink-muted)] lg:line-clamp-2 lg:min-h-[30px] lg:text-[12px]">
            {subtitle}
          </p>
        ) : null}
        {quotaLabel ? (
          <span className="mt-0.5 tabular-nums text-[11px] font-medium text-[var(--color-jade-ink)] lg:mt-1 lg:text-[12px]">
            {quotaLabel}
          </span>
        ) : null}
      </div>

      <div className="mt-1.5 flex flex-col gap-0.5 lg:mt-2.5 lg:gap-1">
        {originalPriceLabel ? (
          <span className="text-center tabular-nums text-[11px] leading-none text-[var(--color-ink-muted)] line-through">
            {originalPriceLabel}
          </span>
        ) : null}
        <button
          type="button"
          disabled={disabled}
          onClick={onAction}
          className={`seal-cta inline-flex min-h-[44px] w-full min-w-[44px] items-center justify-center gap-1 rounded-[10px] px-2 text-[12px] font-bold tabular-nums transition-[transform,filter,opacity] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-65 lg:px-3 lg:text-[14px] motion-reduce:transition-none ${FOCUS_RING}`}
        >
          {currencyIcon}
          <span className="truncate">{actionLabel ?? priceLabel}</span>
        </button>
      </div>
    </article>
  );
}
