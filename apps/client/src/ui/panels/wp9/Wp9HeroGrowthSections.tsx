import { useCallback, useEffect, useState } from 'react';
import type {
  Wp9BonusBundle,
  Wp9BondStateResponse,
  Wp9GeneralQuestActionResponse,
  Wp9GeneralQuestsResponse,
  Wp9TalentStateResponse,
} from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { wp9Api } from '../../../net/wp9-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { FeatureGate } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';

const BONUS_LABELS: Record<string, string> = {
  hpPct: '生命%',
  atkPct: '攻击%',
  defPct: '防御%',
  speedPct: '速度%',
  critRateBonus: '暴击',
  critDamageBonus: '暴伤',
  dodgeRateBonus: '闪避',
  blockRateBonus: '格挡',
  dmgBonus: '增伤',
  dmgReduction: '免伤',
  initRage: '初始怒气',
};

export function formatWp9Bonus(bundle: Wp9BonusBundle): string {
  const parts: string[] = [];
  for (const flat of bundle.flat) {
    parts.push(`${flat.stat} +${formatNumber(flat.value)}`);
  }
  for (const [key, value] of Object.entries(bundle.percentage)) {
    if (typeof value !== 'number' || Math.abs(value) < 1e-9) continue;
    const pct = key.endsWith('Pct') || key === 'dmgBonus' || key === 'dmgReduction';
    parts.push(`${BONUS_LABELS[key] ?? key} +${pct ? `${(value * 100).toFixed(1)}%` : formatNumber(value)}`);
  }
  return parts.length > 0 ? parts.join(' · ') : '暂未激活';
}

function StateHint({ children }: { children: string }) {
  return <p className="rounded-xl border border-white/10 bg-ink-950/35 px-3 py-3 text-[12px] leading-5 text-mist-300">{children}</p>;
}

function Wp9BondSectionBody({ heroId }: { heroId: string }) {
  const [data, setData] = useState<Wp9BondStateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    void wp9Api
      .bond(heroId)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : '羁绊读取失败');
      });
    return () => {
      cancelled = true;
    };
  }, [heroId]);

  if (error) return <StateHint>{error}</StateHint>;
  if (!data) return <StateHint>正在读取武将羁绊…</StateHint>;

  const active = data.groups.filter((group) => group.active);
  const candidate = data.groups
    .filter((group) => !group.active && group.ownedCount > 0)
    .sort((a, b) => b.ownedCount / b.requiredCount - a.ownedCount / a.requiredCount)
    .slice(0, 6);

  return (
    <div className="space-y-2.5" data-testid="wp9-bond-section">
      <div className="rounded-xl border border-gold-300/25 bg-gold-300/10 p-2.5">
        <div className="text-[12px] font-semibold text-gold-100">
          已激活 {active.length} 组羁绊
        </div>
        <p className="mt-1 text-[11px] leading-4 text-mist-200">
          {formatWp9Bonus(data.activeBonuses)}
        </p>
      </div>
      {active.map((group) => (
        <article key={group.groupId} className="rounded-xl border border-jade-400/25 bg-jade-500/10 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-jade-200">{group.name}</span>
            <span className="text-[11px] text-mist-300">
              {group.ownedCount}/{group.requiredCount}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-4 text-mist-200">{formatWp9Bonus(group.bonuses)}</p>
        </article>
      ))}
      {candidate.map((group) => (
        <article key={group.groupId} className="rounded-xl border border-white/10 bg-ink-950/35 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-mist-100">{group.name}</span>
            <span className="text-[11px] text-mist-400">
              {group.ownedCount}/{group.requiredCount}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-900">
            <div
              className="h-full rounded-full bg-gold-300"
              style={{ width: `${Math.round((group.ownedCount / group.requiredCount) * 100)}%` }}
            />
          </div>
        </article>
      ))}
      {active.length === 0 && candidate.length === 0 ? (
        <StateHint>当前没有已拥有成员的同组羁绊，收集同组武将后会自动生效。</StateHint>
      ) : null}
    </div>
  );
}

