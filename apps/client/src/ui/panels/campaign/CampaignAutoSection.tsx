/**
 * Wave 6A · T6A-1 主线自动征战托管任务列表（纯展示组件，可 SSR 直测）。
 */
import {
  CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND,
  CAMPAIGN_AUTO_INTERVAL_SEC,
  type CampaignAutoStatus,
  type CampaignAutoTask,
} from '@js/shared';
import { formatCountdown, formatNumber, formatRewards, formatPercent } from '../../../lib/format';
import { SealButton } from '../../kit';

const STATUS_META: Record<CampaignAutoStatus, { label: string; badgeClass: string }> = {
  RUNNING: { label: '托管中', badgeClass: 'border-jade-300/50 bg-jade-500/20 text-jade-300' },
  IDLE: { label: '已停止', badgeClass: 'border-mist-300/40 bg-mist-500/15 text-mist-300' },
  FINISHED: { label: '已完成', badgeClass: 'border-gold-300/50 bg-gold-500/20 text-gold-200' },
};

export interface CampaignAutoSectionProps {
  tasks: readonly CampaignAutoTask[];
  stamina: number;
  maxStamina: number;
  gold: number;
  /** 服务端时间戳（毫秒），用于推导倒计时基准。 */
  serverTime: number;
  /** 本地平滑 tick 后的时钟（毫秒），缺省等同 serverTime。 */
  clockMs?: number;
  intervalSec?: number;
  finishGoldPerRound?: number;
  /** 关卡 ID → 每轮体力消耗，来自关卡配置表。 */
  staminaCostByStage?: Readonly<Record<string, number>>;
  loading?: boolean;
  busyStageId?: string | null;
  confirmingStopStageId?: string | null;
  lastActionText?: string | null;
  onRefresh?: (stageId: string) => void;
  onStop?: (stageId: string) => void;
  onConfirmStop?: (stageId: string) => void;
  onCancelStop?: () => void;
  onFinish?: (stageId: string) => void;
}

