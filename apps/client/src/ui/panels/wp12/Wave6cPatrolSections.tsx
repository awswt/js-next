/**
 * Wave 6C · T6C-1 巡查槽位扩展 + 练功房特训 / 特训符兑换（纯展示组件与状态推导）。
 *
 * - 所有价格、已购槽位、每日免费次数、特训符余额均来自服务端权威状态
 *   （/wp12/patrol 的 patrolSlots / training 字段与 /wp12/training/state），前端只做展示与意图发送。
 * - 不引入新依赖，不改变面板既有样式基线；WebView110 兼容（无 table 布局 / color-mix / :has / dvh）。
 * - 导出纯函数供单测覆盖禁用态与按钮文案，不依赖 jsdom。
 */
import { Check, Coins, Lock, Sparkles, Swords } from 'lucide-react';
import type {
  Wave6cPatrolSlotTierView,
  Wave6cPatrolSlotsView,
  Wave6cTrainingState,
} from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { FOCUS_RING } from '../../lib/styles';

const CARD = 'rounded-lg border border-gold-300/22 bg-[rgba(17,26,42,0.72)] p-2.5';
const BTN =
  'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-gold-300/40 bg-[rgba(242,213,143,0.12)] px-3 text-[13px] font-semibold text-gold-100 transition-[background-color,border-color,transform] duration-150 hover:border-gold-200 hover:bg-[rgba(242,213,143,0.2)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:scale-100';
const BTN_GHOST =
  'inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-mist-300/25 bg-white/5 px-3 text-[13px] font-medium text-mist-100 transition-[background-color,border-color] duration-150 hover:border-gold-300/50 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none';
const CHIP =
  'inline-flex items-center gap-1 rounded-full border border-gold-300/25 bg-ink-950/50 px-2.5 py-1 text-[12px] text-mist-200';

export interface PatrolSlotActionState {
  /** 档位状态短文案：已开启 / 可购买 / 未解锁 */
  statusText: string;
  /** 档位主按钮文案 */
  actionLabel: string;
  /** 主按钮是否禁用（进入确认态或忙碌态时主按钮禁用，由内联确认按钮发起购买） */
  disabled: boolean;
  /** 是否处于内联二次确认态 */
  confirming: boolean;
}

/**
 * 推导巡查槽位档位的行动态。
 * - 已开档位（owned）：不可再次购买（// ref: T6C-1「重复购买→冲突」；旧档位不提供入口）。
 * - 未解锁档位（locked，越档）：禁用，必须按档位递增（// ref: T6C-1「必须按档位递增购买」）。
 * - 可购档位（next）：铜钱不足时禁用并提示；点击后先进入内联确认，再提交购买。
 */
export function patrolSlotActionState(
  tier: Wave6cPatrolSlotTierView,
  opts: { busy: boolean; confirmOpen: boolean; affordable: boolean | null },
): PatrolSlotActionState {
  if (tier.owned) {
    return { statusText: '已开启', actionLabel: '已开启', disabled: true, confirming: false };
  }
  if (tier.status === 'locked' || !tier.next) {
    return { statusText: '未解锁', actionLabel: '需先开启上一档', disabled: true, confirming: false };
  }
  if (opts.busy) {
    return {
      statusText: '可购买',
      actionLabel: '处理中…',
      disabled: true,
      confirming: opts.confirmOpen,
    };
  }
  if (opts.affordable === false) {
    return { statusText: '可购买', actionLabel: '货币不足', disabled: true, confirming: false };
  }
  if (opts.confirmOpen) {
    return { statusText: '可购买', actionLabel: '待确认', disabled: true, confirming: true };
  }
  return { statusText: '可购买', actionLabel: '立即购买', disabled: false, confirming: false };
}

/**
 * 判断当前钱包是否足够支付该档位（只对已知的铜钱 / 灵气做前端预判；其它货币交给服务端权威校验）。
 * 返回 null 表示无法在前端判断，不禁用按钮。
 */
export function patrolSlotAffordable(
  tier: Pick<Wave6cPatrolSlotTierView, 'cost'>,
  view: Pick<Wave6cPatrolSlotsView, 'currency'>,
  wallet: { copper: number; spirit: number },
): boolean | null {
  if (view.currency === 'copper') return wallet.copper >= tier.cost;
  if (view.currency === 'spirit') return wallet.spirit >= tier.cost;
  return null;
}

export interface TrainingActionState {
  freeHint: string;
  talismanHint: string;
  exchangeDisabled: boolean;
  exchangeLabel: string;
  exchangeMax: number;
}

/**
 * 推导练功房训练规则提示 / 特训符兑换按钮态。
 * - 练功房训练入口在「武将 → 练功房」（POST /heroes/:id/training），每日前 freePerDay 次免费，
 *   免费次数用尽后每次消耗 perTrainingCost 张特训符，不足由服务端 INSUFFICIENT_RESOURCES 拒绝
 *   （// ref: T6C-2 第 3 条 / D3 练功房训练入口消耗规则）。
 * - 兑换按 1 份 = costAmount 战魂 → receive 张特训符，单次最多 maxPerCall 份（// ref: wave6c-patrol.json trainingTalisman.exchange）。
 */
