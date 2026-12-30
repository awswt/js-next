import { useEffect, useState } from 'react';
import {
  CalendarCheck,
  Check,
  Crown,
  Flame,
  Gift,
  Medal,
  RefreshCw,
  Sparkles,
  Target,
  Trophy,
  UsersRound,
} from 'lucide-react';
import type {
  ActivityResponse,
  NewbieQuestsResponse,
  QuestView,
  QuestsResponse,
  TitlesResponse,
  WelfareResponse,
} from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
import { questsApi } from '../../net/quests-mail-api';
import { formatDurationText, formatMonthDayTime, formatReward, formatRewards, formatTimeOfDay } from '../../lib/format';
import { SealButton, StageShell, type StageTab } from '../kit';
import { FOCUS_RING } from '../lib/styles';

type WelfareTab = 'activity' | 'main' | 'emergency' | 'newbie' | 'titles' | 'checkin';

const TAB_DEFS: ReadonlyArray<{ key: WelfareTab; label: string }> = [
  { key: 'checkin', label: '七日签到' },
  { key: 'activity', label: '每日活跃' },
  { key: 'main', label: '主线任务' },
  { key: 'emergency', label: '紧急任务' },
  { key: 'newbie', label: '新手任务' },
  { key: 'titles', label: '荣誉称号' },
];

const DAILY_REWARD_PREVIEW: ReadonlyArray<{ name: string; amount: string }> = [
  { name: '铜钱', amount: '×1000' },
  { name: '灵晶', amount: '×120' },
  { name: '元宝', amount: '×60' },
  { name: '铜钱', amount: '×2500' },
  { name: '灵晶', amount: '×260' },
  { name: '元宝', amount: '×120' },
  { name: '豪礼', amount: '×7日' },
];

function formatWindowEnd(timestamp: number): string {
  return formatTimeOfDay(timestamp);
}

function progressWidth(progress: number, target: number): string {
  return `${Math.min(100, Math.max(0, (progress / Math.max(1, target)) * 100))}%`;
}

