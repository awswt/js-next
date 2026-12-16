import { ChevronRight } from 'lucide-react';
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
  const progress = Math.min(hallLevel / UNLOCK_LEVEL, 1);
  const progressPercent = Math.round(progress * 100);

  const handleOpen = () => {
    openModal({
      type: 'soon',
      title: '征战天下',
      detail:
        'Phase 4 接入 3D 战场与关卡挑战。将主殿升至 Lv.3，即可整军出征，在云海之上迎战四方强敌。',
    });
  };

  return (
    <button
      type="button"
      onClick={handleOpen}
      aria-label={`即将开放：征战天下 · 3D 战场，当前进度 ${progressPercent}%，点击查看详情`}
      className={`glass-card pointer-events-auto flex min-h-[48px] w-[176px] flex-col rounded-2xl px-3 py-2.5 text-left transition-[border-color,background-color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-gold-200/65 active:scale-[0.98] sm:w-[196px] ${FOCUS_RING} ${className}`}
    >
      <span className="flex items-center justify-between gap-1.5">
        <span className="flex items-center gap-1.5 font-display text-[13px] font-semibold leading-tight tracking-wide text-gold-200">
          <span className="liyue-diamond shrink-0" aria-hidden="true" />
          征战天下
        </span>
        <ChevronRight
          size={14}
          strokeWidth={2}
          aria-hidden="true"
          className="text-gold-300/80"
        />
      </span>
      <span
        aria-hidden="true"
        className="mt-2 block h-1.5 w-full overflow-hidden rounded-full bg-ink-950/60"
      >
        <span
          className="block h-full rounded-full bg-gradient-to-r from-jade-400 via-gold-300 to-gold-200 transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ width: `${progressPercent}%` }}
        />
      </span>
      <span className="mt-1.5 flex items-center justify-between gap-1 text-[11px] leading-none text-mist-300/90">
        <span className="tabular">
          主殿 Lv.{isAuthenticated && mainHall ? displayLevel : 0}/{UNLOCK_LEVEL}
        </span>
        <span className="text-gold-200/90">
          {isAuthenticated && mainHall ? `Lv.${UNLOCK_LEVEL} 解锁` : 'Phase 4'}
        </span>
      </span>
    </button>
  );
}