function Wp9TalentSectionBody({ heroId }: { heroId: string }) {
  const [data, setData] = useState<Wp9TalentStateResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pushToast = useUiStore((state) => state.pushToast);

  const load = useCallback(() => {
    setError(null);
    return wp9Api
      .talent(heroId)
      .then(setData)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : '天赋读取失败');
      });
  }, [heroId]);

  useEffect(() => {
    setData(null);
    void load();
  }, [load]);

  const challenge = async () => {
    if (busy || !data || data.rank >= data.maxRank) return;
    setBusy(true);
    try {
      const result = await wp9Api.challengeTalent(heroId);
      setData(result.state);
      pushToast({
        tone: result.won ? 'success' : 'error',
        title: result.won ? `天赋突破至 ${result.rankAfter} 阶` : '突破挑战失败',
        message: `消耗铜钱 ${formatNumber(result.cost.find((item) => item.type === 'COPPER')?.amount ?? 0)} · 声望 +${result.reputationGained}`,
      });
      await usePlayerStore.getState().fetchState({ silent: true });
    } catch {
      // http 层统一提示
    } finally {
      setBusy(false);
    }
  };

  if (error) return <StateHint>{error}</StateHint>;
  if (!data) return <StateHint>正在读取天赋突破进度…</StateHint>;

  const nextStep = data.steps.find((step) => step.rank === data.rank + 1) ?? null;
  return (
    <div className="space-y-2.5" data-testid="wp9-talent-section">
      <div className="rounded-xl border border-gold-300/25 bg-gold-300/10 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-gold-100">
            天赋 {data.rank}/{data.maxRank} 阶
          </span>
          <span className="text-[11px] text-mist-300">
            今日 {data.attemptsUsedToday}/{data.dailyAttemptLimit}
          </span>
        </div>
        <p className="mt-1 text-[11px] leading-4 text-mist-200">
          当前加成：{formatWp9Bonus(data.resolvedBonuses)}
        </p>
      </div>
      {nextStep ? (
        <div className="rounded-xl border border-white/10 bg-ink-950/35 p-2.5">
          <div className="text-[12px] font-semibold text-mist-100">
            下一阶：{nextStep.requireLevel} 级 · {nextStep.requireStar}★
          </div>
          <p className="mt-1 text-[11px] leading-4 text-mist-300">
            消耗铜钱 {formatNumber(nextStep.cost.copper)}、武将碎片 {formatNumber(nextStep.cost.fragments)}
          </p>
          <p className="mt-1 text-[11px] leading-4 text-jade-200">
            {formatWp9Bonus(nextStep.bonuses)}
          </p>
          <button
            type="button"
            disabled={busy || !nextStep.affordable || data.attemptsUsedToday >= data.dailyAttemptLimit}
            onClick={() => void challenge()}
            className={`mt-2 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-gold-300/45 bg-gold-300/20 px-3 text-[12px] font-semibold text-gold-100 disabled:cursor-not-allowed disabled:opacity-45 ${FOCUS_RING}`}
          >
            {busy ? '突破挑战中…' : nextStep.affordable ? '发起突破挑战' : '材料或等级不足'}
          </button>
        </div>
      ) : (
        <StateHint>该武将天赋已全部突破。</StateHint>
      )}
      <div className="grid grid-cols-3 gap-1.5">
        {data.steps.map((step) => (
          <div
            key={step.id}
            className={`rounded-lg border px-2 py-1.5 text-[11px] ${
              step.completed
                ? 'border-jade-400/30 bg-jade-500/10 text-jade-200'
                : 'border-white/10 bg-ink-950/25 text-mist-400'
            }`}
          >
            {step.rank} 阶 {step.completed ? '✓' : ''}
          </div>
        ))}
      </div>
    </div>
  );
}

