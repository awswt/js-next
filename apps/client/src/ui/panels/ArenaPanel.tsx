import { useEffect, useState } from 'react';
import { Award, Crosshair, Gift, List, RefreshCw, Shield, Swords } from 'lucide-react';
import type {
  ArenaChallengeResponse,
  ArenaEntryState,
  ArenaHistoryResponse,
  ArenaRankingResponse,
} from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { useMailStore } from '../../stores/mail-store';
import { useSpectateStore } from '../../stores/spectate-store';
import { buildArenaSpectateSession } from '../../scenes/battle/spectate';
import { phase5Api } from '../../net/phase5-api';
import { questsApi } from '../../net/quests-mail-api';
import { formatDateTime, formatNumber, formatRewards } from '../../lib/format';
import { FloatingDrawer, SealButton, StageShell, type StageTab } from '../kit';
import { HeroAvatar } from '../phase5/kit';
import { BattleReportView } from '../phase5/BattleReportView';
import { FOCUS_RING } from '../lib/styles';
import { Wp13ArenaSection } from './wp13/Wp13ArenaSection';

const TABS: readonly StageTab[] = [
  { key: 'rank', label: '演武台' },
  { key: 'chests', label: '月度宝箱' },
  { key: 'defense', label: '防守阵容' },
  { key: 'history', label: '征战记录' },
];

