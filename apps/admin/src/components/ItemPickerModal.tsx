import { useMemo, useState } from 'react';
import { ITEM_CATEGORY_LABELS, QUALITY_LABELS, REWARD_TYPE_LABELS } from '@js/shared';
import { Package, Plus, Search, Sparkles } from 'lucide-react';
import type { AdminItemCatalogEntry, Reward, RewardType } from '../lib/types';
import { Badge, ModalShell, type BadgeTone } from './UiBits';

const NON_ITEM_TYPES: RewardType[] = [
  'GOLD',
  'COPPER',
  'SPIRIT',
  'STAMINA',
  'FRIENDSHIP',
  'PLAYER_EXP',
  'HERO_EXP',
  'VIP_GROWTH',
];

const QUALITY_TONE: Record<string, BadgeTone> = {
  BLUE: 'blue',
  PURPLE: 'neutral',
  GOLD: 'amber',
  RED: 'red',
  GOD: 'green',
};

export function ItemPickerModal({
  open,
  items,
  onClose,
  onPick,
  title = '添加奖励 / 道具',
}: {
  open: boolean;
  items: AdminItemCatalogEntry[];
  onClose: () => void;
  onPick: (reward: Reward) => void;
  title?: string;
}) {
  const [tab, setTab] = useState<'item' | 'resource'>('item');
  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState<string>('ALL');
  const [quality, setQuality] = useState<string>('ALL');
  const [itemAmount, setItemAmount] = useState<number>(1);
  const [resourceType, setResourceType] = useState<RewardType>('GOLD');
  const [resourceAmount, setResourceAmount] = useState<number>(100);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if (item.category) set.add(item.category);
    }
    return [...set].sort();
  }, [items]);

  const qualities = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if (item.quality) set.add(item.quality);
    }
    return [...set];
  }, [items]);

  const filteredItems = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return items
      .filter((item) => {
        if (category !== 'ALL' && item.category !== category) return false;
        if (quality !== 'ALL' && item.quality !== quality) return false;
        if (!kw) return true;
        return (
          item.name.toLowerCase().includes(kw) ||
          item.id.toLowerCase().includes(kw) ||
          item.description.toLowerCase().includes(kw)
        );
      })
      .slice(0, 120);
  }, [items, keyword, category, quality]);

  const safeItemAmount = Math.max(1, Math.floor(Number.isFinite(itemAmount) ? itemAmount : 1));
  const safeResAmount = Math.max(
    1,
    Math.floor(Number.isFinite(resourceAmount) ? resourceAmount : 1),
  );

  return (
    <ModalShell
      open={open}
      title={title}
      subtitle={`共加载 ${items.length} 条物品目录 · 支持按名称/ID/分类/品质检索或添加资源奖励`}
      widthClass="max-w-3xl"
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--color-line)] pb-3">
          <button
            type="button"
            className={`ui-trans inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[14px] font-medium ${
              tab === 'item'
                ? 'border-blue-500/50 bg-blue-500/20 text-blue-200'
                : 'border-transparent bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
            }`}
            onClick={() => setTab('item')}
          >
            <Package className="h-4 w-4" />
            物品目录（ITEM）
          </button>
          <button
            type="button"
            className={`ui-trans inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[14px] font-medium ${
              tab === 'resource'
                ? 'border-blue-500/50 bg-blue-500/20 text-blue-200'
                : 'border-transparent bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
            }`}
            onClick={() => setTab('resource')}
          >
            <Sparkles className="h-4 w-4" />
            基础资源 / 经验 / 成长值
          </button>
        </div>

        {tab === 'item' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
              <div className="relative sm:col-span-5">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-[var(--color-fg-subtle)]" />
                <input
                  type="text"
                  className="admin-input w-full !pl-8"
                  placeholder="搜索物品名称 / ID / 描述"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                />
              </div>
              <select
                className="admin-input sm:col-span-2"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="ALL">全部分类</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {(ITEM_CATEGORY_LABELS as Record<string, string>)[cat] ?? cat}
                  </option>
                ))}
              </select>
              <select
                className="admin-input sm:col-span-2"
                value={quality}
                onChange={(e) => setQuality(e.target.value)}
              >
                <option value="ALL">全部品质</option>
                {qualities.map((q) => (
                  <option key={q} value={q}>
                    {(QUALITY_LABELS as Record<string, string>)[q] ?? q}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-1.5 sm:col-span-3">
                <span className="shrink-0 text-[12px] text-[var(--color-fg-muted)]">数量</span>
                <input
                  type="number"
                  min={1}
                  max={999999}
                  className="admin-input w-full tabular-nums"
                  value={itemAmount}
                  onChange={(e) => setItemAmount(Number(e.target.value))}
                />
              </label>
            </div>

            <div className="max-h-[360px] overflow-y-auto rounded-md border border-[var(--color-line)]">
              {filteredItems.length === 0 ? (
                <div className="px-4 py-10 text-center text-[12px] text-[var(--color-fg-subtle)]">
                  未匹配到符合条件的物品
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead className="sticky top-0 bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)]">
                    <tr>
                      <th className="px-3 py-2 font-medium">名称 / ID</th>
                      <th className="px-3 py-2 font-medium">分类</th>
                      <th className="px-3 py-2 font-medium">品质</th>
                      <th className="px-3 py-2 font-medium">描述</th>
                      <th className="w-20 px-3 py-2 text-right font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-line)]">
                    {filteredItems.map((item) => (
                      <tr
                        key={item.id}
                        className="ui-trans hover:bg-[var(--color-surface-hover)]/60"
                      >
                        <td className="px-3 py-2">
                          <div className="text-[14px] font-medium text-[var(--color-fg)]">
                            {item.name}
                          </div>
                          <div className="font-mono text-[12px] text-[var(--color-fg-subtle)]">
                            {item.id}
                          </div>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap text-[var(--color-fg-muted)]">
                          {(ITEM_CATEGORY_LABELS as Record<string, string>)[item.category] ??
                            item.category}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <Badge tone={QUALITY_TONE[item.quality] ?? 'neutral'}>
                            {(QUALITY_LABELS as Record<string, string>)[item.quality] ??
                              item.quality}
                          </Badge>
                        </td>
                        <td className="max-w-[220px] truncate px-3 py-2 text-[var(--color-fg-subtle)]">
                          {item.description || '—'}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            className="admin-btn-primary ui-trans inline-flex items-center gap-1 !px-2.5 !py-1 !text-[12px]"
                            onClick={() => {
                              onPick({
                                type: 'ITEM',
                                itemId: item.id,
                                amount: safeItemAmount,
                              });
                            }}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            添加
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {filteredItems.length === 120 && (
              <div className="text-[12px] text-[var(--color-fg-subtle)]">
                仅展示前 120 条匹配结果，请输入更精确的关键词或筛选分类缩小范围。
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4 rounded-md border border-[var(--color-line)] bg-[var(--color-canvas)]/50 p-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {NON_ITEM_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`ui-trans rounded-md border px-3 py-2 text-left text-[14px] ${
                    resourceType === t
                      ? 'border-blue-500/55 bg-blue-500/20 text-blue-200'
                      : 'border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-fg-muted)] hover:border-[var(--color-line-strong)] hover:text-[var(--color-fg)]'
                  }`}
                  onClick={() => setResourceType(t)}
                >
                  <div className="font-medium">{REWARD_TYPE_LABELS[t] ?? t}</div>
                  <div className="font-mono text-[12px] text-[var(--color-fg-subtle)]">{t}</div>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="space-y-1">
                <span className="block text-[12px] text-[var(--color-fg-muted)]">发放数量</span>
                <input
                  type="number"
                  min={1}
                  max={100000000}
                  className="admin-input w-44 tabular-nums"
                  value={resourceAmount}
                  onChange={(e) => setResourceAmount(Number(e.target.value))}
                />
              </label>
              <button
                type="button"
                className="admin-btn-primary ui-trans inline-flex items-center gap-1.5"
                onClick={() => {
                  onPick({
                    type: resourceType,
                    amount: safeResAmount,
                  });
                }}
              >
                <Plus className="h-4 w-4" />
                添加 {REWARD_TYPE_LABELS[resourceType] ?? resourceType} ×{safeResAmount}
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
