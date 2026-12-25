import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Download, KeyRound, Plus, Power, RefreshCw, Search } from 'lucide-react';
import { adminFetch } from '../lib/api';
import {
  datetimeLocalToTs,
  formatNumber,
  formatRewardListBrief,
  formatShortTime,
  formatTime,
  sanitizeCsvCell,
  triggerTextDownload,
} from '../lib/format';
import type {
  AdminItemCatalogEntry,
  CdkBatchSummary,
  CdkGeneratedItem,
  CdkRedemptionRow,
  DiffChangeRow,
  PaginatedResponse,
  RecentCdkEntry,
  Reward,
} from '../lib/types';
import { DiffConfirmModal } from '../components/DiffConfirmModal';
import { RewardListEditor } from '../components/RewardListEditor';
import { Badge, EmptyState, PageHeader, Pagination } from '../components/UiBits';

export function CdkPage({
  items,
  recentCdks,
  onRefreshBootstrap,
  notify,
}: {
  items: AdminItemCatalogEntry[];
  recentCdks: RecentCdkEntry[];
  onRefreshBootstrap: () => Promise<void>;
  notify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, detail?: string) => void;
}) {
  const [subTab, setSubTab] = useState<'batches' | 'create' | 'codes' | 'redemptions'>('batches');
  const [batches, setBatches] = useState<CdkBatchSummary[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(true);

  // 生成表单
  const [mode, setMode] = useState<'batch' | 'custom'>('batch');
  const [customCode, setCustomCode] = useState('');
  const [count, setCount] = useState(5);
  const [batchId, setBatchId] = useState(`batch_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`);
  const [maxRedemptions, setMaxRedemptions] = useState(1);
  const [startsAt, setStartsAt] = useState('');
  const [expiresAt, setExpiresAt] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [rewards, setRewards] = useState<Reward[]>([{ type: 'GOLD', amount: 100 }]);
  const [creating, setCreating] = useState(false);
  const [lastGenerated, setLastGenerated] = useState<{ batchId: string; rows: CdkGeneratedItem[] } | null>(null);

  // 核销流水
  const [redFilterBatch, setRedFilterBatch] = useState('');
  const [redFilterPlayer, setRedFilterPlayer] = useState('');
  const [redPage, setRedPage] = useState(1);
  const [redData, setRedData] = useState<PaginatedResponse<CdkRedemptionRow>>({
    total: 0,
    page: 1,
    limit: 50,
    items: [],
  });
  const [loadingRed, setLoadingRed] = useState(false);

  // 二次确认弹窗
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    changes: DiffChangeRow[];
    danger: boolean;
    onExecute: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const itemsById = useMemo(() => {
    const map = new Map<string, AdminItemCatalogEntry>();
    for (const item of items) map.set(item.id, item);
    return map;
  }, [items]);

  const loadBatches = useCallback(async () => {
    setLoadingBatches(true);
    try {
      const res = await adminFetch<{ batches: CdkBatchSummary[] }>('/admin/cdk/batches');
      setBatches(res.batches ?? []);
    } catch (err) {
      notify('error', 'CDK 批次加载失败', err instanceof Error ? err.message : undefined);
    } finally {
      setLoadingBatches(false);
    }
  }, [notify]);

  const loadRedemptions = useCallback(async () => {
    setLoadingRed(true);
    try {
      const res = await adminFetch<PaginatedResponse<CdkRedemptionRow>>('/admin/cdk/redemptions', {
        query: {
          batchId: redFilterBatch.trim() || undefined,
          playerId: redFilterPlayer.trim() || undefined,
          page: redPage,
          limit: 50,
        },
      });
      setRedData(res);
    } catch (err) {
      notify('error', '核销流水加载失败', err instanceof Error ? err.message : undefined);
    } finally {
      setLoadingRed(false);
    }
  }, [notify, redFilterBatch, redFilterPlayer, redPage]);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  useEffect(() => {
    if (subTab === 'redemptions') void loadRedemptions();
  }, [loadRedemptions, subTab]);

  const handleCreate = (e: FormEvent) => {
    e.preventDefault();
    if (rewards.length === 0) {
      notify('warning', '请至少配置一项兑换奖励');
      return;
    }
    if (mode === 'custom' && customCode.trim().length < 4) {
      notify('warning', '自定义兑换码至少 4 位字母/数字/连字符/下划线');
      return;
    }
    const targetBatchId = batchId.trim() || 'admin_batch';
    const clampedMaxRedemptions = Math.max(1, Math.floor(maxRedemptions));
    const genCount = mode === 'custom' ? 1 : Math.min(50, Math.max(1, Math.floor(count)));
    const body: Record<string, unknown> = {
      batchId: targetBatchId,
      rewards,
      maxRedemptions: clampedMaxRedemptions,
      enabled,
      startsAt: datetimeLocalToTs(startsAt),
      expiresAt: datetimeLocalToTs(expiresAt),
      count: genCount,
    };
    if (mode === 'custom') {
      body.code = customCode.trim().toUpperCase();
    }
    setConfirmState({
      title: `确认生成 ${genCount} 个 CDK 兑换码`,
      description: '兑换码明文仅在生成返回时展示一次，请生成后立即导出保存。',
      danger: genCount >= 10 || clampedMaxRedemptions >= 10,
      changes: [
        { label: '批次 ID', before: '新建', after: targetBatchId },
        {
          label: '生成数量 / 单码核销上限',
          before: '—',
          after: `${genCount} 枚 × ${clampedMaxRedemptions} 次`,
          danger: genCount >= 10,
        },
        { label: '奖励项数 / 初始状态', before: '—', after: `${rewards.length} 项 · ${enabled ? '立即启用' : '暂不启用'}` },
      ],
      onExecute: async () => {
        setCreating(true);
        try {
          const res = await adminFetch<{ generated: CdkGeneratedItem[] }>('/admin/cdk', {
            method: 'POST',
            body,
          });
          setLastGenerated({ batchId: targetBatchId, rows: res.generated ?? [] });
          notify('success', `成功生成 ${res.generated?.length ?? 0} 个 CDK`, '请立即导出明文，服务端仅保存哈希');
          await Promise.all([loadBatches(), onRefreshBootstrap()]);
        } finally {
          setCreating(false);
        }
      },
    });
  };

  const exportGeneratedCsv = () => {
    if (!lastGenerated) return;
    const lines = [
      'batchId,id,code,codeMasked',
      ...lastGenerated.rows.map((r) =>
        [lastGenerated.batchId, r.id, r.code, r.codeMasked].map(sanitizeCsvCell).join(','),
      ),
    ];
    triggerTextDownload(`cdk-${lastGenerated.batchId}.csv`, lines.join('\n'), 'text/csv;charset=utf-8');
  };

  const exportGeneratedTxt = () => {
    if (!lastGenerated) return;
    triggerTextDownload(
      `cdk-${lastGenerated.batchId}.txt`,
      lastGenerated.rows.map((r) => r.code).join('\n'),
    );
  };

  const requestBatchToggle = (batch: CdkBatchSummary, nextEnabled: boolean) => {
    setConfirmState({
      title: `${nextEnabled ? '启用' : '停用/作废'} CDK 批次`,
      description: nextEnabled
        ? '启用后，该批次下未过期且尚有余量的兑换码将恢复可用。'
        : '后端暂未提供物理删除接口，执行后将把该批次全部兑换码设为 disabled（可再启用）。',
      danger: !nextEnabled,
      changes: [
        { label: '批次 ID', before: batch.batchId, after: `${batch.codeCount} 个兑换码` },
        {
          label: '状态切换',
          before: `启用 ${batch.enabledCount} / ${batch.codeCount}`,
          after: nextEnabled ? '全部启用' : '全部停用（disabled）',
          danger: !nextEnabled,
        },
      ],
      onExecute: async () => {
        await adminFetch(`/admin/cdk/batch/${encodeURIComponent(batch.batchId)}`, {
          method: 'PATCH',
          body: { enabled: nextEnabled },
        });
        notify('success', nextEnabled ? '批次已启用' : '批次已停用', batch.batchId);
        await Promise.all([loadBatches(), onRefreshBootstrap()]);
      },
    });
  };

  const requestSingleToggle = (code: RecentCdkEntry, nextEnabled: boolean) => {
    setConfirmState({
      title: `${nextEnabled ? '启用' : '停用/作废'}单个 CDK`,
      description: nextEnabled ? '恢复该兑换码可用状态。' : '将该兑换码设为停用（disabled）。',
      danger: !nextEnabled,
      changes: [
        { label: '兑换码（脱敏）', before: code.codeMasked, after: code.batchId },
        {
          label: '状态',
          before: code.enabled ? '启用' : '停用',
          after: nextEnabled ? '启用' : '停用',
          danger: !nextEnabled,
        },
      ],
      onExecute: async () => {
        await adminFetch(`/admin/cdk/${encodeURIComponent(code.id)}`, {
          method: 'PATCH',
          body: { enabled: nextEnabled },
        });
        notify('success', nextEnabled ? '已启用' : '已停用', code.codeMasked);
        await Promise.all([loadBatches(), onRefreshBootstrap()]);
      },
    });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="CDK 兑换码中心"
        subtitle="批次统计与核销进度、批量随机/自定义生成、明文一次性导出及核销流水追踪"
        actions={
          <div className="flex flex-wrap items-center gap-1 rounded-md border border-[var(--color-line)] bg-[var(--color-sidebar)] p-1">
            {(
              [
                ['batches', '批次汇总'],
                ['create', '生成兑换码'],
                ['codes', '近期单码'],
                ['redemptions', '核销流水'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`ui-trans rounded px-2.5 py-1 text-[12px] font-medium ${
                  subTab === k
                    ? 'bg-blue-500/25 text-blue-200'
                    : 'text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
                }`}
                onClick={() => setSubTab(k)}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />

      {subTab === 'batches' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              className="admin-btn-secondary ui-trans inline-flex items-center gap-1 !text-[12px]"
              onClick={() => void loadBatches()}
              disabled={loadingBatches}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingBatches ? 'animate-spin' : ''}`} />
              刷新批次
            </button>
          </div>
          {batches.length === 0 ? (
            <EmptyState
              title="暂无 CDK 批次"
              description="前往「生成兑换码」创建首批活动或补偿兑换码。"
              action={
                <button
                  type="button"
                  className="admin-btn-primary ui-trans inline-flex items-center gap-1"
                  onClick={() => setSubTab('create')}
                >
                  <Plus className="h-4 w-4" />
                  立即生成
                </button>
              }
            />
          ) : (
            <div className="admin-card overflow-x-auto">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead className="bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">批次 ID / 奖励</th>
                    <th className="px-4 py-2.5 font-medium">码数量 / 启用</th>
                    <th className="px-4 py-2.5 font-medium">核销进度</th>
                    <th className="px-4 py-2.5 font-medium">有效期</th>
                    <th className="px-4 py-2.5 text-right font-medium">整批操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-line)]">
                  {batches.map((b) => {
                    const pct = b.totalQuota > 0 ? Math.min(100, Math.round((b.redeemedCount / b.totalQuota) * 100)) : 0;
                    return (
                      <tr key={b.batchId} className="hover:bg-[var(--color-surface-hover)]/40">
                        <td className="px-4 py-2.5">
                          <div className="font-mono text-[14px] font-medium text-[var(--color-fg)]">
                            {b.batchId}
                          </div>
                          <div className="mt-0.5 text-[12px] text-[var(--color-fg-subtle)]">
                            {formatRewardListBrief(b.rewards, itemsById)}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">
                          <Badge tone={b.enabledCount > 0 ? 'green' : 'red'}>
                            启用 {b.enabledCount} / {b.codeCount}
                          </Badge>
                        </td>
                        <td className="min-w-[160px] px-4 py-2.5">
                          <div className="mb-1 flex justify-between tabular-nums text-[var(--color-fg-muted)]">
                            <span>
                              {formatNumber(b.redeemedCount)} / {formatNumber(b.totalQuota)}
                            </span>
                            <span>{pct}%</span>
                          </div>
                          <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                            <div className="h-full bg-blue-400" style={{ width: `${pct}%` }} />
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap font-mono text-[var(--color-fg-muted)]">
                          <div>{b.startsAt ? formatShortTime(b.startsAt) : '立即生效'}</div>
                          <div className="text-[var(--color-fg-subtle)]">
                            至 {b.expiresAt ? formatShortTime(b.expiresAt) : '长期有效'}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              className="admin-btn-secondary ui-trans !px-2 !py-1 !text-[12px]"
                              onClick={() => {
                                setRedFilterBatch(b.batchId);
                                setRedPage(1);
                                setSubTab('redemptions');
                              }}
                            >
                              查核销
                            </button>
                            {b.enabledCount < b.codeCount && (
                              <button
                                type="button"
                                className="admin-btn-primary ui-trans !px-2 !py-1 !text-[12px]"
                                onClick={() => requestBatchToggle(b, true)}
                              >
                                全启用
                              </button>
                            )}
                            {b.enabledCount > 0 && (
                              <button
                                type="button"
                                className="admin-btn-danger ui-trans !px-2 !py-1 !text-[12px]"
                                onClick={() => requestBatchToggle(b, false)}
                              >
                                全停用
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'create' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <form onSubmit={handleCreate} className="admin-card space-y-4 p-4 xl:col-span-7">
            <div className="flex gap-2">
              <button
                type="button"
                className={`ui-trans rounded border px-3 py-1.5 text-[12px] font-medium ${
                  mode === 'batch'
                    ? 'border-blue-500/50 bg-blue-500/20 text-blue-200'
                    : 'border-[var(--color-line)] text-[var(--color-fg-muted)]'
                }`}
                onClick={() => setMode('batch')}
              >
                批量随机生成（1–50 个）
              </button>
              <button
                type="button"
                className={`ui-trans rounded border px-3 py-1.5 text-[12px] font-medium ${
                  mode === 'custom'
                    ? 'border-blue-500/50 bg-blue-500/20 text-blue-200'
                    : 'border-[var(--color-line)] text-[var(--color-fg-muted)]'
                }`}
                onClick={() => setMode('custom')}
              >
                自定义通用码
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-[12px] text-[var(--color-fg-muted)]">批次 ID</span>
                <input
                  type="text"
                  className="admin-input w-full font-mono"
                  value={batchId}
                  onChange={(e) => setBatchId(e.target.value)}
                  required
                />
              </label>

              {mode === 'custom' ? (
                <label className="space-y-1">
                  <span className="text-[12px] text-[var(--color-fg-muted)]">自定义兑换码</span>
                  <input
                    type="text"
                    className="admin-input w-full font-mono uppercase"
                    placeholder="如：VIP666"
                    value={customCode}
                    onChange={(e) => setCustomCode(e.target.value)}
                  />
                </label>
              ) : (
                <label className="space-y-1">
                  <span className="text-[12px] text-[var(--color-fg-muted)]">生成数量（1–50）</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    className="admin-input w-full tabular-nums"
                    value={count}
                    onChange={(e) => setCount(Number(e.target.value))}
                  />
                </label>
              )}

              <label className="space-y-1">
                <span className="text-[12px] text-[var(--color-fg-muted)]">单码最大核销次数</span>
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  className="admin-input w-full tabular-nums"
                  value={maxRedemptions}
                  onChange={(e) => setMaxRedemptions(Number(e.target.value))}
                />
              </label>
              <label className="flex cursor-pointer items-center gap-2 pt-5 text-[12px] text-[var(--color-fg)]">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                生成后立即启用
              </label>
              <label className="space-y-1">
                <span className="text-[12px] text-[var(--color-fg-muted)]">生效时间（留空立即）</span>
                <input
                  type="datetime-local"
                  className="admin-input w-full"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span className="text-[12px] text-[var(--color-fg-muted)]">过期时间（留空长期）</span>
                <input
                  type="datetime-local"
                  className="admin-input w-full"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
              </label>
            </div>

            <RewardListEditor
              value={rewards}
              onChange={setRewards}
              items={items}
              maxItems={12}
              label="兑换奖励清单"
            />

            <button
              type="submit"
              disabled={creating}
              className="admin-btn-primary ui-trans inline-flex items-center gap-1.5"
            >
              <KeyRound className="h-4 w-4" />
              {creating ? '正在生成…' : '立即生成 CDK'}
            </button>
          </form>

          <div className="admin-card flex flex-col gap-3 p-4 xl:col-span-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-[var(--color-fg)]">
                当次明文导出区
              </h2>
              {lastGenerated && (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    className="admin-btn-secondary ui-trans inline-flex items-center gap-1 !px-2.5 !py-1 !text-[12px]"
                    onClick={exportGeneratedCsv}
                  >
                    <Download className="h-3.5 w-3.5" />
                    CSV
                  </button>
                  <button
                    type="button"
                    className="admin-btn-secondary ui-trans inline-flex items-center gap-1 !px-2.5 !py-1 !text-[12px]"
                    onClick={exportGeneratedTxt}
                  >
                    <Download className="h-3.5 w-3.5" />
                    TXT
                  </button>
                </div>
              )}
            </div>
            <p className="text-[12px] text-[var(--color-fg-subtle)]">
              服务端仅存储 HMAC 哈希，页面刷新后明文无法再次读取，请生成后立即导出留档。
            </p>
            {lastGenerated ? (
              <div className="max-h-[380px] space-y-1 overflow-y-auto rounded-md border border-[var(--color-line)] bg-[var(--color-canvas)] p-3 font-mono text-[12px]">
                {lastGenerated.rows.map((r) => (
                  <div key={r.id} className="flex justify-between text-emerald-300">
                    <span>{r.code}</span>
                    <span className="text-[var(--color-fg-subtle)]">{r.codeMasked}</span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState title="尚未生成新批次" description="提交左侧表单后此处将显示明文列表。" />
            )}
          </div>
        </div>
      )}

      {subTab === 'codes' && (
        <div className="admin-card overflow-x-auto">
          <table className="w-full border-collapse text-left text-[12px]">
            <thead className="bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">脱敏码</th>
                <th className="px-4 py-2.5 font-medium">批次</th>
                <th className="px-4 py-2.5 font-medium">奖励摘要</th>
                <th className="px-4 py-2.5 font-medium">已核销 / 上限</th>
                <th className="px-4 py-2.5 font-medium">状态</th>
                <th className="px-4 py-2.5 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--color-line)]">
              {recentCdks.map((c) => (
                <tr key={c.id} className="hover:bg-[var(--color-surface-hover)]/40">
                  <td className="px-4 py-2.5 font-mono text-[14px] text-[var(--color-fg)]">
                    {c.codeMasked}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[var(--color-fg-muted)]">{c.batchId}</td>
                  <td className="px-4 py-2.5 text-[var(--color-fg-muted)]">
                    {formatRewardListBrief(c.rewards, itemsById)}
                  </td>
                  <td className="px-4 py-2.5 tabular-nums text-[var(--color-fg)]">
                    {c.redeemedCount} / {c.maxRedemptions}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge tone={c.enabled ? 'green' : 'red'}>
                      {c.enabled ? '启用' : '停用'}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      className={`${c.enabled ? 'admin-btn-danger' : 'admin-btn-primary'} ui-trans inline-flex items-center gap-1 !px-2 !py-1 !text-[12px]`}
                      onClick={() => requestSingleToggle(c, !c.enabled)}
                    >
                      <Power className="h-3 w-3" />
                      {c.enabled ? '停用' : '启用'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'redemptions' && (
        <div className="space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setRedPage(1);
              void loadRedemptions();
            }}
            className="admin-card flex flex-wrap items-center gap-2.5 px-4 py-3"
          >
            <input
              type="text"
              className="admin-input w-48 font-mono"
              placeholder="筛选批次 ID"
              value={redFilterBatch}
              onChange={(e) => setRedFilterBatch(e.target.value)}
            />
            <input
              type="text"
              className="admin-input w-56 font-mono"
              placeholder="筛选玩家 ID"
              value={redFilterPlayer}
              onChange={(e) => setRedFilterPlayer(e.target.value)}
            />
            <button
              type="submit"
              className="admin-btn-primary ui-trans inline-flex items-center gap-1"
              disabled={loadingRed}
            >
              <Search className="h-4 w-4" />
              查询流水
            </button>
          </form>

          {redData.items.length === 0 ? (
            <EmptyState title="暂无核销记录" />
          ) : (
            <div className="admin-card overflow-hidden px-4 pb-3">
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead className="bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)]">
                    <tr>
                      <th className="px-4 py-2 font-medium">核销时间</th>
                      <th className="px-4 py-2 font-medium">批次 / 脱敏码</th>
                      <th className="px-4 py-2 font-medium">玩家</th>
                      <th className="px-4 py-2 font-medium">奖励快照</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-line)]">
                    {redData.items.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-2 whitespace-nowrap font-mono tabular-nums text-[var(--color-fg-muted)]">
                          {formatTime(r.redeemedAt)}
                        </td>
                        <td className="px-4 py-2 font-mono">
                          <div className="text-[var(--color-fg)]">{r.codeMasked}</div>
                          <div className="text-[var(--color-fg-subtle)]">{r.batchId}</div>
                        </td>
                        <td className="px-4 py-2">
                          <div className="text-[14px] text-[var(--color-fg)]">{r.playerName}</div>
                          <div className="font-mono text-[var(--color-fg-subtle)]">{r.playerId}</div>
                        </td>
                        <td className="max-w-[300px] truncate px-4 py-2 font-mono text-[var(--color-fg-muted)]">
                          {r.rewardSnapshotJson}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={redPage}
                limit={redData.limit}
                total={redData.total}
                onChange={setRedPage}
                disabled={loadingRed}
              />
            </div>
          )}
        </div>
      )}

      <DiffConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description}
        changes={confirmState?.changes ?? []}
        danger={confirmState?.danger ?? true}
        busy={confirmBusy}
        onCancel={() => setConfirmState(null)}
        onConfirm={async () => {
          if (!confirmState) return;
          setConfirmBusy(true);
          try {
            await confirmState.onExecute();
            setConfirmState(null);
          } catch (err) {
            notify('error', '操作失败', err instanceof Error ? err.message : undefined);
          } finally {
            setConfirmBusy(false);
          }
        }}
      />
    </div>
  );
}
