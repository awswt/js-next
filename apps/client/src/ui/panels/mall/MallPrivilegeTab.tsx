import { CalendarCheck2, Crown } from 'lucide-react';
import type { MallOverviewResponse, PrivilegeCardType } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import {
  CURRENCY_LABEL,
  MALL_CARD,
  MALL_GHOST_BTN,
  MALL_PRIMARY_BTN,
  formatRewardList,
  formatTimeShort,
} from './mall-shared';

interface MallPrivilegeTabProps {
  overview: MallOverviewResponse;
  busyKey: string | null;
  onActivate: (cardType: PrivilegeCardType) => void;
  onClaim: (cardType: PrivilegeCardType) => void;
}

export function MallPrivilegeTab({
  overview,
  busyKey,
  onActivate,
  onClaim,
}: MallPrivilegeTabProps) {
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      {overview.privilegeCards.map((card) => {
        const activating = busyKey === `pcard-act:${card.cardType}`;
        const claiming = busyKey === `pcard-claim:${card.cardType}`;
        const balance = overview.wallet[card.priceCurrency] ?? 0;
        const canAfford = balance >= card.price;

        return (
          <div
            key={card.cardType}
            data-testid={`mall-pcard-${card.cardType}`}
            className={`${MALL_CARD} flex min-w-0 flex-col justify-between gap-2.5 p-3`}
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Crown size={16} className="text-[#f2d58f]" aria-hidden="true" />
                  <h4 className="text-[14px] font-bold text-[#f7e9c4]">{card.name}</h4>
                </div>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                    card.active
                      ? 'bg-[rgba(48,148,96,0.3)] text-[#9be7b9]'
                      : 'bg-[rgba(120,120,120,0.25)] text-[#cbc3b2]'
                  }`}
                >
                  {card.active ? `剩余 ${card.remainingDays} 天` : '未激活'}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-[#b9b2a1]">{card.description}</p>

              <div className="mt-2 space-y-1 rounded bg-[rgba(10,16,28,0.58)] p-2 text-[11px]">
                <div className="text-[#f0dca8]">
                  立即获得：{card.instantRewards.length > 0 ? formatRewardList(card.instantRewards) : '无'}
                </div>
                <div className="text-[#c9e6d3]">
                  <CalendarCheck2 size={12} className="mr-1 inline align-text-bottom" aria-hidden="true" />
                  每日可领：{formatRewardList(card.dailyRewards)}
                </div>
                {card.expiresAt && card.active ? (
                  <div className="tabular text-[10px] text-[#9e9788]">
                    到期时间：{formatTimeShort(card.expiresAt)}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busyKey !== null || !canAfford}
                onClick={() => onActivate(card.cardType)}
                className={`${card.active ? MALL_GHOST_BTN : MALL_PRIMARY_BTN} flex-1`}
              >
                {activating
                  ? '激活中…'
                  : card.active
                    ? `续费 ${formatNumber(card.price)} ${CURRENCY_LABEL[card.priceCurrency]}`
                    : `${formatNumber(card.price)} ${CURRENCY_LABEL[card.priceCurrency]} 激活`}
              </button>

              {card.active ? (
                <button
                  type="button"
                  disabled={busyKey !== null || !card.canClaimToday}
                  onClick={() => onClaim(card.cardType)}
                  className={`${MALL_PRIMARY_BTN} flex-1`}
                >
                  {claiming ? '领取中…' : card.canClaimToday ? '领取今日奖励' : '今日已领'}
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
