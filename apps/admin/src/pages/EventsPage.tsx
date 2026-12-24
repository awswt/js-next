import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CalendarClock, CreditCard, RefreshCw, RotateCcw, Save } from 'lucide-react';
import { P97_KNOWN_EVENT_KEYS } from '@js/shared';
import { adminFetch } from '../lib/api';
import {
  datetimeLocalToTs,
  formatTime,
  formatYuanFromCents,
  generateIdempotencyKey,
  tsToDatetimeLocal,
} from '../lib/format';
import {
  PRODUCT_KIND_LABELS,
  type EventWindowView,
  type EventWindowsListResponse,
  type MockRechargeResult,
  type PaymentProductKind,
} from '../lib/types';
import { DiffConfirmModal } from '../components/DiffConfirmModal';
import { Badge, EmptyState, PageHeader } from '../components/UiBits';

export function EventsPage({
  isProduction,
  notify,
}: {
  isProduction: boolean;
  notify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, detail?: string) => void;
}) {
  const [data, setData] = useState<EventWindowsListResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // 覆写表单
  const [eventKey, setEventKey] = useState<string>(P97_KNOWN_EVENT_KEYS[0] ?? 'shop_limit');
  const [enabled, setEnabled] = useState(true);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [waveId, setWaveId] = useState('');
  const [saving, setSaving] = useState(false);

  // 删除确认
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  // 测试模拟入账（非生产环境）
  const [mockPlayerId, setMockPlayerId] = useState('');
  const [mockCents, setMockCents] = useState(600);
  const [mockKind, setMockKind] = useState<PaymentProductKind>('direct_recharge');
  const [mockRefId, setMockRefId] = useState('gm_mock');
  const [mockBusy, setMockBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch<EventWindowsListResponse>('/admin/events/windows');
      setData(res);
    } catch (err) {
      notify('error', '活动窗口加载失败', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  const fillForm = (win: EventWindowView) => {
    setEventKey(win.eventKey);
    setEnabled(win.enabled);
    setStartsAt(tsToDatetimeLocal(win.startsAt));
    setEndsAt(tsToDatetimeLocal(win.endsAt));
    setWaveId(win.waveId ?? '');
  };

  const handleOverride = async (e: FormEvent) => {
    e.preventDefault();
    const sTs = datetimeLocalToTs(startsAt);
    const eTs = datetimeLocalToTs(endsAt);
    if (sTs !== null && eTs !== null && eTs < sTs) {
      notify('warning', '结束时间不得早于开始时间');
      return;
    }
    setSaving(true);
    try {
      await adminFetch('/admin/events/windows/override', {
        method: 'POST',
        body: {
          eventKey: eventKey.trim(),
          enabled,
          startsAt: sTs,
          endsAt: eTs,
          waveId: waveId.trim() || null,
        },
      });
      notify('success', `活动窗口 ${eventKey} 已覆写`);
      await load();
    } catch (err) {
      notify('error', '覆写活动窗口失败', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const executeDeleteOverride = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      await adminFetch(
        `/admin/events/windows/override/${encodeURIComponent(deleteTarget)}`,
        { method: 'DELETE' },
      );
      notify('success', `已清除活动覆盖：${deleteTarget}`, '已恢复默认排期');
      setDeleteTarget(null);
      await load();
    } catch (err) {
      notify('error', '清除覆盖失败', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleMockCredit = async (e: FormEvent) => {
    e.preventDefault();
    if (isProduction) return;
    if (!mockPlayerId.trim()) {
      notify('warning', '请填写目标玩家 ID');
      return;
    }
    setMockBusy(true);
    try {
      const res = await adminFetch<MockRechargeResult>('/admin/events/mock-credit', {
        method: 'POST',
        body: {
          playerId: mockPlayerId.trim(),
          amountCents: Math.max(1, Math.floor(mockCents)),
          productKind: mockKind,
          productRefId: mockRefId.trim() || 'gm_mock',
          idempotencyKey: generateIdempotencyKey('mock'),
        },
      });
      notify(
        'success',
        '模拟入账成功',
        `本次 ${formatYuanFromCents(res.entry.amountCents)} · 累计 ${formatYuanFromCents(res.totalRechargedCents)}`,
      );
    } catch (err) {
      notify('error', '模拟入账失败', err instanceof Error ? err.message : undefined);
    } finally {
      setMockBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="活动排期与测试入账"
        subtitle={
          data
            ? `支付通道：${data.paymentChannelsEnabled ? '已开启' : '已关闭（fail-closed）'} · ${data.paymentDisabledReason}`
            : '热覆盖活动排期窗口，非生产环境可执行测试模拟入账'
        }
        actions={
          <button
            type="button"
            className="admin-btn-secondary ui-trans inline-flex items-center gap-1.5"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            刷新排期
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <section className="admin-card overflow-hidden xl:col-span-8">
          <div className="flex items-center gap-2 border-b border-[var(--color-line)] px-4 py-3">
            <CalendarClock className="h-4 w-4 text-blue-300" />
            <h2 className="text-[14px] font-semibold text-[var(--color-fg)]">活动排期窗口列表</h2>
          </div>
          {!data || data.windows.length === 0 ? (
            <div className="p-4">
              <EmptyState title="暂无活动窗口记录" description="可使用右侧表单新建热覆盖。" />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead className="bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)]">
                  <tr>
                    <th className="px-4 py-2 font-medium">活动 Key</th>
                    <th className="px-4 py-2 font-medium">状态 / 来源</th>
                    <th className="px-4 py-2 font-medium">排期起止</th>
                    <th className="px-4 py-2 font-medium">期次 waveId</th>
                    <th className="px-4 py-2 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-line)]">
                  {data.windows.map((win) => (
                    <tr key={win.eventKey} className="hover:bg-[var(--color-surface-hover)]/40">
                      <td className="px-4 py-2.5 font-mono text-[14px] text-[var(--color-fg)]">
                        {win.eventKey}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="flex flex-wrap gap-1">
                          <Badge tone={win.active ? 'green' : win.enabled ? 'blue' : 'neutral'}>
                            {win.active ? '进行中' : win.enabled ? '未在窗内' : '已关闭'}
                          </Badge>
                          <Badge tone={win.source === 'gm_override' ? 'amber' : 'neutral'}>
                            {win.source === 'gm_override' ? 'GM 热覆盖' : '默认排期'}
                          </Badge>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap font-mono text-[var(--color-fg-muted)]">
                        <div>{formatTime(win.startsAt)}</div>
                        <div className="text-[var(--color-fg-subtle)]">至 {formatTime(win.endsAt)}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[var(--color-fg-muted)]">
                        {win.waveId ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            className="admin-btn-secondary ui-trans !px-2 !py-1 !text-[12px]"
                            onClick={() => fillForm(win)}
                          >
                            载入编辑
                          </button>
                          {win.source === 'gm_override' && (
                            <button
                              type="button"
                              className="admin-btn-danger ui-trans inline-flex items-center gap-1 !px-2 !py-1 !text-[12px]"
                              onClick={() => setDeleteTarget(win.eventKey)}
                            >
                              <RotateCcw className="h-3 w-3" />
                              清除覆盖
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="space-y-4 xl:col-span-4">
          <form onSubmit={handleOverride} className="admin-card space-y-3 p-4">
            <h2 className="text-[14px] font-semibold text-[var(--color-fg)]">新增 / 热覆盖窗口</h2>
            <label className="block space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">eventKey</span>
              <input
                list="known-event-keys"
                className="admin-input w-full font-mono"
                value={eventKey}
                onChange={(e) => setEventKey(e.target.value)}
                required
              />
              <datalist id="known-event-keys">
                {P97_KNOWN_EVENT_KEYS.map((k) => (
                  <option key={k} value={k} />
                ))}
              </datalist>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] text-[var(--color-fg)]">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
              />
              启用该活动窗口
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">开始时间</span>
              <input
                type="datetime-local"
                className="admin-input w-full"
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">结束时间</span>
              <input
                type="datetime-local"
                className="admin-input w-full"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">期次 waveId（可选）</span>
              <input
                type="text"
                className="admin-input w-full font-mono"
                value={waveId}
                onChange={(e) => setWaveId(e.target.value)}
                placeholder="例如：1 或 wave_2026"
              />
            </label>
            <button
              type="submit"
              disabled={saving}
              className="admin-btn-primary ui-trans inline-flex w-full items-center justify-center gap-1.5"
            >
              <Save className="h-4 w-4" />
              写入热覆盖
            </button>
          </form>

          <form
            onSubmit={handleMockCredit}
            className={`admin-card space-y-3 p-4 ${isProduction ? 'opacity-65' : ''}`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-[var(--color-fg)]">
                <CreditCard className="h-4 w-4 text-amber-300" />
                测试模拟入账（mock-credit）
              </h2>
              <Badge tone={isProduction ? 'red' : 'amber'}>
                {isProduction ? '生产已禁用' : '非生产测试'}
              </Badge>
            </div>
            {isProduction && (
              <div className="rounded border border-red-500/35 bg-red-500/10 px-3 py-2 text-[12px] text-red-200">
                当前运行在 PROD 生产环境，为防止误造充值流水，测试入账操作已置灰禁用。
              </div>
            )}
            <label className="block space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">玩家 ID</span>
              <input
                type="text"
                className="admin-input w-full font-mono"
                disabled={isProduction}
                value={mockPlayerId}
                onChange={(e) => setMockPlayerId(e.target.value)}
                placeholder="目标 playerId"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[12px] text-[var(--color-fg-muted)]">金额（分）</span>
                <input
                  type="number"
                  min={1}
                  className="admin-input w-full tabular-nums"
                  disabled={isProduction}
                  value={mockCents}
                  onChange={(e) => setMockCents(Number(e.target.value))}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[12px] text-[var(--color-fg-muted)]">业务类型</span>
                <select
                  className="admin-input w-full"
                  disabled={isProduction}
                  value={mockKind}
                  onChange={(e) => setMockKind(e.target.value as PaymentProductKind)}
                >
                  {(Object.keys(PRODUCT_KIND_LABELS) as PaymentProductKind[]).map((k) => (
                    <option key={k} value={k}>
                      {PRODUCT_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">productRefId</span>
              <input
                type="text"
                className="admin-input w-full font-mono"
                disabled={isProduction}
                value={mockRefId}
                onChange={(e) => setMockRefId(e.target.value)}
              />
            </label>
            <button
              type="submit"
              disabled={isProduction || mockBusy}
              className="admin-btn-secondary ui-trans w-full"
            >
              {isProduction ? '生产环境不可执行' : mockBusy ? '提交中…' : `模拟入账 ${formatYuanFromCents(mockCents)}`}
            </button>
          </form>
        </div>
      </div>

      <DiffConfirmModal
        open={Boolean(deleteTarget)}
        title="确认清除活动热覆盖"
        description="清除后该活动将立即回退至默认排期窗口。"
        danger
        changes={[
          { label: 'eventKey', before: deleteTarget ?? '', after: '恢复默认排期', danger: true },
        ]}
        busy={saving}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void executeDeleteOverride()}
      />
    </div>
  );
}
