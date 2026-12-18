import type { ReactElement } from 'react';
import type { BattleSession } from '../../stores/campaign-store';
import {
  DIRECTOR_SPEEDS,
  type DirectorFrame,
  type DirectorSpeed,
  type DirectorStatus,
} from '../../scenes/battle/battle-director';

export interface BattleHudProps {
  session: Pick<BattleSession, 'chapterName' | 'stageName' | 'won'>;
  frame: DirectorFrame;
  totalActions: number;
  status: DirectorStatus;
  speed: DirectorSpeed;
  ready: boolean;
  onSpeed: (speed: DirectorSpeed) => void;
  onTogglePause: () => void;
  onSkip: () => void;
}

function phaseLabel(frame: DirectorFrame): string {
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

/**
 * 移动端横屏紧凑战斗 HUD（640×360 零遮挡、零互撞）：
 * - 顶栏严格单行（高 32px）：左回合铭牌、中双方血量天平、右暂停/倍速/跳过；
 * - 底栏贴底单行轻量招式条（高 26px），绝不遮挡 3D 战场与英雄。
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
  const phase = phaseLabel(frame);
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
      className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between select-none font-sans text-amber-50 hud-safe"
      data-testid="battle-hud"
      data-round={frame.round}
      data-phase={phase}
      data-status={status}
      data-speed={speed}
      data-action-index={frame.actionIndex}
      data-terminal={frame.isTerminal ? 'true' : 'false'}
    >
      {/* 绝技暗场聚光氛围 */}
      {frame.isUltimate && !finished ? (
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse at 50% 48%, rgba(255,214,130,0.08) 0%, rgba(2,6,23,0) 46%, rgba(2,6,23,0.58) 100%)',
          }}
          aria-hidden
          data-testid="battle-ultimate-veil"
        />
      ) : null}

      {/* 顶部单行通栏：左回合 + 中血量天平 + 右控制组 */}
      <header className="relative z-10 flex shrink-0 items-center justify-between gap-2 bg-gradient-to-b from-[#070d1a]/88 via-[#070d1a]/48 to-transparent px-2.5 pb-2 pt-1.5 sm:px-4 sm:pt-2.5">
        {/* 左：回合 + 关卡 */}
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className="battle-hud-shadow shrink-0 font-display text-sm font-black tracking-wide text-gold-200 sm:text-base"
            data-testid="battle-round-label"
          >
            {frame.actionIndex < 0 ? '列阵' : `第${frame.round}回合`}
          </span>
          <span
            className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-black tracking-wider"
            style={
              phase === '绝技'
                ? { background: 'linear-gradient(180deg, #fde047 0%, #f59e0b 100%)', color: '#0f172a', boxShadow: '0 0 10px rgba(251,191,36,0.55)' }
                : phase === '终局'
                  ? { background: '#e11d48', color: '#fffbeb' }
                  : { background: 'rgba(15, 23, 42, 0.85)', color: '#fef3c7', border: '1px solid rgba(253, 230, 138, 0.3)' }
            }
            data-testid="battle-phase-label"
          >
            {phase}
          </span>
          <span className="hidden truncate text-[10px] text-amber-100/70 md:inline">
            {session.chapterName} · {session.stageName}
          </span>
        </div>

        {/* 中：纤细双方血量天平（全分辨率常驻零遮挡） */}
        <div className="flex w-[148px] shrink-0 flex-col gap-0.5 sm:w-[210px] lg:w-[260px]">
          <div className="flex items-center justify-between text-[9px] font-bold tracking-wider text-amber-100/90">
            <span className="tabular text-jade-300">我 {playerPct}%</span>
            <span className="tabular text-rose-300">敌 {enemyPct}%</span>
          </div>
          <div className="flex h-2 w-full items-center gap-1" data-testid="battle-hp-balance">
            <div className="relative h-full flex-1 overflow-hidden rounded-l-full bg-[#091224] ring-1 ring-jade-300/35">
              <div
                className="absolute bottom-0 right-0 top-0 rounded-l-full transition-[width] duration-200"
                style={{
                  width: `${playerPct}%`,
                  background: 'linear-gradient(270deg, #6ee7b7 0%, #14b8a6 55%, #0ea5e9 100%)',
                  boxShadow: '0 0 8px rgba(45, 212, 191, 0.55)',
                }}
                data-testid="battle-hp-player"
              />
            </div>
            <span className="h-3 w-[2px] rotate-12 bg-gold-200" aria-hidden />
            <div className="relative h-full flex-1 overflow-hidden rounded-r-full bg-[#091224] ring-1 ring-cinnabar-400/35">
              <div
                className="absolute bottom-0 left-0 top-0 rounded-r-full transition-[width] duration-200"
                style={{
                  width: `${enemyPct}%`,
                  background: 'linear-gradient(90deg, #f43f5e 0%, #fb7185 55%, #fbbf24 100%)',
                  boxShadow: '0 0 8px rgba(244, 63, 94, 0.55)',
                }}
                data-testid="battle-hp-enemy"
              />
            </div>
          </div>
        </div>

        {/* 右：紧凑控制组（30px 高度，单行绝不压住血条） */}
        <div className="pointer-events-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
          <button
            type="button"
            onClick={onTogglePause}
            disabled={finished}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-amber-200/35 bg-slate-950/75 text-amber-100 hover:bg-slate-900 active:scale-95 disabled:opacity-40 sm:h-8 sm:w-8"
            aria-label={paused ? '继续播放' : '暂停播放'}
            data-testid="battle-pause-btn"
            data-paused={paused ? 'true' : 'false'}
          >
            {paused ? (
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden>
                <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden>
                <rect x="6" y="5" width="4" height="14" rx="1" />
                <rect x="14" y="5" width="4" height="14" rx="1" />
              </svg>
            )}
          </button>

          <div
            className="flex items-center rounded-md border border-amber-200/30 bg-slate-950/75 p-0.5"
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
                  className="h-6 min-w-[26px] rounded px-1.5 text-[10px] font-black active:scale-95 sm:h-7 sm:min-w-[30px] sm:text-xs"
                  style={
                    active
                      ? {
                          background: 'linear-gradient(180deg, #fef08a 0%, #eab308 100%)',
                          color: '#111827',
                          boxShadow: '0 0 10px rgba(250, 204, 21, 0.5)',
                        }
                      : { color: 'rgba(254, 243, 199, 0.78)' }
                  }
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
            className="gold-cta h-7 rounded-md px-2.5 text-[11px] font-black tracking-wider text-slate-950 active:scale-95 disabled:opacity-40 sm:h-8 sm:px-3 sm:text-xs"
            data-testid="battle-skip-btn"
          >
            跳过
          </button>
        </div>
      </header>

      {/* 暂停提示 */}
      {paused ? (
        <div
          className="battle-caption-enter self-center rounded-full border border-amber-200/45 bg-slate-950/82 px-4 py-1 text-xs font-bold tracking-[0.24em] text-amber-100 shadow-xl"
          data-testid="battle-paused-banner"
        >
          已暂停
        </div>
      ) : null}

      {/* 底部极简单行动态招式播报条（贴底不挡英雄） */}
      <footer className="relative z-10 flex shrink-0 items-center justify-center bg-gradient-to-t from-[#060b16]/85 via-[#060b16]/35 to-transparent px-3 pb-1.5 pt-2 sm:pb-2.5">
        <div
          className="flex max-w-full items-center gap-2 rounded-full border border-gold-300/25 bg-ink-950/72 px-3 py-1 text-[11px] shadow-lg backdrop-blur-sm sm:text-xs"
          data-testid="battle-caption"
        >
          {frame.actionIndex < 0 ? (
            <span className="font-semibold tracking-wider text-gold-200">
              双方列阵 · 战局即启
            </span>
          ) : caption ? (
            <>
              <span
                className="shrink-0 rounded px-1.5 py-px text-[9px] font-black"
                style={
                  caption.tone === 'ultimate'
                    ? { background: 'linear-gradient(180deg, #fde047 0%, #f59e0b 100%)', color: '#0f172a' }
                    : caption.tone === 'stun'
                      ? { background: 'rgba(56, 189, 248, 0.3)', color: '#bae6fd' }
                      : { background: 'rgba(255, 255, 255, 0.14)', color: '#fef3c7' }
                }
              >
                {caption.tone === 'ultimate' ? '奥义' : caption.tone === 'stun' ? '受阻' : '出招'}
              </span>
              <span className="truncate font-bold text-amber-50">{caption.headline}</span>
              {caption.detail ? (
                <span className="hidden truncate text-amber-100/75 sm:inline">{caption.detail}</span>
              ) : null}
              <span className="tabular shrink-0 text-[10px] text-amber-200/60">
                {Math.min(frame.actionIndex + 1, totalActions)}/{totalActions}
              </span>
            </>
          ) : null}
        </div>
      </footer>

      {/* 首帧加载遮罩 */}
      {!ready ? (
        <div
          className="pointer-events-auto absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-[#0a1222]"
          data-testid="battle-stage-loading"
        >
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-amber-200/20 border-t-amber-300" />
          <span className="text-xs font-bold tracking-[0.26em] text-amber-100/85">布阵开战中…</span>
        </div>
      ) : null}
    </div>
  );
}
