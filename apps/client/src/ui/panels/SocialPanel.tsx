import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck, Compass, Gift, MapPin, MessageCircle, Send, ShieldCheck, Swords, Truck, Trophy } from 'lucide-react';
import { z } from 'zod';
import { PlayerStateResponseSchema } from '@js/shared';
import type { BattleReport, CatalogResponse, MazeMoveResponse, WelfareResponse, YabiaoRaidResponse, YabiaoViewResponse } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useSocialStore } from '../../stores/social-store';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
import { apiRequest } from '../../net/http';
import { formatNumber, formatRewards } from '../../lib/format';
import { P5Button, P5Card, P5Chip, P5Empty, P5Loading, P5Shell } from '../phase5/kit';
import type { P5Tab } from '../phase5/kit';
import { BattleReportView } from '../phase5/BattleReportView';

const TABS: readonly P5Tab[] = [
  { key: 'chat', label: '世界聊天' },
  { key: 'checkin', label: '每日签到' },
  { key: 'welfare', label: '福利成就' },
  { key: 'maze', label: '秘宝迷宫' },
  { key: 'yabiao', label: '押镖劫镖' },
  { key: 'quiz', label: '科举答题' },
  { key: 'dongtian', label: '洞天·皇陵' },
  { key: 'guildnation', label: '军团·国战·多人' },
];

