import { useEffect, useMemo, useState } from 'react';
import { Compass, Lock } from 'lucide-react';
import {
  getGameplayDrawerStatus,
  isGameplayUnlocked,
  type GameplayFeatureKey,
} from '@js/shared';
import { phase5Api } from '../../net/phase5-api';
import { resolvePublicAssetUrl } from '../../net/endpoints';
import { useAuthStore } from '../../stores/auth-store';
import { useOnboardingStore } from '../../stores/onboarding-store';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { FloatingDrawer } from '../kit';
import { FOCUS_RING } from '../lib/styles';
import { FormationCoreDockButton } from '../wave7/FormationCoreModalHost';
import { TrialDockButton } from '../panels/trial/TrialPanel';
import { Wave7dDockButtons } from '../wave7/Wave7dDockButtons';
import { Wave7HubDockButtons } from '../wave7/Wave7HubDockButtons';
import { GameplayIcon, type GameplayIconTone } from './GameplayIcon';
import { Wave7aDockButtons } from '../wave7/Wave7aDockButtons';
import {
  computeGameplayDrawerLayout,
  GAMEPLAY_DRAWER_GROUPS,
  WAVE6B_DRAWER_ENTRIES,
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
}

interface UpcomingPreviewEntry {
  modal: GameplayModalType | Wp14aDrawerModalType;
  title: string;
  description: string;
  unlockLevel: number;
  iconAsset?: string;
  fallbackIcon: typeof Compass;
  tone: GameplayIconTone;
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
  const unseenFeatures = useOnboardingStore((state) => state.unseenFeatures);
  const markFeatureSeen = useOnboardingStore((state) => state.markFeatureSeen);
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

  const {
    visibleCoreGroups,
    visibleWave6bEntries,
    unlockedWp14aEntries,
    upcomingPreviews,
    totalUnlockedCount,
    layout,
    drawerSubtitle,
  } = useMemo(() => {
    const coreGroups = GAMEPLAY_DRAWER_GROUPS.map((group) => ({
      ...group,
      entries: group.entries.filter((entry) =>
        isGameplayUnlocked(entry.modal as GameplayFeatureKey, playerLevel),
      ),
    })).filter((group) => group.entries.length > 0);

    const wp14aUnlocked = WP14A_DRAWER_ENTRIES.filter((entry) =>
      isGameplayUnlocked(entry.modal, playerLevel),
    );
    const wave6bUnlocked = WAVE6B_DRAWER_ENTRIES.filter(
      (entry) => playerLevel >= entry.unlockLevel,
    );

    const previews: UpcomingPreviewEntry[] = [];
    for (const group of GAMEPLAY_DRAWER_GROUPS) {
      for (const entry of group.entries) {
        if (getGameplayDrawerStatus(entry.modal as GameplayFeatureKey, playerLevel) === 'preview') {
          previews.push({
            modal: entry.modal,
            title: entry.title,
            description: entry.description,
            unlockLevel: entry.unlockLevel,
            iconAsset: entry.iconAsset,
            fallbackIcon: entry.fallbackIcon,
            tone: entry.tone,
          });
        }
      }
    }
    for (const entry of WP14A_DRAWER_ENTRIES) {
      if (getGameplayDrawerStatus(entry.modal, playerLevel) === 'preview') {
        previews.push({
          modal: entry.modal,
          title: entry.title,
          description: entry.description,
          unlockLevel: entry.unlockLevel,
          fallbackIcon: entry.fallbackIcon,
          tone: entry.tone,
        });
      }
    }
    previews.sort((a, b) => a.unlockLevel - b.unlockLevel);

    const legacyUnlockedTotal =
      coreGroups.reduce((sum, group) => sum + group.entries.length, 0) +
      wp14aUnlocked.length;
    const unlockedTotal = legacyUnlockedTotal + wave6bUnlocked.length;

    const subtitleParts = coreGroups.map((group) => group.label);
    if (wp14aUnlocked.length > 0) {
      subtitleParts.push('终局');
    }

    return {
      visibleCoreGroups: coreGroups,
      visibleWave6bEntries: wave6bUnlocked,
      unlockedWp14aEntries: wp14aUnlocked,
      upcomingPreviews: previews.slice(0, 2),
      totalUnlockedCount: unlockedTotal,
      layout: computeGameplayDrawerLayout(unlockedTotal),
      drawerSubtitle:
        subtitleParts.length > 0
          ? subtitleParts.join(' · ')
          : wave6bUnlocked.length > 0
            ? '天界征战'
            : '即将解锁新玩法',
    };
  }, [playerLevel]);

