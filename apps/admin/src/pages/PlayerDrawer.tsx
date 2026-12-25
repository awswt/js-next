import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  CreditCard,
  Gift,
  KeyRound,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { adminFetch } from '../lib/api';
import { formatNumber, formatShortTime, formatTime, formatYuanFromCents } from '../lib/format';
import {
  PRIVILEGE_CARD_LABELS,
  type AdminItemCatalogEntry,
  type AdminPlayerDetailResponse,
  type DiffChangeRow,
  type PrivilegeCardType,
  type Reward,
} from '../lib/types';
import { DiffConfirmModal } from '../components/DiffConfirmModal';
import { RewardListEditor } from '../components/RewardListEditor';
import { Badge, EmptyState } from '../components/UiBits';

type DrawerTab = 'overview' | 'ledgers' | 'cards' | 'cdk' | 'audit' | 'actions';

interface ConfirmState {
  title: string;
  description: string;
  changes: DiffChangeRow[];
  danger: boolean;
  confirmLabel: string;
  noteLabel?: string;
  noteRequired?: boolean;
  notePlaceholder?: string;
  onExecute: (note: string) => Promise<void>;
}

const BAN_PRESETS = [
  { label: '1 小时', ms: 3600 * 1000 },
  { label: '24 小时', ms: 24 * 3600 * 1000 },
  { label: '7 天', ms: 7 * 24 * 3600 * 1000 },
  { label: '30 天', ms: 30 * 24 * 3600 * 1000 },
  { label: '永久封禁', ms: null as number | null },
];

