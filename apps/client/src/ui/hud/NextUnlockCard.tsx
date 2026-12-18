import { ChevronRight, Swords } from 'lucide-react';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { FOCUS_RING } from '../lib/styles';

const UNLOCK_LEVEL = 3;

export function NextUnlockCard({ className = '' }: { className?: string }) {
  const snapshot = usePlayerStore((state) => state.snapshot);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const openModal = useUiStore((state) => state.openModal);

  const mainHall = snapshot?.buildings.find((building) => building.buildingType === 'MAIN_HALL');
  const hallLevel = isAuthenticated && mainHall ? Math.max(0, mainHall.level) : 0;
  const displayLevel = Math.min(hallLevel, UNLOCK_LEVEL);
  const progressPercent = Math.round(Math.min(hallLevel / UNLOCK_LEVEL, 1) * 100);

  const handleOpen = () => {
    if (!isAuthenticated) {
      openModal({ type: 'auth' });
      return;
    }
    openModal({ type: 'campaign' });
  };

  return (
    <button
      type="button"
      onClick={handleOpen}
      data-testid="open-campaign-card"
      aria-label={`进入征战天下，主殿当前进度 ${progressPercent}%`}
      className={`game-glass pointer-events-auto flex w-[132px] flex-col rounded-md border-l-2 border-l-gold-300 px-2 py-1.5 text-left transition-[border-color,transform] duration-150 hover:border-gold-200/70 active:scale-[0.98] sm:w-[156px] sm:px-2.5 ${FOCUS_RING} ${className}`}
    >
      <span className="flex items-center justify-between gap-1">
        <span className="flex items-center gap-1 font-display text-[11px] font-bold leading-none tracking-wide text-gold-200">
          <Swords size={11} strokeWidth={2.2} aria-hidden="true" />
          主线征战
        </span>
        <ChevronRight size={12} strokeWidth={2} aria-hidden="true" className="text-gold-300/80" />
      </span>
      <span
        aria-hidden="true"
        className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-ink-950/70"
      >
        <span
          className="block h-full bg-gradient-to-r from-jade-400 to-gold-200 transition-[width] duration-300"
          style={{ width: `${progressPercent}%` }}
        />
      </span>
      <span className="mt-1 flex items-center justify-between gap-2 text-[9px] leading-none text-mist-300">
        <span className="tabular shrink-0">主殿 {displayLevel}/{UNLOCK_LEVEL}</span>
        <span className="truncate text-gold-200/90">{isAuthenticated ? '前往出战' : '入籍解锁'}</span>
      </span>
    </button>
  );
}
