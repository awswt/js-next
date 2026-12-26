import { useCallback, useEffect, useState } from 'react';
import {
  BadgeCent,
  CalendarClock,
  Check,
  Coins,
  Crown,
  Gift,
  Landmark,
  RefreshCw,
  Sparkles,
  Ticket,
  UsersRound,
} from 'lucide-react';
import type {
  P97LiveOpsStateResponse,
  P97OfferView,
  P97RawRewardView,
} from '@js/shared';
import { formatDateTime } from '../../../lib/format';
import { p97MonetizationEventsApi } from '../../../net/p97-monetization-events-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { PaymentGateNotice } from '../../components/PaymentGateNotice';
import { RewardIconRow, SealButton, StageShell } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';

export type LiveOpsTab =
  | 'first-recharge'
  | 'funds'
  | 'gift-bags'
  | 'groupon'
  | 'consume'
  | 'sp-general'
  | 'lottery';

export interface LiveOpsEventsPanelProps {
  initialTab?: LiveOpsTab;
  initialState?: P97LiveOpsStateResponse;
  /** 嵌入盛典活动中心时隐藏内层重复标题与关闭按钮。 */
  embedded?: boolean;
}

const TABS: ReadonlyArray<{ key: LiveOpsTab; label: string }> = [
  { key: 'first-recharge', label: '首单献礼' },
  { key: 'funds', label: '成长基金' },
  { key: 'gift-bags', label: '盛典礼匣' },
  { key: 'groupon', label: '全服团购' },
  { key: 'consume', label: '消费有礼' },
  { key: 'sp-general', label: '限时神将' },
  { key: 'lottery', label: '皇彩轮盘' },
];

const CARD =
  'rounded-2xl border border-gold-300/15 bg-ink-950/40 p-3 shadow-[0_10px_28px_rgba(0,0,0,0.16)]';
const CHIP =
  'inline-flex items-center gap-1 rounded-full border border-gold-300/20 bg-white/[0.05] px-2 py-1 text-[12px] text-mist-200';
const ACTION = `inline-flex min-h-[44px] items-center justify-center gap-1 rounded-lg border border-gold-300/35 bg-gold-300/10 px-3 text-[12px] font-semibold text-gold-100 hover:border-gold-200/75 hover:bg-gold-300/15 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/[0.03] disabled:text-mist-500 ${FOCUS_RING}`;

function formatRawRewards(rewards: readonly P97RawRewardView[]): string {
  if (rewards.length === 0) return '无固定奖励';
  return rewards
    .slice(0, 4)
    .map((reward) => `${reward.label}×${reward.amount}`)
    .join('、');
}

function reasonLabel(reason: string | undefined): string {
  if (!reason) return '';
  return ` · ${reason}`;
}

function formatLegacyTimestamp(value: number): string {
  const ms = value < 1_000_000_000_000 ? value * 1000 : value;
  const formatted = formatDateTime(ms);
  return formatted === '—' ? String(value) : formatted;
}

