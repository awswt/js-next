import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RESOURCE_KEYS } from '@js/shared';
import { AudioControls } from '../ui/components/AudioControls';
import { ResourceInfoPopover } from '../ui/hud/ResourceInfoPopover';
import { ResourceCell, TopResourceBar } from '../ui/hud/TopResourceBar';
import { RESOURCE_GUIDE } from '../ui/lib/resource-guide';
import { GoldIngotIcon, RESOURCE_ICONS } from '../ui/lib/resource-visuals';
import { PlayerHubPanel } from '../ui/panels/PlayerHubPanel';

describe('P9 Sprint 1 · 顶栏 / 三通道音频 / 资源说明 / 主公府邸', () => {
  it('TopResourceBar 渲染 5 个可点击资源按钮与主公头像入口', () => {
    const html = renderToStaticMarkup(createElement(TopResourceBar));
    expect(html).toContain('data-testid="hud-player-avatar"');
    for (const key of RESOURCE_KEYS) {
      expect(html).toContain(`data-testid="resource-cell-${key}"`);
      expect(html).toContain('aria-haspopup="dialog"');
    }
    expect(RESOURCE_ICONS.gold).toBe(GoldIngotIcon);
  });

  it('ResourceInfoPopover 覆盖全部 5 种资源且粮草包含恢复规则，无「钻石/体力」漂移文案', () => {
    for (const key of RESOURCE_KEYS) {
      const html = renderToStaticMarkup(
        createElement(ResourceInfoPopover, {
          resourceKey: key,
          value: key === 'stamina' ? 96 : 12800,
          maxValue: key === 'stamina' ? 120 : undefined,
          syncing: false,
          onClose: () => undefined,
        }),
      );
      expect(html).toContain('data-testid="resource-info-popover"');
      expect(html).toContain(RESOURCE_GUIDE[key].name);
      expect(html).toContain('获取途径');
      expect(html).not.toContain('钻石');
      expect(html).not.toContain('体力');
      if (key === 'stamina') {
        expect(html).toContain('96/120');
        expect(html).toContain('每 5 分钟自动恢复 1 点');
      }
    }
    expect(RESOURCE_GUIDE.friendship.shortDesc).toContain('尚未开放');
    expect(RESOURCE_GUIDE.friendship.sources.join('')).toContain('暂无常规获取途径');
  });

  it('已登录但余额尚在同步时，资源按钮读屏文案为同步中而不是误导性的 0', () => {
    const html = renderToStaticMarkup(
      createElement(ResourceCell, {
        resourceKey: 'copper',
        value: 0,
        syncing: true,
        active: false,
        onSelect: () => undefined,
        buttonRef: () => undefined,
      }),
    );
    expect(html).toContain('aria-label="铜钱 同步中，点击查看说明"');
    expect(html).not.toContain('铜钱 0，点击查看说明');
  });

  it('PlayerHubPanel 包含账号 / 音画 / 兑换码 / 仙缘四页签，音画页含三通道音频与画质档位', () => {
    const accountHtml = renderToStaticMarkup(createElement(PlayerHubPanel, { initialTab: 'account' }));
    expect(accountHtml).toContain('data-testid="player-hub-panel"');
    expect(accountHtml).toContain('主公府邸');
    for (const tab of ['account', 'audio-video', 'cdk', 'vip'] as const) {
      expect(accountHtml).toContain(`data-testid="player-hub-tab-${tab}"`);
    }
    expect(accountHtml).toContain('主角形象');
    expect(accountHtml).toContain('退出登录');

    const avHtml = renderToStaticMarkup(createElement(PlayerHubPanel, { initialTab: 'audio-video' }));
    expect(avHtml).toContain('背景音乐');
    expect(avHtml).toContain('战斗音效');
    expect(avHtml).toContain('界面音效');
    expect(avHtml).toContain('画面品质');
  });

  it('AudioControls 渲染三根独立通道滑杆与全局静音按钮', () => {
    const html = renderToStaticMarkup(createElement(AudioControls));
    expect(html).toContain('aria-label="背景音乐音量"');
    expect(html).toContain('aria-label="战斗音效音量"');
    expect(html).toContain('aria-label="界面音效音量"');
    expect(html).toContain('全局静音');
    // 触控热区：静音按钮 >=44px，三根原生 range 自身具备 44px 高度。
    expect(html).toContain('min-h-[44px] min-w-[44px]');
    expect(html.match(/class="[^"]*\bh-11\b[^"]*"/g)).toHaveLength(3);
  });
});
