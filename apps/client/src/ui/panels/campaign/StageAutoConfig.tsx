/**
 * Wave 6A · T6A-1 关卡简报内的「自动征战托管」开通入口（纯展示组件）。
 */
import { CAMPAIGN_AUTO_INTERVAL_SEC, type CampaignAutoTask } from '@js/shared';
import { formatDurationText, formatNumber } from '../../../lib/format';
import { QuantityStepper, SealButton } from '../../kit';

export const CAMPAIGN_AUTO_DEFAULT_COUNT = 5;
export const CAMPAIGN_AUTO_REQUIRED_STARS = 3;
export const CAMPAIGN_AUTO_MAX_COUNT = 100;

export interface StageAutoConfigProps {
  stageId: string;
  staminaCost: number;
  stamina: number;
  count: number;
  intervalSec?: number;
  stageCleared?: boolean;
  selectedStars?: number;
  starting?: boolean;
  runningTask?: CampaignAutoTask | null;
  onCountChange?: (count: number) => void;
  onStart?: (stageId: string, count: number) => void;
}

export function StageAutoConfig({
  stageId,
  staminaCost,
  stamina,
  count,
  intervalSec = CAMPAIGN_AUTO_INTERVAL_SEC,
  stageCleared = false,
  selectedStars = 0,
  starting = false,
  runningTask = null,
  onCountChange,
  onStart,
}: StageAutoConfigProps) {
  const safeCount = Math.max(1, Math.min(CAMPAIGN_AUTO_MAX_COUNT, Math.round(count)));
  const unlocked = stageCleared && selectedStars >= CAMPAIGN_AUTO_REQUIRED_STARS;
  const alreadyRunning = runningTask?.status === 'RUNNING';
  const totalStamina = staminaCost * safeCount;
  const insufficientStamina = stamina < staminaCost;

  const updateCount = (next: number): void => {
    onCountChange?.(Math.max(1, Math.min(CAMPAIGN_AUTO_MAX_COUNT, Math.round(next))));
  };

  return (
    <section
      data-testid="stage-auto-config"
      className="mt-3 rounded-xl border border-gold-300/30 bg-ink-900/65 p-3"
      aria-label="自动征战托管"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[14px] font-bold text-gold-200">自动征战托管</h3>
        <span className="text-[12px] text-mist-300">{intervalSec} 秒/轮</span>
      </div>

      {!unlocked ? (
        <div className="mt-2">
          <p data-testid="stage-auto-gate" className="text-[12px] leading-5 text-mist-300">
            三星通关后可开启自动征战托管（当前 {selectedStars}/{CAMPAIGN_AUTO_REQUIRED_STARS} 星）
          </p>
          <SealButton
            variant="secondary"
            className="mt-2 min-h-[36px] px-3 text-[12px]"
            disabled
            data-testid="stage-auto-start"
          >
            开启托管
          </SealButton>
        </div>
      ) : (
        <div className="mt-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-mist-300">托管轮次（1~100）</span>
            <QuantityStepper
              value={safeCount}
              min={1}
              max={CAMPAIGN_AUTO_MAX_COUNT}
              showSlider={false}
              showMaxButton={false}
              onChange={updateCount}
              ariaLabel="托管轮次"
              testId="stage-auto-count"
              tone="stage"
              className="flex-1"
            />
          </div>

          <p className="mt-2 text-[12px] leading-5 text-mist-300">
            每轮消耗 {formatNumber(staminaCost)} 体力 · 预计总消耗 {formatNumber(totalStamina)} 体力（当前{' '}
            {formatNumber(stamina)}）
          </p>
          <p className="mt-1 text-[12px] leading-5 text-mist-300">
            共 {safeCount} 轮 · 每 {intervalSec} 秒结算 1 轮 · 预计约 {formatDurationText(safeCount * intervalSec)}
          </p>
          {insufficientStamina ? (
            <p className="mt-1 text-[12px] text-cinnabar-400">当前体力不足首轮结算，开启后请及时补充体力</p>
          ) : null}
          {alreadyRunning ? (
            <p data-testid="stage-auto-running" className="mt-1 text-[12px] text-jade-300">
              该关卡托管中（已完成 {runningTask?.completedCount}/{runningTask?.targetCount} 轮），可在「托管任务」查看进度
            </p>
          ) : null}

          <SealButton
            variant="primary"
            className="mt-2 min-h-[38px] px-4 text-[12px]"
            disabled={alreadyRunning || starting}
            loading={starting}
            loadingLabel="开启中…"
            data-testid="stage-auto-start"
            onClick={() => onStart?.(stageId, safeCount)}
          >
            开启托管
          </SealButton>
        </div>
      )}
    </section>
  );
}
