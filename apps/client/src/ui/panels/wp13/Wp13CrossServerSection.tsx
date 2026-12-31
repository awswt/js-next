import { useEffect, useRef, useState } from 'react';
import {
  WP13_CRAFT_SIGN_MIN_LEVEL,
  canSaveCraftLegion,
  isCraftSignOpen,
} from '@js/shared';
import {
  Award,
  Clock,
  Crosshair,
  Hammer,
  Map,
  RefreshCw,
  Shield,
  ShoppingBag,
  Swords,
  UsersRound,
} from 'lucide-react';
import { TeamfightPointsCard } from '../../wave7/TeamfightPointsCard';
import { CraftBetEntrySection } from './CraftBetSection';
import { CraftSupportRewardCard } from './CraftSupportRewardCard';
import type {
  Wp13CraftSupportMatchType,
  Wp13CraftSupportResponse,
  Wp13CraftStateResponse,
  Wp13TeamfightCommandRequest,
  Wp13TeamfightCommandResponse,
  Wp13TeamfightStateResponse,
} from '@js/shared';
import { formatDateTime, formatNumber, formatRewards } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton, SelectMenu } from '../../kit';
import { makeRequestId, openReportReplay } from '../wp15/Wp15Shared';
import { Wp13Error, Wp13Loading, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';
import { HeroTreasurePanel } from './HeroTreasurePanel';

type TeamfightCity = Wp13TeamfightStateResponse['cities'][number];
export type TeamfightBattle = NonNullable<Wp13TeamfightCommandResponse['battle']>;
type TeamfightShopItem = NonNullable<Wp13TeamfightStateResponse['shops']>[number];

export interface TeamfightCityAction {
  command: 1 | 2 | 7 | 8 | 11;
  label: string;
  disabled?: boolean;
}

const CITY_TYPE_LABEL: Record<number, string> = {
  1: '大本营',
  2: '墓地',
  3: '炮塔',
  4: '矿场',
  5: '铁匠铺',
  6: '传送点',
  7: '关隘',
  8: '据点',
};

function teamfightSideLabel(side: number): string {
  if (side === 2) return '红方';
  if (side === 3) return '蓝方';
  return '中立';
}

export function teamfightCityActions(
  state: Wp13TeamfightStateResponse,
  city: TeamfightCity,
): TeamfightCityAction[] {
  const profile = state.profile;
  if (!state.signed || !profile || profile.status !== 0) return [];
  const stationCityId = profile.stationCityId;
  const garrison = city.garrison ?? 0;
  const hasDefenders = garrison > 0 || Boolean(city.ownerPlayerId);
  const enemyCity = city.side !== profile.side;

  if (city.id === stationCityId) {
    const actions: TeamfightCityAction[] = [];
    if (city.type === 5) {
      actions.push({ command: 8, label: '锻造', disabled: profile.minedCount <= 0 });
    } else if (city.type === 4) {
      actions.push({ command: 7, label: '采矿' });
    }
    if (enemyCity && hasDefenders) {
      actions.push({ command: 2, label: '攻城' });
    } else if (enemyCity && city.type !== 2) {
      actions.push({ command: 11, label: '占领' });
    }
    return actions;
  }

  if (!city.adjacentCityIds.includes(stationCityId)) return [];
  const actions: TeamfightCityAction[] = [{ command: 1, label: '行军' }];
  if (enemyCity && hasDefenders) actions.push({ command: 2, label: '攻城' });
  return actions;
}

export function openTeamfightReplay(battle: TeamfightBattle, cityName: string): void {
  openReportReplay(battle.battleReport, {
    won: battle.won,
    title: `团战 · ${cityName}`,
    opponentName: battle.opponentPlayerId ? '敌方玩家' : '团战守军',
    source: 'wp13',
    chapterName: '军团与跨服竞技',
  });
}

function cityName(state: Wp13TeamfightStateResponse, cityId: number): string {
  return state.cities.find((city) => city.id === cityId)?.name ?? `城点 #${cityId}`;
}

function statusSummary(
  state: Wp13TeamfightStateResponse,
  now: number,
): { label: string; detail: string } {
  const profile = state.profile;
  if (!state.signed || !profile) {
    return {
      label: '尚未报名',
      detail: `本季 ${state.season?.key ?? '团战'} · 个人或同盟均可报名，同盟报名需先加入同盟`,
    };
  }
  const stationName = cityName(state, profile.stationCityId);
  const until =
    profile.status === 1
      ? (profile.moveArriveAt ?? profile.statusUntil)
      : profile.statusUntil;
  const remaining = until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1000));
  if (profile.status === 1) {
    const target =
      profile.movingToCityId === null ? '目标城池' : cityName(state, profile.movingToCityId);
    return {
      label: `${teamfightSideLabel(profile.side)} · 行军中`,
      detail:
        remaining > 0
          ? `由 ${stationName} 前往 ${target}，约 ${remaining} 秒后抵达`
          : `正在抵达 ${target}`,
    };
  }
  if (profile.status === 4) {
    return {
      label: `${teamfightSideLabel(profile.side)} · 采矿中`,
      detail: remaining > 0 ? `约 ${remaining} 秒完成，已采 ${profile.minedCount} 份矿材` : '采矿即将完成',
    };
  }
  if (profile.status === 5) {
    return {
      label: `${teamfightSideLabel(profile.side)} · 占领中`,
      detail: remaining > 0 ? `约 ${remaining} 秒后占领 ${stationName}` : `即将占领 ${stationName}`,
    };
  }
  return {
    label: `${teamfightSideLabel(profile.side)} · 待命`,
    detail: `驻地 ${stationName} · 已采 ${profile.minedCount} 份矿材 · 报名时间 ${formatDateTime(profile.signedAt)}`,
  };
}

