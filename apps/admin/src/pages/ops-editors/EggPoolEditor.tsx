import { Plus, Trash2 } from 'lucide-react';
import type { EggPoolConfig } from '@js/shared';
import { EGG_RARITY_LABELS, type AdminItemCatalogEntry } from '../../lib/types';
import { RewardListEditor } from '../../components/RewardListEditor';
import { Badge } from '../../components/UiBits';

export function EggPoolEditor({
  value,
  onChange,
  items,
}: {
  value: EggPoolConfig;
  onChange: (next: EggPoolConfig) => void;
  items: AdminItemCatalogEntry[];
}) {
  const totalWeight = value.items.reduce((sum, item) => sum + Math.max(0, item.weight || 0), 0);
  const weightInvalid = totalWeight <= 0 || value.items.length === 0;

  const updateItem = (idx: number, patch: Partial<EggPoolConfig['items'][number]>) => {
    const next = [...value.items];
    const cur = next[idx];
    if (!cur) return;
    next[idx] = { ...cur, ...patch };
    onChange({ ...value, items: next });
  };

  const addItem = () => {
    onChange({
      ...value,
      items: [
        ...value.items,
        {
          id: `egg_${Date.now().toString(36)}`,
          label: '新奖励项',
          weight: 10,
          isGrandPrize: false,
          rarity: 'common',
          rewards: [{ type: 'COPPER', amount: 1000 }],
        },
      ],
    });
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 rounded-md border border-[var(--color-line)] bg-[var(--color-canvas)]/45 p-4 sm:grid-cols-4">
        <label className="space-y-1">
          <span className="text-[12px] text-[var(--color-fg-muted)]">单抽元宝消耗</span>
          <input
            type="number"
            min={1}
            className="admin-input w-full tabular-nums"
            value={value.singleCostGold}
            onChange={(e) =>
              onChange({
                ...value,
                singleCostGold: Math.max(1, Math.floor(Number(e.target.value) || 1)),
              })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="text-[12px] text-[var(--color-fg-muted)]">十连元宝消耗</span>
          <input
            type="number"
            min={1}
            className="admin-input w-full tabular-nums"
            value={value.tenCostGold}
            onChange={(e) =>
              onChange({
                ...value,
                tenCostGold: Math.max(1, Math.floor(Number(e.target.value) || 1)),
              })
            }
          />
        </label>
        <label className="space-y-1">
          <span className="text-[12px] text-[var(--color-fg-muted)]">保底抽数</span>
          <input
            type="number"
            min={1}
            max={500}
            className="admin-input w-full tabular-nums"
            value={value.pityLimit}
            onChange={(e) =>
              onChange({
                ...value,
                pityLimit: Math.min(500, Math.max(1, Math.floor(Number(e.target.value) || 1))),
              })
            }
          />
        </label>
        <label className="flex cursor-pointer items-center gap-2 pt-5 text-[12px] text-[var(--color-fg)]">
          <input
            type="checkbox"
            checked={value.broadcastGrandPrize}
            onChange={(e) => onChange({ ...value, broadcastGrandPrize: e.target.checked })}
          />
          全服播报大奖
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12px]">
          <span className="text-[var(--color-fg-muted)]">
            奖池共 {value.items.length} / 40 项 · 总权重
          </span>
          <Badge tone={weightInvalid ? 'red' : 'green'}>
            <span className="tabular-nums">{totalWeight}</span>
          </Badge>
          {weightInvalid && <span className="text-red-300">奖池总权重必须大于 0</span>}
        </div>
        <button
          type="button"
          className="admin-btn-secondary ui-trans inline-flex items-center gap-1 !text-[12px]"
          disabled={value.items.length >= 40}
          onClick={addItem}
        >
          <Plus className="h-3.5 w-3.5" />
          新增奖池项
        </button>
      </div>

      <div className="space-y-3">
        {value.items.map((item, idx) => {
          const pct = totalWeight > 0 ? ((Math.max(0, item.weight) / totalWeight) * 100).toFixed(2) : '0.00';
          return (
            <div
              key={`${idx}`}
              className="space-y-3 rounded-md border border-[var(--color-line)] bg-[var(--color-canvas)]/45 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge
                    tone={
                      item.rarity === 'legend'
                        ? 'amber'
                        : item.rarity === 'epic'
                          ? 'red'
                          : item.rarity === 'rare'
                            ? 'blue'
                            : 'neutral'
                    }
                  >
                    {EGG_RARITY_LABELS[item.rarity]}
                  </Badge>
                  <Badge tone="green">
                    <span className="tabular-nums">概率 {pct}%</span>
                  </Badge>
                  {item.isGrandPrize && <Badge tone="amber">保底大奖</Badge>}
                </div>
                <button
                  type="button"
                  aria-label="删除奖池项"
                  className="ui-trans rounded p-1 text-[var(--color-fg-subtle)] hover:bg-red-500/15 hover:text-red-300"
                  onClick={() => onChange({ ...value, items: value.items.filter((_, i) => i !== idx) })}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
                <label className="space-y-1">
                  <span className="text-[12px] text-[var(--color-fg-muted)]">奖品 ID</span>
                  <input
                    type="text"
                    className="admin-input w-full font-mono !text-[12px]"
                    value={item.id}
                    onChange={(e) => updateItem(idx, { id: e.target.value.trim() })}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[12px] text-[var(--color-fg-muted)]">展示名称</span>
                  <input
                    type="text"
                    className="admin-input w-full"
                    value={item.label}
                    onChange={(e) => updateItem(idx, { label: e.target.value })}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[12px] text-[var(--color-fg-muted)]">权重</span>
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    className="admin-input w-full tabular-nums"
                    value={item.weight}
                    onChange={(e) =>
                      updateItem(idx, {
                        weight: Math.max(1, Math.floor(Number(e.target.value) || 0)),
                      })
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[12px] text-[var(--color-fg-muted)]">稀有度</span>
                  <select
                    className="admin-input w-full"
                    value={item.rarity}
                    onChange={(e) =>
                      updateItem(idx, {
                        rarity: e.target.value as 'common' | 'rare' | 'epic' | 'legend',
                      })
                    }
                  >
                    {(Object.keys(EGG_RARITY_LABELS) as Array<'common' | 'rare' | 'epic' | 'legend'>).map(
                      (r) => (
                        <option key={r} value={r}>
                          {EGG_RARITY_LABELS[r]}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <label className="flex cursor-pointer items-center gap-2 pt-5 text-[12px] text-[var(--color-fg)]">
                  <input
                    type="checkbox"
                    checked={item.isGrandPrize}
                    onChange={(e) => updateItem(idx, { isGrandPrize: e.target.checked })}
                  />
                  标为大奖（保底命中）
                </label>
              </div>

              <RewardListEditor
                value={item.rewards}
                onChange={(rewards) => updateItem(idx, { rewards })}
                items={items}
                maxItems={6}
                label="奖品奖励"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
