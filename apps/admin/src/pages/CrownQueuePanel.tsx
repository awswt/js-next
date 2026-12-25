import { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import { adminFetch } from '../lib/api';
import { formatTime } from '../lib/format';
import type { CrownApplicationItem } from '../lib/types';
import { DiffConfirmModal } from '../components/DiffConfirmModal';
import { Badge, EmptyState } from '../components/UiBits';

export function CrownQueuePanel({
  notify,
  onReviewed,
}: {
  notify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, detail?: string) => void;
  onReviewed?: () => void;
}) {
  const [items, setItems] = useState<CrownApplicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [busy, setBusy] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<{
    item: CrownApplicationItem;
    decision: 'approved' | 'rejected';
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch<{ items: CrownApplicationItem[] }>('/admin/crown-applications');
      setItems(res.items ?? []);
    } catch (err) {
      notify('error', '冠名队列加载失败', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = items.filter((item) => (filter === 'all' ? true : item.status === filter));
  const pendingCount = items.filter((i) => i.status === 'pending').length;

  const submitReview = async (reviewNote: string) => {
    if (!reviewTarget) return;
    setBusy(true);
    try {
      await adminFetch(`/admin/crown-applications/${encodeURIComponent(reviewTarget.item.id)}/review`, {
        method: 'POST',
        body: { decision: reviewTarget.decision, reviewNote },
      });
      notify(
        'success',
        reviewTarget.decision === 'approved' ? '已通过冠名申请' : '已驳回冠名申请',
        `${reviewTarget.item.playerName} · 「${reviewTarget.item.requestedTitle}」`,
      );
      setReviewTarget(null);
      await load();
      onReviewed?.();
    } catch (err) {
      notify('error', '冠名审核提交失败', err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['pending', `待审核 (${pendingCount})`],
              ['approved', '已通过'],
              ['rejected', '已驳回'],
              ['all', `全部 (${items.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`ui-trans rounded-md border px-2.5 py-1 text-[12px] font-medium ${
                filter === key
                  ? 'border-blue-500/45 bg-blue-500/18 text-blue-200'
                  : 'border-[var(--color-line)] bg-[var(--color-surface)] text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
              }`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="admin-btn-secondary ui-trans inline-flex items-center gap-1 !text-[12px]"
          onClick={() => void load()}
          disabled={loading}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          刷新队列
        </button>
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="当前筛选下无冠名申请" description="玩家在商城提交自助冠名后会出现在此处。" />
      ) : (
        <div className="admin-card overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)]">
              <tr>
                <th className="px-4 py-2 font-medium">申请时间</th>
                <th className="px-4 py-2 font-medium">玩家</th>
                <th className="px-4 py-2 font-medium">申请冠名</th>
                <th className="px-4 py-2 font-medium">玩家备注</th>
                <th className="px-4 py-2 font-medium">状态</th>
                <th className="px-4 py-2 font-medium">审核备注</th>
                <th className="px-4 py-2 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-line)]">
              {filtered.map((item) => (
                <tr key={item.id} className="hover:bg-[var(--color-surface-hover)]/40">
                  <td className="px-4 py-2.5 whitespace-nowrap font-mono tabular-nums text-[var(--color-fg-muted)]">
                    {formatTime(item.createdAt)}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="text-[14px] font-medium text-[var(--color-fg)]">
                      {item.playerName}
                    </div>
                    <div className="font-mono text-[12px] text-[var(--color-fg-subtle)]">
                      {item.playerId}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-[14px] font-semibold text-amber-200">
                    「{item.requestedTitle}」
                  </td>
                  <td className="max-w-[200px] break-words px-4 py-2.5 text-[var(--color-fg-muted)]">
                    {item.note || '—'}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    {item.status === 'pending' ? (
                      <Badge tone="amber">待审核</Badge>
                    ) : item.status === 'approved' ? (
                      <Badge tone="green">已通过</Badge>
                    ) : (
                      <Badge tone="red">已驳回</Badge>
                    )}
                  </td>
                  <td className="max-w-[180px] break-words px-4 py-2.5 text-[var(--color-fg-subtle)]">
                    {item.reviewNote ? (
                      <>
                        <div>{item.reviewNote}</div>
                        <div className="text-[12px]">{item.reviewedBy ?? ''}</div>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    {item.status === 'pending' ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          className="admin-btn-primary ui-trans inline-flex items-center gap-1 !px-2.5 !py-1 !text-[12px]"
                          onClick={() => setReviewTarget({ item, decision: 'approved' })}
                        >
                          <Check className="h-3.5 w-3.5" />
                          通过
                        </button>
                        <button
                          type="button"
                          className="admin-btn-danger ui-trans inline-flex items-center gap-1 !px-2.5 !py-1 !text-[12px]"
                          onClick={() => setReviewTarget({ item, decision: 'rejected' })}
                        >
                          <X className="h-3.5 w-3.5" />
                          驳回
                        </button>
                      </div>
                    ) : (
                      <span className="text-[var(--color-fg-subtle)]">已处理</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <DiffConfirmModal
        open={Boolean(reviewTarget)}
        title={
          reviewTarget?.decision === 'approved' ? '确认通过自助冠名申请' : '确认驳回自助冠名申请'
        }
        description="审核提交后将自动向该玩家发送系统通知邮件，且状态不可再次修改。"
        danger={reviewTarget?.decision === 'rejected'}
        confirmLabel={reviewTarget?.decision === 'approved' ? '确认通过' : '确认驳回'}
        noteLabel={reviewTarget?.decision === 'rejected' ? '驳回原因（将展示给玩家）' : '审核备注（可选）'}
        notePlaceholder={reviewTarget?.decision === 'rejected' ? '例如：包含敏感或违规词汇' : '已核验通过'}
        noteRequired={reviewTarget?.decision === 'rejected'}
        busy={busy}
        changes={
          reviewTarget
            ? [
                {
                  label: '申请人',
                  before: reviewTarget.item.playerName,
                  after: reviewTarget.item.playerId,
                },
                {
                  label: '审核状态',
                  before: 'pending（待审核）',
                  after:
                    reviewTarget.decision === 'approved'
                      ? 'approved（通过）'
                      : 'rejected（驳回）',
                  danger: reviewTarget.decision === 'rejected',
                },
                {
                  label: '冠名内容',
                  before: '—',
                  after: `「${reviewTarget.item.requestedTitle}」`,
                },
              ]
            : []
        }
        onConfirm={(note) => void submitReview(note)}
        onCancel={() => setReviewTarget(null)}
      />
    </div>
  );
}
