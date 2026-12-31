import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Compass,
  Gift,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { z } from 'zod';
import {
  QUIZ_TAKE_ALL_COST,
  QUIZ_TAKE_ALL_MIN_VIP,
  QUIZ_TAKE_ALL_TIP,
  QuizAnswerResponseSchema,
  QuizBonusResponseSchema,
  QuizRoundResponseSchema,
  QuizStateResponseSchema,
  type MazeMoveResponse,
  type QuizBonusRewardItem,
  type QuizQuestionItem,
  type QuizRoundResponse,
  type QuizStateResponse,
} from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { useCampaignStore } from '../../stores/campaign-store';
import { phase5Api } from '../../net/phase5-api';
import { ApiClientError, apiRequest } from '../../net/http';
import {
  p7GraveApi,
  type P7DongtianGraveState,
  type P7ExploreResponse,
  type P7GraveStatus,
} from '../../net/p7-grave-api';
import { formatNumber, formatRewards } from '../../lib/format';
import { QuantityStepper, SealButton, StageShell, StatLine, ToggleSwitch, type StageTab } from '../kit';
import { BattleReportView } from '../phase5/BattleReportView';
import { FOCUS_RING } from '../lib/styles';
import { Wp13EntryAction } from './wp13/Wp13GuildNationPanel';
import { QuizBonusSettlement } from './quiz/QuizBonusSettlement';

const DONG_TIAN_DIFFICULTY_LABELS: Readonly<Record<string, string>> = {
  EASY: '简单',
  NORMAL: '普通',
  ELITE: '精英',
  HARD: '困难',
  BOSS: '首领',
  HELL: '炼狱',
};

const TABS: readonly StageTab[] = [
  { key: 'maze', label: '秘宝迷宫' },
  { key: 'yabiao', label: '押镖劫镖' },
  { key: 'quiz', label: '科举答题' },
  { key: 'dongtian', label: '洞天·皇陵' },
  { key: 'guildnation', label: '军团·国战·多人' },
];

