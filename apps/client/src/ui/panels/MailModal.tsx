import { useEffect, useMemo, useState } from 'react';
import { Gift, Inbox, Mail, RefreshCw, Trash2 } from 'lucide-react';
import type { MailView } from '@js/shared';
import { useMailStore } from '../../stores/mail-store';
import { useUiStore } from '../../stores/ui-store';
import { formatMonthDayTime, formatRewards } from '../../lib/format';
import { rewardsToDisplayItems } from '../../lib/reward-display';
import { ModalHeader } from '../components/ModalChrome';
import { RewardIconRow, SealButton } from '../kit';
import { FOCUS_RING } from '../lib/styles';

const CATEGORY_LABELS: Record<string, string> = {
  SYSTEM: '系统',
  REWARD: '奖励',
  EVENT: '活动',
  ARENA: '神将榜',
  QUEST: '任务',
  SOCIAL: '社交',
};

const CATEGORY_FILTERS = ['ALL', 'SYSTEM', 'REWARD', 'EVENT', 'ARENA', 'QUEST', 'SOCIAL'] as const;

function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? category;
}

function formatMailTime(timestamp: number): string {
  return formatMonthDayTime(timestamp);
}

function hasClaimableAttachment(mail: MailView): boolean {
  return mail.attachments.length > 0 && !mail.isClaimed;
}

export interface MailModalPreview {
  mails: readonly MailView[];
  total?: number;
  unreadCount?: number;
  loading?: boolean;
  loaded?: boolean;
  busyId?: string | null;
  error?: string | null;
}

export interface MailModalProps {
  preview?: MailModalPreview;
}

