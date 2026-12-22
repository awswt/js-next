import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Gift,
  Grid3X3,
  List,
  LocateFixed,
  ShieldAlert,
  Sparkles,
  Star,
  Swords,
  X,
  Zap,
} from 'lucide-react';
import type { ScenarioEntry } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { formatNumber } from '../../lib/format';
import { getChapterMapUrl } from '../../lib/p7-assets';
import { p7ScenariosApi } from '../../net/p7-scenarios-api';
import { FloatingDrawer, SealButton } from '../kit';
import { FOCUS_RING } from '../lib/styles';
import { CampaignMapStage } from './campaign/CampaignMapStage';
import { CampaignStarAwardsModal } from './campaign/CampaignStarAwardsModal';
import { SAGA_RANGES } from './campaign/campaign-constants';
import { StageBriefingDrawer } from './campaign/StageBriefingDrawer';
import { useCampaignPanel } from './campaign/useCampaignPanel';
import { FormationPanel } from './FormationPanel';
import { ScenarioOverlay } from './p7/ScenarioOverlay';

const NAV_BUTTON =
  `inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full text-mist-100 hover:bg-white/10 hover:text-gold-100 disabled:cursor-not-allowed disabled:opacity-30 ${FOCUS_RING}`;

export function CampaignPanel({
  initialMode = 'map',
}: {
  initialMode?: 'map' | 'formation';
} = {}) {
  const closeModal = useUiStore((state) => state.closeModal);
  const playerName = usePlayerStore((state) => state.snapshot?.player.name ?? '云策');
  const [showFormation, setShowFormation] = useState(initialMode === 'formation');
  const [briefingOpen, setBriefingOpen] = useState(false);
  const autoOpenedRef = useRef(false);
  const [chapterChooserOpen, setChapterChooserOpen] = useState(false);
  const [starAwardsOpen, setStarAwardsOpen] = useState(false);
  const [pendingScenario, setPendingScenario] = useState<{
    stageId: string;
    scenarios: ScenarioEntry[];
  } | null>(null);

  const {
    catalogStatus,
    catalogError,
    loadCatalog,
    chapters,
    currentChapter,
    chapterStages,
    chapterStars,
    totalStars,
    chapterExtras,
    starAwards,
    starAwardsLoading,
    refreshStarAwards,
    claimingStarAwardId,
    claimAllStarAwardsBusy,
    claimingChestId,
    claimingBountyId,
    claimStarAward,
    claimAllStarAwards,
    claimChest,
    claimBounty,
    getStars,
    selectedStage,
    selectStage,
    isCleared,
    isLocked,
    stamina,
    maxStamina,
    combatPower,
    stageLocked,
    stageCleared,
    staminaEnough,
    challenging,
    sweeping,
    anyPending,
    selectedStars,
    selectedReplayId,
    handleJumpLatest,
    handleChapterTab,
    challenge,
    sweep,
    watchReplay,
  } = useCampaignPanel();

  const handleChallengeWithScenario = useCallback(
    async (stageId: string) => {
      try {
        const res = await p7ScenariosApi.getStage(stageId, {
          trigger: 'PRE_BATTLE',
          includeFailure: false,
        });
        const viewedSet = new Set(res.viewedScenarioIds);
        const unread = res.preBattle.filter((item) => !viewedSet.has(item.id));
        if (unread.length > 0) {
          setPendingScenario({ stageId, scenarios: unread });
          return;
        }
      } catch {
        // 剧情查询失败时静默降级直进战斗，绝不阻断推图主链路
      }
      await challenge(stageId);
    },
    [challenge],
  );

  const openFormation = () => {
    setBriefingOpen(false);
    setChapterChooserOpen(false);
    setShowFormation(true);
  };

  // 进图默认自动定位并展开最新关战前简报，让主城 -> 征战 -> 出征 2 步直达
  useEffect(() => {
    if (initialMode !== 'map' || showFormation || autoOpenedRef.current) return;
    if (selectedStage) {
      autoOpenedRef.current = true;
      setBriefingOpen(true);
    }
  }, [initialMode, selectedStage, showFormation]);

  const selectStageAndBrief = (stageId: string) => {
    selectStage(stageId);
    setBriefingOpen(true);
  };

  const changeChapter = (chapter: number) => {
    handleChapterTab(chapter);
    setChapterChooserOpen(false);
    setBriefingOpen(false);
  };

  const currentChapterIndex = chapters.findIndex(
    (chapter) => chapter.chapter === currentChapter?.chapter,
  );
  const previousChapter =
    currentChapterIndex > 0 ? chapters[currentChapterIndex - 1] : undefined;
  const nextChapter =
    currentChapterIndex >= 0 ? chapters[currentChapterIndex + 1] : undefined;
  const currentStageId =
    chapterStages.find((stage) => !isCleared(stage.stageId) && !isLocked(stage))?.stageId ??
    chapterStages[chapterStages.length - 1]?.stageId;
  const extrasForChapter =
    chapterExtras?.chapter === currentChapter?.chapter ? chapterExtras : null;
  const selectedStageExtras = extrasForChapter?.stageExtras.find(
    (item) => item.stageId === selectedStage?.stageId,
  );

  return (
    <div
      data-testid="campaign-panel"
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#0b1326] text-mist-100 select-none hud-safe"
    >
      {showFormation ? (
        <FormationPanel
          onClose={() => {
            setShowFormation(false);
          }}
        />
      ) : (
        <>
          <img
            src={getChapterMapUrl(currentChapter?.chapter)}
            alt={currentChapter ? `第${currentChapter.chapter}章地图` : '征战章节地图'}
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_62%_at_50%_46%,rgba(8,16,32,0.04)_0%,rgba(8,16,32,0.26)_72%,rgba(5,11,24,0.58)_100%)]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-ink-950/58 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-ink-950/65 to-transparent"
          />

          <header className="pointer-events-none relative z-30 flex shrink-0 items-center gap-2 px-2 pt-2 sm:px-4">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Swords size={20} className="shrink-0 text-gold-200" aria-hidden="true" />
              <div className="min-w-0">
                <h1 className="gold-text truncate font-display text-[20px] font-semibold leading-tight tracking-wide">
                  征战天下
                </h1>
                <p className="truncate text-[12px] leading-4 text-mist-300">
                  {currentChapter
                    ? `第${currentChapter.chapter}章 · ${currentChapter.chapterName}`
                    : '云海舆图'}
                </p>
              </div>
            </div>

            <span
              data-testid="campaign-stamina"
              className="tabular hidden min-h-[36px] items-center gap-1.5 rounded-full bg-ink-950/42 px-3 text-[12px] text-mist-100 backdrop-blur-md sm:inline-flex"
            >
              <Zap size={14} className="text-gold-300" aria-hidden="true" />
              <b className="font-semibold text-gold-200">{stamina}</b>
              <span className="text-mist-300">/{maxStamina}</span>
            </span>
            <span
              data-testid="campaign-chapter-stars"
              className="tabular inline-flex min-h-[36px] items-center gap-1 rounded-full bg-ink-950/42 px-2.5 text-[12px] text-mist-100 backdrop-blur-md"
            >
              <Star size={13} className="fill-gold-300 text-gold-300" aria-hidden="true" />
              <b className="font-semibold text-gold-200">
                {chapterStars.earned}/{chapterStars.max}
              </b>
              <span className="text-mist-300">★</span>
            </span>
            <button
              type="button"
              data-testid="open-star-awards-btn"
              onClick={() => setStarAwardsOpen(true)}
              aria-label={`打开累计星级奖励，当前总星数 ${starAwards?.totalStars ?? totalStars}`}
              title="累计星级奖励"
              className={`pointer-events-auto relative inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-ink-950/42 px-2.5 text-[12px] font-semibold text-gold-100 backdrop-blur-md hover:bg-ink-900/60 ${FOCUS_RING}`}
            >
              <Gift size={14} className="text-gold-300" aria-hidden="true" />
              <span className="tabular">{starAwards?.totalStars ?? totalStars}★</span>
              {(starAwards?.claimableCount ?? 0) > 0 ? (
                <span
                  data-testid="star-awards-red-dot"
                  aria-label={`${starAwards?.claimableCount ?? 0} 档奖励可领取`}
                  className="absolute -right-0.5 -top-0.5 h-3 w-3 rounded-full border border-ink-950 bg-cinnabar-400 shadow-[0_0_8px_rgba(214,85,65,0.9)]"
                />
              ) : null}
            </button>
            <span className="tabular hidden min-h-[36px] items-center gap-1.5 rounded-full bg-ink-950/42 px-3 text-[12px] text-mist-100 backdrop-blur-md md:inline-flex">
              <Sparkles size={14} className="text-jade-300" aria-hidden="true" />
              <b className="font-semibold text-jade-300">{formatNumber(combatPower)}</b>
            </span>
            <SealButton
              variant="secondary"
              data-testid="open-formation-btn"
              onClick={openFormation}
              className="pointer-events-auto min-w-[84px] px-3"
            >
              <Grid3X3 size={16} aria-hidden="true" />
              布阵
            </SealButton>
            <button
              type="button"
              onClick={() => closeModal()}
              aria-label="关闭征战面板"
              title="关闭征战面板"
              className={`pointer-events-auto inline-flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full bg-ink-950/36 text-mist-100 backdrop-blur-md hover:bg-ink-900/60 hover:text-gold-100 ${FOCUS_RING}`}
            >
              <X size={20} aria-hidden="true" />
            </button>
          </header>

          {catalogStatus === 'loading' && chapterStages.length === 0 ? (
            <div className="relative z-20 flex flex-1 flex-col items-center justify-center gap-3 text-mist-200">
              <Sparkles size={26} className="animate-spin text-gold-200" aria-hidden="true" />
              <p className="text-[14px]">正在展开征战舆图…</p>
            </div>
          ) : catalogStatus === 'error' && chapterStages.length === 0 ? (
            <div className="relative z-20 flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
              <ShieldAlert size={28} className="text-cinnabar-400" aria-hidden="true" />
              <p className="text-[14px] text-mist-100">{catalogError ?? '征战舆图加载失败'}</p>
              <SealButton variant="secondary" onClick={() => void loadCatalog(true)}>
                重新展开舆图
              </SealButton>
            </div>
          ) : (
            <>
              <div className="relative z-20 min-h-0 flex-1">
                <CampaignMapStage
                  stages={chapterStages}
                  selectedStageId={selectedStage?.stageId}
                  currentStageId={currentStageId}
                  isCleared={isCleared}
                  isLocked={isLocked}
                  getStars={getStars}
                  chests={extrasForChapter?.chests ?? []}
                  claimingChestId={claimingChestId}
                  onClaimChest={(chestId) => {
                    void claimChest(chestId);
                  }}
                  onSelect={selectStageAndBrief}
                />
              </div>

              {currentChapter ? (
                <div className="pointer-events-none relative z-30 flex shrink-0 justify-center pb-3">
                  <div className="pointer-events-auto inline-flex items-center gap-1 rounded-full bg-ink-950/58 p-1 text-mist-100 shadow-[0_12px_32px_rgba(4,10,22,0.32)] backdrop-blur-lg">
                    <button
                      type="button"
                      onClick={() => previousChapter && changeChapter(previousChapter.chapter)}
                      disabled={!previousChapter}
                      aria-label="上一章"
                      className={NAV_BUTTON}
                    >
                      <ChevronLeft size={19} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setBriefingOpen(false);
                        setChapterChooserOpen(true);
                      }}
                      aria-label={`选择章节，当前第${currentChapter.chapter}章${currentChapter.chapterName}`}
                      className={`inline-flex min-h-[44px] min-w-[156px] items-center justify-center gap-2 rounded-full px-3 text-center hover:bg-white/8 ${FOCUS_RING}`}
                    >
                      <span className="font-display text-[14px] font-semibold text-gold-100">
                        第{currentChapter.chapter}章
                      </span>
                      <span className="max-w-[96px] truncate text-[12px] text-mist-200">
                        {currentChapter.chapterName}
                      </span>
                      <List size={15} className="text-gold-200/80" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleJumpLatest();
                        setBriefingOpen(true);
                      }}
                      aria-label="跳转到当前进度关卡"
                      title="跳转到当前进度"
                      className={NAV_BUTTON}
                    >
                      <LocateFixed size={18} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => nextChapter && changeChapter(nextChapter.chapter)}
                      disabled={!nextChapter}
                      aria-label="下一章"
                      className={NAV_BUTTON}
                    >
                      <ChevronRight size={19} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          )}

          <StageBriefingDrawer
            open={briefingOpen && selectedStage !== undefined}
            stage={selectedStage}
            combatPower={combatPower}
            stageLocked={stageLocked}
            stageCleared={stageCleared}
            staminaEnough={staminaEnough}
            challenging={challenging}
            sweeping={sweeping}
            anyPending={anyPending}
            selectedStars={selectedStars}
            selectedReplayId={selectedReplayId}
            bounties={extrasForChapter?.bounties ?? []}
            conditions={selectedStageExtras?.conditions ?? []}
            claimingBountyId={claimingBountyId}
            onClose={() => setBriefingOpen(false)}
            onFormation={openFormation}
            onReplay={(stageId) => {
              setBriefingOpen(false);
              void watchReplay(stageId);
            }}
            onSweep={(stageId) => void sweep(stageId, 1)}
            onChallenge={(stageId) => {
              setBriefingOpen(false);
              void handleChallengeWithScenario(stageId);
            }}
            onClaimBounty={(bountyId) => {
              void claimBounty(bountyId);
            }}
          />

          <FloatingDrawer
            open={chapterChooserOpen}
            side="left"
            title="章节选择"
            width={340}
            onClose={() => setChapterChooserOpen(false)}
          >
            <div className="space-y-5">
              {SAGA_RANGES.map((saga) => {
                const sagaChapters = chapters.filter(
                  (chapter) => chapter.chapter >= saga.min && chapter.chapter <= saga.max,
                );
                if (sagaChapters.length === 0) return null;
                return (
                  <section key={saga.key} aria-labelledby={`chapter-saga-${saga.key}`}>
                    <h3
                      id={`chapter-saga-${saga.key}`}
                      className="mb-2 font-display text-[14px] font-semibold tracking-wide text-gold-100"
                    >
                      {saga.label}
                    </h3>
                    <div className="grid grid-cols-2 gap-1.5">
                      {sagaChapters.map((chapter) => {
                        const clearedCount = chapter.stages.filter((stage) =>
                          isCleared(stage.stageId),
                        ).length;
                        const active = chapter.chapter === currentChapter?.chapter;
                        return (
                          <button
                            key={chapter.chapter}
                            type="button"
                            data-testid={`chapter-tab-${chapter.chapter}`}
                            aria-current={active ? 'page' : undefined}
                            onClick={() => changeChapter(chapter.chapter)}
                            className={`min-h-[48px] rounded-xl px-2 py-1.5 text-left transition-[background-color,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                              active
                                ? 'bg-gold-300/18 text-gold-100'
                                : 'text-mist-200 hover:bg-white/[0.06]'
                            } ${FOCUS_RING}`}
                          >
                            <span className="block truncate text-[12px] font-semibold">
                              第{chapter.chapter}章
                            </span>
                            <span className="mt-0.5 flex items-center justify-between gap-2 text-[12px]">
                              <span className="truncate text-mist-300">
                                {chapter.chapterName}
                              </span>
                              <span className="shrink-0 tabular-nums text-gold-200/80">
                                {clearedCount}/{chapter.stages.length}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </FloatingDrawer>
        </>
      )}

      {pendingScenario ? (
        <ScenarioOverlay
          scenarios={pendingScenario.scenarios}
          playerName={playerName}
          onScenarioFinished={(scenario, { skipped }) => {
            void p7ScenariosApi.markRead(scenario.id, skipped);
          }}
          onComplete={({ skipped, completedIds }) => {
            for (const scenarioId of completedIds) {
              void p7ScenariosApi.markRead(scenarioId, skipped);
            }
            const nextStageId = pendingScenario.stageId;
            setPendingScenario(null);
            void challenge(nextStageId);
          }}
        />
      ) : null}

      <CampaignStarAwardsModal
        open={starAwardsOpen}
        data={starAwards}
        loading={starAwardsLoading}
        claimingAwardId={claimingStarAwardId}
        claimAllBusy={claimAllStarAwardsBusy}
        onClose={() => setStarAwardsOpen(false)}
        onClaim={(awardId) => {
          void claimStarAward(awardId);
        }}
        onClaimAll={() => {
          void claimAllStarAwards();
        }}
        onRetry={() => {
          void refreshStarAwards();
        }}
      />
    </div>
  );
}
