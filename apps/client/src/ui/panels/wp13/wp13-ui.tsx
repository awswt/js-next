import type { ReactNode } from 'react';
import type { Reward } from '@js/shared';
import { formatRewards } from '../../../lib/format';
import { SealButton } from '../../kit';

export const WP13_CARD =
  'rounded-2xl border border-gold-200/18 bg-[#0a1428]/82 p-3 shadow-[0_8px_26px_rgba(0,0,0,0.22)]';

export const WP13_SUBCARD =
  'rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2';

export function Wp13Loading({ label = '正在读取权威数据…' }: { label?: string }) {
  return (
    <div
      className="flex h-full min-h-[180px] items-center justify-center text-[13px] text-mist-300"
      data-testid="wp13-loading"
    >
      {label}
    </div>
  );
}

export function Wp13Error({
  message = '数据加载失败',
  onRetry,
}: {
  message?: string;
  onRetry: () => void;
}) {
  return (
    <div
      className="flex h-full min-h-[180px] flex-col items-center justify-center gap-3 text-center"
      data-testid="wp13-error"
    >
      <p className="text-[13px] text-cinnabar-400">{message}</p>
      <SealButton variant="secondary" onClick={onRetry}>
        重新加载
      </SealButton>
    </div>
  );
}

export function Wp13RewardText({ rewards }: { rewards: readonly Reward[] }) {
  return <span className="text-[12px] text-gold-100">{formatRewards(rewards)}</span>;
}

export function Wp13Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
}) {
  return (
    <div className={WP13_SUBCARD}>
      <div className="text-[11px] text-mist-400">{label}</div>
      <div className="mt-0.5 font-display text-[17px] font-semibold tabular-nums text-gold-100">
        {value}
      </div>
      {hint ? <div className="mt-0.5 text-[11px] text-mist-400">{hint}</div> : null}
    </div>
  );
}

export function Wp13SectionTitle({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 className="font-display text-[17px] font-semibold text-gold-100">{title}</h3>
        {detail ? <p className="text-[12px] text-mist-300">{detail}</p> : null}
      </div>
      {action}
    </div>
  );
}
