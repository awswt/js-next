import { useMemo, useState } from 'react';
import { REWARD_TYPE_LABELS } from '@js/shared';
import { Plus, Trash2 } from 'lucide-react';
import type { AdminItemCatalogEntry, Reward } from '../lib/types';
import { ItemPickerModal } from './ItemPickerModal';
import { Badge } from './UiBits';

export function RewardListEditor({
  value,
  onChange,
  items,
  maxItems = 12,
  label = '奖励清单',
  emptyText = '暂未添加奖励',
}: {
  value: Reward[];
  onChange: (next: Reward[]) => void;
  items: AdminItemCatalogEntry[];
  maxItems?: number;
  label?: string;
  emptyText?: string;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);

  const itemsById = useMemo(() => {
    const map = new Map<string, AdminItemCatalogEntry>();
    for (const item of items) map.set(item.id, item);
    return map;
  }, [items]);

  const handlePick = (reward: Reward) => {
    if (value.length >= maxItems) return;
    // 同类非物品/同物品自动合并数量，避免重复条目
    const idx = value.findIndex(
      (r) =>
        r.type === reward.type &&
        r.itemId === reward.itemId &&
        r.currencyId === reward.currencyId,
    );
    if (idx >= 0) {
      const existing = value[idx];
      if (existing) {
        const next = [...value];
        next[idx] = { ...existing, amount: existing.amount + reward.amount };
        onChange(next);
        setPickerOpen(false);
        return;
      }
    }
    onChange([...value, reward]);
    setPickerOpen(false);
  };

  const updateAmount = (index: number, raw: number) => {
    const amt = Math.max(1, Math.floor(Number.isFinite(raw) ? raw : 1));
    const next = [...value];
    const target = next[index];
    if (!target) return;
    next[index] = { ...target, amount: amt };
    onChange(next);
  };

  const removeAt = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-[var(--color-fg-muted)]">
          {label}（{value.length}/{maxItems}）
        </span>
        <button
          type="button"
          className="admin-btn-secondary ui-trans inline-flex items-center gap-1 !px-2.5 !py-1 !text-[12px]"
          disabled={value.length >= maxItems}
          onClick={() => setPickerOpen(true)}
        >
          <Plus className="h-3.5 w-3.5" />
          从目录添加
        </button>
      </div>

      {value.length === 0 ? (
        <div className="rounded-md border border-dashed border-[var(--color-line-strong)] px-3 py-3 text-center text-[12px] text-[var(--color-fg-subtle)]">
          {emptyText}
        </div>
      ) : (
        <div className="space-y-1.5">
          {value.map((reward, idx) => {
            const itemInfo = reward.itemId ? itemsById.get(reward.itemId) : undefined;
            const title =
              reward.type === 'ITEM'
                ? itemInfo?.name ?? reward.itemId ?? '未知物品'
                : reward.type === 'CURRENCY'
                  ? reward.currencyLabel ?? reward.currencyId ?? '原版资源'
                  : REWARD_TYPE_LABELS[reward.type] ?? reward.type;
            return (
              <div
                key={`${reward.type}-${reward.itemId ?? ''}-${reward.currencyId ?? ''}-${idx}`}
                className="flex items-center gap-2 rounded-md border border-[var(--color-line)] bg-[var(--color-canvas)]/60 px-2.5 py-1.5"
              >
                <Badge tone={reward.type === 'ITEM' ? 'blue' : 'green'}>
                  {REWARD_TYPE_LABELS[reward.type] ?? reward.type}
                </Badge>
                <div className="min-w-0 flex-1 truncate text-[14px] text-[var(--color-fg)]">
                  {title}
                  {reward.itemId && (
                    <span className="ml-1.5 font-mono text-[12px] text-[var(--color-fg-subtle)]">
                      {reward.itemId}
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  min={1}
                  max={100000000}
                  aria-label={`${title} 数量`}
                  className="admin-input w-24 !py-1 text-right tabular-nums"
                  value={reward.amount}
                  onChange={(e) => updateAmount(idx, Number(e.target.value))}
                />
                <button
                  type="button"
                  aria-label="删除该项奖励"
                  className="ui-trans rounded p-1 text-[var(--color-fg-subtle)] hover:bg-red-500/15 hover:text-red-300"
                  onClick={() => removeAt(idx)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <ItemPickerModal
        open={pickerOpen}
        items={items}
        onClose={() => setPickerOpen(false)}
        onPick={handlePick}
      />
    </div>
  );
}