export function Wp9OrangeQuestSection() {
  const [data, setData] = useState<Wp9GeneralQuestsResponse | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [selectedChain, setSelectedChain] =
    useState<Wp9GeneralQuestsResponse['chains'][number]['key']>('guanyu');
  const [lastBattle, setLastBattle] = useState<{
    questName: string;
    won: boolean;
    enemies: Wp9GeneralQuestActionResponse['enemies'];
    rounds: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pushToast = useUiStore((state) => state.pushToast);

  const load = useCallback(() => {
    setError(null);
    return wp9Api
      .generalQuests()
      .then(setData)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '橙将任务读取失败'));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (questId: number, action: 'challenge' | 'claim') => {
    if (busyKey) return;
    setBusyKey(`${questId}:${action}`);
    try {
      const result = await wp9Api.generalQuestAction(questId, action);
      setData(result.state);
      if (action === 'challenge' && result.won !== null) {
        setLastBattle({
          questName: result.quest.name,
          won: result.won,
          enemies: result.enemies,
          rounds: result.battleReport?.rounds.length ?? 0,
        });
      }
      const heroUnlockReward = result.rewards.find(
        (item) => item.type === 'CURRENCY' && item.currencyId?.startsWith('hero:'),
      );
      pushToast({
        tone: action === 'claim' ? 'reward' : result.won ? 'success' : 'error',
        title:
          action === 'claim'
            ? `任务「${result.quest.name}」奖励已领取`
            : result.won
              ? result.quest.isPremium
                ? '活动阶段推进成功'
                : '任务战斗胜利'
              : '任务战斗失败',
        message: result.unlockedHeroTemplateId
          ? heroUnlockReward?.currencyLabel
            ? `解锁武将 ${heroUnlockReward.currencyLabel}`
            : `解锁橙将 ${result.quest.chainGeneralName}`
          : result.unappliedRewards.length > 0
            ? `待映射奖励已登记：${result.unappliedRewards.map((entry) => entry.label).join(' · ')}`
          : action === 'claim'
            ? result.reputationGained > 0
              ? `声望 +${formatNumber(result.reputationGained)}`
              : '奖励已入账'
            : result.quest.isPremium
              ? '活动进度 / 精彩活动积分 +10'
              : '已消耗 10 体力',
      });
      await usePlayerStore.getState().fetchState({ silent: true });
    } catch {
      // http 层统一提示
    } finally {
      setBusyKey(null);
    }
  };

  const runSupport = async (kind: 'news' | 'chain' | 'free', id: number) => {
    if (busyKey) return;
    const key = `${kind}:${id}`;
    setBusyKey(key);
    try {
      const result =
        kind === 'news'
          ? await wp9Api.claimPremiumNews(id)
          : kind === 'chain'
            ? await wp9Api.activatePremiumChain(id)
            : await wp9Api.claimPurpleFreeGen(id);
      setData(result.state);
      pushToast({
        tone: 'success',
        title: result.message,
        message: result.unlockedHeroTemplateId
          ? `解锁武将 ${result.unlockedHeroTemplateId}`
          : result.rewards.length > 0
            ? `奖励已入账 ×${result.rewards.length}`
            : '服务端已结算',
      });
      await usePlayerStore.getState().fetchState({ silent: true });
    } catch {
      // http 层统一提示
    } finally {
      setBusyKey(null);
    }
  };

  if (error) return <StateHint>{error}</StateHint>;
  if (!data) return <StateHint>正在读取橙将任务链…</StateHint>;
  const activeChain = data.chains.find((chain) => chain.key === selectedChain) ?? data.chains[0];
  const chainQuests = activeChain
    ? data.quests.filter((quest) => quest.chainKey === activeChain.key)
    : [];

  return (
    <div className="space-y-3" data-testid="wp9-quest-section">
      <div className="grid grid-cols-2 gap-1.5 text-[11px] text-mist-200 sm:grid-cols-4">
        <div className="rounded-xl border border-white/10 bg-ink-950/35 p-2">
          橙魂 <b className="text-gold-100">{formatNumber(data.orangeSoulCount)}</b>
        </div>
        <div className="rounded-xl border border-white/10 bg-ink-950/35 p-2">
          橙将 <b className="text-gold-100">{data.ownedGeneralIds.length}</b>
        </div>
        <div
          className="rounded-xl border border-jade-400/20 bg-jade-500/10 p-2"
          data-testid="wp9-premium-progress"
          data-progress-key="premium_quest_progress"
        >
          活动进度 <b className="text-jade-200">{formatNumber(data.premiumQuestProgress)}</b>
        </div>
        <div
          className="rounded-xl border border-gold-300/20 bg-gold-300/10 p-2"
          data-testid="wp9-premium-points"
          data-currency="premium_quest_points"
        >
          活动积分 <b className="text-gold-100">{formatNumber(data.premiumQuestPoints)}</b>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 rounded-xl border border-gold-300/25 bg-gold-300/8 p-2.5">
        <div className="min-w-0 text-[11px] leading-5 text-mist-200">
          <b className="text-[12px] text-gold-100">高级招募任务线 · 明月 / 赵云</b>
          <span className="ml-2 text-mist-300">按步推进，领元宝档与紫将奖励</span>
        </div>
        <button
          type="button"
          data-testid="wp9-open-premium-quests"
          onClick={() => useUiStore.getState().openModal({ type: 'premium-quests' })}
          className={`min-h-[44px] shrink-0 rounded-xl border border-gold-300/45 bg-gold-300/15 px-3 text-[12px] font-semibold text-gold-100 ${FOCUS_RING}`}
        >
          进入任务线
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5" role="tablist" aria-label="橙将任务链">
        {data.chains.map((chain) => {
          const active = chain.key === activeChain?.key;
          return (
            <button
              key={chain.key}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`wp9-chain-${chain.key}`}
              onClick={() => setSelectedChain(chain.key)}
              className={`rounded-xl border p-2.5 text-left ${
                active
                  ? 'border-gold-300/55 bg-gold-300/15 text-gold-100'
                  : 'border-white/10 bg-ink-950/35 text-mist-200'
              } ${FOCUS_RING}`}
            >
              <span className="flex items-center justify-between gap-2 text-[12px] font-semibold">
                <span>{chain.generalName}</span>
                <span className="rounded-full border border-current/25 px-1.5 py-0.5 text-[11px]">
                  {chain.targetOwned ? '已入阵' : chain.source === 'premium_quests' ? '精彩活动' : '橙将'}
                </span>
              </span>
              <span className="mt-1 block text-[11px] text-mist-300">
                已领取 {chain.claimedCount}/{chain.totalCount} · {chain.finalRewardText}
              </span>
            </button>
          );
        })}
      </div>

      {activeChain ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold-300/20 bg-gold-300/8 p-2.5 text-[11px] text-mist-200"
          data-testid={`wp9-chain-detail-${activeChain.key}`}
        >
          <span>
            <b className="text-[13px] text-gold-100">{activeChain.generalName}</b>
            <span className="ml-2 text-mist-300">
              {activeChain.source === 'premium_quests'
                ? `UI #${activeChain.uiButtonId} ${activeChain.uiButtonName} · 精彩活动任务`
                : `UI #${activeChain.uiButtonId} ${activeChain.uiButtonName} · 常规橙将招募链`}
            </span>
          </span>
          <span className="rounded-full border border-jade-400/25 bg-jade-500/10 px-2 py-0.5 text-[11px] text-jade-200">
            推进 {activeChain.completedCount}/{activeChain.totalCount}
          </span>
        </div>
      ) : null}

      {chainQuests.map((quest, index) => {
        const canChallenge =
          quest.requiresBattle &&
          !quest.claimed &&
          quest.progress < quest.requiredProgress &&
          (quest.status === 'available' || quest.status === 'in_progress');
        const canClaim = !quest.claimed && quest.status === 'completed';
        const progressPct = Math.min(
          100,
          Math.max(0, Math.round((quest.progress / quest.requiredProgress) * 100)),
        );
        return (
          <article
            key={quest.id}
            className={`rounded-xl border p-2.5 ${
              quest.claimed
                ? 'border-jade-400/25 bg-jade-500/10'
                : quest.status === 'locked'
                  ? 'border-white/10 bg-ink-950/25 text-mist-400'
                  : 'border-gold-300/20 bg-ink-950/40'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold">
                  <span className="mr-1.5 text-gold-300">{index + 1}.</span>
                  {quest.name}
                </div>
                <p className="mt-0.5 text-[11px] leading-4 text-mist-300">
                  {quest.status === 'locked' && quest.prereqId
                    ? `请先完成上一阶段（#${quest.prereqId}）`
                    : quest.conditionText}
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-white/10 px-1.5 py-0.5 text-[11px] text-mist-300">
                {quest.claimed
                  ? '已领取'
                  : quest.status === 'locked'
                    ? '未解锁'
                    : quest.status === 'completed'
                      ? '可领取'
                      : quest.status === 'in_progress'
                        ? '进行中'
                        : '可开始'}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-ink-950/70">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-gold-400 to-jade-400 transition-[width] duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span className="shrink-0 text-[11px] tabular-nums text-mist-300">
                {formatNumber(quest.progress)}/{formatNumber(quest.requiredProgress)}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-jade-200">奖励：{quest.rewardText}</p>
            {quest.unappliedRewardText ? (
              <p className="mt-0.5 text-[11px] leading-4 text-gold-200/80">
                待映射奖励：{quest.unappliedRewardText}（已登记，不伪造到账）
              </p>
            ) : null}
            <div className="mt-2 flex gap-1.5">
              {canChallenge ? (
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => void act(quest.id, 'challenge')}
                  className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-gold-300/35 bg-ink-900 px-2 text-[11px] font-semibold text-gold-100 disabled:opacity-45 ${FOCUS_RING}`}
                >
                  {busyKey === `${quest.id}:challenge`
                    ? '战斗中…'
                    : quest.isPremium
                      ? '战斗推进活动（-10 体力）'
                      : '战斗推进'}
                </button>
              ) : null}
              {canClaim ? (
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => void act(quest.id, 'claim')}
                  className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-jade-400/45 bg-jade-500/15 px-2 text-[11px] font-semibold text-jade-200 disabled:opacity-45 ${FOCUS_RING}`}
                >
                  {busyKey === `${quest.id}:claim` ? '领取中…' : '领取奖励'}
                </button>
              ) : null}
            </div>
          </article>
        );
      })}

      {lastBattle ? (
        <div
          className="rounded-xl border border-white/10 bg-ink-950/40 p-2.5 text-[11px] leading-4 text-mist-200"
          data-testid="wp9-last-battle"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-gold-100">上一场战斗 · {lastBattle.questName}</span>
            <span
              className={`rounded-full border px-1.5 py-0.5 ${
                lastBattle.won
                  ? 'border-jade-400/40 bg-jade-500/10 text-jade-200'
                  : 'border-red-400/40 bg-red-500/10 text-red-200'
              }`}
            >
              {lastBattle.won ? '胜利' : '失败'}
            </span>
          </div>
          <p className="mt-1 text-mist-300">
            {lastBattle.rounds > 0 ? `共 ${lastBattle.rounds} 回合 · ` : ''}敌方阵容：
            {lastBattle.enemies.length > 0
              ? lastBattle.enemies
                  .map((enemy) => `${enemy.name} Lv.${enemy.level} ${enemy.star}★`)
                  .join('、')
              : '未记录'}
          </p>
        </div>
      ) : null}

      <section className="space-y-1.5" data-testid="wp9-premium-chains">
        <h3 className="text-[12px] font-semibold text-gold-100">至尊任务链</h3>
        {data.premiumChains.map((chain) => (
          <article
            key={chain.generalTemplateId}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-ink-950/35 p-2.5 text-[11px] text-mist-200"
          >
            <div className="min-w-0">
              <div className="text-[12px] font-semibold text-mist-100">
                {chain.generalName} · {chain.questIds.length} 阶（起始任务 #{chain.startQuestId}）
              </div>
              <p className="mt-0.5 text-mist-300">
                {chain.active
                  ? `已激活 · 已领取 ${chain.claimedCount}/${chain.questIds.length}`
                  : chain.owned
                    ? '已拥有对应橙将，可激活至尊任务链'
                    : '需先拥有对应橙将'}
              </p>
            </div>
            <button
              type="button"
              disabled={busyKey !== null || chain.active || !chain.owned}
              onClick={() => void runSupport('chain', chain.generalTemplateId)}
              className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border border-gold-300/35 bg-gold-300/15 px-3 text-[11px] font-semibold text-gold-100 disabled:opacity-45 ${FOCUS_RING}`}
            >
              {busyKey === `chain:${chain.generalTemplateId}`
                ? '激活中…'
                : chain.active
                  ? '已激活'
                  : '激活至尊任务链'}
            </button>
          </article>
        ))}
      </section>

      <section className="space-y-1.5" data-testid="wp9-premium-news">
        <h3 className="text-[12px] font-semibold text-gold-100">精彩活动新闻</h3>
        {data.premiumNews.map((news) => (
          <article
            key={news.id}
            className="rounded-xl border border-white/10 bg-ink-950/35 p-2.5 text-[11px] leading-4 text-mist-200"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-mist-100">活动新闻 #{news.id}</div>
                <p className="mt-0.5 text-mist-300">{news.desc}</p>
                <p className="mt-0.5 text-mist-300">当前进度：{news.conditionText}</p>
                <p className="mt-0.5 text-jade-200">奖励：{news.rewardText}</p>
              </div>
              <span className="shrink-0 rounded-full border border-white/10 px-1.5 py-0.5 text-mist-300">
                {news.claimed ? '已领取' : news.claimable ? '可领取' : '未达标'}
              </span>
            </div>
            <button
              type="button"
              disabled={busyKey !== null || news.claimed || !news.claimable}
              onClick={() => void runSupport('news', news.id)}
              className={`mt-2 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-gold-300/35 bg-gold-300/15 px-3 text-[11px] font-semibold text-gold-100 disabled:opacity-45 ${FOCUS_RING}`}
            >
              {busyKey === `news:${news.id}` ? '领取中…' : news.claimed ? '已领取' : '领取活动新闻'}
            </button>
          </article>
        ))}
      </section>

      <section className="space-y-1.5" data-testid="wp9-purple-free-gens">
        <h3 className="text-[12px] font-semibold text-gold-100">免费紫将</h3>
        {data.purpleFreeGens.map((gen) => (
          <article
            key={`${gen.origin}:${gen.generalTemplateId}`}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-ink-950/35 p-2.5 text-[11px] text-mist-200"
          >
            <div className="min-w-0">
              <div className="text-[12px] font-semibold text-mist-100">
                {gen.originName} → {gen.generalName}
              </div>
              <p className="mt-0.5 text-mist-300">
                {gen.claimed
                  ? '已领取'
                  : gen.owned
                    ? `已拥有「${gen.originName}」，可领取「${gen.generalName}」`
                    : `需先拥有「${gen.originName}」`}
              </p>
            </div>
            <button
              type="button"
              disabled={busyKey !== null || gen.claimed || !gen.owned}
              onClick={() => void runSupport('free', gen.generalTemplateId)}
              className={`inline-flex min-h-[44px] items-center justify-center rounded-xl border border-jade-400/45 bg-jade-500/15 px-3 text-[11px] font-semibold text-jade-200 disabled:opacity-45 ${FOCUS_RING}`}
            >
              {busyKey === `free:${gen.generalTemplateId}`
                ? '领取中…'
                : gen.claimed
                  ? '已领取'
                  : '领取免费紫将'}
            </button>
          </article>
        ))}
      </section>
    </div>
  );
}

/**
 * 审计 P1-4：武将羁绊/天赋（/heroes/:id/bond、/heroes/:id/talent）受 wp9-hero-depth（Lv.20）硬锁约束。
 * 未达门槛时不挂载内部查询，只显示解锁等级提示，避免撞 403。
 */
export function Wp9BondSection({ heroId, playerLevel }: { heroId: string; playerLevel?: number | null }) {
  return (
    <FeatureGate feature="wp9-hero-depth" playerLevel={playerLevel}>
      <Wp9BondSectionBody heroId={heroId} />
    </FeatureGate>
  );
}

export function Wp9TalentSection({ heroId, playerLevel }: { heroId: string; playerLevel?: number | null }) {
  return (
    <FeatureGate feature="wp9-hero-depth" playerLevel={playerLevel}>
      <Wp9TalentSectionBody heroId={heroId} />
    </FeatureGate>
  );
}
