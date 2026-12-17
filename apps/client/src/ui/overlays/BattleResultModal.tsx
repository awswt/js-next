import type { ReactElement } from 'react';
import type { BattleSession } from '../../stores/campaign-store';
import { computeUnitStats, type UnitBattleStats } from '../../battle/playback';
import { formatRewards } from '../../lib/format';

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

const DIFFICULTY_LABEL: Record<string, string> = {
  NORMAL: '普通',
  ELITE: '精英',
  BOSS: '首领',
};

function safeDifficultyLabel(difficulty: string): string {
  return DIFFICULTY_LABEL[difficulty] ?? difficulty;
}

interface StatBarProps {
  label: string;
  value: number;
  max: number;
  barClass: string;
  textClass: string;
}

function StatBar({ label, value, max, barClass, textClass }: StatBarProps): ReactElement {
  const pct = max > 0 ? Math.max(value > 0 ? 4 : 0, Math.round((value / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-1.5">
      <span className={`w-3 shrink-0 text-[10px] font-bold ${textClass}`}>{label}</span>
      <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full rounded-full ${barClass}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-10 shrink-0 text-right text-[10px] font-semibold tabular-nums text-amber-50/85">
        {value}
      </span>
    </div>
  );
}

function UnitStatRow({ unit, maxima }: { unit: UnitBattleStats; maxima: { dealt: number; heal: number; taken: number } }): ReactElement {
  const isPlayer = unit.side === 'PLAYER';
  return (
    <div
      className="grid grid-cols-[minmax(0,4.2rem)_1fr] items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-white/[0.04]"
      data-testid={`unit-stat-${unit.id}`}
      data-side={unit.side}
    >
      <div className="flex items-center gap-1.5 overflow-hidden">
        <span
          className={`h-1.5 w-1.5 shrink-0 rounded-full ${isPlayer ? 'bg-emerald-300' : 'bg-rose-400'} ${unit.alive ? '' : 'opacity-40'}`}
          aria-hidden
        />
        <span
          className={`truncate text-xs font-bold ${isPlayer ? 'text-amber-50' : 'text-rose-100/90'} ${unit.alive ? '' : 'opacity-50'}`}
        >
          {unit.name}
        </span>
      </div>
      <div className="flex flex-col gap-0.5">
        <StatBar label="伤" value={unit.damageDealt} max={maxima.dealt} barClass="bg-gradient-to-r from-amber-500 to-amber-300" textClass="text-amber-300" />
        <StatBar label="疗" value={unit.healingDone} max={maxima.heal} barClass="bg-gradient-to-r from-teal-500 to-emerald-300" textClass="text-emerald-300" />
        <StatBar label="承" value={unit.damageTaken} max={maxima.taken} barClass="bg-gradient-to-r from-rose-600 to-orange-400" textClass="text-rose-300" />
      </div>
    </div>
  );
}

/**
 * Phase 4 战斗结算面板：
 * - 显示权威 BattleReport.summary 的胜负 / 星级 / 回合数 / 奖励；
 * - 从 BattleReport.rounds 汇总每位单位的输出、治疗、承伤数据条；
 * - 提供 回放战报 / 再战一次 / 下一关 / 返回征战 / 返回主城。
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
  const { report, won, stars } = session;
  const summary = report.summary;
  const units = computeUnitStats(report);
  const players = units.filter((unit) => unit.side === 'PLAYER');
  const enemies = units.filter((unit) => unit.side === 'ENEMY');
  const maxima = {
    dealt: Math.max(1, ...units.map((unit) => unit.damageDealt)),
    heal: Math.max(1, ...units.map((unit) => unit.healingDone)),
    taken: Math.max(1, ...units.map((unit) => unit.damageTaken)),
  };
  const playerAlive = players.filter((unit) => unit.alive).length;
  const enemyAlive = enemies.filter((unit) => unit.alive).length;
  const totalActions = report.rounds.reduce((sum, round) => sum + round.actions.length, 0);
  const isCampaign = session.source === 'campaign';
  const canNext = isCampaign && won && session.nextStageId !== null;
  const rewardText = formatRewards(session.rewards);
  const litStars = won ? Math.max(0, Math.min(3, stars)) : 0;
  const primaryBtn =
    'inline-flex h-12 items-center justify-center gap-2 rounded-full border border-amber-200/60 bg-gradient-to-b from-amber-300 via-amber-400 to-amber-600 px-5 text-sm font-black tracking-wide text-slate-950 shadow-[0_6px_18px_rgba(245,158,11,0.32)] hover:brightness-110 active:scale-95 disabled:cursor-default disabled:opacity-45';
  const ghostBtn =
    'inline-flex h-12 items-center justify-center gap-2 rounded-full border border-amber-200/30 bg-white/[0.06] px-5 text-sm font-bold tracking-wide text-amber-50 hover:bg-white/[0.12] active:scale-95 disabled:cursor-default disabled:opacity-45';

  return (
    <div
      className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-2 backdrop-blur-[3px] sm:p-4"
      data-testid="battle-result"
      role="dialog"
      aria-modal="true"
      aria-label={won ? '战斗胜利结算' : '战斗失败结算'}
      data-outcome={won ? 'won' : 'lost'}
      data-stars={litStars}
      data-replay-id={session.replayId ?? ''}
    >
      <div className="battle-result-enter relative flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-amber-200/30 bg-gradient-to-b from-[#18213a] via-[#0e1528] to-[#0a101e] shadow-[0_30px_90px_rgba(2,6,23,0.75)]">
        {/* 顶部鎏金描边 */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-amber-300/90 to-transparent"
          aria-hidden
        />
        {/* 胜捷背后的柔光 */}
        {won ? (
          <div
            className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[34rem] max-w-full -translate-x-1/2 rounded-full opacity-60 blur-3xl"
            style={{ background: 'radial-gradient(ellipse at center, rgba(251,191,36,0.5), transparent 70%)' }}
            aria-hidden
          />
        ) : null}

        {/* 头部 */}
        <div className="relative shrink-0 px-4 pb-2 pt-3 text-center sm:px-6 sm:pt-4">
          <div className="text-[10px] font-semibold uppercase tracking-[0.32em] text-amber-200/70 sm:text-[11px]">
            {session.chapterName} · {session.stageName}
            <span className="ml-2 rounded-sm bg-white/10 px-1.5 py-0.5 text-[10px] tracking-[0.16em] text-amber-100/85">
              {safeDifficultyLabel(session.difficulty)}
            </span>
          </div>
          <h2
            className={`mt-0.5 bg-clip-text text-3xl font-black tracking-[0.18em] text-transparent sm:text-4xl ${
              won
                ? 'bg-gradient-to-b from-amber-50 via-amber-200 to-amber-500 drop-shadow-[0_2px_12px_rgba(251,191,36,0.35)]'
                : 'bg-gradient-to-b from-slate-100 via-slate-300 to-slate-500'
            }`}
            data-testid="battle-result-title"
          >
            {won ? '战斗大捷' : '惜败而归'}
          </h2>
          <div className="mt-0.5 text-xs text-amber-100/70" data-testid="battle-result-subtitle">
            {won ? '星穹战线告捷 · 战利品已收入行囊' : '胜败兵家常事 · 整军再战可期'}
          </div>

          {/* 星级 */}
          <div className="mt-1.5 flex items-center justify-center gap-3" data-testid="battle-stars" data-stars={litStars}>
            {[0, 1, 2].map((index) => {
              const lit = index < litStars;
              return (
                <span
                  key={index}
                  className={`battle-star-pop inline-block text-2xl leading-none sm:text-3xl ${
                    lit ? 'text-amber-300 drop-shadow-[0_0_12px_rgba(251,191,36,0.75)]' : 'text-slate-600/70'
                  }`}
                  style={{ animationDelay: `${120 + index * 140}ms` }}
                  data-testid={`battle-star-${index + 1}`}
                  data-lit={lit ? 'true' : 'false'}
                  aria-hidden
                >
                  ★
                </span>
              );
            })}
            <span className="sr-only">
              获得 {litStars} / 3 星
            </span>
          </div>

          {/* 摘要指标 */}
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] font-semibold text-amber-100/85 sm:text-xs">
            <span data-testid="battle-total-rounds">
              激战 <b className="text-amber-200">{summary.roundsPlayed}</b> 回合
            </span>
            <span className="h-3 w-px bg-amber-200/25" aria-hidden />
            <span>
              动作 <b className="text-amber-200">{totalActions}</b> 次
            </span>
            <span className="h-3 w-px bg-amber-200/25" aria-hidden />
            <span data-testid="battle-survivors">
              我方存活 <b className="text-emerald-300">{playerAlive}/{players.length}</b> · 敌方存活{' '}
              <b className="text-rose-300">{enemyAlive}/{enemies.length}</b>
            </span>
          </div>
        </div>

        {/* 可滚动中部：战利品 + 战报数据 */}
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-2 sm:px-5">
          {rewardText ? (
            <div
              className="mx-auto mb-2 flex max-w-2xl items-center justify-center gap-2 rounded-full border border-amber-200/25 bg-amber-300/[0.08] px-4 py-1.5 text-xs font-bold text-amber-100"
              data-testid="battle-rewards"
            >
              <span className="text-[10px] font-black tracking-[0.28em] text-amber-300">战利品</span>
              <span className="truncate">{rewardText}</span>
            </div>
          ) : null}

          <div className="mx-auto grid max-w-2xl grid-cols-1 gap-x-5 gap-y-1 sm:grid-cols-2">
            <div data-testid="battle-stats-player">
              <div className="mb-0.5 flex items-center gap-2 px-1.5 text-[10px] font-black tracking-[0.3em] text-emerald-200/85">
                <span className="h-px flex-1 bg-gradient-to-r from-transparent to-emerald-300/40" aria-hidden />
                我方战将
                <span className="h-px flex-1 bg-gradient-to-l from-transparent to-emerald-300/40" aria-hidden />
              </div>
              {players.map((unit) => (
                <UnitStatRow key={unit.id} unit={unit} maxima={maxima} />
              ))}
            </div>
            <div data-testid="battle-stats-enemy">
              <div className="mb-0.5 flex items-center gap-2 px-1.5 text-[10px] font-black tracking-[0.3em] text-rose-200/85">
                <span className="h-px flex-1 bg-gradient-to-r from-transparent to-rose-300/40" aria-hidden />
                敌方阵容
                <span className="h-px flex-1 bg-gradient-to-l from-transparent to-rose-300/40" aria-hidden />
              </div>
              {enemies.map((unit) => (
                <UnitStatRow key={unit.id} unit={unit} maxima={maxima} />
              ))}
            </div>
          </div>
          <div className="mt-1 text-center text-[10px] tracking-[0.2em] text-amber-200/45">
            战报编号 {session.replayId ? session.replayId.slice(0, 8) : '未留存'} · 数据源自权威服务端回放
          </div>
        </div>

        {/* 底部操作区（固定可见，不随内容滚动） */}
        <div className="relative shrink-0 border-t border-amber-200/15 bg-slate-950/55 px-3 py-2.5 sm:px-5 sm:py-3">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button type="button" onClick={onReplay} disabled={busy} className={ghostBtn} data-testid="battle-replay-btn">
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden>
                <path d="M12 5V1L7 6l5 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z" />
              </svg>
              回放战报
            </button>
            {isCampaign ? (
              <button type="button" onClick={onRetry} disabled={busy} className={ghostBtn} data-testid="battle-retry-btn">
                {busy ? '演算中…' : '再战一次'}
              </button>
            ) : null}
            {canNext ? (
              <button type="button" onClick={onNext} disabled={busy} className={primaryBtn} data-testid="battle-next-btn">
                {busy ? '演算中…' : '下一关'}
                <span aria-hidden>›</span>
              </button>
            ) : null}
            {isCampaign ? (
              <button
                type="button"
                onClick={onReturnCampaign}
                disabled={busy}
                className={canNext ? ghostBtn : primaryBtn}
                data-testid="battle-return-campaign-btn"
              >
                返回征战
              </button>
            ) : null}
            <button
              type="button"
              onClick={onReturnCapital}
              disabled={busy}
              className={canNext || (isCampaign && won) ? ghostBtn : primaryBtn}
              data-testid="battle-return-capital-btn"
            >
              返回主城
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
