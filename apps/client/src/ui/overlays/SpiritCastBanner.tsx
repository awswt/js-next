import { useEffect, useState, type ReactElement } from 'react';
import type { SpiritActionFrame } from '@js/shared';

export interface SpiritCastBannerProps {
  actions: readonly SpiritActionFrame[];
  speed: number;
}

/**
 * 灵兽开场技能横幅（战斗回放 / 录像共用）：
 * 每个回合的 spiritActions 依次播报 —— 灵兽降临横幅 + 技能名 + 目标数，随后进入武将行动。
 * 纯展示组件：不修改任何战报数据，只按权威 BattleReport 阅读。
 */
export function SpiritCastBanner({ actions, speed }: SpiritCastBannerProps): ReactElement | null {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (index >= actions.length) return undefined;
    const delay = Math.max(420, Math.round(1150 / Math.max(1, speed)));
    const timer = window.setTimeout(() => setIndex((value) => value + 1), delay);
    return () => window.clearTimeout(timer);
  }, [actions, index, speed]);

  const action = actions[index];
  if (!action) return null;
  const isPlayer = action.side === 'PLAYER';
  const accent = isPlayer ? '#34d399' : '#fb7185';
  const accentSoft = isPlayer ? 'rgba(52,211,153,0.22)' : 'rgba(251,113,133,0.22)';

  return (
    <div
      className="pointer-events-none absolute left-1/2 top-[42px] z-30 -translate-x-1/2 select-none px-2"
      data-testid="spirit-cast-banner"
      data-side={action.side}
      data-skill-id={action.skillId}
    >
      <div
        className="flex items-center gap-2 rounded-lg border px-3 py-1.5 shadow-[0_6px_24px_rgba(0,0,0,0.45)]"
        style={{
          borderColor: accent,
          background: `linear-gradient(100deg, rgba(7,13,26,0.94) 0%, ${accentSoft} 52%, rgba(7,13,26,0.94) 100%)`,
        }}
      >
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border font-display text-[13px] font-black"
          style={{ borderColor: accent, color: accent, background: 'rgba(3,8,20,0.7)' }}
          aria-hidden="true"
        >
          龙
        </span>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wider" style={{ color: accent }}>
            <span>灵兽降临</span>
            <span className="text-amber-100/80">{action.beastName}</span>
            <span className="text-amber-100/55">第 {action.slotIndex + 1} 槽</span>
          </div>
          <div className="truncate font-display text-[15px] font-bold leading-tight text-amber-50">
            {action.skillName}
            <span className="ml-2 text-[10px] font-normal text-amber-100/70">
              {action.targetIds.length > 0 ? `目标 ${action.targetIds.length}` : '辅助施法'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
