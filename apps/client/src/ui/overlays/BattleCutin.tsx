/**
 * Phase 4/5 战斗回放「立绘 Cut-in」层：
 * - 仅在导演当前帧为绝技（ULTIMATE_SKILL）时渲染，覆盖在 3D 舞台之上、HUD 之下（z-10）；
 * - 立绘取自 GET 静态资源 /anime-heroes/cutins/<templateId>.webp，由 unitId → templateId 映射决定；
 * - 纯展示组件，不读取也不修改任何战斗数值。
 */
import type { ReactElement } from 'react';
import type { TurnActionFrame } from '@js/shared';
import { getFactionTheme, getHeroCatalogEntry, getHeroCutinUrl } from '../../assets/hero-visuals';

export interface BattleCutinProps {
  /** 当前导演帧的动作；非绝技动作不渲染 */
  action: TurnActionFrame | null;
  /** unitId → 英雄模板 id */
  templateByUnitId: Readonly<Record<string, string>>;
  /** 当前帧序号（作 key 用，让每次绝技都重新触发入场动画） */
  frameKey: number;
}

export function BattleCutin({ action, templateByUnitId, frameKey }: BattleCutinProps): ReactElement | null {
  if (!action || action.actionType !== 'ULTIMATE_SKILL') return null;
  const templateId = templateByUnitId[action.actorId] ?? 'hero_main';
  const entry = getHeroCatalogEntry(templateId);
  const theme = getFactionTheme(entry.faction);
  const cutinUrl = getHeroCutinUrl(entry.templateId);
  const skillName = action.skillName ?? '绝技';

  return (
    <div
      key={`${frameKey}-${action.actorId}-${skillName}`}
      className="battle-cutin-enter pointer-events-none absolute inset-0 z-10 select-none overflow-hidden"
      data-testid="battle-cutin"
      data-template-id={entry.templateId}
      data-skill-name={skillName}
      aria-hidden="true"
    >
      <div
        className="absolute inset-y-0 right-0 w-[92%]"
        style={{
          background: `linear-gradient(104deg, transparent 0%, ${theme.accentHex}26 16%, rgba(8,12,24,0.86) 34%, rgba(8,12,24,0.92) 100%)`,
          clipPath: 'polygon(12% 0, 100% 0, 100% 100%, 0 100%)',
        }}
      />
      <img
        src={cutinUrl}
        alt=""
        draggable={false}
        className="battle-cutin-art absolute inset-y-0 right-0 h-full w-[74%] object-cover object-center sm:w-[68%]"
        style={{
          WebkitMaskImage: 'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.85) 24%, #000 46%)',
          maskImage: 'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.85) 24%, #000 46%)',
        }}
      />
      <div className="absolute inset-y-0 left-0 flex w-[46%] flex-col justify-center gap-1 pl-4 sm:pl-8">
        <div className="flex items-center gap-2">
          <span className="h-[2px] w-6 sm:w-10" style={{ backgroundColor: theme.accentHex }} />
          <span className="battle-hud-shadow text-[10px] font-black tracking-[0.36em] text-amber-200 sm:text-xs">
            绝 技 · 奥 义
          </span>
        </div>
        <div
          className="battle-hud-shadow font-display text-2xl font-black leading-tight tracking-wide text-amber-50 drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)] sm:text-4xl"
          data-testid="battle-cutin-skill"
        >
          {skillName}
        </div>
        <div
          className="battle-hud-shadow text-[11px] font-bold tracking-[0.2em] sm:text-sm"
          style={{ color: theme.accentHex }}
        >
          {entry.name} · {entry.title}
        </div>
      </div>
    </div>
  );
}
