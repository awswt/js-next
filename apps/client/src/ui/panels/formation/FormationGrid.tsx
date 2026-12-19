import type { PointerEvent as ReactPointerEvent } from 'react';
import { Crown, UserMinus, Users } from 'lucide-react';
import type { HeroState } from '@js/shared';
import { getFactionTheme } from '../../../assets/hero-visuals';
import { FOCUS_RING } from '../../lib/styles';
import { HeroAvatar } from './HeroAvatar';
import {
  SLOT_INDICES,
  slotLabel,
  type DragOver,
  type DragSource,
  type DragVisual,
} from './formation-utils';

interface FormationGridProps {
  draft: Record<number, string>;
  heroById: Map<string, HeroState>;
  deployedCount: number;
  totalHeroes: number;
  selectedHeroId: string | null;
  selectedHero: HeroState | null;
  deployedSlotByHero: Map<string, number>;
  dragVisual: DragVisual | null;
  dragOver: DragOver;
  onSlotClick: (slot: number) => void;
  onRemoveSelected: () => void;
  onDragPointerDown: (event: ReactPointerEvent<HTMLButtonElement>, heroId: string, source: DragSource) => void;
  onDragPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onDragPointerUp: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  onDragPointerCancel: (event: ReactPointerEvent<HTMLButtonElement>) => void;
}

export function FormationGrid({
  draft,
  heroById,
  deployedCount,
  totalHeroes,
  selectedHeroId,
  selectedHero,
  deployedSlotByHero,
  dragVisual,
  dragOver,
  onSlotClick,
  onRemoveSelected,
  onDragPointerDown,
  onDragPointerMove,
  onDragPointerUp,
  onDragPointerCancel,
}: FormationGridProps) {
  return (
    <div className="flex shrink-0 flex-col gap-1.5 landscape:w-[44%] lg:w-[42%] xl:w-[38%]">
      <div className="flex items-center justify-between text-[11px] text-mist-300 sm:text-xs">
        <span className="inline-flex items-center gap-1.5">
          <Users size={13} aria-hidden="true" className="text-gold-300" />
          已上阵 <span className="tabular text-gold-200">{deployedCount}</span> / {totalHeroes} 名武将
        </span>
        <span className="tabular hidden sm:inline">敌方位于上方</span>
      </div>
      <div
        data-testid="formation-grid"
        className="formation-short-fit mx-auto grid w-full max-w-[340px] landscape:max-w-[min(40vw,300px)] lg:max-w-[340px] grid-cols-3 gap-1.5 rounded-2xl border border-gold-300/25 bg-[radial-gradient(ellipse_at_50%_0%,rgba(244,211,130,0.12),rgba(10,18,34,0.72)_62%)] p-1.5 sm:gap-2 sm:p-2.5"
      >
        {SLOT_INDICES.map((slot) => {
          const heroId = draft[slot];
          const hero = heroId ? heroById.get(heroId) : undefined;
          const isSelected = heroId !== undefined && heroId === selectedHeroId;
          const theme = hero ? getFactionTheme(hero.faction) : null;
          const isDropTarget = dragVisual !== null && dragOver?.type === 'slot' && dragOver.slot === slot;
          const isDraggingSource = dragVisual !== null && dragVisual.heroId === heroId;
          return (
            <button
              key={slot}
              type="button"
              data-testid={`formation-slot-${slot}`}
              data-formation-slot={slot}
              data-hero-id={heroId ?? ''}
              onClick={() => onSlotClick(slot)}
              onPointerDown={(event) => {
                if (heroId) onDragPointerDown(event, heroId, 'slot');
              }}
              onPointerMove={onDragPointerMove}
              onPointerUp={onDragPointerUp}
              onPointerCancel={onDragPointerCancel}
              onContextMenu={(event) => event.preventDefault()}
              aria-label={hero ? `${slotLabel(slot)}：${hero.name}` : `${slotLabel(slot)}：空位`}
              className={`relative flex aspect-square touch-none select-none flex-col items-center justify-center gap-0.5 overflow-hidden rounded-xl border px-1 transition-[border-color,background-color,transform] duration-150 ${FOCUS_RING} ${
                hero
                  ? 'border-gold-300/45 bg-ink-900/80 active:scale-[0.97]'
                  : selectedHeroId
                    ? 'border-jade-300/50 border-dashed bg-jade-500/10 hover:border-gold-300/70 hover:bg-gold-400/10'
                    : 'border-white/12 border-dashed bg-white/[0.03]'
              } ${isSelected ? 'ring-2 ring-gold-300/90' : ''} ${isDropTarget ? 'scale-[1.03] border-jade-300 ring-2 ring-jade-300/90' : ''} ${isDraggingSource ? 'opacity-40' : ''}`}
              style={
                theme && hero
                  ? { backgroundImage: `radial-gradient(circle at 50% 28%, ${theme.accentHex}26, transparent 72%)` }
                  : undefined
              }
            >
              <span className="absolute left-1 top-0.5 text-[9px] leading-none text-mist-500">{slotLabel(slot)}</span>
              {hero ? (
                <>
                  <HeroAvatar templateId={hero.templateId} size={44} />
                  <span className="max-w-full truncate text-[10px] font-medium text-mist-100 sm:text-xs">
                    {hero.name}
                  </span>
                  <span className="tabular text-[9px] leading-none text-gold-200/90">Lv.{hero.level}</span>
                  {hero.isMainHero ? (
                    <Crown size={11} className="absolute right-1 top-1 text-gold-300" aria-label="主角" />
                  ) : null}
                </>
              ) : (
                <span className="text-[10px] text-mist-500 sm:text-[11px]">{selectedHeroId ? '点击上阵' : '空位'}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* 选中武将操作条 */}
      <div className="formation-short-fit mx-auto flex min-h-[40px] w-full max-w-[340px] landscape:max-w-[min(40vw,300px)] lg:max-w-[340px] items-center justify-between gap-2 rounded-xl border border-gold-300/18 bg-ink-950/50 px-2.5 py-1.5 text-[11px] sm:text-xs">
        {selectedHero ? (
          <>
            <span className="min-w-0 truncate text-mist-100">
              已选 <span className="font-semibold text-gold-200">{selectedHero.name}</span>
              {deployedSlotByHero.has(selectedHero.id) ? ' · 点击阵位可换位' : ' · 点击阵位落位'}
            </span>
            {selectedHero.isMainHero ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-gold-300/90">
                <Crown size={13} aria-hidden="true" /> 主角必上阵
              </span>
            ) : (
              <button
                type="button"
                data-testid="formation-remove-btn"
                onClick={onRemoveSelected}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg border border-cinnabar-400/40 bg-cinnabar-500/15 px-2 py-1 text-[11px] text-cinnabar-400 ${FOCUS_RING}`}
              >
                <UserMinus size={13} aria-hidden="true" /> 下阵
              </button>
            )}
          </>
        ) : (
          <span className="text-mist-300">拖动武将卡到阵位即可上阵/互换；也可点选武将后再点阵位。</span>
        )}
      </div>
    </div>
  );
}