function QuestList({
  items,
  busy,
  emptyText,
  onClaim,
}: {
  items: readonly QuestView[];
  busy: string | null;
  emptyText: string;
  onClaim: (quest: QuestView) => void;
}) {
  if (items.length === 0) {
    return (
      <div className="flex min-h-[200px] items-center justify-center text-[13px] text-mist-300">
        {emptyText}
      </div>
    );
  }
  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto pr-1">
      {items.map((quest) => (
        <article
          key={quest.id}
          data-testid={`welfare-quest-${quest.id}`}
          className="relative flex min-h-[68px] items-center gap-3 py-2 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-gradient-to-r after:from-transparent after:via-gold-300/20 after:to-transparent"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[14px] font-semibold text-mist-100">{quest.name}</span>
              <span className="shrink-0 text-[12px] tabular-nums text-gold-200">
                {quest.progress}/{quest.target}
              </span>
            </div>
            <p className="truncate text-[12px] text-mist-300">{quest.description}</p>
            <div className="mt-1 flex items-center gap-2">
              <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full ${quest.claimed ? 'bg-jade-400/70' : 'bg-gold-300/75'}`}
                  style={{ width: progressWidth(quest.progress, quest.target) }}
                />
              </div>
              <span className="max-w-[48%] truncate text-[12px] text-mist-400">
                {formatRewards(quest.rewards)}
              </span>
            </div>
          </div>
          {quest.claimed ? (
            <span className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-[12px] text-jade-300">
              <Check size={15} aria-hidden="true" />
              已领
            </span>
          ) : (
            <SealButton
              variant="secondary"
              loading={busy === `quest:${quest.id}`}
              disabled={busy !== null || !quest.claimable}
              onClick={() => onClaim(quest)}
              data-testid={`quest-claim-${quest.id}`}
              className="min-w-[78px] shrink-0 px-2.5 text-[12px]"
            >
              {quest.claimable ? '领取' : '进行中'}
            </SealButton>
          )}
        </article>
      ))}
    </div>
  );
}

export function WelfarePanel() {
  const closeModal = useUiStore((state) => state.closeModal);
  const pushToast = useUiStore((state) => state.pushToast);
  const openModal = useUiStore((state) => state.openModal);
  const snapshot = usePlayerStore((state) => state.snapshot);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const checkin = usePlayerStore((state) => state.checkin);
  const pendingCheckin = usePlayerStore((state) => Boolean(state.pendingActions.checkin));

  const [tab, setTab] = useState<WelfareTab>('checkin');
  const [welfare, setWelfare] = useState<WelfareResponse | null>(null);
  const [welfareError, setWelfareError] = useState(false);
  const [questsData, setQuestsData] = useState<QuestsResponse | null>(null);
  const [activityData, setActivityData] = useState<ActivityResponse | null>(null);
  const [newbieData, setNewbieData] = useState<NewbieQuestsResponse | null>(null);
  const [titlesData, setTitlesData] = useState<TitlesResponse | null>(null);
  const [questError, setQuestError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [activityQuestDay, setActivityQuestDay] = useState<1 | 2 | 3>(1);

  const loadWelfare = () => {
    setWelfareError(false);
    void phase5Api
      .welfare()
      .then(setWelfare)
      .catch(() => setWelfareError(true));
  };

  const loadQuestData = () => {
    setQuestError(false);
    void Promise.all([
      questsApi.list(),
      questsApi.activity(),
      questsApi.newbieQuests(),
      questsApi.titles(),
    ])
      .then(([quests, activity, newbie, titles]) => {
        setQuestsData(quests);
        setActivityData(activity);
        setNewbieData(newbie);
        setTitlesData(titles);
      })
      .catch(() => setQuestError(true));
  };

  useEffect(loadWelfare, []);
  useEffect(loadQuestData, []);

  const handleActivityQuestTemplateClaim = async (id: number) => {
    if (busy) return;
    setBusy(`activity-quest-template:${id}`);
    try {
      const response = await questsApi.claimActivityQuestTemplate(id);
      setActivityData((previous) =>
        previous ? { ...previous, activityQuests: response.activityQuests } : previous,
      );
      applySnapshot(response.playerState);
      pushToast({ tone: 'reward', title: '活跃任务奖励已领取', message: formatRewards(response.rewards) });
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  const doCheckin = async () => {
    if (busy || pendingCheckin) return;
    setBusy('checkin');
    try {
      await checkin();
    } finally {
      setBusy(null);
    }
  };

  const claimAchievement = async (achievementId: string) => {
    if (busy) return;
    setBusy(`ach:${achievementId}`);
    try {
      const response = await phase5Api.claimAchievement(achievementId);
      applySnapshot(response.playerState);
      setWelfare((previous) =>
        previous
          ? {
              ...previous,
              claimedCount: previous.claimedCount + 1,
              achievements: previous.achievements.map((item) =>
                item.id === achievementId ? { ...item, claimed: true, claimable: false } : item,
              ),
            }
          : previous,
      );
      pushToast({
        tone: 'reward',
        title: '福利领取成功',
        message: formatRewards(response.rewards),
      });
    } catch {
      // http 层已提示
    } finally {
      loadWelfare();
      setBusy(null);
    }
  };

  const claimAllAchievements = async () => {
    const claimable = welfare?.achievements.filter((item) => item.claimable) ?? [];
    if (busy || claimable.length === 0) return;
    setBusy('claim-all');
    let claimedNow = 0;
    try {
      for (const item of claimable) {
        const response = await phase5Api.claimAchievement(item.id);
        claimedNow += 1;
        applySnapshot(response.playerState);
        setWelfare((previous) =>
          previous
            ? {
                ...previous,
                claimedCount: previous.claimedCount + 1,
                achievements: previous.achievements.map((entry) =>
                  entry.id === item.id ? { ...entry, claimed: true, claimable: false } : entry,
                ),
              }
            : previous,
        );
      }
      if (claimedNow > 0) {
        pushToast({
          tone: 'reward',
          title: `已领取 ${claimedNow} 项成就福利`,
          message: '奖励已发放至账号',
        });
      }
    } catch {
      if (claimedNow > 0) {
        pushToast({ tone: 'info', title: `已领取 ${claimedNow} 项，其余请稍后重试` });
      }
    } finally {
      loadWelfare();
      setBusy(null);
    }
  };

  const handleQuestClaim = async (quest: QuestView) => {
    if (busy) return;
    setBusy(`quest:${quest.id}`);
    try {
      const response = await questsApi.claimQuest(quest.id);
      applySnapshot(response.playerState);
      setQuestsData((previous) => {
        if (!previous) return previous;
        const wasClaimable = previous.quests.find((row) => row.id === quest.id)?.claimable;
        return {
          ...previous,
          quests: previous.quests.map((row) => (row.id === quest.id ? response.quest : row)),
          claimableCount: Math.max(0, previous.claimableCount - (wasClaimable ? 1 : 0)),
        };
      });
      pushToast({
        tone: 'reward',
        title: '任务奖励已领取',
        message: formatRewards(response.rewards),
      });
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  const handleActivityReward = async (rewardId: string) => {
    if (busy) return;
    setBusy(`activity-reward:${rewardId}`);
    try {
      const response = await questsApi.claimActivityReward(Number(rewardId));
      setActivityData(response.activity);
      applySnapshot(response.playerState);
      pushToast({
        tone: 'reward',
        title: '活跃奖励已领取',
        message: formatRewards(response.rewards),
      });
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  const handleActivityChest = async (rankId: number) => {
    if (busy) return;
    setBusy(`activity-chest:${rankId}`);
    try {
      const response = await questsApi.claimActivityChest(rankId);
      setActivityData(response.activity);
      applySnapshot(response.playerState);
      pushToast({
        tone: 'reward',
        title: `活跃 ${response.activity.chests.find((chest) => chest.id === String(rankId))?.requiredScore ?? ''} 宝箱已领取`,
        message: formatRewards(response.rewards),
      });
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  const handleNewbieClaim = async (questId: string) => {
    if (busy) return;
    setBusy(`newbie:${questId}`);
    try {
      const response = await questsApi.claimNewbieQuest(questId);
      applySnapshot(response.playerState);
      setNewbieData((previous) => {
        if (!previous) return previous;
        const wasClaimable = previous.quests.find((row) => row.id === questId)?.claimable;
        return {
          ...previous,
          quests: previous.quests.map((row) => (row.id === questId ? response.quest : row)),
          claimableCount: Math.max(0, previous.claimableCount - (wasClaimable ? 1 : 0)),
        };
      });
      pushToast({
        tone: 'reward',
        title: '新手任务奖励已领取',
        message: formatRewards(response.rewards),
      });
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  const handleTitleClaim = async (titleId: string) => {
    if (busy) return;
    setBusy(`title-claim:${titleId}`);
    try {
      const response = await questsApi.claimTitle(titleId);
      setTitlesData(response.titles);
      pushToast({ tone: 'success', title: `已获得称号「${response.title.name}」` });
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  const handleTitleEquip = async (titleId: string) => {
    if (busy) return;
    setBusy(`title-equip:${titleId}`);
    try {
      const response = await questsApi.equipTitle(titleId);
      setTitlesData(response);
      pushToast({
        tone: 'success',
        title: '称号已佩戴',
        message: response.equippedTitleName ?? undefined,
      });
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  const profile = snapshot?.player ?? null;
  const checkedIn = Boolean(profile?.checkedInToday);
  const streak = profile?.effectiveStreak ?? profile?.checkinStreak ?? 0;
  const currentDay =
    profile?.nextCheckinDay ??
    (checkedIn ? ((Math.max(1, streak) - 1) % 7) + 1 : (Math.max(0, streak) % 7) + 1);
  const achievementClaimable = welfare?.achievements.filter((item) => item.claimable).length ?? 0;
  const titleClaimable = titlesData?.titles.filter((title) => title.claimable).length ?? 0;
  const totalClaimable =
    achievementClaimable +
    (questsData?.claimableCount ?? 0) +
    (activityData?.claimableCount ?? 0) +
    (newbieData?.claimableCount ?? 0) +
    titleClaimable;

  const tabs: StageTab[] = TAB_DEFS.map((def) => ({
    key: def.key,
    label: def.label,
    ...(def.key === 'activity' && activityData?.claimableCount
      ? { badge: activityData.claimableCount }
      : def.key === 'main' && questsData?.quests.some((q) => q.questTypeId === 1 && q.claimable)
        ? { badge: questsData.quests.filter((q) => q.questTypeId === 1 && q.claimable).length }
        : def.key === 'emergency' && questsData?.quests.some((q) => q.refreshTypeId === 2 && q.claimable)
          ? { badge: questsData.quests.filter((q) => q.refreshTypeId === 2 && q.claimable).length }
          : def.key === 'newbie' && newbieData?.claimableCount
            ? { badge: newbieData.claimableCount }
            : def.key === 'titles' && titleClaimable
              ? { badge: titleClaimable }
              : def.key === 'checkin' && achievementClaimable
                ? { badge: achievementClaimable }
                : {}),
  }));

  const mainQuests = questsData?.quests.filter((quest) => quest.questTypeId !== 2) ?? [];
  const emergencyQuests = questsData?.quests.filter((quest) => quest.refreshTypeId === 2) ?? [];

  return (
    <div className="h-full w-full bg-[radial-gradient(ellipse_at_50%_8%,rgba(242,213,143,0.12),rgba(9,17,32,0.9)_50%,rgba(5,11,24,0.96))] backdrop-blur-md">
      <StageShell
        title="仙缘礼册"
        tabs={tabs}
        activeTab={tab}
        onTabChange={(key) => setTab(key as WelfareTab)}
        onClose={() => closeModal()}
        contentClassName="flex flex-col"
      >
        <div className="min-h-0 flex-1 overflow-hidden">
        {tab === 'checkin' ? (
          <div className="thin-scroll grid h-full min-h-0 grid-cols-1 gap-3 overflow-y-auto px-3 pb-2 pt-1 sm:grid-cols-[minmax(320px,0.92fr)_minmax(0,1.08fr)] sm:overflow-hidden">
            <section className="flex min-h-0 flex-col justify-between py-0.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarCheck size={20} className="shrink-0 text-gold-200" aria-hidden="true" />
                  <div>
                    <h3 className="font-display text-[16px] font-semibold leading-tight text-gold-100">
                      七日签到
                    </h3>
                    <p className="text-[12px] text-mist-300">
                      有效连签 <b className="tabular-nums text-gold-100">{streak}</b> 天 · 今日第{' '}
                      <b className="tabular-nums text-jade-300">{currentDay}</b> 档
                    </p>
                  </div>
                </div>
                <SealButton
                  loading={busy === 'checkin' || pendingCheckin}
                  loadingLabel="签到中"
                  disabled={checkedIn || busy !== null || pendingCheckin}
                  onClick={() => void doCheckin()}
                  className="min-w-[104px] shrink-0 px-3 text-[12px]"
                >
                  <Sparkles size={14} aria-hidden="true" />
                  {checkedIn ? '今日已签' : '立即签到'}
                </SealButton>
              </div>

              <div className="my-1.5 grid grid-cols-7 gap-1">
                {Array.from({ length: 7 }, (_, index) => {
                  const day = index + 1;
                  const past = checkedIn ? day <= currentDay : day < currentDay;
                  const today = day === currentDay;
                  const reward = DAILY_REWARD_PREVIEW[index];
                  return (
                    <div
                      key={day}
                      className={`flex min-h-[104px] flex-col items-center justify-between rounded-lg px-0.5 py-1.5 text-center ${
                        past
                          ? 'bg-jade-400/14 text-jade-200'
                          : today
                            ? 'bg-gold-300/18 text-gold-100 ring-1 ring-gold-200/70'
                            : 'bg-white/[0.04] text-mist-300'
                      }`}
                    >
                      <span className="text-[12px] font-semibold">D{day}</span>
                      <span className="flex h-[24px] w-[24px] items-center justify-center rounded-full bg-white/[0.06]">
                        {past ? <Check size={14} aria-hidden="true" /> : <Gift size={14} aria-hidden="true" />}
                      </span>
                      <div className="flex flex-col leading-[1.15]">
                        <span className="text-[12px] font-medium">{reward?.name}</span>
                        <span className="text-[11px] tabular-nums opacity-85">{reward?.amount}</span>
                      </div>
                      <span className="text-[11px] font-semibold">
                        {past ? '已领' : today ? '今日' : '待签'}
                      </span>
                    </div>
                  );
                })}
              </div>

              <p className="text-[12px] leading-tight text-mist-400">
                连续签到奖励逐日递增，断签后从第 1 档重新累计。
              </p>
            </section>

            <section className="flex min-h-0 flex-col overflow-hidden border-t border-gold-300/18 pt-2 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
              <div className="flex min-h-[48px] shrink-0 items-center justify-between gap-2 pb-1">
                <div className="flex min-w-0 items-center gap-2">
                  <Trophy size={18} className="shrink-0 text-gold-200" aria-hidden="true" />
                  <div className="min-w-0">
                    <h3 className="font-display text-[18px] font-semibold leading-tight text-gold-100">
                      成就福利
                    </h3>
                    <p className="truncate text-[12px] text-mist-300">
                      {welfare
                        ? `${welfare.date} · 今日已领 ${welfare.claimedCount} 项`
                        : welfareError
                          ? '福利读取失败'
                          : '正在读取福利列表…'}
                    </p>
                  </div>
                </div>
                <SealButton
                  variant="secondary"
                  loading={busy === 'claim-all'}
                  disabled={busy !== null || achievementClaimable === 0}
                  onClick={() => void claimAllAchievements()}
                  className="min-w-[104px] shrink-0 px-3"
                >
                  一键领取
                </SealButton>
              </div>

              {welfare === null ? (
                welfareError ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
                    <p className="text-[13px] text-cinnabar-400">成就福利加载失败，请重试</p>
                    <SealButton variant="secondary" onClick={loadWelfare} className="px-4">
                      <RefreshCw size={15} aria-hidden="true" />
                      重新加载
                    </SealButton>
                  </div>
                ) : (
                  <div className="flex flex-1 items-center justify-center text-[14px] text-mist-300">
                    正在读取成就福利…
                  </div>
                )
              ) : (
                <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
                  {welfare.achievements.map((item) => (
                    <div
                      key={item.id}
                      className="relative flex min-h-[58px] items-center gap-2.5 py-1.5 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-gradient-to-r after:from-transparent after:via-gold-300/20 after:to-transparent"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-[14px] font-semibold text-mist-100">
                            {item.name}
                          </span>
                          <span className="shrink-0 text-[12px] tabular-nums text-gold-200">
                            {item.progress}/{item.target}
                          </span>
                        </div>
                        <div className="truncate text-[12px] text-mist-300">
                          {item.description} · {formatRewards(item.rewards)}
                        </div>
                        <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                          <div
                            className={`h-full rounded-full ${
                              item.claimed || item.claimable ? 'bg-jade-400' : 'bg-gold-300/70'
                            }`}
                            style={{
                              width: `${Math.min(100, (item.progress / Math.max(1, item.target)) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                      {item.claimed ? (
                        <span className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-[12px] text-jade-300">
                          <Check size={15} aria-hidden="true" />
                          已领
                        </span>
                      ) : (
                        <SealButton
                          variant="secondary"
                          loading={busy === `ach:${item.id}`}
                          disabled={busy !== null || !item.claimable}
                          onClick={() => void claimAchievement(item.id)}
                          className="min-w-[80px] shrink-0 px-2.5"
                        >
                          {item.claimable ? '领取' : '未达成'}
                        </SealButton>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : (
          <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-3 pt-2 sm:px-4">
            {questError && tab !== 'titles' ? (
              <div className="mb-2 flex items-center justify-between rounded-lg border border-cinnabar-400/30 bg-cinnabar-500/10 px-3 py-2 text-[12px] text-cinnabar-300">
                <span>任务数据读取失败，请重试</span>
                <button
                  type="button"
                  onClick={loadQuestData}
                  className={`inline-flex min-h-[44px] items-center gap-1 text-[12px] font-semibold text-gold-100 ${FOCUS_RING}`}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  重新加载
                </button>
              </div>
            ) : null}

            {tab === 'activity' ? (
              <div data-testid="welfare-activity-panel" className="flex flex-col gap-3">
                {!activityData ? (
                  <div className="flex min-h-[220px] items-center justify-center text-[13px] text-mist-300">
                    正在读取每日活跃…
                  </div>
                ) : (
                  <>
                    <section className="rounded-xl border border-gold-300/22 bg-ink-950/32 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="font-display text-[17px] font-semibold text-gold-100">
                            今日活跃度
                          </h3>
                          <p className="text-[12px] text-mist-300">
                            主公 Lv.{activityData.playerLevel} · 奖励倍率 {activityData.levelRate}%
                          </p>
                        </div>
                        <span className="font-display text-[20px] font-bold tabular-nums text-gold-200">
                          {activityData.score}/{activityData.maxScore}
                        </span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gold-300"
                          style={{ width: progressWidth(activityData.score, activityData.maxScore) }}
                        />
                      </div>
                    </section>

                    <section>
                      <h3 className="mb-1.5 text-[13px] font-semibold text-gold-100">四档活跃宝箱</h3>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {activityData.chests.map((chest) => {
                          const rankId = Number(chest.id);
                          return (
                            <div
                              key={chest.id}
                              data-testid={`activity-chest-${chest.id}`}
                              className="flex min-h-[118px] flex-col justify-between rounded-xl border border-gold-300/18 bg-white/[0.035] p-2.5"
                            >
                              <div>
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-[13px] font-semibold text-gold-100">
                                    {chest.requiredScore} 活跃
                                  </span>
                                  {chest.claimed ? (
                                    <Check size={14} className="text-jade-300" aria-hidden="true" />
                                  ) : null}
                                </div>
                                <p className="mt-1 text-[12px] leading-4 text-mist-300">{chest.description}</p>
                                <p className="mt-1 truncate text-[12px] text-jade-200">
                                  {formatRewards(chest.rewards)}
                                </p>
                              </div>
                              {chest.claimed ? (
                                <span className="text-[12px] font-semibold text-jade-300">已领取</span>
                              ) : (
                                <SealButton
                                  variant="secondary"
                                  loading={busy === `activity-chest:${rankId}`}
                                  disabled={busy !== null || !chest.claimable}
                                  onClick={() => void handleActivityChest(rankId)}
                                  className="mt-2 min-h-[38px] w-full px-2 text-[12px]"
                                >
                                  {chest.claimable ? '领取' : '未达成'}
                                </SealButton>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>

                    <section>
                      <h3 className="mb-1.5 text-[13px] font-semibold text-gold-100">六类活跃奖励</h3>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {activityData.rewardTracks.map((track) => (
                          <div
                            key={track.id}
                            className="flex min-h-[84px] items-center justify-between gap-2 rounded-xl border border-gold-300/16 bg-white/[0.03] px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-semibold text-mist-100">{track.name}</p>
                              <p className="text-[12px] text-gold-200">进度 {track.score}</p>
                              <p className="truncate text-[12px] text-mist-400">
                                {formatRewards(track.rewards)}
                              </p>
                            </div>
                            {track.claimed ? (
                              <span className="shrink-0 text-[12px] text-jade-300">已领</span>
                            ) : (
                              <SealButton
                                variant="secondary"
                                loading={busy === `activity-reward:${track.id}`}
                                disabled={busy !== null || !track.claimable}
                                onClick={() => void handleActivityReward(track.id)}
                                className="min-w-[64px] shrink-0 px-2 text-[12px]"
                              >
                                {track.claimable ? '领取' : '无进度'}
                              </SealButton>
                            )}
                          </div>
                        ))}
                      </div>
                    </section>

                    <section>
                      <div className="mb-1.5 flex items-center gap-2">
                        <Flame size={15} className="text-gold-200" aria-hidden="true" />
                        <h3 className="text-[13px] font-semibold text-gold-100">
                          24 项日常活跃行为
                        </h3>
                      </div>
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {activityData.tasks.map((task) => (
                          <div
                            key={task.id}
                            data-testid={`activity-task-${task.id}`}
                            className="flex min-h-[58px] items-center justify-between gap-2 rounded-lg border border-gold-300/12 bg-ink-950/24 px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-medium text-mist-100">{task.name}</p>
                              <p className="truncate text-[12px] text-mist-400">{task.note || task.description}</p>
                            </div>
                            <div className="shrink-0 text-right text-[12px] tabular-nums">
                              <p className={task.dailyCount > 0 ? 'text-jade-300' : 'text-mist-500'}>
                                今日 {task.dailyCount} 次
                              </p>
                              <p className="text-gold-200/85">+{task.dailyPoints} 活跃</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>

                    {activityData.activityQuests ? (
                      <section data-testid="welfare-activity-quests" className="rounded-lg border border-gold-300/15 bg-white/[0.02] p-3">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-[13px] font-semibold text-gold-100">活跃任务</h3>
                          {(() => {
                            const currentBatch =
                              activityData.activityQuests.batches.find(
                                (batch) => batch.deadlineAt > 0 && batch.remainingSeconds > 0,
                              ) ?? activityData.activityQuests.batches[activityData.activityQuests.batches.length - 1];
                            return currentBatch ? (
                              <span className="text-[11px] text-mist-300">
                                当前第 {currentBatch.dayIndex} 批 · 剩余 {formatDurationText(currentBatch.remainingSeconds)}
                              </span>
                            ) : null;
                          })()}
                        </div>
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {activityData.activityQuests.batches.map((batch) => (
                            <button
                              key={batch.dayIndex}
                              type="button"
                              onClick={() => setActivityQuestDay(batch.dayIndex)}
                              className={`rounded-md border px-2.5 py-1 text-[12px] ${activityQuestDay === batch.dayIndex ? 'border-gold-300/60 bg-gold-400/15 text-gold-100' : 'border-gold-300/15 text-mist-300'}`}
                            >
                              第 {batch.dayIndex} 批（{batch.settledCount}/{batch.requiredCount}）
                            </button>
                          ))}
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {activityData.activityQuests.items
                            .filter((item) => item.dayIndex === activityQuestDay)
                            .map((item) => {
                              const isBatchBonus = item.id === 19 || item.id === 20 || item.id === 21;
                              const displayTarget = item.id === 5 || item.id === 7 || item.id === 13 ? 99 : item.needClearTimes;
                              const progressText = isBatchBonus
                                ? '完成本批全部任务后领取 100 金钻'
                                : `${Math.min(item.progress, displayTarget)}/${displayTarget}`;
                              return (
                                <div
                                  key={item.id}
                                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-gold-300/10 bg-black/20 px-2.5 py-2"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[12px] font-medium text-gold-100">{item.tips}</div>
                                    {item.descText ? (
                                      <div className="mt-0.5 text-[11px] text-mist-300">{item.descText}</div>
                                    ) : null}
                                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-mist-200">
                                      <span>{progressText}</span>
                                      {item.reward ? <span>· {formatReward(item.reward)}</span> : null}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={!item.claimable || busy !== null}
                                    onClick={() => void handleActivityQuestTemplateClaim(item.id)}
                                    className={`rounded-md border px-2.5 py-1 text-[12px] ${item.claimable ? 'border-gold-300/60 bg-gold-400/20 text-gold-100' : 'border-gold-300/15 text-mist-400 opacity-70'}`}
                                  >
                                    {item.claimed ? '已领取' : item.claimable ? '领取' : '未完成'}
                                  </button>
                                </div>
                              );
                            })}
                        </div>
                      </section>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}

            {tab === 'main' ? (
              <div data-testid="welfare-main-quests" className="flex h-[calc(100%-4px)] min-h-[240px] flex-col">
                <div className="mb-1 flex shrink-0 items-center gap-2">
                  <Target size={16} className="text-gold-200" aria-hidden="true" />
                  <h3 className="text-[14px] font-semibold text-gold-100">
                    主线 · 师门 · 国家任务 · {mainQuests.length}
                  </h3>
                </div>
                <div className="min-h-0 flex-1">
                  <QuestList
                    items={mainQuests}
                    busy={busy}
                    emptyText="正在读取主线任务…"
                    onClaim={(quest) => void handleQuestClaim(quest)}
                  />
                </div>
              </div>
            ) : null}

            {tab === 'emergency' ? (
              <div data-testid="welfare-emergency-quests" className="flex h-[calc(100%-4px)] min-h-[240px] flex-col">
                <div className="mb-1 flex shrink-0 items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Flame size={16} className="text-cinnabar-300" aria-hidden="true" />
                    <h3 className="text-[14px] font-semibold text-gold-100">
                      紧急任务 · {emergencyQuests.length}
                    </h3>
                  </div>
                  {questsData ? (
                    <span className="text-[12px] tabular-nums text-mist-300">
                      本轮到 {formatWindowEnd(questsData.emergencyWindowEndsAt)}
                    </span>
                  ) : null}
                </div>
                <div className="min-h-0 flex-1">
                  <QuestList
                    items={emergencyQuests}
                    busy={busy}
                    emptyText="正在读取紧急任务…"
                    onClaim={(quest) => void handleQuestClaim(quest)}
                  />
                </div>
              </div>
            ) : null}

            {tab === 'newbie' ? (
              <div data-testid="welfare-newbie-quests" className="flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <Medal size={16} className="text-gold-200" aria-hidden="true" />
                  <h3 className="text-[14px] font-semibold text-gold-100">
                    新手引导任务 · {newbieData?.quests.length ?? 22}
                  </h3>
                </div>
                {!newbieData ? (
                  <div className="flex min-h-[200px] items-center justify-center text-[13px] text-mist-300">
                    正在读取新手任务…
                  </div>
                ) : (
                  <div className="thin-scroll overflow-y-auto">
                    {newbieData.quests.map((quest) => (
                      <article
                        key={quest.id}
                        data-testid={`newbie-quest-${quest.id}`}
                        className="relative flex min-h-[66px] items-center gap-3 py-2 after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-gradient-to-r after:from-transparent after:via-gold-300/18 after:to-transparent"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2">
                            <span className="truncate text-[14px] font-semibold text-mist-100">
                              {quest.name}
                            </span>
                            <span className="shrink-0 rounded-full bg-gold-300/12 px-2 py-0.5 text-[12px] text-gold-200">
                              {quest.typeName}
                            </span>
                            <span className="ml-auto shrink-0 text-[12px] tabular-nums text-gold-200">
                              {quest.progress}/{quest.target}
                            </span>
                          </div>
                          <p className="truncate text-[12px] text-mist-300">{quest.description}</p>
                          <p className="truncate text-[12px] text-mist-400">
                            奖励：{formatRewards(quest.rewards)}
                          </p>
                        </div>
                        {quest.claimed ? (
                          <span className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-[12px] text-jade-300">
                            <Check size={15} aria-hidden="true" />
                            已领
                          </span>
                        ) : (
                          <SealButton
                            variant="secondary"
                            loading={busy === `newbie:${quest.id}`}
                            disabled={busy !== null || !quest.claimable}
                            onClick={() => void handleNewbieClaim(quest.id)}
                            className="min-w-[78px] shrink-0 px-2.5 text-[12px]"
                          >
                            {quest.claimable ? '领取' : '进行中'}
                          </SealButton>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {tab === 'titles' ? (
              <div data-testid="welfare-titles" className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Crown size={16} className="text-gold-200" aria-hidden="true" />
                    <h3 className="text-[14px] font-semibold text-gold-100">荣誉称号 · 14</h3>
                  </div>
                  <span className="text-[12px] text-mist-300">
                    {titlesData?.equippedTitleName
                      ? `当前佩戴：${titlesData.equippedTitleName}`
                      : '尚未佩戴称号'}
                  </span>
                </div>
                {!titlesData ? (
                  <div className="flex min-h-[200px] items-center justify-center text-[13px] text-mist-300">
                    正在读取称号…
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {titlesData.titles.map((title) => (
                      <article
                        key={title.id}
                        data-testid={`title-card-${title.id}`}
                        className={`flex min-h-[112px] flex-col justify-between rounded-xl border p-3 ${
                          title.equipped
                            ? 'border-gold-300/55 bg-gold-300/12'
                            : 'border-gold-300/16 bg-white/[0.03]'
                        }`}
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h4 className="font-display text-[15px] font-semibold text-gold-100">
                              {title.name}
                            </h4>
                            {title.equipped ? (
                              <span className="rounded-full bg-gold-300/20 px-2 py-0.5 text-[12px] font-semibold text-gold-100">
                                佩戴中
                              </span>
                            ) : title.expired ? (
                              <span className="rounded-full bg-rose-500/15 px-2 py-0.5 text-[12px] text-rose-300">
                                已过期
                              </span>
                            ) : title.claimed ? (
                              <span className="rounded-full bg-jade-500/15 px-2 py-0.5 text-[12px] text-jade-300">
                                已获得
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-1 text-[12px] leading-4 text-mist-300">{title.description}</p>
                          <p className="mt-1 text-[12px] text-mist-400">
                            条件：{title.requirement}
                            {title.currentArenaRank
                              ? ` · 当前第 ${title.currentArenaRank} 名`
                              : ' · 尚未入榜'}
                          </p>
                          {title.expiresAt ? (
                            <p className="mt-1 text-[12px] text-mist-500">
                              {title.expired
                                ? `已于 ${formatMonthDayTime(title.expiresAt)} 过期`
                                : `有效期至 ${formatMonthDayTime(title.expiresAt)}`}
                            </p>
                          ) : null}
                        </div>
                        <div className="mt-2 flex items-center justify-end">
                          {title.claimed ? (
                            title.equipped ? (
                              <span className="text-[12px] font-semibold text-gold-200">当前称号</span>
                            ) : (
                              <SealButton
                                variant="secondary"
                                loading={busy === `title-equip:${title.id}`}
                                disabled={busy !== null}
                                onClick={() => void handleTitleEquip(title.id)}
                                className="min-h-[40px] px-3 text-[12px]"
                              >
                                佩戴
                              </SealButton>
                            )
                          ) : (
                            <SealButton
                              variant="secondary"
                              loading={busy === `title-claim:${title.id}`}
                              disabled={busy !== null || !title.claimable}
                              onClick={() => void handleTitleClaim(title.id)}
                              className="min-h-[40px] px-3 text-[12px]"
                            >
                              {title.claimable ? (title.expired ? '重新领取' : '领取称号') : '未达成'}
                            </SealButton>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        )}
        </div>
        <nav
          aria-label="更多活动与社交"
          className="scrollbar-none flex shrink-0 items-center gap-1.5 overflow-x-auto border-t border-gold-300/15 bg-ink-950/55 px-3 py-1.5"
        >
          {[
            {
              key: 'liveops',
              label: '盛典活动',
              testId: 'welfare-open-p97-liveops',
              icon: Sparkles,
              onClick: () => openModal({ type: 'p97-liveops', initialTab: 'first-recharge' }),
            },
            {
              key: 'social-events',
              label: '社交活动',
              testId: 'welfare-open-wp14b',
              icon: UsersRound,
              onClick: () => openModal({ type: 'wp14b-social', initialTab: 'events' }),
            },
            {
              key: 'guild',
              label: '同盟跨服',
              testId: 'open-wp13-social',
              icon: Crown,
              onClick: () => openModal({ type: 'wp13', initialTab: 'guild' }),
            },
            {
              key: 'duel',
              label: '好友切磋',
              testId: 'welfare-open-duel',
              icon: Flame,
              onClick: () => openModal({ type: 'wp15-social', initialTab: 'duel' }),
            },
            {
              key: 'statues',
              label: '雕像膜拜',
              testId: 'welfare-open-statues',
              icon: Medal,
              onClick: () => openModal({ type: 'wp15-social', initialTab: 'statues' }),
            },
            {
              key: 'reports',
              label: '战报收藏',
              testId: 'welfare-open-reports',
              icon: Trophy,
              onClick: () => openModal({ type: 'wp15-social', initialTab: 'reports' }),
            },
          ].map(({ key, label, testId, icon: Icon, onClick }) => (
            <button
              key={key}
              type="button"
              data-testid={testId}
              onClick={onClick}
              className={`inline-flex h-[34px] min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-gold-300/22 bg-white/[0.04] px-2.5 text-[12px] font-medium text-mist-100 transition-colors hover:border-gold-200/55 hover:bg-gold-300/12 hover:text-gold-100 ${FOCUS_RING}`}
            >
              <Icon size={13} className="shrink-0 text-gold-200/90" aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </StageShell>
    </div>
  );
}
