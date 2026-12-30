import { useCallback, useEffect, useState } from 'react';
import { Crown, Dumbbell, HandCoins, Landmark, Moon, ScrollText, Sparkles } from 'lucide-react';
import type {
  Wave6cTrainingState,
  Wp9FactionStateResponse,
  Wp9MeditationStateResponse,
  Wp9ReputationStateResponse,
  Wp9TrainingStateResponse,
} from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { formatStatLabel } from '../../../lib/zh-labels';
import { wp9Api } from '../../../net/wp9-api';
import { wp12Api } from '../../../net/wp12-content-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { ModalHeader } from '../../components/ModalChrome';
import { FeatureGate, SelectMenu } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';
import { Wp9OrangeQuestSection } from './Wp9HeroGrowthSections';

type HubTab = 'salary' | 'faction' | 'meditation' | 'training' | 'quests';

const TABS: ReadonlyArray<{ key: HubTab; label: string; icon: typeof Crown }> = [
  { key: 'salary', label: '官职俸禄', icon: HandCoins },
  { key: 'faction', label: '门派宝库', icon: Landmark },
  { key: 'meditation', label: '冥想巡查', icon: Moon },
  { key: 'training', label: '练功房', icon: Dumbbell },
  { key: 'quests', label: '橙将任务', icon: ScrollText },
];

function CardHint({ children }: { children: string }) {
  return <p className="rounded-xl border border-white/10 bg-ink-950/35 p-3 text-[12px] text-mist-300">{children}</p>;
}

function SalaryTab() {
  const [state, setState] = useState<Wp9ReputationStateResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pushToast = useUiStore((store) => store.pushToast);

  const load = useCallback(() => {
    setError(null);
    return wp9Api
      .reputation()
      .then(setState)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '声望读取失败'));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const claim = async () => {
    if (busy || !state || state.salaryClaimedToday) return;
    setBusy(true);
    try {
      const result = await wp9Api.claimSalary();
      setState(result.state);
      pushToast({
        tone: 'reward',
        title: `今日俸禄已领取 · 铜钱 +${formatNumber(result.amount)}`,
        message: `${result.state.rank.name} · 全队增伤 ${result.state.rank.damageBonus}% / 免伤 ${result.state.rank.protectionBonus}%`,
      });
      await usePlayerStore.getState().fetchState({ silent: true });
    } catch {
      // http 层统一提示
    } finally {
      setBusy(false);
    }
  };

  if (error) return <CardHint>{error}</CardHint>;
  if (!state) return <CardHint>正在读取声望与官职…</CardHint>;
  return (
    <div className="space-y-3" data-testid="wp9-salary-tab">
      <section className="rounded-2xl border border-gold-300/25 bg-gold-300/10 p-3">
        <div className="flex items-center gap-2 text-[14px] font-semibold text-gold-100">
          <Crown size={16} aria-hidden="true" />
          <span>{state.rank.name}</span>
          <span className="rounded-full border border-gold-300/25 px-2 py-0.5 text-[11px]">
            声望 {formatNumber(state.reputation)}
          </span>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-ink-950/45 p-2">
            <div className="text-[10px] text-mist-400">每日俸禄</div>
            <div className="tabular-nums text-[14px] font-bold text-gold-100">{formatNumber(state.salaryAmount)}</div>
          </div>
          <div className="rounded-xl bg-ink-950/45 p-2">
            <div className="text-[10px] text-mist-400">全队增伤</div>
            <div className="tabular-nums text-[14px] font-bold text-cinnabar-300">+{state.rank.damageBonus}%</div>
          </div>
          <div className="rounded-xl bg-ink-950/45 p-2">
            <div className="text-[10px] text-mist-400">全队免伤</div>
            <div className="tabular-nums text-[14px] font-bold text-jade-300">+{state.rank.protectionBonus}%</div>
          </div>
        </div>
        <p className="mt-2 text-[11px] leading-4 text-mist-300">
          声望等级 {state.level} · {state.levelName}
          {state.nextRank ? ` · 下一官职 ${state.nextRank.name}（${formatNumber(state.nextRank.fameRequirement)} 声望）` : ' · 已至最高官职'}
        </p>
        <button
          type="button"
          disabled={busy || state.salaryClaimedToday}
          onClick={() => void claim()}
          className={`mt-2 inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border border-gold-300/45 bg-gold-300/20 text-[12px] font-semibold text-gold-100 disabled:opacity-50 ${FOCUS_RING}`}
        >
          <Sparkles size={14} aria-hidden="true" />
          {state.salaryClaimedToday ? '今日已领取' : busy ? '领取中…' : `领取今日俸禄 +${formatNumber(state.salaryAmount)}`}
        </button>
      </section>
      <section className="rounded-2xl border border-white/10 bg-ink-950/35 p-3 text-[11px] leading-5 text-mist-300">
        声望来自天赋突破与橙将任务链。官职按 29 级名臣序列自动晋升，俸禄每日仅可领取一次。
      </section>
    </div>
  );
}

