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
  player_mall: '万宝天阁礼包',
  privilege_card: '特权玉牌',
  golden_egg: '鎏金砸蛋',
  limited_shop: '限时特惠',
  wp7_shop: '珍宝坊市',
  wp12_codex_draw: '图鉴寻访',
  shop_buy: '坊市购置',
  depot_expand: '行囊扩容',
  wealth_exchange: '快捷招财',
  arena_buy: '演武加购',
  rename: '道号更名',
};

const PRODUCT_REF_LABEL: Record<string, string> = {
  daily_stamina_pack: '每日行军补给',
  daily_spirit_pack: '每日聚灵匣',
  growth_copper_chest: '将星成长锦囊',
  limited_seal_bundle: '鎏金尊享礼包',
  copper_friendship_pack: '铜钱友情礼袋',
  weekly: '金麟周卡',
  monthly: '天玺月卡',
};

function formatLedgerRefLabel(refId: string | null | undefined): string {
  if (!refId) return '';
  const mapped = PRODUCT_REF_LABEL[refId];
  if (mapped) return mapped;
  const tplMatch = /^template:(\d+)$/i.exec(refId);
  if (tplMatch) return '奇珍宝匣';
  if (/^[a-z0-9_:-]+$/i.test(refId)) return '云城珍品';
  return refId;
}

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

  const hasRechargeHistory = ledger.rechargeEntries.length > 0;

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className={`${MALL_CARD} flex flex-wrap items-center justify-between gap-2 px-3 py-1.5`}>
        <div className="flex items-center gap-2 text-[12px]">
          <ShieldCheck size={15} className="text-[#f2d58f]" aria-hidden="true" />
          <span className="font-bold text-[#f7e9c4]">仙缘 {ledger.vipLevel} 阶</span>
          <span className="tabular text-[#b9b2a1]">
            进度 {formatNumber(ledger.vipGrowth)}
            {ledger.nextVipGrowth ? ` / ${formatNumber(ledger.nextVipGrowth)}` : '（已满）'}
          </span>
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setSub('consume')}
            className={`min-h-[36px] rounded border px-2.5 text-[12px] font-semibold ${
              sub === 'consume'
                ? 'border-[#f2d58f] bg-[rgba(242,213,143,0.18)] text-[#fae7b5]'
                : 'border-[rgba(236,217,173,0.2)] text-[#bdb5a2]'
            }`}
          >
            元宝流水（{ledger.consumeEntries.length}）
          </button>
          {hasRechargeHistory ? (
            <button
              type="button"
              onClick={() => setSub('recharge')}
              className={`min-h-[36px] rounded border px-2.5 text-[12px] font-semibold ${
                sub === 'recharge'
                  ? 'border-[#f2d58f] bg-[rgba(242,213,143,0.18)] text-[#fae7b5]'
                  : 'border-[rgba(236,217,173,0.2)] text-[#bdb5a2]'
              }`}
            >
              历史入账（{ledger.rechargeEntries.length}）
            </button>
          ) : null}
        </div>
      </div>

      <div className={`${MALL_CARD} overflow-hidden`}>
        {sub === 'consume' || !hasRechargeHistory ? (
          ledger.consumeEntries.length === 0 ? (
            <div className="py-8 text-center text-[12px] text-[#9e9788]">
              <ReceiptText size={18} className="mx-auto mb-1 opacity-60" aria-hidden="true" />
              暂无元宝消费记录
            </div>
          ) : (
            <div className="scroll-thin max-h-[240px] divide-y divide-[rgba(236,217,173,0.12)] overflow-y-auto pr-1">
              {ledger.consumeEntries.map((row) => (
                <div
                  key={row.id}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 text-[12px]"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#ede4cc]">
                      {PRODUCT_KIND_LABEL[row.productKind] ?? '商城消费'}
                      {row.productRefId ? ` · ${formatLedgerRefLabel(row.productRefId)}` : ''}
                    </div>
                    <div className="tabular text-[12px] text-[#9e9788]">
                      {formatTimeShort(row.createdAt)}
                    </div>
                  </div>
                  <div className="tabular shrink-0 font-bold text-[#f2b880]">
                    -{formatNumber(row.amount)} 元宝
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
