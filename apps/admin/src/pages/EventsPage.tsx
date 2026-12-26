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

const EVENT_KEY_LABELS: Readonly<Record<string, string>> = {
  shop_limit: '限时特惠商店',
  first_recharge: '首单礼遇',
  new_first_recharge: '新版首单礼遇',
  funds: '成长基金',
  growth_fund: '成长基金',
  gift_bags: '盛典礼包',
  gift_bag: '特惠礼包',
  groupon: '全服团购',
  consume: '累计消费有礼',
  consume_activity: '累计消费活动',
  cost_times: '消费次数献礼',
  recharge_activity: '累计献礼活动',
  sp_general: '限时神将',
  packgeneral: '神将特惠匣',
  lottery: '皇彩轮盘',
  lottery_event: '幸运轮盘',
  festival_lottery: '周年庆典轮盘',
  cny_lottery: '春节祈福',
  christmas: '圣诞雪夜',
};

function getEventDisplayName(key: string): string {
  return EVENT_KEY_LABELS[key] ?? key;
}

export function EventsPage({
  isProduction,
  notify,
}: {
  isProduction: boolean;
  notify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, detail?: string) => void;
}) {
  const [data, setData] = useState<EventWindowsListResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // 覆写表单：默认留空，防止运营未选中行时误覆盖真实活动排期
  const [eventKey, setEventKey] = useState<string>('');
  const [enabled, setEnabled] = useState(true);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [waveId, setWaveId] = useState('');
  const [saving, setSaving] = useState(false);

  // 二次确认（覆写 / 清除 / 模拟入账）
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    danger?: boolean;
    confirmLabel?: string;
    changes: Array<{ label: string; before: string; after: string; danger?: boolean }>;
    onExecute: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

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

  const handleOverride = (e: FormEvent) => {
    e.preventDefault();
    const sTs = datetimeLocalToTs(startsAt);
    const eTs = datetimeLocalToTs(endsAt);
    if (sTs !== null && eTs !== null && eTs < sTs) {
      notify('warning', '结束时间不得早于开始时间');
      return;
    }
    const trimmedKey = eventKey.trim();
    const trimmedWave = waveId.trim() || null;
    setConfirmState({
      title: `确认覆写活动窗口：${trimmedKey}`,
      description: '覆写后将立即改变全服该活动的开放状态与时间窗口，并写入运营审计日志。',
      danger: !enabled,
      confirmLabel: '确认覆写',
      changes: [
        { label: '活动键名', before: trimmedKey, after: enabled ? '开启' : '关闭', danger: !enabled },
        { label: '生效时间', before: '原排期', after: `${startsAt || '立即'} ~ ${endsAt || '长期'}` },
        { label: '波次 ID', before: '—', after: trimmedWave ?? '默认' },
      ],
      onExecute: async () => {
        setSaving(true);
        try {
          await adminFetch('/admin/events/windows/override', {
            method: 'POST',
            body: {
              eventKey: trimmedKey,
              enabled,
              startsAt: sTs,
              endsAt: eTs,
              waveId: trimmedWave,
            },
          });
          notify('success', `活动窗口 ${trimmedKey} 已覆写`);
          await load();
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const setDeleteTarget = (key: string | null) => {
    if (!key) {
      setConfirmState(null);
      return;
    }
    setConfirmState({
      title: '确认清除活动热覆盖',
      description: '清除后该活动将立即回退至默认排期窗口。',
      danger: true,
      confirmLabel: '确认清除',
      changes: [{ label: 'eventKey', before: key, after: '恢复默认排期', danger: true }],
      onExecute: async () => {
        setSaving(true);
        try {
          await adminFetch(
            `/admin/events/windows/override/${encodeURIComponent(key)}`,
            { method: 'DELETE' },
          );
          notify('success', `已清除活动覆盖：${key}`, '已恢复默认排期');
          await load();
        } finally {
          setSaving(false);
        }
      },
    });
  };

  const handleMockCredit = (e: FormEvent) => {
    e.preventDefault();
    if (isProduction) return;
    if (!mockPlayerId.trim()) {
      notify('warning', '请填写目标玩家 ID');
      return;
    }
    const targetPlayerId = mockPlayerId.trim();
    const clampedCents = Math.max(1, Math.floor(mockCents));
    const refId = mockRefId.trim() || 'gm_mock';
    setConfirmState({
      title: `确认执行测试模拟入账`,
      description: '将直接向目标玩家写入充值流水与累计充值额（仅非生产环境可用）。',
      danger: true,
      confirmLabel: '确认模拟入账',
      changes: [
        { label: '目标玩家 ID', before: '—', after: targetPlayerId },
        { label: '入账金额', before: '0', after: formatYuanFromCents(clampedCents), danger: true },
        { label: '业务类型 / Ref', before: '—', after: `${PRODUCT_KIND_LABELS[mockKind]} / ${refId}` },
      ],
      onExecute: async () => {
        setMockBusy(true);
        try {
          const res = await adminFetch<MockRechargeResult>('/admin/events/mock-credit', {
            method: 'POST',
            body: {
              playerId: targetPlayerId,
              amountCents: clampedCents,
              productKind: mockKind,
              productRefId: refId,
              idempotencyKey: generateIdempotencyKey('mock'),
            },
          });
          notify(
            'success',
            '模拟入账成功',
            `本次 ${formatYuanFromCents(res.entry.amountCents)} · 累计 ${formatYuanFromCents(res.totalRechargedCents)}`,
          );
        } finally {
          setMockBusy(false);
        }
      },
    });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="活动排期与测试入账"
        subtitle={
          data
            ? `支付通道：${data.paymentChannelsEnabled ? '已开启' : '已安全关闭'} · ${data.paymentDisabledReason}`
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

      <div className="admin-card p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[12px] font-semibold text-[var(--color-fg)]">
            全量活动与商城热控清单（点击快速载入右侧排期覆盖）
          </div>
          <span className="text-[11px] text-[var(--color-fg-subtle)]">
            共 {P97_KNOWN_EVENT_KEYS.length} 个活动键 · 礼包/档位/特权卡/砸金蛋在「运营热配置」调整，VIP 成长权益在「VIP 配置」调整，CDK 在「兑换码」管理
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {P97_KNOWN_EVENT_KEYS.map((key) => {
            const win = data?.windows.find((item) => item.eventKey === key);
            const active = Boolean(win?.active);
            const selected = eventKey === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  if (win) {
                    fillForm(win);
                  } else {
                    setEventKey(key);
                    setEnabled(true);
                    setStartsAt('');
                    setEndsAt('');
                    setWaveId('');
                  }
                }}
                className={`ui-trans inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[12px] ${
                  selected
                    ? 'border-blue-400 bg-blue-500/20 text-blue-100'
                    : active
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20'
                      : 'border-[var(--color-line)] bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)] hover:border-blue-400/50 hover:text-[var(--color-fg)]'
                }`}
              >
                <span>{getEventDisplayName(key)}</span>
                <span className="font-mono text-[10px] opacity-75">{key}</span>
              </button>
            );
          })}
        </div>
      </div>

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
                    <th className="px-4 py-2 font-medium">活动名称</th>
                    <th className="px-4 py-2 font-medium">状态 / 来源</th>
                    <th className="px-4 py-2 font-medium">排期起止</th>
                    <th className="px-4 py-2 font-medium">活动期次</th>
                    <th className="px-4 py-2 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-line)]">
                  {data.windows.map((win) => (
                    <tr
                      key={win.eventKey}
                      className={`hover:bg-[var(--color-surface-hover)]/40 ${
                        eventKey === win.eventKey ? 'bg-blue-500/10' : ''
                      }`}
                    >
                      <td className="px-4 py-2.5">
                        <div className="text-[14px] font-medium text-[var(--color-fg)]">
                          {getEventDisplayName(win.eventKey)}
                        </div>
                        <div className="font-mono text-[11px] text-[var(--color-fg-subtle)]">
                          {win.eventKey}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="flex flex-wrap gap-1">
                          <Badge tone={win.active ? 'green' : win.enabled ? 'blue' : 'neutral'}>
                            {win.active ? '进行中' : win.enabled ? '未在窗内' : '已关闭'}
                          </Badge>
                          <Badge tone={win.source === 'gm_override' ? 'amber' : 'neutral'}>
                            {win.source === 'gm_override' ? '运营热覆盖' : '默认排期'}
                          </Badge>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap font-mono text-[var(--color-fg-muted)]">
                        {win.startsAt === null && win.endsAt === null ? (
                          <span className="font-sans text-[var(--color-fg-subtle)]">常驻生效</span>
                        ) : (
                          <>
                            <div>{win.startsAt ? formatTime(win.startsAt) : '立即开始'}</div>
                            <div className="text-[var(--color-fg-subtle)]">
                              至 {win.endsAt ? formatTime(win.endsAt) : '长期有效'}
                            </div>
                          </>
                        )}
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
              <span className="text-[12px] text-[var(--color-fg-muted)]">目标活动（请从左侧载入或选择）</span>
              <input
                list="known-event-keys"
                className="admin-input w-full font-mono"
                placeholder="请选择活动或点击左侧「载入编辑」"
                value={eventKey}
                onChange={(e) => setEventKey(e.target.value)}
                required
              />
              <datalist id="known-event-keys">
                {P97_KNOWN_EVENT_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {getEventDisplayName(k)} ({k})
                  </option>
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
              <span className="text-[12px] text-[var(--color-fg-muted)]">活动期次编号（可选）</span>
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
              disabled={saving || !eventKey.trim()}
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
                测试模拟入账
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
                placeholder="输入目标玩家 ID"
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
              <span className="text-[12px] text-[var(--color-fg-muted)]">商品档位标识</span>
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
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description}
        danger={confirmState?.danger ?? false}
        confirmLabel={confirmState?.confirmLabel}
        changes={confirmState?.changes ?? []}
        busy={confirmBusy || saving || mockBusy}
        onCancel={() => setConfirmState(null)}
        onConfirm={async () => {
          if (!confirmState) return;
          setConfirmBusy(true);
          try {
            await confirmState.onExecute();
            setConfirmState(null);
          } catch (err) {
            notify('error', '操作执行失败', err instanceof Error ? err.message : undefined);
          } finally {
            setConfirmBusy(false);
          }
        }}
      />
    </div>
  );
}
