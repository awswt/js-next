import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CampaignStage } from '@js/shared';
import { useCampaignStore } from '../../../stores/campaign-store';
import { usePlayerStore } from '../../../stores/player-store';
import { SAGA_RANGES } from './campaign-constants';

export function useCampaignPanel() {
  const catalog = useCampaignStore((state) => state.catalog);
  const catalogStatus = useCampaignStore((state) => state.catalogStatus);
  const catalogError = useCampaignStore((state) => state.catalogError);
  const selectedStageId = useCampaignStore((state) => state.selectedStageId);
  const pendingStageId = useCampaignStore((state) => state.pendingStageId);
  const sweepingStageId = useCampaignStore((state) => state.sweepingStageId);
  const loadCatalog = useCampaignStore((state) => state.loadCatalog);
  const selectStage = useCampaignStore((state) => state.selectStage);
  const challenge = useCampaignStore((state) => state.challenge);
  const sweep = useCampaignStore((state) => state.sweep);
  const replayByStage = useCampaignStore((state) => state.replayByStage);
  const watchReplay = useCampaignStore((state) => state.watchReplay);

  const snapshot = usePlayerStore((state) => state.snapshot);
  const [activeChapter, setActiveChapter] = useState<number | null>(null);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const stages = catalog?.stages ?? [];
  const selectedStage = useMemo(
    () => stages.find((stage) => stage.stageId === selectedStageId) ?? stages[0],
    [stages, selectedStageId],
  );

  useEffect(() => {
    if (selectedStage) setActiveChapter(selectedStage.chapter);
  }, [selectedStage]);

  const progressByStage = useMemo(
    () => new Map((snapshot?.campaign ?? []).map((item) => [item.stageId, item])),
    [snapshot],
  );

  const isCleared = useCallback(
    (stageId: string): boolean => {
      const progress = progressByStage.get(stageId);
      return progress !== undefined && progress.clearedAt !== null;
    },
    [progressByStage],
  );

  const isLocked = useCallback(
    (stage: CampaignStage): boolean => stage.unlockAfter !== null && !isCleared(stage.unlockAfter),
    [isCleared],
  );

  const player = snapshot?.player;
  const stamina = player?.stamina ?? 0;
  const maxStamina = player?.maxStamina ?? 0;
  const combatPower = player?.combatPower ?? 0;

  const chapters = catalog?.chapters ?? [];
  const currentChapter = chapters.find((chapter) => chapter.chapter === activeChapter) ?? chapters[0];
  const chapterStages = currentChapter?.stages ?? [];

  const activeSaga =
    SAGA_RANGES.find(
      (s) => (currentChapter?.chapter ?? 1) >= s.min && (currentChapter?.chapter ?? 1) <= s.max,
    ) ?? SAGA_RANGES[0];

  const visibleChapters = useMemo(() => {
    if (chapters.length <= 12) return chapters;
    return chapters.filter((ch) => ch.chapter >= activeSaga.min && ch.chapter <= activeSaga.max);
  }, [chapters, activeSaga]);

  const handleJumpLatest = () => {
    const nextUnlocked =
      stages.find((st) => !isCleared(st.stageId) && !isLocked(st)) ?? stages[stages.length - 1];
    if (nextUnlocked) {
      setActiveChapter(nextUnlocked.chapter);
      selectStage(nextUnlocked.stageId);
    }
  };

  const handleChapterTab = (chapter: number) => {
    setActiveChapter(chapter);
    const target = chapters.find((item) => item.chapter === chapter);
    const firstStage = target?.stages[0];
    if (firstStage) selectStage(firstStage.stageId);
  };

  const stageLocked = selectedStage ? isLocked(selectedStage) : false;
  const stageCleared = selectedStage ? isCleared(selectedStage.stageId) : false;
  const staminaEnough = selectedStage ? stamina >= selectedStage.staminaCost : false;
  const challenging = selectedStage !== undefined && pendingStageId === selectedStage.stageId;
  const sweeping = selectedStage !== undefined && sweepingStageId === selectedStage.stageId;
  const anyPending = pendingStageId !== null || sweepingStageId !== null;
  const selectedProgress = selectedStage ? progressByStage.get(selectedStage.stageId) : undefined;
  const selectedStars = selectedProgress?.stars ?? 0;
  const selectedReplayId = selectedStage ? replayByStage[selectedStage.stageId] : undefined;

  return {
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
  };
}
