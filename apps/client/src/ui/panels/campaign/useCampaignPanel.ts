import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CampaignChapterExtrasResponse,
  CampaignStage,
  CampaignStarAwardsResponse,
} from '@js/shared';
import { campaignApi } from '../../../net/http';
import { useCampaignStore } from '../../../stores/campaign-store';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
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
  const hasAutoJumpedRef = useRef(false);
  const [chapterExtras, setChapterExtras] = useState<CampaignChapterExtrasResponse | null>(null);
  const [chapterExtrasLoading, setChapterExtrasLoading] = useState(false);
  const [starAwards, setStarAwards] = useState<CampaignStarAwardsResponse | null>(null);
  const [starAwardsLoading, setStarAwardsLoading] = useState(false);
  const [claimingStarAwardId, setClaimingStarAwardId] = useState<string | null>(null);
  const [claimAllStarAwardsBusy, setClaimAllStarAwardsBusy] = useState(false);
  const [claimingChestId, setClaimingChestId] = useState<string | null>(null);
  const [claimingBountyId, setClaimingBountyId] = useState<string | null>(null);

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

  const getStars = useCallback(
    (stageId: string): number => progressByStage.get(stageId)?.stars ?? 0,
    [progressByStage],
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
  const chapterStars = useMemo(() => {
    const earned = chapterStages.reduce((sum, stage) => sum + (progressByStage.get(stage.stageId)?.stars ?? 0), 0);
    return { earned, max: chapterStages.length * 3 };
  }, [chapterStages, progressByStage]);
  const totalStars = useMemo(
    () => (snapshot?.campaign ?? []).reduce((sum, item) => sum + Math.max(0, Math.min(3, item.stars)), 0),
    [snapshot],
  );

  const activeSaga =
    SAGA_RANGES.find(
      (s) => (currentChapter?.chapter ?? 1) >= s.min && (currentChapter?.chapter ?? 1) <= s.max,
    ) ?? SAGA_RANGES[0];

  const visibleChapters = useMemo(() => {
    if (chapters.length <= 12) return chapters;
    return chapters.filter((ch) => ch.chapter >= activeSaga.min && ch.chapter <= activeSaga.max);
  }, [chapters, activeSaga]);

  const handleJumpLatest = useCallback(() => {
    const nextUnlocked =
      stages.find((st) => !isCleared(st.stageId) && !isLocked(st)) ?? stages[stages.length - 1];
    if (nextUnlocked) {
      setActiveChapter(nextUnlocked.chapter);
      selectStage(nextUnlocked.stageId);
    }
  }, [stages, isCleared, isLocked, selectStage]);

  // 每次打开征战面板、关卡目录与玩家进度就绪后，自动定位到最新可挑战关卡（不再从第一章手动翻找）
  useEffect(() => {
    if (hasAutoJumpedRef.current) return;
    if (stages.length === 0 || !snapshot) return;
    hasAutoJumpedRef.current = true;
    handleJumpLatest();
  }, [stages.length, snapshot, handleJumpLatest]);

  const handleChapterTab = (chapter: number) => {
    setActiveChapter(chapter);
    const target = chapters.find((item) => item.chapter === chapter);
    const firstStage = target?.stages[0];
    if (firstStage) selectStage(firstStage.stageId);
  };

  const refreshStarAwards = useCallback(async () => {
    setStarAwardsLoading(true);
    try {
      const data = await campaignApi.getStarAwards(true);
      setStarAwards(data);
      return true;
    } catch {
      return false;
    } finally {
      setStarAwardsLoading(false);
    }
  }, []);

  const refreshChapterExtras = useCallback(async (chapter: number) => {
    setChapterExtrasLoading(true);
    try {
      const data = await campaignApi.getChapterExtras(chapter, true);
      setChapterExtras(data);
      return true;
    } catch {
      return false;
    } finally {
      setChapterExtrasLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!snapshot) {
      setStarAwards(null);
      return;
    }
    void refreshStarAwards();
  }, [snapshot?.player.id, snapshot?.campaign, refreshStarAwards]);

  useEffect(() => {
    const chapter = currentChapter?.chapter;
    if (!snapshot || chapter === undefined) {
      setChapterExtras(null);
      return;
    }
    void refreshChapterExtras(chapter);
  }, [snapshot?.player.id, snapshot?.campaign, currentChapter?.chapter, refreshChapterExtras]);

  const claimStarAward = useCallback(
    async (awardId: string): Promise<boolean> => {
      if (claimingStarAwardId !== null) return false;
      setClaimingStarAwardId(awardId);
      try {
        const result = await campaignApi.claimStarAward(awardId);
        usePlayerStore.getState().applySnapshot(result.playerState);
        setStarAwards(result.starAwards);
        useUiStore.getState().pushToast({
          tone: 'reward',
          title: '累计星级奖励已领取',
          message: `本次发放 ${result.awarded.length} 档奖励`,
        });
        return true;
      } catch {
        return false;
      } finally {
        setClaimingStarAwardId(null);
      }
    },
    [claimingStarAwardId],
  );

  const claimAllStarAwards = useCallback(async (): Promise<boolean> => {
    if (claimAllStarAwardsBusy) return false;
    setClaimAllStarAwardsBusy(true);
    try {
      const result = await campaignApi.claimAllStarAwards();
      usePlayerStore.getState().applySnapshot(result.playerState);
      setStarAwards(result.starAwards);
      useUiStore.getState().pushToast({
        tone: result.awarded.length > 0 ? 'reward' : 'info',
        title: result.awarded.length > 0 ? '已领取全部星级奖励' : '暂无可领取档位',
        message:
          result.awarded.length > 0
            ? `本次发放 ${result.awarded.length} 档奖励`
            : '继续征战累积星数后再来领取',
      });
      return true;
    } catch {
      return false;
    } finally {
      setClaimAllStarAwardsBusy(false);
    }
  }, [claimAllStarAwardsBusy]);

  const claimChest = useCallback(
    async (chestId: string): Promise<boolean> => {
      if (claimingChestId !== null) return false;
      setClaimingChestId(chestId);
      try {
        const result = await campaignApi.claimChest(chestId);
        usePlayerStore.getState().applySnapshot(result.playerState);
        setChapterExtras(result.chapterExtras);
        useUiStore.getState().pushToast({
          tone: 'reward',
          title: '宝箱已开启',
          message: `获得 ${result.rewards.length} 项奖励`,
        });
        return true;
      } catch {
        return false;
      } finally {
        setClaimingChestId(null);
      }
    },
    [claimingChestId],
  );

  const claimBounty = useCallback(
    async (bountyId: string): Promise<boolean> => {
      if (claimingBountyId !== null) return false;
      setClaimingBountyId(bountyId);
      try {
        const result = await campaignApi.claimBounty(bountyId);
        usePlayerStore.getState().applySnapshot(result.playerState);
        setChapterExtras(result.chapterExtras);
        useUiStore.getState().pushToast({
          tone: 'reward',
          title: '首杀悬赏已领取',
          message: `获得 ${result.rewards.length} 项奖励`,
        });
        return true;
      } catch {
        return false;
      } finally {
        setClaimingBountyId(null);
      }
    },
    [claimingBountyId],
  );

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
    getStars,
    chapterStars,
    totalStars,
    chapterExtras,
    chapterExtrasLoading,
    refreshChapterExtras,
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
