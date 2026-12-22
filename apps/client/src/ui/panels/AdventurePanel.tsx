import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Compass,
  Gift,
  MapPin,
  ShieldCheck,
  Sparkles,
  Swords,
  Truck,
  Trophy,
} from 'lucide-react';
import { z } from 'zod';
import { PlayerStateResponseSchema } from '@js/shared';
import type {
  BattleReport,
  CatalogResponse,
  MazeMoveResponse,
  YabiaoRaidResponse,
  YabiaoViewResponse,
} from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
import { apiRequest } from '../../net/http';
import { formatNumber, formatRewards } from '../../lib/format';
import { SealButton, StageShell, StatLine, type StageTab } from '../kit';
import { BattleReportView } from '../phase5/BattleReportView';
import { FOCUS_RING } from '../lib/styles';
import { Wp13EntryAction } from './wp13/Wp13GuildNationPanel';

const TABS: readonly StageTab[] = [
  { key: 'maze', label: '秘宝迷宫' },
  { key: 'yabiao', label: '押镖劫镖' },
  { key: 'quiz', label: '科举答题' },
  { key: 'dongtian', label: '洞天·皇陵' },
  { key: 'guildnation', label: '军团·国战·多人' },
];

const DongtianGraveResponseSchema = z.object({
  dongtians: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      difficulty: z.string().optional(),
      unlockLevel: z.number().optional(),
    }),
  ),
  graves: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      minLevel: z.number().optional(),
      unlockLevel: z.number().optional(),
    }),
  ),
});

const ExploreResponseSchema = z.object({
  kind: z.enum(['dongtian', 'grave']),
  id: z.string(),
  name: z.string(),
  rewardCopper: z.number(),
  rewardSpirit: z.number(),
  dailyUsed: z.number().optional(),
  dailyLimit: z.number().optional(),
  playerState: PlayerStateResponseSchema,
});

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

const QuizItemSchema = z.object({
  id: z.string(),
  difficulty: z.number(),
  question: z.string(),
  options: z.array(z.object({ aid: z.number(), text: z.string() })),
  rewardCopper: z.number(),
  rewardSpirit: z.number(),
});

const QuizQuestionsResponseSchema = z.object({
  totalBank: z.number(),
  questions: z.array(QuizItemSchema),
});

const QuizAnswerResponseSchema = z.object({
  questionId: z.string(),
  correct: z.boolean(),
  correctAid: z.number(),
  rewardCopper: z.number(),
  rewardSpirit: z.number(),
  dailyAnswered: z.number().optional(),
  dailyLimit: z.number().optional(),
  playerState: PlayerStateResponseSchema,
});

