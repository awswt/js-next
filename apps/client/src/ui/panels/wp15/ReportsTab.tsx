import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Eye,
  Heart,
  Link2,
  PlayCircle,
  RefreshCw,
  Share2,
} from 'lucide-react';
import type {
  ReportListResponse,
  ReportScope,
  ReportShareResponse,
  ReportSummary,
  ReportViewResponse,
} from '@js/shared';
import { formatDateTime } from '../../../lib/format';
import { wp15SocialApi } from '../../../net/wp15-social-api';
import { useUiStore } from '../../../stores/ui-store';
import { BattleReportView } from '../../phase5/BattleReportView';
import { SealButton } from '../../kit';
import { errorMessage, openReportReplay, Wp15Card, Wp15StatusPill } from './Wp15Shared';
import { ReportManagerSection } from './ReportManagerSection';

const SCOPES: ReadonlyArray<{ key: ReportScope; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'mine', label: '我的战报' },
  { key: 'favorites', label: '收藏' },
  { key: 'public', label: '公开分享' },
];

export function ReportsTab() {
  const [scope, setScope] = useState<ReportScope>('all');
  const [list, setList] = useState<ReportListResponse | null>(null);
  const [selectedView, setSelectedView] = useState<ReportViewResponse | null>(null);
  const [shareResult, setShareResult] = useState<Record<string, ReportShareResponse>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async (nextScope: ReportScope = scope) => {
    try {
      const response = await wp15SocialApi.reports(nextScope);
      setList(response);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  useEffect(() => {
    void load(scope);
  }, [scope]);

  const run = async (key: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await task();
      await load(scope);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  const toggleFavorite = (report: ReportSummary) => {
    void run(`fav:${report.id}`, async () => {
      if (report.favorite) await wp15SocialApi.unfavoriteReport(report.id);
      else await wp15SocialApi.favoriteReport(report.id, true);
      useUiStore.getState().pushToast({
        tone: 'success',
        title: report.favorite ? '已取消收藏' : '已加入战报收藏',
      });
    });
  };

  const createShare = (report: ReportSummary) => {
    void run(`share:${report.id}`, async () => {
      const response = await wp15SocialApi.shareReport(report.id, {
        visibility: 'PUBLIC',
        expiresInSec: 7 * 24 * 60 * 60,
      });
      setShareResult((previous) => ({ ...previous, [report.id]: response }));
      useUiStore.getState().pushToast({
        tone: 'success',
        title: '公开分享链接已生成',
        message: `脱敏 URL 有效期至 ${formatDateTime(response.expiresAt)}`,
      });
    });
  };

  const viewReport = (report: ReportSummary) => {
    void run(`view:${report.id}`, async () => {
      const response = await wp15SocialApi.viewReport(report.id);
      setSelectedView(response);
      if (response.status !== 'OK') {
        useUiStore.getState().pushToast({
          tone: 'info',
          title: response.status === 'EXPIRED' ? '分享链接已过期' : '战报无法回放',
          message: response.message,
        });
      }
    });
  };

  const reports = list?.reports ?? [];

  return (
    <div className="thin-scroll h-full min-h-0 overflow-y-auto p-3" data-testid="wp15-reports-tab">
      <div className="space-y-3">
        <ReportManagerSection />
        <Wp15Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-[17px] font-semibold text-gold-100">
                战报收藏 · 公开分享 · 脱敏 URL
              </h3>
              <p className="mt-1 text-[12px] text-mist-300">
                战报只读存储 seed / 双方快照 / 引擎版本；分享内容经服务端脱敏，过期或版本不兼容会明确提示。
              </p>
            </div>
            <SealButton
              variant="ghost"
              onClick={() => void load(scope)}
              disabled={busy !== null}
              className="px-3"
            >
              <RefreshCw size={15} aria-hidden="true" />
              刷新
            </SealButton>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {SCOPES.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setScope(item.key)}
                aria-pressed={scope === item.key}
                className={`min-h-[44px] rounded-full border px-3 text-[12px] font-semibold transition-colors ${
                  scope === item.key
                    ? 'border-gold-300/70 bg-gold-300/18 text-gold-100'
                    : 'border-white/12 bg-white/[0.03] text-mist-300 hover:text-mist-100'
                }`}
              >
                {item.label}
              </button>
            ))}
            {list ? (
              <span className="ml-auto text-[12px] tabular-nums text-mist-400">
                我的 {list.totals.mine} · 收藏 {list.totals.favorites} · 公开 {list.totals.public}
              </span>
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

        <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
          <Wp15Card className="min-h-[260px]">
            <div className="space-y-2" data-testid="wp15-report-list">
              {list === null ? (
                <p className="py-10 text-center text-[13px] text-mist-300">正在读取战报列表…</p>
              ) : reports.length === 0 ? (
                <p className="rounded-xl border border-dashed border-gold-300/22 py-10 text-center text-[12px] text-mist-400">
                  当前筛选下暂无战报
                </p>
              ) : (
                reports.map((report) => {
                  const shared = shareResult[report.id] ?? report.share;
                  return (
                    <article
                      key={report.id}
                      data-testid={`wp15-report-${report.id}`}
                      className="rounded-xl border border-gold-300/18 bg-ink-900/45 p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Wp15StatusPill tone={report.won ? 'good' : 'bad'}>
                          {report.won ? '胜利' : '失败'}
                        </Wp15StatusPill>
                        <span className="text-[13px] font-semibold text-mist-100">
                          {report.sourceLabel}
                        </span>
                        {report.opponentName ? (
                          <span className="truncate text-[12px] text-mist-300">
                            对手 {report.opponentName}
                          </span>
                        ) : null}
                        <span className="ml-auto text-[12px] tabular-nums text-mist-400">
                          {formatDateTime(report.createdAt)}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-mist-300">
                        <span>模式 {report.mode}</span>
                        <span>种子 {report.seed}</span>
                        <span>引擎 {report.engineVersion ?? '未知'}</span>
                        {report.favorite ? <span className="text-gold-200">已收藏</span> : null}
                        {report.visibility === 'PUBLIC' ? (
                          <span className="text-jade-200">公开</span>
                        ) : null}
                      </div>
                      {!report.compatible || report.message ? (
                        <div className="mt-2 flex items-start gap-2 rounded-lg border border-gold-300/30 bg-gold-300/10 px-2.5 py-2 text-[12px] text-gold-100">
                          <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                          <span>{report.message ?? '引擎版本不兼容，仅可查看摘要'}</span>
                        </div>
                      ) : null}
                      {shared ? (
                        <div className="mt-2 rounded-lg border border-jade-300/25 bg-jade-400/8 px-2.5 py-2 text-[12px] text-jade-100">
                          <div className="flex items-center gap-1.5 font-semibold">
                            <Link2 size={14} aria-hidden="true" />
                            脱敏分享 URL
                            {shared.expiresAt ? (
                              <span className="ml-auto font-normal text-mist-300">
                                至 {formatDateTime(shared.expiresAt)}
                              </span>
                            ) : null}
                          </div>
                          <code className="mt-1 block break-all rounded bg-ink-950/60 px-2 py-1 font-mono text-[12px] text-mist-200">
                            {shared.url}
                          </code>
                          <span className="mt-1 block text-mist-400">
                            token 已隐藏于链接中，公开观看返回脱敏战报。
                          </span>
                        </div>
                      ) : null}
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <SealButton
                          variant="secondary"
                          onClick={() => toggleFavorite(report)}
                          loading={busy === `fav:${report.id}`}
                          disabled={busy !== null}
                          className="px-3"
                        >
                          <Heart size={15} aria-hidden="true" />
                          {report.favorite ? '取消收藏' : '收藏'}
                        </SealButton>
                        <SealButton
                          variant="secondary"
                          onClick={() => createShare(report)}
                          loading={busy === `share:${report.id}`}
                          disabled={busy !== null || !report.compatible}
                          className="px-3"
                        >
                          <Share2 size={15} aria-hidden="true" />
                          公开分享
                        </SealButton>
                        <SealButton
                          variant="ghost"
                          onClick={() => viewReport(report)}
                          loading={busy === `view:${report.id}`}
                          disabled={busy !== null}
                          className="px-3"
                        >
                          <Eye size={15} aria-hidden="true" />
                          在线观看
                        </SealButton>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </Wp15Card>

          <Wp15Card className="min-h-[260px]">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-[15px] font-semibold text-gold-100">在线观看 / 回放</h3>
              {selectedView ? (
                <Wp15StatusPill tone={selectedView.status === 'OK' ? 'good' : 'warn'}>
                  {selectedView.status === 'OK'
                    ? selectedView.sanitized
                      ? '公开脱敏战报'
                      : '本人完整战报'
                    : selectedView.status === 'EXPIRED'
                      ? '分享已过期'
                      : selectedView.status === 'INCOMPATIBLE'
                        ? '引擎版本不兼容'
                        : '战报不可用'}
                </Wp15StatusPill>
              ) : null}
            </div>
            {selectedView === null ? (
              <div className="mt-3 rounded-xl border border-dashed border-gold-300/22 px-3 py-10 text-center">
                <Eye size={28} className="mx-auto text-gold-200/70" aria-hidden="true" />
                <p className="mt-2 text-[13px] font-semibold text-mist-100">选择一份战报在线观看</p>
                <p className="mt-1 text-[12px] text-mist-400">
                  公开分享只返回脱敏结构，过期或版本不兼容给出明确提示。
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-3">
                <p
                  className={`rounded-xl border px-3 py-2 text-[12px] ${
                    selectedView.status === 'OK'
                      ? 'border-jade-300/30 bg-jade-400/10 text-jade-100'
                      : 'border-gold-300/35 bg-gold-300/10 text-gold-100'
                  }`}
                >
                  {selectedView.message}
                </p>
                {selectedView.report ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[12px] text-mist-300">
                        种子 {selectedView.metadata.seed} · 引擎 {selectedView.metadata.currentEngineVersion}
                      </span>
                      <SealButton
                        variant="secondary"
                        onClick={() =>
                          openReportReplay(selectedView.report!, {
                            won: selectedView.report!.summary.winnerSide === 'PLAYER',
                            title: `战报回放 · ${selectedView.id.slice(0, 8)}`,
                            opponentName: selectedView.metadata.ownerName ?? '对手',
                          })
                        }
                        className="ml-auto px-3"
                      >
                        <PlayCircle size={15} aria-hidden="true" />
                        3D 回放
                      </SealButton>
                    </div>
                    <div className="thin-scroll max-h-[420px] overflow-y-auto pr-1">
                      <BattleReportView
                        report={selectedView.report}
                        defaultPlayerWon={selectedView.report.summary.winnerSide === 'PLAYER'}
                      />
                    </div>
                  </>
                ) : null}
              </div>
            )}
          </Wp15Card>
        </div>
      </div>
    </div>
  );
}