export function trainingActionState(training: Wave6cTrainingState, busy: boolean): TrainingActionState {
  const freeHint =
    training.freeRemaining > 0
      ? `今日免费特训剩余 ${training.freeRemaining}/${training.freePerDay} 次`
      : training.freePerDay > 0
        ? `今日免费特训 ${training.freeUsed}/${training.freePerDay} 次已用完`
        : '今日无免费特训次数';
  const talismanHint = `持有${training.talismanName} ${training.talismanOwned} 张（每次训练消耗 ${training.perTrainingCost} 张）`;

  const ex = training.exchange;
  const exchangeMax =
    ex.costAmount > 0
      ? Math.max(0, Math.min(ex.maxPerCall, Math.floor(ex.currencyOwned / ex.costAmount)))
      : 0;
  const exchangeDisabled = busy || exchangeMax < 1;
  const exchangeLabel =
    exchangeMax >= 1
      ? `兑换${training.talismanName} ×${ex.receive}（${formatNumber(ex.costAmount)} ${ex.costCurrencyLabel}）`
      : `${ex.costCurrencyLabel}不足（需 ${formatNumber(ex.costAmount)}，持有 ${formatNumber(ex.currencyOwned)}）`;
  return { freeHint, talismanHint, exchangeDisabled, exchangeLabel, exchangeMax };
}

export interface Wp12PatrolSlotsSectionProps {
  slots: Wave6cPatrolSlotsView;
  wallet: { copper: number; spirit: number };
  busy: boolean;
  /** 当前展开内联确认的档位（null 表示未确认） */
  confirmSlot: number | null;
  onRequestBuy: (slot: number) => void;
  onConfirmBuy: (slot: number) => void;
  onCancelBuy: () => void;
}

