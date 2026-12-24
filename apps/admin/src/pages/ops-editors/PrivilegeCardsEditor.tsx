import type { PrivilegeCardsConfig } from '@js/shared';
import {
  MALL_CURRENCY_LABELS,
  PRIVILEGE_CARD_LABELS,
  type AdminItemCatalogEntry,
  type MallCurrencyType,
} from '../../lib/types';
import { RewardListEditor } from '../../components/RewardListEditor';
import { Badge } from '../../components/UiBits';

const CURRENCY_TO_REWARD: Record<MallCurrencyType, string> = {
  gold: 'GOLD',
  copper: 'COPPER',
  spirit: 'SPIRIT',
  friendship: 'FRIENDSHIP',
};

export function PrivilegeCardsEditor({
  value,
  onChange,
  items,
}: {
  value: PrivilegeCardsConfig;
  onChange: (next: PrivilegeCardsConfig) => void;
  items: AdminItemCatalogEntry[];
}) {
  const updateCard = (idx: number, patch: Partial<PrivilegeCardsConfig['cards'][number]>) => {
    const next = [...value.cards];
    const cur = next[idx];
    if (!cur) return;
    next[idx] = { ...cur, ...patch };
    onChange({ cards: next });
  };

  return (
    <div className="space-y-4">
      <div className="text-[12px] text-[var(--color-fg-muted)]">
        安全校验提示：特权卡「立得奖励」中同币种返还总额必须严格小于售价，防止零成本刷取流水。
      </div>

      {value.cards.map((card, idx) => {
        const sameType = CURRENCY_TO_REWARD[card.priceCurrency];
        const instantRefund = card.instantRewards.reduce(
          (sum, r) => (r.type === sameType ? sum + r.amount : sum),
          0,
        );
        const invalidRefund = instantRefund >= card.price;

        return (
          <div
            key={`${card.cardType}-${idx}`}
            className={`space-y-3 rounded-md border p-4 ${
              invalidRefund
                ? 'border-red-500/45 bg-red-500/8'
                : 'border-[var(--color-line)] bg-[var(--color-canvas)]/45'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge tone="blue">{PRIVILEGE_CARD_LABELS[card.cardType]}</Badge>
                <span className="text-[14px] font-semibold text-[var(--color-fg)]">
                  {card.name}
                </span>
                {invalidRefund && (
                  <Badge tone="red">立得同币种返还 ({instantRefund}) ≥ 售价 ({card.price})</Badge>
                )}
              </div>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-[var(--color-fg-muted)]">
                <input
                  type="checkbox"
                  checked={card.enabled}
                  onChange={(e) => updateCard(idx, { enabled: e.target.checked })}
                />
                启用销售
              </label>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1">
                <span className="text-[12px] text-[var(--color-fg-muted)]">名称</span>
                <input
                  type="text"
                  className="admin-input w-full"
                  value={card.name}
                  onChange={(e) => updateCard(idx, { name: e.target.value })}
                />
              </label>
              <label className="space-y-1">
                <span className="text-[12px] text-[var(--color-fg-muted)]">有效天数</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  className="admin-input w-full tabular-nums"
                  value={card.durationDays}
                  onChange={(e) =>
                    updateCard(idx, {
                      durationDays: Math.min(365, Math.max(1, Math.floor(Number(e.target.value) || 1))),
                    })
                  }
                />
              </label>
              <label className="space-y-1">
                <span className="text-[12px] text-[var(--color-fg-muted)]">售价货币</span>
                <select
                  className="admin-input w-full"
                  value={card.priceCurrency}
                  onChange={(e) =>
                    updateCard(idx, { priceCurrency: e.target.value as MallCurrencyType })
                  }
                >
                  {(Object.keys(MALL_CURRENCY_LABELS) as MallCurrencyType[]).map((c) => (
                    <option key={c} value={c}>
                      {MALL_CURRENCY_LABELS[c]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[12px] text-[var(--color-fg-muted)]">售价</span>
                <input
                  type="number"
                  min={1}
                  className="admin-input w-full tabular-nums"
                  value={card.price}
                  onChange={(e) =>
                    updateCard(idx, { price: Math.max(1, Math.floor(Number(e.target.value) || 1)) })
                  }
                />
              </label>
              <label className="space-y-1 sm:col-span-2 lg:col-span-4">
                <span className="text-[12px] text-[var(--color-fg-muted)]">卡片描述</span>
                <input
                  type="text"
                  className="admin-input w-full"
                  value={card.description}
                  onChange={(e) => updateCard(idx, { description: e.target.value })}
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <RewardListEditor
                value={card.instantRewards}
                onChange={(instantRewards) => updateCard(idx, { instantRewards })}
                items={items}
                maxItems={8}
                label="激活立得奖励"
              />
              <RewardListEditor
                value={card.dailyRewards}
                onChange={(dailyRewards) => updateCard(idx, { dailyRewards })}
                items={items}
                maxItems={8}
                label="每日领取奖励"
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
