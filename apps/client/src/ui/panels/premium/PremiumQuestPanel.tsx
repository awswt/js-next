/**
 * Wave 6C · T6C-8 高级招募任务线面板（明月 / 赵云）。
 * - 双页签：明月（general_template 22，3 步）与赵云（general_template 69，5 步）。
 * - 服务端权威：推进扣条件、元宝领取扣费与发奖、紫将里程碑领取全部由 /api/v1/premium-quests/* 裁决。
 * - 本组件独立可注入 api / initialState，便于单元测试静态渲染各状态。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Award, Gift, RefreshCw } from 'lucide-react';
import type {
  PremiumQuestActionResponse,
  PremiumQuestLineId,
  PremiumQuestLineState,
  PremiumQuestStateResponse,
  PremiumQuestStep,
  Reward,
} from '@js/shared';
import {
  premiumQuestsApi,
  type PremiumQuestsApi,
} from '../../../net/premium-quests-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton, StageShell, type StageTab } from '../../kit';

const CARD = 'rounded-2xl border border-gold-300/22 bg-ink-950/48 p-3';

type BusyKind = 'advance' | 'gold' | 'claim';

/**
 * 原版元宝直领 VIP 门槛：
 * - 明月：`js-origin/source/Assembly-CSharp/PremiumUI.cs:5854` 元宝按钮 `VIPLEVEL >= 3`；
 * - 赵云：`PremiumUI.cs:3443` / `:3457` 元宝按钮 `VIPLEVEL >= 5`。
 */
const PREMIUM_GOLD_REQUIRED_VIP: Readonly<Record<PremiumQuestLineId, number>> = {
  mingyue: 3,
  zhaoyun: 5,
};

export interface PremiumQuestPanelProps {
  /** 可注入 API（单测/Storybook 用）；默认走真实 REST 客户端。 */
  api?: PremiumQuestsApi;
  /** 预置状态：传入即跳过首屏加载（且不触发网络）。 */
  initialState?: PremiumQuestStateResponse;
  /** 初始页签（默认明月线）。 */
  initialLine?: PremiumQuestLineId;
  /** 预置错误提示（单测/Storybook 展示错误态用）。 */
  initialError?: string | null;
  /** 生效 VIP 等级（服务端按 vip 成长值计算后下发/客户端玩家快照）；缺省读 player-store。 */
  vipLevel?: number;
  /** 关闭钩子；默认调用全局 closeModal。 */
  onClose?: () => void;
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message.trim().length > 0
    ? error.message.trim()
    : '操作失败，请稍后重试';
}

