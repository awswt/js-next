import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import type { SpiritActionFrame } from '@js/shared';
import BattleStage, { requestBattleCameraReset } from '../../scenes/battle/BattleStage';
import { useBattleStageSharedReady } from '../../scenes/battle/BattleStageHost';
import { frameDelayMs, type DirectorSpeed } from '../../scenes/battle/battle-director';
import { selectCurrentFrame, useBattleStore } from '../../stores/battle-store';
import { useCampaignStore } from '../../stores/campaign-store';
import { useUiStore } from '../../stores/ui-store';
import { BattleCutin } from './BattleCutin';
import { BattleHud } from './BattleHud';
import { BattleResultModal } from './BattleResultModal';
import { SpiritCastBanner } from './SpiritCastBanner';
import { parseChapterFromStageId } from '../../scenes/battle/battle-scene-catalog';

/**
 * Phase 4 战斗回放总控（挂载于 activeScene === 'battle' 且存在征战会话时）：
 * - 只消费服务端权威 BattleReport 与导演状态机（useBattleStore），前端零战斗演算；
 * - 用 setTimeout 按 frameDelayMs 节拍调用 tick()，驱动 BattleStage 的 actionIndex 与 HUD；
 * - 支持 1x/2x/3x 倍速、暂停/继续、跳过终局；终局后弹出结算面板；
 * - 回放完毕/返回时由 campaign-store.endBattle 卸载舞台并释放全部 GPU 资源。
 */
const EMPTY_TEMPLATE_MAP: Record<string, string> = {};

export interface BattleOverlayProps {
  /** 休眠保活标记：为 true 时仅隐藏保留已编译的 BattleStage WebGLRenderer，不运行节拍器与 HUD。 */
  paused?: boolean;
  /** 由 App 共享单舞台 BattleStageHost 托管 3D 画布：本组件只渲染 HUD / 结算 / 横幅覆盖层。 */
  externalStage?: boolean;
}

