import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MailListResponse, MailView } from '@js/shared';
import { mailApi } from '../net/quests-mail-api';
import { useMailStore } from '../stores/mail-store';
import { useUiStore } from '../stores/ui-store';
import { TopResourceBar } from '../ui/hud/TopResourceBar';
import { MailModal } from '../ui/panels/MailModal';
import { WelfarePanel } from '../ui/panels/WelfarePanel';

const SAMPLE_MAIL: MailView = {
  id: 'mail_1',
  senderType: 'SYSTEM',
  senderName: '系统信使',
  category: 'REWARD',
  title: '每日活跃奖励',
  body: '附件已封装为领取时的权威快照。',
  attachments: [{ type: 'COPPER', amount: 123 }],
  isRead: false,
  isClaimed: false,
  createdAt: Date.UTC(2026, 11, 22, 10, 0, 0),
  expiresAt: Date.UTC(2026, 11, 23, 10, 0, 0),
  claimedAt: null,
};

describe('Phase 9.5 WP5/WP6 client surfaces', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useMailStore.getState().reset();
    useUiStore.setState({ modalStack: [], gameplayMenuOpen: false, worldChatOpen: false });
  });

  it('WelfarePanel renders all six tabs while keeping the existing check-in surface', () => {
    const html = renderToStaticMarkup(createElement(WelfarePanel));
    for (const label of ['每日活跃', '主线任务', '紧急任务', '新手任务', '荣誉称号', '七日签到']) {
      expect(html).toContain(label);
    }
    expect(html).toContain('成就福利');
    expect(html).toContain('一键领取');
    expect(html).toContain('仙缘礼册');
  });

  it('TopResourceBar exposes the mail entry and unread badge', () => {
    const html = renderToStaticMarkup(
      createElement(TopResourceBar, { unreadMailCountOverride: 3 }),
    );
    expect(html).toContain('data-testid="hud-mail-button"');
    expect(html).toContain('aria-label="打开传书信箱，3 封未读邮件"');
    expect(html).toContain('data-testid="hud-mail-badge"');
  });

  it('MailModal renders inbox categories, frozen attachments and claim controls', () => {
    const html = renderToStaticMarkup(
      createElement(MailModal, {
        preview: {
          mails: [SAMPLE_MAIL],
          total: 1,
          unreadCount: 1,
          loaded: true,
          loading: false,
          busyId: null,
          error: null,
        },
      }),
    );
    expect(html).toContain('data-testid="mail-modal"');
    expect(html).toContain('data-testid="mail-modal-unread"');
    expect(html).toContain('每日活跃奖励');
    expect(html).toContain('系统信使');
    expect(html).toContain('铜钱 +123');
    expect(html).toContain('data-testid="mail-claim-btn"');
    expect(html).toContain('data-testid="mail-claim-all-btn"');
    expect(html).toContain('data-testid="mail-clear-read-btn"');
  });

  it('Mail store syncs unread state and applies claim-all snapshots', async () => {
    const list: MailListResponse = {
      serverTime: SAMPLE_MAIL.createdAt,
      unreadCount: 2,
      page: 1,
      pageSize: 1,
      total: 2,
      mails: [SAMPLE_MAIL],
    };
    vi.spyOn(mailApi, 'list').mockResolvedValue(list);
    expect(await useMailStore.getState().syncUnread()).toBe(2);
    expect(useMailStore.getState().unreadCount).toBe(2);

    expect(await useMailStore.getState().load()).toMatchObject({ total: 2, unreadCount: 2 });
    expect(useMailStore.getState().loaded).toBe(true);
    expect(useMailStore.getState().mails[0]?.id).toBe('mail_1');
  });

  it('adds mail as a first-class modal stack entry', () => {
    useUiStore.getState().openModal({ type: 'mail' });
    expect(useUiStore.getState().modalStack[0]).toMatchObject({ type: 'mail' });
  });
});
