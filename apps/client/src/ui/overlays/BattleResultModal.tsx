import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { BarChart3, ChevronRight, Crown, Home, Map, RotateCcw, Swords } from 'lucide-react';
import {
  getFactionTheme,
  getHeroAvatarUrl,
  getHeroCatalogEntry,
  getHeroPortraitUrlForTier,
} from '../../assets/hero-visuals';
import { computeUnitStats, type UnitBattleStats } from '../../battle/playback';
import { formatCompactNumber, formatRewards } from '../../lib/format';
import type { BattleSession } from '../../stores/campaign-store';

export interface BattleResultModalProps {
  session: BattleSession;
  /** 再战 / 下一关请求进行中（禁用按钮防重复扣体力） */
  busy: boolean;
  onReplay: () => void;
  onRetry: () => void;
  onNext: () => void;
  onReturnCapital: () => void;
  onReturnCampaign: () => void;
}

export interface BattleMvpSummary {
  unit: UnitBattleStats;
  score: number;
  damageSharePct: number;
}

const DIFFICULTY_LABEL: Record<string, string> = {
  NORMAL: '普通',
  ELITE: '精英',
  BOSS: '首领',
};

function safeDifficultyLabel(difficulty: string): string {
  return DIFFICULTY_LABEL[difficulty] ?? difficulty;
}

/** 综合输出、治疗、承伤与存活选出我方本场 MVP 武将。 */
export function selectBattleMvp(players: readonly UnitBattleStats[]): BattleMvpSummary | null {
  if (players.length === 0) return null;
  const teamDamage = players.reduce((sum, u) => sum + u.damageDealt, 0);
  let best = players[0]!;
  let bestScore = -1;
  for (const unit of players) {
    const score =
      unit.damageDealt +
      unit.healingDone * 1.15 +
      unit.damageTaken * 0.35 +
      (unit.alive ? 10 : 0);
    if (score > bestScore || (score === bestScore && unit.damageDealt > best.damageDealt)) {
      best = unit;
      bestScore = score;
    }
  }
  const damageSharePct = teamDamage > 0 ? Math.round((best.damageDealt / teamDamage) * 100) : 0;
  return { unit: best, score: Math.round(bestScore), damageSharePct };
}

interface StatBarProps {
  label: string;
  value: number;
  max: number;
  barClass: string;
  textClass: string;
}