function OfferCard({
  offer,
  busyKey,
  onClaim,
}: {
  offer: P97OfferView;
  busyKey: string | null;
  onClaim: (offer: P97OfferView) => void;
}) {
  const key = `${offer.eventKey}:${offer.slotKey}`;
  const disabled = busyKey !== null || !offer.claimable || offer.claimed;
  return (
    <article className={CARD} data-testid={`p97-offer-${key}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h4 className="text-[14px] font-semibold text-gold-100">
              {offer.title.replace(/新版首充|原版/g, '盛典献礼')}
            </h4>
            {offer.paymentRequired ? (
              <span className={CHIP}>盛典典藏</span>
            ) : (
              <span className={`${CHIP} border-jade-300/35 text-jade-200`}>游戏内可领</span>
            )}
          </div>
          {offer.description ? (
            <p className="mt-1 text-[12px] leading-5 text-mist-300">
              {offer.description
                .replace(/首次充值后按主公等级解锁/g, '参与仙途盛典后按主公等级解锁')
                .replace(/首次充值|累计充值|充值/g, '仙途盛典献礼')
                .replace(/对应原版档位|付费档位|CDK/g, '盛典活动档位')}
            </p>
          ) : null}
          {offer.rawRewards.length > 0 ? (
            <div className="mt-2">
              <RewardIconRow
                tone="stage"
                size="xs"
                maxVisible={4}
                items={offer.rawRewards.map((reward, idx) => ({
                  key: `${key}-${idx}`,
                  label: reward.label.replace(/金币/g, '元宝'),
                  quantity: reward.amount,
                  quality: idx === 0 ? 'GOLD' : 'PURPLE',
                }))}
              />
            </div>
          ) : null}
          {offer.reason ? (
            <p className="mt-1 text-[11px] text-mist-400">
              {offer.reason
                .replace(/需先完成首次入账|尚未完成首次入账/g, '通过仙途盛典历练达成后解锁')
                .replace(/付费通道暂未开放|CDK|充值|入账/g, '通过游戏内活动达成')}
            </p>
          ) : null}
        </div>
        {offer.eventKey === 'gift_template' ? (
          <span className={`${CHIP} shrink-0 border-gold-300/35 text-gold-200`}>
            礼令兑换
          </span>
        ) : offer.claimed ? (
          <span className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-[12px] text-jade-300">
            <Check size={15} aria-hidden="true" />
            已领取
          </span>
        ) : (
          <SealButton
            variant={offer.paymentRequired ? 'ghost' : 'secondary'}
            loading={busyKey === key}
            disabled={disabled}
            onClick={() => onClaim(offer)}
            className="min-w-[88px] shrink-0 px-3"
            data-testid={`p97-claim-${key}`}
          >
            {offer.claimable ? '领取' : '待达成'}
          </SealButton>
        )}
      </div>
    </article>
  );
}

function SectionTitle({
  icon,
  title,
  detail,
}: {
  icon: React.ReactNode;
  title: string;
  detail: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-gold-200">{icon}</span>
      <div>
        <h3 className="text-[16px] font-semibold text-gold-100">{title}</h3>
        <p className="text-[12px] text-mist-400">{detail}</p>
      </div>
    </div>
  );
}

export function LiveOpsEventsPanel({
  initialTab = 'first-recharge',
  initialState,
  embedded = false,
}: LiveOpsEventsPanelProps) {
  const closeModal = useUiStore((state) => state.closeModal);
  const pushToast = useUiStore((state) => state.pushToast);
  const [tab, setTab] = useState<LiveOpsTab>(initialTab);
  const [state, setState] = useState<P97LiveOpsStateResponse | null>(initialState ?? null);
  const [loading, setLoading] = useState(!initialState);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setState(await p97MonetizationEventsApi.state());
    } catch {
      // apiRequest already surfaces the authoritative error.
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!initialState) void load();
  }, [initialState, load]);

  const finishAction = async (
    key: string,
    action: () => Promise<{
      message: string;
      rawRewards: readonly P97RawRewardView[];
      paymentOrderId?: string;
      paymentStatus?: 'pending' | 'fulfilled';
    }>,
  ) => {
    if (busyKey) return;
    setBusyKey(key);
    try {
      const result = await action();
      const pending = result.paymentStatus === 'pending';
      pushToast({
        tone: pending ? 'info' : 'reward',
        title: result.message,
        message: pending
          ? `订单 ${result.paymentOrderId ?? '-'} 等待受信支付回调，到账后自动发奖`
          : formatRawRewards(result.rawRewards),
      });
      await Promise.all([
        load(),
        usePlayerStore.getState().fetchState({ silent: true }),
      ]);
    } catch {
      // apiRequest already surfaces the authoritative error.
    } finally {
      setBusyKey(null);
    }
  };

  const claimOffer = (offer: P97OfferView) => {
    const key = `${offer.eventKey}:${offer.slotKey}`;
    void finishAction(key, async () => {
      if (offer.eventKey === 'first_recharge') {
        const track = offer.periodKey.endsWith(':standard') ? 'standard' : 'news';
        return p97MonetizationEventsApi.claimFirstRecharge({
          tierId: Number(offer.slotKey.split(':').at(-1)),
          track,
        });
      }
      if (offer.eventKey === 'first_order_bonus') {
        return p97MonetizationEventsApi.claimFirstOrderBonus();
      }
      if (offer.eventKey === 'recharge_activity') {
        return p97MonetizationEventsApi.claimRechargeChest({
          chestId: Number(offer.slotKey.split(':').at(-1)),
        });
      }
      if (offer.eventKey === 'consume_activity') {
        return p97MonetizationEventsApi.claimConsumeRank(
          Number(offer.slotKey.split(':').at(-1)),
        );
      }
      if (offer.eventKey === 'cost_times') {
        return p97MonetizationEventsApi.claimCostTimes({
          tierId: Number(offer.slotKey.split(':').at(-1)),
        });
      }
      throw new Error(`unsupported liveops offer ${offer.eventKey}`);
    });
  };

  const paymentEnabled = state?.paymentChannelsEnabled ?? false;
  const disabledReason =
    state?.paymentDisabledReason ??
    '付费通道暂未开放，当前仅支持活动预览与免费/元宝/CDK 参与';
  const offers = state?.offers ?? [];
  const firstRechargeOffers = offers.filter((offer) =>
    ['first_recharge', 'first_order_bonus'].includes(offer.eventKey),
  );
  const consumeOffers = offers.filter((offer) =>
    ['consume_activity', 'cost_times'].includes(offer.eventKey),
  );
  const giftTemplateOffers = offers.filter((offer) => offer.eventKey === 'gift_template');

  const bodyContent = (
    <div className="flex h-full min-h-0 flex-col gap-2 overflow-hidden p-2 sm:p-2.5">
      {embedded ? (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-gold-300/20 pb-1.5">
          <nav
            aria-label="盛典特惠子页签"
            className="scrollbar-none flex min-w-0 flex-1 items-center gap-1 overflow-x-auto pr-1"
          >
            {TABS.map((entry) => {
              const active = entry.key === tab;
              return (
                <button
                  key={entry.key}
                  type="button"
                  onClick={() => setTab(entry.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-lg border px-2 text-[12px] font-semibold transition-[background-color,border-color,color] duration-150 lg:px-3 ${
                    active
                      ? 'border-[#f2d58f] bg-[linear-gradient(90deg,rgba(199,70,54,0.86),rgba(168,54,40,0.82))] text-[#fff4d8]'
                      : 'border-transparent text-mist-300 hover:bg-white/8 hover:text-mist-100'
                  } ${FOCUS_RING}`}
                >
                  {entry.label}
                </button>
              );
            })}
          </nav>
        </div>
      ) : null}

      {!state ? (
        <div className="flex min-h-[160px] flex-1 items-center justify-center rounded-2xl border border-gold-300/15 bg-ink-950/35 text-[13px] text-mist-300">
          {loading ? '正在展开盛典特惠内容…' : '活动状态暂不可用，请稍后重试。'}
        </div>
      ) : null}

          {state && tab === 'first-recharge' ? (
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
              <section className="space-y-2">
                <SectionTitle
                  icon={<Crown size={18} aria-hidden="true" />}
                  title="初登仙途 · 首单献礼"
                  detail="达成对应盛典礼遇条件即可一键领取下列珍宝奖励"
                />
                <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                  {firstRechargeOffers.map((offer) => (
                    <OfferCard
                      key={`${offer.eventKey}:${offer.slotKey}`}
                      offer={offer}
                      busyKey={busyKey}
                      onClaim={claimOffer}
                    />
                  ))}
                </div>
                {firstRechargeOffers.length === 0 ? (
                  <p className="text-[13px] text-mist-300">当前没有可展示的首充档位。</p>
                ) : null}
                <div className="mt-4 space-y-2">
                  <SectionTitle
                    icon={<Landmark size={18} aria-hidden="true" />}
                    title="盛典珍宝匣"
                    detail="达成对应仙途献礼档位即可按阶开启珍宝匣"
                  />
                  <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                    {state.rechargeChests.map((chest) => (
                      <article
                        key={chest.chestId}
                        className={CARD}
                        data-testid={`p97-recharge-chest-${chest.chestId}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h4 className="text-[14px] font-semibold text-gold-100">
                              累充 {chest.requirement} 奖励箱
                            </h4>
                            <p className="mt-1 text-[12px] leading-5 text-mist-300">
                              {formatRawRewards(chest.rawRewards)}
                            </p>
                            {!chest.claimed && chest.unavailableReason ? (
                              <p className="mt-1 text-[12px] text-mist-400">
                                {chest.unavailableReason}
                              </p>
                            ) : null}
                          </div>
                          {chest.claimed ? (
                            <span className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-[12px] text-jade-300">
                              <Check size={15} aria-hidden="true" />
                              已领取
                            </span>
                          ) : (
                            <button
                              type="button"
                              data-testid={`p97-recharge-claim-${chest.chestId}`}
                              disabled={busyKey !== null || !chest.claimable}
                              onClick={() =>
                                void finishAction(`recharge:${chest.chestId}`, () =>
                                  p97MonetizationEventsApi.claimRechargeChest({
                                    chestId: chest.chestId,
                                  }),
                                )
                              }
                              className={`${ACTION} shrink-0`}
                            >
                              {chest.claimable ? '领取奖励' : '累充未达标'}
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              </section>
            </div>
          ) : null}

          {state && tab === 'funds' ? (
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {state.funds.map((fund) => (
                  <article key={fund.id} className={CARD} data-testid={`p97-fund-${fund.id}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h4 className="text-[15px] font-semibold text-gold-100">
                          成长基金 · {fund.returnDay} 日返还
                        </h4>
                        <p className="mt-1 text-[12px] text-mist-300">
                          参考直购价 {fund.cost} ·{' '}
                          {fund.purchased
                            ? '已激活'
                            : fund.paymentPending
                              ? '待确认'
                              : '待激活'}
                        </p>
                        {!fund.purchased && fund.activationReason ? (
                          <p className="mt-1 text-[12px] text-mist-400">
                            {fund.activationReason}
                          </p>
                        ) : null}
                      </div>
                      {!fund.purchased ? (
                        <SealButton
                          variant="ghost"
                          loading={busyKey === `fund:${fund.id}:activate`}
                          disabled={busyKey !== null || !fund.activationAvailable}
                          onClick={() =>
                            void finishAction(`fund:${fund.id}:activate`, () =>
                              p97MonetizationEventsApi.activateFund(
                                fund.id,
                                `fund-${fund.id}-${Date.now()}`,
                              ),
                            )
                          }
                          className="shrink-0 px-3"
                          data-testid={`p97-fund-activate-${fund.id}`}
                        >
                          {fund.paymentPending
                            ? '等待支付回调'
                            : fund.activationAvailable
                            ? paymentEnabled
                              ? '激活基金'
                              : '使用测试额度激活'
                            : fund.activationReason?.includes('未开放')
                              ? '活动未开放'
                              : '付费通道暂未开放'}
                        </SealButton>
                      ) : (
                        <span className={`${CHIP} border-jade-300/40 text-jade-200`}>已激活</span>
                      )}
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {fund.days.map((day) => (
                        <div
                          key={day.day}
                          className="rounded-xl border border-white/5 bg-white/[0.04] p-2"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[12px] font-semibold text-gold-200">
                              第 {day.day} 日
                            </span>
                            {day.claimed ? (
                              <span className="text-[12px] text-jade-300">已领</span>
                            ) : null}
                          </div>
                          <p className="mt-1 min-h-[48px] text-[12px] leading-4 text-mist-300">
                            {formatRawRewards(day.rawRewards)}
                          </p>
                          {!day.claimed && day.unavailableReason ? (
                            <p className="mt-1 text-[12px] text-mist-400">
                              {day.unavailableReason}
                            </p>
                          ) : null}
                          <button
                            type="button"
                            disabled={
                              busyKey !== null ||
                              !day.claimable ||
                              day.claimed ||
                              !fund.purchased
                            }
                            onClick={() =>
                              void finishAction(`fund:${fund.id}:day:${day.day}`, () =>
                                p97MonetizationEventsApi.claimFundDay(fund.id, day.day),
                              )
                            }
                            className={`${ACTION} mt-2 w-full`}
                          >
                            {day.claimed
                              ? '已领取'
                              : !fund.purchased
                                ? '需先激活'
                                : day.claimable
                                  ? '领取'
                                  : day.unavailableReason?.includes('未开放')
                                    ? '活动未开放'
                                    : '未解锁'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ) : null}

          {state && tab === 'gift-bags' ? (
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {state.giftBags.map((bag) => (
                  <article key={bag.id} className={CARD} data-testid={`p97-gift-bag-${bag.id}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-[15px] font-semibold text-gold-100">尊享礼包 #{bag.id}</h4>
                        <p className="mt-1 text-[12px] text-mist-400">
                          VIP {bag.requiredVipLevel} 解锁 ·{' '}
                          {bag.paymentRequired ? `价格 ${bag.cost}` : '免费礼包'}
                        </p>
                        {!bag.purchased && bag.unavailableReason ? (
                          <p className="mt-1 text-[12px] text-gold-200/80">
                            {bag.unavailableReason}
                          </p>
                        ) : null}
                      </div>
                      <Gift size={18} className="text-gold-200" aria-hidden="true" />
                    </div>
                    <p className="mt-2 min-h-[56px] text-[12px] leading-5 text-mist-200">
                      {formatRawRewards(bag.rawRewards)}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      {bag.purchased ? (
                        <span className={`${CHIP} border-jade-300/40 text-jade-200`}>已购买</span>
                      ) : bag.paymentPending ? (
                        <span className={`${CHIP} border-gold-300/40 text-gold-100`}>
                          待支付回调
                        </span>
                      ) : (
                        <span className={CHIP}>
                          {bag.unlocked ? '已满足等级' : `需 VIP ${bag.requiredVipLevel}`}
                        </span>
                      )}
                      <button
                        type="button"
                        disabled={
                          busyKey !== null ||
                          !bag.purchaseAvailable ||
                          bag.paymentPending ||
                          bag.purchased
                        }
                        onClick={() =>
                          void finishAction(`gift-bag:${bag.id}`, () =>
                            p97MonetizationEventsApi.purchaseGiftBag(
                              bag.id,
                              `gift-${bag.id}-${Date.now()}`,
                            ),
                          )
                        }
                        className={ACTION}
                      >
                        {bag.purchased
                          ? '已拥有'
                          : bag.paymentPending
                            ? '等待支付回调'
                            : bag.purchaseAvailable
                              ? bag.paymentRequired
                                ? '购买礼包'
                                : '免费领取'
                              : '暂不可购买'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              <section className="mt-4 space-y-2">
                <SectionTitle
                  icon={<Ticket size={18} aria-hidden="true" />}
                  title="兑换码礼包"
                  detail={`共 ${giftTemplateOffers.length} 套可兑礼匣`}
                />
                <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                  {giftTemplateOffers.map((offer) => (
                    <OfferCard
                      key={`${offer.eventKey}:${offer.slotKey}`}
                      offer={offer}
                      busyKey={busyKey}
                      onClaim={claimOffer}
                    />
                  ))}
                </div>
              </section>
            </div>
          ) : null}

          {state && tab === 'groupon' ? (
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {state.groupon.map((pool) => (
                  <article
                    key={pool.grouponType}
                    className={CARD}
                    data-testid={`p97-groupon-${pool.grouponType}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <SectionTitle
                        icon={<UsersRound size={18} aria-hidden="true" />}
                        title={`全服团购 · 类型 ${pool.grouponType}`}
                        detail={`个人贡献 ${pool.selfContribution}/${pool.maxContribution} · ${pool.canJoin ? '可继续助力' : pool.joinUnavailableReason ?? '已达上限'}`}
                      />
                      <SealButton
                        variant="secondary"
                        loading={busyKey === `groupon:join:${pool.grouponType}`}
                        disabled={busyKey !== null || !pool.canJoin}
                        onClick={() =>
                          void finishAction(`groupon:join:${pool.grouponType}`, () =>
                            p97MonetizationEventsApi.joinGroupon({
                              grouponType: pool.grouponType,
                            }),
                          )
                        }
                        className="shrink-0 px-3"
                      >
                        {pool.selfContribution >= pool.maxContribution ? '已达个人上限' : '参与 +1（100元宝）'}
                      </SealButton>
                    </div>
                    <div className="mt-3 space-y-2">
                      {pool.tiers.map((tier) => (
                        <div
                          key={tier.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.04] px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-mist-100">
                              档位 {tier.rank} · 全服 {tier.poolCount}/{tier.needNum} · 个人{' '}
                              {pool.selfContribution}/{tier.selfNeedNum}
                            </p>
                            <p className="truncate text-[12px] text-mist-400">
                              {formatRawRewards(tier.rawRewards)}
                            </p>
                            {!tier.claimed && tier.unavailableReason ? (
                              <p className="truncate text-[12px] text-mist-400">
                                {tier.unavailableReason}
                              </p>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            disabled={busyKey !== null || !tier.claimable || tier.claimed}
                            onClick={() =>
                              void finishAction(`groupon:claim:${pool.grouponType}:${tier.id}`, () =>
                                p97MonetizationEventsApi.claimGroupon({
                                  grouponType: pool.grouponType,
                                  tierId: tier.id,
                                }),
                              )
                            }
                            className={ACTION}
                          >
                            {tier.claimed ? '已领取' : tier.claimable ? '领取' : '未达标'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          ) : null}

          {state && tab === 'consume' ? (
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
              <section className="space-y-2">
                <SectionTitle
                  icon={<BadgeCent size={18} aria-hidden="true" />}
                  title="消费返利与消费抽奖"
                  detail={`本期消费 ${state.wallet.periodConsumeUnits} 元宝（${state.wallet.periodConsumeCount} 笔）· 今日 ${state.wallet.dayConsumeCount} 笔`}
                />
                <div className={CARD}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-[14px] font-semibold text-gold-100">消费抽奖</h4>
                      <p className="mt-1 text-[12px] text-mist-300">
                        消费后每日可抽 1 次 · 奖池 {state.consumeLottery.chances.length} 档
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={
                        busyKey !== null ||
                        !state.consumeLottery.claimable ||
                        state.consumeLottery.drawnToday
                      }
                      onClick={() =>
                        void finishAction('consume-lottery', () =>
                          p97MonetizationEventsApi.drawConsumeLottery(),
                        )
                      }
                      className={ACTION}
                    >
                      {state.consumeLottery.drawnToday
                        ? '今日已抽'
                        : state.consumeLottery.claimable
                          ? `抽奖（${state.consumeLottery.chances.length} 档）`
                          : state.consumeLottery.unavailableReason ?? '消费后解锁'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                  {consumeOffers.map((offer) => (
                    <OfferCard
                      key={`${offer.eventKey}:${offer.slotKey}`}
                      offer={offer}
                      busyKey={busyKey}
                      onClaim={claimOffer}
                    />
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                  {state.consumeRanks.map((rank) => (
                    <article key={rank.rank} className={CARD}>
                      <p className="text-[13px] font-semibold text-gold-100">
                        消费榜 {rank.rank} 档 · {rank.requireConsume}
                      </p>
                      <p className="mt-1 text-[12px] text-mist-300">
                        返利 {rank.rechargeBonus} · {formatRawRewards(rank.rawRewards)}
                      </p>
                      {!rank.claimed && rank.unavailableReason ? (
                        <p className="mt-1 text-[12px] text-mist-400">
                          {rank.unavailableReason}
                        </p>
                      ) : null}
                      <button
                        type="button"
                        disabled={busyKey !== null || !rank.claimable || rank.claimed}
                        onClick={() =>
                          void finishAction(`consume:${rank.rank}`, () =>
                            p97MonetizationEventsApi.claimConsumeRank(rank.rank),
                          )
                        }
                        className={`${ACTION} mt-2 w-full`}
                      >
                        {rank.claimed ? '已领取' : rank.claimable ? '领取返利' : '消费未达标'}
                      </button>
                    </article>
                  ))}
                </div>
              </section>
            </div>
          ) : null}

          {state && tab === 'sp-general' ? (
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
              <section className="space-y-3">
                <SectionTitle
                  icon={<Sparkles size={18} aria-hidden="true" />}
                  title="限时神将活动"
                  detail="免费次数、元宝秒杀与折扣购买均由服务端按权重与库存结算"
                />
                <article className={CARD} data-testid="p97-packgeneral">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Crown size={17} className="text-gold-200" aria-hidden="true" />
                        <h4 className="text-[15px] font-semibold text-gold-100">
                          限时神将礼包 · {state.packgeneral.generalName}
                        </h4>
                        {state.packgeneral.purchased ? (
                          <span className={`${CHIP} border-jade-300/40 text-jade-200`}>
                            已拥有
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-[12px] leading-5 text-mist-300">
                        元宝价格 {state.packgeneral.shop.price} · 神将参数{' '}
                        {state.packgeneral.shop.param0 ?? '-'} /{' '}
                        {state.packgeneral.shop.param1}
                      </p>
                      <p className="text-[12px] text-mist-400">
                        排期 {formatLegacyTimestamp(state.packgeneral.time.starttime)} 至{' '}
                        {formatLegacyTimestamp(state.packgeneral.time.endtime)}
                      </p>
                      {!state.packgeneral.purchased &&
                      state.packgeneral.unavailableReason ? (
                        <p className="mt-1 text-[12px] text-gold-200/80">
                          {state.packgeneral.unavailableReason}
                        </p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      data-testid="p97-packgeneral-buy"
                      disabled={
                        busyKey !== null ||
                        state.packgeneral.purchased ||
                        !state.packgeneral.purchaseAvailable
                      }
                      onClick={() =>
                        void finishAction('packgeneral', () =>
                          p97MonetizationEventsApi.purchasePackGeneral(
                            `pack-${Date.now()}`,
                          ),
                        )
                      }
                      className={ACTION}
                    >
                      {state.packgeneral.purchased
                        ? '已拥有'
                        : state.packgeneral.purchaseAvailable
                          ? `购买礼包（${state.packgeneral.shop.price} 元宝）`
                          : '暂不可购买'}
                    </button>
                  </div>
                </article>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gold-300/20 bg-gold-300/[0.06] p-3">
                  <div>
                    <p className="text-[13px] font-semibold text-gold-100">
                      每日由服务端按权重随机抽取 1 次
                    </p>
                    <p className="mt-0.5 text-[12px] text-mist-300">
                      命中免费领取、1折秒杀或半价购买后自动按对应折扣结算
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="p97-sp-general-draw"
                    disabled={
                      busyKey !== null ||
                      !state.spGeneral.chances.some((chance) => chance.claimable)
                    }
                    onClick={() =>
                      void finishAction('sp-general:draw', () =>
                        p97MonetizationEventsApi.drawSpGeneral({}),
                      )
                    }
                    className={ACTION}
                  >
                    {state.spGeneral.chances.some((chance) => chance.claimed)
                      ? '今日已参与'
                      : state.spGeneral.chances.some((chance) => chance.claimable)
                        ? '今日随机抽取'
                        : '暂不可参与'}
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {state.spGeneral.chances.map((chance) => (
                    <article key={chance.id} className={CARD}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-[14px] font-semibold text-gold-100">
                            {chance.desc}
                          </h4>
                          <p className="mt-1 text-[12px] text-mist-300">
                            概率权重 {chance.chance}
                            {chance.unavailableReason
                              ? ` · ${chance.unavailableReason}`
                              : ''}
                          </p>
                        </div>
                        <span className={CHIP}>
                          {chance.claimed
                            ? '今日已参与'
                            : chance.chance > 0
                              ? '概率池'
                              : '未启用'}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
                <p className="text-[12px] text-mist-400">
                  共 {state.spGeneral.settings.length} 期主题活动，开放时间以活动公告为准。
                </p>
              </section>
            </div>
          ) : null}

          {state && tab === 'lottery' ? (
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
              <section className="space-y-3">
                <SectionTitle
                  icon={<Ticket size={18} aria-hidden="true" />}
                  title="皇彩抽奖"
                  detail="每日享有免费或折扣抽取机会，祝主公好运连连"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gold-300/20 bg-gold-300/[0.06] p-3">
                  <div>
                    <p className="text-[13px] font-semibold text-gold-100">
                      每日可抽取 1 次皇彩礼遇
                    </p>
                    <p className="mt-0.5 text-[12px] text-mist-300">
                      抽取结果涵盖免费与超值折扣档位，即时发放至主公府库
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="p97-lottery-draw"
                    disabled={
                      busyKey !== null ||
                      !state.lottery.chances.some((chance) => chance.claimable)
                    }
                    onClick={() =>
                      void finishAction('lottery:draw', () =>
                        p97MonetizationEventsApi.drawLottery({}),
                      )
                    }
                    className={ACTION}
                  >
                    {state.lottery.chances.some((chance) => chance.claimed)
                      ? '今日已参与'
                      : state.lottery.chances.some((chance) => chance.claimable)
                        ? '今日随机抽取'
                        : '暂不可参与'}
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {state.lottery.chances.map((chance) => (
                    <article key={chance.id} className={CARD}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-[14px] font-semibold text-gold-100">
                            {chance.desc}
                          </h4>
                          <p className="mt-1 text-[12px] text-mist-300">
                            权重 {chance.chance}
                            {chance.costAmount
                              ? ` · 消耗类型 ${chance.costTreasureType} × ${chance.costAmount}`
                              : ' · 免费'}
                            {chance.unavailableReason
                              ? ` · ${chance.unavailableReason}`
                              : ''}
                          </p>
                        </div>
                        <span className={CHIP}>
                          {chance.claimed
                            ? '今日已参与'
                            : chance.chance > 0
                              ? '概率池'
                              : '未启用'}
                        </span>
                      </div>
                    </article>
                  ))}
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {state.lottery.settings.map((setting) => (
                    <article key={setting.id} className={CARD}>
                      <div className="flex items-center gap-2">
                        <Landmark size={16} className="text-gold-200" aria-hidden="true" />
                        <h4 className="text-[14px] font-semibold text-gold-100">
                          {setting.desc}
                        </h4>
                      </div>
                      <p className="mt-1 text-[12px] text-mist-300">
                        大奖类型 {setting.bonus_type} · 参数 {setting.bonus_param0 ?? '-'}/
                        {setting.bonus_param1}
                      </p>
                    </article>
                  ))}
                </div>
              </section>
            </div>
          ) : null}

          {state && !embedded ? (
            <details className="shrink-0 border-t border-gold-300/10 pt-1.5 text-[12px] text-mist-400">
              <summary className="flex cursor-pointer items-center gap-1.5 select-none">
                <CalendarClock size={13} aria-hidden="true" />
                <span>查看各项活动排期</span>
              </summary>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {state.windows.map((window) => (
                  <span
                    key={window.eventKey}
                    className={`${CHIP} ${window.active ? 'border-jade-300/45 text-jade-200' : ''}`}
                  >
                    {window.label} · {window.active ? '开放中' : '未开放'}
                  </span>
                ))}
              </div>
            </details>
          ) : null}
    </div>
  );

  if (embedded) {
    return (
      <div className="h-full min-h-0 w-full overflow-hidden" data-testid="p97-liveops-panel">
        {bodyContent}
      </div>
    );
  }

  return (
    <div
      className="h-full min-h-0 w-full bg-[radial-gradient(ellipse_at_50%_4%,rgba(242,213,143,0.14),rgba(9,17,32,0.95)_56%,rgba(5,11,24,0.98))] backdrop-blur-md"
      data-testid="p97-liveops-panel"
    >
      <StageShell
        title="运营活动"
        subtitle="盛典限时活动"
        ariaLabel="盛典限时活动"
        tabs={TABS.map((entry) => ({ ...entry }))}
        activeTab={tab}
        onTabChange={(key) => setTab(key as LiveOpsTab)}
        onClose={() => closeModal()}
        resources={
          <span className="flex items-center gap-2 text-[12px] text-gold-100">
            <Coins size={14} aria-hidden="true" />
            元宝 {state?.wallet.gold ?? 0} · 铜钱 {state?.wallet.copper ?? 0}
          </span>
        }
        actions={
          <SealButton
            variant="secondary"
            onClick={() => void load()}
            className="min-w-[78px] shrink-0 px-3 text-[12px]"
            data-testid="p97-refresh"
          >
            <RefreshCw size={14} aria-hidden="true" />
            {loading ? '读取中' : '刷新'}
          </SealButton>
        }
        className="[&_button]:min-h-[44px]"
      >
        {bodyContent}
      </StageShell>
    </div>
  );
}
