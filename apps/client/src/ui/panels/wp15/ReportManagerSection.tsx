/**
 * 阶段 7 · 70 全服战报管理（嵌入 ReportsTab 顶部）。
 * ref: PHASE-7-TASK-LIST §四 T7-C1 7. B ReportManagerSection.tsx
 * ref: battle_report_storages（character_recent_limit=5 / character_saved_limit=5 / store_period_length=259200s=72h）由服务端下发 limits。
 */
import { useEffect, useMemo, useState } from 'react';
import { Copy, Eye, Heart, Link2, PlayCircle, RefreshCw, Send } from 'lucide-react';
import type {
  EnsureReportShareResponse,
  PublishReportChatResponse,
  ReportFavoriteResponse,
  ReportManagerBoardResponse,
  ReportManagerItem,
  ReportViewResponse,
} from '@js/shared';
import { formatDateTime } from '../../../lib/format';
import { wave7ReportMgrApi } from '../../../net/wave7-report-mgr-api';
import { wp15SocialApi } from '../../../net/wp15-social-api';
import { useUiStore, type ToastInput } from '../../../stores/ui-store';
import { errorMessage, makeRequestId, openReportReplay, Wp15Card, Wp15StatusPill } from './Wp15Shared';

export interface ReportManagerDeps {
  board: () => Promise<ReportManagerBoardResponse>;
  ensureShare: (reportId: string) => Promise<EnsureReportShareResponse>;
  publishChat: (reportId: string, requestId: string) => Promise<PublishReportChatResponse>;
  viewReport: (reportId: string, token?: string) => Promise<ReportViewResponse>;
  unfavorite: (reportId: string) => Promise<ReportFavoriteResponse>;
  openReplay: typeof openReportReplay;
  toast: (input: ToastInput) => void;
  clipboardWrite: (text: string) => Promise<boolean>;
  origin: () => string;
  makeRequestId: () => string;
}

