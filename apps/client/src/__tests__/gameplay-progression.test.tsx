import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  BUILDING_UNLOCK_LEVELS,
  GAMEPLAY_UNLOCK_RULES,
  getGameplayDrawerStatus,
  isBuildingUnlocked,
  isGameplayUnlocked,
} from '@js/shared';
import { useAuthStore } from '../stores/auth-store';
import { usePlayerStore } from '../stores/player-store';
import { setGameplayLevelProvider, useUiStore } from '../stores/ui-store';
import { makePlayerState } from '../stories/fixtures/player';
import { BottomNavBar } from '../ui/hud/BottomNavBar';
import { GameplayMenuDock } from '../ui/hud/GameplayMenuDock';
import { HudRoot } from '../ui/hud/HudRoot';

describe('Phase 9.6 WP1+WP2: 玩法渐进开放与动态抽屉尺寸', () => {
  beforeEach(() => {
    useUiStore.setState({
      modalStack: [],
      gameplayMenuOpen: false,
      worldChatOpen: false,
      toasts: [],
    });
    useAuthStore.setState({ isAuthenticated: false, token: null, status: 'idle' });
    usePlayerStore.setState({
      snapshot: makePlayerState({ level: 1 }),
      status: 'ready',
      error: null,
    });
    setGameplayLevelProvider(() => usePlayerStore.getState().snapshot?.player?.level ?? 1);
  });

  it('Lv.1-3 仅开放天界征战入口时仍显示玩法触发键', () => {
    for (const lv of [1, 2, 3]) {
      const html = renderToStaticMarkup(
        createElement(GameplayMenuDock, { open: false, playerLevel: lv }),
      );
      expect(html, `Lv.${lv} 应显示玩法触发键`).toContain('data-testid="gameplay-menu-toggle"');
      const openHtml = renderToStaticMarkup(
        createElement(GameplayMenuDock, { open: true, playerLevel: lv }),
      );
      expect(openHtml).toContain('data-testid="gameplay-group-wave6b"');
      expect(openHtml).toContain('data-testid="more-entry-heaven-expedition"');
      expect(openHtml).not.toContain('data-testid="gameplay-group-core"');
    }
  });

  it('Lv.4 首次解锁星灵科技：唤醒按钮，抽屉紧凑 280px，仅渲染历练分组，隐藏空分组', () => {
    const closedHtml = renderToStaticMarkup(
      createElement(GameplayMenuDock, { open: false, playerLevel: 4 }),
    );
    expect(closedHtml).toContain('data-testid="gameplay-menu-toggle"');
    expect(closedHtml).toContain('data-guide-target="gameplay-menu-toggle"');

    const openHtml = renderToStaticMarkup(
      createElement(GameplayMenuDock, { open: true, playerLevel: 4 }),
    );
    expect(openHtml).toContain('width:280px');
    expect(openHtml).toContain('data-testid="gameplay-group-experience"');
    expect(openHtml).toContain('data-testid="more-entry-growth"');
    expect(openHtml).not.toContain('data-testid="gameplay-group-competition"');
    expect(openHtml).not.toContain('data-testid="gameplay-group-social"');
    expect(openHtml).not.toContain('data-testid="gameplay-group-wp14a"');
    expect(openHtml).not.toContain('data-testid="gameplay-upcoming-preview"');
  });

  it('Lv.20 不再全量暴露：显示 7 个已开放入口（含 Lv.1 天界，560px）+ 1 个通天降魔（Lv.23）即将开启预告', () => {
    const html = renderToStaticMarkup(
      createElement(GameplayMenuDock, { open: true, playerLevel: 20 }),
    );
    expect(html).toContain('width:560px');

    for (const unlocked of ['heaven-expedition', 'growth', 'artifact-gem', 'adventure', 'arena', 'pvp', 'social']) {
      expect(html).toContain(`data-testid="more-entry-${unlocked}"`);
    }
    // Lv.23 通天降魔进入即将开启预告条
    expect(html).toContain('data-testid="gameplay-upcoming-preview"');
    expect(html).toContain('data-testid="preview-entry-p7-pve-towers"');
    expect(html).toContain('Lv.23 解锁');
    expect(html).not.toContain('data-testid="more-entry-p7-pve-towers"');

    // 44/48/55 级终局玩法在 Lv.20 完全隐藏（不出现在主网格也不出现在预告条）
    for (const hidden of ['convoy', 'world-map', 'god-list']) {
      expect(html).not.toContain(`data-testid="more-entry-${hidden}"`);
      expect(html).not.toContain(`data-testid="preview-entry-${hidden}"`);
    }
    expect(html).not.toContain('data-testid="gameplay-group-wp14a"');
  });

  it('Lv.44 解锁完整押镖并扩至 560px 宽版，同时在预告条显示世界十六城(Lv.48)', () => {
    const html = renderToStaticMarkup(
      createElement(GameplayMenuDock, { open: true, playerLevel: 44 }),
    );
    expect(html).toContain('width:560px');
    expect(html).toContain('data-testid="gameplay-group-wp14a"');
    expect(html).toContain('data-testid="more-entry-convoy"');
    expect(html).toContain('data-testid="preview-entry-world-map"');
    expect(html).not.toContain('data-testid="more-entry-world-map"');
    expect(html).not.toContain('data-testid="more-entry-god-list"');
    expect(html).not.toContain('data-testid="preview-entry-god-list"');
  });

  it('Lv.55 全量开放后不再渲染即将开启预告条，规则与 ui-store 硬锁守卫一致', () => {
    const html = renderToStaticMarkup(
      createElement(GameplayMenuDock, { open: true, playerLevel: 55 }),
    );
    expect(html).toContain('width:560px');
    expect(html).toContain('data-testid="more-entry-god-list"');
    expect(html).not.toContain('data-testid="gameplay-upcoming-preview"');

    // 验证规则状态函数与直达 openModal 硬锁
    expect(getGameplayDrawerStatus('god-list', 20)).toBe('hidden');
    expect(getGameplayDrawerStatus('god-list', 48)).toBe('preview');
    expect(getGameplayDrawerStatus('god-list', 55)).toBe('unlocked');
    expect(isGameplayUnlocked('convoy', 43)).toBe(false);
    expect(GAMEPLAY_UNLOCK_RULES.convoy.minLevel).toBe(44);

    usePlayerStore.setState({
      snapshot: makePlayerState({ level: 20 }),
      status: 'ready',
      error: null,
    });
    const blockedId = useUiStore.getState().openModal({ type: 'god-list' });
    expect(blockedId).toBe('');
    expect(useUiStore.getState().modalStack).toHaveLength(0);
    expect(useUiStore.getState().toasts[0]?.title).toBe('封神榜尚未解锁');
  });

  it('主城底栏与建筑准入：Lv.1 仅主殿+武将/布阵，Lv.8 浮现神兵/铁匠铺，Lv.10 浮现聚贤/聚贤馆', () => {
    expect(BUILDING_UNLOCK_LEVELS).toEqual({
      MAIN_HALL: 1,
      BARRACKS: 3,
      SPIRIT_SPRING: 4,
      BANK: 6,
      FORGE: 8,
      RECRUIT_HALL: 10,
    });
    expect(isBuildingUnlocked('MAIN_HALL', 1)).toBe(true);
    expect(isBuildingUnlocked('FORGE', 7)).toBe(false);
    expect(isBuildingUnlocked('FORGE', 8)).toBe(true);
    expect(isBuildingUnlocked('RECRUIT_HALL', 9)).toBe(false);
    expect(isBuildingUnlocked('RECRUIT_HALL', 10)).toBe(true);

    // Lv.1：底栏无神兵/聚贤，左上无图鉴指引，直达打开未解锁建筑被拦截
    usePlayerStore.setState({ snapshot: makePlayerState({ level: 1 }), status: 'ready', error: null });
    const hudLv1 = renderToStaticMarkup(createElement(HudRoot));
    expect(hudLv1).not.toContain('data-testid="open-wp12-content"');
    expect(hudLv1).not.toContain('data-testid="hud-quick-action-equipment"');
    expect(hudLv1).not.toContain('data-testid="hud-quick-action-recruit"');

    const blockedForge = useUiStore.getState().openModal({ type: 'building', buildingType: 'FORGE' });
    expect(blockedForge).toBe('');
    expect(useUiStore.getState().toasts[0]?.title).toBe('铁匠铺尚未解锁');

    // Lv.8：神兵浮现，聚贤仍隐藏
    const navLv8 = renderToStaticMarkup(createElement(BottomNavBar, { playerLevel: 8 }));
    expect(navLv8).toContain('data-testid="hud-quick-action-equipment"');
    expect(navLv8).not.toContain('data-testid="hud-quick-action-recruit"');

    // Lv.10：4 个底栏快捷入口全量浮现
    const navLv10 = renderToStaticMarkup(createElement(BottomNavBar, { playerLevel: 10 }));
    expect(navLv10).toContain('data-testid="hud-quick-action-equipment"');
    expect(navLv10).toContain('data-testid="hud-quick-action-recruit"');
  });
});
