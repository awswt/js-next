import type { PointerEvent as ReactPointerEvent } from 'react';
import { Check, Crown } from 'lucide-react';
import { computeHeroCombatPower, type HeroState } from '@js/shared';
import {
  getFactionTheme,
  getHeroClassLabel,
  getHeroQualityMeta,
} from '../../../assets/hero-visuals';
import { formatNumber } from '../../../lib/format';
import { FOCUS_RING } from '../../lib/styles';
import { HeroAvatar } from './HeroAvatar';
import type { DragOver, DragSource, DragVisual } from './formation-utils';

interface FormationRosterProps {
  heroes: readonly HeroState[];
  selectedHeroId: string | null;
  deployedSlotByHero: Map<string, number>;
  dragVisual: DragVisual | null;
  dragOver: DragOver;
  onRosterClick: (heroId: string) => void;
  onDragPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, heroId: string, source: DragSource) => void;
  onDragPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onDragPointerUp: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onDragPointerCancel: (event: ReactPointerEvent<HTMLButtonElement>) => void;
}

export function FormationRoster({
  heroes,
  selectedHeroId,
  deployedSlotByHero,
  dragVisual,
  dragOver,
  onRosterClick,
  onDragPointerDown,
  onDragPointerMove,
  onDragPointerUp,
  onDragPointerCancel,
}: FormationRosterProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5">
      <div className="flex items-center justify-between text-[11px] text-mist-300 sm:text-xs">
        <span>麾下武将（{heroes.length}）</span>
        <span className="hidden sm:inline">上下滑动浏览 · 长按/横拖上阵 · 点击选中</span>
      </div>
      <div
        data-testid="roster-list"
        data-formation-roster="true"
        className={`thin-scroll grid max-h-[280px] min-h-0 flex-1 touch-pan-y grid-cols-2 content-start gap-1.5 overflow-y-auto overscroll-contain rounded-xl pr-1 transition-shadow duration-150 sm:max-h-[340px] sm:grid-cols-3 sm:gap-2 landscape:max-h-[min(64dvh,320px)] landscape:grid-cols-2 landscape:gap-1.5 lg:max-h-[390px] lg:grid-cols-3 ${
          dragOver?.type === 'roster' ? 'ring-2 ring-jade-300/80 ring-offset-2 ring-offset-ink-950/60' : ''
        }`}
      >
        {heroes.map((hero) => {
          const theme = getFactionTheme(hero.faction);
          const quality = getHeroQualityMeta(hero.quality);
          const selected = selectedHeroId === hero.id;
          const deployed = deployedSlotByHero.has(hero.id);
          const isDraggingSource = dragVisual !== null && dragVisual.heroId === hero.id;
          const power = computeHeroCombatPower(hero.stats);
          return (
            <button
              key={hero.id}
              type="button"
              data-testid={`roster-hero-${hero.templateId}`}
              data-formation-roster="true"
              data-hero-id={hero.id}
              onClick={() => onRosterClick(hero.id)}
              onPointerDown={(event) => onDragPointerDown(event, hero.id, 'roster')}
              onPointerMove={onDragPointerMove}
              onPointerUp={onDragPointerUp}
              onPointerCancel={onDragPointerCancel}
              onContextMenu={(event) => event.preventDefault()}
              className={`relative flex touch-pan-y select-none items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition-[border-color,background-color,transform] duration-150 active:scale-[0.98] ${FOCUS_RING} ${
                selected
                  ? 'border-gold-300 bg-gold-400/15 shadow-[0_0_18px_rgba(244,211,130,0.22)]'
                  : 'border-white/10 bg-ink-900/60 hover:border-gold-300/40 hover:bg-ink-800/70'
              } ${isDraggingSource ? 'opacity-40' : ''}`}
              style={{ backgroundImage: `linear-gradient(100deg, ${theme.accentHex}1f 0%, transparent 55%)` }}
            >
              <div className="relative shrink-0">
                <HeroAvatar templateId={hero.templateId} size={44} />
                {hero.isMainHero ? (
                  <Crown
                    size={12}
                    className="absolute -right-1 -top-1 rounded-full bg-ink-950/90 p-0.5 text-gold-300"
                    aria-hidden="true"
                  />
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <span className="truncate text-xs font-semibold sm:text-sm" style={{ color: quality.textHex }}>
                    {hero.name}
                  </span>
                  {deployed ? (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-jade-500/25 px-1.5 py-px text-[9px] text-jade-300">
                      <Check size={9} aria-hidden="true" /> 已上阵
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 truncate text-[10px] text-mist-300">
                  Lv.{hero.level} · {getHeroClassLabel(hero.heroClass).split(' · ')[0]}
                </div>
                <div className="tabular mt-0.5 text-[10px] text-gold-200/90">战力 {formatNumber(power)}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
