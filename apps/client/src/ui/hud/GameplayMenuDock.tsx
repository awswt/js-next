import { useEffect, useState } from 'react';
import { Compass, Lock } from 'lucide-react';
import { phase5Api } from '../../net/phase5-api';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { FloatingDrawer } from '../kit';
import { FOCUS_RING } from '../lib/styles';
import {
  GAMEPLAY_DRAWER_GROUPS,
  type GameplayModalType,
} from './gameplay-menu-data';

export interface GameplayMenuDockProps {
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  playerLevel?: number;
  onNavigate?: (modal: GameplayModalType) => void;
}

const HUD_LABEL_SHADOW =
  '[text-shadow:0_2px_6px_rgba(8,14,28,0.96),0_0_5px_rgba(8,14,28,0.85)]';

export function GameplayMenuDock({
  className = '',
  open: controlledOpen,
  onOpenChange,
  playerLevel: controlledLevel,
  onNavigate,
}: GameplayMenuDockProps) {
  const storeOpen = useUiStore((state) => state.gameplayMenuOpen);
  const setStoreOpen = useUiStore((state) => state.setGameplayMenuOpen);
  const open = controlledOpen ?? storeOpen;
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const storePlayerLevel = usePlayerStore((state) => state.snapshot?.player?.level ?? 1);
  const playerLevel = controlledLevel ?? storePlayerLevel;
  const [claimableCount, setClaimableCount] = useState(0);

  useEffect(() => {
    if (!isAuthenticated) {
      setClaimableCount(0);
      return;
    }
    let cancelled = false;
    void phase5Api
      .welfare()
      .then((data) => {
        if (!cancelled) {
          setClaimableCount(data.achievements.filter((item) => item.claimable).length);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, open]);

  const changeOpen = (nextOpen: boolean) => {
    setStoreOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };

  const handleEntryClick = (modal: GameplayModalType) => {
    changeOpen(false);
    if (onNavigate) {
      onNavigate(modal);
      return;
    }
    if (modal === 'social') {
      useUiStore.getState().openModal({ type: 'social', initialTab: 'welfare' });
      return;
    }
    useUiStore.getState().openModal({ type: modal });
  };

  return (
    <div className={`pointer-events-none relative z-30 ${className}`}>
      <button
        type="button"
        onClick={() => changeOpen(!open)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={open ? '收起玩法入口' : '展开玩法入口'}
        data-testid="gameplay-menu-toggle"
        className={`pointer-events-auto relative flex h-[56px] w-[48px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-full bg-transparent p-0.5 active:opacity-75 motion-reduce:active:opacity-100 ${FOCUS_RING}`}
      >
        <span
          aria-hidden="true"
          className="relative flex h-[40px] w-[40px] items-center justify-center rounded-full bg-ink-950/48 text-gold-200 shadow-[0_3px_12px_rgba(6,12,24,0.4)] backdrop-blur-md"
        >
          <Compass size={18} strokeWidth={2} />
          {!open && claimableCount > 0 ? (
            <span
              aria-label={`${claimableCount} 项福利可领`}
              data-testid="gameplay-menu-badge"
              className="absolute -right-1 -top-1 flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-cinnabar-500 px-1 text-[12px] font-bold leading-none tabular-nums text-white ring-1 ring-ink-950"
            >
              {claimableCount}
            </span>
          ) : null}
        </span>
        <span
          className={`font-display text-[12px] font-semibold leading-none tracking-wide text-mist-100 ${HUD_LABEL_SHADOW}`}
        >
          玩法
        </span>
      </button>

      <FloatingDrawer
        open={open}
        side="right"
        title="仙城玩法"
        width={340}
        bodyClassName="px-3 py-2"
        onClose={() => changeOpen(false)}
      >
        <div className="space-y-2.5">
          {GAMEPLAY_DRAWER_GROUPS.map((group) => (
            <section
              key={group.key}
              data-testid={`gameplay-group-${group.key}`}
              aria-labelledby={`gameplay-group-title-${group.key}`}
            >
              <h3
                id={`gameplay-group-title-${group.key}`}
                className="mb-1 px-1 font-display text-[12px] font-semibold tracking-wider text-gold-200/90"
              >
                {group.label}
              </h3>

              <div className="grid grid-cols-2 gap-1.5">
                {group.entries.map((entry) => {
                  const Icon = entry.icon;
                  const belowRecommendedLevel = playerLevel < entry.unlockLevel;
                  const hasWelfareBadge = entry.modal === 'social' && claimableCount > 0;
                  return (
                    <button
                      key={entry.modal}
                      type="button"
                      title={`${entry.title}：${entry.description}`}
                      aria-label={
                        belowRecommendedLevel
                          ? `${entry.title}，推荐等级 ${entry.unlockLevel} 级`
                          : `${entry.title}，${entry.description}`
                      }
                      data-testid={`more-entry-${entry.modal}`}
                      onClick={() => handleEntryClick(entry.modal)}
                      className={`flex min-h-[48px] w-full items-center gap-2 rounded-xl bg-white/[0.04] px-2.5 py-1.5 text-left transition-[background-color,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-white/[0.09] active:opacity-75 motion-reduce:transition-none ${FOCUS_RING}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`relative flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full ${entry.iconBg} ${entry.iconColor}`}
                      >
                        <Icon size={16} strokeWidth={1.9} />
                        {hasWelfareBadge ? (
                          <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-cinnabar-500 px-1 text-[12px] font-bold leading-none tabular-nums text-white">
                            {claimableCount}
                          </span>
                        ) : null}
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-semibold leading-tight text-mist-100">
                          {entry.title}
                        </span>
                        {belowRecommendedLevel ? (
                          <span className="mt-0.5 inline-flex items-center gap-0.5 text-[12px] leading-none text-gold-200/85">
                            <Lock size={11} aria-hidden="true" />
                            Lv.{entry.unlockLevel}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </FloatingDrawer>
    </div>
  );
}
