import { ChevronRight, Swords } from 'lucide-react';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import FEATURE_UNLOCKS_RAW from '../../config/feature-unlocks.generated.json';
import { FOCUS_RING } from '../lib/styles';

interface UnlockMilestone {
  id: string;
  level: number;
  chapter: number;
  title: string;
  desc: string;
  targetModal: string;
  category: string;
}

const MILESTONES = FEATURE_UNLOCKS_RAW.milestones as readonly UnlockMilestone[];

export function NextUnlockCard({ className = '' }: { className?: string }) {
  const snapshot = usePlayerStore((state) => state.snapshot);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const openModal = useUiStore((state) => state.openModal);

  const playerLevel = isAuthenticated && snapshot?.player ? Math.max(1, snapshot.player.level) : 0;
  const clearedCount = isAuthenticated ? (snapshot?.campaign?.filter((c) => c.clearedAt !== null).length ?? 0) : 0;

  const nextMilestone =
    MILESTONES.find((m) => playerLevel < m.level) ?? MILESTONES[MILESTONES.length - 1]!;
  const targetLv = Math.max(1, nextMilestone.level);
  const progressPercent = Math.round(Math.min(playerLevel / targetLv, 1) * 100);
  const allUnlocked = playerLevel >= targetLv;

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
      aria-label={`主线征战与下阶段解锁：${nextMilestone.title}，当前进度 ${progressPercent}%`}
      className={`game-glass pointer-events-auto flex min-h-[44px] w-[156px] flex-col rounded-md border-l-2 border-l-gold-300 px-2 py-1 text-left transition-[border-color,transform] duration-150 hover:border-gold-200/70 active:scale-[0.98] ${FOCUS_RING} ${className}`}
    >
      <span className="flex items-center justify-between gap-1">
        <span className="flex min-w-0 items-center gap-1 font-display text-[12px] font-bold leading-none tracking-wide text-gold-200">
          <Swords size={12} strokeWidth={2.2} className="shrink-0" aria-hidden="true" />
          <span className="truncate">{allUnlocked ? '七十章征战' : nextMilestone.title}</span>
        </span>
        <ChevronRight size={14} strokeWidth={2} aria-hidden="true" className="shrink-0 text-gold-300/80" />
      </span>
      <span
        aria-hidden="true"
        className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-ink-950/70"
      >
        <span
          className="block h-full bg-gradient-to-r from-jade-400 to-gold-200 transition-[width] duration-300"
          style={{ width: `${progressPercent}%` }}
        />
      </span>
      <span className="mt-1 flex items-center justify-between gap-1.5 text-[12px] leading-none text-mist-300">
        <span className="tabular shrink-0">
          {allUnlocked ? `已通 ${clearedCount}/420` : `Lv.${playerLevel}/${targetLv}`}
        </span>
        <span className="truncate text-gold-200/90">
          {isAuthenticated ? (allUnlocked ? '继续征战' : '推图解锁') : '入籍解锁'}
        </span>
      </span>
    </button>
  );
}
