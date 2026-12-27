import { useCallback, useEffect, useState } from 'react';
import type { Wp9SoulColor, Wp9SoulStateResponse } from '@js/shared';
import { formatNumber } from '../../../lib/format';
import { wp9Api } from '../../../net/wp9-api';
import { usePlayerStore } from '../../../stores/player-store';
import { useUiStore } from '../../../stores/ui-store';
import { FeatureGate } from '../../kit';
import { FOCUS_RING } from '../../lib/styles';

const COLOR_META: ReadonlyArray<{ key: Wp9SoulColor; label: string; tone: string }> = [
  { key: 'blue', label: '蓝魂', tone: 'text-sky-300' },
  { key: 'purple', label: '紫魂', tone: 'text-violet-300' },
  { key: 'orange', label: '橙魂', tone: 'text-amber-300' },
  { key: 'red', label: '红魂', tone: 'text-cinnabar-300' },
];

function Wp9SoulPanelBody() {
  const heroes = usePlayerStore((state) => state.snapshot?.heroes ?? []);
  const [heroId, setHeroId] = useState(() => usePlayerStore.getState().snapshot?.heroes[0]?.id ?? '');
  const [color, setColor] = useState<Wp9SoulColor>('blue');
  const [data, setData] = useState<Wp9SoulStateResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pushToast = useUiStore((state) => state.pushToast);

  useEffect(() => {
    if (heroId && heroes.some((hero) => hero.id === heroId)) return;
    setHeroId(heroes[0]?.id ?? '');
  }, [heroes, heroId]);

  const load = useCallback(() => {
    if (!heroId) {
      setData(null);
      return;
    }
    setError(null);
    void wp9Api
      .soul(heroId)
      .then(setData)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : '将魂状态读取失败');
      });
  }, [heroId]);

  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  const run = async (key: string, action: () => Promise<{ state: Wp9SoulStateResponse }>, message: string) => {
    if (!heroId || busy) return;
    setBusy(key);
    try {
      const result = await action();
      setData(result.state);
      pushToast({ tone: 'success', title: message });
      await usePlayerStore.getState().fetchState({ silent: true });
    } catch {
      // http 层统一提示
    } finally {
      setBusy(null);
    }
  };

  if (heroes.length === 0) {
    return (
      <p className="rounded-xl border border-white/10 bg-ink-950/35 p-3 text-[12px] text-mist-300">
        暂无武将，无法进行聚魂炼魂。
      </p>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid="wp9-soul-panel">
      <div className="flex shrink-0 items-center justify-between text-[10px] text-mist-400">
        <span>选择炼魂武将</span>
        <span className="tabular-nums" data-testid="wp9-soul-hero-count">
          共 {heroes.length} 名，全部可选
        </span>
      </div>
      <div className="scrollbar-none flex shrink-0 gap-1 overflow-x-auto pb-0.5" data-testid="wp9-soul-hero-list">
        {heroes.map((hero) => (
          <button
            key={hero.id}
            type="button"
            onClick={() => setHeroId(hero.id)}
            className={`min-h-[44px] shrink-0 rounded-xl border px-2.5 text-[11px] font-semibold ${
              heroId === hero.id
                ? 'border-gold-300/60 bg-gold-300/20 text-gold-100'
                : 'border-white/10 bg-ink-950/35 text-mist-300'
            } ${FOCUS_RING}`}
          >
            {hero.name}
          </button>
        ))}
      </div>

      {error ? (
        <p role="alert" className="rounded-xl border border-cinnabar-400/35 bg-cinnabar-500/10 p-3 text-[12px] text-cinnabar-300">
          {error}
        </p>
      ) : null}
      {!data && !error ? (
        <p className="rounded-xl border border-white/10 bg-ink-950/35 p-3 text-[12px] text-mist-300">
          正在读取四色将魂炉…
        </p>
      ) : null}

      {data ? (
        <>
          <div className="grid shrink-0 grid-cols-4 gap-1.5">
            {COLOR_META.map((entry) => (
              <button
                key={entry.key}
                type="button"
                onClick={() => setColor(entry.key)}
                className={`min-h-[58px] rounded-xl border px-2 py-2 text-left ${
                  color === entry.key
                    ? 'border-gold-300/60 bg-gold-300/15'
                    : 'border-white/10 bg-ink-950/35'
                } ${FOCUS_RING}`}
              >
                <span className={`block text-[11px] font-semibold ${entry.tone}`}>{entry.label}</span>
                <span className="mt-1 block tabular-nums text-[15px] font-bold text-mist-100">
                  {formatNumber(data.colors[entry.key])}
                </span>
              </button>
            ))}
          </div>

          <div className="shrink-0 rounded-xl border border-gold-300/20 bg-ink-950/35 p-2.5">
            <div className="flex items-center justify-between text-[12px]">
              <span className="font-semibold text-gold-100">聚魂炉 Lv.{data.soulLevel}</span>
              <span className="tabular-nums text-mist-300">
                {formatNumber(data.soulExp)} / {formatNumber(data.nextLevelExp)}
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink-900">
              <div
                className="h-full rounded-full bg-gradient-to-r from-gold-400 to-gold-200"
                style={{ width: `${Math.min(100, Math.round((data.soulExp / data.nextLevelExp) * 100))}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-mist-400">
              今日聚魂 {data.gatherUsedToday}/{data.gatherFreeTimes} 免费 · 当前起手产出 ×{data.gatherRate} · 技能点 {formatNumber(data.skillPoints)}
            </p>
            <p className="mt-0.5 text-[10px] text-mist-500">
              原始招募成本：蓝 {data.recruitCosts.blue} / 紫 {data.recruitCosts.purple} / 橙 {data.recruitCosts.orange} / 红 {data.recruitCosts.red}
            </p>
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void run(
                  'harvest',
                  () => wp9Api.harvestSoul({ heroId }),
                  '聚魂完成，四色将魂已入炉',
                )
              }
              className={`min-h-[44px] rounded-xl border border-jade-400/45 bg-jade-500/15 px-1 text-[12px] font-semibold text-jade-200 disabled:opacity-45 ${FOCUS_RING}`}
            >
              {busy === 'harvest' ? '聚魂中…' : '聚魂 · 免费/铜钱'}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void run(
                  'grow2',
                  () => wp9Api.growSoul({ heroId, color, mode: 2 }),
                  `${COLOR_META.find((entry) => entry.key === color)?.label ?? color}聚魂成长`,
                )
              }
              className={`min-h-[44px] rounded-xl border border-gold-300/40 bg-gold-300/15 px-1 text-[12px] font-semibold text-gold-100 disabled:opacity-45 ${FOCUS_RING}`}
            >
              {busy === 'grow2' ? '炼魂中…' : `炼魂 +2 · 消耗${COLOR_META.find((entry) => entry.key === color)?.label ?? color}`}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void run(
                  'convert',
                  () => wp9Api.exchangeSoul({ heroId, mode: 'color', fromColor: 'blue', toColor: 'red', amount: 6 }),
                  '蓝魂已转换为红魂',
                )
              }
              className={`min-h-[44px] rounded-xl border border-white/15 bg-ink-950/45 px-1 text-[11px] font-semibold text-mist-200 disabled:opacity-45 ${FOCUS_RING}`}
            >
              {busy === 'convert' ? '转换中…' : '6 蓝魂 → 红魂'}
            </button>
          </div>

          <div className="shrink-0 rounded-xl border border-white/10 bg-ink-950/25 p-2" data-testid="wp9-orange-exchanges">
            <div className="mb-1 flex items-center justify-between text-[11px] font-semibold text-mist-300">
              <span>橙魂熔炉兑换</span>
              <span className="tabular-nums text-amber-300">
                持有橙魂 {formatNumber(data.colors.orange)}
              </span>
            </div>
            {data.orangeExchanges.length === 0 ? (
              <p className="text-[11px] text-mist-400">暂无可用兑换项。</p>
            ) : (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {data.orangeExchanges.map((exchange) => (
                  <button
                    key={exchange.id}
                    type="button"
                    data-testid={`wp9-orange-exchange-${exchange.id}`}
                    disabled={busy !== null || !exchange.affordable}
                    onClick={() =>
                      void run(
                        `skill-${exchange.id}`,
                        () =>
                          wp9Api.exchangeSoul({
                            heroId,
                            mode: 'skill',
                            exchangeId: exchange.id,
                          }),
                        `${exchange.orangeCost} 橙魂已炼为 ${exchange.skillPoints} 技能点`,
                      )
                    }
                    className={`min-h-[44px] rounded-xl border border-white/15 bg-ink-950/45 px-2 text-left text-[11px] font-semibold text-mist-200 disabled:opacity-45 ${FOCUS_RING}`}
                  >
                    <span className="block">
                      {busy === `skill-${exchange.id}` ? '炼魂中…' : exchange.description}
                    </span>
                    <span className="mt-0.5 block text-[10px] font-normal text-mist-400">
                      成功率 {exchange.chance}% ·{' '}
                      {exchange.affordable ? '可兑换' : `还需 ${formatNumber(exchange.orangeCost - data.colors.orange)} 橙魂`}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border border-white/10 bg-ink-950/25 p-2">
            <div className="mb-1 text-[11px] font-semibold text-mist-300">最近转换记录</div>
            {data.transforms.length === 0 ? (
              <p className="text-[11px] text-mist-400">暂无转换记录。</p>
            ) : (
              <ul className="space-y-1">
                {data.transforms.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-2 text-[10px] text-mist-400">
                    <span className="truncate">
                      {row.sourceColor} → {row.targetColor}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {row.sourceAmount} → {row.targetAmount}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

/** 审计 P1-4：将魂养成（/heroes/:id/soul、/soul/*）受 wp9-hero-depth（Lv.20）硬锁约束，未达门槛不发请求。 */
export function Wp9SoulPanel({ playerLevel }: { playerLevel?: number | null } = {}) {
  return (
    <FeatureGate feature="wp9-hero-depth" playerLevel={playerLevel}>
      <Wp9SoulPanelBody />
    </FeatureGate>
  );
}
