import { Heart, Play, ShieldAlert, Swords, Trophy, Zap } from 'lucide-react';
import type { CampaignStage } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { getChapterMapUrl } from '../../../lib/p7-assets';
import { RewardChips } from '../../components/RewardChips';
import { FOCUS_RING } from '../../lib/styles';
import { DIFFICULTY_META } from './campaign-constants';
import { EnemyCard } from './EnemyCard';
import { StageStars } from './StageStars';

interface StageDetailPaneProps {
  stage: CampaignStage | undefined;
  combatPower: number;
  stageLocked: boolean;
  stageCleared: boolean;
  staminaEnough: boolean;
  challenging: boolean;
  sweeping: boolean;
  anyPending: boolean;
  selectedStars: number;
  selectedReplayId: string | undefined;
  onReplay: (stageId: string) => void;
  onSweep: (stageId: string) => void;
  onChallenge: (stageId: string) => void;
}

export function StageDetailPane({
  stage,
  combatPower,
  stageLocked,
  stageCleared,
  staminaEnough,
  challenging,
  sweeping,
  anyPending,
  selectedStars,
  selectedReplayId,
  onReplay,
  onSweep,
  onChallenge,
}: StageDetailPaneProps) {
  if (!stage) {
    return <div className="flex flex-1 items-center justify-center text-xs text-mist-300">请选择左侧关卡</div>;
  }

  return (
    <div
      data-testid="stage-detail"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-gold-300/25 bg-ink-950/65"
    >
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-2 sm:p-3">
        <div className="relative mb-1.5 h-16 w-full overflow-hidden rounded-lg border border-gold-300/30 sm:h-20">
          <img
            src={getChapterMapUrl(stage.chapter)}
            alt={`第${stage.chapter}章地图`}
            className="h-full w-full object-cover object-center"
            loading="lazy"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#0b1326]/90 via-[#0b1326]/45 to-[#0b1326]/80" />
          <div className="absolute inset-0 flex items-center justify-between gap-2 px-2.5">
            <div className="flex min-w-0 items-baseline gap-2">
              <h2 className="gold-text truncate font-display text-sm font-bold sm:text-lg">{stage.name}</h2>
              <span className="hidden shrink-0 items-center gap-1 text-[10px] text-gold-300/90 sm:inline-flex">
                <Trophy size={10} aria-hidden="true" />
                第{stage.chapter}章·第{stage.index}关
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded border border-white/15 bg-ink-950/75 px-1.5 py-0.5 text-[10px] text-mist-100">
                推战 <b className="tabular text-gold-200">{formatNumber(stage.recommendedPower)}</b>
              </span>
              <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${DIFFICULTY_META[stage.difficulty].className}`}>
                {DIFFICULTY_META[stage.difficulty].label}
              </span>
              {stageCleared ? <StageStars count={selectedStars} size={12} /> : null}
            </div>
          </div>
        </div>

        <div className="mt-1.5">
          <div className="mb-1 flex items-center justify-between text-[10px] font-bold text-gold-200/90">
            <span className="inline-flex items-center gap-1">
              <Swords size={11} aria-hidden="true" />
              守关敌将 <span className="tabular text-mist-500">×{stage.enemies.length}</span>
            </span>
            {combatPower < stage.recommendedPower ? (
              <span className="inline-flex items-center gap-0.5 text-cinnabar-400">
                <ShieldAlert size={10} aria-hidden="true" /> 战力偏低
              </span>
            ) : (
              <span className="inline-flex items-center gap-0.5 text-jade-300">
                <Heart size={10} aria-hidden="true" /> 战力充足
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5 lg:grid-cols-3">
            {stage.enemies.map((enemy) => (
              <EnemyCard key={`${enemy.slot}-${enemy.heroId}`} enemy={enemy} />
            ))}
          </div>
        </div>

        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          <div className="rounded-lg border border-gold-300/20 bg-gold-400/[0.06] px-2 py-1">
            <div className="mb-0.5 text-[10px] font-bold text-gold-200">首通奖励</div>
            <RewardChips rewards={stage.firstClearRewards} emptyText="无" />
          </div>
          <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1">
            <div className="mb-0.5 text-[10px] font-bold text-mist-300">常规掉落</div>
            <RewardChips rewards={stage.normalRewards} emptyText="无" />
          </div>
        </div>
      </div>

      {/* 底部操作条：单行紧凑，确保首屏无截断 */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-gold-300/20 bg-ink-950/92 px-2.5 py-1.5 sm:px-3.5">
        <span className="min-w-0 truncate text-[10px] text-mist-300">
          {stageLocked
            ? '需通关前置关卡'
            : !staminaEnough
              ? `粮草不足(${stage.staminaCost})`
              : `消耗 ${stage.staminaCost} 粮草`}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            data-testid="replay-btn"
            onClick={() => onReplay(stage.stageId)}
            disabled={!selectedReplayId || anyPending}
            className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-gold-300/35 bg-ink-900/80 px-2 text-[11px] font-bold text-gold-200 hover:bg-gold-400/20 disabled:opacity-30 sm:h-8 sm:px-3 sm:text-xs ${FOCUS_RING}`}
          >
            <Play size={11} aria-hidden="true" />
            录像
          </button>
          <button
            type="button"
            data-testid="sweep-btn"
            onClick={() => onSweep(stage.stageId)}
            disabled={!stageCleared || stageLocked || anyPending}
            className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-bold sm:h-8 sm:px-3.5 sm:text-xs ${
              !stageCleared || stageLocked
                ? 'border border-white/15 bg-ink-900/75 text-mist-500 opacity-45'
                : 'jade-button'
            } ${FOCUS_RING}`}
          >
            <Zap size={11} aria-hidden="true" />
            {sweeping ? '扫荡中…' : '扫荡'}
          </button>
          <button
            type="button"
            data-testid="challenge-btn"
            onClick={() => onChallenge(stage.stageId)}
            disabled={stageLocked || !staminaEnough || anyPending}
            className={`gold-cta inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-3.5 text-xs font-black tracking-wider disabled:opacity-45 sm:h-8 sm:px-5 ${FOCUS_RING}`}
          >
            <Swords size={12} aria-hidden="true" />
            {challenging ? '出战中…' : stageCleared ? '再战' : '挑战'}
          </button>
        </div>
      </div>
    </div>
  );
}
