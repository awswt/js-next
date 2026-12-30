import { memo, useCallback, useEffect, useMemo } from 'react';
import { create } from 'zustand';
import type { BattleReport } from '@js/shared';
import BattleStage from './BattleStage';
import { parseChapterFromStageId } from './battle-scene-catalog';
import { selectCurrentFrame, useBattleStore } from '../../stores/battle-store';
import { useCampaignStore } from '../../stores/campaign-store';
import { useSpectateStore } from '../../stores/spectate-store';
import { useUiStore } from '../../stores/ui-store';

const EMPTY_TEMPLATE_MAP: Record<string, string> = {};

interface BattleStageHostState {
  readyReport: BattleReport | null;
  markReady: (report: BattleReport | null) => void;
}

export const useBattleStageHostStore = create<BattleStageHostState>()((set) => ({
  readyReport: null,
  markReady: (readyReport) => set({ readyReport }),
}));

/** 共享舞台是否已为指定战报画出首帧（按 report 对象身份判定，新战报自动回到未就绪）。 */
export function useBattleStageSharedReady(report: BattleReport | null): boolean {
  return useBattleStageHostStore((state) => state.readyReport !== null && state.readyReport === report);
}

/**
 * 全局唯一的战斗 3D 舞台宿主（征战与观战共用同一个常驻 Canvas）：
 * - 休眠时保持挂载（paused + report=null）以复用 WebGLRenderer 与已编译着色器；
 * - 仅在此处创建 <BattleStage>，BattleOverlay / SpectateBattleOverlay 退化为纯 HUD 覆盖层，
 *   彻底消除多 Canvas 并存、换战报重建上下文与 GLB 缓存被清空的问题。
 */
export const BattleStageHost = memo(function BattleStageHost() {
  const spectateSession = useSpectateStore((state) => state.session);
  const campaignSession = useCampaignStore((state) => state.session);
  const activeScene = useUiStore((state) => state.activeScene);
  const quality = useUiStore((state) => state.quality);
  const report = useBattleStore((state) => state.report);
  const director = useBattleStore((state) => state.director);
  const frame = useBattleStore(selectCurrentFrame);
  const markReady = useBattleStageHostStore((state) => state.markReady);

  const hasSpectate = spectateSession !== null;
  const isCampaignBattle = !hasSpectate && activeScene === 'battle' && campaignSession !== null;
  const activeChannel = hasSpectate ? spectateSession : isCampaignBattle ? campaignSession : null;
  const activeReport = activeChannel && report && frame ? report : null;

  const campaignChapter = useMemo(
    () => (isCampaignBattle && campaignSession ? parseChapterFromStageId(campaignSession.stageId) : null),
    [isCampaignBattle, campaignSession],
  );
  const sceneChapter = hasSpectate ? (spectateSession.sceneChapter ?? null) : isCampaignBattle ? campaignChapter : null;

  useEffect(() => {
    return () => markReady(null);
  }, [markReady]);

  const handleReady = useCallback(() => {
    markReady(activeReport);
  }, [markReady, activeReport]);

  return (
    <div className="absolute inset-0" data-testid="battle-stage-host">
      <BattleStage
        report={activeReport}
        templateByUnitId={activeChannel ? activeChannel.templateByUnitId : EMPTY_TEMPLATE_MAP}
        actionIndex={activeReport && frame ? frame.actionIndex : -1}
        quality={quality}
        playbackSpeed={director?.speed ?? 1}
        sceneChapter={sceneChapter}
        paused={activeReport === null}
        onReady={handleReady}
      />
    </div>
  );
});

export default BattleStageHost;
