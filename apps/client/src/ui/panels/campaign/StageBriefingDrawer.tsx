import { useState } from 'react';
import {
  Flag,
  Grid3X3,
  Play,
  ShieldAlert,
  Swords,
  Trophy,
  Zap,
} from 'lucide-react';
import type { CampaignStage, CampaignStageEnemy, Reward } from '@js/shared';
import {
  getFactionTheme,
  getHeroAvatarUrl,
  getHeroQualityMeta,
} from '../../../assets/hero-visuals';
import { formatNumber, formatReward } from '../../../lib/format';
import { FloatingDrawer, SealButton, StatLine } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import { DIFFICULTY_META } from './campaign-constants';
import { StageStars } from './StageStars';

interface StageBriefingDrawerProps {
  open: boolean;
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
  onClose: () => void;
  onFormation: () => void;
  onReplay: (stageId: string) => void;
  onSweep: (stageId: string) => void;
  onChallenge: (stageId: string) => void;
}

function EnemyRibbonItem({
  enemy,
  isBoss,
}: {
  enemy: CampaignStageEnemy;
  isBoss: boolean;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const faction = getFactionTheme(enemy.faction);
  const quality = getHeroQualityMeta(enemy.quality);
  const avatarUrl = imageFailed ? null : getHeroAvatarUrl(enemy.heroId);

  return (
    <div
      data-testid={`enemy-${enemy.heroId}`}
      className="relative flex w-[132px] shrink-0 items-center gap-2.5 py-2 after:pointer-events-none after:absolute after:inset-y-2 after:right-0 after:w-px after:bg-gradient-to-b after:from-transparent after:via-gold-300/30 after:to-transparent"
    >
      <div
        className="relative flex h-[44px] w-[44px] shrink-0 items-center justify-center overflow-hidden rounded-full text-[14px] font-bold"
        style={{
          color: faction.badgeText,
          background: `radial-gradient(circle at 35% 30%, ${faction.accentHex}55, rgba(10,18,36,0.92))`,
        }}
      >
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt=""
            loading="lazy"
            draggable={false}
            onError={() => setImageFailed(true)}
            className="h-full w-full object-cover object-top"
          />
        ) : (
          enemy.name.slice(0, 1)
        )}
        {isBoss ? (
          <span className="absolute -bottom-1 -right-1 inline-flex h-[20px] w-[20px] items-center justify-center rounded-full bg-cinnabar-600 text-gold-100 ring-1 ring-ink-950">
            <Flag size={12} aria-hidden="true" />
          </span>
        ) : null}
      </div>
      <div className="min-w-0">
        <div
          className="truncate text-[14px] font-semibold leading-5"
          style={{ color: quality.textHex }}
        >
          {enemy.name}
        </div>
        <div className="truncate text-[12px] leading-4 text-mist-300">
          {isBoss ? '首领 · ' : ''}
          {enemy.heroClass} · Lv.{enemy.level} · {enemy.star}★
        </div>
      </div>
    </div>
  );
}

function RewardLine({ label, rewards }: { label: string; rewards: readonly Reward[] }) {
  return (
    <div className="relative py-1.5 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-gradient-to-r after:from-transparent after:via-gold-300/22 after:to-transparent">
      <div className="flex items-baseline gap-2">
        <span className="shrink-0 text-[12px] font-semibold text-gold-200">{label}</span>
        {rewards.length > 0 ? (
          <div className="flex flex-wrap gap-x-2.5 gap-y-0.5">
            {rewards.map((reward, index) => (
              <span
                key={`${reward.type}-${reward.itemId ?? 'resource'}-${index}`}
                className="text-[12px] tabular-nums text-mist-100"
              >
                {formatReward(reward)}
              </span>
            ))}
          </div>
        ) : (
          <span className="text-[12px] text-mist-500">无</span>
        )}
      </div>
    </div>
  );
}