export function BattleOverlay({ paused = false, externalStage = false }: BattleOverlayProps = {}): ReactElement | null {
  const session = useCampaignStore((state) => state.session);
  const report = useBattleStore((state) => state.report);
  const director = useBattleStore((state) => state.director);
  const frame = useBattleStore(selectCurrentFrame);
  const quality = useUiStore((state) => state.quality);
  const [localReady, setLocalReady] = useState(false);
  const sharedReady = useBattleStageSharedReady(report);
  const ready = externalStage ? sharedReady : localReady;
  const [showResult, setShowResult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [spiritBanner, setSpiritBanner] = useState<{ key: string; actions: SpiritActionFrame[] } | null>(null);

  const isActive = !paused && Boolean(session && report && director && frame);
  const status = director?.status ?? 'finished';
  const speed = director?.speed ?? 1;
  const sessionKey = isActive && session ? `${session.stageId}:${session.replayId}` : null;
  const sceneChapter = useMemo(
    () => (session ? parseChapterFromStageId(session.stageId) : null),
    [session],
  );

  // 新战报（首次进入 / 再战 / 下一关 / 录像回放）：重置舞台就绪与结算状态
  useEffect(() => {
    setLocalReady(false);
    setShowResult(false);
    setBusy(false);
    setSpiritBanner(null);
  }, [sessionKey]);

  // 灵兽施法步逐帧播报：与 3D 舞台/血条回放共用同一条 battle-director 回放时间轴；
  // 同时保留按 report.rounds[].spiritActions 读取的无灵兽旧战报兼容路径。
  useEffect(() => {
    if (!isActive || !report || !frame) {
      setSpiritBanner(null);
      return;
    }
    if (frame.spiritAction) {
      setSpiritBanner({ key: `spirit-step-${frame.cursor}`, actions: [frame.spiritAction] });
      return;
    }
    // 仅在显式灵兽回放帧展示横幅，避免开场列阵帧与第 1 步重复弹幕。
    setSpiritBanner(null);
  }, [isActive, frame, report]);

  // 节拍推进：每个动作帧按倍速停留 frameDelayMs 后进入下一帧
  useEffect(() => {
    if (!isActive || !director || !frame || status !== 'playing') return undefined;
    const delay = frameDelayMs(frame, director.speed);
    const timer = window.setTimeout(() => {
      useBattleStore.getState().tick();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [isActive, director, frame, status]);

  // 终局帧 → 留出最后一击收招时间后弹出结算面板
  useEffect(() => {
    if (!isActive || status !== 'finished') return undefined;
    const timer = window.setTimeout(() => setShowResult(true), ready ? 480 : 0);
    return () => window.clearTimeout(timer);
  }, [isActive, status, ready]);

  // 键盘快捷键：空格暂停/继续，1/2/3 切换倍速（结算面板打开或休眠时不响应）
  useEffect(() => {
    if (!isActive || !session) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (event.code === 'Space') {
        event.preventDefault();
        if (!showResult) useBattleStore.getState().togglePlay();
        return;
      }
      if (event.key === '1') useBattleStore.getState().setSpeed(1);
      else if (event.key === '2') useBattleStore.getState().setSpeed(2);
      else if (event.key === '3') useBattleStore.getState().setSpeed(3);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session, showResult]);

  const handleReady = useCallback(() => setLocalReady(true), []);
  const handleSpeed = useCallback((next: DirectorSpeed) => useBattleStore.getState().setSpeed(next), []);
  const handleTogglePause = useCallback(() => useBattleStore.getState().togglePlay(), []);
  const handleSkip = useCallback(() => {
    useBattleStore.getState().skip();
    setShowResult(true);
  }, []);
  const handleReplay = useCallback(() => {
    setShowResult(false);
    useBattleStore.getState().restart();
  }, []);
  const handleRetry = useCallback(() => {
    setBusy(true);
    void useCampaignStore
      .getState()
      .retryCurrent()
      .then((ok) => {
        if (!ok) setBusy(false);
      });
  }, []);
  const handleNext = useCallback(() => {
    setBusy(true);
    void useCampaignStore
      .getState()
      .challengeNext()
      .then((ok) => {
        if (!ok) setBusy(false);
      });
  }, []);
  const handleReturnCapital = useCallback(() => {
    useCampaignStore.getState().endBattle(false);
  }, []);
  const handleReturnCampaign = useCallback(() => {
    useCampaignStore.getState().endBattle(true);
  }, []);

  if (!isActive) {
    if (!paused || externalStage) return null;
    return (
      <div
        className="fixed inset-0 z-0 overflow-hidden bg-[#0b1220]"
        style={{ visibility: 'hidden', pointerEvents: 'none' }}
        aria-hidden="true"
        data-testid="battle-stage-warm-shell"
      >
        <BattleStage
          report={null}
          templateByUnitId={EMPTY_TEMPLATE_MAP}
          actionIndex={-1}
          quality={quality}
          playbackSpeed={1}
          sceneChapter={null}
          paused
        />
      </div>
    );
  }

  const activeSession = session!;
  const activeReport = report!;
  const activeDirector = director!;
  const activeFrame = frame!;
  const totalActions = Math.max(0, activeDirector.frames.length - 1);

  return (
    <div
      className={`fixed inset-0 z-50 overflow-hidden font-sans text-amber-50 ${
        externalStage ? 'pointer-events-none' : 'bg-[#0b1220]'
      }`}
      data-testid="battle-overlay"
      data-stage-id={activeSession.stageId}
      data-source={activeSession.source}
    >
      {!externalStage ? (
        <BattleStage
          report={activeReport}
          templateByUnitId={activeSession.templateByUnitId}
          actionIndex={activeFrame.actionIndex}
          quality={quality}
          playbackSpeed={speed}
          sceneChapter={sceneChapter}
          paused={false}
          onReady={handleReady}
        />
      ) : null}
      <BattleCutin action={activeFrame.isTerminal ? null : activeFrame.action} templateByUnitId={activeSession.templateByUnitId} frameKey={activeFrame.cursor} />
      {spiritBanner && !showResult ? (
        <SpiritCastBanner key={spiritBanner.key} actions={spiritBanner.actions} speed={speed} />
      ) : null}
      <BattleHud
        session={activeSession}
        frame={activeFrame}
        totalActions={totalActions}
        status={status}
        speed={speed}
        ready={ready}
        onSpeed={handleSpeed}
        onTogglePause={handleTogglePause}
        onSkip={handleSkip}
        onResetCamera={requestBattleCameraReset}
      />
      {showResult ? (
        <BattleResultModal
          session={activeSession}
          busy={busy}
          onReplay={handleReplay}
          onRetry={handleRetry}
          onNext={handleNext}
          onReturnCapital={handleReturnCapital}
          onReturnCampaign={handleReturnCampaign}
        />
      ) : null}
    </div>
  );
}

export default BattleOverlay;
