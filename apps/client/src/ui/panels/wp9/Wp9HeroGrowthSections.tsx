import { useCallback, useEffect, useState } from 'react';
import type { Wp9BonusBundle, Wp9BondStateResponse, Wp9GeneralQuestsResponse, Wp9TalentStateResponse } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { wp9Api } from '../../../net/wp9-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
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

export function Wp9BondSection({ heroId }: { heroId: string }) {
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

export function Wp9TalentSection({ heroId }: { heroId: string }) {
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
      pushToast({
        tone: action === 'claim' ? 'reward' : result.won ? 'success' : 'error',
        title:
          action === 'claim'
            ? `任务「${result.quest.name}」奖励已领取`
            : result.won
              ? '任务战斗胜利'
              : '任务战斗失败',
        message: result.unlockedHeroTemplateId
          ? `解锁橙将 ${result.unlockedHeroTemplateId}`
          : action === 'claim'
            ? `声望 +${result.reputationGained}`
            : '已消耗 10 体力',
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

  return (
    <div className="space-y-2" data-testid="wp9-quest-section">
      <div className="rounded-xl border border-gold-300/25 bg-gold-300/10 p-2.5 text-[11px] text-mist-200">
        橙魂库存：<b className="text-gold-100">{formatNumber(data.orangeSoulCount)}</b>
        <span className="ml-2 text-mist-400">已拥有橙将编号：{data.ownedGeneralIds.length}</span>
      </div>
      {data.quests.map((quest) => {
        const isBattle = quest.conditionText.includes('通关进度');
        const canChallenge =
          isBattle && !quest.claimed && (quest.status === 'available' || quest.status === 'in_progress');
        const canClaim = !quest.claimed && quest.status === 'completed';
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
                <div className="text-[12px] font-semibold">{quest.name}</div>
                <p className="mt-0.5 text-[11px] leading-4 text-mist-300">{quest.conditionText}</p>
              </div>
              <span className="shrink-0 rounded-full border border-white/10 px-1.5 py-0.5 text-[10px] text-mist-300">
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
            <p className="mt-1 text-[11px] text-jade-200">奖励：{quest.rewardText}</p>
            <div className="mt-2 flex gap-1.5">
              {canChallenge ? (
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => void act(quest.id, 'challenge')}
                  className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-gold-300/35 bg-ink-900 px-2 text-[11px] font-semibold text-gold-100 disabled:opacity-45 ${FOCUS_RING}`}
                >
                  {busyKey === `${quest.id}:challenge` ? '战斗中…' : '战斗推进'}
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
    </div>
  );
}
