import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Award, RefreshCw, Search, Users } from 'lucide-react';
import { adminFetch } from '../lib/api';
import { formatNumber, formatShortTime } from '../lib/format';
import type {
  AdminItemCatalogEntry,
  AdminPlayerListItem,
  AdminPlayerListResponse,
} from '../lib/types';
import { Badge, EmptyState, PageHeader, Pagination } from '../components/UiBits';
import { CrownQueuePanel } from './CrownQueuePanel';
import { PlayerDrawer } from './PlayerDrawer';

export function PlayersPage({
  items,
  pendingCrownCount,
  onCrownUpdated,
  notify,
}: {
  items: AdminItemCatalogEntry[];
  pendingCrownCount: number;
  onCrownUpdated?: () => void;
  notify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, detail?: string) => void;
}) {
  const [subTab, setSubTab] = useState<'list' | 'crown'>('list');
  const [queryInput, setQueryInput] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [bannedOnly, setBannedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [limit] = useState(20);
  const [rows, setRows] = useState<AdminPlayerListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const loadPlayers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch<AdminPlayerListResponse>('/admin/players', {
        query: {
          q: appliedQ,
          page,
          limit,
          onlineOnly,
          bannedOnly,
        },
      });
      setRows(res.items ?? []);
      setTotal(res.total ?? 0);
    } catch (err) {
      notify('error', '玩家列表加载失败', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [appliedQ, bannedOnly, limit, notify, onlineOnly, page]);

  useEffect(() => {
    if (subTab === 'list') {
      void loadPlayers();
    }
  }, [loadPlayers, subTab]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
    setAppliedQ(queryInput.trim());
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="玩家与客服管控"
        subtitle="检索玩家资产画像、定向发奖/调 VIP、特权卡补发、封禁踢线与自助冠名审核"
        actions={
          <div className="flex items-center gap-1.5 rounded-md border border-[var(--color-line)] bg-[var(--color-sidebar)] p-1">
            <button
              type="button"
              className={`ui-trans inline-flex items-center gap-1.5 rounded px-3 py-1 text-[12px] font-medium ${
                subTab === 'list'
                  ? 'bg-blue-500/25 text-blue-200'
                  : 'text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
              }`}
              onClick={() => setSubTab('list')}
            >
              <Users className="h-3.5 w-3.5" />
              玩家列表
            </button>
            <button
              type="button"
              className={`ui-trans inline-flex items-center gap-1.5 rounded px-3 py-1 text-[12px] font-medium ${
                subTab === 'crown'
                  ? 'bg-amber-500/25 text-amber-200'
                  : 'text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
              }`}
              onClick={() => setSubTab('crown')}
            >
              <Award className="h-3.5 w-3.5" />
              冠名审核
              {pendingCrownCount > 0 && (
                <span className="tabular-nums rounded-full bg-amber-500 px-1.5 text-[11px] font-semibold text-black">
                  {pendingCrownCount}
                </span>
              )}
            </button>
          </div>
        }
      />

      {subTab === 'crown' ? (
        <CrownQueuePanel notify={notify} onReviewed={onCrownUpdated} />
      ) : (
        <div className="space-y-3">
          <form
            onSubmit={handleSearchSubmit}
            className="admin-card flex flex-wrap items-center gap-2.5 px-4 py-3"
          >
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-[var(--color-fg-subtle)]" />
              <input
                type="text"
                className="admin-input w-full !pl-8"
                placeholder="搜索角色名、玩家 ID 或登录账号"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
              />
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 px-1 text-[12px] text-[var(--color-fg-muted)]">
              <input
                type="checkbox"
                checked={onlineOnly}
                onChange={(e) => {
                  setOnlineOnly(e.target.checked);
                  setPage(1);
                }}
              />
              仅看在线
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 px-1 text-[12px] text-[var(--color-fg-muted)]">
              <input
                type="checkbox"
                checked={bannedOnly}
                onChange={(e) => {
                  setBannedOnly(e.target.checked);
                  setPage(1);
                }}
              />
              仅看封禁
            </label>
            <button type="submit" className="admin-btn-primary ui-trans">
              查询
            </button>
            <button
              type="button"
              className="admin-btn-secondary ui-trans inline-flex items-center gap-1"
              onClick={() => void loadPlayers()}
              disabled={loading}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              刷新
            </button>
          </form>

          {rows.length === 0 ? (
            <EmptyState
              title={loading ? '正在检索玩家…' : '未查询到匹配玩家'}
              description="尝试清空关键词或取消筛选条件。"
            />
          ) : (
            <div className="admin-card overflow-hidden px-4 pb-3">
              <div className="-mx-4 overflow-x-auto">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead className="bg-[var(--color-surface-raised)] text-[var(--color-fg-muted)]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">角色 / 账号</th>
                      <th className="px-4 py-2.5 font-medium">状态</th>
                      <th className="px-4 py-2.5 font-medium">等级 / VIP</th>
                      <th className="px-4 py-2.5 text-right font-medium">元宝</th>
                      <th className="px-4 py-2.5 text-right font-medium">铜钱</th>
                      <th className="px-4 py-2.5 text-right font-medium">灵气</th>
                      <th className="px-4 py-2.5 font-medium">最近活跃</th>
                      <th className="w-[108px] whitespace-nowrap px-4 py-2.5 text-right font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-line)]">
                    {rows.map((p) => (
                      <tr
                        key={p.playerId}
                        className="ui-trans cursor-pointer hover:bg-[var(--color-surface-hover)]/50"
                        onClick={() => setSelectedId(p.playerId)}
                      >
                        <td className="max-w-[280px] px-4 py-2.5">
                          <div className="truncate text-[14px] font-medium text-[var(--color-fg)]" title={p.name}>
                            {p.name}
                          </div>
                          <div
                            className="truncate font-mono text-[12px] text-[var(--color-fg-subtle)]"
                            title={`${p.username} · ${p.playerId}`}
                          >
                            {p.username} · {p.playerId}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <div className="flex flex-wrap gap-1">
                            {p.online ? (
                              <Badge tone="green">在线</Badge>
                            ) : (
                              <Badge tone="neutral">离线</Badge>
                            )}
                            {p.banned && (
                              <Badge tone="red">{p.permanentBan ? '永封' : '临封'}</Badge>
                            )}
                            {p.isGuest && <Badge tone="amber">游客</Badge>}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap tabular-nums">
                          <div className="text-[14px] text-[var(--color-fg)]">Lv.{p.level}</div>
                          <div className="text-[12px] text-amber-300">
                            VIP {p.vipLevel}（{formatNumber(p.vipGrowth)}）
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[14px] text-amber-200">
                          {formatNumber(p.gold)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--color-fg)]">
                          {formatNumber(p.copper)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--color-fg)]">
                          {formatNumber(p.spirit)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap font-mono tabular-nums text-[var(--color-fg-muted)]">
                          {formatShortTime(p.updatedAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right">
                          <button
                            type="button"
                            className="admin-btn-secondary ui-trans shrink-0 whitespace-nowrap !px-2.5 !py-1 !text-[12px]"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedId(p.playerId);
                            }}
                          >
                            全景抽屉
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={page}
                limit={limit}
                total={total}
                onChange={setPage}
                disabled={loading}
              />
            </div>
          )}
        </div>
      )}

      <PlayerDrawer
        playerId={selectedId}
        items={items}
        onClose={() => setSelectedId(null)}
        onMutated={() => void loadPlayers()}
        notify={notify}
      />
    </div>
  );
}
