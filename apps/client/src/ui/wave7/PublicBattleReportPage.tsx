/**
 * 免登录公开战报回放页 `/battle/<reportId>?token=<shareToken>`（T7-C1）。
 * ref: PHASE-7-TASK-LIST §四 T7-C1 7. D 免登录 URL 回放页与 main.tsx 分流
 * 不依赖登录态（不读 auth/player 网络），仅通过分享 token 调公开脱敏回放接口。
 */
import { lazy, Suspense, useEffect, useState } from 'react';
import { PlayCircle, RotateCcw, Home, AlertTriangle } from 'lucide-react';
import type { BattleReport, ReportViewResponse } from '@js/shared';
import { wp15SocialApi } from '../../net/wp15-social-api';
import { openReportReplay } from '../panels/wp15/Wp15Shared';

const SpectateBattleOverlay = lazy(() =>
  import('../overlays/SpectateBattleOverlay').then((m) => ({ default: m.SpectateBattleOverlay })),
);

export interface PublicBattleTarget {
  reportId: string | null;
  token: string | null;
}

/** ref: T7-C1 7.D：从 /battle/<id>/?token=... 提取 reportId 与 token */
export function parsePublicBattleTarget(pathname: string, search: string): PublicBattleTarget {
  const match = /^\/battle\/([^/]+)\/?$/.exec(pathname);
  let reportId: string | null = null;
  if (match && match[1]) {
    try {
      reportId = decodeURIComponent(match[1]);
    } catch {
      reportId = match[1];
    }
  }
  const token = new URLSearchParams(search).get('token');
  return { reportId, token: token && token.trim().length > 0 ? token.trim() : null };
}

export type PublicBattleState =
  | { kind: 'loading' }
  | { kind: 'ok'; view: ReportViewResponse; report: BattleReport }
  | { kind: 'not_found'; detail: string }
  | { kind: 'error'; title: string; detail: string };

export interface PublicBattleDeps {
  viewReport: (reportId: string, token?: string) => Promise<ReportViewResponse>;
}

const DEFAULT_PUBLIC_DEPS: PublicBattleDeps = {
  viewReport: (reportId, token) => wp15SocialApi.viewReport(reportId, token),
};

/** 拉取公开回放并归一到页面状态（不抛异常）。ref: T7-C1 7.D 失败态中文提示 */
export async function loadPublicBattleReport(
  reportId: string | null,
  token: string | null,
  deps: PublicBattleDeps = DEFAULT_PUBLIC_DEPS,
): Promise<PublicBattleState> {
  if (!reportId) {
    return { kind: 'not_found', detail: '链接已过期或分享已取消，请联系分享者重新生成链接' };
  }
  try {
    // token 为 null 时也传空串走免登录公开接口（不带 Authorization）
    const response = await deps.viewReport(reportId, token ?? '');
    if (response.status === 'OK' && response.report) {
      return { kind: 'ok', view: response, report: response.report };
    }
    if (response.status === 'UNAVAILABLE' || response.status === 'EXPIRED') {
      return {
        kind: 'not_found',
        detail: '链接已过期或分享已取消，请联系分享者重新生成链接',
      };
    }
    if (response.status === 'INCOMPATIBLE') {
      return { kind: 'error', title: '查看战报出错', detail: response.message };
    }
    return { kind: 'not_found', detail: response.message };
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : '';
    if (message.includes('不存在') || message.includes('NOT_FOUND')) {
      return { kind: 'not_found', detail: '链接已过期或分享已取消，请联系分享者重新生成链接' };
    }
    return { kind: 'error', title: '查看战报出错', detail: '链接已过期或分享已取消，请联系分享者重新生成链接' };
  }
}

export interface PublicBattleReportViewProps {
  state: PublicBattleState;
  onPlay: (report: BattleReport, view: ReportViewResponse) => void;
  onReplay: () => void;
  onGoHome: () => void;
}

function goHome(): void {
  if (typeof window !== 'undefined' && window.location) {
    window.location.href = '/';
  }
}