function FactionTab() {
  const [state, setState] = useState<Wp9FactionStateResponse | null>(null);
  const [side, setSide] = useState<1 | 2>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pushToast = useUiStore((store) => store.pushToast);
  const heroes = usePlayerStore((store) => store.snapshot?.heroes ?? []);

  const load = useCallback(() => {
    setError(null);
    return wp9Api
      .factions()
      .then((result) => {
        setState(result);
        if (result.side === 1 || result.side === 2) setSide(result.side);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '门派读取失败'));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (body: Parameters<typeof wp9Api.factionExchange>[0], title: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await wp9Api.factionExchange(body);
      setState(result.state);
      pushToast({
        tone: body.action === 'exchange' ? 'reward' : 'success',
        title,
        message:
          body.action === 'contribute'
            ? `门派贡献 +${result.contributionDelta}`
            : `贡献 ${result.contributionDelta} · 奖励 ${result.rewards.length} 项`,
      });
      await usePlayerStore.getState().fetchState({ silent: true });
    } catch {
      // http 层统一提示
    } finally {
      setBusy(false);
    }
  };

  if (error) return <CardHint>{error}</CardHint>;
  if (!state) return <CardHint>正在读取 11 级门派与 166 条宝库配置…</CardHint>;
  const heroId = heroes.find((hero) => hero.isMainHero)?.id ?? heroes[0]?.id;
  const drops = state.drops.filter((drop) => drop.factionSide === side);

  return (
    <div className="space-y-3" data-testid="wp9-faction-tab">
      <section className="rounded-2xl border border-gold-300/25 bg-gold-300/10 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[13px] font-semibold text-gold-100">
              门派 Lv.{state.level} · {state.title}
            </div>
            <div className="mt-0.5 text-[11px] text-mist-300">
              贡献 {formatNumber(state.contribution)} / {formatNumber(state.contributionLimit)} · 单次兑换 {formatNumber(state.exchangeCost)}
            </div>
          </div>
          <div className="inline-flex overflow-hidden rounded-xl border border-gold-300/30">
            {state.sides.map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setSide(entry.id === 2 ? 2 : 1)}
                className={`min-h-[44px] px-3 text-[11px] font-semibold ${
                  side === entry.id ? 'bg-gold-300/25 text-gold-100' : 'text-mist-300'
                } ${FOCUS_RING}`}
              >
                {entry.name}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void run({ action: 'contribute', side, copper: 5_000 }, '已捐献门派铜钱')}
          className={`mt-2 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-jade-400/45 bg-jade-500/15 text-[12px] font-semibold text-jade-200 disabled:opacity-45 ${FOCUS_RING}`}
        >
          {busy ? '结算中…' : '捐献 5,000 铜钱 → 门派贡献'}
        </button>
      </section>

      <div className="grid gap-1.5 sm:grid-cols-2">
        {drops.map((drop) => (
          <article
            key={drop.id}
            className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-ink-950/35 p-2.5"
          >
            <div className="min-w-0">
              <div className="truncate text-[11px] font-semibold text-mist-100">
                #{drop.id} · {drop.rewardLabel}
              </div>
              <div className="text-[10px] text-mist-400">
                等级 {drop.level} · 概率 {drop.ratio ?? '—'}
              </div>
            </div>
            <button
              type="button"
              disabled={busy || drop.rewardLabel.startsWith('未识别')}
              onClick={() =>
                void run(
                  { action: 'exchange', side, dropId: drop.id, heroId },
                  `已兑换 ${drop.rewardLabel}`,
                )
              }
              className={`min-h-[44px] shrink-0 rounded-xl border border-gold-300/30 px-2.5 text-[11px] font-semibold text-gold-100 disabled:opacity-35 ${FOCUS_RING}`}
            >
              {formatNumber(drop.exchangeCost)} 贡献
            </button>
          </article>
        ))}
      </div>
    </div>
  );
}

