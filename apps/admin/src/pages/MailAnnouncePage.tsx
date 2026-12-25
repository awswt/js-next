import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Mail, Megaphone, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import { adminFetch } from '../lib/api';
import {
  datetimeLocalToTs,
  formatShortTime,
  generateIdempotencyKey,
  tsToDatetimeLocal,
} from '../lib/format';
import {
  ANNOUNCEMENT_SEVERITY_LABELS,
  type AdminItemCatalogEntry,
  type AnnouncementSeverity,
  type AnnouncementView,
  type Reward,
} from '../lib/types';
import { DiffConfirmModal } from '../components/DiffConfirmModal';
import { RewardListEditor } from '../components/RewardListEditor';
import { Badge, EmptyState, PageHeader } from '../components/UiBits';

export function MailAnnouncePage({
  items,
  notify,
}: {
  items: AdminItemCatalogEntry[];
  notify: (tone: 'success' | 'error' | 'warning' | 'info', title: string, detail?: string) => void;
}) {
  const [subTab, setSubTab] = useState<'mail' | 'announce'>('mail');

  // 邮件广播表单
  const [scope, setScope] = useState<'all' | 'level' | 'target'>('target');
  const [targetIdsText, setTargetIdsText] = useState('');
  const [minLevel, setMinLevel] = useState(1);
  const [mailTitle, setMailTitle] = useState('');
  const [mailBody, setMailBody] = useState('');
  const [mailExpires, setMailExpires] = useState('');
  const [attachments, setAttachments] = useState<Reward[]>([]);
  const [idemKey, setIdemKey] = useState(() => generateIdempotencyKey('mail'));
  const [mailConfirm, setMailConfirm] = useState(false);
  const [sendingMail, setSendingMail] = useState(false);

  // 滚动公告
  const [announcements, setAnnouncements] = useState<AnnouncementView[]>([]);
  const [loadingAnn, setLoadingAnn] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [annTitle, setAnnTitle] = useState('');
  const [annContent, setAnnContent] = useState('');
  const [annSeverity, setAnnSeverity] = useState<AnnouncementSeverity>('info');
  const [annEnabled, setAnnEnabled] = useState(true);
  const [annStartsAt, setAnnStartsAt] = useState('');
  const [annExpiresAt, setAnnExpiresAt] = useState('');
  const [savingAnn, setSavingAnn] = useState(false);
  const [deleteAnnTarget, setDeleteAnnTarget] = useState<AnnouncementView | null>(null);
  const [annConfirm, setAnnConfirm] = useState<{
    title: string;
    description: string;
    danger?: boolean;
    confirmLabel?: string;
    changes: Array<{ label: string; before: string; after: string; danger?: boolean }>;
    onExecute: () => Promise<void>;
  } | null>(null);

  const loadAnnouncements = useCallback(async () => {
    setLoadingAnn(true);
    try {
      const res = await adminFetch<{ announcements: AnnouncementView[] }>('/admin/announcements');
      setAnnouncements(res.announcements ?? []);
    } catch (err) {
      notify('error', '公告列表加载失败', err instanceof Error ? err.message : undefined);
    } finally {
      setLoadingAnn(false);
    }
  }, [notify]);

  useEffect(() => {
    if (subTab === 'announce') void loadAnnouncements();
  }, [loadAnnouncements, subTab]);

  const parsedTargetIds = targetIdsText
    .split(/[\s,;，；]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const scopeLabel =
    scope === 'all'
      ? '全服所有玩家'
      : scope === 'level'
        ? `等级 ≥ Lv.${minLevel} 的全部玩家`
        : `指定 ${parsedTargetIds.length} 名玩家`;

  const requestSendMail = (e: FormEvent) => {
    e.preventDefault();
    if (!mailTitle.trim() || !mailBody.trim()) {
      notify('warning', '请填写邮件标题与正文');
      return;
    }
    if (scope === 'target' && parsedTargetIds.length === 0) {
      notify('warning', '定向发信请至少填写一个玩家 ID');
      return;
    }
    setMailConfirm(true);
  };

  const executeSendMail = async () => {
    setSendingMail(true);
    try {
      const body: Record<string, unknown> = {
        title: mailTitle.trim(),
        body: mailBody.trim(),
        attachments,
        expiresAt: datetimeLocalToTs(mailExpires),
        idempotencyKey: idemKey,
      };
      if (scope === 'target') {
        body.targetPlayerIds = parsedTargetIds.slice(0, 500);
      } else if (scope === 'level') {
        body.minLevel = Math.max(1, Math.min(200, Math.floor(minLevel)));
      }
      const res = await adminFetch<{
        targetCount: number;
        deliveredCount: number;
        failedCount: number;
      }>('/admin/mail/broadcast', { method: 'POST', body });
      notify(
        res.failedCount > 0 ? 'warning' : 'success',
        '系统邮件广播完成',
        `目标 ${res.targetCount} · 成功 ${res.deliveredCount} · 失败 ${res.failedCount}`,
      );
      setMailConfirm(false);
      setMailTitle('');
      setMailBody('');
      setAttachments([]);
      setIdemKey(generateIdempotencyKey('mail'));
    } catch (err) {
      notify('error', '邮件广播失败', err instanceof Error ? err.message : undefined);
    } finally {
      setSendingMail(false);
    }
  };

  const resetAnnForm = () => {
    setEditingId(null);
    setAnnTitle('');
    setAnnContent('');
    setAnnSeverity('info');
    setAnnEnabled(true);
    setAnnStartsAt('');
    setAnnExpiresAt('');
  };

  const editAnn = (ann: AnnouncementView) => {
    setEditingId(ann.id);
    setAnnTitle(ann.title);
    setAnnContent(ann.content);
    setAnnSeverity(ann.severity);
    setAnnEnabled(ann.enabled);
    setAnnStartsAt(tsToDatetimeLocal(ann.startsAt));
    setAnnExpiresAt(tsToDatetimeLocal(ann.expiresAt));
  };

  const handleSaveAnn = async (e: FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annContent.trim()) {
      notify('warning', '请填写公告标题与内容');
      return;
    }
    const payload = {
      title: annTitle.trim(),
      content: annContent.trim(),
      severity: annSeverity,
      enabled: annEnabled,
      startsAt: datetimeLocalToTs(annStartsAt),
      expiresAt: datetimeLocalToTs(annExpiresAt),
    };
    const currentEditingId = editingId;
    setAnnConfirm({
      title: currentEditingId ? '确认更新全服滚动公告' : '确认发布全服滚动公告',
      description: '生效后将向在线玩家客户端广播展示，并记录至运营审计日志。',
      danger: annSeverity === 'maintenance',
      confirmLabel: currentEditingId ? '确认更新' : '确认发布',
      changes: [
        { label: '公告标题', before: currentEditingId ? '更新中' : '新建', after: payload.title },
        {
          label: '级别与状态',
          before: '—',
          after: `${ANNOUNCEMENT_SEVERITY_LABELS[annSeverity]} · ${annEnabled ? '启用' : '停用'}`,
          danger: annSeverity === 'maintenance',
        },
        { label: '展示窗口', before: '—', after: `${annStartsAt || '立即'} ~ ${annExpiresAt || '长期'}` },
      ],
      onExecute: async () => {
        setSavingAnn(true);
        try {
          if (currentEditingId) {
            await adminFetch(`/admin/announcements/${encodeURIComponent(currentEditingId)}`, {
              method: 'PATCH',
              body: payload,
            });
            notify('success', '公告已更新并推送生效中客户端');
          } else {
            await adminFetch('/admin/announcements', {
              method: 'POST',
              body: payload,
            });
            notify('success', '公告已发布');
          }
          resetAnnForm();
          await loadAnnouncements();
        } finally {
          setSavingAnn(false);
        }
      },
    });
  };

  const toggleAnnEnabled = (ann: AnnouncementView) => {
    const nextEnabled = !ann.enabled;
    setAnnConfirm({
      title: nextEnabled ? '确认启用滚动公告' : '确认停用滚动公告',
      description: nextEnabled
        ? '启用后将立即推送至满足时间窗口的在线客户端。'
        : '停用后客户端将不再展示该条滚动公告。',
      danger: !nextEnabled,
      confirmLabel: nextEnabled ? '确认启用' : '确认停用',
      changes: [
        { label: '公告标题', before: ann.title, after: nextEnabled ? '启用' : '停用', danger: !nextEnabled },
      ],
      onExecute: async () => {
        setSavingAnn(true);
        try {
          await adminFetch(`/admin/announcements/${encodeURIComponent(ann.id)}`, {
            method: 'PATCH',
            body: { enabled: nextEnabled },
          });
          notify('success', ann.enabled ? '公告已停用' : '公告已启用', ann.title);
          await loadAnnouncements();
        } finally {
          setSavingAnn(false);
        }
      },
    });
  };

  const executeDeleteAnn = async () => {
    if (!deleteAnnTarget) return;
    setSavingAnn(true);
    try {
      await adminFetch(`/admin/announcements/${encodeURIComponent(deleteAnnTarget.id)}`, {
        method: 'DELETE',
      });
      notify('success', '公告已删除', deleteAnnTarget.title);
      setDeleteAnnTarget(null);
      await loadAnnouncements();
    } catch (err) {
      notify('error', '删除公告失败', err instanceof Error ? err.message : undefined);
    } finally {
      setSavingAnn(false);
    }
  };

  const previewClass =
    annSeverity === 'maintenance'
      ? 'border-red-500/45 bg-red-500/15 text-red-100'
      : annSeverity === 'warning'
        ? 'border-amber-500/45 bg-amber-500/15 text-amber-100'
        : 'border-blue-500/40 bg-blue-500/15 text-blue-100';

  return (
    <div className="space-y-4">
      <PageHeader
        title="邮件广播与滚动公告"
        subtitle="定向、按等级或全服系统邮件发放（内置幂等防重）与全服实时滚动公告管理"
        actions={
          <div className="flex items-center gap-1 rounded-md border border-[var(--color-line)] bg-[var(--color-sidebar)] p-1">
            <button
              type="button"
              className={`ui-trans inline-flex items-center gap-1.5 rounded px-3 py-1 text-[12px] font-medium ${
                subTab === 'mail'
                  ? 'bg-blue-500/25 text-blue-200'
                  : 'text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
              }`}
              onClick={() => setSubTab('mail')}
            >
              <Mail className="h-3.5 w-3.5" />
              邮件广播
            </button>
            <button
              type="button"
              className={`ui-trans inline-flex items-center gap-1.5 rounded px-3 py-1 text-[12px] font-medium ${
                subTab === 'announce'
                  ? 'bg-blue-500/25 text-blue-200'
                  : 'text-[var(--color-fg-muted)] hover:text-[var(--color-fg)]'
              }`}
              onClick={() => setSubTab('announce')}
            >
              <Megaphone className="h-3.5 w-3.5" />
              滚动公告
            </button>
          </div>
        }
      />

      {subTab === 'mail' ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <form onSubmit={requestSendMail} className="admin-card space-y-4 p-5 xl:col-span-7">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['target', '定向玩家 ID'],
                ['level', '按最低等级筛选'],
                ['all', '全服广播'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`ui-trans rounded border px-3 py-1.5 text-[12px] font-medium ${
                  scope === k
                    ? k === 'all'
                      ? 'border-red-500/50 bg-red-500/20 text-red-200'
                      : 'border-blue-500/50 bg-blue-500/20 text-blue-200'
                    : 'border-[var(--color-line)] text-[var(--color-fg-muted)]'
                }`}
                onClick={() => setScope(k)}
              >
                {label}
              </button>
            ))}
          </div>

          {scope === 'target' && (
            <label className="block space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">
                目标玩家 ID（支持空格/逗号/换行分隔，最多 500 人；已识别 {parsedTargetIds.length} 人）
              </span>
              <textarea
                rows={3}
                className="admin-input w-full font-mono !text-[12px]"
                value={targetIdsText}
                onChange={(e) => setTargetIdsText(e.target.value)}
                placeholder="player_xxx, player_yyy"
              />
            </label>
          )}

          {scope === 'level' && (
            <label className="block max-w-xs space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">最低主角等级（≥）</span>
              <input
                type="number"
                min={1}
                max={200}
                className="admin-input w-full tabular-nums"
                value={minLevel}
                onChange={(e) => setMinLevel(Number(e.target.value))}
              />
            </label>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[12px] text-[var(--color-fg-muted)]">邮件标题（最多 64 字）</span>
              <input
                type="text"
                maxLength={64}
                className="admin-input w-full"
                value={mailTitle}
                onChange={(e) => setMailTitle(e.target.value)}
                placeholder="例如：维护补偿奖励"
                required
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[12px] text-[var(--color-fg-muted)]">邮件正文（最多 1000 字）</span>
              <textarea
                rows={4}
                maxLength={1000}
                className="admin-input w-full"
                value={mailBody}
                onChange={(e) => setMailBody(e.target.value)}
                placeholder="请填写玩家可见的正文说明"
                required
              />
            </label>
            <label className="space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">过期时间（可选）</span>
              <input
                type="datetime-local"
                className="admin-input w-full"
                value={mailExpires}
                onChange={(e) => setMailExpires(e.target.value)}
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[12px] text-[var(--color-fg-muted)]">幂等防重键（自动生成，防止网络抖动重复下发）</span>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  className="admin-input min-w-0 flex-1 font-mono !text-[12px]"
                  value={idemKey}
                  onChange={(e) => setIdemKey(e.target.value)}
                />
                <button
                  type="button"
                  className="admin-btn-secondary ui-trans shrink-0 whitespace-nowrap !px-3 !text-[12px]"
                  onClick={() => setIdemKey(generateIdempotencyKey('mail'))}
                >
                  重新生成
                </button>
              </div>
            </label>
          </div>

          <RewardListEditor
            value={attachments}
            onChange={setAttachments}
            items={items}
            maxItems={10}
            label="邮件附件奖励"
          />

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className={`${scope === 'all' ? 'admin-btn-danger' : 'admin-btn-primary'} ui-trans inline-flex items-center gap-1.5`}
            >
              <Send className="h-4 w-4" />
              预览影响范围并发送
            </button>
          </div>
        </form>

        <aside className="space-y-4 xl:col-span-5">
          <section className="admin-card space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-[var(--color-fg)]">玩家信箱实时预览</h2>
              <Badge tone={scope === 'all' ? 'red' : 'blue'}>{scopeLabel}</Badge>
            </div>
            <div className="rounded-lg border border-amber-400/25 bg-[#151b26] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2 border-b border-[var(--color-line)] pb-2">
                <span className="font-semibold text-amber-200">
                  {mailTitle.trim() || '（尚未填写邮件标题）'}
                </span>
                <span className="text-[11px] text-[var(--color-fg-subtle)]">
                  {mailExpires ? `有效期至 ${mailExpires.replace('T', ' ')}` : '长期有效'}
                </span>
              </div>
              <p className="min-h-[84px] whitespace-pre-wrap text-[13px] leading-relaxed text-[var(--color-fg-muted)]">
                {mailBody.trim() || '在此实时预览玩家端信箱展示的正文内容与附件清单。'}
              </p>
              <div className="border-t border-[var(--color-line)] pt-2.5">
                <div className="mb-1.5 text-[11px] text-[var(--color-fg-subtle)]">
                  附件奖励（{attachments.length} 项）
                </div>
                {attachments.length === 0 ? (
                  <div className="text-[12px] text-[var(--color-fg-subtle)]">无附件纯通知邮件</div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {attachments.map((att, idx) => (
                      <Badge key={idx} tone="amber">
                        {att.type === 'ITEM'
                          ? items.find((i) => i.id === att.itemId)?.name ?? att.itemId ?? '道具'
                          : att.type === 'GOLD'
                            ? '元宝'
                            : att.type === 'COPPER'
                              ? '铜钱'
                              : att.type}{' '}
                        ×{att.amount}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          <section className="admin-card space-y-2 p-4 text-[12px] text-[var(--color-fg-muted)]">
            <h3 className="text-[13px] font-semibold text-[var(--color-fg)]">发放安全核对</h3>
            <ul className="list-disc space-y-1 pl-4">
              <li>全服广播将触达全部活跃与离线角色，提交前需二次确认。</li>
              <li>同一幂等键在服务端仅会执行一次投递，重复提交不会重复发奖。</li>
              <li>附件道具严格受可发放白名单校验，发奖记录自动写入操作审计日志。</li>
            </ul>
          </section>
        </aside>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <form onSubmit={handleSaveAnn} className="admin-card space-y-3 p-4 xl:col-span-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-[var(--color-fg)]">
                {editingId ? '编辑滚动公告' : '新建滚动公告'}
              </h2>
              {editingId && (
                <button
                  type="button"
                  className="admin-btn-secondary ui-trans !px-2 !py-1 !text-[12px]"
                  onClick={resetAnnForm}
                >
                  取消编辑
                </button>
              )}
            </div>

            <label className="block space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">公告标题</span>
              <input
                type="text"
                maxLength={64}
                className="admin-input w-full"
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] text-[var(--color-fg-muted)]">公告内容（最多 500 字）</span>
              <textarea
                rows={4}
                maxLength={500}
                className="admin-input w-full"
                value={annContent}
                onChange={(e) => setAnnContent(e.target.value)}
                required
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[12px] text-[var(--color-fg-muted)]">重要等级</span>
                <select
                  className="admin-input w-full"
                  value={annSeverity}
                  onChange={(e) => setAnnSeverity(e.target.value as AnnouncementSeverity)}
                >
                  {(Object.keys(ANNOUNCEMENT_SEVERITY_LABELS) as AnnouncementSeverity[]).map((s) => (
                    <option key={s} value={s}>
                      {ANNOUNCEMENT_SEVERITY_LABELS[s]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex cursor-pointer items-center gap-2 pt-5 text-[12px] text-[var(--color-fg)]">
                <input
                  type="checkbox"
                  checked={annEnabled}
                  onChange={(e) => setAnnEnabled(e.target.checked)}
                />
                立即启用推送
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[12px] text-[var(--color-fg-muted)]">生效时间（可选）</span>
                <input
                  type="datetime-local"
                  className="admin-input w-full"
                  value={annStartsAt}
                  onChange={(e) => setAnnStartsAt(e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span className="text-[12px] text-[var(--color-fg-muted)]">结束时间（可选）</span>
                <input
                  type="datetime-local"
                  className="admin-input w-full"
                  value={annExpiresAt}
                  onChange={(e) => setAnnExpiresAt(e.target.value)}
                />
              </label>
            </div>

            <div className={`rounded-md border px-3 py-2 text-[12px] ${previewClass}`}>
              <div className="font-semibold">
                [{ANNOUNCEMENT_SEVERITY_LABELS[annSeverity]}] {annTitle || '公告标题实时预览'}
              </div>
              <div className="mt-0.5 break-words opacity-90">
                {annContent || '输入公告内容后将在此处展示滚动条文案预览…'}
              </div>
            </div>

            <button
              type="submit"
              disabled={savingAnn}
              className="admin-btn-primary ui-trans inline-flex w-full items-center justify-center gap-1.5"
            >
              <Plus className="h-4 w-4" />
              {savingAnn ? '保存中…' : editingId ? '保存公告修改' : '发布滚动公告'}
            </button>
          </form>

          <section className="admin-card overflow-hidden xl:col-span-7">
            <div className="flex items-center justify-between border-b border-[var(--color-line)] px-4 py-3">
              <h2 className="text-[14px] font-semibold text-[var(--color-fg)]">公告列表</h2>
              <button
                type="button"
                className="admin-btn-secondary ui-trans inline-flex items-center gap-1 !px-2 !py-1 !text-[12px]"
                onClick={() => void loadAnnouncements()}
                disabled={loadingAnn}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingAnn ? 'animate-spin' : ''}`} />
                刷新
              </button>
            </div>
            {announcements.length === 0 ? (
              <div className="p-4">
                <EmptyState title="暂无公告" />
              </div>
            ) : (
              <div className="divide-y divide-[var(--color-line)]">
                {announcements.map((ann) => (
                  <div key={ann.id} className="space-y-2 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          tone={
                            ann.severity === 'maintenance'
                              ? 'red'
                              : ann.severity === 'warning'
                                ? 'amber'
                                : 'blue'
                          }
                        >
                          {ANNOUNCEMENT_SEVERITY_LABELS[ann.severity]}
                        </Badge>
                        <span className="text-[14px] font-semibold text-[var(--color-fg)]">
                          {ann.title}
                        </span>
                        <Badge tone={ann.enabled ? 'green' : 'neutral'}>
                          {ann.enabled ? '已启用' : '已停用'}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          className="admin-btn-secondary ui-trans !px-2 !py-1 !text-[12px]"
                          onClick={() => editAnn(ann)}
                        >
                          编辑
                        </button>
                        <button
                          type="button"
                          className="admin-btn-secondary ui-trans !px-2 !py-1 !text-[12px]"
                          onClick={() => void toggleAnnEnabled(ann)}
                        >
                          {ann.enabled ? '停用' : '启用'}
                        </button>
                        <button
                          type="button"
                          aria-label="删除公告"
                          className="ui-trans rounded p-1.5 text-[var(--color-fg-subtle)] hover:bg-red-500/15 hover:text-red-300"
                          onClick={() => setDeleteAnnTarget(ann)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                    <p className="text-[14px] text-[var(--color-fg-muted)]">{ann.content}</p>
                    <div className="font-mono text-[12px] text-[var(--color-fg-subtle)]">
                      窗口：{ann.startsAt ? formatShortTime(ann.startsAt) : '立即'} ~{' '}
                      {ann.expiresAt ? formatShortTime(ann.expiresAt) : '长期'} · 创建者：
                      {ann.createdBy}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <DiffConfirmModal
        open={mailConfirm}
        title={scope === 'all' ? '确认向全服发送系统邮件' : '确认发送系统邮件'}
        description="发送后立即写入目标玩家收件箱并生成幂等防重记录，已送达附件无法自动撤回。"
        danger={scope === 'all'}
        confirmLabel="确认发送"
        requireText={scope === 'all' ? 'BROADCAST' : undefined}
        busy={sendingMail}
        changes={[
          { label: '投放范围', before: '草稿', after: scopeLabel, danger: scope === 'all' },
          { label: '邮件标题', before: '—', after: mailTitle.trim() },
          { label: '附件数量', before: '0', after: `${attachments.length} 项` },
          { label: '幂等键', before: '—', after: idemKey },
        ]}
        onCancel={() => setMailConfirm(false)}
        onConfirm={() => void executeSendMail()}
      />

      <DiffConfirmModal
        open={Boolean(annConfirm)}
        title={annConfirm?.title ?? ''}
        description={annConfirm?.description}
        danger={annConfirm?.danger ?? false}
        confirmLabel={annConfirm?.confirmLabel}
        changes={annConfirm?.changes ?? []}
        busy={savingAnn}
        onCancel={() => setAnnConfirm(null)}
        onConfirm={async () => {
          if (!annConfirm) return;
          try {
            await annConfirm.onExecute();
            setAnnConfirm(null);
          } catch (err) {
            notify('error', '公告操作失败', err instanceof Error ? err.message : undefined);
          }
        }}
      />

      <DiffConfirmModal
        open={Boolean(deleteAnnTarget)}
        title="确认删除滚动公告"
        description="删除后不可恢复，但历史记录仍保留在审计日志中。"
        danger
        changes={
          deleteAnnTarget
            ? [{ label: '公告标题', before: deleteAnnTarget.title, after: '永久删除', danger: true }]
            : []
        }
        busy={savingAnn}
        onCancel={() => setDeleteAnnTarget(null)}
        onConfirm={() => void executeDeleteAnn()}
      />
    </div>
  );
}
