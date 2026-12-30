import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  AuthModal,
  RANDOM_NAME_FAILURE_MESSAGE,
  notifyRandomNameFailure,
} from '../ui/panels/AuthModal';
import {
  ChatDrawer,
  creationWelcomeMatchesIdentity,
  resolveChatAnnouncementIdentity,
} from '../ui/panels/ChatDrawer';

const source = (relativePath: string) =>
  readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), 'utf8');

describe('P9.7 WP21 客户端创角与四橙将入口', () => {
  it('四个原版按钮与两条创角表链路均有真实 UI/API 引用', () => {
    const growth = source('../ui/panels/wp9/Wp9HeroGrowthSections.tsx');
    const heroStage = source('../ui/panels/HeroStagePanel.tsx');
    const hub = source('../ui/panels/wp9/Wp9HubPanel.tsx');
    const auth = source('../ui/panels/AuthModal.tsx');
    const chat = source('../ui/panels/ChatDrawer.tsx');
    const http = source('../net/http.ts');

    // ref: data/tables/seed/orange-fairy.json chains[].name（general_templates id=212/247/1220 真名，审计 P2-5）
    for (const name of ['关圣帝君', '二郎真君', '斗姆元君']) {
      expect(heroStage).toContain(name);
      expect(hub).toContain(name);
    }
    expect(growth).toContain('wp9-chain-${chain.key}');
    // ref: docs/REMAINING-PARITY-AND-BACKLOG-v2.md P-01/P-02：高级招募入口统一走 /api/v1/premium-quests 弹窗，不再读 legacy premium_quest_points 钱包
    expect(growth).toContain('wp9-open-premium-quests');
    expect(growth).toContain('unappliedRewardText');
    expect(auth).toContain('随机起名');
    expect(auth).toContain('道号改名');
    expect(chat).toContain('chat-system-announcements');
    expect(chat).toContain('welcomeEvent');
    expect(http).toContain('/player/random-names');
    expect(http).toContain('/player/name');
  });

  it('系统播报与账号面板可 SSR，且不输出原始色标/未受控 HTML', () => {
    const chatHtml = renderToStaticMarkup(<ChatDrawer open onClose={() => undefined} />);
    expect(chatHtml).toContain('世界聊天');
    expect(chatHtml).not.toContain('dangerouslySetInnerHTML');

    const authHtml = renderToStaticMarkup(<AuthModal />);
    expect(authHtml).toContain('入籍浮空城');
    expect(authHtml).toContain('游客一键开局');
  });

  it('创建播报身份键随登出/换号/改名变化，旧响应不会回填新账号', () => {
    const base = {
      isAuthenticated: true,
      authUserId: 'user-a',
      authPlayerId: 'player-a',
      snapshotPlayerId: 'player-a',
      playerName: '云策',
    };
    const original = resolveChatAnnouncementIdentity(base);
    expect(original).toMatchObject({
      authUserId: 'user-a',
      playerId: 'player-a',
      playerName: '云策',
    });

    expect(
      resolveChatAnnouncementIdentity({ ...base, isAuthenticated: false }),
    ).toBeNull();
    expect(
      resolveChatAnnouncementIdentity({
        ...base,
        snapshotPlayerId: 'player-old',
      }),
    ).toBeNull();

    const switchedAccount = resolveChatAnnouncementIdentity({
      ...base,
      authUserId: 'user-b',
      authPlayerId: 'player-b',
      snapshotPlayerId: 'player-b',
      playerName: '云策',
    });
    expect(switchedAccount?.key).not.toBe(original?.key);

    const renamed = resolveChatAnnouncementIdentity({
      ...base,
      playerName: '常山小将',
    });
    expect(renamed?.key).not.toBe(original?.key);
    expect(renamed?.playerName).toBe('常山小将');

    expect(
      creationWelcomeMatchesIdentity(original!, {
        playerId: 'player-a',
        playerName: '云策',
      }),
    ).toBe(true);
    expect(
      creationWelcomeMatchesIdentity(original!, {
        playerId: 'player-a',
        playerName: '旧道号',
      }),
    ).toBe(false);
    expect(
      creationWelcomeMatchesIdentity(original!, {
        playerId: 'player-b',
        playerName: '云策',
      }),
    ).toBe(false);

    const chat = source('../ui/panels/ChatDrawer.tsx');
    expect(chat).toContain('setAnnouncements((current)');
    expect(chat).toContain('creationWelcomeMatchesIdentity(announcementIdentity, result)');
    expect(chat).toContain('[announcementIdentity, open]');
  });

  it('随机起名失败同时写对应表单提示并弹错误 toast', () => {
    const registerFailures: Array<string | null> = [];
    const renameFailures: Array<string | null> = [];
    const toasts: Array<{ tone: 'error'; title: string; message: string }> = [];
    const handlers = {
      setRegisterError: (message: string | null) => registerFailures.push(message),
      setRenameError: (message: string | null) => renameFailures.push(message),
      pushToast: (toast: { tone: 'error'; title: string; message: string }) =>
        toasts.push(toast),
    };

    notifyRandomNameFailure('register', handlers);
    expect(RANDOM_NAME_FAILURE_MESSAGE).toBe('随机起名失败，请重试');
    expect(registerFailures).toEqual(['随机起名失败，请重试']);
    expect(renameFailures).toEqual([]);
    expect(toasts).toEqual([
      {
        tone: 'error',
        title: '随机起名失败',
        message: '随机起名失败，请重试',
      },
    ]);

    registerFailures.length = 0;
    toasts.length = 0;
    notifyRandomNameFailure('rename', handlers);
    expect(registerFailures).toEqual([]);
    expect(renameFailures).toEqual(['随机起名失败，请重试']);
    expect(toasts[0]?.message).toBe('随机起名失败，请重试');

    const auth = source('../ui/panels/AuthModal.tsx');
    expect(auth).toContain('notifyRandomNameFailure(target');
    expect(auth).toContain('pushToast: (toast) => useUiStore.getState().pushToast(toast)');
    expect(auth).not.toContain('错误由 http 层静默处理');
  });
});
