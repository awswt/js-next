import { useEffect, useState } from 'react';
import { Award, Crown, Gift, Swords } from 'lucide-react';
import type {
  Wp13ArenaStateResponse,
  Wp13GodListSummaryResponse,
} from '@js/shared';
import { formatNumber, formatRewards } from '../../../lib/format';
import { wp13Api } from '../../../net/wp13-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { Wp13Error, Wp13Loading, Wp13SectionTitle, Wp13Stat, WP13_CARD, WP13_SUBCARD } from './wp13-ui';

export function Wp13ArenaSection({
  initialState,
  initialGodList,
  embedded = false,
}: {
  initialState?: Wp13ArenaStateResponse;
  initialGodList?: Wp13GodListSummaryResponse;
  /** 嵌入主神将榜 ArenaPanel 时复用主面板榜单抽屉，不再重复渲染第二套 TOP 20 榜单。 */
  embedded?: boolean;
} = {}) {
  const openModal = useUiStore((s) => s.openModal);
  const [state, setState] = useState<Wp13ArenaStateResponse | null>(initialState ?? null);
  const [godList, setGodList] = useState<Wp13GodListSummaryResponse | null>(initialGodList ?? null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(
    initialState && initialGodList ? 'ready' : 'loading',
  );
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    try {
      const [arena, god] = await Promise.all([wp13Api.arenaState(), wp13Api.godList()]);
      setState(arena);
      setGodList(god);
      setStatus('ready');
    } catch {
      setStatus('error');
    }
  };

  useEffect(() => {
    if (!initialState || !initialGodList) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const claim = async () => {
    if (busy) return;
    setBusy('claim');
    try {
      const response = await wp13Api.arenaChestClaim();
      usePlayerStore.getState().applySnapshot(response.playerState);
      setState(response.state);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `神将榜宝箱已领取`,
        message: formatRewards(response.rewards),
      });
    } catch {
      // HTTP 层提示
    } finally {
      setBusy(null);
    }
  };

  if (status === 'loading' && !state) return <Wp13Loading label="正在载入神将榜与宝箱…" />;
  if (status === 'error' && !state) return <Wp13Error message="神将榜加载失败" onRetry={() => void load()} />;
  if (!state) return null;

  const current = state.currentChest;
  const formatRankRange = (minRank: number, maxRank: number) =>
    minRank === maxRank ? `第 ${minRank} 名` : `第 ${minRank}–${maxRank} 名`;
  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto px-3 pb-4 pt-2" data-testid="wp13-arena-section">
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Wp13Stat label="我的排名" value={`第 ${formatNumber(state.myRank)} 名`} hint="本月赛季" />
        <Wp13Stat
          label="当前宝箱"
          value={current?.name ?? '暂无'}
          hint={current ? formatRankRange(current.minRank, current.maxRank) : ''}
        />
        <Wp13Stat label="可加购挑战" value={`最多 ${state.buyChallengeCosts.length} 次`} hint="元宝递增" />
        <Wp13Stat
          label="重置冷却"
          value={`${state.cooldownCost.goldConsume} 元宝`}
          hint={/^[a-z_]+$/i.test(state.cooldownCost.name) ? '立即消除冷却' : state.cooldownCost.name}
        />
      </div>

      {!embedded ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gold-300/22 bg-gold-300/8 px-3 py-2">
          <p className="text-[12px] text-mist-200">
            神将榜实时挑战、防守布阵与 3D 战报回放已统一收口至主「神将榜」面板，此处同步提供月度宝箱与赛季概览。
          </p>
          <SealButton
            variant="secondary"
            data-testid="wp13-arena-goto-main"
            onClick={() => openModal({ type: 'arena' })}
            className="shrink-0 px-3 text-[12px]"
          >
            <Swords size={14} aria-hidden="true" />
            前往神将榜挑战
          </SealButton>
        </div>
      ) : null}

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]">
        <section className={WP13_CARD}>
          <Wp13SectionTitle
            title="神将榜宝箱"
            detail="每月每档可领取一次，按排名达标档位发放"
            action={
              <SealButton
                loading={busy === 'claim'}
                disabled={busy !== null || !current?.claimable}
                onClick={() => void claim()}
              >
                <Gift size={15} aria-hidden="true" />
                {current?.claimed ? '本月已领' : '领取当前宝箱'}
              </SealButton>
            }
          />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {state.chests.map((chest) => (
              <div
                key={`${chest.tierId}-${chest.minRank}`}
                className={`rounded-xl border p-2.5 ${
                  chest.isCurrentTier
                    ? 'border-gold-200/75 bg-gold-300/12'
                    : chest.claimed
                      ? 'border-jade-300/25 bg-jade-400/6'
                      : 'border-white/10 bg-white/[0.025]'
                }`}
                data-testid={`wp13-arena-chest-${chest.tierId}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold text-gold-100">{chest.name}</span>
                  {chest.isCurrentTier ? <Crown size={14} className="text-gold-200" aria-hidden="true" /> : null}
                </div>
                <div className="text-[11px] text-mist-400">
                  {formatRankRange(chest.minRank, chest.maxRank)} · {chest.claimed ? '已领取' : chest.claimable ? '可领取' : '未达档'}
                </div>
                <div className="mt-1 text-[11px] text-gold-200/85">{formatRewards(chest.rewards)}</div>
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-col gap-3">
          {!embedded ? (
            <section className={WP13_CARD}>
              <Wp13SectionTitle title="演武榜单 TOP 20" detail={`${state.entries.length} 条投影记录`} />
              <div className="thin-scroll max-h-[250px] space-y-1 overflow-y-auto pr-1">
                {state.entries.slice(0, 20).map((entry) => (
                  <div key={`${entry.kind}:${entry.id}`} className={`${WP13_SUBCARD} flex items-center justify-between gap-2 text-[12px]`}>
                    <div className="flex min-w-0 items-center gap-2">
                      <Award size={14} className={entry.rank <= 3 ? 'text-gold-300' : 'text-mist-400'} aria-hidden="true" />
                      <span className="w-8 tabular-nums text-gold-200">#{entry.rank}</span>
                      <span className="truncate text-mist-100">{entry.name}</span>
                    </div>
                    <span className="shrink-0 text-[11px] text-mist-400">
                      {entry.kind === 'NPC' ? '守榜' : `Lv.${entry.level}`} · {formatNumber(entry.combatPower)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section className={WP13_CARD}>
            <Wp13SectionTitle title="挑战与封神概览" detail="演武加购次数与神格槽一览" />
            <div className="grid grid-cols-2 gap-2">
              <Wp13Stat label="挑战加购档" value={state.buyChallengeCosts.length} hint={`首档 ${state.buyChallengeCosts[0]?.gold ?? 0} 元宝`} />
              <Wp13Stat label="封神榜神格槽" value={godList?.slotTemplateCount ?? 0} hint={`升级 ${godList?.slotUpgradeCount ?? 0} 条`} />
            </div>
            <div className="mt-2 max-h-[130px] overflow-y-auto text-[11px] text-mist-400">
              {state.buyChallengeCosts.map((cost) => (
                <span key={cost.times} className="mr-2 inline-block">
                  第 {cost.times} 次: {cost.gold} 元宝
                </span>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
