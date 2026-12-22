import { useEffect, useState } from 'react';
import { Crown, Gem, RefreshCw, Sparkles, Trophy } from 'lucide-react';
import type { HeroStatuesResponse, HeroStatueView } from '@js/shared';
import { formatDateTime, formatNumber, formatRewards } from '../../../lib/format';
import { wp15SocialApi } from '../../../net/wp15-social-api';
import { useUiStore } from '../../../stores/ui-store';
import { SealButton } from '../../kit';
import { errorMessage, Wp15Card, Wp15StatusPill } from './Wp15Shared';

const FALLBACK_MODES = [
  { mode: 'GLOBAL' as const, label: '全服膜拜', description: '面向全服武道冠军的膜拜雕像' },
  { mode: 'SERVER_GLORY' as const, label: '本服荣耀', description: '面向本服荣耀冠军的膜拜雕像' },
  { mode: 'SOLITARY' as const, label: '独孤求败', description: '面向独孤求败的膜拜雕像' },
];

export function StatuesTab() {
  const [data, setData] = useState<HeroStatuesResponse | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    try {
      const response = await wp15SocialApi.heroStatues();
      setData(response);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const worship = async (statue: HeroStatueView) => {
    if (busy) return;
    setBusy(statue.id);
    try {
      const response = await wp15SocialApi.worshipStatue(statue.id);
      useUiStore.getState().pushToast({
        tone: 'reward',
        title: `${statue.modeLabel} · 膜拜成功`,
        message: `${formatRewards(response.rewards)} · 今日 ${response.todayUsed}/${data?.dailyLimit ?? 30} 次${response.idempotent ? '（幂等回放）' : ''}`,
      });
      await refresh();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  const modes = data?.modes ?? FALLBACK_MODES.map((mode) => ({
    ...mode,
    statueIds: [],
    available: true,
  }));
  const chronicles = data?.champion ?? null;

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto p-3" data-testid="wp15-statues-tab">
      <div className="space-y-3">
        <Wp15Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-[17px] font-semibold text-gold-100">英雄雕像膜拜</h3>
              <p className="mt-1 text-[12px] text-mist-300">
                全服膜拜 / 本服荣耀 / 独孤求败 · 每日 05:00 刷新 · 单日 30 次后雕像收回
              </p>
            </div>
            <SealButton
              variant="ghost"
              onClick={() => void refresh()}
              disabled={busy !== null}
              className="px-3"
            >
              <RefreshCw size={15} aria-hidden="true" />
              刷新
            </SealButton>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {modes.map((mode) => (
              <div
                key={mode.mode}
                className="rounded-xl border border-gold-300/20 bg-ink-900/45 p-3"
              >
                <div className="flex items-center gap-2">
                  {mode.mode === 'GLOBAL' ? (
                    <Trophy size={16} className="text-gold-200" aria-hidden="true" />
                  ) : mode.mode === 'SERVER_GLORY' ? (
                    <Crown size={16} className="text-gold-200" aria-hidden="true" />
                  ) : (
                    <Sparkles size={16} className="text-gold-200" aria-hidden="true" />
                  )}
                  <span className="text-[14px] font-semibold text-gold-100">{mode.label}</span>
                  <span className="ml-auto">
                    <Wp15StatusPill tone={mode.available ? 'good' : 'bad'}>
                      {mode.available ? '可膜拜' : '今日已收回'}
                    </Wp15StatusPill>
                  </span>
                </div>
                <p className="mt-1.5 text-[12px] leading-snug text-mist-300">{mode.description}</p>
                <p className="mt-1 text-[12px] text-mist-400">
                  关联雕像 {mode.statueIds.length > 0 ? mode.statueIds.join(' / ') : '读取中'}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-gold-300/18 bg-ink-900/40 px-3 py-2 text-[12px] text-mist-300">
            <Gem size={15} className="text-gold-200" aria-hidden="true" />
            <span>
              今日已膜拜 <b className="tabular-nums text-gold-100">{data?.todayUsed ?? 0}</b> /{' '}
              {data?.dailyLimit ?? 30} 次
            </span>
            <span className="text-mist-500">·</span>
            <span>
              下次 05:00 刷新：{data ? formatDateTime(data.nextResetAt) : '读取中'}
            </span>
            {chronicles ? (
              <>
                <span className="text-mist-500">·</span>
                <span className="truncate">
                  当前武道冠军：{chronicles.name}（Lv.{chronicles.level} · 战力{' '}
                  {formatNumber(chronicles.combatPower)}）
                </span>
              </>
            ) : null}
          </div>

          {error ? (
            <p
              role="alert"
              className="mt-2 rounded-xl border border-cinnabar-400/35 bg-cinnabar-500/12 px-3 py-2 text-[12px] text-cinnabar-100"
            >
              {error}
            </p>
          ) : null}
        </Wp15Card>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {data === null ? (
            <Wp15Card className="lg:col-span-2">
              <p className="py-10 text-center text-[13px] text-mist-300">正在读取英雄雕像…</p>
            </Wp15Card>
          ) : (
            data.statues.map((statue) => (
              <Wp15Card key={statue.id}>
                <div className="flex items-start gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-gold-300/35 bg-gold-300/12 text-gold-100">
                    <Crown size={22} aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-display text-[15px] font-semibold text-gold-100">
                        {statue.name}
                      </h4>
                      <Wp15StatusPill>{statue.grade}</Wp15StatusPill>
                      <Wp15StatusPill tone={statue.archived ? 'bad' : statue.available ? 'good' : 'warn'}>
                        {statue.archived
                          ? '30 次膜拜后已收回'
                          : statue.available
                            ? '可膜拜'
                            : '今日次数已尽'}
                      </Wp15StatusPill>
                    </div>
                    <p className="mt-1 text-[12px] leading-snug text-mist-300">{statue.description}</p>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-mist-300">
                      <span className="text-gold-100">
                        奖励 {statue.rewards.length > 0 ? formatRewards(statue.rewards) : '—'}
                      </span>
                      <span>
                        本雕像今日 {statue.todayGlobalCount} / {data.globalCap} 次
                      </span>
                      <span>剩余 {statue.remainingGlobal} 次</span>
                      <span>建筑 #{statue.buildingId}</span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-gold-300 to-jade-300"
                        style={{
                          width: `${Math.min(100, Math.round((statue.todayGlobalCount / data.globalCap) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                  <SealButton
                    onClick={() => void worship(statue)}
                    loading={busy === statue.id}
                    disabled={busy !== null || !statue.available}
                    className="shrink-0 px-4"
                  >
                    <Sparkles size={15} aria-hidden="true" />
                    {statue.archived ? '已收回' : '膜拜'}
                  </SealButton>
                </div>
              </Wp15Card>
            ))
          )}
        </div>

        <Wp15Card>
          <h4 className="text-[13px] font-semibold text-gold-100">膜拜规则 · Tianxiadiyi</h4>
          <ul className="mt-2 space-y-1 text-[12px] leading-snug text-mist-300">
            <li>· 每日 05:00（服务器时钟）刷新单日次数与雕像收回状态。</li>
            <li>· 单个玩家每日最多膜拜 30 次；单座雕像全服累计膜拜 30 次后当日报废收回。</li>
            <li>· 四档奖励直接读取 hero_statue_bonuss（treasure_type 61 金钻 → 元宝），由服务端事务发奖，重复请求幂等不双发。</li>
            <li>· 全服膜拜、本服荣耀、独孤求败三种模式均走同一权威雕像接口并记录来源动作 Tianxiadiyi。</li>
          </ul>
        </Wp15Card>
      </div>
    </div>
  );
}
