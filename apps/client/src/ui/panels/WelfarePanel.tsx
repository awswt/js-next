import { useEffect, useState } from 'react';
import { CalendarCheck, Check, Gift, RefreshCw, Sparkles, Trophy } from 'lucide-react';
import type { WelfareResponse } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
import { formatRewards } from '../../lib/format';
import { SealButton, StageShell } from '../kit';

const DAILY_REWARD_PREVIEW: readonly string[] = [
  '铜钱×1000',
  '灵晶×120',
  '元宝×60',
  '铜钱×2500',
  '灵晶×260',
  '元宝×120',
  '豪礼×7日',
];

export function WelfarePanel() {
  const closeModal = useUiStore((state) => state.closeModal);
  const openModal = useUiStore((state) => state.openModal);
  const snapshot = usePlayerStore((state) => state.snapshot);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const checkin = usePlayerStore((state) => state.checkin);
  const pendingCheckin = usePlayerStore((state) => Boolean(state.pendingActions.checkin));
  const [welfare, setWelfare] = useState<WelfareResponse | null>(null);
  const [welfareError, setWelfareError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const loadWelfare = () => {
    setWelfareError(false);
    void phase5Api
      .welfare()
      .then(setWelfare)
      .catch(() => setWelfareError(true));
  };

  useEffect(loadWelfare, []);

  // player-store.checkin 内部已统一弹出签到成功 Toast，面板不再重复推送（修 #32）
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
                item.id === achievementId
                  ? { ...item, claimed: true, claimable: false }
                  : item,
              ),
            }
          : previous,
      );
      useUiStore.getState().pushToast({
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

  // 修 #21：每领完一项立即函数式更新本地状态，finally 强制对齐服务端，避免部分失败留假象
  const claimAll = async () => {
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
        useUiStore.getState().pushToast({
          tone: 'reward',
          title: `已领取 ${claimedNow} 项成就福利`,
          message: '奖励已发放至账号',
        });
      }
    } catch {
      if (claimedNow > 0) {
        useUiStore.getState().pushToast({
          tone: 'info',
          title: `已领取 ${claimedNow} 项，其余请稍后重试`,
        });
      }
    } finally {
      loadWelfare();
      setBusy(null);
    }
  };

  const profile = snapshot?.player ?? null;
  const checkedIn = Boolean(profile?.checkedInToday);
  const streak = profile?.effectiveStreak ?? profile?.checkinStreak ?? 0;
  const currentDay =
    profile?.nextCheckinDay ??
    (checkedIn ? ((Math.max(1, streak) - 1) % 7) + 1 : ((Math.max(0, streak) % 7) + 1));
  const claimableCount = welfare?.achievements.filter((item) => item.claimable).length ?? 0;

  return (
    <div className="h-full w-full bg-[radial-gradient(ellipse_at_50%_8%,rgba(242,213,143,0.12),rgba(9,17,32,0.9)_50%,rgba(5,11,24,0.96))] backdrop-blur-md">
      <StageShell
        title="仙缘礼册"
        onClose={() => closeModal()}
        resources={
          <span className="text-[12px] text-gold-100">
            {claimableCount > 0 ? `${claimableCount} 项成就可领` : '今日福利已查看'}
          </span>
        }
        actions={
          <>
            <SealButton
              variant="secondary"
              onClick={() => openModal({ type: 'wp15-social', initialTab: 'duel' })}
              className="min-w-[96px] px-3"
            >
              好友切磋
            </SealButton>
            <SealButton
              variant="secondary"
              onClick={() => openModal({ type: 'wp15-social', initialTab: 'statues' })}
              className="min-w-[96px] px-3"
            >
              雕像膜拜
            </SealButton>
            <SealButton
              variant="secondary"
              onClick={() => openModal({ type: 'wp15-social', initialTab: 'reports' })}
              className="min-w-[96px] px-3"
            >
              战报收藏
            </SealButton>
          </>
        }
        className="[&_button]:min-h-[44px]"
      >
        {/* 断点调至 sm (640px)：844×390 横屏双栏同屏展示签到与成就，零下拉 */}
        <div className="thin-scroll grid h-full min-h-0 grid-cols-1 gap-3 overflow-y-auto px-3 pb-2 pt-1 sm:grid-cols-[minmax(320px,0.92fr)_minmax(0,1.08fr)] sm:overflow-hidden">
          <section className="flex min-h-0 flex-col justify-between py-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <CalendarCheck size={22} className="shrink-0 text-gold-200" aria-hidden="true" />
                <div>
                  <h3 className="font-display text-[18px] font-semibold leading-tight text-gold-100">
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
                className="min-w-[126px] shrink-0 px-3"
              >
                <Sparkles size={16} aria-hidden="true" />
                {checkedIn ? '今日已签' : '立即签到'}
              </SealButton>
            </div>

            <div className="my-2 grid grid-cols-7 gap-1">
              {Array.from({ length: 7 }, (_, index) => {
                const day = index + 1;
                const past = checkedIn ? day <= currentDay : day < currentDay;
                const today = day === currentDay;
                return (
                  <div
                    key={day}
                    className={`flex min-h-[118px] flex-col items-center justify-between rounded-xl px-1 py-2 text-center ${
                      past
                        ? 'bg-jade-400/14 text-jade-200'
                        : today
                          ? 'bg-gold-300/18 text-gold-100 ring-1 ring-gold-200/70'
                          : 'bg-white/[0.04] text-mist-300'
                    }`}
                  >
                    <span className="text-[12px] font-semibold">D{day}</span>
                    <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-white/[0.06]">
                      {past ? (
                        <Check size={16} aria-hidden="true" />
                      ) : (
                        <Gift size={16} aria-hidden="true" />
                      )}
                    </span>
                    <span className="w-full truncate text-[12px] leading-tight opacity-90">
                      {DAILY_REWARD_PREVIEW[index]}
                    </span>
                    <span className="text-[12px] font-semibold">
                      {past ? '已领' : today ? '今日' : '待签'}
                    </span>
                  </div>
                );
              })}
            </div>

            <p className="text-[12px] leading-4 text-mist-400">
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
                disabled={busy !== null || claimableCount === 0}
                onClick={() => void claimAll()}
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
                            item.claimed || item.claimable
                              ? 'bg-jade-400'
                              : 'bg-gold-300/70'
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
      </StageShell>
    </div>
  );
}
