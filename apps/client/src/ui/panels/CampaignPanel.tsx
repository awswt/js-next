import { useCallback, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ShieldAlert, Sparkles, Swords, Users, Zap } from 'lucide-react';
import type { ScenarioEntry } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { formatNumber } from '../../lib/format';
import { p7ScenariosApi } from '../../net/p7-scenarios-api';
import { ModalCloseButton } from '../components/ModalChrome';
import { FOCUS_RING } from '../lib/styles';
import { FormationPanel } from './FormationPanel';
import { StageDetailPane } from './campaign/StageDetailPane';
import { StageSidebar } from './campaign/StageSidebar';
import { useCampaignPanel } from './campaign/useCampaignPanel';
import { ScenarioOverlay } from './p7/ScenarioOverlay';

export function CampaignPanel() {
  const closeModal = useUiStore((state) => state.closeModal);
  const playerName = usePlayerStore((state) => state.snapshot?.player.name ?? '云策');
  const [showFormation, setShowFormation] = useState(false);
  const [pendingScenario, setPendingScenario] = useState<{
    stageId: string;
    scenarios: ScenarioEntry[];
  } | null>(null);

  const {
    catalog,
    catalogStatus,
    catalogError,
    loadCatalog,
    chapters,
    currentChapter,
    chapterStages,
    visibleChapters,
    activeSaga,
    selectedStage,
    selectStage,
    progressByStage,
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

  return (
    <div
      data-testid="campaign-panel"
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#0b1326] text-mist-100 select-none hud-safe"
      style={{
        backgroundImage:
          'radial-gradient(ellipse 70% 50% at 18% 0%, rgba(244,211,130,0.14) 0%, transparent 62%), linear-gradient(180deg, #101a33 0%, #091020 100%)',
      }}
    >
      <AnimatePresence mode="wait">
        {showFormation ? (
          <FormationPanel key="formation" onClose={() => setShowFormation(false)} />
        ) : (
          <motion.div
            key="campaign"
            className="flex h-full min-h-0 w-full flex-col"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
          >
            {/* 紧凑顶栏（高 40px，全横屏单行） */}
            <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-gold-300/20 bg-ink-950/60 px-3 sm:h-12 sm:px-5">
              <div className="flex min-w-0 items-center gap-2">
                <Swords size={16} strokeWidth={2} className="shrink-0 text-gold-300" aria-hidden="true" />
                <h1 className="gold-text truncate font-display text-sm font-bold tracking-[0.12em] sm:text-lg">
                  征战天下
                </h1>
              </div>

              <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                <span
                  data-testid="campaign-stamina"
                  className="tabular inline-flex h-7 items-center gap-1 rounded-md border border-gold-300/25 bg-ink-950/70 px-2 text-[11px] text-mist-100"
                >
                  <Zap size={12} className="text-gold-300" aria-hidden="true" />
                  <span>
                    <b className="font-bold text-gold-200">{stamina}</b>
                    <span className="text-mist-400">/{maxStamina}</span>
                  </span>
                </span>
                <span className="tabular hidden h-7 items-center gap-1 rounded-md border border-jade-300/25 bg-ink-950/70 px-2 text-[11px] text-mist-100 sm:inline-flex">
                  <Sparkles size={12} className="text-jade-300" aria-hidden="true" />
                  <span className="font-bold text-jade-300">{formatNumber(combatPower)}</span>
                </span>
                <button
                  type="button"
                  data-testid="open-formation-btn"
                  onClick={() => setShowFormation(true)}
                  className={`jade-button inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-bold sm:h-8 sm:px-3 sm:text-xs ${FOCUS_RING}`}
                >
                  <Users size={13} aria-hidden="true" />
                  布阵
                </button>
                <ModalCloseButton onClick={() => closeModal()} label="关闭征战面板" />
              </div>
            </header>

            {/* 主体双栏：手机横屏严格 39% / 61%，杜绝挤压与截断 */}
            {catalogStatus === 'loading' && !catalog ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-mist-300">
                <Sparkles size={22} className="animate-spin text-gold-300" aria-hidden="true" />
                <p className="text-xs tracking-wider">正在展开征战舆图…</p>
              </div>
            ) : catalogStatus === 'error' && !catalog ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 text-center">
                <ShieldAlert size={24} className="text-cinnabar-400" aria-hidden="true" />
                <p className="text-xs text-mist-100">{catalogError ?? '征战舆图加载失败'}</p>
                <button
                  type="button"
                  onClick={() => void loadCatalog(true)}
                  className={`gold-cta h-8 rounded-lg px-4 text-xs font-bold ${FOCUS_RING}`}
                >
                  重新加载
                </button>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-row gap-2 overflow-hidden p-2 sm:gap-3 sm:p-3.5">
                <StageSidebar
                  chapters={chapters}
                  visibleChapters={visibleChapters}
                  currentChapter={currentChapter}
                  chapterStages={chapterStages}
                  activeSagaKey={activeSaga.key}
                  selectedStageId={selectedStage?.stageId}
                  progressByStage={progressByStage}
                  isCleared={isCleared}
                  isLocked={isLocked}
                  onChapterTab={handleChapterTab}
                  onJumpLatest={handleJumpLatest}
                  onSelectStage={selectStage}
                />
                <StageDetailPane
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
                  onReplay={(stageId) => void watchReplay(stageId)}
                  onSweep={(stageId) => void sweep(stageId, 1)}
                  onChallenge={(stageId) => void handleChallengeWithScenario(stageId)}
                />
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {pendingScenario && (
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
      )}
    </div>
  );
}
