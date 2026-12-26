import fs from 'node:fs';
import path from 'node:path';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { usePlayerStore } from '../stores/player-store';
import { useUiStore } from '../stores/ui-store';
import { makePlayerState } from '../stories/fixtures/player';
import { GrowthPanel } from '../ui/panels/GrowthPanel';
import { PlayerHubPanel } from '../ui/panels/PlayerHubPanel';
import { Wp10EquipmentPanel } from '../ui/panels/p7/Wp10EquipmentPanel';
import { Wp9BondSection, Wp9TalentSection } from '../ui/panels/wp9/Wp9HeroGrowthSections';
import { Wp9HubPanel } from '../ui/panels/wp9/Wp9HubPanel';
import { Wp9SoulPanel } from '../ui/panels/wp9/Wp9SoulPanel';

const PANELS = path.resolve(__dirname, '../ui/panels');

function setLevel(level: number): void {
  usePlayerStore.setState({ snapshot: makePlayerState({ level }), status: 'ready', error: null });
}

describe('审计 P1-4：前端深度养成入口按 GAMEPLAY_UNLOCK_RULES 门控（不发请求撞 403）', () => {
  beforeEach(() => {
    useUiStore.setState({ modalStack: [], toasts: [], gameplayMenuOpen: false, worldChatOpen: false });
    setLevel(1);
  });

  afterEach(() => {
    usePlayerStore.setState({ snapshot: null, status: 'idle', error: null });
  });

  it('GrowthPanel：Lv.1 隐藏「兵书·升阶·星盘」页签，达 Lv.30 恢复；炼器阁入口与 WP8 子树按门槛门控', () => {
    const lockedHtml = renderToStaticMarkup(<GrowthPanel playerLevel={1} />);
    expect(lockedHtml).not.toContain('兵书·升阶·星盘');
    expect(lockedHtml).toContain('星灵星座');

    const unlockedHtml = renderToStaticMarkup(<GrowthPanel playerLevel={30} />);
    expect(unlockedHtml).toContain('兵书·升阶·星盘');
    expect(unlockedHtml).not.toContain('Lv.30 解锁');

    const source = fs.readFileSync(path.join(PANELS, 'GrowthPanel.tsx'), 'utf8');
    expect(source).toContain('disabled={!wp10Gate.unlocked}');
    expect(source).toContain('Lv.${wp10Gate.requiredLevel} 解锁');
    expect(source).toContain('<FeatureGate feature="wp8-progression" playerLevel={playerLevel}>');
    expect(source).toContain('<Wp8ProgressionPanel />');
  });

  it('GrowthPanel：Lv.1 直达 progression 页签只显示解锁提示，不挂载 Wp8ProgressionPanel；Lv.30 正常挂载', () => {
    const lockedHtml = renderToStaticMarkup(<GrowthPanel initialTab="progression" playerLevel={1} />);
    expect(lockedHtml).toContain('feature-lock-notice-wp8-progression');
    expect(lockedHtml).toContain('Lv.30');
    expect(lockedHtml).not.toContain('data-testid="wp8-progression-panel"');

    const unlockedHtml = renderToStaticMarkup(<GrowthPanel initialTab="progression" playerLevel={30} />);
    expect(unlockedHtml).not.toContain('feature-lock-notice-wp8-progression');
    expect(unlockedHtml).toContain('data-testid="wp8-progression-panel"');
  });

  it('Wp10EquipmentPanel：Lv.1 只显示 Lv.25 解锁提示，Lv.25 起正常挂载炼器阁面板', () => {
    const lockedHtml = renderToStaticMarkup(<Wp10EquipmentPanel playerLevel={1} />);
    expect(lockedHtml).toContain('feature-lock-notice-wp10-equipment-tech');
    expect(lockedHtml).toContain('Lv.25');
    expect(lockedHtml).not.toContain('data-testid="wp10-equipment-panel"');

    const unlockedHtml = renderToStaticMarkup(<Wp10EquipmentPanel playerLevel={25} />);
    expect(unlockedHtml).not.toContain('feature-lock-notice-wp10-equipment-tech');
    expect(unlockedHtml).toContain('data-testid="wp10-equipment-panel"');

    const source = fs.readFileSync(path.join(PANELS, 'p7', 'Wp10EquipmentPanel.tsx'), 'utf8');
    expect(source).toContain('<FeatureGate feature="wp10-equipment-tech" playerLevel={playerLevel}>');
  });

  it('WP9 深度养成组件（羁绊/天赋/将魂/府邸）：Lv.1 只显示 Lv.20 解锁提示，Lv.20 起才挂载内部请求', () => {
    const cases: Array<{ name: string; locked: ReactElement; unlocked: ReactElement }> = [
      {
        name: 'bond',
        locked: createElement(Wp9BondSection, { heroId: 'hero_1', playerLevel: 1 }),
        unlocked: createElement(Wp9BondSection, { heroId: 'hero_1', playerLevel: 20 }),
      },
      {
        name: 'talent',
        locked: createElement(Wp9TalentSection, { heroId: 'hero_1', playerLevel: 1 }),
        unlocked: createElement(Wp9TalentSection, { heroId: 'hero_1', playerLevel: 20 }),
      },
      {
        name: 'soul',
        locked: <Wp9SoulPanel playerLevel={1} />,
        unlocked: <Wp9SoulPanel playerLevel={20} />,
      },
      {
        name: 'hub',
        locked: <Wp9HubPanel playerLevel={1} />,
        unlocked: <Wp9HubPanel playerLevel={20} />,
      },
    ];
    for (const item of cases) {
      const lockedHtml = renderToStaticMarkup(item.locked);
      expect(lockedHtml, `${item.name} 低等级必须展示解锁提示`).toContain('feature-lock-notice-wp9-hero-depth');
      expect(lockedHtml, `${item.name} 低等级提示必须带 Lv.20`).toContain('Lv.20');
    }
    expect(renderToStaticMarkup(<Wp9HubPanel playerLevel={1} />)).not.toContain('data-testid="wp9-hub-panel"');

    for (const item of cases) {
      const unlockedHtml = renderToStaticMarkup(item.unlocked);
      expect(unlockedHtml, `${item.name} 达标后不应再显示解锁提示`).not.toContain(
        'feature-lock-notice-wp9-hero-depth',
      );
    }
    expect(renderToStaticMarkup(<Wp9HubPanel playerLevel={20} />)).toContain('data-testid="wp9-hub-panel"');
    expect(renderToStaticMarkup(createElement(Wp9BondSection, { heroId: 'hero_1', playerLevel: 20 }))).toContain(
      '正在读取武将羁绊',
    );
  });

  it('PlayerHubPanel 府邸养成入口：低等级禁用并标注解锁等级，达标后可进入', () => {
    const lockedHtml = renderToStaticMarkup(
      createElement(PlayerHubPanel, { initialTab: 'account', playerLevel: 1 }),
    );
    expect(lockedHtml).toContain('data-testid="wp9-hub-entry"');
    expect(lockedHtml).toMatch(/<button[^>]*data-testid="wp9-hub-entry"[^>]*\sdisabled=""/);
    expect(lockedHtml).toContain('达到 Lv.20 解锁');
    expect(lockedHtml).not.toContain('官职俸禄 · 门派宝库 · 冥想巡查');

    const unlockedHtml = renderToStaticMarkup(
      createElement(PlayerHubPanel, { initialTab: 'account', playerLevel: 20 }),
    );
    expect(unlockedHtml).not.toMatch(/\sdisabled=""/);
    expect(unlockedHtml).toContain('官职俸禄 · 门派宝库 · 冥想巡查 · 橙将任务');
  });

  it('ui-store 拦截低等级直达 wp10-equipment / wp9-hub 弹窗并推送解锁提示，达标后放行入栈', () => {
    const blockedWp10 = useUiStore.getState().openModal({ type: 'wp10-equipment' });
    expect(blockedWp10).toBe('');
    expect(useUiStore.getState().modalStack).toHaveLength(0);
    expect(useUiStore.getState().toasts.at(-1)).toMatchObject({ tone: 'info', title: '神铸科技尚未解锁' });

    const blockedHub = useUiStore.getState().openModal({ type: 'wp9-hub' });
    expect(blockedHub).toBe('');
    expect(useUiStore.getState().modalStack).toHaveLength(0);
    expect(useUiStore.getState().toasts.at(-1)).toMatchObject({ tone: 'info', title: '武将深度养成尚未解锁' });

    setLevel(25);
    const openedWp10 = useUiStore.getState().openModal({ type: 'wp10-equipment' });
    expect(openedWp10).not.toBe('');
    expect(useUiStore.getState().modalStack.map((entry) => entry.type)).toEqual(['wp10-equipment']);

    setLevel(20);
    const openedHub = useUiStore.getState().openModal({ type: 'wp9-hub' });
    expect(openedHub).not.toBe('');
    expect(useUiStore.getState().modalStack.map((entry) => entry.type)).toEqual(['wp10-equipment', 'wp9-hub']);
  });
});
