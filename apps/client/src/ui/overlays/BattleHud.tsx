import type { ReactElement } from 'react';
import type { BattleSession } from '../../stores/campaign-store';
import {
  DIRECTOR_SPEEDS,
  type DirectorFrame,
  type DirectorSpeed,
  type DirectorStatus,
} from '../../scenes/battle/battle-director';

export interface BattleHudProps {
  /** 只读取铭牌与胜负文案；征战/灵兽/神将榜/实时 PK 观战会话均满足此结构 */
  session: Pick<BattleSession, 'chapterName' | 'stageName' | 'won'>;
  frame: DirectorFrame;
  totalActions: number;
  status: DirectorStatus;
  speed: DirectorSpeed;
  /** 3D 舞台首帧就绪前显示加载幕布 */
  ready: boolean;
  onSpeed: (speed: DirectorSpeed) => void;
  onTogglePause: () => void;
  onSkip: () => void;
}

function phaseLabel(frame: DirectorFrame, totalActions: number): string {
  if (frame.actionIndex < 0) return '列阵';
  if (frame.isTerminal) return '终局';
  if (!frame.action) return '列阵';
  switch (frame.action.actionType) {
    case 'ULTIMATE_SKILL':
      return '绝技';
    case 'STUN_SKIP':
      return '眩晕';
    case 'DEFEATED_BY_DOT':
      return '灼蚀';
    default:
      return '交锋';
  }
}

function toneTextClass(tone: 'normal' | 'ultimate' | 'stun'): string {
  if (tone === 'ultimate') return 'text-amber-300';
  if (tone === 'stun') return 'text-sky-300';
  return 'text-amber-100/75';
}

function toneTag(tone: 'normal' | 'ultimate' | 'stun'): string {
  if (tone === 'ultimate') return '绝技 · 奥义';
  if (tone === 'stun') return '眩晕 · 行动受阻';
  return '普通攻击';
}

/**
 * Phase 4 战斗回放 HUD（纯展示层）：
 * - 顶部：关卡铭牌 + 回合/阶段、双方血量天平、倍速（1x/2x/3x）/暂停/跳过控制；
 * - 底部：当前动作字幕与进度；
 * - 不做任何战斗演算，所有数值直接来自导演状态机的当前帧（即权威 BattleReport 的投影）。
 */
