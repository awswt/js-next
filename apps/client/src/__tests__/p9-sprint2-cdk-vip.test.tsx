import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildVipMeSummary } from '@js/shared';
import { PlayerHubPanel } from '../ui/panels/PlayerHubPanel';
import { useAuthStore } from '../stores/auth-store';
import { usePlayerStore } from '../stores/player-store';
import { authApi } from '../net/http';

describe('Phase 9 Sprint 2 (WP6): Guest Bind, CDK Redeem & VIP Display', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('updates auth store from guest to formal account on bindAccount without dropping playerId', async () => {
    useAuthStore.setState({
      token: 'guest-token',
      expiresAt: Date.now() + 60_000,
      user: { id: 'user-1', username: 'guest_abc123', isGuest: true },
      playerId: 'player-1',
      isAuthenticated: true,
      status: 'authenticated',
      error: null,
    });

    vi.spyOn(authApi, 'bind').mockResolvedValue({
      token: 'formal-token',
      tokenType: 'Bearer',
      expiresAt: Date.now() + 60_000,
      user: { id: 'user-1', username: 'formal_hero', isGuest: false },
      playerId: 'player-1',
    });
    const fetchSpy = vi
      .spyOn(usePlayerStore.getState(), 'fetchState')
      .mockResolvedValue(undefined as never);

    const bindResult = await useAuthStore.getState().bindAccount({
      username: 'formal_hero',
      password: 'secret_password',
    });

    expect(bindResult.ok).toBe(true);
    expect(useAuthStore.getState().user?.isGuest).toBe(false);
    expect(useAuthStore.getState().user?.username).toBe('formal_hero');
    expect(useAuthStore.getState().playerId).toBe('player-1');
    expect(useAuthStore.getState().token).toBe('formal-token');
    expect(fetchSpy).toHaveBeenCalledWith({ silent: true });
  });

  it('renders CDK and VIP tabs cleanly with daily/level gifts and zero recharge UI', () => {
    const cdkHtml = renderToStaticMarkup(createElement(PlayerHubPanel, { initialTab: 'cdk' }));
    expect(cdkHtml).toContain('data-testid="player-hub-panel"');
    expect(cdkHtml).toContain('仙城兑换码');
    expect(cdkHtml).toContain('data-testid="cdk-redeem-form"');
    expect(cdkHtml).toContain('data-testid="cdk-code-input"');

    const vipHtml = renderToStaticMarkup(createElement(PlayerHubPanel, { initialTab: 'vip' }));
    expect(vipHtml).toContain('data-testid="vip-panel"');
    expect(vipHtml).toContain('data-testid="vip-growth-ratio"');
    expect(vipHtml).toContain('data-testid="vip-daily-gift-card"');
    expect(vipHtml).toContain('data-testid="vip-level-gifts-section"');
    expect(vipHtml).toContain('预告');
    expect(vipHtml).not.toContain('立即充值');

    // Shared VIP summary calculation check
    const summary = buildVipMeSummary(110);
    expect(summary.level).toBe(1);
    expect(summary.nextLevelGrowth).toBe(300);
    expect(summary.progressPct).toBe(5);
  });
});
