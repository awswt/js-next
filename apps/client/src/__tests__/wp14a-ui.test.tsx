import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GodListPanel } from '../ui/panels/wp14a/GodListPanel';
import { WorldMapPanel } from '../ui/panels/wp14a/WorldMapPanel';
import { ConvoyPanel } from '../ui/panels/wp14a/ConvoyPanel';
import { GameplayMenuDock } from '../ui/hud/GameplayMenuDock';
import { MORE_MENU, WP14A_DRAWER_ENTRIES } from '../ui/hud/gameplay-menu-data';

const SRC_ROOT = path.resolve(__dirname, '..');
const PANELS_DIR = path.join(SRC_ROOT, 'ui/panels/wp14a');

describe('WP14A 客户端面板与入口', () => {
  it('三个面板以共享契约渲染独立入口标题与测试标识', () => {
    const god = renderToStaticMarkup(<GodListPanel />);
    expect(god).toContain('data-testid="wp14a-god-list-panel"');
    expect(god).toContain('封神榜 · 神格');
    expect(god).toContain('正在展开封神榜星图');

    const world = renderToStaticMarkup(<WorldMapPanel />);
    expect(world).toContain('data-testid="wp14a-world-panel"');
    expect(world).toContain('世界 · 16 城与资源点');
    expect(world).toContain('十六城');
    expect(world).toContain('资源点');

    const convoy = renderToStaticMarkup(<ConvoyPanel />);
    expect(convoy).toContain('data-testid="wp14a-convoy-panel"');
    expect(convoy).toContain('镖局 · 完整押运');
    expect(convoy).toContain('正在整理镖局路引');
  });

  it('HUD 玩法抽屉接入封神榜/世界/完整押镖入口，且不改变既有 MORE_MENU 契约', () => {
    const html = renderToStaticMarkup(
      <GameplayMenuDock open playerLevel={17} showDevGm={false} />,
    );
    expect(MORE_MENU).toHaveLength(11);
    expect(WP14A_DRAWER_ENTRIES.map((entry) => entry.modal)).toEqual([
      'god-list',
      'world-map',
      'convoy',
    ]);
    expect(html).toContain('data-testid="gameplay-group-wp14a"');
    expect(html).toContain('data-testid="more-entry-god-list"');
    expect(html).toContain('data-testid="more-entry-world-map"');
    expect(html).toContain('data-testid="more-entry-convoy"');
    expect(html).toContain('封神榜');
    expect(html).toContain('完整押镖');
  });

  it('客户端 API 调用真实 WP14A 路径（神格/世界/押镖）', () => {
    const source = fs.readFileSync(path.join(SRC_ROOT, 'net/wp14a-api.ts'), 'utf8');
    for (const endpoint of [
      '/god-list/state',
      '/god-list/slots/',
      '/god-list/achievements/',
      '/world/map',
      '/world/cities/',
      '/world/resources',
      '/convoy/state',
      '/convoy/start',
      '/convoy/refresh-npc',
      '/convoy/escort',
      '/convoy/raid',
      '/convoy/claim',
      '/convoy/clear-cd',
      '/convoy/rank',
    ]) {
      expect(source, endpoint).toContain(endpoint);
    }
  });

  it('新面板遵守 Android WebView 110 与既有 UI 红线', () => {
    const files = [
      'GodListPanel.tsx',
      'WorldMapPanel.tsx',
      'ConvoyPanel.tsx',
    ];
    for (const file of files) {
      const source = fs.readFileSync(path.join(PANELS_DIR, file), 'utf8');
      expect(source, `${file} 禁止 color-mix()`).not.toContain('color-mix(');
      expect(source, `${file} 禁止 :has()`).not.toContain(':has(');
      expect(source, `${file} 禁止 dvh/svh`).not.toMatch(/\b(?:dvh|svh)\b/);
      expect(source, `${file} 禁止 transition-all`).not.toContain('transition-all');
      expect(source, `${file} 禁止 9/10px 蚂蚁字`).not.toMatch(/text-\[(?:9|10)px\]/);
      expect(source, `${file} 禁止旧厚框`).not.toMatch(/P5(?:Card|Shell)/);
    }
  });
});
