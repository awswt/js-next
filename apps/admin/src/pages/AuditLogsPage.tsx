import { Fragment, useCallback, useEffect, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronRight, Download, RefreshCw, Search } from 'lucide-react';
import { adminDownloadCsv, adminFetch } from '../lib/api';
import { formatTime } from '../lib/format';
import type { AdminAuditLogRow, PaginatedResponse } from '../lib/types';
import { Badge, EmptyState, PageHeader, Pagination } from '../components/UiBits';

function formatPrettyJson(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

const COMMON_AUDIT_ACTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'player.ban', label: '封禁玩家账号 (player.ban)' },
  { value: 'player.unban', label: '解封玩家账号 (player.unban)' },
  { value: 'player.kick', label: '强制踢线 (player.kick)' },
  { value: 'player.grant', label: '定向发奖 (player.grant)' },
  { value: 'vip.update', label: '修改 VIP 配置 (vip.update)' },
  { value: 'ops_config.update', label: '修改运营热配置 (ops_config.update)' },
  { value: 'mail.broadcast', label: '系统邮件广播 (mail.broadcast)' },
  { value: 'cdk.create', label: '生成兑换码 (cdk.create)' },
  { value: 'event.override', label: '活动窗口热覆盖 (event.override)' },
];

export function AuditLogsPage({
  notify,
}: {
  notify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, detail?: string) => void;
}) {
  const [actionFilter, setActionFilter] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [targetFilter, setTargetFilter] = useState('');
  const [applied, setApplied] = useState({ action: '', actor: '', targetId: '' });
  const [page, setPage] = useState(1);
  const [limit] = useState(50);
  const [data, setData] = useState<PaginatedResponse<AdminAuditLogRow>>({
    total: 0,
    page: 1,
    limit: 50,
    items: [],
  });
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch<PaginatedResponse<AdminAuditLogRow>>('/admin/audit-logs', {
        query: {
          action: applied.action || undefined,
          actor: applied.actor || undefined,
          targetId: applied.targetId || undefined,
          page,
          limit,
          format: 'json',
        },
      });
      setData(res);
    } catch (err) {
      notify('error', '审计日志加载失败', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [applied, limit, notify, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleExport = async () => {
    setExporting(true);
    try {
      await adminDownloadCsv('/admin/audit-logs', 'admin-audit-logs.csv', {
        action: applied.action || undefined,
        actor: applied.actor || undefined,
        targetId: applied.targetId || undefined,
        format: 'csv',
      });
      notify('success', 'CSV 审计日志导出成功');
    } catch (err) {
      notify('error', 'CSV 导出失败', err instanceof Error ? err.message : undefined);
    } finally {
      setExporting(false);
    }
  };

  const handleSearch = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
    setApplied({
      action: actionFilter.trim(),
      actor: actorFilter.trim(),
      targetId: targetFilter.trim(),
    });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="操作审计日志"
        subtitle="全量后台写操作不可篡改留痕，敏感字段已在服务端自动脱敏，支持按条件检索与导出 CSV"
        actions={
          <button
            type="button"
            className="admin-btn-secondary ui-trans inline-flex items-center gap-1.5"
            disabled={exporting}
            onClick={() => void handleExport()}
          >
            <Download className="h-4 w-4" />
            {exporting ? '导出中…' : '导出 CSV'}
          </button>
        }
      />

      <form
        onSubmit={handleSearch}
        className="admin-card grid grid-cols-1 gap-2.5 px-4 py-3 sm:grid-cols-2 lg:grid-cols-12"
      >
        <div className="lg:col-span-4">
          <input
            type="text"
            list="common-audit-actions"
            className="admin-input w-full"
            placeholder="操作类型（如 player.ban、ops_config.update）"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
          />
          <datalist id="common-audit-actions">
            {COMMON_AUDIT_ACTIONS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </datalist>
        </div>
        <div className="lg:col-span-3">
          <input
            type="text"
            className="admin-input w-full"
            placeholder="操作人（如 ADMIN_CONSOLE）"
            value={actorFilter}
            onChange={(e) => setActorFilter(e.target.value)}
          />
        </div>
        <div className="lg:col-span-3">
          <input
            type="text"
            className="admin-input w-full font-mono"
            placeholder="目标标识（玩家 ID / 批次 / 配置域）"
            value={targetFilter}
            onChange={(e) => setTargetFilter(e.target.value)}
          />
        </div>
        <div className="flex items-center justify-end gap-2 lg:col-span-2">
          <button
            type="submit"
            className="admin-btn-primary ui-trans inline-flex shrink-0 items-center gap-1 whitespace-nowrap"
            disabled={loading}
          >
            <Search className="h-4 w-4" />
            检索
          </button>
          <button
            type="button"
            className="admin-btn-secondary ui-trans inline-flex shrink-0 items-center gap-1 whitespace-nowrap"
            disabled={loading}
            onClick={() => void load()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
        </div>
      </form>

      {data.items.length === 0 ? (
        <EmptyState title={loading ? '正在检索审计记录…' : '未匹配到审计记录'} />
      ) : (
        <div className="admin-card overflow-hidden px-4 pb-3">
          <div className="-mx-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead className="bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)]">
                <tr>
                  <th className="w-8 px-3 py-2.5" />
                  <th className="px-3 py-2.5 font-medium">时间</th>
                  <th className="px-3 py-2.5 font-medium">操作人 / IP</th>
                  <th className="px-3 py-2.5 font-medium">动作</th>
                  <th className="px-3 py-2.5 font-medium">目标</th>
                  <th className="px-3 py-2.5 font-medium">摘要</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-line)]">
                {data.items.map((row) => {
                  const isOpen = expandedId === row.id;
                  const highRisk =
                    row.action.includes('ban') ||
                    row.action.includes('kick') ||
                    row.action.includes('reset') ||
                    row.action.includes('broadcast') ||
                    row.action.includes('delete');
                  return (
                    <Fragment key={row.id}>
                      <tr
                        className="ui-trans cursor-pointer hover:bg-[var(--color-surface-hover)]/45"
                        onClick={() => setExpandedId(isOpen ? null : row.id)}
                      >
                        <td className="px-3 py-2.5 text-[var(--color-fg-subtle)]">
                          {isOpen ? (
                            <ChevronDown className="h-4 w-4" />
                          ) : (
                            <ChevronRight className="h-4 w-4" />
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono tabular-nums text-[var(--color-fg-muted)]">
                          {formatTime(row.createdAt)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="text-[var(--color-fg)]">{row.actorName}</div>
                          <div className="font-mono text-[var(--color-fg-subtle)]">
                            {row.actorType} · {row.actorIp}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <Badge tone={highRisk ? 'red' : 'blue'}>{row.action}</Badge>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[var(--color-fg-muted)]">
                          <div>{row.targetId || '—'}</div>
                          <div className="text-[var(--color-fg-subtle)]">{row.targetType || ''}</div>
                        </td>
                        <td className="min-w-[240px] px-3 py-2.5 text-[14px] text-[var(--color-fg)]">
                          {row.summary}
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-[var(--color-canvas)]/70">
                          <td colSpan={6} className="px-6 py-3">
                            <div className="mb-1 text-[12px] text-[var(--color-fg-subtle)]">
                              脱敏载荷摘要（recordId: <span className="font-mono">{row.id}</span>）
                            </div>
                            <pre className="max-h-64 overflow-auto rounded border border-[var(--color-line)] bg-[#0c1118] p-3 font-mono text-[12px] text-slate-300">
                              {formatPrettyJson(row.payloadJson)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            limit={limit}
            total={data.total}
            onChange={setPage}
            disabled={loading}
          />
        </div>
      )}
    </div>
  );
}
