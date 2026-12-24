import { Plus, Trash2 } from 'lucide-react';
import type { RechargeTiersConfig } from '@js/shared';
import { Badge } from '../../components/UiBits';

export function RechargeTiersEditor({
  value,
  onChange,
}: {
  value: RechargeTiersConfig;
  onChange: (next: RechargeTiersConfig) => void;
}) {
  const updateTier = (idx: number, patch: Partial<RechargeTiersConfig['tiers'][number]>) => {
    const next = [...value.tiers];
    const cur = next[idx];
    if (!cur) return;
    next[idx] = { ...cur, ...patch };
    onChange({ tiers: next });
  };

  const addTier = () => {
    onChange({
      tiers: [
        ...value.tiers,
        {
          id: `tier_${Date.now().toString(36)}`,
          label: '新档位',
          rmbYuan: 68,
          baseGold: 680,
          bonusGold: 0,
          vipGrowth: 680,
          firstDoubleEnabled: true,
          sortOrder: (value.tiers.length + 1) * 10,
          enabled: true,
        },
      ],
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="text-[12px] text-[var(--color-fg-muted)]">
          共 {value.tiers.length} / 30 个充值档位（真实支付受服务端 PAYMENT_CHANNELS_ENABLED 控制）
        </div>
        <button
          type="button"
          className="admin-btn-secondary ui-trans inline-flex items-center gap-1 !text-[12px]"
          disabled={value.tiers.length >= 30}
          onClick={addTier}
        >
          <Plus className="h-3.5 w-3.5" />
          新增档位
        </button>
      </div>

      <div className="overflow-x-auto rounded-md border border-[var(--color-line)]">
        <table className="w-full border-collapse text-left text-[12px]">
          <thead className="bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)]">
            <tr>
              <th className="px-3 py-2 font-medium">档位 ID / 名称</th>
              <th className="px-3 py-2 font-medium">金额 (元)</th>
              <th className="px-3 py-2 font-medium">基础金币</th>
              <th className="px-3 py-2 font-medium">赠送金币</th>
              <th className="px-3 py-2 font-medium">VIP 成长</th>
              <th className="px-3 py-2 font-medium">角标 / 排序</th>
              <th className="px-3 py-2 font-medium">首充双倍 / 启用</th>
              <th className="px-3 py-2 text-right font-medium">删除</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-line)]">
            {value.tiers.map((tier, idx) => (
              <tr key={`${idx}`} className="bg-[var(--color-canvas)]/40">
                <td className="px-3 py-2">
                  <input
                    type="text"
                    className="admin-input mb-1 w-32 !py-1 font-mono !text-[12px]"
                    value={tier.id}
                    onChange={(e) => updateTier(idx, { id: e.target.value.trim() })}
                  />
                  <input
                    type="text"
                    className="admin-input block w-32 !py-1 !text-[12px]"
                    value={tier.label}
                    onChange={(e) => updateTier(idx, { label: e.target.value })}
                  />
                </td>
                <td className="px-3 py-2">
                  <input
                    type="number"
                    min={1}
                    className="admin-input w-20 !py-1 tabular-nums"
                    value={tier.rmbYuan}
                    onChange={(e) =>
                      updateTier(idx, { rmbYuan: Math.max(1, Math.floor(Number(e.target.value) || 1)) })
                    }
                  />
                </td>
                <td className="px-3 py-2">
                  <input
                    type="number"
                    min={1}
                    className="admin-input w-24 !py-1 tabular-nums"
                    value={tier.baseGold}
                    onChange={(e) =>
                      updateTier(idx, {
                        baseGold: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                      })
                    }
                  />
                </td>
                <td className="px-3 py-2">
                  <input
                    type="number"
                    min={0}
                    className="admin-input w-20 !py-1 tabular-nums"
                    value={tier.bonusGold}
                    onChange={(e) =>
                      updateTier(idx, {
                        bonusGold: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      })
                    }
                  />
                </td>
                <td className="px-3 py-2">
                  <input
                    type="number"
                    min={0}
                    className="admin-input w-24 !py-1 tabular-nums"
                    value={tier.vipGrowth}
                    onChange={(e) =>
                      updateTier(idx, {
                        vipGrowth: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      })
                    }
                  />
                </td>
                <td className="px-3 py-2">
                  <input
                    type="text"
                    className="admin-input mb-1 w-20 !py-1 !text-[12px]"
                    value={tier.badge ?? ''}
                    placeholder="角标"
                    onChange={(e) => updateTier(idx, { badge: e.target.value || undefined })}
                  />
                  <input
                    type="number"
                    min={0}
                    className="admin-input block w-20 !py-1 tabular-nums !text-[12px]"
                    value={tier.sortOrder}
                    onChange={(e) =>
                      updateTier(idx, {
                        sortOrder: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      })
                    }
                  />
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  <div className="space-y-1.5">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[var(--color-fg-muted)]">
                      <input
                        type="checkbox"
                        checked={tier.firstDoubleEnabled}
                        onChange={(e) => updateTier(idx, { firstDoubleEnabled: e.target.checked })}
                      />
                      首充双倍
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={tier.enabled}
                        onChange={(e) => updateTier(idx, { enabled: e.target.checked })}
                      />
                      <Badge tone={tier.enabled ? 'green' : 'neutral'}>
                        {tier.enabled ? '启用' : '下架'}
                      </Badge>
                    </label>
                  </div>
                </td>
                <td className="px-3 py-2 text-right">
                  <button
                    type="button"
                    aria-label="删除档位"
                    className="ui-trans rounded p-1.5 text-[var(--color-fg-subtle)] hover:bg-red-500/15 hover:text-red-300"
                    onClick={() => onChange({ tiers: value.tiers.filter((_, i) => i !== idx) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