export function CampaignAutoSection({
  tasks,
  stamina,
  maxStamina,
  gold,
  serverTime,
  clockMs,
  intervalSec = CAMPAIGN_AUTO_INTERVAL_SEC,
  finishGoldPerRound = CAMPAIGN_AUTO_FINISH_GOLD_PER_ROUND,
  staminaCostByStage = {},
  loading = false,
  busyStageId = null,
  confirmingStopStageId = null,
  lastActionText = null,
  onRefresh,
  onStop,
  onConfirmStop,
  onCancelStop,
  onFinish,
}: CampaignAutoSectionProps) {
  const now = clockMs ?? serverTime;
  const runningCount = tasks.filter((task) => task.status === 'RUNNING').length;

  return (
    <section
      data-testid="campaign-auto-section"
      className="pointer-events-auto rounded-2xl border border-gold-300/35 bg-ink-950/90 p-3 text-mist-100 shadow-[0_12px_40px_rgba(0,0,0,0.45)] backdrop-blur-md"
      aria-label="托管任务"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gold-300/20 pb-2">
        <div className="flex items-center gap-2">
          <span className="text-[14px] font-bold text-gold-200">托管任务</span>
          <span className="rounded-full border border-jade-300/40 bg-jade-500/15 px-2 py-0.5 text-[12px] text-jade-300">
            托管中 {runningCount}
          </span>
        </div>
        <span className="text-[12px] text-mist-300">
          体力 {formatNumber(stamina)}/{formatNumber(maxStamina)} · 元宝 {formatNumber(gold)}
        </span>
      </div>

      <p className="mt-2 text-[12px] leading-5 text-mist-300">
        每 {intervalSec} 秒自动结算 1 轮；体力不足时暂停结算，恢复后继续。
      </p>

      {lastActionText ? (
        <p
          data-testid="campaign-auto-action-text"
          className="mt-2 rounded-lg border border-jade-300/35 bg-jade-500/10 px-2 py-1.5 text-[12px] leading-5 text-jade-300"
        >
          {lastActionText}
        </p>
      ) : null}

      {loading ? (
        <p className="mt-3 text-[12px] text-gold-300">正在加载托管任务…</p>
      ) : tasks.length === 0 ? (
        <p className="mt-3 text-[12px] leading-5 text-mist-300">
          暂无托管任务，三星通关关卡后可在关卡简报中开启自动征战。
        </p>
      ) : (
        <div className="mt-2 flex flex-col gap-2">
          {tasks.map((task) => {
            const meta = STATUS_META[task.status];
            const isRunning = task.status === 'RUNNING';
            const busy = busyStageId !== null;
            const staminaCost = staminaCostByStage[task.stageId] ?? 0;
            const pausedByStamina = isRunning && staminaCost > 0 && stamina < staminaCost;
            const goldCost = task.remainingCount * finishGoldPerRound;
            const staminaCostTotal = task.remainingCount * staminaCost;
            const insufficientGold = gold < goldCost;
            const insufficientStamina = stamina < staminaCostTotal;
            const canFinish = isRunning && task.remainingCount > 0 && !insufficientGold && !insufficientStamina;
            const canRefresh = isRunning;
            const canStop = isRunning;
            const confirmingStop = confirmingStopStageId === task.stageId;
            const remainingMs = task.nextTickAt == null ? 0 : Math.max(0, task.nextTickAt - now);
            const progress = task.targetCount > 0 ? formatPercent(task.completedCount / task.targetCount) : '0%';

            return (
              <article
                key={task.stageId}
                data-testid={`campaign-auto-task-${task.stageId}`}
                data-status={task.status}
                className="rounded-xl border border-gold-300/25 bg-ink-900/75 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-[14px] font-bold text-gold-100">{task.stageName}</h3>
                    <span className="text-[12px] text-mist-300">
                      进度 {task.completedCount}/{task.targetCount}（{progress}） · 剩余 {task.remainingCount} 轮
                    </span>
                  </div>
                  <span
                    data-testid={`campaign-auto-status-${task.stageId}`}
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[12px] font-semibold ${meta.badgeClass}`}
                  >
                    {meta.label}
                  </span>
                </div>

                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-ink-700">
                  <div
                    className="h-full rounded-full bg-jade-400"
                    style={{ width: progress }}
                    aria-hidden="true"
                  />
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-mist-300">
                  {isRunning ? (
                    pausedByStamina ? (
                      <span data-testid={`campaign-auto-countdown-${task.stageId}`} className="text-cinnabar-400">
                        体力不足暂停中（单轮需 {staminaCost} 体力）
                      </span>
                    ) : (
                      <span data-testid={`campaign-auto-countdown-${task.stageId}`}>
                        下次结算 {formatCountdown(remainingMs)}（{task.intervalSec || intervalSec} 秒/轮）
                      </span>
                    )
                  ) : task.status === 'FINISHED' ? (
                    <span>全部轮次已完成</span>
                  ) : (
                    <span>已停止托管，剩余次数已取消且不扣剩余体力</span>
                  )}
                  <span>
                    累计已获奖励：{formatRewards(task.pendingRewards)}
                  </span>
                </div>

                {isRunning ? (
                  <div className="mt-1.5 text-[12px] leading-5 text-mist-300">
                    <span>
                      元宝立即完成需 {formatNumber(goldCost)} 元宝 · {formatNumber(staminaCostTotal)} 体力
                    </span>
                    {insufficientGold || insufficientStamina ? (
                      <span className="ml-2 text-cinnabar-400">
                        {insufficientGold ? '元宝不足' : ''}
                        {insufficientGold && insufficientStamina ? '、' : ''}
                        {insufficientStamina ? '体力不足' : ''}
                      </span>
                    ) : null}
                  </div>
                ) : null}

                {confirmingStop ? (
                  <div className="mt-2 rounded-lg border border-cinnabar-400/45 bg-cinnabar-500/10 p-2">
                    <p className="text-[12px] leading-5 text-cinnabar-400">
                      确认停止托管？已到期轮次会先结算，剩余次数取消且不扣剩余体力。
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <SealButton
                        variant="secondary"
                        className="min-h-[36px] px-3 text-[12px]"
                        disabled={busy}
                        data-testid={`campaign-auto-confirm-stop-${task.stageId}`}
                        onClick={() => onConfirmStop?.(task.stageId)}
                      >
                        确认停止
                      </SealButton>
                      <SealButton
                        variant="ghost"
                        className="min-h-[36px] px-3 text-[12px]"
                        onClick={() => onCancelStop?.()}
                      >
                        取消
                      </SealButton>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <SealButton
                      variant="secondary"
                      className="min-h-[36px] px-3 text-[12px]"
                      disabled={!canRefresh || busy}
                      data-testid={`campaign-auto-refresh-${task.stageId}`}
                      onClick={() => onRefresh?.(task.stageId)}
                    >
                      刷新结算
                    </SealButton>
                    <SealButton
                      variant="ghost"
                      className="min-h-[36px] border-cinnabar-400/35 px-3 text-[12px] text-cinnabar-400"
                      disabled={!canStop || busy}
                      title="停止托管：已到期轮次照常结算，取消剩余次数且不扣剩余体力"
                      data-testid={`campaign-auto-stop-${task.stageId}`}
                      onClick={() => onStop?.(task.stageId)}
                    >
                      停止托管（不扣剩余体力）
                    </SealButton>
                    <SealButton
                      variant="primary"
                      className="min-h-[36px] px-3 text-[12px]"
                      disabled={!canFinish || busy}
                      data-testid={`campaign-auto-finish-${task.stageId}`}
                      onClick={() => onFinish?.(task.stageId)}
                    >
                      元宝立即完成
                    </SealButton>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
