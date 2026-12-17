import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck, Compass, Gift, MapPin, MessageCircle, Send, ShieldCheck, Swords, Truck, Trophy } from 'lucide-react';
import type { BattleReport, CatalogResponse, MazeMoveResponse, WelfareResponse, YabiaoRaidResponse, YabiaoViewResponse } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useSocialStore } from '../../stores/social-store';
import { useUiStore } from '../../stores/ui-store';
import { phase5Api } from '../../net/phase5-api';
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
];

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
  }, [tab]);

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
    </P5Shell>
  );
}
