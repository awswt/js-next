import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '../stores/auth-store';
import { usePlayerStore } from '../stores/player-store';
import { useSocialStore } from '../stores/social-store';
import { useUiStore } from '../stores/ui-store';
import { makePlayerState } from '../stories/fixtures/player';
import { BottomNavBar } from '../ui/hud/BottomNavBar';
import { GameplayMenuDock } from '../ui/hud/GameplayMenuDock';
import { formatWorldChatPreview } from '../ui/hud/world-chat-preview';
import {
  GAMEPLAY_DRAWER_GROUPS,
  MORE_MENU,
} from '../ui/hud/gameplay-menu-data';
import { ChatDrawer } from '../ui/panels/ChatDrawer';

const HUD_DIR = path.resolve(__dirname, '../ui/hud');

describe('Batch 1 非对称主城 HUD', () => {
  beforeEach(() => {
    useUiStore.setState({
      modalStack: [],
      gameplayMenuOpen: false,
      worldChatOpen: false,
      toasts: [],
    });
    useAuthStore.setState({ isAuthenticated: false, token: null, status: 'idle' });
    usePlayerStore.setState({
      snapshot: makePlayerState({ level: 17 }),
      status: 'ready',
      error: null,
    });
    useSocialStore.setState({
      messages: [],
      loaded: true,
      loading: false,
      sending: false,
    });
  });

  it('玩法入口默认只显示 48px 圆形触发键，不渲染抽屉或列表', () => {
    const html = renderToStaticMarkup(createElement(GameplayMenuDock));

    expect(html).toContain('data-testid="gameplay-menu-toggle"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('h-[56px] w-[48px]');
    expect(html).not.toContain('data-testid="gameplay-menu-list"');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('data-testid="more-entry-p7-pve-towers"');
  });

  it('展开态使用右侧宽浮层，按历练/竞技/社交分组且移除玩家区天机阁与硬锁校验', () => {
    const html = renderToStaticMarkup(
      createElement(GameplayMenuDock, { open: true, playerLevel: 17, showDevGm: false }),
    );
    const drawerModals = GAMEPLAY_DRAWER_GROUPS.flatMap((group) =>
      group.entries.map((entry) => entry.modal),
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('仙城玩法');
    expect(html).toContain('历练 · 竞技 · 社交');
    expect(html).toContain('width:620px');
    expect(html).toContain('grid-cols-3');
    expect(html).toContain('sm:grid-cols-4');
    expect(html).toContain('data-testid="gameplay-group-experience"');
    expect(html).toContain('data-testid="gameplay-group-competition"');
    expect(html).toContain('data-testid="gameplay-group-social"');
    expect(drawerModals).toEqual([
      'p7-pve-towers',
      'adventure',
      'growth',
      'artifact-gem',
      'arena',
      'pvp',
      'social',
    ]);
    expect(new Set(drawerModals).size).toBe(drawerModals.length);
    expect(drawerModals).not.toContain('gm');
    expect(drawerModals).not.toContain('recruit');
    expect(drawerModals).not.toContain('roster');
    expect(drawerModals).not.toContain('equipment');
    expect(html).not.toContain('天机阁');

    for (const group of GAMEPLAY_DRAWER_GROUPS) {
      expect(html).toContain(group.label);
      for (const entry of group.entries) {
        expect(html).toContain(`data-testid="more-entry-${entry.modal}"`);
        expect(html).toContain(entry.title);
        expect(html).toContain(`/assets/ui/gameplay/${entry.modal}.webp`);
      }
    }

    // 17 级玩家对 18 级实时对决硬锁禁用
    expect(html).toContain('需主公 Lv.18 解锁');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('Lv.18');
    expect(html).toContain('仙缘礼册');
  });

  it('1 级玩家在底部快捷入口同样对神兵(Lv.8)与聚贤(Lv.10)施加硬锁', () => {
    usePlayerStore.setState({
      snapshot: makePlayerState({ level: 1 }),
      status: 'ready',
      error: null,
    });
    const html = renderToStaticMarkup(createElement(BottomNavBar));
    expect(html).toContain('神兵，需主公 Lv.8 解锁');
    expect(html).toContain('聚贤，需主公 Lv.10 解锁');
    expect(html).toContain('/assets/ui/gameplay/roster.webp');
    expect(html).toContain('/assets/ui/gameplay/formation.webp');
    expect(html).toContain('/assets/ui/gameplay/equipment.webp');
    expect(html).toContain('/assets/ui/gameplay/recruit.webp');
    expect(html).toContain('/assets/ui/gameplay/campaign.webp');
  });

  it('状态联动：toggle、旧 more 重定向、进入玩法后自动收起', () => {
    const ui = useUiStore.getState();
    expect(ui.gameplayMenuOpen).toBe(false);

    ui.toggleGameplayMenu();
    expect(useUiStore.getState().gameplayMenuOpen).toBe(true);
    ui.toggleGameplayMenu();
    expect(useUiStore.getState().gameplayMenuOpen).toBe(false);

    ui.openModal({ type: 'more' });
    expect(useUiStore.getState().gameplayMenuOpen).toBe(true);
    expect(useUiStore.getState().modalStack).toHaveLength(0);

    ui.openModal({ type: 'social', initialTab: 'welfare' });
    expect(useUiStore.getState().gameplayMenuOpen).toBe(false);
    expect(useUiStore.getState().modalStack[0]).toMatchObject({
      type: 'social',
      initialTab: 'welfare',
    });

    useUiStore.getState().setGameplayMenuOpen(true);
    useUiStore.getState().closeAllModals();
    expect(useUiStore.getState().gameplayMenuOpen).toBe(false);
    expect(useUiStore.getState().modalStack).toHaveLength(0);
  });

  it('底部中轴清空，左下为回正/聊天，右下为四个快捷入口与征战主键', () => {
    const html = renderToStaticMarkup(createElement(BottomNavBar));

    expect(html).toContain('data-testid="hud-bottom-controls"');
    expect(html).toContain('data-testid="hud-center-clear"');
    expect(html).toContain('data-testid="hud-left-utilities"');
    expect(html).toContain('data-testid="hud-quick-actions"');
    expect(html).toContain('aria-label="回正主城视角"');
    expect(html).toContain('data-testid="hud-world-chat"');
    expect(html).toContain('data-testid="hud-primary-campaign"');
    expect(html).toContain('当前主线进度 0/420，0%');

    for (const action of ['heroes', 'formation', 'equipment', 'recruit']) {
      expect(html).toContain(`data-testid="hud-quick-action-${action}"`);
    }
    for (const label of ['武将', '布阵', '神兵', '聚贤', '征战']) {
      expect(html).toContain(label);
    }

    expect(html).not.toContain('aria-label="主城导航"');
    expect(html).not.toContain('打开玩法');
    expect(html).not.toContain('>仙城<');
    expect(html).not.toContain('>灵囊<');
  });

  it('收菜浮标仅在 pendingTotal 大于零时出现，默认不留禁用占位', () => {
    const emptyHtml = renderToStaticMarkup(createElement(BottomNavBar, { pendingTotal: 0 }));
    expect(emptyHtml).not.toContain('data-testid="hud-collect-all"');
    expect(emptyHtml).not.toContain('一键收菜');

    const pendingHtml = renderToStaticMarkup(
      createElement(BottomNavBar, {
        pendingTotal: 1280,
        collecting: false,
        onCollect: () => undefined,
      }),
    );
    expect(pendingHtml).toContain('data-testid="hud-collect-all"');
    expect(pendingHtml).toContain('一键收菜');
    expect(pendingHtml).toContain('min-h-[44px]');
  });

  it('左下聊天摘要读取最新世界消息，点击目标为独立左侧抽屉', () => {
    const chatPreview = formatWorldChatPreview([
      {
        id: 101,
        channel: 'world',
        senderPlayerId: 'p-other',
        senderName: '青岚',
        content: '今晚一起挑战通天塔',
        createdAt: Date.UTC(2026, 11, 20, 9, 30),
      },
    ]);
    expect(chatPreview).toBe('青岚：今晚一起挑战通天塔');
    expect(formatWorldChatPreview([])).toBe('点击查看世界频道最新消息');

    const drawerHtml = renderToStaticMarkup(
      createElement(ChatDrawer, { open: true, onClose: () => undefined }),
    );
    expect(drawerHtml).toContain('role="dialog"');
    expect(drawerHtml).toContain('世界聊天');
    expect(drawerHtml).toContain('输入世界聊天内容');
    expect(drawerHtml).toContain('发送');
  });

  it('HUD 源码遵守红线：无居中旧底栏、无 9/10px 蚂蚁字、无 transition-all', () => {
    const files = [
      'HudRoot.tsx',
      'BottomNavBar.tsx',
      'GameplayIcon.tsx',
      'GameplayMenuDock.tsx',
      'TopResourceBar.tsx',
      'ResourceInfoPopover.tsx',
      'NextUnlockCard.tsx',
    ];
    for (const file of files) {
      const source = fs.readFileSync(path.join(HUD_DIR, file), 'utf8');
      expect(source, `${file} 不得使用 transition-all`).not.toContain('transition-all');
      expect(source, `${file} 不得出现 9px/10px 文字`).not.toMatch(/text-\[(?:9|10)px\]/);
      expect(source, `${file} 不得使用随根字号缩小的 text-xs/text-sm`).not.toMatch(
        /\btext-(?:xs|sm|base|lg|xl)\b/,
      );
    }

    const hudRootSource = fs.readFileSync(path.join(HUD_DIR, 'HudRoot.tsx'), 'utf8');
    expect(hudRootSource).not.toContain('QualityMenu');

    const bottomSource = fs.readFileSync(path.join(HUD_DIR, 'BottomNavBar.tsx'), 'utf8');
    expect(bottomSource).toContain('h-[44px] w-[44px]');
    expect(bottomSource).toContain('h-[64px] w-[54px]');
    expect(bottomSource).toContain('h-[64px] w-[64px]');
    expect(bottomSource).toContain('hud-center-clear');

    expect(MORE_MENU).toHaveLength(11);
  });
});
