import { useMemo, useState } from 'react';
import { Gem, Lock, Sparkles } from 'lucide-react';
import type { MallOverviewResponse, MallRechargeTierView } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { resolvePublicAssetUrl } from '../../../net/endpoints';
import { ScrollSheet } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import {
  SCROLL_SEAL_BTN,
  VAULT_TIER_IMAGES,
} from './mall-v2-shared';

const TIER_AURA = [
  'radial-gradient(circle, rgba(96,165,250,0.22) 0%, transparent 72%)',
  'radial-gradient(circle, rgba(29,122,110,0.24) 0%, transparent 72%)',
  'radial-gradient(circle, rgba(139,92,246,0.26) 0%, transparent 72%)',
  'radial-gradient(circle, rgba(217,140,62,0.28) 0%, transparent 72%)',
  'radial-gradient(circle, rgba(199,70,54,0.28) 0%, transparent 72%)',
  'radial-gradient(circle, rgba(226,184,98,0.42) 0%, rgba(199,70,54,0.12) 56%, transparent 76%)',
] as const;

interface TierCardProps {
  tier: MallRechargeTierView;
  index: number;
  paymentChannelsEnabled: boolean;
  busy: boolean;
  onRecharge: (tier: MallRechargeTierView) => void;
}

function VaultTierCard({
  tier,
  index,
  paymentChannelsEnabled,
  busy,
  onRecharge,
}: TierCardProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const imgIdx = Math.min(VAULT_TIER_IMAGES.length - 1, index);
  const imageSrc = VAULT_TIER_IMAGES[imgIdx] ?? VAULT_TIER_IMAGES[0]!;
  const aura = TIER_AURA[imgIdx] ?? TIER_AURA[0]!;
  const sealText = paymentChannelsEnabled && tier.isFirstEligible ? '首充双倍' : tier.badge;

  return (
    <article
      data-testid={`mall-tier-${tier.id}`}
      className={`scroll-card relative flex min-w-0 flex-col justify-between overflow-hidden rounded-[12px] p-2 text-[#232938] transition-[transform,box-shadow,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] lg:rounded-[14px] lg:p-3.5 motion-reduce:transition-none ${
        index === 5 ? 'border-[rgba(199,70,54,0.42)]' : ''
      } ${paymentChannelsEnabled ? 'hover:-translate-y-0.5' : ''}`}
    >
      {sealText ? (
        <span className="pointer-events-none absolute right-1.5 top-1.5 z-[2] rounded-[6px] bg-[#c74636] px-1.5 py-0.5 text-[12px] font-bold leading-tight text-[#fbf8f0] shadow-[0_2px_6px_rgba(110,28,20,0.26)] lg:right-2.5 lg:top-2.5 lg:px-2">
          {sealText}
        </span>
      ) : null}

      <div className="flex flex-col items-center pt-0.5 text-center">
        <div
          className="relative flex h-[40px] w-[44px] items-center justify-center rounded-full lg:h-[96px] lg:w-[108px]"
          style={{ backgroundImage: aura }}
        >
          {!imgFailed ? (
            <img
              src={resolvePublicAssetUrl(imageSrc)}
              alt=""
              draggable={false}
              loading="lazy"
              onError={() => setImgFailed(true)}
              className="h-[36px] w-[36px] select-none object-contain drop-shadow-[0_8px_14px_rgba(68,48,18,0.24)] lg:h-[88px] lg:w-[88px]"
            />
          ) : (
            <span className="scroll-tray flex h-[36px] w-[36px] items-center justify-center rounded-[10px] text-[#9a6c1c] lg:h-[64px] lg:w-[64px] lg:rounded-[12px]">
              <Gem size={18} strokeWidth={1.7} aria-hidden="true" />
            </span>
          )}
        </div>

        <h4 className="mt-0.5 line-clamp-1 font-display text-[13px] font-bold text-[#232938] lg:mt-1 lg:text-[15px]">
          {tier.label}
        </h4>
        <div className="tabular-nums text-[15px] font-bold leading-tight text-[#9a6c1c] lg:mt-0.5 lg:text-[19px]">
          {formatNumber(tier.baseGold)} 元宝
        </div>

        <div className="mt-0.5 flex min-h-[18px] flex-wrap items-center justify-center gap-x-1.5 text-[12px] tabular-nums lg:mt-1.5 lg:min-h-[22px] lg:gap-x-2">
          {tier.bonusGold > 0 ? (
            <span className="inline-flex items-center gap-0.5 font-semibold text-[#1d7a6e]">
              <Sparkles size={11} aria-hidden="true" />
              赠 {formatNumber(tier.bonusGold)}
            </span>
          ) : null}
          {tier.vipGrowth > 0 ? (
            <span className="text-[#5d6475]">+{formatNumber(tier.vipGrowth)} 仙缘</span>
          ) : null}
        </div>
      </div>

      <button
        type="button"
        disabled={!paymentChannelsEnabled || busy}
        onClick={() => onRecharge(tier)}
        title={paymentChannelsEnabled ? `创建 ¥${tier.rmbYuan} 订单` : '当前测试季暂未开放充值通道'}
        className={`${
          paymentChannelsEnabled
            ? SCROLL_SEAL_BTN
            : 'inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-[10px] border border-[rgba(120,104,78,0.42)] bg-[#ded6c3] px-2.5 text-[12px] font-bold text-[#4a4338] disabled:cursor-not-allowed lg:min-h-[44px] lg:text-[13px]'
        } mt-1.5 w-full tabular-nums lg:mt-3 ${FOCUS_RING}`}
      >
        {!paymentChannelsEnabled ? (
          <>
            <Lock size={14} aria-hidden="true" />
            <span>¥{tier.rmbYuan} · 暂未开启</span>
          </>
        ) : busy ? (
          '创建订单中…'
        ) : (
          `¥${tier.rmbYuan} 请购`
        )}
      </button>
    </article>
  );
}