export function Wp13CrossServerSection({
  initialTeamfight,
  initialCraft,
}: {
  initialTeamfight?: Wp13TeamfightStateResponse;
  initialCraft?: Wp13CraftStateResponse;
} = {}) {
  const [teamfight, setTeamfight] = useState<Wp13TeamfightStateResponse | null>(
    initialTeamfight ?? null,
  );
  const [craft, setCraft] = useState<Wp13CraftStateResponse | null>(initialCraft ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialTeamfight && initialCraft ? 'ready' : 'loading',
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [lastBattle, setLastBattle] = useState<{
    battle: TeamfightBattle;
    cityName: string;
  } | null>(null);
  const [shopBalance, setShopBalance] = useState<number | null>(null);
  const [craftTargetId, setCraftTargetId] = useState('');
  const [heroTreasureOpen, setHeroTreasureOpen] = useState(false);
  const [craftMatchType, setCraftMatchType] = useState<Wp13CraftSupportMatchType>(1);
  const [lastCraftSupport, setLastCraftSupport] =
    useState<Wp13CraftSupportResponse['support'] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const autoReloadedUntilRef = useRef<number | null>(null);

  const load = async () => {
    try {
      const [tf, cr] = await Promise.all([wp13Api.teamfightState(), wp13Api.craftState()]);
      setTeamfight(tf);
      setCraft(cr);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  };

  useEffect(() => {
    if (!initialTeamfight || !initialCraft) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const profileStatus = teamfight?.profile?.status ?? 0;
  const activeUntil =
    profileStatus === 1
      ? (teamfight?.profile?.moveArriveAt ?? teamfight?.profile?.statusUntil ?? null)
      : profileStatus === 4 || profileStatus === 5
        ? (teamfight?.profile?.statusUntil ?? null)
        : null;
  useEffect(() => {
    if (profileStatus !== 1 && profileStatus !== 4 && profileStatus !== 5) {
      autoReloadedUntilRef.current = null;
      return;
    }
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [profileStatus]);

  useEffect(() => {
    if (activeUntil === null) return;
    if (now < activeUntil) return;
    if (autoReloadedUntilRef.current === activeUntil) return;
    autoReloadedUntilRef.current = activeUntil;
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUntil, now]);

  if (status === 'loading' && (!teamfight || !craft)) {
    return <Wp13Loading label="正在读取跨服团战与争霸赛配置…" />;
  }
  if (status === 'error' && (!teamfight || !craft)) {
    return <Wp13Error message="跨服配置加载失败" onRetry={() => void load()} />;
  }
  if (!teamfight || !craft) return null;

  const run = async (key: string, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await action();
    } catch {
      return;
    } finally {
      setBusy(null);
    }
  };

  const sign = (withGuild: boolean) =>
    run(`sign:${withGuild ? 'guild' : 'solo'}`, async () => {
      const response = await wp13Api.teamfightSign(withGuild);
      setTeamfight(response.state);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: '团战报名成功',
        message: `${teamfightSideLabel(response.side)} · 驻地 ${cityName(response.state, response.basecampCityId)}`,
      });
    });

  const executeCommand = (command: 1 | 2 | 7 | 8 | 11, city: TeamfightCity) =>
    run(`command:${command}:${city.id}`, async () => {
      const body: Wp13TeamfightCommandRequest = { command, idCity: city.id };
      const response = await wp13Api.teamfightCommand(body);
      setTeamfight(response.state);
      if (response.battle) {
        setLastBattle({ battle: response.battle, cityName: city.name });
        openTeamfightReplay(response.battle, city.name);
      }
      useUiStore.getState().pushToast({
        tone: response.battle?.won ? 'reward' : 'info',
        title: '团战指令完成',
        message: response.message,
      });
    });

  const buyShopItem = (item: TeamfightShopItem) =>
    run(`shop:${item.id}`, async () => {
      const response = await wp13Api.teamfightShopBuy(
        item.id,
        makeRequestId('teamfight-shop'),
      );
      setTeamfight(response.state);
      setShopBalance(response.honorPointBalance);
      usePlayerStore.getState().applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: '团战荣誉商店兑换成功',
        message: `消耗 ${response.honorPointConsumed} 荣誉点 · ${formatRewards(response.rewards)}`,
      });
    });

  const supportCraft = () =>
    run('craft-support', async () => {
      const targetPlayerId = craftTargetId.trim();
      if (!targetPlayerId) return;
      const response = await wp13Api.craftSupport({
        targetPlayerId,
        matchType: craftMatchType,
        requestId: makeRequestId('craft-support'),
      });
      setCraft(response.state);
      setLastCraftSupport(response.support);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: '争霸赛助威成功',
        // ref: 契约变更 CC-03：原断言 WP13 早期误读 bonusRate 为加成百分比 → 原版 texts 20738/20740 助威获胜奖励文案
        message: `支持成功。如果您支持的选手获胜，您将获得支持奖励（${Math.floor(response.support.moneyBonus / 10000)}万钱币 + 金钻 ${response.support.diamondBonus}）。`,
      });
    });

  const signCraft = (matchType: Wp13CraftSupportMatchType) =>
    run(`craft-sign:${matchType}`, async () => {
      const response = await wp13Api.craftSign(matchType, makeRequestId('craft-sign'));
      setCraft(response.state);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: '争霸赛报名成功',
        message: `战力 ${formatNumber(response.signup.battleScore)} · 先手 ${formatNumber(response.signup.battleInitiative)} · ${response.signup.generalCount} 名武将`,
      });
    });

  const saveCraftLegion = (matchType: Wp13CraftSupportMatchType) =>
    run(`craft-legion:${matchType}`, async () => {
      const response = await wp13Api.craftSaveLegion(matchType);
      setCraft(response.state);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: '争霸赛阵容已保存',
        message: `战力 ${formatNumber(response.signup.battleScore)} · 先手 ${formatNumber(response.signup.battleInitiative)} · ${response.signup.generalCount} 名武将`,
      });
    });

  const currentStatus = statusSummary(teamfight, now);
  const profile = teamfight.profile;

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="wp13-cross-section">
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        <Wp13Stat label="团战地图" value={teamfight.map.name} hint={`${teamfight.cities.length} 城点`} />
        <Wp13Stat label="团战 Buff" value={formatNumber(teamfight.buffCount)} hint={`${teamfight.buffers.length} 类展示`} />
        <Wp13Stat label="矿点 / 炮塔" value={`${teamfight.mines.length} / ${teamfight.turrets.length}`} />
        <Wp13Stat label="争霸赛周期" value={`${craft.times.length} 套`} hint={`${craft.bets.length} 个竞猜`} />
        <div className="flex flex-col gap-1">
        <Wp13Stat label="英雄帖商店" value={formatNumber(craft.shopItemCount)} hint={`${craft.craftGeneralCount} 名争霸将`} />
          <button
            type="button"
            data-testid="open-hero-treasure-btn"
            onClick={() => setHeroTreasureOpen(true)}
            className="min-h-[32px] rounded-md border border-gold-300/45 bg-ink-900/45 px-2 text-[11px] font-semibold text-gold-100 hover:border-gold-200/75"
          >
            进入珍宝阁
          </button>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className={WP13_CARD}>
          <Wp13SectionTitle
            title="跨服团战 47 城"
            detail={teamfight.map.desc || '城市、矿点、炮塔与 Buff 配置投影'}
            action={
              teamfight.season ? (
                <span className="rounded-full border border-gold-300/30 px-2 py-0.5 text-[11px] text-gold-100">
                  赛季 {teamfight.season.key}
                </span>
              ) : null
            }
          />
          <div className={`${WP13_SUBCARD} mb-2`} data-testid="teamfight-profile">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-[12px] font-semibold text-gold-100">
                  <Shield size={13} aria-hidden="true" />
                  {currentStatus.label}
                </div>
                <div className="mt-1 text-[11px] text-mist-300">{currentStatus.detail}</div>
              </div>
              {teamfight.sideStats ? (
                <div className="text-right text-[11px] text-mist-400">
                  <div>红方资源 {formatNumber(teamfight.sideStats.redResource)}</div>
                  <div>蓝方资源 {formatNumber(teamfight.sideStats.blueResource)}</div>
                </div>
              ) : null}
            </div>
            <TeamfightPointsCard />
            {!teamfight.signed || !profile ? (
              <div className="mt-2 flex flex-wrap gap-2">
                <SealButton
                  variant="primary"
                  className="min-h-[44px] px-4 text-[12px]"
                  loading={busy === 'sign:solo'}
                  disabled={busy !== null && busy !== 'sign:solo'}
                  onClick={() => void sign(false)}
                >
                  <UsersRound size={14} aria-hidden="true" />
                  个人报名
                </SealButton>
                <SealButton
                  variant="secondary"
                  className="min-h-[44px] px-4 text-[12px]"
                  loading={busy === 'sign:guild'}
                  disabled={busy !== null && busy !== 'sign:guild'}
                  onClick={() => void sign(true)}
                >
                  <Shield size={14} aria-hidden="true" />
                  同盟报名（需已加入同盟）
                </SealButton>
              </div>
            ) : null}
          </div>

          {lastBattle ? (
            <div
              className={`${WP13_SUBCARD} mb-2 flex flex-wrap items-center justify-between gap-2 border-gold-300/25 text-[12px]`}
              data-testid="teamfight-last-battle"
            >
              <span className="flex items-center gap-1.5 text-mist-100">
                <Swords size={13} className="text-gold-200" aria-hidden="true" />
                最近战报：{lastBattle.cityName} · {lastBattle.battle.won ? '胜利' : '落败'} · 剩余守军{' '}
                {lastBattle.battle.garrisonRemaining}
              </span>
              <SealButton
                variant="secondary"
                className="min-h-[36px] px-3 text-[11px]"
                onClick={() => openTeamfightReplay(lastBattle.battle, lastBattle.cityName)}
              >
                <Crosshair size={13} aria-hidden="true" />
                查看战报回放
              </SealButton>
            </div>
          ) : null}

          <div className="thin-scroll max-h-[420px] space-y-1.5 overflow-y-auto pr-1">
            {teamfight.cities.map((city) => {
              const actions = teamfightCityActions(teamfight, city);
              return (
                <div
                  key={city.id}
                  className={`${WP13_SUBCARD} flex flex-wrap items-center justify-between gap-2 text-[12px]`}
                >
                  <span className="flex min-w-0 items-center gap-2 text-mist-100">
                    <Map size={13} className="shrink-0 text-gold-200" aria-hidden="true" />
                    <span className="truncate">
                      #{city.id} {city.name}
                    </span>
                  </span>
                  {actions.length > 0 ? (
                    <span className="flex shrink-0 flex-wrap items-center gap-1">
                      {actions.map((action) => {
                        const busyKey = `command:${action.command}:${city.id}`;
                        return (
                          <button
                            key={action.command}
                            type="button"
                            disabled={busy !== null || action.disabled}
                            onClick={() => void executeCommand(action.command, city)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-gold-300/35 bg-ink-900/45 px-2.5 text-[11px] font-semibold text-gold-100 transition-colors hover:border-gold-200/70 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            {action.command === 8 ? <Hammer size={11} aria-hidden="true" /> : null}
                            {action.command === 7 ? <Award size={11} aria-hidden="true" /> : null}
                            {action.command === 1 ? <RefreshCw size={11} aria-hidden="true" /> : null}
                            {action.command === 2 || action.command === 11 ? (
                              <Swords size={11} aria-hidden="true" />
                            ) : null}
                            {busy === busyKey ? '执行中…' : action.label}
                          </button>
                        );
                      })}
                    </span>
                  ) : null}
                  <span className="w-full shrink-0 text-[11px] text-mist-400 sm:w-auto">
                    {CITY_TYPE_LABEL[city.type] ?? `类型 ${city.type}`} · {teamfightSideLabel(city.side)} · 邻城{' '}
                    {city.adjacentCityIds.length} · 守军 {city.garrison ?? 0}
                    {city.ownerPlayerId ? ' · 玩家占领' : ''}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div className={WP13_SUBCARD}>
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-gold-100">
                <Shield size={13} aria-hidden="true" />
                Buff 投影
              </div>
              <div className="mt-1 space-y-1 text-[11px] text-mist-400">
                {teamfight.buffers.slice(0, 4).map((buff) => (
                  <div key={buff.id}>{buff.desc || `Buff #${buff.id}`}</div>
                ))}
              </div>
            </div>
            <div className={WP13_SUBCARD}>
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-gold-100">
                <Award size={13} aria-hidden="true" />
                矿点与炮塔
              </div>
              <div className="mt-1 text-[11px] text-mist-400">
                采集耗时 {teamfight.mines.map((mine) => mine.gatherTime).join(' / ')}
              </div>
              <div className="mt-1 text-[11px] text-mist-400">
                炮塔 {teamfight.turrets.map((turret) => turret.turretCount).join(' / ')}
              </div>
            </div>
          </div>
        </section>

        <section className={WP13_CARD}>
          <Wp13SectionTitle
            title="跨服争霸赛 & 助威"
            detail={craft.seasonKey ? `赛季 ${craft.seasonKey}` : `${craft.shopItemCount} 件英雄帖商店配置`}
          />
          <div className="space-y-2">
            {(craft.contexts ?? []).map((context) => (
              <div
                key={context.matchType}
                className={`${WP13_SUBCARD} flex flex-wrap items-center justify-between gap-2 text-[12px]`}
              >
                <span className="font-semibold text-mist-100">
                  {context.matchType === 1 ? '跨服争霸' : context.matchType === 3 ? '世界争霸' : '争霸战术赛'}
                  {' · '}第 {context.turn + 1} 回合
                </span>
                <span className="text-[11px] text-gold-200">
                  {context.craftType === null
                    ? '当前阶段未开放助威'
                    : `阶段 ${context.status} · 预览获胜奖励约 ${Number(context.bonusRate.toFixed(1))}万钱币`}
                </span>
              </div>
            ))}
            <div className={`${WP13_SUBCARD} space-y-2`}>
              <div className="text-[12px] font-semibold text-gold-100">
                争霸赛报名与阵容（{WP13_CRAFT_SIGN_MIN_LEVEL} 级开放报名）
              </div>
              {([1, 3, 4] as const).map((matchType) => {
                const context = craft.contexts?.find((entry) => entry.matchType === matchType);
                const signup = craft.signups?.find((entry) => entry.matchType === matchType);
                const status = context?.status ?? 0;
                const signOpen = isCraftSignOpen(status);
                const saveOpen = canSaveCraftLegion(status);
                const label =
                  matchType === 1 ? '跨服争霸' : matchType === 3 ? '世界争霸' : '争霸战术赛';
                return (
                  <div
                    key={matchType}
                    className="flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="min-w-0">
                      <div className="text-mist-100">
                        {label} ·{' '}
                        {signup
                          ? `已报名 · 战力 ${formatNumber(signup.battleScore)} · 先手 ${formatNumber(signup.battleInitiative)} · ${signup.generalCount} 将`
                          : `未报名 · ${signOpen ? '当前可报名' : '当前未开放报名'}`}
                      </div>
                      {signup ? (
                        <div className="text-mist-400">
                          阵容保存{' '}
                          {signup.legionAt !== null ? formatDateTime(signup.legionAt) : '未保存'}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex gap-1.5">
                      <SealButton
                        variant="primary"
                        className="min-h-[32px] px-3 text-[11px]"
                        loading={busy === `craft-sign:${matchType}`}
                        disabled={busy !== null || !signOpen || Boolean(signup)}
                        onClick={() => void signCraft(matchType)}
                      >
                        {signup ? '已报名' : '报名'}
                      </SealButton>
                      <SealButton
                        className="min-h-[32px] px-3 text-[11px]"
                        loading={busy === `craft-legion:${matchType}`}
                        disabled={busy !== null || !saveOpen || !signup}
                        onClick={() => void saveCraftLegion(matchType)}
                      >
                        保存阵容
                      </SealButton>
                    </div>
                  </div>
                );
              })}
            </div>
            {craft.contexts && craft.contexts.length > 0 ? (
              <div className={`${WP13_SUBCARD} grid gap-2 sm:grid-cols-[minmax(0,1fr)_130px_auto]`}>
                <input
                  aria-label="被助威玩家ID"
                  placeholder="输入被助威玩家 ID"
                  value={craftTargetId}
                  onChange={(event) => setCraftTargetId(event.target.value)}
                  className="min-h-[38px] rounded border border-white/15 bg-black/30 px-2 text-[12px] text-mist-100"
                />
                <SelectMenu
                  ariaLabel="助威赛事"
                  value={String(craftMatchType)}
                  onChange={(value) =>
                    setCraftMatchType(Number(value) as Wp13CraftSupportMatchType)
                  }
                  options={[
                    { value: '1', label: '跨服争霸' },
                    { value: '3', label: '世界争霸' },
                    { value: '4', label: '战术争霸' },
                  ]}
                  className="min-h-[38px]"
                />
                <SealButton
                  variant="primary"
                  className="min-h-[38px] px-4 text-[12px]"
                  loading={busy === 'craft-support'}
                  disabled={busy !== null || !craftTargetId.trim()}
                  onClick={() => void supportCraft()}
                >
                  助威
                </SealButton>
              </div>
            ) : null}
            {lastCraftSupport ? (
              <div className="text-[11px] text-gold-200">
                本次助威：{lastCraftSupport.targetName} · 获胜奖励{' '}
                {Math.floor(lastCraftSupport.moneyBonus / 10000)}万钱币 + 金钻 {lastCraftSupport.diamondBonus}
              </div>
            ) : null}
            {(craft.mySupports ?? []).slice(0, 6).map((support) => (
              <div key={support.id} className="text-[11px] text-mist-400">
                回合 {support.turn + 1} · {support.targetName} · 获胜奖励{' '}
                {Math.floor(support.moneyBonus / 10000)}万钱币 · {formatDateTime(support.supportedAt)}
              </div>
            ))}
            <CraftSupportRewardCard />
            <CraftBetEntrySection />
            {(craft.supportRank ?? []).slice(0, 8).map((entry) => (
              <div
                key={`${entry.matchType}:${entry.playerId}`}
                className={`${WP13_SUBCARD} flex items-center justify-between gap-2 text-[11px]`}
              >
                <span className="text-mist-100">
                  {entry.matchType === 1 ? '跨服' : entry.matchType === 3 ? '世界' : '战术'}榜 #{entry.rank}{' '}
                  {entry.name}
                </span>
                <span className="text-gold-200">
                  支持热度 {Number(entry.bonusRate.toFixed(1)).toLocaleString('en-US')} · {entry.supportCount} 次助威
                </span>
              </div>
            ))}
            {craft.times.map((time) => (
              <div key={time.id} className={`${WP13_SUBCARD} flex flex-wrap items-center justify-between gap-2 text-[12px]`}>
                <span className="flex items-center gap-1.5 text-mist-100">
                  <Clock size={13} className="text-gold-200" aria-hidden="true" />
                  {time.name || `赛程 #${time.id}`}
                </span>
                <span className="text-[11px] text-mist-400">
                  报名 {formatNumber(time.signTime)}s · 淘汰 {formatNumber(time.knockoutTime)}s
                </span>
              </div>
            ))}
            {craft.bets.map((bet) => (
              <div key={bet.id} className={`${WP13_SUBCARD} flex items-center justify-between text-[12px]`}>
                <span className="text-mist-100">竞猜 #{bet.id} · 类型 {bet.betType}</span>
                <span className="text-[11px] text-gold-200">
                  {bet.choiceCount} 选项 · 第 {bet.openDay} 日
                </span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-mist-400">
            团战已接通报名、行军、攻城、占领、采矿、锻造与荣誉商店；争霸赛已接通报名、阵容快照与按回合助威；竞猜窗口、演武商店仍为配置投影。
          </p>
        </section>
      </div>

      {teamfight.shops && teamfight.shops.length > 0 ? (
        <section className={`${WP13_CARD} mt-3`} data-testid="teamfight-shop">
          <Wp13SectionTitle
            title="团战荣誉商店"
            detail="使用荣誉点兑换道具，兑换成功后奖励自动发放"
            action={
              <span className="text-[11px] text-gold-100">
                荣誉点余额：{shopBalance === null ? '购买后结算显示' : formatNumber(shopBalance)}
              </span>
            }
          />
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
            {teamfight.shops.map((item) => {
              const busyKey = `shop:${item.id}`;
              return (
                <div key={item.id} className={`${WP13_SUBCARD} flex flex-col gap-2`}>
                  <div className="flex items-center justify-between text-[12px] text-mist-100">
                    <span className="flex items-center gap-1.5 font-semibold text-gold-100">
                      <ShoppingBag size={13} aria-hidden="true" />
                      团战道具 #{item.id}
                    </span>
                    <span className="text-[11px] text-gold-200">
                      {formatNumber(item.costHonorPoint)} 荣誉点
                    </span>
                  </div>
                  <div className="text-[11px] text-mist-400">
                    奖励资源 {item.itemTreasureType} × {formatNumber(item.itemParam1)}
                  </div>
                  <SealButton
                    variant="secondary"
                    className="min-h-[38px] px-3 text-[12px]"
                    loading={busy === busyKey}
                    disabled={busy !== null && busy !== busyKey}
                    onClick={() => void buyShopItem(item)}
                  >
                    兑换
                  </SealButton>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
      {heroTreasureOpen ? (
        <HeroTreasurePanel open={heroTreasureOpen} onClose={() => setHeroTreasureOpen(false)} />
      ) : null}
    </div>
  );
}