/** ref: PHASE-7-TASK-LIST §四 T7-C1 7.B：公开回放 URL 形式 /battle/<id>?token=<shareToken>（不是 /api/v1/reports/:id/view） */
export function buildReportManagerUrl(origin: string, reportId: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/battle/${encodeURIComponent(reportId)}?token=${encodeURIComponent(token)}`;
}

/** 剪贴板写入：优先 navigator.clipboard，非安全上下文/无权限时降级 textarea + execCommand。 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 降级到 execCommand
  }
  try {
    if (typeof document === 'undefined') return false;
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

export function createReportManagerDeps(overrides?: Partial<ReportManagerDeps>): ReportManagerDeps {
  return {
    board: wave7ReportMgrApi.managerBoard,
    ensureShare: wave7ReportMgrApi.ensureShare,
    publishChat: wave7ReportMgrApi.publishChat,
    viewReport: wave7ReportMgrApi.viewReportWithToken,
    unfavorite: wp15SocialApi.unfavoriteReport,
    openReplay: openReportReplay,
    toast: (input) => {
      useUiStore.getState().pushToast(input);
    },
    clipboardWrite: copyTextToClipboard,
    origin: () => (typeof window !== 'undefined' ? window.location.origin : ''),
    makeRequestId: () => makeRequestId('report'),
    ...overrides,
  };
}

/** 观看：本人无 token 调接口；他人收藏项带 shareToken。ref: T7-C1 7.B 按钮 1 */
export async function reportManagerWatch(
  item: ReportManagerItem,
  deps: ReportManagerDeps,
): Promise<ReportViewResponse> {
  const token = !item.isOwner && item.shareToken ? item.shareToken : undefined;
  const response = await deps.viewReport(item.id, token);
  if (response.status === 'OK' && response.report) {
    deps.openReplay(response.report, {
      won: response.report.summary.winnerSide === 'PLAYER',
      title: '精彩战报回放',
      opponentName: item.opponentName ?? '对手',
    });
  } else {
    deps.toast({
      tone: 'info',
      title: response.status === 'EXPIRED' ? '分享链接已过期' : '战报无法回放',
      message: response.message,
    });
  }
  return response;
}

/** 复制链接：复用有效 token（ensure-share 幂等），生成 /battle/<id>?token= 链接。ref: T7-C1 7.B 按钮 2 */
export async function reportManagerCopy(
  item: ReportManagerItem,
  deps: ReportManagerDeps,
): Promise<{ url: string; copied: boolean; token: string }> {
  let token = item.shareToken;
  if (!token) {
    const share = await deps.ensureShare(item.id);
    token = share.token;
  }
  const url = buildReportManagerUrl(deps.origin(), item.id, token);
  const copied = await deps.clipboardWrite(url);
  deps.toast({
    tone: 'success',
    title: '分享链接已生成',
    message: copied ? '并已复制到剪贴板' : '请长按下方链接复制',
  });
  return { url, copied, token };
}

/** 展示到世界聊天：带非空 requestId。ref: T7-C1 7.B 按钮 3 */
export async function reportManagerPublish(
  item: ReportManagerItem,
  deps: ReportManagerDeps,
): Promise<PublishReportChatResponse> {
  const requestId = deps.makeRequestId();
  const response = await deps.publishChat(item.id, requestId);
  deps.toast({
    tone: 'success',
    title: '已展示到世界聊天',
    message: '好友可在世界频道点击战报卡片观看回放',
  });
  return response;
}

/** 取消收藏腾位。ref: T7-C1 7.B 取消收藏入口 */
export async function reportManagerUnfavorite(
  item: ReportManagerItem,
  deps: ReportManagerDeps,
): Promise<void> {
  await deps.unfavorite(item.id);
  deps.toast({ tone: 'success', title: '已取消收藏', message: '收藏位置已释放' });
}

export interface ReportManagerSectionProps {
  /** SSR/测试注入初始看板数据（不触发首屏拉取）。 */
  initialBoard?: ReportManagerBoardResponse;
  /** 依赖注入（测试用；缺省走真实 API / store / 剪贴板）。 */
  deps?: Partial<ReportManagerDeps>;
}

export function ReportManagerSection({
  initialBoard,
  deps: depsOverride,
}: ReportManagerSectionProps = {}) {
  const deps = useMemo(() => createReportManagerDeps(depsOverride), [depsOverride]);
  const [board, setBoard] = useState<ReportManagerBoardResponse | null>(initialBoard ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [links, setLinks] = useState<Record<string, { url: string; copied: boolean }>>({});

  const reload = async () => {
    try {
      const response = await deps.board();
      setBoard(response);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  useEffect(() => {
    if (initialBoard) return;
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const run = async (key: string, task: () => Promise<void>, reloadAfter = true) => {
    if (busy) return;
    setBusy(key);
    try {
      await task();
      setError(null);
      if (reloadAfter) await reload();
    } catch (caught) {
      const message = errorMessage(caught);
      setError(message);
      deps.toast({ tone: 'error', title: '操作失败', message });
    } finally {
      setBusy(null);
    }
  };

  const watch = (item: ReportManagerItem) => {
    void run(`watch:${item.id}`, async () => {
      await reportManagerWatch(item, deps);
    }, false);
  };

  const copy = (item: ReportManagerItem) => {
    void run(`copy:${item.id}`, async () => {
      const result = await reportManagerCopy(item, deps);
      setLinks((previous) => ({ ...previous, [item.id]: { url: result.url, copied: result.copied } }));
    }, false);
  };

  const publish = (item: ReportManagerItem) => {
    void run(`publish:${item.id}`, async () => {
      await reportManagerPublish(item, deps);
    }, false);
  };

  const unfavorite = (item: ReportManagerItem) => {
    void run(`unfav:${item.id}`, async () => {
      await reportManagerUnfavorite(item, deps);
    });
  };

  const renderItem = (item: ReportManagerItem, column: 'recent' | 'saved') => {
    const link = links[item.id];
    const canCopy = item.isOwner || Boolean(item.shareToken);
    return (
      <article
        key={`${column}:${item.id}`}
        data-testid={`report-mgr-item-${column}-${item.id}`}
        className="rounded-xl border border-gold-300/18 bg-ink-900/45 p-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Wp15StatusPill tone={item.won ? 'good' : 'bad'}>{item.won ? '胜利' : '惜败'}</Wp15StatusPill>
          <span className="text-[13px] font-semibold text-mist-100">{item.sourceLabel}</span>
          <span className="ml-auto text-[12px] tabular-nums text-mist-400">
            {formatDateTime(item.createdAt)}
          </span>
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-mist-300">
          <span className="truncate">{item.opponentName ? `对手 ${item.opponentName}` : '关卡/个人战报'}</span>
          {item.isOwner ? <span className="text-gold-200">本人战报</span> : null}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid={`report-mgr-watch-${item.id}`}
            onClick={() => watch(item)}
            disabled={busy !== null}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 text-[12px] font-semibold text-mist-100 transition-colors hover:border-gold-300/50"
          >
            <Eye size={15} aria-hidden="true" />
            观看
          </button>
          {canCopy ? (
            <button
              type="button"
              data-testid={`report-mgr-copy-${item.id}`}
              onClick={() => copy(item)}
              disabled={busy !== null}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 text-[12px] font-semibold text-mist-100 transition-colors hover:border-gold-300/50"
            >
              <Copy size={15} aria-hidden="true" />
              复制链接
            </button>
          ) : null}
          {item.isOwner ? (
            <button
              type="button"
              data-testid={`report-mgr-publish-${item.id}`}
              onClick={() => publish(item)}
              disabled={busy !== null}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-gold-300/45 bg-gold-300/14 px-3 text-[12px] font-semibold text-gold-100 transition-colors hover:border-gold-300/70"
            >
              <Send size={15} aria-hidden="true" />
              展示
            </button>
          ) : null}
          {column === 'saved' ? (
            <button
              type="button"
              data-testid={`report-mgr-unfavorite-${item.id}`}
              onClick={() => unfavorite(item)}
              disabled={busy !== null}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-cinnabar-400/40 bg-cinnabar-500/12 px-3 text-[12px] font-semibold text-cinnabar-100 transition-colors hover:border-cinnabar-400/70"
            >
              <Heart size={15} aria-hidden="true" />
              取消收藏
            </button>
          ) : null}
        </div>
        {link ? (
          <div
            data-testid={`report-mgr-link-${item.id}`}
            className="mt-2 rounded-lg border border-jade-300/25 bg-jade-400/8 px-2.5 py-2 text-[12px] text-jade-100"
          >
            <div className="flex items-center gap-1.5 font-semibold">
              <Link2 size={14} aria-hidden="true" />
              {link.copied ? '链接已复制到剪贴板' : '链接已生成，可长按复制'}
            </div>
            <input
              readOnly
              value={link.url}
              aria-label="分享链接"
              data-testid={`report-mgr-link-input-${item.id}`}
              className="mt-1 block w-full rounded bg-ink-950/60 px-2 py-1 font-mono text-[12px] text-mist-200"
            />
          </div>
        ) : null}
      </article>
    );
  };

  const limits = board?.limits;
  const recent = board?.recent ?? [];
  const saved = board?.saved ?? [];
  const savedFull = limits ? saved.length >= limits.savedLimit : false;

  return (
    <Wp15Card>
      <div data-testid="report-mgr-section" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-[17px] font-semibold text-gold-100">战报管理</h3>
            <p className="mt-1 text-[12px] text-mist-300">
              最近与收藏各保留 {limits ? limits.recentLimit : '—'} 条位置，记录保留{' '}
              {limits ? limits.storePeriodHours : '—'} 小时
            </p>
          </div>
          <button
            type="button"
            data-testid="report-mgr-refresh"
            onClick={() => void reload()}
            disabled={busy !== null}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 text-[12px] font-semibold text-mist-100 transition-colors hover:border-gold-300/50"
          >
            <RefreshCw size={15} aria-hidden="true" />
            刷新
          </button>
        </div>

        {error ? (
          <p
            role="alert"
            data-testid="report-mgr-error"
            className="rounded-xl border border-cinnabar-400/35 bg-cinnabar-500/12 px-3 py-2 text-[12px] text-cinnabar-100"
          >
            {error}
          </p>
        ) : null}

        {savedFull && limits ? (
          <p
            data-testid="report-mgr-saved-full"
            className="rounded-xl border border-gold-300/35 bg-gold-300/10 px-3 py-2 text-[12px] text-gold-100"
          >
            收藏已满 {limits.savedLimit} 条，取消旧收藏后可继续保存新战报
          </p>
        ) : null}

        {board === null ? (
          <p className="py-8 text-center text-[13px] text-mist-300">正在读取战报管理数据…</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div>
              <h4
                data-testid="report-mgr-recent-count"
                className="mb-2 text-[13px] font-semibold text-gold-100"
              >
                最近战报（{recent.length}/{limits ? limits.recentLimit : '—'}）
              </h4>
              <div className="space-y-2">
                {recent.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-gold-300/22 py-6 text-center text-[12px] text-mist-400">
                    最近 72 小时内暂无战报
                  </p>
                ) : (
                  recent.map((item) => renderItem(item, 'recent'))
                )}
              </div>
            </div>
            <div>
              <h4
                data-testid="report-mgr-saved-count"
                className="mb-2 text-[13px] font-semibold text-gold-100"
              >
                我的收藏（{saved.length}/{limits ? limits.savedLimit : '—'}）
              </h4>
              <div className="space-y-2">
                {saved.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-gold-300/22 py-6 text-center text-[12px] text-mist-400">
                    收藏夹为空，点击战报「收藏」可固定到此处
                  </p>
                ) : (
                  saved.map((item) => renderItem(item, 'saved'))
                )}
              </div>
            </div>
          </div>
        )}

        <p className="flex items-center gap-1.5 text-[12px] text-mist-400">
          <PlayCircle size={14} aria-hidden="true" />
          复制链接生成公开回放地址，好友无需登录即可在浏览器打开观看。
        </p>
      </div>
    </Wp15Card>
  );
}
