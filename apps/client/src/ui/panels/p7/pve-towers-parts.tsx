import { useState, type ReactNode } from 'react';
import { LoaderCircle, Swords } from 'lucide-react';
import type { Reward } from '@js/shared';
import type { P7EnemyView } from '../../../../../../packages/shared/src/schemas/p7-pve-towers.schema.js';
import { getFactionTheme, getHeroAvatarUrl, getHeroQualityMeta } from '../../../assets/hero-visuals';
import { formatNumber, formatReward } from '../../../lib/format';
import { FOCUS_RING } from '../../lib/styles';

/** D9 统一非 transition-all 显式过渡类（140-240ms + cubic-bezier(0.22,1,0.36,1)）。 */
export const D9_TRANSITION =
  'transition-[transform,opacity,border-color,background-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none';

/** D9 轻雾玻璃卡片基类 + 1px 细暖金描边。 */
export const D9_GLASS_SURFACE =
  'border border-[rgba(236,217,173,0.32)] bg-[rgba(20,29,44,0.52)] backdrop-blur-md';

/** 敌方单个站位头像单元（带失败回退）。 */
export function EnemyUnitTile({ enemy }: { enemy: P7EnemyView }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : getHeroAvatarUrl(enemy.heroId);
  const theme = getFactionTheme(enemy.faction);
  const quality = getHeroQualityMeta(enemy.quality);

  return (
    <div
      className="flex min-w-0 items-center gap-2 rounded-lg bg-[rgba(25,36,54,0.54)] px-2.5 py-1.5 border border-[rgba(236,217,173,0.22)]"
      style={{
        backgroundImage: `linear-gradient(120deg, ${theme.accentHex}1a 0%, transparent 70%)`,
      }}
    >
      {src ? (
        <img
          src={src}
          alt={enemy.name}
          width={36}
          height={36}
          draggable={false}
          onError={() => setFailed(true)}
          className="h-9 w-9 shrink-0 rounded-md border border-[rgba(236,217,173,0.35)] object-cover object-top"
        />
      ) : (
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[rgba(236,217,173,0.35)] bg-[#141d2c] font-display text-sm font-bold"
          style={{ color: quality.textHex }}
        >
          {enemy.name.slice(0, 1)}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-semibold leading-tight" style={{ color: quality.textHex }}>
          {enemy.name}
        </div>
        <div className="tabular truncate text-[13px] text-[#d5dceb]/85">
          Lv.{enemy.level} · 阵位 {enemy.slot + 1}
        </div>
      </div>
    </div>
  );
}

/** 敌方九宫格出战队列预览（无嵌套多层厚框，横向/网格紧凑排布）。 */
export function EnemyFormationStrip({ enemies }: { enemies: readonly P7EnemyView[] }) {
  return (
    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
      {enemies.map((enemy) => (
        <EnemyUnitTile key={`${enemy.slot}-${enemy.heroId}`} enemy={enemy} />
      ))}
    </div>
  );
}

/** 奖励清单（纯文字/tabular-nums 紧凑展示，避免胶囊徽章堆砌）。 */
export function RewardLine({
  label,
  rewards,
  highlight = false,
}: {
  label: string;
  rewards: readonly Reward[];
  highlight?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] leading-snug">
      <span className="shrink-0 font-semibold text-[#d5dceb]/80">{label}</span>
      <span className={`tabular font-medium ${highlight ? 'text-[#e8c982]' : 'text-[#f8f5ec]'}`}>
        {rewards.length > 0 ? rewards.map(formatReward).join(' · ') : '无'}
      </span>
    </div>
  );
}

/** 唯一高饱和琉璃金主行动按钮（文字固定为「发起挑战」，48px 触控安全热区）。 */
export function PrimaryChallengeButton({
  onClick,
  disabled,
  busy,
  label = '发起挑战',
}: {
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      data-testid="p7-primary-challenge-btn"
      className={`gold-cta inline-flex min-h-[48px] min-w-[148px] items-center justify-center gap-2 rounded-lg px-6 text-[14px] font-bold tracking-wider text-[#2e1e06] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 ${D9_TRANSITION} ${FOCUS_RING}`}
    >
      {busy ? <LoaderCircle size={16} className="animate-spin" aria-hidden="true" /> : <Swords size={16} aria-hidden="true" />}
      <span>{label}</span>
    </button>
  );
}

/** 轻质次级辅助按钮（透明轻雾 + 1px 暖金边，不抢主按钮视觉焦点，48px 触控热区）。 */
export function SecondaryActionButton({
  children,
  onClick,
  disabled,
  busy,
  tone = 'gold',
  testId,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  tone?: 'gold' | 'jade';
  testId?: string;
}) {
  const toneClass =
    tone === 'jade'
      ? 'border-[#5ec4b6]/45 text-[#93ebd5] hover:bg-[#5ec4b6]/15'
      : 'border-[rgba(236,217,173,0.36)] text-[#f8f5ec] hover:border-[#e8c982]/70 hover:bg-white/[0.08]';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      data-testid={testId}
      className={`inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1.5 rounded-lg border bg-[rgba(25,36,54,0.48)] px-4 text-[13px] font-semibold active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 ${toneClass} ${D9_TRANSITION} ${FOCUS_RING}`}
    >
      {busy ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export function PowerMetric({
  recommended,
  mine,
}: {
  recommended: number;
  mine: number;
}) {
  const enough = mine >= recommended;
  return (
    <span className="tabular text-[13px]">
      <span className="text-[#d5dceb]/75">推荐战力 </span>
      <span className={enough ? 'font-semibold text-[#5ec4b6]' : 'font-semibold text-[#e05a47]'}>
        {formatNumber(recommended)}
      </span>
    </span>
  );
}
