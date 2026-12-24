import { Lock, ShieldAlert, Sparkles } from 'lucide-react';
import type { MallOverviewResponse, MallRechargeTierView } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { MALL_CARD, MALL_PRIMARY_BTN } from './mall-shared';

interface MallRechargeTabProps {
  overview: MallOverviewResponse;
  busyKey: string | null;
  onRecharge?: (tier: MallRechargeTierView) => void;
}

export function MallRechargeTab({ overview, busyKey, onRecharge }: MallRechargeTabProps) {
  const { wallet, rechargeTiers, paymentChannelsEnabled, paymentDisabledReason } = overview;
  const nextGrowth = wallet.nextVipGrowth;
  const pct =
    nextGrowth && nextGrowth > 0
      ? Math.min(100, Math.round((wallet.vipGrowth / nextGrowth) * 100))
      : 100;

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {/* 顶部 VIP 进度条 */}
      <div className={`${MALL_CARD} flex flex-wrap items-center justify-between gap-2 px-3 py-2`}>
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 items-center rounded bg-[rgba(242,213,143,0.2)] px-2 text-[12px] font-bold text-[#fae6b0]">
            VIP {wallet.vipLevel}
          </span>
          <div className="min-w-[140px]">
            <div className="tabular text-[11px] text-[#d6ccb2]">
              仙缘成长 {formatNumber(wallet.vipGrowth)}
              {nextGrowth ? ` / ${formatNumber(nextGrowth)}` : '（已满级）'}
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[rgba(8,14,24,0.85)]">
              <div
                className="h-full rounded-full bg-[linear-gradient(90deg,#d9b56f,#fae6b0)]"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </div>
        <div className="tabular text-[11px] text-[#b8b09c]">
          当前金币 <span className="font-bold text-[#f7d887]">{formatNumber(wallet.gold)}</span>
        </div>
      </div>

      {/* 支付通道关闭 fail-closed 提示 */}
      {!paymentChannelsEnabled ? (
        <div
          data-testid="mall-payment-disabled-banner"
          className="flex items-center gap-2 rounded-lg border border-[rgba(232,168,78,0.45)] bg-[rgba(54,36,12,0.58)] px-3 py-2 text-[12px] text-[#f7deb0]"
        >
          <ShieldAlert size={16} className="shrink-0 text-[#f2b857]" aria-hidden="true" />
          <span className="min-w-0">
            真实法币支付通道已安全关闭：{paymentDisabledReason || '当前仅支持游戏内金币/铜钱礼包兑换与活动福利领取'}
          </span>
        </div>
      ) : null}

      {/* 多档位网格 */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
        {rechargeTiers.map((tier) => (
          <div
            key={tier.id}
            data-testid={`mall-tier-${tier.id}`}
            className={`${MALL_CARD} flex min-w-0 flex-col justify-between gap-2 p-2.5`}
          >
            <div className="flex items-start justify-between gap-1.5">
              <div className="min-w-0">
                <div className="truncate text-[13px] font-bold text-[#f7e9c4]">{tier.label}</div>
                <div className="tabular mt-0.5 text-[15px] font-bold text-[#f7d887]">
                  {formatNumber(tier.baseGold)} 金币
                </div>
              </div>
              {tier.isFirstEligible ? (
                <span className="shrink-0 rounded bg-[rgba(196,65,52,0.85)] px-1.5 py-0.5 text-[10px] font-bold text-[#fff3e8]">
                  首充双倍
                </span>
              ) : tier.badge ? (
                <span className="shrink-0 rounded bg-[rgba(217,181,111,0.22)] px-1.5 py-0.5 text-[10px] font-semibold text-[#f7e5b6]">
                  {tier.badge}
                </span>
              ) : null}
            </div>

            <div className="tabular flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-[#b9b2a1]">
              {tier.bonusGold > 0 ? (
                <span className="text-[#a6dfb6]">
                  <Sparkles size={11} className="mr-0.5 inline" aria-hidden="true" />
                  另赠 {formatNumber(tier.bonusGold)} 金币
                </span>
              ) : null}
              <span>+{formatNumber(tier.vipGrowth)} 仙缘成长</span>
            </div>

            <button
              type="button"
              disabled={!paymentChannelsEnabled || busyKey !== null}
              onClick={() => onRecharge?.(tier)}
              className={`${MALL_PRIMARY_BTN} w-full`}
              title={paymentChannelsEnabled ? '发起订单' : '支付通道未开启'}
            >
              {!paymentChannelsEnabled ? (
                <>
                  <Lock size={12} aria-hidden="true" />
                  ¥{tier.rmbYuan} · 通道未开
                </>
              ) : (
                `¥${tier.rmbYuan} 充值`
              )}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
