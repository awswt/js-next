import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import type { SpiritActionFrame } from '@js/shared';
import BattleStage, { requestBattleCameraReset } from '../../scenes/battle/BattleStage';
import { frameDelayMs, type DirectorSpeed } from '../../scenes/battle/battle-director';
import { selectCurrentFrame, useBattleStore } from '../../stores/battle-store';
import { useCampaignStore } from '../../stores/campaign-store';
import { useUiStore } from '../../stores/ui-store';
import { BattleCutin } from './BattleCutin';
import { BattleHud } from './BattleHud';
import { BattleResultModal } from './BattleResultModal';
import { SpiritCastBanner } from './SpiritCastBanner';

/**
 * Phase 4 战斗回放总控（挂载于 activeScene === 'battle' 且存在征战会话时）：
 * - 只消费服务端权威 BattleReport 与导演状态机（useBattleStore），前端零战斗演算；
 * - 用 setTimeout 按 frameDelayMs 节拍调用 tick()，驱动 BattleStage 的 actionIndex 与 HUD；
 * - 支持 1x/2x/3x 倍速、暂停/继续、跳过终局；终局后弹出结算面板；
 * - 回放完毕/返回时由 campaign-store.endBattle 卸载舞台并释放全部 GPU 资源。
 */
export function BattleOverlay(): ReactElement | null {
  const session = useCampaignStore((state) => state.session);
  const report = useBattleStore((state) => state.report);
  const director = useBattleStore((state) => state.director);
  const frame = useBattleStore(selectCurrentFrame);
  const quality = useUiStore((state) => state.quality);
  const [ready, setReady] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [spiritBanner, setSpiritBanner] = useState<{ key: string; actions: SpiritActionFrame[] } | null>(null);
  const shownRoundRef = useRef<number>(-1);
  const playGenRef = useRef(0);

  const status = director?.status ?? 'finished';
  const speed = director?.speed ?? 1;
  const sessionKey = session ? `${session.stageId}:${session.replayId}` : null;

  // 新战报（首次进入 / 再战 / 下一关 / 录像回放）：重置舞台就绪与结算状态
  useEffect(() => {
    setReady(false);
    setShowResult(false);
    setBusy(false);
    setSpiritBanner(null);
  }, [sessionKey]);

  // 每回合开始（含开场列阵帧与回放重启）播报该回合的灵兽开场技能
  useEffect(() => {
    if (!report || !frame) return;
    if (frame.actionIndex < 0) {
      if (shownRoundRef.current !== -1) playGenRef.current += 1;
      shownRoundRef.current = 0;
      const firstRound = report.rounds.find((round) => round.round === 1);
      setSpiritBanner(
        firstRound?.spiritActions?.length
          ? { key: `g${playGenRef.current}-r1`, actions: firstRound.spiritActions }
          : null,
      );
      return;
    }
    if (frame.round > 0 && frame.round !== shownRoundRef.current) {
      shownRoundRef.current = frame.round;
      const roundFrame = report.rounds.find((round) => round.round === frame.round);
      setSpiritBanner(
        roundFrame?.spiritActions?.length
          ? { key: `g${playGenRef.current}-r${frame.round}`, actions: roundFrame.spiritActions }
          : null,
      );
    }
  }, [frame, report]);

  // 节拍推进：每个动作帧按倍速停留 frameDelayMs 后进入下一帧
  useEffect(() => {
    if (!director || !frame || status !== 'playing') return undefined;
    const delay = frameDelayMs(frame, director.speed);
    const timer = window.setTimeout(() => {
      useBattleStore.getState().tick();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [director, frame, status]);

  // 终局帧 → 留出最后一击收招时间后弹出结算面板
  useEffect(() => {
    if (status !== 'finished') return undefined;
    const timer = window.setTimeout(() => setShowResult(true), ready ? 480 : 0);
    return () => window.clearTimeout(timer);
  }, [status, ready]);

  // 键盘快捷键：空格暂停/继续，1/2/3 切换倍速（结算面板打开时不响应）
  useEffect(() => {
    if (!session) return undefined;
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

  const handleReady = useCallback(() => setReady(true), []);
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

  if (!session || !report || !director || !frame) return null;

  const totalActions = Math.max(0, director.frames.length - 1);

  return (
    <div
      className="fixed inset-0 z-50 overflow-hidden bg-[#0b1220] font-sans text-amber-50"
      data-testid="battle-overlay"
      data-stage-id={session.stageId}
      data-source={session.source}
    >
      <BattleStage
        key={sessionKey ?? 'battle-stage'}
        report={report}
        templateByUnitId={session.templateByUnitId}
        actionIndex={frame.actionIndex}
        quality={quality}
        onReady={handleReady}
      />
      <BattleCutin action={frame.isTerminal ? null : frame.action} templateByUnitId={session.templateByUnitId} frameKey={frame.cursor} />
      {spiritBanner && !showResult ? (
        <SpiritCastBanner key={spiritBanner.key} actions={spiritBanner.actions} speed={speed} />
      ) : null}
      <BattleHud
        session={session}
        frame={frame}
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
          session={session}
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
