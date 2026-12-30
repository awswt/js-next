import { useEffect, useState } from 'react';
import { ArrowUpCircle, Gift, HeartHandshake, Minus, Plus, RefreshCw, ShoppingBag, Swords } from 'lucide-react';
import type {
  Wp13RescueChallengeResponse,
  Wp13RescueStateResponse,
} from '@js/shared';
import { formatNumber, formatRewards } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { openReportReplay } from '../wp15/Wp15Shared';
import { Wp13Error, Wp13Loading, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';

const TOKEN_LABEL: Record<string, string> = {
  green: '翠色信物',
  blue: '蓝色信物',
  purple: '紫色信物',
  orange: '橙色信物',
};

// ref: rescue_resource_templates treasure_type 80/81/82/83 对应四色信物
const TOKEN_BY_TREASURE_TYPE: Record<number, string> = {
  80: 'green',
  81: 'blue',
  82: 'purple',
  83: 'orange',
};

function tokenName(treasureType: number): string {
  const key = TOKEN_BY_TREASURE_TYPE[treasureType];
  return key ? TOKEN_LABEL[key]! : `信物 #${treasureType}`;
}

export function Wp13RescueSection({
  initialState,
}: {
  initialState?: Wp13RescueStateResponse;
}) {
  const [state, setState] = useState<Wp13RescueStateResponse | null>(initialState ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState ? 'ready' : 'loading',
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<Wp13RescueChallengeResponse | null>(null);
  const [exchangeQuality, setExchangeQuality] = useState<number>(2);
  const [exchangeTimes, setExchangeTimes] = useState<number>(1);

  const load = async () => {
    try {
      setState(await wp13Api.rescueState());
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  };

  useEffect(() => {
    if (!initialState) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (key: string, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await action();
    } catch {
      // HTTP 层提示
    } finally {
      setBusy(null);
    }
  };

  const toast = (title: string, message: string, tone: 'reward' | 'info' = 'reward') => {
    useUiStore.getState().pushToast({ tone, title, message });
  };

  const applyChallenge = (response: Wp13RescueChallengeResponse) => {
    setLast(response);
    setState(response.state);
    usePlayerStore.getState().applySnapshot(response.playerState);
    openReportReplay(response.battleReport, {
      won: response.won,
      title: `烽火驰援 · 第 ${response.questId} 营`,
      opponentName: `驰援守军 ${response.questId}`,
      source: 'wp13',
      chapterName: '军团与跨服竞技',
      rewards: response.rewards,
    });
    toast(
      response.won ? `第 ${response.questId} 营救成功` : `第 ${response.questId} 营救失败`,
      `${response.tokenGained > 0 ? `${TOKEN_LABEL[response.tokenType]} +${response.tokenGained} · ` : ''}${formatRewards(response.rewards)}`,
      response.won ? 'reward' : 'info',
    );
  };

  const challenge = (questId: number) =>
    run(`quest:${questId}`, async () => {
      applyChallenge(await wp13Api.rescueChallenge(questId));
    });

  const refight = (questId: number) =>
    run(`refight:${questId}`, async () => {
      applyChallenge(await wp13Api.rescueRefight(questId));
    });

  const refresh = (isGold: boolean) =>
    run(isGold ? 'refresh-gold' : 'refresh-free', async () => {
      const response = await wp13Api.rescueRefresh(isGold ? { isGold: true } : {});
      setState(response.state);
      toast(
        '驰援任务已刷新',
        `${response.goldCost > 0 ? `消耗 ${response.goldCost} 金币 · ` : '使用免费次数 · '}${response.leveledUpQuestIds.length > 0 ? `${response.leveledUpQuestIds.length} 关升星` : '本次无升星'}`,
        'info',
      );
    });

  const oneClick = () =>
    run('one-click', async () => {
      const response = await wp13Api.rescueOneClick();
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      toast(
        '驰援一键完成',
        `${response.goldCost > 0 ? `消耗 ${response.goldCost} 金币 · ` : ''}通关 ${response.clearedQuestIds.length} 关`,
      );
    });

  const buyQuest = (qualityId: number) =>
    run(`buy-quest:${qualityId}`, async () => {
      const response = await wp13Api.rescueBuyQuest({ qualityId });
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      toast('已购买驰援任务', `第 ${response.questId} 关已重置为未通关 · 消耗 ${response.goldCost} 金币`);
    });

  const claimDaily = () =>
    run('daily', async () => {
      const response = await wp13Api.rescueClaimDaily();
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      toast('驰援每日嘉奖已领取', formatRewards(response.rewards));
    });

  const buyShop = (itemId: number) =>
    run(`shop:${itemId}`, async () => {
      const response = await wp13Api.rescueShopBuy({ itemId });
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      toast('信物兑换成功', `消耗 ${response.cost.amount} ${tokenName(response.cost.treasure_type)} · ${formatRewards(response.rewards)}`);
    });

  const exchange = () =>
    run('exchange', async () => {
      const response = await wp13Api.rescueExchange({
        qualityId: exchangeQuality,
        times: exchangeTimes,
      });
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      toast(
        '信物兑换成功',
        `消耗 ${response.cost.amount} ${tokenName(response.cost.treasure_type)} · 获得 ${response.bonus.amount} ${tokenName(response.bonus.treasure_type)}`,
      );
    });

  if (status === 'loading' && !state) return <Wp13Loading label="正在读取十二营救关卡…" />;
  if (status === 'error' && !state) return <Wp13Error message="驰援数据加载失败" onRetry={() => void load()} />;
  if (!state) return null;

  const normalCleared = state.quests.filter((q) => q.id <= 10 && q.cleared).length;
  const canBuyQuest = normalCleared >= 10;

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="wp13-rescue-section">
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-7">
        <Wp13Stat label="日期" value={state.dateKey} />
        {(['green', 'blue', 'purple', 'orange'] as const).map((key) => (
          <Wp13Stat key={key} label={TOKEN_LABEL[key]!} value={formatNumber(state.tokens[key])} />
        ))}
        <Wp13Stat label="每日嘉奖日" value={`第 ${state.dailyDay} 天`} />
        <Wp13Stat label="免费刷新" value={formatNumber(state.refreshFreeRemaining)} />
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <SealButton
          data-testid="wp13-rescue-refresh"
          variant="secondary"
          loading={busy === 'refresh-free'}
          disabled={busy !== null || state.refreshFreeRemaining <= 0}
          onClick={() => void refresh(false)}
        >
          <RefreshCw size={14} aria-hidden="true" />
          {`免费刷新（剩余 ${state.refreshFreeRemaining}）`}
        </SealButton>
        <SealButton
          data-testid="wp13-rescue-refresh-gold"
          variant="secondary"
          loading={busy === 'refresh-gold'}
          disabled={busy !== null}
          onClick={() => void refresh(true)}
        >
          <RefreshCw size={14} aria-hidden="true" />
          {`刷新任务（${state.settings.goldRefresh} 金币）`}
        </SealButton>
        <SealButton
          data-testid="wp13-rescue-oneclick"
          variant="secondary"
          loading={busy === 'one-click'}
          disabled={busy !== null || !state.oneClick.allowed}
          onClick={() => void oneClick()}
        >
          <ArrowUpCircle size={14} aria-hidden="true" />
          {`一键完成（VIP${state.oneClick.vipRequired} · ${state.oneClick.goldCost} 金币）`}
        </SealButton>
        <SealButton
          data-testid="wp13-rescue-daily"
          variant="secondary"
          loading={busy === 'daily'}
          disabled={busy !== null || !state.dailyClaimable || state.dailyClaimed}
          onClick={() => void claimDaily()}
        >
          <Gift size={14} aria-hidden="true" />
          {state.dailyClaimed ? '今日嘉奖已领取' : state.dailyClaimable ? '领取每日嘉奖' : '通关普通 10 关后可领嘉奖'}
        </SealButton>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,0.7fr)]">
        <section className={WP13_CARD}>
          <Wp13SectionTitle title="烽火驰援 · 12 营" detail="升星提高信物档位与数量；胜利后累加升星概率" />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {state.quests.map((quest) => (
              <div key={quest.id} className={`${WP13_SUBCARD} flex flex-col justify-between gap-2`} data-testid={`wp13-rescue-quest-${quest.id}`}>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-mist-100">{quest.name}</span>
                    <span className="rounded-full border border-gold-200/30 px-2 py-0.5 text-[10px] text-gold-200">
                      {quest.stars} 星 · 档位 {quest.tier}
                    </span>
                  </div>
                  <div className="text-[11px] text-mist-400">
                    兵力 {quest.troopId} · 战场 {quest.battleField} · 升星 {quest.bonusLevel}/12
                  </div>
                  <div className="mt-1 text-[11px] text-gold-200/80">
                    {quest.cleared ? '今日已通关 · ' : ''}信物 {quest.bonusMin}~{quest.bonusMax}
                  </div>
                </div>
                {quest.cleared ? (
                  <SealButton
                    data-testid={`wp13-rescue-refight-${quest.id}`}
                    variant="secondary"
                    loading={busy === `refight:${quest.id}`}
                    disabled={busy !== null}
                    onClick={() => void refight(quest.id)}
                    className="w-full"
                  >
                    <Swords size={14} aria-hidden="true" />
                    {state.refightFreeRemaining > 0
                      ? `再战（免费剩余 ${state.refightFreeRemaining}）`
                      : `再战（${state.settings.goldRefight} 金币）`}
                  </SealButton>
                ) : (
                  <SealButton
                    data-testid={`wp13-rescue-quest-btn-${quest.id}`}
                    variant="secondary"
                    loading={busy === `quest:${quest.id}`}
                    disabled={busy !== null}
                    onClick={() => void challenge(quest.id)}
                    className="w-full"
                  >
                    <Swords size={14} aria-hidden="true" />
                    营救
                  </SealButton>
                )}
              </div>
            ))}
          </div>
          {last ? (
            <div className="mt-2 rounded-xl border border-gold-200/20 bg-gold-300/8 p-2.5 text-[12px] text-mist-200">
              最近：第 {last.questId} 关 · {last.won ? '胜利' : '失败'}
              {last.tokenGained > 0 ? ` · ${TOKEN_LABEL[last.tokenType]} +${last.tokenGained}` : ''} ·{' '}
              {formatRewards(last.rewards)}
            </div>
          ) : null}
        </section>

        <div className="flex flex-col gap-3">
          <section className={WP13_CARD}>
            <Wp13SectionTitle title="购买驰援任务" detail="普通 10 关全通后可购买；按品质重置已通关关卡" />
            <div className="grid grid-cols-2 gap-2">
              {[1, 2, 3, 4].map((qualityId) => {
                const row = state.resourceExchange.find((r) => r.id_quality === qualityId);
                const cost = row?.quest_cost ?? 0;
                return (
                  <SealButton
                    key={qualityId}
                    data-testid={`wp13-rescue-buy-quest-${qualityId}`}
                    variant="secondary"
                    loading={busy === `buy-quest:${qualityId}`}
                    disabled={busy !== null || !canBuyQuest}
                    onClick={() => void buyQuest(qualityId)}
                    className="w-full"
                  >
                    {`购买品质 ${qualityId}（${cost} 金币）`}
                  </SealButton>
                );
              })}
            </div>
            {!canBuyQuest ? (
              <p className="mt-2 text-[11px] text-mist-400">
                普通关卡已通关 {normalCleared}/10，全部通关后开放购买任务
              </p>
            ) : null}
          </section>

          <section className={WP13_CARD}>
            <Wp13SectionTitle title="信物兑换" detail="高阶信物按比例兑换为低阶信物" />
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1" data-testid="wp13-rescue-exchange-quality">
                {([
                  [2, '2 蓝 → 绿'],
                  [3, '3 紫 → 蓝'],
                  [4, '4 橙 → 紫'],
                ] as const).map(([quality, label]) => (
                  <SealButton
                    key={quality}
                    data-testid={`wp13-rescue-exchange-quality-${quality}`}
                    variant={exchangeQuality === quality ? 'primary' : 'secondary'}
                    aria-pressed={exchangeQuality === quality}
                    disabled={busy !== null}
                    onClick={() => setExchangeQuality(quality)}
                  >
                    {label}
                  </SealButton>
                ))}
              </div>
              <div className="flex items-center gap-1">
                <SealButton
                  data-testid="wp13-rescue-exchange-times-minus"
                  variant="secondary"
                  aria-label="减少兑换次数"
                  disabled={busy !== null || exchangeTimes <= 1}
                  onClick={() => setExchangeTimes((value) => Math.max(1, value - 1))}
                >
                  <Minus size={14} aria-hidden="true" />
                </SealButton>
                <span
                  data-testid="wp13-rescue-exchange-times"
                  className="min-w-12 text-center text-[13px] font-semibold text-mist-100"
                >
                  {exchangeTimes}
                </span>
                <SealButton
                  data-testid="wp13-rescue-exchange-times-plus"
                  variant="secondary"
                  aria-label="增加兑换次数"
                  disabled={busy !== null || exchangeTimes >= 9999}
                  onClick={() => setExchangeTimes((value) => Math.min(9999, value + 1))}
                >
                  <Plus size={14} aria-hidden="true" />
                </SealButton>
              </div>
              <SealButton
                data-testid="wp13-rescue-exchange"
                variant="secondary"
                loading={busy === 'exchange'}
                disabled={busy !== null}
                onClick={() => void exchange()}
              >
                <HeartHandshake size={14} aria-hidden="true" />
                兑换
              </SealButton>
            </div>
          </section>

          <section className={WP13_CARD}>
            <Wp13SectionTitle title="信物商店" detail="活动信物兑换金币、法宝与灵兽技能等奖励" />
            <div className="thin-scroll max-h-[360px] overflow-y-auto pr-1">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {state.shop.map((item) => (
                  <div key={item.id} className={`${WP13_SUBCARD} flex flex-col gap-2`} data-testid={`wp13-rescue-shop-${item.id}`}>
                    <div className="text-[12px] text-mist-100">
                      #${item.id} · 品质 {item.quality}
                      {item.purchase_limit > 0 ? ` · 限购 ${item.purchase_limit}（已购 ${item.bought}）` : ''}
                    </div>
                    <div className="text-[11px] text-mist-300">
                      消耗 {item.cost} {tokenName(item.cost_treasure_type)}
                    </div>
                    <SealButton
                      data-testid={`wp13-rescue-shop-btn-${item.id}`}
                      variant="secondary"
                      loading={busy === `shop:${item.id}`}
                      disabled={busy !== null || item.soldOut}
                      onClick={() => void buyShop(item.id)}
                      className="w-full"
                    >
                      <ShoppingBag size={14} aria-hidden="true" />
                      {item.soldOut ? '已售罄' : '兑换'}
                    </SealButton>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