function formatRemainingSeconds(totalSec: number): string {
  const sec = Math.max(0, Math.ceil(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}小时${m}分`;
  if (m > 0) return `${m}分${s}秒`;
  return `${s}秒`;
}

function formatQuizRoundNote(data: QuizRoundResponse): string | null {
  if (
    (data.roundStatus === 'daily_bonus_claimed' ||
      data.roundStatus === 'insufficient_daily_quota') &&
    data.questions.length === 0
  ) {
    return `今日答题次数已达上限（${data.dailyAnswered}/${data.dailyLimit}），请明日再来`;
  }
  if (data.roundStatus === 'daily_bonus_claimed') {
    return '今日结算宝箱已领取，以下为练习题（仅发单题铜钱/灵晶）';
  }
  if (data.roundStatus === 'insufficient_daily_quota') {
    return `今日剩余题额不足 ${data.roundSize} 题，暂不开启新结算轮次（以下为练习题）`;
  }
  if (data.reusedRound && data.answeredCount > 0) {
    return `已续接本轮进度（${data.answeredCount}/${data.totalQuestions}，不重置已答与正确数）`;
  }
  return null;
}

export interface DongtianGraveBoardProps {
  state: P7DongtianGraveState;
  busy: string | null;
  onExploreDongtian: (id: string) => void;
  onChallengeGrave: (id: string) => void;
  onClaimChest: (graveId: string) => void;
  onDispatch: (dongtianId: string, heroIds: string[]) => void;
  onClaimDispatch: (dispatchId: number) => void;
  onCancelDispatch: (dispatchId: number) => void;
  onResearch: (schoolId: string) => void;
  /** T6B-5：地宫 12 协议 / 洞天加速（可选，未提供时保持旧版极简视图） */
  graveStatus?: P7GraveStatus | null;
  onLoadGraveStatus?: () => void;
  onEnterGrave?: (graveId: string) => void;
  onGraveBattle?: (graveId: string, idtroop: number) => void;
  onAutoGrave?: (
    graveId: string,
    params: { autobuy: boolean; autosell: boolean; sellblue: boolean; times: number },
  ) => void;
  onBuyGraveTimes?: () => void;
  onSurrenderGrave?: (graveId: string) => void;
  onOpenGraveChest?: (graveId: string) => void;
  onRefreshGraveChest?: () => void;
  onOpenGraveSuperChest?: (graveId: string) => void;
  onOpenGraveEventChest?: (graveId: string, draws: 1 | 10) => void;
  onDisenchantPocket?: (pocketId: number) => void;
  onLootAllPocket?: () => void;
  onSpeedupDispatch?: (dispatchId: number) => void;
}

const GRAVE_CHEST_QUALITY_LABELS: Readonly<Record<number, string>> = {
  0: '空',
  1: '青铜',
  2: '白银',
  3: '黄金',
};

/**
 * R3-B 32 洞天福地 + 31 皇陵探宝 纯展示面板：
 * 左列：洞天研究流派、驻守武将点选、洞天探索/派遣/领取/取消；
 * 右列：23 冢进度（解锁/已通关/首通宝箱/每日挑战次数）与探宝/开箱按钮。
 */
export function DongtianGraveBoard({
  state,
  busy,
  onExploreDongtian,
  onChallengeGrave,
  onClaimChest,
  onDispatch,
  onClaimDispatch,
  onCancelDispatch,
  onResearch,
  graveStatus = null,
  onLoadGraveStatus,
  onEnterGrave,
  onGraveBattle,
  onAutoGrave,
  onBuyGraveTimes,
  onSurrenderGrave,
  onOpenGraveChest,
  onRefreshGraveChest,
  onOpenGraveSuperChest,
  onOpenGraveEventChest,
  onDisenchantPocket,
  onLootAllPocket,
  onSpeedupDispatch,
}: DongtianGraveBoardProps) {
  const [pickedHeroIds, setPickedHeroIds] = useState<string[]>([]);
  const [autoTimes, setAutoTimes] = useState<number>(1);
  const [autoBuy, setAutoBuy] = useState<boolean>(false);
  const [autoSell, setAutoSell] = useState<boolean>(false);
  const [autoSellBlue, setAutoSellBlue] = useState<boolean>(false);
  const stationedHeroIds = useMemo(() => {
    const set = new Set<string>();
    for (const dispatch of state.dispatches) {
      if (dispatch.status === 'ACTIVE') {
        for (const heroId of dispatch.heroIds) set.add(heroId);
      }
    }
    return set;
  }, [state.dispatches]);
  const heroOptions = useMemo(
    () => state.playerState.heroes.filter((hero) => !stationedHeroIds.has(hero.id)),
    [state.playerState.heroes, stationedHeroIds],
  );
  const availableHeroIds = useMemo(
    () => new Set(heroOptions.map((hero) => hero.id)),
    [heroOptions],
  );
  const maxDispatchHeroes = Math.max(1, state.dispatchMaxHeroes ?? 3);
  const selectedHeroIds = pickedHeroIds
    .filter((heroId) => availableHeroIds.has(heroId))
    .slice(0, maxDispatchHeroes);
  const toggleHero = (heroId: string) => {
    setPickedHeroIds((previous) => {
      const valid = previous.filter((id) => availableHeroIds.has(id));
      if (valid.includes(heroId)) return valid.filter((id) => id !== heroId);
      if (valid.length >= maxDispatchHeroes) return valid;
      return [...valid, heroId];
    });
  };
  const [nowTick, setNowTick] = useState(() => Date.now());
  const hasActiveDispatch = state.dongtians.some(
    (item) => item.activeDispatch && item.activeDispatch.status === 'ACTIVE' && item.activeDispatch.finishAt > nowTick,
  );
  useEffect(() => {
    setNowTick(Date.now());
  }, [state.dongtians]);
  useEffect(() => {
    if (!hasActiveDispatch) return;
    setNowTick(Date.now());
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveDispatch]);

  const campaign = graveStatus?.campaign ?? null;
  const unlockedGraves = state.graves.filter((g) => g.unlocked);
  const eventGrave = graveStatus?.eventAvailable
    ? unlockedGraves.find((g) => graveStatus.eventOrigIds.includes(g.origId)) ??
      state.graves.find((g) => graveStatus.eventOrigIds.includes(g.origId))
    : undefined;
  const chestGraveId =
    campaign?.graveId ?? unlockedGraves[unlockedGraves.length - 1]?.id ?? 'grave_1';
  const pocketCount = graveStatus?.pocket.length ?? 0;
  const pocketMax = graveStatus?.pocketMax ?? 10;
  const pocketFull = pocketCount >= pocketMax;
  const nextTroop = campaign ? Math.min(campaign.finish + 1, campaign.troopCount) : 1;
  const autoTimesClamped = Math.max(1, Math.min(100, Math.round(autoTimes) || 1));

  return (
    <div
      className="grid min-h-0 flex-1 grid-cols-2 gap-4 px-3 pb-3"
      data-testid="p7-dongtian-grave-board"
    >
      <section
        className="thin-scroll min-h-0 overflow-y-auto pr-1"
        data-testid="p7-dongtian-section"
      >
        <h3 className="mb-1 flex items-center gap-2 font-display text-[18px] font-semibold text-gold-100">
          <Sparkles size={18} aria-hidden="true" />
          洞天福地 · {state.dongtians.length}
          <span className="ml-auto text-[12px] font-normal text-mist-300" data-testid="p7-dongtian-daily">
            今日探索 {state.dongtianDaily.used}/{state.dongtianDaily.limit}
          </span>
        </h3>
        {state.research.schools.length > 0 ? (
          <div
            className="mb-2 rounded-md border border-gold-100/15 bg-ink-900/40 p-2"
            data-testid="p7-dongtian-research"
          >
            <div className="mb-1 text-[12px] font-semibold text-gold-100/90">
              洞天研究 · 流派加成
            </div>
            <div className="flex flex-col gap-1.5">
              {state.research.schools.map((school) => (
                <div
                  key={school.id}
                  className="flex items-center gap-2"
                  data-testid={`p7-research-row-${school.id}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-mist-100">
                      {school.name} Lv.{school.level}/{school.maxLevel}
                      <span className="ml-1 text-[11px] font-normal text-jade-300">
                        当前 +{school.currentBonusPct}%
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-mist-300">
                      {school.nextCost
                        ? `下一级：铜钱 ${formatNumber(school.nextCost.copper)} · 灵晶 ${formatNumber(school.nextCost.spirit)}（+${school.bonusPerLevelPct}%/级）`
                        : `已满级（+${school.currentBonusPct}%）`}
                    </div>
                  </div>
                  <SealButton
                    variant="secondary"
                    loading={busy === `dt-research:${school.id}`}
                    disabled={busy !== null || !school.canResearch}
                    onClick={() => onResearch(school.id)}
                    className="min-w-[68px] px-2"
                  >
                    研究
                  </SealButton>
                </div>
              ))}
            </div>
          </div>
        ) : null}
        <div
          className="mb-2 rounded-md border border-gold-100/15 bg-ink-900/40 p-2"
          data-testid="p7-dongtian-hero-pick"
        >
          <div className="mb-1 text-[12px] font-semibold text-gold-100/90">
            驻守武将（点选，1-{maxDispatchHeroes} 名）· 已选 {selectedHeroIds.length}/{maxDispatchHeroes}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {heroOptions.length === 0 ? (
              <span className="text-[12px] text-mist-300">暂无可派遣武将（全部驻守中）</span>
            ) : (
              heroOptions.map((hero) => {
                const picked = selectedHeroIds.includes(hero.id);
                return (
                  <button
                    key={hero.id}
                    type="button"
                    data-testid={`p7-hero-pick-${hero.id}`}
                    aria-pressed={picked}
                    onClick={() => toggleHero(hero.id)}
                    className={`rounded border px-2 py-0.5 text-[12px] ${
                      picked
                        ? 'border-gold-100/60 bg-gold-100/20 text-gold-100'
                        : 'border-mist-100/15 bg-ink-900/40 text-mist-200'
                    } ${FOCUS_RING}`}
                  >
                    {hero.name} Lv.{hero.level}
                  </button>
                );
              })
            )}
          </div>
        </div>
        {state.dongtians.map((item) => {
          const dispatch = item.activeDispatch;
          const remainingSec = dispatch ? (dispatch.finishAt - nowTick) / 1000 : 0;
          const claimable = dispatch ? dispatch.status === 'ACTIVE' && remainingSec <= 0 : false;
          return (
            <div
              key={item.id}
              className="flex min-h-[64px] items-center gap-3 py-2"
              data-testid={`p7-dongtian-row-${item.id}`}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px] font-semibold text-mist-100">
                  {item.name}
                </div>
                <div className="text-[12px] text-mist-300">
                  {DONG_TIAN_DIFFICULTY_LABELS[item.difficulty] ?? item.difficulty} · 推荐 Lv.{item.unlockLevel} · 驻守{' '}
                  {Math.max(1, Math.round(item.effectiveDurationSec / 60))} 分钟
                </div>
                <div className="text-[11px] text-mist-300/80">
                  派遣产出：{formatRewards(item.dispatchRewards)}
                </div>
                {!item.unlocked ? (
                  <div className="text-[11px] text-cinnabar-400">
                    未解锁 · 需主公等级 Lv.{item.unlockLevel}
                  </div>
                ) : dispatch ? (
                  <div className="text-[11px] text-jade-300">
                    {claimable
                      ? '驻守完成，可领取'
                      : `驻守中 · 剩余 ${formatRemainingSeconds(remainingSec)}`}
                    {` · ${dispatch.heroIds.length} 名武将`}
                    {dispatch.eventType === 'EXTRA_CHEST'
                      ? ' · 奇遇：额外宝箱'
                      : dispatch.eventType === 'GUARD_BATTLE'
                        ? ' · 奇遇：守卫战'
                        : ''}
                  </div>
                ) : null}
              </div>
              <div className="flex flex-none items-center gap-1.5">
                {item.unlocked && dispatch ? (
                  <>
                    {dispatch.status === 'ACTIVE' && !claimable && onSpeedupDispatch ? (
                      <SealButton
                        variant="secondary"
                        data-testid={`p7-dt-speedup-${dispatch.id}`}
                        loading={busy === `dt-speedup:${dispatch.id}`}
                        disabled={busy !== null}
                        onClick={() => onSpeedupDispatch(dispatch.id)}
                        className="min-w-[60px] px-2"
                      >
                        加速
                      </SealButton>
                    ) : null}
                    <SealButton
                      variant="secondary"
                      loading={busy === `dt-claim:${dispatch.id}`}
                      disabled={busy !== null || !claimable}
                      onClick={() => onClaimDispatch(dispatch.id)}
                      className="min-w-[68px] px-2"
                    >
                      领取
                    </SealButton>
                    <SealButton
                      variant="secondary"
                      loading={busy === `dt-cancel:${dispatch.id}`}
                      disabled={busy !== null}
                      onClick={() => onCancelDispatch(dispatch.id)}
                      className="min-w-[60px] px-2"
                    >
                      取消
                    </SealButton>
                  </>
                ) : item.unlocked ? (
                  <SealButton
                    variant="secondary"
                    loading={busy === `dt-dispatch:${item.id}`}
                    disabled={busy !== null || selectedHeroIds.length === 0}
                    onClick={() => onDispatch(item.id, selectedHeroIds)}
                    className="min-w-[68px] px-2"
                  >
                    派遣
                  </SealButton>
                ) : null}
                <SealButton
                  variant="secondary"
                  loading={busy === `dt:${item.id}`}
                  disabled={
                    busy !== null ||
                    !item.unlocked ||
                    state.dongtianDaily.used >= state.dongtianDaily.limit
                  }
                  onClick={() => onExploreDongtian(item.id)}
                  className="min-w-[84px] px-3"
                >
                  探索
                </SealButton>
              </div>
            </div>
          );
        })}
      </section>
      <section
        className="thin-scroll min-h-0 overflow-y-auto pr-1"
        data-testid="p7-grave-section"
      >
        <h3 className="mb-1 flex items-center gap-2 font-display text-[18px] font-semibold text-gold-100">
          <Trophy size={18} aria-hidden="true" />
          皇陵探宝 · {state.graves.length}
          <span className="ml-auto text-[12px] font-normal text-mist-300" data-testid="p7-grave-daily">
            今日挑战 {state.graveDaily.used}/{state.graveDaily.limit}
          </span>
        </h3>
        {onLoadGraveStatus ? (
          <div
            className="mb-2 rounded-md border border-gold-100/15 bg-ink-900/40 p-2"
            data-testid="p7-grave-ops"
          >
            <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[12px]">
              <span className="font-semibold text-gold-100/90">地宫军情</span>
              {graveStatus ? (
                <span className="text-[11px] text-mist-300" data-testid="p7-grave-status-summary">
                  今日 {graveStatus.dailyUsed}/{graveStatus.dailyLimit} · 已购 {graveStatus.buytimes}/
                  {graveStatus.vipBuyCap} · 元宝 {formatNumber(graveStatus.playerState.player.gold)} ·
                  铜钱 {formatNumber(graveStatus.playerState.player.copper)}
                </span>
              ) : (
                <span className="text-[11px] text-mist-300">点击刷新读取地宫状态</span>
              )}
              <SealButton
                variant="secondary"
                loading={busy === 'grave-load'}
                disabled={busy !== null}
                onClick={() => onLoadGraveStatus()}
                className="min-w-[64px] px-2"
              >
                刷新
              </SealButton>
              {onBuyGraveTimes ? (
                <SealButton
                  variant="secondary"
                  loading={busy === 'grave-buy'}
                  disabled={
                    busy !== null ||
                    !graveStatus ||
                    graveStatus.nextBuytimesCost === null ||
                    graveStatus.buytimes >= graveStatus.vipBuyCap
                  }
                  onClick={() => onBuyGraveTimes()}
                  className="min-w-[96px] px-2"
                >
                  购买次数
                  {graveStatus?.nextBuytimesCost != null
                    ? `（${graveStatus.nextBuytimesCost} 元宝）`
                    : ''}
                </SealButton>
              ) : null}
            </div>
            {graveStatus ? (
              <>
                <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px] text-mist-300">
                  <span data-testid="p7-grave-chests">
                    本轮宝箱：
                    {graveStatus.chests.map((q, index) => (
                      <span
                        key={index}
                        className={
                          index < graveStatus.chestOpen ? 'text-mist-500 line-through' : 'text-gold-100'
                        }
                      >
                        {index > 0 ? ' · ' : ''}
                        {GRAVE_CHEST_QUALITY_LABELS[q] ?? '空'}
                      </span>
                    ))}
                    （已开 {graveStatus.chestOpen}/{graveStatus.chestSize} · 第{' '}
                    {graveStatus.chestTimes + 1} 轮）
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {onOpenGraveChest ? (
                    <SealButton
                      variant="secondary"
                      loading={busy === 'grave-chest-open'}
                      disabled={
                        busy !== null ||
                        graveStatus.nextChestCost === null ||
                        graveStatus.chestOpen >= graveStatus.chestSize ||
                        pocketFull
                      }
                      onClick={() => onOpenGraveChest(chestGraveId)}
                      className="min-w-[110px] px-2"
                    >
                      开宝箱
                      {graveStatus.nextChestCost !== null
                        ? `（${graveStatus.nextChestCost} 铜钱）`
                        : ''}
                    </SealButton>
                  ) : null}
                  {onRefreshGraveChest ? (
                    <SealButton
                      variant="secondary"
                      loading={busy === 'grave-chest-refresh'}
                      disabled={
                        busy !== null ||
                        graveStatus.chestTimes < 3 ||
                        graveStatus.chestOpen !== 0 ||
                        graveStatus.nextBuytimesCost === null ||
                        graveStatus.buytimes >= graveStatus.vipBuyCap
                      }
                      onClick={() => onRefreshGraveChest()}
                      className="min-w-[110px] px-2"
                    >
                      刷新宝箱
                      {graveStatus.nextBuytimesCost !== null
                        ? `（${graveStatus.nextBuytimesCost} 元宝）`
                        : ''}
                    </SealButton>
                  ) : null}
                  {onOpenGraveSuperChest ? (
                    <SealButton
                      variant="secondary"
                      loading={busy === 'grave-chest-super'}
                      disabled={busy !== null || pocketFull}
                      onClick={() => onOpenGraveSuperChest(chestGraveId)}
                      className="min-w-[120px] px-2"
                    >
                      超级宝箱（{graveStatus.nextSuperChestCost} 元宝）
                    </SealButton>
                  ) : null}
                </div>
                {graveStatus.eventAvailable && onOpenGraveEventChest ? (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-mist-300" data-testid="p7-grave-event-status">
                      活动宝箱 {graveStatus.eventChestTimes}/{graveStatus.eventCap} · 下次{' '}
                      {graveStatus.nextEventChestCost} 元宝
                    </span>
                    <SealButton
                      variant="secondary"
                      loading={eventGrave ? busy === `grave-event:${eventGrave.id}:1` : false}
                      disabled={
                        busy !== null ||
                        !eventGrave ||
                        !eventGrave.unlocked ||
                        graveStatus.eventChestTimes >= graveStatus.eventCap
                      }
                      onClick={() => eventGrave && onOpenGraveEventChest(eventGrave.id, 1)}
                      className="min-w-[64px] px-2"
                    >
                      活动单抽
                    </SealButton>
                    <SealButton
                      variant="secondary"
                      loading={eventGrave ? busy === `grave-event:${eventGrave.id}:10` : false}
                      disabled={
                        busy !== null ||
                        !eventGrave ||
                        !eventGrave.unlocked ||
                        graveStatus.eventChestTimes + 10 > graveStatus.eventCap
                      }
                      onClick={() => eventGrave && onOpenGraveEventChest(eventGrave.id, 10)}
                      className="min-w-[64px] px-2"
                    >
                      活动十连
                    </SealButton>
                  </div>
                ) : null}
                <div className="mt-1 flex flex-wrap items-center gap-1.5" data-testid="p7-grave-pocket">
                  <span className="text-[11px] text-mist-300">
                    口袋 {pocketCount}/{pocketMax}
                  </span>
                  {graveStatus.pocket.map((entry) => (
                    <span
                      key={entry.id}
                      className="inline-flex items-center gap-1 rounded border border-gold-100/20 bg-ink-950/40 px-1.5 py-0.5 text-[11px] text-mist-200"
                      data-testid={`p7-grave-pocket-item-${entry.id}`}
                    >
                      {entry.label}
                      {entry.disenchantable && onDisenchantPocket ? (
                        <button
                          type="button"
                          className="text-gold-100 underline-offset-2 hover:underline"
                          data-testid={`p7-grave-disenchant-${entry.id}`}
                          disabled={busy !== null}
                          onClick={() => onDisenchantPocket(entry.id)}
                        >
                          分解
                        </button>
                      ) : null}
                    </span>
                  ))}
                  {onLootAllPocket ? (
                    <SealButton
                      variant="secondary"
                      loading={busy === 'grave-loot-all'}
                      disabled={busy !== null || pocketCount === 0}
                      onClick={() => onLootAllPocket()}
                      className="min-w-[84px] px-2"
                    >
                      一键拾取
                    </SealButton>
                  ) : null}
                </div>
                {campaign ? (
                  <div
                    className="mt-1 flex flex-wrap items-center gap-1.5 rounded border border-gold-100/20 bg-ink-950/40 px-2 py-1"
                    data-testid="p7-grave-campaign"
                  >
                    <span className="text-[12px] text-mist-100">
                      战役：{campaign.name} · 进度 {campaign.finish}/{campaign.troopCount} · 兵力{' '}
                      {formatNumber(campaign.soldier)}
                      {campaign.reseted ? ' · 已投降重置' : ''}
                    </span>
                    {onGraveBattle ? (
                      <SealButton
                        variant="secondary"
                        loading={busy === `grave-battle:${campaign.graveId}`}
                        disabled={busy !== null || campaign.reseted}
                        onClick={() => onGraveBattle(campaign.graveId, nextTroop)}
                        className="min-w-[96px] px-2"
                      >
                        挑战第 {nextTroop} 阵
                      </SealButton>
                    ) : null}
                    {onSurrenderGrave ? (
                      <SealButton
                        variant="secondary"
                        loading={busy === `grave-surrender:${campaign.graveId}`}
                        disabled={busy !== null || campaign.reseted}
                        onClick={() => onSurrenderGrave(campaign.graveId)}
                        className="min-w-[64px] px-2"
                      >
                        投降
                      </SealButton>
                    ) : null}
                  </div>
                ) : null}
                <div
                  className="mt-1.5 space-y-1.5 rounded-lg border border-gold-100/20 bg-ink-950/40 px-2 py-1.5"
                  data-testid="p7-grave-auto-config"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-mist-300">自动出征次数（1–100）</span>
                    <div className="min-w-[180px] flex-1" data-testid="p7-grave-auto-times">
                      <QuantityStepper
                        value={autoTimesClamped}
                        min={1}
                        max={100}
                        tone="stage"
                        showSlider={false}
                        showMaxButton={false}
                        ariaLabel="自动出征次数"
                        onChange={setAutoTimes}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3">
                    <div data-testid="p7-grave-auto-buy">
                      <ToggleSwitch
                        checked={autoBuy}
                        onCheckedChange={setAutoBuy}
                        label={<span className="text-[12px]">自动买次数</span>}
                      />
                    </div>
                    <div data-testid="p7-grave-auto-sell">
                      <ToggleSwitch
                        checked={autoSell}
                        onCheckedChange={setAutoSell}
                        label={<span className="text-[12px]">卖白绿（仅记录选项）</span>}
                      />
                    </div>
                    <div data-testid="p7-grave-auto-sellblue">
                      <ToggleSwitch
                        checked={autoSellBlue}
                        onCheckedChange={(checked) => {
                          setAutoSellBlue(checked);
                          if (checked) setAutoSell(true);
                        }}
                        label={<span className="text-[12px]">含蓝（仅记录选项）</span>}
                      />
                    </div>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        ) : null}
        {state.graves.map((item) => (
          <div
            key={item.id}
            className="flex min-h-[64px] items-center gap-3 py-2"
            data-testid={`p7-grave-row-${item.id}`}
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-[14px] font-semibold text-mist-100">
                {item.name}
              </div>
              <div className="text-[12px] text-mist-300">
                推荐 Lv.{item.minLevel} · 战力 {formatNumber(item.recommendedPower)} ·{' '}
                {item.cleared ? `已通关 ×${item.clears}` : '未通关'}
                {item.pendingChests > 0 ? ` · 宝箱待开启 ×${item.pendingChests}` : ''}
              </div>
              {!item.unlocked ? (
                <div className="text-[11px] text-cinnabar-400">
                  未解锁 · 需主公等级 Lv.{item.minLevel} 并通关前置陵冢
                </div>
              ) : !item.canChallenge ? (
                <div className="text-[11px] text-cinnabar-400">
                  今日挑战次数已用尽（{state.graveDaily.used}/{state.graveDaily.limit}）
                </div>
              ) : null}
            </div>
            <div className="flex flex-none flex-wrap items-center justify-end gap-1.5">
              {item.pendingChests > 0 ? (
                <SealButton
                  variant="secondary"
                  loading={busy === `gc:${item.id}`}
                  disabled={busy !== null}
                  onClick={() => onClaimChest(item.id)}
                  className="min-w-[68px] px-2"
                >
                  开箱
                </SealButton>
              ) : null}
              {onEnterGrave && item.unlocked ? (
                <SealButton
                  variant="secondary"
                  loading={busy === `grave-enter:${item.id}`}
                  disabled={busy !== null || state.graveDaily.used >= state.graveDaily.limit}
                  onClick={() => onEnterGrave(item.id)}
                  className="min-w-[84px] px-2"
                >
                  进入地宫
                </SealButton>
              ) : null}
              {onAutoGrave && item.unlocked ? (
                <SealButton
                  variant="secondary"
                  loading={busy === `grave-auto:${item.id}`}
                  disabled={busy !== null}
                  onClick={() =>
                    onAutoGrave(item.id, {
                      autobuy: autoBuy,
                      autosell: autoSell,
                      sellblue: autoSellBlue,
                      times: autoTimesClamped,
                    })
                  }
                  className="min-w-[68px] px-2"
                >
                  自动
                </SealButton>
              ) : null}
              {onOpenGraveEventChest &&
              graveStatus?.eventAvailable &&
              graveStatus.eventOrigIds.includes(item.origId) ? (
                <>
                  <SealButton
                    variant="secondary"
                    loading={busy === `grave-event:${item.id}:1`}
                    disabled={
                      busy !== null ||
                      !item.unlocked ||
                      graveStatus.eventChestTimes >= graveStatus.eventCap
                    }
                    onClick={() => onOpenGraveEventChest(item.id, 1)}
                    className="min-w-[68px] px-2"
                  >
                    活动抽
                  </SealButton>
                  <SealButton
                    variant="secondary"
                    loading={busy === `grave-event:${item.id}:10`}
                    disabled={
                      busy !== null ||
                      !item.unlocked ||
                      graveStatus.eventChestTimes + 10 > graveStatus.eventCap
                    }
                    onClick={() => onOpenGraveEventChest(item.id, 10)}
                    className="min-w-[64px] px-2"
                  >
                    十连
                  </SealButton>
                </>
              ) : null}
              <SealButton
                variant="secondary"
                loading={busy === `gr:${item.id}`}
                disabled={busy !== null || !item.canChallenge}
                onClick={() => onChallengeGrave(item.id)}
                className="min-w-[84px] px-3"
              >
                探宝
              </SealButton>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}

const GuildNationResponseSchema = z.object({
  guild: z.object({
    campaigns: z.array(
      z.object({
        id: z.number().optional(),
        name: z.string().optional(),
        boss_name: z.string().optional(),
        desc: z.string().optional(),
      }),
    ),
    techs: z.array(
      z.object({ id: z.number().optional(), name: z.string().optional(), desc: z.string().optional() }),
    ),
    shops: z.array(
      z.object({
        id: z.number().optional(),
        name: z.string().optional(),
        contribution_cost: z.number().optional(),
      }),
    ),
  }),
  nation: z.object({
    maps: z.array(
      z.object({ id: z.number().optional(), name: z.string().optional(), desc: z.string().optional() }),
    ),
    cities: z.array(
      z.object({ id: z.number().optional(), name: z.string().optional(), defence: z.number().optional() }),
    ),
    cards: z.array(
      z.object({ id: z.number().optional(), name: z.string().optional(), desc: z.string().optional() }),
    ),
  }),
});

const PvpCoopResponseSchema = z.object({
  ladder: z.object({ rankTiers: z.array(z.unknown()), rankingBonuses: z.array(z.unknown()) }),
  brawl: z.object({ heartenings: z.array(z.unknown()), rankBonuses: z.array(z.unknown()) }),
  teamfight: z.object({ cities: z.array(z.unknown()), buffers: z.array(z.unknown()) }),
  assault: z.object({ levels: z.array(z.unknown()), monsters: z.array(z.unknown()) }),
  rescue: z.object({ quests: z.array(z.unknown()), npcs: z.array(z.unknown()) }),
});

type QuizItem = QuizQuestionItem;

const TILE_META: Record<string, { label: string; className: string }> = {
  UNKNOWN: { label: '？', className: 'bg-ink-950/76 text-mist-400 border-white/10' },
  START: { label: '起', className: 'bg-gold-300/20 text-gold-100 border-gold-300/45' },
  EMPTY: { label: '·', className: 'bg-white/[0.045] text-mist-300 border-white/10' },
  TREASURE: { label: '宝', className: 'bg-amber-400/20 text-amber-100 border-amber-300/45' },
  BLESSING: { label: '福', className: 'bg-jade-400/20 text-jade-100 border-jade-300/45' },
  GUARD: { label: '战', className: 'bg-cinnabar-500/20 text-cinnabar-400 border-cinnabar-400/45' },
  CLEARED: { label: '空', className: 'bg-white/[0.02] text-mist-500 border-white/10' },
  EXIT: { label: '出', className: 'bg-sky-400/20 text-sky-100 border-sky-300/45' },
};

export function AdventurePanel({
  initialTab = 'maze',
}: {
  initialTab?: 'maze' | 'yabiao' | 'quiz' | 'dongtian' | 'guildnation';
} = {}) {
  const closeModal = useUiStore((state) => state.closeModal);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const playerVipLevel = usePlayerStore((state) => state.snapshot?.player.vipLevel ?? 0);
  const [tab, setTab] = useState<string>(initialTab);
  const [busy, setBusy] = useState<string | null>(null);
  const [maze, setMaze] = useState<MazeMoveResponse['state'] | null>(null);
  const [mazeResult, setMazeResult] = useState<MazeMoveResponse | null>(null);
  const [quizBankTotal, setQuizBankTotal] = useState(500);
  const [quizRoundId, setQuizRoundId] = useState<string | null>(null);
  const [quizList, setQuizList] = useState<QuizItem[] | null>(null);
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizFeedback, setQuizFeedback] = useState<{
    correct: boolean;
    correctAid: number;
    rewardCopper: number;
    rewardSpirit: number;
  } | null>(null);
  const [quizSessionState, setQuizSessionState] = useState<QuizStateResponse | null>(null);
  const [quizRoundNote, setQuizRoundNote] = useState<string | null>(null);
  const [quizClaimedBonus, setQuizClaimedBonus] = useState<QuizBonusRewardItem[] | null>(null);
  const [quizBonusError, setQuizBonusError] = useState<string | null>(null);
  const [dongtianState, setDongtianState] = useState<P7DongtianGraveState | null>(null);
  const [graveResult, setGraveResult] = useState<P7ExploreResponse | null>(null);
  const [graveStatus, setGraveStatus] = useState<P7GraveStatus | null>(null);
  const [guildNation, setGuildNation] = useState<z.infer<
    typeof GuildNationResponseSchema
  > | null>(null);
  const [pvpCoop, setPvpCoop] = useState<z.infer<typeof PvpCoopResponseSchema> | null>(null);
  const [loadErrors, setLoadErrors] = useState<Record<string, boolean>>({});
  const [retryTick, setRetryTick] = useState(0);

  const applyQuizRound = async (data: QuizRoundResponse) => {
    setQuizBankTotal(data.totalBank);
    setQuizFeedback(null);
    setQuizClaimedBonus(null);
    setQuizBonusError(null);
    if (data.roundStatus === 'pending' && data.roundId) {
      const pendingState = await apiRequest(
        `/p7/quiz/state?roundId=${encodeURIComponent(data.roundId)}`,
        { schema: QuizStateResponseSchema },
      );
      setQuizSessionState(pendingState);
      setQuizRoundId(data.roundId);
      setQuizList([]);
      setQuizIdx(0);
      setQuizRoundNote(null);
      return;
    }
    setQuizRoundId(data.roundId);
    setQuizList(data.questions);
    setQuizIdx(0);
    if (!data.reusedRound) {
      setQuizSessionState(null);
    }
    setQuizRoundNote(formatQuizRoundNote(data));
  };

  useEffect(() => {
    if (tab === 'maze' && !maze) {
      void phase5Api.maze().then((data) => setMaze(data.state)).catch(() => undefined);
    }
    if (tab === 'quiz' && !quizList) {
      setLoadErrors((previous) => ({ ...previous, quiz: false }));
      void (async () => {
        try {
          const stateRes = await apiRequest('/p7/quiz/state', {
            schema: QuizStateResponseSchema,
          });
          setQuizSessionState(stateRes);
          if (stateRes.bonusPending && stateRes.roundId) {
            setQuizRoundId(stateRes.roundId);
            setQuizList([]);
            setQuizIdx(0);
            setQuizFeedback(null);
            setQuizRoundNote(null);
            setQuizClaimedBonus(null);
            setQuizBonusError(null);
            return;
          }
          const data = await apiRequest('/p7/quiz/round', {
            method: 'POST',
            body: {},
            schema: QuizRoundResponseSchema,
          });
          await applyQuizRound(data);
        } catch {
          setLoadErrors((previous) => ({ ...previous, quiz: true }));
        }
      })();
    }
    if (tab === 'dongtian' && !dongtianState) {
      setLoadErrors((previous) => ({ ...previous, dongtian: false }));
      void p7GraveApi
        .getState()
        .then(setDongtianState)
        .catch(() => setLoadErrors((previous) => ({ ...previous, dongtian: true })));
    }
    if (tab === 'dongtian' && !graveStatus) {
      void p7GraveApi
        .loadGrave()
        .then(setGraveStatus)
        .catch(() => undefined);
    }
    if (tab === 'guildnation') {
      setLoadErrors((previous) => ({ ...previous, guildnation: false }));
      if (!guildNation) {
        void apiRequest('/p7/guild-nation', {
          schema: GuildNationResponseSchema,
        })
          .then(setGuildNation)
          .catch(() => setLoadErrors((previous) => ({ ...previous, guildnation: true })));
      }
      if (!pvpCoop) {
        void apiRequest('/p7/pvp-coop', {
          schema: PvpCoopResponseSchema,
        })
          .then(setPvpCoop)
          .catch(() => setLoadErrors((previous) => ({ ...previous, guildnation: true })));
      }
    }
  }, [dongtianState, graveStatus, guildNation, maze, pvpCoop, quizList, retryTick, tab]);

  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
    } catch {
      // http 层已提示
    } finally {
      setBusy(null);
    }
  };

  const moveMaze = (x: number, y: number) =>
    run('maze', async () => {
      const response = await phase5Api.mazeMove(x, y);
      setMaze(response.state);
      setMazeResult(response);
      applySnapshot(response.playerState);
    });

  // R3-B 31/32 洞天福地与皇陵探宝：所有写操作以服务端权威结果为准，成功后回拉全域状态
  const reloadDongtianState = async () => {
    setDongtianState(await p7GraveApi.getState());
  };
  const showDongtianToast = (
    tone: 'success' | 'error' | 'info' | 'reward',
    title: string,
    message: string,
  ) => {
    useUiStore.getState().pushToast({ tone, title, message });
  };

  const exploreDongtian = (id: string) =>
    void run(`dt:${id}`, async () => {
      const response = await p7GraveApi.explore('dongtian', id);
      applySnapshot(response.playerState);
      showDongtianToast(
        'reward',
        `探索「${response.name}」成功`,
        `铜钱 +${formatNumber(response.rewardCopper)} · 灵晶 +${formatNumber(response.rewardSpirit)} · ${formatRewards(response.rewards)}`,
      );
      await reloadGraveViews();
    });

  const challengeGrave = (id: string) =>
    void run(`gr:${id}`, async () => {
      const response = await p7GraveApi.explore('grave', id);
      applySnapshot(response.playerState);
      setGraveResult(response);
      if (response.won === false) {
        showDongtianToast(
          'error',
          `探宝「${response.name}」挑战失败`,
          '调整阵容或提升战力后再来挑战',
        );
      } else {
        showDongtianToast(
          'reward',
          `探宝「${response.name}」成功`,
          `${response.firstClear ? '首次通关！' : ''}${formatRewards(response.rewards)}`,
        );
      }
      await reloadGraveViews();
    });

  const claimGraveChest = (graveId: string) =>
    void run(`gc:${graveId}`, async () => {
      const response = await p7GraveApi.claimChest(graveId);
      applySnapshot(response.playerState);
      showDongtianToast('reward', '宝箱开启成功', formatRewards(response.rewards));
      await reloadDongtianState();
    });

  const dispatchDongtian = (dongtianId: string, heroIds: string[]) =>
    void run(`dt-dispatch:${dongtianId}`, async () => {
      const response = await p7GraveApi.dispatch(dongtianId, heroIds);
      applySnapshot(response.playerState);
      showDongtianToast(
        'info',
        `已派遣驻守「${response.dispatch.dongtianName}」`,
        `${response.dispatch.heroIds.length} 名武将驻守中，完成后可领取 ${formatRewards(response.dispatch.rewardsPreview)}`,
      );
      await reloadDongtianState();
    });

  const claimDongtianDispatch = (dispatchId: number) =>
    void run(`dt-claim:${dispatchId}`, async () => {
      const response = await p7GraveApi.claimDispatch(dispatchId);
      applySnapshot(response.playerState);
      showDongtianToast(
        'reward',
        `驻守「${response.dispatch.dongtianName}」产出已领取`,
        formatRewards(response.rewards),
      );
      await reloadDongtianState();
    });

  const cancelDongtianDispatch = (dispatchId: number) =>
    void run(`dt-cancel:${dispatchId}`, async () => {
      const response = await p7GraveApi.cancelDispatch(dispatchId);
      applySnapshot(response.playerState);
      showDongtianToast(
        'info',
        `已取消驻守「${response.dispatch.dongtianName}」`,
        '本次驻守产出已放弃，武将已可重新派遣',
      );
      await reloadDongtianState();
    });

  const researchDongtian = (schoolId: string) =>
    void run(`dt-research:${schoolId}`, async () => {
      const response = await p7GraveApi.research(schoolId);
      applySnapshot(response.playerState);
      showDongtianToast(
        'success',
        `研究「${response.school.name}」提升至 Lv.${response.school.level}`,
        `当前流派加成 +${response.school.currentBonusPct}%`,
      );
      await reloadGraveViews();
    });

  // T6B-5：原版地宫 12 协议 + 洞天元宝加速
  const reloadGraveStatus = async () => {
    setGraveStatus(await p7GraveApi.loadGrave());
  };
  const reloadGraveViews = async () => {
    await Promise.all([reloadDongtianState(), reloadGraveStatus()]);
  };

  const loadGraveStatus = () =>
    void run('grave-load', async () => {
      await reloadGraveStatus();
    });

  const speedupDispatch = (dispatchId: number) =>
    void run(`dt-speedup:${dispatchId}`, async () => {
      const response = await p7GraveApi.speedupDispatch(dispatchId);
      applySnapshot(response.playerState);
      showDongtianToast(
        'success',
        `元宝加速完成（-${formatNumber(response.goldCost)} 元宝）`,
        `「${response.dispatch.dongtianName}」驻守已可领取`,
      );
      await reloadGraveViews();
    });

  const enterGrave = (graveId: string) =>
    void run(`grave-enter:${graveId}`, async () => {
      const response = await p7GraveApi.loadCampaign(graveId);
      applySnapshot(response.playerState);
      showDongtianToast(
        'info',
        `进入地宫「${response.name}」`,
        `第 ${Math.min(response.finish + 1, response.troopCount)}/${response.troopCount} 阵 · 兵力 ${formatNumber(response.soldier)}`,
      );
      await reloadGraveViews();
    });

  const graveBattle = (graveId: string, idtroop: number) =>
    void run(`grave-battle:${graveId}`, async () => {
      const response = await p7GraveApi.graveBattle(graveId, idtroop);
      applySnapshot(response.playerState);
      showDongtianToast(
        response.won ? 'reward' : 'error',
        `地宫「${response.name}」第 ${response.idtroop} 阵${response.won ? '胜利' : '失败'}`,
        response.won
          ? `${response.firstClear ? '首次通关！' : ''}${formatRewards(response.rewards)}`
          : '调整阵容或提升战力后再来挑战',
      );
      useCampaignStore.getState().startGraveBattle({
        graveId: response.graveId,
        graveName: response.name,
        idtroop: response.idtroop,
        isBoss: response.isBoss,
        battleReport: response.battleReport,
        rewards: response.rewards,
        won: response.won,
        playerState: response.playerState,
      });
    });

  const autoGrave = (
    graveId: string,
    params: { autobuy: boolean; autosell: boolean; sellblue: boolean; times: number },
  ) =>
    void run(`grave-auto:${graveId}`, async () => {
      const response = await p7GraveApi.autoGrave({ graveId, ...params });
      applySnapshot(response.playerState);
      showDongtianToast(
        response.runtimes > 0 ? 'reward' : 'error',
        `自动出征「${response.name}」×${response.runtimes}`,
        `${formatRewards(response.totalRewards)}${response.goldSpent > 0 ? ` · 元宝 -${formatNumber(response.goldSpent)}` : ''}`,
      );
      await reloadGraveViews();
    });

  const buyGraveTimes = () =>
    void run('grave-buy', async () => {
      const response = await p7GraveApi.buyGraveTimes();
      applySnapshot(response.playerState);
      showDongtianToast(
        'success',
        `购买地宫次数成功（-${formatNumber(response.goldCost)} 元宝）`,
        `今日可用 ${response.dailyUsed}/${response.dailyLimit} 次 · 已购 ${response.buytimes} 次`,
      );
      await reloadGraveViews();
    });

  const surrenderGrave = (graveId: string) =>
    void run(`grave-surrender:${graveId}`, async () => {
      const response = await p7GraveApi.surrenderGrave(graveId);
      applySnapshot(response.playerState);
      showDongtianToast('info', '已投降并重置地宫战役', `「${response.campaign?.name ?? graveId}」可重新进入`);
      await reloadGraveViews();
    });

  const openGraveChest = (graveId: string) =>
    void run('grave-chest-open', async () => {
      const response = await p7GraveApi.openGraveChest(graveId);
      applySnapshot(response.playerState);
      showDongtianToast(
        'reward',
        `开启${GRAVE_CHEST_QUALITY_LABELS[response.quality === 'gold' ? 3 : response.quality === 'silver' ? 2 : 1] ?? ''}宝箱`,
        `${formatRewards(response.pocketItem?.rewards ?? [])} · 铜钱 -${formatNumber(response.cost)}`,
      );
      await reloadGraveViews();
    });

  const refreshGraveChest = () =>
    void run('grave-chest-refresh', async () => {
      const response = await p7GraveApi.refreshGraveChest();
      applySnapshot(response.playerState);
      showDongtianToast('success', `已刷新本轮宝箱（-${formatNumber(response.goldCost)} 元宝）`, '5 个宝箱品质已重置');
      await reloadGraveViews();
    });

  const openGraveSuperChest = (graveId: string) =>
    void run('grave-chest-super', async () => {
      const response = await p7GraveApi.openGraveSuperChest(graveId);
      applySnapshot(response.playerState);
      showDongtianToast(
        'reward',
        `开启超级宝箱 ×${response.tier}（-${formatNumber(response.goldCost)} 元宝）`,
        formatRewards(response.pocketItem.rewards),
      );
      await reloadGraveViews();
    });

  const openGraveEventChest = (graveId: string, draws: 1 | 10) =>
    void run(`grave-event:${graveId}:${draws}`, async () => {
      const response = await p7GraveApi.openGraveEventChest(graveId, draws);
      applySnapshot(response.playerState);
      showDongtianToast(
        response.otherBonus.length > 0 ? 'reward' : 'info',
        `活动宝箱${draws === 10 ? '十连' : '单抽'}（-${formatNumber(response.goldCost)} 元宝）`,
        response.otherBonus.length > 0
          ? `累计 ${response.times} 次 · 里程碑奖励：${formatRewards(response.otherBonus)}`
          : `累计 ${response.times} 次`,
      );
      await reloadGraveViews();
    });

  const disenchantPocket = (pocketId: number) =>
    void run(`grave-disenchant:${pocketId}`, async () => {
      const response = await p7GraveApi.disenchantGravePocket(pocketId);
      applySnapshot(response.playerState);
      showDongtianToast('reward', '口袋物品分解成功', formatRewards(response.bonus));
      await reloadGraveViews();
    });

  const lootAllPocket = () =>
    void run('grave-loot-all', async () => {
      const response = await p7GraveApi.lootAllGravePocket();
      applySnapshot(response.playerState);
      showDongtianToast('reward', '口袋物品已全部拾取', formatRewards(response.rewards));
      await reloadGraveViews();
    });

  const mazeCells = useMemo(() => {
    if (!maze) return [];
    const map = new Map(maze.cells.map((cell) => [`${cell.x},${cell.y}`, cell]));
    const list: { x: number; y: number; revealed: boolean; tile: string }[] = [];
    for (let y = 0; y < maze.height; y += 1) {
      for (let x = 0; x < maze.width; x += 1) {
        const cell = map.get(`${x},${y}`);
        const here = maze.x === x && maze.y === y;
        list.push({
          x,
          y,
          revealed: here || Boolean(cell?.revealed),
          tile: here ? 'START' : cell?.tile ?? 'UNKNOWN',
        });
      }
    }
    return list;
  }, [maze]);

  const currentQuiz = quizList?.[quizIdx];

  return (
    <div className="h-full w-full bg-[radial-gradient(ellipse_at_50%_8%,rgba(242,213,143,0.12),rgba(9,17,32,0.9)_50%,rgba(5,11,24,0.96))] backdrop-blur-md">
      <StageShell
        title="历练奇遇"
        tabs={TABS}
        activeTab={tab}
        onTabChange={(nextTab) => {
          setTab(nextTab);
        }}
        onClose={() => closeModal()}
        className="[&_button]:min-h-[44px]"
      >
        {tab === 'maze' ? (
          maze === null ? (
            <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
              正在铺开秘境棋盘…
            </div>
          ) : (
            <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_232px] gap-3 px-3 pb-3">
              <section className="flex min-h-0 items-center justify-center overflow-hidden">
                <div
                  data-testid="adventure-maze-board"
                  className="grid w-[min(72vh,58vw,620px)] gap-1.5"
                  style={{
                    gridTemplateColumns: `repeat(${maze.width}, minmax(0, 1fr))`,
                  }}
                >
                  {mazeCells.map((cell) => {
                    const here = maze.x === cell.x && maze.y === cell.y;
                    const adjacent =
                      Math.abs(maze.x - cell.x) + Math.abs(maze.y - cell.y) === 1;
                    const meta = here
                      ? {
                          label: '我',
                          className:
                            'bg-gold-300/28 text-gold-50 border-gold-200/75 shadow-[0_0_18px_rgba(242,213,143,0.36)]',
                        }
                      : (TILE_META[cell.tile] ?? TILE_META.UNKNOWN!);
                    const canMove =
                      adjacent && maze.stepsLeft > 0 && maze.status === 'ACTIVE';
                    return (
                      <button
                        key={`${cell.x},${cell.y}`}
                        type="button"
                        disabled={!canMove || busy !== null}
                        onClick={() => void moveMaze(cell.x, cell.y)}
                        aria-label={`迷宫格 ${cell.x + 1},${cell.y + 1}，${meta.label}`}
                        className={`flex aspect-square min-h-[44px] items-center justify-center rounded-[12px] border text-[14px] font-semibold transition-[background-color,border-color,opacity] duration-200 motion-reduce:transition-none ${
                          meta.className
                        } ${canMove ? 'hover:brightness-125' : ''} ${
                          cell.revealed ? '' : 'opacity-58'
                        } ${FOCUS_RING}`}
                      >
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </section>

              <aside className="thin-scroll min-h-0 overflow-y-auto py-1">
                <div className="flex items-center gap-2 font-display text-[18px] font-semibold text-gold-100">
                  <Compass size={19} aria-hidden="true" />
                  秘宝迷宫
                </div>
                <div className="mt-2">
                  <StatLine label="剩余步数" value={maze.stepsLeft} />
                  <StatLine
                    label="探索状态"
                    value={
                      maze.status === 'CLEARED'
                        ? '已通关'
                        : maze.status === 'EXHAUSTED'
                          ? '步数耗尽'
                          : '探索中'
                    }
                  />
                  <StatLine label="当前位置" value={`${maze.x + 1} · ${maze.y + 1}`} />
                </div>
                <h3 className="mt-4 text-[14px] font-semibold text-gold-100">最近探索</h3>
                {mazeResult ? (
                  <div className="mt-1 space-y-2 text-[12px] text-mist-200">
                    <div className="text-jade-300">{mazeResult.resultTile}</div>
                    {mazeResult.rewards.length > 0 ? (
                      <div className="text-gold-200">
                        {formatRewards(mazeResult.rewards)}
                      </div>
                    ) : null}
                    {mazeResult.battleWon !== null ? (
                      <div
                        className={
                          mazeResult.battleWon ? 'text-jade-300' : 'text-cinnabar-400'
                        }
                      >
                        守卫战{mazeResult.battleWon ? '胜利' : '失败'}，已结算
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-1 text-[12px] leading-5 text-mist-300">
                    点击与当前位置相邻的格子移动：宝箱得奖励、祝福恢复、守卫触发战斗、出口通关。
                  </p>
                )}
                {mazeResult?.battleReport ? (
                  <div className="mt-3 max-h-[180px] overflow-y-auto">
                    <BattleReportView
                      report={mazeResult.battleReport}
                      defaultPlayerWon={mazeResult.battleWon === true}
                    />
                  </div>
                ) : null}
              </aside>
            </div>
          )
        ) : null}

        {tab === 'yabiao' ? (
          <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-3">
            <section
              data-testid="adventure-yabiao-route"
              className="relative flex min-h-[132px] flex-col justify-center gap-3 overflow-hidden rounded-[24px] bg-[radial-gradient(ellipse_at_50%_35%,rgba(242,213,143,0.16),rgba(9,17,32,0.5)_55%,rgba(5,11,24,0.78))] px-5 py-4"
            >
              <div className="flex items-center gap-2 text-[14px] font-semibold text-gold-100">
                <Sparkles size={19} aria-hidden="true" />
                镖局押运路线
              </div>
              <p className="text-[12px] text-mist-300">
                原版 16 段镖局护送与劫镖已统一归口「镖局」面板：发车、护镖事件、劫镖结算与到达领奖均在其中完成。
              </p>
              <div>
                <SealButton
                  variant="primary"
                  onClick={() => {
                    closeModal();
                    useUiStore.getState().openModal({ type: 'convoy' });
                  }}
                  className="min-w-[160px] px-4"
                >
                  前往镖局
                </SealButton>
              </div>
            </section>
          </div>
        ) : null}
        {tab === 'quiz' ? (
          quizList === null ? (
            loadErrors.quiz ? (
              <div className="flex h-full flex-col items-center justify-center gap-3">
                <p className="text-[14px] text-cinnabar-400">科举题库加载失败</p>
                <SealButton variant="secondary" onClick={() => setRetryTick((tick) => tick + 1)}>
                  重新加载
                </SealButton>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
                正在抽取科举题库…
              </div>
            )
          ) : (() => {
            const reloadQuiz = () =>
              run('quiz:reload', async () => {
                const data = await apiRequest('/p7/quiz/round', {
                  method: 'POST',
                  body: {},
                  schema: QuizRoundResponseSchema,
                });
                await applyQuizRound(data);
              });
            const syncQuizState = async (roundId: string | null) => {
              const query = roundId ? `?roundId=${encodeURIComponent(roundId)}` : '';
              try {
                const latest = await apiRequest(`/p7/quiz/state${query}`, {
                  schema: QuizStateResponseSchema,
                });
                setQuizSessionState(latest);
              } catch {
                // 保持已有本地态，用户点击领奖时会再次由服务端权威校验
              }
            };
            const submitAnswer = (aid: number) =>
              run(`quiz:${currentQuiz?.id}`, async () => {
                if (!currentQuiz) return;
                let response;
                try {
                  response = await apiRequest('/p7/quiz/answer', {
                    method: 'POST',
                    body: {
                      questionId: currentQuiz.id,
                      aid,
                      ...(quizRoundId ? { roundId: quizRoundId } : {}),
                    },
                    schema: QuizAnswerResponseSchema,
                  });
                } catch (err) {
                  if (
                    err instanceof ApiClientError &&
                    err.status === 409 &&
                    err.message.includes('已作答')
                  ) {
                    useUiStore.getState().pushToast({
                      tone: 'info',
                      title: '该题今日已作答，已自动跳过',
                    });
                    setQuizFeedback(null);
                    if (quizIdx + 1 < quizList.length) {
                      setQuizIdx((index) => index + 1);
                    } else {
                      const data = await apiRequest('/p7/quiz/round', {
                        method: 'POST',
                        body: {},
                        schema: QuizRoundResponseSchema,
                      });
                      await applyQuizRound(data);
                    }
                    return;
                  }
                  throw err;
                }
                const resolvedRoundId = response.roundId ?? quizRoundId;
                if (resolvedRoundId) {
                  setQuizRoundId(resolvedRoundId);
                }
                setQuizFeedback({
                  correct: response.correct,
                  correctAid: response.correctAid,
                  rewardCopper: response.rewardCopper,
                  rewardSpirit: response.rewardSpirit,
                });
                if (
                  resolvedRoundId &&
                  response.scoreRank !== undefined &&
                  response.tierBonus !== undefined &&
                  response.bonusState !== undefined
                ) {
                  setQuizSessionState({
                    roundId: resolvedRoundId,
                    totalQuestions: response.totalQuestions ?? quizList.length,
                    answeredCount: response.answeredCount ?? quizIdx + 1,
                    correctCount: response.correctCount ?? 0,
                    scoreRank: response.scoreRank,
                    bonusState: response.bonusState,
                    tierBonus: response.tierBonus,
                    bonusPending: response.bonusPending ?? response.bonusState === 'pending',
                    bonusClaimed: response.bonusState === 'claimed',
                    bonusPick: null,
                    bonusRate: null,
                    vipLevel: response.playerState.player.vipLevel,
                    canTakeAll: response.playerState.player.vipLevel >= QUIZ_TAKE_ALL_MIN_VIP,
                    takeAllCost: QUIZ_TAKE_ALL_COST,
                    takeAllMinVip: QUIZ_TAKE_ALL_MIN_VIP,
                    takeAllTip: QUIZ_TAKE_ALL_TIP,
                  });
                }
                if (response.bonusPending) {
                  await syncQuizState(resolvedRoundId ?? null);
                }
                applySnapshot(response.playerState);
                useUiStore.getState().pushToast({
                  tone: response.correct ? 'reward' : 'info',
                  title: response.correct ? '回答正确！' : '惜败，再接再厉',
                });
              });
            const claimBonus = (rate: 0 | 1, pick: 0 | 1 | 2) =>
              run(`quiz:bonus:${rate}`, async () => {
                const targetRoundId = quizSessionState?.roundId ?? quizRoundId;
                if (!targetRoundId) {
                  setQuizBonusError('未找到可领取的答题轮次，请重新抽题。');
                  return;
                }
                setQuizBonusError(null);
                try {
                  const res = await apiRequest('/p7/quiz/bonus', {
                    method: 'POST',
                    body: { roundId: targetRoundId, rate, pick },
                    schema: QuizBonusResponseSchema,
                  });
                  applySnapshot(res.playerState);
                  setQuizClaimedBonus(res.bonus);
                  setQuizSessionState((prev) =>
                    prev
                      ? {
                          ...prev,
                          bonusState: 'claimed',
                          bonusPending: false,
                          bonusClaimed: true,
                          bonusPick: res.pick,
                          bonusRate: res.rate,
                          vipLevel: res.playerState.player.vipLevel,
                          canTakeAll: res.playerState.player.vipLevel >= QUIZ_TAKE_ALL_MIN_VIP,
                        }
                      : null,
                  );
                  await syncQuizState(targetRoundId);
                  useUiStore.getState().pushToast({
                    tone: 'reward',
                    title: res.alreadyClaimed
                      ? '本轮结算宝箱已领取'
                      : res.rate === 1
                        ? '已全部开启三个宝箱！'
                        : '已领取结算宝箱！',
                  });
                } catch (err) {
                  const message =
                    err instanceof ApiClientError
                      ? err.message
                      : '结算宝箱领取失败，请稍后重试';
                  setQuizBonusError(message);
                }
              });
            if (!currentQuiz) {
              const settlementState: QuizStateResponse = quizSessionState ?? {
                roundId: quizRoundId,
                totalQuestions: quizList.length,
                answeredCount: quizList.length,
                correctCount: 0,
                scoreRank: null,
                bonusState: 'idle',
                tierBonus: [],
                bonusPending: false,
                bonusClaimed: false,
                bonusPick: null,
                bonusRate: null,
                vipLevel: playerVipLevel,
                canTakeAll: playerVipLevel >= QUIZ_TAKE_ALL_MIN_VIP,
                takeAllCost: QUIZ_TAKE_ALL_COST,
                takeAllMinVip: QUIZ_TAKE_ALL_MIN_VIP,
                takeAllTip: QUIZ_TAKE_ALL_TIP,
              };
              if (settlementState.roundId && settlementState.bonusState !== 'idle') {
                return (
                  <QuizBonusSettlement
                    state={settlementState}
                    bankTotal={quizBankTotal}
                    busy={busy}
                    errorMessage={quizBonusError}
                    claimedBonus={quizClaimedBonus}
                    onClaim={(rate, pick) => void claimBonus(rate, pick)}
                    onReload={() => void reloadQuiz()}
                  />
                );
              }
              if (quizList.length === 0) {
                return (
                  <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                    <BookOpen size={30} className="text-gold-200" aria-hidden="true" />
                    <div className="font-display text-[20px] font-semibold text-gold-100">
                      今日答题配额已用尽
                    </div>
                    {quizRoundNote ? (
                      <p data-testid="quiz-round-note" className="text-[13px] text-mist-300">
                        {quizRoundNote}
                      </p>
                    ) : null}
                    <SealButton
                      variant="secondary"
                      loading={busy === 'quiz:reload'}
                      disabled={busy !== null}
                      onClick={() => void reloadQuiz()}
                    >
                      刷新状态
                    </SealButton>
                  </div>
                );
              }
              return (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                  <BookOpen size={30} className="text-gold-200" aria-hidden="true" />
                  <div className="font-display text-[20px] font-semibold text-gold-100">
                    本轮 {quizList.length} 题已作答完毕
                  </div>
                  {quizRoundNote ? (
                    <p data-testid="quiz-round-note" className="text-[13px] text-mist-300">
                      {quizRoundNote}
                    </p>
                  ) : null}
                  <SealButton
                    loading={busy === 'quiz:reload'}
                    disabled={busy !== null}
                    onClick={() => void reloadQuiz()}
                  >
                    再抽一轮 · {quizBankTotal} 题库
                  </SealButton>
                </div>
              );
            }
            return (
              <div className="mx-auto flex h-full max-w-[760px] flex-col justify-center px-4 pb-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-display text-[20px] font-semibold text-gold-100">
                    科举答题 · {quizIdx + 1}/{quizList.length}
                  </h3>
                  <span className="text-[12px] text-mist-300">
                    题库 {quizBankTotal} · 难度 {currentQuiz.difficulty} · 铜钱{' '}
                    {formatNumber(currentQuiz.rewardCopper)} / 灵晶{' '}
                    {currentQuiz.rewardSpirit}
                  </span>
                </div>
                {quizRoundNote ? (
                  <p
                    data-testid="quiz-round-note"
                    className="mt-2 rounded-[10px] border border-gold-300/25 bg-amber-950/35 px-3 py-1.5 text-[12px] text-gold-100"
                  >
                    {quizRoundNote}
                  </p>
                ) : null}
                <div className="mt-4 py-5 text-[16px] leading-7 text-mist-100">
                  {currentQuiz.question}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {currentQuiz.options.map((option) => {
                    const correct =
                      quizFeedback !== null && option.aid === quizFeedback.correctAid;
                    return (
                      <button
                        key={option.aid}
                        type="button"
                        disabled={busy !== null || quizFeedback !== null}
                        onClick={() => void submitAnswer(option.aid)}
                        className={`min-h-[58px] rounded-[18px] px-4 text-left text-[14px] ${
                          correct
                            ? 'bg-jade-400/20 text-jade-100'
                            : 'bg-white/[0.05] text-mist-100 hover:bg-white/[0.08]'
                        } disabled:opacity-65 ${FOCUS_RING}`}
                      >
                        <b className="mr-2 text-gold-200">
                          {String.fromCharCode(64 + option.aid)}.
                        </b>
                        {option.text}
                      </button>
                    );
                  })}
                </div>
                {quizFeedback ? (
                  <div className="mt-4 flex items-center justify-between gap-3">
                    <span
                      className={`text-[14px] ${
                        quizFeedback.correct ? 'text-jade-300' : 'text-cinnabar-400'
                      }`}
                    >
                      {quizFeedback.correct
                        ? `回答正确 · 铜钱 +${formatNumber(quizFeedback.rewardCopper)} · 灵晶 +${quizFeedback.rewardSpirit}`
                        : `正确答案 ${String.fromCharCode(64 + quizFeedback.correctAid)}`}
                    </span>
                    <div className="flex gap-2">
                      {!(quizRoundId && quizSessionState?.bonusPending) ? (
                        <SealButton
                          variant="secondary"
                          loading={busy === 'quiz:reload'}
                          disabled={busy !== null}
                          onClick={() => void reloadQuiz()}
                          className="px-3"
                        >
                          换一组
                        </SealButton>
                      ) : null}
                      <SealButton
                        onClick={() => {
                          setQuizFeedback(null);
                          setQuizIdx((index) => index + 1);
                        }}
                      >
                        {quizIdx === quizList.length - 1
                          ? quizRoundId
                            ? '查看结算'
                            : '完成本组'
                          : '下一题'}
                      </SealButton>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })()
        ) : null}

        {tab === 'dongtian' ? (
          dongtianState === null ? (
            loadErrors.dongtian ? (
              <div className="flex h-full flex-col items-center justify-center gap-3">
                <p className="text-[14px] text-cinnabar-400">洞天与皇陵配置加载失败</p>
                <SealButton variant="secondary" onClick={() => setRetryTick((tick) => tick + 1)}>
                  重新加载
                </SealButton>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
                正在加载洞天福地与皇陵探宝…
              </div>
            )
          ) : (
            <div className="flex h-full min-h-0 flex-col">
              {graveResult && graveResult.kind === 'grave' && graveResult.won !== undefined ? (
                <div
                  className="mx-3 mb-2 rounded-md border border-gold-100/15 bg-ink-900/50 p-2"
                  data-testid="p7-grave-result"
                >
                  <div className="flex items-center gap-2 text-[13px] font-semibold">
                    <span className={graveResult.won ? 'text-jade-300' : 'text-cinnabar-400'}>
                      {graveResult.won ? '挑战成功' : '挑战失败'}
                    </span>
                    <span className="text-mist-200">{graveResult.name}</span>
                    {graveResult.firstClear ? (
                      <span className="text-gold-100">首次通关</span>
                    ) : null}
                    {graveResult.chestUnlocked ? (
                      <span className="text-gold-100">解锁首通宝箱</span>
                    ) : null}
                    <span className="ml-auto text-[12px] font-normal text-mist-300">
                      {graveResult.won ? formatRewards(graveResult.rewards) : '未获得奖励'}
                    </span>
                  </div>
                  {graveResult.battleReport ? (
                    <BattleReportView
                      report={graveResult.battleReport}
                      defaultPlayerWon={graveResult.won}
                    />
                  ) : null}
                </div>
              ) : null}
              <DongtianGraveBoard
                state={dongtianState}
                busy={busy}
                onExploreDongtian={exploreDongtian}
                onChallengeGrave={challengeGrave}
                onClaimChest={claimGraveChest}
                onDispatch={dispatchDongtian}
                onClaimDispatch={claimDongtianDispatch}
                onCancelDispatch={cancelDongtianDispatch}
                onResearch={researchDongtian}
                graveStatus={graveStatus}
                onLoadGraveStatus={loadGraveStatus}
                onEnterGrave={enterGrave}
                onGraveBattle={graveBattle}
                onAutoGrave={autoGrave}
                onBuyGraveTimes={buyGraveTimes}
                onSurrenderGrave={surrenderGrave}
                onOpenGraveChest={openGraveChest}
                onRefreshGraveChest={refreshGraveChest}
                onOpenGraveSuperChest={openGraveSuperChest}
                onOpenGraveEventChest={openGraveEventChest}
                onDisenchantPocket={disenchantPocket}
                onLootAllPocket={lootAllPocket}
                onSpeedupDispatch={speedupDispatch}
              />
            </div>
          )
        ) : null}

        {tab === 'guildnation' ? (
          guildNation === null || pvpCoop === null ? (
            loadErrors.guildnation ? (
              <div className="flex h-full flex-col items-center justify-center gap-3">
                <p className="text-[14px] text-cinnabar-400">军团与国战配置加载失败</p>
                <SealButton variant="secondary" onClick={() => setRetryTick((tick) => tick + 1)}>
                  重新加载
                </SealButton>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
                正在加载军团、国战与多人玩法…
              </div>
            )
          ) : (
            <div className="grid h-full min-h-0 grid-cols-3 gap-4 overflow-hidden px-3 pb-3">
              <section className="thin-scroll min-h-0 overflow-y-auto pr-1">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="font-display text-[18px] font-semibold text-gold-100">
                    同盟军团
                  </h3>
                  <Wp13EntryAction
                    label="进入同盟国战"
                    initialTab="guild"
                    testId="open-wp13-guild"
                  />
                </div>
                <p className="text-[12px] text-mist-300">
                  {guildNation.guild.campaigns.length} 军演 · {guildNation.guild.techs.length}{' '}
                  科技 · {guildNation.guild.shops.length} 商店
                </p>
                {guildNation.guild.campaigns.map((campaign, index) => (
                  <StatLine
                    key={campaign.id ?? index}
                    label={campaign.name ?? `军团战 ${index + 1}`}
                    value={campaign.boss_name ?? '待命'}
                  />
                ))}
              </section>
              <section className="thin-scroll min-h-0 overflow-y-auto pr-1">
                <h3 className="mb-1 font-display text-[18px] font-semibold text-gold-100">
                  国家战 · {guildNation.nation.maps[0]?.name ?? '官渡之战'}
                </h3>
                <p className="text-[12px] text-mist-300">
                  {guildNation.nation.cities.length} 城 · {guildNation.nation.cards.length}{' '}
                  战卡
                </p>
                {guildNation.nation.cities.slice(0, 18).map((city, index) => (
                  <StatLine
                    key={city.id ?? index}
                    label={city.name ?? `城池 ${index + 1}`}
                    value={`防御 ${formatNumber(city.defence ?? 0)}`}
                  />
                ))}
              </section>
              <section className="thin-scroll min-h-0 overflow-y-auto pr-1">
                <h3 className="mb-1 font-display text-[18px] font-semibold text-gold-100">
                  多人竞技与合作
                </h3>
                <StatLine
                  label="天梯"
                  value={`${pvpCoop.ladder.rankTiers.length} 段位`}
                />
                <StatLine
                  label="乱斗"
                  value={`${pvpCoop.brawl.heartenings.length} 级鼓舞`}
                />
                <StatLine
                  label="团战战场"
                  value={`${pvpCoop.teamfight.cities.length} 城点`}
                />
                <StatLine
                  label="突袭据点"
                  value={`${pvpCoop.assault.levels.length} 级`}
                />
                <StatLine
                  label="营救行动"
                  value={`${pvpCoop.rescue.quests.length} 关`}
                />
              </section>
            </div>
          )
        ) : null}
      </StageShell>
    </div>
  );
}