const DongtianGraveResponseSchema = z.object({
  dongtians: z.array(z.object({ id: z.string(), name: z.string(), difficulty: z.string().optional(), unlockLevel: z.number().optional() })),
  graves: z.array(z.object({ id: z.string(), name: z.string(), minLevel: z.number().optional(), unlockLevel: z.number().optional() })),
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
    campaigns: z.array(z.object({ id: z.number().optional(), name: z.string().optional(), boss_name: z.string().optional(), desc: z.string().optional() })),
    techs: z.array(z.object({ id: z.number().optional(), name: z.string().optional(), desc: z.string().optional() })),
    shops: z.array(z.object({ id: z.number().optional(), name: z.string().optional(), contribution_cost: z.number().optional() })),
  }),
  nation: z.object({
    maps: z.array(z.object({ id: z.number().optional(), name: z.string().optional(), desc: z.string().optional() })),
    cities: z.array(z.object({ id: z.number().optional(), name: z.string().optional(), defence: z.number().optional() })),
    cards: z.array(z.object({ id: z.number().optional(), name: z.string().optional(), desc: z.string().optional() })),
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
  UNKNOWN: { label: '？', className: 'bg-ink-950/80 text-mist-300 border-white/10' },
  START: { label: '起', className: 'bg-gold-300/20 text-gold-100 border-gold-300/40' },
  EMPTY: { label: '·', className: 'bg-white/[0.04] text-mist-300 border-white/10' },
  TREASURE: { label: '宝', className: 'bg-amber-400/20 text-amber-100 border-amber-300/40' },
  BLESSING: { label: '福', className: 'bg-emerald-400/20 text-emerald-100 border-emerald-300/40' },
  GUARD: { label: '战', className: 'bg-rose-400/20 text-rose-100 border-rose-300/40' },
  CLEARED: { label: '空', className: 'bg-white/[0.02] text-mist-300/60 border-white/5' },
  EXIT: { label: '出', className: 'bg-sky-400/20 text-sky-100 border-sky-300/40' },
};

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}分${String(s).padStart(2, '0')}秒`;
}

export function SocialPanel() {
  const onClose = useUiStore.getState().closeModal;
  const [tab, setTab] = useState('chat');
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const checkin = usePlayerStore((state) => state.checkin);
  const pendingActions = usePlayerStore((state) => state.pendingActions);
  const snapshot = usePlayerStore((state) => state.snapshot);
  const [busy, setBusy] = useState<string | null>(null);
  const [welfare, setWelfare] = useState<WelfareResponse | null>(null);
  const [maze, setMaze] = useState<MazeMoveResponse['state'] | null>(null);
  const [mazeResult, setMazeResult] = useState<MazeMoveResponse | null>(null);
  const [yabiao, setYabiao] = useState<YabiaoViewResponse | null>(null);
  const [yabiaoResult, setYabiaoResult] = useState<{ report: BattleReport; won: boolean; text: string } | null>(null);
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [quizBankTotal, setQuizBankTotal] = useState<number>(500);
  const [quizList, setQuizList] = useState<QuizItem[] | null>(null);
  const [quizIdx, setQuizIdx] = useState<number>(0);
  const [quizFeedback, setQuizFeedback] = useState<{ correct: boolean; correctAid: number; rewardCopper: number; rewardSpirit: number } | null>(null);
  const [dongtianGrave, setDongtianGrave] = useState<z.infer<typeof DongtianGraveResponseSchema> | null>(null);
  const [guildNation, setGuildNation] = useState<z.infer<typeof GuildNationResponseSchema> | null>(null);
  const [pvpCoop, setPvpCoop] = useState<z.infer<typeof PvpCoopResponseSchema> | null>(null);
  const [p7LoadError, setP7LoadError] = useState<Record<string, boolean>>({});
  const [p7RetryTick, setP7RetryTick] = useState(0);

  // 聊天
  const messages = useSocialStore((state) => state.messages);
  const chatLoaded = useSocialStore((state) => state.loaded);
  const chatSending = useSocialStore((state) => state.sending);
  const fetchChat = useSocialStore((state) => state.fetchHistory);
  const sendChat = useSocialStore((state) => state.sendChat);
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (tab === 'chat' && !chatLoaded) void fetchChat();
    if (tab === 'welfare' && !welfare) void phase5Api.welfare().then(setWelfare).catch(() => undefined);
    if (tab === 'maze' && !maze) void phase5Api.maze().then((data) => setMaze(data.state)).catch(() => undefined);
    if (tab === 'yabiao') {
      void phase5Api.yabiao().then(setYabiao).catch(() => undefined);
      if (!catalog) void phase5Api.catalog().then(setCatalog).catch(() => undefined);
    }
    if (tab === 'quiz' && !quizList) {
      setP7LoadError((prev) => ({ ...prev, quiz: false }));
      void apiRequest('/p7/quiz/questions?count=10', { auth: false, schema: QuizQuestionsResponseSchema })
        .then((data) => {
          setQuizBankTotal(data.totalBank);
          setQuizList(data.questions);
          setQuizIdx(0);
          setQuizFeedback(null);
        })
        .catch(() => setP7LoadError((prev) => ({ ...prev, quiz: true })));
    }
    if (tab === 'dongtian' && !dongtianGrave) {
      setP7LoadError((prev) => ({ ...prev, dongtian: false }));
      void apiRequest('/p7/dongtian-grave', { auth: false, schema: DongtianGraveResponseSchema })
        .then(setDongtianGrave)
        .catch(() => setP7LoadError((prev) => ({ ...prev, dongtian: true })));
    }
    if (tab === 'guildnation') {
      setP7LoadError((prev) => ({ ...prev, guildnation: false }));
      if (!guildNation) {
        void apiRequest('/p7/guild-nation', { auth: false, schema: GuildNationResponseSchema })
          .then(setGuildNation)
          .catch(() => setP7LoadError((prev) => ({ ...prev, guildnation: true })));
      }
      if (!pvpCoop) {
        void apiRequest('/p7/pvp-coop', { auth: false, schema: PvpCoopResponseSchema })
          .then(setPvpCoop)
          .catch(() => setP7LoadError((prev) => ({ ...prev, guildnation: true })));
      }
    }
  }, [tab, p7RetryTick]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, tab]);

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

  const submitChat = () => {
    const content = text.trim();
    if (!content || chatSending) return;
    if (sendChat(content)) setText('');
  };

  const doCheckin = () =>
    run('checkin', async () => {
      const response = await checkin();
      if (response) {
        useUiStore.getState().pushToast({
          tone: 'reward',
          title: `签到成功 · 第 ${response.day} 天（连续 ${response.streak} 天）`,
          message: formatRewards(response.rewards),
        });
      }
    });

  const claimAchievement = (achievementId: string) =>
    run(`ach:${achievementId}`, async () => {
      const response = await phase5Api.claimAchievement(achievementId);
      applySnapshot(response.playerState);
      setWelfare((prev) =>
        prev
          ? {
              ...prev,
              claimedCount: prev.claimedCount + 1,
              achievements: prev.achievements.map((item) =>
                item.id === achievementId ? { ...item, claimed: true, claimable: false } : item,
              ),
            }
          : prev,
      );
      useUiStore.getState().pushToast({ tone: 'reward', title: '福利领取成功', message: formatRewards(response.rewards) });
    });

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
      setYabiao((prev) => (prev ? { ...prev, state: response.state } : prev));
      useUiStore.getState().pushToast({ tone: 'success', title: '镖车已出发，护送时间结束后可领取奖励' });
      void phase5Api.yabiao().then(setYabiao).catch(() => undefined);
    });

  const claimYabiao = () =>
    run('ybclaim', async () => {
      const response = await phase5Api.yabiaoClaim();
      applySnapshot(response.playerState);
      useUiStore.getState().pushToast({ tone: 'reward', title: '押镖完成', message: formatRewards(response.rewards) });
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
        const isHere = maze.x === x && maze.y === y;
        list.push({ x, y, revealed: isHere || Boolean(cell?.revealed), tile: isHere ? 'START' : cell?.tile ?? 'UNKNOWN' });
      }
    }
    return list;
  }, [maze]);

  const myId = snapshot?.player.id ?? '';
  const ybState = yabiao?.state;
  const qualities = catalog?.gameConfig.yabiao.qualities ?? [];
  const ybRemaining = ybState?.status === 'ESCORTING' && ybState.endsAt ? ybState.endsAt - now : 0;

  return (
    <P5Shell
      title="社交 · 日常"
      subtitle="世界聊天、签到福利、秘宝迷宫与押镖劫镖，每日 0 点重置"
      tabs={TABS}
      activeTab={tab}
      onTab={setTab}
      onClose={onClose}
    >
      {tab === 'chat' ? (
        <div className="flex h-[56vh] min-h-[340px] flex-col gap-2">
          <div ref={listRef} className="flex-1 space-y-1.5 overflow-y-auto rounded-2xl border border-white/10 bg-ink-950/60 p-3">
            {!chatLoaded ? (
              <P5Loading label="正在连接世界频道…" />
            ) : messages.length === 0 ? (
              <P5Empty>世界频道还很安静，来说第一句话吧。</P5Empty>
            ) : (
              messages.map((message) => {
                const mine = message.senderPlayerId === myId;
                return (
                  <div key={message.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[78%] rounded-2xl px-3 py-1.5 text-xs ${mine ? 'bg-gold-300/15 text-gold-50' : 'bg-white/[0.06] text-mist-100'}`}>
                      <div className="text-[10px] text-mist-300">
                        {message.senderName} · {new Date(message.createdAt).toLocaleTimeString()}
                      </div>
                      <div className="break-words leading-relaxed">{message.content}</div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
          <div className="flex items-center gap-2">
            <input
              value={text}
              maxLength={200}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') submitChat();
              }}
              placeholder="输入聊天内容（最多 200 字）…"
              className="min-w-0 flex-1 rounded-full border border-white/15 bg-ink-950/70 px-4 py-2 text-xs text-mist-100 outline-none placeholder:text-mist-300/60 focus:border-gold-300/60"
            />
            <P5Button tone="gold" busy={chatSending} disabled={chatSending || text.trim().length === 0} onClick={submitChat}>
              <Send size={13} aria-hidden="true" /> 发送
            </P5Button>
          </div>
        </div>
      ) : null}

      {tab === 'checkin' ? (
        <P5Card className="mx-auto max-w-lg space-y-4 text-center">
          <CalendarCheck size={30} className="mx-auto text-gold-200" aria-hidden="true" />
          <div className="font-display text-lg font-bold text-gold-100">每日签到</div>
          <p className="text-xs leading-relaxed text-mist-300">
            每天登录即可签到领取铜钱、元宝、灵晶等奖励，连续签到奖励逐日提升，断签后重新累计。
          </p>
          <P5Button
            tone="gold"
            busy={Boolean(pendingActions.checkin) || busy === 'checkin'}
            disabled={Boolean(pendingActions.checkin) || busy !== null}
            onClick={() => void doCheckin()}
          >
            <MessageCircle size={14} aria-hidden="true" /> 立即签到
          </P5Button>
        </P5Card>
      ) : null}

      {tab === 'welfare' ? (
        welfare === null ? (
          <P5Loading label="正在读取福利列表…" />
        ) : (
          <div className="space-y-3">
            <P5Card className="flex flex-wrap items-center gap-3 text-xs text-mist-200">
              <Gift size={16} className="text-gold-200" aria-hidden="true" />
              <span>{welfare.date} · 今日已领取 {welfare.claimedCount} 项成就奖励</span>
              <P5Chip tone="ok">达成即可领取，领取后立即计入账号</P5Chip>
            </P5Card>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {welfare.achievements.map((item) => (
                <div key={item.id} className={`rounded-2xl border p-3 ${item.claimed ? 'border-white/5 bg-ink-950/40 opacity-70' : 'border-white/10 bg-ink-900/60'}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-bold text-mist-100">{item.name}</div>
                      <div className="text-[11px] text-mist-300">{item.description}</div>
                    </div>
                    <Trophy size={15} className="shrink-0 text-gold-200" aria-hidden="true" />
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full ${item.claimable || item.claimed ? 'bg-emerald-300' : 'bg-gold-300/70'}`}
                      style={{ width: `${Math.min(100, (item.progress / Math.max(1, item.target)) * 100)}%` }}
                    />
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-mist-300">
                    <span>
                      进度 {item.progress} / {item.target}
                    </span>
                    <span className="text-gold-200/90">{formatRewards(item.rewards)}</span>
                  </div>
                  <div className="mt-2">
                    {item.claimed ? (
                      <P5Chip tone="muted">已领取</P5Chip>
                    ) : (
                      <P5Button
                        tone="gold"
                        busy={busy === `ach:${item.id}`}
                        disabled={busy !== null || !item.claimable}
                        onClick={() => void claimAchievement(item.id)}
                      >
                        {item.claimable ? '领取奖励' : '尚未达成'}
                      </P5Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )
      ) : null}

      {tab === 'maze' ? (
        maze === null ? (
          <P5Loading label="正在绘制迷宫地图…" />
        ) : (
          <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_300px]">
            <P5Card>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-mist-200">
                <Compass size={15} className="text-gold-200" aria-hidden="true" />
                <P5Chip>剩余步数 {maze.stepsLeft}</P5Chip>
                <P5Chip tone={maze.status === 'CLEARED' ? 'ok' : maze.status === 'EXHAUSTED' ? 'warn' : 'normal'}>状态 {maze.status}</P5Chip>
                <span className="text-[11px] text-mist-300">当前位置（{maze.x}, {maze.y}）· 每日 0 点重置</span>
              </div>
              <div
                className="mx-auto grid max-w-md gap-1"
                style={{ gridTemplateColumns: `repeat(${maze.width}, minmax(0, 1fr))` }}
              >
                {mazeCells.map((cell) => {
                  const here = maze.x === cell.x && maze.y === cell.y;
                  const adjacent = Math.abs(maze.x - cell.x) + Math.abs(maze.y - cell.y) === 1;
                  const meta = here
                    ? { label: '我', className: 'bg-gold-300/30 text-gold-50 border-gold-200/70 ring-2 ring-gold-200/50' }
                    : (TILE_META[cell.tile] ?? TILE_META.UNKNOWN ?? { label: '?', className: 'border-white/10 bg-ink-950/60 text-mist-300' });
                  const canMove = adjacent && maze.stepsLeft > 0 && maze.status === 'ACTIVE';
                  return (
                    <button
                      key={`${cell.x},${cell.y}`}
                      type="button"
                      disabled={!canMove || busy !== null}
                      onClick={() => void moveMaze(cell.x, cell.y)}
                      className={`flex aspect-square items-center justify-center rounded-xl border text-xs font-bold transition ${meta.className} ${
                        canMove ? 'cursor-pointer hover:brightness-125' : 'cursor-default'
                      } ${cell.revealed ? '' : 'opacity-60'}`}
                      title={`(${cell.x}, ${cell.y})`}
                    >
                      {meta.label}
                    </button>
                  );
                })}
              </div>
              <div className="mt-2 text-center text-[11px] text-mist-300">点击与当前位置相邻的格子移动：宝箱得奖励、祝福回血、守卫需战斗、出口通关。</div>
            </P5Card>
            <div className="space-y-2">
              <P5Card>
                <div className="mb-1.5 text-xs font-semibold text-gold-200">最近探索结果</div>
                {mazeResult ? (
                  <div className="space-y-1.5 text-xs text-mist-200">
                    <div>
                      <P5Chip tone="ok">{mazeResult.resultTile}</P5Chip>
                    </div>
                    {mazeResult.rewards.length > 0 ? <div className="text-gold-200/90">奖励：{formatRewards(mazeResult.rewards)}</div> : null}
                    {mazeResult.battleWon !== null ? (
                      <div className={mazeResult.battleWon ? 'text-emerald-200' : 'text-rose-200'}>
                        守卫战{mazeResult.battleWon ? '胜利' : '失败'}，已自动结算。
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="text-[11px] text-mist-300">尚未移动。</div>
                )}
              </P5Card>
              {mazeResult?.battleReport ? (
                <div className="max-h-[46vh] overflow-y-auto">
                  <BattleReportView report={mazeResult.battleReport} defaultPlayerWon={mazeResult.battleWon === true} />
                </div>
              ) : null}
            </div>
          </div>
        )
      ) : null}

      {tab === 'yabiao' ? (
        yabiao === null ? (
          <P5Loading label="正在整理镖局情报…" />
        ) : (
          <div className="space-y-3">
            <P5Card className="flex flex-wrap items-center gap-3">
              <Truck size={18} className="text-gold-200" aria-hidden="true" />
              {ybState?.status === 'ESCORTING' ? (
                <>
                  <P5Chip tone="warn">押镖进行中</P5Chip>
                  <span className="text-xs text-mist-200">
                    镖车品质 {ybState.qualityId} · 奖励 {formatNumber(ybState.rewardCopper)} 铜钱 · 剩余{' '}
                    {ybRemaining > 0 ? formatDuration(ybRemaining) : '已到达，可领取'}
                  </span>
                  <div className="ml-auto">
                    <P5Button tone="gold" busy={busy === 'ybclaim'} disabled={busy !== null || ybRemaining > 0} onClick={() => void claimYabiao()}>
                      领取押镖奖励
                    </P5Button>
                  </div>
                </>
              ) : (
                <span className="text-xs text-mist-200">当前没有进行中的镖车，选择镖车品质发车。</span>
              )}
            </P5Card>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {qualities.map((quality) => {
                const canStart =
                  ybState?.status === 'IDLE' &&
                  ybState.escortsStartedToday < yabiao.dailyStartLimit &&
                  (snapshot?.player.level ?? 1) >= quality.requiredPlayerLevel;
                return (
                  <div key={quality.id} className="rounded-2xl border border-white/10 bg-ink-900/60 p-3">
                    <div className="flex items-center justify-between">
                      <div className="text-sm font-bold text-gold-100">{quality.name}镖车</div>
                      <P5Chip tone="muted">{quality.durationSec}s</P5Chip>
                    </div>
                    <div className="mt-1 text-[11px] text-mist-300">
                      奖励 {formatNumber(quality.rewardCopper)} 铜钱 · 需主公 Lv.{quality.requiredPlayerLevel}
                    </div>
                    <div className="mt-2">
                      <P5Button
                        tone="gold"
                        busy={busy === `yb:${quality.id}`}
                        disabled={busy !== null || !canStart}
                        onClick={() => void startYabiao(quality.id)}
                      >
                        发车押镖
                      </P5Button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="text-[11px] text-mist-300">
              今日发车 {ybState?.escortsStartedToday ?? 0}/{yabiao.dailyStartLimit} · 今日劫镖 {ybState?.raidsDoneToday ?? 0}/{yabiao.dailyRaidLimit} · 被劫 {ybState?.raidsReceivedToday ?? 0}/{yabiao.dailyRaidsReceivedLimit}
            </div>

            {yabiaoResult ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className={`text-sm font-bold ${yabiaoResult.won ? 'text-emerald-200' : 'text-rose-200'}`}>{yabiaoResult.text}</div>
                  <P5Button tone="ghost" onClick={() => setYabiaoResult(null)}>
                    收起战报
                  </P5Button>
                </div>
                <BattleReportView report={yabiaoResult.report} defaultPlayerWon={yabiaoResult.won} />
              </div>
            ) : null}

            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-gold-200">
                <MapPin size={13} aria-hidden="true" /> 镖局护送中的镖车（可劫镖）
              </div>
              {yabiao.queue.filter((item) => item.playerId !== myId).length === 0 ? (
                <P5Empty>此刻没有其他玩家的镖车在途。</P5Empty>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {yabiao.queue
                    .filter((item) => item.playerId !== myId)
                    .map((item) => {
                      const left = item.endsAt - now;
                      const canRaid =
                        !item.protected &&
                        (ybState?.status ?? 'IDLE') === 'IDLE' &&
                        (ybState?.raidsDoneToday ?? 0) < yabiao.dailyRaidLimit &&
                        item.raidsReceivedToday < yabiao.dailyRaidsReceivedLimit;
                      return (
                        <div key={item.playerId} className="rounded-2xl border border-white/10 bg-ink-900/60 p-3">
                          <div className="flex items-center justify-between">
                            <div className="text-sm font-bold text-mist-100">{item.name}</div>
                            <P5Chip tone={item.protected ? 'ok' : 'warn'}>
                              {item.protected ? (
                                <>
                                  <ShieldCheck size={11} aria-hidden="true" /> 护镖中
                                </>
                              ) : (
                                '可劫镖'
                              )}
                            </P5Chip>
                          </div>
                          <div className="mt-1 text-[11px] text-mist-300">
                            {item.qualityName} · 赏金 {formatNumber(item.rewardCopper)} · 到达剩余 {left > 0 ? formatDuration(left) : '即将到达'}
                          </div>
                          <div className="mt-1 text-[11px] text-mist-300">战力 {formatNumber(item.combatPower)} · 已被劫 {item.raidsReceivedToday} 次</div>
                          <div className="mt-2">
                            <P5Button
                              tone="danger"
                              busy={busy === `raid:${item.playerId}`}
                              disabled={busy !== null || !canRaid}
                              onClick={() => void raidYabiao(item.playerId)}
                            >
                              <Swords size={13} aria-hidden="true" /> 劫镖
                            </P5Button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        )
      ) : null}

      {tab === 'quiz' ? (
        quizList === null ? (
          p7LoadError.quiz ? (
            <P5Card className="space-y-2 text-center">
              <div className="text-xs text-rose-300">科举题库加载失败，请检查服务连接后重试。</div>
              <P5Button tone="gold" onClick={() => setP7RetryTick((n) => n + 1)}>重新加载</P5Button>
            </P5Card>
          ) : (
            <P5Loading label="正在抽取原版科举题库…" />
          )
        ) : (
          (() => {
            const current = quizList[quizIdx];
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
              run(`quiz:${current?.id}`, async () => {
                if (!current) return;
                const res = await apiRequest('/p7/quiz/answer', {
                  method: 'POST',
                  body: { questionId: current.id, aid },
                  schema: QuizAnswerResponseSchema,
                });
                setQuizFeedback({
                  correct: res.correct,
                  correctAid: res.correctAid,
                  rewardCopper: res.rewardCopper,
                  rewardSpirit: res.rewardSpirit,
                });
                applySnapshot(res.playerState);
                useUiStore.getState().pushToast({
                  tone: res.correct ? 'reward' : 'info',
                  title: res.correct ? '回答正确！' : '惜败，再接再厉',
                  message: res.correct
                    ? `获得 铜钱 +${formatNumber(res.rewardCopper)} · 灵晶 +${formatNumber(res.rewardSpirit)}`
                    : undefined,
                });
              });
            if (!current) {
              return (
                <P5Card className="space-y-3 text-center">
                  <div className="text-sm font-bold text-gold-100">本轮 10 题已作答完毕</div>
                  <P5Button tone="gold" busy={busy === 'quiz:reload'} disabled={busy !== null} onClick={() => void reloadQuiz()}>
                    再抽一轮（原版 {quizBankTotal} 题库）
                  </P5Button>
                </P5Card>
              );
            }
            return (
              <P5Card className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-gold-100">
                    原版科举答题 · 第 {quizIdx + 1} / {quizList.length} 题
                  </div>
                  <P5Chip>
                    题库 {quizBankTotal} 题 · 难度 {current.difficulty} · 答对奖 铜钱 {formatNumber(current.rewardCopper)} / 灵晶 {current.rewardSpirit}
                  </P5Chip>
                </div>
                <div className="rounded-2xl border border-white/10 bg-ink-950/70 p-4 text-sm leading-relaxed text-mist-100">
                  {current.question}
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {current.options.map((opt) => {
                    const isCorrectOpt = quizFeedback && opt.aid === quizFeedback.correctAid;
                    return (
                      <button
                        key={opt.aid}
                        type="button"
                        disabled={busy !== null || quizFeedback !== null}
                        onClick={() => void submitAnswer(opt.aid)}
                        className={`rounded-2xl border p-3 text-left text-xs transition ${
                          isCorrectOpt
                            ? 'border-emerald-300/70 bg-emerald-500/20 text-emerald-100'
                            : 'border-white/10 bg-ink-900/60 text-mist-200 hover:border-gold-300/50 hover:bg-gold-300/10'
                        }`}
                      >
                        <span className="mr-2 font-bold text-gold-200">{String.fromCharCode(64 + opt.aid)}.</span>
                        {opt.text}
                      </button>
                    );
                  })}
                </div>
                {quizFeedback ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-ink-900/70 p-3">
                    <div className={`text-xs font-semibold ${quizFeedback.correct ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {quizFeedback.correct
                        ? `回答正确！获得 铜钱 +${formatNumber(quizFeedback.rewardCopper)}、灵晶 +${formatNumber(quizFeedback.rewardSpirit)}`
                        : `正确答案：${String.fromCharCode(64 + quizFeedback.correctAid)}`}
                    </div>
                    <div className="flex items-center gap-2">
                      <P5Button
                        tone="gold"
                        onClick={() => {
                          setQuizFeedback(null);
                          setQuizIdx((i) => i + 1);
                        }}
                      >
                        下一题
                      </P5Button>
                      <P5Button tone="ghost" busy={busy === 'quiz:reload'} disabled={busy !== null} onClick={() => void reloadQuiz()}>
                        换一组
                      </P5Button>
                    </div>
                  </div>
                ) : null}
              </P5Card>
            );
          })()
        )
      ) : null}

      {tab === 'dongtian' ? (
        dongtianGrave === null ? (
          p7LoadError.dongtian ? (
            <P5Card className="space-y-2 text-center">
              <div className="text-xs text-rose-300">洞天与皇陵配置加载失败，请重试。</div>
              <P5Button tone="gold" onClick={() => setP7RetryTick((n) => n + 1)}>重新加载</P5Button>
            </P5Card>
          ) : (
            <P5Loading label="正在加载洞天福地与皇陵探宝…" />
          )
        ) : (
          <div className="space-y-4">
            <P5Card className="space-y-2.5">
              <div className="text-sm font-bold text-gold-100">洞天福地（原版 {dongtianGrave.dongtians.length} 境）</div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {dongtianGrave.dongtians.map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-ink-900/60 p-2.5 text-xs">
                    <div>
                      <div className="font-bold text-mist-100">{d.name}</div>
                      <div className="text-mist-300">{d.difficulty ?? '秘境'} · 推荐 Lv.{d.unlockLevel ?? 10}</div>
                    </div>
                    <P5Button
                      tone="gold"
                      busy={busy === `dt:${d.id}`}
                      disabled={busy !== null}
                      onClick={() =>
                        void run(`dt:${d.id}`, async () => {
                          const res = await apiRequest('/p7/dongtian-grave/explore', {
                            method: 'POST',
                            body: { kind: 'dongtian', id: d.id },
                            schema: ExploreResponseSchema,
                          });
                          applySnapshot(res.playerState);
                          useUiStore.getState().pushToast({
                            tone: 'reward',
                            title: `探索「${res.name}」成功`,
                            message: `铜钱 +${formatNumber(res.rewardCopper)} · 灵晶 +${formatNumber(res.rewardSpirit)}`,
                          });
                        })
                      }
                    >
                      探索
                    </P5Button>
                  </div>
                ))}
              </div>
            </P5Card>
            <P5Card className="space-y-2.5">
              <div className="text-sm font-bold text-gold-100">皇陵探宝（原版 {dongtianGrave.graves.length} 冢）</div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {dongtianGrave.graves.map((g) => (
                  <div key={g.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-ink-900/60 p-2.5 text-xs">
                    <div>
                      <div className="font-bold text-mist-100">{g.name}</div>
                      <div className="text-mist-300">推荐 Lv.{g.minLevel ?? g.unlockLevel ?? 20}</div>
                    </div>
                    <P5Button
                      tone="gold"
                      busy={busy === `gr:${g.id}`}
                      disabled={busy !== null}
                      onClick={() =>
                        void run(`gr:${g.id}`, async () => {
                          const res = await apiRequest('/p7/dongtian-grave/explore', {
                            method: 'POST',
                            body: { kind: 'grave', id: g.id },
                            schema: ExploreResponseSchema,
                          });
                          applySnapshot(res.playerState);
                          useUiStore.getState().pushToast({
                            tone: 'reward',
                            title: `探宝「${res.name}」成功`,
                            message: `铜钱 +${formatNumber(res.rewardCopper)} · 灵晶 +${formatNumber(res.rewardSpirit)}`,
                          });
                        })
                      }
                    >
                      探宝
                    </P5Button>
                  </div>
                ))}
              </div>
            </P5Card>
          </div>
        )
      ) : null}

      {tab === 'guildnation' ? (
        guildNation === null || pvpCoop === null ? (
          p7LoadError.guildnation ? (
            <P5Card className="space-y-2 text-center">
              <div className="text-xs text-rose-300">军团与国战配置加载失败，请重试。</div>
              <P5Button tone="gold" onClick={() => setP7RetryTick((n) => n + 1)}>重新加载</P5Button>
            </P5Card>
          ) : (
            <P5Loading label="正在加载军团、官渡之战与多人竞技原版配置…" />
          )
        ) : (
          <div className="space-y-4">
            <P5Card className="space-y-2">
              <div className="text-sm font-bold text-gold-100">
                同盟军团（{guildNation.guild.campaigns.length} 军演 · {guildNation.guild.techs.length} 科技 · {guildNation.guild.shops.length} 商店）
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {guildNation.guild.campaigns.map((c, idx) => (
                  <div key={c.id ?? idx} className="rounded-xl border border-white/10 bg-ink-900/60 p-3 text-xs">
                    <div className="font-bold text-gold-200">{c.name} · 主将 {c.boss_name}</div>
                    <div className="mt-1 text-mist-300">{c.desc}</div>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {guildNation.guild.techs.map((t, idx) => (
                  <P5Chip key={t.id ?? idx}>{t.name}</P5Chip>
                ))}
                {guildNation.guild.shops.map((s, idx) => (
                  <P5Chip key={`shop-${s.id ?? idx}`} tone="ok">{s.name}</P5Chip>
                ))}
              </div>
            </P5Card>
            <P5Card className="space-y-2">
              <div className="text-sm font-bold text-gold-100">
                国家战：{guildNation.nation.maps[0]?.name ?? '官渡之战'}（{guildNation.nation.cities.length} 城 · {guildNation.nation.cards.length} 战卡）
              </div>
              <div className="flex flex-wrap gap-1.5">
                {guildNation.nation.cities.slice(0, 18).map((city, idx) => (
                  <P5Chip key={city.id ?? idx}>{city.name}</P5Chip>
                ))}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {guildNation.nation.cards.slice(0, 6).map((card, idx) => (
                  <div key={card.id ?? idx} className="rounded-xl border border-white/10 bg-ink-900/60 p-2.5 text-xs">
                    <div className="font-bold text-mist-100">{card.name}</div>
                    <div className="text-mist-300">{card.desc}</div>
                  </div>
                ))}
              </div>
            </P5Card>
            <P5Card className="space-y-2">
              <div className="text-sm font-bold text-gold-100">多人竞技与合作玩法（全量原版表已接入）</div>
              <div className="flex flex-wrap gap-2">
                <P5Chip tone="ok">天梯：{pvpCoop.ladder.rankTiers.length} 段位 / {pvpCoop.ladder.rankingBonuses.length} 排名奖</P5Chip>
                <P5Chip tone="ok">乱斗：{pvpCoop.brawl.heartenings.length} 级鼓舞 / {pvpCoop.brawl.rankBonuses.length} 排名奖</P5Chip>
                <P5Chip tone="ok">团战战场：{pvpCoop.teamfight.cities.length} 城点 / {pvpCoop.teamfight.buffers.length} BUFF</P5Chip>
                <P5Chip tone="ok">突袭据点：{pvpCoop.assault.levels.length} 级 / {pvpCoop.assault.monsters.length} 敌兵</P5Chip>
                <P5Chip tone="ok">营救行动：{pvpCoop.rescue.quests.length} 关 / {pvpCoop.rescue.npcs.length} NPC</P5Chip>
              </div>
            </P5Card>
          </div>
        )
      ) : null}
    </P5Shell>
  );
}