export function StageBriefingDrawer({
  open,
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
  onClose,
  onFormation,
  onReplay,
  onSweep,
  onChallenge,
}: StageBriefingDrawerProps) {
  if (!stage) return null;

  const difficulty = DIFFICULTY_META[stage.difficulty];
  const powerGap = combatPower - stage.recommendedPower;
  const statusText = stageLocked
    ? '需通关前置关卡'
    : !staminaEnough
      ? `粮草不足，需要 ${stage.staminaCost}`
      : `消耗 ${stage.staminaCost} 粮草`;

  return (
    <FloatingDrawer
      open={open}
      side="right"
      title={stage.name}
      width={340}
      bodyClassName="px-3.5 py-2"
      onClose={onClose}
      footer={
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[12px] text-mist-300">
            <span>{statusText}</span>
            {combatPower < stage.recommendedPower ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-cinnabar-400">
                <ShieldAlert size={13} aria-hidden="true" />
                战力偏低
              </span>
            ) : (
              <span className="shrink-0 text-jade-300">战力充足</span>
            )}
          </div>
          <div className="flex items-center justify-end gap-1.5">
            <SealButton
              variant="secondary"
              onClick={onFormation}
              className="px-2.5"
              aria-label="前往布阵"
            >
              <Grid3X3 size={15} aria-hidden="true" />
              布阵
            </SealButton>
            <button
              type="button"
              data-testid="replay-btn"
              onClick={() => onReplay(stage.stageId)}
              disabled={!selectedReplayId || anyPending}
              aria-label={selectedReplayId ? '回放最近战报' : '暂无可回放战报'}
              title="回放最近战报"
              className={`inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-gold-100 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
            >
              <Play size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              data-testid="sweep-btn"
              onClick={() => onSweep(stage.stageId)}
              disabled={!stageCleared || stageLocked || anyPending}
              aria-label={sweeping ? '正在扫荡' : '扫荡关卡'}
              title="扫荡关卡"
              className={`inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-white/[0.05] text-jade-300 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-35 ${FOCUS_RING}`}
            >
              <Zap size={16} aria-hidden="true" />
            </button>
            <SealButton
              data-testid="challenge-btn"
              loading={challenging}
              loadingLabel="出战中…"
              disabled={stageLocked || !staminaEnough || anyPending}
              onClick={() => onChallenge(stage.stageId)}
              className="min-w-[92px] flex-1"
            >
              <Swords size={16} aria-hidden="true" />
              {stageCleared ? '再战' : '出征'}
            </SealButton>
          </div>
        </div>
      }
    >
      <div data-testid="stage-detail" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 text-[12px] text-mist-300">
            <Trophy size={13} className="text-gold-300" aria-hidden="true" />
            <span>
              第{stage.chapter}章 · 第{stage.index}关
            </span>
            <span
              className={`shrink-0 rounded-full border px-2 py-px text-[12px] font-semibold ${difficulty.className}`}
            >
              {difficulty.label}
            </span>
          </div>
          {stageCleared ? <StageStars count={selectedStars} size={13} /> : null}
        </div>

        <StatLine
          label={`推战 ${formatNumber(stage.recommendedPower)}`}
          value={`我方 ${formatNumber(combatPower)}`}
          delta={
            powerGap === 0
              ? undefined
              : {
                  direction: powerGap > 0 ? 'increase' : 'decrease',
                  value: formatNumber(Math.abs(powerGap)),
                }
          }
          className="py-1"
        />

        <section aria-labelledby="briefing-enemies-title">
          <div className="flex items-center justify-between gap-2">
            <h4
              id="briefing-enemies-title"
              className="text-[13px] font-semibold text-gold-100"
            >
              守关敌将
            </h4>
            <span className="text-[12px] tabular-nums text-mist-500">
              共 {stage.enemies.length} 将
            </span>
          </div>
          <div className="scrollbar-none mt-0.5 flex overflow-x-auto">
            {stage.enemies.map((enemy) => (
              <EnemyRibbonItem
                key={`${enemy.slot}-${enemy.heroId}`}
                enemy={enemy}
                isBoss={stage.difficulty === 'BOSS'}
              />
            ))}
          </div>
        </section>

        <section aria-label="关卡掉落" className="grid grid-cols-1 gap-0.5">
          <RewardLine label="首通奖励" rewards={stage.firstClearRewards} />
          <RewardLine label="常规掉落" rewards={stage.normalRewards} />
        </section>
      </div>
    </FloatingDrawer>
  );
}