export function ArenaPanel() {
  const closeModal = useUiStore((state) => state.closeModal);
  const openModal = useUiStore((state) => state.openModal);
  const snapshot = usePlayerStore((state) => state.snapshot);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const heroes = snapshot?.heroes ?? [];
  const [tab, setTab] = useState('rank');
  const [ranking, setRanking] = useState<ArenaRankingResponse | null>(null);
  const [rankingStatus, setRankingStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('loading');
  const [history, setHistory] = useState<ArenaHistoryResponse | null>(null);
  const [challenge, setChallenge] = useState<ArenaChallengeResponse | null>(null);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [defenseDraft, setDefenseDraft] = useState<Record<number, string>>({});
  const [equippedTitleName, setEquippedTitleName] = useState<string | null>(null);

  useEffect(() => {
    if (!snapshot) return;
    const draft: Record<number, string> = {};
    for (const slot of snapshot.formation) draft[slot.slot] = slot.heroId;
    setDefenseDraft(draft);
  }, [snapshot]);

  const loadRanking = () => {
    setRankingStatus('loading');
    void phase5Api
      .arenaRanking()
      .then((data) => {
        setRanking(data);
        setRankingStatus('ready');
      })
      .catch(() => {
        setRankingStatus('error');
      });
  };
  const loadHistory = () =>
    void phase5Api.arenaHistory().then(setHistory).catch(() => undefined);

  useEffect(loadRanking, []);
  useEffect(() => {
    let cancelled = false;
    void questsApi
      .titles()
      .then((result) => {
        if (!cancelled) setEquippedTitleName(result.equippedTitleName);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (tab === 'history') loadHistory();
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

  const fight = (target: ArenaEntryState) =>
    run(`fight:${target.id}`, async () => {
      const response = await phase5Api.challengeArena(target.kind, target.id);
      applySnapshot(response.playerState);
      setChallenge(response);
      setLeaderboardOpen(false);
      loadRanking();
      useUiStore.getState().pushToast({
        tone: response.won ? 'reward' : 'info',
        title: response.won ? `击败 ${response.opponent.name}` : `不敌 ${response.opponent.name}`,
        message: `排名 ${response.rankBefore} → ${response.rankAfter} · 获得 ${formatRewards(response.rewards)}`,
      });
    });

  const saveDefense = () =>
    run('defense', async () => {
      const formation = Object.entries(defenseDraft)
        .filter(([, heroId]) => Boolean(heroId))
        .map(([slot, heroId]) => ({ slot: Number(slot), heroId }));
      const response = await phase5Api.setArenaDefense(formation);
      applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: '防守阵容已保存',
        message: `战力 ${formatNumber(response.myEntry.combatPower)}`,
      });
    });

  const claim = () =>
    run('claim', async () => {
      const response = await phase5Api.claimArenaReward();
      applySnapshot(response.playerState);
      void useMailStore.getState().syncUnread();
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `第 ${response.rank} 名段位奖励`,
        message: formatRewards(response.rewards),
      });
      loadRanking();
    });

  const toggleDefenseHero = (heroId: string) => {
    setDefenseDraft((previous) => {
      const existing = Object.entries(previous).find(([, id]) => id === heroId);
      if (existing) {
        const next = { ...previous };
        delete next[Number(existing[0])];
        return next;
      }
      for (let slot = 0; slot < 9; slot += 1) {
        if (!previous[slot]) return { ...previous, [slot]: heroId };
      }
      return previous;
    });
  };

  const targetCards = (ranking?.targets ?? []).slice(0, 3);

  return (
    <div className="h-full w-full bg-[radial-gradient(ellipse_at_50%_8%,rgba(242,213,143,0.12),rgba(9,17,32,0.88)_48%,rgba(5,11,24,0.96))] backdrop-blur-md">
      <StageShell
        title="神将榜"
        tabs={TABS}
        activeTab={tab}
        onTabChange={(nextTab) => {
          setChallenge(null);
          setLeaderboardOpen(false);
          setTab(nextTab);
        }}
        onClose={() => closeModal()}
        resources={
          ranking ? (
            <span className="flex items-center gap-2 text-[12px] tabular-nums text-gold-100">
              <span>我的排名 · 第 {ranking.myRank} 名</span>
              {equippedTitleName ? (
                <span
                  data-testid="arena-equipped-title"
                  className="rounded-full border border-gold-300/35 bg-gold-300/12 px-2 py-0.5 text-[12px] font-semibold text-gold-100"
                >
                  {equippedTitleName}
                </span>
              ) : null}
            </span>
          ) : null
        }
        contentClassName="flex flex-col"
        actions={
          tab === 'rank' ? (
            <div className="flex items-center gap-1.5">
              <SealButton
                variant="secondary"
                onClick={() => setLeaderboardOpen(true)}
                className="min-w-[82px] px-3 text-[12px]"
              >
                <List size={15} aria-hidden="true" />
                榜单
              </SealButton>
              <SealButton
                variant="secondary"
                data-testid="open-wp13-arena"
                onClick={() => {
                  setChallenge(null);
                  setLeaderboardOpen(false);
                  setTab('chests');
                }}
                className="min-w-[82px] px-3 text-[12px]"
              >
                <Gift size={15} aria-hidden="true" />
                宝箱
              </SealButton>
            </div>
          ) : null
        }
      >
        <div className="min-h-0 flex-1 overflow-hidden">
        {tab === 'rank' ? (
          ranking === null ? (
            rankingStatus === 'error' ? (
              <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                <p className="text-[14px] text-cinnabar-400">演武榜拉取失败，请检查灵脉连接后重试</p>
                <SealButton variant="secondary" onClick={loadRanking} className="px-4">
                  <RefreshCw size={15} aria-hidden="true" />
                  重试
                </SealButton>
              </div>
            ) : (
              <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
                正在拉取演武榜…
              </div>
            )
          ) : (
            <div className="flex h-full min-h-0 flex-col gap-2 px-3 pb-3">
              <div className="flex min-h-[52px] shrink-0 items-center gap-3">
                <Award size={20} className="shrink-0 text-gold-200" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-gold-100">
                    当前段位 · 第 {ranking.currentTier.fromRank}–{ranking.currentTier.toRank} 名
                  </div>
                  <div className="truncate text-[12px] text-mist-300">
                    奖励：{formatRewards(ranking.currentTier.rewards)}
                  </div>
                </div>
                <SealButton
                  loading={busy === 'claim'}
                  disabled={busy !== null || ranking.claimedToday}
                  onClick={() => void claim()}
                  className="min-w-[112px] shrink-0 px-3"
                >
                  {ranking.claimedToday ? '今日已领' : '领取奖励'}
                </SealButton>
              </div>

              {challenge ? (
                <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div
                      className={`text-[16px] font-semibold ${
                        challenge.won ? 'text-jade-300' : 'text-cinnabar-400'
                      }`}
                    >
                      {challenge.won ? '胜利' : '惜败'} · {challenge.opponent.name} · 排名{' '}
                      {challenge.rankBefore} → {challenge.rankAfter}
                    </div>
                    <div className="flex items-center gap-2">
                      <SealButton
                        variant="secondary"
                        onClick={() =>
                          useSpectateStore
                            .getState()
                            .open(buildArenaSpectateSession(challenge, heroes))
                        }
                        className="px-3"
                      >
                        <span data-testid="arena-replay-3d-btn">3D 回放</span>
                      </SealButton>
                      <SealButton
                        variant="ghost"
                        onClick={() => setChallenge(null)}
                        className="px-3"
                      >
                        返回对手
                      </SealButton>
                    </div>
                  </div>
                  <BattleReportView
                    report={challenge.battleReport}
                    defaultPlayerWon={challenge.won}
                  />
                </div>
              ) : (
                <div className="grid min-h-0 flex-1 grid-cols-3 gap-3">
                  {targetCards.map((target, index) => (
                    <article
                      key={`${target.kind}:${target.id}`}
                      className="relative flex min-h-0 flex-col overflow-hidden rounded-[24px] bg-[radial-gradient(circle_at_50%_10%,rgba(242,213,143,0.2),rgba(15,25,43,0.5)_50%,rgba(5,11,24,0.82)_100%)]"
                    >
                      <div className="relative flex min-h-0 flex-1 items-end justify-center overflow-hidden">
                        <div
                          aria-hidden="true"
                          className="absolute bottom-0 h-[72%] w-[72%] rounded-t-full bg-[radial-gradient(circle_at_50%_30%,rgba(242,213,143,0.32),rgba(7,15,30,0.25)_62%,transparent_70%)]"
                        />
                        <div
                          className="relative mb-3 flex h-[112px] w-[112px] items-center justify-center rounded-full border border-gold-200/45 bg-[radial-gradient(circle_at_34%_28%,rgba(242,213,143,0.46),rgba(10,18,36,0.9))] font-display text-[48px] font-semibold text-gold-100 shadow-[0_0_30px_rgba(242,213,143,0.18)]"
                        >
                          {target.name.slice(0, 1)}
                        </div>
                        <span className="absolute left-3 top-3 rounded-full bg-gold-300/18 px-2.5 py-1 text-[12px] font-semibold text-gold-100">
                          #{target.rank}
                        </span>
                        <span className="absolute right-3 top-3 text-[12px] text-mist-300">
                          {target.kind === 'NPC' ? '演武傀儡' : '真实玩家'}
                        </span>
                      </div>
                      <div className="shrink-0 px-3 pb-3 text-center">
                        <div className="truncate font-display text-[18px] font-semibold text-mist-100">
                          {target.name}
                        </div>
                        <div className="text-[12px] tabular-nums text-mist-300">
                          Lv.{target.level} · 战力 {formatNumber(target.combatPower)}
                        </div>
                        <SealButton
                          variant="secondary"
                          loading={busy === `fight:${target.id}`}
                          disabled={busy !== null}
                          onClick={() => void fight(target)}
                          className="mt-2 w-full"
                        >
                          <Swords size={16} aria-hidden="true" />
                          挑战
                        </SealButton>
                      </div>
                    </article>
                  ))}
                  {targetCards.length === 0 ? (
                    <div className="col-span-3 flex items-center justify-center text-[14px] text-mist-300">
                      暂无可挑战的对手
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          )
        ) : null}

        {tab === 'chests' ? (
          <div className="h-full min-h-0 overflow-hidden" data-testid="arena-chests-tab">
            <Wp13ArenaSection embedded />
          </div>
        ) : null}

        {tab === 'defense' ? (
          <div className="flex h-full min-h-0 flex-col px-3 pb-3">
            <div className="flex min-h-[48px] shrink-0 items-center gap-2 text-[14px] font-semibold text-gold-100">
              <Shield size={17} aria-hidden="true" />
              布置防守阵容 · 已选 {Object.keys(defenseDraft).length}/9
            </div>
            <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
              <div className="grid grid-cols-4 gap-x-2 gap-y-3 sm:grid-cols-6 lg:grid-cols-8">
                {heroes.map((hero) => {
                  const slotEntry = Object.entries(defenseDraft).find(([, id]) => id === hero.id);
                  return (
                    <button
                      key={hero.id}
                      type="button"
                      onClick={() => toggleDefenseHero(hero.id)}
                      aria-pressed={Boolean(slotEntry)}
                      className={`relative flex min-h-[88px] flex-col items-center gap-1 rounded-xl px-1 py-1 text-center ${
                        slotEntry ? 'bg-gold-300/16' : 'hover:bg-white/[0.05]'
                      } ${FOCUS_RING}`}
                    >
                      <HeroAvatar templateId={hero.templateId} star={hero.star} size="sm" />
                      <span className="w-full truncate text-[12px] font-semibold text-mist-100">
                        {hero.name}
                      </span>
                      <span className="text-[12px] text-mist-400">
                        {slotEntry ? `槽 ${Number(slotEntry[0]) + 1}` : `Lv.${hero.level}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex shrink-0 items-center justify-between gap-3 pt-2">
              <span className="text-[12px] text-mist-300">
                其他玩家挑战时会以此阵容应战并生成权威战报。
              </span>
              <SealButton
                loading={busy === 'defense'}
                disabled={busy !== null || Object.keys(defenseDraft).length === 0}
                onClick={() => void saveDefense()}
                className="min-w-[132px] shrink-0"
              >
                保存防守阵容
              </SealButton>
            </div>
          </div>
        ) : null}

        {tab === 'history' ? (
          <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-3">
            {history === null ? (
              <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
                正在读取征战记录…
              </div>
            ) : history.replays.length === 0 ? (
              <div className="flex h-full items-center justify-center text-[14px] text-mist-300">
                尚无征战记录
              </div>
            ) : (
              history.replays.map((item) => (
                <div
                  key={item.id}
                  className="flex min-h-[52px] items-center gap-3 py-2 text-[12px] after:pointer-events-none after:ml-3 after:block after:h-px after:flex-1 after:bg-gradient-to-r after:from-transparent after:via-gold-300/20 after:to-transparent"
                >
                  <Crosshair
                    size={16}
                    className={item.won ? 'text-jade-300' : 'text-cinnabar-400'}
                    aria-hidden="true"
                  />
                  <b className={item.won ? 'text-jade-300' : 'text-cinnabar-400'}>
                    {item.won ? '胜' : '负'}
                  </b>
                  <span className="min-w-0 flex-1 truncate text-mist-200">
                    对手 {item.opponentId}
                  </span>
                  <span className="text-mist-400">种子 {item.seed}</span>
                  <span className="text-mist-400">
                    {formatDateTime(item.createdAt)}
                  </span>
                </div>
              ))
            )}
          </div>
        ) : null}
        </div>
        <nav
          aria-label="更多竞技入口"
          className="scrollbar-none flex shrink-0 items-center gap-1.5 overflow-x-auto border-t border-gold-300/15 bg-ink-950/55 px-3 py-1.5"
        >
          <button
            type="button"
            onClick={() => openModal({ type: 'wp15-social', initialTab: 'duel' })}
            className="inline-flex h-[34px] min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-gold-300/22 bg-white/[0.04] px-2.5 text-[12px] font-medium text-mist-100 transition-colors hover:border-gold-200/55 hover:bg-gold-300/12 hover:text-gold-100"
          >
            <Swords size={13} className="shrink-0 text-gold-200/90" aria-hidden="true" />
            <span>好友切磋</span>
          </button>
          <button
            type="button"
            onClick={() => openModal({ type: 'wp15-social', initialTab: 'preset' })}
            className="inline-flex h-[34px] min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-gold-300/22 bg-white/[0.04] px-2.5 text-[12px] font-medium text-mist-100 transition-colors hover:border-gold-200/55 hover:bg-gold-300/12 hover:text-gold-100"
          >
            <Swords size={13} className="shrink-0 text-gold-200/90" aria-hidden="true" />
            <span>预设对决</span>
          </button>
          <button
            type="button"
            data-testid="arena-open-wp13-ladder"
            onClick={() => openModal({ type: 'wp13', initialTab: 'ladder' })}
            className="inline-flex h-[34px] min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-gold-300/22 bg-white/[0.04] px-2.5 text-[12px] font-medium text-mist-100 transition-colors hover:border-gold-200/55 hover:bg-gold-300/12 hover:text-gold-100"
          >
            <Award size={13} className="shrink-0 text-gold-200/90" aria-hidden="true" />
            <span>天梯争锋</span>
          </button>
        </nav>
      </StageShell>

      <FloatingDrawer
        open={leaderboardOpen}
        side="right"
        title="演武排行榜"
        width={340}
        onClose={() => setLeaderboardOpen(false)}
      >
        {ranking === null ? (
          <p className="text-[14px] text-mist-300">榜单读取中…</p>
        ) : (
          ranking.entries.map((entry) => (
            <div
              key={`${entry.kind}:${entry.id}`}
              className={`flex min-h-[48px] items-center gap-2 py-2 text-[12px] ${
                entry.id === ranking.myEntry.id ? 'text-gold-100' : 'text-mist-200'
              }`}
            >
              <span className="w-9 shrink-0 text-center font-semibold tabular-nums text-gold-200">
                {entry.rank}
              </span>
              <span className="min-w-0 flex-1 truncate font-semibold">
                {entry.name}
                {entry.id === ranking.myEntry.id ? '（我）' : ''}
              </span>
              <span className="w-10 shrink-0 text-mist-400">
                {entry.kind === 'NPC' ? 'NPC' : '玩家'}
              </span>
              <span className="w-12 shrink-0 text-right tabular-nums text-mist-300">
                Lv.{entry.level}
              </span>
              <span className="w-20 shrink-0 text-right tabular-nums text-gold-100">
                {formatNumber(entry.combatPower)}
              </span>
            </div>
          ))
        )}
      </FloatingDrawer>
    </div>
  );
}