export function MailModal({ preview }: MailModalProps) {
  const closeModal = useUiStore((state) => state.closeModal);
  const pushToast = useUiStore((state) => state.pushToast);
  const mails = useMailStore((state) => state.mails);
  const total = useMailStore((state) => state.total);
  const unreadCount = useMailStore((state) => state.unreadCount);
  const loading = useMailStore((state) => state.loading);
  const loaded = useMailStore((state) => state.loaded);
  const busyId = useMailStore((state) => state.busyId);
  const error = useMailStore((state) => state.error);
  const load = useMailStore((state) => state.load);
  const readMail = useMailStore((state) => state.readMail);
  const claimMail = useMailStore((state) => state.claimMail);
  const claimAll = useMailStore((state) => state.claimAll);
  const clearRead = useMailStore((state) => state.clearRead);

  const displayMails = preview?.mails ?? mails;
  const displayTotal = preview?.total ?? total;
  const displayUnreadCount = preview?.unreadCount ?? unreadCount;
  const displayLoading = preview?.loading ?? loading;
  const displayLoaded = preview?.loaded ?? loaded;
  const displayBusyId = preview?.busyId ?? busyId;
  const displayError = preview?.error ?? error;

  const [category, setCategory] = useState<(typeof CATEGORY_FILTERS)[number]>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(
    () =>
      category === 'ALL'
        ? [...displayMails]
        : displayMails.filter((mail) => mail.category === category),
    [category, displayMails],
  );

  useEffect(() => {
    if (filtered.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filtered.some((mail) => mail.id === selectedId)) {
      setSelectedId(filtered[0]!.id);
    }
  }, [filtered, selectedId]);

  const selected = filtered.find((mail) => mail.id === selectedId) ?? filtered[0] ?? null;
  const claimableCount = displayMails.filter(hasClaimableAttachment).length;
  const clearableCount = displayMails.filter(
    (mail) => mail.isRead && (mail.isClaimed || mail.attachments.length === 0),
  ).length;

  const selectMail = (mail: MailView) => {
    setSelectedId(mail.id);
    if (!mail.isRead) void readMail(mail.id);
  };

  const handleClaim = async (mail: MailView) => {
    const response = await claimMail(mail.id);
    if (response) {
      pushToast({
        tone: 'reward',
        title: '邮件附件已领取',
        message: formatRewards(response.rewards),
      });
    }
  };

  const handleClaimAll = async () => {
    const response = await claimAll();
    if (!response) return;
    if (response.claimedCount > 0) {
      pushToast({
        tone: 'reward',
        title: `已领取 ${response.claimedCount} 封邮件`,
        message: formatRewards(response.rewards),
      });
    } else {
      pushToast({ tone: 'info', title: '没有可领取的附件' });
    }
  };

  const handleClearRead = async () => {
    const deleted = await clearRead();
    if (deleted !== null && deleted > 0) {
      pushToast({ tone: 'info', title: `已清理 ${deleted} 封已读邮件` });
    }
  };

  return (
    <div
      data-testid="mail-modal"
      className="flex h-full min-h-0 w-full flex-col overflow-hidden"
    >
      <ModalHeader
        eyebrow="云城传书 · 来信与附件"
        title="传书信箱"
        subtitle={`共 ${displayTotal} 封邮件 · ${displayUnreadCount} 封未读`}
        icon={<Mail size={20} strokeWidth={1.9} aria-hidden="true" />}
        badge={
          displayUnreadCount > 0 ? (
            <span
              data-testid="mail-modal-unread"
              className="rounded-full border border-cinnabar-400/40 bg-cinnabar-500/20 px-2 py-0.5 text-[12px] font-semibold leading-none text-cinnabar-300"
            >
              {displayUnreadCount} 未读
            </span>
          ) : null
        }
        onClose={closeModal}
      />

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-gold-300/14 px-3 py-2 sm:px-4">
        <nav aria-label="邮件分类" className="scrollbar-none flex min-w-0 items-center gap-1 overflow-x-auto">
          {CATEGORY_FILTERS.map((key) => {
            const active = category === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setCategory(key)}
                aria-current={active ? 'page' : undefined}
                className={`min-h-[44px] shrink-0 rounded-full px-3 text-[12px] font-semibold transition-[color,background-color] duration-150 motion-reduce:transition-none ${
                  active
                    ? 'bg-gold-300/18 text-gold-100'
                    : 'text-mist-300 hover:bg-white/6 hover:text-mist-100'
                } ${FOCUS_RING}`}
              >
                {key === 'ALL' ? '全部' : categoryLabel(key)}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5">
          <SealButton
            variant="secondary"
            loading={displayBusyId === 'all'}
            disabled={displayBusyId !== null || claimableCount === 0}
            onClick={() => void handleClaimAll()}
            data-testid="mail-claim-all-btn"
            className="px-3 text-[12px]"
          >
            <Gift size={15} aria-hidden="true" />
            一键领取{claimableCount > 0 ? ` (${claimableCount})` : ''}
          </SealButton>
          <button
            type="button"
            onClick={() => void handleClearRead()}
            disabled={displayBusyId !== null || clearableCount === 0}
            data-testid="mail-clear-read-btn"
            aria-label="清理已读且无未领附件的邮件"
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-gold-300/30 px-3 text-[12px] font-semibold text-mist-200 transition-[background-color,opacity] duration-150 hover:bg-white/6 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none ${FOCUS_RING}`}
          >
            <Trash2 size={14} aria-hidden="true" />
            清理已读
          </button>
        </div>
      </div>

      {displayError ? (
        <div className="flex shrink-0 items-center justify-between gap-2 bg-cinnabar-500/12 px-4 py-1.5 text-[12px] text-cinnabar-300">
          <span>{displayError}</span>
          <button
            type="button"
            onClick={() => void load()}
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-full px-2 font-semibold text-gold-100 ${FOCUS_RING}`}
          >
            <RefreshCw size={13} aria-hidden="true" />
            重试
          </button>
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-1 sm:grid-cols-[minmax(220px,0.88fr)_minmax(0,1.12fr)]">
        <section
          aria-label="邮件列表"
          data-testid="mail-list"
          className="thin-scroll min-h-0 overflow-y-auto border-b border-gold-300/14 sm:border-b-0 sm:border-r"
        >
          {displayLoading && !displayLoaded ? (
            <div className="flex h-full min-h-[180px] items-center justify-center text-[13px] text-mist-300">
              正在读取飞书来信…
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-2 px-4 text-center text-mist-300">
              <Inbox size={26} strokeWidth={1.6} aria-hidden="true" />
              <p className="text-[13px]">这里暂时没有邮件</p>
            </div>
          ) : (
            filtered.map((mail) => {
              const active = selected?.id === mail.id;
              return (
                <button
                  key={mail.id}
                  type="button"
                  data-testid={`mail-item-${mail.id}`}
                  onClick={() => selectMail(mail)}
                  aria-current={active ? 'true' : undefined}
                  className={`relative flex w-full min-h-[68px] items-start gap-2.5 border-b border-gold-300/10 px-3 py-2.5 text-left transition-[background-color] duration-150 motion-reduce:transition-none ${
                    active ? 'bg-gold-300/12' : 'hover:bg-white/4'
                  } ${FOCUS_RING}`}
                >
                  <span
                    aria-hidden="true"
                    className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                      mail.isRead ? 'bg-mist-500/40' : 'bg-cinnabar-400 shadow-[0_0_6px_rgba(224,112,94,0.8)]'
                    }`}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className={`truncate text-[13px] ${mail.isRead ? 'font-medium text-mist-200' : 'font-semibold text-mist-100'}`}>
                        {mail.title}
                      </span>
                      <span className="shrink-0 text-[12px] tabular-nums text-mist-400">
                        {formatMailTime(mail.createdAt)}
                      </span>
                    </span>
                    <span className="mt-1 flex items-center gap-2 text-[12px] text-mist-400">
                      <span className="shrink-0 text-gold-200/80">{categoryLabel(mail.category)}</span>
                      <span className="truncate">{mail.senderName}</span>
                    </span>
                    <span className="mt-1 flex items-center gap-2 text-[12px]">
                      {hasClaimableAttachment(mail) ? (
                        <span className="font-semibold text-gold-200">附件待领取</span>
                      ) : mail.attachments.length > 0 && mail.isClaimed ? (
                        <span className="text-jade-300">附件已领取</span>
                      ) : (
                        <span className="text-mist-500">通知</span>
                      )}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </section>

        <section
          aria-label="邮件正文"
          data-testid="mail-detail"
          className="thin-scroll min-h-0 overflow-y-auto px-3 py-3 sm:px-4"
        >
          {selected ? (
            <article className="flex min-h-full flex-col">
              <header className="border-b border-gold-300/14 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-gold-300/30 bg-gold-300/10 px-2 py-0.5 text-[12px] font-semibold text-gold-200">
                    {categoryLabel(selected.category)}
                  </span>
                  <span className="text-[12px] text-mist-400">
                    发件人：{selected.senderName}
                  </span>
                  <span className="text-[12px] tabular-nums text-mist-400">
                    {formatMailTime(selected.createdAt)}
                  </span>
                </div>
                <h3 className="mt-2 font-display text-[18px] font-semibold leading-snug text-mist-100">
                  {selected.title}
                </h3>
              </header>

              <div className="min-h-[96px] flex-1 whitespace-pre-wrap py-3 text-[13px] leading-6 text-mist-200">
                {selected.body || '（无正文）'}
              </div>

              <footer className="shrink-0 rounded-xl border border-gold-300/20 bg-ink-950/28 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-semibold text-gold-200">邮件附件</p>
                    {selected.attachments.length > 0 ? (
                      <div className="mt-1">
                        <RewardIconRow
                          items={rewardsToDisplayItems(selected.attachments)}
                          size="xs"
                          tone="stage"
                        />
                        <p className="mt-1 truncate text-[11px] text-mist-400">
                          {formatRewards(selected.attachments)}
                        </p>
                      </div>
                    ) : (
                      <p className="mt-0.5 truncate text-[12px] text-mist-300">此邮件不包含附件</p>
                    )}
                  </div>
                  {selected.attachments.length > 0 ? (
                    selected.isClaimed ? (
                      <span className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-jade-400/25 bg-jade-500/10 px-3 text-[12px] font-semibold text-jade-300">
                        已领取
                      </span>
                    ) : (
                      <SealButton
                        variant="primary"
                        loading={displayBusyId === selected.id}
                        disabled={displayBusyId !== null}
                        onClick={() => void handleClaim(selected)}
                        data-testid="mail-claim-btn"
                        className="min-h-[44px] shrink-0 px-4 text-[12px]"
                      >
                        <Gift size={15} aria-hidden="true" />
                        领取附件
                      </SealButton>
                    )
                  ) : (
                    <span className="shrink-0 text-[12px] text-mist-500">仅通知</span>
                  )}
                </div>
                {selected.expiresAt !== null ? (
                  <p className="mt-2 text-[12px] text-mist-500">
                    有效期至 {formatMailTime(selected.expiresAt)}
                  </p>
                ) : null}
              </footer>
            </article>
          ) : (
            <div className="flex h-full min-h-[180px] items-center justify-center text-[13px] text-mist-400">
              选择一封邮件查看正文与附件
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
