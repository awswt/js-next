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
    const html = renderToStaticMarkup(createElement(GameplayMenuDock, { playerLevel: 17 }));

    expect(html).toContain('data-testid="gameplay-menu-toggle"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('h-[56px] w-[48px]');
    expect(html).not.toContain('data-testid="gameplay-menu-list"');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('data-testid="more-entry-p7-pve-towers"');
  });

  it('展开态按已开放数量动态适配宽度与分组，未达预告等级彻底隐藏，即将开启收拢到底部预告条', () => {
    const html = renderToStaticMarkup(
      createElement(GameplayMenuDock, { open: true, playerLevel: 17 }),
    );
    const drawerModals = GAMEPLAY_DRAWER_GROUPS.flatMap((group) =>
      group.entries.map((entry) => entry.modal),
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('仙城玩法');
    expect(html).toContain('历练 · 竞技 · 社交');
    // Lv.17 已开放 4 个玩法（growth/artifact-gem/arena/social）→ 中版 420px / 3 列
    expect(html).toContain('width:420px');
    expect(html).toContain('grid-cols-3');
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

    // Lv.17 已开放的 4 项正常展示（神将榜改用无字国风矢量图标，不再加载带乱码字旧图）
    for (const modal of ['growth', 'artifact-gem', 'arena', 'social']) {
      expect(html).toContain(`data-testid="more-entry-${modal}"`);
    }
    for (const modal of ['growth', 'artifact-gem', 'social']) {
      expect(html).toContain(`/assets/ui/gameplay/${modal}.webp`);
    }

    // Lv.17 对 18 级实时对决/历练奇遇收入底部「即将开启」预告条并施加禁用，23 级通天降魔彻底隐藏
    expect(html).toContain('data-testid="gameplay-upcoming-preview"');
    expect(html).toContain('data-testid="preview-entry-pvp"');
    expect(html).toContain('需主公 Lv.18 解锁');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('Lv.18 解锁');
    expect(html).not.toContain('data-testid="more-entry-p7-pve-towers"');
    expect(html).not.toContain('data-testid="preview-entry-p7-pve-towers"');
    expect(html).toContain('仙缘礼册');
  });

  it('1 级玩家在底部快捷入口仅显示武将/布阵/征战，未解锁的神兵(Lv.8)与聚贤(Lv.10)彻底隐藏', () => {
    usePlayerStore.setState({
      snapshot: makePlayerState({ level: 1 }),
      status: 'ready',
      error: null,
    });
    const html = renderToStaticMarkup(createElement(BottomNavBar));
    expect(html).toContain('data-testid="hud-quick-action-heroes"');
    expect(html).toContain('data-testid="hud-quick-action-formation"');
    expect(html).not.toContain('data-testid="hud-quick-action-equipment"');
    expect(html).not.toContain('data-testid="hud-quick-action-recruit"');
    expect(html).toContain('/assets/ui/gameplay/roster.webp');
    expect(html).toContain('/assets/ui/gameplay/formation.webp');
    expect(html).toContain('/assets/ui/gameplay/campaign.webp');
  });

  it('1 级玩家可在玩法抽屉直接进入天界征战，不依赖通天降魔解锁', () => {
    const html = renderToStaticMarkup(
      createElement(GameplayMenuDock, { open: true, playerLevel: 1 }),
    );
    expect(html).toContain('data-testid="gameplay-menu-toggle"');
    expect(html).toContain('data-testid="gameplay-group-wave6b"');
    expect(html).toContain('data-testid="more-entry-heaven-expedition"');
    expect(html).not.toContain('data-testid="more-entry-p7-pve-towers"');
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
    const html = renderToStaticMarkup(createElement(BottomNavBar, { playerLevel: 17 }));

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
    expect(emptyHtml).not.toContain('一键征收');

    const pendingHtml = renderToStaticMarkup(
      createElement(BottomNavBar, {
        pendingTotal: 1280,
        collecting: false,
        onCollect: () => undefined,
      }),
    );
    expect(pendingHtml).toContain('data-testid="hud-collect-all"');
    expect(pendingHtml).toContain('一键征收');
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
    expect(bottomSource).toContain('sm:h-[64px] sm:w-[54px]');
    expect(bottomSource).toContain('h-[64px] w-[64px]');
    expect(bottomSource).toContain('hud-center-clear');

    expect(MORE_MENU).toHaveLength(10);
  });
});
