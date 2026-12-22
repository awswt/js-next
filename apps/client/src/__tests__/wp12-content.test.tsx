import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { resolveWp12GuideModal, Wp12ContentPanel } from '../ui/panels/wp12/Wp12ContentPanel';
import { Wp12HudEntry } from '../ui/hud/Wp12HudEntry';
import { useUiStore } from '../stores/ui-store';

const ROOT = path.resolve(__dirname, '..');

describe('WP12 客户端：珍宝图鉴 · 仙城指引面板与入口', () => {
  beforeEach(() => {
    useUiStore.setState({ modalStack: [], toasts: [], gameplayMenuOpen: false });
  });

  it('变强指引 11 个目标全部映射到真实既有弹窗 / 本面板主城页签', () => {
    expect(resolveWp12GuideModal('roster')).toEqual({ type: 'hero-stage', initialCollectionOpen: true });
    expect(resolveWp12GuideModal('hero-stage')).toEqual({ type: 'hero-stage' });
    expect(resolveWp12GuideModal('equipment')).toEqual({ type: 'equipment' });
    expect(resolveWp12GuideModal('growth')).toEqual({ type: 'growth' });
    expect(resolveWp12GuideModal('formation')).toEqual({ type: 'campaign', initialMode: 'formation' });
    expect(resolveWp12GuideModal('recruit')).toEqual({ type: 'recruit' });
    expect(resolveWp12GuideModal('campaign')).toEqual({ type: 'campaign' });
    expect(resolveWp12GuideModal('adventure')).toEqual({ type: 'adventure' });
    expect(resolveWp12GuideModal('arena')).toEqual({ type: 'arena' });
    expect(resolveWp12GuideModal('social')).toEqual({ type: 'social' });
    expect(resolveWp12GuideModal('building')).toEqual({ type: 'wp12', initialTab: 'city' });
  });

  it('面板在未登录时 SSR 正常渲染标题、五个原版页签与入籍引导', () => {
    const html = renderToStaticMarkup(<Wp12ContentPanel initialTab="guides" />);
    expect(html).toContain('珍宝图鉴 · 仙城指引');
    expect(html).toContain('珍宝图鉴');
    expect(html).toContain('指引 · 名言');
    expect(html).toContain('剧情引导');
    expect(html).toContain('主城经营');
    expect(html).toContain('巡查 · 翻牌');
    expect(html).toContain('前往入籍 / 登录');
    expect(html).toContain('aria-label="关闭珍宝图鉴与仙城指引"');
  });

  it('ui-store：wp12 弹窗同 key 只保留最新一条，并携带 initialTab', () => {
    const first = useUiStore.getState().openModal({ type: 'wp12', initialTab: 'guides' });
    const second = useUiStore.getState().openModal({ type: 'wp12', initialTab: 'patrol' });
    expect(second).not.toBe(first);
    const stack = useUiStore.getState().modalStack;
    expect(stack).toHaveLength(1);
    expect(stack[0]).toMatchObject({ type: 'wp12', initialTab: 'patrol' });
    useUiStore.getState().closeModal();
    expect(useUiStore.getState().modalStack).toEqual([]);
  });

  it('HUD 入口按钮渲染可达 44px 触控目标且无旧红线类', () => {
    const html = renderToStaticMarkup(<Wp12HudEntry />);
    expect(html).toContain('data-testid="open-wp12-content"');
    expect(html).toContain('图鉴 · 指引');
    const hudRoot = fs.readFileSync(path.join(ROOT, 'ui/hud/HudRoot.tsx'), 'utf8');
    expect(hudRoot).toContain('Wp12HudEntry');
    const entry = fs.readFileSync(path.join(ROOT, 'ui/hud/Wp12HudEntry.tsx'), 'utf8');
    expect(entry).toContain('data-testid="open-wp12-content"');
    expect(entry).toContain('min-h-[44px]');
    expect(entry).not.toContain('transition-all');
    expect(entry).not.toMatch(/text-\[(?:9|10)px\]/);
    expect(entry).not.toMatch(/\btext-(?:xs|sm|base|lg|xl)\b/);
    const modalHost = fs.readFileSync(path.join(ROOT, 'ui/overlays/ModalHost.tsx'), 'utf8');
    expect(modalHost).toContain("import('../panels/wp12/Wp12ContentPanel')");
    expect(modalHost).toContain("case 'wp12':");
  });

  it('Android WebView 110 红线：WP12 新前端文件不含 color-mix / :has / dvh / svh / transition-all', () => {
    const files = [
      'ui/panels/wp12/Wp12ContentPanel.tsx',
      'ui/hud/Wp12HudEntry.tsx',
      'net/wp12-content-api.ts',
    ];
    for (const file of files) {
      const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
      expect(source, `${file} 不得使用 color-mix()`).not.toContain('color-mix(');
      expect(source, `${file} 不得使用 :has()`).not.toContain(':has(');
      expect(source, `${file} 不得使用 dvh`).not.toMatch(/\d+dvh|\[100dvh\]/);
      expect(source, `${file} 不得使用 svh`).not.toMatch(/\d+svh|\[100svh\]/);
      expect(source, `${file} 不得使用 transition-all`).not.toContain('transition-all');
    }
  });

  it('战败结算弹窗内置原版变强指引四入口（强化装备/星灵科技/排兵布阵/聚贤馆招募）', () => {
    const source = fs.readFileSync(path.join(ROOT, 'ui/panels/EventResultModal.tsx'), 'utf8');
    expect(source).toContain('data-testid="wp12-defeat-growth-guides"');
    expect(source).toContain('强化装备');
    expect(source).toContain('星灵科技');
    expect(source).toContain('排兵布阵');
    expect(source).toContain('聚贤馆招募');
    expect(source).toContain("type: 'equipment'");
    expect(source).toContain("type: 'growth'");
    expect(source).toContain("type: 'recruit'");
  });

  it('客户端 API 覆盖 WP12 全部权威端点（无本地伪造结算）', () => {
    const source = fs.readFileSync(path.join(ROOT, 'net/wp12-content-api.ts'), 'utf8');
    for (const route of [
      '/wp12/content',
      '/wp12/codex',
      '/wp12/codex/draw',
      '/wp12/codex/claim',
      '/wp12/guides',
      '/wp12/guides/tips/seen',
      '/wp12/story',
      '/wp12/story/advance',
      '/wp12/city',
      '/wp12/city/areas/',
      '/wp12/city/build',
      '/wp12/city/buildings/',
      '/wp12/city/events/start',
      '/wp12/city/events/choose',
      '/wp12/patrol',
      '/wp12/patrol/start',
      '/wp12/patrol/choose',
      '/wp12/flip/draw',
      '/wp12/flip/buy',
      '/wp12/flip/refresh',
      '/wp12/friends/',
    ]) {
      expect(source, `缺少端点 ${route}`).toContain(route);
    }
  });
});
