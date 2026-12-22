import { Check, Flag, Flame, Gift, Lock, Swords } from 'lucide-react';
import type { CampaignChestView, CampaignStage } from '@js/shared';
import { FOCUS_RING } from '../../lib/styles';
import { StageStars } from './StageStars';

interface CampaignMapStageProps {
  stages: readonly CampaignStage[];
  selectedStageId: string | undefined;
  currentStageId: string | undefined;
  isCleared: (stageId: string) => boolean;
  isLocked: (stage: CampaignStage) => boolean;
  getStars?: (stageId: string) => number;
  chests?: readonly CampaignChestView[];
  claimingChestId?: string | null;
  onClaimChest?: (chestId: string) => void;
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

const CHEST_POSITIONS: readonly NodePosition[] = [
  { left: 20, top: 57 },
  { left: 79, top: 56 },
  { left: 32, top: 27 },
  { left: 69, top: 26 },
  { left: 50, top: 82 },
  { left: 13, top: 35 },
];

function getCampaignChestPosition(index: number): NodePosition {
  return CHEST_POSITIONS[index % CHEST_POSITIONS.length] ?? CHEST_POSITIONS[0]!;
}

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
  getStars,
  chests = [],
  claimingChestId = null,
  onClaimChest,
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
          const stars = cleared ? Math.max(1, Math.min(3, getStars?.(stage.stageId) ?? 1)) : 0;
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
                  <Check size={20} strokeWidth={2.3} aria-hidden="true" />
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
              {cleared ? (
                <span
                  data-testid={`campaign-stage-stars-${stage.stageId}`}
                  className="pointer-events-none absolute left-1/2 top-full mt-1 flex -translate-x-1/2 items-center justify-center rounded-full bg-ink-950/72 px-1.5 py-0.5 ring-1 ring-gold-300/25"
                >
                  <StageStars count={stars} size={10} />
                </span>
              ) : null}
              <span
                className={`pointer-events-none absolute left-1/2 top-full ${cleared ? 'mt-[18px]' : 'mt-1.5'} max-w-[112px] -translate-x-1/2 whitespace-nowrap text-center font-display text-[12px] font-semibold text-mist-100 [text-shadow:0_2px_7px_rgba(5,10,22,0.98),0_0_4px_rgba(5,10,22,0.9)]`}
              >
                {stage.name}
              </span>
            </button>
          );
        })}
      </div>

      <div data-testid="campaign-chest-layer" className="absolute inset-0">
        {chests.map((chest, index) => {
          const position = getCampaignChestPosition(index);
          const busy = claimingChestId === chest.id;
          const gold = chest.kind === 'GOLD';
          return (
            <button
              key={chest.id}
              type="button"
              data-testid={`campaign-chest-node-${chest.id}`}
              data-kind={chest.kind}
              data-claimed={chest.claimed ? 'true' : 'false'}
              data-claimable={chest.claimable ? 'true' : 'false'}
              disabled={!chest.claimable || busy || !onClaimChest}
              onClick={() => onClaimChest?.(chest.id)}
              aria-label={`${chest.name}${chest.claimed ? '，已开启' : chest.claimable ? '，可开启' : '，通关本章后开启'}`}
              title={
                chest.claimed
                  ? `${chest.name} · 已开启`
                  : chest.claimable
                    ? `开启${chest.name}`
                    : `${chest.name} · 先通关本章任意关卡`
              }
              className={`group pointer-events-auto absolute flex h-[44px] w-[44px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-xl border backdrop-blur-md transition-[background-color,border-color,opacity,transform] duration-200 active:scale-95 disabled:cursor-not-allowed ${FOCUS_RING} ${
                chest.claimed
                  ? 'border-white/10 bg-ink-950/40 text-mist-500 opacity-55'
                  : gold
                    ? 'border-gold-200/75 bg-gold-500/22 text-gold-100 shadow-[0_0_18px_rgba(242,213,143,0.42)] hover:bg-gold-400/32'
                    : 'border-mist-200/55 bg-slate-200/14 text-mist-100 shadow-[0_0_16px_rgba(203,213,225,0.28)] hover:bg-slate-200/22'
              } ${!chest.claimable && !chest.claimed ? 'opacity-55' : ''}`}
              style={{ left: `${position.left}%`, top: `${position.top}%` }}
            >
              {chest.claimed ? (
                <Check size={18} strokeWidth={2.2} aria-hidden="true" />
              ) : (
                <Gift size={18} strokeWidth={2} aria-hidden="true" />
              )}
              {busy ? (
                <span className="absolute inset-0 animate-pulse rounded-xl bg-white/10" aria-hidden="true" />
              ) : null}
              <span
                className={`absolute -bottom-1 -right-1 rounded-full px-1 text-[11px] font-bold leading-tight ring-1 ring-ink-950 ${
                  gold ? 'bg-gold-300 text-ink-950' : 'bg-slate-200 text-ink-950'
                }`}
              >
                {gold ? '金' : '银'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
