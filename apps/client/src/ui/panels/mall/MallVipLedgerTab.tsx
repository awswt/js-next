import { useState } from 'react';
import { ReceiptText, ShieldCheck } from 'lucide-react';
import type { MallLedgerResponse } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { MALL_CARD, formatTimeShort } from './mall-shared';

interface MallVipLedgerTabProps {
  ledger: MallLedgerResponse | null;
  loading: boolean;
}

const PRODUCT_KIND_LABEL: Record<string, string> = {
  player_mall: '玩家商城礼包',
  privilege_card: '特权卡',
  golden_egg: '砸金蛋',
  limited_shop: '限时特惠',
  wp7_shop: '坊市商店',
};

export function MallVipLedgerTab({ ledger, loading }: MallVipLedgerTabProps) {
  const [sub, setSub] = useState<'consume' | 'recharge'>('consume');

  if (loading && !ledger) {
    return (
      <div className={`${MALL_CARD} py-8 text-center text-[12px] text-[#b9b2a1]`}>
        流水数据载入中…
      </div>
    );
  }
  if (!ledger) {
    return (
      <div className={`${MALL_CARD} py-8 text-center text-[12px] text-[#b9b2a1]`}>
        暂无流水数据
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div className={`${MALL_CARD} flex flex-wrap items-center justify-between gap-2 px-3 py-2`}>
        <div className="flex items-center gap-2 text-[12px]">
          <ShieldCheck size={16} className="text-[#f2d58f]" aria-hidden="true" />
          <span className="font-bold text-[#f7e9c4]">当前 VIP {ledger.vipLevel}</span>
          <span className="tabular text-[#b9b2a1]">
            成长值 {formatNumber(ledger.vipGrowth)}
            {ledger.nextVipGrowth ? ` / ${formatNumber(ledger.nextVipGrowth)}` : '（已满）'}
          </span>
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setSub('consume')}
            className={`min-h-[32px] rounded border px-2.5 text-[11px] font-semibold ${
              sub === 'consume'
                ? 'border-[#f2d58f] bg-[rgba(242,213,143,0.18)] text-[#fae7b5]'
                : 'border-[rgba(236,217,173,0.2)] text-[#bdb5a2]'
            }`}
          >
            消费记录（{ledger.consumeEntries.length}）
          </button>
          <button
            type="button"
            onClick={() => setSub('recharge')}
            className={`min-h-[32px] rounded border px-2.5 text-[11px] font-semibold ${
              sub === 'recharge'
                ? 'border-[#f2d58f] bg-[rgba(242,213,143,0.18)] text-[#fae7b5]'
                : 'border-[rgba(236,217,173,0.2)] text-[#bdb5a2]'
            }`}
          >
            充值记录（{ledger.rechargeEntries.length}）
          </button>
        </div>
      </div>

      <div className={`${MALL_CARD} overflow-hidden`}>
        {sub === 'consume' ? (
          ledger.consumeEntries.length === 0 ? (
            <div className="py-8 text-center text-[12px] text-[#9e9788]">
              <ReceiptText size={18} className="mx-auto mb-1 opacity-60" aria-hidden="true" />
              暂无金币消费记录
            </div>
          ) : (
            <div className="divide-y divide-[rgba(236,217,173,0.12)]">
              {ledger.consumeEntries.map((row) => (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#ede4cc]">
                      {PRODUCT_KIND_LABEL[row.productKind] ?? row.productKind}
                      {row.productRefId ? ` · ${row.productRefId}` : ''}
                    </div>
                    <div className="tabular text-[10px] text-[#9e9788]">
                      {formatTimeShort(row.createdAt)}
                    </div>
                  </div>
                  <div className="tabular shrink-0 font-bold text-[#f2b880]">
                    -{formatNumber(row.amount)} 金币
                  </div>
                </div>
              ))}
            </div>
          )
        ) : ledger.rechargeEntries.length === 0 ? (
          <div className="py-8 text-center text-[12px] text-[#9e9788]">
            暂无充值入账记录
          </div>
        ) : (
          <div className="divide-y divide-[rgba(236,217,173,0.12)]">
            {ledger.rechargeEntries.map((row) => (
              <div
                key={row.id}
                className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-[#ede4cc]">
                    {row.source}
                    {row.tierId ? ` · ${row.tierId}` : ''}
                  </div>
                  <div className="tabular text-[10px] text-[#9e9788]">
                    {formatTimeShort(row.createdAt)}
                  </div>
                </div>
                <div className="tabular shrink-0 font-bold text-[#9be7b9]">
                  +¥{(row.amountFen / 100).toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
