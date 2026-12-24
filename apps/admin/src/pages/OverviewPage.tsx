import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Award,
  CalendarClock,
  CreditCard,
  Megaphone,
  RefreshCw,
  ShieldCheck,
  Users,
  Wifi,
} from 'lucide-react';
import { adminFetch } from '../lib/api';
import { formatNumber, formatTime } from '../lib/format';
import type { AdminOverviewResponse, NavPageId } from '../lib/types';
import { Badge, EmptyState, KpiTile, PageHeader } from '../components/UiBits';

export function OverviewPage({
  onNavigate,
  onOverviewSync,
  notify,
}: {
  onNavigate: (page: NavPageId) => void;
  onOverviewSync: (data: AdminOverviewResponse) => void;
  notify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, detail?: string) => void;
}) {
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminFetch<AdminOverviewResponse>('/admin/overview');
      setData(res);
      onOverviewSync(res);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '加载概览失败';
      setError(msg);
      notify('error', '运营概览加载失败', msg);
    } finally {
      setLoading(false);
    }
  }, [notify, onOverviewSync]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="运营概览"
        subtitle={
          data
            ? `服务端时间：${formatTime(data.serverNow)} · 运行环境：${data.env}`
            : '实时汇总在线人数、资源态势与最近高危审计记录'
        }
        actions={
          <button
            type="button"
            className="admin-btn-secondary ui-trans inline-flex items-center gap-1.5"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            刷新大盘
          </button>
        }
      />

      {error && (
        <div className="rounded-md border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-[12px] text-red-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile
          label="当前在线玩家"
          value={data ? formatNumber(data.onlinePlayerCount) : '—'}
          hint={data ? `WS 活跃连接 ${formatNumber(data.wsConnectionCount)}` : undefined}
          tone="green"
          icon={<Activity className="h-4 w-4" />}
        />
        <KpiTile
          label="WS 连接总数"
          value={data ? formatNumber(data.wsConnectionCount) : '—'}
          hint="含多端并发长连接"
          tone="blue"
          icon={<Wifi className="h-4 w-4" />}
        />
        <KpiTile
          label="总玩家角色 / 账号"
          value={data ? `${formatNumber(data.totalPlayers)} / ${formatNumber(data.totalUsers)}` : '—'}
          hint="注册账号与角色快照"
          icon={<Users className="h-4 w-4" />}
        />
        <KpiTile
          label="待审自助冠名"
          value={data ? formatNumber(data.pendingCrownCount) : '—'}
          hint="前往玩家与审核处理"
          tone={data && data.pendingCrownCount > 0 ? 'amber' : 'neutral'}
          icon={<Award className="h-4 w-4" />}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="admin-card flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[12px] text-[var(--color-fg-muted)]">
              <Megaphone className="h-3.5 w-3.5" />
              生效中滚动公告
            </div>
            <div className="mt-1 tabular-nums text-[20px] font-semibold text-[var(--color-fg)]">
              {data ? formatNumber(data.activeAnnouncementCount) : '—'}
            </div>
          </div>
          <button
            type="button"
            className="admin-btn-secondary ui-trans !text-[12px]"
            onClick={() => onNavigate('mail-announce')}
          >
            管理公告
          </button>
        </div>

        <div className="admin-card flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[12px] text-[var(--color-fg-muted)]">
              <CalendarClock className="h-3.5 w-3.5" />
              已启用活动热覆盖
            </div>
            <div className="mt-1 tabular-nums text-[20px] font-semibold text-[var(--color-fg)]">
              {data ? formatNumber(data.enabledEventOverrideCount) : '—'}
            </div>
          </div>
          <button
            type="button"
            className="admin-btn-secondary ui-trans !text-[12px]"
            onClick={() => onNavigate('events')}
          >
            活动排期
          </button>
        </div>

        <div className="admin-card flex items-center justify-between gap-3 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[12px] text-[var(--color-fg-muted)]">
              <CreditCard className="h-3.5 w-3.5" />
              真实支付通道（只读）
            </div>
            <div className="mt-1.5">
              {data ? (
                data.paymentChannelsEnabled ? (
                  <Badge tone="amber">已开启（PAYMENT_CHANNELS_ENABLED=true）</Badge>
                ) : (
                  <Badge tone="green">已关闭（fail-closed 安全态）</Badge>
                )
              ) : (
                <Badge>读取中…</Badge>
              )}
            </div>
          </div>
          <ShieldCheck className="h-5 w-5 shrink-0 text-[var(--color-fg-subtle)]" />
        </div>
      </div>

      <section className="admin-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--color-line)] px-4 py-3">
          <div>
            <h2 className="text-[14px] font-semibold text-[var(--color-fg)]">最近 10 条高危与运维审计</h2>
            <p className="text-[12px] text-[var(--color-fg-subtle)]">
              所有后台写操作均脱敏记录至 admin_audit_logs
            </p>
          </div>
          <button
            type="button"
            className="admin-btn-secondary ui-trans !text-[12px]"
            onClick={() => onNavigate('audit')}
          >
            查看全部审计
          </button>
        </div>

        {!data || data.recentAudits.length === 0 ? (
          <div className="p-4">
            <EmptyState title="暂无审计记录" description="后台发生操作后将自动出现在此处。" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead className="bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)]">
                <tr>
                  <th className="px-4 py-2 font-medium">时间</th>
                  <th className="px-4 py-2 font-medium">操作人</th>
                  <th className="px-4 py-2 font-medium">动作</th>
                  <th className="px-4 py-2 font-medium">目标</th>
                  <th className="px-4 py-2 font-medium">摘要</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-line)]">
                {data.recentAudits.map((row) => {
                  const highRisk =
                    row.action.includes('ban') ||
                    row.action.includes('kick') ||
                    row.action.includes('reset') ||
                    row.action.includes('broadcast') ||
                    row.action.includes('delete');
                  return (
                    <tr
                      key={row.id}
                      className="ui-trans hover:bg-[var(--color-surface-hover)]/45"
                    >
                      <td className="px-4 py-2.5 whitespace-nowrap font-mono tabular-nums text-[var(--color-fg-muted)]">
                        {formatTime(row.createdAt)}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-[var(--color-fg)]">
                        {row.actorName}
                        {row.actorIp ? (
                          <span className="ml-1.5 font-mono text-[var(--color-fg-subtle)]">
                            {row.actorIp}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <Badge tone={highRisk ? 'red' : 'blue'}>{row.action}</Badge>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap font-mono text-[var(--color-fg-muted)]">
                        {row.targetId || '—'}
                      </td>
                      <td className="min-w-[240px] px-4 py-2.5 text-[14px] text-[var(--color-fg)]">
                        {row.summary}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
