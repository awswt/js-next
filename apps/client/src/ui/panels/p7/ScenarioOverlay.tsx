import { useCallback, useEffect, useMemo, useState, type KeyboardEvent, type ReactElement } from 'react';
import { FastForward, History, Play, Pause, Sparkles, X } from 'lucide-react';
import {
  getFactionTheme,
  getHeroAvatarUrl,
  getHeroCatalogEntry,
  getHeroPortraitUrlForTier,
} from '../../../assets/hero-visuals';
import { resolveHeroVisualId, useHeroGenderStore } from '../../../stores/hero-gender-store';
import { FOCUS_RING } from '../../lib/styles';
import {
  formatScenarioText,
  getFactionDisplayName,
  resolveScenarioSpeakerLabel,
  type ScenarioEntry,
  type ScenarioLine,
  type ScenarioSide,
} from '@js/shared';

export interface ScenarioPlaybackCursor {
  scenarioIndex: number;
  lineIndex: number;
}

export interface ScenarioHistoryItem {
  key: string;
  scenarioId: string;
  scenarioTitle: string;
  speakerName: string;
  faction: ScenarioLine['faction'];
  heroId?: string;
  text: string;
}

export interface PortraitSlotState {
  heroId: string;
  name: string;
  faction: ScenarioLine['faction'];
}

export interface DualPortraitSnapshot {
  left: PortraitSlotState | null;
  right: PortraitSlotState | null;
  activeSide: ScenarioSide | null;
}

export interface ScenarioOverlayProps {
  /** 要顺序演绎的剧情段落队列（空数组时不渲染） */
  scenarios: readonly ScenarioEntry[];
  /** 当前玩家主角名，用于替换文案中的 `{player}` */
  playerName?: string;
  /** 是否默认开启自动播放 */
  initialAutoPlay?: boolean;
  /** 单字打字机间隔（毫秒，默认 24ms） */
  typeSpeedMs?: number;
  /** 自动播放模式下每句完整展示后的停顿时间（毫秒，默认 1500ms） */
  autoAdvanceDelayMs?: number;
  /** 单段剧情播完回调 */
  onScenarioFinished?: (scenario: ScenarioEntry, meta: { skipped: boolean }) => void;
  /** 全部剧情播完或用户一键跳过后的完成回调 */
  onComplete: (result: { skipped: boolean; completedIds: string[] }) => void;
  /** 测试或无障碍快捷参数：初始化即打开历史回顾或完整揭示首句 */
  initialShowHistory?: boolean;
  initialRevealFull?: boolean;
}

/* -------------------------------------------------------------------------- */
/* 纯状态推进与视角计算函数（可独立测试）                                        */
/* -------------------------------------------------------------------------- */

export function createInitialCursor(): ScenarioPlaybackCursor {
  return { scenarioIndex: 0, lineIndex: 0 };
}

export function getActiveScenario(
  scenarios: readonly ScenarioEntry[],
  cursor: ScenarioPlaybackCursor,
): ScenarioEntry | null {
  return scenarios[cursor.scenarioIndex] ?? null;
}

export function getActiveLine(
  scenarios: readonly ScenarioEntry[],
  cursor: ScenarioPlaybackCursor,
): ScenarioLine | null {
  const scen = getActiveScenario(scenarios, cursor);
  if (!scen) return null;
  return scen.lines[cursor.lineIndex] ?? null;
}

export type CursorAdvanceOutcome =
  | {
      done: false;
      nextCursor: ScenarioPlaybackCursor;
      finishedScenario: ScenarioEntry | null;
    }
  | {
      done: true;
      finishedScenario: ScenarioEntry | null;
      completedIds: string[];
    };

