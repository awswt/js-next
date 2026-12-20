import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { useAuthStore } from '../stores/auth-store';
import { usePlayerStore } from '../stores/player-store';
import { useUiStore } from '../stores/ui-store';
import { makePlayerState } from '../stories/fixtures/player';
import { BottomNavBar } from '../ui/hud/BottomNavBar';
import { GameplayMenuDock } from '../ui/hud/GameplayMenuDock';
import { MORE_MENU } from '../ui/hud/gameplay-menu-data';
import { MORE_MENU as MORE_MENU_REEXPORT } from '../ui/panels/MorePanel';

describe('右侧可收纳独立玩法按钮组 GameplayMenuDock', () => {
  beforeEach(() => {
    useUiStore.setState({ modalStack: [], gameplayMenuOpen: false, toasts: [] });
    useAuthStore.setState({ isAuthenticated: false, token: null, status: 'idle' });
    usePlayerStore.setState({
      snapshot: makePlayerState({ level: 17 }),
      status: 'ready',
      error: null,
    });
  });

  it('默认收纳态仅显示单一入口按钮，不渲染任何弹框或玩法按钮', () => {
    const html = renderToStaticMarkup(createElement(GameplayMenuDock));
    expect(html).toContain('data-testid="gameplay-menu-toggle"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('玩法');
    expect(html).not.toContain('data-testid="gameplay-menu-list"');
    expect(html).not.toContain('data-testid="more-entry-recruit"');
    expect(html).not.toContain('role="dialog"');
  });

  it('展开态直接弹出 10 个独立玩法按钮，无弹框外层与遮罩', () => {
    const html = renderToStaticMarkup(createElement(GameplayMenuDock, { open: true, playerLevel: 17 }));

    expect(html).toContain('data-testid="gameplay-menu-toggle"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('收起');
    expect(html).toContain('data-testid="gameplay-menu-list"');
    expect(html).not.toContain('role="dialog"');

    expect(MORE_MENU).toHaveLength(10);
    expect(MORE_MENU_REEXPORT).toBe(MORE_MENU);

    for (const entry of MORE_MENU) {
      expect(html).toContain(`data-testid="more-entry-${entry.modal}"`);
      expect(html).toContain(entry.shortTitle);
    }

    // 17 级玩家对 18 级实时对决展示推荐等级角标
    expect(html).toContain('>18<');
  });

  it('状态联动：toggle 切换收纳、旧 more 入口兼容唤起按钮组、点击进入玩法后自动收起', () => {
    const ui = useUiStore.getState();
    expect(ui.gameplayMenuOpen).toBe(false);

    ui.toggleGameplayMenu();
    expect(useUiStore.getState().gameplayMenuOpen).toBe(true);

    ui.toggleGameplayMenu();
    expect(useUiStore.getState().gameplayMenuOpen).toBe(false);

    ui.openModal({ type: 'more' });
    expect(useUiStore.getState().gameplayMenuOpen).toBe(true);
    expect(useUiStore.getState().modalStack).toHaveLength(0);

    ui.openModal({ type: 'recruit' });
    expect(useUiStore.getState().gameplayMenuOpen).toBe(false);
    expect(useUiStore.getState().modalStack.map((item) => item.type)).toEqual(['recruit']);

    useUiStore.getState().setGameplayMenuOpen(true);
    useUiStore.getState().closeAllModals();
    expect(useUiStore.getState().gameplayMenuOpen).toBe(false);
    expect(useUiStore.getState().modalStack).toHaveLength(0);
  });

  it('底栏精简为四项核心导航，不再重复挂载玩法入口', () => {
    const html = renderToStaticMarkup(createElement(BottomNavBar));
    expect(html).toContain('仙城');
    expect(html).toContain('武将');
    expect(html).toContain('征战');
    expect(html).toContain('灵囊');
    expect(html).not.toContain('打开玩法');
  });
});