export function BattleHud({
  session,
  frame,
  totalActions,
  status,
  speed,
  ready,
  onSpeed,
  onTogglePause,
  onSkip,
}: BattleHudProps): ReactElement {
  const phase = phaseLabel(frame, totalActions);
  const vitals = Object.values(frame.vitals);
  let playerHp = 0;
  let playerMax = 0;
  let enemyHp = 0;
  let enemyMax = 0;
  for (const unit of vitals) {
    if (unit.side === 'PLAYER') {
      playerHp += unit.hp;
      playerMax += unit.maxHp;
    } else {
      enemyHp += unit.hp;
      enemyMax += unit.maxHp;
    }
  }
  const playerPct = playerMax > 0 ? Math.round((playerHp / playerMax) * 100) : 0;
  const enemyPct = enemyMax > 0 ? Math.round((enemyHp / enemyMax) * 100) : 0;
  const finished = status === 'finished';
  const paused = status === 'paused';
  const caption = frame.caption;

  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 select-none font-sans text-amber-50"
      data-testid="battle-hud"
      data-round={frame.round}
      data-phase={phase}
      data-status={status}
      data-speed={speed}
      data-action-index={frame.actionIndex}
      data-terminal={frame.isTerminal ? 'true' : 'false'}
    >
      {/* 顶部暗角渐变（静态，避免 backdrop 重排） */}
      <div
        className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-slate-950/85 via-slate-950/35 to-transparent"
        aria-hidden
      />
      {/* 底部字幕渐变 */}
      <div
        className="absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-transparent"
        aria-hidden
      />
      {/* 绝技帧暗场聚光（径向压暗四周） */}
      {frame.isUltimate && !finished ? (
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 50% 46%, rgba(255,214,130,0.10) 0%, rgba(2,6,23,0) 42%, rgba(2,6,23,0.55) 100%)',
          }}
          aria-hidden
          data-testid="battle-ultimate-veil"
        />
      ) : null}

      {/* 左上：关卡铭牌 */}
      <div className="absolute left-3 top-3 flex flex-col gap-0.5 sm:left-5 sm:top-4">
        <div className="battle-hud-shadow text-[10px] font-semibold uppercase tracking-[0.32em] text-amber-200/80 sm:text-[11px]">
          {session.chapterName} · {session.stageName}
        </div>
        <div className="flex items-baseline gap-2">
          <span
            className="battle-hud-shadow bg-gradient-to-b from-amber-50 via-amber-200 to-amber-400 bg-clip-text text-xl font-black tracking-wide text-transparent sm:text-2xl"
            data-testid="battle-round-label"
          >
            {frame.actionIndex < 0 ? '列阵待战' : `第 ${frame.round} 回合`}
          </span>
          <span
            className={`battle-hud-shadow rounded-sm px-1.5 py-0.5 text-[10px] font-bold tracking-[0.2em] sm:text-[11px] ${
              phase === '绝技'
                ? 'bg-amber-400/90 text-slate-950'
                : phase === '终局'
                  ? 'bg-rose-500/85 text-amber-50'
                  : 'bg-slate-900/70 text-amber-100/90 ring-1 ring-amber-200/25'
            }`}
            data-testid="battle-phase-label"
          >
            {phase}
          </span>
        </div>
      </div>

      {/* 顶部居中：双方血量天平 */}
      <div className="absolute left-1/2 top-3 hidden -translate-x-1/2 flex-col gap-1 sm:flex sm:top-4">
        <div className="flex items-center justify-between gap-3 text-[10px] font-bold tracking-[0.22em] text-amber-100/80">
          <span className="battle-hud-shadow">我方 {playerPct}%</span>
          <span className="battle-hud-shadow text-amber-200/60">灵脉天平</span>
          <span className="battle-hud-shadow">敌方 {enemyPct}%</span>
        </div>
        <div className="flex h-2 w-52 items-center gap-1 lg:w-64" data-testid="battle-hp-balance">
          <div className="relative h-full flex-1 overflow-hidden rounded-l-full bg-slate-900/75 ring-1 ring-amber-200/20">
            <div
              className="absolute inset-y-0 right-0 rounded-l-full bg-gradient-to-l from-emerald-300 via-teal-300 to-sky-400"
              style={{ width: `${playerPct}%` }}
              data-testid="battle-hp-player"
            />
          </div>
          <span className="h-3 w-[2px] rotate-12 bg-amber-200/80" aria-hidden />
          <div className="relative h-full flex-1 overflow-hidden rounded-r-full bg-slate-900/75 ring-1 ring-rose-200/20">
            <div
              className="absolute inset-y-0 left-0 rounded-r-full bg-gradient-to-r from-rose-500 via-orange-400 to-amber-300"
              style={{ width: `${enemyPct}%` }}
              data-testid="battle-hp-enemy"
            />
          </div>
        </div>
      </div>

      {/* 右上：回放控制 */}
      <div className="pointer-events-auto absolute right-3 top-3 flex items-center gap-1.5 sm:right-5 sm:top-4 sm:gap-2">
        <button
          type="button"
          onClick={onTogglePause}
          disabled={finished}
          className="flex h-12 w-12 items-center justify-center rounded-full border border-amber-200/35 bg-slate-950/65 text-amber-100 shadow-lg shadow-slate-950/40 backdrop-blur-sm hover:bg-slate-900/85 active:scale-95 disabled:cursor-default disabled:opacity-40"
          aria-label={paused ? '继续播放' : '暂停播放'}
          data-testid="battle-pause-btn"
          data-paused={paused ? 'true' : 'false'}
        >
          {paused ? (
            <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden>
              <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14z" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden>
              <rect x="6" y="5" width="4" height="14" rx="1" />
              <rect x="14" y="5" width="4" height="14" rx="1" />
            </svg>
          )}
        </button>

        <div
          className="flex items-center rounded-full border border-amber-200/30 bg-slate-950/65 p-1 shadow-lg shadow-slate-950/40 backdrop-blur-sm"
          role="group"
          aria-label="播放倍速"
        >
          {DIRECTOR_SPEEDS.map((item) => {
            const active = item === speed;
            return (
              <button
                key={item}
                type="button"
                onClick={() => onSpeed(item)}
                className={`h-12 w-12 rounded-full text-sm font-black tracking-wide active:scale-95 ${
                  active
                    ? 'bg-gradient-to-b from-amber-200 via-amber-300 to-amber-500 text-slate-950 shadow-[0_0_14px_rgba(251,191,36,0.45)]'
                    : 'text-amber-100/75 hover:bg-white/10 hover:text-amber-50'
                }`}
                aria-pressed={active}
                data-testid={`battle-speed-${item}`}
                data-active={active ? 'true' : 'false'}
              >
                {item}x
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onSkip}
          disabled={finished}
          className="relative h-12 overflow-hidden rounded-full border border-amber-200/60 bg-gradient-to-b from-amber-300 via-amber-400 to-amber-600 px-5 text-sm font-black tracking-[0.14em] text-slate-950 shadow-[0_6px_18px_rgba(245,158,11,0.35)] hover:brightness-110 active:scale-95 disabled:cursor-default disabled:opacity-40"
          data-testid="battle-skip-btn"
        >
          跳过终局
        </button>
      </div>

      {/* 暂停提示 */}
      {paused ? (
        <div
          className="battle-caption-enter absolute left-1/2 top-[28%] -translate-x-1/2 rounded-full border border-amber-200/40 bg-slate-950/75 px-5 py-2 text-sm font-bold tracking-[0.3em] text-amber-100 shadow-xl backdrop-blur-sm"
          data-testid="battle-paused-banner"
        >
          已暂停 · 点击 ▶ 继续
        </div>
      ) : null}

      {/* 底部：当前动作字幕 */}
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-1.5 px-4 pb-3 sm:pb-5">
        {frame.actionIndex < 0 ? (
          <div key="opening" className="battle-caption-enter flex flex-col items-center gap-1 text-center">
            <span className="battle-hud-shadow text-[11px] font-bold tracking-[0.4em] text-amber-200/80">
              两 军 列 阵
            </span>
            <span className="battle-hud-shadow bg-gradient-to-b from-amber-50 via-amber-200 to-amber-400 bg-clip-text text-xl font-black tracking-[0.14em] text-transparent sm:text-2xl">
              战鼓将起 · 灵脉共鸣
            </span>
          </div>
        ) : finished && !caption ? (
          <div key="terminal" className="battle-caption-enter flex flex-col items-center gap-1 text-center">
            <span className="battle-hud-shadow text-[11px] font-bold tracking-[0.4em] text-amber-200/80">
              终 局
            </span>
            <span className="battle-hud-shadow bg-gradient-to-b from-amber-50 via-amber-200 to-amber-400 bg-clip-text text-xl font-black tracking-[0.14em] text-transparent sm:text-2xl">
              {session.won ? '敌方阵线崩解 · 我方告捷' : '我方力竭 · 暂避锋芒'}
            </span>
          </div>
        ) : caption ? (
          <div
            key={`${frame.cursor}-${caption.headline}`}
            className="battle-caption-enter flex max-w-[92vw] flex-col items-center gap-0.5 text-center"
            data-testid="battle-caption"
          >
            <span
              className={`battle-hud-shadow text-[10px] font-bold tracking-[0.34em] sm:text-[11px] ${toneTextClass(caption.tone)}`}
            >
              {toneTag(caption.tone)}
            </span>
            <span className="battle-hud-shadow text-lg font-black tracking-wide text-amber-50 sm:text-2xl">
              {caption.headline}
            </span>
            <span className="battle-hud-shadow max-w-[86vw] truncate text-xs text-amber-100/85 sm:text-sm">
              {caption.detail}
            </span>
          </div>
        ) : null}
        <div
          className="battle-hud-shadow flex items-center gap-2 text-[10px] font-semibold tracking-[0.28em] text-amber-200/65 sm:text-[11px]"
          data-testid="battle-progress"
        >
          <span>
            动作 {Math.min(Math.max(frame.actionIndex + 1, 0), totalActions)} / {totalActions}
          </span>
          <span className="h-1 w-1 rounded-full bg-amber-200/50" aria-hidden />
          <span>{finished ? '回放完毕' : paused ? '已暂停' : `${speed}x 播放中`}</span>
        </div>
      </div>

      {/* 3D 舞台首帧就绪前的加载幕布 */}
      {!ready ? (
        <div
          className="pointer-events-auto absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-[#0b1220]"
          data-testid="battle-loading"
        >
          <div className="relative h-14 w-14">
            <div className="absolute inset-0 rounded-full border-2 border-amber-200/20" />
            <div className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-amber-300" />
          </div>
          <div className="text-sm font-bold tracking-[0.4em] text-amber-100/85">战场演算中</div>
          <div className="text-[11px] tracking-[0.24em] text-amber-200/50">
            {session.chapterName} · {session.stageName}
          </div>
        </div>
      ) : null}
    </div>
  );
}