export function advancePlaybackCursor(
  scenarios: readonly ScenarioEntry[],
  cursor: ScenarioPlaybackCursor,
): CursorAdvanceOutcome {
  const currentScenario = scenarios[cursor.scenarioIndex];
  if (!currentScenario) {
    return {
      done: true,
      finishedScenario: null,
      completedIds: scenarios.map((item) => item.id),
    };
  }

  const nextLineIndex = cursor.lineIndex + 1;
  if (nextLineIndex < currentScenario.lines.length) {
    return {
      done: false,
      nextCursor: { scenarioIndex: cursor.scenarioIndex, lineIndex: nextLineIndex },
      finishedScenario: null,
    };
  }

  const nextScenarioIndex = cursor.scenarioIndex + 1;
  if (nextScenarioIndex < scenarios.length) {
    return {
      done: false,
      nextCursor: { scenarioIndex: nextScenarioIndex, lineIndex: 0 },
      finishedScenario: currentScenario,
    };
  }

  return {
    done: true,
    finishedScenario: currentScenario,
    completedIds: scenarios.map((item) => item.id),
  };
}

export function collectHistoryUpTo(
  scenarios: readonly ScenarioEntry[],
  cursor: ScenarioPlaybackCursor,
  playerName = '云策',
): ScenarioHistoryItem[] {
  const items: ScenarioHistoryItem[] = [];
  for (let si = 0; si <= cursor.scenarioIndex && si < scenarios.length; si += 1) {
    const scen = scenarios[si];
    if (!scen) continue;
    const maxLine = si < cursor.scenarioIndex ? scen.lines.length - 1 : cursor.lineIndex;
    for (let li = 0; li <= maxLine && li < scen.lines.length; li += 1) {
      const line = scen.lines[li];
      if (!line) continue;
      items.push({
        key: `${scen.id}-${li}`,
        scenarioId: scen.id,
        scenarioTitle: scen.title,
        speakerName: resolveScenarioSpeakerLabel(line, playerName),
        faction: line.faction,
        ...(line.heroId ? { heroId: line.heroId } : {}),
        text: formatScenarioText(line.text, playerName),
      });
    }
  }
  return items;
}

export function resolveDualPortraits(
  scenarios: readonly ScenarioEntry[],
  cursor: ScenarioPlaybackCursor,
  playerName = '云策',
): DualPortraitSnapshot {
  const scen = getActiveScenario(scenarios, cursor);
  if (!scen) return { left: null, right: null, activeSide: null };

  let left: PortraitSlotState | null = null;
  let right: PortraitSlotState | null = null;
  let activeSide: ScenarioSide | null = null;

  for (let li = 0; li <= cursor.lineIndex && li < scen.lines.length; li += 1) {
    const line = scen.lines[li];
    if (!line) continue;
    if (line.heroId) {
      const slot: PortraitSlotState = {
        heroId: line.heroId,
        name: resolveScenarioSpeakerLabel(line, playerName),
        faction: line.faction,
      };
      if (line.side === 'RIGHT') {
        right = slot;
        // 避免同一角色同时占据左右两侧
        if (left?.heroId === slot.heroId) left = null;
      } else {
        left = slot;
        if (right?.heroId === slot.heroId) right = null;
      }
      if (li === cursor.lineIndex) activeSide = line.side;
    } else if (li === cursor.lineIndex) {
      activeSide = null;
    }
  }

  return { left, right, activeSide };
}

/* -------------------------------------------------------------------------- */
/* 子视图组件                                                                  */
/* -------------------------------------------------------------------------- */