export function PublicBattleReportView({ state, onPlay, onReplay, onGoHome }: PublicBattleReportViewProps) {
  return (
    <div className="flex min-h-screen w-full items-center justify-center bg-ink-950 px-4 py-8 text-mist-100">
      <div className="w-full max-w-[520px] rounded-2xl border border-gold-300/30 bg-ink-900/80 p-5">
        <h1 className="font-display text-[20px] font-semibold text-gold-100">将神 · 战报回放</h1>

        {state.kind === 'loading' ? (
          <p data-testid="public-report-loading" className="mt-4 text-[13px] text-mist-300">
            正在读取战报…
          </p>
        ) : null}

        {state.kind === 'not_found' ? (
          <div data-testid="public-report-error" className="mt-4 space-y-3">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-cinnabar-100">
              <AlertTriangle size={18} aria-hidden="true" />
              战报不存在
            </div>
            <p className="text-[12px] text-mist-300">{state.detail}</p>
            <button
              type="button"
              data-testid="public-report-home-btn"
              onClick={onGoHome}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-gold-300/45 bg-gold-300/14 px-4 text-[13px] font-semibold text-gold-100 transition-colors hover:border-gold-300/70"
            >
              <Home size={16} aria-hidden="true" />
              返回游戏首页
            </button>
          </div>
        ) : null}

        {state.kind === 'error' ? (
          <div data-testid="public-report-error" className="mt-4 space-y-3">
            <div className="flex items-center gap-2 text-[15px] font-semibold text-cinnabar-100">
              <AlertTriangle size={18} aria-hidden="true" />
              {state.title}
            </div>
            <p className="text-[12px] text-mist-300">{state.detail}</p>
            <button
              type="button"
              data-testid="public-report-home-btn"
              onClick={onGoHome}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-gold-300/45 bg-gold-300/14 px-4 text-[13px] font-semibold text-gold-100 transition-colors hover:border-gold-300/70"
            >
              <Home size={16} aria-hidden="true" />
              返回游戏首页
            </button>
          </div>
        ) : null}

        {state.kind === 'ok' ? (
          <div className="mt-4 space-y-3">
            <div className="rounded-xl border border-gold-300/20 bg-ink-950/50 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[12px] font-semibold ${
                    state.report.summary.winnerSide === 'PLAYER'
                      ? 'border-jade-300/40 bg-jade-400/14 text-jade-100'
                      : 'border-cinnabar-400/45 bg-cinnabar-500/16 text-cinnabar-100'
                  }`}
                >
                  {state.report.summary.winnerSide === 'PLAYER' ? '胜利' : '惜败'}
                </span>
                <span className="text-[13px] font-semibold text-mist-100">
                  {state.view.metadata.mode === 'PVP' ? '玩家切磋' : '关卡征战'}
                </span>
                <span className="ml-auto text-[12px] tabular-nums text-mist-300">
                  共 {state.report.summary.roundsPlayed} 回合
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-mist-300">
                <span>引擎 {state.view.metadata.currentEngineVersion} · 兼容</span>
                {state.view.metadata.ownerName ? (
                  <span>分享者 {state.view.metadata.ownerName}</span>
                ) : null}
                <span>已脱敏公开回放</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="public-report-play-btn"
                onClick={() => onPlay(state.report, state.view)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-gold-300/55 bg-gold-300/18 px-4 text-[13px] font-semibold text-gold-100 transition-colors hover:border-gold-300/80"
              >
                <PlayCircle size={17} aria-hidden="true" />
                播放战斗回放
              </button>
              <button
                type="button"
                data-testid="public-report-replay-btn"
                onClick={onReplay}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-4 text-[13px] font-semibold text-mist-100 transition-colors hover:border-gold-300/50"
              >
                <RotateCcw size={16} aria-hidden="true" />
                重新播放
              </button>
              <button
                type="button"
                data-testid="public-report-home-btn"
                onClick={onGoHome}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-4 text-[13px] font-semibold text-mist-100 transition-colors hover:border-gold-300/50"
              >
                <Home size={16} aria-hidden="true" />
                返回游戏首页
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function playPublicReport(report: BattleReport, view: ReportViewResponse): void {
  openReportReplay(report, {
    won: report.summary.winnerSide === 'PLAYER',
    title: '将神 · 战报回放',
    opponentName: view.metadata.ownerName ?? '对手',
  });
}

export interface PublicBattleReportPageProps {
  /** 测试注入：缺省读 window.location。 */
  pathname?: string;
  search?: string;
  deps?: PublicBattleDeps;
  /** 测试注入初始状态（SSR 不跑 effect 时直接渲染结果态）。 */
  initialState?: PublicBattleState;
}

export function PublicBattleReportPage({
  pathname,
  search,
  deps = DEFAULT_PUBLIC_DEPS,
  initialState,
}: PublicBattleReportPageProps = {}) {
  const resolvedPathname =
    pathname ?? (typeof window !== 'undefined' && window.location ? window.location.pathname : '');
  const resolvedSearch =
    search ?? (typeof window !== 'undefined' && window.location ? window.location.search : '');
  const target = parsePublicBattleTarget(resolvedPathname, resolvedSearch);
  const [state, setState] = useState<PublicBattleState>(initialState ?? { kind: 'loading' });

  useEffect(() => {
    if (initialState) return;
    let active = true;
    void loadPublicBattleReport(target.reportId, target.token, deps).then((next) => {
      if (active) setState(next);
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedPathname, resolvedSearch, initialState]);

  const handlePlay = (report: BattleReport, view: ReportViewResponse) => {
    playPublicReport(report, view);
  };

  const handleReplay = () => {
    if (state.kind === 'ok') playPublicReport(state.report, state.view);
  };

  return (
    <>
      <PublicBattleReportView
        state={state}
        onPlay={handlePlay}
        onReplay={handleReplay}
        onGoHome={goHome}
      />
      <Suspense fallback={null}>
        <SpectateBattleOverlay />
      </Suspense>
    </>
  );
}
