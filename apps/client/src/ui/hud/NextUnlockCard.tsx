import { ChevronRight, Hourglass } from 'lucide-react';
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
      className={`glass-card pointer-events-auto flex min-h-[48px] w-[164px] flex-col rounded-2xl border border-gold-300/30 p-2.5 text-left shadow-lg transition-[border-color,background-color,transform] duration-150 hover:border-gold-300/60 active:scale-[0.985] sm:w-[180px] sm:p-3 ${FOCUS_RING} ${className}`}
    >
      <span className="flex items-center justify-between gap-1">
        <span className="inline-flex items-center gap-1 rounded-full border border-gold-300/30 bg-gold-400/10 px-1.5 py-0.5 text-[9px] font-medium leading-none text-gold-200">
          <Hourglass size={10} strokeWidth={2} aria-hidden="true" />
          即将开放
        </span>
        <ChevronRight
          size={13}
          strokeWidth={2}
          aria-hidden="true"
          className="text-gold-300/75"
        />
      </span>
      <span className="mt-1.5 block font-display text-[13px] font-semibold leading-tight tracking-wide text-gold-200 sm:text-sm">
        征战天下 · 3D 战场
      </span>
      <span
        aria-hidden="true"
        className="mt-1.5 block h-1.5 w-full overflow-hidden rounded-full border border-gold-300/10 bg-ink-950/70"
      >
        <span
          className="block h-full rounded-full bg-gradient-to-r from-jade-500 via-jade-300 to-gold-300 transition-[width] duration-500 ease-out"
          style={{ width: `${progressPercent}%` }}
        />
      </span>
      <span className="mt-1 flex items-center justify-between gap-1 text-[9px] leading-none text-mist-500 sm:text-[10px]">
        <span className="tabular">
          {isAuthenticated && mainHall
            ? `主殿 Lv.${displayLevel}/${UNLOCK_LEVEL}`
            : `主殿 Lv.0/${UNLOCK_LEVEL}`}
        </span>
        <span className="tabular text-gold-200/90">
          {isAuthenticated && mainHall ? `主殿 Lv.${UNLOCK_LEVEL} 解锁` : 'Phase 4 开放'}
        </span>
      </span>
    </button>
  );
}