function MeditationTab() {
  const [state, setState] = useState<Wp9MeditationStateResponse | null>(null);
  const [busy, setBusy] = useState<'meditate' | 'patrol' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pushToast = useUiStore((store) => store.pushToast);

  const load = useCallback(() => {
    setError(null);
    return wp9Api
      .meditation()
      .then(setState)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '冥想状态读取失败'));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const act = async (action: 'meditate' | 'patrol') => {
    if (busy) return;
    setBusy(action);
    try {
      const result = await wp9Api.meditationAction(action);
      setState(result.state);
      pushToast({
        tone: 'reward',
        title: action === 'meditate' ? '冥想经验已结算' : '今日巡查收益已领取',
        message:
          action === 'meditate'
            ? `武将经验 +${formatNumber(result.gainedExp)}`
            : result.rewards.map((item) => `${formatStatLabel(item.type)} +${formatNumber(item.amount)}`).join(' · '),
      });
      await usePlayerStore.getState().fetchState({ silent: true });
    } catch {
      // http 层统一提示
    } finally {
      setBusy(null);
    }
  };

  if (error) return <CardHint>{error}</CardHint>;
  if (!state) return <CardHint>正在读取冥想与巡查状态…</CardHint>;
  return (
    <div className="space-y-3" data-testid="wp9-meditation-tab">
      <section className="rounded-2xl border border-gold-300/25 bg-gold-300/10 p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[13px] font-semibold text-gold-100">府邸冥想 · Lv.{state.level}</div>
            <div className="mt-0.5 text-[11px] text-mist-300">
              每小时 {formatNumber(state.expPerHour)} 经验 · 最长离线 {state.capHours} 小时
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] text-mist-400">待领取经验</div>
            <div className="tabular-nums text-[16px] font-bold text-gold-100">{formatNumber(state.pendingExp)}</div>
          </div>
        </div>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void act('meditate')}
          className={`mt-2 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-gold-300/45 bg-gold-300/20 text-[12px] font-semibold text-gold-100 disabled:opacity-45 ${FOCUS_RING}`}
        >
          {busy === 'meditate' ? '结算中…' : `领取冥想经验 +${formatNumber(state.pendingExp)}`}
        </button>
      </section>
      <section className="rounded-2xl border border-white/10 bg-ink-950/35 p-3">
        <div className="text-[13px] font-semibold text-mist-100">
          巡查 · {state.patrol.name}
        </div>
        <p className="mt-1 text-[11px] leading-5 text-mist-300">{state.patrol.description}</p>
        <p className="mt-1 text-[11px] text-jade-200">
          训练指点：{state.patrol.trainingName} · {state.patrol.trainingDescription}
        </p>
        <button
          type="button"
          disabled={busy !== null || !state.patrol.claimableToday}
          onClick={() => void act('patrol')}
          className={`mt-2 inline-flex min-h-[44px] w-full items-center justify-center rounded-xl border border-jade-400/45 bg-jade-500/15 text-[12px] font-semibold text-jade-200 disabled:opacity-45 ${FOCUS_RING}`}
        >
          {state.patrol.claimableToday ? '领取今日巡查收益' : '今日巡查已领取'}
        </button>
      </section>
    </div>
  );
}

