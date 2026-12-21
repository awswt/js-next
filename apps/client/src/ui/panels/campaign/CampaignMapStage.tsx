import { Flag, Flame, Lock, Star, Swords } from 'lucide-react';
import type { CampaignStage } from '@js/shared';
import { FOCUS_RING } from '../../lib/styles';

interface CampaignMapStageProps {
  stages: readonly CampaignStage[];
  selectedStageId: string | undefined;
  currentStageId: string | undefined;
  isCleared: (stageId: string) => boolean;
  isLocked: (stage: CampaignStage) => boolean;
  onSelect: (stageId: string) => void;
}

interface NodePosition {
  left: number;
  top: number;
}

const NODE_POSITIONS: readonly NodePosition[] = [
  { left: 12, top: 68 },
  { left: 25, top: 51 },
  { left: 39, top: 64 },
  { left: 53, top: 39 },
  { left: 67, top: 52 },
  { left: 82, top: 27 },
];

export function getCampaignNodePosition(index: number): NodePosition {
  const base = NODE_POSITIONS[index % NODE_POSITIONS.length] ?? NODE_POSITIONS[0]!;
  const rowOffset = Math.floor(index / NODE_POSITIONS.length) * 9;
  return {
    left: base.left,
    top: Math.max(18, base.top - rowOffset),
  };
}

export function CampaignMapStage({
  stages,
  selectedStageId,
  currentStageId,
  isCleared,
  isLocked,
  onSelect,
}: CampaignMapStageProps) {
  const positions = stages.map((_, index) => getCampaignNodePosition(index));
  const routePath = positions
    .map((position, index) => `${index === 0 ? 'M' : 'L'} ${position.left} ${position.top}`)
    .join(' ');

  return (
    <div
      data-testid="campaign-map"
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full"
      >
        <path
          d={routePath}
          fill="none"
          stroke="rgba(252,240,207,0.54)"
          strokeWidth="0.45"
          strokeDasharray="1.6 1.4"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          style={{ filter: 'drop-shadow(0 0 3px rgba(242,213,143,0.62))' }}
        />
      </svg>

      <div data-testid="stage-list" className="absolute inset-0">
        {stages.map((stage, index) => {
          const position = positions[index]!;
          const selected = stage.stageId === selectedStageId;
          const cleared = isCleared(stage.stageId);
          const locked = isLocked(stage);
          const current = stage.stageId === currentStageId;
          const boss = stage.difficulty === 'BOSS';
          return (
            <button
              key={stage.stageId}
              type="button"
              onClick={() => onSelect(stage.stageId)}
              data-testid={`campaign-stage-node-${stage.stageId}`}
              data-locked={locked ? 'true' : 'false'}
              data-cleared={cleared ? 'true' : 'false'}
              data-current={current ? 'true' : 'false'}
              aria-label={`第${stage.chapter}章第${stage.index}关 ${stage.name}${locked ? '，未解锁' : cleared ? '，已通关' : current ? '，当前关卡' : ''}`}
              aria-pressed={selected}
              className={`group pointer-events-auto absolute flex h-[56px] w-[56px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full ${FOCUS_RING}`}
              style={{ left: `${position.left}%`, top: `${position.top}%` }}
            >
              {current && !locked && !cleared ? (
                <span
                  aria-hidden="true"
                  className="absolute inset-0 animate-ping rounded-full bg-gold-300/20 [animation-duration:2.2s] motion-reduce:animate-none"
                />
              ) : null}
              <span
                aria-hidden="true"
                className={`relative flex h-[48px] w-[48px] items-center justify-center rounded-full border backdrop-blur-md transition-[background-color,border-color,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-active:scale-[0.95] motion-reduce:transition-none ${
                  locked
                    ? 'border-white/18 bg-ink-950/48 text-mist-300 opacity-70'
                    : boss
                      ? 'border-cinnabar-400/80 bg-cinnabar-600/65 text-gold-100 shadow-[0_0_24px_rgba(214,85,65,0.45)]'
                      : cleared
                        ? 'border-gold-300/80 bg-ink-900/70 text-gold-200 shadow-[0_0_20px_rgba(242,213,143,0.32)]'
                        : current
                          ? 'border-gold-100 bg-gold-500/70 text-ink-950 shadow-[0_0_26px_rgba(242,213,143,0.62)]'
                          : 'border-white/35 bg-ink-900/62 text-mist-100'
                } ${selected ? 'ring-2 ring-gold-100/90 ring-offset-2 ring-offset-ink-950/65' : ''}`}
              >
                {locked ? (
                  <Lock size={18} aria-hidden="true" />
                ) : cleared ? (
                  <Star size={20} className="fill-gold-300" aria-hidden="true" />
                ) : boss ? (
                  <Flag size={20} aria-hidden="true" />
                ) : current ? (
                  <Flame size={21} aria-hidden="true" />
                ) : (
                  <Swords size={19} aria-hidden="true" />
                )}
                <span className="absolute -bottom-1.5 -right-1.5 flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-ink-950/88 px-1 text-[12px] font-bold leading-none tabular-nums text-gold-100 ring-1 ring-gold-300/35">
                  {stage.index}
                </span>
              </span>
              <span className="pointer-events-none absolute left-1/2 top-full mt-1.5 max-w-[112px] -translate-x-1/2 whitespace-nowrap text-center font-display text-[12px] font-semibold text-mist-100 [text-shadow:0_2px_7px_rgba(5,10,22,0.98),0_0_4px_rgba(5,10,22,0.9)]">
                {stage.name}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
