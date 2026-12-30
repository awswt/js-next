import { useEffect, useRef, useState } from 'react';
import {
  BatteryCharging,
  Castle,
  Flag,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Swords,
} from 'lucide-react';
import type { Wp13AssaultBattleResponse, Wp13AssaultStateResponse } from '@js/shared';
import { formatDateTime, formatNumber, formatRewards } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { openReportReplay } from '../wp15/Wp15Shared';
import { Wp13AssaultShopPanel } from './Wp13AssaultShopPanel';
import { Wp13Error, Wp13Loading, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';

const ASSAULT_FORMATION_SIZE = 8;
const ASSAULT_STAMINA_MAX = 3600;

type AssaultFormationSlot = {
  slot: number;
  heroId: string;
};

type ParsedFormationSlot = AssaultFormationSlot & {
  rawSlot: string;
};

export type AssaultFormationDraft = Record<number, string>;

interface AssaultFormationSnapshot {
  readonly player?: { readonly id?: string };
  readonly heroes?: readonly { readonly id: string }[];
  readonly formation?: readonly { readonly slot: number; readonly heroId: string }[];
}

function parseAssaultFormationDraft(
  current: Readonly<Record<number, string>>,
): ParsedFormationSlot[] {
  return Object.entries(current)
    .map(([rawSlot, heroId]) => ({
      slot: Number(rawSlot),
      heroId,
      rawSlot,
    }))
    .filter(
      ({ slot, heroId, rawSlot }) =>
        /^\d+$/.test(rawSlot) &&
        String(slot) === rawSlot &&
        Number.isInteger(slot) &&
        slot >= 0 &&
        slot < ASSAULT_FORMATION_SIZE &&
        heroId.length > 0,
    )
    .sort((first, second) => first.slot - second.slot);
}

export function pruneAssaultFormationDraft(
  current: Readonly<Record<number, string>>,
  ownedHeroIds: ReadonlySet<string>,
  deadHeroIds: readonly string[],
): AssaultFormationDraft {
  const deadHeroIdSet = new Set(deadHeroIds);
  const next: AssaultFormationDraft = {};
  const selectedHeroIds = new Set<string>();
  for (const entry of parseAssaultFormationDraft(current)) {
    if (next[entry.slot] !== undefined || selectedHeroIds.has(entry.heroId)) continue;
    if (!ownedHeroIds.has(entry.heroId) || deadHeroIdSet.has(entry.heroId)) continue;
    next[entry.slot] = entry.heroId;
    selectedHeroIds.add(entry.heroId);
  }
  return next;
}

export function buildAssaultFormationSlots(
  current: Readonly<Record<number, string>>,
  ownedHeroIds: ReadonlySet<string>,
  deadHeroIds: readonly string[],
): AssaultFormationSlot[] {
  const pruned = pruneAssaultFormationDraft(current, ownedHeroIds, deadHeroIds);
  return parseAssaultFormationDraft(pruned).map(({ slot, heroId }) => ({ slot, heroId }));
}

export function buildInitialAssaultFormationDraft(
  snapshot: AssaultFormationSnapshot | null | undefined,
  deadHeroIds: readonly string[],
): AssaultFormationDraft {
  if (!snapshot) return {};
  const ownedHeroIds = new Set((snapshot.heroes ?? []).map((hero) => hero.id));
  const deadHeroIdSet = new Set(deadHeroIds);
  const selectedHeroIds = new Set<string>();
  const draft: AssaultFormationDraft = {};
  for (const entry of snapshot.formation ?? []) {
    if (
      !Number.isInteger(entry.slot) ||
      entry.slot < 0 ||
      entry.slot >= ASSAULT_FORMATION_SIZE ||
      draft[entry.slot] !== undefined ||
      selectedHeroIds.has(entry.heroId) ||
      !ownedHeroIds.has(entry.heroId) ||
      deadHeroIdSet.has(entry.heroId)
    ) {
      continue;
    }
    draft[entry.slot] = entry.heroId;
    selectedHeroIds.add(entry.heroId);
  }
  return draft;
}

export function toggleAssaultFormationHero(
  current: Readonly<Record<number, string>>,
  heroId: string,
  ownedHeroIds: ReadonlySet<string>,
  deadHeroIds: readonly string[],
): AssaultFormationDraft {
  const pruned = pruneAssaultFormationDraft(current, ownedHeroIds, deadHeroIds);
  const selectedEntry = parseAssaultFormationDraft(pruned).find(
    (entry) => entry.heroId === heroId,
  );
  if (selectedEntry) {
    const next = { ...pruned };
    delete next[selectedEntry.slot];
    return next;
  }
  if (!ownedHeroIds.has(heroId) || deadHeroIds.includes(heroId)) return pruned;
  const occupiedSlots = new Set(Object.keys(pruned).map((rawSlot) => Number(rawSlot)));
  let openSlot = 0;
  while (openSlot < ASSAULT_FORMATION_SIZE && occupiedSlots.has(openSlot)) openSlot += 1;
  if (openSlot >= ASSAULT_FORMATION_SIZE) return pruned;
  return { ...pruned, [openSlot]: heroId };
}

function openAssaultReplay(battle: Wp13AssaultBattleResponse): void {
  if (!battle.battleReport) return;
  openReportReplay(battle.battleReport, {
    won: battle.won,
    title: `要塞第 ${battle.level} 层`,
    opponentName: battle.boss ? '要塞守将' : `要塞守军（怪物类型 ${battle.monsterType}）`,
    source: 'wp13',
    chapterName: '军团与跨服竞技',
    rewards: battle.rewards,
  });
}

export function Wp13AssaultSection({
  initialState,
}: {
  initialState?: Wp13AssaultStateResponse;
}) {
  const subscribedSnapshot = usePlayerStore((store) => store.snapshot);
  const snapshot = subscribedSnapshot ?? usePlayerStore.getState().snapshot;
  const syncedPlayerIdRef = useRef<string | null>(snapshot?.player?.id ?? null);
  const [state, setState] = useState<Wp13AssaultStateResponse | null>(initialState ?? null);
  const [activeTab, setActiveTab] = useState<'war' | 'shop'>('war');
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState ? 'ready' : 'loading',
  );
  const [selectedLevel, setSelectedLevel] = useState(initialState?.profile.maxLevel ?? 1);
  const [busy, setBusy] = useState<string | null>(null);
  const [last, setLast] = useState<Wp13AssaultBattleResponse | null>(null);
  const [formationDraft, setFormationDraft] = useState<AssaultFormationDraft>(() =>
    buildInitialAssaultFormationDraft(snapshot, initialState?.war.deadHeroIds ?? []),
  );

  const load = async () => {
    try {
      const next = await wp13Api.assaultState();
      setState(next);
      setSelectedLevel(next.profile.maxLevel);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  };

  useEffect(() => {
    if (!initialState) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const deadHeroIds = state?.war.deadHeroIds ?? [];
    const ownedHeroIds = new Set((snapshot?.heroes ?? []).map((hero) => hero.id));
    const playerId = snapshot?.player?.id ?? null;
    setFormationDraft((current) => {
      if (snapshot && syncedPlayerIdRef.current !== playerId) {
        syncedPlayerIdRef.current = playerId;
        return buildInitialAssaultFormationDraft(snapshot, deadHeroIds);
      }
      return pruneAssaultFormationDraft(current, ownedHeroIds, deadHeroIds);
    });
  }, [snapshot, state?.war.deadHeroIds]);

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

  const battle = (level: number) => {
    if (!state) return;
    const currentSnapshot = usePlayerStore.getState().snapshot;
    const ownedHeroIds = new Set((currentSnapshot?.heroes ?? []).map((hero) => hero.id));
    const formation = buildAssaultFormationSlots(
      formationDraft,
      ownedHeroIds,
      state.war.deadHeroIds,
    );
    void run(`battle:${level}`, async () => {
      const response = await wp13Api.assaultBattle(
        level,
        formation.length > 0 ? { formation } : undefined,
      );
      setLast(response);
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      openAssaultReplay(response);
      useUiStore.getState().pushToast({
        tone: response.won ? 'reward' : 'info',
        title: `要塞第 ${level} 层${response.won ? '胜利' : '落败'}`,
        message: `${response.boss ? 'Boss' : '普通守军'} · 怪物类型 ${response.monsterType} · 积分 +${response.scoreGained}${response.doubled ? '（双倍）' : ''} · ${formatRewards(response.rewards)}`,
      });
    });
  };

  const buyStamina = () =>
    run('stamina', async () => {
      const response = await wp13Api.assaultBuyStamina();
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
    });

  const buyDouble = () =>
    run('double', async () => {
      const response = await wp13Api.assaultBuyDouble();
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
    });

  const claimDaily = () =>
    run('daily', async () => {
      const response = await wp13Api.assaultClaim();
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: '要塞每日积分奖励已领取',
        message: formatRewards(response.rewards),
      });
    });

  const claimLevel = (level: number) =>
    run(`claim:${level}`, async () => {
      const response = await wp13Api.assaultClaim(level);
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `要塞第 ${level} 层通关奖励`,
        message: formatRewards(response.rewards),
      });
    });

  const reviveHero = (heroId: string) =>
    run(`revive:${heroId}`, async () => {
      const response = await wp13Api.assaultRevive(heroId);
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      const revivedHero = usePlayerStore
        .getState()
        .snapshot?.heroes.find((hero) => hero.id === heroId);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: revivedHero ? `${revivedHero.name} 已复活` : '阵亡武将已复活',
        message: `消耗 ${response.goldCost} 金币`,
      });
    });

  const refreshWar = () =>
    run('refresh', async () => {
      const response = await wp13Api.assaultRefresh();
      setState(response.state);
      useUiStore.getState().pushToast({
        tone: 'info',
        title: '要塞据点已刷新',
        message: `当前第 ${response.state.war.layer} 层`,
      });
    });

  const finishLayer = () =>
    run('finish', async () => {
      const response = await wp13Api.assaultFinish();
      setState(response.state);
      usePlayerStore.getState().applySnapshot(response.playerState);
      setSelectedLevel(
        response.state.levels.some((level) => level.level === response.nextLayer)
          ? response.nextLayer
          : response.state.profile.maxLevel,
      );
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `要塞第 ${response.layer} 层已完成`,
        message: `进入第 ${response.nextLayer} 层`,
      });
    });

  if (status === 'loading' && !state) return <Wp13Loading label="正在读取要塞征讨…" />;
  if (status === 'error' && !state) return <Wp13Error message="要塞数据加载失败" onRetry={() => void load()} />;
  if (!state) return null;

  const selected = state.levels.find((item) => item.level === selectedLevel) ?? state.levels[0] ?? null;
  const refreshAt = state.war.refreshAt;
  const refreshCooldownSec = Math.max(0, Math.ceil((refreshAt - Date.now()) / 1000));
  const refreshDisabled = busy !== null || refreshCooldownSec > 0;
  const deadHeroIds = state.war.deadHeroIds;
  const deadHeroIdSet = new Set(deadHeroIds);
  const heroes = snapshot?.heroes ?? [];
  const ownedHeroIds = new Set(heroes.map((hero) => hero.id));
  const heroNameById = new Map(heroes.map((hero) => [hero.id, hero.name]));
  const formationSlots = buildAssaultFormationSlots(
    formationDraft,
    ownedHeroIds,
    deadHeroIds,
  );
  const selectedSlotByHeroId = new Map(
    formationSlots.map((entry) => [entry.heroId, entry.slot]),
  );

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="wp13-assault-section">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2" role="tablist" aria-label="强袭功能">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'war'}
            data-testid="wp13-assault-tab-war"
            className={activeTab === 'war' ? 'rounded border border-gold-400 px-3 py-1 text-xs text-gold-200' : 'rounded border border-mist-700 px-3 py-1 text-xs text-mist-300'}
            onClick={() => setActiveTab('war')}
          >
            要塞征讨
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'shop'}
            data-testid="wp13-assault-tab-shop"
            className={activeTab === 'shop' ? 'rounded border border-gold-400 px-3 py-1 text-xs text-gold-200' : 'rounded border border-mist-700 px-3 py-1 text-xs text-mist-300'}
            onClick={() => setActiveTab('shop')}
          >
            强袭商店
          </button>
        </div>
      </div>
      {activeTab === 'shop' ? (
        <Wp13AssaultShopPanel />
      ) : (
      <>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Wp13Stat label="最高解锁" value={`第 ${state.profile.maxLevel} 层`} hint={`${state.seasonKey}`} />
        <Wp13Stat label="累计积分" value={formatNumber(state.profile.score)} />
        <Wp13Stat
          label="要塞体力"
          value={formatNumber(state.profile.stamina)}
          hint={`上限 ${ASSAULT_STAMINA_MAX} · 今日 ${state.profile.battlesToday} 场`}
        />
        <Wp13Stat label="双倍剩余" value={formatNumber(state.profile.doubleRemaining)} hint="每场双倍积分/奖励" />
        <Wp13Stat label="每日奖励" value={state.dailyClaim.claimed ? '已领取' : state.dailyClaim.claimable ? '可领取' : '待挑战'} />
      </div>

      <section className={`${WP13_CARD} mb-3`} data-testid="wp13-assault-war">
        <Wp13SectionTitle
          title="要塞战况"
          detail="攻破据点积累进度，完成本层后推进下一层"
          action={
            <div className="flex flex-wrap items-center gap-2">
              <SealButton
                variant="secondary"
                loading={busy === 'refresh'}
                disabled={refreshDisabled}
                onClick={() => void refreshWar()}
                className="px-3"
                data-testid="wp13-assault-refresh"
              >
                <RefreshCw size={14} aria-hidden="true" />
                {refreshCooldownSec > 0 ? `刷新冷却 ${refreshCooldownSec}s` : '刷新要塞'}
              </SealButton>
              <SealButton
                variant="secondary"
                loading={busy === 'finish'}
                disabled={busy !== null || !state.war.finishReady}
                onClick={() => void finishLayer()}
                className="px-3"
                data-testid="wp13-assault-finish"
              >
                <Flag size={14} aria-hidden="true" />
                完成本层
              </SealButton>
            </div>
          }
        />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-mist-300">
          <span data-testid="wp13-assault-war-layer">当前层：第 {state.war.layer} 层</span>
          <span data-testid="wp13-assault-strongholds">
            据点进度：{state.war.strongholdsCleared}/{state.war.strongholdTotal}
          </span>
          <span data-testid="wp13-assault-dead-count">阵亡武将：{deadHeroIds.length}</span>
          <span data-testid="wp13-assault-refresh-at">
            下次刷新：{formatDateTime(state.war.refreshAt)}
          </span>
        </div>
        <div
          className="mt-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
          data-testid="wp13-assault-dead-heroes"
        >
          {deadHeroIds.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] text-mist-300">阵亡名单</span>
              {deadHeroIds.map((heroId) => (
                <div
                  key={heroId}
                  className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-cinnabar-400/25 bg-cinnabar-500/8 py-1 pl-2.5 pr-1 text-[12px] text-cinnabar-100"
                >
                  <span>{heroNameById.get(heroId) ?? `武将 ${heroId}`}</span>
                  <SealButton
                    variant="secondary"
                    loading={busy === `revive:${heroId}`}
                    disabled={busy !== null}
                    onClick={() => void reviveHero(heroId)}
                    className="px-3"
                    data-testid={`wp13-assault-revive-${heroId}`}
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    复活（10 金币）
                  </SealButton>
                </div>
              ))}
            </div>
          ) : (
            <span className="text-[12px] text-mist-400">当前无阵亡武将</span>
          )}
        </div>
      </section>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
        <section className={WP13_CARD}>
          <Wp13SectionTitle title="十层据点" detail="层层推进，积分达到目标解锁下一层" />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {state.levels.map((level) => (
              <button
                key={level.level}
                type="button"
                aria-pressed={level.level === selectedLevel}
                onClick={() => setSelectedLevel(level.level)}
                className={`min-h-[84px] rounded-xl border px-2.5 py-2 text-left ${
                  level.level === selectedLevel
                    ? 'border-gold-200/70 bg-gold-300/12'
                    : level.unlocked
                      ? 'border-jade-300/30 bg-jade-400/7'
                      : 'border-white/8 bg-white/[0.02] opacity-65'
                }`}
                data-testid={`wp13-assault-level-${level.level}`}
              >
                <div className="flex items-center justify-between text-[13px] font-semibold text-mist-100">
                  <span>第 {level.level} 层</span>
                  {level.cleared ? <span className="text-[10px] text-jade-300">已通</span> : null}
                </div>
                <div className="mt-1 text-[11px] text-mist-400">
                  目标 {formatNumber(level.scoreTarget)} · 体力 {level.staminaCost}
                </div>
                <div className="text-[11px] text-gold-200/80">
                  {level.unlocked ? `怪物 ${level.monsterCount}` : '未解锁'}
                </div>
              </button>
            ))}
          </div>
        </section>

        <div className="flex flex-col gap-3">
          <section className={WP13_CARD}>
            <Wp13SectionTitle
              title="要塞行动"
              detail={selected ? `第 ${selected.level} 层 · Boss 概率 ${selected.bossChance}%` : ''}
            />
            {selected ? (
              <>
                <div className={`${WP13_SUBCARD} mb-2 text-[12px] text-mist-300`}>
                  预计积分 {formatNumber(selected.scoreTarget)} · 消耗体力 {selected.staminaCost} · 奖励预览{' '}
                  {formatRewards(selected.rewardPreview)}
                </div>
                <div className="grid gap-2">
                  <SealButton
                    loading={busy === `battle:${selected.level}`}
                    disabled={busy !== null || !selected.unlocked}
                    onClick={() => void battle(selected.level)}
                  >
                    <Swords size={15} aria-hidden="true" />
                    挑战第 {selected.level} 层
                  </SealButton>
                  <SealButton
                    variant="secondary"
                    loading={busy === `claim:${selected.level}`}
                    disabled={busy !== null || !selected.cleared}
                    onClick={() => void claimLevel(selected.level)}
                  >
                    领取本层通关奖励
                  </SealButton>
                </div>
              </>
            ) : null}

            <div className={`${WP13_SUBCARD} mt-2`} data-testid="wp13-assault-formation">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <div>
                  <div className="text-[12px] font-semibold text-gold-100">出征阵容（可选）</div>
                  <div className="text-[11px] text-mist-400">最多 8 人；不选择时使用默认阵容</div>
                </div>
                <span className="text-[11px] tabular-nums text-mist-300">
                  已选 {formationSlots.length}/8
                </span>
              </div>
              {heroes.length > 0 ? (
                <>
                  <div
                    className="mt-2 grid grid-cols-8 gap-1"
                    data-testid="wp13-assault-formation-slots"
                  >
                    {Array.from({ length: ASSAULT_FORMATION_SIZE }, (_, slotIndex) => {
                      const slot = slotIndex;
                      const entry = formationSlots.find((item) => item.slot === slot);
                      const hero = entry
                        ? heroes.find((item) => item.id === entry.heroId)
                        : undefined;
                      return (
                        <button
                          key={slot}
                          type="button"
                          disabled={!entry}
                          aria-label={
                            entry
                              ? `移除第 ${slot + 1} 位 ${hero?.name ?? entry.heroId}`
                              : `第 ${slot + 1} 位空位`
                          }
                          onClick={() => {
                            if (!entry) return;
                            setFormationDraft((current) =>
                              toggleAssaultFormationHero(
                                current,
                                entry.heroId,
                                ownedHeroIds,
                                deadHeroIds,
                              ),
                            );
                          }}
                          className={`flex min-h-[44px] min-w-0 flex-col items-center justify-center rounded-lg border px-1 py-1 text-center ${
                            entry
                              ? 'border-gold-200/55 bg-gold-300/12 text-gold-50'
                              : 'border-white/8 bg-white/[0.02] text-mist-500'
                          }`}
                          data-testid={`wp13-assault-slot-${slot + 1}`}
                        >
                          <span className="text-[9px] tabular-nums opacity-75">{slot + 1}</span>
                          <span className="max-w-full truncate text-[10px]">
                            {hero?.name ?? entry?.heroId ?? '空位'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div
                    className="thin-scroll mt-2 flex gap-1.5 overflow-x-auto pb-1"
                    data-testid="wp13-assault-hero-list"
                  >
                    {heroes.map((hero) => {
                      const dead = deadHeroIdSet.has(hero.id);
                      const selectedSlot = selectedSlotByHeroId.get(hero.id);
                      const selected = selectedSlot !== undefined;
                      const atLimit = !selected && formationSlots.length >= ASSAULT_FORMATION_SIZE;
                      return (
                        <button
                          key={hero.id}
                          type="button"
                          aria-pressed={selected}
                          disabled={dead || atLimit}
                          onClick={() =>
                            setFormationDraft((current) =>
                              toggleAssaultFormationHero(
                                current,
                                hero.id,
                                ownedHeroIds,
                                deadHeroIds,
                              ),
                            )
                          }
                          className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                            selected
                              ? 'border-gold-200/65 bg-gold-300/14'
                              : 'border-white/10 bg-white/[0.03]'
                          }`}
                          data-testid={`wp13-assault-hero-${hero.id}`}
                        >
                          <div className="text-[11px] font-semibold text-mist-100">{hero.name}</div>
                          <div className="text-[10px] text-mist-400">
                            {dead
                              ? '阵亡'
                              : selected
                                ? `第 ${selectedSlot + 1} 位`
                                : `Lv.${hero.level}`}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <p className="mt-1.5 text-[11px] text-mist-400">
                  武将列表尚未载入，可直接按默认阵容出征。
                </p>
              )}
            </div>

            {last ? (
              <div
                className={`${WP13_SUBCARD} mt-2 border-gold-200/20 bg-gold-300/8 text-[12px] text-mist-200`}
                data-testid="wp13-assault-last-result"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                      last.won
                        ? 'border-jade-300/40 bg-jade-400/14 text-jade-100'
                        : 'border-cinnabar-400/45 bg-cinnabar-500/16 text-cinnabar-100'
                    }`}
                  >
                    {last.won ? '胜利' : '落败'}
                  </span>
                  <span>第 {last.level} 层</span>
                  <span>
                    {last.boss ? 'Boss' : '普通守军'} · 怪物类型 {last.monsterType}
                  </span>
                </div>
                <div className="mt-1.5 text-gold-100">
                  积分 +{last.scoreGained}
                  {last.doubled ? '（双倍）' : ''} · 解锁至第 {last.unlockedLevel} 层
                </div>
                <div className="mt-0.5">奖励：{formatRewards(last.rewards)}</div>
                {last.battleReport ? (
                  <div className="mt-2">
                    <SealButton
                      variant="secondary"
                      onClick={() => openAssaultReplay(last)}
                      className="px-3"
                    >
                      <ScrollText size={14} aria-hidden="true" />
                      查看战报
                    </SealButton>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className={WP13_CARD}>
            <Wp13SectionTitle title="补给与每日结算" />
            <div className="grid grid-cols-2 gap-2">
              <SealButton
                variant="secondary"
                loading={busy === 'stamina'}
                disabled={busy !== null}
                onClick={() => void buyStamina()}
              >
                <BatteryCharging size={14} aria-hidden="true" />
                +200 体力（50 金币）
              </SealButton>
              <SealButton
                variant="secondary"
                loading={busy === 'double'}
                disabled={busy !== null || state.profile.doubleRemaining >= 3}
                onClick={() => void buyDouble()}
              >
                <Castle size={14} aria-hidden="true" />
                双倍次数（100 金币）
              </SealButton>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-white/10 p-2.5">
              <div>
                <div className="text-[12px] font-semibold text-gold-100">每日积分奖励</div>
                <div className="text-[11px] text-mist-400">{formatRewards(state.dailyClaim.rewards)}</div>
              </div>
              <SealButton
                variant="secondary"
                loading={busy === 'daily'}
                disabled={busy !== null || !state.dailyClaim.claimable || state.dailyClaim.claimed}
                onClick={() => void claimDaily()}
                className="px-3"
              >
                {state.dailyClaim.claimed ? '今日已领' : '领取'}
              </SealButton>
            </div>
          </section>
        </div>
      </div>
      </>
      )}
    </div>
  );
}