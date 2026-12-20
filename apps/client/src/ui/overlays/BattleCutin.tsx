import type { ReactElement } from 'react';
import type { TurnActionFrame } from '@js/shared';
import {
  getFactionTheme,
  getHeroCatalogEntry,
  getHeroCutinUrl,
  getWeaponFamilyLabel,
} from '../../assets/hero-visuals';
import { resolveHeroVisualId, useHeroGenderStore } from '../../stores/hero-gender-store';

export interface BattleCutinProps {
  action: TurnActionFrame | null;
  templateByUnitId: Readonly<Record<string, string>>;
  frameKey: number;
}

/**
 * 绝技奥义斜切特写横带（当代二次元手游风格：窄斜带闪现，不遮死全屏 3D 特效）。
 */
export function BattleCutin({ action, templateByUnitId, frameKey }: BattleCutinProps): ReactElement | null {
  const heroGender = useHeroGenderStore((state) => state.gender);
  if (!action || action.actionType !== 'ULTIMATE_SKILL') return null;
  const templateId = templateByUnitId[action.actorId] ?? 'hero_main';
  const entry = getHeroCatalogEntry(templateId);
  const theme = getFactionTheme(entry.faction);
  const cutinUrl = getHeroCutinUrl(resolveHeroVisualId(entry.templateId, heroGender));
  const skillName = action.skillName ?? '无双绝技';

  return (
    <div
      key={`${frameKey}-${action.actorId}-${skillName}`}
      className="battle-cutin-enter pointer-events-none absolute inset-x-0 z-30 select-none overflow-hidden"
      style={{
        top: '14%',
        height: '34%',
        minHeight: 102,
        maxHeight: 158,
        clipPath: 'polygon(0 16%, 100% 0, 100% 84%, 0 100%)',
      }}
      data-testid="battle-cutin"
      data-template-id={entry.templateId}
      data-skill-name={skillName}
      aria-hidden="true"
    >
      {/* 上下金焰高速切线 */}
      <div
        className="absolute inset-0 border-y-2"
        style={{
          borderColor: `${theme.accentHex}cc`,
          background: `linear-gradient(100deg, rgba(6,10,20,0.94) 0%, rgba(12,18,36,0.88) 46%, ${theme.accentHex}38 78%, rgba(6,10,20,0.72) 100%)`,
          boxShadow: `0 0 36px ${theme.accentHex}45`,
        }}
      />

      {/* 右侧高精二次元大招横幅立绘或阵营徽章占位（严禁跨武将借图与色相滤镜） */}
      {cutinUrl ? (
        <img
          src={cutinUrl}
          alt=""
          draggable={false}
          className="battle-cutin-art absolute inset-y-0 right-0 h-full w-[58%] object-cover object-top"
          style={{
            WebkitMaskImage: 'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.85) 26%, #000 50%)',
            maskImage: 'linear-gradient(to right, transparent 0%, rgba(0,0,0,0.85) 26%, #000 50%)',
          }}
        />
      ) : (
        <div
          data-testid="battle-cutin-placeholder"
          className="absolute inset-y-0 right-0 flex w-[50%] items-center justify-end gap-3 pr-4 sm:pr-8"
          style={{
            background: `linear-gradient(to right, transparent 0%, ${theme.accentHex}24 45%, rgba(6,10,20,0.82) 100%)`,
          }}
        >
          <div className="flex flex-col items-end gap-0.5 text-right">
            <span
              className="rounded-full border px-2 py-0.5 text-[9px] font-bold tracking-wider"
              style={{
                borderColor: `${theme.accentHex}66`,
                backgroundColor: theme.badgeBg,
                color: theme.badgeText,
              }}
            >
              {theme.label} · {getWeaponFamilyLabel(entry.weaponFamily)}
            </span>
            <span className="text-[9px] font-semibold tracking-widest text-gold-200/85">
              立绘排产中
            </span>
          </div>
          <div
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 font-display text-2xl font-black sm:h-16 sm:w-16"
            style={{
              borderColor: `${theme.accentHex}cc`,
              background: `radial-gradient(circle at 35% 30%, ${theme.accentHex}44, rgba(8,14,28,0.92))`,
              color: theme.badgeText,
              boxShadow: `0 0 22px ${theme.accentHex}44`,
            }}
          >
            {entry.name.slice(0, 1)}
          </div>
        </div>
      )}

      {/* 左侧霸气奥义招式名 */}
      <div className="relative z-10 flex h-full w-[52%] flex-col justify-center gap-0.5 pl-4 sm:pl-8">
        <div className="flex items-center gap-1.5">
          <span className="h-[2px] w-5 sm:w-8" style={{ backgroundColor: theme.accentHex }} />
          <span className="battle-hud-shadow text-[9px] font-black tracking-[0.32em] text-amber-200 sm:text-[11px]">
            绝技奥义
          </span>
        </div>
        <div
          className="battle-hud-shadow truncate font-display text-xl font-black leading-tight tracking-wider text-amber-50 sm:text-3xl"
          data-testid="battle-cutin-skill"
        >
          {skillName}
        </div>
        <div
          className="battle-hud-shadow truncate text-[10px] font-bold tracking-[0.16em] sm:text-xs"
          style={{ color: theme.accentHex }}
        >
          {entry.name} · {entry.title}
        </div>
      </div>
    </div>
  );
}
