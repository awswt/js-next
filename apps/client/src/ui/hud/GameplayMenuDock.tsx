import { useEffect, useState } from 'react';
import { Compass, Wrench } from 'lucide-react';
import { isGameplayUnlocked, type GameplayFeatureKey } from '@js/shared';
import { phase5Api } from '../../net/phase5-api';
import { useAuthStore } from '../../stores/auth-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { FloatingDrawer } from '../kit';
import { FOCUS_RING } from '../lib/styles';
import { GameplayIcon } from './GameplayIcon';
import { resolvePublicAssetUrl } from '../../net/endpoints';
import {
  GAMEPLAY_DRAWER_GROUPS,
  GM_MENU_ENTRY,
  WP14A_DRAWER_ENTRIES,
  type GameplayModalType,
  type Wp14aDrawerModalType,
} from './gameplay-menu-data';

export interface GameplayMenuDockProps {
  className?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  playerLevel?: number;
  onNavigate?: (modal: GameplayModalType) => void;
  /** 仅用于测试或显式 GM 调试，默认跟随 import.meta.env.DEV */
  showDevGm?: boolean;
}

const HUD_LABEL_SHADOW =
  '[text-shadow:0_2px_6px_rgba(8,14,28,0.96),0_0_5px_rgba(8,14,28,0.85)]';

export function GameplayMenuDock({
  className = '',
  open: controlledOpen,
  onOpenChange,
  playerLevel: controlledLevel,
  onNavigate,
  showDevGm = import.meta.env.DEV,
}: GameplayMenuDockProps) {
  const storeOpen = useUiStore((state) => state.gameplayMenuOpen);
  const setStoreOpen = useUiStore((state) => state.setGameplayMenuOpen);
  const open = controlledOpen ?? storeOpen;
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const storePlayerLevel = usePlayerStore((state) => state.snapshot?.player?.level ?? 1);
  const playerLevel = controlledLevel ?? storePlayerLevel;
  const [claimableCount, setClaimableCount] = useState(0);
  const socialUnlocked = isGameplayUnlocked('social', playerLevel);

  useEffect(() => {
    if (!isAuthenticated || !socialUnlocked) {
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
  }, [isAuthenticated, open, socialUnlocked]);

  const changeOpen = (nextOpen: boolean) => {
    setStoreOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };

  const handleEntryClick = (modal: GameplayModalType) => {
    if (modal !== 'gm' && !isGameplayUnlocked(modal as GameplayFeatureKey, playerLevel)) {
      return;
    }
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

  const handleWp14aClick = (modal: Wp14aDrawerModalType) => {
    changeOpen(false);
    useUiStore.getState().openModal({ type: modal });
  };

  const devFooter = showDevGm ? (
    <div className="flex items-center justify-between border-t border-gold-300/15 pt-2">
      <span className="text-[12px] text-mist-400">开发调试入口（生产包隐藏）</span>
      <button
        type="button"
        data-testid="more-entry-gm-dev"
        onClick={() => handleEntryClick('gm')}
        className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300/25 bg-slate-500/15 px-3 text-[12px] font-semibold text-mist-200 transition-[background-color,opacity] duration-150 hover:bg-slate-500/25 active:scale-[0.96] ${FOCUS_RING}`}
      >
        <Wrench size={14} aria-hidden="true" />
        <span>{GM_MENU_ENTRY.title}</span>
      </button>
    </div>
  ) : undefined;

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
        subtitle="历练 · 竞技 · 社交"
        width={620}
        bodyClassName="px-4 py-3"
        footer={devFooter}
        onClose={() => changeOpen(false)}
      >
        <div className="space-y-4">
          {GAMEPLAY_DRAWER_GROUPS.map((group) => (
            <section
              key={group.key}
              data-testid={`gameplay-group-${group.key}`}
              aria-labelledby={`gameplay-group-title-${group.key}`}
            >
              <div className="mb-2 flex items-baseline gap-2 px-1">
                <h3
                  id={`gameplay-group-title-${group.key}`}
                  className="font-display text-[14px] font-semibold tracking-wider text-gold-200"
                >
                  {group.label}
                </h3>
                <span className="text-[12px] text-mist-400">{group.description}</span>
              </div>

              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {group.entries.map((entry) => {
                  const locked = !isGameplayUnlocked(entry.modal as GameplayFeatureKey, playerLevel);
                  const badgeCount = entry.modal === 'social' && !locked ? claimableCount : 0;
                  return (
                    <button
                      key={entry.modal}
                      type="button"
                      disabled={locked}
                      aria-disabled={locked || undefined}
                      title={
                        locked
                          ? `${entry.title}（需主公 Lv.${entry.unlockLevel} 解锁）`
                          : `${entry.title}：${entry.description}`
                      }
                      aria-label={
                        locked
                          ? `${entry.title}，需主公 Lv.${entry.unlockLevel} 解锁`
                          : `${entry.title}，${entry.description}`
                      }
                      data-testid={`more-entry-${entry.modal}`}
                      onClick={() => handleEntryClick(entry.modal)}
                      className={`group flex min-h-[96px] min-w-[64px] flex-col items-center justify-start gap-1.5 rounded-2xl p-1.5 text-center transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                        locked
                          ? 'cursor-not-allowed opacity-80'
                          : 'hover:-translate-y-0.5 active:scale-[0.96] motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100'
                      } ${FOCUS_RING}`}
                    >
                      <GameplayIcon
                        asset={entry.iconAsset ? resolvePublicAssetUrl(entry.iconAsset) : undefined}
                        fallbackIcon={entry.fallbackIcon}
                        label={entry.title}
                        size={72}
                        locked={locked}
                        unlockLevel={entry.unlockLevel}
                        badgeCount={badgeCount}
                        tone={entry.tone}
                        className={locked ? '' : 'group-hover:ring-gold-200/70'}
                      />
                      <span
                        className={`block w-full truncate font-display text-[14px] font-semibold leading-tight ${
                          locked ? 'text-mist-400' : 'text-mist-100'
                        } ${HUD_LABEL_SHADOW}`}
                      >
                        {entry.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          <section
            data-testid="gameplay-group-wp14a"
            aria-labelledby="gameplay-group-title-wp14a"
          >
            <div className="mb-2 flex items-baseline gap-2 px-1">
              <h3
                id="gameplay-group-title-wp14a"
                className="font-display text-[14px] font-semibold tracking-wider text-gold-200"
              >
                封神 · 世界 · 押镖
              </h3>
              <span className="text-[12px] text-mist-400">神格 · 十六城 · 完整镖局</span>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {WP14A_DRAWER_ENTRIES.map((entry) => (
                <button
                  key={entry.modal}
                  type="button"
                  title={`${entry.title}：${entry.description}`}
                  aria-label={`${entry.title}，${entry.description}`}
                  data-testid={`more-entry-${entry.modal}`}
                  onClick={() => handleWp14aClick(entry.modal)}
                  className={`group flex min-h-[96px] min-w-[64px] flex-col items-center justify-start gap-1.5 rounded-2xl p-1.5 text-center motion-reduce:transition-none ${FOCUS_RING}`}
                >
                  <GameplayIcon
                    fallbackIcon={entry.fallbackIcon}
                    label={entry.title}
                    size={72}
                    tone={entry.tone}
                    className="group-hover:ring-gold-200/70"
                  />
                  <span
                    className={`block w-full truncate font-display text-[14px] font-semibold leading-tight text-mist-100 ${HUD_LABEL_SHADOW}`}
                  >
                    {entry.title}
                  </span>
                </button>
              ))}
            </div>
          </section>
        </div>
      </FloatingDrawer>
    </div>
  );
}
