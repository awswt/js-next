import { useEffect, useState } from 'react';
import { Award, Crosshair, Shield, Swords } from 'lucide-react';
import type { ArenaChallengeResponse, ArenaEntryState, ArenaHistoryResponse, ArenaRankingResponse } from '@js/shared';
import { usePlayerStore } from '../../stores/player-store';
import { useUiStore } from '../../stores/ui-store';
import { useSpectateStore } from '../../stores/spectate-store';
import { buildArenaSpectateSession } from '../../scenes/battle/spectate';
import { phase5Api } from '../../net/phase5-api';
import { formatNumber, formatRewards } from '../../lib/format';
import { HeroAvatar, P5Button, P5Card, P5Chip, P5Empty, P5Loading, P5Shell } from '../phase5/kit';
import type { P5Tab } from '../phase5/kit';
import { BattleReportView } from '../phase5/BattleReportView';

const TABS: readonly P5Tab[] = [
  { key: 'rank', label: '神将榜' },
  { key: 'defense', label: '防守阵容' },
  { key: 'history', label: '征战记录' },
];

export function ArenaPanel() {
  const onClose = useUiStore.getState().closeModal;
  const snapshot = usePlayerStore((state) => state.snapshot);
  const applySnapshot = usePlayerStore((state) => state.applySnapshot);
  const heroes = snapshot?.heroes ?? [];
  const [tab, setTab] = useState('rank');
  const [ranking, setRanking] = useState<ArenaRankingResponse | null>(null);
  const [history, setHistory] = useState<ArenaHistoryResponse | null>(null);
  const [challenge, setChallenge] = useState<ArenaChallengeResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [defenseDraft, setDefenseDraft] = useState<Record<number, string>>({});

  useEffect(() => {
    if (!snapshot) return;
    const draft: Record<number, string> = {};
    for (const slot of snapshot.formation) draft[slot.slot] = slot.heroId;
    setDefenseDraft(draft);
  }, [snapshot]);

  const loadRanking = () =>
    void phase5Api
      .arenaRanking()
      .then((data) => setRanking(data))
      .catch(() => undefined);
  const loadHistory = () =>
    void phase5Api
      .arenaHistory()
      .then((data) => setHistory(data))
      .catch(() => undefined);

  useEffect(loadRanking, []);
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
      useUiStore.getState().pushToast({ tone: 'success', title: '防守阵容已保存', message: `战力 ${formatNumber(response.myEntry.combatPower)}` });
    });

  const claim = () =>
    run('claim', async () => {
      const response = await phase5Api.claimArenaReward();
      applySnapshot(response.playerState);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `第 ${response.rank} 名段位奖励`,
        message: formatRewards(response.rewards),
      });
      loadRanking();
    });

  const toggleDefenseHero = (heroId: string) => {
    setDefenseDraft((prev) => {
      const existing = Object.entries(prev).find(([, id]) => id === heroId);
      if (existing) {
        const next = { ...prev };
        delete next[Number(existing[0])];
        return next;
      }
      for (let slot = 0; slot < 9; slot += 1) {
        if (!prev[slot]) return { ...prev, [slot]: heroId };
      }
      return prev;
    });
  };

  return (
    <P5Shell
      title="神将榜"
      subtitle="异步 PK：挑战真实玩家防守阵容，争夺排名与每日段位奖励"
      tabs={TABS}
      activeTab={tab}
      onTab={setTab}
      onClose={onClose}
          headerRight={ranking ? <P5Chip tone="ok">我的排名 第 {ranking.myRank} 名</P5Chip> : null}
    >
      {challenge ? (
        <div className="mb-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className={`text-sm font-bold ${challenge.won ? 'text-emerald-200' : 'text-rose-200'}`}>
              {challenge.won ? '胜利' : '惜败'} · 对手 {challenge.opponent.name} · 排名 {challenge.rankBefore} → {challenge.rankAfter}
            </div>
            <div className="flex items-center gap-2">
              <P5Button
                tone="gold"
                onClick={() => useSpectateStore.getState().open(buildArenaSpectateSession(challenge, heroes))}
              >
                <span data-testid="arena-replay-3d-btn">3D 回放</span>
              </P5Button>
              <P5Button tone="ghost" onClick={() => setChallenge(null)}>
                收起战报
              </P5Button>
            </div>
          </div>
          <BattleReportView report={challenge.battleReport} defaultPlayerWon={challenge.won} />
        </div>
      ) : null}

      {tab === 'rank' ? (
        ranking === null ? (
          <P5Loading label="正在拉取神将榜…" />
        ) : (
          <div className="space-y-3">
            <P5Card className="flex flex-wrap items-center gap-3">
              <Award size={18} className="text-gold-200" aria-hidden="true" />
              <div className="text-xs text-mist-200">
                当前段位：第 {ranking.currentTier.fromRank}–{ranking.currentTier.toRank} 名 · 奖励：{formatRewards(ranking.currentTier.rewards)}
              </div>
              <div className="ml-auto">
                <P5Button tone="gold" busy={busy === 'claim'} disabled={busy !== null || ranking.claimedToday} onClick={() => void claim()}>
                  {ranking.claimedToday ? '今日已领' : '领取排名奖励'}
                </P5Button>
              </div>
            </P5Card>

            <div>
              <div className="mb-1.5 text-xs font-semibold text-gold-200">可挑战对手</div>
              {ranking.targets.length === 0 ? (
                <P5Empty>暂无可挑战的对手。</P5Empty>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {ranking.targets.map((target) => (
                    <div key={`${target.kind}:${target.id}`} className="rounded-2xl border border-white/10 bg-ink-900/60 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-mist-100">{target.name}</div>
                          <div className="text-[11px] text-mist-300">
                            第 {target.rank} 名 · Lv.{target.level} · 战力 {formatNumber(target.combatPower)}
                          </div>
                        </div>
                        <P5Chip tone={target.kind === 'NPC' ? 'muted' : 'ok'}>{target.kind === 'NPC' ? 'NPC' : '玩家'}</P5Chip>
                      </div>
                      <div className="mt-2">
                        <P5Button
                          tone="gold"
                          busy={busy === `fight:${target.id}`}
                          disabled={busy !== null || !ranking.targets.some((item) => item.id === target.id)}
                          onClick={() => void fight(target)}
                        >
                          <Swords size={14} aria-hidden="true" /> 挑战
                        </P5Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <div className="mb-1.5 text-xs font-semibold text-gold-200">排行榜</div>
              <div className="overflow-hidden rounded-2xl border border-white/10">
                {ranking.entries.map((entry) => (
                  <div
                    key={`${entry.kind}:${entry.id}`}
                    className={`flex items-center gap-3 border-b border-white/5 px-3 py-2 text-xs ${
                      entry.id === ranking.myEntry.id ? 'bg-gold-300/10' : 'bg-ink-950/50'
                    }`}
                  >
                    <span className="w-10 text-center font-bold text-gold-200">{entry.rank}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold text-mist-100">
                      {entry.name}
                      {entry.id === ranking.myEntry.id ? '（我）' : ''}
                    </span>
                    <P5Chip tone={entry.kind === 'NPC' ? 'muted' : 'ok'}>{entry.kind === 'NPC' ? 'NPC' : '玩家'}</P5Chip>
                    <span className="w-16 text-right text-mist-300">Lv.{entry.level}</span>
                    <span className="w-24 text-right text-gold-100">战力 {formatNumber(entry.combatPower)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )
      ) : null}

      {tab === 'defense' ? (
        <div className="space-y-3">
          <P5Card>
            <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-gold-200">
              <Shield size={14} aria-hidden="true" /> 布置防守阵容（最多 9 个槽位，点击武将上阵/下阵）
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {heroes.map((hero) => {
                const slotEntry = Object.entries(defenseDraft).find(([, id]) => id === hero.id);
                return (
                  <button
                    key={hero.id}
                    type="button"
                    onClick={() => toggleDefenseHero(hero.id)}
                    className={`flex items-center gap-2 rounded-2xl border p-2 text-left text-xs ${
                      slotEntry ? 'border-gold-300/60 bg-gold-300/10' : 'border-white/10 bg-ink-950/50 hover:border-gold-300/30'
                    }`}
                  >
                    <HeroAvatar templateId={hero.templateId} star={hero.star} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-mist-100">{hero.name}</div>
                      <div className="text-[10px] text-mist-300">
                        {slotEntry ? `槽位 ${slotEntry[0]}` : `Lv.${hero.level}`}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <P5Button tone="gold" busy={busy === 'defense'} disabled={busy !== null || Object.keys(defenseDraft).length === 0} onClick={() => void saveDefense()}>
                保存防守阵容
              </P5Button>
              <span className="text-[11px] text-mist-300">其他玩家挑战时会以此阵容应战并自动生成战报。</span>
            </div>
          </P5Card>
        </div>
      ) : null}

      {tab === 'history' ? (
        history === null ? (
          <P5Loading label="正在读取征战记录…" />
        ) : history.replays.length === 0 ? (
          <P5Empty>尚无征战记录。</P5Empty>
        ) : (
          <div className="space-y-1.5">
            {history.replays.map((item) => (
              <div key={item.id} className="flex items-center gap-3 rounded-xl border border-white/10 bg-ink-950/50 px-3 py-2 text-xs">
                <Crosshair size={14} className={item.won ? 'text-emerald-300' : 'text-rose-300'} aria-hidden="true" />
                <span className={`font-bold ${item.won ? 'text-emerald-200' : 'text-rose-200'}`}>{item.won ? '胜' : '负'}</span>
                <span className="min-w-0 flex-1 truncate text-mist-200">对手 {item.opponentId}</span>
                <span className="text-mist-300">种子 {item.seed}</span>
                <span className="text-mist-300">{new Date(item.createdAt).toLocaleString()}</span>
              </div>
            ))}
          </div>
        )
      ) : null}
    </P5Shell>
  );
}