export function Wp12PatrolSlotsSection({
  slots,
  wallet,
  busy,
  confirmSlot,
  onRequestBuy,
  onConfirmBuy,
  onCancelBuy,
}: Wp12PatrolSlotsSectionProps) {
  const nextTier = slots.tiers.find((tier) => tier.next) ?? null;
  return (
    <section className={CARD} data-testid="wp12-patrol-slots" aria-label="巡查槽位扩展">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-[15px] font-semibold text-gold-100">巡查槽位扩展</h3>
        <div className="flex flex-wrap gap-1.5">
          <span className={CHIP} data-testid="wp12-patrol-slots-current">
            {slots.dailyLimitEnabled || slots.purchasedSlot !== null
              ? `每日巡查派发上限 ${slots.currentSlots} 次`
              : '未购扩展槽位：每日派发不限次数'}
          </span>
          {slots.dailyLimitEnabled ? (
            <>
              <span className={CHIP} data-testid="wp12-patrol-slots-used">
                今日已派发 {slots.dispatchesUsedToday}/{slots.currentSlots}
              </span>
              <span className={CHIP} data-testid="wp12-patrol-slots-remaining">
                今日剩余 {slots.dispatchesRemainingToday} 次
              </span>
            </>
          ) : null}
        </div>
      </div>
      <p className="mb-2 text-[12px] leading-5 text-mist-400">
        基础槽位 {slots.baseSlots} 档；按档位依次购买、立即生效，每档提升每日巡查派发上限。
        {slots.purchasedSlot !== null ? `已购至 +${slots.purchasedSlot} 档。` : '尚未购买扩展槽位。'}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {slots.tiers.map((tier) => {
          const confirming = confirmSlot === tier.slot && tier.next === true;
          const action = patrolSlotActionState(tier, {
            busy,
            confirmOpen: confirming,
            affordable: patrolSlotAffordable(tier, slots, wallet),
          });
          return (
            <div
              key={tier.slot}
              data-testid={`wp12-patrol-slot-tier-${tier.slot}`}
              data-status={tier.status}
              className={`rounded-md border px-2.5 py-2 ${
                tier.owned
                  ? 'border-gold-300/45 bg-[rgba(242,213,143,0.08)]'
                  : tier.next
                    ? 'border-gold-300/30 bg-ink-950/45'
                    : 'border-mist-300/15 bg-ink-950/30'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] font-semibold text-mist-100">
                  {tier.owned ? (
                    <Check size={14} className="shrink-0 text-gold-200" aria-hidden="true" />
                  ) : tier.next ? (
                    <Swords size={14} className="shrink-0 text-gold-200" aria-hidden="true" />
                  ) : (
                    <Lock size={14} className="shrink-0 text-mist-500" aria-hidden="true" />
                  )}
                  <span className="truncate">槽位 +{tier.slot}</span>
                </span>
                <span className="shrink-0 text-[12px] tabular-nums text-gold-200">
                  {formatNumber(tier.cost)} {slots.currencyLabel}
                </span>
              </div>
              <div className="mt-1 text-[12px] leading-5 text-mist-300">
                效果：每日巡查派发上限提升至 {tier.slot} 次
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <span
                  className="text-[12px] text-mist-400"
                  data-testid={`wp12-patrol-slot-status-${tier.slot}`}
                >
                  {action.statusText}
                </span>
                {confirming && tier.next ? (
                  <span className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      data-testid={`wp12-patrol-slot-cancel-${tier.slot}`}
                      className={`${BTN_GHOST} px-2.5 ${FOCUS_RING}`}
                      disabled={busy}
                      onClick={onCancelBuy}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      data-testid={`wp12-patrol-slot-confirm-${tier.slot}`}
                      className={`${BTN} px-2.5 ${FOCUS_RING}`}
                      disabled={busy}
                      onClick={() => onConfirmBuy(tier.slot)}
                    >
                      {busy
                        ? '购买中…'
                        : `确认购买 · ${formatNumber(tier.cost)} ${slots.currencyLabel}`}
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    data-testid={`wp12-patrol-slot-buy-${tier.slot}`}
                    className={`${tier.next ? BTN : BTN_GHOST} px-2.5 ${FOCUS_RING}`}
                    disabled={action.disabled}
                    onClick={() => {
                      if (tier.next === true) onRequestBuy(tier.slot);
                    }}
                  >
                    {action.actionLabel}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {nextTier ? (
        <p className="mt-2 text-[12px] text-mist-400">
          下一档：槽位 +{nextTier.slot}，需 {formatNumber(nextTier.cost)} {slots.currencyLabel}
        </p>
      ) : (
        <p className="mt-2 text-[12px] text-gold-200">全部巡查槽位档位已开启。</p>
      )}
    </section>
  );
}

export interface Wp12TrainingSectionProps {
  training: Wave6cTrainingState;
  busy: boolean;
  onExchange: () => void;
}

export function Wp12TrainingSection({
  training,
  busy,
  onExchange,
}: Wp12TrainingSectionProps) {
  const action = trainingActionState(training, busy);
  return (
    <section className={CARD} data-testid="wp12-patrol-training" aria-label="练功房特训符规则">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-[15px] font-semibold text-gold-100">
          练功房特训 · {training.talismanName}
        </h3>
        <div className="flex flex-wrap gap-1.5">
          <span className={CHIP} data-testid="wp12-training-talisman">
            {training.talismanName} ×{training.talismanOwned}
          </span>
          <span className={CHIP} data-testid="wp12-training-free">
            今日免费 {training.freeUsed}/{training.freePerDay}（剩余 {training.freeRemaining}）
          </span>
          <span className={CHIP}>战魂（修为）{formatNumber(training.practiceBalance)}</span>
        </div>
      </div>
      <p className="mb-2 break-words text-[12px] leading-5 text-mist-400">{training.talismanDesc}</p>
      <p className="mb-2 text-[12px] leading-5 text-mist-300" data-testid="wp12-training-rule">
        练功房训练请前往「武将 → 练功房」：每日前 {training.freePerDay} 次训练 0 消耗，此后每次训练消耗{' '}
        {training.perTrainingCost} 张{training.talismanName}，不足时服务端拒绝本次训练。
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2 rounded-md border border-gold-300/25 bg-ink-950/40 p-2.5">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-mist-100">
            <Sparkles size={14} className="shrink-0 text-gold-200" aria-hidden="true" />
            训练规则
          </div>
          <div className="text-[12px] text-mist-300" data-testid="wp12-training-free-hint">
            {action.freeHint} · {action.talismanHint}
          </div>
          <div className="text-[12px] leading-5 text-mist-400" data-testid="wp12-training-entry-hint">
            入口：武将 → 练功房（每次训练按免费次数 / 特训符规则结算）
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-2 rounded-md border border-mist-300/20 bg-ink-950/40 p-2.5">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold text-mist-100">
            <Coins size={14} className="shrink-0 text-gold-200" aria-hidden="true" />
            兑换{training.talismanName}
          </div>
          <div className="text-[12px] text-mist-300" data-testid="wp12-training-exchange-hint">
            1 张{training.talismanName} = {formatNumber(training.exchange.costAmount)}{' '}
            {training.exchange.costCurrencyLabel}；单次最多兑换 {training.exchange.maxPerCall} 次（每次{' '}
            {training.exchange.receive} 张），当前最多可兑 {action.exchangeMax} 次。
          </div>
          <button
            type="button"
            data-testid="wp12-training-exchange"
            className={`${BTN_GHOST} w-full ${FOCUS_RING}`}
            disabled={action.exchangeDisabled}
            onClick={onExchange}
          >
            {busy ? '处理中…' : action.exchangeLabel}
          </button>
        </div>
      </div>
    </section>
  );
}
