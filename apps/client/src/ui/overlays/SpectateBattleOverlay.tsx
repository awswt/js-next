/**
 * Phase 5 观战回放总控（P5-5 神将榜 / P5-6 实时 PK）：
 * - 与 Phase 4 征战回放复用同一套 BattleStage（3D 舞台）+ battle-store 导演状态机 + BattleHud；
 * - 新增立绘 Cut-in（BattleCutin）随绝技帧触发；全部数据来自服务端权威 BattleReport，本组件零演算；
 * - 仅作为覆盖层挂载在面板之上（不卸载面板），退出后原面板保留结算状态与 DOM 版战报详情；
 * - 提供「文本战报」抽屉（DOM BattleReportView）作为快速跳过 / 逐手详情兜底，打开时自动暂停 3D 回放。
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { FileText, RotateCcw, X } from 'lucide-react';
import type { SpiritActionFrame } from '@js/shared';
import BattleStage, { requestBattleCameraReset } from '../../scenes/battle/BattleStage';
import { useBattleStageSharedReady } from '../../scenes/battle/BattleStageHost';
import { frameDelayMs, type DirectorSpeed } from '../../scenes/battle/battle-director';
import { selectCurrentFrame, useBattleStore } from '../../stores/battle-store';
import { useSpectateStore } from '../../stores/spectate-store';
import { useUiStore } from '../../stores/ui-store';
import { formatRewards } from '../../lib/format';
import { BattleReportView } from '../phase5/BattleReportView';
import { BattleCutin } from './BattleCutin';
import { BattleHud } from './BattleHud';
import { SpiritCastBanner } from './SpiritCastBanner';

const BTN_BASE =
  'inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-xs font-bold tracking-wide transition active:scale-95 disabled:cursor-default disabled:opacity-40';
const BTN_GOLD = `${BTN_BASE} border-amber-200/60 bg-gradient-to-b from-amber-300 via-amber-400 to-amber-600 text-slate-950 shadow-[0_4px_14px_rgba(245,158,11,0.3)] hover:brightness-110`;
const BTN_GHOST = `${BTN_BASE} border-amber-200/30 bg-slate-950/65 text-amber-100 hover:bg-slate-900/85`;

const SOURCE_LABEL: Record<string, string> = {
  pvp: '实时在线 PK · 权威战报回放',
  arena: '神将榜 · 权威战报回放',
  campaign: '征战 · 权威战报回放',
  world: '世界地图 · 权威战报回放',
  convoy: '镖局 · 权威战报回放',
  wp8: '将星录 · 权威战报回放',
  city: '主城巡查 · 权威战报回放',
  wp13: '军团与跨服竞技 · 权威战报回放',
  replay: '权威战报回放',
};

export interface SpectateBattleOverlayProps {
  /** 由 App 共享单舞台 BattleStageHost 托管 3D 画布：本组件只渲染 HUD / 工具条 / 结果 / 战报抽屉。 */
  externalStage?: boolean;
}

