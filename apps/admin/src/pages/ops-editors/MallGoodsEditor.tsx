import { Plus, Trash2 } from 'lucide-react';
import type { MallGoodsConfigList } from '@js/shared';
import { datetimeLocalToTs, tsToDatetimeLocal } from '../../lib/format';
import {
  MALL_CATEGORY_LABELS,
  MALL_CURRENCY_LABELS,
  MALL_LIMIT_LABELS,
  type AdminItemCatalogEntry,
  type MallCurrencyType,
  type MallGoodsCategory,
  type MallLimitCycle,
} from '../../lib/types';
import { RewardListEditor } from '../../components/RewardListEditor';
import { Badge } from '../../components/UiBits';

export function MallGoodsEditor({
  value,
  onChange,
  items,
}: {
  value: MallGoodsConfigList;
  onChange: (next: MallGoodsConfigList) => void;
  items: AdminItemCatalogEntry[];
}) {
  const updateGood = (idx: number, patch: Partial<MallGoodsConfigList['goods'][number]>) => {
    const next = [...value.goods];
    const cur = next[idx];
    if (!cur) return;
    next[idx] = { ...cur, ...patch };
    onChange({ goods: next });
  };

  const addGood = () => {
    onChange({
      goods: [
        ...value.goods,
        {
          id: `pack_${Date.now().toString(36)}`,
          name: '新建礼包',
          description: '',
          category: 'daily_boost',
          priceCurrency: 'gold',
          price: 60,
          rewards: [{ type: 'COPPER', amount: 5000 }],
          limitCycle: 'daily',
          limitCount: 1,
          minLevel: 1,
          sortOrder: (value.goods.length + 1) * 10,
          enabled: true,
        },
      ],
    });
  };

  const removeGood = (idx: number) => {
    onChange({ goods: value.goods.filter((_, i) => i !== idx) });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-[12px] text-[var(--color-fg-muted)]">
          共 {value.goods.length} / 100 个礼包 · 改价或下架将在保存时触发对比确认
        </div>
        <button
          type="button"
          className="admin-btn-secondary ui-trans inline-flex items-center gap-1 !text-[12px]"
          disabled={value.goods.length >= 100}
          onClick={addGood}
        >
          <Plus className="h-3.5 w-3.5" />
          新增礼包
        </button>
      </div>

      {value.goods.map((good, idx) => (
        <div
          key={`${idx}`}
          className="space-y-3 rounded-md border border-[var(--color-line)] bg-[var(--color-canvas)]/45 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge tone={good.enabled ? 'green' : 'neutral'}>
                {good.enabled ? '已上架' : '已下架'}
              </Badge>
              <span className="font-mono text-[12px] text-[var(--color-fg-subtle)]">
                #{idx + 1} · {good.id}
              </span>
            </div>
            <div className="flex items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-[var(--color-fg-muted)]">
                <input
                  type="checkbox"
                  checked={good.enabled}
                  onChange={(e) => updateGood(idx, { enabled: e.target.checked })}
                />
                上架售卖
              </label>
              <button
                type="button"
                aria-label="删除礼包"
                className="ui-trans rounded p-1 text-[var(--color-fg-subtle)] hover:bg-red-500/15 hover:text-red-300"
                onClick={() => removeGood(idx)}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">礼包 ID</span>
              <input
                type="text"
                className="admin-input w-full font-mono !text-[12px]"
                value={good.id}
                onChange={(e) => updateGood(idx, { id: e.target.value.trim() })}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">礼包名称</span>
              <input
                type="text"
                className="admin-input w-full"
                value={good.name}
                onChange={(e) => updateGood(idx, { name: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">分类</span>
              <select
                className="admin-input w-full"
                value={good.category}
                onChange={(e) =>
                  updateGood(idx, { category: e.target.value as MallGoodsCategory })
                }
              >
                {(Object.keys(MALL_CATEGORY_LABELS) as MallGoodsCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {MALL_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">角标（可选）</span>
              <input
                type="text"
                className="admin-input w-full"
                value={good.badge ?? ''}
                onChange={(e) =>
                  updateGood(idx, { badge: e.target.value || undefined })
                }
                placeholder="如：超值 / 限购"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">货币类型</span>
              <select
                className="admin-input w-full"
                value={good.priceCurrency}
                onChange={(e) =>
                  updateGood(idx, { priceCurrency: e.target.value as MallCurrencyType })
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
                value={good.price}
                onChange={(e) =>
                  updateGood(idx, { price: Math.max(1, Math.floor(Number(e.target.value) || 1)) })
                }
              />
            </label>
            <label className="space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">划线原价（可选）</span>
              <input
                type="number"
                min={1}
                className="admin-input w-full tabular-nums"
                value={good.originalPrice ?? ''}
                onChange={(e) => {
                  const v = e.target.value.trim();
                  updateGood(idx, {
                    originalPrice: v ? Math.max(1, Math.floor(Number(v) || 1)) : undefined,
                  });
                }}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">限购周期 / 次数</span>
              <div className="flex gap-1.5">
                <select
                  className="admin-input w-1/2"
                  value={good.limitCycle}
                  onChange={(e) =>
                    updateGood(idx, { limitCycle: e.target.value as MallLimitCycle })
                  }
                >
                  {(Object.keys(MALL_LIMIT_LABELS) as MallLimitCycle[]).map((c) => (
                    <option key={c} value={c}>
                      {MALL_LIMIT_LABELS[c]}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  max={9999}
                  className="admin-input w-1/2 tabular-nums"
                  value={good.limitCount}
                  onChange={(e) =>
                    updateGood(idx, {
                      limitCount: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                    })
                  }
                />
              </div>
            </label>

            <label className="space-y-1 sm:col-span-2">
              <span className="text-[12px] text-[var(--color-fg-muted)]">描述</span>
              <input
                type="text"
                className="admin-input w-full"
                value={good.description}
                onChange={(e) => updateGood(idx, { description: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">最低等级 / 排序</span>
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={200}
                  className="admin-input w-1/2 tabular-nums"
                  value={good.minLevel}
                  onChange={(e) =>
                    updateGood(idx, {
                      minLevel: Math.min(200, Math.max(1, Math.floor(Number(e.target.value) || 1))),
                    })
                  }
                  placeholder="等级"
                />
                <input
                  type="number"
                  min={0}
                  max={9999}
                  className="admin-input w-1/2 tabular-nums"
                  value={good.sortOrder}
                  onChange={(e) =>
                    updateGood(idx, {
                      sortOrder: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                    })
                  }
                  placeholder="排序"
                />
              </div>
            </label>
            <label className="space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">上架起止（可选）</span>
              <div className="flex gap-1.5">
                <input
                  type="datetime-local"
                  className="admin-input w-1/2 !px-1.5 !text-[12px]"
                  value={tsToDatetimeLocal(good.startsAt)}
                  onChange={(e) =>
                    updateGood(idx, { startsAt: datetimeLocalToTs(e.target.value) })
                  }
                />
                <input
                  type="datetime-local"
                  className="admin-input w-1/2 !px-1.5 !text-[12px]"
                  value={tsToDatetimeLocal(good.expiresAt)}
                  onChange={(e) =>
                    updateGood(idx, { expiresAt: datetimeLocalToTs(e.target.value) })
                  }
                />
              </div>
            </label>
          </div>

          <RewardListEditor
            value={good.rewards}
            onChange={(rewards) => updateGood(idx, { rewards })}
            items={items}
            maxItems={12}
            label="礼包内容奖励"
          />
        </div>
      ))}
    </div>
  );
}