function TrainingTab() {
  const heroes = usePlayerStore((store) => store.snapshot?.heroes ?? []);
  const [heroId, setHeroId] = useState(heroes[0]?.id ?? '');
  const [state, setState] = useState<Wp9TrainingStateResponse | null>(null);
  // Wave 6C T6C-2：练功房训练入口展示当日免费训练剩余次数与特训符持有量（服务端权威状态，静默降级）。
  const [talismanState, setTalismanState] = useState<Wave6cTrainingState | null>(null);
  const [templateId, setTemplateId] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    heroExpGained: number;
    eventName: string | null;
    eventBonusPct: number;
    heroLevelsGained: number;
    heroLevelBefore: number;
    heroLevelAfter: number;
  } | null>(null);
  const pushToast = useUiStore((store) => store.pushToast);

  useEffect(() => {
    if (heroId && heroes.some((hero) => hero.id === heroId)) return;
    setHeroId(heroes[0]?.id ?? '');
  }, [heroId, heroes]);

  const load = useCallback(() => {
    if (!heroId) {
      setState(null);
      return;
    }
    setError(null);
    void wp9Api
      .training(heroId)
      .then(setState)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '练功房读取失败'));
  }, [heroId]);

  useEffect(() => {
    load();
  }, [load]);

  const reloadTalisman = useCallback(() => {
    void wp12Api
      .trainingState()
      .then(setTalismanState)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    reloadTalisman();
  }, [reloadTalisman]);

  const act = async (
    key: string,
    action: Parameters<typeof wp9Api.trainingAction>[1],
    title: string,
  ) => {
    if (!heroId || busy) return;
    setBusy(key);
    try {
      const result = await wp9Api.trainingAction(heroId, action);
      setState(result.state);
      if (action.action === 'train') reloadTalisman();
      setLastResult({
        heroExpGained: result.heroExpGained,
        eventName: result.eventName,
        eventBonusPct: result.eventBonusPct,
        heroLevelsGained: result.heroLevelsGained,
        heroLevelBefore: result.heroLevelBefore,
        heroLevelAfter: result.heroLevelAfter,
      });
      pushToast({
        tone: 'success',
        title,
        message:
          result.heroExpGained > 0
            ? `武将经验 +${formatNumber(result.heroExpGained)}${
                result.eventName
                  ? ` · ${result.eventName} +${result.eventBonusPct}%`
                  : ''
              }${
                result.heroLevelsGained > 0
                  ? ` · 升级 Lv.${result.heroLevelBefore}→Lv.${result.heroLevelAfter}`
                  : ''
              }`
            : undefined,
      });
      await usePlayerStore.getState().fetchState({ silent: true });
    } catch {
      // http 层统一提示
    } finally {
      setBusy(null);
    }
  };

  if (error) return <CardHint>{error}</CardHint>;
  if (!heroId) return <CardHint>暂无武将，无法进入练功房。</CardHint>;
  if (!state) return <CardHint>正在读取练功房模板与经验表…</CardHint>;

  const selected = state.templates.find((item) => item.id === templateId) ?? state.templates[0];
  return (
    <div className="space-y-3" data-testid="wp9-training-tab">
      <div className="flex gap-2">
        <SelectMenu
          ariaLabel="选择练功武将"
          value={heroId}
          onChange={setHeroId}
          className="min-w-0 flex-1"
          options={heroes.map((hero) => ({
            value: hero.id,
            label: `${hero.name} Lv.${hero.level}`,
          }))}
        />
        <SelectMenu
          ariaLabel="选择练功模板"
          value={String(selected?.id ?? 1)}
          onChange={(val) => setTemplateId(Number(val))}
          className="min-w-0 flex-1"
          options={state.templates.map((item) => ({
            value: String(item.id),
            label: `${item.name} · ${item.characterLevel}级`,
          }))}
        />
      </div>
      {selected ? (
        <p className="rounded-xl border border-white/10 bg-ink-950/35 p-2.5 text-[11px] leading-5 text-mist-300">
          {selected.description || selected.name} · 每级 {formatStatLabel(selected.bonusType)} +{selected.bonusValue} · 上限 {selected.maxLevel} 级
        </p>
      ) : null}
      <div
        className="rounded-xl border border-jade-400/25 bg-jade-500/10 p-2.5 text-[11px] leading-5 text-mist-200"
        data-testid="wp9-training-summary"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] font-semibold text-jade-200">
            练功武将 Lv.{state.heroLevel}/{state.heroLevelCap}
          </span>
          <span className="text-[11px] tabular-nums text-mist-300">
            经验 {formatNumber(state.heroExp)}
            {state.heroNextLevelExp !== null
              ? `/${formatNumber(state.heroNextLevelExp)}`
              : ' · 已达上限'}
          </span>
        </div>
        {state.activeBonuses.length > 0 ? (
          <ul className="mt-1 space-y-0.5">
            {state.activeBonuses.map((bonus) => (
              <li key={`${bonus.slot}:${bonus.eventId}`} className="text-jade-200/90">
                槽 {bonus.slot} · {bonus.eventName}（模板 #{bonus.templateId} Lv.{bonus.level}）经验加成 +{bonus.bonus}%
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-mist-400">当前槽位等级未触发修炼事件，经验加成为 0%。</p>
        )}
      </div>
      {talismanState ? (
        <div
          className="rounded-xl border border-gold-300/25 bg-gold-300/10 p-2.5 text-[11px] leading-5 text-mist-200"
          data-testid="wp9-training-talisman-hint"
        >
          今日免费训练剩余 {talismanState.freeRemaining}/{talismanState.freePerDay} 次 · 持有{' '}
          {talismanState.talismanName} {talismanState.talismanOwned} 张（免费次数用尽后每次训练消耗{' '}
          {talismanState.perTrainingCost} 张，不足时无法训练）
        </div>
      ) : null}
      {lastResult ? (
        <div
          className="rounded-xl border border-gold-300/30 bg-gold-300/10 p-2.5 text-[11px] leading-5 text-gold-100"
          data-testid="wp9-training-last-result"
        >
          <div className="text-[12px] font-semibold">
            最近一次修炼：经验 +{formatNumber(lastResult.heroExpGained)}
          </div>
          <p className="mt-0.5 text-mist-200">
            {lastResult.eventName
              ? `触发事件「${lastResult.eventName}」加成 +${lastResult.eventBonusPct}%`
              : '本次未触发事件加成'}
            {lastResult.heroLevelsGained > 0
              ? ` · 升级 ${lastResult.heroLevelsGained} 次：Lv.${lastResult.heroLevelBefore} → Lv.${lastResult.heroLevelAfter}`
              : ' · 未升级'}
          </p>
        </div>
      ) : null}
      {state.events.length > 0 ? (
        <details className="rounded-xl border border-white/10 bg-ink-950/35 p-2.5 text-[11px] leading-5 text-mist-300">
          <summary className="cursor-pointer text-[12px] font-semibold text-mist-100">
            修炼事件档位（{state.events.length} 档）
          </summary>
          <ul className="mt-1 space-y-0.5" data-testid="wp9-training-events">
            {state.events.map((event) => (
              <li key={event.id}>
                Lv.{event.level} · {event.name}（{event.type}）加成 +{event.bonus}%
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <div className="grid gap-2 sm:grid-cols-2">
        {state.slots.map((slot) => (
          <article
            key={slot.slot}
            className={`rounded-xl border p-2.5 ${
              slot.unlocked ? 'border-gold-300/25 bg-gold-300/8' : 'border-white/10 bg-ink-950/25'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-mist-100">练功槽 {slot.slot}</span>
              <span className="text-[10px] text-mist-400">
                {slot.unlocked ? `Lv.${slot.level}` : `解锁 ${formatNumber(slot.unlockGold)} 元宝`}
              </span>
            </div>
            {slot.unlocked ? (
              <>
                <div className="mt-1 text-[10px] text-mist-400">
                  {slot.templateId ? `模板 #${slot.templateId} · 经验 ${formatNumber(slot.exp)}/${formatNumber(slot.nextLevelExp ?? 0)}` : '尚未指派修炼模板'}
                </div>
                <button
                  type="button"
                  disabled={busy !== null || !selected}
                  onClick={() =>
                    void act(
                      `train-${slot.slot}`,
                      { action: 'train', slotIndex: slot.slot, templateId: selected!.id, times: 1 },
                      `练功槽 ${slot.slot} 修炼完成`,
                    )
                  }
                  className={`mt-2 min-h-[44px] w-full rounded-xl border border-gold-300/40 bg-gold-300/15 text-[11px] font-semibold text-gold-100 disabled:opacity-45 ${FOCUS_RING}`}
                >
                  {busy === `train-${slot.slot}` ? '修炼中…' : '修炼一次'}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() =>
                  void act(
                    `buy-${slot.slot}`,
                    { action: 'buy-slot', slotIndex: slot.slot as 2 | 3 | 4 | 5 },
                    `练功槽 ${slot.slot} 已解锁`,
                  )
                }
                className={`mt-2 min-h-[44px] w-full rounded-xl border border-gold-300/35 text-[11px] font-semibold text-gold-100 disabled:opacity-45 ${FOCUS_RING}`}
              >
                {busy === `buy-${slot.slot}` ? '解锁中…' : `解锁槽位 · ${formatNumber(slot.unlockGold)} 元宝`}
              </button>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}

function Wp9HubPanelBody() {
  const [tab, setTab] = useState<HubTab>('salary');
  const closeModal = useUiStore((store) => store.closeModal);
  const openModal = useUiStore((store) => store.openModal);

  return (
    <div
      className="flex h-[78vh] max-h-[640px] w-full flex-col overflow-hidden rounded-2xl border border-gold-300/30 bg-[#081122] text-mist-100"
      data-testid="wp9-hub-panel"
    >
      <ModalHeader
        icon={<Landmark size={18} aria-hidden="true" />}
        title="府邸养成"
        subtitle="官职俸禄 · 门派宝库 · 冥想巡查 · 关圣帝君/二郎真君/斗姆元君橙将任务"
        onClose={() => closeModal()}
      />
      <div className="grid shrink-0 grid-cols-5 gap-1 border-b border-gold-300/15 px-3 py-2">
        {TABS.map((entry) => {
          const Icon = entry.icon;
          return (
            <button
              key={entry.key}
              type="button"
              role="tab"
              aria-selected={tab === entry.key}
              onClick={() => setTab(entry.key)}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-1.5 text-[11px] font-semibold ${
                tab === entry.key
                  ? 'border-gold-300/60 bg-gold-300/20 text-gold-100'
                  : 'border-white/10 bg-ink-950/30 text-mist-300'
              } ${FOCUS_RING}`}
            >
              <Icon size={14} aria-hidden="true" />
              <span className="truncate">{entry.label}</span>
            </button>
          );
        })}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="mx-auto max-w-4xl">
          <div
            className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold-300/25 bg-gold-300/10 p-2.5"
            data-testid="wp9-fairy-entry"
          >
            <div className="min-w-0">
              <p className="text-[12px] font-semibold text-gold-100">橙将幻境</p>
              <p className="text-[11px] leading-snug text-mist-300">
                 挑战关圣帝君 / 二郎真君 / 斗姆元君神将试炼节点，领取三档星位奖励与战役宝箱。
              </p>
            </div>
            <button
              type="button"
              onClick={() => openModal({ type: 'orange-fairy' })}
              className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gold-300/50 bg-gold-300/20 px-3 text-[12px] font-semibold text-gold-100 ${FOCUS_RING}`}
              data-testid="wp9-open-fairy"
            >
              <Sparkles size={14} aria-hidden="true" />
              进入幻境
            </button>
          </div>
          {tab === 'salary' ? <SalaryTab /> : null}
          {tab === 'faction' ? <FactionTab /> : null}
          {tab === 'meditation' ? <MeditationTab /> : null}
          {tab === 'training' ? <TrainingTab /> : null}
          {tab === 'quests' ? <Wp9OrangeQuestSection /> : null}
        </div>
      </div>
    </div>
  );
}

/**
 * 审计 P1-4：府邸养成（官职俸禄/门派宝库/冥想/练功房）受 GAMEPLAY_UNLOCK_RULES['wp9-hero-depth']（Lv.20）硬锁约束。
 * 未达门槛时只渲染解锁等级提示，不挂载内部请求，避免撞 403。
 */
export function Wp9HubPanel({ playerLevel }: { playerLevel?: number | null } = {}) {
  return (
    <FeatureGate feature="wp9-hero-depth" playerLevel={playerLevel}>
      <Wp9HubPanelBody />
    </FeatureGate>
  );
}