export function SpectateBattleOverlay({ externalStage = false }: SpectateBattleOverlayProps = {}): ReactElement | null {
  const session = useSpectateStore((state) => state.session);
  const report = useBattleStore((state) => state.report);
  const director = useBattleStore((state) => state.director);
  const frame = useBattleStore(selectCurrentFrame);
  const quality = useUiStore((state) => state.quality);
  const [localReady, setLocalReady] = useState(false);
  const sharedReady = useBattleStageSharedReady(report);
  const ready = externalStage ? sharedReady : localReady;
  const [showResult, setShowResult] = useState(false);
  const [showDetail, setShowDetail] = useState(false);
  const [spiritBanner, setSpiritBanner] = useState<{ key: string; actions: SpiritActionFrame[] } | null>(null);
  const detailResumeRef = useRef(false);

  const status = director?.status ?? 'finished';
  const speed = director?.speed ?? 1;

  // 新观战会话：重置舞台就绪、结算与详情状态
  useEffect(() => {
    setLocalReady(false);
    setShowResult(false);
    setShowDetail(false);
    setSpiritBanner(null);
    detailResumeRef.current = false;
  }, [session]);

  useEffect(() => {
    if (!session || !report || !frame) return;
    if (frame.spiritAction) {
      setSpiritBanner({ key: `spectate-spirit-${frame.cursor}`, actions: [frame.spiritAction] });
      return;
    }
    setSpiritBanner(null);
  }, [session, report, frame]);

  // 节拍推进：与征战回放共用同一导演状态机
  useEffect(() => {
    if (!director || !frame || status !== 'playing') return undefined;
    const delay = frameDelayMs(frame, director.speed);
    const timer = window.setTimeout(() => {
      useBattleStore.getState().tick();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [director, frame, status]);

  // 终局帧 → 留出最后一击收招时间后弹出观战结算
  useEffect(() => {
    if (!session || status !== 'finished') return undefined;
    const timer = window.setTimeout(() => setShowResult(true), ready ? 480 : 0);
    return () => window.clearTimeout(timer);
  }, [session, status, ready]);

  const openDetail = useCallback(() => {
    const battle = useBattleStore.getState();
    const wasPlaying = battle.director?.status === 'playing';
    if (wasPlaying) battle.pause();
    detailResumeRef.current = wasPlaying;
    setShowDetail(true);
  }, []);

  const closeDetail = useCallback(() => {
    setShowDetail(false);
    if (detailResumeRef.current && useBattleStore.getState().director?.status === 'paused') {
      useBattleStore.getState().resume();
    }
    detailResumeRef.current = false;
  }, []);

  // 键盘快捷键（捕获阶段监听）：Esc 退出/关闭详情并拦截下层 ModalHost 的关闭处理；空格暂停；1/2/3 倍速
  useEffect(() => {
    if (!session) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (showDetail) closeDetail();
        else useSpectateStore.getState().close();
        return;
      }
      if (showDetail) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (event.code === 'Space') {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!showResult) useBattleStore.getState().togglePlay();
        return;
      }
      if (!showResult && (event.key === '1' || event.key === '2' || event.key === '3')) {
        event.stopImmediatePropagation();
        useBattleStore.getState().setSpeed(Number(event.key) as DirectorSpeed);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [session, showDetail, showResult, closeDetail]);

  const handleReady = useCallback(() => setLocalReady(true), []);
  const handleSpeed = useCallback((next: DirectorSpeed) => useBattleStore.getState().setSpeed(next), []);
  const handleTogglePause = useCallback(() => useBattleStore.getState().togglePlay(), []);
  const handleSkip = useCallback(() => {
    useBattleStore.getState().skip();
    setShowResult(true);
  }, []);
  const handleReplay = useCallback(() => {
    detailResumeRef.current = false;
    setShowDetail(false);
    setShowResult(false);
    useBattleStore.getState().restart();
  }, []);
  const handleExit = useCallback(() => {
    useSpectateStore.getState().close();
  }, []);

  if (!session || !report || !director || !frame) return null;

  const totalActions = Math.max(0, director.frames.length - 1);

  return (
    <div
      className={`fixed inset-0 z-[70] overflow-hidden font-sans text-amber-50 ${
        externalStage ? 'pointer-events-none' : 'bg-[#0b1220]'
      }`}
      data-testid="spectate-battle-overlay"
      data-source={session.source}
      data-opponent={session.opponentName}
    >
      {externalStage ? null : (
        <BattleStage
          report={report}
          templateByUnitId={session.templateByUnitId}
          actionIndex={frame.actionIndex}
          quality={quality}
          playbackSpeed={speed}
          sceneChapter={session.sceneChapter ?? null}
          onReady={handleReady}
        />
      )}
      {spiritBanner && !showResult ? (
        <SpiritCastBanner key={spiritBanner.key} actions={spiritBanner.actions} speed={speed} />
      ) : null}
      <BattleCutin
        action={frame.isTerminal ? null : frame.action}
        templateByUnitId={session.templateByUnitId}
        frameKey={frame.cursor}
      />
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

      {/* 观战工具条：文本战报（快速跳过/详情兜底）与退出回放 */}
      {ready && !showResult ? (
        <div
          className="pointer-events-auto absolute left-3 top-[72px] z-30 flex items-center gap-2 sm:left-5 sm:top-[84px]"
          data-testid="spectate-toolbar"
        >
          <button type="button" onClick={openDetail} className={BTN_GHOST} data-testid="spectate-detail-btn">
            <FileText size={14} aria-hidden="true" /> 文本战报
          </button>
          <button type="button" onClick={handleExit} className={BTN_GHOST} data-testid="spectate-exit-btn">
            <X size={14} aria-hidden="true" /> 退出回放
          </button>
        </div>
      ) : null}

      {/* 观战结算面板 */}
      {showResult && !showDetail ? (
        <div
          className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-[#050912]/70 p-3 backdrop-blur-[3px]"
          data-testid="spectate-result"
        >
          <div className="battle-result-enter w-full max-w-md rounded-2xl border border-gold-300/35 bg-gradient-to-b from-ink-900 to-ink-950 p-4 shadow-2xl sm:p-5">
            <div className="text-[10px] font-bold tracking-[0.3em] text-gold-200/80">
              {SOURCE_LABEL[session.source] ?? SOURCE_LABEL.replay}
            </div>
            <div
              className={`mt-1 font-display text-xl font-black leading-snug sm:text-2xl ${session.won ? 'text-emerald-200' : 'text-rose-200'}`}
              data-testid="spectate-result-title"
            >
              {session.won ? '此战告捷' : '惜败一招'} · {session.title}
            </div>
            <div className="mt-1 text-xs text-mist-200">
              对手 {session.opponentName} · 共 {report.summary.roundsPlayed} 回合 · 种子 {report.seed}
            </div>
            <div className="mt-2 rounded-xl border border-white/10 bg-ink-950/60 px-3 py-2 text-xs text-gold-100">
              奖励：{formatRewards(session.rewards)}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={handleReplay} className={BTN_GOLD} data-testid="spectate-replay-btn">
                <RotateCcw size={14} aria-hidden="true" /> 重播 3D
              </button>
              <button type="button" onClick={openDetail} className={BTN_GHOST} data-testid="spectate-result-detail-btn">
                <FileText size={14} aria-hidden="true" /> 文本战报
              </button>
              <button type="button" onClick={handleExit} className={BTN_GHOST} data-testid="spectate-back-btn">
                返回
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* DOM 文本战报抽屉（兜底与逐手详情） */}
      {showDetail ? (
        <div
          className="pointer-events-auto absolute inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-2 backdrop-blur-sm sm:p-4"
          data-testid="spectate-detail"
        >
          <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-gold-300/35 bg-ink-950 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-gold-100">文本战报 · {session.title}</div>
                <div className="text-[11px] text-mist-300">
                  {showResult ? '3D 回放已结束，可逐手查看详情或重播' : '快速跳过与逐手详情兜底（3D 回放已暂停）'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={handleReplay} className={BTN_GHOST} data-testid="spectate-detail-replay-btn">
                  <RotateCcw size={14} aria-hidden="true" /> 重播 3D
                </button>
                <button type="button" onClick={closeDetail} className={BTN_GOLD} data-testid="spectate-detail-close-btn">
                  {showResult ? '返回结算' : '继续观看'}
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              <BattleReportView report={session.report} defaultPlayerWon={session.won} />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default SpectateBattleOverlay;