export interface MallTreasureVaultViewProps {
  overview: MallOverviewResponse;
  busyKey: string | null;
  onRecharge: (tier: MallRechargeTierView) => void;
}

export function MallTreasureVaultView({
  overview,
  busyKey,
  onRecharge,
}: MallTreasureVaultViewProps) {
  const { wallet, rechargeTiers, paymentChannelsEnabled, paymentDisabledReason } = overview;
  const nextGrowth = wallet.nextVipGrowth;
  const pct =
    nextGrowth && nextGrowth > 0
      ? Math.min(100, Math.round((wallet.vipGrowth / nextGrowth) * 100))
      : 100;

  const sortedTiers = useMemo(
    () =>
      rechargeTiers
        .filter((tier) => tier.enabled)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [rechargeTiers],
  );

  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="shop-tab-content-vault">
      <ScrollSheet title="元宝宝库" padding="sm">
        {/* 仙缘与余额概览 + 测试季提示紧凑合排 */}
        <div className="scroll-tray mb-2 flex flex-wrap items-center justify-between gap-2 rounded-[10px] px-2.5 py-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="inline-flex h-[32px] shrink-0 items-center justify-center rounded-[8px] bg-[#9a6c1c] px-2.5 font-display text-[12px] font-bold tabular-nums text-[#fbf8f0]">
              VIP {wallet.vipLevel}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate tabular-nums text-[12px] font-semibold text-[#232938]">
                仙缘 {formatNumber(wallet.vipGrowth)}
                {nextGrowth ? ` / ${formatNumber(nextGrowth)}` : '（已满级）'}
              </div>
              <div className="mt-1 h-[6px] w-full overflow-hidden rounded-full bg-[rgba(168,134,72,0.22)]">
                <div
                  className="h-full rounded-full bg-[linear-gradient(90deg,#c74636,#d9a441)] transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          </div>
          <div className="shrink-0 text-right">
            <span className="text-[12px] text-[#5d6475]">元宝 </span>
            <span className="tabular-nums text-[15px] font-bold text-[#9a6c1c]">
              {formatNumber(wallet.gold)}
            </span>
          </div>
        </div>

        {/* 柔和测试季引导（保留支付通道关闭态） */}
        {!paymentChannelsEnabled ? (
          <div
            role="status"
            data-testid="mall-payment-disabled-banner"
            className="mb-2 flex items-center gap-2 rounded-[10px] border border-[rgba(154,108,28,0.42)] bg-[#fcf6e3] px-2.5 py-1.5 text-[12px] text-[#232938]"
          >
            <Sparkles size={14} className="shrink-0 text-[#9a6c1c]" aria-hidden="true" />
            <p className="min-w-0 truncate text-[#5d6475]">
              {paymentDisabledReason || '测试季充值通道暂未开启，请通过签到、活动与礼包获取元宝。'}
            </p>
          </div>
        ) : null}

        {/* 6 档阶梯器物充值墙 */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {sortedTiers.map((tier, index) => (
            <VaultTierCard
              key={tier.id}
              tier={tier}
              index={index}
              paymentChannelsEnabled={paymentChannelsEnabled}
              busy={busyKey === `recharge:${tier.id}`}
              onRecharge={onRecharge}
            />
          ))}
        </div>
      </ScrollSheet>
    </div>
  );
}