function PortraitStageFigure({
  slot,
  side,
  active,
}: {
  slot: PortraitSlotState | null;
  side: ScenarioSide;
  active: boolean;
}): ReactElement | null {
  const heroGender = useHeroGenderStore((state) => state.gender);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [slot?.heroId, heroGender]);

  if (!slot) return null;

  const entry = getHeroCatalogEntry(slot.heroId);
  const theme = getFactionTheme(slot.faction);
  const visualHeroId = resolveHeroVisualId(slot.heroId, heroGender);
  const portraitUrl = imgFailed ? null : getHeroPortraitUrlForTier(visualHeroId, 1);

  const alignClass = side === 'LEFT' ? 'left-[4%] sm:left-[7%]' : 'right-[4%] sm:right-[7%]';
  const motionClass = active
    ? 'z-20 scale-100 translate-y-0 opacity-100 brightness-100'
    : 'z-10 scale-[0.94] translate-y-2 opacity-55 brightness-75';

  return (
    <div
      data-testid={`scenario-portrait-${side.toLowerCase()}`}
      data-hero-id={slot.heroId}
      data-active={active ? 'true' : 'false'}
      className={`pointer-events-none absolute bottom-[25%] top-[10%] flex w-[42%] max-w-[360px] items-end justify-center transition-[transform,opacity,filter] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${alignClass} ${motionClass}`}
    >
      {/* 角色脚底阵营灵气光晕 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-[12%] bottom-[6%] h-[48%] rounded-full blur-2xl transition-opacity duration-200"
        style={{
          opacity: active ? 0.52 : 0.16,
          background: `radial-gradient(circle, ${theme.accentHex}55 0%, transparent 72%)`,
        }}
      />

      {portraitUrl ? (
        <img
          src={portraitUrl}
          alt={slot.name}
          draggable={false}
          onError={() => setImgFailed(true)}
          className={`hero-portrait-full relative max-h-full w-auto max-w-full object-contain object-bottom ${
            side === 'RIGHT' ? '-scale-x-100' : ''
          } ${active ? 'animate-hero-breathe' : ''}`}
        />
      ) : (
        <div
          data-testid={`scenario-portrait-fallback-${side.toLowerCase()}`}
          className="relative mb-6 flex h-44 w-36 flex-col items-center justify-center rounded-2xl border px-3 text-center backdrop-blur-md"
          style={{
            borderColor: `${theme.accentHex}70`,
            background: `linear-gradient(160deg, ${theme.accentHex}24 0%, rgba(17,25,43,0.78) 100%)`,
          }}
        >
          <span
            className="font-display text-4xl font-bold"
            style={{ color: theme.badgeText }}
          >
            {slot.name.slice(0, 1)}
          </span>
          <span className="mt-2 text-[13px] font-semibold text-mist-100">{slot.name}</span>
          <span className="mt-0.5 text-[13px] text-mist-300">
            {entry.title || getFactionDisplayName(slot.faction)}
          </span>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 主覆盖层组件                                                                */
/* -------------------------------------------------------------------------- */

export function ScenarioOverlay({
  scenarios,
  playerName = '云策',
  initialAutoPlay = false,
  typeSpeedMs = 24,
  autoAdvanceDelayMs = 1500,
  onScenarioFinished,
  onComplete,
  initialShowHistory = false,
  initialRevealFull = false,
}: ScenarioOverlayProps): ReactElement | null {
  const heroGender = useHeroGenderStore((state) => state.gender);
  const [cursor, setCursor] = useState<ScenarioPlaybackCursor>(createInitialCursor);
  const [autoPlay, setAutoPlay] = useState(initialAutoPlay);
  const [showHistory, setShowHistory] = useState(initialShowHistory);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  const activeScenario = getActiveScenario(scenarios, cursor);
  const activeLine = getActiveLine(scenarios, cursor);

  const fullText = useMemo(
    () => (activeLine ? formatScenarioText(activeLine.text, playerName) : ''),
    [activeLine, playerName],
  );
  const speakerLabel = useMemo(
    () => (activeLine ? resolveScenarioSpeakerLabel(activeLine, playerName) : ''),
    [activeLine, playerName],
  );

  const [revealedCount, setRevealedCount] = useState<number>(() =>
    initialRevealFull ? fullText.length : 0,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const handler = (event: MediaQueryListEvent) => setPrefersReducedMotion(event.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  // 切换句目时重置打字机进度
  useEffect(() => {
    if (!activeLine) return;
    if (initialRevealFull || prefersReducedMotion || typeSpeedMs <= 0) {
      setRevealedCount(fullText.length);
    } else {
      setRevealedCount(0);
    }
  }, [activeScenario?.id, cursor.lineIndex, fullText, initialRevealFull, prefersReducedMotion, typeSpeedMs, activeLine]);

  const isTypingComplete = revealedCount >= fullText.length;

  // 打字机逐字揭示定时器
  useEffect(() => {
    if (!activeLine || isTypingComplete || showHistory) return undefined;
    const stepDelay = Math.max(10, typeSpeedMs);
    const timer = window.setTimeout(() => {
      setRevealedCount((prev) => Math.min(fullText.length, prev + 1));
    }, stepDelay);
    return () => window.clearTimeout(timer);
  }, [activeLine, isTypingComplete, revealedCount, fullText.length, showHistory, typeSpeedMs]);

  const stepForward = useCallback(() => {
    if (!activeLine) return;
    if (!isTypingComplete) {
      setRevealedCount(fullText.length);
      return;
    }
    const outcome = advancePlaybackCursor(scenarios, cursor);
    if (outcome.finishedScenario) {
      onScenarioFinished?.(outcome.finishedScenario, { skipped: false });
    }
    if (outcome.done) {
      onComplete({ skipped: false, completedIds: outcome.completedIds });
    } else {
      setCursor(outcome.nextCursor);
    }
  }, [activeLine, cursor, fullText.length, isTypingComplete, onComplete, onScenarioFinished, scenarios]);

  // 自动播放推进定时器（打开回顾浮层时暂停）
  useEffect(() => {
    if (!autoPlay || !activeLine || !isTypingComplete || showHistory) return undefined;
    const timer = window.setTimeout(() => {
      stepForward();
    }, Math.max(300, autoAdvanceDelayMs));
    return () => window.clearTimeout(timer);
  }, [autoAdvanceDelayMs, autoPlay, activeLine, isTypingComplete, showHistory, stepForward]);

  const handleSkipAll = useCallback(() => {
    if (activeScenario) {
      onScenarioFinished?.(activeScenario, { skipped: true });
    }
    onComplete({
      skipped: true,
      completedIds: scenarios.map((item) => item.id),
    });
  }, [activeScenario, onComplete, onScenarioFinished, scenarios]);

  const handleDialogKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        stepForward();
      } else if (event.key === 'Escape' && showHistory) {
        event.preventDefault();
        setShowHistory(false);
      }
    },
    [showHistory, stepForward],
  );

  const dualPortraits = useMemo(
    () => resolveDualPortraits(scenarios, cursor, playerName),
    [scenarios, cursor, playerName],
  );

  const historyItems = useMemo(
    () => (showHistory ? collectHistoryUpTo(scenarios, cursor, playerName) : []),
    [showHistory, scenarios, cursor, playerName],
  );

  if (!activeScenario || !activeLine) return null;

  const theme = getFactionTheme(activeLine.faction);
  const visibleText = isTypingComplete ? fullText : fullText.slice(0, revealedCount);
  const avatarUrl = activeLine.heroId
    ? getHeroAvatarUrl(resolveHeroVisualId(activeLine.heroId, heroGender))
    : null;
  const totalLinesInStage = activeScenario.lines.length;

  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-label={`剧情演绎：${activeScenario.title}`}
      data-testid="p7-scenario-overlay"
      data-scenario-id={activeScenario.id}
      data-faction={activeLine.faction}
      className="fixed inset-0 z-50 overflow-hidden select-none hud-safe"
    >
      {/* D9 清透轻雾遮罩：保留背景 3D 仙宫/战场呼吸感，不压成死黑 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 backdrop-blur-[4px]"
        style={{
          background: `radial-gradient(ellipse 80% 60% at 50% 42%, ${theme.accentHex}1c 0%, rgba(16, 25, 44, 0.44) 55%, rgba(10, 17, 32, 0.72) 100%)`,
        }}
      />

      {/* 顶部右侧紧凑控制栏（全部按钮触控热区 >= 48x48px，仅过渡明确属性） */}
      <header className="pointer-events-none relative z-30 flex items-center justify-between gap-2 px-4 pt-3 sm:px-6 sm:pt-4">
        <div
          className="pointer-events-auto inline-flex min-h-[48px] items-center gap-2.5 rounded-full border border-[rgba(242,213,143,0.34)] bg-[rgba(20,29,44,0.52)] px-4 backdrop-blur-md"
          data-testid="scenario-chapter-banner"
        >
          <span className="liyue-diamond shrink-0" aria-hidden="true" />
          <span className="font-display text-[14px] font-semibold tracking-wide text-mist-100 sm:text-[15px]">
            {activeScenario.title}
          </span>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            data-testid="scenario-auto-btn"
            aria-pressed={autoPlay}
            aria-label={autoPlay ? '暂停自动播放' : '开启自动播放'}
            onClick={() => setAutoPlay((prev) => !prev)}
            className={`inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold backdrop-blur-md transition-[background-color,border-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] ${
              autoPlay
                ? 'border-[#5ec4b6] bg-[rgba(94,196,182,0.22)] text-[#c6f7ee]'
                : 'border-[rgba(242,213,143,0.36)] bg-[rgba(20,29,44,0.54)] text-mist-100 hover:border-[rgba(242,213,143,0.65)]'
            } ${FOCUS_RING}`}
          >
            {autoPlay ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
            <span>{autoPlay ? '自动中' : '自动'}</span>
          </button>

          <button
            type="button"
            data-testid="scenario-history-btn"
            aria-expanded={showHistory}
            aria-label="剧情回顾"
            onClick={() => setShowHistory(true)}
            className={`inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1.5 rounded-full border border-[rgba(242,213,143,0.36)] bg-[rgba(20,29,44,0.54)] px-3.5 text-[13px] font-semibold text-mist-100 backdrop-blur-md transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[rgba(242,213,143,0.65)] active:scale-[0.97] ${FOCUS_RING}`}
          >
            <History size={15} aria-hidden="true" />
            <span>回顾</span>
          </button>

          <button
            type="button"
            data-testid="scenario-skip-btn"
            aria-label="一键跳过剧情"
            onClick={handleSkipAll}
            className={`gold-cta inline-flex min-h-[48px] min-w-[48px] items-center justify-center gap-1.5 rounded-full px-4 text-[13px] font-bold transition-[transform,filter] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.97] ${FOCUS_RING}`}
          >
            <FastForward size={15} aria-hidden="true" />
            <span>跳过</span>
          </button>
        </div>
      </header>

      {/* 中央双立绘舞台：左/右动态出场、高亮说话人 */}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
        <PortraitStageFigure
          slot={dualPortraits.left}
          side="LEFT"
          active={dualPortraits.activeSide === 'LEFT'}
        />
        <PortraitStageFigure
          slot={dualPortraits.right}
          side="RIGHT"
          active={dualPortraits.activeSide === 'RIGHT'}
        />
      </div>

      {/* 底部轻雾通透对话条 + 1px 细暖金描边（横屏紧凑零遮挡） */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-3 sm:px-6 sm:pb-4">
        <div
          role="button"
          tabIndex={0}
          data-testid="scenario-dialog-box"
          aria-label={isTypingComplete ? '点击继续下一句剧情' : '点击立即显示整句对白'}
          onClick={stepForward}
          onKeyDown={handleDialogKeyDown}
          className={`pointer-events-auto relative w-full max-w-[920px] cursor-pointer rounded-2xl border border-[rgba(242,213,143,0.44)] bg-[rgba(20,29,44,0.58)] px-5 pb-3.5 pt-5 backdrop-blur-md transition-[border-color,background-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[rgba(242,213,143,0.72)] ${FOCUS_RING}`}
          style={{
            boxShadow:
              '0 12px 36px rgba(9, 17, 34, 0.38), inset 0 1px 0 rgba(255, 248, 230, 0.16)',
          }}
        >
          {/* 阵营主题色名牌（贴合对话条左上沿，1px 细边 + 头像微标） */}
          <div
            data-testid="scenario-nameplate"
            className="absolute -top-5 left-5 inline-flex items-center gap-2 rounded-full border px-3.5 py-1 backdrop-blur-md"
            style={{
              borderColor: `${theme.accentHex}88`,
              backgroundColor: 'rgba(20, 29, 44, 0.84)',
              boxShadow: `0 4px 14px ${theme.accentHex}26`,
            }}
          >
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt=""
                aria-hidden="true"
                className="h-6 w-6 rounded-full border object-cover object-top"
                style={{ borderColor: `${theme.accentHex}99` }}
              />
            ) : (
              <span
                aria-hidden="true"
                className="flex h-6 w-6 items-center justify-center rounded-full border text-[13px] font-bold"
                style={{
                  borderColor: `${theme.accentHex}80`,
                  backgroundColor: theme.badgeBg,
                  color: theme.badgeText,
                }}
              >
                {speakerLabel.slice(0, 1)}
              </span>
            )}
            <span
              data-testid="scenario-speaker-name"
              className="font-display text-[15px] font-bold tracking-wide"
              style={{ color: theme.badgeText }}
            >
              {speakerLabel}
            </span>
            <span
              className="text-[13px] font-medium opacity-85"
              style={{ color: theme.accentHex }}
            >
              {getFactionDisplayName(activeLine.faction)}
            </span>
          </div>

          {/* 1px 细暖金顶角星芒装饰 */}
          <span
            aria-hidden="true"
            className="liyue-diamond absolute right-3 top-2.5 opacity-80"
          />

          {/* 对白正文区（>= 14px，高对比度象牙暖白，最多 3 行紧凑稳态高度） */}
          <p
            data-testid="scenario-dialogue-text"
            className="min-h-[48px] max-h-[84px] overflow-y-auto thin-scroll whitespace-pre-line text-[14px] leading-relaxed tracking-wide text-mist-100 sm:text-[15px]"
          >
            {visibleText}
            {!isTypingComplete ? (
              <span
                aria-hidden="true"
                className="ml-0.5 inline-block h-4 w-[2px] animate-pulse align-middle bg-[#e8c982]"
              />
            ) : null}
          </p>

          {/* 底部状态条：句数进度 + 下一句引导 */}
          <div className="mt-2 flex items-center justify-between border-t border-[rgba(242,213,143,0.18)] pt-1.5 text-[13px] text-mist-300">
            <span className="tabular font-medium" data-testid="scenario-progress-counter">
              第 {cursor.scenarioIndex + 1}/{scenarios.length} 幕 · {cursor.lineIndex + 1}/{totalLinesInStage}
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#e8c982]">
              <Sparkles size={13} aria-hidden="true" />
              <span>{isTypingComplete ? '点击继续' : '点击快进'}</span>
            </span>
          </div>
        </div>
      </div>

      {/* 剧情回顾悬浮抽屉（轻雾通透玻璃，触控关闭按钮 >= 48x48px） */}
      {showHistory ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="剧情回顾"
          data-testid="scenario-history-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(11,18,32,0.56)] p-4 backdrop-blur-sm hud-safe"
          onClick={() => setShowHistory(false)}
        >
          <div
            onClick={(event) => event.stopPropagation()}
            className="flex max-h-[82dvh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl border border-[rgba(242,213,143,0.44)] bg-[rgba(22,32,52,0.92)] backdrop-blur-lg"
            style={{ boxShadow: '0 24px 64px rgba(8, 14, 28, 0.56)' }}
          >
            <div className="flex items-center justify-between border-b border-[rgba(242,213,143,0.22)] px-5 py-2.5">
              <div className="flex items-center gap-2">
                <span className="liyue-diamond" aria-hidden="true" />
                <h3 className="gold-text font-display text-base font-bold tracking-wider">
                  剧情回顾
                </h3>
              </div>
              <button
                type="button"
                data-testid="scenario-history-close-btn"
                aria-label="关闭剧情回顾"
                onClick={() => setShowHistory(false)}
                className={`inline-flex min-h-[48px] min-w-[48px] items-center justify-center rounded-full border border-[rgba(242,213,143,0.4)] bg-[rgba(17,25,43,0.72)] text-gold-200 transition-[background-color,border-color,transform] duration-150 hover:border-[rgba(242,213,143,0.75)] active:scale-95 ${FOCUS_RING}`}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto thin-scroll p-4 sm:p-5">
              {historyItems.map((item) => {
                const itemTheme = getFactionTheme(item.faction);
                return (
                  <div
                    key={item.key}
                    data-testid="scenario-history-item"
                    className="rounded-xl border border-[rgba(242,213,143,0.18)] bg-[rgba(16,24,40,0.6)] px-4 py-2.5"
                  >
                    <div className="flex items-center gap-2 text-[13px]">
                      <span
                        className="font-display font-bold"
                        style={{ color: itemTheme.badgeText }}
                      >
                        {item.speakerName}
                      </span>
                      <span className="text-mist-500">·</span>
                      <span className="text-mist-300">{item.scenarioTitle}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-line text-[14px] leading-relaxed text-mist-100">
                      {item.text}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