  // Lv.1-3 has the standalone Lv.1 heaven trial entry, so the drawer is no longer empty.
  if (totalUnlockedCount === 0 && !open) {
    return null;
  }

  const changeOpen = (nextOpen: boolean) => {
    setStoreOpen(nextOpen);
    onOpenChange?.(nextOpen);
  };

  const handleEntryClick = (modal: GameplayModalType) => {
    if (!isGameplayUnlocked(modal as GameplayFeatureKey, playerLevel)) {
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
    if (!isGameplayUnlocked(modal, playerLevel)) {
      return;
    }
    markFeatureSeen(modal);
    changeOpen(false);
    useUiStore.getState().openModal({ type: modal });
  };

  const handleWave6bClick = (modal: GameplayModalType) => {
    changeOpen(false);
    useUiStore.getState().openModal({ type: modal });
  };

  const hasDrawerUnseen =
    !open &&
    (visibleCoreGroups.some((group) =>
      group.entries.some((entry) => unseenFeatures.includes(entry.modal)),
    ) ||
      unlockedWp14aEntries.some((entry) => unseenFeatures.includes(entry.modal)));

  return (
    <div className={`pointer-events-none relative z-30 ${className}`}>
      <button
        type="button"
        onClick={() => changeOpen(!open)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={open ? '收起玩法入口' : '展开玩法入口'}
        data-testid="gameplay-menu-toggle"
        data-guide-target="gameplay-menu-toggle"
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
          ) : hasDrawerUnseen ? (
            <span
              aria-label="有新解锁玩法"
              data-testid="gameplay-menu-new-badge"
              className="absolute -right-1.5 -top-1 rounded-full bg-cinnabar-500 px-1.5 py-0.5 text-[11px] font-bold leading-none tracking-wider text-white ring-1 ring-ink-950"
            >
              NEW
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
        subtitle={drawerSubtitle}
        width={layout.width}
        bodyClassName="px-4 py-3"
        onClose={() => changeOpen(false)}
      >
        <div className="space-y-4">
          {visibleWave6bEntries.length > 0 ? (
            <section
              data-testid="gameplay-group-wave6b"
              aria-labelledby="gameplay-group-title-wave6b"
            >
              <div className="mb-2 flex items-baseline gap-2 px-1">
                <h3
                  id="gameplay-group-title-wave6b"
                  className="font-display text-[14px] font-semibold tracking-wider text-gold-200"
                >
                  天界
                </h3>
                <span className="text-[12px] text-mist-400">无限幻境 · 天界试炼</span>
              </div>
              <div className={`grid ${layout.gridColsClass} gap-3`}>
                {visibleWave6bEntries.map((entry) => (
                  <button
                    key={entry.modal}
                    type="button"
                    title={`${entry.title}：${entry.description}`}
                    aria-label={`${entry.title}，${entry.description}`}
                    data-testid={`more-entry-${entry.modal}`}
                    onClick={() => handleWave6bClick(entry.modal)}
                    className={`group relative flex min-h-[96px] min-w-[64px] flex-col items-center justify-start gap-1.5 rounded-2xl p-1.5 text-center transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 active:scale-[0.96] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100 ${FOCUS_RING}`}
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
          ) : null}

          {visibleCoreGroups.map((group) => (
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

              <div className={`grid ${layout.gridColsClass} gap-3`}>
                {group.entries.map((entry) => {
                  const badgeCount = entry.modal === 'social' ? claimableCount : 0;
                  const isUnseen = unseenFeatures.includes(entry.modal);
                  return (
                    <button
                      key={entry.modal}
                      type="button"
                      title={`${entry.title}：${entry.description}`}
                      aria-label={`${entry.title}，${entry.description}`}
                      data-testid={`more-entry-${entry.modal}`}
                      data-guide-target={`more-entry-${entry.modal}`}
                      onClick={() => {
                        markFeatureSeen(entry.modal);
                        handleEntryClick(entry.modal);
                      }}
                      className={`group relative flex min-h-[96px] min-w-[64px] flex-col items-center justify-start gap-1.5 rounded-2xl p-1.5 text-center transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 active:scale-[0.96] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100 ${FOCUS_RING}`}
                    >
                      {isUnseen ? (
                        <span
                          data-testid={`more-entry-new-${entry.modal}`}
                          className="pointer-events-none absolute right-1 top-1 z-10 rounded-full bg-cinnabar-500 px-1.5 py-0.5 text-[11px] font-bold leading-none tracking-wider text-white ring-1 ring-ink-950"
                        >
                          NEW
                        </span>
                      ) : null}
                      <GameplayIcon
                        asset={entry.iconAsset ? resolvePublicAssetUrl(entry.iconAsset) : undefined}
                        fallbackIcon={entry.fallbackIcon}
                        label={entry.title}
                        size={72}
                        badgeCount={badgeCount}
                        tone={entry.tone}
                        className="group-hover:ring-gold-200/70"
                      />
                      <span
                        className={`block w-full truncate font-display text-[14px] font-semibold leading-tight text-mist-100 ${HUD_LABEL_SHADOW}`}
                      >
                        {entry.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}

          <Wave7aDockButtons />

          {unlockedWp14aEntries.length > 0 ? (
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
              <div className={`grid ${layout.gridColsClass} gap-3`}>
                {unlockedWp14aEntries.map((entry) => {
                  const isUnseen = unseenFeatures.includes(entry.modal);
                  return (
                    <button
                      key={entry.modal}
                      type="button"
                      title={`${entry.title}：${entry.description}`}
                      aria-label={`${entry.title}，${entry.description}`}
                      data-testid={`more-entry-${entry.modal}`}
                      data-guide-target={`more-entry-${entry.modal}`}
                      onClick={() => handleWp14aClick(entry.modal)}
                      className={`group relative flex min-h-[96px] min-w-[64px] flex-col items-center justify-start gap-1.5 rounded-2xl p-1.5 text-center transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 active:scale-[0.96] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100 ${FOCUS_RING}`}
                    >
                      {isUnseen ? (
                        <span
                          data-testid={`more-entry-new-${entry.modal}`}
                          className="pointer-events-none absolute right-1 top-1 z-10 rounded-full bg-cinnabar-500 px-1.5 py-0.5 text-[11px] font-bold leading-none tracking-wider text-white ring-1 ring-ink-950"
                        >
                          NEW
                        </span>
                      ) : null}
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
                  );
                })}
              </div>
            </section>
          ) : null}

          {upcomingPreviews.length > 0 ? (
            <section
              data-testid="gameplay-upcoming-preview"
              aria-labelledby="gameplay-upcoming-title"
              className="rounded-xl border border-gold-300/20 bg-ink-900/55 px-3 py-2.5"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3
                  id="gameplay-upcoming-title"
                  className="inline-flex items-center gap-1.5 font-display text-[13px] font-semibold tracking-wider text-mist-300"
                >
                  <Lock size={13} aria-hidden="true" className="text-gold-300/80" />
                  <span>即将开启</span>
                </h3>
                <span className="text-[11px] text-mist-400">随主公升级逐步开放</span>
              </div>
              <div className="space-y-1.5">
                {upcomingPreviews.map((entry) => (
                  <button
                    key={entry.modal}
                    type="button"
                    disabled
                    aria-disabled="true"
                    data-testid={`preview-entry-${entry.modal}`}
                    title={`${entry.title}（需主公 Lv.${entry.unlockLevel} 解锁）`}
                    aria-label={`${entry.title}，需主公 Lv.${entry.unlockLevel} 解锁`}
                    className="flex w-full cursor-not-allowed items-center justify-between gap-2 rounded-lg border border-white/8 bg-ink-950/50 px-2.5 py-2 text-left opacity-80"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-display text-[13px] font-semibold text-mist-200">
                        {entry.title}
                      </div>
                      <div className="truncate text-[11px] text-mist-400">{entry.description}</div>
                    </div>
                    <span className="shrink-0 rounded-full border border-gold-300/30 bg-gold-500/12 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-gold-200">
                      Lv.{entry.unlockLevel} 解锁
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
          <div className="border-t border-white/10 px-1 pt-3">
            <FormationCoreDockButton playerLevel={playerLevel} />
          <TrialDockButton playerLevel={playerLevel} />
          </div>
          <Wave7dDockButtons />
        </div>
          <Wave7HubDockButtons />
      </FloatingDrawer>
    </div>
  );
}