type QuizItem = z.infer<typeof QuizItemSchema>;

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

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}分${String(total % 60).padStart(2, '0')}秒`;
}

export function AdventurePanel({
  initialTab = 'maze',
}: {
  initialTab?: 'maze' | 'yabiao';
} = {}) {
  const closeModal = useUiStore((state) => state.closeModal);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const snapshot = usePlayerStore((state) => state.snapshot);
  const [tab, setTab] = useState<string>(initialTab);
  const [busy, setBusy] = useState<string | null>(null);
  const [maze, setMaze] = useState<MazeMoveResponse['state'] | null>(null);
  const [mazeResult, setMazeResult] = useState<MazeMoveResponse | null>(null);
  const [yabiao, setYabiao] = useState<YabiaoViewResponse | null>(null);
  const [yabiaoResult, setYabiaoResult] = useState<{
    report: BattleReport;
    won: boolean;
    text: string;
  } | null>(null);
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [quizBankTotal, setQuizBankTotal] = useState(500);
  const [quizList, setQuizList] = useState<QuizItem[] | null>(null);
  const [quizIdx, setQuizIdx] = useState(0);
  const [quizFeedback, setQuizFeedback] = useState<{
    correct: boolean;
    correctAid: number;
    rewardCopper: number;
    rewardSpirit: number;
  } | null>(null);
  const [dongtianGrave, setDongtianGrave] = useState<z.infer<
    typeof DongtianGraveResponseSchema
  > | null>(null);
  const [guildNation, setGuildNation] = useState<z.infer<
    typeof GuildNationResponseSchema
  > | null>(null);
  const [pvpCoop, setPvpCoop] = useState<z.infer<typeof PvpCoopResponseSchema> | null>(null);
  const [loadErrors, setLoadErrors] = useState<Record<string, boolean>>({});
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    if (tab === 'maze' && !maze) {
      void phase5Api.maze().then((data) => setMaze(data.state)).catch(() => undefined);
    }
    if (tab === 'yabiao') {
      void phase5Api.yabiao().then(setYabiao).catch(() => undefined);
      if (!catalog) void phase5Api.catalog().then(setCatalog).catch(() => undefined);
    }
    if (tab === 'quiz' && !quizList) {
      setLoadErrors((previous) => ({ ...previous, quiz: false }));
      void apiRequest('/p7/quiz/questions?count=10', {
        auth: false,
        schema: QuizQuestionsResponseSchema,
      })
        .then((data) => {
          setQuizBankTotal(data.totalBank);
          setQuizList(data.questions);
          setQuizIdx(0);
          setQuizFeedback(null);
        })
        .catch(() => setLoadErrors((previous) => ({ ...previous, quiz: true })));
    }
    if (tab === 'dongtian' && !dongtianGrave) {
      setLoadErrors((previous) => ({ ...previous, dongtian: false }));
      void apiRequest('/p7/dongtian-grave', {
        auth: false,
        schema: DongtianGraveResponseSchema,
      })
        .then(setDongtianGrave)
        .catch(() => setLoadErrors((previous) => ({ ...previous, dongtian: true })));
    }
    if (tab === 'guildnation') {
      setLoadErrors((previous) => ({ ...previous, guildnation: false }));
      if (!guildNation) {
        void apiRequest('/p7/guild-nation', {
          auth: false,
          schema: GuildNationResponseSchema,
        })
          .then(setGuildNation)
          .catch(() => setLoadErrors((previous) => ({ ...previous, guildnation: true })));
      }
      if (!pvpCoop) {
        void apiRequest('/p7/pvp-coop', {
          auth: false,
          schema: PvpCoopResponseSchema,
        })
          .then(setPvpCoop)
          .catch(() => setLoadErrors((previous) => ({ ...previous, guildnation: true })));
      }
    }
  }, [catalog, dongtianGrave, guildNation, maze, pvpCoop, quizList, retryTick, tab]);

  useEffect(() => {
    if (tab !== 'yabiao') return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [tab]);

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

  const startYabiao = (qualityId: string) =>
    run(`yb:${qualityId}`, async () => {
      const response = await phase5Api.yabiaoStart(qualityId);
      applySnapshot(response.playerState);
      setYabiao((previous) =>
        previous ? { ...previous, state: response.state } : previous,
      );
      useUiStore.getState().pushToast({
        tone: 'success',
        title: '镖车已出发，护送结束后可领取奖励',
      });
      void phase5Api.yabiao().then(setYabiao).catch(() => undefined);
    });

  const claimYabiao = () =>
    run('ybclaim', async () => {
      const response = await phase5Api.yabiaoClaim();
      applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: '押镖完成',
        message: formatRewards(response.rewards),
      });
      void phase5Api.yabiao().then(setYabiao).catch(() => undefined);
    });

  const raidYabiao = (targetPlayerId: string) =>
    run(`raid:${targetPlayerId}`, async () => {
      const response: YabiaoRaidResponse = await phase5Api.yabiaoRaid(targetPlayerId);
      applySnapshot(response.playerState);
      setYabiaoResult({
        report: response.battleReport,
        won: response.won,
        text: response.won
          ? `劫镖成功：夺得 ${formatNumber(response.lootCopper)} 铜钱，对方损失 ${formatNumber(response.targetLossCopper)}`
          : '劫镖失败：对方镖师击退了你',
      });
      void phase5Api.yabiao().then(setYabiao).catch(() => undefined);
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

  const myId = snapshot?.player.id ?? '';
  const ybState = yabiao?.state;
  const qualities = catalog?.gameConfig.yabiao.qualities ?? [];
  const ybRemaining = ybState?.status === 'ESCORTING' && ybState.endsAt ? ybState.endsAt - now : 0;
  const activeQuality = qualities.find((quality) => quality.id === ybState?.qualityId);
  const ybDurationMs = Math.max(1, (activeQuality?.durationSec ?? 300) * 1000);
  const escortProgress =
    ybState?.status === 'ESCORTING'
      ? Math.min(1, Math.max(0, 1 - ybRemaining / ybDurationMs))
      : 0;
  const otherEscorts = (yabiao?.queue ?? []).filter((item) => item.playerId !== myId);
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
          yabiao === null ? (
            <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
              正在整理镖局情报…
            </div>
          ) : (
            <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-3">
              <section
                data-testid="adventure-yabiao-route"
                className="relative flex min-h-[132px] flex-col justify-center overflow-hidden rounded-[24px] bg-[radial-gradient(ellipse_at_50%_35%,rgba(242,213,143,0.16),rgba(9,17,32,0.5)_55%,rgba(5,11,24,0.78))] px-5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-gold-100">
                    <Truck size={19} aria-hidden="true" />
                    镖局押运路线
                  </div>
                  <div className="flex items-center gap-2">
                    {ybState?.status === 'ESCORTING' ? (
                      <SealButton
                        variant="secondary"
                        loading={busy === 'ybclaim'}
                        disabled={busy !== null || ybRemaining > 0}
                        onClick={() => void claimYabiao()}
                        className="min-w-[128px] px-3"
                      >
                        {ybRemaining > 0
                          ? formatDuration(ybRemaining)
                          : '领取押镖奖励'}
                      </SealButton>
                    ) : (
                      <span className="text-[12px] text-mist-300">
                        当前没有进行中的镖车
                      </span>
                    )}
                  </div>
                </div>

                <div className="relative mx-5 mt-6 h-[2px] bg-gold-200/24">
                  <div
                    className="absolute inset-y-0 left-0 bg-gradient-to-r from-jade-400 to-gold-200"
                    style={{ width: `${escortProgress * 100}%` }}
                  />
                  <span className="absolute -left-2 top-1/2 h-[16px] w-[16px] -translate-y-1/2 rounded-full bg-jade-400/70" />
                  <span className="absolute -right-2 top-1/2 h-[18px] w-[18px] -translate-y-1/2 rotate-45 border border-gold-200/65 bg-ink-950" />
                  {ybState?.status === 'ESCORTING' ? (
                    <span
                      className="absolute top-1/2 flex h-[48px] w-[48px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-gold-300/20 text-gold-100 ring-1 ring-gold-200/55"
                      style={{
                        left: `calc(48px + (100% - 96px) * ${escortProgress})`,
                      }}
                    >
                      <Truck size={24} aria-hidden="true" />
                    </span>
                  ) : null}
                </div>
                <div className="mt-5 flex items-center justify-between text-[12px] text-mist-300">
                  <span>仙城镖局</span>
                  <span>
                    {ybState?.status === 'ESCORTING'
                      ? `${activeQuality?.name ?? ybState.qualityId}镖车 · ${formatNumber(ybState.rewardCopper)} 铜钱`
                      : '选择品质后发车'}
                  </span>
                  <span>目的地</span>
                </div>
              </section>

              <div className="mt-3 grid grid-cols-[minmax(0,1fr)_220px] gap-3">
                <section>
                  <h3 className="mb-1 text-[14px] font-semibold text-gold-100">
                    发车品质
                  </h3>
                  <div className="grid grid-cols-3 gap-2">
                    {qualities.map((quality) => {
                      const canStart =
                        ybState?.status === 'IDLE' &&
                        ybState.escortsStartedToday < yabiao.dailyStartLimit &&
                        (snapshot?.player.level ?? 1) >= quality.requiredPlayerLevel;
                      return (
                        <button
                          key={quality.id}
                          type="button"
                          disabled={busy !== null || !canStart}
                          onClick={() => void startYabiao(quality.id)}
                          className={`min-h-[86px] rounded-[18px] px-3 py-2 text-left disabled:opacity-45 ${
                            canStart
                              ? 'bg-white/[0.05] hover:bg-white/[0.08]'
                              : 'bg-white/[0.025]'
                          } ${FOCUS_RING}`}
                        >
                          <span className="block text-[14px] font-semibold text-gold-100">
                            {quality.name}镖车
                          </span>
                          <span className="mt-1 block text-[12px] text-mist-300">
                            {formatNumber(quality.rewardCopper)} 铜钱 ·{' '}
                            {quality.durationSec}s
                          </span>
                          <span className="mt-1 block text-[12px] text-mist-400">
                            Lv.{quality.requiredPlayerLevel} · 点击发车
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="text-[12px] text-mist-300">
                  <StatLine
                    label="今日发车"
                    value={`${ybState?.escortsStartedToday ?? 0}/${yabiao.dailyStartLimit}`}
                  />
                  <StatLine
                    label="今日劫镖"
                    value={`${ybState?.raidsDoneToday ?? 0}/${yabiao.dailyRaidLimit}`}
                  />
                  <StatLine
                    label="今日被劫"
                    value={`${ybState?.raidsReceivedToday ?? 0}/${yabiao.dailyRaidsReceivedLimit}`}
                  />
                </section>
              </div>

              {yabiaoResult ? (
                <section className="mt-3">
                  <div className="flex items-center justify-between gap-3">
                    <div
                      className={`text-[14px] font-semibold ${
                        yabiaoResult.won ? 'text-jade-300' : 'text-cinnabar-400'
                      }`}
                    >
                      {yabiaoResult.text}
                    </div>
                    <SealButton
                      variant="ghost"
                      onClick={() => setYabiaoResult(null)}
                      className="px-3"
                    >
                      收起战报
                    </SealButton>
                  </div>
                  <BattleReportView
                    report={yabiaoResult.report}
                    defaultPlayerWon={yabiaoResult.won}
                  />
                </section>
              ) : null}

              <section className="mt-3">
                <h3 className="mb-1 flex items-center gap-1.5 text-[14px] font-semibold text-gold-100">
                  <MapPin size={16} aria-hidden="true" />
                  镖局护送中的镖车
                </h3>
                {otherEscorts.length === 0 ? (
                  <p className="text-[12px] text-mist-300">此刻没有其他玩家的镖车在途。</p>
                ) : (
                  <div className="grid grid-cols-3 gap-2">
                    {otherEscorts.slice(0, 3).map((item) => {
                      const left = item.endsAt - now;
                      const canRaid =
                        !item.protected &&
                        (ybState?.status ?? 'IDLE') === 'IDLE' &&
                        (ybState?.raidsDoneToday ?? 0) < yabiao.dailyRaidLimit &&
                        item.raidsReceivedToday < yabiao.dailyRaidsReceivedLimit;
                      return (
                        <div
                          key={item.playerId}
                          className="flex min-h-[92px] items-center gap-3 rounded-[18px] bg-white/[0.04] px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-[14px] font-semibold text-mist-100">
                                {item.name}
                              </span>
                              {item.protected ? (
                                <ShieldCheck
                                  size={14}
                                  className="text-jade-300"
                                  aria-label="护镖中"
                                />
                              ) : null}
                            </div>
                            <div className="truncate text-[12px] text-mist-300">
                              {item.qualityName} · 赏金 {formatNumber(item.rewardCopper)}
                            </div>
                            <div className="text-[12px] text-mist-400">
                              到达 {left > 0 ? formatDuration(left) : '即将到达'} · 战力{' '}
                              {formatNumber(item.combatPower)}
                            </div>
                          </div>
                          <SealButton
                            variant="secondary"
                            loading={busy === `raid:${item.playerId}`}
                            disabled={busy !== null || !canRaid}
                            onClick={() => void raidYabiao(item.playerId)}
                            className="min-w-[76px] shrink-0 px-2 text-cinnabar-400"
                          >
                            <Swords size={15} aria-hidden="true" />
                            劫镖
                          </SealButton>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )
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
                const data = await apiRequest('/p7/quiz/questions?count=10', {
                  auth: false,
                  schema: QuizQuestionsResponseSchema,
                });
                setQuizBankTotal(data.totalBank);
                setQuizList(data.questions);
                setQuizIdx(0);
                setQuizFeedback(null);
              });
            const submitAnswer = (aid: number) =>
              run(`quiz:${currentQuiz?.id}`, async () => {
                if (!currentQuiz) return;
                const response = await apiRequest('/p7/quiz/answer', {
                  method: 'POST',
                  body: { questionId: currentQuiz.id, aid },
                  schema: QuizAnswerResponseSchema,
                });
                setQuizFeedback({
                  correct: response.correct,
                  correctAid: response.correctAid,
                  rewardCopper: response.rewardCopper,
                  rewardSpirit: response.rewardSpirit,
                });
                applySnapshot(response.playerState);
                useUiStore.getState().pushToast({
                  tone: response.correct ? 'reward' : 'info',
                  title: response.correct ? '回答正确！' : '惜败，再接再厉',
                });
              });
            if (!currentQuiz) {
              return (
                <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                  <BookOpen size={30} className="text-gold-200" aria-hidden="true" />
                  <div className="font-display text-[20px] font-semibold text-gold-100">
                    本轮 10 题已作答完毕
                  </div>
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
                      <SealButton
                        variant="secondary"
                        loading={busy === 'quiz:reload'}
                        disabled={busy !== null}
                        onClick={() => void reloadQuiz()}
                        className="px-3"
                      >
                        换一组
                      </SealButton>
                      <SealButton
                        onClick={() => {
                          setQuizFeedback(null);
                          setQuizIdx((index) => index + 1);
                        }}
                      >
                        下一题
                      </SealButton>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })()
        ) : null}

        {tab === 'dongtian' ? (
          dongtianGrave === null ? (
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
            <div className="grid h-full min-h-0 grid-cols-2 gap-4 px-3 pb-3">
              <section className="thin-scroll min-h-0 overflow-y-auto pr-1">
                <h3 className="mb-1 flex items-center gap-2 font-display text-[18px] font-semibold text-gold-100">
                  <Sparkles size={18} aria-hidden="true" />
                  洞天福地 · {dongtianGrave.dongtians.length}
                </h3>
                {dongtianGrave.dongtians.map((item) => (
                  <div
                    key={item.id}
                    className="flex min-h-[64px] items-center gap-3 py-2 after:pointer-events-none"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-semibold text-mist-100">
                        {item.name}
                      </div>
                      <div className="text-[12px] text-mist-300">
                        {item.difficulty ?? '秘境'} · 推荐 Lv.{item.unlockLevel ?? 10}
                      </div>
                    </div>
                    <SealButton
                      variant="secondary"
                      loading={busy === `dt:${item.id}`}
                      disabled={busy !== null}
                      onClick={() =>
                        void run(`dt:${item.id}`, async () => {
                          const response = await apiRequest('/p7/dongtian-grave/explore', {
                            method: 'POST',
                            body: { kind: 'dongtian', id: item.id },
                            schema: ExploreResponseSchema,
                          });
                          applySnapshot(response.playerState);
                          useUiStore.getState().pushToast({
                            tone: 'reward',
                            title: `探索「${response.name}」成功`,
                            message: `铜钱 +${formatNumber(response.rewardCopper)} · 灵晶 +${formatNumber(response.rewardSpirit)}`,
                          });
                        })
                      }
                      className="min-w-[84px] px-3"
                    >
                      探索
                    </SealButton>
                  </div>
                ))}
              </section>
              <section className="thin-scroll min-h-0 overflow-y-auto pr-1">
                <h3 className="mb-1 flex items-center gap-2 font-display text-[18px] font-semibold text-gold-100">
                  <Trophy size={18} aria-hidden="true" />
                  皇陵探宝 · {dongtianGrave.graves.length}
                </h3>
                {dongtianGrave.graves.map((item) => (
                  <div key={item.id} className="flex min-h-[64px] items-center gap-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-semibold text-mist-100">
                        {item.name}
                      </div>
                      <div className="text-[12px] text-mist-300">
                        推荐 Lv.{item.minLevel ?? item.unlockLevel ?? 20}
                      </div>
                    </div>
                    <SealButton
                      variant="secondary"
                      loading={busy === `gr:${item.id}`}
                      disabled={busy !== null}
                      onClick={() =>
                        void run(`gr:${item.id}`, async () => {
                          const response = await apiRequest('/p7/dongtian-grave/explore', {
                            method: 'POST',
                            body: { kind: 'grave', id: item.id },
                            schema: ExploreResponseSchema,
                          });
                          applySnapshot(response.playerState);
                          useUiStore.getState().pushToast({
                            tone: 'reward',
                            title: `探宝「${response.name}」成功`,
                            message: `铜钱 +${formatNumber(response.rewardCopper)} · 灵晶 +${formatNumber(response.rewardSpirit)}`,
                          });
                        })
                      }
                      className="min-w-[84px] px-3"
                    >
                      探宝
                    </SealButton>
                  </div>
                ))}
              </section>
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
