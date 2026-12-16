import { RESOURCE_KEYS } from '@js/shared';
import { formatNumber } from '../../lib/format';
import { getResourceIcon, getResourceLabel, getResourceTone } from '../lib/resource-visuals';

export interface ResourceAmountChipsProps {
  amounts: Record<string, number>;
  emptyText?: string;
  suffix?: string;
}

export function ResourceAmountChips({
  amounts,
  emptyText = '暂无可收产出',
  suffix = '',
}: ResourceAmountChipsProps) {
  const entries = Object.entries(amounts).filter(
    ([, value]) => typeof value === 'number' && Number.isFinite(value) && value > 0,
  );

  if (entries.length === 0) {
    return <p className="text-xs text-mist-500">{emptyText}</p>;
  }

  const order = new Map<string, number>(
    RESOURCE_KEYS.map((key, index): [string, number] => [key, index]),
  );
  entries.sort(
    ([a], [b]) =>
      (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER),
  );

  return (
    <div className="flex flex-wrap gap-1.5">
      {entries.map(([key, value]) => {
        const Icon = getResourceIcon(key);
        return (
          <span
            key={key}
            className="inline-flex items-center gap-1 rounded-lg border border-jade-400/30 bg-jade-500/10 px-2 py-1 text-[11px] font-medium text-mist-100 sm:text-xs"
          >
            <Icon
              size={13}
              strokeWidth={1.9}
              aria-hidden="true"
              className={`shrink-0 ${getResourceTone(key)}`}
            />
            <span className="text-mist-300">{getResourceLabel(key)}</span>
            <span className={`tabular font-semibold ${getResourceTone(key)}`}>
              +{formatNumber(value)}
              {suffix}
            </span>
          </span>
        );
      })}
    </div>
  );
}