function StatBar({ label, value, max, barClass, textClass }: StatBarProps): ReactElement {
  const pct = max > 0 ? Math.max(value > 0 ? 5 : 0, Math.round((value / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-1">
      <span className={`w-3 shrink-0 text-[9px] font-bold ${textClass}`}>{label}</span>
      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full rounded-full ${barClass}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-9 shrink-0 text-right text-[9px] font-semibold tabular-nums text-amber-50/85">
        {formatCompactNumber(value)}
      </span>
    </div>
  );
}

function UnitStatRow({
  unit,
  isMvp,
  maxima,
}: {
  unit: UnitBattleStats;
  isMvp: boolean;
  maxima: { dealt: number; heal: number; taken: number };
}): ReactElement {
  const isPlayer = unit.side === 'PLAYER';
  return (
    <div
      className={`grid grid-cols-[minmax(0,4.8rem)_1fr] items-center gap-1.5 rounded-lg px-1.5 py-1 ${
        isMvp ? 'border border-amber-300/35 bg-amber-300/[0.08]' : 'hover:bg-white/[0.04]'
      }`}
      data-testid={`unit-stat-${unit.id}`}
      data-side={unit.side}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex items-center gap-1 overflow-hidden">
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${isPlayer ? 'bg-emerald-300' : 'bg-rose-400'} ${unit.alive ? '' : 'opacity-40'}`}
            aria-hidden
          />
          <span
            className={`truncate text-[11px] font-bold ${isPlayer ? 'text-amber-50' : 'text-rose-100/90'} ${unit.alive ? '' : 'opacity-50'}`}
          >
            {unit.name}
          </span>
        </div>
        {isMvp ? (
          <span className="inline-flex w-fit items-center gap-0.5 rounded bg-amber-300/20 px-1 py-px text-[8px] font-black text-amber-200">
            <Crown size={8} strokeWidth={2.4} aria-hidden="true" />
            MVP
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-0.5">
        <StatBar label="伤" value={unit.damageDealt} max={maxima.dealt} barClass="bg-gradient-to-r from-amber-500 to-amber-300" textClass="text-amber-300" />
        <StatBar label="疗" value={unit.healingDone} max={maxima.heal} barClass="bg-gradient-to-r from-teal-500 to-emerald-300" textClass="text-emerald-300" />
        <StatBar label="承" value={unit.damageTaken} max={maxima.taken} barClass="bg-gradient-to-r from-rose-600 to-orange-400" textClass="text-rose-300" />
      </div>
    </div>
  );
}

/** MVP 武将尊享（VIP）立绘特写卡片 */
function MvpVipShowcase({
  mvp,
  templateId,
  won,
}: {
  mvp: BattleMvpSummary;
  templateId: string;
  won: boolean;
}): ReactElement {
  const entry = getHeroCatalogEntry(templateId);
  const theme = getFactionTheme(entry.faction);
  const portraitUrl = getHeroPortraitUrlForTier(templateId, 1);
  const avatarUrl = getHeroAvatarUrl(templateId);
  const [imgStage, setImgStage] = useState<'portrait' | 'avatar' | 'fallback'>(
    portraitUrl ? 'portrait' : avatarUrl ? 'avatar' : 'fallback',
  );

  useEffect(() => {
    setImgStage(portraitUrl ? 'portrait' : avatarUrl ? 'avatar' : 'fallback');
  }, [portraitUrl, avatarUrl]);

  const activeSrc = imgStage === 'portrait' ? portraitUrl : imgStage === 'avatar' ? avatarUrl : null;

  return (
    <div
      data-testid="battle-mvp-card"
      data-mvp-unit-id={mvp.unit.id}
      className="relative flex min-h-[164px] flex-col justify-between overflow-hidden rounded-xl border border-amber-300/55 bg-ink-950/85 shadow-[0_0_24px_rgba(245,158,11,0.22)]"
      style={{
        backgroundImage: `radial-gradient(circle at 50% 24%, ${theme.accentHex}44 0%, rgba(12,18,34,0.94) 72%)`,
      }}
    >
      {/* MVP 尊享皇冠徽章 */}
      <div className="relative z-10 flex items-center justify-between gap-1 px-2 pt-1.5">
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200/70 bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-400 px-1.5 py-0.5 text-[9px] font-black tracking-wider text-slate-950 shadow-[0_0_10px_rgba(251,191,36,0.55)]">
          <Crown size={9} strokeWidth={2.6} aria-hidden="true" />
          MVP · VIP
        </span>
        <span className="rounded bg-ink-950/75 px-1 py-px text-[8px] font-bold text-amber-200/90 ring-1 ring-amber-300/30">
          {theme.label}
        </span>
      </div>

      {/* 武将高清立绘（带优雅回退） */}
      <div className="pointer-events-none absolute inset-0 flex items-end justify-center overflow-hidden">
        {activeSrc ? (
          <img
            src={activeSrc}
            alt={mvp.unit.name}
            draggable={false}
            onError={() => {
              if (imgStage === 'portrait' && avatarUrl && avatarUrl !== portraitUrl) {
                setImgStage('avatar');
              } else {
                setImgStage('fallback');
              }
            }}
            className="h-full w-full object-cover object-top opacity-95"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center">
            <span
              className="font-display text-4xl font-black drop-shadow-[0_2px_12px_rgba(0,0,0,0.65)]"
              style={{ color: theme.badgeText }}
            >
              {mvp.unit.name.slice(0, 1)}
            </span>
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#080d1a] via-[#080d1a]/82 to-transparent" />
      </div>

      {/* 底部 MVP 高光数据卡 */}
      <div className="relative z-10 mt-auto px-2 pb-1.5 pt-8">
        <div className="flex items-baseline justify-between gap-1">
          <span className="truncate font-display text-xs font-black text-amber-100">
            {mvp.unit.name}
          </span>
          <span className="shrink-0 text-[9px] font-bold text-amber-300">
            {won ? '全场最佳' : '队内最佳'}
          </span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[9px] font-semibold text-mist-200/90">
          <span className="tabular text-amber-200">
            输出 {formatCompactNumber(mvp.unit.damageDealt)}
            {mvp.damageSharePct > 0 ? ` (${mvp.damageSharePct}%)` : ''}
          </span>
          {mvp.unit.healingDone > 0 ? (
            <span className="tabular text-emerald-300">
              疗 {formatCompactNumber(mvp.unit.healingDone)}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/**
 * 移动端悬浮战斗结算卡（非全屏）：
 * - 左侧突出展示本场 MVP 武将尊享立绘与核心数据，右侧紧凑呈现胜负、星级与战利品；
 * - 默认高亮「继续下一关」主操作，支持一键切换查看完整双方战斗统计面板。
 */
export function BattleResultModal({
  session,
  busy,
  onReplay,
  onRetry,
  onNext,
  onReturnCapital,
  onReturnCampaign,
}: BattleResultModalProps): ReactElement {
  const [showStats, setShowStats] = useState(false);
  const { report, won, stars, starsDelta, conditionResults, allConditionsMet } = session;
  const summary = report.summary;

  const { players, enemies, maxima, mvp, totalActions } = useMemo(() => {
    const units = computeUnitStats(report);
    const p = units.filter((unit) => unit.side === 'PLAYER');
    const e = units.filter((unit) => unit.side === 'ENEMY');
    return {
      players: p,
      enemies: e,
      maxima: {
        dealt: Math.max(1, ...units.map((unit) => unit.damageDealt)),
        heal: Math.max(1, ...units.map((unit) => unit.healingDone)),
        taken: Math.max(1, ...units.map((unit) => unit.damageTaken)),
      },
      mvp: selectBattleMvp(p),
      totalActions: report.rounds.reduce((sum, round) => sum + round.actions.length, 0),
    };
  }, [report]);

  const playerAlive = players.filter((unit) => unit.alive).length;
  const enemyAlive = enemies.filter((unit) => unit.alive).length;
  const isCampaign = session.source === 'campaign';
  const isGrave = session.source === 'grave';
  const canNext = isCampaign && won && session.nextStageId !== null;
  const rewardText = formatRewards(session.rewards);
  const litStars = won ? Math.max(0, Math.min(3, stars)) : 0;
  const mvpTemplateId = mvp ? (session.templateByUnitId[mvp.unit.id] ?? 'hero_main') : 'hero_main';

  const primaryBtn =
    'gold-cta inline-flex h-8 items-center justify-center gap-1 rounded-lg px-3.5 text-xs font-black tracking-wide text-slate-950 active:scale-95 disabled:cursor-default disabled:opacity-45';
  const secondaryBtn =
    'inline-flex h-7 items-center justify-center gap-1 rounded-md border border-amber-200/30 bg-white/[0.06] px-2.5 text-[11px] font-bold text-amber-50 hover:bg-white/[0.12] active:scale-95 disabled:cursor-default disabled:opacity-45';

  return (
    <div
      className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-slate-950/58 p-2.5 backdrop-blur-[3px] hud-safe"
      data-testid="battle-result"
      role="dialog"
      aria-modal="true"
      aria-label={won ? '战斗胜利结算' : '战斗失败结算'}
      data-outcome={won ? 'won' : 'lost'}
      data-stars={litStars}
      data-replay-id={session.replayId ?? ''}
    >
      <div className="battle-result-enter relative flex max-h-[84dvh] w-[92vw] max-w-[548px] flex-col overflow-hidden rounded-xl border border-amber-200/40 bg-gradient-to-b from-[#17213a]/96 via-[#0e1528]/97 to-[#090f1d]/98 shadow-[0_24px_64px_rgba(2,6,23,0.78)]">
        {/* 顶部鎏金细线 */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-amber-300/90 to-transparent"
          aria-hidden
        />

        {/* 顶部紧凑标题栏 */}
        <header className="relative flex shrink-0 items-center justify-between gap-2 border-b border-amber-200/15 px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <h2
              className={`shrink-0 bg-clip-text font-display text-base font-black tracking-[0.14em] text-transparent sm:text-lg ${
                won
                  ? 'bg-gradient-to-b from-amber-50 via-amber-200 to-amber-500'
                  : 'bg-gradient-to-b from-slate-100 via-slate-300 to-slate-500'
              }`}
              data-testid="battle-result-title"
            >
              {won ? '战斗大捷' : '惜败而归'}
            </h2>
            <div className="flex items-center gap-0.5" data-testid="battle-stars" data-stars={litStars}>
              {[0, 1, 2].map((index) => {
                const lit = index < litStars;
                return (
                  <span
                    key={index}
                    className={`battle-star-pop inline-block text-sm leading-none ${
                      lit ? 'text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.75)]' : 'text-slate-600/70'
                    }`}
                    style={{ animationDelay: `${100 + index * 110}ms` }}
                    data-testid={`battle-star-${index + 1}`}
                    data-lit={lit ? 'true' : 'false'}
                    aria-hidden
                  >
                    ★
                  </span>
                );
              })}
              <span className="sr-only">获得 {litStars} / 3 星</span>
            </div>
          </div>

          <div className="flex min-w-0 items-center gap-1.5 text-[10px] text-amber-200/80">
            <span className="truncate">
              {session.chapterName} · {session.stageName}
            </span>
            <span className="shrink-0 rounded bg-white/10 px-1.5 py-px text-[9px] font-semibold text-amber-100">
              {safeDifficultyLabel(session.difficulty)}
            </span>
          </div>
        </header>

        {/* 中部内容区：总览模式（左 MVP 尊享 + 右战利品摘要） / 统计模式（双方完整战报） */}
        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-2.5 sm:p-3">
          {!showStats ? (
            <div className="grid grid-cols-[126px_1fr] gap-2.5 sm:grid-cols-[148px_1fr] sm:gap-3">
              {mvp ? (
                <MvpVipShowcase mvp={mvp} templateId={mvpTemplateId} won={won} />
              ) : (
                <div className="flex min-h-[140px] items-center justify-center rounded-xl border border-white/10 bg-ink-950/50 text-xs text-mist-400">
                  暂无 MVP 数据
                </div>
              )}

              <div className="flex min-w-0 flex-col justify-between gap-2">
                <div className="space-y-1.5">
                  <div className="text-[11px] text-amber-100/75" data-testid="battle-result-subtitle">
                    {won ? '星穹战线告捷，战利品已收入行囊' : '胜败兵家常事，调整阵型再战'}
                  </div>
                  {isCampaign ? (
                    <div
                      className="rounded-lg border border-amber-200/15 bg-amber-300/[0.05] px-2.5 py-1 text-[10px] leading-snug text-amber-100/75"
                      data-testid="battle-star-rule"
                    >
                      评星：0阵亡=3★ · 1阵亡=2★ · 2+阵亡=1★
                      {typeof starsDelta === 'number' && starsDelta > 0
                        ? ` · 本次新增 +${starsDelta}★`
                        : ''}
                      {conditionResults && conditionResults.length > 0 && !allConditionsMet
                        ? ' · 特殊条件未达成'
                        : ''}
                    </div>
                  ) : null}
                  {conditionResults && conditionResults.length > 0 ? (
                    <div
                      className="space-y-0.5 rounded-lg border border-amber-200/20 bg-ink-950/45 px-2.5 py-1.5"
                      data-testid="battle-condition-results"
                    >
                      <div className="text-[10px] font-bold tracking-wide text-amber-200/90">
                        特殊通关条件
                      </div>
                      {conditionResults.map((item) => (
                        <div
                          key={item.conditionId}
                          className={`text-[10px] leading-snug ${
                            item.met ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {item.met ? '已达成' : '未达成'} · {item.description}（{item.actual}）
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {/* 战局精简数据条 */}
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded-lg border border-white/10 bg-ink-950/55 px-2.5 py-1.5 text-[10px] font-semibold text-amber-100/85">
                    <span data-testid="battle-total-rounds">
                      激战 <b className="tabular text-amber-200">{summary.roundsPlayed}</b> 回合
                    </span>
                    <span className="h-2.5 w-px bg-amber-200/20" aria-hidden />
                    <span>
                      出手 <b className="tabular text-amber-200">{totalActions}</b> 次
                    </span>
                    <span className="h-2.5 w-px bg-amber-200/20" aria-hidden />
                    <span data-testid="battle-survivors">
                      存活 <b className="tabular text-emerald-300">{playerAlive}/{players.length}</b> :{' '}
                      <b className="tabular text-rose-300">{enemyAlive}/{enemies.length}</b>
                    </span>
                  </div>

                  {/* 战利品条 */}
                  {rewardText ? (
                    <div
                      className="flex items-center gap-1.5 rounded-lg border border-amber-300/25 bg-amber-300/[0.08] px-2.5 py-1.5 text-[11px] font-bold text-amber-100"
                      data-testid="battle-rewards"
                    >
                      <span className="shrink-0 rounded bg-amber-300/20 px-1.5 py-px text-[9px] font-black tracking-wider text-amber-300">
                        战利品
                      </span>
                      <span className="truncate">{rewardText}</span>
                    </div>
                  ) : null}
                </div>

                {/* 本场我方简要输出排行 Top 3 预览 */}
                <div className="rounded-lg border border-white/10 bg-ink-950/40 px-2 py-1.5">
                  <div className="mb-1 flex items-center justify-between text-[9px] font-bold text-mist-300">
                    <span>我方输出速览</span>
                    <button
                      type="button"
                      onClick={() => setShowStats(true)}
                      className="text-amber-300 underline-offset-2 hover:underline"
                    >
                      查看完整统计 ›
                    </button>
                  </div>
                  <div className="space-y-1">
                    {players.slice(0, 3).map((unit) => {
                      const pct = maxima.dealt > 0 ? Math.max(unit.damageDealt > 0 ? 6 : 0, Math.round((unit.damageDealt / maxima.dealt) * 100)) : 0;
                      return (
                        <div key={unit.id} className="flex items-center gap-1.5 text-[10px]">
                          <span className="w-12 shrink-0 truncate font-semibold text-mist-100">
                            {unit.name}
                          </span>
                          <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="w-9 shrink-0 text-right font-semibold tabular-nums text-amber-200">
                            {formatCompactNumber(unit.damageDealt)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div data-testid="battle-stats-player">
                  <div className="mb-1 flex items-center gap-1.5 px-1 text-[10px] font-black tracking-widest text-emerald-200/90">
                    <span className="h-px flex-1 bg-gradient-to-r from-transparent to-emerald-300/40" aria-hidden />
                    我方战将
                    <span className="h-px flex-1 bg-gradient-to-l from-transparent to-emerald-300/40" aria-hidden />
                  </div>
                  <div className="space-y-0.5">
                    {players.map((unit) => (
                      <UnitStatRow
                        key={unit.id}
                        unit={unit}
                        isMvp={mvp?.unit.id === unit.id}
                        maxima={maxima}
                      />
                    ))}
                  </div>
                </div>
                <div data-testid="battle-stats-enemy">
                  <div className="mb-1 flex items-center gap-1.5 px-1 text-[10px] font-black tracking-widest text-rose-200/90">
                    <span className="h-px flex-1 bg-gradient-to-r from-transparent to-rose-300/40" aria-hidden />
                    敌方阵容
                    <span className="h-px flex-1 bg-gradient-to-l from-transparent to-rose-300/40" aria-hidden />
                  </div>
                  <div className="space-y-0.5">
                    {enemies.map((unit) => (
                      <UnitStatRow key={unit.id} unit={unit} isMvp={false} maxima={maxima} />
                    ))}
                  </div>
                </div>
              </div>
              <div className="text-center text-[9px] tracking-wider text-amber-200/45">
                战报编号 {session.replayId ? session.replayId.slice(0, 8) : '未留存'} · 战报已归档
              </div>
            </div>
          )}
        </div>

        {/* 底部手游紧凑操作条：左侧辅助小按钮，右侧默认高亮主操作 */}
        <footer className="relative flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-t border-amber-200/15 bg-slate-950/60 px-2.5 py-2 sm:px-3">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setShowStats((prev) => !prev)}
              className={`${secondaryBtn} ${showStats ? 'border-amber-300/70 bg-amber-300/20 text-amber-200' : ''}`}
              data-testid="battle-stats-toggle-btn"
            >
              <BarChart3 size={12} aria-hidden="true" />
              {showStats ? '返回总览' : '战斗统计'}
            </button>
            <button
              type="button"
              onClick={onReplay}
              disabled={busy}
              className={secondaryBtn}
              data-testid="battle-replay-btn"
            >
              <RotateCcw size={11} aria-hidden="true" />
              回放
            </button>
            {isCampaign && canNext ? (
              <button
                type="button"
                onClick={onRetry}
                disabled={busy}
                className={secondaryBtn}
                data-testid="battle-retry-btn"
              >
                <Swords size={11} aria-hidden="true" />
                再战
              </button>
            ) : null}
            {isCampaign ? (
              <button
                type="button"
                onClick={onReturnCampaign}
                disabled={busy}
                className={secondaryBtn}
                data-testid="battle-return-campaign-btn"
              >
                <Map size={11} aria-hidden="true" />
                征战
              </button>
            ) : null}
            <button
              type="button"
              onClick={onReturnCapital}
              disabled={busy}
              className={secondaryBtn}
              data-testid="battle-return-capital-btn"
            >
              <Home size={11} aria-hidden="true" />
              主城
            </button>
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            {canNext ? (
              <button
                type="button"
                onClick={onNext}
                disabled={busy}
                className={primaryBtn}
                data-testid="battle-next-btn"
              >
                <span>{busy ? '进军中…' : '继续下一关'}</span>
                <ChevronRight size={14} strokeWidth={2.5} aria-hidden="true" />
              </button>
            ) : isCampaign ? (
              <button
                type="button"
                onClick={onRetry}
                disabled={busy}
                className={primaryBtn}
                data-testid="battle-retry-btn"
              >
                <Swords size={12} aria-hidden="true" />
                <span>{busy ? '演算中…' : '再战一次'}</span>
              </button>
            ) : isGrave ? (
              <button
                type="button"
                onClick={onReturnCampaign}
                disabled={busy}
                className={primaryBtn}
                data-testid="battle-return-grave-btn"
              >
                <Map size={12} aria-hidden="true" />
                <span>返回地宫</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onReturnCapital}
                disabled={busy}
                className={primaryBtn}
              >
                <span>返回主城</span>
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
