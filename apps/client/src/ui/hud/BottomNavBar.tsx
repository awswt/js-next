import { useEffect, useRef } from 'react';
import {
  Backpack,
  Coins,
  Compass,
  Grid3X3,
  LoaderCircle,
  MessageCircle,
  Swords,
  UserPlus,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import {
  isGameplayUnlocked,
  type GameplayFeatureKey,
} from '@js/shared';
import { useAuthStore } from '../../stores/auth-store';
import { useOnboardingStore } from '../../stores/onboarding-store';
import { usePlayerStore } from '../../stores/player-store';
import { useSocialStore } from '../../stores/social-store';
import { useUiStore } from '../../stores/ui-store';
import { formatCompactNumber } from '../../lib/format';
import { requestCapitalCameraReset } from '../../scenes/capital/CameraRig';
import { ChatDrawer } from '../panels/ChatDrawer';
import { FOCUS_RING } from '../lib/styles';
import { GameplayIcon, type GameplayIconTone } from './GameplayIcon';
import { resolvePublicAssetUrl } from '../../net/endpoints';
import { formatWorldChatPreview } from './world-chat-preview';

export interface BottomNavBarProps {
  className?: string;
  pendingTotal?: number;
  collecting?: boolean;
  onCollect?: () => void;
  playerLevel?: number;
}

interface QuickAction {
  key: 'heroes' | 'formation' | 'equipment' | 'recruit';
  feature: GameplayFeatureKey;
  label: string;
  ariaLabel: string;
  asset: string;
  fallbackIcon: LucideIcon;
  tone: GameplayIconTone;
}

const QUICK_ACTIONS: readonly QuickAction[] = [
  {
    key: 'heroes',
    feature: 'heroes',
    label: '武将',
    ariaLabel: '打开武将殿',
    asset: '/assets/ui/gameplay/roster.webp',
    fallbackIcon: UsersRound,
    tone: 'gold',
  },
  {
    key: 'formation',
    feature: 'formation',
    label: '布阵',
    ariaLabel: '打开排兵布阵',
    asset: '/assets/ui/gameplay/formation.webp',
    fallbackIcon: Grid3X3,
    tone: 'teal',
  },
  {
    key: 'equipment',
    feature: 'equipment',
    label: '神兵',
    ariaLabel: '打开神兵行囊',
    asset: '/assets/ui/gameplay/equipment.webp',
    fallbackIcon: Backpack,
    tone: 'gold',
  },
  {
    key: 'recruit',
    feature: 'recruit',
    label: '聚贤',
    ariaLabel: '打开聚贤馆',
    asset: '/assets/ui/gameplay/recruit.webp',
    fallbackIcon: UserPlus,
    tone: 'gold',
  },
];

const TOTAL_CAMPAIGN_STAGES = 420;
const HUD_LABEL_SHADOW =
  '[text-shadow:0_2px_6px_rgba(8,14,28,0.96),0_0_5px_rgba(8,14,28,0.85)]';

export function getMainStageProgress(
  mainStageId: string | null | undefined,
  clearedCount: number,
  totalStages: number = TOTAL_CAMPAIGN_STAGES,
): number {
  if (clearedCount > 0 && Number.isFinite(totalStages) && totalStages > 0) {
    return Math.min(1, Math.max(0, clearedCount / totalStages));
  }
  const match = /^stage_(\d+)_(\d+)$/.exec(mainStageId ?? '');
  if (!match) return 0;
  const chapter = Number(match[1]);
  const stage = Number(match[2]);
  if (!Number.isFinite(chapter) || !Number.isFinite(stage) || chapter < 1 || stage < 1) return 0;
  const done = Math.max(0, (chapter - 1) * 6 + (stage - 1));
  return Math.min(1, done / Math.max(1, totalStages));
}

export function BottomNavBar({
  className = '',
  pendingTotal = 0,
  collecting = false,
  onCollect,
  playerLevel: controlledLevel,
}: BottomNavBarProps) {
  const snapshot = usePlayerStore((state) => state.snapshot);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const openModal = useUiStore((state) => state.openModal);
  const chatDrawerOpen = useUiStore((state) => state.worldChatOpen);
  const setChatDrawerOpen = useUiStore((state) => state.setWorldChatOpen);
  const messages = useSocialStore((state) => state.messages);
  const chatLoaded = useSocialStore((state) => state.loaded);
  const chatLoading = useSocialStore((state) => state.loading);
  const fetchChatHistory = useSocialStore((state) => state.fetchHistory);
  const chatFetchAttemptedRef = useRef(false);

  const playerLevel = controlledLevel ?? snapshot?.player?.level ?? 1;
  const unseenFeatures = useOnboardingStore((state) => state.unseenFeatures);
  const markFeatureSeen = useOnboardingStore((state) => state.markFeatureSeen);

  useEffect(() => {
    if (!isAuthenticated) {
      chatFetchAttemptedRef.current = false;
      return;
    }
    if (chatLoaded || chatLoading || chatFetchAttemptedRef.current) return;
    chatFetchAttemptedRef.current = true;
    void fetchChatHistory();
  }, [chatLoaded, chatLoading, fetchChatHistory, isAuthenticated]);

  const chatPreview = formatWorldChatPreview(messages);
  const clearedStageCount =
    snapshot?.campaign.filter((entry) => entry.clearedAt !== null).length ?? 0;
  const campaignProgress = getMainStageProgress(
    snapshot?.player.mainStageId,
    clearedStageCount,
    TOTAL_CAMPAIGN_STAGES,
  );
  const campaignPercent = Math.round(campaignProgress * 100);

  const handleQuickAction = (action: QuickAction) => {
    if (!isGameplayUnlocked(action.feature, playerLevel)) {
      return;
    }
    if (action.key === 'heroes') {
      openModal({ type: 'hero-stage' });
      return;
    }
    if (action.key === 'formation') {
      openModal({ type: 'campaign', initialMode: 'formation' });
      return;
    }
    if (action.key === 'equipment') {
      openModal({ type: 'equipment' });
      return;
    }
    openModal({ type: 'recruit' });
  };

  return (
    <section
      aria-label="主城底部操作区"
      data-testid="hud-bottom-controls"
      className={`pointer-events-none relative flex w-full min-w-0 shrink-0 items-end justify-between gap-1.5 sm:gap-3 ${className}`}
    >
      <div
        data-testid="hud-left-utilities"
        className="pointer-events-none flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2"
      >
        <button
          type="button"
          onClick={() => requestCapitalCameraReset()}
          aria-label="回正主城视角"
          title="回正主城视角（单指拖动旋转，双指缩放平移）"
          className={`game-glass pointer-events-auto inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-gold-200/95 transition-[border-color,background-color,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-gold-200/70 hover:bg-ink-900/65 active:opacity-75 motion-reduce:transition-none motion-reduce:active:opacity-100 ${FOCUS_RING}`}
        >
          <Compass size={18} strokeWidth={2} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setChatDrawerOpen(true)}
          aria-label={`打开世界聊天，${chatPreview}`}
          data-testid="hud-world-chat"
          className={`pointer-events-auto flex h-[44px] min-w-0 max-w-[min(170px,28vw)] items-center gap-1.5 rounded-full bg-ink-950/42 px-2.5 text-left backdrop-blur-md transition-[background-color,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-ink-950/60 active:opacity-75 sm:max-w-[min(240px,32vw)] sm:gap-2 sm:px-3 motion-reduce:transition-none motion-reduce:active:opacity-100 ${FOCUS_RING}`}
        >
          <MessageCircle size={16} className="shrink-0 text-gold-200" aria-hidden="true" />
          <span className="sr-only">世界聊天</span>
          <span
            className={`min-w-0 flex-1 truncate text-[12px] font-medium text-mist-100 ${HUD_LABEL_SHADOW}`}
          >
            {chatPreview}
          </span>
        </button>
      </div>

      <div
        data-testid="hud-center-clear"
        aria-hidden="true"
        className="min-w-2 flex-1 self-stretch"
      />

      <div
        data-testid="hud-quick-actions"
        className="pointer-events-auto flex shrink-0 items-end gap-1 sm:gap-1.5"
      >
        {QUICK_ACTIONS.filter((action) => isGameplayUnlocked(action.feature, playerLevel)).map(
          (action) => {
            const isUnseen = unseenFeatures.includes(action.feature);
            return (
              <button
                key={action.key}
                type="button"
                onClick={() => {
                  markFeatureSeen(action.feature);
                  handleQuickAction(action);
                }}
                aria-label={action.ariaLabel}
                title={action.ariaLabel}
                data-testid={`hud-quick-action-${action.key}`}
                data-guide-target={`hud-quick-action-${action.key}`}
                className={`relative flex h-[60px] w-[48px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl bg-transparent p-0 transition-[transform,opacity] duration-150 active:scale-[0.96] sm:h-[64px] sm:w-[54px] motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS_RING}`}
              >
                {isUnseen ? (
                  <span
                    data-testid={`hud-quick-new-${action.key}`}
                    className="pointer-events-none absolute right-0 top-0 z-10 rounded-full bg-cinnabar-500 px-1.5 py-0.5 text-[11px] font-bold leading-none tracking-wider text-white ring-1 ring-ink-950"
                  >
                    NEW
                  </span>
                ) : null}
                <GameplayIcon
                  asset={resolvePublicAssetUrl(action.asset)}
                  fallbackIcon={action.fallbackIcon}
                  label={action.label}
                  size={44}
                  tone={action.tone}
                  className="rounded-xl"
                />
                <span
                  className={`font-display text-[12px] font-semibold leading-none tracking-wide text-mist-100 ${HUD_LABEL_SHADOW}`}
                >
                  {action.label}
                </span>
              </button>
            );
          },
        )}

        <div className="relative ml-1">
          {pendingTotal > 0 ? (
            <button
              type="button"
              onClick={() => onCollect?.()}
              disabled={collecting}
              aria-busy={collecting || undefined}
              data-testid="hud-collect-all"
              data-guide-target="hud-collect-all"
              className={`absolute bottom-full right-[68px] mb-2 inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full bg-ink-900/72 px-3 text-[12px] font-semibold text-gold-100 shadow-[0_8px_24px_rgba(5,12,25,0.32)] backdrop-blur-lg transition-[background-color,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-ink-800/82 active:opacity-75 disabled:cursor-wait disabled:opacity-65 motion-reduce:transition-none motion-reduce:active:opacity-100 ${FOCUS_RING}`}
            >
              {collecting ? (
                <LoaderCircle
                  size={15}
                  className="animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : (
                <Coins size={15} strokeWidth={2.1} className="text-gold-200" aria-hidden="true" />
              )}
              <span>{collecting ? '征收中…' : '一键征收'}</span>
              <span className="tabular-nums text-gold-200">
                +{formatCompactNumber(pendingTotal)}
              </span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => openModal({ type: 'campaign' })}
            aria-label={`打开征战天下，当前主线进度 ${clearedStageCount}/${TOTAL_CAMPAIGN_STAGES}，${campaignPercent}%`}
            title="征战天下"
            data-testid="hud-primary-campaign"
            data-guide-target="hud-primary-campaign"
            className={`relative flex h-[64px] w-[64px] flex-col items-center justify-center rounded-full gold-cta text-[#2b1e0d] active:scale-[0.96] motion-reduce:active:scale-100 ${FOCUS_RING}`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 80 80"
              className="pointer-events-none absolute -inset-1.5 h-[76px] w-[76px] -rotate-90 overflow-visible"
            >
              <circle
                cx="40"
                cy="40"
                r="36"
                fill="none"
                stroke="rgba(252,240,207,0.2)"
                strokeWidth="2"
              />
              <circle
                cx="40"
                cy="40"
                r="36"
                pathLength="100"
                fill="none"
                stroke="#f2d58f"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={`${campaignProgress * 100} 100`}
                style={{ filter: 'drop-shadow(0 0 3px rgba(242,213,143,0.72))' }}
              />
            </svg>
            <GameplayIcon
              asset={resolvePublicAssetUrl('/assets/ui/gameplay/campaign.webp')}
              fallbackIcon={Swords}
              label="征战"
              size={34}
              tone="crimson"
              className="bg-transparent ring-0 shadow-none"
            />
            <span className="font-display text-[13px] font-bold leading-none tracking-wide">
              征战
            </span>
          </button>
        </div>
      </div>

      <ChatDrawer open={chatDrawerOpen} onClose={() => setChatDrawerOpen(false)} />
    </section>
  );
}