export function PlayerDrawer({
  playerId,
  items,
  onClose,
  onMutated,
  notify,
}: {
  playerId: string | null;
  items: AdminItemCatalogEntry[];
  onClose: () => void;
  onMutated: () => void;
  notify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, detail?: string) => void;
}) {
  const [detail, setDetail] = useState<AdminPlayerDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<DrawerTab>('overview');
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [busy, setBusy] = useState(false);

  // 定向发奖与 VIP 表单
  const [grantRewards, setGrantRewards] = useState<Reward[]>([]);
  const [vipMode, setVipMode] = useState<'none' | 'growth' | 'level'>('none');
  const [vipGrowthInput, setVipGrowthInput] = useState<number>(0);
  const [vipLevelInput, setVipLevelInput] = useState<number>(0);

  // 特权卡补发表单
  const [cardType, setCardType] = useState<PrivilegeCardType>('monthly');
  const [cardDays, setCardDays] = useState<number>(30);
  const [cardReason, setCardReason] = useState('客服补发');

  // 首充双倍重置
  const [resetTierId, setResetTierId] = useState('tier_6');
  const [resetReason, setResetReason] = useState('客服核查后重置首充');

  // 封禁参数
  const [banDurationMs, setBanDurationMs] = useState<number | null>(24 * 3600 * 1000);

  const loadDetail = useCallback(async () => {
    if (!playerId) return;
    setLoading(true);
    try {
      const res = await adminFetch<AdminPlayerDetailResponse>(
        `/admin/players/${encodeURIComponent(playerId)}`,
      );
      setDetail(res);
      setVipGrowthInput(res.player.vipGrowth);
      setVipLevelInput(res.player.vipLevel);
    } catch (err) {
      notify('error', '玩家画像加载失败', err instanceof Error ? err.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [notify, playerId]);

  useEffect(() => {
    if (playerId) {
      setTab('overview');
      setGrantRewards([]);
      setVipMode('none');
      void loadDetail();
    } else {
      setDetail(null);
    }
  }, [loadDetail, playerId]);

  if (!playerId) return null;

  const p = detail?.player;

  const openGrantConfirm = () => {
    if (!p) return;
    if (grantRewards.length === 0 && vipMode === 'none') {
      notify('warning', '请先添加奖励或选择 VIP 调整项');
      return;
    }
    const changes: DiffChangeRow[] = [];
    if (grantRewards.length > 0) {
      changes.push({
        label: '定向发奖',
        before: '当前库存',
        after: `追加 ${grantRewards.length} 项奖励`,
      });
    }
    if (vipMode === 'growth') {
      changes.push({
        label: 'VIP 成长值',
        before: `${formatNumber(p.vipGrowth)}（Lv.${p.vipLevel}）`,
        after: `${formatNumber(vipGrowthInput)}（服务端重算等级）`,
      });
    } else if (vipMode === 'level') {
      changes.push({
        label: 'VIP 等级',
        before: `Lv.${p.vipLevel}`,
        after: `Lv.${vipLevelInput}（取配置最低成长值）`,
      });
    }

    setConfirmState({
      title: `确认对 ${p.name} 执行发奖/调 VIP`,
      description: '变更将在单事务内写入数据库并记录审计日志。',
      changes,
      danger: vipMode !== 'none',
      confirmLabel: '确认发放',
      onExecute: async () => {
        const body: Record<string, unknown> = {
          playerId: p.playerId,
          rewards: grantRewards,
        };
        if (vipMode === 'growth') body.setVipGrowth = Math.max(0, Math.floor(vipGrowthInput));
        if (vipMode === 'level') body.setVipLevel = Math.min(20, Math.max(0, Math.floor(vipLevelInput)));
        await adminFetch('/admin/grant', { method: 'POST', body });
        notify('success', '发奖/调控成功', `目标：${p.name}`);
        setGrantRewards([]);
        setVipMode('none');
        await loadDetail();
        onMutated();
      },
    });
  };

  const openBanConfirm = () => {
    if (!p) return;
    const presetLabel = BAN_PRESETS.find((x) => x.ms === banDurationMs)?.label ?? '自定义';
    setConfirmState({
      title: `封禁玩家「${p.name}」`,
      description: '封禁将立即生效并强制断开该玩家全部 WebSocket 在线连接。',
      changes: [
        { label: '账号状态', before: p.banned ? '已封禁' : '正常', after: presetLabel, danger: true },
        { label: '玩家 ID', before: p.playerId, after: p.username },
      ],
      danger: true,
      confirmLabel: '确认封禁并踢线',
      noteLabel: '封禁原因（必填，写入审计与玩家提示）',
      notePlaceholder: '例如：恶意利用漏洞刷取资源',
      noteRequired: true,
      onExecute: async (reason) => {
        const res = await adminFetch<{ kickedConnections: number }>(
          `/admin/players/${encodeURIComponent(p.playerId)}/ban`,
          {
            method: 'POST',
            body: { reason, durationMs: banDurationMs },
          },
        );
        notify('success', '玩家已封禁', `已断开 ${res.kickedConnections} 条连接`);
        await loadDetail();
        onMutated();
      },
    });
  };

  const openUnbanConfirm = () => {
    if (!p) return;
    setConfirmState({
      title: `解封玩家「${p.name}」`,
      description: '解除永久/临时封禁状态，玩家可立即重新登录。',
      changes: [{ label: '账号状态', before: '已封禁', after: '正常' }],
      danger: false,
      confirmLabel: '确认解封',
      onExecute: async () => {
        await adminFetch(`/admin/players/${encodeURIComponent(p.playerId)}/unban`, {
          method: 'POST',
          body: {},
        });
        notify('success', '玩家已解封', p.name);
        await loadDetail();
        onMutated();
      },
    });
  };

  const openKickConfirm = () => {
    if (!p) return;
    setConfirmState({
      title: `强制踢下线「${p.name}」`,
      description: '将立即断开该玩家所有活跃 WebSocket 连接，不封禁账号。',
      changes: [
        {
          label: '连接状态',
          before: p.online ? '在线' : '离线',
          after: '强制断开',
          danger: true,
        },
      ],
      danger: true,
      confirmLabel: '确认踢线',
      noteLabel: '踢线原因',
      notePlaceholder: '管理员强制踢下线',
      onExecute: async (reason) => {
        const res = await adminFetch<{ kickedConnections: number }>(
          `/admin/players/${encodeURIComponent(p.playerId)}/kick`,
          {
            method: 'POST',
            body: { reason: reason || '管理员强制踢下线' },
          },
        );
        notify('success', '已发送踢线指令', `断开 ${res.kickedConnections} 条连接`);
        await loadDetail();
        onMutated();
      },
    });
  };

  const runPrivilegeGrant = () => {
    if (!p || !cardReason.trim()) {
      notify('warning', '请填写特权卡补发原因');
      return;
    }
    const clampedDays = Math.min(365, Math.max(1, Math.floor(cardDays)));
    const reasonText = cardReason.trim();
    setConfirmState({
      title: `补发特权卡（${p.name}）`,
      description: '补发后将立即生效并顺延对应特权卡有效天数，操作将写入审计日志。',
      changes: [
        { label: '目标玩家', before: p.playerId, after: p.name },
        { label: '特权卡类型', before: '—', after: `${PRIVILEGE_CARD_LABELS[cardType]} +${clampedDays} 天`, danger: true },
        { label: '补发原因', before: '—', after: reasonText },
      ],
      danger: true,
      confirmLabel: '确认补发',
      onExecute: async () => {
        await adminFetch(`/admin/players/${encodeURIComponent(p.playerId)}/privilege-grant`, {
          method: 'POST',
          body: {
            cardType,
            days: clampedDays,
            reason: reasonText,
          },
        });
        notify('success', '特权卡补发成功', `${PRIVILEGE_CARD_LABELS[cardType]} +${clampedDays} 天`);
        await loadDetail();
        onMutated();
      },
    });
  };

  const openFirstRechargeReset = () => {
    if (!p || !resetTierId.trim() || !resetReason.trim()) {
      notify('warning', '请填写档位 ID 与重置原因');
      return;
    }
    setConfirmState({
      title: `重置首充双倍（${p.name}）`,
      description: '将把该玩家对应档位的充值记录标记为已重置，使其再次获得首充双倍资格。',
      changes: [
        { label: '目标档位', before: resetTierId, after: '恢复首充双倍资格', danger: true },
        { label: '原因', before: '—', after: resetReason.trim() },
      ],
      danger: true,
      confirmLabel: '确认重置',
      onExecute: async () => {
        const res = await adminFetch<{ affectedRows: number }>(
          `/admin/players/${encodeURIComponent(p.playerId)}/first-recharge-reset`,
          {
            method: 'POST',
            body: { tierId: resetTierId.trim(), reason: resetReason.trim() },
          },
        );
        notify('success', '首充双倍已重置', `影响 ${res.affectedRows} 条流水标记`);
        await loadDetail();
        onMutated();
      },
    });
  };

  const tabs: Array<[DrawerTab, string]> = [
    ['overview', '资产概览'],
    ['actions', '管控与发奖'],
    ['ledgers', '充消流水'],
    ['cards', '特权卡'],
    ['cdk', 'CDK 核销'],
    ['audit', '关联审计'],
  ];

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-[1px]">
      <div className="flex-1" onClick={onClose} />
      <aside
        className="ui-trans-drawer flex h-full w-full max-w-[520px] flex-col border-l border-[var(--color-line-strong)] bg-[var(--color-sidebar)] shadow-2xl"
        aria-label="玩家全景画像抽屉"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-line)] px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-[20px] leading-6 font-semibold text-[var(--color-fg)]">
                {p?.name ?? '加载中…'}
              </h2>
              {p ? (
                p.online ? (
                  <Badge tone="green">在线</Badge>
                ) : (
                  <Badge tone="neutral">离线</Badge>
                )
              ) : null}
              {p?.banned && (
                <Badge tone="red">{p.permanentBan ? '永久封禁' : '临时封禁'}</Badge>
              )}
              {p?.isGuest && <Badge tone="amber">游客</Badge>}
            </div>
            <div className="mt-1 truncate font-mono text-[12px] text-[var(--color-fg-subtle)]">
              {playerId} {p ? `· 账号 ${p.username}` : ''}
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="刷新画像"
              className="ui-trans rounded p-1.5 text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-fg)]"
              onClick={() => void loadDetail()}
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              aria-label="关闭抽屉"
              className="ui-trans rounded p-1.5 text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-fg)]"
              onClick={onClose}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex gap-1 overflow-x-auto border-b border-[var(--color-line)] px-4 py-2">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`ui-trans shrink-0 rounded px-2.5 py-1 text-[12px] font-medium ${
                tab === id
                  ? 'bg-blue-500/20 text-blue-200'
                  : 'text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-fg)]'
              }`}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {!detail ? (
            <div className="py-12 text-center text-[12px] text-[var(--color-fg-subtle)]">
              {loading ? '正在拉取玩家全景画像…' : '未能读取玩家详情'}
            </div>
          ) : tab === 'overview' ? (
            <div className="space-y-4">
              {p?.banned && (
                <div className="rounded-md border border-red-500/40 bg-red-500/12 px-3 py-2 text-[12px] text-red-200">
                  封禁原因：{p.banReason || '未填写'}
                  {!p.permanentBan && p.bannedUntil
                    ? ` · 解封时间：${formatTime(p.bannedUntil)}`
                    : ' · 永久封禁'}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                {[
                  ['主角等级', `Lv.${p?.level ?? 0}`],
                  ['经验值', formatNumber(p?.exp)],
                  ['VIP 等级', `Lv.${p?.vipLevel ?? 0}`],
                  ['VIP 成长值', formatNumber(p?.vipGrowth)],
                  ['元宝', formatNumber(p?.gold)],
                  ['铜钱', formatNumber(p?.copper)],
                  ['灵气', formatNumber(p?.spirit)],
                  ['粮草 / 友情', `${formatNumber(p?.stamina)} / ${formatNumber(p?.friendship)}`],
                ].map(([label, val]) => (
                  <div
                    key={label}
                    className="rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2"
                  >
                    <div className="text-[12px] text-[var(--color-fg-subtle)]">{label}</div>
                    <div className="mt-0.5 tabular-nums text-[14px] font-semibold text-[var(--color-fg)]">
                      {val}
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2.5 text-[12px] text-[var(--color-fg-muted)]">
                <div>最近登录：{formatTime(p?.lastLoginAt)}</div>
                <div className="mt-1">最近活跃：{formatTime(p?.updatedAt)}</div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="admin-btn-secondary ui-trans inline-flex items-center gap-1.5 !text-[12px]"
                  onClick={openKickConfirm}
                >
                  <LogOut className="h-3.5 w-3.5" />
                  强制踢线
                </button>
                {p?.banned ? (
                  <button
                    type="button"
                    className="admin-btn-primary ui-trans inline-flex items-center gap-1.5 !text-[12px]"
                    onClick={openUnbanConfirm}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    解除封禁
                  </button>
                ) : (
                  <button
                    type="button"
                    className="admin-btn-danger ui-trans inline-flex items-center gap-1.5 !text-[12px]"
                    onClick={openBanConfirm}
                  >
                    <Ban className="h-3.5 w-3.5" />
                    封禁账号
                  </button>
                )}
              </div>
            </div>
          ) : tab === 'actions' ? (
            <div className="space-y-5">
              {/* 定向发奖与 VIP */}
              <section className="space-y-3 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] p-3.5">
                <div className="flex items-center gap-1.5 text-[14px] font-semibold text-[var(--color-fg)]">
                  <Gift className="h-4 w-4 text-blue-300" />
                  定向发奖 / 调整 VIP
                </div>
                <RewardListEditor
                  value={grantRewards}
                  onChange={setGrantRewards}
                  items={items}
                  maxItems={12}
                  label="发放奖励"
                />
                <div className="space-y-2 border-t border-[var(--color-line)] pt-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['none', '不改 VIP'],
                        ['growth', '按成长值设置'],
                        ['level', '按目标等级设置'],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        className={`ui-trans rounded border px-2 py-1 text-[12px] ${
                          vipMode === m
                            ? 'border-blue-500/45 bg-blue-500/20 text-blue-200'
                            : 'border-[var(--color-line)] text-[var(--color-fg-muted)]'
                        }`}
                        onClick={() => setVipMode(m)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {vipMode === 'growth' && (
                    <input
                      type="number"
                      min={0}
                      max={10000000}
                      className="admin-input w-full tabular-nums"
                      value={vipGrowthInput}
                      onChange={(e) => setVipGrowthInput(Number(e.target.value))}
                      placeholder="目标 VIP 成长值（0..10000000）"
                    />
                  )}
                  {vipMode === 'level' && (
                    <input
                      type="number"
                      min={0}
                      max={20}
                      className="admin-input w-full tabular-nums"
                      value={vipLevelInput}
                      onChange={(e) => setVipLevelInput(Number(e.target.value))}
                      placeholder="目标 VIP 等级（0..20）"
                    />
                  )}
                </div>
                <button
                  type="button"
                  className="admin-btn-primary ui-trans w-full"
                  onClick={openGrantConfirm}
                >
                  预览并执行发奖/调控
                </button>
              </section>

              {/* 特权卡补发 */}
              <section className="space-y-2.5 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] p-3.5">
                <div className="flex items-center gap-1.5 text-[14px] font-semibold text-[var(--color-fg)]">
                  <CreditCard className="h-4 w-4 text-emerald-300" />
                  特权卡补发 / 延期
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className="admin-input"
                    value={cardType}
                    onChange={(e) => setCardType(e.target.value as PrivilegeCardType)}
                  >
                    <option value="weekly">周卡</option>
                    <option value="monthly">月卡</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    className="admin-input tabular-nums"
                    value={cardDays}
                    onChange={(e) => setCardDays(Number(e.target.value))}
                    placeholder="天数"
                  />
                </div>
                <input
                  type="text"
                  className="admin-input w-full"
                  value={cardReason}
                  onChange={(e) => setCardReason(e.target.value)}
                  placeholder="补发原因"
                />
                <button
                  type="button"
                  className="admin-btn-secondary ui-trans w-full"
                  disabled={busy}
                  onClick={() => void runPrivilegeGrant()}
                >
                  补发 {PRIVILEGE_CARD_LABELS[cardType]} +{cardDays} 天
                </button>
              </section>

              {/* 首充双倍重置 */}
              <section className="space-y-2.5 rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] p-3.5">
                <div className="flex items-center gap-1.5 text-[14px] font-semibold text-[var(--color-fg)]">
                  <RotateCcw className="h-4 w-4 text-amber-300" />
                  首充双倍重置
                </div>
                <input
                  type="text"
                  className="admin-input w-full font-mono"
                  value={resetTierId}
                  onChange={(e) => setResetTierId(e.target.value)}
                  placeholder="充值档位 ID（如 tier_6）"
                />
                <input
                  type="text"
                  className="admin-input w-full"
                  value={resetReason}
                  onChange={(e) => setResetReason(e.target.value)}
                  placeholder="重置原因"
                />
                <button
                  type="button"
                  className="admin-btn-danger ui-trans w-full"
                  onClick={openFirstRechargeReset}
                >
                  重置该档位首充双倍
                </button>
              </section>

              {/* 封禁与踢线 */}
              <section className="space-y-2.5 rounded-md border border-red-500/30 bg-red-500/8 p-3.5">
                <div className="flex items-center gap-1.5 text-[14px] font-semibold text-red-200">
                  <Ban className="h-4 w-4 text-red-400" />
                  封禁 / 解封 / 强制踢线
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {BAN_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      className={`ui-trans rounded border px-2 py-1 text-[12px] ${
                        banDurationMs === preset.ms
                          ? 'border-red-500/60 bg-red-500/25 text-red-100'
                          : 'border-[var(--color-line)] text-[var(--color-fg-muted)]'
                      }`}
                      onClick={() => setBanDurationMs(preset.ms)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="admin-btn-danger ui-trans flex-1"
                    onClick={openBanConfirm}
                  >
                    封禁并踢线
                  </button>
                  {p?.banned && (
                    <button
                      type="button"
                      className="admin-btn-primary ui-trans"
                      onClick={openUnbanConfirm}
                    >
                      解封
                    </button>
                  )}
                  <button
                    type="button"
                    className="admin-btn-secondary ui-trans"
                    onClick={openKickConfirm}
                  >
                    仅踢线
                  </button>
                </div>
              </section>
            </div>
          ) : tab === 'ledgers' ? (
            <div className="space-y-4">
              <div>
                <h3 className="mb-2 text-[14px] font-semibold text-[var(--color-fg)]">
                  充值流水（最近 {detail.recharges.length} 条）
                </h3>
                {detail.recharges.length === 0 ? (
                  <EmptyState title="暂无充值流水" />
                ) : (
                  <div className="space-y-1.5">
                    {detail.recharges.map((r) => (
                      <div
                        key={r.id}
                        className="rounded border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-[12px]"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-emerald-300 tabular-nums">
                            {formatYuanFromCents(r.amountCents)} ({r.currency})
                          </span>
                          <span className="font-mono text-[var(--color-fg-subtle)]">
                            {formatShortTime(r.createdAt)}
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[var(--color-fg-muted)]">
                          {r.source} · {r.productKind} · {r.productRefId}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h3 className="mb-2 text-[14px] font-semibold text-[var(--color-fg)]">
                  消费流水（最近 {detail.consumes.length} 条）
                </h3>
                {detail.consumes.length === 0 ? (
                  <EmptyState title="暂无消费流水" />
                ) : (
                  <div className="space-y-1.5">
                    {detail.consumes.map((c) => (
                      <div
                        key={c.id}
                        className="rounded border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-[12px]"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-amber-200 tabular-nums">
                            -{formatNumber(c.amount)} ({c.spendKind})
                          </span>
                          <span className="font-mono text-[var(--color-fg-subtle)]">
                            {formatShortTime(c.createdAt)}
                          </span>
                        </div>
                        <div className="mt-1 font-mono text-[var(--color-fg-muted)]">
                          {c.productKind} · {c.productRefId || '—'}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : tab === 'cards' ? (
            detail.privilegeCards.length === 0 ? (
              <EmptyState title="暂无特权卡记录" />
            ) : (
              <div className="space-y-2">
                {detail.privilegeCards.map((card) => (
                  <div
                    key={card.id}
                    className="rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-3.5 py-2.5 text-[12px]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[14px] font-semibold text-[var(--color-fg)]">
                        {PRIVILEGE_CARD_LABELS[card.cardType as PrivilegeCardType] ?? card.cardType}
                      </span>
                      <Badge tone={card.active ? 'green' : 'neutral'}>
                        {card.active ? '生效中' : '已过期'}
                      </Badge>
                    </div>
                    <div className="mt-1.5 space-y-0.5 text-[var(--color-fg-muted)]">
                      <div>到期时间：{formatTime(card.expiresAt)}</div>
                      <div>来源：{card.source} · 上次领取：{card.lastClaimDate || '—'}</div>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : tab === 'cdk' ? (
            detail.cdkRedemptions.length === 0 ? (
              <EmptyState title="暂无 CDK 核销记录" />
            ) : (
              <div className="space-y-2">
                {detail.cdkRedemptions.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-[12px]"
                  >
                    <div>
                      <div className="flex items-center gap-1.5 font-mono text-[var(--color-fg)]">
                        <KeyRound className="h-3.5 w-3.5 text-blue-300" />
                        {item.codeMasked}
                      </div>
                      <div className="mt-0.5 text-[var(--color-fg-subtle)]">批次：{item.batchId}</div>
                    </div>
                    <span className="font-mono text-[var(--color-fg-muted)]">
                      {formatShortTime(item.redeemedAt)}
                    </span>
                  </div>
                ))}
              </div>
            )
          ) : detail.recentAudits.length === 0 ? (
            <EmptyState title="暂无针对该玩家的审计日志" />
          ) : (
            <div className="space-y-2">
              {detail.recentAudits.map((row) => (
                <div
                  key={row.id}
                  className="rounded-md border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-[12px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge tone="blue">{row.action}</Badge>
                    <span className="font-mono text-[var(--color-fg-subtle)]">
                      {formatShortTime(row.createdAt)}
                    </span>
                  </div>
                  <div className="mt-1 text-[14px] text-[var(--color-fg)]">{row.summary}</div>
                  <div className="mt-0.5 text-[var(--color-fg-subtle)]">操作人：{row.actorName}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>

      <DiffConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description}
        changes={confirmState?.changes ?? []}
        danger={confirmState?.danger ?? true}
        confirmLabel={confirmState?.confirmLabel}
        noteLabel={confirmState?.noteLabel}
        notePlaceholder={confirmState?.notePlaceholder}
        noteRequired={confirmState?.noteRequired}
        busy={busy}
        onCancel={() => setConfirmState(null)}
        onConfirm={async (note) => {
          if (!confirmState) return;
          setBusy(true);
          try {
            await confirmState.onExecute(note);
            setConfirmState(null);
          } catch (err) {
            notify('error', '操作执行失败', err instanceof Error ? err.message : undefined);
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}