export function formatQuestNumber(value: number): string {
  return String(Math.max(0, Math.floor(value))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function formatQuestReward(reward: Reward): string {
  const label = reward.currencyLabel ?? reward.currencyId ?? reward.itemId ?? reward.type;
  return `${label} ×${formatQuestNumber(reward.amount)}`;
}

function formatClaimTime(epochMs: number): string {
  const date = new Date(epochMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function requirementText(step: PremiumQuestStep): string {
  const label = step.needLabel.trim();
  return label.length > 0 ? label : '无条件';
}

function awardText(step: PremiumQuestStep): string {
  return step.awardLabel;
}

function stepStatusLabel(stepIndex: number, line: PremiumQuestLineState): 'done' | 'current' | 'locked' {
  if (stepIndex < line.currentStep) return 'done';
  if (stepIndex === line.currentStep && !line.completed) return 'current';
  return 'locked';
}

const STATUS_TEXT: Record<'done' | 'current' | 'locked', string> = {
  done: '已完成',
  current: '进行中',
  locked: '未解锁',
};

export function PremiumQuestPanel({
  api = premiumQuestsApi,
  initialState,
  initialLine = 'mingyue',
  initialError = null,
  vipLevel: vipLevelProp,
  onClose,
}: PremiumQuestPanelProps = {}) {
  const closeModal = useUiStore((state) => state.closeModal);
  const storeVipLevel = usePlayerStore((state) => state.snapshot?.player.vipLevel ?? 0);
  const vipLevel = vipLevelProp ?? storeVipLevel;
  const [state, setState] = useState<PremiumQuestStateResponse | null>(initialState ?? null);
  const [activeLine, setActiveLine] = useState<PremiumQuestLineId>(initialLine);
  const [loading, setLoading] = useState(initialState === undefined);
  const [error, setError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState<BusyKind | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const aliveRef = useRef(true);
  const skipInitialLoad = initialState !== undefined;

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fresh = await api.getState();
      if (aliveRef.current) setState(fresh);
    } catch (err) {
      if (aliveRef.current) setError(messageOf(err));
    } finally {
      if (aliveRef.current) setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (skipInitialLoad) return;
    void load();
  }, [load, skipInitialLoad]);

  const line: PremiumQuestLineState | null =
    state?.lines.find((item) => item.line === activeLine) ?? state?.lines[0] ?? null;
  const currentStep: PremiumQuestStep | null =
    line && !line.completed ? (line.steps[line.currentStep] ?? null) : null;

  const tabs: StageTab[] =
    state && state.lines.length > 0
      ? state.lines.map((item) => ({
          key: item.line,
          label: item.title,
          testId: `premium-line-${item.line}`,
          badge: item.completed ? '已完成' : `${item.currentStep}/${item.steps.length}`,
        }))
      : [
          { key: 'mingyue', label: '明月', testId: 'premium-line-mingyue' },
          { key: 'zhaoyun', label: '赵云', testId: 'premium-line-zhaoyun' },
        ];

  const switchLine = (key: string) => {
    if (busy) return;
    setActiveLine(key as PremiumQuestLineId);
    setNotice(null);
    setError(null);
  };

  const run = async (kind: BusyKind, task: () => Promise<PremiumQuestActionResponse>) => {
    if (busy) return;
    setBusy(kind);
    setError(null);
    setNotice(null);
    try {
      const result = await task();
      if (!aliveRef.current) return;
      setState(result.state);
      const updated = result.state.lines.find((item) => item.line === result.line);
      const title = updated?.title ?? result.line;
      const progress = updated ? `${updated.currentStep}/${updated.steps.length}` : String(result.step);
      const rewardSuffix =
        result.rewards.length > 0
          ? `，获得：${result.rewards.map(formatQuestReward).join('、')}`
          : '';
      if (kind === 'advance') {
        setNotice(`「${title}」任务推进成功：当前进度 ${progress}${rewardSuffix}`);
      } else if (kind === 'gold') {
        setNotice(
          `「${title}」已消耗 ${formatQuestNumber(result.goldSpent)} 元宝完成本步：当前进度 ${progress}${rewardSuffix}`,
        );
      } else {
        setNotice(`账号级紫将里程碑奖励领取成功${rewardSuffix}`);
      }
    } catch (err) {
      if (aliveRef.current) setError(messageOf(err));
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  };

  const handleAdvance = () => {
    if (!line) return;
    const target = line.line;
    void run('advance', () => api.advance(target));
  };

  const handleGold = () => {
    if (!line) return;
    if (vipLevel < PREMIUM_GOLD_REQUIRED_VIP[line.line]) return;
    const target = line.line;
    void run('gold', () => api.gold(target));
  };

  const handleClaim = () => {
    if (!line) return;
    const target = line.line;
    void run('claim', () => api.claim(target));
  };

  const handleClose = () => {
    if (onClose) onClose();
    else closeModal();
  };

  let body: ReactNode;
  if (loading && !state) {
    body = (
      <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="premium-quest-panel">
        <div
          className="flex min-h-[120px] items-center justify-center gap-2 text-[13px] text-mist-200"
          role="status"
          data-testid="premium-loading"
        >
          <RefreshCw size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
          正在读取高级招募任务进度…
        </div>
      </div>
    );
  } else if (!state || !line) {
    body = (
      <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="premium-quest-panel">
        <div
          className="flex min-h-[140px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/12 px-3 py-4 text-center"
          data-testid="premium-empty"
        >
          <Gift size={22} className="text-gold-200/80" aria-hidden="true" />
          <p className="text-[13px] text-mist-200">暂未读取到高级招募任务线数据。</p>
          {error ? (
            <p className="max-w-full break-words text-[12px] text-rose-200" role="alert" data-testid="premium-error">
              {error}
            </p>
          ) : null}
          <SealButton
            variant="secondary"
            onClick={() => void load()}
            loading={loading}
            loadingLabel="加载中…"
            data-testid="premium-retry"
          >
            重新加载
          </SealButton>
        </div>
      </div>
    );
  } else {
    const milestone = state.purpleMilestone;
    const goldCost = currentStep?.goldCost ?? 0;
    const requiredVip = PREMIUM_GOLD_REQUIRED_VIP[line.line];
    const vipBlocked = vipLevel < requiredVip;
    const goldDisabled = busy !== null || !currentStep || goldCost <= 0 || vipBlocked;
    const advanceDisabled = busy !== null || !currentStep;
    const claimDisabled = busy !== null || !milestone.canClaim;
    const progressPercent =
      line.steps.length > 0
        ? Math.min(100, Math.max(0, Math.round((line.currentStep / line.steps.length) * 100)))
        : 0;

    body = (
      <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="premium-quest-panel" data-line={line.line}>
        <section className={`${CARD} space-y-2`} data-testid="premium-line-header">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="break-words text-[15px] font-bold text-gold-100">
                {line.generalName === line.title ? line.title : `${line.generalName} · ${line.title}`}
              </h3>
              <p className="mt-0.5 text-[12px] text-mist-300">
                {line.line === 'mingyue'
                  ? '22 明月（奖励 211 明月仙子/橙将形态）'
                  : '入口 69 赵云、最高可得 234 赵子龙'}
              </p>
              <p className="mt-0.5 text-[12px] text-mist-300">
                共 {line.steps.length} 步 · 武将 {line.generalName} · 当前进度第{' '}
                {Math.min(line.currentStep + 1, line.steps.length)} 步
              </p>
            </div>
            <span
              className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${
                line.completed
                  ? 'border-jade-300/45 bg-jade-400/15 text-jade-100'
                  : 'border-gold-300/35 bg-gold-300/12 text-gold-100'
              }`}
              data-testid="premium-line-status"
            >
              {line.completed ? '全部完成' : `${line.currentStep}/${line.steps.length}`}
            </span>
          </div>
          <div
            className="h-2 w-full overflow-hidden rounded-full border border-white/10 bg-ink-900/80"
            role="progressbar"
            aria-label={`${line.title}任务进度`}
            aria-valuemin={0}
            aria-valuemax={Math.max(1, line.steps.length)}
            aria-valuenow={line.currentStep}
            data-testid="premium-progress-bar"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-gold-400/80 to-gold-200 transition-[width] duration-500 motion-reduce:transition-none"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </section>

        {notice ? (
          <p
            className="mt-3 break-words rounded-xl border border-jade-300/35 bg-jade-400/12 px-3 py-2 text-[12px] leading-relaxed text-jade-100"
            role="status"
            aria-live="polite"
            data-testid="premium-notice"
          >
            {notice}
          </p>
        ) : null}
        {error ? (
          <p
            className="mt-3 break-words rounded-xl border border-rose-400/35 bg-rose-500/12 px-3 py-2 text-[12px] leading-relaxed text-rose-100"
            role="alert"
            data-testid="premium-error"
          >
            {error}
          </p>
        ) : null}

        <section className={`${CARD} mt-3 space-y-2`} data-testid="premium-current-step">
          <h4 className="text-[13px] font-semibold text-gold-100">当前步骤</h4>
          {currentStep ? (
            <>
              <div className="text-[12px] leading-relaxed text-mist-200">
                <div className="font-semibold text-mist-100">
                  第 {currentStep.index + 1} 步
                </div>
                <div className="mt-1 break-words">条件：{requirementText(currentStep)}</div>
                <div className="break-words">奖励：{awardText(currentStep)}</div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div className="min-w-0">
                  <SealButton
                    variant="primary"
                    className="w-full px-3"
                    onClick={handleAdvance}
                    disabled={advanceDisabled}
                    loading={busy === 'advance'}
                    loadingLabel="推进中…"
                    data-testid="premium-advance-btn"
                  >
                    <Award size={15} aria-hidden="true" />
                    推进任务
                  </SealButton>
                  <p className="mt-1 text-[11px] leading-snug text-mist-300">
                    满足本步条件后领取奖励并进入下一步，不可跳过或越序；条件不足时服务端会明确拒绝。
                  </p>
                </div>
                <div className="min-w-0">
                  <SealButton
                    variant="secondary"
                    className="w-full px-3"
                    onClick={handleGold}
                    disabled={goldDisabled}
                    loading={busy === 'gold'}
                    loadingLabel="支付中…"
                    data-testid="premium-gold-btn"
                  >
                    <Gift size={15} aria-hidden="true" />
                    {goldCost <= 0
                      ? '该步不可元宝领取'
                      : vipBlocked
                        ? `VIP${requiredVip} 解锁元宝领取`
                        : `元宝领取 · ${formatQuestNumber(goldCost)}`}
                  </SealButton>
                  <p className="mt-1 text-[11px] leading-snug text-mist-300">
                    {goldCost <= 0
                      ? '原表未配置元宝价格，本步只能按条件推进。'
                      : vipBlocked
                        ? `元宝直领需要 VIP${requiredVip}（当前 VIP${vipLevel}），可先按条件推进。`
                        : `消耗 ${formatQuestNumber(goldCost)} 元宝直接完成本步并领取奖励；每步仅可支付一次，余额不足会被拒绝。`}
                  </p>
                </div>
              </div>
            </>
          ) : (
            <p className="text-[12px] leading-relaxed text-mist-200">
              本线全部 {line.steps.length} 步已完成。
            </p>
          )}
        </section>

        <section className={`${CARD} mt-3 space-y-2`} data-testid="premium-steps-section">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[13px] font-semibold text-gold-100">任务步骤</h4>
            <span className="shrink-0 text-[11px] text-mist-300">
              已完成 {line.currentStep} / {line.steps.length}
            </span>
          </div>
          <ol className="space-y-2" data-testid="premium-steps">
            {line.steps.map((step) => {
              const status = stepStatusLabel(step.index, line);
              return (
                <li
                  key={step.questId}
                  className={`rounded-xl border px-2.5 py-2 ${
                    status === 'current'
                      ? 'border-gold-300/45 bg-gold-300/10'
                      : status === 'done'
                        ? 'border-jade-300/30 bg-jade-400/8'
                        : 'border-white/10 bg-white/[0.03]'
                  }`}
                  data-testid={`premium-step-${step.index}`}
                  data-status={status}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[12px] font-semibold text-mist-100">
                      第 {step.index + 1} 步
                    </span>
                    <span className="flex shrink-0 flex-wrap items-center gap-1">
                      {step.goldPaid ? (
                        <span className="rounded-full border border-gold-300/35 bg-gold-300/12 px-1.5 py-0.5 text-[10px] font-semibold text-gold-100">
                          元宝领取
                        </span>
                      ) : null}
                      <span
                        className={`rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${
                          status === 'done'
                            ? 'border-jade-300/40 bg-jade-400/14 text-jade-100'
                            : status === 'current'
                              ? 'border-gold-300/40 bg-gold-300/12 text-gold-100'
                              : 'border-white/12 bg-white/[0.04] text-mist-300'
                        }`}
                      >
                        {STATUS_TEXT[status]}
                      </span>
                    </span>
                  </div>
                  <div className="mt-1 break-words text-[11px] leading-relaxed text-mist-300">
                    <div>条件：{requirementText(step)}</div>
                    <div>奖励：{awardText(step)}</div>
                    <div className="flex flex-wrap gap-x-3">
                      {step.goldCost > 0 ? (
                        <span>元宝档：{formatQuestNumber(step.goldCost)} 元宝</span>
                      ) : (
                        <span>无元宝档</span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        <section className={`${CARD} mt-3 space-y-2`} data-testid="premium-purple-section">
          <div className="flex items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-gold-100">
              <Gift size={14} className="shrink-0 text-gold-200" aria-hidden="true" />
              紫将里程碑奖励（账号级）
            </h4>
            {milestone.claimedTiers > 0 ? (
              <span
                className="shrink-0 rounded-full border border-jade-300/45 bg-jade-400/15 px-2 py-0.5 text-[11px] font-bold text-jade-100"
                data-testid="premium-claimed-badge"
              >
                已领 {milestone.claimedTiers}/{milestone.totalTiers}
              </span>
            ) : null}
          </div>
          <p className="text-[11px] leading-snug text-mist-300" data-testid="premium-purple-owned">
            已拥有金将及以上武将（金/红/神，原版紫将及以上） {milestone.ownedEligibleGenerals} 名；每档需要拥有数量大于已领档位数，账号三档每档仅可领取一次。
          </p>
          {milestone.tiers.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5" data-testid="premium-purple-rewards">
              {[...milestone.tiers]
                .sort((a, b) => a.num - b.num)
                .map((tier) => (
                  <li
                    key={tier.num}
                    className={`rounded-full border px-2 py-0.5 text-[11px] ${
                      tier.claimed
                        ? 'border-jade-300/40 bg-jade-400/12 text-jade-100'
                        : 'border-gold-300/25 bg-white/[0.04] text-mist-200'
                    }`}
                    data-testid={`premium-purple-tier-${tier.num}`}
                    data-claimed={tier.claimed ? 'true' : 'false'}
                  >
                    第 {tier.num} 档：{tier.typeLabel} × {formatQuestNumber(tier.amount)}
                    {tier.claimed ? '（已领取）' : ''}
                  </li>
                ))}
            </ul>
          ) : null}
          <SealButton
            variant="secondary"
            className="w-full px-3"
            onClick={handleClaim}
            disabled={claimDisabled}
            loading={busy === 'claim'}
            loadingLabel="领取中…"
            data-testid="premium-claim-btn"
          >
            <Gift size={15} aria-hidden="true" />
            {milestone.allClaimed
              ? '紫将里程碑奖励已全部领取'
              : milestone.canClaim && milestone.nextNum !== null
                ? `领取第 ${milestone.nextNum} 档奖励`
                : '暂不可领取紫将里程碑奖励'}
          </SealButton>
          <p className="text-[11px] leading-snug text-mist-300" data-testid="premium-claim-hint">
            {milestone.allClaimed
              ? `全部 ${milestone.totalTiers} 档里程碑奖励已领取，不可重复领取。`
              : milestone.canClaim && milestone.nextNum !== null
                ? `可领取第 ${milestone.nextNum} 档：${milestone.nextTypeLabel ?? '里程碑奖励'} × ${formatQuestNumber(milestone.nextAmount)}。账号级每档仅一次，明月/赵云两线共用。`
                : `当前已领 ${milestone.claimedTiers} 档、拥有金将及以上武将 ${milestone.ownedEligibleGenerals} 名；拥有数量需大于已领档位数方可领取下一档。`}
          </p>
        </section>
      </div>
    );
  }

  return (
    <div className="h-full w-full bg-[radial-gradient(ellipse_at_50%_5%,rgba(242,213,143,0.14),rgba(8,16,31,0.94)_52%,rgba(4,9,20,0.98))] backdrop-blur-md">
      <StageShell
        title="高级招募任务线"
        subtitle="明月 · 赵云双线剧情任务，与账号级里程碑奖励"
        tabs={tabs}
        activeTab={line?.line ?? activeLine}
        onTabChange={switchLine}
        onClose={handleClose}
        className="[&_button]:min-h-[44px]"
        ariaLabel="高级招募任务线面板"
      >
        {body}
      </StageShell>
    </div>
  );
}

export default PremiumQuestPanel;
